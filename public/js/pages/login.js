// Sign-in. Form on one side, one photograph of plywood on the other.
// Live system: staff email and password. Demo: pick a role, no password.
import { api } from '../api.js';
import { config, signIn, sendPasswordLink, endSession } from '../session.js';
import { html, raw, ic, toast } from '../ui.js';
import { startSession, rerender } from '../app.js';
import { sfx, soundOn, setSound } from '../sound.js';

const P = '/img/photos/';
const ROLES = [
  { role: 'owner', icon: 'sparkle', title: 'Managing Director', photo: 0 },
  { role: 'accounts', icon: 'receipt', title: 'Accounts', photo: 1 },
  { role: 'production', icon: 'factory', title: 'Production', photo: 2 },
];
// Finished plywood, the stack in the godown, logs in the yard
const PHOTOS = ['1700973408133-b45276ec8feb', '1690768162439-7ca7a1813038', '1681916788614-45fb6d1d2fd4'].map((x) => P + x);
const SHEETS = 6; // a new photo arrives as separate sheets that press together into one
const HOLD = 4800; // how long each photo stays
const EASE = 'cubic-bezier(.76, 0, .24, 1)';
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const plain = (ex) => (ex instanceof TypeError ? 'No connection. Please check the internet and try again.' : ex.message);

let shown = 0; // the photo on screen
const photo = (n, cls = '') => `<img class="${cls}" src="${PHOTOS[n]}.jpg" alt="">`;
const sheets = (n) => Array.from({ length: SHEETS }, (_, i) => `<i style="--i:${i}">${photo(n)}</i>`).join('');

const field = ({ name, label, type, autocomplete, mode, extra = '' }) => `
  <div class="si-field" data-field="${name}">
    <label for="si-${name}">${label}</label>
    <div class="si-input">
      <input id="si-${name}" name="${name}" type="${type}" autocomplete="${autocomplete}" ${mode ? `inputmode="${mode}"` : ''} autocapitalize="none" spellcheck="false" aria-describedby="si-${name}-note">
      ${extra}
    </div>
    <p class="si-note" id="si-${name}-note" aria-live="polite"></p>
  </div>`;

const button = (label) => html`<button class="si-go" type="submit"><span class="si-go-label">${label}</span><span class="si-go-icon" aria-hidden="true">${ic('arrowRight', 'sm')}<i class="si-spin"></i>${ic('check', 'sm')}</span></button>`;

const liveForm = () => html`
  <form id="signin" class="si-form" novalidate>
    ${raw(field({ name: 'email', label: 'Email', type: 'email', autocomplete: 'username', mode: 'email' }))}
    <div class="si-fold" id="passFold"><div>
      ${raw(field({ name: 'password', label: 'Password', type: 'password', autocomplete: 'current-password', extra: `<button type="button" class="si-eye" id="eye" aria-label="Show password" aria-pressed="false">${ic('eye')}<i></i></button>` }))}
    </div></div>
    <p class="si-msg" id="msg" role="alert"></p>
    ${button('Sign in')}
    <button class="si-link" type="button" id="mode">First time here, or forgot your password?</button>
  </form>`;

const demoRoles = () => html`
  <form id="demo" class="si-form">
    <fieldset class="si-roles"><legend class="si-hide">Role</legend>
      ${ROLES.map((r, i) => html`<label class="si-role"><input type="radio" name="role" value="${r.role}" ${i === 0 ? raw('checked') : ''}><span class="si-role-ic">${ic(r.icon)}</span><b>${r.title}</b><span class="si-dot">${ic('check', 'sm')}</span></label>`)}
    </fieldset>
    ${button('Enter')}
  </form>`;

function shell(title, sub, body) {
  return String(html`
  <div class="si">
    <div class="si-side">
      <header class="si-head">
        <a class="si-brand" href="/" aria-label="Raajply website"><img src="/img/brand/raajply-emblem.png" alt="" width="46" height="44"><img src="/img/brand/raajply-wordmark.png" alt="Raajply" width="106" height="32"></a>
      </header>
      <main class="si-main">
        <h1 id="title">${title}</h1>
        <p class="si-sub" id="sub">${sub}</p>
        ${body}
      </main>
      <footer class="si-foot">
        <a class="si-quiet" href="/">${ic('chevronLeft', 'sm')}Back to website</a>
        <button type="button" class="si-quiet" id="sound" aria-pressed="${soundOn()}">${ic('bell', 'sm')}<span>${soundOn() ? 'Sound on' : 'Sound off'}</span></button>
      </footer>
    </div>
    <div class="si-photo" id="photo" aria-hidden="true"><div class="si-photo-in">${raw(photo(0, 'si-whole'))}${raw(sheets(0))}<b class="si-sweep"></b></div></div>
  </div>`);
}

