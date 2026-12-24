'use strict';
/** All the arithmetic, kept apart from the server so it can be tested. s = the sheet, a = what was typed in the app. */
const add = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const sum = (l, f) => l.reduce((t, x) => t + (f(x) || 0), 0);
const inR = (d, from, to) => d >= from && d <= to;
const typeKey = (l) => `${l.item}|${l.th}|${l.size}`;
const group = (item) => (/^ply/i.test(item) ? 'Plywood' : /^bb/i.test(item) ? 'Block board' : /^fd/i.test(item) ? 'Doors' : 'Other');
const ORDER = ['New', 'Making', 'Ready', 'Delivered', 'Closed']; // Closed: the rest is not needed any more
const year = (d) => (d ? +d.slice(0, 4) - (d.slice(5, 7) < '04' ? 1 : 0) : ''); // accounts and numbers start in April
const lineKey = (l) => [l.item, l.th, l.size, l.grade || '', l.face || '', l.brand || ''].join('|');
/** "15 Delight - Day" and "15 Delight Day" are one shift. */
const shiftName = (x) => { const m = /(\d+)\s*delight\s*-?\s*(day|night)/i.exec(x || ''); return m ? `${m[1]} Delight - ${m[2].toUpperCase()}` : x || ''; };
const TYPES = [
  { key: 'raw', name: 'Raw material', items: ['Face veneer', 'Core veneer', 'Wood resin', 'Maida / TSP', 'MR 201G / Melamine', 'Logs', 'Pine wood', 'Neem wood', 'Other'] },
  { key: 'store', name: 'Store', items: ['Machine parts', 'Screws and tools', 'Service and repair', 'Blades', 'Sanding belts', 'Oil and diesel', 'Electrical', 'Gloves and safety', 'Packing', 'Other'] },
];
const types = (a) => a.cats || TYPES;
/** Bills of the sheet, without the ones that were made in the app and then copied into the sheet. */
function sheetSales(s, a) { const mine = {}; for (const b of a.sales) mine[`D${b.dc}/${year(b.date)}`] = b.party; return s.sales.filter((b) => mine[b.key] !== b.party); }
/** Pressing, one row for each line. If the sheet already has that day, press and contractor, the sheet counts. */
function pressed(s, a) {
  const k = (x) => `${x.date}|${shiftName(x.shift)}|${(x.team || '').trim()}`, has = new Set(s.pressed.map(k));
  return [...s.pressed.map((p) => ({ ...p, shift: shiftName(p.shift), src: 'sheet' })), ...a.press.filter((r) => !has.has(k(r))).flatMap((r) => r.lines.map((l) => ({ date: r.date, team: r.team, shift: r.shift, th: l.th, item: l.item, grade: l.grade, size: l.size, n: l.kind === 'REFACE' ? 0 : l.n, reface: l.kind === 'REFACE' ? l.n : 0, src: 'app', id: r.id })))];
}

