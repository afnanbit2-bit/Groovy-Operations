// ── signup-admin: the owners' side of employee sign-up (Dec 2026) ────────
// POST {idToken, action, ...}. Owner only: the caller's OWN ID token is
// verified here (afnan@ / ammar@groovy.op, exactly as admin-reset-password
// does); nothing the page says about who it is counts.
//
//   list        pending and recent requests, with HR's match flags
//   approve     {requestId, employeeId, username, role}: maps the request to
//               an employee, reserves the username, issues the activation
//               code. Creates NO Auth user yet (signup-activate does).
//   add         {name, machineId, cnicLast6, mobile}: the owner enters a request by hand (same checks and match as the public
//               form; no per-IP throttle). Replies {request} in the list shape.
//   username-available  {username, id?}: {available, reason?}. The same rules approve applies (format, reserved, Auth,
//               other employees' username, reserved names); `id` = the request being approved, whose own reservation is ignored.
//   reject      {requestId, reason}
//   regenerate  {requestId}: a new code for an approved request (expired,
//               locked, or lost); the old code dies.
//
// The code is valid for 48 hours (core.CODE_TTL_MS). Approve and regenerate also return `sendTo`: the number HR
// already holds on the EMPLOYEE RECORD, masked to its last 4 digits, as a hint of where to hand the code over.
// The mobile typed into the public form is never returned and never used as a destination.
//
// The plaintext code is returned ONCE, in the approve/regenerate reply, for
// the owner to hand over in person or by WhatsApp. Only keyed hashes are
// stored (signup-core lookupHash / verifyHash), and nothing is logged.
// Plan: hrm/auth-plan.md 3.2, 19 and 20.
'use strict';
const core = require('../lib/signup-core.js');
const srv = require('../lib/signup-server.js');

const COLL = 'signup_requests';
const NAMES = 'signup_usernames';      // reservation: one doc per username, lowercase

const NOPE = { ok: false, error: 'Not allowed.' };
const fail = (code, msg) => srv.json(code, { ok: false, error: msg });

function view(id, d) {
  return {
    id, name: d.name, machineId: d.machineId, cnicLast6: d.cnicLast6,   // the typed mobile is NOT returned (17 Dec 2026): it is never a send-to number
    status: d.status, createdAt: d.createdAt, flags: d.flags || {},
    employeeId: d.employeeId || null, employeeName: d.employeeName || null,
    username: d.username || null, role: d.role || null,
    decidedBy: d.decidedBy || null, decidedAt: d.decidedAt || null, rejectReason: d.rejectReason || null,
    expiresAt: d.expiresAt || null, used: !!d.used, usedAt: d.usedAt || null,
    locked: (d.attempts || 0) >= 5, expired: !!d.expiresAt && d.expiresAt < Date.now()
  };
}

// A fresh code whose lookup hash no other open code shares (a 1 in 3.9M clash
// is possible, so it is checked rather than assumed away).
async function issueCode(db, pep, now) {
  for (let i = 0; i < 6; i++) {
    const code = core.generateCode();
    const lookup = core.lookupHash(code, pep);
    const clash = await db.collection(COLL).where('codeLookup', '==', lookup).get();
    if (clash.docs.some(d => d.data().status === 'approved' && !d.data().used)) continue;
    const salt = core.newSalt();
    return {
      code,
      fields: {
        codeLookup: lookup, codeSalt: salt, codeVerify: core.verifyHash(code, salt, pep),
        expiresAt: now + core.CODE_TTL_MS, attempts: 0, used: false
      }
    };
  }
  throw new Error('no free code');
}

// The portal sends the ID token as `Authorization: Bearer`; older callers put
// it in the body as idToken. Accept both.
function bearerOrBody(event, body) {
  const h = (event && event.headers) || {};
  const a = String(h.authorization || h.Authorization || '');
  const m = /^Bearer\s+(\S+)$/i.exec(a);
  return m ? m[1] : body.idToken;
}

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') return fail(405, 'POST only');
  const body = srv.parseBody(event);
  if (!body) return fail(400, 'Invalid request.');

  try {
    const admin = srv.getAdmin();
    const owner = await srv.verifyOwner(admin, bearerOrBody(event, body));
    if (!owner) return srv.json(403, NOPE);
    const db = admin.firestore();
    const now = Date.now();
    const pep = srv.pepper();

    switch (body.action) {
      case 'list': return await doList(db);
      case 'approve': return await doApprove(admin, db, body, owner, now, pep);
      case 'add': return await doAdd(db, body, owner, now, pep);
      case 'username-available': return await doUsernameAvailable(admin, db, body);
      case 'reject': return await doReject(db, body, owner, now);
      case 'regenerate': return await doRegenerate(db, body, owner, now, pep);
      default: return fail(400, 'Unknown action.');
    }
  } catch (e) {
    console.error('signup-admin failed', e && e.code ? e.code : 'error');
    return fail(500, 'Something went wrong. Try again.');
  }
};

