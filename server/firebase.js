'use strict';
/** Firebase Admin: one app, Firestore, and staff accounts. Only loaded when ERP_STORE=firestore. */
const crypto = require('crypto');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const { HttpError } = require('./util');

let firestore = null;
function app() { return getApps()[0] || initializeApp(process.env.ERP_PROJECT ? { projectId: process.env.ERP_PROJECT } : undefined); }
function db() { return firestore || (firestore = getFirestore(app())); }
const auth = () => getAuth(app());

/** Who a sign-in token belongs to, or null if it is missing, expired or not ours. */
async function verify(token) {
  if (!token) return null;
  try { return await auth().verifyIdToken(token); } catch (e) {
    if (!/^auth\/(id-token|argument|invalid)/.test(e.code || '')) console.error('[auth]', e.code, e.message);
    return null;
  }
}

/**
 * Sign-in account for a new staff member. They choose their own password from an emailed link.
 * If the email was already registered but never confirmed, that password stops working. A confirmed account
 * keeps its password and sessions: it may be the Admin of the factory app, who uses the same sign-in.
 */
async function createAccount(email, name) {
  const password = crypto.randomBytes(24).toString('base64url');
  try { return { uid: (await auth().createUser({ email, displayName: name, password })).uid, created: true }; } catch (e) {
    if (e.code === 'auth/invalid-email') throw new HttpError(400, 'Please enter a valid email address');
    if (e.code !== 'auth/email-already-exists') throw e;
    const u = await auth().getUserByEmail(email);
    if (!u.emailVerified) { await auth().updateUser(u.uid, { password, disabled: false, displayName: name }); await auth().revokeRefreshTokens(u.uid); }
    else if (u.disabled) await auth().updateUser(u.uid, { disabled: false });
    return { uid: u.uid, created: false };
  }
}
/** Opens an account that an earlier version of this software had switched off. */
async function enable(uid) { await auth().updateUser(uid, { disabled: false }); }
const removeAccount = (uid) => auth().deleteUser(uid);

module.exports = { db, Timestamp, verify, createAccount, enable, removeAccount };
