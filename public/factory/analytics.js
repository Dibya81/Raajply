// Analytics for Admin and Finance: the whole Google Sheet as percentages, trends and checks.
import { $, $$, html, ic, fmt, rs, short, api, chips, bars, dmy, mm, plural, toast, busy } from './ui.js';

import { per, range, periods, wire, say } from './finance.js';

const VIEWS = [['all', 'Overview'], ['sales', 'Sales'], ['parties', 'Parties'], ['make', 'Production'], ['stock', 'Stock'], ['tax', 'GST'], ['profit', 'Profit'], ['checks', 'Checks']];
const DIM = { item: 'Product', group: 'Type', th: 'Thickness', size: 'Size', grade: 'Grade', face: 'Face', brand: 'Brand', party: 'Party', vehicle: 'Vehicle', team: 'Contractor', shift: 'Shift' };
let view = 'all', first = true; const pick = { sales: 'item', make: 'team', by: 'n' };
const pct = (x, d = 1) => (Number.isFinite(x) ? `${(x * 100).toFixed(x > 0 && x < 0.001 ? 2 : d).replace(/\.0+$/, '')}%` : 'none');
const mon = (k, o = { month: 'short' }) => dmy(`${k}-01`, o), nice = (k, d) => (d === 'th' ? mm(k) : k);
const stat = (v, l) => html`<div class="stat"><strong>${v}</strong><span>${l}</span></div>`;
const sec = (t, sub, body, extra = '') => html`<section><header><div><h2>${t}</h2>${sub ? html`<small class="t2">${sub}</small>` : ''}</div>${extra}</header>${body}</section>`;
const note = (b, t) => html`<div class="note">${ic('alert')}<div><b>${b}</b><small>${t}</small></div></div>`;
const numbers = (head, rows) => html`<details class="nums"><summary>See the numbers</summary>${table(head, rows)}</details>`;
const table = (head, rows) => html`<div class="scroll"><table><thead><tr>${head.map((h) => html`<th>${h}</th>`)}</tr></thead><tbody>${rows.map((r) => html`<tr>${r.map((c) => html`<td>${c}</td>`)}</tr>`)}</tbody></table></div>`;
const empty = (b, t) => html`<div class="empty"><b>${b}</b>${t}</div>`;

/** Ranked bars with the share of the total. Past ten, the rest is added up as one line. */
function share(list, { key = 'n', value = fmt, dim = '', color = () => 'var(--ink)', max = 10 } = {}) {
  const l = list.filter((x) => x[key] > 0).sort((x, y) => y[key] - x[key]), total = l.reduce((t, x) => t + x[key], 0); if (!total) return empty('Nothing in these days', 'Choose other dates above.');
  const cut = l.length > max + 1 ? l.slice(0, max) : l, rest = l.slice(cut.length), rows = rest.length ? [...cut, { k: `${rest.length} others`, [key]: rest.reduce((t, x) => t + x[key], 0), other: true }] : cut, big = Math.max(...rows.map((x) => x[key]));
  return html`<div class="share">${rows.map((x) => html`<div data-tip="${nice(x.k, dim)}: ${value(x[key])}, ${pct(x[key] / total)}"><span>${nice(x.k, dim)}</span><small>${value(x[key])}</small><b>${pct(x[key] / total)}</b><i style="width:${Math.max(0.6, (x[key] / big) * 100)}%;background:${x.other ? 'var(--c0)' : color(x.k)}"></i></div>`)}</div>`;
}
/** One bar a month, divided by product. */
function stack(months, names, color) {
  const max = Math.max(1, ...months.map((m) => m.sold)), used = names.filter((k) => months.some((m) => m.items[k]));
  return html`<div class="legend wrap">${used.map((k) => html`<span><i style="background:${color(k)}"></i>${k}</span>`)}</div><div class="bars tall">${months.map((m) => html`<div class="b"><div class="bb"><div class="stk" style="height:${(m.sold / max) * 100}%">${[...used].reverse().filter((k) => m.items[k]).map((k) => html`<i style="flex:${m.items[k]} 0 0;background:${color(k)}" data-tip="${mon(m.k)}, ${k}: ${fmt(m.items[k])} sheets, ${pct(m.items[k] / m.sold)}"></i>`)}</div></div><small>${mon(m.k)}</small></div>`)}</div>`;
}
const change = (l, i, k) => { const now = l[i][k], was = l[i - 1]?.[k]; return !was || now == null ? '' : `${now >= was ? '+' : '−'}${pct(Math.abs(now / was - 1), 0)}`; };

