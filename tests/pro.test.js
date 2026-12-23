'use strict';
// Pro plan features: alerts, SMS, suggested orders, tags, distributor report, Tally sync, MD trends, data export.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raajply-pro-test-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_SECRET: 'test-secret', ERP_NO_BACKUP: '1', ERP_TODAY: '2026-12-18' });
const { start } = require('../server/server');
const store = require('../server/db');
let server, base;
const tok = {};
async function call(method, p, body, who = 'owner') {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok[who]}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => null) };
}
const ok = async (...a) => { const r = await call(...a); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
test.before(async () => {
  server = await start(0); base = `http://127.0.0.1:${server.address().port}`;
  for (const role of ['owner', 'accounts', 'production']) tok[role] = (await (await fetch(`${base}/api/auth/demo-login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role }) })).json()).token;
});
test.after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('low stock: one WhatsApp when an item first runs low, again only after a refill', async () => {
  const it = (await ok('GET', '/api/stores')).items.find((i) => i.status === 'OK' && i.qty - i.reorder >= 2);
  const mine = async () => (await ok('GET', '/api/messages')).messages.filter((m) => m.channel === 'WhatsApp' && m.ref === it.id && m.date === '2026-12-18');
  const before = (await mine()).length;
  const issue = (qty) => ok('POST', '/api/stores/issue', { itemId: it.id, qty, issuedTo: 'Hot press' }, 'production');
  await issue(it.qty - it.reorder + 1);
  assert.equal((await mine()).length, before + 1);
  assert.equal((await mine())[0].status, 'Demo');
  await issue(0.5);
  assert.equal((await mine()).length, before + 1, 'no repeat while still low');
  await ok('POST', '/api/stores/purchase', { vendor: 'Test', billNo: '1', lines: [{ itemId: it.id, qty: it.reorder * 3, rate: 1 }] }, 'accounts');
  await issue(it.reorder * 3);
  assert.equal((await mine()).length, before + 2);
});

test('SMS to the distributor when a truck leaves; Tally sync sends new entries once', async () => {
  const approved = store.get().orders.find((o) => o.status === 'Approved');
  assert.ok(approved, 'demo data has an approved order');
  assert.equal((await call('PUT', '/api/messages/settings', { tally: true }, 'accounts')).status, 403);
  await ok('PUT', '/api/messages/settings', { tally: true });
  assert.equal((await ok('GET', '/api/tally')).pending.sales, 0);
  const n = (await ok('GET', '/api/tally')).exports.length;
  const d = await ok('POST', '/api/dispatch', { orderId: approved.id, vehicle: 'KA-42-B-4471', driver: 'Ramesh · +91 98450 11223' }, 'production');
  const sms = (await ok('GET', '/api/messages')).messages.find((m) => m.ref === d.dispatchId);
  assert.match(sms.text, /KA-42-B-4471/); assert.ok(sms.text.includes(d.invoiceId));
  const t = await ok('GET', '/api/tally');
  assert.equal(t.pending.sales, 0); assert.equal(t.exports.length, n + 1); assert.equal(t.exports[0].sales, 1);
  // scanning the slip marks it delivered
  assert.equal((await ok('GET', `/api/scan?code=${d.dispatchId}`, null, 'production')).status, 'In transit');
  await ok('POST', `/api/dispatch/${d.dispatchId}/deliver`, null, 'production');
  assert.ok((await ok('GET', '/api/messages')).messages.some((m) => m.kind === 'Delivered' && m.ref === d.dispatchId));
});

test('stock review: verdicts match the stock, faster use raises the suggestion', async () => {
  const a = await ok('GET', '/api/review');
  assert.ok(a.sheets.some((s) => s.verdict === 'No sales in 90 days' && s.id === 'MR-06-7' && s.qty === 140));
  for (const s of a.supplies) assert.equal(s.suggest > 0, s.verdict !== 'Enough for now', s.name);
  const it = a.supplies.find((s) => s.suggest > 0 && s.qty > 4);
  await ok('POST', '/api/stores/issue', { itemId: it.id, qty: Math.floor(it.qty * 0.7), issuedTo: 'Hot press' }, 'production');
  const b = (await ok('GET', '/api/review')).supplies.find((s) => s.id === it.id);
  assert.ok(b.perDay > it.perDay && b.suggest > it.suggest);
});

test('tags: find a log by full tag or last digits, move it, keep a record; stacks too', async () => {
  const log = store.get().logs.filter((l) => l.status === 'In yard').pop();
  assert.equal((await ok('GET', `/api/scan?code=${log.id.toLowerCase()}`, null, 'production')).cft, log.cft);
  assert.equal((await ok('GET', `/api/scan?code=${Number(log.id.split('-')[1])}`, null, 'production')).code, log.id);
  assert.equal((await ok('POST', '/api/scan/move', { code: log.id, place: 'Bay C' }, 'production')).place, 'Bay C');
  assert.equal((await ok('GET', `/api/scan?code=${log.id}`, null, 'production')).place, 'Bay C');
  assert.ok((await ok('GET', '/api/admin/audit?limit=3')).rows.some((r) => r.entityId === log.id));
  await ok('POST', '/api/scan/move', { code: 'RP-MR-06', place: 'Rack 2' }, 'production');
  assert.equal((await call('POST', '/api/scan/move', { code: log.id, place: 'X' }, 'accounts')).status, 403);
  assert.equal((await call('GET', '/api/scan?code=NOPE', null, 'production')).status, 404);
  const peeled = store.get().logs.find((l) => l.status === 'Peeled');
  assert.equal((await call('POST', '/api/scan/move', { code: peeled.id, place: 'Bay A' }, 'production')).status, 409);
});

test('distributor report adds up to the invoices; production sees sheets but no money', async () => {
  const r = await ok('GET', '/api/reports/distributors?months=6', null, 'accounts');
  const inv = store.get().invoices.filter((i) => i.date >= `${r.months[0]}-01`);
  assert.ok(Math.abs(r.rows.reduce((a, x) => a + x.total.amount, 0) - inv.reduce((a, i) => a + i.taxable, 0)) < 10);
  assert.equal(r.trucks.reduce((a, x) => a + x.loads, 0), inv.length);
  const p = await ok('GET', '/api/reports/distributors', null, 'production');
  assert.ok(!JSON.stringify(p).includes('"amount"'));
});

test('MD trends end at today\'s stock value; export has everything but passwords', async () => {
  const d = await ok('GET', '/api/dashboard');
  assert.equal(d.trends.length, 12);
  const now = (await ok('GET', '/api/inventory/stock')).totals.value;
  assert.ok(Math.abs(d.trends[11].stock - now) < 50, `${d.trends[11].stock} vs ${now}`);
  assert.equal((await ok('GET', '/api/dashboard', null, 'production')).trends, undefined);
  const x = await ok('GET', '/api/admin/export');
  assert.ok(x.logs.length > 1000 && x.invoices.length && x.messages.length);
  assert.ok(!JSON.stringify(x).includes('passwordHash'));
  assert.equal((await call('GET', '/api/admin/export', null, 'accounts')).status, 403);
});

test('live system: automation cannot be switched on without a provider', async () => {
  store.get().company.demo = false;
  try { assert.equal((await call('PUT', '/api/messages/settings', { sms: true })).status, 409); } finally { store.get().company.demo = true; }
});

test('invoice opens whether or not the slashes in its number are encoded', async () => {
  const id = store.get().invoices.at(-1).id;
  assert.ok(id.includes('/'));
  assert.equal((await ok('GET', `/api/finance/invoices/${encodeURIComponent(id)}`, null, 'accounts')).id, id);
  assert.equal((await ok('GET', `/api/finance/invoices/${id}`, null, 'accounts')).id, id);
});
