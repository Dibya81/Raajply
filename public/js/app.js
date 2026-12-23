// App shell: session, sidebar, topbar, command palette, router, tooltips.
import { api, get, setToken, hasToken } from './api.js';
import { html, raw, ic, esc, loadingSkeleton, errorBox, toast, animateNumbers } from './ui.js';
import { icon, iconFill } from './icons.js';
import { swap, phone, ink, drawWhenSeen, rollAll, quietNav, showNav, dragAway } from './motion.js';
import { sfx, setSound, soundOn } from './sound.js';
import { HELP } from './help.js';
import { flushDecisions } from './decide.js';

export const session = { user: null, company: null, masters: null, meta: null };
export const can = (p) => !!session.user && (Array.isArray(p) ? p.some((x) => session.user.perms.includes(x)) : session.user.perms.includes(p));

/** Masters (products, parties, species…) cached for the session; refresh after edits. */
export async function masters(force = false) {
  if (!session.masters || force) session.masters = await get('/api/masters');
  return session.masters;
}
export function speciesColor(id) { const s = session.masters?.species.find((x) => x.id === id); return s ? s.color : '#c49a6c'; }

const NAV = [
  { group: 'Overview' },
  { id: 'dashboard', label: 'Home', icon: 'dashboard', perm: 'dashboard' },
  { id: 'approvals', label: 'Decisions', icon: 'approve', perm: ['inventory.approve', 'finance.approve', 'audit.view'], badge: 'approvals' },
  { id: 'business', label: 'Business', icon: 'trend', perm: 'finance.view', role: 'owner' },
  { id: 'reports', label: 'Reports', icon: 'chart', perm: ['finance.view', 'sales.view', 'production.view', 'inventory.view', 'yard.view'] },
  { group: 'Sales' },
  { id: 'orders', label: 'Orders', icon: 'cart', perm: 'sales.view', badge: 'ordersToApprove' },
  { id: 'distributors', label: 'Distributors', icon: 'store', perm: ['sales.view', 'finance.view'] },
  { id: 'enquiries', label: 'Enquiries', icon: 'envelope', perm: 'sales.view', badge: 'enquiries' },
  { id: 'finance', label: 'Accounts', icon: 'bank', perm: 'finance.view' },
  { group: 'Factory' },
  { id: 'yard', label: 'Logs in', icon: 'log', perm: 'yard.view' },
  { id: 'scan', label: 'Scan a tag', icon: 'scan', perm: ['yard.edit', 'inventory.edit'] },
  { id: 'production', label: 'Production', icon: 'factory', perm: 'production.view' },
  { id: 'inventory', label: 'Plywood stock', icon: 'boxes', perm: 'inventory.view', badge: 'countDue' },
  { id: 'dispatch', label: 'Loading', icon: 'truck', perm: 'dispatch.view', badge: 'toDispatch' },
  { id: 'stores', label: 'Stores', icon: 'drop', perm: 'stores.view', badge: 'storesLow' },
  { id: 'review', label: 'What to buy', icon: 'package', perm: 'stores.view' },
  { group: 'Setup' },
  { id: 'messages', label: 'Alerts and SMS', icon: 'message', perm: 'dashboard' },
  { id: 'masters', label: 'Products and parties', icon: 'layers', perm: 'masters.view' },
  { id: 'admin', label: 'People and history', icon: 'settings', perm: ['admin.users', 'audit.view'] },
];
const seesPage = (n) => can(n.perm) && (!n.role || n.role === session.user.role);
/** flow: the full-screen version of the form used on phones. */
const QUICK = [
  { label: 'New order', sub: 'Sheets for a distributor', icon: 'cart', perm: 'sales.edit', href: '#/orders?new=1', flow: '#/new-order' },
  { label: 'Money received', sub: 'Payment from a distributor', icon: 'rupee', perm: 'finance.edit', href: '#/finance?tab=receipts&new=receipt', flow: '#/payment' },
  { label: 'Logs arrived', sub: 'Measure a truck or container', icon: 'calc', perm: 'yard.edit', href: '#/yard?new=1', flow: '#/arrival' },
  { label: 'Record sheets made', sub: 'Veneer and sheets for a batch', icon: 'layers', perm: 'production.edit', href: '#/production?record=1', flow: '#/sheets' },
  { label: 'Start peeling', sub: 'Send logs to the lathe', icon: 'factory', perm: 'production.edit', href: '#/production?new=1' },
  { label: 'Count stock', sub: 'Every Monday and Thursday', icon: 'list', perm: 'inventory.edit', href: '#/inventory?tab=count&new=1', flow: '#/count' },
  { label: 'Load a truck', sub: 'Send an approved order', icon: 'truck', perm: 'dispatch.edit', href: '#/dispatch', flow: '#/load' },
  { label: 'Scan a tag', sub: 'Log, stack or truck slip', icon: 'scan', perm: ['yard.edit', 'inventory.edit'], href: '#/scan' },
  { label: 'Give out from stores', sub: 'Glue, blades, gloves', icon: 'drop', perm: 'stores.edit', href: '#/stores?new=issue' },
  { label: 'Send to Tally', sub: 'Sales, payments, purchases', icon: 'upRight', perm: 'tally.export', href: '#/finance?tab=tally' },
];

