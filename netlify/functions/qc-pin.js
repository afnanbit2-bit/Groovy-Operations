// ── QC PIN (Jan 2027): who did this check ────────────────────────────────
// POST {action, idToken, ...}. The QC station account stays signed in; a person proves who they are with a 4-6 digit PIN.
//
// A PIN belongs to an EMPLOYEE (the roster in netlify/lib/qc-pin-core.js, placeholder ids until go-live), not to a login. The shared department
// logins (qcteam, packing) stay signed in; a person proves who they are with their own 4-6 digit PIN.
//   verify {employeeId, pin} caller: a signed-in QC login (station, checker, QC manager, ops manager, owner). The person must work under that login
//                           (roster). Checks the hash, counts wrong tries, locks at 5, logs the attempt (never the PIN). On success: {ok:true, stamp}
//                           where the stamp is a 5-minute HMAC-signed {employeeId, name, role, station, iat, exp} a writer stores as the person who did it.
//   set    {employeeId, pin} manager only (QC manager, ops manager, owner). Sets the PIN and clears the lock. The QC manager's OWN PIN: ops manager or owner only.
//   reset  {employeeId}     manager only (same rule). Clears the lock and the count and blanks the PIN (no PIN until `set`).
//   people                  manager only. [{employeeId, displayName, role, station}] for the roster people and NOTHING else: the QC manager cannot read the
//                           private `employees` collection (and it stays closed), so the PINs screen picks by name from this list. Names come from the roster block.
//   status                  manager only. [{employeeId, name, role, hasPin, locked}] - never a hash, salt or count.
//
// Rules and format: netlify/lib/qc-pin-core.js, which mirrors js/qc-flow.js (roles, PBKDF2, 5-try lock); tests/qc-pin-fn.test.js
// fails on drift. WHO: decided from the caller's OWN verified ID token (uid resolved through the Admin SDK when a passkey session
// carries no email), mapped to the QC role map; acting (act-as) tokens are refused.
// STORAGE: Firestore `qc_pins` (doc per person) and `qc_pin_log`, read and written ONLY here through the Admin SDK. firestore.rules has
// no match for either, so no client can touch them (default deny).
// ENV: FIREBASE_SERVICE_ACCOUNT (existing). The stamp key is DERIVED: HMAC-SHA256(srv.pepper(), 'qc-pin-stamp-v1'), so no new variable.
//      QC_PIN_STAMP_SECRET (optional, >= 32 chars) overrides it; a shorter value is ignored.
// ROTATION: rotating the service account (or SIGNUP_CODE_PEPPER) changes the pepper and so invalidates open 5-minute stamps ONLY.
//      PIN hashes use a per-person random salt and no shared key (core.newRecord), so no PIN is ever wiped by a rotation.
'use strict';
const crypto = require('crypto');
const core = require('../lib/qc-pin-core.js');
const actas = require('../lib/actas-core.js');
const srv = require('../lib/signup-server.js');

const PINS = 'qc_pins';
const LOG = 'qc_pin_log';
const ERR = (status, error, code) => srv.json(status, Object.assign({ ok: false, error }, code ? { code } : {}));

function hdr(event, name) {
  const h = (event && event.headers) || {};
  const want = name.toLowerCase();
  for (const k of Object.keys(h)) if (k.toLowerCase() === want) return String(h[k]);
  return '';
}
function clientIp(event) {
  return (hdr(event, 'x-nf-client-connection-ip') || hdr(event, 'x-forwarded-for').split(',')[0].trim() || 'unknown').slice(0, 64);
}

// The caller, from their own ID token -> {user, role} or {fail}.
async function who(admin, idToken) {
  if (!idToken || typeof idToken !== 'string') return { fail: ERR(401, 'Sign in again and retry.') };
  let t;
  try { t = await admin.auth().verifyIdToken(idToken, true); } catch (_) { return { fail: ERR(401, 'Sign in again and retry.') }; }
  if (actas.isActing(t)) return { fail: ERR(403, actas.BLOCKED_MSG) };
  let email = String(t.email || '').toLowerCase();
  if (!email && t.uid) {
    try { const u = await admin.auth().getUser(t.uid); if (u && u.disabled) return { fail: ERR(403, 'Not allowed.') }; email = String((u && u.email) || '').toLowerCase(); }
    catch (_) { return { fail: ERR(403, 'Not allowed.') }; }
  }
  const user = core.userKey(email);
  if (!user || !core.canRecord(user)) return { fail: ERR(403, 'Not allowed.') };
  return { user, role: core.roleOf(user) };
}

const logId = () => crypto.randomBytes(12).toString('hex');
const personOf = body => (core.employeeOk(body.employeeId) ? body.employeeId : '');

