'use strict';
/** The books, written by the system from bills, payments, expenses and attendance. Every entry has equal debit and credit. */
const C = require('./calc');
const { sum } = C;
const CASH = 'Cash', BANK = 'Bank', SALES = 'Sales', GST = 'GST on sales', OPEN = 'Opening balance', WAGES = 'Wages', DUE = 'Wages payable';
const monthEnd = (m) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).toISOString().slice(0, 10);

function journal(s, a, today) {
  const J = [], types = Object.fromEntries(C.types(a).map((t) => [t.key, t.name])), put = (date, at, text, lines, more = {}) => J.push({ date, at, text, lines: lines.filter((l) => l.dr || l.cr), ...more });
  const dr = (ac, n) => ({ ac, dr: n, cr: 0 }), cr = (ac, n) => ({ ac, dr: 0, cr: n });
  const before = Object.create(null); // what each party owed from entries that are already inside the balance someone set
  const skip = (x) => { const b = a.balances[x.party]; return b && (x.source === 'sheet' ? x.date <= b.date : x.at <= b.at || x.date < b.date); };
  for (const b of C.bills(s, a)) {
    if (!b.total) continue; if (skip(b)) before[b.party] = (before[b.party] || 0) + b.total;
    put(b.date, b.at || 0, `Bill to ${b.party}${b.dc ? `, challan ${b.dc}` : ''}${b.inv ? `, invoice ${b.inv}` : ''}`, [dr(b.party, b.total), cr(SALES, b.total - b.gst), cr(GST, b.gst)]);
  }
  for (const p of a.payments) { if (skip(p)) before[p.party] = (before[p.party] || 0) - p.amount; put(p.date, p.at, `Received from ${p.party}, ${p.mode}${p.note ? `, ${p.note}` : ''}`, [dr(p.mode === 'Cash' ? CASH : BANK, p.amount), cr(p.party, p.amount)]); }
  for (const e of a.expenses) { const m = e.machine && a.machines.find((x) => x.id === e.machine)?.name; put(e.date, e.at, `${e.cat}${m ? `, ${m}` : ''}${e.note ? `, ${e.note}` : ''}`, [dr(`${types[e.type] || e.type}: ${e.cat}`, e.amount), cr(!e.mode || e.mode === 'Cash' ? CASH : BANK, e.amount)]); }
  const months = {}; for (const [d, n] of Object.entries(C.wages(a, '2000-01-01', today))) months[d.slice(0, 7)] = (months[d.slice(0, 7)] || 0) + n;
  for (const [m, n] of Object.entries(months)) if (Math.round(n)) put(monthEnd(m) < today ? monthEnd(m) : today, 0, 'Wages from attendance', [dr(WAGES, Math.round(n)), cr(DUE, Math.round(n))]);
  for (const j of a.journal) { for (const [ac, n] of [[j.dr, j.amount], [j.cr, -j.amount]]) if (skip({ party: ac, date: j.date, at: j.at })) before[ac] = (before[ac] || 0) + n; put(j.date, j.at, j.text, [dr(j.dr, j.amount), cr(j.cr, j.amount)], { id: j.id }); }
  for (const [p, b] of Object.entries(a.balances)) { const n = b.amount - (before[p] || 0); if (n) put(b.date, b.at, `Balance of ${p} set to ₹${b.amount.toLocaleString('en-IN')}`, n > 0 ? [dr(p, n), cr(OPEN, n)] : [dr(OPEN, -n), cr(p, -n)]); }
  return J.sort((x, y) => x.date.localeCompare(y.date) || x.at - y.at).map((j, i) => ({ no: i + 1, ...j }));
}
function ledger(s, a, from, to, today) {
  const J = journal(s, a, today), A = Object.create(null), parties = new Set([...C.bills(s, a).map((b) => b.party), ...a.payments.map((p) => p.party), ...Object.keys(a.balances), ...(s.lists.party || []), ...(a.lists.party || [])]);
  const group = (n) => (n === CASH || n === BANK ? 'Cash and bank' : n === SALES ? 'Income' : n === GST || n === DUE ? 'To be paid' : parties.has(n) ? 'Parties' : n === WAGES || n.includes(': ') ? 'Costs' : 'Other');
  const T = (n) => (A[n] ||= { ac: n, group: group(n), open: 0, dr: 0, cr: 0 });
  for (const j of J) for (const l of j.lines) { if (j.date > to) continue; const t = T(l.ac); if (j.date < from) t.open += l.dr - l.cr; else { t.dr += l.dr; t.cr += l.cr; } }
  const accounts = Object.values(A).map((t) => ({ ...t, close: t.open + t.dr - t.cr })).sort((x, y) => x.group.localeCompare(y.group) || x.ac.localeCompare(y.ac));
  return { from, to, entries: J.filter((j) => j.date >= from && j.date <= to), accounts, debit: sum(accounts, (t) => Math.max(0, t.close)), credit: sum(accounts, (t) => Math.max(0, -t.close)), names: [...new Set([CASH, BANK, SALES, GST, WAGES, DUE, OPEN, 'Capital', 'Drawings', 'Loan', ...Object.keys(A), ...parties])] };
}
module.exports = { journal, ledger };