const V = {
  all(d, color) {
    const { sales: x, months: M } = d, top = d.parties[0], item = x.by.item[0], best = [...M].sort((a, b) => b.sold - a.sold)[0], team = d.pressed.by.team[0];
    const facts = [top && [`${top.party} buys ${pct(top.share, 0)} of everything sold`, d.parties.length > 3 ? `The three biggest parties together buy ${pct(d.parties[2].cum, 0)}, out of ${d.parties.length} parties.` : ''],
      item && [`${item.k} is ${pct(item.n / x.n, 0)} of sales`, x.by.th[0] ? `${mm(x.by.th[0].k)} is the most sold thickness, ${pct(x.by.th[0].n / x.n, 0)} of all sheets.` : ''],
      M.length > 1 && best?.sold && [`${mon(best.k, { month: 'long' })} was the best month`, `${fmt(best.sold)} sheets sold, ${pct(best.sold / x.n, 0)} of these dates.`],
      team && [`${team.k} pressed ${pct(team.n / d.pressed.n, 0)} of the sheets`, `${fmt(d.pressed.n)} sheets on ${plural(d.pressed.days, 'working day')}, about ${fmt(Math.round(d.pressed.n / d.pressed.days))} a day.`],
      x.guess > 0 && [`About ${short(x.guess)} of sales has no amount written`, `${plural(x.bills - x.priced, 'challan')} without rupees. This is an estimate before GST, at your own average rates.`]].filter(Boolean);
    return html`<div class="stats">${stat(fmt(x.n), 'sheets sold')}${stat(fmt(d.pressed.n), 'sheets pressed')}${stat(short(x.billed), `billed with GST, ${x.priced} of ${x.bills} bills`)}${stat(x.perFt ? `₹${x.perFt.toFixed(2)}` : 'none', 'average rate per sq ft')}</div>
      ${sec('What stands out', '', html`<div class="list">${facts.map(([b, t]) => html`<div class="li"><div><b>${b}</b><small>${t}</small></div></div>`)}</div>`)}
      ${sec('Sheets sold by product', 'Each month, divided by product', stack(M, [...d.top, 'Other'], color))}
      <div class="cols even">${sec('Share by product', 'Sheets sold', share(x.by.item, { color, max: 5 }))}${sec('Share by party', 'Sheets sold', share(x.by.party, { max: 5 }))}</div>
      <div class="cols even">${sec('Share by thickness', 'Sheets sold', share(x.by.th, { dim: 'th', max: 5 }))}${sec('Share by grade', 'Sheets sold', share(x.by.grade, { max: 5 }))}</div>`;
  },
  sales(d, color) {
    const { sales: x, months: M } = d, k = pick.by, f = k === 'v' ? short : fmt, part = k === 'v' && x.priced < x.bills;
    return html`<div class="stats">${stat(fmt(x.n), 'sheets sold')}${stat(fmt(x.ft), 'square feet')}${stat(fmt(Math.round(x.perBill)), 'sheets in an average challan')}${stat(x.perSheet ? rs(x.perSheet) : 'none', 'average price of a sheet, before GST')}</div>
      ${sec('Divide sales by', '', html`${chips('dim', ['item', 'group', 'th', 'size', 'grade', 'face', 'brand', 'party', 'vehicle'].map((n) => [n, DIM[n]]), pick.sales)}<div style="margin:12px 0 18px">${chips('by', [['n', 'Sheets'], ['ft', 'Square feet'], ['v', 'Rupees']], k)}</div>
        ${part ? html`<p class="t2" style="margin-bottom:14px">Rupees are only from the ${x.priced} of ${x.bills} bills that have an amount.</p>` : ''}${share(x.by[pick.sales], { key: k, value: f, dim: pick.sales, color: pick.sales === 'item' ? color : undefined })}`)}
      ${sec('Sheets sold by month', '', html`${stack(M, [...d.top, 'Other'], color)}${numbers(['Month', 'Sheets', 'Change', 'Challans'], M.map((m, i) => [mon(m.k, { month: 'short', year: 'numeric' }), fmt(m.sold), change(M, i, 'sold'), fmt(m.bills)]))}`)}
      ${d.rates.length ? sec('Average rate per square foot', 'Before GST, only from bills with an amount', table(['Product', 'Sheets', 'Rate'], d.rates.slice(0, 15).map((r) => [mm(r.k), fmt(r.n), `₹${r.rate.toFixed(2)}`]))) : ''}`;
  },
  parties(d) {
    const P = d.parties, n = (c) => P.filter((p) => p.cls === c).length, quiet = P.filter((p) => p.days > 60); if (!P.length) return empty('No sales in these days', 'Choose other dates above.');
    return html`<div class="stats">${stat(fmt(P.length), 'parties bought')}${stat(pct(P[0].share, 0), 'bought by the biggest one')}${stat(fmt(n('A')), `${n('A') === 1 ? 'party makes' : 'parties make'} 80% of sales`)}${stat(fmt(quiet.length), 'did not buy for 60 days')}</div>
      ${P[0].share > 0.4 ? note(`${pct(P[0].share, 0)} of sales depends on one party`, `If ${P[0].party} buys less or pays late, the whole factory feels it.`) : ''}
      ${sec('Who buys the most', 'Share of all sheets sold', share(P.map((p) => ({ k: p.party, n: p.n }))))}
      ${sec('Every party', 'A makes the first 80% of sales, B the next 15%, C the rest', table(['Party', 'Class', 'Sheets', 'Share', 'Running total', 'Before GST', 'Last bill'], P.map((p) => [p.party, p.cls, fmt(p.n), pct(p.share), pct(p.cum, 0), p.v ? short(p.v) : 'not written', p.days ? `${plural(p.days, 'day')} ago` : 'today'])))}`;
  },
  make(d) {
    const M = d.months, x = d.pressed;
    return html`<div class="stats">${stat(fmt(x.n), 'sheets pressed')}${stat(fmt(x.reface), 'sheets refaced')}${stat(x.days ? fmt(Math.round(x.n / x.days)) : '0', 'pressed on a working day')}${stat(x.n ? pct(d.sales.n / x.n, 0) : 'none', 'sold, compared with pressed')}</div>
      ${sec('Pressed and sold by month', 'Sheets', html`${bars(M, [{ key: 'pressed', label: 'Pressed', cls: '' }, { key: 'sold', label: 'Sold', cls: 'lt' }], { label: (m) => mon(m.k), tick: (m) => mon(m.k) })}${numbers(['Month', 'Pressed', 'Change', 'Refaced', 'To godown', 'Sold'], M.map((m, i) => [mon(m.k, { month: 'short', year: 'numeric' }), fmt(m.pressed), change(M, i, 'pressed'), fmt(m.reface), m.inward == null ? 'not kept' : fmt(m.inward), fmt(m.sold)]))}`)}
      ${sec('Divide pressing by', '', html`${chips('made', ['team', 'shift', 'item', 'th', 'size', 'grade'].map((n) => [n, DIM[n]]), pick.make)}<div style="margin-top:18px">${share(x.by[pick.make], { dim: pick.make })}</div>`)}
      ${d.orders.length ? sec('Orders by product', 'Sheets in the orders written in these days', share(d.orders, { max: 6 })) : ''}`;
  },
  stock(d) {
    const x = d.stock, slow = x.list.filter((t) => t.n > 0 && !t.sold), neg = x.list.filter((t) => t.n < 0).sort((a, b) => b.sold - a.sold), low = x.list.filter((t) => t.n >= 0 && t.sold && t.cover < 15).sort((a, b) => b.sold - a.sold), about = x.uncounted ? 'about ' : '';
    const rows = (l) => table(['Sheet', 'In godown', 'Sold in 90 days', 'Lasts'], l.map((t) => [mm(t.name.replace(/mm,/, ' mm,')), t.n < 0 ? 'count it' : `${t.counted ? '' : 'about '}${fmt(t.n)}`, fmt(t.sold), t.n < 0 ? '' : t.cover == null ? 'not selling' : plural(t.cover, 'day')]));
    return html`<div class="stats">${stat(`${about}${fmt(x.total)}`, 'sheets in the godown')}${stat(x.sold90 ? `${about}${fmt(Math.round((x.total / x.sold90) * 90))}` : 'none', 'days it lasts, at the sales of the last 90 days')}${stat(fmt(low.length), 'types run out within 15 days')}${stat(fmt(slow.length), 'types not sold for 90 days')}</div>
      ${x.uncounted ? note(`${x.uncounted} of ${x.types} types are not counted yet`, 'The sheet has no opening stock, so these figures are estimates until Production counts each type once.') : ''}
      ${sec('Stock by product', 'Share of sheets in the godown today', share(x.group))}${low.length ? sec('Running out', 'Less than 15 days of sales left', rows(low.slice(0, 20))) : ''}${neg.length ? sec('Count these first', 'More went out than came in, because the sheet has no opening stock', rows(neg.slice(0, 10))) : ''}${slow.length ? sec('Not moving', 'In the godown, but none sold in 90 days', rows(slow.slice(0, 20))) : ''}
      ${sec('Most sold, and how long it lasts', '', rows([...x.list].filter((t) => t.n >= 0 && t.sold).sort((a, b) => b.sold - a.sold).slice(0, 15)))}`;
  },
  tax(d) {
    const x = d.sales, M = d.months;
    return html`<div class="stats">${stat(short(x.taxable), 'sales before GST')}${stat(short(x.gst), 'GST on sales')}${stat(short(x.billed), 'billed in total')}${stat(x.taxable ? pct(x.gst / x.taxable) : 'none', 'average GST rate')}</div>
      ${x.priced < x.bills ? note(`${x.bills - x.priced} of ${x.bills} bills have no amount`, 'So this is not the full figure for a GST return. Add the amounts under Money in, or in the sheet.') : ''}
      ${sec('Sales and GST by month', '', html`${bars(M, [{ key: 'taxable', label: 'Before GST', cls: '' }, { key: 'gst', label: 'GST', cls: 'lt' }], { value: rs, label: (m) => mon(m.k), tick: (m) => mon(m.k) })}<div style="margin-top:18px">${table(['Month', 'Before GST', 'GST', 'Total', 'No amount'], [...M.map((m) => [mon(m.k, { month: 'short', year: 'numeric' }), rs(m.taxable), rs(m.gst), rs(m.billed), m.noAmount ? `${m.noAmount} of ${m.bills}` : 'none']), ['Total', rs(x.taxable), rs(x.gst), rs(x.billed), `${x.bills - x.priced} of ${x.bills}`]])}</div>`, html`<button class="btn sm" id="csv">${ic('download', 'sm')}Excel file</button>`)}
      <p class="t2" style="margin-top:14px">This is GST on sales only. GST paid on purchases is not in the sheet, so it cannot show what is payable.</p>`;
  },
  profit(d) {
    const x = d.sales, m = d.money, left = x.taxable - m.out, of = (n) => (x.taxable ? pct(n / x.taxable) : ''), missing = x.priced < x.bills;
    const row = (l, n) => [l, rs(n), of(n)], costs = [{ k: 'Raw material', n: m.raw }, { k: 'Store and machines', n: m.store }, { k: 'Wages', n: m.wages }, ...(m.other ? [{ k: 'Other', n: m.other }] : [])];
    if (!m.out) return html`${note('No costs are written for these dates', 'Profit needs both sides. The sheet has sales but no costs. Once Production adds expenses and attendance, this page shows each cost as a percentage of sales, and what is left.')}<div class="stats">${stat(short(x.taxable), 'sales before GST')}${stat(short(m.in), 'money received')}</div>`;
    return html`${missing ? note(`${x.bills - x.priced} of ${x.bills} bills have no amount`, 'Sales are higher than shown here, so do not read this as the final profit yet.') : ''}<div class="stats">${stat(short(x.taxable), 'sales before GST')}${stat(short(m.out), 'costs written')}${stat(short(left), 'left')}${stat(of(left) || 'none', 'left, after the costs written so far')}</div>
      ${sec('Sales to profit', 'Each line as a percentage of sales', table(['', 'Rupees', 'Of sales'], [row('Sales before GST', x.taxable), ...costs.map((c) => row(c.k, c.n)), row('Total costs', m.out), row('Left', left)]))}
      <div class="cols even">${sec('Where the costs go', '', share(costs, { value: rs }))}${sec('By category', '', share(m.cats.map((c) => ({ k: c.cat, n: c.n })), { value: rs }))}</div>${m.machines.length ? sec('Cost of each machine', '', share(m.machines, { value: rs })) : ''}`;
  },
  checks(d) {
    const c = d.checks, bill = (b) => [`${b.party}, challan ${b.dc || 'not written'}`, `${dmy(b.date)}, ${rs(b.total)}, GST ${rs(b.gst)}`];
    const L = [['Bills without an amount', c.noAmount, 'Sales and GST are too low until these are filled in.', []], ['Missing challan numbers', c.gaps.length, 'Numbers skipped between the first and last challan.', c.gaps.map((g) => [`Challan ${g.no}`, `Year ${g.year}-${String(g.year + 1).slice(2)}`])],
      ['Invoice number used on more than one challan', c.twice.length, 'Fine if one invoice covers several challans. Otherwise it is a double entry.', c.twice.map((t) => [`Invoice ${t.no}`, `Challans ${t.dcs.join(', ')}`])], ['GST is not 18%', c.gst.length, 'Bills where GST divided by the value is not 18%.', c.gst.map(bill)],
      ['Amount but no invoice number', c.noInv.length, 'Billed sales need an invoice number.', c.noInv.map(bill)], ['Bills without a party', c.noParty, 'Nobody can be asked to pay these.', []]];
    return html`<p class="t2">The first things an auditor would look for, checked every time the sheet is read.</p><div class="list" style="margin-top:16px">${L.map(([t, n, s, l]) => (l.length ? html`<details class="chk"><summary class="li">${ic('alert')}<div><b>${t}</b><small>${s}</small></div><b class="late num">${fmt(n)}</b>${ic('chevronDown', 'sm')}</summary>${l.slice(0, 60).map(([a, b]) => html`<div class="li"><div><b>${a}</b><small>${b}</small></div></div>`)}</details>` : html`<div class="li ${n ? 'bad' : ''}">${ic(n ? 'alert' : 'checkCircle')}<div><b>${t}</b><small>${s}</small></div><b class="num ${n ? 'late' : 't2'}">${n ? fmt(n) : 'All fine'}</b></div>`))}</div>`;
  },
};

