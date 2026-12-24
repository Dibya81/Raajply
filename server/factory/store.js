'use strict';
/**
 * Where the factory app keeps what people type.
 *   This computer:  data/factory/*.json, with one backup a day
 *   Firebase:       Firestore, factory/<part> and factoryFiles/<photo>
 * Every change checks that nobody else saved in between, so two phones can never overwrite each other.
 */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { today } = require('../util');
const cloud = process.env.ERP_STORE === 'firestore';
const BOOK = process.env.FACTORY_BOOK || 'factory'; // another name starts an empty book; the old one stays in Firestore
const EMPTY = { admin: null, mails: {}, seq: 0, orders: [], status: {}, adds: [], counts: {}, workers: [], att: {}, amounts: {}, payments: [], expenses: [], balances: {}, machines: [], lists: {}, pins: {}, tries: {}, press: [], reports: [], sales: [], journal: [], cats: null, company: {}, devices: {}, logins: [], site: null, mark: '', vapid: null, log: [], done: [], secret: '' };
const fresh = (x) => ({ ...structuredClone(EMPTY), ...x });

let cur = null; // { rev, data }

/* ---------- this computer ---------- */
const dir = () => path.join(process.env.ERP_DATA_DIR || path.join(__dirname, '..', '..', 'data'), 'factory');
const file = (n) => path.join(dir(), n);
function put(n, x) { fs.mkdirSync(dir(), { recursive: true, mode: 0o700 }); const t = file(`${n}.tmp`); fs.writeFileSync(t, x, { mode: 0o600 }); fs.renameSync(t, file(n)); }
const readJson = (n) => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };

/* ---------- Firestore: each part is JSON text, cut into pieces because a document holds 1 MB ---------- */
const PIECE = 300000; // letters; at most 3 bytes each
const db = () => require('../firebase').db();
const head = () => db().doc(`${BOOK}/head`);
const pieces = (n, text, book = BOOK) => {
  const l = []; let i = 0;
  do { let e = i + PIECE; if (/[\uD800-\uDBFF]/.test(text[e - 1] || '')) e--; l.push([db().doc(`${book}/${n}~${l.length}`), { t: text.slice(i, e) }]); i = e; } while (i < text.length); // never cut an emoji in half
  return l;
};
async function fromCloud(tx, parts, book = BOOK) {
  const refs = [], names = []; for (const [n, c] of Object.entries(parts)) for (let i = 0; i < c; i++) { refs.push(db().doc(`${book}/${n}~${i}`)); names.push(n); }
  const text = {}; if (refs.length) (await tx.getAll(...refs)).forEach((d, i) => { text[names[i]] = (text[names[i]] || '') + d.data().t; });
  return Object.fromEntries(Object.entries(text).map(([n, x]) => [n, JSON.parse(x)]));
}

async function read() {
  if (!cloud) { cur ||= { rev: 0, data: fresh(readJson('app.json')) }; }
  else {
    const h = (await head().get()).data() || { rev: 0, parts: {} };
    if (!cur || cur.rev !== h.rev) cur = await db().runTransaction(async (tx) => { const x = (await tx.get(head())).data() || { rev: 0, parts: {} }; return { rev: x.rev, parts: x.parts, day: x.day, data: fresh(await fromCloud(tx, x.parts)) }; }, { readOnly: true });
  }
  if (!cur.data.secret || !cur.data.vapid) await change((d) => { d.secret ||= crypto.randomBytes(32).toString('hex'); d.vapid ||= require('./push').keys(); return { files: [] }; });
  return cur.data;
}

/** One save at a time here; saves from other servers are caught by the revision check. */
let line = Promise.resolve();
function change(fn) { const p = line.then(() => save(fn)); line = p.catch(() => {}); return p; }
async function save(fn) {
  for (let i = 0; i < 8; i++) {
    if (!cur || (cloud && i)) { cur = null; await load(); }
    const base = cur, draft = structuredClone(base.data), r = fn(draft);
    if (!cloud) {
      for (const [n, buf] of r.files) put(n, buf);
      const b = file(`backup-${today()}.json`); if (fs.existsSync(file('app.json')) && !fs.existsSync(b)) fs.copyFileSync(file('app.json'), b);
      put('app.json', JSON.stringify(draft)); cur = { rev: base.rev + 1, data: draft }; return r.out;
    }
    const parts = { ...base.parts }, writes = [];
    for (const k of Object.keys(draft)) { const t = JSON.stringify(draft[k]); if (parts[k] && t === JSON.stringify(base.data[k])) continue; const l = pieces(k, t); parts[k] = l.length; writes.push(...l); }
    const rev = base.rev + 1, day = today();
    // Before the first change of a day, keep a copy of how everything was. On its own, in small steps, so a big book fits
    if (base.rev && base.day !== day && !(await backup(base, day))) continue;
    const ok = await db().runTransaction(async (tx) => {
      const h = (await tx.get(head())).data() || { rev: 0 }; if (h.rev !== base.rev) return false;
      for (const [ref, x] of writes) tx.set(ref, x);
      for (const [n, buf] of r.files) tx.set(db().doc(`factoryFiles/${n}`), { data: buf });
      tx.set(head(), { rev, parts, day }); return true;
    });
    if (ok) { cur = { rev, parts, day, data: draft }; return r.out; }
  }
  throw new Error('Too many people saving at once');
}
/** False: somebody saved in between, so this copy is old. Two servers that both get here write the same copy. */
async function backup(base, day) {
  if ((await head().get()).data()?.rev !== base.rev) return false;
  const l = pieces('x', JSON.stringify(base.data));
  for (let i = 0; i < l.length; i += 4) { const w = db().batch(); l.slice(i, i + 4).forEach(([, x], j) => w.set(db().doc(`${BOOK}Backups/${day}~${i + j}`), { ...x, of: l.length })); await w.commit(); }
  return true;
}
async function load() { if (cur) return; if (!cloud) { cur = { rev: 0, data: fresh(readJson('app.json')) }; return; } cur = await db().runTransaction(async (tx) => { const x = (await tx.get(head())).data() || { rev: 0, parts: {} }; return { rev: x.rev, parts: x.parts, day: x.day, data: fresh(await fromCloud(tx, x.parts)) }; }, { readOnly: true }); }

async function readFile(n) {
  if (cloud) { const d = await db().doc(`factoryFiles/${n}`).get(); return d.exists ? Buffer.from(d.data().data) : null; }
  try { return fs.readFileSync(file(n)); } catch { return null; }
}
/** The last good copy of the Google Sheet, so the app still works when the sheet cannot be reached. */
async function readSheet() {
  if (!cloud) return readJson('sheet.json');
  return db().runTransaction(async (tx) => { const h = (await tx.get(db().doc('factory/sheet'))).data(); return h ? { ...(await fromCloud(tx, { sheetcopy: h.n }, 'factory')).sheetcopy, at: h.at } : null; }, { readOnly: true });
}
/** same: nothing changed in the sheet, so only the time it was read is kept. */
async function writeSheet(x, same) {
  if (!cloud) return put('sheet.json', JSON.stringify(x));
  if (same) return void (await db().doc('factory/sheet').update({ at: x.at }));
  const l = pieces('sheetcopy', JSON.stringify(x), 'factory'), w = db().batch(); for (const [ref, y] of l) w.set(ref, y); w.set(db().doc('factory/sheet'), { n: l.length, at: x.at }); await w.commit();
}
/** Goes up with every change, so a page knows when to read again. */
const rev = () => cur?.rev || 0;
module.exports = { rev, cloud, read, change, readFile, readSheet, writeSheet };
