'use strict';
/**
 * The factory app: Production, Finance, Admin. Served at /app, API at /api/f/*.
 * Reads the factory's Google Sheet and keeps what people type here. Settings (never in Git):
 *   FACTORY_SHEET_ID     the Google Sheet to read
 *   FACTORY_OPEN_UNTIL   YYYY-MM-DD: until the end of that day people pick a role and enter without a PIN
 *   FACTORY_LINK_KEY     with it, only a device that opened /app?k=<key> may enter without a PIN
 *   FACTORY_SETUP_KEY    during the open days, only a device that opened /app?k=<key> may set PINs
 */
const crypto = require('crypto'), fs = require('fs');
const sheetLib = require('./sheet'), C = require('./calc'), { analytics } = require('./stats'), store = require('./store');
const { HttpError, today } = require('../util');
const Err = HttpError, SYNC_MS = 60e3; // look at the sheet once a minute while someone uses the app

let a = null; // everything typed in the app: a private copy while something changes, see store.js
let files = []; // photos to save with this change
let s = null, syncError = '', syncing = null;
const BLANK = { pressed: [], inward: [], orders: [], sales: [], lists: {}, at: 0 };
function save(role, what) { a.log.unshift({ at: Date.now(), role, what }); a.log.length = Math.min(a.log.length, 1500); }
const id = () => ++a.seq;

/** The sheet as last read. Cloud instances share the copy kept in the store. */
async function loadSheet() { if (!s || (store.cloud && Date.now() - s.at > SYNC_MS)) { const x = await store.readSheet(); if (x && (!s || x.at > s.at)) s = x; } return (s ||= BLANK); }
function sync() {
  return (syncing ||= (async () => {
    await null; // so `syncing` is set before anything can fail
    try { const x = sheetLib.parse(process.env.FACTORY_SHEET_FILE ? fs.readFileSync(process.env.FACTORY_SHEET_FILE) : await sheetLib.download(process.env.FACTORY_SHEET_ID)); const now = Date.now(), print = crypto.createHash('sha1').update(JSON.stringify(x)).digest('hex'), same = s && s.print === print; s = { ...x, print, at: now, changed: same ? s.changed : now }; await store.writeSheet(s, same); syncError = ''; }
    catch (e) { syncError = e.name === 'TimeoutError' || e instanceof TypeError ? 'No internet. Showing the last copy of the sheet.' : e.message; console.error('[sheet]', e.message); }
    finally { syncing = null; }
  })());
}

