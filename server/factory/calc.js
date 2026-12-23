'use strict';
/** All the arithmetic, kept apart from the server so it can be tested. s = the sheet, a = what was typed in the app. */
const add = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const sum = (l, f) => l.reduce((t, x) => t + (f(x) || 0), 0);
const inR = (d, from, to) => d >= from && d <= to;
const typeKey = (l) => `${l.item}|${l.th}|${l.size}`;
const group = (item) => (/^ply/i.test(item) ? 'Plywood' : /^bb/i.test(item) ? 'Block board' : /^fd/i.test(item) ? 'Doors' : 'Other');
const ORDER = ['New', 'Making', 'Ready', 'Delivered'];

function orders(s, a) {
  const st = (o) => a.status[o.key] || {};
  return [...a.orders.map((o) => ({ ...o, source: 'app' })), ...s.orders.map((o) => ({ ...o, source: 'sheet' }))]
    .map((o) => ({ ...o, status: st(o).s || 'New', statusDate: st(o).date || null, statusAt: st(o).at || 0, n: sum(o.lines, (l) => l.n) }))
    .sort((x, y) => (y.date || '').localeCompare(x.date || '') || Number(y.no) - Number(x.no));
}
/** Every sheet in or out of the godown. An order written in the app leaves when it is delivered; one from the sheet leaves through Sales Entry. */
function moves(s, a) {
  const m = [];
  for (const x of s.inward) m.push({ ...x, dir: 1, src: 'sheet' });
  for (const x of a.adds) m.push({ ...x, dir: 1, src: 'app' });
  for (const b of s.sales) for (const l of b.lines) m.push({ ...l, dir: -1, src: 'sheet', who: b.party });
  for (const o of orders(s, a)) if (o.source === 'app' && o.status === 'Delivered') for (const l of o.lines) m.push({ ...l, date: o.statusDate, at: o.statusAt, dir: -1, src: 'app', who: o.party });
  return m;
}
function stock(s, a) {
  const start = s.inward.reduce((d, x) => (x.date < d ? x.date : d), '9999'), types = {};
  const T = (k) => (types[k] ||= { key: k, item: k.split('|')[0], th: k.split('|')[1], size: k.split('|')[2], in: 0, out: 0, base: 0, count: a.counts[k] || null, v: {}, loose: 0 });
  const V = (t, l) => { const k = `${l.grade || ''}|${l.brand || ''}`; return { k, has: !!(l.grade || l.brand) }; };
  for (const k of Object.keys(a.counts)) { const t = T(k); for (const l of t.count.lines) { t.base += l.n; const v = V(t, l); if (v.has) t.v[v.k] = (t.v[v.k] || 0) + l.n; else t.loose += l.n; } }
  for (const x of moves(s, a)) {
    if (x.date < start) continue;
    const t = T(typeKey(x)), c = t.count;
    if (c && (x.src === 'app' ? x.at <= c.at : x.date <= c.date)) continue; // already inside the count
    if (x.dir > 0) t.in += x.n; else t.out += x.n;
    const v = V(t, x); if (v.has) t.v[v.k] = (t.v[v.k] || 0) + x.dir * x.n; else t.loose += x.dir * x.n;
  }
  const list = Object.values(types).map((t) => {
    const net = t.base + t.in - t.out;
    // Boards that came in without a grade or brand cover the ones that went out with one
    let loose = t.loose; const kinds = [];
    for (const [k, n] of Object.entries(t.v)) { if (n > 0) kinds.push({ grade: k.split('|')[0], brand: k.split('|')[1], n }); else loose += n; }
    return { key: t.key, item: t.item, th: t.th, size: t.size, group: group(t.item), in: t.in, out: t.out, n: net, counted: t.count ? t.count.date : null, kinds: kinds.sort((x, y) => y.n - x.n), loose };
  }).sort((x, y) => y.n - x.n);
  return { start, list, total: sum(list, (t) => (t.counted ? t.n : Math.max(0, t.n))), uncounted: list.filter((t) => !t.counted).length };
}
function godownDays(s, a, today, days = 14) {
  const from = add(today, 1 - days), out = Array.from({ length: days }, (_, i) => ({ date: add(from, i), in: 0, out: 0 })), by = Object.fromEntries(out.map((d) => [d.date, d]));
  for (const m of moves(s, a)) if (by[m.date]) by[m.date][m.dir > 0 ? 'in' : 'out'] += m.n;
  return out;
}

