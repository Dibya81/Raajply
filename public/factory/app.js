// Raajply factory: three pages. Production writes, Finance sees money, Admin sees everything.
import { $, $$, html, raw, ic, fmt, rs, api, toast, busy, panel, dmy } from './ui.js';
import * as production from './production.js';
import * as finance from './finance.js';
import * as admin from './admin.js';

export let me = null;
const PAGES = {
  production: { label: 'Production', icon: 'factory', tabs: { orders: ['Orders', 'cart'], workers: ['Workers', 'users'], godown: ['Godown', 'boxes'], expenses: ['Expenses', 'receipt'] }, view: production },
  finance: { label: 'Finance', icon: 'rupee', tabs: { analytics: ['Analytics', 'chart'], compare: ['Compare', 'swap'], in: ['Money in', 'rupee'], out: ['Money out', 'wallet'], parties: ['Who owes us', 'store'] }, view: finance },
  admin: { label: 'Admin', icon: 'settings', tabs: { today: ['Today', 'dashboard'], analytics: ['Analytics', 'chart'], machines: ['Machines', 'settings'], people: ['Logins and lists', 'lock'] }, view: admin },
};
const mine = () => (me.role === 'admin' ? ['admin', 'production', 'finance'] : [me.role]);
const root = $('#root'); let run = 0;

