// The MD's figures: twelve weeks at a glance, and who owes what.
import { get } from '../api.js';
import { html, raw, ic, inrShort, fmt } from '../ui.js';
import { mountMetrics, owes, h2, line } from './home.js';
import { hbar } from '../charts.js';

export async function render(el) {
  const [d, ds] = await Promise.all([get('/api/dashboard'), get('/api/distributors')]);
  const list = ds.filter((x) => x.outstanding > 0).sort((a, b) => b.outstanding - a.outstanding), all = list.reduce((a, x) => a + x.outstanding, 0);
  el.innerHTML = String(html`<div class="page-head"><h1>Business</h1></div>
    <div class="split wide-l"><section data-metrics></section>
      <section>${h2('Who owes us', inrShort(all))}${owes(list)}</section></div>
    <div class="split"><section>${h2('This month')}<div class="kvs">${d.kpis.map((k) => line(k.label, k.unit === '₹' ? inrShort(k.value) : `${fmt(k.value)}${k.unit === '%' ? '%' : k.unit ? ` ${k.unit}` : ''}`, k.href || '#/reports'))}${d.strip.map((s) => line(s.label, s.unit === '₹' ? inrShort(s.value) : `${fmt(s.value)}${s.unit ? ` ${s.unit}` : ''}`, s.href))}</div></section>
      <section>${d.yieldBySpecies ? html`${h2('Recovery by wood', 'Target 75%')}<div class="chart">${raw(hbar({ items: d.yieldBySpecies.map((x) => ({ label: x.name, value: x.value })), max: 100, format: (v) => `${fmt(v)}%` }))}</div>` : ''}
        <div class="kvs" style="margin-top:18px">${[['Sales report', '#/reports?tab=sales'], ['Production report', '#/reports?tab=production'], ['Profit and loss', '#/finance?tab=pnl'], ['Cash and bank', '#/finance?tab=cashbank']].map(([t, h]) => html`<a class="kv" href="${h}"><span>${t}</span>${ic('chevronRight', 'sm')}</a>`)}</div></section></div>`);
  mountMetrics(el.querySelector('[data-metrics]'), d);
}
