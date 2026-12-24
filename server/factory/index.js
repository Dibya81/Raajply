'use strict';
/**
 * The factory app: Production, Finance, Admin. Served at /app, API at /api/f/*.
 * Reads the factory's Google Sheet and keeps what people type here. Settings (never in Git):
 *   FACTORY_SHEET_ID     the Google Sheet to read. Without it only the lists of the last copy are used, and the book is the app itself
 *   FACTORY_OPEN_UNTIL   YYYY-MM-DD: until the end of that day people pick a role and enter without a PIN
 *   FACTORY_LINK_KEY     with it, only a device that opened /app?k=<key> may enter without a PIN
 *   FACTORY_SETUP_KEY    only a device that opened /app?k=<key> may choose Admin's email, until Admin has entered once
 *   FACTORY_WEB_KEY      switches on the email login for Admin, see mail.js. Then nobody enters without a password
 */
const crypto = require('crypto'), fs = require('fs');
const sheetLib = require('./sheet'), C = require('./calc'), { analytics, saleLines, area } = require('./stats'), { ledger } = require('./ledger'), store = require('./store'), push = require('./push'), mail = require('./mail');
const { HttpError, today } = require('../util');
const Err = HttpError, SYNC_MS = 60e3; // look at the sheet once a minute while someone uses the app

let a = null; // everything typed in the app: a private copy while something changes, see store.js
let files = []; // photos to save with this change
let s = null, syncError = '', syncing = null;
const BLANK = { pressed: [], inward: [], orders: [], sales: [], lists: {}, at: 0 };
let actor = '', fresh = []; // the device that is saving, and what the others must hear about it
/**
 * Write down what happened. Admin hears everything; `to` names who else does.
 * pro: other words for Production, when money is in it. go: the page it opens. join: repeated small steps become one line.
 */
function save(role, what, { to = [], pro, go = '', join } = {}) {
  const top = a.log[0], x = { id: id(), at: Date.now(), role, dev: actor, who: a.devices[actor]?.name || '', what, to, go, ...(pro ? { pro } : {}), ...(join ? { join } : {}) };
  if (join && top?.join === join && top.dev === actor && x.at - top.at < 18e5) a.log[0] = x; else { a.log.unshift(x); fresh.push(x); }
  if (a.log.length > 1500) a.log.length = 1500;
}
const BOTH = ['production', 'finance'], FIN = { to: ['finance'] };
/** Is this for them? Nobody is told about what they did themselves. */
const hears = (x, role, dev) => !!x.id && x.dev !== dev && (role === 'admin' || (x.role !== role && !!x.to?.includes(role)));
const words = (x, role) => (role === 'production' && x.pro) || x.what;
const NAME = { production: 'Production', finance: 'Finance', admin: 'Admin', sheet: 'Google Sheet' };
/** Send the notifications. Phones that have switched them off are forgotten. */
async function tell(list) {
  const jobs = [], dead = []; if (!list.length) return;
  if (mail.on() && a.admin) adminFrom = await mail.since(a.admin.uid).catch(() => Infinity); // cannot ask: better no alert than one to an old phone
  for (const x of list) for (const [k, d] of Object.entries(a.devices)) if (d.sub && inside(d) && hears(x, d.role, k)) jobs.push(push.send(d.sub, a.vapid, { title: x.who ? `${x.who}, ${NAME[x.role]}` : NAME[x.role], body: words(x, d.role), go: x.go }).then((ok) => { if (!ok) dead.push([k, d.sub.endpoint]); }));
  await Promise.all(jobs); if (dead.length) await change(() => { for (const [k, e] of dead) if (a.devices[k]?.sub?.endpoint === e) delete a.devices[k].sub; });
}
/** What is new in the Google Sheet since it was last read. */
async function announce(old) {
  if (a?.mark === s.print) return;
  const list = await change(() => {
    if (a.mark === s.print) return []; const first = !a.mark || !old?.at; a.mark = s.print; if (first) return []; actor = '';
    const had = (k) => new Set(old[k].map((x) => x.key)), o = had('orders'), b = had('sales'), no = s.orders.filter((x) => !o.has(x.key)), nb = s.sales.filter((x) => !b.has(x.key)), n = (x) => C.sum(x.lines, (l) => l.n);
    if (no.length > 5) save('sheet', `${no.length} new orders`, { to: BOTH, go: 'orders' }); else for (const x of no) save('sheet', `New order ${x.no} for ${x.party}: ${n(x)} sheets`, { to: BOTH, go: 'orders' });
    if (nb.length > 5) save('sheet', `${nb.length} new sales entries`, { to: BOTH, go: 'orders' }); else for (const x of nb) save('sheet', `Sale to ${x.party}, challan ${x.dc}: ${n(x)} sheets`, { to: BOTH, go: 'sales' });
    const more = (k, f) => C.sum(s[k], f) - C.sum(old[k], f), pr = more('pressed', (x) => x.n), rf = more('pressed', (x) => x.reface), gi = more('inward', (x) => x.n);
    if (pr > 0 || rf > 0) save('sheet', `Pressing report: ${[pr > 0 && `${pr} sheets`, rf > 0 && `${rf} refaced`].filter(Boolean).join(', ')} added`, { to: BOTH, go: 'press' });
    if (gi > 0) save('sheet', `Godown inward: ${gi} sheets added`, { to: BOTH, go: 'godown' }); return fresh;
  });
  await tell(list);
}
const id = () => ++a.seq;
const rs = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');

/** The sheet as last read. Cloud instances share the copy kept in the store. */
const sheetOn = () => !!(process.env.FACTORY_SHEET_ID || process.env.FACTORY_SHEET_FILE);
async function loadSheet() { if (!sheetOn() && !s && mail.on()) { const x = await store.readSheet(); return (s = { ...BLANK, lists: x?.lists || {}, guide: x?.guide || [], at: x?.at || 1 }); } if (!s || ((sheetOn() || !mail.on()) && store.cloud && Date.now() - s.at > SYNC_MS)) { const x = await store.readSheet(); if (x && (!s || x.at > s.at)) s = x; } return (s ||= BLANK); }
function sync() {
  return (syncing ||= (async () => {
    await null; // so `syncing` is set before anything can fail
    try { const x = sheetLib.parse(process.env.FACTORY_SHEET_FILE ? fs.readFileSync(process.env.FACTORY_SHEET_FILE) : await sheetLib.download(process.env.FACTORY_SHEET_ID)); const now = Date.now(), print = crypto.createHash('sha1').update(JSON.stringify(x)).digest('hex'), same = s && s.print === print, old = s; s = { ...x, print, at: now, changed: same ? s.changed : now }; await store.writeSheet(s, same); syncError = ''; if (!same) await announce(old).catch((e) => console.error('[announce]', e)); }
    catch (e) { syncError = e.name === 'TimeoutError' || e instanceof TypeError ? 'No internet. Showing the last copy of the sheet.' : e.message; console.error('[sheet]', e.message); }
    finally { syncing = null; }
  })());
}

