import { $, $$, html, raw, ic, fmt, rs, short, api, toast, busy, panel, ask, field, chips, bars, steps, photoField, addDays, dmy, long, mm, plural } from './ui.js';
import { me, render, action, refreshMe } from './app.js';

const opt = (l, f = (x) => x) => l.map((x) => [x, f(x)]);
const board = (need) => [
  { key: 'item', title: 'Which item?', options: opt(me.lists.item) },
  { key: 'th', title: 'How thick?', options: opt(me.lists.th, mm) },
  { key: 'size', title: 'What size?', options: opt(me.lists.size, (x) => `${x} ft`.replace('0.81 ft', '0.81 m')) },
  { key: 'grade', title: 'Which grade?', options: opt(me.lists.grade), skip: 'I do not know' },
  ...(need === 'order' ? [{ key: 'face', title: 'Which face?', options: opt(me.lists.face), skip: 'Not decided' }] : []),
  { key: 'brand', title: 'Which brand?', options: opt(me.lists.brand), skip: 'No brand' },
  { key: 'n', title: 'How many sheets?', number: true, save: need === 'order' ? 'Add to order' : 'Save' },
];
const what = (l) => `${l.item} ${mm(l.th)}, ${l.size}`, kind = (l) => [l.grade, l.face, l.brand].filter(Boolean).join(', ');
const quick = (list) => list.slice(0, 3).map((t) => ({ label: what(t), set: { item: t.item, th: t.th, size: t.size } }));

/* ---------- Orders ---------- */
const STEPS = ['New', 'Making', 'Ready', 'Delivered']; let step = 'New';
export async function orders(el, ok) {
  const list = await api('/orders'); if (!ok()) return; const n = (s) => list.filter((o) => o.status === s).length, see = list.filter((o) => o.status === step);
  el.innerHTML = String(html`<div class="tabs" role="group" aria-label="Order step">${STEPS.map((s) => html`<button data-s="${s}" aria-pressed="${s === step}">${s}<small>${n(s)}</small></button>`)}</div>
    ${see.map((o) => html`<article class="order"><div class="h"><div><h2>${o.party}</h2><small class="t2">Order ${o.no}, ${dmy(o.date)}${o.source === 'sheet' ? ', from the sheet' : ''}</small></div><b class="num">${plural(o.n, 'sheet')}</b></div>
      <ul>${o.lines.map((l) => html`<li><span><b>${what(l)}</b> ${kind(l)}</span><span class="num">${fmt(l.n)}</span></li>`)}</ul>${o.note ? html`<p class="t2" style="margin-bottom:12px">${o.note}</p>` : ''}
      <div class="seg" role="group" aria-label="Where is order ${o.no}?">${STEPS.map((s) => html`<button data-k="${o.key}" data-to="${s}" aria-pressed="${s === o.status}">${s}</button>`)}</div>
      ${o.source === 'app' && o.status !== 'Delivered' ? html`<button class="btn sm" style="margin-top:12px" data-del="${o.key}">Remove order</button>` : ''}</article>`)}
    ${see.length ? '' : html`<div class="empty"><b>${{ New: 'No new orders', Making: 'Nothing is being made', Ready: 'Nothing is waiting to go', Delivered: 'Nothing marked delivered yet' }[step]}</b>${step === 'New' ? 'Press New order to add one.' : 'Tap a step on an order to move it here.'}</div>`}`);
  $$('[data-s]', el).forEach((b) => { b.onclick = () => { step = b.dataset.s; render(); }; });
  $$('[data-to]', el).forEach((b) => { b.onclick = () => { const o = list.find((x) => x.key === b.dataset.k); if (o.status === b.dataset.to) return; busy(b, async () => { await api('/orders/status', { key: o.key, status: b.dataset.to }); toast(`Order ${o.no}: ${b.dataset.to}`, async () => { await api('/orders/status', { key: o.key, undo: true }); render(); }); await render(); }); }; });
  $$('[data-del]', el).forEach((b) => { b.onclick = async () => { const o = list.find((x) => x.key === b.dataset.del); if (await ask('Remove this order?', `Order ${o.no} for ${o.party}.`, 'Remove')) busy(b, async () => { await api('/orders/delete', { key: o.key }); toast('Order removed'); await render(); }); }; });
  action('New order', 'plus', newOrder);
}
function newOrder() {
  steps('New order', [{ key: 'party', title: 'Who is it for?', options: opt(me.lists.party), wide: true }], ({ party }, p) => {
    const lines = [];
    const addLine = () => steps('Add item', board('order'), (l, q) => { q.close(); lines.push(l); draw(); });
    const draw = () => {
      p.set(party, html`${lines.length ? html`<div class="list">${lines.map((l, i) => html`<div class="li"><div><b>${what(l)}</b><small>${kind(l)}</small></div><b class="num">${fmt(l.n)}</b><button class="ib" data-x="${i}" aria-label="Remove ${what(l)}">${ic('x', 'sm')}</button></div>`)}</div>` : html`<p class="t2">What do they want?</p>`}
        <button class="btn full" id="more" style="margin-top:16px">${ic('plus', 'sm')}${lines.length ? 'Add another item' : 'Add item'}</button><form>${lines.length ? html`${field('Note, if any', 'note', 'maxlength="200"', note)}<button class="btn dark full big">Save order, ${plural(lines.reduce((t, l) => t + l.n, 0), 'sheet')}</button>` : ''}</form>`);
      const f = $('form', p.el), keep = () => { note = f.note?.value || note; };
      $('#more', p.el).onclick = () => { keep(); addLine(); }; $$('[data-x]', p.el).forEach((b) => { b.onclick = () => { keep(); lines.splice(b.dataset.x, 1); draw(); }; });
      f.onsubmit = (e) => { e.preventDefault(); busy($('.dark', f), async () => { const r = await api('/orders', { party, note: f.note.value, lines }); p.close(); step = 'New'; toast(`Order ${r.no} saved`); await render(); }); };
    };
    let note = ''; draw(); addLine();
  });
}

