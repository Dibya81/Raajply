'use strict';
/** Stock review and suggested orders, messages and automation, tag scanning, distributor report, data export. */
const store = require('../db');
const audit = require('../services/audit');
const stock = require('../services/stock');
const auto = require('../services/automation');
const { HttpError, today, round0, round2, sum, addDays, daysBetween, monthKey } = require('../util');
const { can } = require('../permissions');
const { str, maps, userName } = require('./helpers');
const plant = require('./plant');

const LEAD_DAYS = 7;    // how long a supplier usually takes
const COVER_DAYS = 30;  // how long an order should last
/** Round up to a quantity people actually order. */
function tidy(n) {
  if (n <= 0) return 0;
  const step = n < 20 ? 1 : n < 100 ? 5 : n < 500 ? 25 : n < 2000 ? 100 : 500;
  return Math.ceil(n / step) * step;
}

function review() {
  const db = store.get();
  const t = today();
  const d30 = addDays(t, -30), d60 = addDays(t, -60), d90 = addDays(t, -90);
  // Recent use counts more, so suggestions move when supplies are used faster or slower
  const plan = (qty, last30, prev30, low, cover = COVER_DAYS) => {
    const perDay = prev30 ? (last30 * 0.7 + prev30 * 0.3) / 30 : last30 / 30;
    const daysLeft = perDay > 0 ? Math.floor(qty / perDay) : null;
    const urgent = low || (daysLeft !== null && daysLeft <= LEAD_DAYS);
    const soon = daysLeft !== null && daysLeft <= LEAD_DAYS * 2;
    return { perDay: round2(perDay), daysLeft, trend: prev30 ? round0(((last30 - prev30) / prev30) * 100) : null, verdict: urgent ? 'Reorder now' : soon ? 'Buy this week' : 'Enough for now', suggest: urgent || soon ? tidy((LEAD_DAYS + cover) * perDay - qty) : 0 };
  };
  const supplies = plant.storeSummary().map((i) => {
    const out = db.storeTxns.filter((x) => x.itemId === i.id && x.type === 'OUT' && x.date > d60);
    const p = plan(i.qty, sum(out.filter((x) => x.date > d30), (x) => x.qty), sum(out.filter((x) => x.date <= d30), (x) => x.qty), i.status !== 'OK');
    if (p.verdict !== 'Enough for now') p.suggest = Math.max(p.suggest, tidy(i.reorder * 1.5 - i.qty));
    return { kind: 'supply', id: i.id, name: i.name.split(' (')[0], group: i.category, qty: i.qty, unit: i.unit, ...p, cost: round0(p.suggest * i.rate), supplier: i.lastPurchase && i.lastPurchase.party !== 'Opening stock' ? i.lastPurchase.party : '' };
  });
  const logs = stock.logSummary().map((s) => {
    const ws = db.workOrders.filter((w) => w.species === s.id && w.date > d60);
    const p = plan(s.cft, sum(ws.filter((w) => w.date > d30), (w) => w.inputCft), sum(ws.filter((w) => w.date <= d30), (w) => w.inputCft), false, 21);
    return { kind: 'log', id: s.id, name: `${s.name} logs`, group: 'Logs', qty: s.cft, unit: 'CFT', ...p, cost: round0(p.suggest * s.logRate), supplier: '' };
  });
  const sold = {};
  for (const x of db.stockLedger) if (x.type === 'DISPATCH' && x.itemType === 'product' && x.date > d90) { const s = (sold[x.itemId] ||= { d30: 0, d90: 0 }); s.d90 -= x.qty; if (x.date > d30) s.d30 -= x.qty; }
  const sheets = stock.productSummary().filter((p) => p.unit === 'Sheet').map((p) => {
    const s = sold[p.id] || { d30: 0, d90: 0 };
    const perDay = s.d90 / 90;
    const verdict = p.total > 0 && !s.d90 ? 'No sales in 90 days' : p.reorder && p.status !== 'OK' ? 'Make more' : 'Enough for now';
    const suggest = verdict === 'Make more' ? tidy(Math.max(p.reorder * 1.5, perDay * COVER_DAYS) - p.available) : 0;
    return { kind: 'sheet', id: p.id, name: p.name, size: p.size, group: p.category, qty: p.total, unit: 'sheets', sqft: round0(p.total * p.sqftPerSheet), sold30: s.d30, sold90: s.d90, perDay: round2(perDay), daysLeft: perDay ? Math.floor(Math.max(0, p.available) / perDay) : null, verdict, suggest, value: p.value };
  });
  return { date: t, leadDays: LEAD_DAYS, coverDays: COVER_DAYS, supplies, logs, sheets,
    summary: { reorder: [...supplies, ...logs].filter((x) => x.verdict === 'Reorder now').length, soon: [...supplies, ...logs].filter((x) => x.verdict === 'Buy this week').length, make: sheets.filter((x) => x.verdict === 'Make more').length, dead: sheets.filter((x) => x.verdict === 'No sales in 90 days').length, cost: round0(sum([...supplies, ...logs], (x) => x.cost)), deadValue: round0(sum(sheets.filter((x) => x.verdict === 'No sales in 90 days'), (x) => x.value)) } };
}

