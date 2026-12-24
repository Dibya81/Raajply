import { $, $$, html, ic, fmt, rs, short, api, toast, busy, panel, ask, field, chips, bars, hbars, steps, addDays, dmy, mm, plural } from './ui.js';
import { me, render, action, go } from './app.js';
import { expenseRow, wireDelete } from './production.js';

const mStart = (d) => `${d.slice(0, 7)}-01`, shift = (d, n) => { const x = new Date(`${mStart(d)}T00:00:00Z`); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };
const gap = (r) => Math.round((Date.parse(r[1]) - Date.parse(r[0])) / 864e5) + 1;
const PER = [['day', 'Today'], ['week', 'This week'], ['month', 'This month'], ['year', 'This year'], ['pick', 'Choose dates']];
const per = { k: 'month', from: '', to: '', vs: 'before', from2: '', to2: '' };
function range() {
  const t = me.today; if (per.k === 'day') return [t, t]; if (per.k === 'week') return [addDays(t, -((new Date(`${t}T00:00:00Z`).getUTCDay() + 6) % 7)), t]; if (per.k === 'month') return [mStart(t), t];
  if (per.k === 'year') return [`${+t.slice(5, 7) >= 4 ? t.slice(0, 4) : t.slice(0, 4) - 1}-04-01`, t]; return [per.from || mStart(t), per.to || t];
}
/** The period to compare with: the same days one step earlier, or dates someone chose. */
function other(r) {
  if (per.vs === 'pick') return [per.from2 || shift(me.today, -1), per.to2 || addDays(mStart(me.today), -1)];
  if (per.k === 'month') { const f = shift(r[0], -1), end = addDays(r[0], -1), t = addDays(f, gap(r) - 1); return [f, t > end ? end : t]; }
  if (per.k === 'year') { const y = (d) => `${d.slice(0, 4) - 1}${d.slice(4) === '-02-29' ? '-02-28' : d.slice(4)}`; return r.map(y); } const n = per.k === 'week' ? 7 : gap(r); return [addDays(r[0], -n), addDays(r[1], -n)];
}
const days2 = (r) => (r[0] === r[1] ? dmy(r[0]) : `${dmy(r[0])} to ${dmy(r[1])}`);
const say = days2;
const picker = (a, b, x, y) => html`<div class="duo" style="max-width:420px">${field('From', a, `type="date" max="${me.today}"`, x)}${field('To', b, `type="date" max="${me.today}"`, y)}</div>`;
const periods = (r) => html`${chips('per', PER, per.k)}${per.k === 'pick' ? picker('from', 'to', ...r) : ''}`;
function wire(el) { $$('[name=per]', el).forEach((i) => { i.onchange = () => { if (i.value === 'pick') [per.from, per.to] = range(); per.k = i.value; render(); }; }); for (const k of ['from', 'to', 'from2', 'to2']) { const i = $(`[name=${k}]`, el); if (i) i.onchange = () => { if (!i.value) return; per[k] = i.value; const [a, b] = k.endsWith('2') ? ['from2', 'to2'] : ['from', 'to']; if (per[a] && per[b] && per[a] > per[b]) per[k === a ? b : a] = i.value; render(); }; } }
const clear = () => { $('#action').innerHTML = ''; $('.fab')?.remove(); };

