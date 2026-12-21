// Маршруты управления пользователями (административная панель).
const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../db');
const { auth, adminOnly, publicUser } = require('../auth');
const { logAction, isValidEmail } = require('../helpers');

const router = express.Router();
router.use(auth);

const ROLES = ['admin', 'manager'];

// Краткий список пользователей для выпадающих списков (доступен всем вошедшим)
router.get('/options', (req, res) => {
  const users = db.prepare('SELECT id, name, role FROM users WHERE is_active = 1 ORDER BY name').all();
  res.json(users);
});

// Список всех пользователей (только администратор)
router.get('/', adminOnly, (req, res) => {
  const users = db.prepare('SELECT * FROM users ORDER BY id').all().map(publicUser);
  res.json(users);
});

// Создать пользователя
router.post('/', adminOnly, (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const role = ROLES.includes(req.body.role) ? req.body.role : 'manager';

  if (name.length < 2) return res.status(400).json({ error: 'Введите имя (минимум 2 символа)' });
  if (!isValidEmail(email)) return res.status(400).json({ error: 'Введите корректный email' });
  if (password.length < 6) return res.status(400).json({ error: 'Пароль должен быть не короче 6 символов' });
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
    return res.status(400).json({ error: 'Пользователь с таким email уже существует' });
  }

  const result = db.prepare(
    'INSERT INTO users (name, email, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)'
  ).run(name, email, bcrypt.hashSync(password, 10), role, new Date().toISOString());

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(result.lastInsertRowid));
  logAction(req.user, 'Создание пользователя', 'user', user.id, `${user.name} (${user.email}), роль: ${role === 'admin' ? 'Администратор' : 'Менеджер'}`);
  res.status(201).json(publicUser(user));
});

// Изменить пользователя: имя, роль, блокировка, telegram chat id
router.put('/:id', adminOnly, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'Пользователь не найден' });

  const name = req.body.name !== undefined ? String(req.body.name).trim() : user.name;
  const role = req.body.role !== undefined ? req.body.role : user.role;
  const isActive = req.body.is_active !== undefined ? (req.body.is_active ? 1 : 0) : user.is_active;
  const telegramChatId = req.body.telegram_chat_id !== undefined ? String(req.body.telegram_chat_id).trim() : (user.telegram_chat_id || '');

  if (name.length < 2) return res.status(400).json({ error: 'Введите имя (минимум 2 символа)' });
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'Неизвестная роль' });
  if (user.id === req.user.id && role !== 'admin') {
    return res.status(400).json({ error: 'Нельзя снять роль администратора с самого себя' });
  }
  if (user.id === req.user.id && !isActive) {
    return res.status(400).json({ error: 'Нельзя заблокировать самого себя' });
  }

  db.prepare('UPDATE users SET name = ?, role = ?, is_active = ?, telegram_chat_id = ? WHERE id = ?')
    .run(name, role, isActive, telegramChatId, user.id);

  if (user.role !== role) {
    logAction(req.user, 'Изменение роли', 'user', user.id, `${user.name}: ${user.role === 'admin' ? 'Администратор' : 'Менеджер'} → ${role === 'admin' ? 'Администратор' : 'Менеджер'}`);
  }
  if (user.is_active !== isActive) {
    logAction(req.user, isActive ? 'Разблокировка пользователя' : 'Блокировка пользователя', 'user', user.id, user.name);
  }
  if (name !== user.name) {
    logAction(req.user, 'Изменение данных пользователя', 'user', user.id, `${user.name} → ${name}`);
  }

  res.json(publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id)));
});

// Удалить пользователя
router.delete('/:id', adminOnly, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
  if (user.id === req.user.id) return res.status(400).json({ error: 'Нельзя удалить самого себя' });

  db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
  logAction(req.user, 'Удаление пользователя', 'user', user.id, `${user.name} (${user.email})`);
  res.json({ message: 'Пользователь удалён' });
});

module.exports = router;
