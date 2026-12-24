// Raajply factory: three pages. Production writes, Finance sees money, Admin sees everything.
import { $, $$, html, raw, ic, fmt, rs, api, toast, busy, panel, field } from './ui.js';
import * as production from './production.js';
import * as finance from './finance.js';
import * as admin from './admin.js';
import { ls, model, where, how, register, keepAlerts, setup, needsSetup } from './device.js';

export let me = null;
const PAGES = {
  production: { label: 'Production', icon: 'factory', tabs: { orders: ['Orders', 'cart'], press: ['Pressing report', 'layers', 'Pressing'], godown: ['Godown', 'boxes'], workers: ['Workers', 'users'], reports: ['Section reports', 'list', 'Sections'], expenses: ['Expenses', 'receipt'] }, view: production },
  finance: { label: 'Finance', icon: 'rupee', tabs: { sales: ['Sales entry', 'file', 'Sales'], orders: ['Orders', 'cart'], compare: ['Compare', 'swap'], in: ['Money in', 'rupee'], out: ['Money out', 'wallet'], parties: ['Who owes us', 'store', 'Owed'], books: ['Journal and ledger', 'list', 'Books'], analytics: ['Analytics', 'chart'] }, view: finance },
  admin: { label: 'Admin', icon: 'settings', tabs: { today: ['Today', 'dashboard'], print: ['Print', 'printer'], logins: ['Logins', 'shield'], machines: ['Machines', 'factory'], analytics: ['Analytics', 'chart'], books: ['Journal and ledger', 'list', 'Books'], settings: ['Settings', 'settings'] }, view: admin },
};
const mine = () => (me.role === 'admin' ? ['admin', 'production', 'finance'] : [me.role]);
const root = $('#root'); let run = 0;

