// Small building blocks shared by every page.
import { icon } from '/js/icons.js';
export const $ = (q, el = document) => el.querySelector(q), $$ = (q, el = document) => [...el.querySelectorAll(q)];
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Safe(String(s));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const show = (v) => (v == null ? '' : v instanceof Safe ? v.s : Array.isArray(v) ? v.map(show).join('') : esc(v));
/** Anything put into html`` is escaped unless it came from html`` or raw(). */
export const html = (t, ...v) => new Safe(t.reduce((o, x, i) => o + x + (i < v.length ? show(v[i]) : ''), ''));
export const ic = (n, c = '') => raw(icon(n, c));

export const fmt = (n) => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 1 });
export const rs = (n) => `${n < 0 ? '−' : ''}₹${Math.abs(Math.round(n || 0)).toLocaleString('en-IN')}`;
export const short = (n) => { const x = Math.abs(n), s = n < 0 ? '−₹' : '₹'; return x >= 1e7 ? `${s}${+(x / 1e7).toFixed(2)} Cr` : x >= 1e5 ? `${s}${+(x / 1e5).toFixed(2)} L` : rs(n); };
export const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const dmy = (d, o = { day: 'numeric', month: 'short' }) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', ...o }) : '');
export const long = (d) => dmy(d, { weekday: 'long', day: 'numeric', month: 'long' });
export const mm = (t) => t.replace(/mm$/, ' mm');
export const plural = (n, w) => `${fmt(n)} ${w}${n === 1 ? '' : 's'}`;

