// Раздел «Сделки»: список, фильтры, создание, редактирование и удаление сделок.
import { api, downloadFile } from '../api.js';
import {
  icon, esc, avatar, formatDate, formatMoney, statusBadge,
  toast, openModal, confirmDialog, loaderHtml, emptyHtml, debounce,
} from '../ui.js';
import { STATUSES, statusLabel } from '../constants.js';

const filters = { search: '', status: '', manager_id: '' };

export async function renderDeals(page, ctx) {
  const canDelete = ctx.state.permissions.canDelete;
  const canExport = ctx.state.permissions.canExport;

  const statusOptions = STATUSES.map((s) => `<option value="${s.key}" ${filters.status === s.key ? 'selected' : ''}>${esc(s.label)}</option>`).join('');
  const managerOptions = ctx.state.users.map((u) => `<option value="${u.id}" ${String(filters.manager_id) === String(u.id) ? 'selected' : ''}>${esc(u.name)}</option>`).join('');

  page.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Сделки</h2>
        <p class="page-sub">Все сделки компании: суммы, статусы и ответственные менеджеры</p>
      </div>
      <div class="page-actions">
        ${canExport ? `<button class="btn btn-secondary" id="export-btn" type="button">${icon('download', 16)} Экспорт в Excel</button>` : ''}
        <button class="btn btn-primary" id="add-btn" type="button">${icon('plus', 17)} Новая сделка</button>
      </div>
    </div>
    <div class="toolbar">
      <div class="search-box">
        ${icon('search', 17)}
        <input class="input" id="search-input" type="text" placeholder="Поиск по названию или клиенту" value="${esc(filters.search)}">
      </div>
      <select class="select" id="status-filter">
        <option value="">Все статусы</option>
        ${statusOptions}
      </select>
      <select class="select" id="manager-filter">
        <option value="">Все менеджеры</option>
        ${managerOptions}
      </select>
    </div>
    <div class="card" id="deals-card">${loaderHtml()}</div>`;

  const listEl = page.querySelector('#deals-card');
  let deals = [];

  async function load() {
    listEl.innerHTML = loaderHtml();
    const params = new URLSearchParams();
    if (filters.search) params.set('search', filters.search);
    if (filters.status) params.set('status', filters.status);
    if (filters.manager_id) params.set('manager_id', filters.manager_id);
    deals = await api('/deals' + (params.toString() ? '?' + params.toString() : ''));
    renderTable();
  }

  function renderTable() {
    if (!deals.length) {
      const hasFilters = filters.search || filters.status || filters.manager_id;
      listEl.innerHTML = emptyHtml({
        iconName: 'briefcase',
        title: hasFilters ? 'Сделки не найдены' : 'Сделок пока нет',
        text: hasFilters ? 'Попробуйте изменить условия поиска' : 'Создайте первую сделку, чтобы начать работу',
        actionHtml: hasFilters ? '' : `<button class="btn btn-primary" id="empty-add" type="button">${icon('plus', 16)} Новая сделка</button>`,
      });
      const emptyAdd = listEl.querySelector('#empty-add');
      if (emptyAdd) emptyAdd.addEventListener('click', () => openDealForm(null, ctx, load));
      return;
    }

    listEl.innerHTML = `
      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr>
              <th>Сделка</th>
              <th class="hide-sm">Клиент</th>
              <th>Сумма</th>
              <th class="hide-md">Менеджер</th>
              <th>Статус</th>
              <th class="hide-sm">Дата создания</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${deals.map((d) => `
              <tr>
                <td>
                  <div class="cell-main">${esc(d.title)}</div>
                  ${d.description ? `<div class="cell-sub">${esc(d.description)}</div>` : ''}
                </td>
                <td class="hide-sm">${esc(d.client_name || '—')}</td>
                <td class="money">${formatMoney(d.amount)}</td>
                <td class="hide-md">
                  ${d.manager_name ? `<div class="cell-user">${avatar(d.manager_name, d.manager_id, 'avatar-sm')}<span>${esc(d.manager_name)}</span></div>` : '—'}
                </td>
                <td>${statusBadge(d.status)}</td>
                <td class="num hide-sm">${formatDate(d.created_at)}</td>
                <td>
                  <div class="cell-actions">
                    <button class="btn btn-secondary btn-icon btn-sm" data-edit="${d.id}" type="button" title="Редактировать">${icon('edit', 15)}</button>
                    ${canDelete ? `<button class="btn btn-danger-soft btn-icon btn-sm" data-delete="${d.id}" type="button" title="Удалить">${icon('trash', 15)}</button>` : ''}
                  </div>
                </td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`;
  }

  listEl.addEventListener('click', async (e) => {
    const editBtn = e.target.closest('[data-edit]');
    if (editBtn) {
      const deal = deals.find((d) => d.id === Number(editBtn.dataset.edit));
      if (deal) openDealForm(deal, ctx, load);
      return;
    }
    const deleteBtn = e.target.closest('[data-delete]');
    if (deleteBtn) {
      const deal = deals.find((d) => d.id === Number(deleteBtn.dataset.delete));
      if (!deal) return;
      const ok = await confirmDialog({
        title: 'Удалить сделку?',
        text: `Сделка «${deal.title}» на сумму ${formatMoney(deal.amount)} будет удалена без возможности восстановления.`,
        confirmText: 'Удалить',
      });
      if (!ok) return;
      try {
        await api('/deals/' + deal.id, { method: 'DELETE' });
        toast('Сделка удалена');
        load();
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  });

  page.querySelector('#add-btn').addEventListener('click', () => openDealForm(null, ctx, load));

  const exportBtn = page.querySelector('#export-btn');
  if (exportBtn) {
    exportBtn.addEventListener('click', async () => {
      try {
        await downloadFile('/export/deals', 'deals.xlsx');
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

  page.querySelector('#status-filter').addEventListener('change', (e) => {
    filters.status = e.target.value;
    load().catch((err) => toast(err.message, 'error'));
  });

  page.querySelector('#manager-filter').addEventListener('change', (e) => {
    filters.manager_id = e.target.value;
    load().catch((err) => toast(err.message, 'error'));
  });

  await load();
}

/* ---------- Форма добавления / редактирования сделки ---------- */
export async function openDealForm(deal, ctx, onDone) {
  const isEdit = !!deal;
  let clients;
  try {
    clients = await api('/clients');
  } catch (err) {
    toast(err.message, 'error');
    return;
  }

  const clientOptions = clients
    .map((c) => `<option value="${c.id}" ${deal && deal.client_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`)
    .join('');
  const managerOptions = ctx.state.users
    .map((u) => `<option value="${u.id}" ${(deal ? deal.manager_id : ctx.state.user.id) === u.id ? 'selected' : ''}>${esc(u.name)}</option>`)
    .join('');
  const statusOptions = STATUSES
    .map((s) => `<option value="${s.key}" ${deal && deal.status === s.key ? 'selected' : ''}>${esc(s.label)}</option>`)
    .join('');

  const body = `
    <form id="deal-form" novalidate>
      <div class="form-error"></div>
      <label class="field">
        <span>Название сделки <b class="req">*</b></span>
        <input class="input" name="title" type="text" placeholder="Например, Поставка офисной техники" value="${esc(deal ? deal.title : '')}" required>
      </label>
      <div class="form-grid">
        <label class="field">
          <span>Клиент <b class="req">*</b></span>
          <select class="select" name="client_id" required>
            <option value="">Выберите клиента</option>
            ${clientOptions}
          </select>
        </label>
        <label class="field">
          <span>Сумма сделки, ₸ <b class="req">*</b></span>
          <input class="input" name="amount" type="number" min="0" step="1000" placeholder="0" value="${deal ? deal.amount : ''}" required>
        </label>
        <label class="field">
          <span>Ответственный менеджер</span>
          <select class="select" name="manager_id">${managerOptions}</select>
        </label>
        <label class="field">
          <span>Статус сделки</span>
          <select class="select" name="status">${statusOptions}</select>
        </label>
      </div>
      <label class="field" style="margin-bottom:0">
        <span>Описание</span>
        <textarea class="textarea" name="description" placeholder="Краткое описание сделки, условия, договорённости">${esc(deal ? deal.description || '' : '')}</textarea>
      </label>
    </form>`;

  openModal({
    title: isEdit ? 'Редактирование сделки' : 'Новая сделка',
    body,
    footer: `
      <button class="btn btn-secondary" data-close type="button">Отмена</button>
      <button class="btn btn-primary" id="save-deal" type="button">${isEdit ? 'Сохранить изменения' : 'Создать сделку'}</button>`,
    onMount({ el, close }) {
      const form = el.querySelector('#deal-form');
      const fields = form.elements;
      const errorBox = form.querySelector('.form-error');
      const saveBtn = el.querySelector('#save-deal');

      async function save() {
        errorBox.classList.remove('show');
        const data = {
          title: fields.title.value.trim(),
          client_id: fields.client_id.value ? Number(fields.client_id.value) : null,
          amount: fields.amount.value === '' ? NaN : Number(fields.amount.value),
          manager_id: fields.manager_id.value ? Number(fields.manager_id.value) : null,
          status: fields.status.value,
          description: fields.description.value.trim(),
        };

        saveBtn.disabled = true;
        try {
          if (isEdit) {
            const oldStatus = deal.status;
            await api('/deals/' + deal.id, { method: 'PUT', body: data });
            toast('Сделка обновлена');
            if (oldStatus !== data.status) {
              toast(oldStatus === 'won' ? 'Сделка успешно завершена!' : `Статус изменён: ${statusLabel(data.status)}`, 'success');
            }
          } else {
            await api('/deals', { method: 'POST', body: data });
            toast('Сделка создана');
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
