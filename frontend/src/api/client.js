
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

let accessToken = null;
let guestToken = null;

export const getToken = () => accessToken;

export const setToken = (token) => {
  if (token && String(token).trim() && token !== 'null' && token !== 'undefined') {
    accessToken = String(token).trim();
  }
};

export const clearToken = () => {
  accessToken = null;
};

export const getGuestToken = () => guestToken;

export const setGuestToken = (token) => {
  guestToken = token && String(token).trim()
    ? String(token).trim()
    : null;
};

export const clearGuestToken = () => {
  guestToken = null;
};

async function rawFetch(url, options = {}) {
  const token = getToken();
  const guest = getGuestToken();
  const headers = { ...(options.headers || {}) };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
    delete headers['X-Guest-Token'];
  } else if (guest) {
    headers['X-Guest-Token'] = guest;
  }

  if (
    options.body &&
    !(options.body instanceof FormData) &&
    !headers['Content-Type']
  ) {
    headers['Content-Type'] = 'application/json';
  }

  return fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });
}

export async function apiRequest(url, options = {}) {
  const resolvedUrl = /^https?:\/\//i.test(url)
    ? url
    : `${API_BASE_URL}${url}`;

  const response = await rawFetch(resolvedUrl, options);

  if (response.status === 204) return null;

  const rawText = await response.text();
  let data = null;

  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = rawText;
    }
  }

  if (!response.ok) {
    const message =
      typeof data?.detail === 'string'
        ? data.detail
        : Array.isArray(data?.detail)
          ? data.detail.map(e => e.msg || String(e)).join(', ')
          : typeof data === 'string' && data.trim()
            ? data.trim()
            : `Помилка HTTP ${response.status}`;

    const err = new Error(message);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
}

export async function downloadApiFile(url, fallbackFilename = 'download') {
  const resolvedUrl = /^https?:\/\//i.test(url)
    ? url
    : `${API_BASE_URL}${url}`;

  const response = await rawFetch(resolvedUrl);

  if (!response.ok) {
    let message = `Помилка HTTP ${response.status}`;

    try {
      const data = await response.json();
      if (typeof data?.detail === 'string') {
        message = data.detail;
      } else if (Array.isArray(data?.detail)) {
        message = data.detail.map(e => e.msg || String(e)).join(', ');
      }
    } catch {
      const text = await response.text();
      if (text.trim()) message = text.trim();
    }

    const err = new Error(message);
    err.status = response.status;
    throw err;
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fallbackFilename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}
