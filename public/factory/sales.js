// Sales Entry, with the same columns as the Google Sheet, and the bill for what really goes on the truck.
import { $, $$, html, raw, ic, fmt, rs, short, api, toast, busy, panel, field, sel, steps, dmy, mm, plural, metres, sqm, sqft, weekday, num, csvFile } from './ui.js';
import { me, render, action, refreshMe } from './app.js';
import { range, periods, wire } from './finance.js';
import { board, opt, what, kind } from './production.js';
import { forBill, show, print, sheet } from './slips.js';
import { openBill } from './orders.js';

let who = '';
const HEAD = ['No', 'DC No', 'Inv No', 'Order No', 'Date', 'Day', 'Party Name', 'Thickness', 'Item', 'Grade', 'Face', 'Brand', 'Length', 'Width', 'Sheets', 'Total Sq.Mtr', 'BA', 'GST', 'Amount', 'Vehicle Number', 'Driver', 'Month'];
const row = (b, l, i, no) => { const [L, W] = metres(l.size); return [no, b.dc, b.inv, b.order, b.date.split('-').reverse().join('/'), dmy(b.date, { weekday: 'short' }), b.party, l.th, l.item, l.grade, l.face, l.brand, L, W, l.n, Math.round(sqm(l.size) * l.n * 100) / 100, i ? '' : b.total || '', i ? '' : b.total ? b.gst : '', l.amt || (i || !b.total ? '' : b.total - b.gst), b.vehicle, b.driver, dmy(b.date, { month: 'short' })]; };
export async function sales(el, ok) {
  const r = range(), x = await api(`/bills?from=${r[0]}&to=${r[1]}`); if (!ok()) return; const parties = [...new Set(x.bills.map((b) => b.party))].sort(), B = x.bills.filter((b) => !who || b.party === who), sum = (f) => B.reduce((t, b) => t + f(b), 0);
  const rows = []; [...B].reverse().forEach((b) => b.lines.forEach((l, i) => rows.push([b.key, row(b, l, i, rows.length + 1)]))); const top = rows.slice(-400).reverse();
  el.innerHTML = String(html`${periods(r)}<div class="stats"><div class="stat"><strong>${fmt(B.length)}</strong><span>sales</span></div><div class="stat"><strong>${fmt(sum((b) => b.n))}</strong><span>sheets</span></div><div class="stat"><strong>${short(sum((b) => b.total))}</strong><span>billed with GST</span></div><div class="stat"><strong>${short(sum((b) => b.gst))}</strong><span>GST in it</span></div></div>
    <div class="acts" style="align-items:end"><div style="flex:1;min-width:200px;max-width:360px">${sel('Party', 'who', parties, who, 'All parties')}</div><button class="btn" id="pr">${ic('printer', 'sm')}Print</button><button class="btn" id="xl">${ic('download', 'sm')}Excel file</button></div>
    ${top.length ? html`<div class="scroll" style="margin-top:18px;max-height:70vh"><table class="tb"><thead><tr>${HEAD.map((h, i) => html`<th class="${i < 12 || i > 18 ? 'l' : ''}">${h}</th>`)}</tr></thead><tbody>${top.map(([k, c]) => html`<tr data-b="${k}">${c.map((v, i) => html`<td class="${i < 12 || i > 18 ? 'l' : ''}">${i >= 16 && i <= 18 && v !== '' ? rs(v) : i === 14 || i === 15 ? fmt(v) : v}</td>`)}</tr>`)}</tbody></table></div><p class="t2" style="margin-top:12px">${rows.length > 400 ? `Showing the newest 400 of ${fmt(rows.length)} lines. The Excel file has all of them. ` : ''}BA is the bill amount with GST. Tap a line for its challan and bill.</p>` : html`<div class="empty"><b>No sales in these days</b>Choose other dates, or press New sale.</div>`}`);
  wire(el); action('New sale', 'plus', () => pickOrder()); $('[name=who]', el).onchange = (e) => { who = e.target.value; render(); }; $$('[data-b]', el).forEach((t) => { t.onclick = () => openBill(x.bills.find((b) => b.key === t.dataset.b)); });
  const all = rows.map((y) => y[1]); $('#xl').onclick = () => { csvFile(`raajply-sales-${r[0]}-to-${r[1]}`, [HEAD, ...all]); toast(`${plural(all.length, 'line')} saved to a file`); };
  $('#pr').onclick = () => print([sheet('Sales Entry', `${who || 'All parties'}, ${dmy(r[0])} to ${dmy(r[1])}`, ['DC No', 'Inv No', 'Order', 'Date', 'Party Name', 'Item', 'Description', 'Size', 'Sheets', 'BA', 'GST', 'Amount', 'Vehicle'], all.map((c) => [c[1], c[2], c[3], c[4], c[6], `${c[8]} ${c[7]}`, [c[9], c[10], c[11]].filter(Boolean).join(', '), `${c[12]}×${c[13]}`, fmt(c[14]), c[16] === '' ? '' : rs(c[16]), c[17] === '' ? '' : rs(c[17]), c[18] === '' ? '' : rs(c[18]), c[19]]), true)]);
}
/** Which order is this delivery for? */
async function pickOrder() {
  steps('New sale', [{ key: 'party', title: 'Who is it for?', options: opt(me.lists.party), wide: true }], async ({ party }, p) => {
    const open = (await api('/orders')).filter((o) => o.party === party && o.status !== 'Delivered'); const go = (o) => { p.close(); saleForm({ order: o, party }); }; if (!open.length) return go(null);
    p.set('For which order?', html`<div class="list">${open.map((o) => html`<button class="li" data-o="${o.key}"><div><b>Order ${o.no}, ${dmy(o.date)}</b><small>${fmt(o.left)} of ${fmt(o.n)} sheets still to deliver</small></div>${ic('chevronRight', 'sm')}</button>`)}<button class="li" data-o=""><div><b>No order</b><small>Write the items here</small></div>${ic('chevronRight', 'sm')}</button></div>`);
    $$('[data-o]', p.el).forEach((b) => { b.onclick = () => go(open.find((o) => o.key === b.dataset.o) || null); });
  });
}
export async function saleForm({ order = null, party = '', old = null } = {}) {
  party = order?.party || old?.party || party; let x; try { x = await api(`/bill/new?party=${encodeURIComponent(party)}`); } catch (e) { return toast(e.message); }
  const key = (l) => [l.item, l.th, l.size, l.grade, l.face, l.brand].join('|'), rate = (l) => x.rates[`${l.item}|${l.th}`]?.rate || '', stock = (l) => x.stock[`${l.item}|${l.th}|${l.size}`];
  const was = {}; for (const l of old?.lines || []) (was[key(l)] ||= []).push(l);
  const mk = (l, n, o) => ({ ...l, n, rate: o?.rate ?? rate(l), amt: o?.amt ?? '' });
  const L = order ? order.lines.map((l) => { const o = was[key(l)]?.shift(), can = l.left + (o?.n || 0), st = stock(l); return { ...mk(l, o?.n ?? (st?.counted ? Math.max(0, Math.min(can, st.n)) : can), o), can, total: l.n }; }).filter((l) => l.can > 0) : (old?.lines || []).map((l) => mk(l, l.n, l));
  const v = { date: old?.date || me.today, dc: old?.dc || x.dc, inv: old?.inv || '', vehicle: old?.vehicle || '', driver: old?.driver || '', phone: old?.phone || '', note: old?.note || '', gstRate: old?.gstRate ?? 18 };
  const auto = (l) => { l.amt = l.rate && l.n ? Math.round(sqft(l.size) * l.n * num(l.rate) * 100) / 100 : ''; }; L.forEach((l) => { if (l.amt === '') auto(l); });
  const p = panel(old ? `Correct challan ${old.dc}` : `New sale, ${party}`, '', { wide: true }); $('.x', p.el);
  const sums = () => { const go = L.filter((l) => num(l.n) > 0), tax = Math.round(go.reduce((t, l) => t + num(l.amt), 0) * 100) / 100, total = Math.round(tax * (1 + num(v.gstRate) / 100)); return { go, n: go.reduce((t, l) => t + num(l.n), 0), tax, gst: total - tax, total, left: order ? L.reduce((t, l) => t + Math.max(0, l.can - num(l.n)), 0) : 0 }; };
  const tot = () => { const s = sums(); $('#tt', p.el).innerHTML = String(html`<div><strong>${fmt(s.n)}</strong>sheets going now</div>${order ? html`<div><strong class="${s.left ? 'late' : ''}">${fmt(s.left)}</strong>stay on the order</div>` : ''}<div><strong>${rs(s.tax)}</strong>before GST</div><div><strong>${rs(s.gst)}</strong>GST</div><div><strong>${rs(s.total)}</strong>bill amount</div>`); };
  function draw() {
    p.set(old ? `Correct challan ${old.dc}` : `New sale, ${party}`, html`${order ? html`<p class="t2">Order ${order.no} of ${dmy(order.date)}: ${fmt(order.n)} sheets ordered. Write what goes on this truck. The rest stays on the order, and the bill does not mention it.</p>` : ''}
      <form autocomplete="off"><div class="grid">${field('Date', 'date', `type="date" max="${me.today}" required`, v.date)}${field('DC No', 'dc', 'inputmode="numeric" required maxlength="8"', v.dc)}${field('Inv No', 'inv', 'maxlength="20"', v.inv)}${field('Vehicle number', 'vehicle', 'required maxlength="20" list="vh"', v.vehicle)}<div class="w2">${field('Driver', 'driver', 'maxlength="60"', v.driver)}</div>${field('Driver’s phone', 'phone', 'inputmode="tel" maxlength="15"', v.phone)}${field('GST %', 'gstRate', 'inputmode="decimal" required', v.gstRate)}</div><datalist id="vh">${me.lists.vehicle.map((c) => html`<option value="${c}">`)}</datalist>
      <div class="rows">${L.map((l, i) => { const st = stock(l); return html`<div class="rw bl" data-i="${i}"><div class="nm"><b>${what(l)}</b><small>${kind(l)}</small>${order ? html`<small>Ordered ${fmt(l.total)}, left ${fmt(l.can)}</small>` : ''}${st?.counted ? html`<small class="s"></small>` : ''}</div>${field('Sheets now', 'n', 'inputmode="numeric"', l.n)}${field('Rate per sq.ft', 'rate', 'inputmode="decimal"', l.rate)}${field('Amount (₹)', 'amt', 'inputmode="decimal"', l.amt)}${order ? html`<span></span>` : html`<button type="button" class="ib" data-x="${i}" aria-label="Remove ${what(l)}">${ic('x', 'sm')}</button>`}</div>`; })}</div>
      ${order ? '' : html`<button type="button" class="btn full" id="more" style="margin-top:16px">${ic('plus', 'sm')}Add item</button>`}${field('Note on the bill, if any', 'note', 'maxlength="200"', v.note)}
      <div class="tots"><div id="tt" style="display:contents"></div><button class="btn dark big">${old ? 'Save correction' : 'Save and make all slips'}</button></div></form>`);
    const f = $('form', p.el), keep = () => { for (const k of Object.keys(v)) v[k] = f[k].value; };
    const check = (r, l) => { const s = $('.s', r), st = stock(l); if (s) { const over = num(l.n) > st.n; s.textContent = `${fmt(Math.max(0, st.n))} in the godown`; s.className = `s ${over ? 'late' : ''}`; } const n = $('[name=n]', r); n.style.borderColor = order && num(l.n) > l.can ? 'var(--late)' : ''; };
    $$('[data-i]', f).forEach((r) => { const l = L[r.dataset.i], q = (k) => $(`[name=${k}]`, r); check(r, l); q('n').oninput = q('rate').oninput = () => { l.n = q('n').value; l.rate = q('rate').value; auto(l); q('amt').value = l.amt; check(r, l); tot(); }; q('amt').oninput = () => { l.amt = q('amt').value; const ft = sqft(l.size) * num(l.n); l.rate = ft ? Math.round((num(l.amt) / ft) * 100) / 100 : ''; q('rate').value = l.rate; tot(); }; });
    f.gstRate.oninput = () => { v.gstRate = f.gstRate.value; tot(); }; tot();
    if ($('#more', f)) $('#more', f).onclick = () => { keep(); steps('Add item', board('order'), (l, q) => { q.close(); const y = mk(l, l.n); auto(y); L.push(y); draw(); }); }; $$('[data-x]', f).forEach((b) => { b.onclick = () => { keep(); L.splice(b.dataset.x, 1); draw(); }; });
    f.onsubmit = (e) => { e.preventDefault(); keep(); const s = sums(); if (!s.go.length) return toast('Write how many sheets go now'); const no = s.go.find((l) => !num(l.amt)); if (no) return toast(`Write the rate or amount of ${what(no)}`);
      busy($('.tots .btn', f), async () => { const r = await api('/sales', { ...v, id: old?.id, orderKey: order?.key || '', party, lines: s.go.map((l) => ({ item: l.item, th: l.th, size: l.size, grade: l.grade, face: l.face, brand: l.brand, n: num(l.n), amt: num(l.amt) })) }); p.close(); toast(s.left ? `Bill saved. ${plural(s.left, 'sheet')} still to deliver.` : 'Bill saved'); await refreshMe(); await render();
        const b = (await api(`/bills?from=${v.date}&to=${v.date}`)).bills.find((y) => y.key === r.key); if (b) show(`Challan ${b.dc}, ${b.party}`, forBill(b)); }); };
  }
  draw(); if (!order && !old) $('#more', p.el).click();
}
export { weekday, mm, raw };
