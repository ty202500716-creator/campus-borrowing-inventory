import axios from 'axios';

export const TOKEN_KEY = 'ces_token';
const base = import.meta.env.VITE_API_URL || '';

export const tokenStore = {
  get() { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
  set(t) { try { localStorage.setItem(TOKEN_KEY, t); } catch { /* storage blocked */ } },
  clear() { try { localStorage.removeItem(TOKEN_KEY); } catch { /* storage blocked */ } },
};

export const api = axios.create({ baseURL: `${base}/api`, timeout: 30000 });

const dataRefreshChannel = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
  ? new BroadcastChannel('ces-data-refresh')
  : null;

if (dataRefreshChannel) {
  dataRefreshChannel.addEventListener('message', () => window.dispatchEvent(new Event('data:refresh')));
}

function announceDataRefresh() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event('data:refresh'));
  dataRefreshChannel?.postMessage('refresh');
}

api.interceptors.request.use((config) => {
  const t = tokenStore.get();
  if (t) config.headers.Authorization = `Bearer ${t}`;
  return config;
});

api.interceptors.response.use(
  (r) => {
    if (['post', 'put', 'patch', 'delete'].includes(r.config?.method?.toLowerCase())) announceDataRefresh();
    return r;
  },
  (err) => {
    const status = err.response?.status;
    const data = err.response?.data;
    const isLogin = err.config?.url?.includes('/auth/login');
    if (status === 401 && !isLogin && tokenStore.get()) {
      tokenStore.clear();
      window.dispatchEvent(new Event('auth:expired'));
    }
    // Normalise: err.message is always human-readable; err.fields maps field name -> message.
    let message = data?.error;
    const proxyFailure = typeof data === 'string' && /<html|<!doctype html|proxy|ECONNREFUSED/i.test(data);
    if (!message && (proxyFailure || status === 502 || status === 503)) {
      message = 'Cannot reach the API server. Start it from the server folder and try again.';
    }
    if (!message && status === 500 && isLogin) {
      message = 'The server could not complete sign-in. Make sure the API and PostgreSQL are running, then try again.';
    }
    if (!message) message = err.response ? 'Something went wrong. Please try again.' : 'Cannot reach the server. Check your connection and try again.';
    const e = new Error(message);
    e.status = status;
    e.code = data?.code;
    e.fields = data?.details && typeof data.details === 'object' ? data.details : {};
    throw e;
  },
);

/** Removes empty values so they are not sent as ?key= */
export function clean(params = {}) {
  return Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined));
}

export const get = (url, params) => api.get(url, { params: clean(params) }).then((r) => r.data);
export const post = (url, body) => api.post(url, body).then((r) => r.data);
export const put = (url, body) => api.put(url, body).then((r) => r.data);
export const del = (url) => api.delete(url).then((r) => r.data);
export const postForm = (url, form) => api.post(url, form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 }).then((r) => r.data);
export const putForm = (url, form) => api.put(url, form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 }).then((r) => r.data);

/** Fetches a protected file (photos need the Authorization header, which <img> cannot send). */
export async function fetchBlob(url) {
  const r = await api.get(url.replace(/^\/api/, ''), { responseType: 'blob' });
  return r.data;
}

export async function downloadCsv(url, params, filename) {
  const r = await api.get(url, { params: clean({ ...params, format: 'csv' }), responseType: 'blob' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(r.data);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Public URL for an equipment image path such as "equipment/abc.jpg" or "samples/x.png". */
export const imageUrl = (p) => (p ? `${base}/uploads/${p}` : null);