/* ---------- checks ---------- */
const str = (v, name, max = 80, need = true) => { v = String(v ?? '').trim().slice(0, max); if (need && !v) throw new Err(400, `${name} is missing`); return v; };
const pos = (v, name, max = 1e9, zero = false) => { v = Number(v); if (!Number.isFinite(v) || v < 0 || (!zero && v === 0) || v > max) throw new Err(400, `Check the ${name}`); return v; };
const whole = (v, name, zero) => { v = pos(v, name, 1e6, zero); if (!Number.isInteger(v)) throw new Err(400, `${name} must be a full number`); return v; };
const date = (v, future = false) => { v = String(v || today()); if (!/^\d{4}-\d\d-\d\d$/.test(v) || Number.isNaN(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v) throw new Err(400, 'Check the date'); if (!future && v > today()) throw new Err(400, 'That day has not come yet'); return v; };
const one = (v, l, name) => { if (!l.includes(v)) throw new Err(400, `Choose the ${name}`); return v; };
const lists = () => { const out = {}; for (const k of ['item', 'th', 'size', 'grade', 'face', 'brand', 'party', 'team']) out[k] = [...new Set([...(s.lists[k] || []), ...(a.lists[k] || [])])]; return out; };
const line = (l, need = true) => { const L = lists(); return { item: one(l.item, L.item, 'item'), th: one(l.th, L.th, 'thickness'), size: one(l.size, L.size, 'size'), grade: l.grade ? one(l.grade, L.grade, 'grade') : '', face: l.face ? one(l.face, L.face, 'face') : '', brand: l.brand ? one(l.brand, L.brand, 'brand') : '', ...(need ? { n: whole(l.n, 'number of sheets') } : {}) }; };
const say = (l) => `${l.n} × ${l.item} ${l.th} ${l.size}`;
/** Photos are saved together with the change they belong to. */
function keepPhoto(kind, data) {
  if (!data) return null;
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(data); if (!m) throw new Err(400, 'That photo could not be read');
  const buf = Buffer.from(m[1], 'base64'); if (buf.length > 7e5 || buf[0] !== 0xff || buf[1] !== 0xd8) throw new Err(400, 'That photo could not be read');
  const f = `${kind}-${crypto.randomBytes(9).toString('hex')}.jpg`; files.push([f, buf]); return f;
}
const CATS = {
  raw: ['Face veneer', 'Core veneer', 'Wood resin', 'Maida / TSP', 'MR 201G / Melamine', 'Logs', 'Pine wood', 'Neem wood', 'Other'],
  store: ['Machine parts', 'Screws and tools', 'Service and repair', 'Blades', 'Sanding belts', 'Oil and diesel', 'Electrical', 'Gloves and safety', 'Packing', 'Other'],
};
const IDS = ['Aadhaar', 'Voter ID', 'Driving licence', 'PAN', 'Passport'];
/** The full ID number never leaves the server except through /idno, which is for Admin only. */
const worker = ({ idNo, ...w }) => ({ ...w, idLast: idNo ? idNo.slice(-4) : '' });

/* ---------- what each page can ask for ---------- */
const P = ['production', 'admin'], F = ['finance', 'admin'], A = ['admin'], ALL = ['production', 'finance', 'admin'], R = {};
const get = (p, who, fn) => { R[`GET ${p}`] = { who, fn }; }, post = (p, who, fn) => { R[`POST ${p}`] = { who, fn }; };

get('/me', ALL, (q, role) => ({ role, today: today(), lists: lists(), machines: a.machines.filter((m) => !m.gone), cats: CATS, ids: IDS, sheet: { at: s.at, changed: s.changed || s.at, stale: Date.now() - s.at > SYNC_MS, error: syncError } }));

// Orders
get('/orders', P, () => C.orders(s, a));
post('/orders', P, (b, role) => {
  const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 40).map((l) => line(l)); if (!lines.length) throw new Err(400, 'Add at least one item');
  const party = one(b.party, lists().party, 'party'), n = id(), no = String(Math.max(0, ...s.orders.map((o) => Number(o.no) || 0), ...a.orders.map((o) => Number(o.no) || 0)) + 1);
  a.orders.push({ key: `A${n}`, no, date: today(), party, note: str(b.note, 'Note', 200, false), lines }); save(role, `Order ${no} for ${party}`); return { no };
});
post('/orders/status', P, (b, role) => {
  const o = C.orders(s, a).find((x) => x.key === b.key); if (!o) throw new Err(404, 'This order is not there any more');
  const was = a.status[o.key];
  if (b.undo) { if (was?.prev) a.status[o.key] = was.prev; else delete a.status[o.key]; save(role, `Order ${o.no}: undone`); return {}; }
  const st = one(b.status, C.ORDER, 'step'); if (st === o.status) return {}; // pressed twice
  a.status[o.key] = { s: st, date: today(), at: Date.now(), ...(was ? { prev: { s: was.s, date: was.date, at: was.at } } : {}) }; save(role, `Order ${o.no}: ${st}`); return {};
});
post('/orders/delete', P, (b, role) => {
  const o = a.orders.find((x) => x.key === b.key); if (!o) throw new Err(400, 'Orders from the sheet are removed in the sheet');
  if (a.status[o.key]?.s === 'Delivered') throw new Err(400, 'A delivered order cannot be removed');
  a.orders = a.orders.filter((x) => x !== o); delete a.status[o.key]; save(role, `Order ${o.no} removed`); return {};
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
  if (!w) { w = { id: id(), joined: today() }; a.workers.push(w); }
  Object.assign(w, v, photo ? { photo } : {}, no ? { idNo: no } : type !== w.idType && !no ? { idNo: '' } : {}); if (!type) w.idNo = '';
  save(role, `Worker saved: ${w.name}`); return { id: w.id };
});
post('/workers/remove', P, (b, role) => { const w = a.workers.find((x) => x.id === Number(b.id)); if (!w) throw new Err(404, 'Worker not found'); w.gone = b.undo ? undefined : today(); save(role, `Worker ${b.undo ? 'brought back' : 'removed'}: ${w.name}`); return {}; });
post('/idno', A, (q, role) => { if (!a.pins.admin) throw new Err(403, 'Set a PIN for Admin first, so nobody else can see ID numbers'); if (store.cloud && openDay()) throw new Err(403, 'ID numbers can be seen once the days without login are over'); const w = a.workers.find((x) => x.id === Number(q.id)); if (!w) throw new Err(404, 'Worker not found'); save(role, `Looked at the ID of ${w.name}`); return { type: w.idType, no: w.idNo || '' }; });
post('/marks', P, (b, role) => {
  let n = 0;
  for (const m of (Array.isArray(b.marks) ? b.marks : []).slice(0, 2000)) {
    const d = date(m.date), w = a.workers.find((x) => x.id === Number(m.id)); if (!w) throw new Err(404, 'Worker not found');
    const day = (a.att[d] ||= {}); n++;
    if (!m.s) { delete day[w.id]; continue; }
    const st = one(m.s, ['P', 'H', 'A'], 'mark'), h = w.pay === 'hour' ? (st === 'A' ? 0 : pos(m.h ?? (st === 'H' ? 4 : 8), 'hours', 24, true)) : undefined;
    day[w.id] = { s: st, ...(h !== undefined ? { h } : {}), pay: w.pay, rate: w.rate }; // keep the rate of that day
  }
  save(role, `Attendance: ${n} marked`); return {};
});

