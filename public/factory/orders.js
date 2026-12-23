// Orders, the same page for Production, Finance and Admin: what was ordered, what went, what is left, and every slip.
import { $, $$, html, raw, ic, fmt, rs, api, toast, busy, panel, ask, field, chips, steps, dmy, mm, plural } from './ui.js';
import { me, render, action } from './app.js';
import { board, opt, what, kind } from './production.js';
import { forOrder, forBill, show } from './slips.js';
import { saleForm } from './sales.js';

const STEPS = ['New', 'Making', 'Ready', 'Delivered'], PRESS = ['15 Delight', '10 Delight', '7 Delight']; let step = 'New', by = 'orders', find = '';
const pay = () => me.role !== 'production', started = (o) => o.source === 'app' || o.done > 0;
const part = (o) => (started(o) && o.left && o.done ? html`<div class="part" role="img" aria-label="${o.done} of ${o.n} delivered"><i style="width:${(o.done / o.n) * 100}%"></i></div><p><b class="late">${plural(o.left, 'sheet')} still to deliver</b> <span class="t2">${fmt(o.done)} of ${fmt(o.n)} sent</span></p>` : '');
const seg = (o) => html`<div class="seg" role="group" aria-label="Where is order ${o.no}?">${STEPS.map((s) => html`<button data-k="${o.key}" data-to="${s}" aria-pressed="${s === o.status}">${s}</button>`)}</div>`;

