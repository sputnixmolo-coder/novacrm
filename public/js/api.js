// Работа с сервером (API). Токен входа хранится в localStorage браузера.
const TOKEN_KEY = 'novacrm_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

export async function api(path, options = {}) {
  const { method = 'GET', body, noRedirect = false } = options;
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = 'Bearer ' + token;

  const fetchOptions = { method, headers };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    fetchOptions.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch('/api' + path, fetchOptions);
  } catch (err) {
    throw new Error('Нет связи с сервером. Проверьте, что сервер запущен');
  }

  let data = null;
  try {
    data = await response.json();
  } catch (err) {
    data = null;
  }

  if (!response.ok) {
    if (response.status === 401 && !noRedirect && token) {
      clearToken();
      window.dispatchEvent(new CustomEvent('auth:expired'));
    }
    throw new Error((data && data.error) || 'Ошибка запроса');
  }
  return data;
}

// Скачать файл (например, Excel) с сервера
export async function downloadFile(path, fallbackName = 'file.xlsx') {
  const token = getToken();
  const response = await fetch('/api' + path, {
    headers: token ? { Authorization: 'Bearer ' + token } : {},
  });

  if (!response.ok) {
    let message = 'Не удалось скачать файл';
    try {
      const data = await response.json();
      if (data && data.error) message = data.error;
    } catch (err) {
      // ответ не JSON — оставляем стандартное сообщение
    }
    throw new Error(message);
  }

  const disposition = response.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^";]+)"?/);
  const fileName = match ? match[1] : fallbackName;

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
