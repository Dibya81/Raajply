// The MD's decisions: what is waiting, the swipe cards, and a few seconds to undo before anything is saved.
import { get, post } from './api.js';
import { html, ic, inrShort, fmt, dateShort, todayStr, toast } from './ui.js';
import { can, refreshBadges } from './app.js';
import { reduce, buzz } from './motion.js';
import { sfx } from './sound.js';

const UNDO_MS = 5000;
let waiting = null; // { id, decision, timer, onUndo, bar }

export const shortName = (n) => String(n).replace(/ plywood/i, '').replace('Finished ', '');
const plural = (n, w) => `${fmt(n)} ${w}${Math.abs(n) === 1 ? '' : 's'}`;
export function when(ts) { const d = String(ts).slice(0, 10), t = todayStr(), y = new Date(); y.setDate(y.getDate() - 1); const ys = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`; return (d === t ? 'today' : d === ys ? 'yesterday' : dateShort(d)) + (String(ts).length > 10 ? ` ${ts.slice(11, 16).replace(/^0/, '')}` : ''); }

/** Everything about one request, in words a busy person can decide on. */
async function explain(a, stock) {
  const x = { id: a.id, type: a.type, by: a.requestedByName, ts: a.ts, status: a.status, a, canDecide: a.canDecide, kind: a.typeLabel, title: a.summary, fact: '', yes: '', no: '' };
  if (a.type === 'credit_override') {
    const id = a.detail?.orderId || a.payload?.orderId;
    x.yes = 'it goes to loading'; x.no = 'the order is cancelled';
    try {
      const o = x.order = await get(`/api/sales/orders/${encodeURIComponent(id)}`), d = o.distributor;
      x.after = d.exposure; x.limit = d.creditLimit; x.over = Math.max(0, x.after - x.limit);
      x.sheets = o.lines.reduce((s, l) => s + l.qty, 0);
      x.title = `${d.name} wants another ${inrShort(o.grandTotal)}`; x.fact = `Takes them to ${inrShort(x.after)}. Their limit is ${inrShort(d.creditLimit)}.`;
    } catch { x.fact = a.detail?.distributor || ''; }
  } else if (a.type === 'stock_adjustment' && a.detail) {
    const q = a.detail.qty, p = stock?.products.find((s) => s.id === a.payload?.productId);
    x.kind = q < 0 ? 'Damaged stock' : 'Found stock';
    x.title = `${q < 0 ? 'Write off' : 'Add'} ${plural(Math.abs(q), 'sheet')} of ${shortName(a.detail.product)}`;
    x.fact = p ? `${fmt(p.total)} in the godown now, ${fmt(p.total + q)} after.` : a.detail.reason;
    x.product = p; x.yes = 'the godown stock is corrected'; x.no = 'the stock stays as it is';
  } else if (a.type === 'stock_count' && a.detail) {
    const ls = a.detail.lines || [], net = ls.reduce((s, l) => s + l.diff, 0), day = new Date(a.detail.date).toLocaleDateString('en-IN', { weekday: 'long' });
    x.title = net ? `${day}’s count is ${plural(Math.abs(net), 'sheet')} ${net < 0 ? 'short' : 'over'}` : `${day}’s count has ${plural(ls.length, 'difference')}`;
    x.fact = `${ls.slice(0, 2).map((l) => `${shortName(l.product)} is ${fmt(Math.abs(l.diff))} ${l.diff < 0 ? 'short' : 'over'}`).join(', ')}${ls.length > 2 ? ` and ${ls.length - 2} more` : ''}.`;
    x.yes = 'stock is set to what was counted'; x.no = 'the stock stays as it is';
  }
  return x;
}
export async function loadDecisions(status = 'Pending') {
  const list = (await get(`/api/approvals?status=${encodeURIComponent(status)}`)).filter((a) => a.id !== waiting?.id);
  const stock = list.some((a) => a.type === 'stock_adjustment') && can('inventory.view') ? await get('/api/inventory/stock').catch(() => null) : null;
  return Promise.all(list.slice(0, 40).map((a) => explain(a, stock)));
}

/** Saves after five seconds, so a slip of the thumb can be taken back. */
export function decide(item, decision, onUndo) {
  flushDecisions();
  sfx(decision === 'approve' ? 'success' : 'close'); buzz(12);
  document.querySelector('.undo')?.remove();
  const bar = document.createElement('div');
  bar.className = 'undo'; bar.setAttribute('role', 'status');
  bar.innerHTML = `<i style="animation-duration:${UNDO_MS}ms"></i><span>${decision === 'approve' ? 'Approved' : 'Rejected'}</span><button type="button">Undo</button>`;
  document.body.append(bar);
  const job = waiting = { id: item.id, decision, bar, onUndo };
  job.timer = setTimeout(() => flushDecisions(), UNDO_MS);
  bar.querySelector('button').onclick = () => { if (waiting !== job) return; clearTimeout(job.timer); waiting = null; gone(bar); sfx('tap'); job.onUndo?.(); };
}
const gone = (bar) => { bar.classList.add('out'); setTimeout(() => bar.remove(), 220); };
export async function flushDecisions() {
  const job = waiting; if (!job) return;
  waiting = null; clearTimeout(job.timer); gone(job.bar);
  try { await post(`/api/approvals/${job.id}/decide`, { decision: job.decision }); refreshBadges(); document.dispatchEvent(new CustomEvent('erp:decided', { detail: job.id })); } catch (e) { toast(e.message, 'bad'); job.onUndo?.(); }
}
addEventListener('pagehide', () => { flushDecisions(); });

/** Phone: a small stack of cards. Swipe right to approve, left to reject, or use the buttons. */
export function mountDeck(el, items, { onCount } = {}) {
  const went = {}; let at = 0;
  el.className = 'deck';
  el.innerHTML = String(html`<div class="deck-none">${ic('check')}<b>Nothing is waiting for you</b><span>New requests show up here.</span></div>
    ${items.map((c, i) => html`<article class="dk" data-i="${i}"><div class="dk-k"><span>${c.kind}</span><span class="dk-h"></span></div><h3>${c.title}</h3><p>${c.fact}</p><div class="two"><button type="button" class="btn big" data-no>Reject</button><button type="button" class="btn big primary" data-yes>Approve</button></div></article>`)}`);
  const cards = [...el.querySelectorAll('.dk')];
  const place = () => {
    const left = items.filter((_, i) => !went[i]).length;
    el.classList.toggle('none', !left);
    at = items.findIndex((_, i) => !went[i]); let pos = 0;
    cards.forEach((c, i) => {
      if (went[i]) { c.style.transform = `translateX(${went[i] * 120}%) rotate(${went[i] * 6}deg)`; c.style.opacity = 0; c.style.pointerEvents = 'none'; c.inert = true; return; }
      const p = pos++; c.style.zIndex = 20 - p; c.style.opacity = p > 2 ? 0 : 1; c.inert = p > 0;
      c.style.transform = p ? `translateY(${p * 7}px) scale(${1 - p * 0.04})` : 'none'; c.style.pointerEvents = p ? 'none' : '';
      c.querySelector('.dk-h').textContent = items.length > 1 ? `${i + 1} of ${items.length}` : ''; c.classList.remove('yes', 'no');
    });
    onCount?.(left);
  };
  const send = (i, dir) => { went[i] = dir; place(); decide(items[i], dir > 0 ? 'approve' : 'reject', () => { delete went[i]; place(); }); };
  cards.forEach((c, i) => {
    let x0 = 0, y0 = 0, dx = 0, t0 = 0, on = false, lock = false;
    c.querySelector('[data-yes]').onclick = () => { if (i === at) send(i, 1); };
    c.querySelector('[data-no]').onclick = () => { if (i === at) send(i, -1); };
    c.addEventListener('pointerdown', (e) => { if (i !== at || e.target.closest('button')) return; on = true; lock = false; x0 = e.clientX; y0 = e.clientY; dx = 0; t0 = e.timeStamp; });
    c.addEventListener('pointermove', (e) => {
      if (!on) return; dx = e.clientX - x0;
      if (!lock) { if (Math.abs(dx) < 6) return; if (Math.abs(e.clientY - y0) > Math.abs(dx)) { on = false; return; } lock = true; c.setPointerCapture(e.pointerId); c.classList.add('drag'); }
      c.style.transform = `translateX(${dx}px) rotate(${dx / 70}deg)`;
      const say = dx > 40 ? 'Approve' : dx < -40 ? 'Reject' : '';
      c.classList.toggle('yes', dx > 40); c.classList.toggle('no', dx < -40);
      const h = c.querySelector('.dk-h'), was = h.textContent; h.textContent = say || (items.length > 1 ? `${i + 1} of ${items.length}` : ''); if (say && was !== say) buzz(5);
      const n = cards.find((k, j) => j > i && !went[j]); if (n && !reduce()) { const p = Math.min(1, Math.abs(dx) / 160); n.style.transform = `translateY(${7 - 7 * p}px) scale(${0.96 + 0.04 * p})`; }
    });
    const end = (e) => { if (!on) return; on = false; c.classList.remove('drag'); if (!lock) return; const v = dx / Math.max(1, e.timeStamp - t0); if (e.type === 'pointerup' && (Math.abs(dx) > 110 || (Math.abs(dx) > 40 && Math.abs(v) > 0.55))) send(i, Math.sign(dx)); else place(); };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  });
  place();
}

/** Computer: the same requests as a plain list. */
export function mountDecisionList(el, items, { onCount } = {}) {
  const res = {};
  el.innerHTML = items.length ? String(html`${items.map((c, i) => html`<article class="dl" data-i="${i}"><a href="#/approvals/${c.id}"><b>${c.title}</b></a><p>${c.fact}</p><div class="dl-b"></div></article>`)}`) : String(html`<div class="empty left">Nothing is waiting for you. New requests show up here.</div>`);
  const draw = (i) => {
    const b = el.querySelector(`[data-i="${i}"] .dl-b`);
    b.innerHTML = String(res[i] ? html`<span class="ok-line">${ic('check')}${res[i] === 'approve' ? 'Approved' : 'Rejected'}</span>` : html`<button type="button" class="btn primary" data-d="approve">Approve</button><button type="button" class="btn" data-d="reject">Reject</button>`);
    onCount?.(items.filter((_, k) => !res[k]).length);
  };
  items.forEach((_, i) => draw(i));
  el.onclick = (e) => { const b = e.target.closest('[data-d]'); if (!b) return; const i = Number(b.closest('[data-i]').dataset.i); res[i] = b.dataset.d; draw(i); decide(items[i], res[i], () => { delete res[i]; if (el.isConnected) draw(i); }); };
}

export function limitBar(x) {
  const total = Math.max(x.after, x.limit), at = Math.min(100, (x.limit / total) * 100);
  return html`<div class="lim"><span style="width:${at}%"></span><i></i></div><div class="lim-t"><span>Limit ${inrShort(x.limit)}</span>${x.over ? html`<span class="late">${inrShort(x.over)} over</span>` : html`<span>${inrShort(x.limit - x.after)} left</span>`}</div>`;
}