/** The photograph grows to fill the screen, the app is drawn behind it, then it lifts away. */
function curtain(from) {
  if (reduce()) return { covered: Promise.resolve(), lift: async () => {} };
  const r = from.getBoundingClientRect();
  const el = document.createElement('div');
  el.className = 'si-curtain';
  el.innerHTML = photo(shown);
  document.body.appendChild(el);
  const inset = `inset(${Math.max(0, r.top)}px ${Math.max(0, innerWidth - r.right)}px ${Math.max(0, innerHeight - r.bottom)}px ${Math.max(0, r.left)}px round 20px)`;
  const grow = el.animate([{ clipPath: inset }, { clipPath: 'inset(0px 0px 0px 0px round 0px)' }], { duration: 620, easing: EASE, fill: 'forwards' });
  return {
    covered: grow.finished,
    lift: async () => {
      try { await el.animate([{ clipPath: 'inset(0px 0px 0px 0px)' }, { clipPath: 'inset(0px 0px 100% 0px)' }], { duration: 680, easing: EASE, fill: 'forwards' }).finished; } finally { el.remove(); }
    },
    drop: () => el.remove(),
  };
}

/** Everything after the person is accepted: tick, photograph, dashboard. */
async function enter(root, btn, token) {
  btn.classList.remove('busy'); btn.classList.add('done');
  sfx('login');
  const starting = startSession(token);
  starting.catch(() => {}); // reported below, after the tick
  await wait(reduce() ? 0 : 380);
  const c = curtain(root.querySelector('#photo'));
  try {
    await Promise.all([c.covered, starting]);
    location.hash = '#/dashboard';
    await rerender();
  } catch (e) { c.drop?.(); throw e; }
  await c.lift();
}

export async function render(root) {
  let live;
  try { live = (await config()).signIn === 'firebase'; } catch (e) {
    root.innerHTML = shell("Can't connect", plain(e), html`<button class="si-go" type="button" id="retry"><span class="si-go-label">Try again</span></button>`);
    wire(root);
    root.querySelector('#retry').addEventListener('click', () => render(root));
    return;
  }
  root.innerHTML = live
    ? shell('Sign in', 'Use your Raajply staff email.', liveForm())
    : shell('Welcome', 'Choose your role to continue.', demoRoles());
  wire(root);
  const show = slideshow(root);
  if (live) wireForm(root); else wireRoles(root, show);
}

/** Shared behaviour: light that follows the pointer, a small drift on the photo, the sound switch. */
function wire(root) {
  const page = root.querySelector('.si');
  page.addEventListener('pointermove', (e) => {
    const b = e.target.closest?.('.si-go, .si-role');
    if (b) { const r = b.getBoundingClientRect(); b.style.setProperty('--x', `${e.clientX - r.left}px`); b.style.setProperty('--y', `${e.clientY - r.top}px`); }
    if (e.pointerType === 'mouse' && !reduce()) { page.style.setProperty('--dx', (e.clientX / innerWidth - 0.5).toFixed(3)); page.style.setProperty('--dy', (e.clientY / innerHeight - 0.5).toFixed(3)); }
  }, { passive: true });
  const s = root.querySelector('#sound');
  s.addEventListener('click', () => { setSound(!soundOn()); s.setAttribute('aria-pressed', String(soundOn())); s.querySelector('span').textContent = soundOn() ? 'Sound on' : 'Sound off'; });
}

/** Photos change by themselves; choosing a role jumps to the photo for that role. */
function slideshow(root) {
  const box = root.querySelector('.si-photo-in');
  let timer = 0, moving = false, wanted = null;
  shown = 0;
  const next = () => { clearTimeout(timer); if (!reduce()) timer = setTimeout(() => { if (!box.isConnected) return; if (document.hidden) next(); else show((shown + 1) % PHOTOS.length); }, HOLD); };
  async function show(n) {
    if (moving) { wanted = n; return; }
    if (n === shown) { next(); return; }
    moving = true; clearTimeout(timer);
    const img = new Image(); img.src = `${PHOTOS[n]}.jpg`;
    try { await img.decode(); } catch { moving = false; next(); return; }
    if (!box.isConnected) return;
    shown = n;
    const old = box.querySelector('.si-whole');
    const fresh = document.createElement('div');
    fresh.className = 'si-new'; fresh.innerHTML = sheets(n);
    if (!reduce()) { box.append(fresh); box.classList.remove('swept'); void box.offsetWidth; box.classList.add('swept'); await wait(1250); }
    old.insertAdjacentHTML('afterend', photo(n, 'si-whole late')); old.remove(); fresh.remove();
    moving = false;
    if (wanted !== null) { const w = wanted; wanted = null; show(w); } else next();
  }
  PHOTOS.slice(1).forEach((p) => { new Image().src = `${p}.jpg`; });
  next();
  return show;
}

