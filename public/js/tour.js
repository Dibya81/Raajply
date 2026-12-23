// Guided demo: walks through every feature in the order the factory works, using the real screens and real forms.
// One button does everything: it fills the form, saves it, then moves on. Page Down / Page Up (presentation
// clickers) and the arrow keys work too. Any step can be opened directly from the list.
import { api, get, setToken } from './api.js';
import { html, raw, ic, fmt } from './ui.js';
import { session, startSession, go } from './app.js';

const KEY = 'raajply-tour';
const ROLE = { production: 'Production', accounts: 'Accounts', owner: 'Managing Director' };
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (s) => document.querySelector(s);

async function until(test, what = 'This screen', ms = 9000) {
  const end = Date.now() + ms;
  for (;;) {
    const x = typeof test === 'string' ? $(test) : test();
    if (x) return x;
    if (Date.now() > end) throw new Error(`${what} did not open. Press the button to try again.`);
    await wait(60);
  }
}
/** Fill a field so the audience can follow it. */
async function type(el, value) {
  if (!el) return;
  const v = String(value);
  el.classList.add('tour-typing');
  if (el.tagName === 'SELECT' || el.type === 'date' || reduce()) el.value = v;
  else for (let i = 1; i <= v.length; i++) { el.value = v.slice(0, i); el.dispatchEvent(new Event('input', { bubbles: true })); await wait(Math.min(26, 300 / v.length)); }
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  await wait(reduce() ? 0 : 110);
  el.classList.remove('tour-typing');
}
const modal = (what) => until('.modal-bg:not(.closing) form.modal', what);
/** Press the form's own save button and wait until it has really been saved. */
async function save(form) {
  const f = form || $('.modal-bg:not(.closing) form.modal');
  if (!f) throw new Error('The form was closed. Go back one step and open it again.');
  const before = $('.toasts')?.lastElementChild;
  f.requestSubmit();
  await until(() => {
    const last = $('.toasts')?.lastElementChild;
    if (f.isConnected && last && last !== before && /\bbad\b/.test(last.className)) throw new Error('Not saved. Read the message on screen, correct it and press again.');
    return !f.isConnected || f.closest('.closing');
  }, 'The next screen');
}
const latest = async (path, pick) => (await get(path)).find(pick || (() => true));

