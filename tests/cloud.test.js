'use strict';
// The live system: Firestore data and Firebase sign-in, against the local emulators (never the real project).
//   npm run test:cloud
// Two separate server processes share one database, the way Cloud Functions instances do.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { spawn } = require('node:child_process');

const PROJECT = 'demo-raajply'; // "demo-" projects can only ever reach emulators
const FS = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8085';
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const OWNER = 'owner@example.com';
// Cold starts are slower than the calls themselves, so up() waits for both servers
const A = 'http://127.0.0.1:4611', B = 'http://127.0.0.1:4612';
const procs = [];
const tok = {};

function server(port) {
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], {
    env: { ...process.env, PORT: String(port), ERP_STORE: 'firestore', ERP_PROJECT: PROJECT, GCLOUD_PROJECT: PROJECT, FIRESTORE_EMULATOR_HOST: FS, FIREBASE_AUTH_EMULATOR_HOST: AUTH, ERP_OWNER_EMAIL: OWNER, ERP_WEB_API_KEY: 'fake-key', TZ: 'Asia/Kolkata' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  procs.push(p);
  return p;
}
async function up(base) {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${base}/api/health`)).ok) return; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 150)); }
  throw new Error(`${base} did not start`);
}
async function call(method, p, body, who, base = A) {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(who ? { Authorization: `Bearer ${tok[who] || who}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => null) };
}
const get = (p, who, base) => call('GET', p, null, who, base);
const post = (p, b, who, base) => call('POST', p, b, who, base);
const ok = (r) => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
async function idp(action, body) {
  const r = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:${action}?key=fake-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true, ...body }) });
  return { status: r.status, data: await r.json() };
}
/** Follow the emailed link: choose a password, then sign in. */
async function choosePassword(email, password) {
  await idp('sendOobCode', { requestType: 'PASSWORD_RESET', email });
  const { oobCodes } = await (await fetch(`http://${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`)).json();
  const { oobCode } = oobCodes.filter((c) => c.email === email).pop();
  await idp('resetPassword', { oobCode, newPassword: password });
  return (await idp('signInWithPassword', { email, password })).data.idToken;
}