/** Guided demo uses the ordinary forms, everyone else on a phone gets the full-screen ones. */
export const useFlow = () => phone.matches && !document.body.classList.contains('touring');
export const quickList = () => QUICK.filter((q) => can(q.perm)).map((q) => ({ ...q, href: q.flow && useFlow() ? q.flow : q.href }));
export const pageList = () => NAV.filter((n) => n.id && seesPage(n)).map((n) => ({ ...n, count: n.badge ? badgeData[n.badge] || 0 : 0 }));

const flows = (name) => () => import('./pages/flows.js').then((m) => ({ render: m[name] }));
const ROUTES = {
  login: () => import('./pages/login.js'),
  dashboard: () => import('./pages/home.js'),
  all: () => import('./pages/all.js'),
  business: () => import('./pages/business.js'),
  'new-order': flows('newOrder'),
  payment: flows('payment'),
  arrival: flows('arrival'),
  sheets: flows('sheets'),
  count: flows('count'),
  load: flows('load'),
  approvals: () => import('./pages/approvals.js'),
  reports: () => import('./pages/reports.js'),
  yard: () => import('./pages/yard.js'),
  production: () => import('./pages/production.js'),
  inventory: () => import('./pages/inventory.js'),
  scan: () => import('./pages/scan.js'),
  review: () => import('./pages/review.js'),
  messages: () => import('./pages/messages.js'),
  stores: () => import('./pages/stores.js'),
  dispatch: () => import('./pages/dispatch.js'),
  orders: () => import('./pages/orders.js'),
  distributors: () => import('./pages/distributors.js'),
  finance: () => import('./pages/finance.js'),
  invoice: () => import('./pages/invoice.js'),
  masters: () => import('./pages/masters.js'),
  admin: () => import('./pages/admin.js'),
  enquiries: () => import('./pages/enquiries.js'),
};
const FLOWS = { 'new-order': ['New order', 'orders'], payment: ['Money received', 'dashboard'], arrival: ['Measure logs', 'dashboard'], sheets: ['Record sheets', 'dashboard'], count: ['Count stock', 'dashboard'], load: ['Load a truck', 'dashboard'] };
const SHORT = { dashboard: 'Home', approvals: 'Decide', business: 'Business', yard: 'Logs', dispatch: 'Loading', finance: 'Accounts', payment: 'Money' };
const TITLES = { ...Object.fromEntries(NAV.filter((n) => n.id).map((n) => [n.id, n.label])), all: 'All pages', invoice: 'Invoice', ...Object.fromEntries(Object.entries(FLOWS).map(([k, v]) => [k, v[0]])) };
let titled = {};
/** Name the page after what is on it. Kept until the address changes, so it also holds while the page is still being drawn. */
export function setTitle(t) { titled = { at: location.hash, t }; if (document.querySelector('.pg.hold')) return; const b = document.querySelector('#where b'); if (b) b.textContent = t; }