/** Days, or months when the period is long. */
function group(m) {
  const long = gap([m.from, m.to]) > 45, out = []; if (long) for (let d = mStart(m.from); d <= m.to; d = shift(d, 1)) out.push({ date: d, in: 0, out: 0, billed: 0 }); else for (let d = m.from; d <= m.to; d = addDays(d, 1)) out.push({ date: d, in: 0, out: 0, billed: 0 });
  const by = Object.fromEntries(out.map((x) => [x.date, x])); for (const [d, x] of Object.entries(m.days)) { const t = by[long ? mStart(d) : d]; if (t) { t.in += x.in; t.out += x.out; t.billed += x.billed; } } return { long, out };
}
export async function compare(el, ok) {
  const r = range(), o = other(r), x = await api(`/money?from=${r[0]}&to=${r[1]}&from2=${o[0]}&to2=${o[1]}`); if (!ok()) return; clear(); const a = x.one, b = x.two, g = group(a), n = g.out.length, h = group(b).out;
  const say = (z) => (r[0].slice(0, 4) === o[0].slice(0, 4) && r[1].slice(0, 4) === o[1].slice(0, 4) ? days2(z) : z.map((d) => dmy(d, { day: 'numeric', month: 'short', year: 'numeric' })).join(' to '));
  const pair = Array.from({ length: Math.max(n, h.length) }, (_, i) => { const p = g.out[i], q = h[i], nm = (d) => (d ? (g.long ? dmy(d.date, { month: 'long', year: 'numeric' }) : dmy(d.date)) : ''); return { one: p?.billed || 0, two: q?.billed || 0, label: [nm(p), nm(q)].filter(Boolean).join(' and '), tick: p ? (g.long ? dmy(p.date, { month: 'short' }) : +p.date.slice(8)) : '' }; });
  const cats = [...new Set([...a.cats, ...b.cats].map((c) => c.cat))].map((k) => { const of = (m) => m.cats.filter((c) => c.cat === k).reduce((t, c) => t + c.n, 0); return { k, n: of(a), n2: of(b) }; }).slice(0, 12);
  const row = (l, k, f = rs, c = '') => { const d = a[k] - b[k]; return html`<tr class="${c}"><td>${l}</td><td>${f(a[k])}</td><td>${f(b[k])}</td><td>${d ? `${d > 0 ? '+' : '−'}${f(Math.abs(d))}` : 'same'}</td></tr>`; };
  el.innerHTML = String(html`${periods(r)}
    <div class="wood" style="--img:url(/factory/img/slab-acc.jpg);margin-top:20px"><span>Left after spending, ${say(r)}</span><div class="hero num">${short(a.left)}</div></div>
    <div class="stats"><a class="stat" href="#/finance/in"><strong>${short(a.in)}</strong><span>money received</span></a><a class="stat" href="#/finance/out"><strong>${short(a.out)}</strong><span>money spent</span></a><a class="stat" href="#/finance/in"><strong>${short(a.billed)}</strong><span>billed to parties</span></a><div class="stat"><strong>${fmt(a.sheets)}</strong><span>sheets sold</span></div></div>
    ${a.noAmount ? html`<div class="note">${ic('alert')}<div><b>${plural(a.noAmount, 'bill')} of ${a.bills} ${a.noAmount === 1 ? 'has' : 'have'} no amount</b><small>These have the sheets sold but not the rupees, so billed money is lower than the real figure.</small></div><a class="btn sm" href="#/finance/in">Add</a></div>` : ''}
    <section><header><h2>${g.long ? 'By month' : 'By day'}</h2></header>${bars(g.out, [{ key: 'in', label: 'Received', cls: '' }, { key: 'out', label: 'Spent', cls: 'lt' }], { value: rs, label: (d) => (g.long ? dmy(d.date, { month: 'long' }) : dmy(d.date)), tick: (d, i) => (g.long ? dmy(d.date, { month: 'short' }) : n <= 10 || i % Math.ceil(n / 8) === 0 ? +d.date.slice(8) : '') })}</section>
    <section><header><h2>Compare</h2></header>${chips('vs', [['before', { day: 'Yesterday', week: 'Last week', month: 'Last month', year: 'Last year', pick: 'Days before' }[per.k]], ['pick', 'Choose dates']], per.vs)}${per.vs === 'pick' ? picker('from2', 'to2', ...o) : ''}
      <div style="overflow-x:auto;margin-top:14px"><table><thead><tr><th></th><th>${say(r)}</th><th>${say(o)}</th><th>Change</th></tr></thead><tbody>${row('Received', 'in')}${row('Raw material', 'raw')}${row('Store and machines', 'store')}${a.other || b.other ? row('Other', 'other') : ''}${row('Wages', 'wages')}${row('Total spent', 'out', rs, 'sum')}${row('Left', 'left', rs, 'sum')}${row('Billed', 'billed')}${row('Sheets sold', 'sheets', fmt)}</tbody></table></div></section>
    <div class="cols even"><section><header><h2>Side by side</h2></header>${hbars([['Billed', 'billed'], ['Received', 'in'], ['Spent', 'out'], ['Left', 'left']].map(([k, y]) => ({ k, n: a[y], n2: b[y] })), { value: rs, two: [say(r), say(o)] })}</section>
    <section><header><h2>Where the money went</h2></header>${a.out || b.out ? hbars([['Raw material', 'raw'], ['Store and machines', 'store'], ['Wages', 'wages'], ['Other', 'other']].filter(([, y]) => a[y] || b[y]).map(([k, y]) => ({ k, n: a[y], n2: b[y] })), { value: rs, two: [say(r), say(o)] }) : html`<p class="t2">No spending is written for either period.</p>`}</section></div>
    <section><header><div><h2>Billed, day against day</h2><small class="t2">The first day of one next to the first day of the other</small></div></header>${bars(pair, [{ key: 'one', label: say(r), cls: '' }, { key: 'two', label: say(o), cls: 'lt' }], { value: rs, label: (d) => d.label, tick: (d, i) => (pair.length < 13 || i % Math.ceil(pair.length / 8) === 0 ? d.tick : '') })}</section>
    ${cats.length ? html`<section><header><h2>By category</h2></header>${hbars(cats, { value: rs, two: [say(r), say(o)] })}</section>` : ''}`);
  wire(el); $$('[name=vs]', el).forEach((i) => { i.onchange = () => { if (i.value === 'pick') [per.from2, per.to2] = o; per.vs = i.value; render(); }; });
}

