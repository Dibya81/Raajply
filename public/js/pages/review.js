// Stock review: what to buy, what to make, what is not selling.
import { get } from '../api.js';
import { html, ic, inr, fmt, inrShort, statStrip, mountTable, date } from '../ui.js';
import { can } from '../app.js';

const TONE = { 'Reorder now': 'bad', 'Buy this week': 'warn', 'Make more': 'warn', 'No sales in 90 days': 'neutral', 'Enough for now': 'good' };
const verdict = (r) => html`<span class="pill ${TONE[r.verdict]}">${r.verdict}</span>`;
const RANK = { 'Reorder now': 0, 'Buy this week': 1, 'Make more': 1, 'No sales in 90 days': 2, 'Enough for now': 3 };
const byNeed = (a, b) => RANK[a.verdict] - RANK[b.verdict] || (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999);
const lasts = (r) => (r.daysLeft === null ? 'Not used' : r.daysLeft > 365 ? 'Over a year' : `${r.daysLeft} days`);

export async function render(el) {
  const d = await get('/api/review');
  const s = d.summary;
  const buy = [...d.supplies, ...d.logs].sort(byNeed);
  el.innerHTML = String(html`
    <div class="page-head"><div><h1>What to buy</h1><div class="sub">Stock review on ${date(d.date)}. Quantities follow how fast each item was used in the last 60 days.</div></div>
      <div class="actions"><button class="btn" data-print>${ic('printer', 'sm')} Print review</button></div></div>
    ${statStrip([{ label: 'Reorder now', value: s.reorder, unit: s.reorder === 1 ? 'item' : 'items', icon: 'alert', bad: s.reorder > 0 }, { label: 'Buy this week', value: s.soon, unit: s.soon === 1 ? 'item' : 'items', icon: 'clock' }, { label: 'Suggested buying', value: s.cost, unit: '₹', sub: 'At last purchase rates', icon: 'cart' }, { label: 'Not selling', value: s.dead, unit: s.dead === 1 ? 'item' : 'items', sub: s.deadValue ? `${inrShort(s.deadValue)} of plywood` : '', icon: 'boxes' }])}
    <div class="card mt"><div class="card-h"><div><h3>Supplies and logs</h3><div class="sub">Enough for ${d.coverDays} days, allowing ${d.leadDays} days for delivery</div></div></div><div id="buy"></div></div>
    <div class="card mt"><div class="card-h"><div><h3>Plywood</h3><div class="sub">What to make next, and what to sell off</div></div></div><div id="ply"></div></div>`);
  mountTable(el.querySelector('#buy'), { rows: buy, phone: { t: (r) => r.name.split(' (')[0], s: (r) => html`${r.suggest ? `Buy ${fmt(r.suggest)} ${r.unit.toLowerCase()}, about ${inr(r.cost)}` : `${fmt(Math.round(r.qty))} ${r.unit.toLowerCase()} in stock`}`, v: (r) => (r.kind === 'supply' && r.suggest && can('stores.edit') ? '' : lasts(r)), x: (r) => (r.kind === 'supply' && r.suggest && can('stores.edit') ? '' : verdict(r)), hide: ['suggest'] }, exportName: 'what-to-buy', paginate: false, search: false,
    filters: [{ id: 'need', label: 'Needs buying', test: (r) => r.suggest > 0 }],
    columns: [
      { key: 'name', label: 'Item', render: (r) => html`<b>${r.name}</b><div class="small muted">${r.group}</div>` },
      { key: 'qty', label: 'In stock', num: true, render: (r) => `${fmt(r.qty)} ${r.unit}` },
      { key: 'perDay', label: 'Used a day', num: true, render: (r) => html`${fmt(r.perDay)}${r.trend !== null && Math.abs(r.trend) >= 5 ? html`<div class="small muted">${r.trend > 0 ? 'up' : 'down'} ${Math.abs(r.trend)}%</div>` : ''}` },
      { key: 'daysLeft', label: 'Lasts', num: true, sort: (r) => r.daysLeft ?? 9999, render: lasts },
      { key: 'verdict', label: 'What to do', sort: (r) => RANK[r.verdict], render: verdict },
      { key: 'suggest', label: 'Suggested order', num: true, render: (r) => (r.suggest ? html`<b>${fmt(r.suggest)} ${r.unit}</b><div class="small muted">about ${inr(r.cost)}</div>` : '-') },
      { key: 'supplier', label: 'Last supplier', render: (r) => html`${r.supplier || '-'}` },
      ...(can('stores.edit') ? [{ key: 'id', label: '', sort: false, csv: () => '', render: (r) => (r.kind === 'supply' && r.suggest ? html`<a class="btn sm" href="#/stores?new=buy&item=${r.id}&qty=${r.suggest}">Received</a>` : '') }] : []),
    ] });
  mountTable(el.querySelector('#ply'), { rows: d.sheets.sort(byNeed), phone: { t: (r) => r.name.replace(' plywood', ''), s: (r) => (r.suggest ? `Make ${fmt(r.suggest)} sheets` : `${fmt(r.sold30)} sold in 30 days`), v: (r) => `${fmt(r.qty)} sheets`, x: 'verdict', hide: ['qty'] }, exportName: 'plywood-review', paginate: false, search: false,
    filters: [{ id: 'make', label: 'Make more', test: (r) => r.verdict === 'Make more' }, { id: 'dead', label: 'Not selling', test: (r) => r.verdict === 'No sales in 90 days' }],
    columns: [
      { key: 'name', label: 'Plywood', render: (r) => html`<b>${r.name}</b><div class="small muted">${r.size}</div>` },
      { key: 'qty', label: 'Sheets', num: true, render: (r) => fmt(r.qty) }, { key: 'sqft', label: 'Sq ft', num: true, render: (r) => fmt(r.sqft) },
      { key: 'sold30', label: 'Sold, 30 days', num: true, render: (r) => fmt(r.sold30) }, { key: 'daysLeft', label: 'Lasts', num: true, sort: (r) => r.daysLeft ?? 9999, render: (r) => (r.daysLeft === null ? '-' : lasts(r)) },
      { key: 'verdict', label: 'What to do', sort: (r) => RANK[r.verdict], render: verdict },
      { key: 'suggest', label: 'Make', num: true, render: (r) => (r.suggest ? html`<b>${fmt(r.suggest)}</b>` : '-') },
    ] });
}
