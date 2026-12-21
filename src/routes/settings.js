// Настройки системы: права доступа менеджеров и Telegram (только администратор).
const express = require('express');
const { getSetting, setSetting } = require('../db');
const { auth, adminOnly } = require('../auth');
const { logAction, sendTelegram } = require('../helpers');

const router = express.Router();
router.use(auth, adminOnly);

const BOOL_KEYS = ['manager_can_delete', 'manager_can_export', 'manager_only_own_deals'];
const TEXT_KEYS = ['telegram_bot_token', 'telegram_chat_id'];

const KEY_LABELS = {
  manager_can_delete: 'Менеджеры могут удалять клиентов и сделки',
  manager_can_export: 'Менеджеры могут экспортировать данные в Excel',
  manager_only_own_deals: 'Менеджер видит только свои сделки',
  telegram_bot_token: 'Токен Telegram-бота',
  telegram_chat_id: 'Chat ID для уведомлений',
};

function currentSettings() {
  const result = {};
  for (const key of BOOL_KEYS) result[key] = getSetting(key, '0') === '1';
  for (const key of TEXT_KEYS) result[key] = getSetting(key, '');
  return result;
}

router.get('/', (req, res) => {
  res.json(currentSettings());
});

router.put('/', (req, res) => {
  const changed = [];

  for (const key of BOOL_KEYS) {
    if (req.body[key] !== undefined) {
      const value = req.body[key] === true || req.body[key] === '1' || req.body[key] === 1 ? '1' : '0';
      if (getSetting(key, '') !== value) changed.push(key);
      setSetting(key, value);
    }
  }
  for (const key of TEXT_KEYS) {
    if (req.body[key] !== undefined) {
      const value = String(req.body[key] || '').trim();
      if (getSetting(key, '') !== value) changed.push(key);
      setSetting(key, value);
    }
  }

  if (changed.length) {
    logAction(req.user, 'Изменение настроек', 'settings', null, changed.map((k) => KEY_LABELS[k] || k).join('; '));
  }
  res.json(currentSettings());
});

// Отправить тестовое сообщение в Telegram с текущими настройками
router.post('/telegram-test', async (req, res) => {
  const result = await sendTelegram('✅ Тестовое сообщение из CRM-системы. Уведомления работают!');
  if (!result.ok) return res.status(400).json({ error: result.error });
  logAction(req.user, 'Проверка Telegram', 'settings', null, 'Отправлено тестовое сообщение');
  res.json({ message: 'Тестовое сообщение отправлено в Telegram' });
});

module.exports = router;
