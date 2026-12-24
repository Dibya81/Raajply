'use strict';
/** Analytics: every column of the sheet, by month and by category. Totals always agree with calc.js. */
const C = require('./calc');
const { sum, inR, add } = C;
const month = (d) => d.slice(0, 7);
const months = (from, to) => { const out = []; let [y, m] = from.split('-').map(Number); for (let k = month(from); k <= month(to); k = `${y}-${String(m).padStart(2, '0')}`) { out.push(k); if (++m > 12) { m = 1; y++; } } return out; };
/** Square feet of one sheet. Doors are written in metres, everything else is already in feet. */
const area = (size) => { const [l, w] = String(size).split('×').map(Number); return l > 0 && w > 0 ? l * w * (l < 3 ? 10.7639 : 1) : 0; };
const shift = (x) => (x || '').replace(/\s*-\s*day$/i, ', day').replace(/\s*-\s*night$/i, ', night');

/** Sales line by line. v = value before GST: a bill's value shared over its lines, so lines always add up to the bill. */
function saleLines(B) {
  const out = [];
  for (const b of B) {
    const net = b.total ? b.total - b.gst : 0, own = b.lines.every((l) => l.amt > 0), w = b.lines.map((l) => (own ? l.amt : l.n * area(l.size))), W = sum(w, (x) => x);
    b.lines.forEach((l, i) => out.push({ ...l, date: b.date, party: b.party, vehicle: b.vehicle || '', ft: l.n * area(l.size), v: W ? (net * w[i]) / W : net / b.lines.length, priced: !!b.total }));
  }
  return out;
}
/** [{ k, n, ft, v }] for one category, biggest first. */
function by(list, f) {
  const o = {}; for (const l of list) { const k = f(l) || 'Not written', x = (o[k] ||= { k, n: 0, ft: 0, v: 0 }); x.n += l.n; x.ft += l.ft || 0; x.v += l.v || 0; }
  return Object.values(o).map((x) => ({ k: x.k, n: x.n, ft: Math.round(x.ft), v: Math.round(x.v) })).sort((x, y) => y.n - x.n);
}

