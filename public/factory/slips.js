// The factory's paper formats, laid out as in the Google Sheet, filled in by themselves and ready to print.
import { $, $$, html, raw, ic, fmt, panel, dmy, lw, metres, weekday, num } from './ui.js';
import { me } from './app.js';

const two = (n) => String(n).padStart(2, '0'), day = (d) => (d ? d.split('-').reverse().join('/') : ''), total = (l) => l.reduce((t, x) => t + (x.n || 0), 0), n0 = (x) => (x ? fmt(x) : '');
const om = (c = '') => raw(`<img class="om ${c}" src="/factory/img/${c === 'bk' ? 'om-black' : 'om'}.png" alt="">`);
/** At least `min` lines, empty ones to write on. */
const fill = (l, min, f) => Array.from({ length: Math.max(min, l.length) }, (_, i) => f(l[i] || {}, i));
const cols = (...w) => html`<colgroup>${w.map((x) => html`<col style="width:${x}%">`)}</colgroup>`;
const page = (size, body) => html`<article class="slip ${size}">${body}</article>`;
const grade = (item) => /BWP|BWR|MR/i.exec(item || '')?.[0].toUpperCase() || '';
const line = (l, i, size) => html`<tr><td>${two(i + 1)}</td><td>${l.th}</td><td>${l.item}</td><td>${l.grade}</td><td>${l.face}</td><td>${l.brand}</td><td>${size[0]}</td><td>${size[1]}</td><td>${n0(l.n)}</td></tr>`;
const nine = (l, min, size) => html`<tr class="c"><td rowspan="2">No</td><td rowspan="2">Thickness</td><td rowspan="2">Item</td><td colspan="3">Description</td><td rowspan="2">Length</td><td rowspan="2">Width</td><td>Sheets</td></tr><tr class="c"><td>Grade</td><td>Face</td><td>Brand</td><td><b>${n0(total(l))}</b></td></tr>${fill(l, min, (x, i) => line(x, i, x.size ? size(x.size) : ['', '']))}`;
const COL9 = cols(6.5, 13.5, 16, 13, 11, 10, 10, 9, 11);

export const orderSlip = (o) => page('a5', html`<div class="sh">${om()}<h1 class="blue">Order Slip</h1><span>Order No :</span><b class="blue no">${o.no}</b></div><table class="g">${COL9}<tr><td colspan="3" class="rt">Party Name :</td><td colspan="6" class="lt"><b>${o.party}</b></td></tr><tr><td colspan="3" class="rt">Order Date :</td><td colspan="6" class="lt"><b>${day(o.date)}</b></td></tr><tr><td colspan="3" class="rt">Remarks :</td><td colspan="6" class="lt"><b>${[(o.press || []).map((x) => x.replace(' Delight', '')).join(' & ') + ((o.press || []).length ? ' Delight' : ''), o.note].filter(Boolean).join('. ')}</b></td></tr>${nine(o.lines, 14, lw)}</table><footer><span>${new Date().toLocaleString('en-IN')}</span></footer>`);
export const challan = (b) => page('a5', html`<div class="sh"><h1 class="red">Delivery Challan</h1>${om('bk')}<span>DC No :</span><b class="red no">${b.dc}</b></div><table class="g">${COL9}<tr><td colspan="3" class="rt">Party Name</td><td colspan="6" class="lt"><b>${b.party}</b></td></tr><tr><td colspan="3" class="rt">Date</td><td colspan="6" class="lt"><b>${day(b.date)}</b></td></tr>${nine(b.lines, 14, metres)}</table>${b.vehicle || b.driver ? html`<p class="veh">${[b.vehicle && `Vehicle: ${b.vehicle}`, b.driver && `Driver: ${b.driver}${b.phone ? `, ${b.phone}` : ''}`].filter(Boolean).join('     ')}</p>` : ''}<footer><span>Prepared By</span><span>Authorised Signatory</span><span>Customer Signature</span></footer>`);
const halfSlip = (x) => html`<table class="g gs">${cols(12, 20, 13, 13, 12, 10, 9, 11)}<tr><td colspan="2" class="rt b">Date :</td><td colspan="2" class="lt">${day(x.date)}</td><td colspan="2" class="rt b">Order No :</td><td colspan="2" class="lt">${x.order}</td></tr><tr><td colspan="2" class="rt b">Party Name :</td><td colspan="6" class="lt">${x.party}</td></tr><tr><td colspan="2" class="rt b">Vehicle No :</td><td colspan="6" class="lt">${x.vehicle}</td></tr>
  <tr class="c b"><td rowspan="2">Thickness</td><td rowspan="2">Item Name</td><td colspan="3">Description</td><td rowspan="2">Length</td><td rowspan="2">Width</td><td>Sheets</td></tr><tr class="c b"><td>Grade</td><td>Face</td><td>Brand</td><td>${n0(total(x.lines))}</td></tr>${fill(x.lines, 10, (l) => { const s = l.size ? lw(l.size) : ['', '']; return html`<tr><td>${l.th}</td><td>${l.item}</td><td>${l.grade}</td><td>${l.face}</td><td>${l.brand}</td><td>${s[0]}</td><td>${s[1]}</td><td>${n0(l.n)}</td></tr>`; })}</table><p class="sg">SIGNATURE :</p>`;
