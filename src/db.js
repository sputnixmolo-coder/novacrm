// Подключение к базе данных SQLite и начальное заполнение базы.
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const os = require('node:os');
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');

// Папка для файла базы данных.
// На Vercel записывать можно только во временную папку /tmp, на обычном сервере — в папку data.
const dataDir = process.env.DATA_DIR || (process.env.VERCEL ? path.join(os.tmpdir(), 'novacrm-data') : path.join(__dirname, '..', 'data'));
fs.mkdirSync(dataDir, { recursive: true });

const db = new DatabaseSync(path.join(dataDir, 'crm.db'));
db.exec('PRAGMA foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'manager',
    is_active INTEGER NOT NULL DEFAULT 1,
    telegram_chat_id TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS password_resets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS clients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    type TEXT NOT NULL DEFAULT 'company',
    comment TEXT,
    manager_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT
  );

  CREATE TABLE IF NOT EXISTS interactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    type TEXT NOT NULL,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS deals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
    amount REAL NOT NULL DEFAULT 0,
    manager_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'new',
    description TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT,
    assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    due_date TEXT,
    priority TEXT NOT NULL DEFAULT 'medium',
    is_done INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    completed_at TEXT
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );

  CREATE TABLE IF NOT EXISTS logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    user_name TEXT,
    action TEXT NOT NULL,
    entity TEXT,
    entity_id INTEGER,
    details TEXT,
    ip TEXT,
    user_agent TEXT,
    status TEXT NOT NULL DEFAULT 'ok',
    created_at TEXT NOT NULL
  );