export const refreshMe = async () => { me = await api('/me'); return me; };
/** The page where an alert can be seen, for this role. */
const dest = (x) => { const p = mine().find((q) => q !== 'admin' && Object.hasOwn(PAGES[q].tabs, x)) || mine().find((q) => Object.hasOwn(PAGES[q].tabs, x)); return p ? `#/${p}/${x}` : ''; };
export const go = (h) => { if (location.hash === h) render(); else location.hash = h; };
/** When something last changed in the Google Sheet. */
const ago = () => { if (!me.sheet.on) return ''; if (!me.sheet.at) return 'Google Sheet not read yet'; if (me.sheet.error) return 'Sheet not reachable'; const m = Math.round((Date.now() - me.sheet.changed) / 60e3), d = new Date(me.sheet.changed); return m < 1 ? 'Sheet updated just now' : m < 60 ? `Sheet updated ${m} min ago` : `Sheet updated ${d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`; };
const route = () => { let [p, t] = location.hash.replace(/^#\/?/, '').split('/'); if (p === 'go') { const d = dest(t); history.replaceState(null, '', d || location.pathname); [p, t] = d.replace(/^#\/?/, '').split('/'); } const page = mine().includes(p) ? p : mine()[0], tab = Object.hasOwn(PAGES[page].tabs, t || '') ? t : Object.keys(PAGES[page].tabs)[0]; return [page, tab]; };

function frame(page, tab) {
  const P = PAGES[page], link = (p, t, [l, i]) => html`<a href="#/${p}/${t}" ${p === page && t === tab ? raw('aria-current="page"') : ''}>${ic(i)}<span>${l}</span></a>`;
  const all = Object.entries(P.tabs), low = all.length > 5 ? all.slice(0, 4) : all, rest = all.slice(low.length);
  root.innerHTML = String(html`<div class="app">
    <aside class="side"><div class="logo"><img src="/factory/img/raajply-emblem.png" alt=""><b>Raajply</b></div>
      <nav aria-label="Pages">${mine().map((p) => html`<h3>${PAGES[p].label}</h3>${Object.entries(PAGES[p].tabs).map(([t, x]) => link(p, t, x))}`)}</nav>
      <footer>${me.sheet.on ? html`<button data-sync title="Read the Google Sheet again">${ic('refresh', 'sm')}<span data-ago>${ago()}</span></button>` : ''}<button data-out>${ic('logout', 'sm')}<span>Change role</span></button></footer></aside>
    <main id="main" tabindex="-1">${mine().length > 1 ? html`<div class="seg pages m-only" style="grid-auto-flow:column">${mine().map((p) => html`<button data-page="${p}" aria-pressed="${p === page}">${PAGES[p].label}</button>`)}</div>` : ''}
      <div class="top"><h1>${P.tabs[tab][0]}</h1><span id="action"></span><button class="ib bell" data-bell aria-label="Alerts">${ic('bell')}<i hidden></i></button><button class="ib m-only" data-menu aria-label="Menu">${ic('menu')}</button></div>
      <div id="view"><p class="wait">Loading…</p></div></main>
    <nav class="bottom" aria-label="Sections">${low.map(([t, x]) => link(page, t, [x[2] || x[0], x[1]]))}${rest.length ? html`<button data-more ${rest.some(([t]) => t === tab) ? raw('aria-current="page"') : ''}>${ic('grid')}<span>More</span></button>` : ''}</nav></div>`);
  document.title = `${P.tabs[tab][0]} · Raajply`;
  $$('[data-sync]').forEach((b) => { b.onclick = () => busy(b, () => readSheet(true)); }); $$('[data-out]').forEach((b) => { b.onclick = leave; }); $$('[data-page]').forEach((b) => { b.onclick = () => go(`#/${b.dataset.page}`); });
  badge(); $('[data-bell]').onclick = alerts;
  if (rest.length) $('[data-more]').onclick = () => { const p = panel(P.label, html`<div class="list">${rest.map(([t, x]) => html`<a class="li" href="#/${page}/${t}">${ic(x[1])}<div><b>${x[0]}</b></div>${ic('chevronRight', 'sm')}</a>`)}</div>`); $$('a', p.el).forEach((x) => { x.addEventListener('click', p.close); }); };
  $('[data-menu]').onclick = () => { const p = panel('Menu', html`<p class="t2">${me.name ? `${me.name}. ` : ''}${ago()}</p><button class="btn full" id="ph" style="margin-top:18px">${ic('phone', 'sm')}Home screen and alerts</button><div class="${me.sheet.on ? 'two' : ''}">${me.sheet.on ? html`<button class="btn" id="s">${ic('refresh', 'sm')}Read sheet</button>` : ''}<button class="btn ${me.sheet.on ? '' : 'full'}" id="o" ${me.sheet.on ? '' : raw('style="margin-top:10px"')}>${ic('logout', 'sm')}Change role</button></div>`); if ($('#s', p.el)) $('#s', p.el).onclick = (e) => busy(e.currentTarget, async () => { await readSheet(true); p.close(); }); $('#o', p.el).onclick = () => { p.close(); leave(); }; $('#ph', p.el).onclick = () => { p.close(); setup(me); }; };
}

/* ---------- alerts and staying together: every page looks every 10 seconds whether somebody saved something ---------- */
let pulse = null, asking = false;
const badge = () => { const i = $('[data-bell] i'), n = pulse?.unread || 0; if (i) { i.hidden = !n; i.textContent = n > 99 ? '99+' : n; } if (navigator.setAppBadge) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {}); };
const free = () => !document.querySelector('dialog[open]') && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName);
async function look() {
  if (!me || asking || document.hidden) return; asking = true;
  try {
    const x = await api('/pulse'), was = pulse; if (!me) return; pulse = x; badge(); if (!was) return;
    if (x.top && x.top.id > (was.top?.id || 0) && x.unread) toast(`${x.top.from}: ${x.top.what}`);
    if (x.rev !== was.rev || x.changed !== was.changed) { stale = true; } if (stale && free()) { stale = false; await refreshMe(); if (free()) render(); }
  } catch { /* tried again in 10 seconds */ } finally { asking = false; }
}
let stale = false;
const when = (t) => { const m = Math.round((Date.now() - t) / 60e3); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); };
async function alerts() {
  const l = await api('/alerts').catch((e) => toast(e.message)); if (!l) return;
  const p = panel('Alerts', html`${needsSetup(me) ? html`<div class="note" style="margin:0 0 12px">${ic('bell')}<div><b>Get these on your phone</b><small>Even when the app is closed</small></div><button class="btn sm" id="su">Set up</button></div>` : ''}${l.length ? html`<div class="list">${l.map((x) => html`<button class="li al ${x.unread ? 'new' : ''} ${x.alarm ? 'alarm' : ''}" data-g="${x.go}"><div><b>${x.what}</b><small>${[x.from, x.role === 'sheet' ? 'Google Sheet' : PAGES[x.role]?.label].filter(Boolean).join(', ')}, ${when(x.at)}</small></div>${x.go ? ic('chevronRight', 'sm') : ''}</button>`)}</div>` : html`<div class="empty"><b>No alerts yet</b>When someone adds an order, a bill or a report, you see it here.</div>`}`);
  if ($('#su', p.el)) $('#su', p.el).onclick = () => { p.close(); setup(me); };
  $$('[data-g]', p.el).forEach((b) => { b.onclick = () => { const d = dest(b.dataset.g); p.close(); if (d) go(d); }; });
  api('/alerts/read', {}).then(() => { if (pulse) pulse.unread = 0; badge(); }).catch(() => {});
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
  if (!me?.sheet.on) return;
  const was = me.sheet.changed, r = await api('/sync', { now }); await refreshMe(); if (!me) return; $$('[data-ago]').forEach((x) => { x.textContent = ago(); });
  if (now) toast(r.error || 'The sheet is up to date'); if ((now || me.sheet.changed !== was) && free()) render();
}
async function leave() { try { await api('/logout', {}); } catch (e) { if (e.status !== 401) { toast('This phone is still signed in. Check the internet and try again.'); return me ? undefined : start(); } } me = null; root.dataset.at = ''; history.replaceState(null, '', location.pathname); signIn(); }