export const godownSlip = (x) => page('a4 duo2', html`${halfSlip(x)}${halfSlip(x)}`);
export const bill = (b) => { const c = me.company || {}; return page('a4', html`<div class="bh"><div>${om()}</div><div><h1>${c.name || 'Raajply'}</h1>${c.address ? html`<p>${c.address}</p>` : ''}<p>${[c.gstin && `GSTIN: ${c.gstin}`, c.phone && `Phone: ${c.phone}`].filter(Boolean).join('     ')}</p></div><h2>Bill</h2></div>
  <table class="g meta">${cols(16, 40, 18, 26)}<tr><td>Party Name</td><td><b>${b.party}</b></td><td>Date</td><td><b>${day(b.date)}</b></td></tr><tr><td>Invoice No</td><td><b>${b.inv}</b></td><td>DC No</td><td><b>${b.dc}</b></td></tr><tr><td>Vehicle No</td><td><b>${b.vehicle}</b></td><td>Driver</td><td><b>${[b.driver, b.phone].filter(Boolean).join(', ')}</b></td></tr></table>
  <table class="g" style="margin-top:5mm">${cols(4.5, 10.5, 13, 10.5, 8, 7.5, 7.5, 7, 7.5, 9, 15)}<tr class="c b"><td>No</td><td>Thickness</td><td>Item</td><td>Grade</td><td>Face</td><td>Brand</td><td>Length</td><td>Width</td><td>Sheets</td><td>Rate / sq.ft</td><td>Amount</td></tr>${fill(b.lines, 12, (l, i) => { const s = l.size ? metres(l.size) : ['', '']; return html`<tr><td>${l.item ? i + 1 : ''}</td><td>${l.th}</td><td>${l.item}</td><td>${l.grade}</td><td>${l.face}</td><td>${l.brand}</td><td>${s[0]}</td><td>${s[1]}</td><td>${n0(l.n)}</td><td class="rt">${l.rate ? money(l.rate) : ''}</td><td class="rt">${l.amt ? money(l.amt) : ''}</td></tr>`; })}
  <tr><td colspan="8" class="rt b">Total</td><td class="b">${n0(total(b.lines))}</td><td></td><td class="rt b">${b.total ? money(b.taxable ?? b.total - b.gst) : ''}</td></tr><tr><td colspan="10" class="rt b">GST${b.gstRate != null ? ` ${b.gstRate}%` : ''}</td><td class="rt b">${b.total ? money(b.gst) : ''}</td></tr><tr class="big"><td colspan="10" class="rt b">Bill amount with GST</td><td class="rt b">${b.total ? `₹${money(b.total)}` : ''}</td></tr></table>${b.note ? html`<p class="veh">${b.note}</p>` : ''}<footer><span>Prepared By</span><span>Authorised Signatory</span><span>Customer Signature</span></footer>`); };