/* ---------- Money in ---------- */
let only = 'none';
async function moneyIn(el, ok) {
  const r = range(), x = await api(`/bills?from=${r[0]}&to=${r[1]}`); if (!ok()) return; const miss = x.bills.filter((b) => !b.total), see = only === 'pay' ? [] : only === 'none' && miss.length ? miss : x.bills, tab = only === 'none' && !miss.length ? 'all' : only;
  const got = x.payments.reduce((t, p) => t + p.amount, 0);
  el.innerHTML = String(html`${periods(r)}<div class="stats"><div class="stat"><strong>${short(got)}</strong><span>received</span></div><div class="stat"><strong>${short(x.bills.reduce((t, b) => t + b.total, 0))}</strong><span>billed, ${plural(x.bills.length, 'bill')}</span></div></div>
    <div class="tabs" style="margin-top:22px" role="group" aria-label="Show">${[['none', 'Amount missing', miss.length], ['all', 'All bills', x.bills.length], ['pay', 'Payments', x.payments.length]].map(([k, l, n]) => html`<button data-o="${k}" aria-pressed="${k === tab}">${l}<small>${n}</small></button>`)}</div>
    ${tab === 'pay' ? (x.payments.length ? html`<div class="list" style="border:0">${x.payments.map((p) => html`<div class="li"><div><b>${p.party}</b><small>${[dmy(p.date), p.mode, p.note].filter(Boolean).join(', ')}</small></div><b class="num">${rs(p.amount)}</b><button class="ib" data-p="${p.id}" aria-label="Remove payment from ${p.party}">${ic('x', 'sm')}</button></div>`)}</div>` : html`<div class="empty"><b>No payments in these days</b>The sheet does not have payments. Press Money received to write one.</div>`)
      : see.length ? html`<div class="list" style="border:0">${see.slice(0, 150).map((b) => html`<button class="li" data-b="${b.key}"><div><b>${b.party}</b><small>${[dmy(b.date), b.dc ? `Challan ${b.dc}` : b.order ? `Order ${b.order}` : '', plural(b.n, 'sheet')].filter(Boolean).join(', ')}</small></div>${b.total ? html`<b class="num">${rs(b.total)}</b>` : html`<b class="late">Add amount</b>`}${ic('chevronRight', 'sm')}</button>`)}</div>${see.length > 150 ? html`<p class="t2" style="margin-top:14px">Showing the newest 150 of ${see.length}. Choose fewer days to see the others.</p>` : ''}` : html`<div class="empty"><b>No bills in these days</b>Choose other dates above.</div>`}`);
  wire(el); action('Money received', 'plus', () => pay()); $$('[data-o]', el).forEach((b) => { b.onclick = () => { only = b.dataset.o; render(); }; }); $$('[data-b]', el).forEach((b) => { b.onclick = () => bill(x.bills.find((y) => y.key === b.dataset.b)); });
  $$('[data-p]', el).forEach((b) => { b.onclick = async () => { if (await ask('Remove this payment?', 'The party will owe this amount again.', 'Remove')) busy(b, async () => { await api('/payments/delete', { id: b.dataset.p }); toast('Payment removed'); await render(); }); }; });
}
export { moneyIn as in };
function bill(b) {
  const fixed = b.total && !b.typed, p = panel(b.party, html`<p class="t2">${[dmy(b.date), b.dc ? `Challan ${b.dc}` : `Order ${b.order}`, b.inv ? `Invoice ${b.inv}` : '', b.vehicle].filter(Boolean).join(', ')}</p><div class="list" style="margin-top:14px">${b.lines.map((l) => html`<div class="li"><div><b>${l.item} ${mm(l.th)}, ${l.size}</b><small>${[l.grade, l.face, l.brand].filter(Boolean).join(', ')}</small></div><b class="num">${fmt(l.n)}</b></div>`)}</div>
    ${fixed ? html`<div class="stats"><div class="stat"><strong>${rs(b.total)}</strong><span>bill with GST</span></div><div class="stat"><strong>${rs(b.gst)}</strong><span>GST in it</span></div></div><p class="t2" style="margin-top:14px">This amount comes from the Google Sheet.</p>` : html`<form autocomplete="off">${field('Bill amount with GST (₹)', 'total', 'inputmode="decimal" required', b.total || '')}${field('GST in it (₹)', 'gst', 'inputmode="decimal"', b.gst || '')}${field('Invoice number', 'inv', 'maxlength="20"', b.inv || '')}<button class="btn dark full big">Save amount</button></form>`}`);
  const f = $('form', p.el); if (!f) return; f.total.focus(); f.onsubmit = (e) => { e.preventDefault(); const c = (i) => i.value.replace(/,/g, ''); busy($('.dark', f), async () => { await api('/bills/amount', { key: b.key, total: c(f.total), gst: c(f.gst), inv: f.inv.value }); p.close(); toast('Amount saved'); await render(); }); };
}
function pay(party) {
  steps('Money received', [{ key: 'party', title: 'Who paid?', options: me.lists.party.map((x) => [x, x]), wide: true }, { key: 'mode', title: 'How did they pay?', options: ['Bank', 'UPI', 'Cash', 'Cheque'].map((x) => [x, x]) }], (v, p) => {
    p.set(v.party, html`<form autocomplete="off">${field('Amount (₹)', 'amount', 'inputmode="decimal" required')}${field('Date', 'date', `type="date" max="${me.today}" required`, me.today)}${field('Note, if any', 'note', 'maxlength="160"')}<button class="btn dark full big">Save payment</button></form>`); const f = $('form', p.el); f.amount.focus();
    f.onsubmit = (e) => { e.preventDefault(); busy($('.dark', f), async () => { const r = await api('/payments', { ...v, amount: f.amount.value.replace(/,/g, ''), date: f.date.value, note: f.note.value }); p.close(); toast('Payment saved', async () => { await api('/payments/delete', { id: r.id }); render(); }); await render(); }); };
  }, { start: party ? { party } : {} });
}

