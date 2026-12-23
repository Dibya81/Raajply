// Scan a log, a stack or a truck slip: one scan opens the record and can update it.
import { get, post } from '../api.js';
import { html, raw, ic, fmt, date, pill, tabs, toast, inr } from '../ui.js';
import { can, masters, go, refreshBadges } from '../app.js';
import { drawCodes, startCamera } from '../qr.js';
import { sfx } from '../sound.js';

const BAYS = ['Bay A', 'Bay B', 'Bay C', 'Bay D'];
const RACKS = ['Rack 1', 'Rack 2', 'Rack 3', 'Rack 4', 'Loading area'];

export async function render(el, { route }) {
  const tab = route.query.get('tab') === 'tags' ? 'tags' : 'scan';
  el.innerHTML = String(html`
    <div class="page-head"><div><h1>Scan a tag</h1><div class="sub">Point the camera at a log, a stack or a truck slip instead of writing its number</div></div>
      <div class="actions">${tab === 'tags' ? html`<button class="btn" data-print>${ic('printer', 'sm')} Print tags</button>` : ''}</div></div>
    ${tabs([{ id: 'scan', label: 'Scan', icon: 'scan' }, { id: 'tags', label: 'Stack tags', icon: 'tag' }], tab, '#/scan')}<div id="sb"></div>`);
  const body = el.querySelector('#sb');
  return tab === 'tags' ? stackTags(body) : scanner(body, route.query.get('code'));
}

async function stackTags(el) {
  const m = await masters();
  const rows = m.products.filter((p) => p.unit === 'Sheet');
  el.innerHTML = String(html`<div class="card"><div class="card-h"><div><h3>One tag for each stack</h3><div class="sub">Log tags are printed from the truck entry in Logs in</div></div></div><div class="card-b"><div class="tags-grid">${rows.map((p) => html`<div class="log-tag stack-tag"><div class="lt-sp">${p.category}</div><div class="lt-id">${p.sku}</div><span class="lt-qr" data-qr="${p.sku}"></span><div class="small">${p.name}</div><div class="small muted">${p.size}</div></div>`)}</div></div></div>`);
  await drawCodes(el);
}

