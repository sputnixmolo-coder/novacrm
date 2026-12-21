// Раздел «Задачи»: список задач, фильтры, выполнение, просроченные задачи.
import { api, downloadFile } from '../api.js';
import {
  icon, esc, avatar, formatDateOnly, formatDateTime, priorityBadge,
  toast, openModal, confirmDialog, loaderHtml, emptyHtml,
} from '../ui.js';
import { PRIORITIES } from '../constants.js';

const filters = { filter: 'all', assignee_id: '' };

const FILTERS = [
  { key: 'all', label: 'Все' },
  { key: 'active', label: 'Активные' },
  { key: 'overdue', label: 'Просроченные' },
  { key: 'done', label: 'Выполненные' },
];

export async function renderTasks(page, ctx) {
  const canExport = ctx.state.permissions.canExport;
  const assigneeOptions = ctx.state.users
    .map((u) => `<option value="${u.id}" ${String(filters.assignee_id) === String(u.id) ? 'selected' : ''}>${esc(u.name)}</option>`)
    .join('');

  page.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Задачи</h2>
        <p class="page-sub">Контролируйте сроки и приоритеты: просроченные задачи подсвечиваются красным</p>
      </div>
      <div class="page-actions">
        ${canExport ? `<button class="btn btn-secondary" id="export-btn" type="button">${icon('download', 16)} Экспорт в Excel</button>` : ''}
        <button class="btn btn-primary" id="add-btn" type="button">${icon('plus', 17)} Новая задача</button>
      </div>
    </div>
    <div class="toolbar">
      <div class="pills" id="filter-pills">
        ${FILTERS.map((f) => `<button class="pill ${filters.filter === f.key ? 'active' : ''}" data-filter="${f.key}" type="button">${esc(f.label)}</button>`).join('')}
      </div>
      <select class="select" id="assignee-filter" style="width:auto;min-width:190px">
        <option value="">Все исполнители</option>
        ${assigneeOptions}
      </select>
    </div>
    <div class="card" id="tasks-card">${loaderHtml()}</div>`;

  const listEl = page.querySelector('#tasks-card');
  let tasks = [];

  async function load() {
    listEl.innerHTML = loaderHtml();
    const params = new URLSearchParams();
    params.set('filter', filters.filter);
    if (filters.assignee_id) params.set('assignee_id', filters.assignee_id);
    tasks = await api('/tasks?' + params.toString());
    renderList();
  }

  function renderList() {
    if (!tasks.length) {
      const titles = {
        all: ['Задач пока нет', 'Создайте первую задачу и назначьте исполнителя'],
        active: ['Нет активных задач', 'Все задачи выполнены — отличная работа!'],
        overdue: ['Просроченных задач нет', 'Все задачи выполняются в срок'],
        done: ['Выполненных задач пока нет', 'Отметьте задачу выполненной, и она появится здесь'],
      };
      const [title, text] = titles[filters.filter] || titles.all;
      listEl.innerHTML = emptyHtml({
        iconName: 'tasks',
        title,
        text,
        actionHtml: filters.filter === 'all' ? `<button class="btn btn-primary" id="empty-add" type="button">${icon('plus', 16)} Новая задача</button>` : '',
      });
      const emptyAdd = listEl.querySelector('#empty-add');
      if (emptyAdd) emptyAdd.addEventListener('click', () => openTaskForm(null, ctx, load));
      return;
    }

    listEl.innerHTML = `
      <div class="task-list">
        ${tasks.map((t) => `
          <div class="task-item ${t.is_done ? 'done' : ''} ${t.is_overdue ? 'overdue' : ''}">
            <button class="task-check" data-toggle="${t.id}" type="button" title="${t.is_done ? 'Вернуть в работу' : 'Отметить выполненной'}">${icon('check', 14)}</button>
            <div class="task-main">
              <div class="task-title">${esc(t.title)}</div>
              ${t.description ? `<div class="task-desc">${esc(t.description)}</div>` : ''}
              <div class="task-meta">
                ${t.assignee_name ? `<span class="meta">${avatar(t.assignee_name, t.assignee_id, 'avatar-sm')} ${esc(t.assignee_name)}</span>` : '<span class="meta">Исполнитель не назначен</span>'}
                <span class="meta">${icon('calendar', 14)} ${t.due_date ? formatDateOnly(t.due_date) : 'Без срока'}</span>
                ${priorityBadge(t.priority)}
                ${t.is_overdue ? `<span class="badge badge-danger">${icon('alert', 12)} Просрочено</span>` : ''}
                ${t.is_done && t.completed_at ? `<span class="meta">${icon('checkCircle', 14)} Выполнена ${formatDateTime(t.completed_at)}</span>` : ''}
              </div>
            </div>
            <div class="task-actions">
              <button class="btn btn-secondary btn-icon btn-sm" data-edit="${t.id}" type="button" title="Редактировать">${icon('edit', 15)}</button>
              <button class="btn btn-danger-soft btn-icon btn-sm" data-delete="${t.id}" type="button" title="Удалить">${icon('trash', 15)}</button>
            </div>
          </div>`).join('')}
      </div>`;
  }

  listEl.addEventListener('click', async (e) => {
    const toggleBtn = e.target.closest('[data-toggle]');
    if (toggleBtn) {
      const task = tasks.find((t) => t.id === Number(toggleBtn.dataset.toggle));
      if (!task) return;
      try {
        await api(`/tasks/${task.id}/done`, { method: 'PATCH', body: { is_done: !task.is_done } });
        toast(task.is_done ? 'Задача возвращена в работу' : 'Задача выполнена!');
        load();
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }

    const editBtn = e.target.closest('[data-edit]');
    if (editBtn) {
      const task = tasks.find((t) => t.id === Number(editBtn.dataset.edit));
      if (task) openTaskForm(task, ctx, load);
      return;
    }

    const deleteBtn = e.target.closest('[data-delete]');
    if (deleteBtn) {
      const task = tasks.find((t) => t.id === Number(deleteBtn.dataset.delete));
      if (!task) return;
      const ok = await confirmDialog({
        title: 'Удалить задачу?',
        text: `Задача «${task.title}» будет удалена без возможности восстановления.`,
        confirmText: 'Удалить',
      });
      if (!ok) return;
      try {
        await api('/tasks/' + task.id, { method: 'DELETE' });
        toast('Задача удалена');
        load();
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  });

  page.querySelector('#filter-pills').addEventListener('click', (e) => {
    const pill = e.target.closest('[data-filter]');
    if (!pill) return;
    filters.filter = pill.dataset.filter;
    page.querySelectorAll('#filter-pills .pill').forEach((p) => p.classList.toggle('active', p === pill));
    load().catch((err) => toast(err.message, 'error'));
  });

  page.querySelector('#assignee-filter').addEventListener('change', (e) => {
    filters.assignee_id = e.target.value;
    load().catch((err) => toast(err.message, 'error'));
  });

  page.querySelector('#add-btn').addEventListener('click', () => openTaskForm(null, ctx, load));

  const exportBtn = page.querySelector('#export-btn');
  if (exportBtn) {
    exportBtn.addEventListener('click', async () => {
      try {
        await downloadFile('/export/tasks', 'tasks.xlsx');
        toast('Файл Excel скачан');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  await load();
}

/* ---------- Форма добавления / редактирования задачи ---------- */
function openTaskForm(task, ctx, onDone) {
  const isEdit = !!task;
  const assigneeOptions = ctx.state.users
    .map((u) => `<option value="${u.id}" ${(task ? task.assignee_id : ctx.state.user.id) === u.id ? 'selected' : ''}>${esc(u.name)}</option>`)
    .join('');
  const priorityOptions = PRIORITIES
    .map((p) => `<option value="${p.key}" ${(task ? task.priority : 'medium') === p.key ? 'selected' : ''}>${esc(p.label)}</option>`)
    .join('');

  const body = `
    <form id="task-form" novalidate>
      <div class="form-error"></div>
      <label class="field">
        <span>Название задачи <b class="req">*</b></span>
        <input class="input" name="title" type="text" placeholder="Например, Позвонить новому клиенту" value="${esc(task ? task.title : '')}" required>
      </label>
      <label class="field">
        <span>Описание</span>
        <textarea class="textarea" name="description" placeholder="Что нужно сделать и какие детали важны">${esc(task ? task.description || '' : '')}</textarea>
      </label>
      <div class="form-grid">
        <label class="field">
          <span>Ответственный исполнитель</span>
          <select class="select" name="assignee_id">${assigneeOptions}</select>
        </label>
        <label class="field">
          <span>Срок выполнения</span>
          <input class="input" name="due_date" type="date" value="${esc(task && task.due_date ? task.due_date : '')}">
        </label>
        <label class="field" style="margin-bottom:0">
          <span>Приоритет</span>
          <select class="select" name="priority">${priorityOptions}</select>
        </label>
      </div>
    </form>`;

  openModal({
    title: isEdit ? 'Редактирование задачи' : 'Новая задача',
    body,
    footer: `
      <button class="btn btn-secondary" data-close type="button">Отмена</button>
      <button class="btn btn-primary" id="save-task" type="button">${isEdit ? 'Сохранить изменения' : 'Создать задачу'}</button>`,
    onMount({ el, close }) {
      const form = el.querySelector('#task-form');
      const fields = form.elements;
      const errorBox = form.querySelector('.form-error');
      const saveBtn = el.querySelector('#save-task');

      async function save() {
        errorBox.classList.remove('show');
        const data = {
          title: fields.title.value.trim(),
          description: fields.description.value.trim(),
          assignee_id: fields.assignee_id.value ? Number(fields.assignee_id.value) : null,
          due_date: fields.due_date.value || null,
          priority: fields.priority.value,
        };

        saveBtn.disabled = true;
        try {
          if (isEdit) {
            await api('/tasks/' + task.id, { method: 'PUT', body: data });
            toast('Задача обновлена');
          } else {
            await api('/tasks', { method: 'POST', body: data });
            toast('Задача создана');
          }
          close();
          await onDone();
        } catch (err) {
          errorBox.textContent = err.message;
          errorBox.classList.add('show');
          saveBtn.disabled = false;
        }
      }

      saveBtn.addEventListener('click', save);
      form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
      fields.title.focus();
    },
  });
}
