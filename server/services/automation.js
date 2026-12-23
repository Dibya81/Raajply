'use strict';
/**
 * Things the system does by itself: WhatsApp low-stock alerts, SMS on dispatch, and sending entries to Tally.
 *
 * No message provider or Tally connection exists yet. In the demo, messages are written to the message list and
 * marked "Demo" so the client can see exactly what would be sent. On the live system the switches cannot be turned
 * on until a provider is connected, so nothing is ever shown as sent when it was not.
 */
const store = require('../db');
const stock = require('./stock');
const audit = require('./audit');
const { nowTs, today, sum, round0 } = require('../util');

const OFF = { whatsapp: false, sms: false, tally: false };
const settings = () => ({ ...OFF, ...(store.get().company.automation || {}) });
const person = (role) => store.get().users.find((u) => u.role === role && u.active);
const nice = (n) => Number(n).toLocaleString('en-IN');

function send(channel, to, kind, text, ref = '') {
  const db = store.get();
  if (!db.company.demo || !to) return null;
  const no = store.nextNo('MSG', 'MSG');
  const m = { id: no, no, ts: nowTs(), date: today(), channel, to: to.name, phone: to.phone || '', kind, text, ref, status: 'Demo' };
  (db.messages ||= []).push(m);
  return m;
}

/** Supplies go to the accounts office (they buy); sheets go to the production manager (they make them). */
function lowItems() {
  const supplies = require('../routes/plant').storeSummary().filter((i) => i.status !== 'OK').map((i) => ({ key: `s:${i.id}`, role: 'accounts', line: `${i.name.split(' (')[0]}: ${nice(i.qty)} ${i.unit} left, reorder at ${nice(i.reorder)}` }));
  const sheets = stock.productSummary().filter((p) => p.reorder && p.status !== 'OK').map((p) => ({ key: `p:${p.id}`, role: 'production', line: `${p.name}: ${nice(Math.max(0, p.available))} free to sell, reorder at ${nice(p.reorder)}` }));
  return [...supplies, ...sheets];
}

/** One alert when an item first runs low. It can alert again only after it has been back to normal. */
function lowStock() {
  const c = store.get().company;
  const s = settings();
  if (!s.whatsapp) return;
  const low = lowItems();
  const known = new Set(s.alerted || []);
  const fresh = low.filter((x) => !known.has(x.key));
  for (const role of ['accounts', 'production']) {
    const mine = fresh.filter((x) => x.role === role);
    if (mine.length) send('WhatsApp', person(role), 'Low stock', `Raajply low stock\n${mine.map((x) => x.line).join('\n')}`, mine.length === 1 ? mine[0].key.slice(2) : '');
  }
  c.automation = { ...s, alerted: low.map((x) => x.key) };
}

function dispatched(x, inv, d) {
  if (!settings().sms) return;
  const sheets = sum(inv.lines.filter((l) => l.unit === 'Sheet'), (l) => l.qty);
  send('SMS', { name: d.name, phone: d.phone }, 'Dispatch', `Raajply: ${nice(sheets)} plywood sheets have left Magadi on truck ${x.vehicle}. Driver ${x.driver.replace(' · ', ' ')}. Invoice ${inv.no}, Rs ${nice(inv.total)}.`, x.no);
}
function delivered(x, d) {
  if (settings().sms) send('SMS', person('accounts'), 'Delivered', `Raajply: ${x.no} delivered to ${d.name}, ${d.city}. Invoice ${x.invoiceId}.`, x.no);
}

/** Send whatever Tally does not have yet. */
function tally(user) {
  if (!settings().tally) return;
  const db = store.get();
  const pend = (a) => a.filter((x) => !x.tally);
  const s = pend(db.invoices), r = pend(db.receipts), p = pend(db.purchaseBills);
  const all = [...s, ...r, ...p];
  if (!all.length) return;
  const id = store.nextNo('TLY', 'TLY');
  const dates = all.map((x) => x.date).sort();
  all.forEach((x) => { x.tally = id; });
  db.tallyExports.push({ id, no: id, ts: nowTs(), from: dates[0], to: dates[dates.length - 1], sales: s.length, receipts: r.length, purchases: p.length, userId: 'system', auto: true });
  audit.log(null, 'export', 'Tally export', id, `Automatic: ${s.length} sales, ${r.length} receipts, ${p.length} purchases (${round0(sum(all, (x) => x.total || x.amount || 0)).toLocaleString('en-IN')} rupees)`);
}

/** Call after any change to stock or money, before saving. */
function after(user) { lowStock(); tally(user); }

module.exports = { settings, after, dispatched, delivered, lowItems };
