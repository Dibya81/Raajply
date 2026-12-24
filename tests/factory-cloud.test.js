'use strict';
const HERE = { name: 'Tester', device: 'Test phone', loc: { lat: 12.95, lon: 77.22, acc: 20 } };
// The factory app on Firestore, against the local emulator only (npm run test:cloud). All names are invented.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { fork } = require('node:child_process');

const PROJECT = 'demo-raajply'; // "demo-" projects can only ever reach emulators
const FS = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8085';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-cloud-'));
for (const k of ['FACTORY_SHEET_ID', 'FACTORY_SHEET_FILE', 'FACTORY_LINK_KEY', 'VERCEL']) delete process.env[k];
Object.assign(process.env, { ERP_STORE: 'firestore', FACTORY_SETUP_KEY: 'made-up-setup-key', ERP_PROJECT: PROJECT, GCLOUD_PROJECT: PROJECT, FIRESTORE_EMULATOR_HOST: FS, ERP_DATA_DIR: dir, ERP_TODAY: '2026-12-18', FACTORY_OPEN_UNTIL: '2026-12-18' });

const KEY = process.env.FACTORY_SETUP_KEY;
if (process.argv[2] === 'serve') require('../server/server').start(0).then((s) => process.send(s.address().port));
else main();

function main() {
  const procs = [];
  const serve = (env = {}) => new Promise((ok, no) => { const p = fork(__filename, ['serve'], { execArgv: [], env: { ...process.env, ...env }, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }); procs.push(p); p.once('message', (port) => ok(`http://127.0.0.1:${port}`)); p.once('exit', (c) => no(new Error(`server stopped (${c})`))); });
  /** A store that remembers nothing, like a new Cloud Functions instance. */
  const instance = () => { const k = require.resolve('../server/factory/store'); delete require.cache[k]; return require(k); };
  const call = async (base, method, p, body, cookie) => { const r = await fetch(`${base}/api/f${p}`, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body && JSON.stringify(body) }); return { status: r.status, raw: Buffer.from(await r.clone().arrayBuffer()), data: await r.json().catch(() => null), set: r.headers.get('set-cookie') || '' }; };
  const good = (r) => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
  const L = { item: 'PLY', th: '18 MM', size: '8×4', n: 10 };
  const sheet = { at: Date.now(), pressed: [], inward: [{ date: '2026-12-10', ...L }], orders: [], sales: [], lists: { item: ['PLY'], th: ['18 MM'], size: ['8×4'], grade: [], face: [], brand: [], party: ['Test Party'], team: ['Company'] } };
  let A, B, admin;

  test.before(async () => {
    await fetch(`http://${FS}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
    await instance().writeSheet(sheet);
    [A, B] = await Promise.all([serve(), serve()]);
    const r = await call(A, 'POST', '/login', { ...HERE, role: 'admin' }); good(r); admin = r.set.split(';')[0]; assert.match(r.set, /HttpOnly.*Secure/);
  });
  test.after(async () => { procs.forEach((p) => p.kill()); await require('firebase-admin/app').getApps()[0]?.delete(); fs.rmSync(dir, { recursive: true, force: true }); });

  test('a cookie and the sheet copy work on every instance', async () => {
    assert.deepEqual(await instance().readSheet(), sheet);
    assert.deepEqual(good(await call(B, 'GET', '/me', null, admin)).lists.party, ['Test Party']);
    assert.equal(good(await call(B, 'GET', '/godown', null, admin)).total, 10);
  });

  test('two servers saving at the same moment both keep their change', async () => {
    for (let i = 0; i < 5; i++) for (const r of await Promise.all([A, B].map((s, j) => call(s, 'POST', '/orders', { party: 'Test Party', note: `${i}-${j}`, lines: [L] }, admin)))) good(r);
    for (const s of [A, B]) {
      const o = good(await call(s, 'GET', '/orders', null, admin));
      assert.equal(new Set(o.map((x) => x.note)).size, 10); assert.equal(new Set(o.map((x) => x.no)).size, 10, 'no number is used twice'); assert.equal(new Set(o.map((x) => x.key)).size, 10);
    }
  });

  test('two stores with an old copy in memory both keep their change', async () => {
    const x = instance(), y = instance(); await Promise.all([x.read(), y.read()]);
    await Promise.all([x, y].map((s, i) => s.change((d) => { d.payments.push({ id: `p${i}` }); return { files: [] }; })));
    assert.deepEqual((await instance().read()).payments.map((p) => p.id).sort(), ['p0', 'p1']);
    assert.equal((await x.read()).payments.length, 2, 'the older instance notices');
  });

  test('a burst of saves on one server is all kept', async () => {
    const rs = await Promise.all(Array.from({ length: 12 }, (_, i) => call(A, 'POST', '/lists', { list: 'brand', value: `Brand ${i}` }, admin)));
    const n = good(await call(B, 'GET', '/lists/own', null, admin)).brand?.length;
    assert.equal(rs.filter((r) => r.status === 200).length, n, 'nothing is reported saved and then lost');
    assert.equal(n, 12, JSON.stringify(rs.map((r) => r.status)));
  });

  test('a list longer than one piece comes back whole, and can shrink again', async () => {
    const list = Array.from({ length: 9000 }, (_, i) => ({ id: i, note: `लकड़ी ${i} `.repeat(8) })); assert.ok(JSON.stringify(list).length > 600000);
    await instance().change((d) => { d.expenses = list; return { files: [] }; });
    assert.deepEqual((await instance().read()).expenses, list);
    await instance().change((d) => { d.expenses = list.slice(0, 2); return { files: [] }; });
    assert.deepEqual((await instance().read()).expenses, list.slice(0, 2));
    const big = { ...sheet, pressed: list }; await instance().writeSheet(big); assert.deepEqual(await instance().readSheet(), big); await instance().writeSheet(sheet);
  });

  test('an emoji on the edge between two pieces survives', async () => {
    const note = `${'x'.repeat(299989)}😀 end`; // [{"note":" is 10 letters, so the emoji sits on 299999 and 300000
    await instance().change((d) => { d.machines = [{ note }]; return { files: [] }; });
    const back = (await instance().read()).machines[0].note;
    await instance().change((d) => { d.machines = []; return { files: [] }; });
    assert.ok(back === note, 'the emoji was damaged');
  });

  test('photos go through Firestore, and browsers cannot read the database', async () => {
    const jpg = Buffer.alloc(500000, 7); jpg[0] = 0xff; jpg[1] = 0xd8;
    good(await call(A, 'POST', '/workers', { name: 'Worker 1', pay: 'day', rate: 500, photo: `data:image/jpeg;base64,${jpg.toString('base64')}` }, admin));
    const f = good(await call(B, 'GET', '/workers', null, admin)).list[0].photo;
    assert.ok((await call(B, 'GET', `/file/${f}`, null, admin)).raw.equals(jpg));
    for (const p of ['factory/head', 'factory/workers~0', 'factory/secret~0', `factoryFiles/${f}`]) assert.equal((await fetch(`http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${p}`)).status, 403, p);
  });

  test('open days: PINs need the setup link and ID numbers stay hidden', async () => {
    const { id } = good(await call(A, 'POST', '/workers', { name: 'Zed Person', pay: 'day', rate: 1, idType: 'PAN', idNo: 'ABCDE1234F' }, admin));
    for (const key of [undefined, 'wrong']) assert.equal((await call(A, 'POST', '/pins', { role: 'finance', pin: '135790ab', key }, admin)).status, 403);
    const r = await call(A, 'POST', '/pins', { role: 'admin', pin: '246890ab', key: KEY }, admin); good(r); const now = r.set.split(';')[0];
    assert.equal((await call(A, 'POST', '/idno', { id }, now)).status, 403, 'hidden until the open days end');
    good(await call(A, 'POST', '/pins', { role: 'admin', pin: '', key: KEY }, now)); admin = good(await call(A, 'GET', '/me', null, admin)) && admin;
  });
  test('wrong PINs are counted across servers', async () => {
    good(await call(A, 'POST', '/pins', { role: 'finance', pin: '135790ab', key: KEY }, admin));
    for (let i = 0; i < 5; i++) assert.match((await call(i % 2 ? A : B, 'POST', '/login', { ...HERE, role: 'finance', pin: '000090ab' })).data.error, /Wrong password/);
    for (const s of [A, B]) assert.match((await call(s, 'POST', '/login', { ...HERE, role: 'finance', pin: '135790ab' })).data.error, /Too many/);
  });

  test('an unchanged sheet keeps its data and only moves the time it was read', async () => {
    const st = instance(), old = await st.readSheet(), at = Date.now() + 5; await st.writeSheet({ ...old, at }, true); const x = await instance().readSheet();
    assert.equal(x.at, at); assert.deepEqual({ ...x, at: 0 }, { ...old, at: 0 });
  });
  test('email login: the private link chooses Admin, Admin sets the rest, and a reset signs Admin out', async () => {
    const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099', idp = `http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts`, E = 'owner@example.com', key = KEY;
    const json = (u, b) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify(b) }).then((r) => r.json());
    const mails = async () => (await (await fetch(`http://${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`)).json()).oobCodes.filter((x) => x.email === E);
    const choose = async (newPassword) => json(`${idp}:resetPassword?key=fake`, { oobCode: (await mails()).pop().oobCode, newPassword });
    await fetch(`http://${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } });
    await json(`${idp}:signUp?key=fake`, { email: E, password: 'stranger-was-here' }); // someone took the address first
    const M = await serve({ FACTORY_WEB_KEY: 'fake', FACTORY_BOOK: 'factoryTest', FACTORY_OPEN_UNTIL: '2026-12-18', FIREBASE_AUTH_EMULATOR_HOST: AUTH });
    const login = (role, more) => call(M, 'POST', '/login', { ...HERE, role, ...more }), soon = () => new Promise((ok) => setTimeout(ok, 1100));
    for (const role of ['admin', 'finance', 'production']) assert.equal((await login(role, { pin: 'anything1' })).status, 401, 'nobody enters before the setup, open days or not');
    for (const k of [undefined, 'wrong']) assert.equal((await call(M, 'POST', '/setup', { key: k, email: E })).status, 403);
    assert.equal((await call(M, 'POST', '/setup', { key, email: 'not an email' })).status, 400);
    good(await call(M, 'POST', '/setup', { key, email: E })); assert.equal((await mails()).length, 1); assert.equal((await call(M, 'POST', '/setup', { key, email: E })).status, 429);
    assert.match((await login('admin', { email: E, pin: 'stranger-was-here' })).data.error, /Wrong email or password/, 'the old password of that address stopped working');
    const code = (await mails()).pop().oobCode, page = (more) => call(M, 'POST', '/password', { code, ...more }); assert.equal(good(await page()).email, E);
    for (const pin of ['short', '', E.toUpperCase()]) assert.equal((await page({ pin })).status, 400); good(await page({ pin: 'owner-pass-1' })); assert.equal((await page({ pin: 'owner-pass-9' })).status, 410, 'the link works once');
    for (const x of ['', 'made-up']) assert.equal((await call(M, 'POST', '/password', { code: x })).status, 410); assert.match((await login('admin', { email: 'other@example.com', pin: 'owner-pass-1' })).data.error, /Wrong email or password/);
    await soon(); const r = await login('admin', { email: ' Owner@Example.com ', pin: 'owner-pass-1' }); good(r); const adm = r.set.split(';')[0];
    const me = good(await call(M, 'GET', '/me', null, adm)); assert.equal(me.email, E); assert.equal(me.sheet.on, false); assert.deepEqual(me.lists.party, ['Test Party'], 'the lists stay');
    assert.deepEqual(good(await call(M, 'GET', '/orders', null, adm)), [], 'the book is empty'); assert.equal((await call(M, 'POST', '/setup', { key, email: 'thief@example.com' })).status, 403, 'the link is closed once Admin has entered');
    assert.match((await login('finance', { pin: 'finance-1' })).data.error, /Admin has not set a password/);
    assert.equal((await call(M, 'POST', '/pins', { role: 'finance', pin: 'short' }, adm)).status, 400); assert.equal((await call(M, 'POST', '/pins', { role: 'finance', pin: '' }, adm)).status, 400); assert.equal((await call(M, 'POST', '/pins', { role: 'admin', pin: 'long-enough' }, adm)).status, 400);
    good(await call(M, 'POST', '/pins', { role: 'finance', pin: 'finance-1' }, adm)); assert.equal((await login('finance', { pin: 'finance-2' })).status, 401); const f = await login('finance', { pin: 'finance-1' }); good(f);
    assert.equal(good(await call(M, 'GET', '/me', null, f.set.split(';')[0])).email, undefined); assert.equal((await call(M, 'POST', '/pins', { role: 'finance', pin: 'finance-9' }, f.set.split(';')[0])).status, 403);
    for (let i = 0; i < 5; i++) await login('finance', { pin: 'finance-x' }); assert.match((await login('finance', { pin: 'finance-1', key })).data.error, /Too many/, 'the setup link does not skip the limit');
    assert.deepEqual(good(await call(M, 'POST', '/forgot', { email: 'other@example.com' })), {}); assert.equal((await mails()).length, 0, 'strangers get no email and no hint');
    const N = await serve({ FACTORY_WEB_KEY: 'fake', FACTORY_BOOK: 'factoryTest', FIREBASE_AUTH_EMULATOR_HOST: AUTH });
    assert.deepEqual(good(await call(N, 'POST', '/forgot', { email: E })), {}); assert.equal((await mails()).length, 0, 'not twice in a minute');
    await soon(); await soon(); await json(`${idp}:sendOobCode?key=fake`, { requestType: 'PASSWORD_RESET', email: E }); await choose('owner-pass-2'); const O = await serve({ FACTORY_WEB_KEY: 'fake', FACTORY_BOOK: 'factoryTest', FIREBASE_AUTH_EMULATOR_HOST: AUTH });
    assert.equal((await call(O, 'GET', '/me', null, adm)).status, 401, 'a new password signs the old phones out'); good(await login('admin', { email: E, pin: 'owner-pass-2' }));
    const late = await call(O, 'POST', '/login', { ...HERE, role: 'admin', email: E, pin: 'owner-pass-2' }); assert.deepEqual(good(await call(O, 'GET', '/logins', null, late.set.split(';')[0])).devices.filter((d) => d.role === 'admin').map((d) => d.ok).sort(), [false, true, true], 'the phone from before the reset gets no more alerts');
    for (let i = 0; i < 5; i++) await login('admin', { email: E, pin: 'wrong-one' }); assert.match((await login('admin', { email: E, pin: 'owner-pass-2' })).data.error, /Too many/); good(await login('admin', { email: E, pin: 'owner-pass-2', dev: r.data.dev }));
    assert.equal(good(await call(A, 'GET', '/orders', null, admin)).length, 10, 'the old book is still there');
  });
  test('the first save of a day keeps a copy of a very big book, and the older function does not serve the factory app', async () => {
    const st = instance(), { db } = require('../server/firebase'); await st.read();
    const real = await st.change((d) => { const old = [d.press, d.reports]; d.press = [{ x: 'क'.repeat(1000000) }]; return { files: [], out: old }; }); // 3 MB each, so together more than one save can hold here
    await st.change((d) => { d.reports = [{ x: 'ख'.repeat(1000000) }]; return { files: [] }; });
    await db().doc('factory/head').update({ day: '2026-12-17' }); const next = instance(); await next.change((d) => { [d.press, d.reports] = real; return { files: [] }; });
    const parts = (await db().collection('factoryBackups').get()).docs.filter((d) => d.id.startsWith('2026-12-18~')), of = parts[0].data().of, by = Object.fromEntries(parts.map((d) => [d.id, d.data().t]));
    const back = JSON.parse(Array.from({ length: of }, (_, i) => by[`2026-12-18~${i}`]).join('')); assert.equal(back.press[0].x.length, 1000000); assert.ok(of > 4); assert.equal((await db().doc('factory/head').get()).data().day, '2026-12-18');
    const s = require('http').createServer(require('../server/server').createHandler({ factory: false })); await new Promise((ok) => s.listen(0, ok)); const O = `http://127.0.0.1:${s.address().port}`;
    for (const p of ['/roles', '/login', '/setup']) assert.equal((await call(O, 'POST', p, { ...HERE, role: 'admin' })).status, 404, p); s.close();
  });
  test('everything is still there on a brand new server', async () => {
    const N = await serve();
    assert.equal(good(await call(N, 'GET', '/orders', null, admin)).length, 10);
    assert.equal(good(await call(N, 'GET', '/workers', null, admin)).list[0].name, 'Worker 1');
    assert.equal((await call(N, 'GET', '/me')).status, 401);
    assert.ok(!fs.existsSync(path.join(dir, 'factory')), 'nothing is written to the disk');
  });
}
