'use strict';
/**
 * Admin's email and password. Firebase keeps the password and sends the emails; this app never stores it.
 * Production and Finance have passwords that Admin sets in Settings, see index.js.
 *   FACTORY_WEB_KEY  the web API key of the Firebase project. Without it (on this computer) there is no email login.
 *   FACTORY_URL      the page the email leads back to
 */
const crypto = require('crypto');
const { HttpError } = require('../util');
const on = () => !!process.env.FACTORY_WEB_KEY;
const auth = () => { const { db } = require('../firebase'); db(); return require('firebase-admin/auth').getAuth(); }; // db() starts the Firebase app

async function call(what, data) {
  const emu = process.env.FIREBASE_AUTH_EMULATOR_HOST; let r, d;
  try { r = await fetch(`${emu ? `http://${emu}/` : 'https://'}identitytoolkit.googleapis.com/v1/accounts:${what}?key=${encodeURIComponent(process.env.FACTORY_WEB_KEY)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), signal: AbortSignal.timeout(15000) }); d = await r.json(); }
  catch (e) { console.error('[mail]', what, e.message); throw new HttpError(503, 'The login service did not answer. Try again in a minute.'); }
  return r.ok ? { ok: true, d } : { ok: false, why: String(d?.error?.message || r.status).split(' ')[0] };
}
/** Is this the right password? */
async function check(email, password) {
  const r = await call('signInWithPassword', { email, password, returnSecureToken: true }); if (r.ok) return r.d.localId;
  if (/^(INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND|USER_DISABLED|MISSING_PASSWORD)$/.test(r.why)) return null;
  if (r.why === 'TOO_MANY_ATTEMPTS_TRY_LATER') throw new HttpError(429, 'Too many wrong tries. Wait a few minutes, or use Forgot password.');
  console.error('[mail] sign-in', r.why); throw new HttpError(503, 'The login service did not answer. Try again in a minute.');
}
/** The account for this email. A password somebody else gave an unconfirmed address stops working. */
async function account(email) {
  const password = crypto.randomBytes(24).toString('base64url');
  try { return (await auth().createUser({ email, password })).uid; } catch (e) {
    if (e.code === 'auth/invalid-email') throw new HttpError(400, 'Check the email address'); if (e.code !== 'auth/email-already-exists') throw e;
    const u = await auth().getUserByEmail(email); if (!u.emailVerified) { await auth().updateUser(u.uid, { password }); await auth().revokeRefreshTokens(u.uid); } return u.uid;
  }
}
/** The email with the link to choose a password. */
async function send(email) {
  const r = await call('sendOobCode', { requestType: 'PASSWORD_RESET', email, ...(process.env.FACTORY_URL ? { continueUrl: process.env.FACTORY_URL } : {}) });
  if (!r.ok) { console.error('[mail] send', r.why); throw new HttpError(503, 'The email could not be sent. Try again in a few minutes.'); }
}
/** The link in that email. Without a new password it only says whose link it is. */
async function choose(code, password) {
  const r = await call('resetPassword', { oobCode: code, ...(password ? { newPassword: password } : {}) }); if (r.ok) return r.d.email;
  if (/^(EXPIRED_OOB_CODE|INVALID_OOB_CODE|MISSING_OOB_CODE|USER_DISABLED|EMAIL_NOT_FOUND|USER_NOT_FOUND)$/.test(r.why)) throw new HttpError(410, 'It was used already, or it is older than one hour.');
  if (/^(WEAK_PASSWORD|PASSWORD_DOES_NOT_MEET_REQUIREMENTS)$/.test(r.why)) throw new HttpError(400, 'Choose a longer password');
  if (r.why === 'TOO_MANY_ATTEMPTS_TRY_LATER') throw new HttpError(429, 'Too many tries. Wait a few minutes.');
  console.error('[mail] choose', r.why); throw new HttpError(503, 'The login service did not answer. Try again in a minute.');
}
/** Sign-ins older than this no longer count: the password was changed since. Asked at most once a minute. */
const seen = new Map();
async function since(uid) {
  const c = seen.get(uid); if (c && Date.now() - c.at < 60e3) return c.t;
  const u = await auth().getUser(uid).catch((e) => { if (e.code === 'auth/user-not-found') return { disabled: true }; throw e; });
  const t = u.disabled ? Infinity : Date.parse(u.tokensValidAfterTime || 0) || 0; seen.set(uid, { at: Date.now(), t }); return t;
}
module.exports = { on, check, account, send, choose, since };
