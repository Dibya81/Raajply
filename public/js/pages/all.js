// Every page this person can open, and the few settings that matter. Phones only; computers have the menu.
import { html, ic } from '../ui.js';
import { session, pageList, quickList, openDemo, setBig, logout, switchRole, openPalette, go } from '../app.js';
import { phone } from '../motion.js';
import { soundOn, setSound } from '../sound.js';

const ROLES = [['owner', 'Managing Director'], ['accounts', 'Accounts'], ['production', 'Production']];
export async function render(el) {
  if (!phone.matches) { go('#/dashboard'); return; }
  const demo = !!session.company?.demo, u = session.user, big = () => document.documentElement.classList.contains('big');
  const sw = (id, t, on) => html`<button type="button" class="ap-r" id="${id}" role="switch" aria-checked="${on}"><span>${t}</span><span class="sw-pill" data-on="${on}"></span></button>`;
  el.innerHTML = String(html`<div class="ap-new">${quickList().slice(0, 4).map((q) => html`<a href="${q.href}">${ic(q.icon)}<span>${q.label}</span></a>`)}</div>
    <button type="button" class="ap-find" id="apFind">${ic('search')}<span>Find an order, invoice or log</span></button>
    <nav class="ap-list" aria-label="All pages">${pageList().filter((n) => n.id !== 'dashboard').map((n) => html`<a class="ap-r" href="#/${n.id}">${ic(n.icon)}<span>${n.label}</span><b>${n.count || ''}</b></a>`)}</nav>
    ${demo ? html`<h2 class="ap-h">See the demo as</h2><div class="ap-list">${ROLES.map(([r, l]) => html`<button type="button" class="ap-r" data-role="${r}" ${r === u.role ? 'disabled' : ''}><span>${l}</span>${r === u.role ? ic('check', 'sm') : ic('chevronRight', 'sm')}</button>`)}<button type="button" class="ap-r" id="apTour"><span>Guided demo</span>${ic('chevronRight', 'sm')}</button></div>` : ''}
    <h2 class="ap-h">${u.name}, ${u.roleName}</h2><div class="ap-list">${sw('apBig', 'Bigger text', big())}${sw('apSound', 'Sounds', soundOn())}<button type="button" class="ap-r" id="apOut"><span>Sign out</span></button></div>`);
  const $ = (s) => el.querySelector(s), set = (b, on) => { b.setAttribute('aria-checked', String(on)); b.querySelector('.sw-pill').dataset.on = String(on); };
  $('#apFind').onclick = openPalette;
  $('#apBig').onclick = (e) => set(e.currentTarget, setBig());
  $('#apSound').onclick = (e) => { setSound(!soundOn()); set(e.currentTarget, soundOn()); };
  $('#apOut').onclick = logout;
  if (demo) { $('#apTour').onclick = openDemo; el.querySelectorAll('[data-role]').forEach((b) => { b.onclick = () => switchRole(b.dataset.role); }); }
}