/* ---------- checks ---------- */
const str = (v, name, max = 80, need = true) => { v = String(v ?? '').trim().slice(0, max); if (need && !v) throw new Err(400, `${name} is missing`); if (Object.hasOwn(Object.prototype, v)) throw new Err(400, `${name || 'This'} cannot be "${v}"`); return v; };
const pos = (v, name, max = 1e9, zero = false) => { v = Number(v); if (!Number.isFinite(v) || v < 0 || (!zero && v === 0) || v > max) throw new Err(400, `Check the ${name}`); return v; };
const whole = (v, name, zero) => { v = pos(v, name, 1e6, zero); if (!Number.isInteger(v)) throw new Err(400, `${name} must be a full number`); return v; };
const date = (v, future = false) => { v = String(v || today()); if (!/^\d{4}-\d\d-\d\d$/.test(v) || Number.isNaN(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v) throw new Err(400, 'Check the date'); if (!future && v > today()) throw new Err(400, 'That day has not come yet'); return v; };
const one = (v, l, name) => { if (!l.includes(v)) throw new Err(400, `Choose the ${name}`); return v; };
const lists = () => { const out = {}; for (const k of LISTS) out[k] = [...new Set([...(s.lists[k] || []), ...(a.lists[k] || [])])]; return out; };
const line = (l, need = true) => { const L = lists(); return { item: one(l.item, L.item, 'item'), th: one(l.th, L.th, 'thickness'), size: one(l.size, L.size, 'size'), grade: l.grade ? one(l.grade, L.grade, 'grade') : '', face: l.face ? one(l.face, L.face, 'face') : '', brand: l.brand ? one(l.brand, L.brand, 'brand') : '', ...(need ? { n: whole(l.n, 'number of sheets') } : {}) }; };
const say = (l) => `${l.n} × ${l.item} ${l.th} ${l.size}`;
/** Photos are saved together with the change they belong to. */
function keepPhoto(kind, data) {
  if (!data) return null;
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(data); if (!m) throw new Err(400, 'That photo could not be read');
  const buf = Buffer.from(m[1], 'base64'); if (buf.length > 7e5 || buf[0] !== 0xff || buf[1] !== 0xd8) throw new Err(400, 'That photo could not be read');
  const f = `${kind}-${crypto.randomBytes(9).toString('hex')}.jpg`; files.push([f, buf]); return f;
}
const LISTS = ['item', 'th', 'size', 'grade', 'face', 'brand', 'party', 'team', 'vehicle', 'shift'];
const IDS = ['Aadhaar', 'Voter ID', 'Driving licence', 'PAN', 'Passport'];
/** The full ID number never leaves the server except through /idno, which is for Admin only. */
const worker = ({ idNo, ...w }) => ({ ...w, idLast: idNo ? idNo.slice(-4) : '' });

/* ---------- what each page can ask for ---------- */
const P = ['production', 'admin'], F = ['finance', 'admin'], A = ['admin'], ALL = ['production', 'finance', 'admin'], R = {};
const get = (p, who, fn) => { R[`GET ${p}`] = { who, fn }; }, post = (p, who, fn) => { R[`POST ${p}`] = { who, fn }; };

get('/me', ALL, (q, role, dev) => ({ role, today: today(), lists: lists(), machines: a.machines.filter((m) => !m.gone), types: C.types(a), company: a.company, guide: s.guide || [], ids: IDS, name: a.devices[dev]?.name || '', alerts: { key: a.vapid.pub, on: !!a.devices[dev]?.sub }, email: role === 'admin' ? a.admin?.email || '' : undefined, sheet: { on: sheetOn(), at: s.at, changed: s.changed || s.at, stale: sheetOn() && Date.now() - s.at > SYNC_MS, error: syncError } }));

const PRESS = ['15 Delight', '10 Delight', '7 Delight'];
// Orders
/** A delivery without its money, for Production. */
const goods = ({ total, gst, taxable, gstRate, ...b }) => ({ ...b, lines: b.lines.map(({ amt, rate, ...l }) => l) });
const seen = (b, role) => (role === 'production' ? goods(b) : b);
get('/orders', ALL, (q, role) => { const by = {}; for (const b of C.bills(s, a)) if (b.own && b.orderKey) (by[b.orderKey] ||= []).push(seen(b, role)); return C.orders(s, a).map((o) => ({ ...o, bills: by[o.key] || [] })); });
get('/party', ALL, (q, role) => { const p = one(q.name, lists().party, 'party'), by = {}; const B = C.bills(s, a).filter((b) => b.party === p).map((b) => seen(b, role)); for (const b of B) if (b.orderKey) (by[b.orderKey] ||= []).push(b); return { party: p, orders: C.orders(s, a).filter((o) => o.party === p).map((o) => ({ ...o, bills: by[o.key] || [] })), bills: B }; });
post('/orders', ALL, (b, role) => {
  const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 40).map((l) => line(l)); if (!lines.length) throw new Err(400, 'Add at least one item');
  const party = one(b.party, lists().party, 'party'), n = id(), no = String(Math.max(0, ...s.orders.map((o) => Number(o.no) || 0), ...a.orders.map((o) => Number(o.no) || 0)) + 1);
  const press = (Array.isArray(b.press) ? b.press : []).filter((x) => PRESS.includes(x));
  a.orders.push({ key: `A${n}`, no, date: date(b.date), party, press, note: str(b.note, 'Note', 200, false), lines }); save(role, `New order ${no} for ${party}: ${C.sum(lines, (l) => l.n)} sheets`, { to: BOTH, go: 'orders' }); return { no, key: `A${n}` };
});
post('/orders/status', ALL, (b, role) => {
  const o = C.orders(s, a).find((x) => x.key === b.key); if (!o) throw new Err(404, 'This order is not there any more');
  const was = a.status[o.key], bill = o.whole && a.amounts[o.key]?.total, off = bill && (b.undo || b.status !== 'Delivered');
  if (off && role === 'production') throw new Err(403, 'Finance must remove the amount of this delivery first');
  const note = (t) => save(role, off ? `${t}. Its bill of ${rs(bill)} no longer counts` : t, { to: BOTH, go: 'orders', ...(off ? { pro: t } : {}) });
  if (b.undo) { if (was?.prev) a.status[o.key] = was.prev; else delete a.status[o.key]; note(`Order ${o.no}: undone`); return {}; }
  const st = one(b.status, C.ORDER, 'step'); if (st === o.status || (o.done >= o.n && o.done)) return {}; // pressed twice, or already gone
  a.status[o.key] = { s: st, date: today(), at: Date.now(), ...(was ? { prev: { s: was.s, date: was.date, at: was.at } } : {}) }; note(st === 'Closed' ? `Order ${o.no} of ${o.party} closed, the last ${o.left} sheets are not needed` : `Order ${o.no} of ${o.party}: ${st}`); return {};
});
post('/orders/delete', ALL, (b, role) => {
  const o = a.orders.find((x) => x.key === b.key); if (!o) throw new Err(400, 'Orders from the sheet are removed in the sheet');
  if (a.sales.some((x) => x.orderKey === o.key)) throw new Err(400, 'This order already has a bill. Remove the bill first.');
  if (a.status[o.key]?.s === 'Delivered') throw new Err(400, 'A delivered order cannot be removed');
  a.orders = a.orders.filter((x) => x !== o); delete a.status[o.key]; save(role, `Order ${o.no} of ${o.party} removed`, { to: BOTH, go: 'orders' }); return {};
});

