// Главный файл сайта: вход, каркас страницы (меню, шапка) и переключение разделов.
import { api, getToken, setToken, clearToken } from './api.js';
import { icon, esc, initials, avatarClass, toast, loaderHtml, showError } from './ui.js';
import { renderAuth } from './pages/auth.js';
import { renderAnalytics } from './pages/analytics.js';
import { renderClients } from './pages/clients.js';
import { renderDeals } from './pages/deals.js';
import { renderKanban } from './pages/kanban.js';
import { renderTasks } from './pages/tasks.js';
import { renderAdmin } from './pages/admin.js';

export const state = {
  user: null,
  permissions: {},
  users: [],
  theme: localStorage.getItem('novacrm_theme') || 'light',
};

const routes = {
  analytics: { title: 'Аналитика', icon: 'chart', render: renderAnalytics },
  clients: { title: 'Клиенты', icon: 'users', render: renderClients },
  deals: { title: 'Сделки', icon: 'briefcase', render: renderDeals },
  kanban: { title: 'Kanban-доска', icon: 'kanban', render: renderKanban },
  tasks: { title: 'Задачи', icon: 'tasks', render: renderTasks },
  admin: { title: 'Администрирование', icon: 'shield', render: renderAdmin, adminOnly: true },
};

function applyTheme() {
  document.documentElement.dataset.theme = state.theme;
}

function roleLabel(role) {
  return role === 'admin' ? 'Администратор' : 'Менеджер';
}

/* ---------- Экран входа ---------- */
function showAuth() {
  state.user = null;
  state.permissions = {};
  state.users = [];
  document.title = 'Вход — NovaCRM';
  renderAuth({
    onSuccess: async (data) => {
      setToken(data.token);
      state.user = data.user;
      state.permissions = data.permissions;
      await startApp();
      if (!location.hash) location.hash = '#/analytics';
      else handleRoute();
    },
  });
}

/* ---------- Запуск приложения после входа ---------- */
async function startApp() {
  state.users = await api('/users/options');
  renderLayout();
  handleRoute();
}

async function refreshUsers() {
  state.users = await api('/users/options');
}

async function refreshPermissions() {
  const me = await api('/auth/me');
  state.user = me.user;
  state.permissions = me.permissions;
}

const ctx = {
  state,
  refreshUsers,
  refreshPermissions,
  navigate: (key) => { location.hash = '#/' + key; },
};

/* ---------- Каркас: боковое меню, шапка, область страницы ---------- */
function renderLayout() {
  const user = state.user;
  const navItems = Object.entries(routes)
    .filter(([, route]) => !route.adminOnly || user.role === 'admin')
    .map(([key, route]) => `
      <button class="nav-item" data-route="${key}" type="button">
        ${icon(route.icon, 19)}<span>${esc(route.title)}</span>
      </button>`)
    .join('');

  document.getElementById('app').innerHTML = `
    <div class="layout">
      <div class="sidebar-backdrop" id="sidebar-backdrop"></div>
      <aside class="sidebar" id="sidebar">
        <div class="brand">
          <div class="brand-mark">N</div>
          <div>
            <div class="brand-name">NovaCRM</div>
            <div class="brand-sub">Система управления клиентами</div>
          </div>
        </div>
        <div class="nav-title">Основное</div>
        <nav class="nav" id="main-nav">${navItems}</nav>
        <div class="sidebar-foot">
          NovaCRM, версия 1.0<br>Клиенты · Сделки · Задачи · Аналитика
        </div>
      </aside>

      <div class="main">
        <header class="topbar">
          <button class="btn btn-ghost btn-icon hamburger" id="menu-btn" type="button" title="Меню">${icon('menu', 20)}</button>
          <h1 class="page-title" id="page-title"></h1>
          <div class="topbar-right">
            <button class="btn btn-secondary btn-icon" id="theme-btn" type="button" title="Переключить тему"></button>
            <div class="user-chip">
              <div class="avatar ${avatarClass(user.id)}">${esc(initials(user.name))}</div>
              <div class="user-meta">
                <span class="user-name">${esc(user.name)}</span>
                <span class="user-role">${roleLabel(user.role)}</span>
              </div>
            </div>
            <button class="btn btn-secondary btn-logout" id="logout-btn" type="button" title="Выйти из системы">
              ${icon('logout', 17)}<span>Выйти</span>
            </button>
          </div>
        </header>
        <main class="page" id="page"></main>
      </div>
    </div>`;

  updateThemeButton();

  document.querySelectorAll('.nav-item').forEach((item) => {
    item.addEventListener('click', () => {
      location.hash = '#/' + item.dataset.route;
    });
  });

  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const closeSidebar = () => {
    sidebar.classList.remove('open');
    backdrop.classList.remove('show');
  };
  document.getElementById('menu-btn').addEventListener('click', () => {
    sidebar.classList.toggle('open');
    backdrop.classList.toggle('show');
  });
  backdrop.addEventListener('click', closeSidebar);

  document.getElementById('theme-btn').addEventListener('click', () => {
    state.theme = state.theme === 'light' ? 'dark' : 'light';
    localStorage.setItem('novacrm_theme', state.theme);
    applyTheme();
    updateThemeButton();
    handleRoute();
  });

  document.getElementById('logout-btn').addEventListener('click', () => {
    clearToken();
    history.replaceState(null, '', location.pathname);
    showAuth();
    toast('Вы вышли из системы');
  });
}

function updateThemeButton() {
  const btn = document.getElementById('theme-btn');
  if (btn) btn.innerHTML = icon(state.theme === 'light' ? 'moon' : 'sun', 18);
}

function closeSidebar() {
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  if (sidebar) sidebar.classList.remove('open');
  if (backdrop) backdrop.classList.remove('show');
}

/* ---------- Переключение разделов ---------- */
async function handleRoute() {
  if (!state.user) return;

  const key = location.hash.replace(/^#\/?/, '').split('?')[0] || 'analytics';
  const route = routes[key];

  if (!route) {
    location.hash = '#/analytics';
    return;
  }
  if (route.adminOnly && state.user.role !== 'admin') {
    toast('Этот раздел доступен только администратору', 'error');
    location.hash = '#/analytics';
    return;
  }

  document.querySelectorAll('.nav-item').forEach((item) => {
    item.classList.toggle('active', item.dataset.route === key);
  });
  document.getElementById('page-title').textContent = route.title;
  document.title = route.title + ' — NovaCRM';
  closeSidebar();

  const page = document.getElementById('page');
  page.innerHTML = loaderHtml();

  try {
    await route.render(page, ctx);
  } catch (err) {
    if (!state.user) return; // пользователь уже вышел
    showError(page, err.message || 'Не удалось загрузить раздел', handleRoute);
  }
}

/* ---------- Старт ---------- */
window.addEventListener('hashchange', handleRoute);

window.addEventListener('auth:expired', () => {
  if (!state.user) return;
  showAuth();
  toast('Сессия истекла. Войдите в систему заново', 'error');
});

async function boot() {
  applyTheme();
  if (getToken()) {
    try {
      const me = await api('/auth/me', { noRedirect: true });
      state.user = me.user;
      state.permissions = me.permissions;
      await startApp();
      return;
    } catch (err) {
      clearToken();
    }
  }
  showAuth();
}

boot();