/** What a tag says it is: a log, a stack of plywood, a truck load or a production batch. */
function lookup(raw) {
  const db = store.get();
  const code = str(raw, 'Tag number', { max: 60 }).toUpperCase();
  const { SP, S, D } = maps();
  const digits = /^\d{1,6}$/.test(code) ? code.padStart(6, '0') : null; // the last digits of a log tag are enough
  const log = db.logs.find((l) => l.id === code) || (digits && [...db.logs].reverse().find((l) => l.id.endsWith(`-${digits}`)));
  if (log) {
    const g = db.gateEntries.find((x) => x.id === log.gateEntryId);
    return { type: 'log', perm: 'yard.view', code: log.id, title: `${SP[log.species]?.name} log`, status: log.status, species: log.species, girth: log.girth, length: log.length, cft: log.cft, place: log.bay || '', supplier: S[g?.supplierId]?.name, receivedOn: log.receivedOn, ageDays: daysBetween(log.receivedOn, today()), batch: log.workOrderId };
  }
  const p = db.products.find((x) => x.sku === code || x.id === code);
  if (p) {
    const s = stock.productSummary().find((x) => x.id === p.id);
    return { type: 'stack', perm: 'inventory.view', code: p.sku, id: p.id, title: p.name, size: p.size, status: s.status, qty: s.total, free: s.available, unit: p.unit, sqft: round0(s.total * (p.sqftPerSheet || 0)), place: p.rack || '' };
  }
  const x = db.dispatches.find((y) => y.id === code);
  if (x) return { type: 'truck', perm: 'dispatch.view', code: x.id, title: D[x.distributorId]?.name, city: D[x.distributorId]?.city, status: x.status, vehicle: x.vehicle, driver: x.driver, date: x.date, invoice: x.invoiceId };
  const w = db.workOrders.find((y) => y.id === code);
  if (w) return { type: 'batch', perm: 'production.view', code: w.id, title: `${SP[w.species]?.name} batch`, status: w.status, date: w.date, logs: w.logIds.length, cft: w.inputCft, sheets: w.sheets, recovery: w.yield };
  throw new HttpError(404, `No log, stack or truck has the tag ${code}`);
}