// Workers
get('/workers', P, (q) => { const d = date(q.date); return { date: d, marks: a.att[d] || {}, list: a.workers.filter((w) => !w.gone).map(worker).sort((x, y) => x.name.localeCompare(y.name)) }; });
get('/worker', P, (q) => {
  const w = a.workers.find((x) => x.id === Number(q.id)); if (!w) throw new Err(404, 'Worker not found');
  const m = /^\d{4}-\d\d$/.test(q.month || '') ? q.month : today().slice(0, 7), marks = {}; let pay = 0, days = 0, hours = 0;
  for (const [d, x] of Object.entries(a.att)) if (d.startsWith(m) && x[w.id]) { const k = x[w.id]; marks[d] = k; pay += C.earned(w, k); days += k.s === 'P' ? 1 : k.s === 'H' ? 0.5 : 0; hours += k.h || 0; }
  return { worker: worker(w), month: m, marks, pay: Math.round(pay), days, hours };
});
post('/workers', P, (b, role) => {
  let w = b.id ? a.workers.find((x) => x.id === Number(b.id)) : null; if (b.id && !w) throw new Err(404, 'Worker not found');
  const no = str(b.idNo, 'ID number', 30, false).replace(/\s/g, ''), type = b.idType ? one(b.idType, IDS, 'ID type') : '';
  if (no && !type) throw new Err(400, 'Choose which government ID it is');
  if (no && type === 'Aadhaar' && !/^\d{12}$/.test(no)) throw new Err(400, 'An Aadhaar number has 12 digits');
  const phone = str(b.phone, 'Phone', 15, false).replace(/[\s-]/g, ''); if (phone && !/^\+?\d{10,13}$/.test(phone)) throw new Err(400, 'Check the phone number');
  const v = { name: str(b.name, 'Name', 60), phone, team: one(b.team || 'Company', lists().team, 'team'), pay: one(b.pay, ['hour', 'day', 'week', 'month'], 'way of paying'), rate: pos(b.rate || 0, 'pay amount', 1e6, true), idType: type };
  const photo = keepPhoto('w', b.photo);
  const old = w && (w.rate !== v.rate || w.pay !== v.pay) ? `, pay ${rs(w.rate)} a ${w.pay} to ${rs(v.rate)} a ${v.pay}` : '';
  if (!w) { w = { id: id(), joined: today() }; a.workers.push(w); }
  Object.assign(w, v, photo ? { photo } : {}, no ? { idNo: no } : type !== w.idType && !no ? { idNo: '' } : {}); if (!type) w.idNo = '';
  save(role, `Worker saved: ${w.name}${old}`); return { id: w.id };
});
post('/workers/remove', P, (b, role) => { const w = a.workers.find((x) => x.id === Number(b.id)); if (!w) throw new Err(404, 'Worker not found'); w.gone = b.undo ? undefined : today(); save(role, `Worker ${b.undo ? 'brought back' : 'removed'}: ${w.name}`); return {}; });
post('/idno', A, (q, role) => { if (!has('admin')) throw new Err(403, 'Set a password for Admin first, so nobody else can see ID numbers'); if (store.cloud && !mail.on() && openDay()) throw new Err(403, 'ID numbers can be seen once the days without login are over'); const w = a.workers.find((x) => x.id === Number(q.id)); if (!w) throw new Err(404, 'Worker not found'); save(role, `Looked at the ID of ${w.name}`); return { type: w.idType, no: w.idNo || '' }; });
post('/marks', P, (b, role) => {
  const past = [], WORD = { P: 'present', H: 'half day', A: 'absent' }, word = (x) => (x ? WORD[x.s] + (x.h ? ` ${x.h} h` : '') : 'not marked'); let now = false;
  for (const m of (Array.isArray(b.marks) ? b.marks : []).slice(0, 2000)) {
    const d = date(m.date), w = a.workers.find((x) => x.id === Number(m.id)); if (!w) throw new Err(404, 'Worker not found');
    const day = (a.att[d] ||= {}), was = day[w.id], tell = () => { if (d === today()) now = true; else if (word(was) !== word(day[w.id])) past.push(`${w.name} on ${d.split('-').reverse().join('-')}, ${word(was)} to ${word(day[w.id])}`); };
    if (!m.s) { delete day[w.id]; tell(); continue; }
    const { pay, rate } = was && d !== today() ? { pay: was.pay ?? w.pay, rate: was.rate ?? w.rate } : w; // an older day keeps the rate it had
    const st = one(m.s, ['P', 'H', 'A'], 'mark'), h = pay === 'hour' ? (st === 'A' ? 0 : pos(m.h ?? (st === 'H' ? 4 : 8), 'hours', 24, true)) : undefined;
    day[w.id] = { s: st, ...(h !== undefined ? { h } : {}), pay, rate }; tell();
  }
  if (past.length) save(role, `Attendance of older days: ${past.slice(0, 6).join('; ')}${past.length > 6 ? `; and ${past.length - 6} more` : ''}`, { go: 'workers' });
  if (now) { const m = Object.values(a.att[today()] || {}); save(role, `Attendance: ${m.filter((x) => x.s !== 'A').length} here today, ${m.filter((x) => x.s === 'A').length} absent`, { join: 'att', go: 'workers' }); } return {};
});

// Godown
get('/godown', P, () => {
  const o = C.orders(s, a), recent = [...a.adds].reverse().slice(0, 30);
  return { ...C.stock(s, a), days: C.godownDays(s, a, today()), ready: C.sum(o.filter((x) => x.status === 'Ready'), (x) => x.n), readyOrders: o.filter((x) => x.status === 'Ready').length, last: s.inward.reduce((d, x) => (x.date > d ? x.date : d), ''), recent };
});
post('/godown/add', P, (b, role) => { const l = line(b); const x = { id: id(), ...l, date: today(), at: Date.now() }; a.adds.push(x); save(role, `Added to godown: ${say(l)}`, { ...FIN, go: 'godown' }); return { id: x.id }; });
post('/godown/undo', P, (b, role) => { const x = a.adds.find((y) => y.id === Number(b.id)); if (!x) throw new Err(404, 'Already removed'); if (role !== 'admin' && x.date !== today()) throw new Err(403, 'Only Admin can remove an older entry'); a.adds = a.adds.filter((y) => y !== x); save(role, `Godown entry removed: ${say(x)}`, { ...FIN, go: 'godown' }); return {}; });
post('/godown/count', P, (b, role) => {
  const base = line(b, false), key = C.typeKey(base), L = lists();
  const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 60).map((l) => ({ grade: l.grade ? one(l.grade, L.grade, 'grade') : '', brand: l.brand ? one(l.brand, L.brand, 'brand') : '', n: whole(l.n, 'number of sheets', true) }));
  if (!lines.length) throw new Err(400, 'Write how many sheets you counted');
  a.counts[key] = { date: today(), at: Date.now(), lines }; save(role, `Counted ${key.replaceAll('|', ' ')}: ${C.sum(lines, (l) => l.n)}`, { ...FIN, go: 'godown' }); return {};
});

// Expenses
const range = (q) => { const from = date(q.from), to = date(q.to, true); if (from > to) throw new Err(400, 'The first day is after the last day'); if (Date.parse(to) - Date.parse(from) > 3660 * 864e5) throw new Err(400, 'Choose at most ten years'); return [from, to]; };
get('/expenses', ALL, (q) => { const [f, t] = range(q); return a.expenses.filter((e) => C.inR(e.date, f, t)).map((e) => ({ ...e, machineName: a.machines.find((m) => m.id === e.machine)?.name || '' })).sort((x, y) => y.date.localeCompare(x.date) || y.id - x.id); });
post('/expenses', P, (b, role) => {
  const T = C.types(a), type = one(b.type, T.map((x) => x.key), 'type'), cat = one(b.cat, T.find((x) => x.key === type).items, 'category'), m = b.machine ? a.machines.find((x) => x.id === Number(b.machine) && !x.gone) : null;
  if (b.machine && !m) throw new Err(400, 'Choose the machine');
  const e = { id: id(), date: date(b.date), type, cat, amount: pos(b.amount, 'amount', 1e8), note: str(b.note, 'Note', 160, false), machine: m ? m.id : null, mode: one(b.mode || 'Cash', ['Cash', 'UPI', 'Bank', 'Cheque'], 'way it was paid'), photo: keepPhoto('b', b.photo), at: Date.now() };
  a.expenses.push(e); save(role, `Expense ${rs(e.amount)}: ${cat}${m ? `, ${m.name}` : ''}`, { ...FIN, go: 'out' }); return { id: e.id };
});
post('/expenses/delete', P, (b, role) => { const e = a.expenses.find((x) => x.id === Number(b.id)); if (!e) throw new Err(404, 'Already removed'); if (role !== 'admin' && Date.now() - e.at > 864e5) throw new Err(403, 'Only Admin can remove an older expense'); a.expenses = a.expenses.filter((x) => x !== e); save(role, `Expense removed ${rs(e.amount)}: ${e.cat}`, { ...FIN, go: 'out' }); return {}; });

