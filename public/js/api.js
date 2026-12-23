// Fetch wrapper: adds the session token, turns API errors into readable messages.
import { hasSession, endSession, idToken } from './session.js';

const KEY = 'timber-erp-token';
let token = null;
try { token = localStorage.getItem(KEY); } catch { /* storage blocked */ }

export function setToken(t) { token = t; if (!t) endSession(); try { if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY); } catch { /* ignore */ } }
export function hasToken() { return !!token || hasSession(); }

export async function api(path, { method = 'GET', body } = {}) {
  const bearer = hasSession() ? await idToken() : token;
  const text = body ? JSON.stringify(body) : undefined;
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
    body: text,
    keepalive: method !== 'GET' && (!text || text.length < 30000), // a saved entry still arrives if the page is closed
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (res.status === 401 && !path.startsWith('/api/auth')) {
    setToken(null);
    window.dispatchEvent(new Event('erp:logout'));
  }
  if (!res.ok) { const e = new Error((data && data.error) || `Request failed (${res.status})`); e.status = res.status; throw e; }
  return data;
}
export const get = (p) => api(p);
export const post = (p, body) => api(p, { method: 'POST', body });
export const put = (p, body) => api(p, { method: 'PUT', body });