`);

// Миграция старых баз: в журнале появились IP-адрес, браузер и статус события
const logColumns = db.prepare('PRAGMA table_info(logs)').all().map((col) => col.name);
if (!logColumns.includes('ip')) db.exec('ALTER TABLE logs ADD COLUMN ip TEXT');
if (!logColumns.includes('user_agent')) db.exec('ALTER TABLE logs ADD COLUMN user_agent TEXT');
if (!logColumns.includes('status')) db.exec("ALTER TABLE logs ADD COLUMN status TEXT NOT NULL DEFAULT 'ok'");

// Справочники (используются и на сервере, и на сайте)
const STATUSES = [
  { key: 'new', label: 'Новый', color: '#2c5f8a' },
  { key: 'in_progress', label: 'В работе', color: '#b07a1f' },
  { key: 'negotiation', label: 'Переговоры', color: '#6a5a8c' },
  { key: 'won', label: 'Успешно завершена', color: '#2f7d4f' },
  { key: 'lost', label: 'Отменена', color: '#b23a3a' },
];

const CLIENT_TYPES = [
  { key: 'person', label: 'Частное лицо' },
  { key: 'company', label: 'Компания' },
  { key: 'ip', label: 'ИП' },
];

const PRIORITIES = [
  { key: 'low', label: 'Низкий' },
  { key: 'medium', label: 'Средний' },
  { key: 'high', label: 'Высокий' },
];

const INTERACTION_TYPES = [
  { key: 'call', label: 'Звонок' },
  { key: 'meeting', label: 'Встреча' },
  { key: 'email', label: 'Письмо' },
  { key: 'note', label: 'Заметка' },
];

function getSetting(key, fallback = '') {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, String(value));
}

// Настройки по умолчанию
const defaultJwtSecret = process.env.JWT_SECRET || (process.env.VERCEL ? 'novacrm-vercel-demo-secret-key-2026' : crypto.randomBytes(32).toString('hex'));
setSetting('jwt_secret', getSetting('jwt_secret') || defaultJwtSecret);
setSetting('manager_can_delete', getSetting('manager_can_delete', '0') || '0');
setSetting('manager_can_export', getSetting('manager_can_export', '1') || '1');
setSetting('manager_only_own_deals', getSetting('manager_only_own_deals', '0') || '0');
setSetting('telegram_bot_token', getSetting('telegram_bot_token', ''));
setSetting('telegram_chat_id', getSetting('telegram_chat_id', ''));

// ---------- Демонстрационные данные при первом запуске ----------
const usersCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
if (usersCount === 0) {
  seedDemoData();
}

function seedDemoData() {
  const now = new Date();
  const iso = (d) => d.toISOString();
  const daysAgo = (n) => iso(new Date(now.getTime() - n * 24 * 60 * 60 * 1000));
  const monthDay = (monthsAgo, day, hour = 12) => {
    const d = new Date(now.getFullYear(), now.getMonth() - monthsAgo, day, hour, 0, 0);
    return iso(d);
  };

  const insertUser = db.prepare(
    'INSERT INTO users (name, email, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)'
  );
  insertUser.run('Администратор', 'admin@crm.ru', bcrypt.hashSync('admin123', 10), 'admin', daysAgo(200));
  const annaId = Number(insertUser.run('Анна Смирнова', 'anna@crm.ru', bcrypt.hashSync('manager123', 10), 'manager', daysAgo(190)).lastInsertRowid);
  const ivanId = Number(insertUser.run('Иван Петров', 'ivan@crm.ru', bcrypt.hashSync('manager123', 10), 'manager', daysAgo(180)).lastInsertRowid);
  const adminId = 1;

  const insertClient = db.prepare(
    'INSERT INTO clients (name, phone, email, type, comment, manager_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const clients = [
    ['ТОО «Алмаз Трейд»', '+7 701 111 22 33', 'info@almaz-trade.kz', 'company', 'Крупный оптовый клиент, работаем с 2024 года.', annaId, daysAgo(150)],
    ['Сериков Данияр', '+7 705 222 33 44', 'daniyar.s@mail.kz', 'person', 'Покупает оборудование для дома.', ivanId, daysAgo(120)],
    ['ИП Нурланов А.Б.', '+7 777 333 44 55', 'nurlanov@bk.kz', 'ip', 'Магазин электроники в центре города.', annaId, daysAgo(95)],
    ['АО «КазСтройИнвест»', '+7 727 344 55 66', 'office@ksinvest.kz', 'company', 'Строительная компания, закупает материалы партиями.', ivanId, daysAgo(80)],
    ['Ахметова Айгуль', '+7 702 455 66 77', 'aigul.a@gmail.com', 'person', 'Рекомендация от постоянного клиента.', annaId, daysAgo(60)],
    ['ТОО «ТехноСнаб»', '+7 701 566 77 88', 'sales@technosnab.kz', 'company', 'Интересуются оптовыми поставками.', ivanId, daysAgo(45)],
    ['ИП Ким В.С.', '+7 747 677 88 99', 'kim.vs@mail.kz', 'ip', 'Небольшой бизнес, услуги по подписке.', annaId, daysAgo(30)],
    ['Жумабаев Ерлан', '+7 775 788 99 00', 'erlan.zh@inbox.kz', 'person', 'Повторное обращение после прошлой покупки.', ivanId, daysAgo(14)],
    ['ТОО «ФудЛогистик»', '+7 727 899 00 11', 'logistics@food.kz', 'company', 'Новый перспективный клиент.', annaId, daysAgo(5)],
  ];
  const clientIds = clients.map((c) => Number(insertClient.run(...c).lastInsertRowid));

  const insertInteraction = db.prepare(
    'INSERT INTO interactions (client_id, user_id, type, text, created_at) VALUES (?, ?, ?, ?, ?)'
  );
  insertInteraction.run(clientIds[0], annaId, 'call', 'Обсудили объёмы поставки на следующий квартал. Клиент доволен условиями.', daysAgo(20));
  insertInteraction.run(clientIds[0], adminId, 'meeting', 'Провели встречу в офисе, подписали дополнительное соглашение.', daysAgo(12));
  insertInteraction.run(clientIds[0], annaId, 'email', 'Отправила обновлённый прайс-лист.', daysAgo(4));
  insertInteraction.run(clientIds[1], ivanId, 'call', 'Уточнил характеристики товара, обещал подумать.', daysAgo(9));
  insertInteraction.run(clientIds[3], ivanId, 'meeting', 'Презентовали новую линейку продукции.', daysAgo(6));
  insertInteraction.run(clientIds[3], adminId, 'note', 'Клиент просит отсрочку платежа на 14 дней.', daysAgo(2));
  insertInteraction.run(clientIds[8], annaId, 'call', 'Первичный звонок, выяснили потребности.', daysAgo(4));

  const insertDeal = db.prepare(
    'INSERT INTO deals (title, client_id, amount, manager_id, status, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const deals = [
    ['Поставка офисной техники', 0, 180000, annaId, 'won', 'Партия из 10 комплектов.', monthDay(5, 8), monthDay(5, 8)],
    ['Ремонт серверной', 1, 95000, ivanId, 'won', 'Настройка и подключение оборудования.', monthDay(5, 17), monthDay(5, 17)],
    ['Закупка расходников', 2, 60000, annaId, 'lost', 'Клиент выбрал другого поставщика.', monthDay(5, 24), monthDay(5, 24)],
    ['Строительные материалы (партия №1)', 3, 240000, ivanId, 'won', 'Цемент, арматура, крепёж.', monthDay(4, 6), monthDay(4, 6)],
    ['Настройка CRM для отдела продаж', 4, 120000, annaId, 'won', 'Обучение сотрудников включено.', monthDay(4, 15), monthDay(4, 15)],
    ['Подписка на обслуживание', 5, 45000, ivanId, 'lost', 'Дорого по сравнению с аналогами.', monthDay(4, 26), monthDay(4, 26)],
    ['Комплексное оснащение офиса', 0, 310000, annaId, 'won', 'Мебель, техника, монтаж.', monthDay(3, 10), monthDay(3, 10)],
    ['Поставка кассового оборудования', 6, 150000, ivanId, 'won', 'Две кассы и фискальные накопители.', monthDay(3, 19), monthDay(3, 19)],
    ['Разовые услуги консультанта', 2, 80000, ivanId, 'lost', 'Отложили до следующего года.', monthDay(3, 27), monthDay(3, 27)],
    ['Материалы для второго объекта', 3, 420000, annaId, 'won', 'Крупный контракт по тендеру.', monthDay(2, 7), monthDay(2, 7)],
    ['Обслуживание техники (год)', 7, 200000, ivanId, 'won', 'Ежемесячные выезды инженера.', monthDay(2, 21), monthDay(2, 21)],
    ['Дооснащение склада', 1, 280000, annaId, 'won', 'Стеллажи и погрузочная техника.', monthDay(1, 5), monthDay(1, 5)],
    ['Пакет услуг «Бизнес»', 4, 175000, ivanId, 'won', 'Оплата за 6 месяцев.', monthDay(1, 14), monthDay(1, 14)],
    ['Поставка расходников (повтор)', 5, 90000, annaId, 'lost', 'Клиент ушёл к конкуренту.', monthDay(1, 23), monthDay(1, 23)],
    ['Годовой контракт на поставку', 6, 360000, annaId, 'won', 'Подписан договор на 12 месяцев.', monthDay(0, 2), monthDay(0, 2)],
    ['Услуги по настройке оборудования', 7, 130000, ivanId, 'won', 'Выезд и настройка на месте.', monthDay(0, 4), monthDay(0, 4)],
    ['Модернизация IT-инфраструктуры', 0, 250000, ivanId, 'in_progress', 'Идёт согласование технического задания.', monthDay(0, 3), daysAgo(3)],
    ['Поставка стройматериалов (этап 2)', 3, 540000, annaId, 'negotiation', 'Обсуждаем скидку за объём.', monthDay(0, 5), daysAgo(1)],
    ['Партия товаров для магазина', 2, 190000, ivanId, 'negotiation', 'Ждём решение по ассортименту.', monthDay(0, 6), daysAgo(2)],
    ['Персональный заказ', 4, 120000, annaId, 'new', 'Оставила заявку на сайте.', daysAgo(6), daysAgo(6)],
    ['Логистические услуги', 5, 300000, ivanId, 'new', 'Новое направление сотрудничества.', daysAgo(4), daysAgo(4)],
    ['Консультационное сопровождение', 1, 210000, annaId, 'in_progress', 'Заключаем договор.', daysAgo(8), daysAgo(2)],
  ];
  for (const [title, clientIndex, amount, managerId, status, description, createdAt, updatedAt] of deals) {
    insertDeal.run(title, clientIds[clientIndex], amount, managerId, status, description, createdAt, updatedAt);
  }

  const insertTask = db.prepare(
    'INSERT INTO tasks (title, description, assignee_id, due_date, priority, is_done, created_by, created_at, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const dateOnly = (offsetDays) => {
    const d = new Date(now.getTime() + offsetDays * 24 * 60 * 60 * 1000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const tasks = [
    ['Позвонить новому клиенту', 'Уточнить потребности и договориться о встрече.', annaId, dateOnly(1), 'high', 0, adminId, daysAgo(1), null],
    ['Подготовить коммерческое предложение', 'Для ТОО «ТехноСнаб»: рассчитать стоимость партии.', ivanId, dateOnly(-2), 'high', 0, adminId, daysAgo(4), null],
    ['Отправить договор на согласование', 'Проверить реквизиты и отправить юристу клиента.', annaId, dateOnly(3), 'medium', 0, adminId, daysAgo(2), null],
    ['Встреча с представителем компании', 'Обсудить этапы поставки стройматериалов.', ivanId, dateOnly(5), 'high', 0, adminId, daysAgo(1), null],
    ['Проверить оплату по счёту', 'Счёт №128 от ТОО «Алмаз Трейд».', annaId, dateOnly(-1), 'medium', 0, adminId, daysAgo(5), null],
    ['Обновить базу клиентов', 'Добавить новые контакты и исправить старые номера.', ivanId, dateOnly(7), 'low', 0, adminId, daysAgo(3), null],
    ['Согласовать скидку', 'Согласовано 5% для постоянного клиента.', annaId, dateOnly(-5), 'medium', 1, adminId, daysAgo(9), daysAgo(5)],
    ['Провести презентацию продукта', 'Презентация прошла успешно, клиент заинтересовался.', ivanId, dateOnly(-8), 'high', 1, adminId, daysAgo(14), daysAgo(7)],
    ['Напомнить клиенту о продлении', 'Продление договора обслуживания.', annaId, dateOnly(0), 'medium', 0, adminId, daysAgo(2), null],
    ['Собрать отзыв о работе', 'Попросить клиента оставить отзыв на сайте.', ivanId, dateOnly(10), 'low', 0, adminId, daysAgo(1), null],
  ];
  for (const t of tasks) insertTask.run(...t);

  const log = db.prepare('INSERT INTO logs (user_id, user_name, action, entity, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  log.run(adminId, 'Администратор', 'Создание системы', 'system', null, 'База данных создана и заполнена демонстрационными данными', iso(now));
}

module.exports = {
  db,
  getSetting,
  setSetting,
  STATUSES,
  CLIENT_TYPES,
  PRIORITIES,
  INTERACTION_TYPES,
};
