// Аналитика и статистика для панели управления.
const express = require('express');
const { db, STATUSES } = require('../db');
const { auth } = require('../auth');

const router = express.Router();
router.use(auth);

const ACTIVE_STATUSES = ['new', 'in_progress', 'negotiation'];

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

router.get('/', (req, res) => {
  const clientsCount = db.prepare('SELECT COUNT(*) AS count FROM clients').get().count;

  const deals = db.prepare(
    'SELECT d.*, u.name AS manager_name FROM deals d LEFT JOIN users u ON u.id = d.manager_id'
  ).all();
  const tasks = db.prepare(
    'SELECT t.*, u.name AS assignee_name FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id'
  ).all();

  const activeDeals = deals.filter((d) => ACTIVE_STATUSES.includes(d.status));
  const wonDeals = deals.filter((d) => d.status === 'won');

  const sum = (list) => list.reduce((total, d) => total + Number(d.amount || 0), 0);

  // Продажи по месяцам за последние 6 месяцев (сумма успешно завершённых сделок)
  const months = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({
      key: monthKey(d),
      label: d.toLocaleString('ru-RU', { month: 'short' }).replace('.', '') + ' ' + d.getFullYear(),
      sum: 0,
      count: 0,
    });
  }
  for (const deal of wonDeals) {
    const key = monthKey(new Date(deal.created_at));
    const month = months.find((m) => m.key === key);
    if (month) {
      month.sum += Number(deal.amount || 0);
      month.count += 1;
    }
  }

  // Эффективность менеджеров
  const managersMap = new Map();
  for (const deal of deals) {
    const id = deal.manager_id || 0;
    if (!managersMap.has(id)) {
      managersMap.set(id, {
        id,
        name: deal.manager_name || 'Не назначен',
        totalDeals: 0,
        activeDeals: 0,
        wonDeals: 0,
        wonSum: 0,
        tasksTotal: 0,
        tasksDone: 0,
      });
    }
    const m = managersMap.get(id);
    m.totalDeals += 1;
    if (ACTIVE_STATUSES.includes(deal.status)) m.activeDeals += 1;
    if (deal.status === 'won') {
      m.wonDeals += 1;
      m.wonSum += Number(deal.amount || 0);
    }
  }
  for (const task of tasks) {
    const id = task.assignee_id || 0;
    if (!managersMap.has(id)) {
      managersMap.set(id, {
        id,
        name: task.assignee_name || 'Не назначен',
        totalDeals: 0,
        activeDeals: 0,
        wonDeals: 0,
        wonSum: 0,
        tasksTotal: 0,
        tasksDone: 0,
      });
    }
    const m = managersMap.get(id);
    m.tasksTotal += 1;
    if (task.is_done) m.tasksDone += 1;
  }
  const managers = Array.from(managersMap.values())
    .map((m) => ({
      ...m,
      conversion: m.totalDeals ? Math.round((m.wonDeals / m.totalDeals) * 100) : 0,
    }))
    .sort((a, b) => b.wonSum - a.wonSum);

  // Распределение сделок по статусам
  const statusCounts = STATUSES.map((s) => {
    const list = deals.filter((d) => d.status === s.key);
    return { key: s.key, label: s.label, color: s.color, count: list.length, sum: sum(list) };
  });

  res.json({
    clientsCount,
    dealsCount: deals.length,
    activeDealsCount: activeDeals.length,
    activeDealsSum: sum(activeDeals),
    totalDealsSum: sum(deals),
    wonDealsCount: wonDeals.length,
    wonDealsSum: sum(wonDeals),
    conversion: deals.length ? Math.round((wonDeals.length / deals.length) * 100) : 0,
    tasksTotal: tasks.length,
    tasksDone: tasks.filter((t) => t.is_done).length,
    monthlySales: months,
    managers,
    statusCounts,
  });
});

module.exports = router;