async function doVerify(admin, db, c, body, event, nowMs) {
  const person = personOf(body);
  if (!person) return ERR(400, 'Choose who is checking.');
  if (!core.mayActUnder(person, c.user)) return ERR(403, 'This person does not work under this login.');
  const secret = core.stampKey(srv.pepper(), process.env.QC_PIN_STAMP_SECRET);
  if (!core.secretOk(secret)) return ERR(500, 'The PIN check is not set up yet.');
  const key = crypto.createHmac('sha256', srv.pepper()).update('qcpin|' + c.user).digest('hex');
  if (!(await srv.throttleHit(db, key, 60, 60 * 1000, nowMs))) return ERR(429, 'Too many tries. Wait a minute.');
  const ref = db.collection(PINS).doc(person);
  const out = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const res = await core.checkPin(snap.exists ? snap.data() : null, body.pin, nowMs);
    if (res.result !== 'no_pin') tx.set(ref, res.record);   // an already-locked record is written back unchanged
    // Every attempt is logged, without the PIN: who was checked, from which station, when, the result, the running count.
    tx.set(db.collection(LOG).doc(logId()), { employeeId: person, at: nowMs, result: res.result, fails: res.log.fails, by: c.user, ip: clientIp(event) });
    return res;
  });
  if (out.ok) {
    const stamp = core.signStamp({ employeeId: person, name: core.person(person).name, role: core.person(person).role, station: c.user, iat: nowMs, exp: nowMs + core.STAMP_TTL_MS }, secret);
    return srv.json(200, { ok: true, stamp, expiresAt: nowMs + core.STAMP_TTL_MS });
  }
  if (out.result === 'locked') {
    const until = typeof out.record.lockUntil === 'number' ? out.record.lockUntil : null;   // a timed lock (too many wrong tries in a few minutes) or null = a manager must reset it
    return srv.json(423, Object.assign({ ok: false, code: 'locked', error: until ? 'Too many wrong tries. Wait 15 minutes, or ask the QC manager.' : 'This PIN is locked. Ask the QC manager.' }, until ? { until, lockedUntil: until } : {}));   // lockedUntil = until (ms epoch), the name the screens read
  }
  if (out.result === 'no_pin') return ERR(409, 'No PIN is set yet. Ask the QC manager.', 'no_pin');
  return srv.json(401, { ok: false, error: 'Wrong PIN.', code: 'wrong', triesLeft: core.triesLeft(out.record, nowMs) });   // tries left before the lock: a number only, nothing of the record
}

async function doSetOrReset(admin, db, c, body, event, nowMs, isReset) {
  if (!core.isManager(c.user)) return ERR(403, 'Only a manager sets or resets a PIN.');
  const person = personOf(body);
  if (!person) return ERR(400, 'Choose a person.');
  if (!core.canManagePinOf(c.user, person)) return ERR(403, 'Only the Operations Manager or an owner does that for this person.');
  if (!isReset && !core.formatOk(body.pin)) return ERR(400, 'A PIN is 4 to 6 digits.');
  if (!isReset && core.obviousPin(body.pin)) return ERR(400, core.OBVIOUS_PIN_MESSAGE);   // finding 8: 0000, 1234, 4321, 1111 ...
  const ref = db.collection(PINS).doc(person);
  const fresh = isReset ? null : await core.newRecord(person, body.pin);
  const found = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (isReset && !snap.exists) return false;
    tx.set(ref, Object.assign(isReset ? core.resetRecord(snap.data()) : fresh, { updatedAt: nowMs, updatedBy: c.user }));
    tx.set(db.collection(LOG).doc(logId()), { employeeId: person, at: nowMs, result: isReset ? 'reset' : 'set', fails: 0, by: c.user, ip: clientIp(event) });
    return true;
  });
  if (!found) return ERR(404, 'That person has no PIN to reset.');
  return srv.json(200, { ok: true });
}

async function doStatus(admin, db, c, nowMs) {
  if (!core.isManager(c.user)) return ERR(403, 'Only a manager sees this.');
  const ids = Object.keys(core.ROSTER);
  const snaps = await Promise.all(ids.map(p => db.collection(PINS).doc(p).get()));
  const rows = ids.map((p, i) => {
    const d = snaps[i].exists ? snaps[i].data() || {} : {};
    return { employeeId: p, name: core.ROSTER[p].name, role: core.ROSTER[p].role, hasPin: typeof d.hash === 'string' && d.hash !== '', locked: d.lockedAt !== null && d.lockedAt !== undefined && !(typeof d.lockUntil === 'number' && nowMs >= d.lockUntil) };
  });
  return srv.json(200, { ok: true, people: rows });
}

async function doPeople(c) {
  if (!core.isManager(c.user)) return ERR(403, 'Only a manager sees this.');
  return srv.json(200, { ok: true, people: core.peopleRows() });
}

const handler = async function (event) {
  if (event.httpMethod !== 'POST') return ERR(405, 'POST only');
  const body = srv.parseBody(event);
  if (!body) return ERR(400, 'Invalid request.');
  const nowMs = Date.now();
  try {
    const admin = srv.getAdmin();
    const db = admin.firestore();
    const c = await who(admin, body.idToken);
    if (c.fail) return c.fail;
    switch (body.action) {
      case 'verify': return await doVerify(admin, db, c, body, event, nowMs);
      case 'set': return await doSetOrReset(admin, db, c, body, event, nowMs, false);
      case 'reset': return await doSetOrReset(admin, db, c, body, event, nowMs, true);
      case 'status': return await doStatus(admin, db, c, nowMs);
      case 'people': return await doPeople(c);
      default: return ERR(400, 'Unknown action.');
    }
  } catch (e) {
    console.error('qc-pin failed', e && e.code ? e.code : 'error');   // never the message: it could carry a value
    return ERR(500, 'Something went wrong. Try again.');
  }
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