module.exports = function register(r) {
  r.get('/api/review', ['stores.view', 'inventory.view'], review);

  // ---------- Messages and automation ----------
  r.get('/api/messages', 'dashboard', ({ user }) => {
    const db = store.get();
    const month = today().slice(0, 7);
    const all = db.messages || [];
    const n = (c) => all.filter((m) => m.channel === c && m.date.startsWith(month)).length;
    const { alerted, ...on } = auto.settings();
    return { demo: !!db.company.demo, canEdit: can(user, 'admin.users'), settings: on, month: { whatsapp: n('WhatsApp'), sms: n('SMS'), limit: 1000 }, low: auto.lowItems().length, messages: all.slice(-500).reverse() };
  });
  r.put('/api/messages/settings', 'admin.users', ({ body, user }) => {
    const c = store.get().company;
    const s = auto.settings();
    for (const k of ['whatsapp', 'sms', 'tally']) if (typeof body[k] === 'boolean') {
      if (body[k] && !c.demo) throw new HttpError(409, k === 'tally' ? 'Tally is not connected yet' : 'No message provider is connected yet');
      s[k] = body[k];
    }
    c.automation = s;
    audit.log(user, 'update', 'Settings', 'automation', `WhatsApp alerts ${s.whatsapp ? 'on' : 'off'}, SMS ${s.sms ? 'on' : 'off'}, Tally sync ${s.tally ? 'on' : 'off'}`);
    auto.after(user);
    store.save();
    const { alerted, ...on } = auto.settings();
    return on;
  });

  // ---------- Tags ----------
  r.get('/api/scan', ['yard.view', 'inventory.view', 'dispatch.view'], ({ query, user }) => {
    const { perm, ...x } = lookup(query.code);
    if (!can(user, perm)) throw new HttpError(403, 'Your role cannot open this tag');
    return x;
  });
  r.post('/api/scan/move', ['yard.edit', 'inventory.edit'], ({ body, user }) => {
    const db = store.get();
    const x = lookup(body.code);
    const place = str(body.place, 'New place', { max: 30 });
    if (x.type === 'log') {
      if (!can(user, 'yard.edit')) throw new HttpError(403, 'Your role cannot move logs');
      if (x.status !== 'In yard') throw new HttpError(409, `${x.code} has already been peeled`);
      db.logs.find((l) => l.id === x.code).bay = place;
    } else if (x.type === 'stack') {
      if (!can(user, 'inventory.edit')) throw new HttpError(403, 'Your role cannot move stacks');
      db.products.find((p) => p.id === x.id).rack = place;
    } else throw new HttpError(400, 'Only logs and stacks can be moved');
    audit.log(user, 'update', x.type === 'log' ? 'Log' : 'Stack', x.code, `${x.title} ${x.code} moved ${x.place ? `from ${x.place} ` : ''}to ${place}`);
    store.save();
    return { ...x, perm: undefined, place };
  });

  // ---------- What each distributor took, month by month; loads by truck ----------
  r.get('/api/reports/distributors', ['sales.view', 'finance.view'], ({ query, user }) => {
    const db = store.get();
    const t = today();
    const money = can(user, 'finance.view');
    const months = [];
    const [y, m] = t.split('-').map(Number);
    const count = Math.min(12, Math.max(1, Number(query.months) || 6));
    for (let i = count - 1; i >= 0; i--) { const d = new Date(y, m - 1 - i, 1); months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); }
    const from = `${months[0]}-01`;
    const { P } = maps();
    const add = (o, l) => { o.sheets += l.unit === 'Sheet' ? l.qty : 0; o.sqft += l.sqft || 0; o.amount += l.taxable; };
    const zero = () => ({ sheets: 0, sqft: 0, amount: 0 });
    const clean = (o) => ({ sheets: o.sheets, sqft: round0(o.sqft), ...(money ? { amount: round0(o.amount) } : {}) });
    const inv = db.invoices.filter((i) => i.date >= from);
    const rows = db.distributors.map((d) => {
      const mine = inv.filter((i) => i.distributorId === d.id);
      const by = Object.fromEntries(months.map((k) => [k, zero()]));
      const total = zero(), prod = {};
      for (const i of mine) for (const l of i.lines) { add(by[monthKey(i.date)], l); add(total, l); add((prod[l.productId] ||= zero()), l); }
      return { id: d.id, name: d.name, city: d.city, loads: mine.length, months: months.map((k) => clean(by[k])), total: clean(total), products: Object.entries(prod).map(([id, v]) => ({ id, name: P[id]?.name, ...clean(v) })).sort((a, b) => b.sqft - a.sqft) };
    }).sort((a, b) => b.total.sqft - a.total.sqft);
    const byInv = Object.fromEntries(inv.map((i) => [i.id, i]));
    const trucks = {};
    for (const x of db.dispatches) { const i = byInv[x.invoiceId]; if (!i) continue; const k = (trucks[x.vehicle] ||= { vehicle: x.vehicle, driver: x.driver, loads: 0, to: new Set(), last: '', ...zero() }); k.loads += 1; k.to.add(x.distributorId); k.last = x.date; i.lines.forEach((l) => add(k, l)); }
    return { months, money, rows, trucks: Object.values(trucks).map((k) => ({ vehicle: k.vehicle, driver: k.driver, loads: k.loads, distributors: k.to.size, last: k.last, ...clean(k) })).sort((a, b) => b.loads - a.loads) };
  });

  // ---------- Your data: everything, any time ----------
  r.get('/api/admin/export', 'admin.users', ({ user }) => {
    const db = store.get();
    const { U } = maps();
    return { exportedAt: new Date().toISOString(), exportedBy: userName(U, user.id), ...db, users: db.users.map(({ passwordHash, uid, sessionsFrom, ...u }) => u) };
  });
};