function orders(s, a) {
  const sent = {}, mine = new Set(a.orders.map((o) => `${o.no}/${year(o.date)}/${o.party}`));
  for (const b of a.sales) if (b.orderKey) for (const l of b.lines) { const t = (sent[b.orderKey] ||= {}), k = lineKey(l); t[k] = (t[k] || 0) + l.n; }
  return [...a.orders.map((o) => ({ ...o, source: 'app' })), ...s.orders.filter((o) => !mine.has(`${o.no}/${year(o.date)}/${o.party}`)).map((o) => ({ ...o, source: 'sheet' }))]
    .map((o) => {
      const st = a.status[o.key] || {}, t = { ...sent[o.key] }, lines = o.lines.map((l) => { const k = lineKey(l), done = Math.min(l.n, t[k] || 0); t[k] = (t[k] || 0) - done; return { ...l, done, left: l.n - done }; });
      const n = sum(lines, (l) => l.n), done = sum(lines, (l) => l.done), over = done >= n && done > 0, status = over || st.s === 'Closed' ? 'Delivered' : st.s || 'New';
      return { ...o, lines, n, done, left: status === 'Delivered' ? 0 : n - done, short: !over && st.s === 'Closed' ? n - done : 0, marked: !over && ['Delivered', 'Closed'].includes(st.s), whole: st.s === 'Delivered' && !over, status, statusDate: st.date || null, statusAt: st.at || 0 };
    })
    .sort((x, y) => (y.date || '').localeCompare(x.date || '') || Number(y.no) - Number(x.no));
}
/** Every sheet in or out of the godown. An order written in the app leaves when it is delivered; one from the sheet leaves through Sales Entry. */
function moves(s, a) {
  const m = [];
  for (const x of s.inward) m.push({ ...x, dir: 1, src: 'sheet' });
  for (const x of a.adds) m.push({ ...x, dir: 1, src: 'app' });
  for (const b of sheetSales(s, a)) for (const l of b.lines) m.push({ ...l, dir: -1, src: 'sheet', who: b.party });
  for (const b of a.sales) for (const l of b.lines) m.push({ ...l, date: b.date, at: b.at, dir: -1, src: 'app', who: b.party });
  for (const o of orders(s, a)) if (o.source === 'app' && o.whole) for (const l of o.lines) if (l.left) m.push({ ...l, n: l.left, date: o.statusDate, at: o.statusAt, dir: -1, src: 'app', who: o.party });
  return m;
}
function stock(s, a) {
  const start = s.inward.length ? s.inward.reduce((d, x) => (x.date < d ? x.date : d), '9999') : '', types = {};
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
  const app = orders(s, a).filter((o) => o.source === 'app' && o.whole).map((o) => ({ key: o.key, dc: '', order: o.no, inv: '', date: o.statusDate, at: o.statusAt, party: o.party, lines: o.lines.filter((l) => l.left).map((l) => ({ ...l, n: l.left })), gst: 0, total: 0, source: 'app' }));
  return [...sheetSales(s, a).map((b) => ({ ...b, source: 'sheet' })), ...a.sales.map((b) => ({ ...b, key: `B${b.id}`, source: 'app', own: true })), ...app].map((b) => {
    const t = !b.total && a.amounts[b.key];
    return { ...b, n: sum(b.lines, (l) => l.n), ...(t ? { total: t.total, gst: t.gst, inv: t.inv || b.inv, typed: true } : {}) };
  }).sort((x, y) => y.date.localeCompare(x.date) || Number(y.dc) - Number(x.dc));
}
function money(s, a, from, to) {
  const B = bills(s, a).filter((b) => inR(b.date, from, to)), P = a.payments.filter((p) => inR(p.date, from, to)), E = a.expenses.filter((e) => inR(e.date, from, to)), W = wages(a, from, to);
  const cats = {}; for (const e of E) { const k = `${e.type}|${e.cat}`; cats[k] = (cats[k] || 0) + e.amount; }
  const w = sum(Object.values(W), (x) => x), raw = sum(E.filter((e) => e.type === 'raw'), (e) => e.amount), store = sum(E.filter((e) => e.type === 'store'), (e) => e.amount);
  const got = sum(P, (p) => p.amount), other = sum(E, (e) => e.amount) - raw - store, out = raw + store + other + w, days = {};
  const D = (d) => (days[d] ||= { in: 0, out: 0, billed: 0 });
  for (const b of B) D(b.date).billed += b.total; for (const p of P) D(p.date).in += p.amount; for (const e of E) D(e.date).out += e.amount; for (const [d, x] of Object.entries(W)) if (x) D(d).out += x;
  return { from, to, billed: sum(B, (b) => b.total), gst: sum(B, (b) => b.gst), bills: B.length, noAmount: B.filter((b) => !b.total).length, sheets: sum(B, (b) => b.n), in: got, raw, store, other, wages: w, out, left: got - out, days,
    cats: Object.entries(cats).map(([k, n]) => ({ type: k.split('|')[0], cat: k.split('|')[1], n })).sort((x, y) => y.n - x.n) };
}
/** Who owes us. Old payments were never written down, so a party counts from the balance someone sets once. */
function parties(s, a) {
  const P = Object.create(null); const T = (p) => (P[p] ||= { party: p, billed: 0, paid: 0, noAmount: 0, bills: 0, last: '', base: a.balances[p] || null });
  for (const p of Object.keys(a.balances)) T(p);
  for (const b of bills(s, a)) { const t = T(b.party); t.bills++; if (b.date > t.last) t.last = b.date; if (t.base && (b.source === 'app' ? b.at <= t.base.at || b.date < t.base.date : b.date <= t.base.date)) continue; t.billed += b.total; if (!b.total) t.noAmount++; }
  for (const p of a.payments) { const t = T(p.party); if (t.base && (p.at <= t.base.at || p.date < t.base.date)) continue; t.paid += p.amount; }
  for (const j of a.journal) for (const [ac, n] of [[j.dr, j.amount], [j.cr, -j.amount]]) { const t = P[ac]; if (!t || (t.base && (j.at <= t.base.at || j.date < t.base.date))) continue; t.other = (t.other || 0) + n; }
  return Object.values(P).map((t) => ({ ...t, base: t.base ? { amount: t.base.amount, date: t.base.date } : null, owes: t.base ? t.base.amount + t.billed - t.paid + (t.other || 0) : null })).sort((x, y) => (y.owes ?? -1) - (x.owes ?? -1) || y.last.localeCompare(x.last));
}
module.exports = { year, lineKey, shiftName, types, sheetSales, pressed, add, sum, inR, typeKey, group, ORDER, orders, stock, godownDays, earned, wages, bills, money, parties };
