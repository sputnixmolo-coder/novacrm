// Маршруты для работы с задачами.
const express = require('express');
const { db, PRIORITIES } = require('../db');
const { auth } = require('../auth');
const { logAction, notifyTelegram } = require('../helpers');

const router = express.Router();
router.use(auth);

const priorityKeys = PRIORITIES.map((p) => p.key);
const priorityLabel = (key) => (PRIORITIES.find((p) => p.key === key) || {}).label || key;

function todayString() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function decorate(task) {
  const today = todayString();
  task.is_overdue = !task.is_done && !!task.due_date && task.due_date < today;
  return task;
}

function findTask(id) {
  const task = db.prepare(
    'SELECT t.*, u.name AS assignee_name FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id WHERE t.id = ?'
  ).get(id);
  return task ? decorate(task) : task;
}

function validateTask(body) {
  const title = String(body.title || '').trim();
  const description = String(body.description || '').trim();
  const priority = priorityKeys.includes(body.priority) ? body.priority : 'medium';
  const dueDate = body.due_date ? String(body.due_date).trim() : null;
  const assigneeId = body.assignee_id ? Number(body.assignee_id) : null;

  if (title.length < 2) return { error: 'Введите название задачи' };
  if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return { error: 'Введите корректную дату выполнения' };
  return { title, description, priority, dueDate, assigneeId };
}

// Список задач: filter = all | active | done | overdue
router.get('/', (req, res) => {
  const filter = String(req.query.filter || 'all');
  const assigneeId = String(req.query.assignee_id || '').trim();

  let sql = `
    SELECT t.*, u.name AS assignee_name
    FROM tasks t
    LEFT JOIN users u ON u.id = t.assignee_id
    WHERE 1 = 1
  `;
  const params = [];
  if (assigneeId) {
    sql += ' AND t.assignee_id = ?';
    params.push(Number(assigneeId));
  }
  if (filter === 'active') sql += ' AND t.is_done = 0';
  if (filter === 'done') sql += ' AND t.is_done = 1';
  sql += ' ORDER BY t.is_done ASC, t.due_date IS NULL, t.due_date ASC, t.id DESC';

  let tasks = db.prepare(sql).all(...params).map(decorate);
  if (filter === 'overdue') tasks = tasks.filter((t) => t.is_overdue);

  res.json(tasks);
});

// Создать задачу
router.post('/', (req, res) => {
  const data = validateTask(req.body);
  if (data.error) return res.status(400).json({ error: data.error });

  let assigneeId = data.assigneeId || req.user.id;
  const assignee = db.prepare('SELECT id FROM users WHERE id = ?').get(assigneeId);
  if (!assignee) assigneeId = req.user.id;

  const result = db.prepare(
    'INSERT INTO tasks (title, description, assignee_id, due_date, priority, is_done, created_by, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)'
  ).run(data.title, data.description, assigneeId, data.dueDate, data.priority, req.user.id, new Date().toISOString());

  const task = findTask(Number(result.lastInsertRowid));
  logAction(req.user, 'Создание задачи', 'task', task.id, `${task.title} (исполнитель: ${task.assignee_name || '—'})`);

  const assigneeUser = db.prepare('SELECT * FROM users WHERE id = ?').get(assigneeId);
  if (assigneeUser && assigneeId !== req.user.id) {
    const text = `📋 <b>Вам назначена задача</b>\n${task.title}\nСрок: ${task.due_date || 'без срока'}\nПриоритет: ${priorityLabel(task.priority)}`;
    notifyTelegram(text, assigneeUser.telegram_chat_id || null);
  }

  res.status(201).json(task);
});

// Изменить задачу
router.put('/:id', (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Задача не найдена' });

  const data = validateTask(req.body);
  if (data.error) return res.status(400).json({ error: data.error });

  let assigneeId = data.assigneeId || task.assignee_id;
  const assignee = db.prepare('SELECT id FROM users WHERE id = ?').get(assigneeId);
  if (!assignee) assigneeId = task.assignee_id;

  db.prepare(
    'UPDATE tasks SET title = ?, description = ?, assignee_id = ?, due_date = ?, priority = ? WHERE id = ?'
  ).run(data.title, data.description, assigneeId, data.dueDate, data.priority, task.id);

  logAction(req.user, 'Редактирование задачи', 'task', task.id, data.title);
  res.json(findTask(task.id));
});

// Отметить задачу выполненной / вернуть в работу
router.patch('/:id/done', (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Задача не найдена' });

  const isDone = req.body.is_done ? 1 : 0;
  const completedAt = isDone ? new Date().toISOString() : null;
  db.prepare('UPDATE tasks SET is_done = ?, completed_at = ? WHERE id = ?').run(isDone, completedAt, task.id);

  logAction(req.user, isDone ? 'Выполнение задачи' : 'Возврат задачи в работу', 'task', task.id, task.title);
  res.json(findTask(task.id));
});

// Удалить задачу (администратор, автор задачи или исполнитель)
router.delete('/:id', (req, res) => {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Задача не найдена' });

  const allowed = req.user.role === 'admin' || task.created_by === req.user.id || task.assignee_id === req.user.id;
  if (!allowed) return res.status(403).json({ error: 'Удалить задачу может администратор, автор или исполнитель' });

  db.prepare('DELETE FROM tasks WHERE id = ?').run(task.id);
  logAction(req.user, 'Удаление задачи', 'task', task.id, task.title);
  res.json({ message: 'Задача удалена' });
});

module.exports = router;