/** Production may correct what it wrote for a day; after that only Admin. */
const recent = (x, role) => { if (role !== 'admin' && Date.now() - x.at > 864e5) throw new Err(403, 'Only Admin can change an older report'); };
const months = (n) => Array.from({ length: n }, (_, i) => { const d = new Date(`${today().slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - n + 1 + i); return d.toISOString().slice(0, 7); });
const list = (v, max) => { v = Array.isArray(v) ? v : []; if (!v.length) throw new Err(400, 'Add at least one line'); if (v.length > max) throw new Err(400, `Not more than ${max} lines`); return v; };
/** Save a new record, or put a corrected one in the place of the old. */
function keep(key, b, role, v) { let x = b.id ? a[key].find((y) => y.id === Number(b.id)) : null; if (b.id && !x) throw new Err(404, 'It is not there any more'); if (x) { if (key !== 'sales') recent(x, role); for (const k of Object.keys(x)) if (!['id', 'at'].includes(k)) delete x[k]; Object.assign(x, v); } else a[key].push((x = { id: id(), at: Date.now(), ...v })); return x; }

// Pressing report: 15, 10 and 7 Delight, day and night
get('/press', P, (q) => { const [f, t] = range(q); return { rows: C.pressed(s, a).filter((x) => C.inR(x.date, f, t)).sort((x, y) => y.date.localeCompare(x.date)), reports: a.press.filter((x) => C.inR(x.date, f, t)).reverse() }; });
post('/press', P, (b, role) => {
  const L = lists(), lines = list(b.lines, 120).map((l) => ({ ...line({ ...l, face: '', brand: '' }), kind: one(l.kind, ['MAT', 'REFACE'], 'MAT or REFACE'), load: str(l.load, '', 10, false), unload: str(l.unload, '', 10, false), temp: str(l.temp, '', 10, false), pressure: str(l.pressure, '', 10, false) }));
  const raw = Object.fromEntries(Object.entries(b.raw && typeof b.raw === 'object' ? b.raw : {}).slice(0, 12).map(([k, v]) => [str(k, 'Material', 40), str(v, '', 30, false)]).filter(([, v]) => v));
  const x = keep('press', b, role, { date: date(b.date), shift: one(b.shift, L.shift, 'press'), team: one(b.team, L.team, 'contract'), lines, raw, employees: b.employees ? whole(b.employees, 'Number of employees') : 0 });
  save(role, `Pressing report ${x.shift}: ${C.sum(lines, (l) => l.n)} sheets${b.id ? ' (corrected)' : ''}`, { to: BOTH, go: 'press' }); return { id: x.id };
});
// The other sections of the factory, each with the columns of its own format
const SECTIONS = { finishing: 'Finishing', multi: 'Multi section', sanding: 'Sanding', calibration: 'Calibration', taping: 'Face taping', godown: 'Godown' }, GODOWN = ['employees', 'printed', 'dipped', 'sanded', 'dispatched'];
get('/reports', P, (q) => { const [f, t] = range(q); return a.reports.filter((x) => C.inR(x.date, f, t)).sort((x, y) => y.date.localeCompare(x.date) || y.id - x.id); });
post('/reports', P, (b, role) => {
  const type = one(b.type, Object.keys(SECTIONS), 'section'), L = lists(), v = { type, date: date(b.date), name: str(b.name, 'Name', 60, false), remarks: str(b.remarks, 'Remarks', 200, false), repair: b.repair ? whole(b.repair, 'Repair sheets') : 0 };
  if (type === 'godown') v.count = Object.fromEntries(GODOWN.map((k) => [k, whole(b.count?.[k] || 0, 'Each figure', true)]));
  else v.lines = list(b.lines, 60).map((l) => ({ th: type === 'taping' ? '' : one(l.th, L.th, 'thickness'), item: type === 'taping' ? '' : type === 'multi' ? one(l.item, ['Pine', 'Neem'], 'wood') : one(l.item, L.item, 'item'), size: one(l.size, L.size, 'size'), grade: l.grade ? one(l.grade, L.grade, 'grade') : '', face: l.face ? one(l.face, L.face, 'face') : '', n: whole(l.n, 'Number of pieces') }));
  const x = keep('reports', b, role, v); save(role, `${SECTIONS[type]} report${v.lines ? `: ${C.sum(v.lines, (l) => l.n)} pieces` : ' saved'}${b.id ? ' (corrected)' : ''}`, { ...FIN, go: 'reports' }); return { id: x.id };
});
for (const [key, name] of [['press', 'Pressing report'], ['reports', 'Section report']]) post(`/${key}/delete`, P, (b, role) => { const x = a[key].find((y) => y.id === Number(b.id)); if (!x) throw new Err(404, 'Already removed'); recent(x, role); a[key] = a[key].filter((y) => y !== x); save(role, `${name} of ${x.date} removed`, { ...FIN, go: key }); return {}; });
get('/wages', P, (q) => { const m = /^\d{4}-\d\d$/.test(q.month || '') ? q.month : today().slice(0, 7), out = {}; for (const [d, x] of Object.entries(a.att)) if (d.startsWith(m)) for (const [k, v] of Object.entries(x)) { const w = a.workers.find((y) => y.id === Number(k)); if (!w) continue; const o = (out[k] ||= { name: w.name, team: w.team, days: 0, hours: 0, pay: 0 }); o.days += v.s === 'P' ? 1 : v.s === 'H' ? 0.5 : 0; o.hours += v.h || 0; o.pay += C.earned(w, v); } return Object.values(out).sort((x, y) => x.name.localeCompare(y.name)); });

// Kinds of expense, and the categories inside each
post('/cats', A, (b, role) => {
  a.cats ||= structuredClone(C.types(a)); const name = str(b.name, 'Name', 40).replaceAll(':', ' '), same = (x, y) => x.toLowerCase() === y.toLowerCase();
  if (!b.type) {
    if (b.remove) { const t = a.cats.find((x) => x.key === b.name); if (!t) throw new Err(404, 'Already removed'); if (['raw', 'store'].includes(t.key)) throw new Err(400, 'Raw material and Store always stay. Remove the categories inside them instead.'); if (a.expenses.some((e) => e.type === t.key)) throw new Err(400, 'There are expenses under it. Remove those first.'); a.cats = a.cats.filter((x) => x !== t); save(role, `Expense type removed: ${t.name}`); return {}; }
    if (a.cats.some((x) => same(x.name, name))) throw new Err(400, 'It is already there'); a.cats.push({ key: `t${id()}`, name, items: ['Other'] }); save(role, `Expense type added: ${name}`); return {};
  }
  const t = a.cats.find((x) => x.key === b.type); if (!t) throw new Err(404, 'This type is not there any more');
  if (b.remove) { if (t.items.length < 2) throw new Err(400, 'Keep at least one category'); t.items = t.items.filter((x) => x !== b.name); } else { if (t.items.some((x) => same(x, name))) throw new Err(400, 'It is already there'); t.items.push(name); }
  save(role, `${t.name}: ${name} ${b.remove ? 'removed' : 'added'}`); return {};
});
post('/company', A, (b, role) => { a.company = { name: str(b.name, 'Company name', 80), address: str(b.address, 'Address', 200, false), phone: str(b.phone, 'Phone', 30, false), gstin: str(b.gstin, 'GSTIN', 15, false).toUpperCase() }; if (a.company.gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(a.company.gstin)) throw new Err(400, 'Check the GSTIN, it has 15 letters and digits'); save(role, 'Company details saved'); return {}; });

// Sales: one bill for what really leaves. What is left of the order stays on the order.
const nextDc = () => { const y = C.year(today()); return String(Math.max(0, ...C.bills(s, a).filter((b) => C.year(b.date) === y).map((b) => Number(b.dc) || 0)) + 1); };
get('/bill/new', F, (q) => {
  const rates = {}; for (const b of C.bills(s, a)) if (b.total) for (const l of saleLines([b])) { const k = `${l.item}|${l.th}`, ft = l.n * area(l.size); if (!ft || !l.v) continue; const mine = b.party === q.party, x = rates[k]; if (!x || (mine && !x.mine)) rates[k] = { rate: Math.round((l.v / ft) * 100) / 100, date: b.date, mine }; }
  return { dc: nextDc(), rates, stock: Object.fromEntries(C.stock(s, a).list.map((t) => [t.key, { n: t.n, counted: !!t.counted }])) };
});
post('/sales', F, (b, role) => {
  const old = b.id ? a.sales.find((x) => x.id === Number(b.id)) : null; if (b.id && !old) throw new Err(404, 'This bill is not there any more');
  const orderKey = old ? old.orderKey : b.orderKey || '', d = date(b.date), dc = str(b.dc, 'Challan number', 8); if (!/^\d+$/.test(dc)) throw new Err(400, 'The challan number has digits only');
  if (old) a.sales = a.sales.filter((x) => x !== old); // so its own sheets are free again while we check
  const o = orderKey ? C.orders(s, a).find((x) => x.key === orderKey) : null; if (orderKey && !o) throw new Err(404, 'This order is not there any more'); if (o && o.status === 'Delivered') throw new Err(400, 'This order is already finished');
  const party = o ? o.party : one(b.party, lists().party, 'party'), clash = C.bills(s, a).find((x) => Number(x.dc) === Number(dc) && C.year(x.date) === C.year(d)); if (clash) throw new Err(400, `Challan ${Number(dc)} is already used for ${clash.party}`);
  const lines = list(b.lines, 40).map((l) => { const x = o ? (() => { const y = o.lines.find((z) => C.lineKey(z) === C.lineKey(l)); if (!y) throw new Err(400, 'This item is not in the order'); const { done, left, n, ...z } = y; return { ...z, n: whole(l.n, 'number of sheets') }; })() : line(l); const amt = Math.round(pos(l.amt, `amount of ${x.item} ${x.th}`, 1e8) * 100) / 100, ft = x.n * area(x.size); return { ...x, amt, rate: ft ? Math.round((amt / ft) * 100) / 100 : 0 }; });
  if (o) { const want = {}; for (const l of lines) want[C.lineKey(l)] = (want[C.lineKey(l)] || 0) + l.n; for (const [k, n] of Object.entries(want)) { const left = C.sum(o.lines.filter((l) => C.lineKey(l) === k), (l) => l.left); if (n > left) throw new Err(400, `Only ${left} sheets are left on this order for ${k.split('|').slice(0, 2).join(' ')}`); } }
  const taxable = Math.round(C.sum(lines, (l) => l.amt) * 100) / 100, gstRate = pos(b.gstRate ?? 18, 'GST rate', 40, true), total = Math.round(taxable * (1 + gstRate / 100)), gst = Math.round((total - taxable) * 100) / 100;
  const v = { orderKey, order: o ? o.no : '', party, date: d, dc: String(Number(dc)), inv: str(b.inv, 'Invoice number', 20, false), vehicle: str(b.vehicle, 'Vehicle number', 20).toUpperCase(), driver: str(b.driver, 'Driver', 60, false), phone: str(b.phone, 'Phone', 15, false), note: str(b.note, 'Note', 200, false), lines, taxable, gstRate, gst, total };
  if (!lists().vehicle.some((x) => x.replace(/\s/g, '') === v.vehicle.replace(/\s/g, ''))) (a.lists.vehicle ||= []).push(v.vehicle);
  const x = { id: old ? old.id : id(), at: old ? old.at : Date.now(), ...v }; a.sales.push(x); { const n = C.sum(lines, (l) => l.n), o2 = o && C.orders(s, a).find((y) => y.key === orderKey), rest = o2 && o2.left ? `, ${o2.left} still to deliver` : ''; save(role, `Bill to ${party}, challan ${v.dc}: ${n} sheets, ${rs(total)}${rest}${old ? ' (corrected)' : ''}`, { to: BOTH, go: 'sales', pro: `Delivery for ${party}, challan ${v.dc}: ${n} sheets${rest}` }); }; return { key: `B${x.id}`, id: x.id };
});
post('/sales/delete', F, (b, role) => { const x = a.sales.find((y) => y.id === Number(b.id)); if (!x) throw new Err(404, 'Already removed'); a.sales = a.sales.filter((y) => y !== x); save(role, `Bill removed: challan ${x.dc}, ${x.party}, ${rs(x.total)}`, { to: BOTH, go: 'sales', pro: `Delivery removed: challan ${x.dc}, ${x.party}` }); return {}; });

// The books
get('/ledger', F, (q) => ledger(s, a, ...range(q), today()));
post('/journal', F, (b, role) => { const dr = str(b.dr, 'Debit account', 80), cr = str(b.cr, 'Credit account', 80); if (dr === cr) throw new Err(400, 'Debit and credit must be two different accounts'); const x = { id: id(), at: Date.now(), date: date(b.date), dr, cr, amount: Math.round(pos(b.amount, 'amount', 1e9) * 100) / 100, text: str(b.text, 'What it is for', 160) }; a.journal.push(x); save(role, `Journal ${rs(x.amount)}: ${dr} to ${cr}`); return { id: x.id }; });
post('/journal/delete', F, (b, role) => { const x = a.journal.find((y) => y.id === Number(b.id)); if (!x) throw new Err(404, 'Already removed'); a.journal = a.journal.filter((y) => y !== x); save(role, `Journal removed ${rs(x.amount)}: ${x.dr} to ${x.cr}`); return {}; });

// What happened, for the people it concerns
get('/pulse', ALL, (q, role, dev) => { const seen = a.devices[dev]?.read || 0, l = a.log.filter((x) => hears(x, role, dev)); return { rev: store.rev(), changed: s.changed || s.at, unread: l.filter((x) => x.id > seen).length, top: l[0] ? { id: l[0].id, what: words(l[0], role), from: l[0].who || NAME[l[0].role], go: l[0].go } : null }; });
get('/alerts', ALL, (q, role, dev) => { const seen = a.devices[dev]?.read || 0; return a.log.filter((x) => hears(x, role, dev)).slice(0, 80).map((x) => ({ id: x.id, at: x.at, from: x.who, role: x.role, what: words(x, role), go: x.go, alarm: !!x.alarm, unread: x.id > seen })); });
post('/alerts/read', ALL, (b, role, dev) => { a.devices[dev].read = a.seq; return {}; });
post('/push', ALL, (b, role, dev) => { const d = a.devices[dev]; if (!b.sub) { delete d.sub; return {}; } if (!push.valid(b.sub)) throw new Err(400, 'This browser cannot get alerts'); for (const x of Object.values(a.devices)) if (x.sub?.endpoint === b.sub.endpoint) delete x.sub; d.sub = { endpoint: String(b.sub.endpoint), keys: { p256dh: String(b.sub.keys.p256dh), auth: String(b.sub.keys.auth) } }; return {}; });

// Who entered, from which phone, and where they were. Only for Admin.
const dist = (p) => { if (!a.site || p?.lat == null) return null; const R0 = 6371e3, k = Math.PI / 180, h = Math.sin(((p.lat - a.site.lat) * k) / 2) ** 2 + Math.cos(p.lat * k) * Math.cos(a.site.lat * k) * Math.sin(((p.lon - a.site.lon) * k) / 2) ** 2; return Math.round(2 * R0 * Math.asin(Math.min(1, Math.sqrt(h)))); };
const far = (p) => { const m = dist(p); return m == null ? '' : m < 300 ? ', at the factory' : `, ${m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`} from the factory`; };
get('/logins', A, (q, role, dev) => {
  const open = !has('admin'), spot = (x) => ({ dist: dist(x), acc: x.acc, ...(open || x.lat == null ? {} : { lat: x.lat, lon: x.lon }) }); // exact places only once Admin itself has a password
  return { open, site: !!a.site, devices: Object.entries(a.devices).map(([k, d]) => ({ no: d.no, name: d.name, model: d.model, role: d.role, first: d.first, at: d.at, ok: inside(d), blocked: !!d.blocked, alerts: !!d.sub, me: k === dev, ...spot(d) })).sort((x, y) => y.at - x.at), logins: [...a.logins.filter((x) => x.kind === 'wrong').slice(0, 50), ...a.logins.filter((x) => x.kind !== 'wrong').slice(0, 150)].sort((x, y) => y.at - x.at).map((x) => ({ at: x.at, kind: x.kind, role: x.role, no: x.no, name: x.name, model: x.model, ...spot(x) })) };
});
post('/logins/device', A, (b, role, dev) => {
  const [k, d] = Object.entries(a.devices).find(([, x]) => x.no === Number(b.no)) || []; if (!d) throw new Err(404, 'This phone is not in the list any more'); if (k === dev) throw new Err(400, 'This is the phone you are using');
  const what = one(b.do, ['out', 'block', 'allow'], 'action'); if (what === 'allow') delete d.blocked; else { d.ok = false; delete d.sub; if (what === 'block') d.blocked = true; }
  save(role, `${d.name} on ${d.model}: ${{ out: 'signed out', block: 'blocked', allow: 'allowed again' }[what]}`, { go: 'logins' }); return {};
});
post('/site', A, (b, role) => { a.site = place(b.loc, true); save(role, 'Factory location set', { go: 'logins' }); return {}; });

// Finance
get('/money', F, (q) => { const [f, t] = range(q); return { one: C.money(s, a, f, t), two: q.from2 ? C.money(s, a, ...range({ from: q.from2, to: q.to2 })) : null }; });
get('/analytics', F, (q) => analytics(s, a, ...range(q), today()));
get('/bills', F, (q) => { const [f, t] = range(q); return { bills: C.bills(s, a).filter((b) => C.inR(b.date, f, t)), payments: a.payments.filter((p) => C.inR(p.date, f, t)).sort((x, y) => y.date.localeCompare(x.date) || y.id - x.id) }; });
post('/bills/amount', F, (b, role) => {
  const x = C.bills(s, a).find((y) => y.key === b.key); if (!x) throw new Err(404, 'Bill not found'); if (x.total && !x.typed) throw new Err(400, 'This amount comes from the sheet. Change it there.');
  if (b.total === '' || b.total == null) delete a.amounts[x.key];
  else { const total = pos(b.total, 'amount', 1e8), gst = pos(b.gst || 0, 'GST', 1e8, true); if (gst >= total) throw new Err(400, 'GST cannot be more than the bill'); a.amounts[x.key] = { total, gst, inv: str(b.inv, 'Invoice number', 20, false) }; }
  save(role, `Bill ${x.dc || x.order} amount: ${rs(b.total)}`); return {};
});
post('/payments', F, (b, role) => { const p = { id: id(), date: date(b.date), party: one(b.party, lists().party, 'party'), amount: pos(b.amount, 'amount', 1e9), mode: one(b.mode || 'Bank', ['Bank', 'UPI', 'Cash', 'Cheque'], 'way it was paid'), note: str(b.note, 'Note', 160, false), at: Date.now() }; a.payments.push(p); save(role, `Payment ${rs(p.amount)} from ${p.party}`, { ...FIN, go: 'in' }); return { id: p.id }; });
post('/payments/delete', F, (b, role) => { const p = a.payments.find((x) => x.id === Number(b.id)); if (!p) throw new Err(404, 'Already removed'); a.payments = a.payments.filter((x) => x !== p); save(role, `Payment removed ${rs(p.amount)} from ${p.party}`, { ...FIN, go: 'in' }); return {}; });
get('/parties', F, () => C.parties(s, a));
post('/parties/balance', F, (b, role) => { const p = one(b.party, lists().party, 'party'); a.balances[p] = { amount: pos(b.amount, 'balance', 1e9, true), date: today(), at: Date.now() }; save(role, `Balance of ${p} set to ${rs(b.amount)}`); return {}; });

// Admin
get('/admin', A, () => {
  const t = today(), o = C.orders(s, a), k = C.stock(s, a), m = a.att[t] || {}, W = a.workers.filter((w) => !w.gone), pd = {}; for (const p of C.pressed(s, a)) pd[p.date] = (pd[p.date] || 0) + p.n;
  const last = Object.keys(pd).sort().pop() || '', B = C.bills(s, a), pt = C.parties(s, a);
  return { today: t, pressed: { date: last, n: pd[last] || 0 }, week: Array.from({ length: 14 }, (_, i) => { const d = C.add(t, i - 13); return { date: d, n: pd[d] || 0 }; }), godown: C.godownDays(s, a, t, 1)[0], stock: k.total, uncounted: k.uncounted, types: k.list.length,
    waiting: o.filter((x) => x.left && (x.done || x.source === 'app')).map((x) => ({ key: x.key, no: x.no, party: x.party, n: x.n, done: x.done, left: x.left })),
    orders: Object.fromEntries(C.ORDER.map((x) => [x, o.filter((y) => y.status === x).length])), workers: W.length, present: W.filter((w) => ['P', 'H'].includes(m[w.id]?.s)).length, marked: W.filter((w) => m[w.id]).length,
    money: C.money(s, a, `${t.slice(0, 7)}-01`, t), noAmount: B.filter((b) => !b.total).length, noBalance: pt.filter((p) => !p.base).length, parties: pt.length, pins: Object.fromEntries(ALL.map((r) => [r, has(r)])), log: a.log.slice(0, 60).map(({ dev, ...x }) => x) };
});
get('/machines', P, () => a.machines.filter((m) => !m.gone).map((m) => { const e = a.expenses.filter((x) => x.machine === m.id).sort((x, y) => y.date.localeCompare(x.date) || y.id - x.id); return { ...m, total: C.sum(e, (x) => x.amount), year: C.sum(e.filter((x) => C.year(x.date) === C.year(today())), (x) => x.amount), months: months(6).map((k) => ({ k, n: C.sum(e.filter((x) => x.date.startsWith(k)), (x) => x.amount) })), month: C.sum(e.filter((x) => x.date.startsWith(today().slice(0, 7))), (x) => x.amount), cats: Object.entries(e.reduce((o, x) => ({ ...o, [x.cat]: (o[x.cat] || 0) + x.amount }), {})).map(([k, n]) => ({ k, n })), list: e.slice(0, 50) }; }));
post('/machines', A, (b, role) => { const v = { name: str(b.name, 'Machine name', 40) }; if (a.machines.some((m) => !m.gone && m.id !== Number(b.id) && m.name.toLowerCase() === v.name.toLowerCase())) throw new Err(400, 'There is already a machine with this name'); let m = a.machines.find((x) => x.id === Number(b.id)); if (!m) a.machines.push((m = { id: id() })); Object.assign(m, v); save(role, `Machine saved: ${m.name}`); return { id: m.id }; });
post('/machines/remove', A, (b, role) => { const m = a.machines.find((x) => x.id === Number(b.id)); if (!m) throw new Err(404, 'Machine not found'); m.gone = b.undo ? undefined : today(); save(role, `Machine ${b.undo ? 'brought back' : 'removed'}: ${m.name}`); return {}; });
post('/lists', A, (b, role) => { const k = one(b.list, LISTS, 'list'), v = str(b.value, 'Name', 60).replaceAll('|', ' '); if (b.remove) a.lists[k] = (a.lists[k] || []).filter((x) => x !== v); else { if (lists()[k].some((x) => x.toLowerCase() === v.toLowerCase())) throw new Err(400, 'It is already in the list'); (a.lists[k] ||= []).push(v); } save(role, `${v} ${b.remove ? 'removed from' : 'added to'} the ${k} list`); return {}; });
get('/lists/own', A, () => a.lists);
post('/pins', A, (b, role) => {
  const r = one(b.role, ALL, 'person'), pin = String(b.pin || ''); if (pin && (pin.length < 8 || pin.length > 64)) throw new Err(400, 'A password has at least 8 letters or numbers');
  if (mail.on() && r === 'admin') throw new Err(400, 'The Admin password is changed from the email');
  if (store.cloud && !mail.on() && openDay() && !hasKey(b.key)) throw new Err(403, 'While there is no login, passwords can only be set from the private setup link');
  if (store.cloud && !pin && (mail.on() || !openDay())) throw new Err(400, 'Set a new password instead. Without one, nobody could enter');
  if (pin) { const salt = crypto.randomBytes(12).toString('hex'); a.pins[r] = { salt, hash: crypto.scryptSync(pin, salt, 32).toString('hex') }; } else delete a.pins[r];
  save(role, `Password ${pin ? 'set' : 'removed'} for ${NAME[r]}`); return {};
});

/* ---------- sign-in ---------- */
const COOKIE = '__session'; // the only cookie Firebase Hosting passes on
const same = (x, y) => { x = Buffer.from(String(x)); y = Buffer.from(String(y)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const sign = (x) => crypto.createHmac('sha256', a.secret).update(x).digest('hex');
/** Changing or removing a password signs that role out everywhere, and so does the end of the open days. */
const viaMail = (role) => role === 'admin' && mail.on();
const has = (role) => (viaMail(role) ? !!a.admin?.seen : !!a.pins[role]);
const stamp = (role) => (viaMail(role) ? a.admin?.uid.slice(0, 8) : a.pins[role]?.salt.slice(0, 8)) || 'open';
const local = (req) => !store.cloud && !process.env.VERCEL && /^(::1|::ffff:127\.0\.0\.1|127\.0\.0\.1)$/.test(req.socket?.remoteAddress || '') && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '');
const openDay = () => !!process.env.FACTORY_OPEN_UNTIL && today() <= process.env.FACTORY_OPEN_UNTIL;
const hasKey = (k) => !!k && [process.env.FACTORY_SETUP_KEY, process.env.FACTORY_LINK_KEY].some((x) => x && same(k, x));
const mayEnter = (req, key) => !mail.on() && (local(req) || (openDay() && (!process.env.FACTORY_LINK_KEY || same(key || '', process.env.FACTORY_LINK_KEY))));
const DAYS30 = 30 * 864e5, LOCATE = 12 * 36e5; // Production and Finance say where they are at least every 12 hours
/** sid is new at every sign-in, so a copy of an older cookie never works again. */
const cookieFor = (role, dev, secure, sid) => { const x = `${role}.${dev}.${stamp(role)}${sid}.${Date.now() + DAYS30}`; return { 'Set-Cookie': `${COOKIE}=${x}.${sign(x)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${secure}` }; };
function whoami(req) {
  const m = new RegExp(`(?:^|; *)${COOKIE}=([a-z]+)\\.([a-f0-9]{32})\\.(\\w+)\\.(\\d+)\\.([a-f0-9]{64})`).exec(req.headers.cookie || ''); if (!m) return null;
  const [, role, dev, st, exp, sig] = m, d = a.devices[dev];
  if (!same(sig, sign(`${role}.${dev}.${st}.${exp}`)) || Number(exp) < Date.now() || !ALL.includes(role)) return null;
  if (!d || !d.ok || d.blocked || d.role !== role || !d.sid || st !== stamp(role) + d.sid) return null; // signed out, blocked by Admin, or from an earlier sign-in
  if (stamp(role) === 'open' && (mail.on() || (!local(req) && !openDay()))) return null;
  return { role, dev, from: Number(exp) - DAYS30 };
}
let adminFrom = 0; // Admin sign-ins older than this no longer count, see mail.since
/** Is this phone still signed in? The same rule as for its requests. */
const inside = (d) => !!d.ok && !d.blocked && !!d.sid && d.st === stamp(d.role) && d.in > Date.now() - DAYS30 && (!viaMail(d.role) || d.in + 999 >= adminFrom);
/** Where a phone is. need: refuse without it. */
function place(l, need) {
  const lat = Number(l?.lat), lon = Number(l?.lon), acc = Number(l?.acc);
  if (l && l.lat != null && l.lon != null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5, acc: Number.isFinite(acc) ? Math.min(1e6, Math.round(Math.abs(acc))) : null };
  if (need) throw new Err(400, 'Location is needed to enter. Allow it and try again.'); return null;
}
function visit(kind, role, d) { a.logins.unshift({ at: Date.now(), kind, role, no: d.no || null, name: d.name, model: d.model, ...(d.lat != null ? { lat: d.lat, lon: d.lon, acc: d.acc } : {}) }); const cap = (wrong, max) => { let n = 0; a.logins = a.logins.filter((x) => (x.kind === 'wrong') !== wrong || ++n <= max); }; cap(true, 100); cap(false, 500); } // strangers cannot push out the real ones
/** A phone that was inside before has its own count of wrong tries, so strangers cannot lock it out. */
const knownPhone = (b) => { const d = /^[a-f0-9]{32}$/.test(b.dev || '') && a.devices[b.dev]; return d && d.role === b.role && !d.blocked ? d : null; };
const locked = (b) => Date.now() < ((knownPhone(b) || { tries: a.tries[b.role] }).tries?.until || 0);
function login(req, b, pass) {
  const role = one(b.role, ALL, 'role'), p = viaMail(role) ? a.admin : a.pins[role];
  if (!p && !mayEnter(req, b.key)) throw new Err(401, !mail.on() ? 'Please open the link you were given' : role === 'admin' ? 'Admin is not set up yet' : `Admin has not set a password for ${NAME[role]} yet`);
  const name = str(b.name, 'Your name', 40), model = str(b.device, 'The name of this phone', 60), loc = place(b.loc, role !== 'admin'), old = /^[a-f0-9]{32}$/.test(b.dev || '') && a.devices[b.dev];
  if (old && old.blocked) throw new Err(401, 'Admin has blocked this phone'); // nothing changed, so nothing is saved
  if (p) {
    const k = knownPhone(b), t = k ? (k.tries ||= { n: 0, until: 0 }) : (a.tries[role] ||= { n: 0, until: 0 });
    if (locked(b) && (mail.on() || !hasKey(b.key))) throw new Err(401, 'Too many wrong tries. Wait one minute.');
    if (!b.pin) throw new Err(401, 'Enter your password');
    if (viaMail(role) ? pass !== a.admin.uid : !same(crypto.scryptSync(String(b.pin).slice(0, 64), p.salt, 32).toString('hex'), p.hash)) {
      visit('wrong', role, { name, model, ...loc });
      if (++t.n >= 5) { t.n = 0; t.until = Date.now() + 60e3; actor = ''; save('admin', `5 wrong passwords for ${NAME[role]}, last by ${name} on ${model}${far(loc)}`, { go: 'logins' }); a.log[0].alarm = true; }
      return { wrong: viaMail(role) ? 'Wrong email or password' : 'Wrong password' };
    }
    t.n = 0; if (viaMail(role)) { a.admin.seen ||= Date.now(); delete a.pins.admin; } // the email password is the only one now
  }
  const dev = old ? b.dev : crypto.randomBytes(16).toString('hex'), now = Date.now(), d = (a.devices[dev] ||= { no: Math.max(0, ...Object.values(a.devices).map((x) => x.no)) + 1, first: now, read: a.seq });
  if (d.role !== role) delete d.sub; Object.assign(d, { name, model, role, ok: true, sid: crypto.randomBytes(8).toString('hex'), st: stamp(role), in: now, at: now, seen: now }, loc || {});
  const list = Object.entries(a.devices); if (list.length > 200) for (const [k] of list.filter(([k, x]) => k !== dev && !x.blocked).sort((x, y) => x[1].at - y[1].at).slice(0, list.length - 200)) delete a.devices[k];
  visit('login', role, d); actor = dev; save(role, `${name} entered ${NAME[role]} on ${model}${far(loc)}`, { go: 'logins' });
  return { role, dev, sid: d.sid };
}
/** The app was opened again on a phone that is already inside. */
function here(role, dev, b) {
  const d = a.devices[dev], loc = place(b.loc, role !== 'admin'), now = Date.now(), away = now - (d.seen || 0); Object.assign(d, loc || {}, { at: now, seen: now });
  if (away > 18e5) visit('open', role, d);
  if (away > 4 * 36e5) { actor = dev; save(role, `${d.name} opened ${NAME[role]} on ${d.model}${far(loc)}`, { go: 'logins' }); } return {};
}
const address = (v) => { const e = str(v, 'Email', 120).toLowerCase(); if (!/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(e)) throw new Err(400, 'Check the email address'); return e; };
/** At most one email a minute and 20 a day, so nobody can flood the inbox. */
function mayMail() { const t = today(), m = a.mails; if (Date.now() - (m.at || 0) < 60e3 || (m.day === t && m.n >= 20)) return false; a.mails = { at: Date.now(), day: t, n: m.day === t ? m.n + 1 : 1 }; return true; }
/** The first time: whoever has the private link chooses Admin's email. Closed for good once Admin has entered. */
async function setupAdmin(b) {
  if (!mail.on() || !process.env.FACTORY_SETUP_KEY || !same(b.key || '', process.env.FACTORY_SETUP_KEY)) throw new Err(403, 'Please open the private setup link');
  const email = address(b.email); if (a.admin?.seen) throw new Err(403, 'Admin is already set up. Use Forgot password.');
  if (!(await change(mayMail))) throw new Err(429, 'An email was just sent. Wait one minute, then try again.');
  const uid = await mail.account(email); await change(() => { if (a.admin?.seen) throw new Err(403, 'Admin is already set up. Use Forgot password.'); a.admin = { email, uid }; }); await mail.send(email); return { email };
}
/** Forgot password. The answer is always the same, so it does not tell strangers which email is Admin's. */
async function forgot(b) { const email = address(b.email); if (mail.on() && a.admin?.email === email && (await change(() => { if (!mayMail()) return false; save('admin', 'Password email sent to Admin', { go: 'logins' }); return true; }))) await mail.send(email); return {}; }
/** The page behind the link in the password email. The code in the link is the only proof needed. */
async function password(b) {
  if (!mail.on()) throw new Err(404, 'Not found');
  const code = String(b.code || '').slice(0, 300); if (!code) throw new Err(410, 'Please open the link in the email again.');
  if (b.pin === undefined) return { email: await mail.choose(code) };
  const pin = String(b.pin); if (pin.length < 8 || pin.length > 64) throw new Err(400, 'Use 8 to 64 characters');
  const email = await mail.choose(code); if (pin.toLowerCase() === email.toLowerCase()) throw new Err(400, 'Do not use your email as the password');
  await mail.choose(code, pin); return {};
}
function body(req) {
  if (req.body !== undefined) return Promise.resolve(req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body) ? req.body : {}); // Cloud Functions has read it already
  return new Promise((ok, no) => { let n = 0; const l = []; req.on('data', (c) => { if ((n += c.length) > 2e6) { no(new Err(413, 'That photo is too big')); req.destroy(); } else l.push(c); }); req.on('end', () => { try { ok(JSON.parse(Buffer.concat(l).toString() || '{}') || {}); } catch { no(new Err(400, 'Could not read that')); } }); req.on('error', no); });
}
/** Run fn on a private copy, and keep it only if it could be saved. fn may run again if someone else saved first. */
const change = (fn) => store.change((draft) => { const was = a; a = draft; files = []; fresh = []; actor = ''; try { return { out: fn(), files }; } finally { a = was || draft; } });

async function handle(req, res, pathname, query) {
  const secure = store.cloud || process.env.VERCEL ? '; Secure' : '';
  const send = (code, x, h = {}) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...h }); res.end(JSON.stringify(x)); };
  try {
    const p = pathname.slice('/api/f'.length), isPost = req.method === 'POST';
    if (isPost && !/^application\/json/.test(req.headers['content-type'] || '')) throw new Err(415, 'Not allowed');
    const b = isPost ? await body(req) : null;
    const [now] = await Promise.all([store.read(), loadSheet()]); a = now;
    if (p === '/roles' && isPost) return send(200, { pins: Object.fromEntries(ALL.map((r) => [r, viaMail(r) ? !!a.admin : !!a.pins[r]])), open: mayEnter(req, b.key), mail: mail.on(), setup: mail.on() && !a.admin?.seen && !!process.env.FACTORY_SETUP_KEY && same(b.key || '', process.env.FACTORY_SETUP_KEY) });
    if (p === '/setup' && isPost) return send(200, await setupAdmin(b));
    if (p === '/password' && isPost) return send(200, await password(b));
    if (p === '/forgot' && isPost) return send(200, await forgot(b));
    if (p === '/login' && isPost) {
      const pass = viaMail(b.role) && a.admin && b.pin && !locked(b) && String(b.email || '').trim().toLowerCase() === a.admin.email ? await mail.check(a.admin.email, String(b.pin)) : null;
      let news; const r = await change(() => { const x = login(req, b, pass); news = fresh; return x; }); a = await store.read(); await tell(news); if (r.wrong) throw new Err(401, r.wrong); return send(200, { dev: r.dev }, cookieFor(r.role, r.dev, secure, r.sid)); }
    if (p === '/logout' && isPost) { const w = whoami(req); if (w) await change(() => { const d = a.devices[w.dev]; d.ok = false; delete d.sub; }); return send(200, {}, { 'Set-Cookie': `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}` }); }
    const w = whoami(req); if (!w) throw new Err(401, 'Please sign in'); const { role, dev } = w;
    if (viaMail(role) && w.from + 999 < (adminFrom = await mail.since(a.admin.uid))) throw new Err(401, 'The password was changed. Please sign in again');
    if (p === '/here' && isPost) { let news; await change(() => { here(role, dev, b); news = fresh; }); a = await store.read(); await tell(news); return send(200, {}); }
    if (role !== 'admin' && Date.now() - a.devices[dev].at > LOCATE) throw new Err(428, 'Share your location to go on');
    if (p === '/sync' && isPost) { if (sheetOn() && Date.now() - s.at > (b.now ? 10e3 : SYNC_MS)) await sync(); return send(200, { at: s.at, changed: s.changed || s.at, error: syncError }); }
    if (p.startsWith('/file/')) {
      const f = p.slice(6); if (!/^[wb]-[a-f0-9]{18}\.jpg$/.test(f)) throw new Err(404, 'Not found'); if (f[0] === 'w' && role === 'finance') throw new Err(403, 'Not allowed');
      const buf = await store.readFile(f); if (!buf) throw new Err(404, 'Not found');
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': f[0] === 'w' ? 'no-store' : 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' }); return res.end(buf);
    }
    const r = R[`${req.method} ${p}`]; if (!r) throw new Err(404, 'Not found'); if (!r.who.includes(role)) throw new Err(403, 'This page is not for your role');
    if (!isPost) { a = now; return send(200, r.fn(query, role, dev)); }
    let cookie = {}, news = [];
    const out = await change(() => {
      const by = `${role} ${dev} ${p}`, old = b.rid && a.done.find((d) => d.rid === b.rid && d.by === by); if (old) return old.out; // the same save, sent again because its reply was lost
      actor = dev; const x = r.fn(b, role, dev); news = fresh; if (b.rid && p !== '/idno') { a.done.unshift({ rid: String(b.rid).slice(0, 40), by, out: x }); a.done.length = Math.min(a.done.length, 200); }
      if (p === '/pins' && b.role === role) { Object.assign(a.devices[dev], { st: stamp(role), in: Date.now() }); cookie = cookieFor(role, dev, secure, a.devices[dev].sid); } return x; });
    a = await store.read(); await tell(news);
    send(200, out, cookie);
  } catch (e) { if (!(e instanceof HttpError)) console.error('[factory]', e); if (!res.headersSent) send(e.status || 500, { error: e instanceof HttpError ? e.message : 'Something went wrong. Please try again.' }); else res.end(); }
}
/** Look at the sheet even when nobody has the app open, so new orders are heard about. */
async function tick() { if (!sheetOn()) return; a = await store.read(); await loadSheet(); if (Date.now() - s.at > SYNC_MS) await sync(); }
module.exports = { handle, tick };