export async function orders(el, ok) {
  const list = await api('/orders'); if (!ok()) return; const wait = list.filter((o) => o.left && o.done), n = (s) => (s === 'Left' ? wait : list.filter((o) => o.status === s)).length;
  const hit = (o) => `${o.party} ${o.no}`.toLowerCase().includes(find.toLowerCase());
  el.innerHTML = String(html`<div class="chips">${chips('by', [['orders', 'Orders'], ['party', 'Distributors']], by)}</div><label class="find" style="margin:14px 0 6px">${ic('search', 'sm')}<input type="search" id="q" value="${find}" placeholder="Distributor or order number" aria-label="Search"></label><div id="ol"></div>`);
  const draw = () => {
    const box = $('#ol'); if (by === 'party') {
      const P = {}; for (const p of me.lists.party) P[p] = { p, n: 0, left: 0, last: '' }; for (const o of list) { const t = (P[o.party] ||= { p: o.party, n: 0, left: 0, last: '' }); t.n++; if (started(o)) t.left += o.left; if (o.date > t.last) t.last = o.date; }
      const l = Object.values(P).filter((x) => x.p.toLowerCase().includes(find.toLowerCase())).sort((a, b) => b.left - a.left || b.n - a.n || a.p.localeCompare(b.p));
      box.innerHTML = String(l.length ? html`<div class="list" style="border:0">${l.map((x) => html`<button class="li" data-p="${x.p}"><div><b>${x.p}</b><small>${x.n ? `${plural(x.n, 'order')}, last ${dmy(x.last)}` : 'No orders written yet'}</small></div>${x.left ? html`<div class="r"><b class="late">${fmt(x.left)}</b><small>to deliver</small></div>` : ''}${ic('chevronRight', 'sm')}</button>`)}</div>` : html`<div class="empty"><b>Nobody found</b>Try another name.</div>`);
      $$('[data-p]', box).forEach((b) => { b.onclick = () => openParty(b.dataset.p); }); return;
    }
    const see = find ? list.filter(hit) : step === 'Left' ? wait : list.filter((o) => o.status === step);
    box.innerHTML = String(html`${find ? '' : html`<div class="tabs" role="group" aria-label="Order step">${[...STEPS.slice(0, 3), 'Left', 'Delivered'].map((s) => html`<button data-s="${s}" aria-pressed="${s === step}">${s === 'Left' ? 'Part delivered' : s}<small>${n(s)}</small></button>`)}</div>`}
      ${see.map((o) => html`<article class="order"><div class="h"><div><h2>${o.party}</h2><small class="t2">Order ${o.no}, ${dmy(o.date)}${o.source === 'sheet' ? ', from the sheet' : ''}</small></div><b class="num">${plural(o.n, 'sheet')}</b></div>
        <ul>${o.lines.slice(0, 6).map((l) => html`<li><span><b>${what(l)}</b> ${kind(l)}</span><span class="num">${fmt(l.n)}</span></li>`)}${o.lines.length > 6 ? html`<li>and ${o.lines.length - 6} more</li>` : ''}</ul>${part(o)}${o.note ? html`<p class="t2" style="margin-bottom:12px">${o.note}</p>` : ''}${seg(o)}
        <div class="acts"><button class="btn sm" data-o="${o.key}">${ic('file', 'sm')}Open, all slips</button>${pay() && o.status !== 'Delivered' ? html`<button class="btn sm dark" data-b="${o.key}">${ic('truck', 'sm')}Make bill</button>` : ''}</div></article>`)}
      ${see.length ? '' : html`<div class="empty"><b>${find ? 'Nothing found' : { New: 'No new orders', Making: 'Nothing is being made', Ready: 'Nothing is waiting to go', Left: 'No order is waiting for its last sheets', Delivered: 'Nothing marked delivered yet' }[step]}</b>${step === 'New' && !find ? 'Press New order to add one.' : ''}</div>`}`);
    $$('[data-s]', box).forEach((b) => { b.onclick = () => { step = b.dataset.s; draw(); }; }); wireStep(box, list);
    $$('[data-o]', box).forEach((b) => { b.onclick = () => openOrder(list.find((o) => o.key === b.dataset.o)); }); $$('[data-b]', box).forEach((b) => { b.onclick = () => saleForm({ order: list.find((o) => o.key === b.dataset.b) }); });
  };
  draw(); $$('[name=by]', el).forEach((i) => { i.onchange = () => { by = i.value; draw(); }; }); $('#q').oninput = (e) => { find = e.target.value; draw(); }; action('New order', 'plus', () => newOrder());
}
function wireStep(box, list, after = () => {}) {
  $$('[data-to]', box).forEach((b) => { b.onclick = async () => {
    const o = list.find((x) => x.key === b.dataset.k), to = b.dataset.to; if (o.status === to) return; if (o.done >= o.n && o.done) return toast('All its sheets are billed. Remove a bill to open it again.');
    if (to === 'Delivered' && o.left && o.source === 'app' && !(await ask('Did all of it go?', o.done ? `${fmt(o.left)} sheets are still to be delivered. This marks them as gone too, without a bill amount.` : `This marks all ${fmt(o.n)} sheets as gone. If only some went, or Finance makes the bill, use Make bill instead.`, 'All of it went'))) return;
    busy(b, async () => { await api('/orders/status', { key: o.key, status: to }); toast(`Order ${o.no}: ${to}`, async () => { await api('/orders/status', { key: o.key, undo: true }); render(); }); after(); await render(); });
  }; });
}
/** Everything about one order in one place. */
export function openOrder(o) {
  const g = forOrder(o), p = panel(`Order ${o.no}, ${o.party}`, html`<p class="t2">${[dmy(o.date, { day: 'numeric', month: 'long', year: 'numeric' }), (o.press || []).join(' and '), o.note, o.source === 'sheet' && 'From the Google Sheet'].filter(Boolean).join('. ')}</p>
    <div class="stats"><div class="stat"><strong>${fmt(o.n)}</strong><span>sheets ordered</span></div><div class="stat"><strong>${fmt(o.done)}</strong><span>delivered</span></div><div class="stat"><strong class="${o.left && o.done ? 'late' : ''}">${fmt(o.left)}</strong><span>${o.short ? `left, ${fmt(o.short)} not needed any more` : 'still to deliver'}</span></div></div>
    <section style="margin-top:26px"><div class="scroll"><table class="tb"><thead><tr><th class="l">Item</th><th>Ordered</th><th>Sent</th><th>Left</th></tr></thead><tbody>${o.lines.map((l) => html`<tr><td class="l"><b>${what(l)}</b> <span class="t2">${kind(l)}</span></td><td>${fmt(l.n)}</td><td>${fmt(l.done)}</td><td>${fmt(l.left)}</td></tr>`)}</tbody></table></div></section>
    <div class="acts">${pay() && o.status !== 'Delivered' ? html`<button class="btn dark" id="mk">${ic('truck', 'sm')}Make bill</button>` : ''}<button class="btn" id="pa">${ic('printer', 'sm')}Print all slips</button>${o.status !== 'Delivered' && o.done ? html`<button class="btn" id="cl">Close, rest not needed</button>` : ''}${o.short ? html`<button class="btn" id="op">Open it again</button>` : ''}${o.source === 'app' && !o.bills.length && o.status !== 'Delivered' ? html`<button class="btn" id="rm">Remove order</button>` : ''}</div>
    ${o.bills.length ? html`<section><header><h2>Deliveries</h2></header><div class="list">${o.bills.map((b) => html`<button class="li" data-b="${b.key}"><div><b>Challan ${b.dc}, ${plural(b.n, 'sheet')}</b><small>${[dmy(b.date), b.vehicle, b.driver].filter(Boolean).join(', ')}</small></div>${b.total ? html`<b class="num">${rs(b.total)}</b>` : ''}${ic('chevronRight', 'sm')}</button>`)}</div></section>` : ''}
    <section><header><div><h2>All slips</h2><small class="t2">Filled in by themselves from this order</small></div></header><div class="fmts">${g.map((x, i) => html`<button class="tile" data-f="${i}">${x.name}</button>`)}</div></section>`, { wide: true });
  $$('[data-f]', p.el).forEach((b) => { b.onclick = () => show(`Order ${o.no}, ${o.party}`, g, +b.dataset.f); }); $$('[data-b]', p.el).forEach((b) => { b.onclick = () => openBill(o.bills.find((x) => x.key === b.dataset.b), p); });
  $('#pa', p.el).onclick = () => show(`Order ${o.no}, ${o.party}`, g); if ($('#mk', p.el)) $('#mk', p.el).onclick = () => { p.close(); saleForm({ order: o }); };
  if ($('#cl', p.el)) $('#cl', p.el).onclick = async (e) => { const b = e.currentTarget; if (await ask('Close this order?', `The last ${fmt(o.left)} sheets will not be delivered. Nothing is billed for them.`, 'Close order')) busy(b, async () => { await api('/orders/status', { key: o.key, status: 'Closed' }); p.close(); toast('Order closed', async () => { await api('/orders/status', { key: o.key, undo: true }); render(); }); await render(); }); };
  if ($('#op', p.el)) $('#op', p.el).onclick = (e) => busy(e.currentTarget, async () => { await api('/orders/status', { key: o.key, undo: true }); p.close(); toast('Order is open again'); await render(); });
  if ($('#rm', p.el)) $('#rm', p.el).onclick = async (e) => { const b = e.currentTarget; if (await ask('Remove this order?', `Order ${o.no} for ${o.party}.`, 'Remove')) busy(b, async () => { await api('/orders/delete', { key: o.key }); p.close(); toast('Order removed'); await render(); }); };
  return p;
}
/** One delivery with its challan and bill. */
export function openBill(b, under) {
  const p = panel(b.party, html`<p class="t2">${[dmy(b.date), b.dc ? `Challan ${b.dc}` : '', b.inv ? `Invoice ${b.inv}` : '', b.order ? `Order ${b.order}` : '', b.vehicle, b.driver && `Driver ${b.driver}`, b.phone].filter(Boolean).join(', ')}</p>
    <div class="list" style="margin-top:14px">${b.lines.map((l) => html`<div class="li"><div><b>${what(l)}</b><small>${kind(l)}</small></div><div class="r"><b class="num">${fmt(l.n)}</b>${l.amt ? html`<small>${rs(l.amt)}</small>` : ''}</div></div>`)}</div>
    ${b.total ? html`<div class="stats"><div class="stat"><strong>${rs(b.total)}</strong><span>bill with GST</span></div><div class="stat"><strong>${rs(b.gst)}</strong><span>GST in it</span></div></div>` : ''}${b.source === 'sheet' ? html`<p class="t2" style="margin-top:14px">From the Google Sheet. To change it, change it there.</p>` : ''}
    <button class="btn dark full big" id="sl" style="margin-top:20px">${ic('printer', 'sm')}See and print slips</button>${b.own && pay() ? html`<div class="two"><button class="btn" id="ed">${ic('edit', 'sm')}Correct</button><button class="btn" id="rm">Remove</button></div>` : ''}`);
  $('#sl', p.el).onclick = () => show(`Challan ${b.dc}, ${b.party}`, forBill(b)); if (!$('#ed', p.el)) return p;
  $('#ed', p.el).onclick = async () => { p.close(); under?.close(); const o = b.orderKey ? (await api('/orders')).find((x) => x.key === b.orderKey) : null; saleForm({ order: o, old: b }); };
  $('#rm', p.el).onclick = async (e) => { const x = e.currentTarget; if (await ask('Remove this bill?', `Challan ${b.dc} for ${b.party}. The sheets go back into the godown${b.orderKey ? ' and back onto the order' : ''}.`, 'Remove')) busy(x, async () => { await api('/sales/delete', { id: b.id }); p.close(); under?.close(); toast('Bill removed'); await render(); }); };
  return p;
}
export async function openParty(name) {
  let x; try { x = await api(`/party?name=${encodeURIComponent(name)}`); } catch (e) { return toast(e.message); }
  const left = x.orders.filter(started).reduce((t, o) => t + o.left, 0), sent = x.bills.reduce((t, b) => t + b.n, 0), loose = x.bills;
  const p = panel(name, html`<div class="stats" style="margin-top:4px"><div class="stat"><strong>${fmt(x.orders.length)}</strong><span>orders</span></div><div class="stat"><strong>${fmt(sent)}</strong><span>sheets sent</span></div><div class="stat"><strong class="${left ? 'late' : ''}">${fmt(left)}</strong><span>still to deliver</span></div>${pay() ? html`<div class="stat"><strong>${rs(x.bills.reduce((t, b) => t + b.total, 0))}</strong><span>billed</span></div>` : ''}</div>
    <div class="acts"><button class="btn dark" id="no">${ic('plus', 'sm')}New order</button></div>
    <section><header><h2>Orders</h2></header>${x.orders.length ? html`<div class="list">${x.orders.map((o) => html`<button class="li" data-o="${o.key}"><div><b>Order ${o.no}, ${plural(o.n, 'sheet')}</b><small>${dmy(o.date)}, ${o.status}${started(o) && o.left && o.done ? `, ${fmt(o.left)} left` : ''}</small></div>${ic('chevronRight', 'sm')}</button>`)}</div>` : html`<p class="t2">No orders yet.</p>`}</section>
    <section><header><h2>Challans and bills</h2></header>${loose.length ? html`<div class="list">${loose.slice(0, 100).map((b) => html`<button class="li" data-b="${b.key}"><div><b>${b.dc ? `Challan ${b.dc}` : `Order ${b.order}`}, ${plural(b.n, 'sheet')}</b><small>${[dmy(b.date), b.vehicle].filter(Boolean).join(', ')}</small></div>${b.total ? html`<b class="num">${rs(b.total)}</b>` : ''}${ic('chevronRight', 'sm')}</button>`)}</div>` : html`<p class="t2">Nothing sent yet.</p>`}</section>`, { wide: true });
  $('#no', p.el).onclick = () => { p.close(); newOrder(name); }; $$('[data-o]', p.el).forEach((b) => { b.onclick = () => openOrder(x.orders.find((o) => o.key === b.dataset.o)); }); $$('[data-b]', p.el).forEach((b) => { b.onclick = () => openBill(x.bills.find((y) => y.key === b.dataset.b), p); });
}
export function newOrder(who) {
  steps('New order', [{ key: 'party', title: 'Who is it for?', options: opt(me.lists.party), wide: true }], ({ party }, p) => {
    const lines = [], v = { note: '', date: me.today, press: [] };
    const addLine = () => steps('Add item', board('order'), (l, q) => { q.close(); lines.push(l); draw(); });
    const draw = () => {
      p.set(party, html`${lines.length ? html`<div class="list">${lines.map((l, i) => html`<div class="li"><div><b>${what(l)}</b><small>${kind(l)}</small></div><b class="num">${fmt(l.n)}</b><button class="ib" data-x="${i}" aria-label="Remove ${what(l)}">${ic('x', 'sm')}</button></div>`)}</div>` : html`<p class="t2">What do they want?</p>`}
        <button class="btn full" id="more" style="margin-top:16px">${ic('plus', 'sm')}${lines.length ? 'Add another item' : 'Add item'}</button><form>${lines.length ? html`<p class="fl">Which press will make it?</p><div class="chips">${PRESS.map((x) => html`<label class="chip"><input type="checkbox" name="press" value="${x}" ${v.press.includes(x) ? raw('checked') : ''}><span>${x}</span></label>`)}</div>${field('Order date', 'date', `type="date" max="${me.today}" required`, v.date)}${field('Remarks, if any', 'note', 'maxlength="200"', v.note)}<button class="btn dark full big">Save order, ${plural(lines.reduce((t, l) => t + l.n, 0), 'sheet')}</button>` : ''}</form>`);
      const f = $('form', p.el), keep = () => { if (f.date) Object.assign(v, { note: f.note.value, date: f.date.value, press: $$('[name=press]:checked', f).map((i) => i.value) }); };
      $('#more', p.el).onclick = () => { keep(); addLine(); }; $$('[data-x]', p.el).forEach((b) => { b.onclick = () => { keep(); lines.splice(b.dataset.x, 1); draw(); }; });
      f.onsubmit = (e) => { e.preventDefault(); keep(); busy($('.dark', f), async () => { const r = await api('/orders', { party, ...v, lines }); p.close(); step = 'New'; toast(`Order ${r.no} saved. All slips are ready.`); await render(); const o = (await api('/orders')).find((x) => x.key === r.key); if (o) openOrder(o); }); };
    };
    draw(); addLine();
  }, { start: who ? { party: who } : {} });
}