const money = (n) => Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/* ---------- press ---------- */
const kind = (l) => (l.item ? l.kind || 'MAT' : ''), eight = (l, i) => { const s = l.size ? lw(l.size) : ['', '']; return html`<td>${two(i + 1)}</td><td>${l.th}</td><td>${l.item}</td><td>${l.grade}</td><td>${kind(l)}</td><td>${s[0]}</td><td>${s[1]}</td><td>${n0(l.n)}</td>`; };
const H8 = html`<td>Sl.No</td><td>Thickness</td><td>Item</td><td>Grade</td><td><small>MAT / REFACE</small></td><td>L</td><td>W</td><td>No of Sheets</td>`;
function summary(l) { const o = {}; for (const x of l) { const k = [x.th, x.item, x.grade, kind(x), x.size].join('|'); (o[k] ||= { ...x, n: 0 }).n += x.n || 0; } return Object.values(o); }
const headP = (d) => html`<div class="ph3"><div><p>Date: <b>${day(d.date)}</b></p><p>Day: <b>${d.date ? weekday(d.date) : ''}</b></p></div><div>${om()}<h2>Production Sheet</h2></div><div><p>Contract: <b>${d.team}</b></p><p>Day / Night: <b>${d.shift}</b></p></div></div>`;
const raws = (names, d) => html`<table class="g ar"><tr class="c b"><td>Item</td><td>Quantity</td></tr>${names.map((x) => html`<tr><td>${x}</td><td>${d.raw?.[x]}</td></tr>`)}</table>`;
const sign = (t, who, name = '') => html`<div class="sign"><b>${t}</b><p>SIGN:</p><i></i><small>( ${who} )</small>${name}</div>`;
export const RAW15 = ['FACE VENEER', 'CORE VENEER', 'WOOD RESIN', 'MAIDA / TSP', 'MR 201G / MELAMINE'], RAW10 = ['FACE VENEER', 'MR 201G / MELAMINE', 'WOOD RESIN', 'MAIDA / TSP'];
/** 15 Delight has 56 lines: two A4 sheets, the summary beside the first half and the wood guide beside the second. */
export function press15(d) {
  const PER = 28, l = d.lines || [], pages = Math.max(2, Math.ceil(l.length / PER)), S = summary(l);
  return Array.from({ length: pages }, (_, p) => page('a4l', html`${headP(d)}<div class="lr"><table class="g sm">${cols(6, 10, 15, 11, 9, 6, 6, 9, 9, 10, 9, 10)}<tr class="c b">${H8}<td>Loading Time</td><td>Unloading Time</td><td>Temp.</td><td>Pressure</td></tr>${Array.from({ length: PER }, (_, i) => { const x = l[p * PER + i] || {}; return html`<tr>${eight(x, p * PER + i)}<td>${x.load}</td><td>${x.unload}</td><td>${x.temp}</td><td>${x.pressure}</td></tr>`; })}</table>
    <div>${p === 0 ? html`<h3>PRODUCTION SUMMARY</h3><table class="g sm">${cols(9, 14, 22, 16, 13, 7, 7, 12)}<tr class="c b">${H8}</tr>${fill(S, 8, (x, i) => html`<tr>${eight(x, i)}</tr>`)}<tr><td colspan="7" class="rt b">TOTAL:</td><td class="b">${n0(total(l))}</td></tr></table>
      <div class="lr half"><div><h3>CONSUMPTION OF RAW MATERIALS</h3>${raws(RAW15, d)}<h3>LABOUR DESCRIPTION:</h3><table class="g ar"><tr><td><b>NO Of Employees Engaged</b></td><td>${n0(d.employees)}</td></tr><tr><td></td><td></td></tr></table></div><div><p>DATE : ${day(d.date)}</p><p>DAY : ${d.date ? weekday(d.date) : ''}</p>${sign('PREPARED BY:', 'PRODUCTION SUPERVISOR')}${sign('CHECKED BY:', 'PRODUCTION MANAGER')}</div></div>` : p === 1 ? html`<table class="g sm ar guide">${cols(24, 22, 54)}<tr class="c"><td>GRADE</td><td>ITEM</td><td>PRODUCT DESCRIPTION</td></tr>${(me.guide || []).map((x) => (x ? html`<tr><td><b>${x[0]}</b></td><td><b>${x[1]}</b></td><td>${x[2]}</td></tr>` : html`<tr><td colspan="3"></td></tr>`))}</table>` : ''}</div></div>`));
}
export const press10 = (d) => { const l = d.lines || [], S = summary(l); return page('a4l', html`${headP(d)}<div class="lr p10"><table class="g">${cols(8, 14, 20, 16, 14, 8, 8, 12)}<tr class="c b">${H8}</tr>${fill(l, 10, (x, i) => html`<tr>${eight(x, i)}</tr>`)}</table><div>${sign('PREPARED BY:', 'PRODUCTION SUPERVISOR')}${sign('CHECKED BY:', 'PRODUCTION MANAGER')}</div></div>
  <div class="lr p10" style="margin-top:4mm"><div><h3>PRODUCTION SUMMARY</h3><table class="g">${cols(8, 14, 20, 16, 14, 8, 8, 12)}<tr class="c b">${H8}</tr>${fill(S, 4, (x, i) => html`<tr>${eight(x, i)}</tr>`)}</table></div><div><h3>CONSUMPTION OF RAW MATERIALS</h3>${raws(RAW10, d)}</div></div><table class="g ar emp"><tr><td><b>No Of Employees Engaged</b></td><td>${n0(d.employees)}</td></tr></table>`); };
