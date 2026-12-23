// Home, one for each role. The wood panel carries the one figure that person starts the day with.
import { get, post } from '../api.js';
import { html, raw, ic, inrShort, fmt, dateShort, toast } from '../ui.js';
import { session, can, go, refreshBadges, useFlow } from '../app.js';
import { phone, roll, slideInk, fold } from '../motion.js';
import { loadDecisions, mountDeck, mountDecisionList, when, shortName } from '../decide.js';
import { barChart } from '../charts.js';

const DAY = ['S', 'M', 'T', 'W', 'T', 'F', 'S'], DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const dow = (d) => new Date(`${d}T12:00`).getDay();
export const slab = (photo, inner, cls = '') => html`<section class="slab ${cls}"><img src="/img/app/slab-${photo}.jpg" alt=""><div class="slab-in">${inner}</div></section>`;
export const h2 = (t, r = '') => html`<div class="h2"><h2>${t}</h2><span>${r}</span></div>`;
export const line = (l, r, href, late, sub) => html`<a class="kv ${sub ? 'tall' : ''}" href="${href}"><span>${l}${sub ? html`<small>${sub}</small>` : ''}</span><b class="${late ? 'late' : ''}">${r}</b></a>`;
const days = (n) => `${n} day${n === 1 ? '' : 's'}`;
const glue = (n) => n.split(' (')[0].replace(/ formaldehyde/, '');
const recent = (d) => html`${h2('Just now', can('audit.view') ? html`<a href="#/admin?tab=audit">History</a>` : '')}<div class="kvs">${d.activity.slice(0, 5).map((a) => html`<div class="kv tall"><span>${a.summary}<small>${a.user.split(' ')[0]}, ${when(a.ts)}${a.entityId && !a.summary.includes(a.entityId) ? `, ${a.entityId}` : ''}</small></span></div>`)}</div>`;

let live = 0;
export async function render(el) {
  clearTimeout(live);
  await ({ owner: md, accounts, production }[session.user.role] || md)(el);
}

// ---------- Twelve weeks, one figure at a time ----------
export function metricList(d) {
  const w = d.salesWeeks || [], t = d.trends || [];
  return [
    w.length && { k: 'Sales', v: w.map((x) => x.sales), at: w.map((x) => x.label), f: inrShort, t: 'Sold in the week to' },
    w.length && { k: 'Money in', v: w.map((x) => x.collections), at: w.map((x) => x.label), f: inrShort, t: 'Received in the week to' },
    t.length && { k: 'Sheets', v: t.map((x) => x.sheets || 0), at: t.map((x) => x.end), f: (n) => fmt(Math.round(n)), t: 'Sheets made in the week to' },
    t.length && { k: 'Stock', v: t.map((x) => x.stock || 0), at: t.map((x) => x.end), f: inrShort, t: 'Plywood in the godown on' },
    t.length && { k: 'Recovery', v: t.map((x) => x.recovery || 0), at: t.map((x) => x.end), f: (n) => `${fmt(Math.round(n * 10) / 10)}%`, t: 'Of the log became veneer, week to', from: 50 },
  ].filter(Boolean);
}
export function mountMetrics(el, d) {
  const M = metricList(d); let m = 0, w = M[0].v.length - 1;
  el.innerHTML = String(html`<div class="mx-t" role="group" aria-label="Figure">${M.map((x, i) => html`<button type="button" data-m="${i}" aria-pressed="${i === 0}">${x.k}</button>`)}</div>
    <div class="mx-h"><span class="huge" data-big></span><span class="mx-c" data-cap></span></div>
    <div class="mx-b draw">${M[0].v.map((_, i) => html`<button type="button" data-w="${i}" style="--i:${i}"><i></i></button>`)}</div><div class="mx-x"><span></span><span></span></div>`);
  const draw = () => {
    const x = M[m], top = Math.max(...x.v), low = x.from || 0;
    roll(el.querySelector('[data-big]'), x.f(x.v[w])); el.querySelector('[data-cap]').textContent = `${x.t} ${dateShort(x.at[w])}`;
    el.querySelectorAll('[data-w]').forEach((b, i) => { b.setAttribute('aria-pressed', String(i === w)); b.setAttribute('aria-label', `${dateShort(x.at[i])}, ${x.f(x.v[i])}`); b.firstElementChild.style.height = `${Math.max(2, ((x.v[i] - low) / (Math.max(top, low + 1) - low)) * 100)}%`; });
    el.querySelectorAll('[data-m]').forEach((b, i) => b.setAttribute('aria-pressed', String(i === m)));
    const ends = el.querySelectorAll('.mx-x span'); ends[0].textContent = dateShort(x.at[0]); ends[1].textContent = dateShort(x.at[x.at.length - 1]);
    slideInk(el.querySelector('.mx-t'));
  };
  el.onclick = (e) => { const a = e.target.closest('[data-m]'), b = e.target.closest('[data-w]'); if (a) m = Number(a.dataset.m); else if (b) w = Number(b.dataset.w); else return; draw(); };
  // Slide a finger along the bars to read each week
  const bars = el.querySelector('.mx-b');
  bars.addEventListener('pointermove', (e) => { if (!e.buttons && e.pointerType !== 'touch') return; const r = bars.getBoundingClientRect(), i = Math.max(0, Math.min(M[m].v.length - 1, Math.floor(((e.clientX - r.left) / r.width) * M[m].v.length))); if (i !== w) { w = i; draw(); } });
  draw(); requestAnimationFrame(() => { if (el.isConnected) slideInk(el.querySelector('.mx-t')); });
  document.addEventListener('erp:shown', draw, { once: true });
}
export const owes = (list) => html`<div class="kvs">${list.map((x) => line(x.name, inrShort(x.outstanding), `#/distributors/${x.id}`, false, x.overdue > 0 ? html`<em class="late">${inrShort(x.overdue)} late</em>` : x.city))}</div>`;

