'use strict';
/** Sign-in and staff accounts for the live system (Firebase Authentication). Replaces the demo sign-in. */
const store = require('../db');
const auth = require('../auth');
const audit = require('../services/audit');
const firebase = require('../firebase');
const { HttpError, today } = require('../util');
const { ROLES, can } = require('../permissions');
const { str, find } = require('./helpers');

const own = (fn) => Object.assign(fn, { own: true });
const nowSec = () => Math.floor(Date.now() / 1000);
const safe = ({ passwordHash, uid, sessionsFrom, ...u }) => ({ ...u, roleName: ROLES[u.role]?.name });
const cleanEmail = (v) => {
  const e = str(v, 'Email', { max: 120 }).toLowerCase();
  if (!/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(e)) throw new HttpError(400, 'Please enter a valid email address');
  return e;
};

module.exports = function register(r) {
  r.get('/api/public/config', null, () => ({
    signIn: 'firebase', apiKey: process.env.ERP_WEB_API_KEY || '',
    emulator: process.env.FIREBASE_AUTH_EMULATOR_HOST || undefined,
  }));

  // The demo doors stay shut on the live system, whatever the data says
  for (const p of ['/api/auth/login', '/api/auth/demo-login', '/api/admin/reset-demo']) r.post(p, null, own(() => { throw new HttpError(404, 'Not available'); }));
  r.get('/api/demo/roles', null, () => []);

  /** Called once after each sign-in: lets the person in, and records it. */
  r.post('/api/auth/session', null, own(async ({ req }) => {
    const t = await firebase.verify(auth.bearer(req));
    if (!t) throw new HttpError(401, 'Please sign in again');
    return store.mutate(() => {
      const db = store.get();
      let u = db.users.find((x) => x.uid === t.uid);
      const ownerEmail = String(process.env.ERP_OWNER_EMAIL || '').trim().toLowerCase();
      // Very first sign-in: the configured owner, whose email address has been proven by a link sent to it
      if (!u && !db.users.length && ownerEmail && t.email_verified && String(t.email).toLowerCase() === ownerEmail) {
        u = { id: store.nextNo('USR', 'u', 3), uid: t.uid, name: 'Managing Director', username: ownerEmail, email: ownerEmail, phone: '', role: 'owner', active: true, createdAt: today() };
        db.users.push(u);
        audit.log(u, 'create', 'User', u.username, 'First sign-in: Managing Director account created');
      }
      if (!u || !u.active) throw new HttpError(403, 'This email has no access to the software. Ask the Managing Director to add you.');
      if (t.auth_time < (u.sessionsFrom || 0)) throw new HttpError(401, 'Please sign in again');
      audit.log(u, 'login', 'User', u.username, `${u.name} signed in`);
      store.save();
      return { user: auth.publicUser(u) };
    });
  }));

  r.get('/api/admin/users', 'admin.users', () => store.get().users.map(safe));

  r.post('/api/admin/users', 'admin.users', own(async ({ body, user }) => {
    const email = cleanEmail(body.email);
    const name = str(body.name, 'Name', { max: 60 });
    const phone = str(body.phone, 'Phone', { required: false, max: 20 });
    if (!Object.hasOwn(ROLES, body.role)) throw new HttpError(400, 'Choose a role');
    const mustBeNew = () => { if (store.get().users.some((u) => u.email === email)) throw new HttpError(409, 'Someone with this email is already on the list'); };
    mustBeNew();
    const acc = await firebase.createAccount(email, name);
    try {
      return await store.mutate(() => {
        mustBeNew();
        const me = stillAllowed(user);
        const u = { id: store.nextNo('USR', 'u', 3), uid: acc.uid, name, username: email, email, phone, role: body.role, active: true, createdAt: today(), sessionsFrom: nowSec() };
        store.get().users.push(u);
        audit.log(me, 'create', 'User', email, `Added ${name} as ${ROLES[u.role].name}`);
        store.save();
        return safe(u);
      });
    } catch (e) {
      if (acc.created && !store.get().users.some((u) => u.uid === acc.uid)) await firebase.removeAccount(acc.uid).catch((x) => console.error('[auth] clean-up failed', x.message));
      throw e;
    }
  }));

  r.put('/api/admin/users/:id', 'admin.users', own(async ({ params, body, user }) => {
    if (body.password) throw new HttpError(400, 'Passwords are changed from the emailed link, not here');
    const out = await store.mutate(() => {
      const me = stillAllowed(user);
      const u = find('users', params.id, 'User');
      const before = { role: u.role, active: u.active, name: u.name };
      if (body.role !== undefined) {
        if (!Object.hasOwn(ROLES, body.role)) throw new HttpError(400, 'Unknown role');
        if (u.id === me.id && body.role !== u.role) throw new HttpError(400, "You can't change your own role");
        u.role = body.role;
      }
      if (body.active !== undefined) {
        if (u.id === me.id && !body.active) throw new HttpError(400, "You can't disable your own account");
        if (u.active && !body.active) u.sessionsFrom = nowSec() + 1; // ends sessions that are already open
        u.active = !!body.active;
      }
      if (body.name !== undefined) u.name = str(body.name, 'Name', { max: 60 });
      audit.log(me, 'update', 'User', u.username, `Updated ${u.name}`, { before, after: { role: u.role, active: u.active, name: u.name } });
      store.save();
      return { uid: u.uid, changed: before.active !== u.active, active: u.active, user: safe(u) };
    });
    // Our own record decides who gets in here. The Firebase account is shared with the factory app, so it is never closed.
    if (out.changed && out.active) await firebase.enable(out.uid);
    return out.user;
  }));
};

function stillAllowed(user) {
  const me = store.get().users.find((u) => u.id === user.id && u.active);
  if (!can(me, 'admin.users')) throw new HttpError(403, 'Your role does not have access to this');
  return me;
}
