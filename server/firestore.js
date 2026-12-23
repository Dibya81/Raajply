'use strict';
/**
 * Cloud Firestore backend for the data store (see db.js).
 *
 *   <collection>/<id>     one document per record; _n keeps the original order
 *   _singles/<name>       company, meta, counters
 *   _system/head          { rev, commitId } — goes up by one with every saved change
 *   _commits/<rev>        what changed in that revision, so other server instances catch up cheaply
 *
 * A change is one transaction that checks `head` has not moved since the data was read. So two people
 * saving at once can never both take the same stock or get the same invoice number.
 */
const crypto = require('crypto');
const { db: fs, Timestamp } = require('./firebase');

const COLLECTIONS = ['locations', 'species', 'vehicles', 'products', 'suppliers', 'distributors', 'users', 'gateEntries', 'logs', 'purchaseBills', 'supplierPayments', 'workOrders', 'stockLedger', 'orders', 'dispatches', 'invoices', 'receipts', 'expenses', 'storeItems', 'storeTxns', 'stockCounts', 'tallyExports', 'approvals', 'audit', 'contra', 'enquiries', 'messages'];
const SINGLES = ['meta', 'company', 'counters'];
const MAX_CHANGELOG = 700000;   // a Firestore document holds 1 MiB
const MAX_CATCH_UP = 200;       // further behind than this: reload everything
const KEEP_COMMITS_MS = 7 * 24 * 3600 * 1000;

const head = () => fs().doc('_system/head');
const commitRef = (rev) => fs().doc(`_commits/${String(rev).padStart(12, '0')}`);
// Invoice numbers contain "/", which Firestore does not allow in document IDs
const docRef = (coll, id) => fs().collection(coll).doc(encodeURIComponent(id));
const singleRef = (name) => fs().doc(`_singles/${name}`);

/** Newest data, given what this instance already has. */
async function pull(cur) {
  const h = await head().get();
  if (!h.exists) { await initialise(); return loadAll(); }
  const { rev } = h.data();
  if (cur.db && cur.rev >= rev) return cur;
  if (cur.db && rev - cur.rev <= MAX_CATCH_UP) {
    const refs = [];
    for (let r = cur.rev + 1; r <= rev; r++) refs.push(commitRef(r));
    const snaps = await fs().getAll(...refs);
    if (snaps.every((s) => s.exists && s.data().changes)) return { rev, db: apply(cur.db, snaps.map((s) => JSON.parse(s.data().changes))) };
  }
  return loadAll();
}

/** Everything, read at one point in time. */
function loadAll() {
  return fs().runTransaction(async (tx) => {
    const h = await tx.get(head());
    const [singles, ...lists] = await Promise.all([
      tx.getAll(...SINGLES.map(singleRef)),
      ...COLLECTIONS.map((c) => tx.get(fs().collection(c).orderBy('_n'))),
    ]);
    const db = {};
    SINGLES.forEach((n, i) => { db[n] = singles[i].data() || {}; });
    COLLECTIONS.forEach((c, i) => { db[c] = lists[i].docs.map((d) => { const { _n, ...rec } = d.data(); return rec; }); });
    return { rev: h.data().rev, db };
  }, { readOnly: true });
}

/** Apply change lists to a new top-level object; the old one stays valid for anyone still using it. */
function apply(old, lists) {
  const db = { ...old };
  const copied = new Set();
  for (const changes of lists) for (const [coll, n, rec] of changes) {
    if (n === null) { db[coll] = rec; continue; }
    if (!copied.has(coll)) { db[coll] = db[coll].slice(); copied.add(coll); }
    db[coll][n] = rec;
  }
  return db;
}

/** What differs between two datasets: [collection, position, record] or [single, null, value]. */
function diff(a, b) {
  const out = [];
  for (const k of Object.keys(b)) if (!COLLECTIONS.includes(k) && !SINGLES.includes(k)) throw new Error(`Unknown collection "${k}" — add it to server/firestore.js`);
  for (const n of SINGLES) { const s = JSON.stringify(b[n]); if (s !== JSON.stringify(a[n])) out.push([n, null, JSON.parse(s)]); }
  for (const c of COLLECTIONS) {
    const x = a[c] || [], y = b[c] || [];
    if (y.length < x.length) throw new Error(`Records in ${c} cannot be deleted`);
    for (let i = 0; i < y.length; i++) {
      if (i < x.length && x[i].id !== y[i].id) throw new Error(`Records in ${c} cannot be reordered`);
      const s = JSON.stringify(y[i]);
      if (i >= x.length || s !== JSON.stringify(x[i])) out.push([c, i, JSON.parse(s)]);
    }
  }
  return out;
}

/** Save the draft. Returns the new revision, or null if someone else saved first. */
async function commit(base, draft) {
  const changes = diff(base.db, draft);
  if (!changes.length) return base.rev;
  const commitId = crypto.randomUUID();
  const rev = base.rev + 1;
  const log = JSON.stringify(changes);
  return fs().runTransaction(async (tx) => {
    const h = (await tx.get(head())).data();
    if (h.commitId === commitId) return rev; // an earlier try did go through, only its reply was lost
    if (h.rev !== base.rev) return null;
    for (const [coll, n, rec] of changes) {
      if (n === null) tx.set(singleRef(coll), rec);
      else if (n >= base.db[coll].length) tx.create(docRef(coll, rec.id), { ...rec, _n: n });
      else tx.set(docRef(coll, rec.id), { ...rec, _n: n });
    }
    // Too big for one document (a very large Tally export): other instances reload instead
    tx.create(commitRef(rev), { rev, at: Timestamp.now(), expireAt: Timestamp.fromMillis(Date.now() + KEEP_COMMITS_MS), changes: Buffer.byteLength(log) <= MAX_CHANGELOG ? log : null });
    tx.set(head(), { rev, commitId, at: Timestamp.now() });
    return rev;
  });
}

/** First start on an empty database. Safe if several instances start together. */
async function initialise() {
  const db = require('./blank').blank();
  await fs().runTransaction(async (tx) => {
    if ((await tx.get(head())).exists) return;
    for (const n of SINGLES) tx.set(singleRef(n), db[n]);
    for (const c of COLLECTIONS) db[c].forEach((rec, i) => tx.set(docRef(c, rec.id), { ...JSON.parse(JSON.stringify(rec)), _n: i }));
    tx.set(head(), { rev: 1, commitId: 'init', at: Timestamp.now() });
  });
  console.log('[db] New database set up.');
}

module.exports = { pull, commit, diff, apply, COLLECTIONS, SINGLES };
