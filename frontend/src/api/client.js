const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
let accessToken = null;
let guestToken = null;

export const getToken = () => {
  return accessToken;
};

export const setToken = (token) => {
  if (token && String(token).trim() && token !== 'null' && token !== 'undefined') {
    accessToken = String(token).trim();
  }
};

export const clearToken = () => {
  accessToken = null;
  guestToken = null;
};

export const setGuestToken = (token) => {
  guestToken = token || null;
};
export const getGuestToken = () => guestToken;

export async function downloadApiFile(url, filename) {
  const headers = {};
  const token = getToken() || guestToken;
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${(import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')}${url}`, {
    headers,
    credentials: 'include',
  });
  if (!response.ok) {
    throw new Error(`Download failed with HTTP status ${response.status}`);
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export const isAuthError = (err) => {
  if (!err) return false;
  const msg = String(err.message || '').toLowerCase();
  return (
    err.status === 401 ||
    msg.includes('authorization token required') ||
    msg.includes('not authenticated') ||
    msg.includes('invalid token') ||
    msg.includes('token')
  );
};

async function rawFetch(url, options = {}) {
  const token = getToken();
  const headers = { ...(options.headers || {}) };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (!token && guestToken) {
    headers['Authorization'] = `Bearer ${guestToken}`;
  }

  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  return fetch(url, { ...options, headers, credentials: 'include' });
}

export async function apiRequest(url, options = {}) {
  const resolvedUrl = /^https?:\/\//i.test(url) ? url : `${API_BASE_URL}${url}`;
  let response = await rawFetch(resolvedUrl, options);

  if (response.status === 204) {
    return null;
  }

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
          ? data.detail.map((e) => e.msg || String(e)).join(', ')
          : typeof data === 'string' && data.trim()
            ? data.trim()
            : `HTTP error ${response.status}`;
    const err = new Error(message);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
}