export const pressSheet = (d) => (/^15/.test(d.shift || '') ? press15(d) : [press10(d)]);

/* ---------- the other sections ---------- */
const headS = (d, t) => html`<div class="ph3"><div><p>Date: <b>${day(d.date)}</b></p><p>Day: <b>${d.date ? weekday(d.date) : ''}</b></p></div><div>${om()}<h2>${t}</h2></div><div><b>${d.name}</b></div></div>`;
const sect = (d, t, head, w, row, min, after = '') => page('a4l', html`${headS(d, t)}<div class="tt"><table class="g sec">${cols(...w)}<tr class="c b">${head.map((x) => html`<td>${x}</td>`)}</tr>${fill(d.lines || [], min, row)}</table><div class="tot"><b>TOTAL:</b> <b>${n0(total(d.lines || []))}</b></div></div>${after}`);
const it = (l) => [l.th, l.item].filter(Boolean).join(' '), sz = (l) => (l.size ? lw(l.size).join(' × ') : '');
const F = {
  finishing: (d) => [sect(d, 'Finishing Report', ['No:', 'Thickness & Item', 'Grade', 'Face', 'Size', 'No.of pieces'], [8, 32, 15, 15, 17, 13], (l, i) => html`<tr><td>${i + 1}</td><td>${it(l)}</td><td>${l.grade}</td><td>${l.face}</td><td>${sz(l)}</td><td>${n0(l.n)}</td></tr>`, 10, html`<div class="ft2">${sign('CHECKED BY:', 'PRODUCTION MANAGER')}<div class="bx"><b>Repair sheets:</b> ${n0(d.repair)}</div></div>`)],
  multi: (d) => [sect(d, 'Multi Section Format', ['No:', 'Thickness', 'Item (Pine/Neem)', 'Size', 'No.of piece'], [10, 28, 28, 18, 16], (l, i) => html`<tr><td>${i + 1}</td><td>${l.th}</td><td>${/pine/i.test(l.item) ? 'Pine' : /neem/i.test(l.item) ? 'Neem' : l.item}</td><td>${sz(l)}</td><td>${n0(l.n)}</td></tr>`, 10)],
  sanding: (d) => [seven(d, 'Sanding Section Format'), sanding2(d)],
  calibration: (d) => [seven(d, 'Calibration Section Format')],
  taping: (d) => [sect(d, 'Face Taping Report', ['No:', 'Type of face', 'Grade', 'Size', 'No.of pieces'], [10, 28, 18, 24, 20], (l, i) => html`<tr class="tall"><td>${i + 1}</td><td>${l.face}</td><td>${l.grade}</td><td>${sz(l)}</td><td>${n0(l.n)}</td></tr>`, 4, sign('CHECKED BY:', 'PRODUCTION MANAGER'))],
  godown: (d) => { const c = d.count || {}; return [page('a4', html`${headS(d, 'Godown Report')}<table class="g gr">${cols(12, 62, 26)}<tr class="b"><td>Sl.No</td><td>Description</td><td></td></tr>${[['No. of employees present', c.employees], ['Sheets Printed', c.printed], ['Sheets Dipped', c.dipped], ['Sheets Drum sanded', c.sanded], ['Sheets Dispatched', c.dispatched]].map(([t, n], i) => html`<tr><td><b>${i + 1}</b></td><td class="lt"><b>${t}</b></td><td>${n || n === 0 ? fmt(n) : ''}</td></tr>`)}</table>`)]; },
};
const seven = (d, t) => sect(d, t, ['No:', 'Thickness & Item', 'Grade', 'MR/BWR/BWP', 'Face', 'Size', 'No.of piece'], [7, 28, 14, 13, 13, 13, 12], (l, i) => html`<tr><td>${i + 1}</td><td>${it(l)}</td><td>${l.grade}</td><td>${grade(l.item)}</td><td>${l.face}</td><td>${sz(l)}</td><td>${n0(l.n)}</td></tr>`, 10, html`<p class="veh"><b>REMARKS:</b> ${d.remarks}</p>`);
function sanding2(d) {
  const l = d.lines || [], of = (f) => { const x = l.filter(f); return [[...new Set(x.map(sz))].join(', '), total(x)]; }, bb = (x) => /^bb/i.test(x.item || ''), mm = (n) => (x) => !bb(x) && parseFloat(x.th) === n;
  const G = [[['6 mm', mm(6)], ['8 mm', mm(8)], ['Block board', bb]], [['12 mm', mm(12)], ['16 mm', mm(16)], ['18 mm', mm(18)]]];
  return page('a4l', html`${headS(d, 'Sanding Section Format')}<div class="tt"><table class="g sec">${cols(10, 40, 28, 22)}<tr class="c b"><td>No:</td><td>Thickness & Item</td><td>Size</td><td>No.of piece</td></tr>${G.map((g, i) => g.map(([t, f], j) => { const [s, n] = of(f); return html`<tr>${j ? '' : html`<td rowspan="3">${i + 1}</td>`}<td>${t}</td><td>${s}</td><td>${n0(n)}</td></tr>`; }))}</table><div class="tot"><b>TOTAL:</b> <b>${n0(total(l))}</b></div></div><p class="veh"><b>REMARKS:</b> ${d.remarks}</p><div class="ft2">${sign('PREPARED BY:', 'PRODUCTION SUPERVISOR')}${sign('CHECKED BY:', 'PRODUCTION MANAGER')}</div>`);
}
export const SECTION = { finishing: 'Finishing', multi: 'Multi section', sanding: 'Sanding', calibration: 'Calibration', taping: 'Face taping', godown: 'Godown report' };
export const sectionSheet = (d) => F[d.type](d);

