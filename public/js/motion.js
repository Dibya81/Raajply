// Movement: page changes, rolling numbers, charts that draw when seen, sheets you can drag away.
// Everything here steps aside when the phone or computer is set to reduce motion.
export const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const narrow = matchMedia('(max-width: 720px)');
export const phone = matchMedia('(max-width: 960px)');
export const buzz = (ms = 8) => { try { navigator.vibrate?.(ms); } catch { /* not on this phone */ } };

/** Change the screen inside one smooth transition. kind: fwd, back, tab, same */
let running = null;
export async function swap(update, kind = 'same') {
  const root = document.documentElement;
  if (!document.startViewTransition || reduce() || document.hidden) { update(); return; }
  try { running?.skipTransition(); } catch { /* already over */ }
  root.dataset.nav = kind;
  const t = document.startViewTransition(update);
  running = t;
  t.ready.catch(() => {});
  t.finished.catch(() => {}).finally(() => { if (running === t) { running = null; delete root.dataset.nav; } });
  await t.updateCallbackDone;
}

const STRIP = '0123456789'.split('').join('<br>');
/** Number whose digits roll into place. Call again with a new value and only the digits that changed move. */
export function roll(el, text) {
  text = String(text);
  if (!el) return;
  el.setAttribute('aria-label', text);
  if (reduce()) { el.textContent = text; return; }
  const shape = text.replace(/\d/g, '0');
  if (el.dataset.shape !== shape) {
    const had = !!el.dataset.shape;
    el.dataset.shape = shape; el.classList.add('roll');
    let k = 0;
    el.innerHTML = [...text].map((c) => (/\d/.test(c) ? `<span class="rd" aria-hidden="true"><i style="--d:${had ? c : 0};--k:${k++}">${STRIP}</i></span>` : `<span class="rc" aria-hidden="true">${c === ' ' ? '&nbsp;' : c}</span>`)).join('');
    if (had) return;
    void el.offsetWidth;
  }
  const ds = text.match(/\d/g) || [];
  requestAnimationFrame(() => el.querySelectorAll('.rd > i').forEach((x, i) => x.style.setProperty('--d', ds[i])));
}
export function rollAll(root) { root.querySelectorAll('[data-roll]').forEach((el) => { const t = el.dataset.roll; el.removeAttribute('data-roll'); roll(el, t); }); }

let io = null;
/** Charts and bars draw themselves the first time they are on screen. */
export function drawWhenSeen(root) {
  const list = root.querySelectorAll('.chart, .bar, .draw');
  if (reduce() || !('IntersectionObserver' in window)) { list.forEach((x) => x.classList.add('seen')); return; }
  io ||= new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('seen'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
  list.forEach((x) => { if (!x.classList.contains('seen')) io.observe(x); });
}

/** The line under the chosen tab. It slides because it keeps its name from one screen to the next. */
export function ink(root) {
  root.querySelectorAll('.tabs').forEach((t, i) => {
    const on = t.querySelector('.tab.on');
    if (!on) return;
    if (!on.querySelector('.ink')) { const k = document.createElement('i'); k.className = 'ink'; k.style.viewTransitionName = `ink-${i}`; on.append(k); }
    if (t.scrollWidth > t.clientWidth) t.scrollLeft = Math.max(0, on.offsetLeft - t.offsetLeft - t.clientWidth / 2 + on.offsetWidth / 2);
  });
}
/** Same line for buttons that switch without changing the page. */
export function slideInk(bar) {
  const on = bar.querySelector('[aria-pressed="true"], .on'); if (!on) return;
  let k = bar.querySelector(':scope > .ink-s');
  if (!k) { k = document.createElement('i'); k.className = 'ink-s'; bar.append(k); }
  k.style.transform = `translateX(${on.offsetLeft}px) scaleX(${on.offsetWidth / 100})`;
}

/** Fold a row away, then remove it. */
export async function fold(el, { x = 0 } = {}) {
  if (!el?.isConnected) return;
  if (!reduce()) {
    const h = el.offsetHeight; el.style.overflow = 'hidden';
    await el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${x}px)` }], { duration: 180, easing: 'ease-in', fill: 'forwards' }).finished;
    await el.animate([{ height: `${h}px`, paddingTop: getComputedStyle(el).paddingTop, paddingBottom: getComputedStyle(el).paddingBottom }, { height: 0, paddingTop: 0, paddingBottom: 0 }], { duration: 260, easing: 'cubic-bezier(.2,.7,.2,1)' }).finished;
  }
  el.remove();
}

/** Pull a sheet down to close it. */
export function dragAway(sheet, body, close) {
  let y0 = null, dy = 0, t0 = 0;
  sheet.addEventListener('touchstart', (e) => {
    if (!phone.matches || e.touches.length > 1) return;
    if (e.target.closest('input, select, textarea, .no-drag') || (body.contains(e.target) && body.scrollTop > 0)) return;
    y0 = e.touches[0].clientY; dy = 0; t0 = e.timeStamp;
  }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (y0 === null) return;
    dy = e.touches[0].clientY - y0;
    if (dy < 0) { dy = 0; if (body.contains(e.target)) { y0 = null; sheet.style.transform = ''; sheet.style.transition = ''; return; } }
    sheet.style.transition = 'none'; sheet.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  const end = (e) => {
    if (y0 === null) return;
    y0 = null; sheet.style.transition = '';
    if (dy > 110 || (dy > 30 && dy / (e.timeStamp - t0) > 0.6)) close(); else sheet.style.transform = '';
  };
  sheet.addEventListener('touchend', end); sheet.addEventListener('touchcancel', end);
}

/** Phone menu slides out of the way while reading down a long page and comes back on the way up. */
export function quietNav() {
  let last = 0, at = 0;
  addEventListener('scroll', () => {
    document.body.classList.toggle('scrolled', scrollY > 6);
    if (!phone.matches) return;
    const y = Math.max(0, scrollY), max = document.documentElement.scrollHeight - innerHeight;
    if (Math.sign(y - last) !== Math.sign(last - at)) at = last;
    last = y;
    if (y < 80 || y > max - 60 || at - y > 24) document.body.classList.remove('nav-away');
    else if (y - at > 60 && max > 500) document.body.classList.add('nav-away');
  }, { passive: true });
}
export const showNav = () => document.body.classList.remove('nav-away');

/** The tick on a finished screen. */
export const TICK = '<svg class="tick-big" viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="27"/><path d="M18.500 28.800l6.600 6.600 12.900-13.600"/></svg>';