/* ---------- Money out ---------- */
export async function out(el, ok) {
  const r = range(), [m, l] = await Promise.all([api(`/money?from=${r[0]}&to=${r[1]}`), api(`/expenses?from=${r[0]}&to=${r[1]}`)]); if (!ok()) return; clear(); const a = m.one, T = Object.fromEntries(me.types.map((x) => [x.key, x.name]));
  el.innerHTML = String(html`${periods(r)}<div class="stats"><div class="stat"><strong>${short(a.out)}</strong><span>spent in total</span></div><div class="stat"><strong>${short(a.raw)}</strong><span>raw material</span></div><div class="stat"><strong>${short(a.store)}</strong><span>store and machines</span></div>${a.other ? html`<div class="stat"><strong>${short(a.other)}</strong><span>other</span></div>` : ''}<div class="stat"><strong>${short(a.wages)}</strong><span>wages, from attendance</span></div></div>
    ${a.cats.length ? html`<section><header><h2>Where it went</h2></header>${hbars(a.cats.map((c) => ({ k: html`${c.cat} <small>${T[c.type] || ''}</small>`, n: c.n })), { value: rs })}</section>` : ''}
    <section><header><h2>Every expense</h2></header>${l.length ? html`<div class="list">${l.map((e) => expenseRow(e, me.role === 'admin'))}</div>` : html`<div class="empty"><b>No expenses in these days</b>Production writes them on the Expenses page and they appear here.</div>`}</section>`); wire(el); wireDelete(el);
}

