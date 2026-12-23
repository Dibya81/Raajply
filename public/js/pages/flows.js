// Full-screen steps for phones: one job on the screen at a time, large controls, the total always in view.
// Computers and the guided demo use the ordinary forms; both save to the same place with the same rules.
import { get, post } from '../api.js';
import { html, raw, ic, inr, inrShort, fmt, toast, esc } from '../ui.js';
import { masters, session, go, openSheet, refreshBadges, setTitle } from '../app.js';
import { roll, buzz, TICK, slideInk } from '../motion.js';
import { when, shortName } from '../decide.js';
import { sfx } from '../sound.js';

const $ = (el, s) => el.querySelector(s);
const r0 = Math.round;
/** Half-finished work survives a wrong tap or a call coming in. */
const draft = (k) => ({ read: () => { try { return JSON.parse(sessionStorage.getItem(`raajply-${k}`)); } catch { return null; } }, keep: (v) => { try { sessionStorage.setItem(`raajply-${k}`, JSON.stringify(v)); } catch { /* private window */ } }, clear: () => { try { sessionStorage.removeItem(`raajply-${k}`); } catch { /* private window */ } } });
const rnd = (icon, label, data, big = '') => html`<button type="button" class="rnd ${big}" aria-label="${label}" ${raw(data)}>${ic(icon)}</button>`;
const step = (id, name, v) => html`<div class="stp">${rnd('minus', `Fewer ${name}`, `data-st="-5" data-id="${esc(id)}"`)}<input inputmode="numeric" pattern="[0-9]*" value="${v}" data-q="${id}" aria-label="${name}, sheets">${rnd('plus', `More ${name}`, `data-st="5" data-id="${esc(id)}"`)}</div>`;

/** Tap for one step, hold to keep going. */
function hold(el, act) {
  let t = 0, n = 0;
  const stop = () => { clearTimeout(t); t = 0; };
  el.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-st]'); if (!b || b.disabled) return;
    n = 0; const run = () => { act(b, n); n += 1; t = setTimeout(run, n === 1 ? 420 : Math.max(45, 130 - n * 6)); };
    stop(); run();
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((k) => el.addEventListener(k, stop)); addEventListener('blur', stop, { once: true });
  el.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-st]')) e.preventDefault(); });
  el.addEventListener('keydown', (e) => { const b = e.target.closest('[data-st]'); if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); act(b, 0); } });
}
function finish(el, title, text, buttons) {
  sfx('success'); buzz(14);
  el.innerHTML = String(html`<div class="fin" role="status">${raw(TICK)}<h1>${title}</h1><p>${text}</p><div class="fin-b">${buttons.map(([t, h, p]) => html`<a class="btn big ${p ? 'primary' : ''}" href="${h}">${t}</a>`)}</div></div>`);
  scrollTo(0, 0); refreshBadges();
  el.querySelectorAll('.fin-b a').forEach((a) => { a.onclick = (e) => { if (a.getAttribute('href') === location.hash) { e.preventDefault(); go(location.hash); } }; });
}
async function saving(btn, job) { if (btn.disabled) return; btn.disabled = true; btn.classList.add('busy'); try { await job(); } catch (e) { toast(e.message, 'bad'); btn.disabled = false; btn.classList.remove('busy'); } }

/** List of things to pick from, in a sheet. */
function pickFrom(title, rows, done, find = rows.length > 8) {
  const list = (q) => rows.filter((r) => `${r.t} ${r.s || ''}`.toLowerCase().includes(q)).map((r) => `<button type="button" data-v="${esc(r.id)}"><span><b>${esc(r.t)}</b>${r.s ? `<small class="${r.late ? 'late' : ''}">${esc(r.s)}</small>` : ''}</span>${r.r ? `<em>${esc(r.r)}</em>` : ''}</button>`).join('') || '<div class="empty">Nothing matches.</div>';
  const s = openSheet(title, `${find ? `<label class="tsearch">${String(ic('search', 'sm'))}<input type="search" placeholder="Search" aria-label="Search"></label>` : ''}<div class="pick">${list('')}</div>`), box = s.el.querySelector('.pick');
  s.el.querySelector('input')?.addEventListener('input', (e) => { box.innerHTML = list(e.target.value.trim().toLowerCase()); });
  box.onclick = (e) => { const b = e.target.closest('[data-v]'); if (b) { sfx('select'); s.close(); done(b.dataset.v); } };
}

