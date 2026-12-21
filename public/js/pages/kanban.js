// Раздел «Kanban-доска»: сделки в виде колонок по статусам с перетаскиванием карточек.
import { api } from '../api.js';
import { icon, esc, avatar, formatMoney, toast, loaderHtml, debounce } from '../ui.js';
import { STATUSES, statusLabel } from '../constants.js';
import { openDealForm } from './deals.js';

const filters = { search: '', manager_id: '' };

export async function renderKanban(page, ctx) {
  const managerOptions = ctx.state.users
    .map((u) => `<option value="${u.id}" ${String(filters.manager_id) === String(u.id) ? 'selected' : ''}>${esc(u.name)}</option>`)
    .join('');

  page.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Kanban-доска сделок</h2>
        <p class="page-sub">Перетаскивайте карточки мышью между колонками — статус сделки сохранится автоматически</p>
      </div>
      <div class="page-actions">
        <button class="btn btn-primary" id="add-btn" type="button">${icon('plus', 17)} Новая сделка</button>
      </div>
    </div>
    <div class="toolbar">
      <div class="search-box">
        ${icon('search', 17)}
        <input class="input" id="search-input" type="text" placeholder="Поиск по названию или клиенту" value="${esc(filters.search)}">
      </div>
      <select class="select" id="manager-filter">
        <option value="">Все менеджеры</option>
        ${managerOptions}
      </select>
    </div>
    <div class="kanban" id="kanban-board">${loaderHtml()}</div>`;

  const board = page.querySelector('#kanban-board');
  let deals = [];
  let draggedId = null;
  let dragEndedAt = 0;

  async function load() {
    const params = new URLSearchParams();
    if (filters.search) params.set('search', filters.search);
    if (filters.manager_id) params.set('manager_id', filters.manager_id);
    deals = await api('/deals' + (params.toString() ? '?' + params.toString() : ''));
    renderBoard();
  }

  function cardHtml(deal, statusIndex) {
    return `
      <div class="kanban-card" draggable="true" data-id="${deal.id}" data-status="${deal.status}">
        <div class="kanban-card-title">${esc(deal.title)}</div>
        <div class="kanban-card-client">${esc(deal.client_name || 'Клиент не указан')}</div>
        <div class="kanban-card-foot">
          <span class="kanban-amount">${formatMoney(deal.amount)}</span>
          <span class="kanban-mgr">
            ${avatar(deal.manager_name || '?', deal.manager_id, 'avatar-sm')}
            <span>${esc(deal.manager_name || '—')}</span>
          </span>
        </div>
        <div class="kanban-move">
          <button type="button" data-move="prev" data-id="${deal.id}" ${statusIndex === 0 ? 'disabled' : ''} title="Переместить в предыдущий статус">${icon('left', 13)} Назад</button>
          <button type="button" data-move="next" data-id="${deal.id}" ${statusIndex === STATUSES.length - 1 ? 'disabled' : ''} title="Переместить в следующий статус">Далее ${icon('right', 13)}</button>
        </div>
      </div>`;
  }

  function renderBoard() {
    board.innerHTML = STATUSES.map((status, statusIndex) => {
      const list = deals.filter((d) => d.status === status.key);
      const sum = list.reduce((total, d) => total + Number(d.amount || 0), 0);
      return `
        <div class="kanban-col" data-status="${status.key}">
          <div class="kanban-col-head">
            <div class="kanban-col-title">
              <span class="dot" style="background:${status.color}"></span>
              <span>${esc(status.label)}</span>
              <span class="kanban-count">${list.length}</span>
            </div>
            <div class="kanban-sum">${formatMoney(sum)}</div>
          </div>
          <div class="kanban-cards">
            ${list.length ? list.map((d) => cardHtml(d, statusIndex)).join('') : '<div class="kanban-empty">Перетащите сделку сюда</div>'}
          </div>
        </div>`;
    }).join('');
  }

  function cleanupDrag() {
    board.querySelectorAll('.drag-over').forEach((el) => el.classList.remove('drag-over'));
    board.querySelectorAll('.dragging').forEach((el) => el.classList.remove('dragging'));
    draggedId = null;
  }

  async function moveDeal(id, newStatus) {
    const deal = deals.find((d) => d.id === id);
    if (!deal || deal.status === newStatus) return;

    const oldStatus = deal.status;
    deal.status = newStatus; // сразу показываем новый статус на доске
    renderBoard();

    try {
      const updated = await api(`/deals/${id}/status`, { method: 'PATCH', body: { status: newStatus } });
      Object.assign(deal, updated);
      renderBoard();
      if (newStatus === 'won') toast(`Сделка «${deal.title}» успешно завершена!`, 'success');
      else toast(`Сделка перемещена: ${statusLabel(newStatus)}`);
    } catch (err) {
      deal.status = oldStatus; // если сервер вернул ошибку — возвращаем карточку назад
      renderBoard();
      toast(err.message, 'error');
    }
  }

  /* ---------- Drag & Drop ---------- */
  board.addEventListener('dragstart', (e) => {
    const card = e.target.closest('.kanban-card');
    if (!card) return;
    draggedId = Number(card.dataset.id);
    card.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(draggedId));
  });

  board.addEventListener('dragend', () => {
    dragEndedAt = Date.now();
    cleanupDrag();
  });

  board.addEventListener('dragover', (e) => {
    const col = e.target.closest('.kanban-col');
    if (!col || !draggedId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    board.querySelectorAll('.kanban-col.drag-over').forEach((c) => {
      if (c !== col) c.classList.remove('drag-over');
    });
    col.classList.add('drag-over');
  });

  board.addEventListener('dragleave', (e) => {
    const col = e.target.closest('.kanban-col');
    if (col && !col.contains(e.relatedTarget)) col.classList.remove('drag-over');
  });

  board.addEventListener('drop', async (e) => {
    const col = e.target.closest('.kanban-col');
    if (!col) return;
    e.preventDefault();
    const id = draggedId || Number(e.dataTransfer.getData('text/plain'));
    dragEndedAt = Date.now();
    cleanupDrag();
    if (id) await moveDeal(id, col.dataset.status);
  });

  /* ---------- Клики: стрелки и открытие сделки ---------- */
  board.addEventListener('click', (e) => {
    if (Date.now() - dragEndedAt < 200) return; // это было перетаскивание, а не клик

    const moveBtn = e.target.closest('[data-move]');
    if (moveBtn) {
      const deal = deals.find((d) => d.id === Number(moveBtn.dataset.id));
      if (!deal) return;
      const index = STATUSES.findIndex((s) => s.key === deal.status);
      const target = STATUSES[moveBtn.dataset.move === 'next' ? index + 1 : index - 1];
      if (target) moveDeal(deal.id, target.key);
      return;
    }

    const card = e.target.closest('.kanban-card');
    if (card) {
      const deal = deals.find((d) => d.id === Number(card.dataset.id));
      if (deal) openDealForm(deal, ctx, load);
    }
  });

  page.querySelector('#add-btn').addEventListener('click', () => openDealForm(null, ctx, load));

  const searchInput = page.querySelector('#search-input');
  searchInput.addEventListener('input', debounce(() => {
    filters.search = searchInput.value.trim();
    load().catch((err) => toast(err.message, 'error'));
  }, 300));

  page.querySelector('#manager-filter').addEventListener('change', (e) => {
    filters.manager_id = e.target.value;
    load().catch((err) => toast(err.message, 'error'));
  });

  await load();
}