/** The bill register as a file Excel opens. Text that Excel could run as a formula is made harmless. */
async function csv(r) {
  const x = await api(`/bills?from=${r[0]}&to=${r[1]}`), q = (v) => { let t = String(v ?? ''); if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(t)) t = `'${t}`; return `"${t.replace(/"/g, '""')}"`; };
  const rows = [['Date', 'Challan', 'Invoice', 'Party', 'Vehicle', 'Sheets', 'Before GST', 'GST', 'Total'], ...[...x.bills].reverse().map((b) => [b.date, b.dc, b.inv, b.party, b.vehicle, b.n, b.total ? b.total - b.gst : '', b.total ? b.gst : '', b.total || ''])];
  const u = URL.createObjectURL(new Blob([`\ufeff${rows.map((l) => l.map(q).join(',')).join('\r\n')}`], { type: 'text/csv' })), a = document.createElement('a'); a.href = u; a.download = `raajply-bills-${r[0]}-to-${r[1]}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); toast(`${plural(x.bills.length, 'bill')} saved to a file`);
}
/** The name and number of the mark under the finger or the mouse. */
function tips(el) {
  let t = $('#tip'); if (!t) { t = document.createElement('div'); t.id = 'tip'; t.hidden = true; document.body.append(t); const off = () => { t.hidden = true; }; addEventListener('scroll', off, { passive: true }); addEventListener('hashchange', off); }
  t.hidden = true; const on = (e) => { const m = e.target.closest?.('[data-tip]'); t.hidden = !m; if (!m) return; t.textContent = m.dataset.tip; const w = t.offsetWidth; t.style.left = `${Math.min(innerWidth - w - 10, Math.max(10, e.clientX - w / 2))}px`; t.style.top = `${Math.max(10, e.clientY - 50)}px`; };
  el.onpointermove = on; el.onpointerdown = on; el.onpointerleave = () => { t.hidden = true; };
}
let data = null;
export async function analytics(el, ok) {
  if (first) { first = false; per.k = 'year'; } const r = range(), d = await api(`/analytics?from=${r[0]}&to=${r[1]}`); if (!ok()) return; $('#action').innerHTML = ''; $('.fab')?.remove(); data = d; draw(el, r);
}
function draw(el, r) {
  const d = data, color = (k) => { const i = d.top.indexOf(k); return `var(--c${i < 0 ? 0 : i + 1})`; };
  el.innerHTML = String(html`${periods(r)}<div class="tabs" style="margin-top:14px" role="group" aria-label="Analytics">${VIEWS.map(([k, l]) => html`<button data-view="${k}" aria-pressed="${k === view}">${l}</button>`)}</div><p class="t2" style="margin:16px 0 0">${view === 'stock' ? 'Today' : say(r)}</p>${V[view](d, color)}`);
  wire(el); tips(el); $('.tabs [aria-pressed=true]', el).scrollIntoView({ block: 'nearest', inline: 'center' });
  $$('[data-view]', el).forEach((b) => { b.onclick = () => { view = b.dataset.view; draw(el, r); }; });
  for (const [n, k] of [['dim', 'sales'], ['made', 'make'], ['by', 'by']]) $$(`[name=${n}]`, el).forEach((i) => { i.onchange = () => { pick[k] = i.value; const y = scrollY; draw(el, r); scrollTo(0, y); $(`[name=${n}][value=${i.value}]`, el)?.focus({ preventScroll: true }); }; });
  if ($('#csv', el)) $('#csv', el).onclick = (e) => busy(e.currentTarget, () => csv(r));
}
