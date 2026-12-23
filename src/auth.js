// Проверка входа: читаем токен из заголовка Authorization и находим пользователя в базе.
const jwt = require('jsonwebtoken');
const { db, getSetting } = require('./db');
const { logAction } = require('./helpers');

function createToken(user) {
  return jwt.sign({ id: user.id }, getSetting('jwt_secret'), { expiresIn: '7d' });
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    is_active: user.is_active,
    telegram_chat_id: user.telegram_chat_id || '',
    created_at: user.created_at,
  };
}

function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Требуется вход в систему' });

  try {
    const payload = jwt.verify(token, getSetting('jwt_secret'));
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.id);
    if (!user) return res.status(401).json({ error: 'Пользователь не найден' });
    if (!user.is_active) return res.status(403).json({ error: 'Ваша учётная запись заблокирована администратором' });
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Сессия истекла. Войдите в систему заново' });
  }
}

function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') {
    // Менеджер пытается открыть админский раздел — записываем в журнал безопасности
    logAction(req.user, 'Доступ запрещён', 'security', null, `${req.method} ${req.originalUrl}`, 'warning');
    return res.status(403).json({ error: 'Доступно только администратору' });
  }
  next();
}

module.exports = { createToken, publicUser, auth, adminOnly };
