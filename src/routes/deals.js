// Маршруты для работы со сделками (включая смену статуса с Kanban-доски).
const express = require('express');
const { db, STATUSES } = require('../db');
const { auth } = require('../auth');
const { logAction, notifyTelegram, canDelete, onlyOwnDeals } = require('../helpers');

const router = express.Router();
router.use(auth);

const statusKeys = STATUSES.map((s) => s.key);
const statusLabel = (key) => (STATUSES.find((s) => s.key === key) || {}).label || key;
const money = (value) => Number(value || 0).toLocaleString('ru-RU') + ' ₸';

function findDeal(id) {
  return db.prepare(
    `SELECT d.*, c.name AS client_name, u.name AS manager_name
     FROM deals d
     LEFT JOIN clients c ON c.id = d.client_id
     LEFT JOIN users u ON u.id = d.manager_id
     WHERE d.id = ?`
  ).get(id);
}

function canAccess(user, deal) {
  if (user.role === 'admin') return true;
  if (!onlyOwnDeals(user)) return true;
  return deal.manager_id === user.id;
}

function validateDeal(body) {
  const title = String(body.title || '').trim();
  const amount = Number(body.amount);
  const status = statusKeys.includes(body.status) ? body.status : 'new';
  const description = String(body.description || '').trim();
  const clientId = body.client_id ? Number(body.client_id) : null;
  const managerId = body.manager_id ? Number(body.manager_id) : null;

  if (title.length < 2) return { error: 'Введите название сделки' };
  if (!Number.isFinite(amount) || amount < 0) return { error: 'Введите корректную сумму сделки' };
  if (!clientId) return { error: 'Выберите клиента' };
  const client = db.prepare('SELECT id FROM clients WHERE id = ?').get(clientId);
  if (!client) return { error: 'Клиент не найден' };

  return { title, amount, status, description, clientId, managerId };
}

// Список сделок с фильтрами
router.get('/', (req, res) => {
  const search = String(req.query.search || '').trim();
  const status = String(req.query.status || '').trim();
  const managerId = String(req.query.manager_id || '').trim();

  let sql = `
    SELECT d.*, c.name AS client_name, u.name AS manager_name
    FROM deals d
    LEFT JOIN clients c ON c.id = d.client_id
    LEFT JOIN users u ON u.id = d.manager_id
    WHERE 1 = 1
  `;
  const params = [];

  if (onlyOwnDeals(req.user)) {
    sql += ' AND d.manager_id = ?';
    params.push(req.user.id);
  }
  if (search) {
    sql += ' AND (d.title LIKE ? OR c.name LIKE ?)';
    params.push(`%${search}%`, `%${search}%`);
  }
  if (status && statusKeys.includes(status)) {
    sql += ' AND d.status = ?';
    params.push(status);
  }
  if (managerId) {
    sql += ' AND d.manager_id = ?';
    params.push(Number(managerId));
  }
  sql += ' ORDER BY d.created_at DESC';

  res.json(db.prepare(sql).all(...params));
});

// Создать сделку
router.post('/', (req, res) => {
  const data = validateDeal(req.body);
  if (data.error) return res.status(400).json({ error: data.error });

  let managerId = data.managerId || req.user.id;
  const manager = db.prepare('SELECT id FROM users WHERE id = ?').get(managerId);
  if (!manager) managerId = req.user.id;

  const now = new Date().toISOString();
  const result = db.prepare(
    'INSERT INTO deals (title, client_id, amount, manager_id, status, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(data.title, data.clientId, data.amount, managerId, data.status, data.description, now, now);

  const deal = findDeal(Number(result.lastInsertRowid));
  logAction(req.user, 'Создание сделки', 'deal', deal.id, `${deal.title} — ${money(deal.amount)}`);
  notifyTelegram(
    `💼 <b>Новая сделка</b>\n${deal.title}\nКлиент: ${deal.client_name || '—'}\nСумма: ${money(deal.amount)}\nМенеджер: ${deal.manager_name || '—'}`
  );

  res.status(201).json(deal);
});

// Изменить сделку
router.put('/:id', (req, res) => {
  const deal = findDeal(req.params.id);
  if (!deal) return res.status(404).json({ error: 'Сделка не найдена' });
  if (!canAccess(req.user, deal)) return res.status(403).json({ error: 'У вас нет доступа к этой сделке' });

  const data = validateDeal(req.body);
  if (data.error) return res.status(400).json({ error: data.error });

  let managerId = data.managerId || deal.manager_id || req.user.id;
  const manager = db.prepare('SELECT id FROM users WHERE id = ?').get(managerId);
  if (!manager) managerId = deal.manager_id;

  db.prepare(
    'UPDATE deals SET title = ?, client_id = ?, amount = ?, manager_id = ?, status = ?, description = ?, updated_at = ? WHERE id = ?'
  ).run(data.title, data.clientId, data.amount, managerId, data.status, data.description, new Date().toISOString(), deal.id);

  const updated = findDeal(deal.id);
  logAction(req.user, 'Редактирование сделки', 'deal', deal.id, updated.title);
  if (deal.status !== updated.status) {
    logAction(req.user, 'Изменение статуса сделки', 'deal', deal.id, `${statusLabel(deal.status)} → ${statusLabel(updated.status)}`);
  }

  res.json(updated);
});

// Быстрая смена статуса (используется на Kanban-доске)
router.patch('/:id/status', (req, res) => {
  const deal = findDeal(req.params.id);
  if (!deal) return res.status(404).json({ error: 'Сделка не найдена' });
  if (!canAccess(req.user, deal)) return res.status(403).json({ error: 'У вас нет доступа к этой сделке' });

  const status = req.body.status;
  if (!statusKeys.includes(status)) return res.status(400).json({ error: 'Неизвестный статус сделки' });
  if (deal.status === status) return res.json(deal);

  db.prepare('UPDATE deals SET status = ?, updated_at = ? WHERE id = ?').run(status, new Date().toISOString(), deal.id);
  const updated = findDeal(deal.id);

  logAction(req.user, 'Изменение статуса сделки', 'deal', deal.id, `${statusLabel(deal.status)} → ${statusLabel(status)}`);
  const prefix = status === 'won' ? '🎉 <b>Сделка успешно завершена!</b>' : '🔄 <b>Статус сделки изменён</b>';
  notifyTelegram(`${prefix}\n${updated.title}\n${statusLabel(deal.status)} → ${statusLabel(status)}\nСумма: ${money(updated.amount)}`);

  res.json(updated);
});

// Удалить сделку
router.delete('/:id', (req, res) => {
  const deal = findDeal(req.params.id);
  if (!deal) return res.status(404).json({ error: 'Сделка не найдена' });
  if (!canAccess(req.user, deal)) return res.status(403).json({ error: 'У вас нет доступа к этой сделке' });
  if (!canDelete(req.user)) return res.status(403).json({ error: 'Удаление сделок запрещено вашими правами доступа' });

  db.prepare('DELETE FROM deals WHERE id = ?').run(deal.id);
  logAction(req.user, 'Удаление сделки', 'deal', deal.id, deal.title);
  res.json({ message: 'Сделка удалена' });
});

module.exports = router;