export function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qstr] = h.split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  return { page: parts[0] || '', id: parts[1] || null, sub: parts[2] || null, query: new URLSearchParams(qstr || '') };
}
export const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

const root = document.getElementById('root');
let shellMounted = false;
let renderSeq = 0;
let lastPage = null;
let lastDepth = 0;
let lastKey = '';

const BOTTOM = {
  owner: ['dashboard', 'approvals', 'business'],
  accounts: ['dashboard', 'orders', 'finance'],
  production: ['dashboard', 'yard', 'dispatch'],
};
const DEMO_ROLES = [['owner', 'Managing Director'], ['accounts', 'Accounts'], ['production', 'Production']];

function shell() {
  const u = session.user, demo = !!session.company?.demo;
  const sw = (on) => `<span class="sw-pill" data-on="${on}"></span>`;
  const big = document.documentElement.classList.contains('big');
  const emblem = '<img class="logo-e" src="/img/brand/raajply-emblem.png" alt="" width="36" height="35">';
  const name = u.name.replace(/ \(.*\)$/, '');
  root.innerHTML = `
  <div class="app" data-role="${esc(u.role)}">
    <aside class="sidebar" id="sidebar" aria-label="Menu">
      <a class="logo" href="#/dashboard" aria-label="Raajply home">${emblem}<b>Raajply</b></a>
      <nav class="nav" id="nav" aria-label="Main"></nav>
    </aside>
    <header class="topbar">
      <div class="where" id="where"></div>
      <div class="user-wrap"><button class="top-avatar" id="topAvatar" aria-haspopup="true" aria-expanded="false" aria-label="Your account, ${esc(name)}">${emblem}<span class="ta-t"><b>${esc(name)}</b><small>${esc(u.roleName)}</small></span>${icon('chevronDown', 'sm')}</button>
        <div class="menu hidden" id="userMenu">
          ${demo ? `<div class="menu-l">See the demo as</div>${DEMO_ROLES.map(([r, l]) => `<button type="button" data-role="${r}" ${r === u.role ? 'aria-current="true"' : ''}><span>${l}</span>${r === u.role ? icon('check', 'sm') : ''}</button>`).join('')}<div class="sep"></div>` : ''}
          <button type="button" id="menuHelp"><span>Help for this page</span></button>
          <button type="button" id="soundBtn" aria-pressed="${soundOn()}"><span>Sounds</span>${sw(soundOn())}</button>
          <button type="button" id="bigBtn" aria-pressed="${big}"><span>Bigger text</span>${sw(big)}</button>
          <div class="sep"></div>
          ${demo ? '' : '<button type="button" id="switchRole"><span>Sign in as someone else</span></button>'}
          <button type="button" id="logoutBtn"><span>Sign out</span></button>
        </div></div>
      <div class="top-right">
        <button class="search-btn" id="searchBtn" aria-label="Search">${icon('search', 'sm')}<span>Search</span></button>
        ${demo ? `<button class="btn ghost" id="tourBtn">${icon('play', 'sm')}<span>Guided demo</span></button>` : ''}
        <a class="icon-btn" href="${can(['inventory.approve', 'finance.approve', 'audit.view']) ? '#/approvals' : '#/messages'}" id="bell" aria-label="Notifications">${icon('bell')}</a>
        <div class="quick-wrap"><button class="btn primary" id="quickBtn" aria-haspopup="true" aria-expanded="false">${icon('plus', 'sm')}New</button>
          <div class="menu hidden" id="quickMenu">${QUICK.filter((q) => can(q.perm)).map((q) => `<a href="${q.href}">${icon(q.icon, 'sm')}<span>${esc(q.label)}</span></a>`).join('')}</div></div>
      </div>
    </header>
    <div class="main"><main class="content" id="page" tabindex="-1"></main></div>
    <nav class="bottom-nav" id="bottomNav" aria-label="Main"></nav>
    <i class="wait-line" id="waitLine" aria-hidden="true"></i>
  </div>`;
  shellMounted = true;
  renderNav();
  const $ = (id) => document.getElementById(id);
  const dropdown = (btn, menu) => {
    if (btn) btn.onclick = (e) => { e.stopPropagation(); const open = menu.classList.contains('hidden'); closeMenus(); if (open) { menu.classList.remove('hidden'); btn.setAttribute('aria-expanded', 'true'); sfx('open'); } };
  };
  dropdown($('quickBtn'), $('quickMenu'));
  dropdown($('topAvatar'), $('userMenu'));
  $('userMenu').querySelectorAll('[data-role]').forEach((b) => { b.onclick = () => { closeMenus(); if (b.dataset.role !== u.role) switchRole(b.dataset.role); }; });
  $('menuHelp').onclick = () => { closeMenus(); openHelp(); };
  if ($('tourBtn')) $('tourBtn').onclick = openDemo;
  $('logoutBtn').onclick = logout;
  if ($('switchRole')) $('switchRole').onclick = logout;
  $('searchBtn').onclick = openPalette;
  const pill = (id, on) => { const b = $(id); b.setAttribute('aria-pressed', String(on)); b.querySelector('.sw-pill').dataset.on = String(on); };
  $('soundBtn').onclick = (e) => { e.stopPropagation(); setSound(!soundOn()); pill('soundBtn', soundOn()); };
  $('bigBtn').onclick = (e) => { e.stopPropagation(); pill('bigBtn', setBig()); };
  refreshBadges();
  announce();
  if (demo) import('./tour.js').then((m) => m.resumeTour()).catch(() => {});
}
export const openDemo = () => import('./tour.js').then((m) => m.openTour()).catch(() => toast('The guided demo could not open. Check the internet and try again.', 'bad'));
export function setBig() { const on = !document.documentElement.classList.contains('big'); document.documentElement.classList.toggle('big', on); try { localStorage.setItem('raajply-big', on ? '1' : '0'); } catch { /* ignore */ } sfx('toggle'); return on; }
export { openPalette, openHelp, logout };
export function openNew() {
  openSheet('Start something new', `<div class="sheet-list">${quickList().map((q) => `<a href="${q.href}">${icon(q.icon)}<span>${esc(q.label)}</span>${icon('chevronRight', 'sm')}</a>`).join('')}</div>`);
}
/** Tells the guided demo which page is on screen. */
const announce = () => document.dispatchEvent(new CustomEvent('erp:page', { detail: { hash: location.hash } }));
function closeMenus() {
  document.querySelectorAll('.menu').forEach((m) => m.classList.add('hidden'));
  document.querySelectorAll('.topbar [aria-expanded]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
}
/** Demo only: change to another role without going back to the sign-in page. */
export async function switchRole(role, hash = '#/dashboard') {
  try {
    await flushDecisions();
    const r = await api('/api/auth/demo-login', { method: 'POST', body: { role } });
    badgeData = {};
    await startSession(r.token);
    go(hash);
    toast(`You are now ${r.user.name}, ${r.user.roleName}`);
  } catch (e) { toast(e.message, 'bad'); }
}

// ---------- Bottom sheet (phones) ----------
export function openSheet(title, bodyHtml) {
  document.querySelectorAll('.sheet-bg, .modal-bg, .help-bg, .cmdk-bg').forEach((x) => x.remove());
  document.body.classList.remove('lock');
  const bg = document.createElement('div');
  bg.className = 'sheet-bg';
  bg.innerHTML = `<div class="sheet" role="dialog" aria-label="${esc(title)}"><div class="sheet-grab"></div><div class="sheet-h"><h3>${esc(title)}</h3><button class="icon-btn" data-x aria-label="Close">${icon('x')}</button></div><div class="sheet-b">${bodyHtml}</div></div>`;
  document.body.appendChild(bg);
  document.body.classList.add('lock');
  sfx('sheetUp');
  const sheet = bg.querySelector('.sheet');
  const close = () => { if (!bg.isConnected) return; bg.classList.add('closing'); sfx('close'); document.body.classList.remove('lock'); setTimeout(() => bg.remove(), 240); };
  bg.addEventListener('click', (e) => { if (e.target === bg || e.target.closest('[data-x]') || e.target.closest('.sheet-b a')) close(); });
  dragAway(sheet, sheet.querySelector('.sheet-b'), close);
  return { close, el: bg };
}

document.addEventListener('click', (e) => {
  if (!e.target.closest('.menu') || e.target.closest('.menu a')) closeMenus();
  // Sounds: a different voice for each kind of control
  if (e.target.closest('.nav a, .bottom-nav a')) sfx('nav');
  else if (e.target.closest('.tab')) sfx('tab');
  else if (e.target.closest('.chip, th.sortable, .seg button')) sfx('chip');
  else if (e.target.closest('#refresh')) sfx('refresh');
  else if (e.target.closest('.btn, .rnd, .cmdk-item, .alert-item, .rank-row, .action-tile, tr.click, .icon-btn, .strip a[href], a.kpi, .sheet-list a, .fab')) sfx('tap');
  // CSP-friendly behaviours (no inline handlers): print buttons and clickable rows
  if (e.target.closest('[data-print]')) { window.print(); return; }
  const row = e.target.closest('[data-href]');
  if (row && !e.target.closest('a,button,input,select')) location.hash = row.dataset.href;
});
// Soft hover tick on desktop for navigation and big tiles
let hoverEl = null;
document.addEventListener('mouseover', (e) => {
  const t = e.target.closest && e.target.closest('.nav a, .action-tile, .role-pick, .tab');
  if (t && t !== hoverEl) { hoverEl = t; sfx('hover'); } else if (!t) hoverEl = null;
});

let badgeData = {};
function renderNav() {
  const { page, id, query } = parseHash();
  const app = document.querySelector('.app');
  app.dataset.page = page; app.classList.toggle('in-flow', !!FLOWS[page]); app.classList.toggle('deep', !!id);
  const isOn = (n) => page === n.id || (page === 'invoice' && n.id === 'finance');
  let first = true; const items = [];
  for (const n of NAV) {
    if (n.group) { if (!first && items[items.length - 1] !== '<i></i>') items.push('<i></i>'); continue; }
    if (!seesPage(n)) continue;
    first = false;
    const active = isOn(n), b = n.badge && badgeData[n.badge] ? `<span class="badge">${badgeData[n.badge]}</span>` : '';
    items.push(`<a href="#/${n.id}" class="${active ? 'active' : ''}" ${active ? 'aria-current="page"' : ''}>${active ? iconFill(n.icon) : icon(n.icon)}<span>${esc(n.label)}</span>${b}</a>`);
  }
  document.getElementById('nav').innerHTML = items.join('');
  const bn = document.getElementById('bottomNav');
  const ids = (BOTTOM[session.user.role] || BOTTOM.owner).map((x) => NAV.find((n) => n.id === x)).filter((n) => n && can(n.perm));
  const link = (n) => { const on = isOn(n), b = n.badge && badgeData[n.badge] ? `<i class="bn-badge" aria-label="${badgeData[n.badge]} waiting"></i>` : ''; return `<a href="#/${n.id}" class="${on ? 'on' : ''}" ${on ? 'aria-current="page"' : ''}><span class="bn-i">${on ? iconFill(n.icon) : icon(n.icon)}${b}</span>${esc(SHORT[n.id] || n.label)}</a>`; };
  const rest = !ids.some(isOn);
  bn.innerHTML = `${ids.slice(0, 2).map(link).join('')}<button type="button" class="bn-new" id="bnNew" aria-label="Start something new">${icon('plus')}</button>${ids.slice(2).map(link).join('')}<a href="#/all" class="${rest ? 'on' : ''}" ${page === 'all' ? 'aria-current="page"' : ''}><span class="bn-i">${rest ? iconFill('grid') : icon('grid')}</span>All</a>`;
  bn.querySelector('#bnNew').onclick = (e) => { e.stopPropagation(); openNew(); };
  const w = document.getElementById('where'), root0 = ids.some((n) => n.id === page) && !id;
  const back = FLOWS[page] ? `#/${id && page === 'load' ? 'dispatch' : FLOWS[page][1]}` : id ? `#/${page === 'invoice' ? 'finance?tab=invoices' : page}` : page === 'all' || page === 'dashboard' || root0 ? '' : '#/all';
  const title = page === 'dashboard' ? longDate() : id && !FLOWS[page] ? (id.length < 22 ? id : TITLES[page]) : TITLES[page] || '';
  w.className = `where${id || FLOWS[page] ? ' sub' : ''}`;
  w.innerHTML = `${back ? `<a href="${back}" class="w-back" aria-label="Back">${icon('chevronLeft')}</a>` : ''}<b>${esc(titled.at === location.hash ? titled.t : title)}</b>`;
}
const longDate = () => new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
export async function refreshBadges() {
  try {
    const prevTotal = badgeData.total;
    badgeData = await get('/api/notifications');
    if (prevTotal !== undefined && badgeData.total > prevTotal) sfx('notify');
    renderNav();
    const bell = document.getElementById('bell');
    if (bell) bell.innerHTML = icon('bell') + (badgeData.total ? '<span class="dot"></span>' : ''), bell.setAttribute('aria-label', badgeData.total ? `Notifications, ${badgeData.total} waiting` : 'Notifications');
  } catch { /* ignore */ }
}

// ---------- Command palette (⌘K / Ctrl+K / "/") ----------
function openPalette() {
  if (document.querySelector('.cmdk-bg')) return;
  const bg = document.createElement('div');
  bg.className = 'cmdk-bg';
  bg.innerHTML = `<div class="cmdk" role="dialog" aria-label="Search"><div class="cmdk-in">${icon('search')}<input placeholder="Order, invoice, distributor or log" aria-label="Search" type="search" enterkeyhint="go"><button type="button" class="btn ghost" data-shut>Close</button></div><div class="cmdk-list"></div></div>`;
  document.body.appendChild(bg);
  const input = bg.querySelector('input'), list = bg.querySelector('.cmdk-list');
  const pages = NAV.filter((n) => n.id && seesPage(n)).map((n) => ({ type: 'Go to', label: n.label, icon: n.icon, href: `#/${n.id}` }));
  const actions = quickList().map((q) => ({ type: 'Create', label: q.label, icon: q.icon, href: q.href }));
  let items = [], sel = 0, t = null;
  const close = () => { bg.remove(); document.removeEventListener('keydown', onKey, true); };
  const draw = (results) => {
    const q = input.value.trim().toLowerCase();
    const fp = pages.filter((p) => !q || p.label.toLowerCase().includes(q));
    const fa = actions.filter((p) => !q || p.label.toLowerCase().includes(q));
    const groups = [['Results', results || []], ['Start', fa], ['Pages', fp]];
    items = groups.flatMap(([, arr]) => arr);
    if (sel >= items.length) sel = 0;
    let k = 0;
    list.innerHTML = groups.filter(([, arr]) => arr.length).map(([name, arr]) => `<div class="cmdk-sec">${name}</div>${arr.map((r) => `<a class="cmdk-item ${k === sel ? 'on' : ''}" data-i="${k++}" href="${esc(r.href)}">${icon(r.icon || TYPE_ICON[r.type] || 'arrowRight', 'sm')}<span>${esc(r.label)}</span><span class="s">${esc(r.sub || r.type || '')}</span></a>`).join('')}`).join('') || '<div class="empty small">No matches</div>';
  };
  const TYPE_ICON = { Distributor: 'store', Product: 'boxes', Order: 'cart', Invoice: 'file', 'Gate entry': 'truck', 'Log arrival': 'truck', 'Work order': 'factory', 'Production batch': 'factory', Log: 'log', Supplier: 'users' };
  let lastResults = [];
  input.addEventListener('input', () => {
    clearTimeout(t); sel = 0;
    const q = input.value.trim();
    if (q.length < 2) { lastResults = []; draw([]); return; }
    draw(lastResults);
    t = setTimeout(async () => { try { lastResults = await get(`/api/search?q=${encodeURIComponent(q)}`); draw(lastResults); } catch { /* ignore */ } }, 160);
  });
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); draw(lastResults); e.preventDefault(); }
    if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(lastResults); e.preventDefault(); }
    if (e.key === 'Enter' && items[sel]) { e.preventDefault(); location.hash = items[sel].href; close(); }
  };
  document.addEventListener('keydown', onKey, true);
  list.addEventListener('click', (e) => { if (e.target.closest('a')) close(); });
  list.addEventListener('mousemove', (e) => { const a = e.target.closest('[data-i]'); if (a && Number(a.dataset.i) !== sel) { sel = Number(a.dataset.i); list.querySelectorAll('.cmdk-item').forEach((x) => x.classList.toggle('on', Number(x.dataset.i) === sel)); } });
  bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
  bg.querySelector('[data-shut]').onclick = close;
  draw([]);
  input.focus();
}
document.addEventListener('keydown', (e) => {
  if (!session.user) return;
  if (e.key === 'Escape') { const m = document.querySelector('.topbar .menu:not(.hidden)'); if (m) { closeMenus(); m.parentElement.querySelector('button').focus(); } }
  if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName))) { e.preventDefault(); openPalette(); }
});