let lost = null; // a save whose reply never came: sent again with the same number, so it is not saved twice
export async function api(path, body) {
  const k = body && path + JSON.stringify(body), rid = body && (lost?.k === k ? lost.rid : crypto.randomUUID()); if (body) body = { ...body, rid };
  let r; try { r = await fetch(`/api/f${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}); } catch { if (body) lost = { k, rid }; throw new Error('No internet. Please try again.'); }
  if (body) lost = null;
  const x = await r.json().catch(() => ({ error: 'Something went wrong. Please try again.' }));
  if (!r.ok) { if (r.status === 401 && !['/login', '/roles'].includes(path)) dispatchEvent(new Event('signedout')); if (r.status === 428) dispatchEvent(new Event('locate')); throw Object.assign(new Error(x.error), { status: r.status }); }
  return x;
}
const toasts = document.getElementById('toasts');
export function toast(text, undo) {
  const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = String(html`<span>${text}</span>${undo ? raw('<button type="button">Undo</button>') : ''}`);
  toasts.replaceChildren(t); const end = setTimeout(() => t.remove(), undo ? 7000 : 3200);
  if (undo) $('button', t).onclick = async (e) => { e.target.disabled = true; clearTimeout(end); try { await undo(); t.remove(); } catch (x) { toast(x.message); } };
  $$('dialog[open]').at(-1)?.append(toasts); // a dialog covers everything else
}
/** Run something that saves, once, with the button greyed out while it runs. */
export async function busy(btn, fn) { if (btn?.disabled) return; if (btn) btn.disabled = true; try { await fn(); } catch (e) { toast(e.message); } finally { if (btn) btn.disabled = false; } }

/** A panel: from the bottom on a phone, in the middle on a computer. Returns { el, body, close, set }. */
export function panel(title, content, { back, wide } = {}) {
  const d = document.createElement('dialog'); d.className = `panel${wide ? ' wide' : ''}`; document.body.append(d);
  const close = () => d.close(), P = { el: d, close };
  P.set = (t, c, b) => {
    if (d.contains(toasts)) document.body.append(toasts);
    d.innerHTML = String(html`<header><button class="ib back" type="button" aria-label="Back" ${b ? '' : raw('hidden')}>${ic('chevronLeft')}</button><h2 tabindex="-1">${t}</h2><button class="ib x" type="button" aria-label="Close">${ic('x')}</button></header><div class="pb">${c}</div>`);
    P.body = $('.pb', d); $('.x', d).onclick = close; if (b) $('.back', d).onclick = b; d.setAttribute('aria-label', t); $('h2', d).focus({ preventScroll: true });
  };
  P.set(title, content, back);
  d.addEventListener('close', () => { if (d.contains(toasts)) document.body.append(toasts); d.remove(); }); d.addEventListener('pointerdown', (e) => { if (e.target === d) close(); });
  d.showModal(); $('h2', d).focus({ preventScroll: true }); return P;
}
export function ask(title, text, yes) {
  return new Promise((ok) => { const p = panel(title, html`<p class="t2">${text}</p><div class="two"><button class="btn" id="no">Go back</button><button class="btn dark" id="yes">${yes}</button></div>`); let a = false; $('#no', p.el).onclick = p.close; $('#yes', p.el).onclick = () => { a = true; p.close(); }; p.el.addEventListener('close', () => ok(a)); });
}
export const field = (label, name, attrs = '', value = '', hint = '') => html`<label class="f"><span>${label}</span><input name="${name}" value="${value}" ${raw(attrs)}>${hint ? html`<small>${hint}</small>` : ''}</label>`;
/** A list to choose from. options: text, or [value, text] */
export const sel = (label, name, options, value = '', none = '', attrs = '') => html`<label class="f"><span>${label}</span><select name="${name}" ${raw(attrs)}>${none ? html`<option value="">${none}</option>` : ''}${options.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return html`<option value="${v}" ${String(v) === String(value) ? raw('selected') : ''}>${t}</option>`; })}</select></label>`;
/** Bars lying down, longest first is up to the caller. rows: [{ k, n, n2 }] */
export function hbars(rows, { value = fmt, two = null } = {}) {
  const max = Math.max(1, ...rows.flatMap((r) => [r.n, r.n2 || 0]));
  return html`${two ? html`<div class="legend"><span><i></i>${two[0]}</span><span><i class="lt"></i>${two[1]}</span></div>` : ''}<div class="hb">${rows.map((r) => html`<div><span>${r.k}</span><b class="num">${value(r.n)}</b><i style="width:${Math.max(r.n > 0 ? 0.6 : 0, (r.n / max) * 100)}%"></i>${two ? html`<i class="lt" style="width:${Math.max(r.n2 > 0 ? 0.6 : 0, ((r.n2 || 0) / max) * 100)}%"></i><small class="num">${value(r.n2 || 0)}</small>` : ''}</div>`)}</div>`;
}
/** A file Excel opens. Text that Excel could run as a formula is made harmless. */
export function csvFile(name, rows) {
  const q = (v) => { let t = String(v ?? ''); if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(t)) t = `'${t}`; return `"${t.replace(/"/g, '""')}"`; };
  const u = URL.createObjectURL(new Blob([`\ufeff${rows.map((l) => l.map(q).join(',')).join('\r\n')}`], { type: 'text/csv' })), a = document.createElement('a'); a.href = u; a.download = `${name}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000);
}
const MT = { 3: 0.92, 4: 1.22, 6: 1.84, 7: 2.14, 8: 2.44 };
export const lw = (size) => String(size || '').split('×'), metres = (size) => lw(size).map((x) => MT[x] || x);
export const sqft = (size) => { const [l, w] = lw(size).map((x) => (Object.hasOwn(MT, x) ? +x : +x < 3 ? +x * 3.28084 : +x)); return l * w || 0; };
export const sqm = (size) => { const [l, w] = metres(size).map(Number); return l * w || 0; };
export const weekday = (d) => dmy(d, { weekday: 'long' });
export const num = (v) => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
export const chips = (name, options, value) => html`<div class="chips" role="radiogroup">${options.map(([v, t]) => html`<label class="chip"><input type="radio" name="${name}" value="${v}" ${String(v) === String(value) ? raw('checked') : ''}><span>${t}</span></label>`)}</div>`;

/** Bars by day. series: [{ key, label, cls }] */
export function bars(rows, series, { label = (r) => r.date, value = fmt, tick = () => '' } = {}) {
  const max = Math.max(1, ...rows.flatMap((r) => series.map((s) => r[s.key] || 0)));
  return html`${series.length > 1 ? html`<div class="legend">${series.map((s) => html`<span><i class="${s.cls}"></i>${s.label}</span>`)}</div>` : ''}
    <div class="bars" role="img" aria-label="${rows.map((r) => `${label(r)}: ${series.map((s) => `${s.label} ${value(r[s.key] || 0)}`).join(', ')}`).join('. ')}">
    ${rows.map((r, i) => html`<div class="b" title="${label(r)}: ${series.map((s) => `${s.label} ${value(r[s.key] || 0)}`).join(', ')}"><div class="bb">${series.map((s) => html`<i class="${s.cls}" style="height:${r[s.key] ? Math.max(1.5, (r[s.key] / max) * 100) : 0}%"></i>`)}</div><small>${tick(r, i)}</small></div>`)}</div>`;
}
/** A photo from the camera, made small enough to send quickly. */
export async function shrink(file, max = 1100) {
  const img = await createImageBitmap(file).catch(() => { throw new Error('That photo could not be read'); }), k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  for (const q of [0.75, 0.55, 0.35]) { const u = c.toDataURL('image/jpeg', q); if (u.length < 8e5) return u; } throw new Error('That photo is too big');
}
export function photoField(box, onPick) { const i = $('input[type=file]', box); i.onchange = async () => { if (!i.files[0]) return; try { const u = await shrink(i.files[0]); $('.ph', box).innerHTML = `<img src="${u}" alt="">`; onPick(u); } catch (e) { toast(e.message); } }; }

/**
 * One question at a time with big buttons.
 * steps: [{ key, title, options: [[value, label]], skip }] or { key, title, number: true }
 */
export function steps(title, list, done, { start = {}, quick } = {}) {
  const v = { ...start }, trail = []; const p = panel(title, ''); let all = false;
  const next = () => list.findIndex((s) => v[s.key] === undefined);
  const said = () => list.filter((s) => v[s.key]).map((s) => v[s.key]).join(', ');
  function draw() {
    const i = next(); if (i < 0) return; const s = list[i];
    const back = trail.length ? () => { for (const k of trail.pop()) delete v[k]; all = false; draw(); } : null;
    const pick = (o) => { trail.push(Object.keys(o)); Object.assign(v, o); all = false; if (next() < 0) finish(); else draw(); };
    if (s.number) {
      p.set(s.title, html`<p class="t2 said">${said()}</p><form><input class="bignum" name="n" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="0" aria-label="${s.title}"><div class="plus">${[1, 10, 50, 100].map((n) => html`<button type="button" class="btn" data-n="${n}">+${n}</button>`)}</div><button class="btn dark full">${s.save || 'Save'}</button></form>`, back);
      const f = $('form', p.el), inp = f.n; inp.focus(); $$('[data-n]', f).forEach((b) => { b.onclick = () => { inp.value = (parseInt(inp.value, 10) || 0) + Number(b.dataset.n); }; });
      f.onsubmit = (e) => { e.preventDefault(); const n = Number(inp.value); if (!Number.isInteger(n) || n < 1) { toast('How many sheets?'); inp.focus(); return; } busy($('.dark', f), () => done({ ...v, [s.key]: n }, p)); };
      return;
    }
    const few = 9, opts = s.options, cut = !all && opts.length > few + 3;
    p.set(s.title, html`${said() ? html`<p class="t2 said">${said()}</p>` : ''}${i === 0 && quick?.length ? html`<h3>Most used</h3><div class="tiles one">${quick.map((q, n) => html`<button class="tile" data-q="${n}"><b>${q.label}</b></button>`)}</div><h3>Or choose</h3>` : ''}
      ${all ? html`<label class="find">${ic('search', 'sm')}<input type="search" placeholder="Search" aria-label="Search"></label>` : ''}
      <div class="tiles ${s.wide ? 'one' : ''}">${(cut ? opts.slice(0, few) : opts).map(([x, t]) => html`<button class="tile" data-v="${x}"><b>${t}</b></button>`)}${cut ? html`<button class="tile more" id="all">Show all ${opts.length}</button>` : ''}</div>${s.skip ? html`<button class="btn full" id="skip">${s.skip}</button>` : ''}`, back);
    $$('[data-v]', p.el).forEach((b) => { b.onclick = () => pick({ [s.key]: b.dataset.v }); }); $$('[data-q]', p.el).forEach((b) => { b.onclick = () => pick(quick[b.dataset.q].set); });
    if (cut) $('#all', p.el).onclick = () => { all = true; draw(); $('input', p.el)?.focus(); }; if (s.skip) $('#skip', p.el).onclick = () => pick({ [s.key]: '' });
    const q = $('.find input', p.el); if (q) q.oninput = () => $$('[data-v]', p.el).forEach((b) => { b.hidden = !b.textContent.toLowerCase().includes(q.value.toLowerCase()); });
  }
  const finish = () => busy(null, () => done({ ...v }, p)); draw(); return p;
}