/** Every format for one order: made from the order, and one challan, bill and godown slip for each delivery. */
export function forOrder(o) {
  const d = { date: me.today, lines: o.lines, team: 'Company', name: '' }, bb = o.lines.filter((l) => /^bb/i.test(l.item)), list = (o.press?.length ? o.press : ['15 Delight', '10 Delight', '7 Delight']), own = o.bills || [], pay = me.role !== 'production';
  return [{ name: 'Order slip', pages: [orderSlip(o)] },
    ...own.slice().reverse().flatMap((b) => [{ name: `Challan ${b.dc}`, pages: [challan(b)] }, ...(pay ? [{ name: `Bill ${b.inv || b.dc}`, pages: [bill(b)] }] : []), { name: `Godown slip ${b.dc}`, pages: [godownSlip({ ...b, order: o.no })] }]),
    ...(own.length ? [] : [{ name: 'Godown slip', pages: [godownSlip({ date: '', order: o.no, party: o.party, vehicle: '', lines: o.lines })] }]),
    ...list.map((p) => ({ name: p, pages: pressSheet({ ...d, shift: `${p} - DAY` }) })),
    { name: 'Finishing', pages: F.finishing(d) }, { name: 'Multi section', pages: F.multi({ ...d, lines: bb }) }, { name: 'Sanding', pages: F.sanding(d) }, { name: 'Calibration', pages: F.calibration(d) }, { name: 'Face taping', pages: F.taping(d) },
    { name: 'Godown report', pages: F.godown({ ...d, count: own.length ? { dispatched: own.reduce((t, b) => t + b.n, 0) } : {} }) }];
}
export const forBill = (b, order = '') => [{ name: `Challan ${b.dc}`, pages: [challan(b)] }, ...(me.role !== 'production' ? [{ name: 'Bill', pages: [bill(b)] }] : []), { name: 'Godown slip', pages: [godownSlip({ ...b, order: b.order || order })] }];
export const blanks = () => { const o = { lines: [], date: '', no: '', party: '', dc: '', inv: '', vehicle: '' }; return [{ name: 'Order slip', pages: [orderSlip(o)] }, { name: 'Delivery challan', pages: [challan(o)] }, { name: 'Godown slip', pages: [godownSlip(o)] }, ...['15 Delight', '10 Delight', '7 Delight'].map((p) => ({ name: p, pages: pressSheet({ lines: [], shift: p }) })), ...Object.keys(F).map((k) => ({ name: SECTION[k], pages: F[k]({ lines: [] }) }))]; };