async function logout() {
  sfx('logout');
  await flushDecisions();
  setToken(null);
  session.user = null; session.masters = null; shellMounted = false;
  location.hash = '#/login';
  render();
}
window.addEventListener('erp:logout', () => { if (session.user) { toast('Your session ended. Please sign in again.', 'bad'); logout(); } });

export async function startSession(token) {
  if (token) setToken(token);
  const me = await get('/api/me');
  session.user = me.user; session.company = me.company; session.meta = me.meta;
  await masters(true);
  shellMounted = false;
}

async function render() {
  const seq = ++renderSeq;
  const route = parseHash();
  // demo deep link: /?as=owner#/dashboard  (used for screenshots and quick demos)
  const as = new URLSearchParams(location.search).get('as');
  if (as && !session.user) {
    try { const r = await api('/api/auth/demo-login', { method: 'POST', body: { role: as } }); await startSession(r.token); } catch { /* fall through to login */ }
    history.replaceState(null, '', location.pathname + location.hash);
  }
  if (!session.user && hasToken()) {
    try { await startSession(localStorage.getItem('timber-erp-token')); } catch (e) { if (e.status === 401 || e.status === 403 || !hasToken()) setToken(null); else { root.innerHTML = String(errorBox(e.message)); return; } }
  }
  if (!session.user) {
    if (route.page !== 'login') { history.replaceState(null, '', '#/login'); }
    shellMounted = false;
    const mod = await ROUTES.login();
    root.innerHTML = '';
    mod.render(root, { route: parseHash() });
    document.title = 'Sign in · Raajply';
    return;
  }
  if (!route.page || route.page === 'login') { history.replaceState(null, '', '#/dashboard'); return render(); }
  const firstPaint = !shellMounted;
  if (firstPaint) shell();
  else if (lastPage !== route.page) sfx('page');
  const key = route.page + (route.id || ''), depth = FLOWS[route.page] ? 2 : route.id ? 1 : 0;
  const kind = lastKey === key ? 'same' : depth > lastDepth ? 'fwd' : depth < lastDepth ? 'back' : 'tab';
  lastPage = route.page;
  closeMenus();
  const page = document.getElementById('page');
  const loader = ROUTES[route.page];
  document.title = `${TITLES[route.page] || 'Not found'} · Raajply`;
  // The new page is drawn out of sight while the old one stays put, then they change places in one movement
  const next = document.createElement('div');
  next.className = `pg pg-${route.page}${route.id ? ' pg-deep' : ''}`;
  if (firstPaint) page.innerHTML = String(loadingSkeleton());
  next.classList.add('hold');
  page.append(next);
  const slow = setTimeout(() => document.getElementById('waitLine')?.classList.add('on'), 180);
  try {
    if (!loader) throw new Error('This page does not exist.');
    const mod = await loader();
    if (seq !== renderSeq) { next.remove(); return; }
    await mod.render(next, { route, seq: () => seq === renderSeq });
  } catch (e) {
    if (seq !== renderSeq) { next.remove(); return; }
    console.error(e);
    next.innerHTML = String(errorBox(e.status === 403 ? 'Your role does not have access to this page.' : e.message));
  } finally { clearTimeout(slow); if (seq === renderSeq) document.getElementById('waitLine')?.classList.remove('on'); }
  if (seq !== renderSeq) { next.remove(); return; }
  lastDepth = depth; lastKey = key;
  if (kind !== 'same') {
    document.querySelectorAll('.sheet-bg, .help-bg, .cmdk-bg').forEach((x) => x.remove());
    if (!document.querySelector('.modal-bg:not(.closing)')) document.body.classList.remove('lock');
  }
  const y = scrollY;
  await swap(() => {
    [...page.children].forEach((x) => { if (x !== next) x.remove(); });
    next.classList.remove('hold');
    renderNav(); showNav(); ink(next);
    window.scrollTo(0, kind === 'same' ? y : 0);
  }, firstPaint ? 'first' : kind);
  if (seq !== renderSeq) return;
  if (kind !== 'same') page.focus({ preventScroll: true });
  rollAll(next); animateNumbers(next); drawWhenSeen(next);
  document.dispatchEvent(new CustomEvent('erp:shown', { detail: next }));
  announce();
}
export const rerender = render;

