// ── signup-activate: a new employee turns their code into an account ─────
// PUBLIC POST {username?, code, password}. The code is the one an owner
// issued through signup-admin (HR-dddd-cc). On success this creates the
// Firebase Auth user `<username>@groovy.op`, sets the custom claims, writes
// `user_accounts/{uid}` and burns the code. It never signs anyone in.
// Plan: hrm/auth-plan.md 3.2, 19 and 20.
//
// Rules held here, not on the page:
//   - ONE generic failure message for a wrong, unknown, expired, used or
//     locked code, and for a throttled caller. Nothing says which.
//   - the code is normalised (uppercase, no spaces or dashes, leading HR
//     dropped, rebuilt as HR-dddd-cc) BEFORE it is hashed
//   - at most 5 wrong attempts per request (counted when a username names
//     the request); the 5th locks it until an owner regenerates
//   - at most 10 failures per IP per hour
//   - single use: the code is burned in a transaction before the account is
//     made, and put back if the account cannot be made
//   - the password goes through the shared policy (netlify/lib/password-policy.js)
//   - nothing here logs a code, a password or a personal value
'use strict';
const core = require('../lib/signup-core.js');
const srv = require('../lib/signup-server.js');
const { checkNewPassword } = require('../lib/password-policy.js');

const HOUR = 60 * 60 * 1000;
const IP_FAILS = 10;
const MAX_ATTEMPTS = 5;
const COLL = 'signup_requests';

const GENERIC = 'That code did not work. Check it and try again, or ask HR for a new one.';
const bad = () => srv.json(400, { ok: false, error: GENERIC });

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') return srv.json(405, { ok: false, error: 'POST only' });
  const body = srv.parseBody(event);
  if (!body) return bad();

  const code = core.normaliseCode(body.code);
  const password = typeof body.password === 'string' ? body.password : '';
  const typedUser = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';

  try {
    const admin = srv.getAdmin();
    const db = admin.firestore();
    const now = Date.now();
    const pep = srv.pepper();
    const ipKey = 'act-ip-' + core.keyHash('ip', core.clientIp(event), pep);

    if (await srv.throttleOver(db, ipKey, IP_FAILS, HOUR, now)) return bad();
    const failed = async (reqRef) => {
      await srv.throttleBump(db, ipKey, HOUR, now);
      if (reqRef) await bumpAttempts(db, reqRef);
      return bad();
    };

    // Find the request: by the typed username when there is one (so a wrong
    // code can be counted against it), else by the code's lookup hash.
    let reqRef = null, req = null, byName = false;
    if (typedUser) {
      const s = await db.collection(COLL).where('username', '==', typedUser).where('status', '==', 'approved').get();
      const d = s.docs.find(x => !x.data().used) || null;
      if (d) { reqRef = db.collection(COLL).doc(d.id); req = d.data(); byName = true; }
    } else if (code) {
      const s = await db.collection(COLL).where('codeLookup', '==', core.lookupHash(code, pep)).get();
      const d = s.docs.find(x => x.data().status === 'approved' && !x.data().used) || null;
      if (d) { reqRef = db.collection(COLL).doc(d.id); req = d.data(); }
    }

    if (!code || !req) return await failed(byName ? reqRef : null);
    if ((req.attempts || 0) >= MAX_ATTEMPTS) return await failed(null);        // locked: HR must regenerate
    if (!req.expiresAt || req.expiresAt < now) return await failed(null);        // expired
    const ok = core.safeEqualHex(core.verifyHash(code, req.codeSalt, pep), req.codeVerify);
    if (!ok) return await failed(byName ? reqRef : null);

    // The code is right. A weak password is not a code failure: say why.
    const weak = checkNewPassword(password, { username: req.username, name: req.employeeName });
    if (weak) return srv.json(400, { ok: false, error: weak, reason: 'password' });

    // Burn the code first (single use even under a race), put it back if
    // the account cannot be made.
    const burned = await db.runTransaction(async tx => {
      const r = await tx.get(reqRef);
      const d = r.exists ? r.data() : null;
      if (!d || d.status !== 'approved' || d.used || (d.attempts || 0) >= MAX_ATTEMPTS) return false;
      tx.update(reqRef, { used: true, status: 'activating' });
      return true;
    });
    if (!burned) return await failed(null);

    const email = req.username + '@groovy.op';
    let uid = null;
    try {
      const user = await admin.auth().createUser({ email, password, displayName: req.employeeName || req.name, disabled: false });
      uid = user.uid;
      await admin.auth().setCustomUserClaims(uid, core.buildClaims(req.role, req.employeeId, req.k40Id));
      await db.collection('user_accounts').doc(uid).set({
        username: req.username, role: req.role, employeeId: req.employeeId, k40Id: req.k40Id,
        createdAt: now, createdFrom: 'signup:' + reqRef.id,
        fingerprintAllowed: false, payBlockedUntil: null, status: 'active'
      });
      await reqRef.update({
        status: 'activated', used: true, usedAt: now, uid,
        codeLookup: null, codeSalt: null, codeVerify: null
      });
    } catch (e) {
      // Undo what was made, then give the code back (it was never really used).
      if (uid) { try { await admin.auth().deleteUser(uid); } catch (_) {} }
      try { await reqRef.update({ used: false, status: 'approved' }); } catch (_) {}
      console.error('signup-activate failed', e && e.code ? e.code : 'error');
      return srv.json(500, { ok: false, error: 'Could not create the account. Please try again, or ask HR.' });
    }
    return srv.json(200, { ok: true, username: req.username });
  } catch (e) {
    console.error('signup-activate failed', e && e.code ? e.code : 'error');
    return srv.json(500, { ok: false, error: 'Could not create the account. Please try again, or ask HR.' });
  }
};

// One more wrong code against a request. The count lives on the server,
// beside the hashed code; the 5th wrong attempt locks it.
async function bumpAttempts(db, reqRef) {
  await db.runTransaction(async tx => {
    const r = await tx.get(reqRef);
    if (!r.exists) return;
    const d = r.data();
    if (d.status !== 'approved' || d.used) return;
    tx.update(reqRef, { attempts: (d.attempts || 0) + 1 });
  });
}