// Godown
get('/godown', P, () => {
  const o = C.orders(s, a), recent = [...a.adds].reverse().slice(0, 30);
  return { ...C.stock(s, a), days: C.godownDays(s, a, today()), ready: C.sum(o.filter((x) => x.status === 'Ready'), (x) => x.n), readyOrders: o.filter((x) => x.status === 'Ready').length, last: s.inward.reduce((d, x) => (x.date > d ? x.date : d), ''), recent };
});
post('/godown/add', P, (b, role) => { const l = line(b); const x = { id: id(), ...l, date: today(), at: Date.now() }; a.adds.push(x); save(role, `Godown + ${say(l)}`); return { id: x.id }; });
post('/godown/undo', P, (b, role) => { const x = a.adds.find((y) => y.id === Number(b.id)); if (!x) throw new Err(404, 'Already removed'); if (role !== 'admin' && x.date !== today()) throw new Err(403, 'Only Admin can remove an older entry'); a.adds = a.adds.filter((y) => y !== x); save(role, `Godown entry removed: ${say(x)}`); return {}; });
post('/godown/count', P, (b, role) => {
  const base = line(b, false), key = C.typeKey(base), L = lists();
  const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 60).map((l) => ({ grade: l.grade ? one(l.grade, L.grade, 'grade') : '', brand: l.brand ? one(l.brand, L.brand, 'brand') : '', n: whole(l.n, 'number of sheets', true) }));
  if (!lines.length) throw new Err(400, 'Write how many sheets you counted');
  a.counts[key] = { date: today(), at: Date.now(), lines }; save(role, `Counted ${key.replaceAll('|', ' ')}: ${C.sum(lines, (l) => l.n)}`); return {};
});

// Expenses
const range = (q) => { const from = date(q.from), to = date(q.to, true); if (from > to) throw new Err(400, 'The first day is after the last day'); return [from, to]; };
get('/expenses', ALL, (q) => { const [f, t] = range(q); return a.expenses.filter((e) => C.inR(e.date, f, t)).map((e) => ({ ...e, machineName: a.machines.find((m) => m.id === e.machine)?.name || '' })).sort((x, y) => y.date.localeCompare(x.date) || y.id - x.id); });
post('/expenses', P, (b, role) => {
  const type = one(b.type, ['raw', 'store'], 'type'), cat = one(b.cat, CATS[type], 'category'), m = b.machine ? a.machines.find((x) => x.id === Number(b.machine) && !x.gone) : null;
  if (b.machine && !m) throw new Err(400, 'Choose the machine');
  const e = { id: id(), date: date(b.date), type, cat, amount: pos(b.amount, 'amount', 1e8), note: str(b.note, 'Note', 160, false), machine: m ? m.id : null, photo: keepPhoto('b', b.photo), at: Date.now() };
  a.expenses.push(e); save(role, `Expense ₹${e.amount}: ${cat}${m ? `, ${m.name}` : ''}`); return { id: e.id };
});
post('/expenses/delete', P, (b, role) => { const e = a.expenses.find((x) => x.id === Number(b.id)); if (!e) throw new Err(404, 'Already removed'); if (role !== 'admin' && Date.now() - e.at > 864e5) throw new Err(403, 'Only Admin can remove an older expense'); a.expenses = a.expenses.filter((x) => x !== e); save(role, `Expense removed ₹${e.amount}: ${e.cat}`); return {}; });

