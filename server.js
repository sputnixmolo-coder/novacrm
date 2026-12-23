// Точка входа: запуск веб-сервера CRM-системы.
const path = require('node:path');
const express = require('express');

const { requestContext } = require('./src/helpers');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '1mb' }));

// Запоминаем запрос, чтобы журнал действий мог указать IP и браузер
app.use((req, res, next) => requestContext.run({ req }, next));

// Раздача файлов сайта (HTML, CSS, JS, картинки)
app.use(express.static(path.join(__dirname, 'public')));

// API
app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/clients', require('./src/routes/clients'));
app.use('/api/deals', require('./src/routes/deals'));
app.use('/api/tasks', require('./src/routes/tasks'));
app.use('/api/users', require('./src/routes/users'));
app.use('/api/settings', require('./src/routes/settings'));
app.use('/api/analytics', require('./src/routes/analytics'));
app.use('/api/export', require('./src/routes/export'));
app.use('/api/logs', require('./src/routes/logs'));

// Неизвестные адреса API возвращают ошибку в формате JSON
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Адрес API не найден' });
});

// Все остальные адреса открывают главную страницу сайта
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Общий обработчик ошибок
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Внутренняя ошибка сервера' });
});

// Локальный запуск: слушаем порт. На Vercel приложение экспортируется как serverless-функция.
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`CRM-система запущена: http://localhost:${PORT}`);
  });
}

module.exports = app;
