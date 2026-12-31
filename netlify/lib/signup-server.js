// ── Employee self sign-up: shared server plumbing (Dec 2026) ─────────────
// firebase-admin start-up, the JSON reply helper, the owner check and the
// Firestore-backed throttle used by signup-request, signup-admin and
// signup-activate. Bundled into each function (not an endpoint).
// Nothing here logs, and no personal value is ever put in an error message.
'use strict';
const crypto = require('crypto');
const core = require('./signup-core.js');
const actas = require('./actas-core.js');

function getAdmin() {
  const admin = require('firebase-admin');   // not cached here: tests swap the module
  if (!admin.apps.length) {
    const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    admin.initializeApp({ credential: admin.credential.cert(sa) });
  }
  return admin;
}

const json = (statusCode, obj) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(obj)
});

function parseBody(event) {
  try {
    const b = JSON.parse((event && event.body) || '{}');
    return b && typeof b === 'object' && !Array.isArray(b) ? b : null;
  } catch (_) { return null; }
}

// The server-only secret that keys every code hash and throttle key. An
// explicit SIGNUP_CODE_PEPPER wins; otherwise it is derived from the service
// account (already a server-only secret), so no new environment variable is
// needed to ship. Rotating either invalidates open codes (HR regenerates).
function pepper() {
  const explicit = process.env.SIGNUP_CODE_PEPPER;
  if (explicit && explicit.length >= 16) return explicit;
  const sa = process.env.FIREBASE_SERVICE_ACCOUNT || '';
  return crypto.createHash('sha256').update('groovy-signup-pepper:' + sa).digest('hex');
}

// Owner only, decided from the caller's OWN verified ID token, exactly as
// admin-reset-password.js does. A token minted for "act as" (plan s.13) is
// refused: nothing here may be done while acting as someone. By role: an Owner in the live records (a removed Owner must not
// go on letting people in). HR Approver is not here: these lists hold the owners alone.
async function verifyOwner(admin, idToken) {
  if (!idToken || typeof idToken !== 'string') return null;
  let t;
  try { t = await admin.auth().verifyIdToken(idToken); } catch (_) { return null; }
  let email = String(t.email || '').toLowerCase();
  // A passkey / fingerprint sign-in is a custom-token session: its ID token
  // carries no email. Ask Firebase who the verified uid is.
  if (!email && t.uid) {
    try { email = String((await admin.auth().getUser(t.uid)).email || '').toLowerCase(); } catch (_) { return null; }
  }
  if (actas.isActing(t)) return null;
  if (core.OWNER_EMAILS.indexOf(email) < 0 && !(email = await require('./role-access.js').byRecords(admin, t, 'own'))) return null;
  return { email, uid: t.uid };
}

// ── Throttle: a counter per hashed key inside a fixed window ─────────────
const THROTTLE = 'signup_throttle';
async function throttleHit(db, key, limit, windowMs, now) {
  const ref = db.collection(THROTTLE).doc(key);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const d = snap.exists ? snap.data() : null;
    if (!d || now - d.start >= windowMs) { tx.set(ref, { count: 1, start: now }); return true; }
    if (d.count >= limit) return false;
    tx.update(ref, { count: d.count + 1 });
    return true;
  });
}
async function throttleOver(db, key, limit, windowMs, now) {
  const snap = await db.collection(THROTTLE).doc(key).get();
  if (!snap.exists) return false;
  const d = snap.data();
  return now - d.start < windowMs && d.count >= limit;
}
async function throttleBump(db, key, windowMs, now) {
  const ref = db.collection(THROTTLE).doc(key);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const d = snap.exists ? snap.data() : null;
    if (!d || now - d.start >= windowMs) tx.set(ref, { count: 1, start: now });
    else tx.update(ref, { count: d.count + 1 });
  });
}

// The sign-up on/off switch (Dec 2026). OFF unless the Netlify environment
// variable SIGNUP_ENABLED is exactly '1' or 'true' (any case). Read on every
// call, so a redeploy with the variable changed is all it takes. signup-admin
// ignores it on purpose (HR can still list, approve and reject while off).
function signupEnabled() {
  const v = String(process.env.SIGNUP_ENABLED == null ? '' : process.env.SIGNUP_ENABLED).trim().toLowerCase();
  return v === '1' || v === 'true';
}
const CLOSED_MSG = 'Sign-up is not open yet.';
const closed = () => json(503, { ok: false, error: CLOSED_MSG });

module.exports = { signupEnabled, closed, CLOSED_MSG, getAdmin, json, parseBody, pepper, verifyOwner, throttleHit, throttleOver, throttleBump, THROTTLE };