// One stored request as the list shows it: view() plus the matched employees (masked send-to) and the approved employee's hint.
async function enrich(db, id, data, names) {
  const v = view(id, data);
  v.matchedEmployees = [];
  for (const eid of (v.flags.matchedEmployeeIds || []).slice(0, 5)) {
    if (!(eid in names)) {
      const e = await db.collection('employees').doc(eid).get();
      names[eid] = e.exists ? { id: eid, name: e.data().name || '', k40UserId: e.data().k40UserId == null ? '' : String(e.data().k40UserId), sendTo: core.sendToHint(e.data()) } : null;
    }
    if (names[eid]) v.matchedEmployees.push(names[eid]);
  }
  // the number on file for the APPROVED employee (masked), the only 'send to' hint; never the typed mobile
  v.sendTo = '';
  if (v.employeeId) {
    const e = await db.collection('employees').doc(v.employeeId).get();
    v.sendTo = e.exists ? core.sendToHint(e.data()) : '';
  }
  return v;
}

async function doList(db) {
  const snap = await db.collection(COLL).orderBy('createdAt', 'desc').limit(100).get();
  const names = {};
  const out = [];
  for (const d of snap.docs) out.push(await enrich(db, d.id, d.data(), names));
  return srv.json(200, { ok: true, signupEnabled: srv.signupEnabled(), requests: out, roles: Object.keys(core.ROLE_TEMPLATES), defaultRole: core.DEFAULT_ROLE });
}

const PENDING_LIMIT = 3;       // open requests per machine id + CNIC, as signup-request

async function doAdd(db, body, owner, now, pep) {
  const name = core.cleanName(body.name);
  const machineId = core.cleanMachineId(body.machineId);
  const cnicLast6 = core.cleanCnicLast6(body.cnicLast6);
  const mobile = core.normalisePhone(body.mobile);
  if (!name) return fail(400, 'Enter the full name (2 to 80 characters).');
  if (!machineId) return fail(400, 'Machine ID is 1 to 6 digits.');
  if (!cnicLast6) return fail(400, 'CNIC last 6 is 6 digits.');
  if (!mobile) return fail(400, 'Enter a Pakistani mobile number, for example 0300 1234567.');
  const clean = { name, machineId, cnicLast6, mobile };
  const personKey = srv.personKeyFor(clean, pep);
  const open = await db.collection(COLL).where('personKey', '==', personKey).where('status', '==', 'pending').get();
  if (open.size >= PENDING_LIMIT) return fail(409, 'That person already has open requests. Decide those first.');
  const flags = await srv.matchFor(db, clean);
  const doc = { name, machineId, cnicLast6, mobile, status: 'pending', createdAt: now, personKey, ipKey: null, flags, addedBy: owner.email };
  const ref = await db.collection(COLL).add(doc);
  return srv.json(200, { ok: true, request: await enrich(db, ref.id, doc, {}) });
}

// Why a username cannot be given, or '' when it is free: Auth (unique ignoring case, the address is username@groovy.op) and
// any OTHER employee's `username` field. `employeeId` is the employee being approved, whose own field is allowed.
async function usernameTaken(admin, db, username, employeeId) {
  try {
    await admin.auth().getUserByEmail(username + '@groovy.op');
    return true;
  } catch (e) {
    if (!e || e.code !== 'auth/user-not-found') throw e;
  }
  const allEmps = await db.collection('employees').get();
  return allEmps.docs.some(d => d.id !== employeeId && String(d.data().username || '').trim().toLowerCase() === username);
}

async function doUsernameAvailable(admin, db, body) {
  const username = typeof body.username === 'string' ? body.username : '';
  const forId = typeof body.id === 'string' ? body.id : '';
  const uErr = core.usernameError(username);
  if (uErr) return srv.json(200, { ok: true, available: false, reason: uErr });
  if (await usernameTaken(admin, db, username, '')) return srv.json(200, { ok: true, available: false, reason: 'That username is taken.' });
  const res = await db.collection(NAMES).doc(username).get();   // reserved by another approved request (its own does not count)
  if (res.exists && !(forId && res.data().requestId === forId)) return srv.json(200, { ok: true, available: false, reason: 'That username is taken.' });
  return srv.json(200, { ok: true, available: true });
}

