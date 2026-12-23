// Раздел «Администрирование»: пользователи, права доступа, Telegram, журнал действий.
import { api } from '../api.js';
import {
  icon, esc, avatar, formatDate, formatDateTime, toast, openModal, confirmDialog, loaderHtml, emptyHtml,
} from '../ui.js';

let activeTab = 'users';

const TABS = [
  { key: 'users', label: 'Пользователи', iconName: 'users' },
  { key: 'access', label: 'Права доступа', iconName: 'lock' },
  { key: 'telegram', label: 'Telegram', iconName: 'send' },
  { key: 'logs', label: 'Журнал действий', iconName: 'history' },
];

export async function renderAdmin(page, ctx) {
  page.innerHTML = `
    <div class="page-head">
      <p class="page-sub">Управление пользователями, правами доступа и уведомлениями</p>
    </div>
    <div class="tabs" id="admin-tabs">
      ${TABS.map((t) => `<button class="tab ${activeTab === t.key ? 'active' : ''}" data-tab="${t.key}" type="button">${icon(t.iconName, 16)} ${esc(t.label)}</button>`).join('')}
    </div>
    <div id="admin-content"></div>`;

  const content = page.querySelector('#admin-content');

  page.querySelector('#admin-tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tab]');
    if (!tab || tab.dataset.tab === activeTab) return;
    activeTab = tab.dataset.tab;
    page.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === tab));
    renderTab();
  });

  async function renderTab() {
    content.innerHTML = loaderHtml();
    try {
      if (activeTab === 'users') await renderUsersTab(content, ctx);
      if (activeTab === 'access') await renderAccessTab(content, ctx);
      if (activeTab === 'telegram') await renderTelegramTab(content);
      if (activeTab === 'logs') await renderLogsTab(content);
    } catch (err) {
      content.innerHTML = `<div class="card"><div class="error-state"><p>${esc(err.message)}</p></div></div>`;
    }
  }

  await renderTab();
}

