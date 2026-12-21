// Маршруты для работы с клиентами и историей взаимодействий.
const express = require('express');
const { db, CLIENT_TYPES, INTERACTION_TYPES } = require('../db');
const { auth } = require('../auth');
const { logAction, notifyTelegram, canDelete } = require('../helpers');

const router = express.Router();
router.use(auth);

const typeKeys = CLIENT_TYPES.map((t) => t.key);
const interactionKeys = INTERACTION_TYPES.map((t) => t.key);

function findClient(id) {
  return db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
}

function validateClient(body) {
  const name = String(body.name || '').trim();
  const phone = String(body.phone || '').trim();
  const email = String(body.email || '').trim();
  const type = typeKeys.includes(body.type) ? body.type : 'company';
  const comment = String(body.comment || '').trim();
  if (name.length < 2) return { error: 'Введите имя клиента или название компании' };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Введите корректный email' };
  return { name, phone, email, type, comment };
}

// Список клиентов с поиском и фильтром по типу
router.get('/', (req, res) => {
  const search = String(req.query.search || '').trim();
  const type = String(req.query.type || '').trim();

  let sql = `
    SELECT c.*, u.name AS manager_name,
      (SELECT COUNT(*) FROM deals d WHERE d.client_id = c.id) AS deals_count,
      (SELECT COUNT(*) FROM interactions i WHERE i.client_id = c.id) AS interactions_count
    FROM clients c
    LEFT JOIN users u ON u.id = c.manager_id
    WHERE 1 = 1
  `;
  const params = [];

  if (search) {
    sql += ' AND (c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ?)';
    const like = `%${search}%`;
    params.push(like, like, like);
  }
  if (type && typeKeys.includes(type)) {
    sql += ' AND c.type = ?';
    params.push(type);
  }
  sql += ' ORDER BY c.created_at DESC';

  res.json(db.prepare(sql).all(...params));
});

// Карточка клиента: данные, история взаимодействий и сделки
router.get('/:id', (req, res) => {
  const client = db.prepare(
    'SELECT c.*, u.name AS manager_name FROM clients c LEFT JOIN users u ON u.id = c.manager_id WHERE c.id = ?'
  ).get(req.params.id);
  if (!client) return res.status(404).json({ error: 'Клиент не найден' });

  const interactions = db.prepare(
    'SELECT i.*, u.name AS user_name FROM interactions i LEFT JOIN users u ON u.id = i.user_id WHERE i.client_id = ? ORDER BY i.created_at DESC'
  ).all(client.id);

  const deals = db.prepare(
    'SELECT d.*, u.name AS manager_name FROM deals d LEFT JOIN users u ON u.id = d.manager_id WHERE d.client_id = ? ORDER BY d.created_at DESC'
  ).all(client.id);

  res.json({ ...client, interactions, deals });
});

// Добавить клиента
router.post('/', (req, res) => {
  const data = validateClient(req.body);
  if (data.error) return res.status(400).json({ error: data.error });

  let managerId = req.user.id;
  if (req.user.role === 'admin' && req.body.manager_id) managerId = Number(req.body.manager_id);
  const manager = db.prepare('SELECT id FROM users WHERE id = ?').get(managerId);
  if (!manager) managerId = req.user.id;

  const now = new Date().toISOString();
  const result = db.prepare(
    'INSERT INTO clients (name, phone, email, type, comment, manager_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(data.name, data.phone, data.email, data.type, data.comment, managerId, now, now);

  const id = Number(result.lastInsertRowid);
  logAction(req.user, 'Добавление клиента', 'client', id, data.name);
  notifyTelegram(`🆕 <b>Новый клиент</b>\n${data.name}\nМенеджер: ${req.user.name}`);

  res.status(201).json(findClient(id));
});

// Редактировать клиента
router.put('/:id', (req, res) => {
  const client = findClient(req.params.id);
  if (!client) return res.status(404).json({ error: 'Клиент не найден' });

  const data = validateClient(req.body);
  if (data.error) return res.status(400).json({ error: data.error });

  let managerId = client.manager_id;
  if (req.body.manager_id) {
    const manager = db.prepare('SELECT id FROM users WHERE id = ?').get(Number(req.body.manager_id));
    if (manager) managerId = manager.id;
  }

  db.prepare(
    'UPDATE clients SET name = ?, phone = ?, email = ?, type = ?, comment = ?, manager_id = ?, updated_at = ? WHERE id = ?'
  ).run(data.name, data.phone, data.email, data.type, data.comment, managerId, new Date().toISOString(), client.id);

  logAction(req.user, 'Редактирование клиента', 'client', client.id, data.name);
  res.json(findClient(client.id));
});

// Удалить клиента (администратору — всегда, менеджеру — если разрешено в правах доступа)
router.delete('/:id', (req, res) => {
  const client = findClient(req.params.id);
  if (!client) return res.status(404).json({ error: 'Клиент не найден' });
  if (!canDelete(req.user)) return res.status(403).json({ error: 'Удаление клиентов запрещено вашими правами доступа' });

  db.prepare('DELETE FROM clients WHERE id = ?').run(client.id);
  logAction(req.user, 'Удаление клиента', 'client', client.id, client.name);
  res.json({ message: 'Клиент удалён' });
});

// Добавить запись в историю взаимодействий
router.post('/:id/interactions', (req, res) => {
  const client = findClient(req.params.id);
  if (!client) return res.status(404).json({ error: 'Клиент не найден' });

  const type = interactionKeys.includes(req.body.type) ? req.body.type : 'note';
  const text = String(req.body.text || '').trim();
  if (text.length < 2) return res.status(400).json({ error: 'Введите текст записи' });

  const now = new Date().toISOString();
  const result = db.prepare(
    'INSERT INTO interactions (client_id, user_id, type, text, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(client.id, req.user.id, type, text, now);

  logAction(req.user, 'История взаимодействий', 'client', client.id, `Добавлена запись (${type})`);
  res.status(201).json(db.prepare(
    'SELECT i.*, u.name AS user_name FROM interactions i LEFT JOIN users u ON u.id = i.user_id WHERE i.id = ?'
  ).get(Number(result.lastInsertRowid)));
});

module.exports = router;