function scanner(el, first) {
  const basket = new Map(); // logs collected for one peeling batch
  el.innerHTML = String(html`<div class="scan-grid">
    <div class="card"><div class="card-b">
      <div class="scan-view" id="view"><video id="cam" playsinline muted></video><div class="scan-idle">${ic('scan', 'lg')}<button class="btn primary" id="start" type="button">Open camera</button></div><i class="scan-line"></i></div>
      <form class="scan-form" id="f"><label for="code">Or type the tag number</label><div><input class="input mono" id="code" name="code" placeholder="L26-000123 or just 123" autocomplete="off" autocapitalize="characters"><button class="btn" type="submit">Find</button></div></form>
      <div class="scan-try small muted" id="try"></div>
    </div></div>
    <div><div id="hit"><div class="card"><div class="empty">${ic('scan', 'lg')}<div>Scan or type a tag and its record opens here.</div></div></div></div><div id="basket"></div></div></div>`);
  const hit = el.querySelector('#hit'), code = el.querySelector('#code');
  let stop = null;

  const open = async (c) => {
    try { const x = await get(`/api/scan?code=${encodeURIComponent(c)}`); sfx('success'); show(x); } catch (e) {
      sfx('error'); hit.innerHTML = String(html`<div class="card"><div class="empty">${ic('alert', 'lg')}<div>${e.message}</div></div></div>`);
    }
  };
  const move = async (x, place) => { try { show(await post('/api/scan/move', { code: x.code, place })); toast(`${x.code} is now in ${place}`); } catch (e) { toast(e.message, 'bad'); } };

  function show(x) {
    const facts = { log: () => [['Size', `${x.girth} in girth, ${x.length} ft long`], ['Volume', `${fmt(x.cft)} CFT`], ['From', x.supplier || 'Not recorded'], ['Arrived', `${date(x.receivedOn)}, ${x.ageDays} days ago`], ['Place', x.place || 'Log yard'], ...(x.batch ? [['Batch', x.batch]] : [])],
      stack: () => [['In stock', `${fmt(x.qty)} sheets`], ['Square feet', fmt(x.sqft)], ['Free to sell', `${fmt(x.free)} sheets`], ['Size', x.size], ['Place', x.place || 'Finished godown']],
      truck: () => [['Truck', x.vehicle], ['Driver', x.driver], ['Left on', date(x.date)], ['Invoice', x.invoice], ['Going to', x.city]],
      batch: () => [['Date', date(x.date)], ['Logs', x.logs], ['Volume', `${fmt(x.cft)} CFT`], ['Sheets made', fmt(x.sheets)], ['Recovery', x.recovery ? `${fmt(x.recovery)}%` : 'Not finished']] }[x.type]();
    const inYard = x.type === 'log' && x.status === 'In yard';
    const places = inYard && can('yard.edit') ? BAYS : x.type === 'stack' && can('inventory.edit') ? RACKS : null;
    hit.innerHTML = String(html`<div class="card scan-hit"><div class="card-h"><div><h3>${x.title}</h3><div class="sub mono">${x.code}</div></div><div class="right">${pill(x.status)}</div></div><div class="card-b">
      <dl class="kv-list">${facts.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>
      ${places ? html`<div class="scan-act"><span>Moved to</span><div class="chips">${places.map((p) => html`<button type="button" class="chip ${x.place === p ? 'on' : ''}" data-move="${p}">${p}</button>`)}</div></div>` : ''}
      <div class="scan-btns">
        ${inYard && can('production.edit') ? html`<button class="btn primary" id="add" ${basket.has(x.code) ? raw('disabled') : ''}>${ic('plus', 'sm')} ${basket.has(x.code) ? 'Added to batch' : 'Add to peeling batch'}</button>` : ''}
        ${x.type === 'truck' && x.status === 'In transit' && can('dispatch.edit') ? html`<button class="btn primary" id="deliver">${ic('check', 'sm')} Mark delivered</button>` : ''}
        ${x.type === 'batch' ? html`<a class="btn" href="#/production/${x.code}">Open batch</a>` : ''}${x.type === 'truck' ? html`<a class="btn" href="#/dispatch/${x.code}">Open slip</a>` : ''}
      </div></div></div>`);
    hit.querySelectorAll('[data-move]').forEach((b) => { b.onclick = () => move(x, b.dataset.move); });
    const add = hit.querySelector('#add');
    if (add) add.onclick = () => {
      const other = [...basket.values()][0];
      if (other && other.species !== x.species) { toast('A batch can only have one kind of wood', 'bad'); return; }
      basket.set(x.code, x); add.disabled = true; add.textContent = 'Added to batch'; drawBasket();
    };
    const dl = hit.querySelector('#deliver');
    if (dl) dl.onclick = async () => { dl.disabled = true; try { await post(`/api/dispatch/${x.code}/deliver`); toast(`${x.code} marked delivered`); open(x.code); refreshBadges(); } catch (e) { toast(e.message, 'bad'); dl.disabled = false; } };
  }

  function drawBasket() {
    const box = el.querySelector('#basket'), logs = [...basket.values()];
    if (!logs.length) { box.innerHTML = ''; return; }
    box.innerHTML = String(html`<div class="card mt"><div class="card-h"><div><h3>Peeling batch</h3><div class="sub">${logs.length} log${logs.length === 1 ? '' : 's'}, ${fmt(logs.reduce((a, l) => a + l.cft, 0))} CFT</div></div></div><div class="card-b"><div class="chips">${logs.map((l) => html`<button type="button" class="chip mono" data-out="${l.code}" aria-label="Remove ${l.code}">${l.code} ${ic('x', 'sm')}</button>`)}</div><div class="scan-btns"><button class="btn primary" id="peel">Send to peeling</button></div></div></div>`);
    box.querySelectorAll('[data-out]').forEach((b) => { b.onclick = () => { basket.delete(b.dataset.out); drawBasket(); }; });
    box.querySelector('#peel').onclick = async (e) => {
      e.currentTarget.disabled = true;
      try { const w = await post('/api/production/work-orders', { species: logs[0].species, logIds: logs.map((l) => l.code) }); toast(`${logs.length} logs sent for peeling in ${w.no}`); stop?.(); refreshBadges(); go(`#/production/${w.id}`); } catch (ex) { toast(ex.message, 'bad'); drawBasket(); }
    };
  }

  const view = el.querySelector('#view');
  el.querySelector('#start').onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { stop = await startCamera(el.querySelector('#cam'), open); view.classList.add('on'); } catch (ex) { toast(ex.message, 'bad'); b.disabled = false; code.focus(); }
  };
  el.querySelector('#f').onsubmit = (e) => { e.preventDefault(); if (code.value.trim()) open(code.value); };
  // Real tags to try when there is no printed one at hand
  get('/api/yard/logs?status=In%20yard').then((l) => {
    const t = el.querySelector('#try');
    if (!l.length || !t) return;
    t.innerHTML = String(html`Try ${[l[0].id, 'RP-BWP-18'].map((c) => html`<button type="button" class="linkish mono" data-try="${c}">${c}</button> `)}`);
    t.querySelectorAll('[data-try]').forEach((b) => { b.onclick = () => { code.value = b.dataset.try; open(b.dataset.try); }; });
  }).catch(() => {});
  if (first) { code.value = first; return open(first); }
  return undefined;
}
