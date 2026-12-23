// Decisions: orders over the credit limit, damaged stock and count differences.
import { html, ic, inr, inrShort, fmt, date, ts } from '../ui.js';
import { loadDecisions, decide, limitBar, when, shortName } from '../decide.js';
import { setTitle, go } from '../app.js';
import { fold } from '../motion.js';

const kv = (k, v, late) => html`<div class="kv"><span>${k}</span><b class="${late ? 'late' : ''}">${v}</b></div>`;

export async function render(el, { route }) {
  if (route.id) return detail(el, route.id);
  const status = route.query.get('status') || 'Pending';
  const list = await loadDecisions(status === 'all' ? 'all' : status);
  el.innerHTML = String(html`
    <div class="page-head"><h1>Decisions</h1></div>
    <div class="tabs">${[['Pending', 'Waiting'], ['Approved', 'Approved'], ['Rejected', 'Rejected'], ['all', 'All']].map(([k, l]) => html`<a class="tab ${status === k ? 'on' : ''}" href="#/approvals?status=${k}">${l}</a>`)}</div>
    <div class="aprs">${list.length ? list.map(card) : html`<div class="empty">${status === 'Pending' ? 'You have decided everything. New requests show up here.' : 'Nothing here yet.'}</div>`}</div>`);
  el.querySelector('.aprs').onclick = (e) => {
    const b = e.target.closest('[data-dec]'); if (!b) return;
    const box = b.closest('.apr-card'), x = list.find((i) => i.id === box.dataset.card), next = box.nextElementSibling, parent = box.parentElement;
    decide(x, b.dataset.dec, () => { if (parent.isConnected) { const t = document.createElement('div'); t.innerHTML = String(card(x)); parent.insertBefore(t.firstElementChild, next?.isConnected ? next : null); parent.querySelector('.empty')?.remove(); } });
    fold(box, { x: b.dataset.dec === 'approve' ? 60 : -60 }).then(() => { if (parent.isConnected && !parent.querySelector('.apr-card')) parent.innerHTML = '<div class="empty">You have decided everything. New requests show up here.</div>'; });
  };
}
function card(x) {
  return html`<article class="apr-card" data-card="${x.id}"><div class="apr-k"><span>${x.kind}</span><span>${x.by}, ${when(x.ts)}</span></div>
    <a href="#/approvals/${x.id}"><h2>${x.title}</h2></a><p>${x.fact}</p>
    ${x.limit ? limitBar(x) : ''}
    ${x.canDecide ? html`<p class="apr-if">Approve and ${x.yes}. Reject and ${x.no}.</p><div class="two"><button type="button" class="btn big" data-dec="reject">Reject</button><button type="button" class="btn big primary" data-dec="approve">Approve</button></div>`
      : x.status === 'Pending' ? html`<p class="apr-if">Waiting for the Managing Director.</p>` : html`<p class="ok-line">${ic(x.status === 'Approved' ? 'check' : 'x')}${x.status} by ${x.a.decidedByName || 'the MD'}, ${when(x.a.decidedAt)}</p>`}</article>`;
}

async function detail(el, id) {
  const x = (await loadDecisions('all')).find((i) => i.id === id) || (await loadDecisions('Pending')).find((i) => i.id === id);
  if (!x) { el.innerHTML = '<div class="empty">This request was just decided. <a href="#/approvals">See the others</a></div>'; return; }
  setTitle(x.kind);
  const o = x.order, d = o?.distributor, a = x.a, ls = a.detail?.lines;
  el.innerHTML = String(html`<div class="one">
    <div class="one-h"><div><div class="t2">${d ? d.name : x.kind === 'Stock count' ? `${date(a.detail.date)}, counted by ${x.by}` : a.detail?.reason || x.kind}</div>
      ${d ? html`<div class="huge" data-roll="${inrShort(x.after)}"></div><div class="huge-s">if you approve. Their limit is ${inrShort(x.limit)}.</div>` : html`<h1 class="one-t">${x.title}</h1>`}</div>
      ${d ? html`<a class="rnd" href="tel:${d.phone.replace(/\s/g, '')}" aria-label="Call ${d.name}">${ic('phone')}</a>` : ''}</div>
    ${d ? html`${limitBar(x)}<div class="kvs">${kv('Late now', d.overdue ? inrShort(d.overdue) : 'Nothing', d.overdue > 0)}${kv('Owed, not due yet', inrShort(d.outstanding - d.overdue))}${kv(`This order, ${fmt(x.sheets)} sheets`, inrShort(o.grandTotal))}${kv('Usually pays in', d.avgDaysToPay ? `${d.avgDaysToPay} days` : 'Not known yet')}${kv('Taken by', `${o.createdByName}, ${when(o.ts)}`)}
      <a class="kv" href="#/orders/${o.id}"><span>Open order ${o.no}</span>${ic('chevronRight', 'sm')}</a><a class="kv" href="#/distributors/${d.id}"><span>Open their account</span>${ic('chevronRight', 'sm')}</a></div>`
    : ls ? html`<div class="kvs">${ls.map((l) => html`<div class="kv tall"><span>${shortName(l.product)}<small>System ${fmt(l.system)}, counted ${fmt(l.counted)}</small></span><b class="late">${l.diff > 0 ? '+' : '−'}${fmt(Math.abs(l.diff))}</b></div>`)}</div>`
    : html`<div class="kvs">${x.product ? kv('In the godown now', `${fmt(x.product.total)} sheets`) : ''}${a.detail ? kv('Change', `${a.detail.qty > 0 ? '+' : '−'}${fmt(Math.abs(a.detail.qty))} sheets`, a.detail.qty < 0) : ''}${x.product ? kv('Value at list price', inr(Math.abs(a.detail.qty) * x.product.rate * (x.product.sqftPerSheet || 1))) : ''}${kv('Reason', a.detail?.reason || '')}${kv('Asked by', `${x.by}, ${when(x.ts)}`)}</div>`}
    <div class="one-f">${x.canDecide ? html`<p>Approve and ${x.yes}. Reject and ${x.no}.</p><div class="two"><button type="button" class="btn big" data-dec="reject">Reject</button><button type="button" class="btn big primary" data-dec="approve">Approve</button></div>` : html`<p class="ok-line">${x.status === 'Pending' ? 'Waiting for the Managing Director' : `${x.status} by ${a.decidedByName || 'the MD'}, ${ts(a.decidedAt)}`}</p>`}</div></div>`);
  el.querySelectorAll('[data-dec]').forEach((b) => { b.onclick = () => { decide(x, b.dataset.dec, () => { if (location.hash.startsWith('#/approvals')) go(`#/approvals/${x.id}`); }); go('#/approvals'); }; });
}
