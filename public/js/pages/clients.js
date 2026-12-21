// Раздел «Клиенты»: список, поиск, фильтр, карточка клиента с историей взаимодействий.
import { api, downloadFile } from '../api.js';
import {
  icon, esc, avatar, formatDate, formatDateTime, formatMoney,
  statusBadge, clientTypeBadge, toast, openModal, confirmDialog, loaderHtml, emptyHtml, debounce,
} from '../ui.js';
import { CLIENT_TYPES, INTERACTION_TYPES, clientTypeLabel, interactionLabel } from '../constants.js';

const filters = { search: '', type: '' };

function interactionIcon(type) {
  return { call: 'phone', meeting: 'users', email: 'mail', note: 'note' }[type] || 'note';
}

export async function renderClients(page, ctx) {
  const canDelete = ctx.state.permissions.canDelete;
  const canExport = ctx.state.permissions.canExport;
  const typeOptions = CLIENT_TYPES.map((t) => `<option value="${t.key}" ${filters.type === t.key ? 'selected' : ''}>${esc(t.label)}</option>`).join('');

  page.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Клиенты</h2>
        <p class="page-sub">База клиентов, их контакты и история взаимодействий</p>
      </div>
      <div class="page-actions">
        ${canExport ? `<button class="btn btn-secondary" id="export-btn" type="button">${icon('download', 16)} Экспорт в Excel</button>` : ''}
        <button class="btn btn-primary" id="add-btn" type="button">${icon('plus', 17)} Добавить клиента</button>
      </div>
    </div>
    <div class="toolbar">
      <div class="search-box">
        ${icon('search', 17)}
        <input class="input" id="search-input" type="text" placeholder="Поиск по имени, телефону или email" value="${esc(filters.search)}">
      </div>
      <select class="select" id="type-filter" style="width:auto;min-width:170px">
        <option value="">Все типы клиентов</option>
        ${typeOptions}
      </select>
    </div>
    <div class="card" id="clients-card">${loaderHtml()}</div>`;

  const listEl = page.querySelector('#clients-card');
  let clients = [];

  async function load() {
    listEl.innerHTML = loaderHtml();
    const params = new URLSearchParams();
    if (filters.search) params.set('search', filters.search);
    if (filters.type) params.set('type', filters.type);
    clients = await api('/clients' + (params.toString() ? '?' + params.toString() : ''));
    renderTable();
  }

  function renderTable() {
    if (!clients.length) {
      const hasFilters = filters.search || filters.type;
      listEl.innerHTML = emptyHtml({
        iconName: 'users',
        title: hasFilters ? 'Клиенты не найдены' : 'Клиентов пока нет',
        text: hasFilters ? 'Попробуйте изменить запрос или сбросить фильтр' : 'Добавьте первого клиента, чтобы начать работу',
        actionHtml: hasFilters ? '' : `<button class="btn btn-primary" id="empty-add" type="button">${icon('plus', 16)} Добавить клиента</button>`,
      });
      const emptyAdd = listEl.querySelector('#empty-add');
      if (emptyAdd) emptyAdd.addEventListener('click', () => openClientForm(null, ctx, load));
      return;
    }

    listEl.innerHTML = `
      <div class="table-wrap">
        <table class="data table-clients">
          <thead>
            <tr>
              <th>Клиент</th>
              <th class="hide-md">Телефон</th>
              <th>Тип</th>
              <th class="hide-sm">Менеджер</th>
              <th class="hide-sm">Сделки</th>
              <th class="hide-sm">Дата добавления</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${clients.map((c) => `
              <tr>
                <td class="clickable" data-open="${c.id}">
                  <div class="cell-user">
                    ${avatar(c.name, c.id)}
                    <div>
                      <div class="cell-main">${esc(c.name)}</div>
                      <div class="cell-sub">${esc(c.email || 'email не указан')}</div>
                    </div>
                  </div>
                </td>
                <td class="num hide-md">${esc(c.phone || '—')}</td>
                <td>${clientTypeBadge(c.type)}</td>
                <td class="hide-sm">${esc(c.manager_name || '—')}</td>
                <td class="num hide-sm">${c.deals_count}</td>
                <td class="num hide-sm">${formatDate(c.created_at)}</td>
                <td>
                  <div class="cell-actions">
                    <button class="btn btn-secondary btn-icon btn-sm" data-edit="${c.id}" type="button" title="Редактировать">${icon('edit', 15)}</button>
                    ${canDelete ? `<button class="btn btn-danger-soft btn-icon btn-sm" data-delete="${c.id}" type="button" title="Удалить">${icon('trash', 15)}</button>` : ''}
                  </div>
                </td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`;
  }

  // Клик по таблице: открыть карточку, редактировать или удалить
  listEl.addEventListener('click', async (e) => {
    const openBtn = e.target.closest('[data-open]');
    if (openBtn) {
      openClientCard(Number(openBtn.dataset.open), ctx, load);
      return;
    }
    const editBtn = e.target.closest('[data-edit]');
    if (editBtn) {
      const client = clients.find((c) => c.id === Number(editBtn.dataset.edit));
      if (client) openClientForm(client, ctx, load);
      return;
    }
    const deleteBtn = e.target.closest('[data-delete]');
    if (deleteBtn) {
      const client = clients.find((c) => c.id === Number(deleteBtn.dataset.delete));
      if (!client) return;
      const ok = await confirmDialog({
        title: 'Удалить клиента?',
        text: `Клиент «${client.name}» будет удалён вместе с историей взаимодействий. Его сделки останутся в системе, но без привязки к клиенту.`,
        confirmText: 'Удалить',
      });
      if (!ok) return;
      try {
        await api('/clients/' + client.id, { method: 'DELETE' });
        toast('Клиент удалён');
        load();
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  });

  page.querySelector('#add-btn').addEventListener('click', () => openClientForm(null, ctx, load));
  const exportBtn = page.querySelector('#export-btn');
  if (exportBtn) {
    exportBtn.addEventListener('click', async () => {
      try {
        await downloadFile('/export/clients', 'clients.xlsx');
        toast('Файл Excel скачан');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  const searchInput = page.querySelector('#search-input');
  searchInput.addEventListener('input', debounce(() => {
    filters.search = searchInput.value.trim();
    load().catch((err) => toast(err.message, 'error'));
  }, 300));

  page.querySelector('#type-filter').addEventListener('change', (e) => {
    filters.type = e.target.value;
    load().catch((err) => toast(err.message, 'error'));
  });

  await load();
}

/* ---------- Форма добавления / редактирования клиента ---------- */
async function openClientForm(client, ctx, onDone) {
  const isEdit = !!client;
  const isAdmin = ctx.state.user.role === 'admin';
  const managerOptions = ctx.state.users
    .map((u) => `<option value="${u.id}" ${client && client.manager_id === u.id ? 'selected' : ''}>${esc(u.name)}</option>`)
    .join('');
  const typeOptions = CLIENT_TYPES
    .map((t) => `<option value="${t.key}" ${client && client.type === t.key ? 'selected' : ''}>${esc(t.label)}</option>`)
    .join('');

  const body = `
    <form id="client-form" novalidate>
      <div class="form-error"></div>
      <label class="field">
        <span>ФИО / название компании <b class="req">*</b></span>
        <input class="input" name="name" type="text" placeholder="Например, ТОО «Алмаз Трейд» или Иванов Иван" value="${esc(client ? client.name : '')}" required>
      </label>
      <div class="form-grid">
        <label class="field">
          <span>Телефон</span>
          <input class="input" name="phone" type="text" placeholder="+7 700 000 00 00" value="${esc(client ? client.phone || '' : '')}">
        </label>
        <label class="field">
          <span>Электронная почта</span>
          <input class="input" name="email" type="email" placeholder="client@example.com" value="${esc(client ? client.email || '' : '')}">
        </label>
        <label class="field">
          <span>Тип клиента</span>
          <select class="select" name="type">${typeOptions}</select>
        </label>
        ${isAdmin ? `
        <label class="field">
          <span>Ответственный менеджер</span>
          <select class="select" name="manager_id">${managerOptions}</select>
        </label>` : ''}
      </div>
      <label class="field" style="margin-bottom:0">
        <span>Комментарий</span>
        <textarea class="textarea" name="comment" placeholder="Дополнительная информация о клиенте">${esc(client ? client.comment || '' : '')}</textarea>
      </label>
    </form>`;

  openModal({
    title: isEdit ? 'Редактирование клиента' : 'Новый клиент',
    body,
    footer: `
      <button class="btn btn-secondary" data-close type="button">Отмена</button>
      <button class="btn btn-primary" id="save-client" type="button">${isEdit ? 'Сохранить изменения' : 'Добавить клиента'}</button>`,
    onMount({ el, close }) {
      const form = el.querySelector('#client-form');
      const errorBox = form.querySelector('.form-error');
      const saveBtn = el.querySelector('#save-client');

      async function save() {
        errorBox.classList.remove('show');
        const fields = form.elements;
        const data = {
          name: fields.name.value.trim(),
          phone: fields.phone.value.trim(),
          email: fields.email.value.trim(),
          type: fields.type.value,
          comment: fields.comment.value.trim(),
        };
        if (fields.manager_id) data.manager_id = Number(fields.manager_id.value);

        saveBtn.disabled = true;
        try {
          if (isEdit) {
            await api('/clients/' + client.id, { method: 'PUT', body: data });
            toast('Данные клиента обновлены');
          } else {
            await api('/clients', { method: 'POST', body: data });
            toast('Клиент добавлен');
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
      form.querySelector('[name="name"]').focus();
    },
  });
}

/* ---------- Карточка клиента ---------- */
async function openClientCard(clientId, ctx, onChanged) {
  let client;
  try {
    client = await api('/clients/' + clientId);
  } catch (err) {
    toast(err.message, 'error');
    return;
  }

  const canDelete = ctx.state.permissions.canDelete;

  const interactionsHtml = client.interactions.length
    ? client.interactions.map((i) => `
        <div class="timeline-item">
          <div class="timeline-icon t-${esc(i.type)}">${icon(interactionIcon(i.type), 16)}</div>
          <div>
            <div class="timeline-text">${esc(i.text)}</div>
            <div class="timeline-meta">${esc(interactionLabel(i.type))} · ${esc(i.user_name || 'Пользователь удалён')} · ${formatDateTime(i.created_at)}</div>
          </div>
        </div>`).join('')
    : '<div class="form-hint">Записей пока нет. Добавьте первый звонок, встречу или заметку.</div>';

  const dealsHtml = client.deals.length
    ? client.deals.map((d) => `
        <div class="mini-row">
          <div>
            <div class="mini-row-title">${esc(d.title)}</div>
            <div class="mini-row-sub">${esc(d.manager_name || 'Менеджер не назначен')} · ${formatDate(d.created_at)}</div>
          </div>
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            ${statusBadge(d.status)}
            <span class="money">${formatMoney(d.amount)}</span>
          </div>
        </div>`).join('')
    : '<div class="form-hint">У этого клиента пока нет сделок.</div>';

  const typeOptions = INTERACTION_TYPES.map((t) => `<option value="${t.key}">${esc(t.label)}</option>`).join('');

  const body = `
    <div class="client-head">
      ${avatar(client.name, client.id, 'avatar-lg')}
      <div class="client-head-info">
        <h4>${esc(client.name)}</h4>
        <div class="client-head-meta">
          ${clientTypeBadge(client.type)}
          <span>Клиент с ${formatDate(client.created_at)}</span>
        </div>
      </div>
    </div>

    <div class="info-grid">
      <div class="info-item">
        <div class="info-label">Телефон</div>
        <div class="info-value">${esc(client.phone || '—')}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Электронная почта</div>
        <div class="info-value">${esc(client.email || '—')}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Ответственный менеджер</div>
        <div class="info-value">${esc(client.manager_name || '—')}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Тип клиента</div>
        <div class="info-value">${esc(clientTypeLabel(client.type))}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Дата добавления</div>
        <div class="info-value">${formatDate(client.created_at)}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Количество сделок</div>
        <div class="info-value">${client.deals.length}</div>
      </div>
      <div class="info-item span-all">
        <div class="info-label">Комментарий</div>
        <div class="info-value plain">${esc(client.comment || 'Комментарий не указан')}</div>
      </div>
    </div>

    <div class="section-title">
      <span>История взаимодействий <span class="count">${client.interactions.length}</span></span>
    </div>
    <form class="interaction-form" id="interaction-form">
      <select class="select" name="type">${typeOptions}</select>
      <input class="input" name="text" type="text" placeholder="Например: созвонились, обсудили условия поставки" autocomplete="off">
      <button class="btn btn-primary" type="submit">${icon('plus', 16)} Добавить</button>
    </form>
    <div class="timeline" id="timeline">${interactionsHtml}</div>

    <div class="section-title">
      <span>Сделки клиента <span class="count">${client.deals.length}</span></span>
    </div>
    <div class="mini-list">${dealsHtml}</div>`;

  openModal({
    title: 'Карточка клиента',
    size: 'modal-lg',
    body,
    footer: `
      <button class="btn btn-secondary" data-close type="button">Закрыть</button>
      ${canDelete ? `<button class="btn btn-danger-soft" id="card-delete" type="button">${icon('trash', 16)} Удалить</button>` : ''}
      <button class="btn btn-primary" id="card-edit" type="button">${icon('edit', 16)} Редактировать</button>`,
    onMount({ el, close }) {
      // Добавление записи в историю
      const form = el.querySelector('#interaction-form');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const text = form.elements.text.value.trim();
        if (text.length < 2) {
          toast('Введите текст записи', 'error');
          return;
        }
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
          await api(`/clients/${client.id}/interactions`, {
            method: 'POST',
            body: { type: form.elements.type.value, text },
          });
          toast('Запись добавлена в историю');
          close();
          await onChanged();
          openClientCard(client.id, ctx, onChanged);
        } catch (err) {
          toast(err.message, 'error');
          button.disabled = false;
        }
      });

      // Редактирование клиента
      el.querySelector('#card-edit').addEventListener('click', () => {
        close();
        openClientForm(client, ctx, async () => {
          await onChanged();
          openClientCard(client.id, ctx, onChanged);
        });
      });

      // Удаление клиента
      const deleteBtn = el.querySelector('#card-delete');
      if (deleteBtn) {
        deleteBtn.addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: 'Удалить клиента?',
            text: `Клиент «${client.name}» будет удалён вместе с историей взаимодействий.`,
            confirmText: 'Удалить',
          });
          if (!ok) return;
          try {
            await api('/clients/' + client.id, { method: 'DELETE' });
            close();
            toast('Клиент удалён');
            await onChanged();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      }
    },
  });
}