/* ---------- sign-in ---------- */
const NAMES = { production: ['Production', 'Orders, workers, godown, expenses', 'factory'], finance: ['Finance', 'Money in, money out', 'rupee'], admin: ['Admin', 'Everything', 'sparkle'] };
async function signIn() {
  run++; const key = localStorage.getItem('raajply-link') || '';
  root.innerHTML = '<p class="wait" style="padding:60px 24px">Loading…</p>';
  let r; try { r = await api('/roles', { key }); } catch (e) { root.innerHTML = String(html`<div class="wait" style="padding:60px 24px">${e.message}<br><br><button class="btn" id="again">Try again</button></div>`); $('#again').onclick = signIn; return; }
  if (r.setup && !r.pins.admin) return firstTime(key);
  const can = Object.keys(NAMES).filter((x) => r.open || r.mail || r.pins[x]);
  root.innerHTML = String(html`<div class="in"><div><a class="logo" href="/"><img src="/factory/img/raajply-emblem.png" alt=""><img src="/factory/img/raajply-wordmark.png" alt="Raajply" style="height:24px"></a>
    <form><h1>${can.length ? 'Who are you?' : 'Please open your link'}</h1><p class="t2">${can.length ? 'Tap your work to start.' : 'Use the link the factory sent you. It opens this page for you.'}</p>
    ${can.map((x) => html`<button type="button" class="role" data-r="${x}">${ic(NAMES[x][2])}<div><b>${NAMES[x][0]}</b><small>${NAMES[x][1]}</small></div>${ic(r.pins[x] ? 'lock' : 'chevronRight', 'sm')}</button>`)}${r.setup ? html`<button type="button" class="btn full" id="ag" style="margin-top:14px">Send the Admin email again</button>` : ''}</form></div><img src="/factory/img/login.jpg" alt=""></div>`);
  document.title = 'Raajply'; if ($('#ag')) $('#ag').onclick = () => firstTime(key);
  const phone = await model();
  $$('[data-r]').forEach((b) => { b.onclick = async () => {
    const role = b.dataset.r, must = role !== 'admin', byMail = r.mail && !must;
    if (r.mail && !r.pins[role]) r = await api('/roles', { key }).catch(() => r); // Admin may have set it just now
    if (r.mail && !r.pins[role]) return void panel(NAMES[role][0], html`<p>${must ? `Admin has not set a password for ${NAMES[role][0]} yet. Ask Admin to open Settings, then Passwords.` : 'Admin is not set up yet. Open the private setup link first.'}</p>`);
    const p = panel(NAMES[role][0], html`<form>${field('Your name', 'name', 'required maxlength="40" autocomplete="name"', ls('name'))}${field('This phone or computer', 'device', 'required maxlength="40"', ls('device') || phone)}
      ${byMail ? field('Email', 'email', 'type="email" required maxlength="120" autocomplete="username"', ls('email')) : ''}${r.pins[role] ? html`<label class="f"><span>Password</span><input name="pin" type="password" autocomplete="current-password" maxlength="64" required></label>` : ''}
      <p class="note" style="margin-bottom:0">${ic('map')}<span>${must ? 'Your location is needed to enter. Admin sees your name, phone and location.' : 'Your location is saved with this login if you allow it.'}</span></p><div id="no" class="late" role="alert" style="margin-top:14px"></div><button class="btn dark full big">${must ? 'Allow location and enter' : 'Enter'}</button>${byMail ? html`<button type="button" class="btn full" id="fg" style="margin-top:10px">Forgot password</button>` : r.mail ? html`<p class="t2" style="margin-top:14px">Forgot the password? Admin can set a new one in Settings.</p>` : ''}</form>`), f = $('form', p.el); (f.name.value ? f.pin || $('.dark', f) : f.name).focus();
    if (byMail) $('#fg', f).onclick = (e) => { if (!f.email.value.trim() || !f.email.checkValidity()) { $('#no', f).textContent = 'Write the Admin email first'; f.email.focus(); return; } const m = f.email.value.trim(); busy(e.currentTarget, async () => { await api('/forgot', { email: m }); p.close(); sent(m, `If ${m} is the Admin email, a link is on its way.`); }); };
    f.onsubmit = (e) => { e.preventDefault(); busy($('.dark', f), async () => {
      $('#no', f).textContent = ''; let loc = null; try { loc = await where(); } catch (x) { if (must) { $('#no', f).textContent = `${x.message} ${x.blocked ? how() : ''}`; return; } }
      const name = f.name.value.trim(), nick = f.device.value.trim();
      try { const x = await api('/login', { role, email: f.email?.value, pin: f.pin?.value, key, name, device: nick === phone ? phone : `${nick} (${phone})`.slice(0, 60), dev: ls('dev'), loc }); ls('name', name); if (byMail) ls('email', f.email.value.trim()); ls('device', nick); ls('dev', x.dev); if (byMail) localStorage.removeItem('raajply-link'); located = Date.now(); p.close(); await start(); if (needsSetup(me)) setup(me); }
      catch (x) { if (f.pin) { f.pin.value = ''; f.pin.focus(); } $('#no', f).textContent = x.message; }
    }); };
  }; });
}
/** What to do with the email that was just sent. */
function sent(email, first) {
  const p = panel('Check the email', html`<p>${first}</p><ol style="margin:16px 0 0 18px;display:grid;gap:8px"><li>Open the email and tap the link.</li><li>Write a new password and save it.</li><li>Come back here, tap Admin and enter with it.</li></ol><p class="t2" style="margin-top:16px">Not there after 2 minutes? Look in Spam.</p><button class="btn dark full big" id="k" style="margin-top:22px">OK</button>`);
  ls('email', email); $('#k', p.el).onclick = () => p.close();
}
/** Opened with the private link before Admin has ever entered: choose where the password email goes. */
function firstTime(key) {
  root.innerHTML = String(html`<div class="in"><div><a class="logo" href="/"><img src="/factory/img/raajply-emblem.png" alt=""><img src="/factory/img/raajply-wordmark.png" alt="Raajply" style="height:24px"></a>
    <form><h1>Set up Admin</h1><p class="t2">Write the email of the person who runs the factory. They get a link to choose their own password.</p>${field('Admin email', 'email', 'type="email" required maxlength="120" autocomplete="email"', ls('email'))}<div id="no" class="late" role="alert" style="margin-top:14px"></div><button class="btn dark full big">Send the email</button><button type="button" class="btn full" id="en" style="margin-top:10px">I have my password, let me enter</button></form></div><img src="/factory/img/login.jpg" alt=""></div>`);
  document.title = 'Raajply'; const f = $('form'); $('#en').onclick = () => { localStorage.removeItem('raajply-link'); signIn(); };
  f.onsubmit = (e) => { e.preventDefault(); busy($('.dark', f), async () => { $('#no', f).textContent = ''; try { const x = await api('/setup', { key, email: f.email.value }); sent(x.email, `The email went to ${x.email}. Wrong address? Use “Send the Admin email again”.`); signIn(); } catch (x) { $('#no', f).textContent = x.message; } }); };
}
/** Each time the app is opened, Production and Finance say where they are. Without it the page closes. */
let located = 0, gate = null;
async function locate() {
  if (!me || Date.now() - located < 18e5) return; const must = me.role !== 'admin'; located = Date.now();
  try { await api('/here', { loc: await where() }); gate?.close(); gate = null; } catch (e) { if (!must) return api('/here', {}).catch(() => {}); if (e.message.startsWith('No internet')) { located = 0; return; } located = 0; lock(e); }
}
function lock(e) {
  if (gate) return; document.querySelectorAll('dialog[open]').forEach((d) => d.close()); const role = me?.role;
  gate = panel('Location is needed', html`<p>${e.message}</p><p class="t2" style="margin-top:10px">${how()}</p><button class="btn dark full big" id="tr" style="margin-top:22px">Try again</button><button class="btn full" id="ou" style="margin-top:10px">Change role</button>`);
  const g = gate; $('.x', g.el).hidden = true; g.el.addEventListener('cancel', (x) => x.preventDefault()); g.el.addEventListener('close', () => { if (gate === g) { gate = null; if (me) setTimeout(() => lock(e), 0); } });
  $('#ou', g.el).onclick = () => { gate = null; me = null; g.close(); leave(); };
  $('#tr', g.el).onclick = (x) => busy(x.currentTarget, async () => { const loc = await where(); await api('/here', { loc }); located = Date.now(); gate = null; g.close(); if (!me) return start(); render(); });
}
async function start() {
  try { await refreshMe(); } catch (e) { if (e.status === 428) { me = null; root.innerHTML = ''; return; } if (e.status !== 401) toast(e.message); me = null; return signIn(); }
  root.dataset.at = ''; pulse = null; await render(); look(); locate(); keepAlerts(me); if (me?.sheet.stale) readSheet().catch(() => {});
}
// The private link: keep its key on this phone and take it out of the address bar
const k = new URLSearchParams(location.search).get('k'); if (k) { localStorage.setItem('raajply-link', k); history.replaceState(null, '', location.pathname + location.hash); }
addEventListener('hashchange', () => { document.querySelectorAll('dialog[open]').forEach((d) => d.close()); render(); });
addEventListener('signedout', () => { if (!me) return; me = null; root.dataset.at = ''; document.querySelectorAll('dialog[open]').forEach((d) => d.close()); signIn(); });
addEventListener('locate', () => lock(new Error('It is time to share your location again.')));
setInterval(() => { if (me && !document.hidden) readSheet().catch(() => {}); }, 60e3); setInterval(look, 10e3); register();
navigator.serviceWorker?.addEventListener('message', (e) => { if (me && e.data?.go) go(`#/go/${e.data.go}`); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { look(); locate(); } if (me && !document.hidden && Date.now() - me.sheet.at > 60e3) readSheet().catch(() => {}); });
if (location.pathname.replace(/\/$/, '') === '/app/password') import('./password.js').then((m) => m.choosePassword()); else start();
export { fmt, rs };