/* ---------- Workers ---------- */
const PAY = [['hour', 'By the hour'], ['day', 'By the day'], ['week', 'By the week'], ['month', 'By the month']], PER = { hour: 'an hour', day: 'a day', week: 'a week', month: 'a month' };
const face = (w) => (w.photo ? html`<img src="/api/f/file/${w.photo}" alt="">` : html`<span class="face" aria-hidden="true">${w.name[0].toUpperCase()}</span>`);
let day = null, seen = null;
export async function workers(el, ok) {
  if (!day || day === seen || day > me.today) day = me.today; seen = me.today; // a page left open overnight moves on to the new day
  const d = await api(`/workers?date=${day}`); if (!ok()) return;
  const here = d.list.filter((w) => ['P', 'H'].includes(d.marks[w.id]?.s)).length, left = d.list.filter((w) => !d.marks[w.id]), teams = [...new Set(d.list.map((w) => w.team))].sort((a, b) => (a === 'Company' ? -1 : b === 'Company' ? 1 : a.localeCompare(b)));
  action('Add worker', 'plus', () => edit());
  if (!d.list.length) { el.innerHTML = String(html`<div class="empty"><b>No workers yet</b>Add each person once. After that, attendance is one tap a day.</div>`); return; }
  el.innerHTML = String(html`<div class="daybar"><button class="ib" id="prev" aria-label="Day before">${ic('chevronLeft')}</button><b>${day === me.today ? 'Today, ' : ''}${dmy(day, { weekday: 'short', day: 'numeric', month: 'short' })}</b><button class="ib" id="next" aria-label="Next day" ${day === me.today ? raw('disabled') : ''}>${ic('chevronRight')}</button></div>
    <div class="note"><div><b>${here} of ${d.list.length} here</b><small>${left.length ? `${left.length} not marked yet` : 'Everyone is marked'}</small></div>${left.length ? html`<button class="btn dark" id="all">All present</button>` : ''}</div>
    ${teams.map((t) => html`<section><header><h2>${t}</h2></header><div class="list">${d.list.filter((w) => w.team === t).map((w) => { const m = d.marks[w.id]; return html`<div class="li att"><button class="who" data-w="${w.id}">${face(w)}<span><b>${w.name}</b><small>${w.rate ? `${rs(w.rate)} ${PER[w.pay]}` : 'Pay not set'}</small></span></button>
      ${w.pay === 'hour' && m && m.s !== 'A' ? html`<div class="hrs"><button class="ib" data-h="-1" data-id="${w.id}" aria-label="Less hours for ${w.name}">${ic('minus', 'sm')}</button><b class="num">${fmt(m.h)} hrs</b><button class="ib" data-h="1" data-id="${w.id}" aria-label="More hours for ${w.name}">${ic('plus', 'sm')}</button></div>` : ''}
      <div class="marks" role="group" aria-label="${w.name}">${[['P', 'Present'], ['H', 'Half'], ['A', 'Absent']].map(([k, l]) => html`<button data-m="${k}" data-id="${w.id}" aria-pressed="${m?.s === k}">${l}</button>`)}</div></div>`; })}</div></section>`)}`);
  const put = (b, marks) => busy(b, async () => { await api('/marks', { marks }); await render(); });
  $('#prev').onclick = () => { day = addDays(day, -1); render(); }; $('#next').onclick = () => { day = addDays(day, 1); render(); };
  if ($('#all')) $('#all').onclick = (e) => put(e.currentTarget, left.map((w) => ({ id: w.id, date: day, s: 'P' })));
  $$('[data-m]', el).forEach((b) => { b.onclick = () => put(b, [{ id: b.dataset.id, date: day, s: b.getAttribute('aria-pressed') === 'true' ? '' : b.dataset.m }]); });
  $$('[data-h]', el).forEach((b) => { b.onclick = () => { const m = d.marks[b.dataset.id], h = Math.min(24, Math.max(0.5, m.h + Number(b.dataset.h))); put(b, [{ id: b.dataset.id, date: day, s: m.s, h }]); }; });
  $$('[data-w]', el).forEach((b) => { b.onclick = () => person(b.dataset.w); });
}
async function person(id, month, P) {
  let x; try { x = await api(`/worker?id=${id}${month ? `&month=${month}` : ''}`); } catch (e) { return toast(e.message); }
  const w = x.worker, first = `${x.month}-01`, total = new Date(Date.UTC(+x.month.slice(0, 4), +x.month.slice(5), 0)).getUTCDate(), days = Array.from({ length: total }, (_, i) => addDays(first, i)), pad = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const open = days.filter((d) => d <= me.today && !x.marks[d] && new Date(`${d}T00:00:00Z`).getUTCDay() !== 0), weekFrom = addDays(me.today, -((new Date(`${me.today}T00:00:00Z`).getUTCDay() + 6) % 7)), wk = open.filter((d) => d >= weekFrom);
  const p = P || panel(w.name, '');
  p.set(w.name, html`<p class="t2">${[w.team, w.phone, w.rate ? `${rs(w.rate)} ${PER[w.pay]}` : 'Pay not set', w.idType && w.idLast ? `${w.idType} ending ${w.idLast}` : 'No ID saved'].filter(Boolean).join(', ')}</p>
    <div class="stats"><div class="stat"><strong>${w.pay === 'hour' ? fmt(x.hours) : fmt(x.days)}</strong><span>${w.pay === 'hour' ? 'hours' : 'days'} in ${dmy(first, { month: 'long' })}</span></div><div class="stat"><strong>${rs(x.pay)}</strong><span>earned</span></div></div>
    <div class="daybar" style="justify-content:space-between;margin-top:18px"><button class="ib" id="pm" aria-label="Month before">${ic('chevronLeft')}</button><b>${dmy(first, { month: 'long', year: 'numeric' })}</b><button class="ib" id="nm" aria-label="Next month" ${x.month === me.today.slice(0, 7) ? raw('disabled') : ''}>${ic('chevronRight')}</button></div>
    <div class="cal">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => html`<small>${d}</small>`)}${Array.from({ length: pad }, () => raw('<i></i>'))}${days.map((d) => { const m = x.marks[d]; return html`<button data-d="${d}" class="${m?.s || ''}" ${d > me.today ? raw('disabled') : ''} aria-label="${dmy(d)}: ${{ P: 'present', H: 'half day', A: 'absent' }[m?.s] || 'not marked'}"><span>${+d.slice(8)}</span>${m ? html`<b>${m.h ? `${fmt(m.h)}h` : m.s === 'H' ? '½' : m.s}</b>` : ''}</button>`; })}</div>
    <p class="t2" style="margin-top:10px"><small>Tap a day to change it: present, half, absent, empty.</small></p>
    ${open.length ? html`<div class="two">${wk.length ? html`<button class="btn" id="fw">Fill this week</button>` : ''}<button class="btn" id="fm">Fill whole month</button></div><p class="t2"><small>Fills the empty days as present. Sundays stay empty.</small></p>` : ''}
    <div class="two"><button class="btn" id="ed">${ic('edit', 'sm')}Edit</button><button class="btn" id="rm">Remove</button></div>${me.role === 'admin' && w.idLast ? html`<button class="btn full" id="idn" style="margin-top:10px">Show full ID number</button>` : ''}`);
  const again = (m = x.month) => person(id, m, p), put = (b, ds) => busy(b, async () => { await api('/marks', { marks: ds }); render(); await again(); });
  const mon = (n) => { const d = new Date(`${first}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
  $('#pm', p.el).onclick = () => again(mon(-1)); $('#nm', p.el).onclick = () => again(mon(1));
  $$('[data-d]', p.el).forEach((b) => { b.onclick = () => { const s = { undefined: 'P', P: 'H', H: 'A', A: '' }[x.marks[b.dataset.d]?.s]; put(b, [{ id, date: b.dataset.d, s }]); }; });
  if ($('#fw', p.el)) $('#fw', p.el).onclick = (e) => put(e.currentTarget, wk.map((d) => ({ id, date: d, s: 'P' }))); if ($('#fm', p.el)) $('#fm', p.el).onclick = (e) => put(e.currentTarget, open.map((d) => ({ id, date: d, s: 'P' })));
  $('#ed', p.el).onclick = () => { p.close(); edit(w); };
  $('#rm', p.el).onclick = async () => { if (!(await ask(`Remove ${w.name}?`, 'Their old attendance and pay stay in the accounts.', 'Remove'))) return; try { await api('/workers/remove', { id }); p.close(); toast(`${w.name} removed`, async () => { await api('/workers/remove', { id, undo: true }); render(); }); render(); } catch (e) { toast(e.message); } };
  if ($('#idn', p.el)) $('#idn', p.el).onclick = (e) => busy(e.currentTarget, async () => { const r = await api('/idno', { id }); $('#idn', p.el).outerHTML = String(html`<p class="note"><b>${r.type}: ${r.no}</b></p>`); });
}
function edit(w = null) {
  let photo = null; const p = panel(w ? `Edit ${w.name}` : 'Add worker', html`<form autocomplete="off">${field('Name', 'name', 'required maxlength="60"', w?.name || '')}${field('Phone', 'phone', 'inputmode="tel" maxlength="15"', w?.phone || '')}
    <label class="f"><span>Works for</span><select name="team">${me.lists.team.map((t) => html`<option ${t === (w?.team || 'Company') ? raw('selected') : ''}>${t}</option>`)}</select></label>
    <p class="fl">How are they paid?</p>${chips('pay', PAY, w?.pay || 'day')}${field('How much? (₹)', 'rate', 'inputmode="decimal"', w?.rate || '')}
    <p class="fl">Government ID</p>${chips('idType', me.ids.map((x) => [x, x]), w?.idType)}${field('ID number', 'idNo', 'maxlength="30"', '', w?.idLast ? `Saved, ending ${w.idLast}. Leave empty to keep it.` : 'After saving, only the last 4 digits are shown.')}
    <label class="photo"><span class="ph">${w?.photo ? face(w) : ic('users')}</span><span>Take or choose a photo</span><input type="file" accept="image/*" aria-label="Photo"></label><button class="btn dark full big">Save</button></form>`);
  const f = $('form', p.el); photoField($('.photo', f), (u) => { photo = u; }); if (!w) f.name.focus();
  f.onsubmit = (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(f)); busy($('.dark', f), async () => { await api('/workers', { ...v, id: w?.id, photo }); p.close(); toast(`${v.name} saved`); await render(); }); };
}

/* ---------- Godown ---------- */
let grp = 'All', thick = '', find = '';
export async function godown(el, ok) {
  const g = await api('/godown'); if (!ok()) return; const t = g.days.at(-1), y = g.days.at(-2);
  const rows = () => g.list.filter((x) => (grp === 'All' || x.group === grp) && (!thick || x.th === thick) && `${x.item} ${x.th} ${x.size} ${x.kinds.map((k) => `${k.grade} ${k.brand}`).join(' ')}`.toLowerCase().includes(find.toLowerCase()));
  const count = (x) => (x.counted ? html`<b class="num">${fmt(x.n)}</b><small>counted ${dmy(x.counted)}</small>` : x.n > 0 ? html`<b class="num">about ${fmt(x.n)}</b><small>not counted yet</small>` : html`<b class="late">Count it</b><small>${fmt(x.out)} sent, ${fmt(x.in)} in</small>`);
  const draw = () => { const r = rows(); $('#stock').innerHTML = String(r.length ? html`<div class="list">${r.map((x) => html`<button class="li" data-k="${x.key}"><div><b>${x.item}</b><small>${mm(x.th)}, ${x.size}</small></div><div class="r">${count(x)}</div>${ic('chevronRight', 'sm')}</button>`)}</div>` : html`<div class="empty"><b>Nothing found</b>Try another word or thickness.</div>`); $$('[data-k]', $('#stock')).forEach((b) => { b.onclick = () => type(g.list.find((x) => x.key === b.dataset.k), g); }); };
  el.innerHTML = String(html`<div class="wood" style="--img:url(/factory/img/slab-prod.jpg)"><div class="row"><div><span>Added to godown today</span><div class="hero num">${fmt(t.in)}</div></div><button class="btn big" id="add" style="color:var(--ink)">${ic('plus', 'sm')}Add sheets</button></div></div>
    <div class="stats"><div class="stat"><strong>${fmt(g.ready)}</strong><span>ready to deliver, ${plural(g.readyOrders, 'order')}</span></div><div class="stat"><strong>${g.uncounted ? html`<small>about </small>` : ''}${fmt(g.total)}</strong><span>sheets in the godown</span></div><div class="stat"><strong>${fmt(t.out)}</strong><span>sent out today</span></div><div class="stat"><strong>${fmt(y.in)}</strong><span>added yesterday</span></div></div>
    ${g.uncounted ? html`<div class="note">${ic('alert')}<div><b>${plural(g.uncounted, 'type')} not counted yet</b><small>The sheet has no opening stock, so these are only the entries since ${dmy(g.start)}. Tap a type and count it once.</small></div></div>` : ''}
    <section><header><h2>Last 14 days</h2></header>${bars(g.days, [{ key: 'in', label: 'Added', cls: '' }, { key: 'out', label: 'Sent out', cls: 'lt' }], { label: (r) => dmy(r.date), tick: (r, i) => (i % 2 ? +r.date.slice(8) : '') })}</section>
    <section><header><h2>Stock by type</h2></header><label class="find">${ic('search', 'sm')}<input type="search" id="q" value="${find}" placeholder="Item, grade or brand" aria-label="Search stock"></label>
      <div class="tabs" style="margin:10px 0 14px" role="group" aria-label="Kind">${['All', ...new Set(g.list.map((x) => x.group))].map((x) => html`<button data-g="${x}" aria-pressed="${x === grp}">${x}</button>`)}</div>
      <div class="chips" style="margin-bottom:16px">${chips('th', [['', 'All'], ...[...new Set(g.list.map((x) => x.th))].sort((a, b) => parseFloat(a) - parseFloat(b)).map((x) => [x, mm(x)])], thick)}</div><div id="stock"></div></section>
    ${g.recent.length ? html`<section><header><h2>Added in this app</h2></header><div class="list">${g.recent.map((x) => html`<div class="li"><div><b>${what(x)}</b><small>${dmy(x.date)}${kind(x) ? `, ${kind(x)}` : ''}</small></div><b class="num">+${fmt(x.n)}</b>${x.date === me.today || me.role === 'admin' ? html`<button class="ib" data-u="${x.id}" aria-label="Remove this entry">${ic('x', 'sm')}</button>` : ''}</div>`)}</div></section>` : ''}`);
  draw(); $('#q').oninput = (e) => { find = e.target.value; draw(); };
  $$('[data-g]', el).forEach((b) => { b.onclick = () => { grp = b.dataset.g; $$('[data-g]', el).forEach((c) => c.setAttribute('aria-pressed', c === b)); draw(); }; }); $$('[name=th]', el).forEach((i) => { i.onchange = () => { thick = i.value; draw(); }; });
  $$('[data-u]', el).forEach((b) => { b.onclick = async () => { if (await ask('Remove this entry?', 'The sheets will be taken off the stock.', 'Remove')) busy(b, async () => { await api('/godown/undo', { id: b.dataset.u }); toast('Entry removed'); await render(); }); }; });
  $('#add').onclick = () => addSheets(quick(g.list)); action('Add sheets', 'plus', () => addSheets(quick(g.list))); $('.fab').hidden = true;
}
function addSheets(q, start) {
  steps('Add sheets', board(), async (l, p) => { const r = await api('/godown/add', l); p.close(); toast(`${fmt(l.n)} sheets added`, async () => { await api('/godown/undo', { id: r.id }); render(); }); await render(); }, { quick: q, start });
}
function type(x, g) {
  const p = panel(`${x.item} ${mm(x.th)}`, ''), base = { item: x.item, th: x.th, size: x.size };
  const main = () => {
    p.set(`${x.item} ${mm(x.th)}`, html`<p class="t2">${x.size}</p><div class="stats"><div class="stat"><strong>${x.counted ? '' : html`<small>about </small>`}${x.n > 0 || x.counted ? fmt(x.n) : '?'}</strong><span>in the godown</span></div><div class="stat"><strong>${fmt(x.in)}</strong><span>added since ${dmy(x.counted || g.start)}</span></div><div class="stat"><strong>${fmt(x.out)}</strong><span>sent since ${dmy(x.counted || g.start)}</span></div></div>
      ${x.kinds.length ? html`<h3>Grade and brand</h3><div class="list">${x.kinds.map((k) => html`<div class="li"><div><b>${k.grade || 'No grade'}</b><small>${k.brand || 'No brand'}</small></div><b class="num">${fmt(k.n)}</b></div>`)}${x.loose > 0 ? html`<div class="li"><div><b>Grade not written</b><small>The godown tab of the sheet has no grade or brand</small></div><b class="num">${fmt(x.loose)}</b></div>` : ''}</div>` : html`<p class="t2" style="margin-top:18px">The godown tab of the sheet has no grade or brand. Count once by grade and brand to see them here.</p>`}
      <div class="two"><button class="btn" id="c">Count now</button><button class="btn dark" id="a">${ic('plus', 'sm')}Add sheets</button></div>`);
    $('#a', p.el).onclick = () => { p.close(); addSheets(null, base); }; $('#c', p.el).onclick = countForm;
  };
  const countForm = () => {
    const lines = x.kinds.length && x.counted ? x.kinds.map((k) => ({ grade: k.grade, brand: k.brand, n: '' })) : [{ grade: '', brand: '', n: '' }];
    const pick = (name, l, v, none) => html`<select data-f="${name}" aria-label="${name}"><option value="">${none}</option>${l.map((o) => html`<option ${o === v ? raw('selected') : ''}>${o}</option>`)}</select>`;
    const draw = () => {
      p.set('Count the sheets', html`<p class="t2">${what(x)}. Count in the evening, after the last truck. One line for each grade and brand.</p><form>${lines.map((l, i) => html`<div class="duo f" data-i="${i}">${pick('grade', me.lists.grade, l.grade, 'Grade')}${pick('brand', me.lists.brand, l.brand, 'Brand')}<input data-f="n" inputmode="numeric" placeholder="How many?" value="${l.n}" aria-label="How many sheets" style="grid-column:1/-1"></div>`)}<button type="button" class="btn full" id="ln">${ic('plus', 'sm')}Another grade or brand</button><button class="btn dark full big">Save count</button></form>`, main);
      const read = () => $$('[data-i]', p.el).forEach((r) => $$('[data-f]', r).forEach((i) => { lines[r.dataset.i][i.dataset.f] = i.value; }));
      $('#ln', p.el).onclick = () => { read(); lines.push({ grade: '', brand: '', n: '' }); draw(); $$('[data-i] select', p.el).at(-2).focus(); };
      $('form', p.el).onsubmit = (e) => { e.preventDefault(); read(); const full = lines.filter((l) => l.n !== ''); if (!full.length) return toast('Write how many you counted'); busy($('.dark', p.el), async () => { await api('/godown/count', { ...base, lines: full }); p.close(); toast('Count saved'); await render(); }); };
    }; draw();
  };
  main();
}

/* ---------- Expenses ---------- */
const TYPE = { raw: 'Raw material', store: 'Store' }; let mon = null;
export const expenseRow = (e, del) => html`<div class="li"><div><b>${e.cat}</b><small>${[dmy(e.date), TYPE[e.type], e.machineName, e.note].filter(Boolean).join(', ')}</small></div>${e.photo ? html`<a class="ib" href="/api/f/file/${e.photo}" target="_blank" rel="noopener" aria-label="See the bill">${ic('receipt', 'sm')}</a>` : ''}<b class="num">${rs(e.amount)}</b>${del ? html`<button class="ib" data-x="${e.id}" aria-label="Remove ${e.cat} ${rs(e.amount)}">${ic('x', 'sm')}</button>` : ''}</div>`;
export async function expenses(el, ok) {
  mon ||= me.today.slice(0, 7); const first = `${mon}-01`, d = new Date(`${first}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); const last = addDays(d.toISOString().slice(0, 10), -1);
  const l = await api(`/expenses?from=${first}&to=${last}`); if (!ok()) return; const sum = (t) => l.filter((e) => e.type === t).reduce((x, e) => x + e.amount, 0);
  el.innerHTML = String(html`<div class="tiles" style="grid-template-columns:1fr 1fr"><button class="tile" data-t="raw" style="min-height:96px"><b>+ Raw material</b><br><small class="t2">Veneer, resin, wood</small></button><button class="tile" data-t="store" style="min-height:96px"><b>+ Store</b><br><small class="t2">Parts, service, tools</small></button></div>
    <section><div class="daybar"><button class="ib" id="pm" aria-label="Month before">${ic('chevronLeft')}</button><b>${dmy(first, { month: 'long', year: 'numeric' })}</b><button class="ib" id="nm" aria-label="Next month" ${mon === me.today.slice(0, 7) ? raw('disabled') : ''}>${ic('chevronRight')}</button></div>
    <div class="stats" style="margin:16px 0 22px"><div class="stat"><strong>${short(sum('raw'))}</strong><span>raw material</span></div><div class="stat"><strong>${short(sum('store'))}</strong><span>store</span></div></div>
    ${l.length ? html`<div class="list">${l.map((e) => expenseRow(e, me.role === 'admin' || Date.now() - e.at < 864e5))}</div>` : html`<div class="empty"><b>No expenses this month</b>Press Raw material or Store to add one.</div>`}</section>`);
  $('#action').innerHTML = ''; $('.fab')?.remove(); $$('[data-t]', el).forEach((b) => { b.onclick = () => addExpense(b.dataset.t); });
  const mv = (n) => { const x = new Date(`${first}T00:00:00Z`); x.setUTCMonth(x.getUTCMonth() + n); mon = x.toISOString().slice(0, 7); render(); }; $('#pm').onclick = () => mv(-1); $('#nm').onclick = () => mv(1); wireDelete(el);
}
export function wireDelete(el) { $$('[data-x]', el).forEach((b) => { b.onclick = async () => { if (await ask('Remove this expense?', 'It will be taken out of the accounts too.', 'Remove')) busy(b, async () => { await api('/expenses/delete', { id: b.dataset.x }); toast('Expense removed'); await render(); }); }; }); }
export function addExpense(type, machine) {
  steps(TYPE[type], [{ key: 'cat', title: type === 'raw' ? 'Which raw material?' : 'What was it for?', options: opt(me.cats[type]) }], ({ cat }, p) => {
    let photo = null;
    p.set(cat, html`<form autocomplete="off"><label class="f" style="margin:0"><span style="text-align:center">How much? (₹)</span><input class="bignum" name="amount" inputmode="decimal" placeholder="0" required></label>
      ${type === 'store' && me.machines.length ? html`<p class="fl">For which machine?</p>${chips('machine', [['', 'None'], ...me.machines.map((m) => [m.id, m.name])], machine || '')}` : ''}${field('Note, if any', 'note', 'maxlength="160" placeholder="Shop, quantity, reason"')}${field('Date', 'date', `type="date" max="${me.today}" required`, me.today)}
      <label class="photo"><span class="ph">${ic('receipt')}</span><span>Photo of the bill</span><input type="file" accept="image/*" aria-label="Photo of the bill"></label><button class="btn dark full big">Save</button></form>`);
    const f = $('form', p.el); f.amount.focus(); photoField($('.photo', f), (u) => { photo = u; });
    f.onsubmit = (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(f)); busy($('.dark', f), async () => { const r = await api('/expenses', { ...v, amount: v.amount.replace(/,/g, ''), type, cat, photo }); p.close(); toast(`${rs(v.amount.replace(/,/g, ''))} saved`, async () => { await api('/expenses/delete', { id: r.id }); render(); }); await render(); }); };
  });
}
export { long, refreshMe };