test.before(async () => {
  await fetch(`http://${FS}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`http://${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
  server(4611); server(4612); // start together on an empty database
  await Promise.all([up(A), up(B)]);
});
test.after(() => procs.forEach((p) => p.kill()));

test('demo doors are shut and nothing is open without signing in', async () => {
  assert.equal((await post('/api/auth/demo-login', { role: 'owner' })).status, 404);
  assert.equal((await post('/api/auth/login', { username: 'md', password: 'demo123' })).status, 404);
  assert.equal((await post('/api/admin/reset-demo')).status, 404);
  assert.deepEqual((await get('/api/demo/roles')).data, []);
  for (const p of ['/api/me', '/api/masters', '/api/dashboard', '/api/admin/users']) assert.equal((await get(p)).status, 401, p);
  assert.equal((await get('/api/me', 'forged.token.here')).status, 401);
  const direct = await fetch(`http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents/_singles/company`);
  assert.equal(direct.status, 403, 'the database refuses browsers');
});

test('only the proven owner email can claim the first account', async () => {
  const stranger = (await idp('signUp', { email: 'stranger@example.com', password: 'stranger-pass' })).data.idToken;
  assert.equal((await post('/api/auth/session', null, stranger)).status, 403);
  const squat = (await idp('signUp', { email: OWNER, password: 'squatter-pass' })).data.idToken;
  assert.equal((await post('/api/auth/session', null, squat)).status, 403, 'email not verified');
  tok.md = await choosePassword(OWNER, 'owner-pass-1');
  const r = ok(await post('/api/auth/session', null, 'md'));
  assert.equal(r.user.role, 'owner');
  assert.ok(!('uid' in r.user));
  assert.equal((await get('/api/masters', stranger)).status, 401);
});

test('owner adds staff; roles are enforced', async () => {
  const add = (name, email, role) => post('/api/admin/users', { name, email, role }, 'md');
  ok(await add('Accounts Person', 'Acc@example.com', 'accounts'));
  ok(await add('Production Person', 'prod@example.com', 'production'));
  assert.equal((await add('Again', 'acc@example.com', 'owner')).status, 409);
  assert.equal((await add('Bad', 'nope', 'accounts')).status, 400);
  assert.equal((await add('Bad', 'x@example.com', 'constructor')).status, 400);
  tok.acc = await choosePassword('acc@example.com', 'acc-pass-12');
  tok.prod = await choosePassword('prod@example.com', 'prod-pass-12');
  for (const w of ['acc', 'prod']) ok(await post('/api/auth/session', null, w, B));
  assert.equal((await get('/api/finance/overview', 'prod')).status, 403);
  assert.equal((await post('/api/admin/users', { name: 'X', email: 'y@example.com', role: 'owner' }, 'acc')).status, 403);
  assert.equal((await call('PUT', '/api/admin/users/u-001', { active: false }, 'md')).status, 400, 'cannot lock yourself out');
});

test('every screen opens on an empty system, with no sample people or money', async () => {
  const m = ok(await get('/api/masters', 'md'));
  assert.equal(m.company.demo, false);
  assert.equal(m.distributors.length + m.suppliers.length, 0);
  assert.ok(m.products.length >= 17 && m.products.every((p) => p.rate === 0));
  const { Router } = require('../server/router');
  const r = new Router();
  for (const f of ['core', 'ops', 'sales', 'finance', 'admin', 'dashboard', 'reports', 'plant']) require(`../server/routes/${f}`)(r);
  const gets = r.routes.filter((x) => x.method === 'GET' && !x.pattern.includes(':')).map((x) => x.pattern);
  assert.ok(gets.length > 20);
  for (const p of gets) ok(await get(p, 'md').then((x) => ({ ...x, data: x.status === 200 ? 1 : [p, x.data] })));
  assert.equal(ok(await get('/api/finance/book/bank', 'md')).balance, 0);
});

let logs, order;
test('logs to invoice, across two servers', async () => {
  const sup = ok(await post('/api/masters/suppliers', { name: 'Farmer One', type: 'Farmer', species: ['TEAK'], paymentDays: 7 }, 'acc'));
  const ge = ok(await post('/api/yard/gate-entries', { supplierId: sup.id, species: 'TEAK', rate: 1300, vehicle: 'KA42A1', transitPass: 'TP1', logs: Array.from({ length: 10 }, () => ({ girth: 48, length: 12 })) }, 'prod', B));
  logs = ok(await get('/api/yard/logs?status=In%20yard', 'prod', A));
  assert.equal(logs.length, 10, 'server A sees what server B saved');
  const bad = await post('/api/yard/gate-entries', { supplierId: sup.id, species: 'TEAK', rate: 1300, vehicle: 'KA42A1', transitPass: 'TP1', logs: [{ girth: 48, length: 12 }, { girth: 'x', length: 1 }] }, 'prod');
  assert.equal(bad.status, 400);
  assert.equal(ok(await get('/api/yard/summary', 'prod')).inYard.logs, 10, 'a refused entry leaves nothing behind');
  const wo = ok(await post('/api/production/work-orders', { species: 'TEAK', logIds: logs.map((l) => l.id) }, 'prod'));
  ok(await post(`/api/production/work-orders/${wo.id}/output`, { veneerCft: 90, outputs: [{ productId: 'MR-18', qty: 40 }] }, 'prod', B));
  const d = ok(await post('/api/masters/distributors', { name: 'Dealer One', city: 'Mysuru', state: 'Karnataka', creditLimit: 5000000, creditDays: 30, discount: 0 }, 'acc'));
  const line = { distributorId: d.id, lines: [{ productId: 'MR-18', qty: 30 }] };
  assert.equal((await post('/api/sales/orders', line, 'acc')).status, 400, 'no rate yet');
  ok(await call('PUT', '/api/masters/products/MR-18', { rate: 80 }, 'acc'));
  order = ok(await post('/api/sales/orders', line, 'acc'));
  ok(await post(`/api/sales/orders/${order.id}/approve`, {}, 'acc'));
  const truck = { orderId: order.id, vehicle: 'KA42B1', driver: 'Driver' };
  assert.equal((await post('/api/dispatch', truck, 'prod')).status, 409, 'no GSTIN yet');
  ok(await call('PUT', '/api/admin/settings', { gstin: '29ABCDE1234F1Z5', openingBank: 1000 }, 'md'));
  assert.equal((await post('/api/dispatch', { ...truck, ewayBill: '12' }, 'prod')).status, 400);
  // The same truck saved at the same moment on both servers: exactly one invoice
  const both = await Promise.all([post('/api/dispatch', truck, 'prod', A), post('/api/dispatch', truck, 'acc', B)]);
  assert.deepEqual(both.map((x) => x.status).sort(), [200, 409]);
  const inv = ok(await get('/api/finance/invoices', 'acc'));
  const list = Array.isArray(inv) ? inv : inv.rows || inv.invoices;
  assert.equal(list.length, 1);
  const full = ok(await get(`/api/finance/invoices/${encodeURIComponent(list[0].id)}`, 'acc', B));
  assert.ok(!full.irn && !full.ackNo && !full.ewayBill, 'no invented government numbers');
  assert.equal(ok(await get('/api/inventory/stock', 'prod')).products.find((p) => p.id === 'MR-18').total, 10);
  assert.equal(ok(await get('/api/finance/book/bank', 'acc')).balance, 1000);
  assert.ok(ge.id);
});

test('many people saving at once: no lost entries, no repeated numbers, no overselling', async () => {
  ok(await post('/api/stores/purchase', { vendor: 'V', billNo: 'B1', lines: [{ itemId: 'UF', qty: 10, rate: 5 }] }, 'acc'));
  const issues = await Promise.all(Array.from({ length: 16 }, (_, i) => post('/api/stores/issue', { itemId: 'UF', qty: 1, issuedTo: `S${i}` }, 'prod', i % 2 ? A : B)));
  const good = issues.filter((r) => r.status === 200);
  assert.equal(good.length, 10, JSON.stringify(issues.map((r) => r.status)));
  assert.equal(new Set(good.map((r) => r.data.no)).size, 10);
  assert.ok(issues.filter((r) => r.status !== 200).every((r) => r.status === 409));
  assert.equal(ok(await get('/api/stores', 'prod')).items.find((i) => i.id === 'UF').qty, 0);
});

test('a switched-off person is out at once, on every server', async () => {
  const u = ok(await get('/api/admin/users', 'md')).find((x) => x.email === 'prod@example.com');
  assert.ok(!('uid' in u));
  ok(await call('PUT', `/api/admin/users/${u.id}`, { active: false }, 'md', A));
  assert.equal((await get('/api/me', 'prod', B)).status, 401);
  // The Firebase account is shared with the factory app, so it keeps working there; this software refuses the person
  const s = await idp('signInWithPassword', { email: 'prod@example.com', password: 'prod-pass-12' }); assert.equal(s.status, 200);
  assert.equal((await post('/api/auth/session', {}, s.data.idToken)).status, 403); assert.equal((await get('/api/me', s.data.idToken, B)).status, 401);
  ok(await call('PUT', `/api/admin/users/${u.id}`, { active: true }, 'md', B));
  assert.equal((await get('/api/me', 'prod', A)).status, 401, 'old sessions stay closed');
});

test('adding the factory Admin as staff leaves their password and sessions alone', async () => {
  const email = 'factory-admin@example.com'; await idp('signUp', { email, password: 'first-pass-1' }); await choosePassword(email, 'admin-pass-1');
  const u = ok(await post('/api/admin/users', { email, name: 'Factory Admin', role: 'accounts' }, 'md'));
  for (const active of [false, true]) { ok(await call('PUT', `/api/admin/users/${u.id}`, { active }, 'md')); assert.equal((await idp('signInWithPassword', { email, password: 'admin-pass-1' })).status, 200); }
});

test('everything is still there after a restart', async () => {
  const before = ok(await get('/api/admin/audit', 'md'));
  server(4613);
  const C = 'http://127.0.0.1:4613';
  await up(C);
  const after = ok(await get('/api/admin/audit', 'md', C));
  assert.deepEqual(after.rows, before.rows);
  assert.ok(after.rows.some((a) => a.entity === 'Invoice'));
  assert.deepEqual(ok(await get('/api/inventory/stock', 'md', C)), ok(await get('/api/inventory/stock', 'md', A)));
  assert.equal(ok(await get('/api/sales/orders', 'md', C))[0].status, 'Dispatched');
});
