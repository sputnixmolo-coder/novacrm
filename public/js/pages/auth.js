// Экран входа: вход, регистрация, восстановление пароля.
import { api } from '../api.js';
import { icon, esc, toast } from '../ui.js';

function brandHtml() {
  return `
    <div class="auth-brand">
      <div class="brand-mark">N</div>
      <div>
        <div class="brand-name">NovaCRM</div>
        <div class="brand-sub">Система управления клиентами</div>
      </div>
    </div>`;
}

export function renderAuth({ onSuccess }) {
  const app = document.getElementById('app');
  app.innerHTML = `<div class="auth-page"><div class="auth-card" id="auth-card"></div></div>`;
  const card = document.getElementById('auth-card');

  // Общая функция отправки формы: блокирует кнопку и показывает ошибку
  async function submit(form, handler) {
    const errorBox = form.querySelector('.form-error');
    const button = form.querySelector('button[type="submit"]');
    errorBox.classList.remove('show');
    button.disabled = true;
    try {
      await handler();
    } catch (err) {
      errorBox.textContent = err.message || 'Что-то пошло не так';
      errorBox.classList.add('show');
    } finally {
      button.disabled = false;
    }
  }

  /* ---------- Вход ---------- */
  function showLogin(email = '', notice = '') {
    document.title = 'Вход — NovaCRM';
    card.innerHTML = `
      ${brandHtml()}
      <h2>Вход в систему</h2>
      <p class="auth-desc">Введите email и пароль, чтобы продолжить работу</p>
      ${notice ? `<div class="info-box success" style="margin-bottom:16px">${esc(notice)}</div>` : ''}
      <form id="login-form" novalidate>
        <div class="form-error"></div>
        <label class="field">
          <span>Email</span>
          <input class="input" type="email" id="login-email" placeholder="you@example.com" value="${esc(email)}" autocomplete="email" required>
        </label>
        <label class="field">
          <span>Пароль</span>
          <input class="input" type="password" id="login-password" placeholder="Введите пароль" autocomplete="current-password" required>
        </label>
        <div style="display:flex;justify-content:flex-end;margin:-4px 0 16px">
          <button class="link-btn" type="button" id="to-forgot">Забыли пароль?</button>
        </div>
        <button class="btn btn-primary" type="submit" style="width:100%;padding:12px">${icon('logout', 17)} Войти</button>
      </form>
      <div class="auth-divider">или</div>
      <div class="auth-switch" style="margin-top:0">
        Нет аккаунта? <button class="link-btn" type="button" id="to-register">Зарегистрироваться</button>
      </div>
      <div class="auth-divider">демо-доступ для проверки</div>
      <div class="demo-box">
        <b>Администратор:</b> admin@crm.ru / admin123<br>
        <b>Менеджер:</b> anna@crm.ru / manager123
        <div><button class="btn btn-secondary btn-sm" type="button" id="fill-demo">Подставить данные администратора</button></div>
      </div>`;

    card.querySelector('#to-register').addEventListener('click', showRegister);
    card.querySelector('#to-forgot').addEventListener('click', () => showForgot(card.querySelector('#login-email').value));
    card.querySelector('#fill-demo').addEventListener('click', () => {
      card.querySelector('#login-email').value = 'admin@crm.ru';
      card.querySelector('#login-password').value = 'admin123';
    });

    const form = card.querySelector('#login-form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submit(form, async () => {
        const email = form.querySelector('#login-email').value.trim();
        const password = form.querySelector('#login-password').value;
        if (!email || !password) throw new Error('Заполните email и пароль');
        const data = await api('/auth/login', { method: 'POST', body: { email, password }, noRedirect: true });
        toast('Добро пожаловать, ' + data.user.name + '!');
        onSuccess(data);
      });
    });
  }

  /* ---------- Регистрация ---------- */
  function showRegister() {
    card.innerHTML = `
      ${brandHtml()}
      <h2>Регистрация</h2>
      <p class="auth-desc">Создайте аккаунт. Новые пользователи получают роль менеджера</p>
      <form id="register-form" novalidate>
        <div class="form-error"></div>
        <label class="field">
          <span>Имя и фамилия</span>
          <input class="input" type="text" id="reg-name" placeholder="Например, Анна Смирнова" autocomplete="name" required>
        </label>
        <label class="field">
          <span>Email</span>
          <input class="input" type="email" id="reg-email" placeholder="you@example.com" autocomplete="email" required>
        </label>
        <label class="field">
          <span>Пароль</span>
          <input class="input" type="password" id="reg-password" placeholder="Минимум 6 символов" autocomplete="new-password" required>
        </label>
        <label class="field">
          <span>Повторите пароль</span>
          <input class="input" type="password" id="reg-password2" placeholder="Ещё раз" autocomplete="new-password" required>
        </label>
        <button class="btn btn-primary" type="submit" style="width:100%;padding:12px">Создать аккаунт</button>
      </form>
      <div class="auth-switch">
        Уже есть аккаунт? <button class="link-btn" type="button" id="to-login">Войти</button>
      </div>`;

    card.querySelector('#to-login').addEventListener('click', () => showLogin());

    const form = card.querySelector('#register-form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submit(form, async () => {
        const name = form.querySelector('#reg-name').value.trim();
        const email = form.querySelector('#reg-email').value.trim();
        const password = form.querySelector('#reg-password').value;
        const password2 = form.querySelector('#reg-password2').value;
        if (password !== password2) throw new Error('Пароли не совпадают');
        const data = await api('/auth/register', { method: 'POST', body: { name, email, password }, noRedirect: true });
        toast('Регистрация прошла успешно!');
        onSuccess(data);
      });
    });
  }

  /* ---------- Восстановление пароля: шаг 1 — запрос кода ---------- */
  function showForgot(email = '') {
    card.innerHTML = `
      ${brandHtml()}
      <h2>Восстановление пароля</h2>
      <p class="auth-desc">Укажите email, который использовали при регистрации</p>
      <form id="forgot-form" novalidate>
        <div class="form-error"></div>
        <label class="field">
          <span>Email</span>
          <input class="input" type="email" id="forgot-email" placeholder="you@example.com" value="${esc(email)}" required>
        </label>
        <button class="btn btn-primary" type="submit" style="width:100%;padding:12px">Получить код</button>
      </form>
      <div class="auth-switch">
        <button class="link-btn" type="button" id="back-login">← Вернуться ко входу</button>
      </div>`;

    card.querySelector('#back-login').addEventListener('click', () => showLogin());

    const form = card.querySelector('#forgot-form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submit(form, async () => {
        const email = form.querySelector('#forgot-email').value.trim();
        if (!email) throw new Error('Введите email');
        const data = await api('/auth/forgot', { method: 'POST', body: { email } });
        showReset(email, data.demo_code);
      });
    });
  }

  /* ---------- Восстановление пароля: шаг 2 — новый пароль ---------- */
  function showReset(email, demoCode) {
    card.innerHTML = `
      ${brandHtml()}
      <h2>Новый пароль</h2>
      <p class="auth-desc">Введите код из 6 цифр и придумайте новый пароль для <b>${esc(email)}</b></p>
      ${demoCode ? `<div class="info-box" style="margin-bottom:16px">
        Код восстановления: <b style="font-size:16px;letter-spacing:2px">${esc(demoCode)}</b><br>
        В учебном проекте письма не отправляются, поэтому код показан прямо здесь. Код действует 15 минут.
      </div>` : ''}
      <form id="reset-form" novalidate>
        <div class="form-error"></div>
        <label class="field">
          <span>Код восстановления</span>
          <input class="input" type="text" id="reset-code" placeholder="6 цифр" value="${esc(demoCode || '')}" inputmode="numeric" maxlength="6" required>
        </label>
        <label class="field">
          <span>Новый пароль</span>
          <input class="input" type="password" id="reset-password" placeholder="Минимум 6 символов" autocomplete="new-password" required>
        </label>
        <label class="field">
          <span>Повторите новый пароль</span>
          <input class="input" type="password" id="reset-password2" placeholder="Ещё раз" autocomplete="new-password" required>
        </label>
        <button class="btn btn-primary" type="submit" style="width:100%;padding:12px">Сохранить новый пароль</button>
      </form>
      <div class="auth-switch">
        <button class="link-btn" type="button" id="back-login">← Вернуться ко входу</button>
      </div>`;

    card.querySelector('#back-login').addEventListener('click', () => showLogin(email));

    const form = card.querySelector('#reset-form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submit(form, async () => {
        const code = form.querySelector('#reset-code').value.trim();
        const password = form.querySelector('#reset-password').value;
        const password2 = form.querySelector('#reset-password2').value;
        if (password !== password2) throw new Error('Пароли не совпадают');
        await api('/auth/reset', { method: 'POST', body: { email, code, password } });
        toast('Пароль успешно изменён');
        showLogin(email, 'Пароль изменён. Теперь войдите с новым паролем');
      });
    });
  }

  showLogin();
}
