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
//   - the code is bound to its own request: a typed username that is not the request's, a request with no valid
//     approved username or employee, an employee who already has a login (or a second request being activated),
//     or a username another employee record holds, are all the same generic failure
//   - on success the employee record's `username` is set only when empty or equal, never overwritten
//   - roles given at the approval wait for this moment: they get the new uid, then go into the claims in the ONE claims
//     write. If that cannot be done the account is made without them and role-expiry adds them within 15 minutes
//   - nothing here logs a code, a password or a personal value
'use strict';
const core = require('../lib/signup-core.js');
const srv = require('../lib/signup-server.js');
const { hrmFirestore } = require('../lib/hrm-firestore.js');
const rolesCore = require('../lib/roles-server-core.js');
const rolesStore = require('../lib/roles-server.js');
const { checkNewPassword } = require('../lib/password-policy.js');

const HOUR = 60 * 60 * 1000;
const IP_FAILS = 10;
const MAX_ATTEMPTS = 5;
const COLL = 'signup_requests';

const GENERIC = 'That code did not work. Check it and try again, or ask HR for a new one.';
const bad = () => srv.json(400, { ok: false, error: GENERIC });

const handler = async function (event) {
  if (event.httpMethod !== 'POST') return srv.json(405, { ok: false, error: 'POST only' });
  if (!srv.signupEnabled()) return srv.closed();   // the switch: off unless SIGNUP_ENABLED=1
  const body = srv.parseBody(event);
  if (!body) return bad();

  const code = core.normaliseCode(body.code);
  const password = typeof body.password === 'string' ? body.password : '';
  const typedUser = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';

  try {
    const admin = srv.getAdmin();
    const db = admin.firestore();
    const hdb = hrmFirestore(admin);   // employees live here when HRM_DB=1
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
    // The code belongs to THIS request and to the username HR set at approval (17 Dec 2026): a typed name that is
    // not the request's own, or a request without a valid approved username or employee, is the generic failure.
    if (typedUser && typedUser !== req.username) return await failed(null);
    if (!req.employeeId || typeof req.username !== 'string' || core.usernameError(req.username)) return await failed(null);

    // ONE account per employee: refuse when the employee already has a login, or another request for them is being
    // activated or is activated. Same generic reply as a wrong code (a public caller learns nothing).
    const hasAcct = await db.collection('user_accounts').where('employeeId', '==', req.employeeId).get();
    // Only a user_accounts doc or a legacy USER_DEFS username counts as a login; a pre-filled username alone does not.
    const empForLogin = await hdb.collection('employees').doc(req.employeeId).get();
    if (hasAcct.size > 0 || core.employeeHasLogin(req.employeeId, empForLogin.exists ? empForLogin.data() : null, null)) return await failed(null);
    for (const st of ['activating', 'activated']) {
      const o = await db.collection(COLL).where('employeeId', '==', req.employeeId).where('status', '==', st).get();
      if (o.docs.some(d => d.id !== reqRef.id)) return await failed(null);
    }
    // The username becomes the employee record's own link (empIsMine in the rules), so no OTHER employee may hold it.
    const allEmps = await hdb.collection('employees').get();
    if (allEmps.docs.some(d => d.id !== req.employeeId && String(d.data().username || '').trim().toLowerCase() === req.username)) return await failed(null);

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
    let uid = null, attached = false;
    try {
      const user = await admin.auth().createUser({ email, password, displayName: req.employeeName || req.name, disabled: false });
      uid = user.uid;
      let codes = [];
      if (rolesCore.rolesEnabled()) {
        attached = true;      // before the try: a write that landed though its answer was lost must be undone too
        try { codes = await rolesStore.attachPending(db, req.employeeId, uid, reqRef.id); }
        catch (e) { console.error('signup-activate roles wait', e && e.code ? e.code : 'error'); }
      }
      await admin.auth().setCustomUserClaims(uid, rolesCore.mergeRoleClaims(core.buildClaims(req.role, req.employeeId, req.k40Id), codes));
      await db.collection('user_accounts').doc(uid).set({
        username: req.username, role: req.role, employeeId: req.employeeId, k40Id: req.k40Id,
        createdAt: now, createdFrom: 'signup:' + reqRef.id,
        fingerprintAllowed: false, payBlockedUntil: null, status: 'active'
      });
      // Race guard: two requests for one employee must not both end with an account. Seeing a second user_accounts
      // doc for this employee, this one undoes itself (the catch below) and the person asks HR again.
      const twin = await db.collection('user_accounts').where('employeeId', '==', req.employeeId).get();
      if (twin.docs.some(d => d.id !== uid)) throw Object.assign(new Error('twin'), { code: 'duplicate-employee' });
      // Link the employee record to the new username: only when its username is empty, or already the same.
      // A different non-empty username is never overwritten (the request keeps usernameLink: 'conflict' for HR).
      let link = 'failed';
      try {
        const es = await hdb.collection('employees').doc(req.employeeId).get();
        if (es.exists) {
          link = core.usernameLink(es.data(), req.username);
          if (link === 'set') await hdb.collection('employees').doc(req.employeeId).update({ username: req.username });
        }
      } catch (_) { link = 'failed'; }
      await reqRef.update({
        status: 'activated', used: true, usedAt: now, uid, usernameLink: link,
        codeLookup: null, codeSalt: null, codeVerify: null
      });
    } catch (e) {
      // Undo what was made, then give the code back (it was never really used).
      if (uid) { try { await db.collection('user_accounts').doc(uid).delete(); } catch (_) {} }
      if (attached) { try { await rolesStore.detachLogin(db, uid); } catch (_) {} }      // the next try takes them over if this fails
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

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