// ---------- New order ----------
export async function newOrder(el, { route }) {
  const [m, ds, stock, orders] = await Promise.all([masters(), get('/api/distributors'), get('/api/inventory/stock'), get('/api/sales/orders')]);
  const live = ds.filter((d) => d.active), have = Object.fromEntries(stock.products.map((p) => [p.id, Math.max(0, p.available)])), P = Object.fromEntries(m.products.map((p) => [p.id, p]));
  const keep = draft('order'); let s = keep.read();
  const start = async (id) => {
    const last = orders.find((o) => o.distributorId === id), ids = last ? (await get(`/api/sales/orders/${encodeURIComponent(last.id)}`).catch(() => ({ lines: [] }))).lines.map((l) => l.productId).filter((k) => P[k]?.active) : [];
    s = { d: id, q: Object.fromEntries((ids.length ? ids : m.products.filter((p) => p.active && p.unit === 'Sheet').slice(0, 3).map((p) => p.id)).map((k) => [k, 0])) }; keep.keep(s);
  };
  if (route.id) { if (!s || s.d !== route.id) await start(route.id); }
  const choose = () => pickFrom('Who is it for?', live.map((d) => ({ id: d.id, t: d.name, s: d.overdue ? `${inrShort(d.overdue)} late` : d.city, late: d.overdue > 0, r: `${inrShort(Math.max(0, d.creditLimit - d.exposure))} left` })), async (id) => { if (s) s.d = id; else await start(id); keep.keep(s); draw(); });
  if (!live.length) { el.innerHTML = String(html`<div class="fin"><h1>No distributors yet</h1><p>Add the first one, then take the order.</p><div class="fin-b"><a class="btn big primary" href="#/masters?tab=distributors">Add a distributor</a></div></div>`); return; }
  function draw() {
    const d = s && live.find((x) => x.id === s.d);
    if (!d) {
      el.innerHTML = String(html`<div class="fl"><p class="fl-q">Who is it for?</p><div class="pick flat">${live.map((x) => html`<button type="button" data-v="${x.id}"><span><b>${x.name}</b><small class="${x.overdue ? 'late' : ''}">${x.overdue ? `${inrShort(x.overdue)} late` : x.city}</small></span><em>${inrShort(Math.max(0, x.creditLimit - x.exposure))} left</em></button>`)}</div></div>`);
      $(el, '.pick').onclick = async (e) => { const b = e.target.closest('[data-v]'); if (b) { sfx('select'); await start(b.dataset.v); draw(); scrollTo(0, 0); } };
      return;
    }
    const rate = (p) => Math.round(p.rate * (1 - (d.discount || 0) / 100) * 100) / 100, lineAmt = (p, q) => r0((p.sqftPerSheet ? q * p.sqftPerSheet : q) * rate(p));
    el.innerHTML = String(html`<div class="fl foot-lg"><div class="fl-h"><div><h2>${d.name}</h2><p>${d.city}${d.discount ? `, ${d.discount}% discount` : ''}</p></div><button type="button" class="lk" data-change>Change</button></div>
      <div class="cr"><span style="width:${Math.min(100, (d.exposure / d.creditLimit) * 100)}%"></span><span class="new" data-new style="width:0"></span></div><div class="lim-t mb"><span data-ct>Credit left after this order</span><b data-room></b></div>
      <div data-lines>${Object.entries(s.q).map(([id, q]) => html`<div class="fl-l" data-l="${id}"><div><b>${shortName(P[id].name)}</b><span data-i></span></div>${step(id, shortName(P[id].name), q)}</div>`)}</div>
      <button type="button" class="add" data-add>${ic('plus')}Add a product</button></div>
      <div class="fbar"><div class="fbar-t"><span data-n></span><span class="huge xs" data-total></span></div><button type="button" class="btn big primary" data-save>Place order</button></div>`);
    const calc = (from) => {
      let sub = 0, tot = 0, n = 0;
      for (const [id, q] of Object.entries(s.q)) {
        const p = P[id], a = lineAmt(p, q), row = $(el, `[data-l="${id}"]`), left = have[id] - q, info = $(row, '[data-i]'), inp = $(row, 'input'); sub += a; tot += a * (1 + p.gst / 100); n += q;
        info.textContent = left < 0 ? `Only ${fmt(have[id])} in the godown` : q ? `${inr(a)}, ${fmt(left)} left` : `${fmt(have[id])} in the godown`; info.classList.toggle('late', left < 0);
        if (from !== inp) inp.value = q;
      }
      const room = d.creditLimit - d.exposure - tot;
      $(el, '[data-new]').style.width = `${Math.min(100, (tot / d.creditLimit) * 100)}%`; $(el, '[data-new]').classList.toggle('bad', room < 0);
      $(el, '[data-ct]').textContent = room < 0 ? 'Over the limit, so the MD will decide' : 'Credit left after this order';
      const rm = $(el, '[data-room]'); rm.textContent = inrShort(Math.abs(room)); rm.classList.toggle('late', room < 0);
      $(el, '[data-n]').textContent = n ? `${fmt(n)} sheets, with GST` : 'No sheets yet'; roll($(el, '[data-total]'), inr(r0(tot))); $(el, '[data-save]').disabled = !n; keep.keep(s);
    };
    const lines = $(el, '[data-lines]');
    hold(lines, (b) => { const id = b.dataset.id; s.q[id] = Math.max(0, s.q[id] + Number(b.dataset.st)); sfx('chip'); calc(); });
    lines.addEventListener('input', (e) => { const id = e.target.dataset.q; if (id) { s.q[id] = Math.max(0, r0(Number(e.target.value.replace(/\D/g, '')) || 0)); calc(e.target); } });
    lines.addEventListener('focusin', (e) => e.target.select?.());
    $(el, '[data-change]').onclick = choose;
    $(el, '[data-add]').onclick = () => pickFrom('Add a product', m.products.filter((p) => p.active && !(p.id in s.q)).map((p) => ({ id: p.id, t: shortName(p.name), s: `${inr(rate(p), 2)} a sq ft`, r: fmt(have[p.id]) })), (id) => { s.q[id] = 0; keep.keep(s); draw(); requestAnimationFrame(() => $(el, `[data-l="${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })); });
    $(el, '[data-save]').onclick = (e) => saving(e.currentTarget, async () => {
      const lines2 = Object.entries(s.q).filter(([, q]) => q > 0).map(([id, q]) => ({ productId: id, qty: q, rate: rate(P[id]) }));
      const o = await post('/api/sales/orders', { distributorId: d.id, note: '', lines: lines2 }); keep.clear();
      finish(el, 'Order placed', o.creditHold ? `${o.no} is over ${d.name}’s limit, so it is waiting for the MD.` : `${o.no} for ${d.name}. It is waiting for approval.`, [['Open order', `#/orders/${o.id}`, true], ['Take another', '#/new-order']]);
    });
    calc();
  }
  draw();
}

// ---------- Money received ----------
export async function payment(el, { route }) {
  const ds = (await get('/api/distributors')).filter((d) => d.outstanding > 0).sort((a, b) => b.overdue - a.overdue || b.outstanding - a.outstanding);
  if (!ds.length) { el.innerHTML = '<div class="empty">Nobody owes anything right now.</div>'; return; }
  let d = ds.find((x) => x.id === route.id) || ds[0], a = '', mode = 'NEFT', ref = '';
  const due = () => r0(d.overdue || d.outstanding); a = String(due());
  el.innerHTML = String(html`<div class="fl pay"><button type="button" class="who" data-who></button><div class="pay-m"><div class="huge xl" data-amt></div><p data-note></p><div class="pay-q" data-quick></div></div>
    <div class="pay-b"><label class="pay-r"><span>Reference</span><input data-ref placeholder="UTR or cheque number" autocomplete="off" autocapitalize="characters"></label><div class="mx-t even" data-modes>${['NEFT', 'RTGS', 'UPI', 'Cheque', 'Cash'].map((k) => html`<button type="button" data-k="${k}">${k}</button>`)}</div>
      <div class="keys">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'del'].map((k) => html`<button type="button" data-key="${k}" aria-label="${k === 'del' ? 'Delete' : k}">${k === 'del' ? ic('backspace') : k}</button>`)}</div><button type="button" class="btn big primary" data-save>Save payment</button></div></div>`);
  const draw = () => {
    const v = Number(a || 0), late = r0(d.overdue), all = r0(d.outstanding);
    $(el, '[data-who]').innerHTML = String(html`<span><b>${d.name}</b><small>Owes ${inrShort(all)}</small></span>${ic('chevronRight', 'sm')}`);
    roll($(el, '[data-amt]'), inr(v));
    const over = mode === 'Cash' && v >= 200000;
    const n = $(el, '[data-note]'); n.classList.toggle('late', over);
    n.textContent = over ? 'Cash of ₹2,00,000 or more is not allowed (section 269ST).' : v > all ? `${inr(v - all)} more than they owe` : v === all ? 'Clears everything they owe' : late && v >= late ? 'Clears everything that is late' : v ? (late ? `${inr(late - v)} will still be late` : `${inr(all - v)} still to come`) : 'Type the amount';
    $(el, '[data-quick]').innerHTML = `${late ? `<button type="button" data-v="${late}">Late, ${inrShort(late)}</button>` : ''}<button type="button" data-v="${all}">All, ${inrShort(all)}</button>`;
    el.querySelectorAll('[data-k]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === mode))); slideInk($(el, '[data-modes]'));
    $(el, '.pay-r').hidden = mode === 'Cash'; $(el, '[data-save]').disabled = !v || over;
  };
  el.onclick = (e) => {
    const k = e.target.closest('[data-key]'), v = e.target.closest('[data-v]'), md = e.target.closest('[data-k]');
    if (k) { a = k.dataset.key === 'del' ? a.slice(0, -1) : (a + k.dataset.key).replace(/^0+/, '').slice(0, 8); sfx('chip'); buzz(4); draw(); } else if (v) { a = v.dataset.v; sfx('chip'); draw(); } else if (md) { mode = md.dataset.k; sfx('chip'); draw(); }
  };
  $(el, '[data-ref]').oninput = (e) => { ref = e.target.value; };
  $(el, '[data-who]').onclick = () => pickFrom('Who paid?', ds.map((x) => ({ id: x.id, t: x.name, s: x.overdue ? `${inrShort(x.overdue)} late` : x.city, late: x.overdue > 0, r: inrShort(x.outstanding) })), (id) => { d = ds.find((x) => x.id === id); a = String(due()); draw(); });
  $(el, '[data-save]').onclick = (e) => saving(e.currentTarget, async () => {
    const r = await post('/api/finance/receipts', { distributorId: d.id, amount: Number(a), mode, ref });
    finish(el, `${inr(r.amount)} saved`, `From ${d.name} by ${mode}. It pays their oldest invoices first.`, [['Record another', '#/payment', true], ['Open their account', `#/distributors/${d.id}`]]);
  });
  draw(); document.addEventListener('erp:shown', draw, { once: true });
}

// ---------- Logs arrived ----------
const cft = (g, l) => (g > 0 && l > 0 ? Math.round(((g / 4) ** 2 * l / 144) * 100) / 100 : 0);
export async function arrival(el) {
  const m = await masters(), keep = draft('arrival'); let s = keep.read();
  const sup = m.suppliers.filter((x) => x.active), who = (x) => x.name.replace(/^Farmer — /, '');
  const vol = () => s.logs.reduce((a, [g, l]) => a + cft(g, l), 0);
  function truck() {
    setTitle('Logs arrived'); const x = s || { logs: [], g: 42, l: 11 };
    el.innerHTML = String(html`<form class="fl foot" novalidate><p class="fl-q">Whose logs are these?</p><div class="form">
      <div class="field"><label for="as">From</label><select class="input" id="as" name="supplierId"><option value="">Choose</option>${sup.map((k) => html`<option value="${k.id}" ${x.supplierId === k.id ? raw('selected') : ''}>${who(k)}, ${k.place}</option>`)}</select></div>
      <div class="field"><label for="av">Truck number</label><input class="input" id="av" name="vehicle" placeholder="KA-42-A-1234" autocapitalize="characters" autocomplete="off" value="${x.vehicle || ''}"></div>
      <div class="field" data-farm><label for="ap">Cutting permit number</label><input class="input" id="ap" name="transitPass" placeholder="TP/KA/RMN/2026/0418" autocomplete="off" value="${x.transitPass || ''}"></div>
      <div class="field" data-imp><label for="ab">Bill of entry</label><input class="input" id="ab" name="billOfEntry" placeholder="BE 1234567" autocomplete="off" value="${x.billOfEntry || ''}"></div>
      <div class="field" data-imp><label for="ac">Container number</label><input class="input" id="ac" name="container" placeholder="MSKU1234567" autocomplete="off" value="${x.container || ''}"></div>
      <div class="f2 keep"><div class="field"><label for="aw">Wood</label><select class="input" id="aw" name="species">${m.species.map((k) => html`<option value="${k.id}" ${x.species === k.id ? raw('selected') : ''}>${k.name}</option>`)}</select></div>
      <div class="field"><label for="ar">Rate, ₹ a CFT</label><input class="input" id="ar" name="rate" inputmode="decimal" value="${x.rate || ''}"></div></div></div>
      <div class="fbar"><button type="submit" class="btn big primary">Measure the logs</button></div></form>`);
    const f = $(el, 'form'), S = () => sup.find((k) => k.id === f.supplierId.value), sp = () => m.species.find((k) => k.id === f.species.value);
    const kind = () => { const imp = S()?.type === 'Import'; el.querySelectorAll('[data-imp]').forEach((k) => { k.hidden = !imp; }); el.querySelectorAll('[data-farm]').forEach((k) => { k.hidden = imp; }); };
    f.supplierId.onchange = () => { const k = S(); if (k?.species.length) f.species.value = k.species[0]; f.rate.value = sp().logRate; kind(); };
    f.species.onchange = () => { f.rate.value = sp().logRate; };
    if (!f.rate.value) f.rate.value = sp().logRate; kind();
    f.onsubmit = (e) => {
      e.preventDefault(); const k = S(), v = Object.fromEntries(new FormData(f));
      if (!k) return toast('Choose who sent the logs', 'bad');
      if (!v.vehicle.trim()) return toast('Type the truck number', 'bad');
      if (k.type !== 'Import' && sp().transitPass && !v.transitPass.trim()) return toast('Teak needs the cutting permit number', 'bad');
      if (k.type === 'Import' && !v.billOfEntry.trim()) return toast('Type the bill of entry', 'bad');
      if (!(Number(v.rate) > 0)) return toast('Type the rate', 'bad');
      s = { ...x, ...v }; keep.keep(s); sfx('page'); measure(); scrollTo(0, 0); return undefined;
    };
  }
  function measure() {
    setTitle('Measure logs'); const k = sup.find((x) => x.id === s.supplierId), w = m.species.find((x) => x.id === s.species);
    const dim = (n, u, id, d) => html`<div class="dim"><span>${n}</span>${rnd('minus', `Less ${n.toLowerCase()}`, `data-st="${-d}" data-id="${id}"`, 'l')}<label><input inputmode="decimal" data-q="${id}" aria-label="${n}">${u}</label>${rnd('plus', `More ${n.toLowerCase()}`, `data-st="${d}" data-id="${id}"`, 'l')}</div>`;
    el.innerHTML = String(html`<div class="fl foot-lg"><button type="button" class="t2 lk0" data-truck>${w.name} from ${who(k)}, truck ${s.vehicle}</button><div class="log-v"><img src="/img/app/log.png" alt="End of a log"></div>
      <div class="log-n"><span data-no></span><span><span class="huge" data-now></span><span class="u"> CFT</span></span></div>${dim('Girth', 'in', 'g', 1)}${dim('Length', 'ft', 'l', 0.5)}</div>
      <div class="fbar"><button type="button" class="fbar-t lk0" data-list><span data-count></span><span data-tot></span></button><div class="two a"><button type="button" class="btn big" data-done>Finish</button><button type="button" class="btn big primary" data-next>Next log</button></div></div>`);
    const lim = { g: [6, 240], l: [1, 60] }, img = $(el, '.log-v img');
    const draw = (from) => {
      $(el, '[data-no]').textContent = `Log ${s.logs.length + 1}`; roll($(el, '[data-now]'), cft(s.g, s.l).toFixed(2));
      img.style.transform = `scale(${(0.5 + Math.min(70, Math.max(6, s.g)) / 140).toFixed(3)})`;
      el.querySelectorAll('[data-q]').forEach((i) => { if (i !== from) i.value = s[i.dataset.q]; });
      $(el, '[data-count]').textContent = s.logs.length ? `${s.logs.length} log${s.logs.length === 1 ? '' : 's'}, ${fmt(Math.round(vol() * 10) / 10)} CFT` : 'No logs saved yet'; $(el, '[data-tot]').textContent = s.logs.length ? inr(vol() * s.rate) : '';
      $(el, '[data-done]').disabled = !s.logs.length; keep.keep(s);
    };
    hold($(el, ".fl"), (b) => { const id = b.dataset.id; s[id] = Math.min(lim[id][1], Math.max(lim[id][0], Math.round((Number(s[id]) + Number(b.dataset.st)) * 2) / 2)); sfx('chip'); draw(); });
    el.oninput = (e) => { const id = e.target.dataset.q; if (!id) return; const v = Number(e.target.value); if (v >= lim[id][0] && v <= lim[id][1]) { s[id] = v; draw(e.target); } };
    el.onfocusin = (e) => { if (e.target.dataset?.q) e.target.select(); };
    $(el, '[data-truck]').onclick = () => truck();
    $(el, '[data-next]').onclick = () => { s.logs.push([s.g, s.l]); sfx('select'); buzz(8); img.animate([{ translate: '0 0', opacity: 1 }, { translate: '-60% 0', opacity: 0, offset: 0.45 }, { translate: '60% 0', opacity: 0, offset: 0.46 }, { translate: '0 0', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.3,.7,.2,1)' }); draw(); };
    $(el, '[data-list]').onclick = () => {
      if (!s.logs.length) return;
      const body = () => s.logs.map(([g, l], i) => `<div class="kv"><span>Log ${i + 1}<small>${g} in girth, ${l} ft</small></span><b>${fmt(cft(g, l))}</b><button type="button" class="icon-btn" data-rm="${i}" aria-label="Remove log ${i + 1}">${String(ic('x', 'sm'))}</button></div>`).reverse().join('');
      const sh = openSheet('Logs measured', `<div class="kvs tall">${body()}</div>`), box = sh.el.querySelector('.kvs');
      box.onclick = (e) => { const b = e.target.closest('[data-rm]'); if (!b) return; s.logs.splice(Number(b.dataset.rm), 1); draw(); if (s.logs.length) box.innerHTML = body(); else sh.close(); };
    };
    $(el, '[data-done]').onclick = (e) => saving(e.currentTarget, async () => {
      const r = await post('/api/yard/gate-entries', { supplierId: s.supplierId, species: s.species, rate: s.rate, vehicle: s.vehicle, transitPass: s.transitPass, billOfEntry: s.billOfEntry, container: s.container, logs: s.logs.map(([girth, length]) => ({ girth, length })) });
      keep.clear(); el.oninput = null; finish(el, `${r.logCount} logs saved`, `${fmt(r.totalCft)} CFT from ${who(k)}. Every log has its own number, ready to tag.`, [['See the tags', `#/yard/${r.id}`, true], ['Another truck', '#/arrival']]);
    });
    draw();
  }
  if (s?.supplierId && s.logs) { measure(); } else { s = null; truck(); }
}

// ---------- Record sheets ----------
export async function sheets(el, { route }) {
  let id = route.id;
  if (!id) {
    const run = (await get('/api/production/work-orders')).filter((w) => w.status === 'In progress');
    if (run.length === 1) id = run[0].id;
    else {
      el.innerHTML = String(run.length ? html`<div class="fl"><p class="fl-q">Which batch?</p><div class="pick flat">${run.map((w) => html`<a href="#/sheets/${w.id}"><span><b>Batch ${Number(w.no.replace(/\D/g, ''))}</b><small>${w.logs} ${w.species.toLowerCase()} logs, started ${when(w.date)}</small></span><em>${fmt(r0(w.inputCft))} CFT</em></a>`)}</div></div>`
        : html`<div class="fin"><h1>Nothing on the lathe</h1><p>Send logs to the lathe first, then record the sheets here.</p><div class="fin-b"><a class="btn big primary" href="#/production?new=1">Start peeling</a></div></div>`);
      return;
    }
  }
  const [w, all] = await Promise.all([get(`/api/production/work-orders/${encodeURIComponent(id)}`), get('/api/production/work-orders')]);
  if (w.status !== 'In progress') { go(`#/production/${w.id}`); return; }
  const name = `Batch ${Number(w.no.replace(/\D/g, ''))}`; setTitle(name);
  const P = Object.fromEntries(w.products.map((p) => [p.id, p])), prev = all.find((x) => x.speciesId === w.species && x.status === 'Closed' && x.sheets), usual = prev ? (await get(`/api/production/work-orders/${encodeURIComponent(prev.id)}`).catch(() => ({ outputs: [] }))).outputs.map((o) => o.productId).filter((k) => P[k]) : [];
  const keep = draft(`batch-${w.id}`), s = keep.read() || { v: r0(w.inputCft * w.target / 100), q: Object.fromEntries((usual.length ? usual.slice(0, 4) : w.products.slice(0, 3).map((p) => p.id)).map((k) => [k, 0])), cores: w.logs.length };
  function draw() {
    el.innerHTML = String(html`<div class="fl foot-lg"><div class="ph-veneer"><img src="/img/app/veneer.jpg" alt="Sheets of peeled veneer"></div>
      <div class="ven"><div><span class="t2">Veneer peeled</span><div><label class="huge edit"><input inputmode="decimal" data-v aria-label="Veneer, CFT"></label><span class="u"> CFT</span></div></div><div class="row0">${rnd('minus', 'Less veneer', 'data-st="-4" data-id="v"', 'l')}${rnd('plus', 'More veneer', 'data-st="4" data-id="v"', 'l')}</div></div>
      <div class="rec"><span data-bar></span><i style="left:${w.target}%"></i></div><div class="lim-t mb"><span data-rec></span><span>Target ${w.target}%</span></div>
      <div data-lines>${Object.entries(s.q).map(([k, q]) => html`<div class="fl-l" data-l="${k}"><div><b>${shortName(P[k].name)}</b><span>${P[k].size.split(' × ').slice(0, 2).join(' × ')}</span></div>${step(k, shortName(P[k].name), q)}</div>`)}</div>
      <button type="button" class="add" data-add>${ic('plus')}Add a product</button>
      <div class="fl-l"><div><b>Peeler cores</b><span>Left after peeling</span></div><div class="stp">${rnd('minus', 'Fewer cores', 'data-st="-1" data-id="cores"')}<input inputmode="numeric" data-cores value="${s.cores}" aria-label="Peeler cores">${rnd('plus', 'More cores', 'data-st="1" data-id="cores"')}</div></div></div>
      <div class="fbar"><p class="late" data-warn hidden></p><div class="fbar-t"><span>Sheets made</span><span class="huge xs" data-n></span></div><button type="button" class="btn big primary" data-save>Save and finish batch</button></div>`);
    const calc = (from) => {
      let n = 0, c = 0; for (const [k, q] of Object.entries(s.q)) { n += q; c += q * P[k].cftPerUnit; const i = $(el, `[data-q="${k}"]`); if (i !== from) i.value = q; }
      const v = $(el, '[data-v]'); if (v !== from) v.value = s.v; v.style.width = `${String(v.value || '0').length + 0.15}ch`; const co = $(el, '[data-cores]'); if (co !== from) co.value = s.cores;
      const rec = (s.v / w.inputCft) * 100, over = c > s.v * 1.05, much = s.v > w.inputCft, bar = $(el, '[data-bar]'), t = $(el, '[data-rec]');
      bar.style.width = `${Math.min(100, rec)}%`; bar.classList.toggle('bad', rec < w.low || much); t.classList.toggle('late', rec < w.low || much);
      t.textContent = much ? 'More veneer than there was log.' : `${r0(rec)}% of the log. ${rec < w.low ? 'Low, check the knife.' : rec < w.target ? 'Just under target.' : 'On target.'}`;
      const warn = $(el, '[data-warn]'); warn.hidden = !over; warn.textContent = `These sheets need ${fmt(r0(c))} CFT. You have ${fmt(s.v)} CFT.`;
      roll($(el, '[data-n]'), fmt(n)); $(el, '[data-save]').disabled = !n || over || much || !s.v; keep.keep(s);
    };
    hold($(el, '.fl'), (b) => { const k = b.dataset.id, d = Number(b.dataset.st); if (k === 'v') s.v = Math.max(0, Math.min(Math.floor(w.inputCft), s.v + d)); else if (k === 'cores') s.cores = Math.max(0, s.cores + d); else s.q[k] = Math.max(0, s.q[k] + d); sfx('chip'); calc(); });
    $(el, '.fl').addEventListener('input', (e) => { const i = e.target, v = Math.max(0, Number(i.value.replace(/[^\d.]/g, '')) || 0); if (i.dataset.q) s.q[i.dataset.q] = r0(v); else if ('v' in i.dataset) s.v = v; else if ('cores' in i.dataset) s.cores = r0(v); calc(i); });
    $(el, '.fl').addEventListener('focusin', (e) => e.target.select?.());
    $(el, '[data-add]').onclick = () => pickFrom('What else did you make?', w.products.filter((p) => !(p.id in s.q)).map((p) => ({ id: p.id, t: shortName(p.name), s: p.size })), (k) => { s.q[k] = 0; keep.keep(s); const y = scrollY; draw(); scrollTo(0, y); });
    $(el, '[data-save]').onclick = (e) => saving(e.currentTarget, async () => {
      const r = await post(`/api/production/work-orders/${encodeURIComponent(w.id)}/output`, { veneerCft: s.v, outputs: Object.entries(s.q).filter(([, q]) => q > 0).map(([productId, qty]) => ({ productId, qty })), byproducts: s.cores ? [{ productId: 'BYP-CORE', qty: s.cores }] : [] });
      keep.clear(); finish(el, `${fmt(r.sheets)} sheets saved`, `They are in the godown stock now. Recovery was ${fmt(Math.round(r.yield * 10) / 10)}%.`, [['Back to home', '#/dashboard', true], ['Open the batch', `#/production/${w.id}`]]);
    });
    calc();
  }
  draw();
}

// ---------- Count stock, one stack at a time ----------
export async function count(el) {
  const c = await get('/api/stock-counts'), list = c.products, keep = draft('count'), old = keep.read();
  const s = old && old.day === c.nextDue ? old : { day: c.nextDue, i: 0, v: {} };
  const put = (t) => { const w = document.querySelector('.app #where'); if (!w) return; let n = w.querySelector('.w-n'); if (!n) { n = document.createElement('span'); n.className = 'w-n'; w.append(n); } n.textContent = t; };
  document.addEventListener('erp:shown', () => put(s.i < list.length ? `${s.i + 1} of ${list.length}` : ''), { once: true });
  function draw(dir = 0) {
    if (s.i >= list.length) { review(); return; }
    const p = list[s.i]; let v = s.v[p.id] ?? p.system; put(`${s.i + 1} of ${list.length}`);
    el.innerHTML = String(html`<div class="fl cnt foot"><div class="cnt-p"><span style="width:${(s.i / list.length) * 100}%"></span></div><div class="cnt-in"><div class="ph-ply"><img src="/img/app/ply.jpg" alt="A stack of plywood" style="object-position:${30 + ((s.i * 17) % 50)}% 60%"></div><h2>${shortName(p.name)}</h2><p>${p.size}</p>
      <div class="cnt-n">${rnd('minus', 'One sheet fewer', 'data-st="-1"', 'xl')}<label class="huge xxl"><input inputmode="numeric" data-v value="${v}" aria-label="Sheets counted"></label>${rnd('plus', 'One sheet more', 'data-st="1"', 'xl')}</div><p class="cnt-s" data-s></p></div>
      <div class="fbar plain"><div class="two b"><button type="button" class="btn big" data-back ${s.i ? '' : raw('disabled')}>Back</button><button type="button" class="btn big primary" data-go></button></div></div></div>`);
    if (dir) $(el, '.cnt-in').animate([{ transform: `translateX(${dir * 28}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 280, easing: 'cubic-bezier(.2,.7,.2,1)' });
    const inp = $(el, '[data-v]');
    const show = () => { const d = v - p.system, t = $(el, '[data-s]'); if (document.activeElement !== inp) inp.value = v; t.textContent = d ? `${fmt(Math.abs(d))} ${d < 0 ? 'fewer' : 'more'} than the system says` : 'Same as the system'; t.classList.toggle('late', !!d); $(el, '[data-go]').textContent = d ? 'Save the difference' : 'It matches'; };
    hold($(el, '.cnt-n'), (b) => { v = Math.max(0, v + Number(b.dataset.st)); inp.blur(); sfx('chip'); show(); });
    inp.oninput = () => { v = Math.max(0, r0(Number(inp.value.replace(/\D/g, '')) || 0)); show(); }; inp.onfocus = () => inp.select();
    $(el, '[data-go]').onclick = () => { if (v === p.system) delete s.v[p.id]; else s.v[p.id] = v; s.i += 1; keep.keep(s); sfx('select'); buzz(6); draw(1); };
    $(el, '[data-back]').onclick = () => { s.i -= 1; keep.keep(s); draw(-1); };
    show();
  }
  function review() {
    put(''); const diff = list.filter((p) => p.id in s.v);
    el.innerHTML = String(html`<div class="fl foot"><h2 class="fl-q">${diff.length ? `${diff.length} difference${diff.length === 1 ? '' : 's'}` : 'Everything matches'}</h2><p class="t2">${diff.length ? 'These go to the MD. Stock changes only after a yes.' : `All ${list.length} stacks are the same as the system.`}</p>
      <div class="kvs tall" style="margin-top:20px">${diff.map((p) => { const d = s.v[p.id] - p.system; return html`<button type="button" class="kv tall" data-i="${list.indexOf(p)}"><span>${shortName(p.name)}<small>System ${fmt(p.system)}, counted ${fmt(s.v[p.id])}</small></span><b class="late">${d > 0 ? '+' : '−'}${fmt(Math.abs(d))}</b></button>`; })}</div>
      <div class="fbar plain"><div class="two b"><button type="button" class="btn big" data-back>Back</button><button type="button" class="btn big primary" data-save>Save count</button></div></div></div>`);
    $(el, '.kvs').onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) { s.i = Number(b.dataset.i); draw(-1); } };
    $(el, '[data-back]').onclick = () => { s.i = list.length - 1; draw(-1); };
    $(el, '[data-save]').onclick = (e) => saving(e.currentTarget, async () => {
      // Stock may have moved while counting. Stacks marked "matches" use the figure as it is now, so they never show a false difference.
      const now = Object.fromEntries((await get('/api/stock-counts')).products.map((p) => [p.id, p.system]));
      const r = await post('/api/stock-counts', { lines: list.filter((p) => p.id in now).map((p) => ({ productId: p.id, counted: s.v[p.id] ?? now[p.id] })), note: '' });
      keep.clear(); finish(el, 'Count saved', r.differences ? `${r.differences} difference${r.differences === 1 ? '' : 's'} sent to the MD.` : 'Everything matched the system.', [['Back to home', '#/dashboard', true], ['See all counts', '#/inventory?tab=count']]);
    });
  }
  draw();
}

// ---------- Load a truck ----------
export async function load(el, { route }) {
  const d = await get('/api/dispatch'), ready = [...d.ready].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.no < b.no ? -1 : 1)), demo = !!session.company?.demo;
  if (!ready.length) { el.innerHTML = String(html`<div class="fin"><h1>Nothing to load</h1><p>Approved orders show up here.</p><div class="fin-b"><a class="btn big" href="#/dispatch">Trucks already sent</a></div></div>`); return; }
  const o = ready.find((x) => x.id === route.id) || ready[0], at = ready.indexOf(o), full = await get(`/api/sales/orders/${encodeURIComponent(o.id)}`).catch(() => ({ lines: [] })), n = full.lines.reduce((a, l) => a + l.qty, 0);
  let t = d.vehicles[0]?.id || 'other';
  el.innerHTML = String(html`<div class="fl foot-lg"><div class="fl-h big"><div><h2>${o.distributor}</h2><p>${o.no}, ${inrShort(o.grandTotal)}, ${o.city}</p></div>${ready.length > 1 ? html`<button type="button" class="lk" data-other>${at + 1} of ${ready.length}</button>` : ''}</div>
    <div class="kvs">${full.lines.map((l) => html`<div class="kv sm"><span>${shortName(l.name)}</span><b>${fmt(l.qty)}</b></div>`)}<div class="kv sm sum"><span>Sheets</span><b>${fmt(n)}</b></div></div>
    <h2 class="fl-s">Truck</h2><div class="trk">${d.vehicles.map((v) => html`<button type="button" data-t="${v.id}"><span><b>${v.id}</b><small>${v.driver.split(' · ')[0]}, ${v.name.replace(' · ', ', ')}</small></span><i></i></button>`)}<button type="button" data-t="other"><span><b>Hired truck</b><small>Type its number</small></span><i></i></button></div>
    <div class="form trk-f" hidden><div class="field"><label for="lv">Truck number</label><input class="input" id="lv" placeholder="KA-42-A-1234" autocapitalize="characters" autocomplete="off"></div><div class="field"><label for="ld">Driver and phone</label><input class="input" id="ld" placeholder="Ramu, 98450 11223" autocomplete="off"></div></div>
    ${demo ? '' : html`<div class="field" style="margin-top:16px"><label for="le">E-way bill number</label><input class="input" id="le" inputmode="numeric" maxlength="12" placeholder="12 digits${o.grandTotal > 50000 ? '' : ', only above ₹50,000'}"></div>`}</div>
    <div class="fbar plain"><p>When it leaves, stock goes down and the GST invoice is made.</p><div class="sld"><span>Slide when it leaves</span><button type="button" aria-label="Truck has left">${ic('arrowRight')}</button></div></div>`);
  const pick = () => { el.querySelectorAll('[data-t]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.t === t))); $(el, '.trk-f').hidden = t !== 'other'; };
  $(el, '.trk').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) { t = b.dataset.t; sfx('select'); pick(); if (t === 'other') $(el, '.trk-f').scrollIntoView({ block: 'center', behavior: 'smooth' }); } };
  const other = $(el, '[data-other]'); if (other) other.onclick = () => pickFrom('Which order?', ready.map((x) => ({ id: x.id, t: x.distributor, s: `${x.no}, ordered ${when(x.date)}`, r: inrShort(x.grandTotal) })), (id) => go(`#/load/${id}`));
  pick();
  const bar = $(el, '.sld'), knob = $(el, '.sld button'), txt = $(el, '.sld span'); let x0 = 0, x = 0, on = false, done = false;
  const max = () => bar.offsetWidth - 56, set = (v) => { x = v; knob.style.transform = `translateX(${v}px)`; txt.style.opacity = 1 - (v / max()) * 1.4; };
  const send = async () => {
    if (done) return; done = true; const v = d.vehicles.find((k) => k.id === t), vehicle = v ? v.id : $(el, '#lv').value.trim(), driver = v ? v.driver : $(el, '#ld').value.trim();
    const back = (m) => { toast(m, 'bad'); done = false; knob.classList.add('ease'); set(0); };
    if (!vehicle || !driver) return back('Type the truck number and the driver');
    set(max()); bar.classList.add('sent'); buzz(18);
    try { const r = await post('/api/dispatch', { orderId: o.id, vehicle, driver, transporter: v ? 'Own truck' : 'Hired truck', ewayBill: $(el, '#le')?.value }); const more = ready.length > 1;
      finish(el, `${vehicle} has left`, `${fmt(n)} sheets for ${o.distributor}. The invoice and loading slip are ready.`, [['Open loading slip', `#/dispatch/${r.dispatchId}`, true], more ? ['Load the next order', '#/load'] : ['Back to home', '#/dashboard']]); } catch (e) { bar.classList.remove('sent'); back(e.message); }
    return undefined;
  };
  knob.addEventListener('pointerdown', (e) => { if (done) return; on = true; x0 = e.clientX; knob.setPointerCapture(e.pointerId); knob.classList.remove('ease'); });
  knob.addEventListener('pointermove', (e) => { if (on) set(Math.max(0, Math.min(max(), e.clientX - x0))); });
  const up = () => { if (!on) return; on = false; knob.classList.add('ease'); if (x > max() * 0.75) send(); else set(0); };
  knob.addEventListener('pointerup', up); knob.addEventListener('pointercancel', up);
  knob.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); send(); } });
}
