// Who is on this phone, where it is, and the alerts it gets.
import { $, html, ic, api, panel, busy, toast, raw } from './ui.js';
const ls = (k, v) => { try { return v === undefined ? localStorage.getItem(`raajply-${k}`) || '' : localStorage.setItem(`raajply-${k}`, v); } catch { return ''; } };
export { ls };
const UA = navigator.userAgent, ios = /iPhone|iPad/.test(UA) || (/Mac/.test(UA) && navigator.maxTouchPoints > 1);
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/** The model, as far as a browser tells it. An iPhone only says "iPhone". */
export async function model() {
  let m = ''; try { const x = await navigator.userAgentData?.getHighEntropyValues(['model', 'platform']); m = x?.model ? [x.model, x.platform].filter(Boolean).join(', ') : ''; } catch { /* not every browser has it */ }
  return m || (ios ? (/iPad|Mac/.test(UA) ? 'iPad' : 'iPhone') : /Android[^;]*; ([^;)]+)/.exec(UA)?.[1] || (/Windows/.test(UA) ? 'Windows computer' : /Mac/.test(UA) ? 'Mac computer' : 'Computer'));
}
const read = (o) => new Promise((ok, no) => navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }), no, o));
export async function where() {
  if (!navigator.geolocation) throw new Error('This browser cannot share a location. Use Chrome or Safari.');
  try { return await read({ enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }); } catch (e) {
    if (e.code !== 1) try { return await read({ timeout: 15000, maximumAge: 600000 }); } catch (x) { e = x; }
    throw Object.assign(new Error(e.code === 1 ? 'Location is blocked. Without it you cannot enter.' : 'Your location could not be found. Turn on location on this phone and try again.'), { blocked: e.code === 1 });
  }
}
export const how = () => (ios ? 'On an iPhone: Settings, Privacy and Security, Location Services, Safari Websites, While Using. Then come back here.' : 'Tap the icon to the left of the web address, open Permissions, and allow Location. Then try again.');

/* ---------- alerts ---------- */
let prompt0 = null; addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt0 = e; });
const can = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export const register = () => ('serviceWorker' in navigator ? navigator.serviceWorker.register('/sw.js', { scope: '/app' }).catch(() => {}) : null);
export const alertsOn = (me) => can() && Notification.permission === 'granted' && me.alerts.on;
async function subscribe(me) {
  await register(); const g = await navigator.serviceWorker.getRegistration('/app'); if (!g) throw new Error('Alerts could not be turned on. Close the app and open it again.');
  if (!g.active) await new Promise((ok) => { const w = g.installing || g.waiting; if (!w) return ok(); w.addEventListener('statechange', () => w.state === 'activated' && ok()); setTimeout(ok, 4000); });
  let sub = await g.pushManager.getSubscription(); const key = bytes(me.alerts.key);
  if (sub && String(new Uint8Array(sub.options.applicationServerKey || [])) !== String(key)) { await sub.unsubscribe(); sub = null; }
  sub ||= await g.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); await api('/push', { sub: sub.toJSON() }); me.alerts.on = true;
}
/** Quietly keep alerts going on a phone that already said yes. */
export const keepAlerts = (me) => { if (can() && Notification.permission === 'granted' && !me.alerts.on) subscribe(me).catch(() => {}); };
export function setup(me, done = () => {}) {
  const ok = can(), no = ok && Notification.permission === 'denied', p = panel('Set up this phone', html`
    <h3>${ic('phone', 'sm')} Add Raajply to the home screen</h3>${installed() ? html`<p class="t2">Done. You opened it from the home screen.</p>` : prompt0 ? html`<button class="btn full" id="inst">Add to home screen</button>` : html`<p class="t2">${ios ? 'In Safari, tap the Share button, then “Add to Home Screen”. After that, open Raajply from the new icon.' : 'Open the browser menu and tap “Add to Home screen” or “Install app”.'}</p>`}
    <h3 style="margin-top:28px">${ic('bell', 'sm')} Alerts</h3>${alertsOn(me) ? html`<p class="t2">On. New orders, bills and reports reach this phone even when the app is closed.</p>` : !ok ? html`<p class="t2">${ios ? 'On an iPhone, alerts work after you add Raajply to the home screen and open it from there.' : 'This browser cannot show alerts. Use Chrome.'}</p>` : no ? html`<p class="t2">Alerts are blocked for this site. Allow Notifications in the browser’s site settings, then come back.</p>` : html`<p class="t2" style="margin-bottom:14px">Hear about new orders, bills and reports even when the app is closed.</p><button class="btn dark full big" id="on">Turn on alerts</button>`}`);
  if ($('#inst', p.el)) $('#inst', p.el).onclick = async () => { const x = prompt0; prompt0 = null; await x.prompt(); p.close(); };
  if ($('#on', p.el)) $('#on', p.el).onclick = (e) => busy(e.currentTarget, async () => { const r = await Notification.requestPermission(); if (r !== 'granted') throw new Error('Alerts stay off until you allow them'); await subscribe(me); p.close(); toast('Alerts are on'); done(); });
  return p;
}
export const needsSetup = (me) => !alertsOn(me) && !(can() && Notification.permission === 'denied');
export { raw, installed };