// ---------- Managing Director ----------
async function md(el) {
  const [d, items, st] = await Promise.all([get('/api/dashboard'), loadDecisions(), can('stores.view') ? get('/api/stores').catch(() => null) : null]);
  const mine = items.filter((x) => x.canDecide), p14 = d.production14 || [], wk = p14.slice(-7), before = p14.slice(0, -7);
  const sum = (l) => l.reduce((a, x) => a + x.sheets, 0), now = sum(wk), was = sum(before), max = Math.max(...p14.map((x) => x.sheets), 1);
  const ch = was ? Math.round(((now - was) / was) * 100) : 0;
  const kpi = (k) => d.kpis.find((x) => x.key === k) || d.kpis.find((x) => new RegExp(k, 'i').test(x.label));
  const owed = kpi('receiv') || kpi('outstand') || kpi('owe'), low = (st?.items || []).filter((x) => x.daysLeft !== null).sort((a, b) => a.daysLeft - b.daysLeft)[0];
  const last = d.trends?.[d.trends.length - 1], { made, sent, short } = d.daily || {};
  el.innerHTML = String(html`<div class="home home-md">
    <div class="split wide-l">
      ${slab('md', html`<div class="wk"><div class="wk-l"><span class="wk-t only-pc">Sheets in 7 days</span><span class="huge" data-hero></span><span class="wk-c" data-cap></span></div>
        <div class="wk-b draw" role="group" aria-label="Sheets made each day">${p14.map((x, i) => html`<button type="button" class="${i < 7 ? 'old' : ''}" data-day="${i}" style="--i:${i}" aria-label="${DAYS[dow(x.date)]} ${dateShort(x.date)}, ${fmt(x.sheets)} sheets"><b>${x.sheets ? fmt(x.sheets) : ''}</b><i style="height:${Math.max(2, Math.round((x.sheets / max) * 100))}%"></i><span class="only-phone-i">${DAY[dow(x.date)]}</span><span class="only-pc">${Number(x.date.slice(8))}</span></button>`)}</div></div>`, 'slab-md')}
      <section class="dec">${h2('Waiting for you', html`<a href="#/approvals" data-left></a>`)}<div data-deck></div></section>
    </div>
    <div class="kvs top-lines">${low && low.daysLeft < 14 ? line(glue(low.name), `${days(low.daysLeft)} left`, '#/review', true) : ''}${kpi('sales') ? line('Sold this month', inrShort(kpi('sales').value), '#/business') : ''}${owed ? line('Owed to us', inrShort(owed.value), '#/distributors') : ''}${last ? line('Recovery', `${fmt(Math.round(last.recovery * 10) / 10)}%`, '#/reports?tab=production') : ''}</div>
    <div class="split wide-l">
      <section><div class="only-phone-b">${h2('Twelve weeks')}</div><div data-metrics></div></section>
      <section>${h2('Who owes us', owed ? inrShort(owed.value) : '')}${owes((d.topOutstanding || []).slice(0, 6))}</section>
    </div>
    <div class="split">
      <section>${h2('Today')}<div class="kvs daily">${made ? line('Made', `${fmt(made.today)} sheets`, '#/production', false, `${fmt(made.yesterday)} yesterday`) : ''}${sent ? line('Sent', `${fmt(sent.today.sheets)} sheets`, '#/dispatch', false, `${sent.today.loads} truck${sent.today.loads === 1 ? '' : 's'}, ${fmt(sent.yesterday.sheets)} sheets yesterday`) : ''}${short ? line('Running short', `${short.count} item${short.count === 1 ? '' : 's'}`, '#/review', short.count > 0, short.names.map(glue).join(', ')) : ''}</div></section>
      <section>${recent(d)}</section>
    </div></div>`);
  let day = -1;
  const hero = el.querySelector('[data-hero]'), cap = el.querySelector('[data-cap]');
  const show = () => {
    const x = p14[day];
    roll(hero, fmt(x ? x.sheets : now));
    cap.textContent = x ? `sheets on ${DAYS[dow(x.date)]}, ${dateShort(x.date)}` : phone.matches ? `sheets in 7 days${was ? `, ${Math.abs(ch)}% ${ch < 0 ? 'fewer' : 'more'} than the week before` : ''}` : `${fmt(was)} in the 7 days before`;
    el.querySelectorAll('[data-day]').forEach((b, i) => { b.classList.toggle('dim', day >= 0 && i !== day); b.setAttribute('aria-pressed', String(i === day)); });
  };
  el.querySelector('.wk-b').onclick = (e) => { const b = e.target.closest('[data-day]'); if (b) { const i = Number(b.dataset.day); day = day === i ? -1 : i; show(); } };
  show();
  const left = el.querySelector('[data-left]');
  (phone.matches ? mountDeck : mountDecisionList)(el.querySelector('[data-deck]'), mine, { onCount: (n) => { left.textContent = phone.matches ? (n ? 'Details' : '') : n ? String(n) : ''; } });
  mountMetrics(el.querySelector('[data-metrics]'), d);
  // The MD's screen keeps itself up to date while it is open, and only redraws when something changed
  const page = location.hash, was0 = JSON.stringify(d);
  const again = async () => {
    if (!el.isConnected || location.hash !== page) return;
    if (!document.hidden && scrollY < 40 && !document.querySelector('.modal-bg, .cmdk-bg, .sheet-bg, .undo, .dk.drag')) {
      const f = await get('/api/dashboard').catch(() => null);
      if (f && el.isConnected && JSON.stringify(f) !== was0) { go(page); return; }
    }
    live = setTimeout(again, 60000);
  };
  live = setTimeout(again, 60000);
}