window.addEventListener('hashchange', render);

// Tooltip for chart marks
const tip = document.createElement('div');
tip.className = 'tooltip hidden';
document.body.appendChild(tip);
document.addEventListener('mousemove', (e) => {
  const t = e.target.closest && e.target.closest('[data-tip]');
  if (!t) { tip.classList.add('hidden'); return; }
  tip.textContent = t.getAttribute('data-tip');
  tip.classList.remove('hidden');
  const w = tip.offsetWidth;
  tip.style.left = Math.min(window.innerWidth - w - 8, e.clientX + 12) + 'px';
  tip.style.top = e.clientY + 14 + 'px';
});

// ---------- Help panel ----------
function openHelp() {
  if (document.querySelector('.help-bg')) return;
  const { page } = parseHash();
  const h = HELP[page] || HELP.dashboard;
  const bg = document.createElement('div');
  bg.className = 'help-bg';
  bg.innerHTML = `<aside class="help" role="dialog" aria-label="Help"><div class="help-h"><span class="help-ic">?</span><div><div class="small muted">Help · ${esc(TITLES[page] || '')}</div><h3>${esc(h.title)}</h3></div><button class="icon-btn" data-x aria-label="Close help">${icon('x')}</button></div>
    <div class="help-b"><p class="help-lead">${esc(h.what)}</p>${h.steps.map((s, i) => `<div class="help-step"><span>${i + 1}</span><div><b>${esc(s[0])}</b><p>${esc(s[1])}</p></div></div>`).join('')}
    ${h.tip ? `<div class="notice info">${icon('info', 'sm')}<span>${esc(h.tip)}</span></div>` : ''}
    <div class="help-keys"><div><kbd>⌘K</kbd> or <kbd>/</kbd> search anything</div><div><kbd>+ New</kbd> start any entry from anywhere</div></div></div></aside>`;
  document.body.appendChild(bg);
  sfx('open');
  const close = () => { bg.classList.add('closing'); sfx('close'); setTimeout(() => bg.remove(), 220); document.removeEventListener('keydown', k); };
  const k = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', k);
  bg.addEventListener('mousedown', (e) => { if (e.target === bg || e.target.closest('[data-x]')) close(); });
}

quietNav();
// Wide and narrow screens are laid out differently, so a page is drawn again when the window crosses over
phone.addEventListener('change', () => { if (session.user && !document.querySelector('.modal-bg, .in-flow')) render(); });
try { if (localStorage.getItem('raajply-big') === '1') document.documentElement.classList.add('big'); } catch { /* ignore */ }

render();
export { html, raw, ic };