async function doApprove(admin, db, body, owner, now, pep) {
  const requestId = typeof body.requestId === 'string' ? body.requestId : '';
  const employeeId = typeof body.employeeId === 'string' ? body.employeeId : '';
  const username = typeof body.username === 'string' ? body.username : '';
  const role = body.role == null || body.role === '' ? core.DEFAULT_ROLE : String(body.role);
  if (!requestId || !employeeId) return fail(400, 'Choose a request and an employee.');
  const uErr = core.usernameError(username);
  if (uErr) return fail(400, uErr);
  if (!Object.prototype.hasOwnProperty.call(core.ROLE_TEMPLATES, role)) return fail(400, 'That role cannot be given here.');

  const reqRef = db.collection(COLL).doc(requestId);
  const reqSnap = await reqRef.get();
  if (!reqSnap.exists) return fail(404, 'Request not found.');
  if (reqSnap.data().status !== 'pending') return fail(409, 'That request was already decided.');

  const empSnap = await db.collection('employees').doc(employeeId).get();
  if (!empSnap.exists || !core.isActiveEmployee(empSnap.data())) return fail(409, 'That employee is not active.');
  const emp = empSnap.data();
  const k40 = emp.k40UserId == null ? '' : String(emp.k40UserId).trim();
  if (!k40) return fail(409, 'That employee has no machine ID.');

  // ONE login per employee (17 Dec 2026): refused when the employee already has a user_accounts doc, or another request
  // for them is approved (code open), being activated, or already activated.
  const hasAcct = await db.collection('user_accounts').where('employeeId', '==', employeeId).get();
  if (hasAcct.size > 0) return fail(409, 'That employee already has a login.');
  for (const st of ['approved', 'activating', 'activated']) {
    const others = await db.collection(COLL).where('employeeId', '==', employeeId).where('status', '==', st).get();
    if (others.docs.some(d => d.id !== requestId && (st !== 'approved' || !d.data().used))) {
      return fail(409, st === 'approved'
        ? 'That employee already has an open code on another request. Regenerate that one, or reject it first.'
        : 'That employee already has a login (or one being created).');
    }
  }
  const linkState = core.usernameLink(emp, username);

  // Username: unique ignoring case against Auth, the people already in
  // USER_DEFS (reserved list, checked in usernameError), other employees'
  // username field, and every other reserved name.
  if (await usernameTaken(admin, db, username, employeeId)) return fail(409, 'That username is taken.');

  const issued = await issueCode(db, pep, now);
  const nameRef = db.collection(NAMES).doc(username);
  const outcome = await db.runTransaction(async tx => {
    const r = await tx.get(reqRef);
    if (!r.exists || r.data().status !== 'pending') return 'decided';
    const n = await tx.get(nameRef);
    if (n.exists) return 'taken';
    tx.set(nameRef, { requestId, employeeId, createdAt: now });
    tx.update(reqRef, Object.assign({
      status: 'approved', employeeId, employeeName: emp.name || '', k40Id: k40,
      username, role, decidedBy: owner.email, decidedAt: now
    }, issued.fields));
    return 'ok';
  });
  if (outcome === 'decided') return fail(409, 'That request was already decided.');
  if (outcome === 'taken') return fail(409, 'That username is taken.');
  return srv.json(200, Object.assign({
    ok: true, code: issued.code, username, expiresAt: issued.fields.expiresAt, requestId, sendTo: core.sendToHint(emp)
  }, linkState === 'conflict' ? { usernameConflict: true, warning: 'This employee record already has a different username (' + String(emp.username).trim() + '). It will NOT be changed; the new login is linked by the employee id instead. Fix the record by hand if it is wrong.' } : {}));
}

async function doReject(db, body, owner, now) {
  const requestId = typeof body.requestId === 'string' ? body.requestId : '';
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 200) : '';
  if (!requestId) return fail(400, 'Choose a request.');
  const reqRef = db.collection(COLL).doc(requestId);
  const out = await db.runTransaction(async tx => {
    const r = await tx.get(reqRef);
    if (!r.exists) return 'missing';
    const d = r.data();
    if (d.status !== 'pending' && !(d.status === 'approved' && !d.used)) return 'decided';
    if (d.status === 'approved' && d.username) tx.delete(db.collection(NAMES).doc(d.username));   // frees the username
    tx.update(reqRef, {
      status: 'rejected', rejectReason: reason, decidedBy: owner.email, decidedAt: now,
      codeLookup: null, codeSalt: null, codeVerify: null, expiresAt: null
    });
    return 'ok';
  });
  if (out === 'missing') return fail(404, 'Request not found.');
  if (out === 'decided') return fail(409, 'That request was already decided.');
  return srv.json(200, { ok: true });
}

async function doRegenerate(db, body, owner, now, pep) {
  const requestId = typeof body.requestId === 'string' ? body.requestId : '';
  if (!requestId) return fail(400, 'Choose a request.');
  const reqRef = db.collection(COLL).doc(requestId);
  const snap = await reqRef.get();
  if (!snap.exists) return fail(404, 'Request not found.');
  const d = snap.data();
  if (d.status !== 'approved' || d.used) return fail(409, 'Only an approved request that is not yet activated can get a new code.');
  const issued = await issueCode(db, pep, now);
  await reqRef.update(Object.assign({ regeneratedBy: owner.email, regeneratedAt: now }, issued.fields));
  let sendTo = '';
  if (d.employeeId) { const e = await db.collection('employees').doc(d.employeeId).get(); sendTo = e.exists ? core.sendToHint(e.data()) : ''; }
  return srv.json(200, { ok: true, code: issued.code, username: d.username, expiresAt: issued.fields.expiresAt, requestId, sendTo });
}