function wireRoles(root, show) {
  const form = root.querySelector('#demo'), go = form.querySelector('.si-go'), label = go.querySelector('.si-go-label');
  let busy = false;
  const pick = () => ROLES.find((r) => r.role === form.elements.role.value);
  form.addEventListener('change', () => { sfx('select'); show(pick().photo); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true; go.classList.add('busy'); form.classList.add('locked'); label.textContent = 'Opening';
    try {
      const r = await api('/api/auth/demo-login', { method: 'POST', body: { role: pick().role } });
      label.textContent = 'Welcome';
      await enter(root, go, r.token);
      toast(`Welcome, ${r.user.name}`);
    } catch (ex) {
      busy = false; go.classList.remove('busy', 'done'); form.classList.remove('locked'); label.textContent = 'Enter';
      toast(plain(ex), 'bad');
    }
  });
}

function wireForm(root) {
  const form = root.querySelector('#signin');
  const go = form.querySelector('.si-go');
  const label = go.querySelector('.si-go-label');
  const msg = form.querySelector('#msg');
  const mode = form.querySelector('#mode');
  const fold = form.querySelector('#passFold');
  const eye = form.querySelector('#eye');
  const { email, password } = form.elements;
  let busy = false, linking = false;

  const say = (t, good = false) => { msg.textContent = t; msg.classList.toggle('good', good); };
  const note = (input, t, bad = true) => {
    const f = input.closest('.si-field');
    f.classList.toggle('bad', !!t && bad);
    if (t && bad) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    f.querySelector('.si-note').textContent = t;
  };
  const emailProblem = () => {
    const v = email.value.trim();
    return !v ? 'Enter your email' : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? '' : 'This email looks incomplete';
  };
  const setBusy = (on, text) => { busy = on; go.classList.toggle('busy', on); go.setAttribute('aria-busy', String(on)); form.classList.toggle('locked', on); if (text) label.textContent = text; };
  const nudge = () => { if (!reduce()) go.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(-2px)' }, { transform: 'translateX(0)' }], { duration: 280, easing: 'ease-out' }); sfx('error'); };

  // Problems show when leaving a field and clear while typing
  email.addEventListener('blur', () => { if (email.value.trim()) note(email, emailProblem()); });
  email.addEventListener('input', () => { note(email, ''); say(''); });
  password.addEventListener('input', () => { if (password.getAttribute('aria-invalid')) note(password, ''); say(''); });
  const caps = (e) => { if (e.getModifierState && !password.getAttribute('aria-invalid')) note(password, e.getModifierState('CapsLock') ? 'Caps Lock is on' : '', false); };
  password.addEventListener('keydown', caps);
  password.addEventListener('keyup', caps);
  password.addEventListener('blur', () => { if (!password.getAttribute('aria-invalid')) note(password, ''); });

  eye.addEventListener('click', () => {
    const show = password.type === 'password';
    password.type = show ? 'text' : 'password';
    eye.setAttribute('aria-pressed', String(show)); eye.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    sfx('tap'); password.focus();
  });

  const setMode = (on) => {
    linking = on;
    fold.classList.toggle('shut', on); fold.inert = on;
    root.querySelector('#title').textContent = on ? 'Get a password link' : 'Sign in';
    root.querySelector('#sub').textContent = on ? "We'll email you a link to choose your password." : 'Use your Raajply staff email.';
    label.textContent = on ? 'Email me the link' : 'Sign in';
    mode.textContent = on ? 'Back to sign in' : 'First time here, or forgot your password?';
    say(''); note(email, ''); note(password, '');
  };
  mode.addEventListener('click', () => { if (busy) return; sfx('tap'); setMode(!linking); email.focus(); });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    say('');
    const bad = emailProblem();
    note(email, bad);
    const noPass = !linking && !password.value;
    note(password, noPass ? 'Enter your password' : '');
    if (bad || noPass) { nudge(); (bad ? email : password).focus(); return; }
    if (linking) {
      setBusy(true, 'Sending');
      try {
        await sendPasswordLink(email.value.trim());
        say('If this email has an account, a link is on its way. Check your spam folder too.', true); sfx('success');
      } catch (ex) { say(plain(ex)); nudge(); }
      setBusy(false, 'Email me the link');
      return;
    }
    setBusy(true, 'Signing in');
    try {
      await signIn(email.value.trim(), password.value);
      const r = await api('/api/auth/session', { method: 'POST' });
      label.textContent = 'Welcome';
      await enter(root, go);
      toast(`Welcome, ${r.user.name}`);
    } catch (ex) {
      endSession();
      go.classList.remove('done');
      setBusy(false, 'Sign in');
      say(plain(ex)); nudge();
      password.focus(); password.select();
    }
  });
  if (matchMedia('(hover: hover)').matches) email.focus({ preventScroll: true });
}