function analytics(s, a, from, to, today) {
  const all = C.bills(s, a), B = all.filter((b) => inR(b.date, from, to)), allLines = saleLines(all), L = allLines.filter((l) => inR(l.date, from, to));
  const P = C.pressed(s, a).filter((p) => inR(p.date, from, to)).map((p) => ({ ...p, ft: p.n * area(p.size) })), money = C.money(s, a, from, to);
  const start = s.inward.reduce((d, x) => (x.date < d ? x.date : d), '9999'), inward = [...s.inward, ...a.adds].filter((x) => inR(x.date, from, to));

  const top = by(allLines, (l) => l.item).slice(0, 4).map((x) => x.k), ms = Object.fromEntries(months(from, to).map((k) => [k, { k, pressed: 0, reface: 0, inward: k < month(start) ? null : 0, sold: 0, taxable: 0, gst: 0, billed: 0, bills: 0, noAmount: 0, items: {} }]));
  for (const p of P) { ms[month(p.date)].pressed += p.n; ms[month(p.date)].reface += p.reface || 0; }
  for (const x of inward) ms[month(x.date)].inward += x.n;
  for (const l of L) { const m = ms[month(l.date)], k = top.includes(l.item) ? l.item : 'Other'; m.sold += l.n; m.items[k] = (m.items[k] || 0) + l.n; }
  for (const b of B) { const m = ms[month(b.date)]; m.bills++; m.billed += b.total; m.gst += b.gst; m.taxable += b.total ? b.total - b.gst : 0; if (!b.total) m.noAmount++; }

  // What the bills without an amount may be worth, at the average rate of the bills that have one
  const rate = {}; const R = (k, l) => { const x = (rate[k] ||= { v: 0, ft: 0 }); x.v += l.v; x.ft += l.ft; };
  for (const l of allLines) if (l.priced && l.ft) for (const k of [`${l.item}|${l.th}`, l.item, '']) R(k, l);
  const per = (l) => { const x = rate[`${l.item}|${l.th}`] || rate[l.item] || rate['']; return x?.ft ? x.v / x.ft : 0; };
  const priced = L.filter((l) => l.priced), pv = sum(priced, (l) => l.v), pft = sum(priced, (l) => l.ft), pn = sum(priced, (l) => l.n), guess = Math.round(sum(L.filter((l) => !l.priced), (l) => l.ft * per(l)));
  const rates = {}; for (const l of priced) { const k = `${l.item} ${l.th}`, x = (rates[k] ||= { k, v: 0, ft: 0, n: 0 }); x.v += l.v; x.ft += l.ft; x.n += l.n; }

  const PT = {}; for (const b of B) { const p = (PT[b.party || 'Not written'] ||= { party: b.party || 'Not written', bills: 0, n: 0, v: 0, last: '' }); p.bills++; p.n += b.n; p.v += b.total ? b.total - b.gst : 0; if (b.date > p.last) p.last = b.date; }
  const soldAll = sum(B, (b) => b.n); let run = 0;
  // A = the parties that together make the first 80% of sales, B = the next 15%, C = the rest
  const parties = Object.values(PT).sort((x, y) => y.n - x.n).map((p) => { const cls = run < 0.8 * soldAll ? 'A' : run < 0.95 * soldAll ? 'B' : 'C'; run += p.n; return { ...p, share: soldAll ? p.n / soldAll : 0, cum: soldAll ? run / soldAll : 0, cls, days: Math.round((Date.parse(today) - Date.parse(p.last)) / 864e5) }; });

  // Stock against the last 90 days of sales
  const from90 = add(today, -89), sold90 = {}; for (const l of allLines) if (inR(l.date, from90, today)) { const k = C.typeKey(l); sold90[k] = (sold90[k] || 0) + l.n; }
  const st = C.stock(s, a), stock = { total: st.total, uncounted: st.uncounted, types: st.list.length, sold90: sum(Object.values(sold90), (x) => x), group: {}, list: st.list.filter((t) => t.n > 0 || sold90[t.key]).map((t) => ({ name: `${t.item} ${t.th}, ${t.size}`, n: t.n, sold: sold90[t.key] || 0, counted: !!t.counted, cover: sold90[t.key] ? Math.max(0, Math.round((t.n / sold90[t.key]) * 90)) : null })) };
  for (const t of st.list) if (t.n > 0) stock.group[t.item] = (stock.group[t.item] || 0) + t.n;
  stock.group = Object.entries(stock.group).map(([k, n]) => ({ k, n })).sort((x, y) => y.n - x.n);

  // Things an accountant would ask about
  const nos = {}; for (const b of all) if (/^\d+$/.test(b.dc)) { const y = b.key.split('/')[1]; (nos[y] ||= new Set()).add(Number(b.dc)); }
  const gaps = []; for (const [y, set] of Object.entries(nos)) { const l = [...set].sort((x, z) => x - z); for (let i = 1; i < l.length; i++) if (l[i] - l[i - 1] <= 50) for (let n = l[i - 1] + 1; n < l[i]; n++) gaps.push({ no: n, year: y }); }
  const inv = Object.create(null); for (const b of B) if (b.inv) (inv[b.inv] ||= []).push(b.dc || '?');
  const tag = (b) => ({ dc: b.dc, inv: b.inv, date: b.date, party: b.party, total: b.total, gst: b.gst });
  const checks = { gaps, twice: Object.entries(inv).filter(([, l]) => l.length > 1).map(([no, l]) => ({ no, dcs: l })), noInv: B.filter((b) => b.total && !b.inv).map(tag), noAmount: B.filter((b) => !b.total).length, noParty: B.filter((b) => !b.party).length, gst: B.filter((b) => b.total && Math.abs(b.gst / (b.total - b.gst) - 0.18) > 0.005).map(tag) };

  const mach = {}; for (const e of a.expenses) if (e.machine && inR(e.date, from, to)) { const k = a.machines.find((m) => m.id === e.machine)?.name || 'Removed'; mach[k] = (mach[k] || 0) + e.amount; }
  const D = (list, o) => Object.fromEntries(Object.entries(o).map(([k, f]) => [k, by(list, f)])), kinds = { item: (l) => l.item, group: (l) => C.group(l.item), th: (l) => l.th, size: (l) => l.size, grade: (l) => l.grade };
  return {
    from, to, top, months: Object.values(ms), godownFrom: start,
    sales: { bills: B.length, priced: B.length - checks.noAmount, n: soldAll, ft: Math.round(sum(L, (l) => l.ft)), taxable: Math.round(pv), gst: money.gst, billed: money.billed, perFt: pft ? pv / pft : 0, perSheet: pn ? pv / pn : 0, perBill: B.length ? soldAll / B.length : 0, guess, by: D(L, { ...kinds, face: (l) => l.face, brand: (l) => l.brand, party: (l) => l.party, vehicle: (l) => l.vehicle }) },
    rates: Object.values(rates).map((x) => ({ k: x.k, n: x.n, rate: x.ft ? x.v / x.ft : 0 })).sort((x, y) => y.n - x.n),
    pressed: { n: sum(P, (p) => p.n), reface: sum(P, (p) => p.reface), days: new Set(P.filter((p) => p.n).map((p) => p.date)).size, by: D(P.filter((p) => p.n), { ...kinds, team: (l) => l.team, shift: (l) => shift(l.shift) }) },
    inward: sum(inward, (x) => x.n), orders: by(s.orders.concat(a.orders).filter((o) => inR(o.date || '', from, to)).flatMap((o) => o.lines), (l) => l.item),
    parties, stock, checks, money: { raw: money.raw, store: money.store, other: money.other, wages: money.wages, out: money.out, in: money.in, cats: money.cats, machines: Object.entries(mach).map(([k, n]) => ({ k, n })).sort((x, y) => y.n - x.n) },
  };
}
module.exports = { analytics, saleLines, area };
