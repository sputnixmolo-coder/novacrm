// Журнал действий пользователей (только администратор).
const express = require('express');
const { db } = require('../db');
const { auth, adminOnly } = require('../auth');

const router = express.Router();
router.use(auth, adminOnly);

router.get('/', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 200, 500);
  const search = String(req.query.search || '').trim();

  let sql = 'SELECT * FROM logs';
  const params = [];
  if (search) {
    sql += ' WHERE user_name LIKE ? OR action LIKE ? OR details LIKE ?';
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }
  sql += ' ORDER BY id DESC LIMIT ?';
  params.push(limit);

  res.json(db.prepare(sql).all(...params));
});

module.exports = router;
