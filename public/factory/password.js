// The page behind the link in the password email: choose a new password, in Raajply's own look.
import { $, html, ic, api, busy } from './ui.js';

const shell = (inner) => html`<div class="in"><div><a class="logo" href="/"><img src="/factory/img/raajply-emblem.png" alt=""><img src="/factory/img/raajply-wordmark.png" alt="Raajply" style="height:24px"></a>${inner}</div><img src="/factory/img/login.jpg" alt=""></div>`;
/** Where to sign in afterwards: the page that asked for the email, on this site only. The older system sends none. */
const back = (u) => { try { const x = new URL(u); return x.origin === location.origin ? x.pathname : '/classic'; } catch { return '/classic'; } };

export async function choosePassword() {
  const root = $('#root'), q = new URLSearchParams(location.search), mode = q.get('mode'), code = q.get('oobCode') || '', to = back(q.get('continueUrl'));
  // Firebase uses one address for all its emails. The other kinds keep Firebase's own page
  if (mode && mode !== 'resetPassword') { location.replace(`https://raajply-ac7ff.firebaseapp.com/__/auth/action${location.search}`); return; }
  history.replaceState(null, '', location.pathname); // the link is private: out of the address bar
  document.title = 'Choose your password · Raajply';
  const show = (x) => { root.innerHTML = String(shell(x)); };
  const old = (m) => { show(html`<form><h1>This link does not work any more</h1><p class="t2">${m}</p><a class="btn dark full big" href="${to}">Go to sign in</a><p class="t2" style="margin-top:16px">There, use Forgot password to get a new email.</p></form>`); };
  root.innerHTML = '<p class="wait" style="padding:60px 24px">Loading…</p>';
  let email;
  const open = async () => {
    try { email = (await api('/password', { code })).email; } catch (e) {
      if (e.status === 410) return old(e.message);
      show(html`<form><h1>Could not open the page</h1><p class="t2">${e.message}</p><button class="btn dark full big">Try again</button></form>`); $('form').onsubmit = (x) => { x.preventDefault(); busy($('.dark'), open); }; return;
    }
    show(html`<form><h1>Choose your password</h1><p class="t2">For <b style="color:var(--ink);overflow-wrap:anywhere">${email}</b></p>
      <input type="email" name="email" value="${email}" autocomplete="username" hidden>
      <label class="f"><span>New password</span><span class="pw"><input name="pin" type="password" autocomplete="new-password" minlength="8" maxlength="64" required aria-describedby="hint"><button type="button" class="btn sm" aria-pressed="false">Show</button></span></label>
      <p class="t2" id="hint" style="margin-top:8px">At least 8 characters. Do not use one you have somewhere else.</p>
      <div id="no" class="late" role="alert" style="margin-top:14px"></div><button class="btn dark full big">Save password</button></form>`);
    const f = $('form'), eye = $('.pw button', f); f.pin.focus();
    eye.onclick = () => { const on = f.pin.type === 'password'; f.pin.type = on ? 'text' : 'password'; eye.textContent = on ? 'Hide' : 'Show'; eye.setAttribute('aria-pressed', on); f.pin.focus(); };
    f.onsubmit = (e) => { e.preventDefault(); busy($('.dark', f), async () => {
      $('#no', f).textContent = '';
      try { await api('/password', { code, pin: f.pin.value }); } catch (x) { if (x.status === 410) return old(x.message); $('#no', f).textContent = x.message; f.pin.focus(); return; }
      try { localStorage.setItem('raajply-email', email); } catch { /* only saves typing it again */ }
      show(html`<form><h1>Password saved</h1><p class="t2">${to === '/app' ? 'Tap Admin, then enter with your email and the new password.' : 'Now sign in with your email and the new password.'}</p><a class="btn dark full big" href="${to}">${ic('lock', 'sm')}Go to sign in</a></form>`); $('.dark').focus();
    }); };
  };
  await open();
}