const STEPS = [
  { role: 'production', title: 'A truck of logs arrives', say: 'The yard types girth and length. The software works out the CFT and the amount.', at: '#/yard', spot: '#newGe', acts: [
    ['Fill in a truck', async () => {
      $('#newGe').click();
      const f = await modal('The arrival form'), m = session.masters;
      const s = m.suppliers.find((x) => x.type === 'Farmer' && x.active && x.species.length);
      await type(f.supplierId, s.id); await type(f.vehicle, 'KA-42-A-7315'); await type(f.transitPass, 'TP/KA/RMN/2026/0418');
      const rows = f.querySelectorAll('[data-row]');
      for (const [i, [g, l]] of [[38, 12], [42, 11], [35, 12], [46, 10], [40, 12]].entries()) { await type(rows[i].querySelector('[name=girth]'), g); await type(rows[i].querySelector('[name=length]'), l); }
    }],
    ['Save and number the logs', async () => { await save(); await until('.tags-grid', 'The log tags'); }]] },
  { role: 'production', title: 'Every log has its own tag', say: 'A number, the size and a code to scan. Print these and staple one on each log.', at: async () => `#/yard/${encodeURIComponent((await latest('/api/yard/gate-entries')).id)}`, spot: '.tags-grid .log-tag' },
  { role: 'production', title: 'Scan instead of writing', say: 'Staff point a phone at the tag. One scan opens the log, and one tap records where it moved.', at: '#/scan', spot: '.scan-view', acts: [
    ['Scan a log', async () => { const l = await latest('/api/yard/logs?status=In%20yard'); await type($('#code'), l.id); $('#f').requestSubmit(); await until('.scan-hit', 'The log'); spot('.scan-hit'); }],
    ['Move it to Bay B', async () => { $('[data-move="Bay B"]').click(); await until('.chip.on[data-move="Bay B"]', 'The new place'); }]] },
  { role: 'production', title: 'Send logs for peeling', say: 'Choose the wood and it picks the oldest logs first. They leave yard stock at once.', at: '#/production', spot: '#newWo', acts: [
    ['Pick the oldest logs', async () => {
      const logs = await get('/api/yard/logs?status=In%20yard'), by = {};
      logs.forEach((l) => { by[l.species] = (by[l.species] || 0) + l.cft; });
      $('#newWo').click();
      const f = await modal('The batch form');
      await type(f.species, Object.entries(by).sort((a, b) => b[1] - a[1])[0][0]); await type(f.target, 200);
      f.querySelector('[data-auto]').click(); await wait(300);
    }],
    ['Start the batch', async () => { await save(); await until('#outForm', 'The batch'); }]] },
  { role: 'production', title: 'Record what was made', say: 'Enter the veneer and the sheets. Recovery is worked out and compared with 75%.', at: async () => {
    const w = await latest('/api/production/work-orders', (x) => x.status === 'In progress');
    return w ? `#/production/${w.id}` : '#/production';
  }, spot: '#outForm', acts: [
    ["Enter today's output", async () => {
      const f = await until('#outForm', 'A running batch'), veneer = Math.round(Number(String(f.veneerCft.placeholder).replace(/,/g, '')) * 1.02);
      await type(f.veneerCft, veneer);
      const all = [...f.querySelectorAll('input[name^=p_]')], pick = [all.find((i) => /BWP-18/.test(i.name)) || all[0], all.find((i) => /MR-12/.test(i.name)) || all[1]];
      for (const i of pick) { i.scrollIntoView({ block: 'nearest' }); await type(i, Math.max(1, Math.floor((veneer * 0.46) / Number(i.dataset.cpu)))); }
      f.querySelector('[type=submit]').scrollIntoView({ block: 'center' });
    }],
    ['Save and finish', async () => { const f = $('#outForm'); f.requestSubmit(); await until(() => !f.isConnected && $('#out .notice'), 'The finished batch'); spot('#out'); }]] },
  { role: 'production', title: 'Stock goes up by itself', say: 'The new sheets are already in the godown, in sheets and in square feet.', at: '#/inventory', spot: '.stat-strip, #tbl' },
  { role: 'accounts', title: 'A distributor orders', say: 'Stock and the credit limit are checked while the order is typed.', at: '#/orders', spot: '#newOrder', acts: [
    ['Fill in an order', async () => {
      const [ds, st] = await Promise.all([get('/api/distributors'), get('/api/inventory/stock')]);
      const d = ds.filter((x) => x.active).sort((a, b) => (a.overdue > 0) - (b.overdue > 0) || (b.creditLimit - b.exposure) - (a.creditLimit - a.exposure))[0];
      const ps = st.products.filter((p) => p.unit === 'Sheet' && p.available >= 20).sort((a, b) => b.available - a.available).slice(0, 2);
      $('#newOrder').click();
      const f = await modal('The order form');
      await type(f.distributorId, d.id);
      const rows = f.querySelectorAll('[data-line]');
      for (const [i, p] of ps.entries()) { await type(rows[i].querySelector('[name=productId]'), p.id); await type(rows[i].querySelector('[name=qty]'), Math.min(i ? 25 : 40, Math.floor(p.available / 2))); }
    }],
    ['Place the order', async () => { await save(); await until('#approve, .timeline', 'The order'); spot('#approve'); }],
    ['Approve it', async () => { const b = $('#approve'); if (!b) throw new Error('This order needs the Managing Director. Press Next step to go on.'); b.click(); await until(() => !b.isConnected, 'The approval'); spot('.timeline'); }]] },
  { role: 'production', title: 'Load the truck', say: 'Pick one of your own trucks. Stock, loading slip, GST invoice and e-way bill happen together.', at: '#/dispatch', spot: '#ready', acts: [
    ['Choose a truck', async () => { const b = $('#ready [data-dispatch]'); if (!b) throw new Error('No approved order is waiting. Do the order step first.'); [...document.querySelectorAll('#ready [data-dispatch]')].sort((a, c) => (a.dataset.dispatch < c.dataset.dispatch ? 1 : -1))[0].click(); await modal('The dispatch form'); }],
    ['Dispatch it', async () => { await save(); await until(() => /^#\/dispatch\/.+/.test(location.hash) && $('#page h1, #page .doc, #page .slip'), 'The loading slip'); }]] },
  { role: 'production', title: 'The distributor gets an SMS', say: 'Written by itself when the truck left. In this demo it is shown here, not sent to a phone.', at: '#/messages?ch=SMS', spot: '.msg' },
  { role: 'accounts', title: 'GST invoice is ready', say: 'Made from the same entry, with HSN, tax split and amount in words. Nobody typed it.', at: async () => `#/invoice/${encodeURIComponent((await get('/api/dispatch')).dispatches[0].invoiceId)}` },
  { role: 'accounts', title: 'Money comes in', say: 'The payment settles the oldest unpaid invoices first.', at: '#/finance', spot: '#addRcpt', acts: [
    ['Fill in a payment', async () => { $('#addRcpt').click(); const f = await modal('The payment form'); const d = (await get('/api/distributors')).filter((x) => x.outstanding > 1000).sort((a, b) => b.overdue - a.overdue)[0]; await type(f.distributorId, d.id); await type(f.amount, Math.min(250000, Math.round(d.overdue || d.outstanding))); await type(f.ref, 'UTIB26356004182'); }],
    ['Save the payment', async () => { await save(); await wait(500); }]] },
  { role: 'accounts', title: 'Tally without retyping', say: 'New sales, payments and purchases go in one file. It can also run by itself once Tally is connected.', at: '#/finance?tab=tally', spot: '#tf' },
  { role: 'accounts', title: 'Supplies and glue', say: 'Resin, hardener, belts and gloves: what is left, what was used, and how many days it will last.', at: '#/stores' },
  { role: 'owner', title: "The Managing Director's morning", say: 'Made, sent and running short, then twelve weeks of stock value, sheets and recovery.', at: '#/dashboard', spot: '.daily' },
  { role: 'owner', title: 'What to buy, and how much', say: 'Worked out from real use: reorder now, buy this week, or not sold in 90 days.', at: '#/review', spot: '#buy' },
  { role: 'owner', title: 'Low stock on WhatsApp', say: 'One alert per item when it runs low. In this demo the message is shown, not sent.', at: '#/messages?ch=WhatsApp', spot: '.msg' },
  { role: 'owner', title: 'Only the big decisions', say: 'Orders over the credit limit and stock differences wait here for the MD.', at: '#/approvals', spot: '.apr-card' },
  { role: 'owner', title: 'Who took what, every month', say: 'Each distributor in sheets, square feet and value. Loads by truck are below.', at: '#/reports?tab=distributors', spot: '#dm' },
  { role: 'owner', title: 'Your people, your data', say: 'Up to 10 logins, a history of every change, and one button to download everything.', at: '#/admin?tab=data', spot: '#dl' },
];

let st = null, box = null, busy = false, moving = false;
const load = () => { try { st = JSON.parse(sessionStorage.getItem(KEY)); } catch { st = null; } if (st && !STEPS[st.i]) st = null; };
const keep = () => { try { if (st) sessionStorage.setItem(KEY, JSON.stringify(st)); else sessionStorage.removeItem(KEY); } catch { /* private window */ } };

function spot(sel) {
  document.querySelectorAll('.tour-spot').forEach((x) => x.classList.remove('tour-spot'));
  const el = sel && $(sel);
  if (!el) return;
  el.classList.add('tour-spot');
  const r = el.getBoundingClientRect();
  if (r.top < 90 || r.bottom > innerHeight - 200) el.scrollIntoView({ block: r.height > innerHeight * 0.6 ? 'start' : 'center', behavior: reduce() ? 'auto' : 'smooth' });
}

async function open(i) {
  if (busy) return;
  busy = true; moving = true; st = { i, a: 0 }; keep(); draw();
  document.querySelectorAll('.toasts > *').forEach((x) => x.remove());
  const s = STEPS[i];
  try {
    if (session.user?.role !== s.role) { const r = await api('/api/auth/demo-login', { method: 'POST', body: { role: s.role } }); setToken(r.token); await startSession(r.token); }
    const hash = typeof s.at === 'function' ? await s.at() : s.at;
    const drawn = new Promise((ok) => { document.addEventListener('erp:page', ok, { once: true }); setTimeout(ok, 5000); });
    go(hash);
    await drawn;
    if (s.spot) { await until(s.spot, 'This screen', 5000).catch(() => {}); spot(s.spot); }
    say('');
  } catch (e) { say(e.message); } finally { busy = false; moving = false; draw(); }
}
let note = '';
const say = (t) => { note = t; };

async function press() {
  if (busy) return;
  if (!st) { await open(0); return; }
  const act = STEPS[st.i].acts?.[st.a];
  if (!act) { if (st.i + 1 < STEPS.length) await open(st.i + 1); else finish(); return; }
  busy = true; say(''); draw();
  try { await act[1](); st.a += 1; keep(); } catch (e) { say(e.message); } finally { busy = false; draw(); }
}
function finish() { st = null; keep(); list(true); }
function close() { st = null; keep(); say(''); spot(null); box?.remove(); box = null; document.body.classList.remove('touring'); }

function mount() {
  if (box?.isConnected) return;
  box = document.createElement('section');
  box.className = 'tour no-print'; box.setAttribute('aria-label', 'Guided demo');
  document.body.append(box); document.body.classList.add('touring');
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.step) open(Number(b.dataset.step));
    else if (b.dataset.t === 'go') press();
    else if (b.dataset.t === 'back') open(Math.max(0, st.i - 1));
    else if (b.dataset.t === 'list') { if (!busy) list(); }
    else if (b.dataset.t === 'resume') draw();
    else if (b.dataset.t === 'fresh') fresh(b);
    else if (b.dataset.t === 'close') close();
  });
}

function draw() {
  if (!st) return;
  mount();
  const s = STEPS[st.i], act = s.acts?.[st.a], last = st.i === STEPS.length - 1;
  const same = box.dataset.step === String(st.i);
  box.className = `tour no-print${busy ? ' busy' : ''}`; box.dataset.step = st.i;
  box.innerHTML = String(html`<i class="tour-bar"><b style="transform:scaleX(${(st.i + 1) / STEPS.length})"></b></i>
    <header><span class="tour-role">${ROLE[s.role]}</span><button type="button" class="tour-n" data-t="list" aria-label="All steps">${st.i + 1} of ${STEPS.length} ${ic('menu', 'sm')}</button><button type="button" class="tour-x" data-t="close" aria-label="End the guided demo">${ic('x', 'sm')}</button></header>
    <div class="tour-text ${same ? '' : 'fresh'}" aria-live="polite"><h2>${s.title}</h2><p class="${note ? 'warn' : ''}">${note || s.say}</p></div>
    <footer><button type="button" class="tour-back" data-t="back" ${st.i ? '' : raw('disabled')} aria-label="Previous step">${ic('chevronLeft', 'sm')}</button>
      ${act && note ? html`<button type="button" class="tour-skip" data-step="${Math.min(st.i + 1, STEPS.length - 1)}">Skip</button>` : ''}
      <button type="button" class="tour-go" data-t="go">${moving ? 'Opening' : act ? act[0] : last ? 'Finish' : 'Next step'}${act || moving ? '' : ic('chevronRight', 'sm')}</button></footer>`);
}

function list(done = false) {
  mount(); spot(null); box.className = 'tour open no-print'; box.dataset.step = '';
  let role = '';
  box.innerHTML = String(html`<header><h2>${done ? 'That is the whole system' : 'Guided demo'}</h2><button type="button" class="tour-x" data-t="close" aria-label="Close">${ic('x', 'sm')}</button></header>
    <p>${done ? 'Open any part again, or start over with fresh sample data.' : `From a truck of logs to the MD's report in ${fmt(STEPS.length)} steps. It signs in as the right person each time.`}</p>
    <ol>${STEPS.map((s, i) => { const head = s.role !== role; role = s.role; return html`${head ? html`<li class="tour-h">${ROLE[s.role]}</li>` : ''}<li><button type="button" data-step="${i}" ${st?.i === i ? raw('aria-current="step"') : ''}><span>${i + 1}</span>${s.title}</button></li>`; })}</ol>
    <footer><button type="button" class="tour-skip" data-t="fresh">Fresh data</button>${st ? html`<button type="button" class="tour-go" data-t="resume">Continue</button>` : html`<button type="button" class="tour-go" data-step="0">${done ? 'Start again' : 'Start'}</button>`}</footer>`);
  box.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' });
}

async function fresh(b) {
  if (busy) return;
  busy = true; b.disabled = true; b.textContent = 'Clearing';
  try {
    const r = await api('/api/auth/demo-login', { method: 'POST', body: { role: 'owner' } });
    setToken(r.token); await api('/api/admin/reset-demo', { method: 'POST' });
    const again = await api('/api/auth/demo-login', { method: 'POST', body: { role: 'owner' } });
    await startSession(again.token); go('#/dashboard');
    b.textContent = 'Data is fresh';
  } catch (e) { b.textContent = e.message; } finally { busy = false; b.disabled = false; }
}

document.addEventListener('keydown', (e) => {
  if (!box?.isConnected || !st || e.metaKey || e.ctrlKey || e.altKey || box.classList.contains('open')) return;
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName) && !$('.tour-typing');
  if (e.key === 'PageDown' || (e.key === 'ArrowRight' && !typing)) { e.preventDefault(); press(); }
  if (e.key === 'PageUp' || (e.key === 'ArrowLeft' && !typing)) { e.preventDefault(); if (st.i) open(st.i - 1); }
});
// Signing out ends the demo
document.addEventListener('erp:page', () => { if (!session.user) close(); });
window.addEventListener('hashchange', () => { if (location.hash.startsWith('#/login')) close(); });

export function openTour() { load(); if (st) draw(); else list(); }
export function resumeTour() { if (busy) return; load(); if (st) draw(); }
