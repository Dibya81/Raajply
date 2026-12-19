// Staff sign-in for the live system, using Firebase Authentication's web API.
// The demo has its own sign-in and never uses this file's calls.
const KEY = 'raajply-session';
let conf = null, s = null, refreshing = null;
try { s = JSON.parse(localStorage.getItem(KEY)); } catch { /* storage blocked */ }

function keep(v) { s = v; try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* ignore */ } }
export const hasSession = () => !!s;
export const endSession = () => keep(null);

export async function config() {
  if (conf) return conf;
  const r = await fetch('/api/public/config');
  if (!r.ok) throw new Error('The system is not reachable right now. Please try again in a minute.');
  return (conf = await r.json());
}

const MSG = {
  INVALID_LOGIN_CREDENTIALS: 'Wrong email or password', INVALID_PASSWORD: 'Wrong email or password', EMAIL_NOT_FOUND: 'Wrong email or password',
  INVALID_EMAIL: 'Please enter a valid email address', MISSING_PASSWORD: 'Please enter your password', USER_DISABLED: 'This account is switched off. Ask the Managing Director.',
  TOO_MANY_ATTEMPTS_TRY_LATER: 'Too many attempts. Please wait a few minutes and try again.',
};
async function call(host, path, body) {
  const c = await config();
  const res = await fetch(`${c.emulator ? `http://${c.emulator}/` : 'https://'}${host}/v1/${path}?key=${encodeURIComponent(c.apiKey)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = String(d.error?.message || '').split(' ')[0];
    const e = new Error(MSG[code] || 'Sign-in is not working right now. Please try again.');
    e.code = code; e.status = res.status; throw e;
  }
  return d;
}

export async function signIn(email, password) {
  const d = await call('identitytoolkit.googleapis.com', 'accounts:signInWithPassword', { email, password, returnSecureToken: true });
  keep({ id: d.idToken, refresh: d.refreshToken, exp: Date.now() + Number(d.expiresIn) * 1000 });
}

/** Emails a link for choosing a password. Says nothing about whether the address is known. */
export async function sendPasswordLink(email) {
  try { await call('identitytoolkit.googleapis.com', 'accounts:sendOobCode', { requestType: 'PASSWORD_RESET', email }); } catch (e) { if (e.code !== 'EMAIL_NOT_FOUND') throw e; }
}

/** A valid token for the API. They last an hour and are renewed quietly. */
export async function idToken() {
  if (!s) return null;
  if (s.exp - Date.now() > 60000) return s.id;
  refreshing ||= call('securetoken.googleapis.com', 'token', { grant_type: 'refresh_token', refresh_token: s.refresh })
    .then((d) => keep({ id: d.id_token, refresh: d.refresh_token, exp: Date.now() + Number(d.expires_in) * 1000 }))
    .catch((e) => { if (e.status === 400 || e.status === 403) keep(null); else throw new Error('No connection. Please check the internet and try again.'); })
    .finally(() => { refreshing = null; });
  await refreshing;
  return s && s.id;
}