/** What one mark is worth. Weekly pay is for 6 days, monthly pay for 26. */
function earned(w, mark) {
  if (!mark || mark.s === 'A') return 0;
  const rate = mark.rate ?? w.rate, pay = mark.pay ?? w.pay;
  if (pay === 'hour') return rate * (mark.h || 0);
  return (pay === 'week' ? rate / 6 : pay === 'month' ? rate / 26 : rate) * (mark.s === 'H' ? 0.5 : 1);
}
function wages(a, from, to) {
  const W = Object.fromEntries(a.workers.map((w) => [w.id, w])), days = {};
  for (const [d, marks] of Object.entries(a.att)) if (inR(d, from, to)) days[d] = sum(Object.entries(marks), ([id, m]) => (W[id] ? earned(W[id], m) : 0));
  return days;
}
/** Bills from the sheet, plus orders delivered in the app. A typed amount fills in one the sheet does not have. */
function bills(s, a) {
  const app = orders(s, a).filter((o) => o.source === 'app' && o.status === 'Delivered').map((o) => ({ key: o.key, dc: '', order: o.no, inv: '', date: o.statusDate, at: o.statusAt, party: o.party, lines: o.lines, gst: 0, total: 0, source: 'app' }));
  return [...s.sales.map((b) => ({ ...b, source: 'sheet' })), ...app].map((b) => {
    const t = !b.total && a.amounts[b.key];
    return { ...b, n: sum(b.lines, (l) => l.n), ...(t ? { total: t.total, gst: t.gst, inv: t.inv || b.inv, typed: true } : {}) };
  }).sort((x, y) => y.date.localeCompare(x.date) || Number(y.dc) - Number(x.dc));
}
function money(s, a, from, to) {
  const B = bills(s, a).filter((b) => inR(b.date, from, to)), P = a.payments.filter((p) => inR(p.date, from, to)), E = a.expenses.filter((e) => inR(e.date, from, to)), W = wages(a, from, to);
  const cats = {}; for (const e of E) { const k = `${e.type}|${e.cat}`; cats[k] = (cats[k] || 0) + e.amount; }
  const w = sum(Object.values(W), (x) => x), raw = sum(E.filter((e) => e.type === 'raw'), (e) => e.amount), store = sum(E.filter((e) => e.type === 'store'), (e) => e.amount);
  const got = sum(P, (p) => p.amount), out = raw + store + w, days = {};
  const D = (d) => (days[d] ||= { in: 0, out: 0, billed: 0 });
  for (const b of B) D(b.date).billed += b.total; for (const p of P) D(p.date).in += p.amount; for (const e of E) D(e.date).out += e.amount; for (const [d, x] of Object.entries(W)) if (x) D(d).out += x;
  return { from, to, billed: sum(B, (b) => b.total), gst: sum(B, (b) => b.gst), bills: B.length, noAmount: B.filter((b) => !b.total).length, sheets: sum(B, (b) => b.n), in: got, raw, store, wages: w, out, left: got - out, days,
    cats: Object.entries(cats).map(([k, n]) => ({ type: k.split('|')[0], cat: k.split('|')[1], n })).sort((x, y) => y.n - x.n) };
}
/** Who owes us. Old payments were never written down, so a party counts from the balance someone sets once. */
function parties(s, a) {
  const P = {}; const T = (p) => (P[p] ||= { party: p, billed: 0, paid: 0, noAmount: 0, bills: 0, last: '', base: a.balances[p] || null });
  for (const p of Object.keys(a.balances)) T(p);
  for (const b of bills(s, a)) { const t = T(b.party); t.bills++; if (b.date > t.last) t.last = b.date; if (t.base && (b.source === 'app' ? b.at <= t.base.at : b.date <= t.base.date)) continue; t.billed += b.total; if (!b.total) t.noAmount++; }
  for (const p of a.payments) { const t = T(p.party); if (t.base && (p.at <= t.base.at || p.date < t.base.date)) continue; t.paid += p.amount; }
  return Object.values(P).map((t) => ({ ...t, base: t.base ? { amount: t.base.amount, date: t.base.date } : null, owes: t.base ? t.base.amount + t.billed - t.paid : null })).sort((x, y) => (y.owes ?? -1) - (x.owes ?? -1) || y.last.localeCompare(x.last));
}
module.exports = { add, sum, inR, typeKey, group, ORDER, orders, stock, godownDays, earned, wages, bills, money, parties };