// Finance
get('/money', F, (q) => { const [f, t] = range(q); return { one: C.money(s, a, f, t), two: q.from2 ? C.money(s, a, ...range({ from: q.from2, to: q.to2 })) : null }; });
get('/analytics', F, (q) => analytics(s, a, ...range(q), today()));
get('/bills', F, (q) => { const [f, t] = range(q); return { bills: C.bills(s, a).filter((b) => C.inR(b.date, f, t)), payments: a.payments.filter((p) => C.inR(p.date, f, t)).sort((x, y) => y.date.localeCompare(x.date) || y.id - x.id) }; });
post('/bills/amount', F, (b, role) => {
  const x = C.bills(s, a).find((y) => y.key === b.key); if (!x) throw new Err(404, 'Bill not found'); if (x.total && !x.typed) throw new Err(400, 'This amount comes from the sheet. Change it there.');
  if (b.total === '' || b.total == null) delete a.amounts[x.key];
  else { const total = pos(b.total, 'amount', 1e8), gst = pos(b.gst || 0, 'GST', 1e8, true); if (gst >= total) throw new Err(400, 'GST cannot be more than the bill'); a.amounts[x.key] = { total, gst, inv: str(b.inv, 'Invoice number', 20, false) }; }
  save(role, `Bill ${x.dc || x.order} amount: ₹${b.total || 0}`); return {};
});
post('/payments', F, (b, role) => { const p = { id: id(), date: date(b.date), party: one(b.party, lists().party, 'party'), amount: pos(b.amount, 'amount', 1e9), mode: one(b.mode || 'Bank', ['Bank', 'UPI', 'Cash', 'Cheque'], 'way it was paid'), note: str(b.note, 'Note', 160, false), at: Date.now() }; a.payments.push(p); save(role, `Payment ₹${p.amount} from ${p.party}`); return { id: p.id }; });
post('/payments/delete', F, (b, role) => { const p = a.payments.find((x) => x.id === Number(b.id)); if (!p) throw new Err(404, 'Already removed'); a.payments = a.payments.filter((x) => x !== p); save(role, `Payment removed ₹${p.amount} from ${p.party}`); return {}; });
get('/parties', F, () => C.parties(s, a));
post('/parties/balance', F, (b, role) => { const p = one(b.party, lists().party, 'party'); a.balances[p] = { amount: pos(b.amount, 'balance', 1e9, true), date: today(), at: Date.now() }; save(role, `Balance of ${p} set to ₹${b.amount}`); return {}; });

