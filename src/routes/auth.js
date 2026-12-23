// Маршруты: регистрация, вход, восстановление пароля.
const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('node:crypto');
const { db } = require('../db');
const { createToken, publicUser, auth } = require('../auth');
const { logAction, notifyTelegram, permissionsFor, isValidEmail } = require('../helpers');

const router = express.Router();

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

// Регистрация нового пользователя (по умолчанию роль — менеджер)
router.post('/register', (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = normalizeEmail(req.body.email);
  const password = String(req.body.password || '');

  if (name.length < 2) return res.status(400).json({ error: 'Введите имя (минимум 2 символа)' });
  if (!isValidEmail(email)) return res.status(400).json({ error: 'Введите корректный email' });
  if (password.length < 6) return res.status(400).json({ error: 'Пароль должен быть не короче 6 символов' });

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) return res.status(400).json({ error: 'Пользователь с таким email уже зарегистрирован' });

  const result = db.prepare(
    'INSERT INTO users (name, email, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)'
  ).run(name, email, bcrypt.hashSync(password, 10), 'manager', new Date().toISOString());

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(result.lastInsertRowid));
  logAction(user, 'Регистрация', 'auth', user.id, `Новый пользователь: ${user.email}`);
  notifyTelegram(`👤 <b>Новый пользователь</b>\n${user.name} (${user.email}) зарегистрировался в CRM`);

  res.status(201).json({ token: createToken(user), user: publicUser(user), permissions: permissionsFor(user) });
});

// Вход в систему
router.post('/login', (req, res) => {
  const email = normalizeEmail(req.body.email);
  const password = String(req.body.password || '');

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    const reason = user ? 'Неверный пароль' : 'Пользователь с таким email не найден';
    const guest = user ? user : { id: null, name: 'Гость' };
    logAction(guest, 'Неудачный вход', 'auth', user ? user.id : null, `Email: ${email || '—'}. ${reason}`, 'error');
    return res.status(400).json({ error: 'Неверный email или пароль' });
  }
  if (!user.is_active) {
    logAction(user, 'Вход заблокирован', 'auth', user.id, 'Учётная запись заблокирована администратором', 'warning');
    return res.status(403).json({ error: 'Ваша учётная запись заблокирована администратором' });
  }

  logAction(user, 'Вход в систему', 'auth', user.id, '');
  res.json({ token: createToken(user), user: publicUser(user), permissions: permissionsFor(user) });
});

// Выход из системы (токен хранится в браузере, здесь только отмечаем событие в журнале)
router.post('/logout', auth, (req, res) => {
  logAction(req.user, 'Выход из системы', 'auth', req.user.id, '');
  res.json({ message: 'Вы вышли из системы' });
});

// Текущий пользователь и его права
router.get('/me', auth, (req, res) => {
  res.json({ user: publicUser(req.user), permissions: permissionsFor(req.user) });
});

// Запрос на восстановление пароля.
// В учебном проекте письма не отправляются: код показывается прямо на странице.
router.post('/forgot', (req, res) => {
  const email = normalizeEmail(req.body.email);
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user) {
    logAction({ id: null, name: 'Гость' }, 'Запрос восстановления пароля', 'auth', null, `Email: ${email || '—'} не найден`, 'warning');
    return res.status(404).json({ error: 'Пользователь с таким email не найден' });
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(user.id);
  db.prepare('INSERT INTO password_resets (user_id, code, expires_at, used) VALUES (?, ?, ?, 0)').run(user.id, code, expiresAt);

  logAction(user, 'Запрос восстановления пароля', 'auth', user.id, '');
  if (user.telegram_chat_id) {
    notifyTelegram(`🔐 Код восстановления пароля для ${user.email}: <b>${code}</b>`, user.telegram_chat_id);
  }

  res.json({
    message: 'Код восстановления создан и действует 15 минут',
    demo_code: code,
  });
});

// Установка нового пароля по коду
router.post('/reset', (req, res) => {
  const email = normalizeEmail(req.body.email);
  const code = String(req.body.code || '').trim();
  const password = String(req.body.password || '');

  if (password.length < 6) return res.status(400).json({ error: 'Пароль должен быть не короче 6 символов' });

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user) {
    logAction({ id: null, name: 'Гость' }, 'Неудачное восстановление пароля', 'auth', null, `Email: ${email || '—'} не найден`, 'error');
    return res.status(400).json({ error: 'Неверный email или код' });
  }

  const reset = db.prepare(
    'SELECT * FROM password_resets WHERE user_id = ? AND code = ? AND used = 0 ORDER BY id DESC LIMIT 1'
  ).get(user.id, code);

  if (!reset) {
    logAction(user, 'Неудачное восстановление пароля', 'auth', user.id, 'Неверный код восстановления', 'error');
    return res.status(400).json({ error: 'Неверный код восстановления' });
  }
  if (new Date(reset.expires_at).getTime() < Date.now()) {
    logAction(user, 'Неудачное восстановление пароля', 'auth', user.id, 'Срок действия кода истёк', 'error');
    return res.status(400).json({ error: 'Срок действия кода истёк. Запросите новый код' });
  }

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(password, 10), user.id);
  db.prepare('UPDATE password_resets SET used = 1 WHERE id = ?').run(reset.id);
  logAction(user, 'Восстановление пароля', 'auth', user.id, 'Пароль изменён по коду');

  res.json({ message: 'Пароль успешно изменён. Теперь можно войти' });
});

module.exports = router;