/** Print these pages and nothing else. */
export async function print(pages) {
  $('#print')?.remove(); const d = document.createElement('div'); d.id = 'print'; d.innerHTML = String(html`${pages}`); document.body.append(d);
  await Promise.all($$('img', d).map((i) => i.decode().catch(() => {}))); window.print();
}
/** Show the formats on screen, one at a time, as they will look on paper. */
export function show(title, groups, start = 0) {
  let k = start; const p = panel(title, '', { wide: true });
  const draw = () => {
    p.set(title, html`<div class="tabs stick" role="group" aria-label="Format">${groups.map((g, i) => html`<button data-k="${i}" aria-pressed="${i === k}">${g.name}</button>`)}</div><div class="papers">${groups[k].pages.map((x) => html`<div class="paper">${x}</div>`)}</div><div class="two pr"><button class="btn" id="all">${ic('printer', 'sm')}Print all ${groups.length}</button><button class="btn dark" id="one">${ic('printer', 'sm')}Print this</button></div>`);
    fit(p.el); $$('[data-k]', p.el).forEach((b) => { b.onclick = () => { k = +b.dataset.k; draw(); }; }); $(`[data-k="${k}"]`, p.el).scrollIntoView({ block: 'nearest', inline: 'center' });
    $('#one', p.el).onclick = () => print(groups[k].pages); $('#all', p.el).onclick = () => print(groups.flatMap((g) => g.pages));
  };
  const again = () => fit(p.el); addEventListener('resize', again); p.el.addEventListener('close', () => removeEventListener('resize', again)); draw(); return p;
}
const fit = (el) => $$('.paper', el).forEach((x) => { const s = $('.slip', x); s.style.zoom = 1; s.style.zoom = Math.min(1.25, x.clientWidth / s.offsetWidth); });
/** Any table as a printed A4 page. */
export const sheet = (title, sub, head, rows, land) => page(`${land ? 'a4l' : 'a4'} long`, html`<div class="bh"><div>${om()}</div><div><h1>${title}</h1><p>${sub}</p></div></div><table class="g plain"><thead><tr class="b">${head.map((h) => html`<td>${h}</td>`)}</tr></thead><tbody>${rows.map((r) => html`<tr>${r.map((c) => html`<td class="${/^[−₹\d,. ]+( Cr| Dr)?$/.test(String(c ?? '')) ? 'rt' : 'lt'}">${c}</td>`)}</tr>`)}</tbody></table>`);
export { num };
