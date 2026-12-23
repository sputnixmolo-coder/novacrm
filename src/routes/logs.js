// Журнал действий пользователей (только администратор).
// Хранит входы, выходы, ошибки входа, изменения данных и попытки открыть чужой раздел.
const express = require('express');
const { db } = require('../db');
const { auth, adminOnly } = require('../auth');

const router = express.Router();
router.use(auth, adminOnly);

// Группы событий для фильтра на сайте
const CATEGORIES = {
  auth: `(entity = 'auth' OR action IN ('Вход в систему', 'Выход из системы', 'Регистрация',
    'Запрос восстановления пароля', 'Восстановление пароля', 'Неудачный вход',
    'Вход заблокирован', 'Неудачное восстановление пароля'))`,
  security: `(status <> 'ok' OR action IN ('Доступ запрещён', 'Блокировка пользователя',
    'Разблокировка пользователя', 'Изменение роли', 'Удаление пользователя',
    'Восстановление пароля', 'Изменение настроек'))`,
  data: `(entity IN ('client', 'deal', 'task', 'export') OR action IN ('Добавление клиента',
    'Редактирование клиента', 'Удаление клиента', 'История взаимодействий',
    'Создание сделки', 'Редактирование сделки', 'Изменение статуса сделки', 'Удаление сделки',
    'Создание задачи', 'Редактирование задачи', 'Выполнение задачи', 'Возврат задачи в работу',
    'Удаление задачи', 'Экспорт в Excel'))`,
  admin: `((entity IN ('user', 'settings') AND action <> 'Регистрация') OR action IN ('Создание пользователя',
    'Изменение роли', 'Блокировка пользователя', 'Разблокировка пользователя',
    'Изменение данных пользователя', 'Удаление пользователя', 'Изменение настроек',
    'Проверка Telegram'))`,
};

router.get('/', (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 500);
  const search = String(req.query.search || '').trim();
  const category = String(req.query.category || '').trim();

  const clauses = [];
  const params = [];

  if (search) {
    clauses.push('(user_name LIKE ? OR action LIKE ? OR details LIKE ? OR ip LIKE ?)');
    const like = `%${search}%`;
    params.push(like, like, like, like);
  }

  if (category && category !== 'all' && CATEGORIES[category]) {
    clauses.push(CATEGORIES[category]);
  }

  // from / to приходят в формате ISO (браузер сам переводит дату в UTC)
  const from = String(req.query.from || '').trim();
  const to = String(req.query.to || '').trim();
  if (from && !Number.isNaN(Date.parse(from))) {
    clauses.push('created_at >= ?');
    params.push(new Date(from).toISOString());
  }
  if (to && !Number.isNaN(Date.parse(to))) {
    clauses.push('created_at <= ?');
    params.push(new Date(to).toISOString());
  }

  let sql = 'SELECT * FROM logs';
  if (clauses.length) sql += ' WHERE ' + clauses.join(' AND ');
  sql += ' ORDER BY id DESC LIMIT ?';
  params.push(limit);

  res.json(db.prepare(sql).all(...params));
});

module.exports = router;