export const refreshMe = async () => { me = await api('/me'); return me; };
export const go = (h) => { if (location.hash === h) render(); else location.hash = h; };
/** When something last changed in the Google Sheet. */
const ago = () => { if (!me.sheet.at) return 'Google Sheet not read yet'; if (me.sheet.error) return 'Sheet not reachable'; const m = Math.round((Date.now() - me.sheet.changed) / 60e3), d = new Date(me.sheet.changed); return m < 1 ? 'Sheet updated just now' : m < 60 ? `Sheet updated ${m} min ago` : `Sheet updated ${d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`; };
const route = () => { const [p, t] = location.hash.replace(/^#\/?/, '').split('/'); const page = mine().includes(p) ? p : mine()[0], tab = Object.hasOwn(PAGES[page].tabs, t || '') ? t : Object.keys(PAGES[page].tabs)[0]; return [page, tab]; };

function frame(page, tab) {
  const P = PAGES[page], link = (p, t, [l, i]) => html`<a href="#/${p}/${t}" ${p === page && t === tab ? raw('aria-current="page"') : ''}>${ic(i)}<span>${l}</span></a>`;
  root.innerHTML = String(html`<div class="app">
    <aside class="side"><div class="logo"><img src="/factory/img/raajply-emblem.png" alt=""><b>Raajply</b></div>
      <nav aria-label="Pages">${mine().map((p) => html`<h3>${PAGES[p].label}</h3>${Object.entries(PAGES[p].tabs).map(([t, x]) => link(p, t, x))}`)}</nav>
      <footer><button data-sync title="Read the Google Sheet again">${ic('refresh', 'sm')}<span data-ago>${ago()}</span></button><button data-out>${ic('logout', 'sm')}<span>Change role</span></button></footer></aside>
    <main id="main" tabindex="-1">${mine().length > 1 ? html`<div class="seg pages m-only" style="grid-auto-flow:column">${mine().map((p) => html`<button data-page="${p}" aria-pressed="${p === page}">${PAGES[p].label}</button>`)}</div>` : ''}
      <div class="top"><h1>${P.tabs[tab][0]}</h1><span id="action"></span><button class="ib m-only" data-menu aria-label="Menu">${ic('menu')}</button></div>
      <div id="view"><p class="wait">Loading…</p></div></main>
    <nav class="bottom" aria-label="Sections">${Object.entries(P.tabs).map(([t, x]) => link(page, t, [x[0] === 'Logins and lists' ? 'Logins' : x[0] === 'Who owes us' ? 'Owed' : x[0], x[1]]))}</nav></div>`);
  document.title = `${P.tabs[tab][0]} · Raajply`;
  $$('[data-sync]').forEach((b) => { b.onclick = () => busy(b, () => readSheet(true)); }); $$('[data-out]').forEach((b) => { b.onclick = leave; }); $$('[data-page]').forEach((b) => { b.onclick = () => go(`#/${b.dataset.page}`); });
  $('[data-menu]').onclick = () => { const p = panel('Menu', html`<p class="t2">${ago()}</p><div class="two"><button class="btn" id="s">${ic('refresh', 'sm')}Read sheet</button><button class="btn" id="o">${ic('logout', 'sm')}Change role</button></div>`); $('#s', p.el).onclick = (e) => busy(e.currentTarget, async () => { await readSheet(true); p.close(); }); $('#o', p.el).onclick = () => { p.close(); leave(); }; };
}
/** The main button of a page: top right on a computer, floating on a phone. */
export function action(label, icon, fn) {
  $('#action').innerHTML = String(html`<button class="btn dark">${ic(icon, 'sm')}${label}</button>`); $('#action button').onclick = fn;
  $('.fab')?.remove(); const f = document.createElement('button'); f.className = 'btn dark big fab'; f.innerHTML = String(html`${ic(icon, 'sm')}${label}`); f.onclick = fn; $('.app').append(f);
}
export async function render() {
  if (!me) return; const n = ++run, [page, tab] = route(), same = root.dataset.at === `${page}/${tab}`;
  if (!same || !$('.app')) { frame(page, tab); root.dataset.at = `${page}/${tab}`; scrollTo(0, 0); }
  try { await PAGES[page].view[tab]($('#view'), () => n === run); } catch (e) { if (n !== run) return; console.error(e); $('#view').innerHTML = String(html`<div class="empty"><b>${e.message}</b><button class="btn" id="again">Try again</button></div>`); $('#again').onclick = render; }
}
async function readSheet(now) {
  const was = me.sheet.changed, r = await api('/sync', { now }); await refreshMe(); $$('[data-ago]').forEach((x) => { x.textContent = ago(); });
  if (now) toast(r.error || 'The sheet is up to date'); if ((now || me.sheet.changed !== was) && !document.querySelector('dialog[open]') && !/INPUT|SELECT/.test(document.activeElement?.tagName)) render();
}
async function leave() { try { await api('/logout', {}); } catch { /* the page is left anyway */ } me = null; root.dataset.at = ''; history.replaceState(null, '', location.pathname); signIn(); }

/* ---------- sign-in ---------- */
const NAMES = { production: ['Production', 'Orders, workers, godown, expenses', 'factory'], finance: ['Finance', 'Money in, money out', 'rupee'], admin: ['Admin', 'Everything', 'sparkle'] };
async function signIn() {
  run++; const key = localStorage.getItem('raajply-link') || '';
  root.innerHTML = '<p class="wait" style="padding:60px 24px">Loading…</p>';
  let r; try { r = await api('/roles', { key }); } catch (e) { root.innerHTML = String(html`<div class="wait" style="padding:60px 24px">${e.message}<br><br><button class="btn" id="again">Try again</button></div>`); $('#again').onclick = signIn; return; }
  const can = Object.keys(NAMES).filter((x) => r.open || r.pins[x]);
  root.innerHTML = String(html`<div class="in"><div><a class="logo" href="/"><img src="/factory/img/raajply-emblem.png" alt=""><img src="/factory/img/raajply-wordmark.png" alt="Raajply" style="height:24px"></a>
    <form><h1>${can.length ? 'Who are you?' : 'Please open your link'}</h1><p class="t2">${can.length ? 'Tap your work to start.' : 'Use the link the factory sent you. It opens this page for you.'}</p>
    ${can.map((x) => html`<button type="button" class="role" data-r="${x}">${ic(NAMES[x][2])}<div><b>${NAMES[x][0]}</b><small>${NAMES[x][1]}</small></div>${ic(r.pins[x] ? 'lock' : 'chevronRight', 'sm')}</button>`)}</form></div><img src="/factory/img/login.jpg" alt=""></div>`);
  document.title = 'Raajply';
  const enter = async (role, pin) => { await api('/login', { role, pin, key }); await start(); };
  $$('[data-r]').forEach((b) => { b.onclick = () => {
    const role = b.dataset.r; if (!r.pins[role]) return busy(b, () => enter(role));
    const p = panel(`${NAMES[role][0]}: your PIN`, html`<form><input class="bignum" name="pin" type="password" inputmode="numeric" autocomplete="current-password" maxlength="8" aria-label="PIN"><button class="btn dark full big">Enter</button></form>`), f = $('form', p.el); f.pin.focus();
    f.onsubmit = (e) => { e.preventDefault(); busy($('.dark', f), async () => { try { await enter(role, f.pin.value); p.close(); } catch (x) { f.pin.value = ''; f.pin.focus(); throw x; } }); };
  }; });
}
async function start() {
  try { await refreshMe(); } catch (e) { if (e.status !== 401) toast(e.message); me = null; return signIn(); }
  root.dataset.at = ''; await render(); if (me.sheet.stale) readSheet().catch(() => {});
}
// The private link: keep its key on this phone and take it out of the address bar
const k = new URLSearchParams(location.search).get('k'); if (k) { localStorage.setItem('raajply-link', k); history.replaceState(null, '', location.pathname + location.hash); }
addEventListener('hashchange', () => { document.querySelectorAll('dialog[open]').forEach((d) => d.close()); render(); });
addEventListener('signedout', () => { if (!me) return; me = null; root.dataset.at = ''; document.querySelectorAll('dialog[open]').forEach((d) => d.close()); signIn(); });
setInterval(() => { if (me && !document.hidden) readSheet().catch(() => {}); }, 60e3);
document.addEventListener('visibilitychange', () => { if (me && !document.hidden && Date.now() - me.sheet.at > 60e3) readSheet().catch(() => {}); });
start();
export { fmt, rs };
