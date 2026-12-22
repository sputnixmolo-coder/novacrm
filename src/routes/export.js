// Экспорт данных в Excel (.xlsx).
const express = require('express');
const ExcelJS = require('exceljs');
const { db, STATUSES, CLIENT_TYPES, PRIORITIES } = require('../db');
const { auth } = require('../auth');
const { canExport, onlyOwnDeals, logAction } = require('../helpers');

const router = express.Router();
router.use(auth);

const label = (list, key) => (list.find((item) => item.key === key) || {}).label || key || '';
const formatDate = (value) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('ru-RU');
};

function styleSheet(sheet) {
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };
  sheet.getRow(1).height = 22;
  sheet.getRow(1).alignment = { vertical: 'middle' };
  sheet.columns.forEach((column) => {
    let maxLength = 12;
    column.eachCell({ includeEmpty: true }, (cell) => {
      const len = String(cell.value == null ? '' : cell.value).length;
      if (len + 2 > maxLength) maxLength = len + 2;
    });
    column.width = Math.min(maxLength, 50);
  });
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
}

router.get('/:type', async (req, res, next) => {
  try {
    const type = req.params.type;
    if (!['clients', 'deals', 'tasks'].includes(type)) {
      return res.status(400).json({ error: 'Неизвестный тип экспорта' });
    }
    if (!canExport(req.user)) {
      return res.status(403).json({ error: 'Экспорт данных запрещён вашими правами доступа' });
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'CRM-система';
    workbook.created = new Date();
    const sheet = workbook.addWorksheet('Данные');
    let fileTitle = '';

    if (type === 'clients') {
      fileTitle = 'Клиенты';
      sheet.columns = [
        { header: 'ID', key: 'id' },
        { header: 'Клиент', key: 'name' },
        { header: 'Телефон', key: 'phone' },
        { header: 'Email', key: 'email' },
        { header: 'Тип клиента', key: 'type' },
        { header: 'Менеджер', key: 'manager_name' },
        { header: 'Комментарий', key: 'comment' },
        { header: 'Дата добавления', key: 'created_at' },
      ];
      const rows = db.prepare(
        'SELECT c.*, u.name AS manager_name FROM clients c LEFT JOIN users u ON u.id = c.manager_id ORDER BY c.id'
      ).all();
      for (const row of rows) {
        sheet.addRow({ ...row, type: label(CLIENT_TYPES, row.type), created_at: formatDate(row.created_at) });
      }
    }

    if (type === 'deals') {
      fileTitle = 'Сделки';
      sheet.columns = [
        { header: 'ID', key: 'id' },
        { header: 'Название сделки', key: 'title' },
        { header: 'Клиент', key: 'client_name' },
        { header: 'Сумма, ₸', key: 'amount' },
        { header: 'Ответственный менеджер', key: 'manager_name' },
        { header: 'Статус', key: 'status' },
        { header: 'Описание', key: 'description' },
        { header: 'Дата создания', key: 'created_at' },
      ];
      let sql = `SELECT d.*, c.name AS client_name, u.name AS manager_name
                 FROM deals d
                 LEFT JOIN clients c ON c.id = d.client_id
                 LEFT JOIN users u ON u.id = d.manager_id`;
      const params = [];
      if (onlyOwnDeals(req.user)) {
        sql += ' WHERE d.manager_id = ?';
        params.push(req.user.id);
      }
      sql += ' ORDER BY d.id';
      const rows = db.prepare(sql).all(...params);
      for (const row of rows) {
        sheet.addRow({ ...row, status: label(STATUSES, row.status), created_at: formatDate(row.created_at) });
      }
    }

    if (type === 'tasks') {
      fileTitle = 'Задачи';
      sheet.columns = [
        { header: 'ID', key: 'id' },
        { header: 'Задача', key: 'title' },
        { header: 'Описание', key: 'description' },
        { header: 'Исполнитель', key: 'assignee_name' },
        { header: 'Срок выполнения', key: 'due_date' },
        { header: 'Приоритет', key: 'priority' },
        { header: 'Статус', key: 'done_label' },
        { header: 'Дата создания', key: 'created_at' },
      ];
      const rows = db.prepare(
        'SELECT t.*, u.name AS assignee_name FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id ORDER BY t.id'
      ).all();
      for (const row of rows) {
        sheet.addRow({
          ...row,
          priority: label(PRIORITIES, row.priority),
          done_label: row.is_done ? 'Выполнена' : 'В работе',
          due_date: row.due_date ? row.due_date.split('-').reverse().join('.') : '',
          created_at: formatDate(row.created_at),
        });
      }
    }

    styleSheet(sheet);

    const buffer = await workbook.xlsx.writeBuffer();
    const fileName = `${type}_${new Date().toISOString().slice(0, 10)}.xlsx`;

    logAction(req.user, 'Экспорт в Excel', type, null, `Выгружен файл: ${fileTitle}`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(Buffer.from(buffer));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
