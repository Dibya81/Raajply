// WhatsApp alerts, SMS and automatic Tally: the switches, and every message with its exact words.
import { get, put } from '../api.js';
import { html, raw, ic, fmt, ts, statStrip, toast } from '../ui.js';

const RULES = [
  { key: 'whatsapp', icon: 'phone', title: 'WhatsApp when stock runs low', sub: 'Supplies go to Accounts, plywood to the Production Manager. One alert per item until it is refilled.' },
  { key: 'sms', icon: 'send', title: 'SMS when a truck leaves', sub: 'The distributor gets sheets, truck, driver and invoice. Accounts get an SMS on delivery.' },
  { key: 'tally', icon: 'swap', title: 'Send entries to Tally by itself', sub: 'Every sale, receipt and purchase goes as soon as it is saved. Nothing goes twice.' },
];

export async function render(el, { route }) {
  const d = await get('/api/messages');
  const ch = ['WhatsApp', 'SMS'].includes(route.query.get('ch')) ? route.query.get('ch') : '';
  const list = d.messages.filter((m) => !ch || m.channel === ch).slice(0, 60);
  el.innerHTML = String(html`
    <div class="page-head"><div><h1>Alerts and SMS</h1><div class="sub">The system tells people, so nobody has to remember to</div></div></div>
    <div class="note-strip">${ic('info', 'sm')}<span>${d.demo ? 'Demo: these are the exact messages, but nothing is really sent to a phone or to Tally yet.' : 'No message provider or Tally connection is set up yet, so these stay off.'}</span></div>
    ${statStrip([{ label: 'WhatsApp this month', value: d.month.whatsapp, unit: `of ${fmt(d.month.limit)}`, icon: 'phone' }, { label: 'SMS this month', value: d.month.sms, unit: `of ${fmt(d.month.limit)}`, icon: 'send' }, { label: 'Items low right now', value: d.low, unit: 'items', icon: 'alert', bad: d.low > 0, href: '#/review' }])}
    <div class="msg-grid mt"><div class="card"><div class="card-h"><h3>What happens by itself</h3></div><div class="card-b rules">
      ${RULES.map((r) => html`<button type="button" class="rule" role="switch" aria-checked="${d.settings[r.key]}" data-k="${r.key}" ${d.canEdit && d.demo ? '' : raw('disabled')}><span class="rule-ic">${ic(r.icon)}</span><span><b>${r.title}</b><small>${r.sub}</small></span><span class="sw-pill" data-on="${d.settings[r.key]}"></span></button>`)}
      ${d.canEdit ? '' : html`<div class="small muted">Only the Managing Director can change these.</div>`}</div></div>
    <div class="card"><div class="card-h"><h3>Messages</h3><div class="right chips">${[['', 'All'], ['WhatsApp', 'WhatsApp'], ['SMS', 'SMS']].map(([k, l]) => html`<a class="chip ${k === ch ? 'on' : ''}" href="#/messages${k ? `?ch=${k}` : ''}">${l}</a>`)}</div></div>
      <div class="card-b msgs">${list.length ? list.map((m) => html`<article class="msg ${m.channel === 'WhatsApp' ? 'wa' : 'sms'}"><header><b>${m.to}</b><span>${m.phone}</span><time>${ts(m.ts)}</time></header><p>${m.text}</p><footer>${m.channel} · ${m.kind}</footer></article>`) : html`<div class="empty">${ic('phone', 'lg')}<div>No messages yet.</div></div>`}</div></div></div>`);
  el.querySelectorAll('.rule:not([disabled])').forEach((b) => {
    b.onclick = async () => {
      const on = b.getAttribute('aria-checked') !== 'true';
      b.disabled = true;
      try { await put('/api/messages/settings', { [b.dataset.k]: on }); toast(`${RULES.find((r) => r.key === b.dataset.k).title}: ${on ? 'on' : 'off'}`); await render(el, { route }); } catch (e) { toast(e.message, 'bad'); b.disabled = false; }
    };
  });
}