// Admin
get('/admin', A, () => {
  const t = today(), o = C.orders(s, a), k = C.stock(s, a), m = a.att[t] || {}, W = a.workers.filter((w) => !w.gone), pd = {}; for (const p of s.pressed) pd[p.date] = (pd[p.date] || 0) + p.n;
  const last = Object.keys(pd).sort().pop() || '', B = C.bills(s, a), pt = C.parties(s, a);
  return { today: t, pressed: { date: last, n: pd[last] || 0 }, week: Array.from({ length: 14 }, (_, i) => { const d = C.add(t, i - 13); return { date: d, n: pd[d] || 0 }; }), godown: C.godownDays(s, a, t, 1)[0], stock: k.total, uncounted: k.uncounted, types: k.list.length,
    orders: Object.fromEntries(C.ORDER.map((x) => [x, o.filter((y) => y.status === x).length])), workers: W.length, present: W.filter((w) => ['P', 'H'].includes(m[w.id]?.s)).length, marked: W.filter((w) => m[w.id]).length,
    money: C.money(s, a, `${t.slice(0, 7)}-01`, t), noAmount: B.filter((b) => !b.total).length, noBalance: pt.filter((p) => !p.base).length, parties: pt.length, pins: Object.fromEntries(ALL.map((r) => [r, !!a.pins[r]])), log: a.log.slice(0, 40) };
});
get('/machines', P, () => a.machines.filter((m) => !m.gone).map((m) => { const e = a.expenses.filter((x) => x.machine === m.id).sort((x, y) => y.date.localeCompare(x.date) || y.id - x.id); return { ...m, total: C.sum(e, (x) => x.amount), month: C.sum(e.filter((x) => x.date.startsWith(today().slice(0, 7))), (x) => x.amount), list: e.slice(0, 50) }; }));
post('/machines', A, (b, role) => { const v = { name: str(b.name, 'Machine name', 40), place: str(b.place, 'Location', 60) }; if (a.machines.some((m) => !m.gone && m.id !== Number(b.id) && m.name.toLowerCase() === v.name.toLowerCase())) throw new Err(400, 'There is already a machine with this name'); let m = a.machines.find((x) => x.id === Number(b.id)); if (!m) a.machines.push((m = { id: id() })); Object.assign(m, v); save(role, `Machine saved: ${m.name}`); return { id: m.id }; });
post('/machines/remove', A, (b, role) => { const m = a.machines.find((x) => x.id === Number(b.id)); if (!m) throw new Err(404, 'Machine not found'); m.gone = b.undo ? undefined : today(); save(role, `Machine ${b.undo ? 'brought back' : 'removed'}: ${m.name}`); return {}; });
post('/lists', A, (b, role) => { const k = one(b.list, ['item', 'th', 'size', 'grade', 'face', 'brand', 'party', 'team'], 'list'), v = str(b.value, 'Name', 60).replaceAll('|', ' '); if (b.remove) a.lists[k] = (a.lists[k] || []).filter((x) => x !== v); else { if (lists()[k].some((x) => x.toLowerCase() === v.toLowerCase())) throw new Err(400, 'It is already in the list'); (a.lists[k] ||= []).push(v); } save(role, `${v} ${b.remove ? 'removed from' : 'added to'} the ${k} list`); return {}; });
get('/lists/own', A, () => a.lists);
post('/pins', A, (b, role) => {
  const r = one(b.role, ALL, 'person'), pin = String(b.pin || ''); if (pin && !/^\d{6,8}$/.test(pin)) throw new Err(400, 'A PIN has 6 to 8 digits');
  if (store.cloud && openDay() && !hasKey(b.key)) throw new Err(403, 'While there is no login, PINs can only be set from the private setup link');
  if (store.cloud && !pin && !openDay()) throw new Err(400, 'Set a new PIN instead. Without one, nobody could enter');
  if (pin) { const salt = crypto.randomBytes(12).toString('hex'); a.pins[r] = { salt, hash: crypto.scryptSync(pin, salt, 32).toString('hex') }; } else delete a.pins[r];
  save(role, `PIN ${pin ? 'set' : 'removed'} for ${r}`); return {};
});

/* ---------- sign-in ---------- */
const COOKIE = '__session'; // the only cookie Firebase Hosting passes on
const same = (x, y) => { x = Buffer.from(String(x)); y = Buffer.from(String(y)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const sign = (x) => crypto.createHmac('sha256', a.secret).update(x).digest('hex');
/** Changing or removing a PIN signs that role out everywhere, and so does the end of the open days. */
const stamp = (role) => a.pins[role]?.salt.slice(0, 8) || 'open';
const local = (req) => !store.cloud && !process.env.VERCEL && /^(::1|::ffff:127\.0\.0\.1|127\.0\.0\.1)$/.test(req.socket?.remoteAddress || '') && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '');
const openDay = () => !!process.env.FACTORY_OPEN_UNTIL && today() <= process.env.FACTORY_OPEN_UNTIL;
const hasKey = (k) => !!k && [process.env.FACTORY_SETUP_KEY, process.env.FACTORY_LINK_KEY].some((x) => x && same(k, x));
const mayEnter = (req, key) => local(req) || (openDay() && (!process.env.FACTORY_LINK_KEY || same(key || '', process.env.FACTORY_LINK_KEY)));
function whoami(req) {
  const m = new RegExp(`(?:^|; *)${COOKIE}=([a-z]+)\\.(\\w+)\\.(\\d+)\\.([a-f0-9]{64})`).exec(req.headers.cookie || ''); if (!m) return null;
  const [, role, st, exp, sig] = m;
  if (!same(sig, sign(`${role}.${st}.${exp}`)) || Number(exp) < Date.now() || !ALL.includes(role) || st !== stamp(role)) return null;
  if (st === 'open' && !local(req) && !openDay()) return null;
  return role;
}
function login(req, b) {
  const role = one(b.role, ALL, 'role'), p = a.pins[role];
  if (p) {
    const t = (a.tries[role] ||= { n: 0, until: 0 });
    if (Date.now() < t.until && !hasKey(b.key)) return { wrong: 'Too many wrong tries. Wait one minute.' };
    if (!b.pin) return { wrong: 'Enter your PIN' };
    if (!same(crypto.scryptSync(String(b.pin), p.salt, 32).toString('hex'), p.hash)) { if (++t.n >= 5) { t.n = 0; t.until = Date.now() + 60e3; } return { wrong: 'Wrong PIN' }; }
    t.n = 0;
  } else if (!mayEnter(req, b.key)) throw new Err(401, 'Please open the link you were given');
  const exp = Date.now() + 30 * 864e5, x = `${role}.${stamp(role)}.${exp}`;
  return { token: `${x}.${sign(x)}` };
}
function body(req) {
  if (req.body !== undefined) return Promise.resolve(req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body) ? req.body : {}); // Cloud Functions has read it already
  return new Promise((ok, no) => { let n = 0; const l = []; req.on('data', (c) => { if ((n += c.length) > 2e6) { no(new Err(413, 'That photo is too big')); req.destroy(); } else l.push(c); }); req.on('end', () => { try { ok(JSON.parse(Buffer.concat(l).toString() || '{}') || {}); } catch { no(new Err(400, 'Could not read that')); } }); req.on('error', no); });
}
/** Run fn on a private copy, and keep it only if it could be saved. fn may run again if someone else saved first. */
const change = (fn) => store.change((draft) => { const was = a; a = draft; files = []; try { return { out: fn(), files }; } finally { a = was || draft; } });

