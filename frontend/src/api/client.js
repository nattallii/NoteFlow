const TOKEN_KEY = 'noteflow_access_token';

const DEMO_USER = {
  username: 'noteflow_studio',
  email: 'studio@noteflow.app',
  password: 'StudioUser!2026',
};

let authPromise = null;

export const getToken = () => {
  const raw = localStorage.getItem(TOKEN_KEY);
  if (!raw) return null;
  const cleaned = String(raw).trim();
  if (!cleaned || cleaned === 'null' || cleaned === 'undefined') {
    return null;
  }
  return cleaned;
};

export const setToken = (token) => {
  if (token && String(token).trim() && token !== 'null' && token !== 'undefined') {
    localStorage.setItem(TOKEN_KEY, String(token).trim());
  }
};

export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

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

async function requestDemoToken() {
  try {
    const loginRes = await fetch('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: DEMO_USER.email,
        password: DEMO_USER.password,
      }),
    });

    if (loginRes.ok) {
      const loginData = await loginRes.json().catch(() => null);
      if (loginData?.access_token) {
        setToken(loginData.access_token);
        return loginData.access_token;
      }
    }

    const regRes = await fetch('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(DEMO_USER),
    });

    if (regRes.ok) {
      const regData = await regRes.json().catch(() => null);
      if (regData?.access_token) {
        setToken(regData.access_token);
        return regData.access_token;
      }

      const afterLogin = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: DEMO_USER.email,
          password: DEMO_USER.password,
        }),
      });

      if (afterLogin.ok) {
        const afterData = await afterLogin.json().catch(() => null);
        if (afterData?.access_token) {
          setToken(afterData.access_token);
          return afterData.access_token;
        }
      }
    }
  } catch {
    // Ігноруємо помилки мережі при спробі отримати дев-токен
  }

  return getToken();
}

export async function ensureDemoToken(forceRefresh = false) {
  if (!forceRefresh) {
    const existing = getToken();
    if (existing) return existing;
  }

  if (authPromise) {
    return authPromise;
  }

  authPromise = requestDemoToken().finally(() => {
    authPromise = null;
  });

  return authPromise;
}

async function rawFetch(url, options = {}) {
  const token = getToken();
  const headers = { ...(options.headers || {}) };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  return fetch(url, { ...options, headers });
}

export async function apiRequest(url, options = {}, allowRetryAuth = true) {
  const isAuthRoute = url.includes('/auth/');

  if (!isAuthRoute && !getToken()) {
    await ensureDemoToken(false);
  }

  let response = await rawFetch(url, options);

  if (!isAuthRoute && allowRetryAuth && (response.status === 401 || response.status === 422)) {
    const cloned = response.clone();
    const errBody = await cloned.json().catch(() => null);
    const missingAuthHeader =
      Array.isArray(errBody?.detail) &&
      errBody.detail.some(
        (item) => Array.isArray(item?.loc) && item.loc.includes('Authorization')
      );

    if (response.status === 401 || missingAuthHeader) {
      const freshToken = await ensureDemoToken(true);
      if (freshToken) {
        response = await rawFetch(url, options);
      }
    }
  }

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