/* ---------- Who owes us ---------- */
export async function parties(el, ok) {
  const l = await api('/parties'); if (!ok()) return; const set = l.filter((p) => p.base), no = l.filter((p) => !p.base), total = set.reduce((t, p) => t + p.owes, 0);
  const line = (p) => html`<button class="li" data-p="${p.party}"><div><b>${p.party}</b><small>${p.base ? `${p.noAmount ? `${plural(p.noAmount, 'bill')} without amount` : `Last bill ${dmy(p.last) || 'none'}`}` : p.last ? `${plural(p.bills, 'bill')}, last ${dmy(p.last)}` : 'No bills yet'}</small></div>${p.base ? html`<b class="num ${p.owes > 0 ? '' : 't2'}">${rs(p.owes)}</b>` : html`<b class="late">Set balance</b>`}${ic('chevronRight', 'sm')}</button>`;
  el.innerHTML = String(html`<div class="wood" style="--img:url(/factory/img/slab-md.jpg)"><span>They owe us${no.length ? `, ${set.length} of ${l.length} parties set` : ''}</span><div class="hero num">${short(total)}</div></div>
    ${no.length ? html`<div class="note">${ic('alert')}<div><b>Start with today’s balance</b><small>Old payments are not in this app. Tap a party and write what they owe today. Bills and payments after that are counted by themselves.</small></div></div>` : ''}
    ${set.length ? html`<section><header><h2>Balances</h2></header><div class="list">${set.map(line)}</div></section>` : ''}${no.length ? html`<section><header><h2>Balance not set</h2></header><div class="list">${no.map(line)}</div></section>` : ''}`);
  action('Money received', 'plus', () => pay());
  $$('[data-p]', el).forEach((b) => { b.onclick = () => { const p = l.find((x) => x.party === b.dataset.p), q = panel(p.party, html`${p.base ? html`<div class="stats"><div class="stat"><strong>${rs(p.owes)}</strong><span>owes now</span></div><div class="stat"><strong>${rs(p.billed)}</strong><span>billed since ${dmy(p.base.date)}</span></div><div class="stat"><strong>${rs(p.paid)}</strong><span>paid since then</span></div></div><button class="btn dark full big" id="pay" style="margin-top:22px">Money received</button>` : ''}
    <form autocomplete="off">${field('They owe us today (₹)', 'amount', 'inputmode="decimal" required', '', p.base ? 'Only if the figure above is wrong. This starts again from today.' : 'Write 0 if nothing is due.')}<button class="btn full big ${p.base ? '' : 'dark'}">Save balance</button></form>`), f = $('form', q.el);
    if ($('#pay', q.el)) $('#pay', q.el).onclick = () => { q.close(); pay(p.party); }; f.onsubmit = (e) => { e.preventDefault(); busy($('button', f), async () => { await api('/parties/balance', { party: p.party, amount: f.amount.value.replace(/,/g, '') }); q.close(); toast('Balance saved'); await render(); }); }; }; });
}
export { go, per, range, periods, wire, say };
export { analytics } from './analytics.js';
export { orders } from './orders.js';
export { sales } from './sales.js';
export { books } from './books.js';