async function handle(req, res, pathname, query) {
  const secure = store.cloud || process.env.VERCEL ? '; Secure' : '';
  const send = (code, x, h = {}) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...h }); res.end(JSON.stringify(x)); };
  try {
    const p = pathname.slice('/api/f'.length), isPost = req.method === 'POST';
    if (isPost && !/^application\/json/.test(req.headers['content-type'] || '')) throw new Err(415, 'Not allowed');
    const b = isPost ? await body(req) : null;
    const [now] = await Promise.all([store.read(), loadSheet()]); a = now;
    if (p === '/roles' && isPost) return send(200, { pins: Object.fromEntries(ALL.map((r) => [r, !!a.pins[r]])), open: mayEnter(req, b.key) });
    if (p === '/login' && isPost) { const r = a.pins[b.role] ? await change(() => login(req, b)) : login(req, b); if (r.wrong) throw new Err(401, r.wrong); return send(200, {}, { 'Set-Cookie': `${COOKIE}=${r.token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${secure}` }); }
    if (p === '/logout' && isPost) return send(200, {}, { 'Set-Cookie': `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}` });
    const role = whoami(req); if (!role) throw new Err(401, 'Please sign in');
    if (p === '/sync' && isPost) { if (Date.now() - s.at > (b.now ? 10e3 : SYNC_MS)) await sync(); return send(200, { at: s.at, changed: s.changed || s.at, error: syncError }); }
    if (p.startsWith('/file/')) {
      const f = p.slice(6); if (!/^[wb]-[a-f0-9]{18}\.jpg$/.test(f)) throw new Err(404, 'Not found'); if (f[0] === 'w' && role === 'finance') throw new Err(403, 'Not allowed');
      const buf = await store.readFile(f); if (!buf) throw new Err(404, 'Not found');
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' }); return res.end(buf);
    }
    const r = R[`${req.method} ${p}`]; if (!r) throw new Err(404, 'Not found'); if (!r.who.includes(role)) throw new Err(403, 'This page is not for your role');
    if (!isPost) { a = now; return send(200, r.fn(query, role)); }
    let cookie = {};
    const out = await change(() => {
      const old = b.rid && a.done.find((d) => d.rid === b.rid); if (old) return old.out; // the same save, sent again because its reply was lost
      const x = r.fn(b, role); if (b.rid) { a.done.unshift({ rid: String(b.rid).slice(0, 40), out: x }); a.done.length = Math.min(a.done.length, 200); }
      if (p === '/pins' && b.role === role) { const e = Date.now() + 30 * 864e5, y = `${role}.${stamp(role)}.${e}`; cookie = { 'Set-Cookie': `${COOKIE}=${y}.${sign(y)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${secure}` }; } return x; });
    send(200, out, cookie);
  } catch (e) { if (!(e instanceof HttpError)) console.error('[factory]', e); if (!res.headersSent) send(e.status || 500, { error: e instanceof HttpError ? e.message : 'Something went wrong. Please try again.' }); else res.end(); }
}
module.exports = { handle };
