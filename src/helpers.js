// Вспомогательные функции: журнал действий, Telegram-уведомления, проверка прав.
const { db, getSetting } = require('./db');

// Записать действие пользователя в журнал
function logAction(user, action, entity = null, entityId = null, details = '') {
  try {
    db.prepare(
      'INSERT INTO logs (user_id, user_name, action, entity, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(
      user ? user.id : null,
      user ? user.name : 'Система',
      action,
      entity,
      entityId,
      details || '',
      new Date().toISOString()
    );
  } catch (err) {
    console.error('Не удалось записать действие в журнал:', err.message);
  }
}

// Отправить сообщение в Telegram. Если токен не настроен — просто ничего не делаем.
async function sendTelegram(text, chatId = null) {
  const token = getSetting('telegram_bot_token');
  const target = chatId || getSetting('telegram_chat_id');
  if (!token || !target) return { ok: false, error: 'Telegram не настроен (укажите токен бота и chat id в админ-панели)' };

  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: target, text, parse_mode: 'HTML' }),
    });
    const data = await response.json();
    if (!data.ok) return { ok: false, error: data.description || 'Ошибка Telegram API' };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: 'Нет связи с Telegram: ' + err.message };
  }
}

// Уведомление не должно ломать основную операцию, поэтому ошибки только пишем в консоль
function notifyTelegram(text, chatId = null) {
  sendTelegram(text, chatId).catch((err) => console.error('Telegram:', err.message));
}

function canDelete(user) {
  if (user.role === 'admin') return true;
  return getSetting('manager_can_delete', '0') === '1';
}

function canExport(user) {
  if (user.role === 'admin') return true;
  return getSetting('manager_can_export', '1') === '1';
}

function onlyOwnDeals(user) {
  if (user.role === 'admin') return false;
  return getSetting('manager_only_own_deals', '0') === '1';
}

function permissionsFor(user) {
  return {
    canDelete: canDelete(user),
    canExport: canExport(user),
    onlyOwnDeals: onlyOwnDeals(user),
  };
}

// Простая проверка email
function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || ''));
}

module.exports = {
  logAction,
  sendTelegram,
  notifyTelegram,
  canDelete,
  canExport,
  onlyOwnDeals,
  permissionsFor,
  isValidEmail,
};
