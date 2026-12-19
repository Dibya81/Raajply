'use strict';
/**
 * Data store. The whole dataset is held in memory so reports stay simple and fast.
 *
 *   json       (default)               one JSON file — local demo, no set-up
 *   firestore  (ERP_STORE=firestore)   Cloud Firestore — the live system
 *
 * Every change goes through mutate(): the handler runs on a private copy, and the copy only becomes
 * the live data once it is saved. If a handler throws halfway, nothing it did is kept.
 */
const fs = require('fs');
const path = require('path');
const { HttpError } = require('./util');

let state = { db: null, file: null, rev: 0 };
let active = null; // the mutation running right now: { dirty }
const DATA_VERSION = 2;
const MAX_ATTEMPTS = 5;

const isCloud = () => process.env.ERP_STORE === 'firestore';
const cloud = () => require('./firestore');

function dataDir() { return process.env.ERP_DATA_DIR || path.join(__dirname, '..', 'data'); }

function load() {
  if (isCloud()) throw new Error('Firestore data must be loaded with sync()');
  const dir = dataDir();
  const file = path.join(dir, 'db.json');
  if (!fs.existsSync(file)) {
    require('./seed').seed(file);
    console.log('[db] No data found — generated fresh demo data.');
  }
  state.file = file;
  state.db = JSON.parse(fs.readFileSync(file, 'utf8'));
  backup(dir, file);
  // Data from an older version of the prototype (different company / product model): replace with fresh demo data.
  if (!state.db.meta || state.db.meta.version !== DATA_VERSION) {
    require('./seed').seed(file);
    state.db = JSON.parse(fs.readFileSync(file, 'utf8'));
    console.log('[db] Older demo data found — regenerated for this version (old copy kept in data/backups).');
  }
  return state.db;
}

/** Keep a copy of the data file each time the server starts (last 10 kept in data/backups). */
function backup(dir, file) {
  if (process.env.ERP_NO_BACKUP) return;
  try {
    const bdir = path.join(dir, 'backups');
    fs.mkdirSync(bdir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
    fs.copyFileSync(file, path.join(bdir, `db-${stamp}.json`));
    const old = fs.readdirSync(bdir).filter((f) => f.startsWith('db-')).sort();
    while (old.length > 10) fs.unlinkSync(path.join(bdir, old.shift()));
  } catch (e) { console.warn('[db] backup skipped:', e.message); }
}

function get() { return state.db || load(); }

/** Called by handlers when they have changed something. Inside mutate() the write happens afterwards. */
function save() {
  if (active) { active.dirty = true; return; }
  if (isCloud()) throw new Error('Changes to Firestore data must run inside mutate()');
  flush();
}
function flush() {
  if (!state.db) return;
  const tmp = state.file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state.db));
  fs.renameSync(tmp, state.file);
}

function reset() {
  if (isCloud()) throw new HttpError(403, 'Live data cannot be reset');
  require('./seed').seed(path.join(dataDir(), 'db.json'));
  return load();
}

/** Next document number in a sequence, e.g. nextNo('GE','GE') → GE-00241 */
function nextNo(key, prefix, pad = 5) {
  const db = get();
  db.counters[key] = (db.counters[key] || 0) + 1;
  return `${prefix}-${String(db.counters[key]).padStart(pad, '0')}`;
}

/** Bring memory up to date with Firestore. Costs one small read when nothing has changed. */
let running = null, waiting = null;
function sync() {
  if (!isCloud()) { get(); return Promise.resolve(); }
  // A check already under way may have started before the latest change, so callers share the next one.
  if (waiting) return waiting;
  const start = () => { waiting = null; running = pull().finally(() => { running = null; }); return running; };
  if (!running) return start();
  waiting = running.catch(() => {}).then(start);
  return waiting;
}
async function pull() {
  const next = await cloud().pull(state);
  if (!state.db || next.rev > state.rev) state = { ...state, db: next.db, rev: next.rev };
}

/** Run fn on a copy of the data. Synchronous, so nothing else can see the copy. */
function runOnDraft(fn) {
  const base = state.db;
  const draft = structuredClone(base);
  const ctx = { dirty: false };
  state.db = draft; active = ctx;
  try {
    const result = fn();
    if (result && typeof result.then === 'function') throw new Error('mutate() needs a synchronous function');
    // reset() swaps in a whole new dataset; it has already been written
    const replaced = state.db !== draft;
    return { result, draft: replaced ? state.db : draft, dirty: ctx.dirty, replaced };
  } finally { active = null; if (state.db === draft) state.db = base; }
}

let queue = Promise.resolve();
/** All changes run one at a time, in order. Returns what fn returns, once it is safely saved. */
function mutate(fn) {
  const run = queue.then(() => mutateNow(fn));
  queue = run.catch(() => {});
  return run;
}

async function mutateNow(fn) {
  if (!isCloud()) {
    get();
    const r = runOnDraft(fn);
    if (r.dirty && !r.replaced) {
      const before = state.db;
      state.db = r.draft;
      try { flush(); } catch (e) { state.db = before; throw e; }
    }
    return r.result;
  }
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    await sync();
    const base = state;
    const r = runOnDraft(fn);
    if (!r.dirty) return r.result;
    const rev = await cloud().commit(base, r.draft);
    if (rev) {
      if (state.rev < rev) state = { ...state, db: r.draft, rev };
      return r.result;
    }
    // Someone else saved first: load their change and check everything again on the new data.
    await new Promise((ok) => setTimeout(ok, 40 * (i + 1) + Math.random() * 60));
  }
  throw new HttpError(503, 'The system is busy. Nothing was saved — please try again.');
}

module.exports = { load, get, save, reset, nextNo, dataDir, sync, mutate, isCloud };