// ---------- Accounts ----------
const pct = (a, b) => `${Math.min(100, (a / b) * 100)}%`;
async function accounts(el) {
  const [d, ds, orders, tally, due] = await Promise.all([get('/api/dashboard'), get('/api/distributors'), get('/api/sales/orders'), can('tally.export') ? get('/api/tally') : null, get('/api/finance/statements/compliance')]);
  const late = ds.filter((x) => x.overdue > 0).sort((a, b) => b.overdue - a.overdue), total = late.reduce((a, x) => a + x.overdue, 0);
  const n = tally ? tally.pending.sales + tally.pending.receipts + tally.pending.purchases : 0, ap = orders.filter((o) => o.status === 'Pending approval'), open = orders.filter((o) => ['Pending approval', 'On hold (credit)', 'Approved'].includes(o.status)).slice(0, 7);
  const payTo = (x) => (useFlow() ? `#/payment/${x.id}` : `#/finance?tab=receipts&new=receipt&d=${x.id}`);
  el.innerHTML = String(html`<div class="home home-acc">
    ${slab('acc', html`<div class="lt"><div class="lt-l"><span>${late.length ? 'Late from distributors' : 'Nobody is late'}</span><span class="huge" data-roll="${inrShort(total)}"></span></div>
      <div class="lt-r">${late.slice(0, 3).map((x) => html`<div class="lt-i"><a class="lt-n" href="${phone.matches ? payTo(x) : `#/distributors/${x.id}`}"><span>${x.name}</span><b>${inrShort(x.overdue)}</b><span class="only-phone-i">${ic('chevronRight', 'sm')}</span></a><a class="lt-c only-pc" href="tel:${x.phone.replace(/\s/g, '')}" aria-label="Call ${x.name}">${ic('phone')}</a><a class="btn on-wood only-pc" href="${payTo(x)}">Record payment</a></div>`)}</div></div>`)}
    ${phone.matches ? html`<section class="gap">${h2(ap.length ? 'Orders to approve' : 'No orders to approve', ap.length || '')}<div class="kvs" data-ap>${ap.slice(0, 5).map((o) => { const x = ds.find((k) => k.id === o.distributorId); return html`<div class="oa" data-o="${o.id}"><a href="#/orders/${o.id}"><b>${o.distributor}</b><span>${fmt(o.sheets)} sheets, ${inrShort(o.grandTotal)}</span>${x?.overdue ? html`<span class="late">${inrShort(x.overdue)} late</span>` : ''}</a><button type="button" class="btn" data-ok="${o.id}">Approve</button></div>`; })}</div></section>
      <section class="gap">${h2('Books')}<div class="kvs">${tally ? html`<a class="kv tall" href="#/finance?tab=tally"><span>Send to Tally<small>${n ? `${n} new entries` : 'Everything is sent'}</small></span><i class="rnd">${ic('upRight')}</i></a>` : ''}${due.slice(0, 3).map((x) => line(x.title, x.daysLeft ? days(x.daysLeft) : 'Today', '#/finance?tab=tds', x.daysLeft < 4, `Due ${dateShort(x.date)}`))}</div></section>
      <section class="gap">${h2('This month')}<div class="kvs">${d.kpis.map((k) => line(k.label, k.unit === '₹' ? inrShort(k.value) : `${fmt(k.value)}${k.unit === '%' ? '%' : k.unit ? ` ${k.unit}` : ''}`, k.href || '#/finance'))}</div></section>
      <section class="gap">${recent(d)}</section>`
    : html`<div class="tri"><section>${h2('Open orders', open.length)}<div class="ol" data-list>${open.map((o, i) => html`<button type="button" data-i="${i}"><span><b>${o.distributor}</b><small>${o.no}, ${fmt(o.sheets)} sheets</small></span><span class="n">${inrShort(o.grandTotal)}</span><span class="s"></span></button>`)}</div><a class="more-a" href="#/orders">All orders</a></section>
      <section class="od" data-od></section>
      <section>${h2('Books')}${tally ? html`<div class="bk"><span class="huge s" data-roll="${n}"></span><p>${n === 1 ? 'entry' : 'entries'} not in Tally</p><a class="btn" href="#/finance?tab=tally">Send to Tally</a></div>` : ''}<div class="kvs">${due.slice(0, 4).map((x) => html`<a class="kv tall" href="#/finance?tab=tds"><span>${x.title}<small>${dateShort(x.date)}, ${x.daysLeft ? `in ${days(x.daysLeft)}` : 'today'}</small></span></a>`)}</div></section></div>
      <div class="split"><section>${h2('This month')}<div class="kvs">${d.kpis.map((k) => line(k.label, k.unit === '₹' ? inrShort(k.value) : `${fmt(k.value)}${k.unit === '%' ? '%' : k.unit ? ` ${k.unit}` : ''}`, k.href || '#/finance'))}</div></section><section>${recent(d)}</section></div>`}</div>`);
  const ok = async (id, btn) => { btn.disabled = true; try { await post(`/api/sales/orders/${encodeURIComponent(id)}/approve`); refreshBadges(); return true; } catch (e) { toast(e.message, 'bad'); btn.disabled = false; return false; } };
  const box = el.querySelector('[data-ap]');
  if (box) box.onclick = async (e) => { const b = e.target.closest('[data-ok]'); if (!b || !(await ok(b.dataset.ok, b))) return; const r = b.closest('.oa'); b.outerHTML = String(html`<span class="ok-line">${ic('check')}Approved</span>`); setTimeout(() => fold(r).then(() => { if (!box.isConnected) return; const k = box.children.length, h = box.previousElementSibling; h.querySelector('h2').textContent = k ? 'Orders to approve' : 'No orders to approve'; h.querySelector('span').textContent = k || ''; }), 900); };
  const list = el.querySelector('[data-list]');
  if (list && open.length) {
    let seq = 0; const label = (o) => ({ 'Pending approval': 'To approve', 'On hold (credit)': 'With the MD', Approved: 'Ready to load' }[o.status]);
    const paint = () => list.querySelectorAll('[data-i]').forEach((b, i) => { const s = b.querySelector('.s'); s.textContent = label(open[i]); s.classList.toggle('late', open[i].status !== 'Approved'); });
    const pick = async (i) => {
      const my = ++seq, o = open[i]; list.querySelectorAll('[data-i]').forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
      const x = await get(`/api/sales/orders/${encodeURIComponent(o.id)}`); if (my !== seq) return;
      const c = x.distributor, od = el.querySelector('[data-od]'), used = Math.max(0, c.exposure - x.grandTotal);
      od.innerHTML = String(html`<div class="t2">${x.no}, ${c.city}</div><h2>${c.name}</h2><div class="huge s" data-n>${inrShort(x.grandTotal)}</div><div class="kvs">${x.lines.map((l) => html`<div class="kv sm"><span>${shortName(l.name)}</span><b>${fmt(l.qty)}</b></div>`)}</div>
        <div class="cr"><span style="width:${pct(used, c.creditLimit)}"></span><span class="new" style="width:${pct(x.grandTotal, c.creditLimit)}"></span></div><div class="lim-t"><span>${c.overdue ? html`<em class="late">${inrShort(c.overdue)} late</em>` : 'Nothing late'}</span><span>Limit ${inrShort(c.creditLimit)}</span></div>
        <div class="od-f">${x.canApprove ? html`<button type="button" class="btn big primary" data-go>Approve order</button>` : html`<a class="btn big" href="#/orders/${x.id}">Open order</a>`}</div>`);
      const g = od.querySelector('[data-go]');
      if (g) g.onclick = async () => { if (await ok(x.id, g)) { o.status = 'Approved'; paint(); g.outerHTML = String(html`<span class="ok-line big">${ic('check')}Approved, ready to load</span>`); } };
    };
    list.onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) pick(Number(b.dataset.i)); };
    paint(); await pick(0);
  }
}

// ---------- Production ----------
async function production(el) {
  const [d, wos, disp, st, cnt] = await Promise.all([get('/api/dashboard'), get('/api/production/work-orders'), get('/api/dispatch'), get('/api/stores'), get('/api/stock-counts')]);
  const run = wos.filter((w) => w.status === 'In progress'), ready = [...disp.ready].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.no < b.no ? -1 : 1));
  const num = (w) => String(Number(w.no.replace(/\D/g, ''))), rec = (w) => (w ? (useFlow() ? `#/sheets/${w.id}` : `#/production/${w.id}`) : '#/production?new=1');
  const about = (w) => `${w.logs} ${w.species.toLowerCase()} logs, started ${when(w.date)}`;
  const supplies = st.items.filter((x) => x.daysLeft !== null).sort((a, b) => a.daysLeft - b.daysLeft), low = supplies.filter((x) => x.status !== 'OK');
  const dueTxt = cnt.dueToday ? 'Due today' : cnt.doneToday ? 'Done today' : `Due ${cnt.nextDueDay}`, sheets = d.kpis.find((k) => /godown/i.test(k.label)) || null;
  const stock = await get('/api/inventory/stock'), inGodown = stock.products.filter((p) => p.unit === 'Sheet').reduce((a, p) => a + p.total, 0);
  const load = (o) => (useFlow() ? `#/load/${o.id}` : `#/dispatch?load=${o.id}`);
  const acts = [['Logs arrived', 'calc', useFlow() ? '#/arrival' : '#/yard?new=1', ''], ['Scan a tag', 'scan', '#/scan', ''], ['Count stock', 'list', useFlow() ? '#/count' : '#/inventory?tab=count&new=1', dueTxt], ['Start peeling', 'factory', '#/production?new=1', '']];
  const chart = html`${h2('Sheets made', 'Last 14 days')}<div class="chart">${raw(barChart({ data: (d.production14 || []).map((x) => ({ label: String(Number(x.date.slice(8))), values: [x.sheets] })), series: [{ name: 'Sheets', color: '#1b1a18' }], height: 220 }))}</div>`;
  el.innerHTML = String(html`<div class="home home-prod">
    ${slab('prod', run.length ? html`<div class="la"><div class="la-l"><div class="la-h"><span>On the lathe</span><span class="only-phone-i dots">${run.length > 1 ? run.slice(0, 4).map((w, i) => html`<button type="button" data-b="${i}" aria-label="Batch ${num(w)}">${num(w)}</button>`) : ''}</span></div>
        <div class="only-phone-b"><span class="huge" data-cft></span><span class="u"> CFT</span></div><div class="only-pc huge m">Batch ${num(run[0])}</div><p data-about></p></div><a class="btn big on-wood" data-rec href="">Record sheets made</a></div>`
      : html`<div class="la"><div class="la-l"><div class="la-h"><span>On the lathe</span></div><div class="huge m">Nothing yet</div><p>Send logs to the lathe to start a batch.</p></div><a class="btn big on-wood" href="#/production?new=1">Start peeling</a></div>`)}
    ${phone.matches ? html`<nav class="acts" aria-label="Start">${acts.map(([t, i, h, b]) => html`<a href="${h}">${ic(i)}<span>${t}</span><small>${b}</small>${ic('chevronRight', 'sm')}</a>`)}</nav>
      <section class="gap">${h2('Next')}<div class="kvs">${ready.length ? html`<a class="kv tall" href="#/load"><span>Load ${ready.length} order${ready.length === 1 ? '' : 's'}<small>${ready[0].distributor.split(' ')[0]} first, ${when(ready[0].date) === 'today' ? 'ordered today' : `waiting since ${when(ready[0].date)}`}</small></span>${ic('chevronRight', 'sm')}</a>` : ''}${low.slice(0, 3).map((x) => line(glue(x.name), `${days(x.daysLeft)} left`, '#/stores', true, `${fmt(Math.round(x.qty))} ${x.unit.toLowerCase()} in stores`))}${!ready.length && !low.length ? html`<div class="empty left">Nothing is waiting.</div>` : ''}</div></section>
      <section class="gap">${chart}</section><section class="gap">${recent(d)}</section>`
    : html`<div class="big4">${[[d.yard ? d.yard.logs : 0, 'logs in the yard', '#/yard'], [run.length, run.length === 1 ? 'batch running' : 'batches running', '#/production'], [inGodown, 'sheets in the godown', '#/inventory'], [ready.length, ready.length === 1 ? 'order to load' : 'orders to load', '#/dispatch']].map(([v, t, h]) => html`<a href="${h}"><span class="huge s" data-roll="${fmt(v)}"></span><span class="t2">${t}${ic('chevronRight', 'sm')}</span></a>`)}</div>
      <div class="tri even"><section>${h2('Also running')}<div class="kvs">${run.slice(1, 4).map((w) => html`<div class="bk"><b>Batch ${num(w)}</b><p>${w.logs} ${w.species.toLowerCase()} logs, ${fmt(Math.round(w.inputCft))} CFT, since ${when(w.date)}</p><a class="btn" href="${rec(w)}">Record sheets</a></div>`)}<a class="kv tall" href="#/inventory?tab=count"><span>Stock count<small>${dueTxt}</small></span>${ic('chevronRight', 'sm')}</a></div></section>
        <section>${h2('To load', ready.length || '')}<div class="kvs">${ready.slice(0, 5).map((o, i) => html`<div class="oa"><a href="${load(o)}"><b>${o.distributor}</b><span>${o.no}, ordered ${when(o.date)}</span></a><a class="btn ${i ? '' : 'primary'}" href="${load(o)}">Load</a></div>`)}${ready.length ? '' : html`<div class="empty left">No orders are waiting for a truck.</div>`}</div></section>
        <section>${h2('Supplies left')}<div class="kvs">${supplies.slice(0, 6).map((x) => line(glue(x.name), days(x.daysLeft), '#/stores', x.status !== 'OK'))}</div></section></div>
      <div class="split"><section>${chart}</section><section>${recent(d)}</section></div>`}</div>`);
  if (run.length) {
    const show = (i) => { const w = run[i]; const c = el.querySelector('[data-cft]'); if (c) roll(c, fmt(Math.round(w.inputCft))); el.querySelector('[data-about]').textContent = phone.matches ? about(w) : `${w.logs} ${w.species.toLowerCase()} logs, ${fmt(Math.round(w.inputCft))} CFT. Expect about ${fmt(Math.round(w.inputCft * 0.75))} CFT of veneer.`; el.querySelector('[data-rec]').href = rec(w); el.querySelectorAll('[data-b]').forEach((b, k) => b.setAttribute('aria-pressed', String(k === i))); };
    el.querySelectorAll('[data-b]').forEach((b, i) => { b.onclick = () => show(i); }); show(0);
  }
}
