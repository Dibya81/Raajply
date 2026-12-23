'use strict';
// The factory app (/api/f/*), against a tiny made-up workbook in a temporary folder. All names and figures are invented.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-test-'));
const XLSX = path.join(dir, 'sheet.xlsx');
for (const k of ['VERCEL', 'ERP_STORE', 'FACTORY_SHEET_ID', 'FACTORY_OPEN_UNTIL', 'FACTORY_LINK_KEY']) delete process.env[k];
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_SECRET: 'test-secret', ERP_NO_BACKUP: '1', ERP_TODAY: '2026-12-18', FACTORY_SHEET_FILE: XLSX });
const { start } = require('../server/server');
const { parse } = require('../server/factory/sheet');
const C = require('../server/factory/calc');

/* ---------- a workbook written by hand: a zip with nothing compressed ---------- */
function zip(entries) {
  const parts = [], index = []; let at = 0;
  for (const [name, text] of Object.entries(entries)) {
    const n = Buffer.from(name), d = Buffer.from(text), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, d); index.push(c, n); at += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(index), e = Buffer.alloc(22), count = Object.keys(entries).length;
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(count, 8); e.writeUInt16LE(count, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, e]);
}
const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const cell = (ref, v) => (typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`);
function xlsx(tabs) {
  const names = Object.keys(tabs), z = {
    'xl/workbook.xml': `<workbook><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships>${names.map((n, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`,
  };
  names.forEach((n, i) => { z[`xl/worksheets/sheet${i + 1}.xml`] = `<worksheet><sheetData>${Object.entries(tabs[n]).map(([r, cols]) => `<row r="${r}">${Object.entries(cols).map(([c, v]) => cell(c + r, v)).join('')}</row>`).join('')}</sheetData></worksheet>`; });
  return zip(z);
}
const D = (d) => (Date.parse(`${d}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 864e5;
const PA = 'Test Party A', PB = 'Test Party B & Co', BIG = 'PLY|18 MM|8×4', SMALL = 'PLY|12 MM|7×4';
const workbook = () => ({
  Abstract: { 3: { A: 'Party', B: 'Thickness', C: 'Item', F: 'Grade', G: 'Face', H: 'Brand', K: 'Contractor' }, 4: { A: PA, B: '18 MM', C: 'PLY', F: 'G1', G: 'FACE1', H: 'BRAND1', K: 'Team 1' }, 5: { A: PB, B: '12 MM', C: 'BB' } },
  'Pressing Report': { 3: { C: 'Contractor', D: 'Date', F: 'Thickness', G: 'Item', H: 'Grade', K: 'Sheets', L: 'Reface' }, 5: { C: 'Team 1', D: D('2026-12-10'), F: '18 MM', G: 'PLY', H: 'G1', I: 8, J: 4, K: 30 } },
  'Godown Inward': { 3: { C: 'Date', D: 'Thickness', E: 'Item', H: 'Direct', I: 'Mat' }, 5: { C: D('2026-12-10'), D: '18 MM', E: 'PLY', F: 8, G: 4, H: 100 }, 6: { C: D('2026-12-11'), D: '12 MM', E: 'PLY', F: 7, G: 4, I: 50 } },
  'Order Entry': { 3: { C: 'Order No', D: 'Date', E: 'Party', F: 'Thickness', G: 'Item', M: 'Sheets' }, 5: { C: 501, D: D('2026-12-11'), E: PA, F: '18 MM', G: 'PLY', H: '-', K: 2.44, L: 1.22, M: 9 } },
  'Sales Entry': {
    3: { C: 'DC No', D: 'Inv No', F: 'Date', H: 'Party', I: 'Thickness', J: 'Item', R: 'BA', S: 'GST', T: 'Amount' },
    5: { C: 101, D: 9001, F: D('2026-12-12'), H: PA, I: '18 MM', J: 'PLY', K: 'G1', M: 'BRAND1', N: 2.44, O: 1.22, P: 10, R: 1180, S: 180, T: 1000 },
    6: { C: 101, F: D('2026-12-12'), H: PA, I: '12 MM', J: 'PLY', N: 2.14, O: 1.22, P: 5 },
    7: { C: 102, F: D('2026-12-13'), H: PB, I: '18 MM', J: 'PLY', N: 2.44, O: 1.22, P: 4, S: 36, T: 200 },
    8: { C: 102, F: D('2026-12-13'), H: PB, I: '18 MM', J: 'PLY', N: 8, O: 4, P: 1, S: 18, T: 100 },
    9: { C: 103, F: D('2026-12-14'), H: PB, I: '18 MM', J: 'PLY', N: 2.44, O: 1.22, P: 6 },
  },
});

/* ---------- talking to the server ---------- */
let server, port; const jar = {};
function call(method, p, body, who, headers = {}) {
  return new Promise((ok, no) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: `/api/f${p}`, headers: { 'Content-Type': 'application/json', ...(jar[who] || who ? { Cookie: jar[who] || who } : {}), ...headers } }, (res) => {
      const l = []; res.on('data', (c) => l.push(c)); res.on('end', () => { const raw = Buffer.concat(l); let data = null; try { data = JSON.parse(raw); } catch { /* a photo */ } ok({ status: res.statusCode, data, raw, cookie: (res.headers['set-cookie'] || [''])[0].split(';')[0] }); });
    });
    req.on('error', no); req.end(body ? JSON.stringify(body) : undefined);
  });
}
const good = (r) => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
const get = async (p, who = 'admin') => good(await call('GET', p, null, who));
const post = async (p, b, who = 'admin') => good(await call('POST', p, b || {}, who));
const refused = async (status, p, b, who = 'admin') => { const r = await call(b ? 'POST' : 'GET', p, b, who); assert.equal(r.status, status, `${p} ${who}: ${JSON.stringify(r.data)}`); };
const enter = (role, more = {}, headers) => call('POST', '/login', { role, ...more }, null, headers);
/** Forget everything in memory, as a restart would. */
const restart = () => { for (const k of Object.keys(require.cache)) if (k.includes(`${path.sep}server${path.sep}factory${path.sep}`)) delete require.cache[k]; };
const tick = () => new Promise((r) => setTimeout(r, 4)); // the next change gets a later time
const stockOf = async (key) => (await get('/godown')).list.find((t) => t.key === key).n;
const order = async (party, n) => { const { no } = await post('/orders', { party, lines: [{ item: 'PLY', th: '18 MM', size: '8×4', n }] }); return (await get('/orders')).find((o) => o.source === 'app' && o.no === no); };
const step = async (o, status) => { await tick(); await post('/orders/status', { key: o.key, status }); };
const count = async (...lines) => { await tick(); await post('/godown/count', { item: 'PLY', th: '18 MM', size: '8×4', lines }); await tick(); };

test.before(async () => {
  fs.writeFileSync(XLSX, xlsx(workbook()));
  server = await start(0); port = server.address().port;
  for (const r of ['production', 'finance', 'admin']) { const x = await enter(r); good(x); jar[r] = x.cookie; }
  const x = await post('/sync'); assert.equal(x.error, ''); assert.ok(x.at);
});
test.after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('sheet: sizes are merged and lines are grouped into bills', () => {
  const s = parse(fs.readFileSync(XLSX));
  assert.deepEqual(s.inward.map((x) => [x.date, x.size, x.n]), [['2026-12-10', '8×4', 100], ['2026-12-11', '7×4', 50]]);
  assert.deepEqual(s.sales.map((b) => [b.key, b.party, b.lines.length, b.total, b.gst]), [['D101/2026', PA, 2, 1180, 180], ['D102/2026', PB, 2, 354, 54], ['D103/2026', PB, 1, 0, 0]]);
  assert.deepEqual(s.sales[0].lines.map((l) => l.size), ['8×4', '7×4'], 'metres become feet');
  assert.equal(s.sales[0].inv, '9001');
  assert.deepEqual([s.orders[0].key, s.orders[0].lines[0].size, s.orders[0].lines[0].grade], ['S501/2026', '8×4', '']);
  assert.deepEqual(s.lists.team, ['Company', 'Team 1']);
});

test('sheet: a changed heading or missing tab is rejected and the last good copy stays', async () => {
  const w = workbook(); w['Sales Entry'][3].R = 'Something else';
  assert.throws(() => parse(xlsx(w)), /Column R of "Sales Entry"/);
  const m = workbook(); delete m['Order Entry']; assert.throws(() => parse(xlsx(m)), /"Order Entry" is missing/);
  assert.throws(() => parse(Buffer.from('<html>sign in</html>'.repeat(5))), /not an Excel file/);

  const f = path.join(dir, 'factory', 'sheet.json'), saved = JSON.parse(fs.readFileSync(f, 'utf8'));
  fs.writeFileSync(f, JSON.stringify({ ...saved, at: saved.at - 36e5 })); restart(); // an hour later
  fs.writeFileSync(XLSX, xlsx(w));
  const r = await post('/sync'); assert.match(r.error, /has changed in the sheet/); assert.equal(r.at, saved.at - 36e5);
  assert.equal((await get('/bills?from=2026-12-01&to=2026-12-18')).bills.length, 3, 'old copy still shown');
});

test('sheet: reading works again by itself once the heading is put back', async () => {
  fs.writeFileSync(XLSX, xlsx(workbook()));
  try { assert.equal((await post('/sync')).error, ''); } finally { restart(); }
});

test('stock: counts, app orders and sheet orders', async () => {
  assert.equal(await stockOf(BIG), 79); assert.equal(await stockOf(SMALL), 45);
  await post('/godown/add', { item: 'PLY', th: '18 MM', size: '8×4', n: 7 }, 'production');
  assert.equal(await stockOf(BIG), 86, 'before a count everything adds up');
  await count({ grade: 'G1', n: 40 }, { n: 20 });
  assert.equal(await stockOf(BIG), 60, 'a count replaces what came before');
  await post('/godown/add', { item: 'PLY', th: '18 MM', size: '8×4', n: 5 });
  assert.equal(await stockOf(BIG), 65);
  const o = await order(PA, 3);
  assert.equal(o.no, '502', 'numbers continue from the sheet');
  await step(o, 'Ready'); assert.equal(await stockOf(BIG), 65); assert.equal((await get('/godown')).ready, 3);
  await step(o, 'Delivered'); assert.equal(await stockOf(BIG), 62);
  await step(o, 'Delivered'); assert.equal(await stockOf(BIG), 62, 'only once');
  await post('/orders/status', { key: 'S501/2026', status: 'Delivered' });
  assert.equal(await stockOf(BIG), 62, 'sheet orders leave through Sales Entry');
  await refused(400, '/orders/delete', { key: o.key });
  await refused(400, '/godown/add', { item: 'PLY', th: '18 MM', size: '8×4', n: 1.5 });
});

test('stock: sheet rows after the day of a count still move it', () => {
  const l = { item: 'PLY', th: '18 MM', size: '8×4' }, a = { orders: [], status: {}, adds: [], counts: { [BIG]: { date: '2026-12-15', at: 1, lines: [{ n: 50 }] } } };
  const s = { inward: [{ ...l, date: '2026-12-15', n: 9 }, { ...l, date: '2026-12-16', n: 10 }], orders: [], sales: [{ party: PA, lines: [{ ...l, date: '2026-12-14', n: 5 }, { ...l, date: '2026-12-17', n: 4 }] }] };
  assert.equal(C.stock(s, a).total, 56);
});

test('delivered pressed again after a count does not take the sheets out twice', async () => {
  const o = await order(PA, 3); await step(o, 'Delivered'); await count({ n: 50 });
  await step(o, 'Delivered');
  const n = await stockOf(BIG); await count({ n: 50 });
  assert.equal(n, 50);
});

test('wages: hour, day, week, month, half days, and old marks keep the old rate', async () => {
  const add = async (name, pay, rate) => (await post('/workers', { name, pay, rate }, 'production')).id;
  const h = await add('Worker H', 'hour', 50), d = await add('Worker D', 'day', 600), w = await add('Worker W', 'week', 3000), m = await add('Worker M', 'month', 26000);
  const wages = async (day) => (await get(`/money?from=${day}&to=${day}`)).one.wages;
  await post('/marks', { marks: [{ id: h, date: '2026-12-15', s: 'P', h: 10 }, ...[d, w, m].map((id) => ({ id, date: '2026-12-15', s: 'P' }))] }, 'production');
  assert.equal(await wages('2026-12-15'), 500 + 600 + 500 + 1000);
  await post('/marks', { marks: [h, d, w, m].map((id) => ({ id, date: '2026-12-16', s: 'H' })) });
  assert.equal(await wages('2026-12-16'), 200 + 300 + 250 + 500);
  await post('/workers', { id: d, name: 'Worker D', pay: 'day', rate: 800 });
  await post('/marks', { marks: [{ id: d, date: '2026-12-17', s: 'P' }, { id: w, date: '2026-12-17', s: 'A' }] });
  const x = await get(`/worker?id=${d}&month=2026-12`); assert.deepEqual([x.pay, x.days], [600 + 300 + 800, 2.5]);
  assert.equal(await wages('2026-12-17'), 800);
  await post('/workers/remove', { id: d }); assert.equal(await wages('2026-12-15'), 2600, 'work already done is still paid');
  await refused(400, '/marks', { marks: [{ id: h, date: '2026-12-19', s: 'P' }] });
});

test('bills: a missing amount can be filled in, one from the sheet cannot be changed', async () => {
  const bill = async (key) => (await get('/bills?from=2026-12-01&to=2026-12-18', 'finance')).bills.find((b) => b.key === key);
  await refused(400, '/bills/amount', { key: 'D101/2026', total: 5 }, 'finance');
  await refused(400, '/bills/amount', { key: 'D103/2026', total: 90, gst: 90 }, 'finance');
  for (const total of [500, 590]) await post('/bills/amount', { key: 'D103/2026', total, gst: 90, inv: '9003' }, 'finance'); // a typed one can be corrected
  let b = await bill('D103/2026'); assert.deepEqual([b.total, b.gst, b.inv, b.typed], [590, 90, '9003', true]);
  assert.equal((await get('/money?from=2026-12-01&to=2026-12-14', 'finance')).one.billed, 1180 + 354 + 590);
  await post('/bills/amount', { key: 'D103/2026', total: '' }, 'finance'); b = await bill('D103/2026'); assert.equal(b.total, 0);
});

test('parties: what is owed counts from the balance that was set', async () => {
  const pb = async () => (await get('/parties', 'finance')).find((p) => p.party === PB);
  assert.equal((await pb()).owes, null, 'unknown until someone says');
  process.env.ERP_TODAY = '2026-12-13';
  await post('/parties/balance', { party: PB, amount: 10000 }, 'finance'); await tick();
  process.env.ERP_TODAY = '2026-12-18';
  await post('/bills/amount', { key: 'D103/2026', total: 590, gst: 90 }, 'finance');
  assert.equal((await pb()).owes, 10590, 'only bills after that day are added');
  await post('/payments', { party: PB, amount: 4000, mode: 'Cash' }, 'finance'); assert.equal((await pb()).owes, 6590);
  assert.equal((await get('/money?from=2026-12-18&to=2026-12-18')).one.in, 4000);
});

test('an order delivered later on the day the balance was set is owed', async () => {
  await post('/parties/balance', { party: PA, amount: 1000 }); await tick();
  const o = await order(PA, 1); await step(o, 'Delivered'); await post('/bills/amount', { key: o.key, total: 700 });
  assert.equal((await get('/parties')).find((p) => p.party === PA).owes, 1700);
});

test('expenses: raw, store and machine costs reach finance', async () => {
  const m = (await post('/machines', { name: 'Machine 1', place: 'Shed 1' })).id;
  await post('/expenses', { type: 'store', cat: 'Service and repair', amount: 250, machine: m, date: '2026-12-02' }, 'production');
  await post('/expenses', { type: 'raw', cat: 'Logs', amount: 1000, date: '2026-12-02' }, 'production');
  const x = (await get('/money?from=2026-12-02&to=2026-12-02&from2=2026-12-01&to2=2026-12-01', 'finance'));
  assert.deepEqual([x.one.raw, x.one.store, x.one.out, x.one.left, x.two.out], [1000, 250, 1250, -1250, 0]);
  assert.equal((await get('/machines', 'production'))[0].total, 250);
  assert.equal((await get('/expenses?from=2026-12-01&to=2026-12-18', 'finance')).length, 2);
});

test('dates that do not exist are refused', async () => {
  await refused(400, '/expenses', { type: 'raw', cat: 'Logs', amount: 1, date: '2026-02-31' });
});

test('roles: each person only reaches their own pages', async () => {
  const R = 'from=2026-12-01&to=2026-12-18';
  for (const p of [`/money?${R}`, `/bills?${R}`, '/parties', '/admin', '/lists/own']) await refused(403, p, null, 'production');
  for (const p of ['/workers', '/godown', '/orders', '/machines', '/admin']) await refused(403, p, null, 'finance');
  await refused(403, '/expenses', { type: 'raw', cat: 'Logs', amount: 1 }, 'finance');
  for (const who of ['production', 'finance']) for (const p of ['/pins', '/idno', '/machines', '/lists']) await refused(403, p, { id: 1, role: 'admin', pin: '123490' }, who);
  await refused(403, '/payments', { party: PA, amount: 1 }, 'production');
  for (const p of ['/me', '/orders', '/workers', '/godown', '/machines', '/parties', '/admin', '/lists/own', `/money?${R}`, `/bills?${R}`, `/expenses?${R}`]) { await get(p); await refused(401, p, null, null); }
});

test('photos are kept, and finance cannot open workers\' photos', async () => {
  const jpg = Buffer.from([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]), photo = `data:image/jpeg;base64,${jpg.toString('base64')}`;
  await post('/workers', { name: 'Worker P', pay: 'day', rate: 1, photo });
  const f = (await get('/workers')).list.find((w) => w.name === 'Worker P').photo;
  assert.deepEqual((await call('GET', `/file/${f}`, null, 'production')).raw, jpg);
  await refused(403, `/file/${f}`, null, 'finance'); await refused(401, `/file/${f}`, null, null); await refused(404, '/file/../app.json');
  await refused(400, '/workers', { name: 'X', pay: 'day', photo: 'data:image/jpeg;base64,AAAA' });
});

test('login: away from this computer the open days, the link and the PIN decide', async () => {
  const away = { Host: 'factory.example.com' }, E = process.env;
  const code = async (more, h = away) => (await enter('production', more, h)).status;
  try {
    assert.equal(await code(), 401, 'no open days set');
    E.VERCEL = '1'; assert.equal(await code({}, {}), 401, 'on Vercel nobody is local'); delete E.VERCEL;
    assert.equal(await new Promise((ok) => { // a visitor from another address who pretends to be localhost
      const req = { method: 'POST', body: { role: 'production' }, headers: { host: 'localhost', 'content-type': 'application/json' }, socket: { remoteAddress: '203.0.113.5' } };
      require('../server/factory').handle(req, { writeHead(s) { this.s = s; }, end() { ok(this.s); } }, '/api/f/login', {});
    }), 401);
    E.FACTORY_OPEN_UNTIL = '2026-12-17'; assert.equal(await code(), 401, 'the open days are over');
    E.FACTORY_OPEN_UNTIL = '2026-12-18'; const r = await enter('production', {}, away); assert.equal(r.status, 200, 'the last day still counts');
    assert.equal((await call('GET', '/me', null, r.cookie, away)).status, 200);
    E.FACTORY_LINK_KEY = 'made-up-key'; assert.equal(await code(), 401); assert.equal(await code({ key: 'wrong' }), 401); assert.equal(await code({ key: 'made-up-key' }), 200);
    E.ERP_TODAY = '2026-12-19'; assert.equal((await call('GET', '/me', null, r.cookie, away)).status, 401, 'an open cookie ends with the open days');
  } finally { E.ERP_TODAY = '2026-12-18'; delete E.VERCEL; delete E.FACTORY_OPEN_UNTIL; delete E.FACTORY_LINK_KEY; }
});

test('government ID: only the last four digits, until Admin has a PIN and asks', async () => {
  const no = '999900001234', id = (await post('/workers', { name: 'Worker G', pay: 'day', rate: 1, idType: 'Aadhaar', idNo: '9999 0000 1234' })).id;
  await refused(400, '/workers', { name: 'X', pay: 'day', idType: 'Aadhaar', idNo: '123' });
  await refused(403, '/idno', { id });
  jar.oldAdmin = jar.admin;
  const r = await call('POST', '/pins', { role: 'admin', pin: '246890' }, 'admin'); good(r); jar.admin = r.cookie;
  assert.deepEqual(await post('/idno', { id }), { type: 'Aadhaar', no });
  await refused(403, '/idno', { id }, 'production');
  assert.equal((await get('/workers')).list.find((w) => w.id === id).idLast, '1234');
  for (const p of ['/me', '/workers', `/worker?id=${id}`, '/admin', '/orders', '/godown', '/machines', '/parties', '/lists/own', '/expenses', '/bills', '/money']) {
    const x = await call('GET', p, null, 'admin'); assert.equal(x.status, 200, p); assert.ok(!x.raw.toString().includes(no), p);
  }
});

test('PIN: old and forged cookies stop working, five wrong tries lock', async (t) => {
  await refused(401, '/me', null, 'oldAdmin');
  const [name, v] = jar.admin.split('='), [role, st, exp, sig] = v.split('.');
  for (const x of [`${role}.${st}.${exp}.${'0'.repeat(64)}`, `${role}.${st}.${Number(exp) + 1}.${sig}`, `admin.${jar.production.split('=')[1].split('.').slice(1).join('.')}`, `admin.open.${exp}.${sig}`]) await refused(401, '/me', null, `${name}=${x}`);

  await post('/pins', { role: 'finance', pin: '135790' }); await refused(401, '/me', null, 'finance');
  const wrong = await enter('finance', { pin: '000090' }); assert.equal(wrong.status, 401); assert.equal(wrong.cookie, '');
  assert.equal((await enter('finance')).status, 401, 'being local does not skip a PIN');
  const first = await enter('finance', { pin: '135790' }); good(first); assert.equal((await call('GET', '/me', null, first.cookie)).status, 200);
  for (let i = 0; i < 5; i++) assert.match((await enter('finance', { pin: '000090' })).data.error, /Wrong PIN/);
  assert.match((await enter('finance', { pin: '135790' })).data.error, /Too many/, 'locked even with the right PIN');
  restart(); assert.match((await enter('finance', { pin: '135790' })).data.error, /Too many/, 'a restart does not unlock');
  const real = Date.now, m = t.mock.method(Date, 'now', () => real() + 61e3); good(await enter('finance', { pin: '135790' })); m.mock.restore();
  await post('/pins', { role: 'finance', pin: '864290' }); assert.equal((await call('GET', '/me', null, first.cookie)).status, 401, 'a new PIN signs out the old one');
});

test('what was typed is still there after a restart', async () => {
  const before = await get('/orders'); restart(); assert.deepEqual(await get('/orders'), before); assert.ok(before.length > 1);
});

test('analytics: every category adds up to the same total, and money agrees with the bills', () => {
  const { analytics, area } = require('../server/factory/stats'), L = (item, th, n, amt) => ({ item, th, size: '8×4', grade: 'G1', face: '', brand: '', n, ...(amt ? { amt } : {}) });
  const s = { pressed: [{ date: '2026-11-02', team: 'T', shift: '10 Delight - Day', item: 'PLY', th: '18 MM', size: '8×4', grade: 'G1', n: 40, reface: 5 }], inward: [{ date: '2026-11-01', item: 'PLY', th: '18 MM', size: '8×4', n: 90 }], orders: [],
    sales: [{ key: 'D1/2026', dc: '1', inv: '7', date: '2026-11-05', party: PA, lines: [L('PLY', '18 MM', 10, 32000), L('BB', '19 MM', 5, 8000)], total: 47200, gst: 7200 }, { key: 'D3/2026', dc: '3', inv: '', date: '2026-12-05', party: PB, lines: [L('PLY', '18 MM', 20)], total: 0, gst: 0 }] };
  const a = { orders: [], adds: [], status: {}, counts: {}, workers: [], att: {}, amounts: {}, payments: [], expenses: [], machines: [], balances: {} };
  const x = analytics(s, a, '2026-11-01', '2026-12-18', '2026-12-18'), S = x.sales;
  assert.deepEqual([S.n, S.taxable, S.gst, S.billed, S.priced, S.bills], [35, 40000, 7200, 47200, 1, 2]);
  for (const [k, l] of Object.entries(S.by)) { assert.equal(C.sum(l, (y) => y.n), 35, k); assert.equal(C.sum(l, (y) => y.v), 40000, k); }
  assert.equal(S.guess, 64000, '640 sq ft at ₹100'); assert.deepEqual(x.checks.gaps, [{ no: 2, year: '2026' }]); assert.equal(x.checks.noAmount, 1); assert.equal(x.checks.gst.length, 0);
  assert.deepEqual(x.months.map((m) => [m.k, m.pressed, m.sold, m.inward]), [['2026-11', 40, 15, 90], ['2026-12', 0, 20, 0]]);
  assert.deepEqual(x.parties.map((p) => [p.party, p.cls]), [[PB, 'A'], [PA, 'A']]); assert.equal(Math.round(area('2.06×0.81')), 18);
  assert.equal(analytics(s, a, '2026-01-01', '2026-01-31', '2026-12-18').sales.n, 0);
});