/* ---------- Вкладка «Пользователи» ---------- */
async function renderUsersTab(content, ctx) {
  const users = await api('/users');

  content.innerHTML = `
    <div class="toolbar">
      <div class="page-sub" style="flex:1">Всего пользователей: <b>${users.length}</b></div>
      <button class="btn btn-primary" id="add-user-btn" type="button">${icon('userPlus', 17)} Добавить пользователя</button>
    </div>
    <div class="card">
      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr>
              <th>Пользователь</th>
              <th>Роль</th>
              <th>Статус</th>
              <th class="hide-sm">Дата регистрации</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${users.map((u) => {
              const self = u.id === ctx.state.user.id;
              return `
                <tr>
                  <td>
                    <div class="cell-user">
                      ${avatar(u.name, u.id)}
                      <div>
                        <div class="cell-main">${esc(u.name)} ${self ? '<span class="badge badge-neutral">Это вы</span>' : ''}</div>
                        <div class="cell-sub">${esc(u.email)}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <select class="select" data-role="${u.id}" style="width:auto;min-width:165px" ${self ? 'disabled title="Нельзя изменить роль самому себе"' : ''}>
                      <option value="manager" ${u.role === 'manager' ? 'selected' : ''}>Менеджер</option>
                      <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Администратор</option>
                    </select>
                  </td>
                  <td>
                    ${u.is_active
                      ? '<span class="badge badge-success"><span class="dot"></span>Активен</span>'
                      : '<span class="badge badge-danger"><span class="dot"></span>Заблокирован</span>'}
                  </td>
                  <td class="num hide-sm">${formatDate(u.created_at)}</td>
                  <td>
                    <div class="cell-actions">
                      ${self ? '' : `
                        <button class="btn btn-secondary btn-sm" data-toggle-active="${u.id}" type="button" title="${u.is_active ? 'Заблокировать вход' : 'Разрешить вход'}">
                          ${icon(u.is_active ? 'lock' : 'unlock', 15)} <span class="hide-sm">${u.is_active ? 'Заблокировать' : 'Разблокировать'}</span>
                        </button>
                        <button class="btn btn-danger-soft btn-icon btn-sm" data-delete-user="${u.id}" type="button" title="Удалить">${icon('trash', 15)}</button>`}
                    </div>
                  </td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>`;

  const refresh = () => renderUsersTab(content, ctx);

  content.querySelector('#add-user-btn').addEventListener('click', () => openUserForm(ctx, refresh));

  // Смена роли
  content.querySelectorAll('[data-role]').forEach((select) => {
    select.addEventListener('change', async () => {
      const id = Number(select.dataset.role);
      try {
        await api('/users/' + id, { method: 'PUT', body: { role: select.value } });
        toast(select.value === 'admin' ? 'Пользователь назначен администратором' : 'Пользователь назначен менеджером');
        await ctx.refreshUsers();
        refresh();
      } catch (err) {
        toast(err.message, 'error');
        refresh();
      }
    });
  });

  // Блокировка / разблокировка
  content.querySelectorAll('[data-toggle-active]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const user = users.find((u) => u.id === Number(btn.dataset.toggleActive));
      if (!user) return;
      try {
        await api('/users/' + user.id, { method: 'PUT', body: { is_active: !user.is_active } });
        toast(user.is_active ? 'Пользователь заблокирован' : 'Пользователь разблокирован');
        await ctx.refreshUsers();
        refresh();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });

  // Удаление пользователя
  content.querySelectorAll('[data-delete-user]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const user = users.find((u) => u.id === Number(btn.dataset.deleteUser));
      if (!user) return;
      const ok = await confirmDialog({
        title: 'Удалить пользователя?',
        text: `Пользователь «${user.name}» (${user.email}) будет удалён. Его сделки и задачи останутся в системе, но без ответственного.`,
        confirmText: 'Удалить',
      });
      if (!ok) return;
      try {
        await api('/users/' + user.id, { method: 'DELETE' });
        toast('Пользователь удалён');
        await ctx.refreshUsers();
        refresh();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });
}

function openUserForm(ctx, onDone) {
  const body = `
    <form id="user-form" novalidate>
      <div class="form-error"></div>
      <label class="field">
        <span>Имя и фамилия <b class="req">*</b></span>
        <input class="input" name="name" type="text" placeholder="Например, Ольга Иванова" required>
      </label>
      <label class="field">
        <span>Email <b class="req">*</b></span>
        <input class="input" name="email" type="email" placeholder="user@example.com" required>
      </label>
      <div class="form-grid">
        <label class="field">
          <span>Пароль <b class="req">*</b></span>
          <input class="input" name="password" type="password" placeholder="Минимум 6 символов" autocomplete="new-password" required>
        </label>
        <label class="field">
          <span>Роль</span>
          <select class="select" name="role">
            <option value="manager">Менеджер</option>
            <option value="admin">Администратор</option>
          </select>
        </label>
      </div>
    </form>`;

  openModal({
    title: 'Новый пользователь',
    body,
    footer: `
      <button class="btn btn-secondary" data-close type="button">Отмена</button>
      <button class="btn btn-primary" id="save-user" type="button">Создать пользователя</button>`,
    onMount({ el, close }) {
      const form = el.querySelector('#user-form');
      const fields = form.elements;
      const errorBox = form.querySelector('.form-error');
      const saveBtn = el.querySelector('#save-user');

      async function save() {
        errorBox.classList.remove('show');
        saveBtn.disabled = true;
        try {
          await api('/users', {
            method: 'POST',
            body: {
              name: fields.name.value.trim(),
              email: fields.email.value.trim(),
              password: fields.password.value,
              role: fields.role.value,
            },
          });
          toast('Пользователь создан');
          close();
          await ctx.refreshUsers();
          await onDone();
        } catch (err) {
          errorBox.textContent = err.message;
          errorBox.classList.add('show');
          saveBtn.disabled = false;
        }
      }

      saveBtn.addEventListener('click', save);
      form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
      fields.name.focus();
    },
  });
}

/* ---------- Вкладка «Права доступа» ---------- */
async function renderAccessTab(content, ctx) {
  const settings = await api('/settings');

  const rows = [
    {
      key: 'manager_can_delete',
      title: 'Удаление клиентов и сделок',
      desc: 'Если выключено, менеджеры не смогут удалять клиентов и сделки — это сможет делать только администратор.',
    },
    {
      key: 'manager_can_export',
      title: 'Экспорт данных в Excel',
      desc: 'Разрешает менеджерам скачивать списки клиентов, сделок и задач в формате Excel.',
    },
    {
      key: 'manager_only_own_deals',
      title: 'Менеджер видит только свои сделки',
      desc: 'Если включено, менеджер видит и редактирует только те сделки, где он назначен ответственным (список, Kanban-доска, экспорт).',
    },
  ];

  content.innerHTML = `
    <div class="card">
      <div class="card-head"><h3>Права доступа менеджеров</h3></div>
      <div class="card-body">
        <div class="info-box" style="margin-bottom:18px">
          Администратор всегда имеет полный доступ ко всем разделам и функциям. Настройки ниже ограничивают только пользователей с ролью «Менеджер». Изменения сохраняются сразу.
        </div>
        ${rows.map((row) => `
          <div class="switch-row">
            <div>
              <div class="switch-title">${esc(row.title)}</div>
              <div class="switch-desc">${esc(row.desc)}</div>
            </div>
            <label class="switch" title="Включить или выключить">
              <input type="checkbox" data-setting="${row.key}" ${settings[row.key] ? 'checked' : ''}>
              <span class="switch-track"></span>
            </label>
          </div>`).join('')}
      </div>
    </div>`;

  content.querySelectorAll('[data-setting]').forEach((checkbox) => {
    checkbox.addEventListener('change', async () => {
      try {
        await api('/settings', { method: 'PUT', body: { [checkbox.dataset.setting]: checkbox.checked } });
        await ctx.refreshPermissions();
        toast('Права доступа обновлены');
      } catch (err) {
        checkbox.checked = !checkbox.checked;
        toast(err.message, 'error');
      }
    });
  });
}

/* ---------- Вкладка «Telegram» ---------- */
async function renderTelegramTab(content) {
  const settings = await api('/settings');

  content.innerHTML = `
    <div class="card">
      <div class="card-head"><h3>Telegram-уведомления</h3></div>
      <div class="card-body">
        <div class="info-box" style="margin-bottom:18px">
          <b>Как подключить уведомления:</b><br>
          1. Создайте бота в Telegram через <code>@BotFather</code> и скопируйте токен.<br>
          2. Узнайте свой chat id через бота <code>@userinfobot</code> и напишите своему боту <code>/start</code>.<br>
          3. Вставьте токен и chat id ниже, сохраните и нажмите «Отправить тестовое сообщение».<br>
          После настройки уведомления будут приходить о новых клиентах, сделках, смене статуса и назначенных задачах.
        </div>
        <label class="field">
          <span>Токен бота</span>
          <input class="input" id="tg-token" type="text" placeholder="123456789:AAE..." value="${esc(settings.telegram_bot_token)}" autocomplete="off">
        </label>
        <label class="field">
          <span>Chat ID для уведомлений</span>
          <input class="input" id="tg-chat" type="text" placeholder="Например, 123456789" value="${esc(settings.telegram_chat_id)}" autocomplete="off">
        </label>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <button class="btn btn-primary" id="tg-save" type="button">Сохранить настройки</button>
          <button class="btn btn-secondary" id="tg-test" type="button">${icon('send', 16)} Отправить тестовое сообщение</button>
        </div>
      </div>
    </div>`;

  async function saveSettings() {
    return api('/settings', {
      method: 'PUT',
      body: {
        telegram_bot_token: content.querySelector('#tg-token').value.trim(),
        telegram_chat_id: content.querySelector('#tg-chat').value.trim(),
      },
    });
  }

  content.querySelector('#tg-save').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await saveSettings();
      toast('Настройки Telegram сохранены');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  content.querySelector('#tg-test').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await saveSettings();
      const result = await api('/settings/telegram-test', { method: 'POST' });
      toast(result.message || 'Тестовое сообщение отправлено');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
}

/* ---------- Вкладка «Журнал действий» ---------- */
const LOG_CATEGORIES = [
  { key: 'all', label: 'Все' },
  { key: 'security', label: 'Безопасность' },
  { key: 'auth', label: 'Вход и выход' },
  { key: 'data', label: 'Данные' },
  { key: 'admin', label: 'Администрирование' },
];

// Фильтры запоминаются, пока открыта страница
const logsFilter = { search: '', category: 'all', from: '', to: '' };

function hasLogsFilter() {
  return Boolean(logsFilter.search || logsFilter.category !== 'all' || logsFilter.from || logsFilter.to);
}

function logsTableHtml(logs) {
  if (!logs.length) {
    if (hasLogsFilter()) {
      return emptyHtml({
        iconName: 'search',
        title: 'Ничего не найдено',
        text: 'Попробуйте изменить запрос или выбрать другую группу событий',
      });
    }
    return emptyHtml({ iconName: 'history', title: 'Журнал пуст', text: 'Здесь появятся входы и действия пользователей' });
  }

  return `
    <div class="card">
      <div class="table-wrap">
        <table class="data logs-table">
          <thead>
            <tr>
              <th>Дата и время</th>
              <th>Пользователь</th>
              <th>Событие</th>
              <th>Подробности</th>
            </tr>
          </thead>
          <tbody>
            ${logs.map((l) => {
              const status = l.status || 'ok';
              const badgeClass = status === 'error' ? 'badge-danger' : status === 'warning' ? 'badge-warning' : 'badge-neutral';
              const ua = l.user_agent ? ` title="${esc(l.user_agent)}"` : '';
              return `
                <tr>
                  <td class="num" style="white-space:nowrap">${formatDateTime(l.created_at)}</td>
                  <td>${esc(l.user_name || 'Система')}</td>
                  <td><span class="badge ${badgeClass}">${esc(l.action)}</span></td>
                  <td style="white-space:normal;max-width:460px">
                    ${esc(l.details || '—')}
                    ${l.ip ? `<div class="cell-sub"${ua}>IP: ${esc(l.ip)}</div>` : ''}
                  </td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>`;
}

async function renderLogsTab(content) {
  content.innerHTML = `
    <div class="toolbar">
      <div class="search-box">
        ${icon('search', 16)}
        <input class="input" id="logs-search" type="search" placeholder="Поиск: имя, действие, IP..." value="${esc(logsFilter.search)}">
      </div>
      <div class="pills" id="logs-pills">
        ${LOG_CATEGORIES.map((c) => `<button class="pill ${logsFilter.category === c.key ? 'active' : ''}" data-category="${c.key}" type="button">${esc(c.label)}</button>`).join('')}
      </div>
      <input class="input" id="logs-from" type="date" value="${esc(logsFilter.from)}" title="С даты" aria-label="С даты" style="width:auto">
      <input class="input" id="logs-to" type="date" value="${esc(logsFilter.to)}" title="По дату" aria-label="По дату" style="width:auto">
      <button class="btn btn-secondary btn-sm" id="logs-refresh" type="button">${icon('refresh', 15)} Обновить</button>
    </div>
    <div class="page-sub" id="logs-summary" style="margin-bottom:10px"></div>
    <div id="logs-list">${loaderHtml()}</div>`;

  const list = content.querySelector('#logs-list');
  const summary = content.querySelector('#logs-summary');
  let requestId = 0;

  async function loadLogs() {
    const current = ++requestId;

    const params = new URLSearchParams({ limit: '200' });
    if (logsFilter.search) params.set('search', logsFilter.search);
    if (logsFilter.category !== 'all') params.set('category', logsFilter.category);
    if (logsFilter.from) params.set('from', new Date(logsFilter.from + 'T00:00:00').toISOString());
    if (logsFilter.to) params.set('to', new Date(logsFilter.to + 'T23:59:59.999').toISOString());

    try {
      const logs = await api('/logs?' + params.toString());
      if (current !== requestId) return;
      summary.textContent = hasLogsFilter()
        ? `Найдено событий: ${logs.length} (показаны последние 200 по выбранным условиям)`
        : `Последние события системы — ${logs.length} из 200 максимум. Цветом выделены ошибки и предупреждения.`;
      list.innerHTML = logsTableHtml(logs);
    } catch (err) {
      if (current !== requestId) return;
      summary.textContent = '';
      list.innerHTML = `<div class="card"><div class="error-state"><p>${esc(err.message)}</p></div></div>`;
    }
  }

  // Поиск с небольшой задержкой, чтобы не отправлять запрос на каждую букву
  let searchTimer = null;
  content.querySelector('#logs-search').addEventListener('input', (e) => {
    logsFilter.search = e.target.value.trim();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadLogs, 300);
  });

  content.querySelector('#logs-pills').addEventListener('click', (e) => {
    const pill = e.target.closest('[data-category]');
    if (!pill || pill.dataset.category === logsFilter.category) return;
    logsFilter.category = pill.dataset.category;
    content.querySelectorAll('#logs-pills .pill').forEach((p) => p.classList.toggle('active', p === pill));
    loadLogs();
  });

  content.querySelector('#logs-from').addEventListener('change', (e) => {
    logsFilter.from = e.target.value;
    loadLogs();
  });

  content.querySelector('#logs-to').addEventListener('change', (e) => {
    logsFilter.to = e.target.value;
    loadLogs();
  });

  content.querySelector('#logs-refresh').addEventListener('click', loadLogs);

  await loadLogs();
}
