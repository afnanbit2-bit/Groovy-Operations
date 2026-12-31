// ── signup-admin: the owners' side of employee sign-up (Dec 2026) ────────
// POST {idToken, action, ...}. Owner only: the caller's OWN ID token is
// verified here (afnan@ / ammar@groovy.op, exactly as admin-reset-password
// does); nothing the page says about who it is counts.
//
//   list        pending and recent requests, with HR's match flags
//   add         {name, machineId, cnicLast6, mobile}: HR enters a pending request for a worker (same stored shape and
//               match flags as the public signup-request, plus addedBy). Replies {request}.
//   approve     {requestId, employeeId, username, role, roles?}: maps the request to
//               an employee, reserves the username, issues the activation
//               code. Creates NO Auth user yet (signup-activate does).
//               roles: ids of js/roles-core.js. Checked and saved together with the approval, all or nothing; they wait for
//               the activation. Refused while ROLES_ENABLED is off (docs/claude/roles.md).
//   reject      {requestId, reason}: roles given with an earlier approval of it end too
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
const { hrmFirestore } = require('../lib/hrm-firestore.js');
const rolesCore = require('../lib/roles-server-core.js');
const rolesStore = require('../lib/roles-server.js');
const rolesPeople = require('../lib/roles-people.js');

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

const handler = async function (event) {
  if (event.httpMethod !== 'POST') return fail(405, 'POST only');
  const body = srv.parseBody(event);
  if (!body) return fail(400, 'Invalid request.');

  try {
    const admin = srv.getAdmin();
    const owner = await srv.verifyOwner(admin, bearerOrBody(event, body));
    if (!owner) return srv.json(403, NOPE);
    const db = admin.firestore();
    const hdb = hrmFirestore(admin);   // employees live here when HRM_DB=1
    const now = Date.now();
    const pep = srv.pepper();

    switch (body.action) {
      case 'list': return await doList(db, hdb);
      case 'logins': return await doLogins(db, hdb);
      case 'add': return await doAdd(admin, db, hdb, body, owner, now, pep);
      case 'approve': return await doApprove(admin, db, body, owner, now, pep);
      case 'username-available': return await doUsernameAvailable(admin, db, body);
      case 'reject': return await doReject(admin, db, body, owner, now);
      case 'regenerate': return await doRegenerate(db, hdb, body, owner, now, pep);
      default: return fail(400, 'Unknown action.');
    }
  } catch (e) {
    console.error('signup-admin failed', e && e.code ? e.code : 'error');
    return fail(500, 'Something went wrong. Try again.');
  }
};

// HR types a request for a worker (the portal's "Add Sign-up Request"). Same checks and the same stored document as the
// public signup-request function (the match is computed here, on the server), minus the per-IP limit; `addedBy` marks it.
async function doAdd(admin, db, hdb, body, owner, now, pep) {
  const name = core.cleanName(body.name);
  const machineId = core.cleanMachineId(body.machineId);
  const cnicLast6 = core.cleanCnicLast6(body.cnicLast6);
  const mobile = core.normalisePhone(body.mobile);
  if (!name || !machineId || !cnicLast6 || !mobile) return fail(400, 'Check the name, machine ID, CNIC last 6 digits and mobile number.');
  const personKey = core.keyHash('person', machineId + ':' + cnicLast6, pep);
  const open = await db.collection(COLL).where('personKey', '==', personKey).where('status', '==', 'pending').get();
  if (open.size >= 3) return fail(409, 'This person already has open requests. Decide one of them first.');
  const cands = new Map();
  for (const v of [machineId, Number(machineId)]) {
    const snap = await hdb.collection('employees').where('k40UserId', '==', v).get();
    snap.docs.forEach(d => cands.set(d.id, { id: d.id, data: d.data() }));
  }
  const list = Array.from(cands.values());
  const haveLogin = new Set();
  for (const c of list) {
    const a = await db.collection('user_accounts').where('employeeId', '==', c.id).get();
    if (a.size > 0) haveLogin.add(c.id);
  }
  const flags = core.matchFlags({ name, cnicLast6, mobile }, list, haveLogin);
  const data = { name, machineId, cnicLast6, mobile, status: 'pending', createdAt: now, personKey, flags, addedBy: owner.email };
  const ref = await db.collection(COLL).add(data);
  return srv.json(200, { ok: true, request: view(ref.id, data) });
}

async function doList(db, hdb) {
  const snap = await db.collection(COLL).orderBy('createdAt', 'desc').limit(100).get();
  const emps = {};       // employee id -> { data, hasAcct } read once per list
  const out = [];
  for (const d of snap.docs) {
    const v = view(d.id, d.data());
    v.matchedEmployees = [];
    const tail = String(v.cnicLast6 || '');
    for (const eid of (v.flags.matchedEmployeeIds || []).slice(0, 5)) {
      if (!(eid in emps)) {
        const e = await hdb.collection('employees').doc(eid).get();
        const a = e.exists ? await db.collection('user_accounts').where('employeeId', '==', eid).get() : null;
        emps[eid] = e.exists ? { data: e.data(), hasAcct: a.size > 0, accts: a.docs.map(d => ({ id: d.id, data: d.data() })) } : null;
      }
      const x = emps[eid];
      if (!x) continue;
      const e = x.data;
      v.matchedEmployees.push({
        id: eid, name: e.name || '', k40UserId: e.k40UserId == null ? '' : String(e.k40UserId), sendTo: core.sendToHint(e),
        department: String(e.department || ''),
        // The server already matched on machine id + CNIC last 6 before listing the employee; this only says the CNIC
        // tail still agrees with the request. The CNIC itself is never returned.
        cnicMatches: !!tail && core.digitsOnly(e.cnic).slice(-6) === tail,
        // Live: a user_accounts doc, or a legacy USER_DEFS username. A pre-filled username alone is not a login.
        hasLogin: core.employeeHasLogin(eid, e, x.hasAcct ? new Set([eid]) : null),
        // The plain reason (who/where), for the request screen: {source:'signup'|'builtin', username, createdAt} or null. Names
        // the login only; no password data. usernamePrefilled: a username sits on the record but it is not a login.
        login: core.loginReasonFor(eid, e, x.accts),
        usernamePrefilled: !core.loginReasonFor(eid, e, x.accts) && !!String(e.username == null ? '' : e.username).trim()
      });
    }
    // The stored flags were computed at submit time (older requests used a wrong rule), so alreadyHasLogin is
    // recomputed here from current data rather than trusted.
    if (v.matchedEmployees.length) v.flags = Object.assign({}, v.flags, { alreadyHasLogin: v.matchedEmployees.some(m => m.hasLogin) });
    else v.flags = Object.assign({}, v.flags, { alreadyHasLogin: false });
    // the number on file for the APPROVED employee (masked), the only 'send to' hint; never the typed mobile
    v.sendTo = '';
    if (v.employeeId) {
      const e = await hdb.collection('employees').doc(v.employeeId).get();
      v.sendTo = e.exists ? core.sendToHint(e.data()) : '';
    }
    out.push(v);
  }
  return srv.json(200, { ok: true, signupEnabled: srv.signupEnabled(), requests: out, roles: Object.keys(core.ROLE_TEMPLATES), defaultRole: core.DEFAULT_ROLE });
}

// Read-only Logins list for the Policy Engine (owner only, checked above). Reads user_accounts and employees with the Admin SDK
// because the rules give clients only own-read on user_accounts. Returns no password data and no personal fields (see core.buildLogins).
async function doLogins(db, hdb) {
  const [accs, emps] = await Promise.all([db.collection('user_accounts').get(), hdb.collection('employees').get()]);
  const out = core.buildLogins(accs.docs.map(d => ({ id: d.id, data: d.data() })), emps.docs.map(d => ({ id: d.id, data: d.data() })));
  return srv.json(200, { ok: true, logins: out.logins, noLogin: out.noLogin });
}

// Advisory pre-check for the approve dialog (owner only, read only). Mirrors doApprove's username rules: usernameError,
// an Auth user, another employee's `username`, a NAMES reservation. Anything tied to THIS request (its own reservation,
// its matched employees' pre-filled usernames) is not counted as taken. Approve re-validates and stays the authority.
// The reply never says who holds a name.
async function doUsernameAvailable(admin, db, body) {
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const id = typeof body.id === 'string' ? body.id : '';
  if (core.usernameError(username)) return srv.json(200, { ok: true, available: false, reason: 'invalid' });
  let mine = new Set();
  if (id) {
    const r = await db.collection(COLL).doc(id).get();
    if (r.exists) {
      const d = r.data();
      mine = new Set(((d.flags && d.flags.matchedEmployeeIds) || []).concat(d.employeeId ? [d.employeeId] : []));
    }
  }
  const taken = () => srv.json(200, { ok: true, available: false, reason: 'taken' });
  try {
    await admin.auth().getUserByEmail(username + '@groovy.op');
    return taken();
  } catch (e) {
    if (!e || e.code !== 'auth/user-not-found') throw e;
  }
  const allEmps = await hrmFirestore(admin).collection('employees').get();
  if (allEmps.docs.some(d => !mine.has(d.id) && String(d.data().username || '').trim().toLowerCase() === username)) return taken();
  const n = await db.collection(NAMES).doc(username).get();
  if (n.exists) {
    const v = n.data() || {};
    if (v.requestId !== id && !mine.has(v.employeeId)) return taken();
  }
  return srv.json(200, { ok: true, available: true });
}

// The owner as the role rules know them: by the live records, so an owner login without a recorded Owner role gives nothing once one is recorded.
async function roleCaller(admin, db, owner) {
  const acct = await db.collection('user_accounts').doc(owner.uid).get();
  return rolesPeople.callerOf(db, hrmFirestore(admin), await admin.auth().getUser(owner.uid), acct.exists ? acct.data() : null);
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
  const roles = body.roles === undefined || body.roles === null ? [] : body.roles;
  if (!Array.isArray(roles) || roles.length > 40 || !roles.every(r => typeof r === 'string')) return fail(400, 'Unknown role.');
  if (roles.length && !rolesCore.rolesEnabled()) return fail(503, 'Roles are not switched on yet. Approve without them.');

  const reqRef = db.collection(COLL).doc(requestId);
  const reqSnap = await reqRef.get();
  if (!reqSnap.exists) return fail(404, 'Request not found.');
  if (reqSnap.data().status !== 'pending') return fail(409, 'That request was already decided.');

  const empSnap = await hrmFirestore(admin).collection('employees').doc(employeeId).get();
  if (!empSnap.exists || !core.isActiveEmployee(empSnap.data())) return fail(409, 'That employee is not active.');
  const emp = empSnap.data();
  const k40 = emp.k40UserId == null ? '' : String(emp.k40UserId).trim();
  if (!k40) return fail(409, 'That employee has no machine ID.');

  // ONE login per employee (17 Dec 2026): refused when the employee already has a user_accounts doc, or another request
  // for them is approved (code open), being activated, or already activated.
  const hasAcct = await db.collection('user_accounts').where('employeeId', '==', employeeId).get();
  // A pre-filled employee `username` with no account is NOT a login; only a user_accounts doc or a legacy USER_DEFS username is.
  if (core.employeeHasLogin(employeeId, emp, hasAcct.size > 0 ? new Set([employeeId]) : null)) return fail(409, 'That employee already has a login.');
  for (const st of ['approved', 'activating', 'activated']) {
    const others = await db.collection(COLL).where('employeeId', '==', employeeId).where('status', '==', st).get();
    if (others.docs.some(d => d.id !== requestId && (st !== 'approved' || !d.data().used))) {
      return fail(409, st === 'approved'
        ? 'That employee already has an open code on another request. Regenerate that one, or reject it first.'
        : 'That employee already has a login (or one being created).');
    }
  }
  // linkState: 'set' (empty) or 'same' lets activation link the record; a DIFFERENT pre-filled username ('conflict')
  // is never overwritten (activation keeps today's rule, see signup-activate.js) and the login links by employee id.
  const linkState = core.usernameLink(emp, username);

  // Username: unique ignoring case against Auth, the people already in
  // USER_DEFS (reserved list, checked in usernameError), other employees'
  // username field, and every other reserved name.
  const email = username + '@groovy.op';
  try {
    await admin.auth().getUserByEmail(email);
    return fail(409, 'That username is taken.');
  } catch (e) {
    if (!e || e.code !== 'auth/user-not-found') throw e;
  }
  const allEmps = await hrmFirestore(admin).collection('employees').get();
  if (allEmps.docs.some(d => d.id !== employeeId && String(d.data().username || '').trim().toLowerCase() === username)) {
    return fail(409, 'That username is taken.');
  }

  const ask = roles.length ? {
    caller: await roleCaller(admin, db, owner), target: { uid: null, employeeId, username, claims: core.buildClaims(role, employeeId, k40) }, roles: Array.from(new Set(roles)),
    reason: 'Sign-up approval', requestId, action: 'signup', nameOf: await rolesPeople.holderNames(db, hrmFirestore(admin), roles)
  } : null;

  const issued = await issueCode(db, pep, now);
  const nameRef = db.collection(NAMES).doc(username);
  const outcome = await db.runTransaction(async tx => {
    const r = await tx.get(reqRef);
    if (!r.exists || r.data().status !== 'pending') return 'decided';
    const n = await tx.get(nameRef);
    if (n.exists) return 'taken';
    const plan = ask ? await rolesStore.planGrants(tx, db, ask) : null;
    if (plan && !plan.ok) return plan;
    tx.set(nameRef, { requestId, employeeId, createdAt: now });
    tx.update(reqRef, Object.assign({
      status: 'approved', employeeId, employeeName: emp.name || '', k40Id: k40,
      username, role, decidedBy: owner.email, decidedAt: now
    }, issued.fields));
    if (plan) plan.write();
    return 'ok';
  });
  if (typeof outcome === 'object') return fail(outcome.status, (outcome.role ? rolesPeople.label(outcome.role) + ': ' : '') + outcome.error);
  if (outcome === 'decided') return fail(409, 'That request was already decided.');
  if (outcome === 'taken') return fail(409, 'That username is taken.');
  return srv.json(200, Object.assign({
    ok: true, code: issued.code, username, expiresAt: issued.fields.expiresAt, requestId, sendTo: core.sendToHint(emp)
  }, ask ? { roles: ask.roles } : {}, linkState === 'conflict' ? { usernameConflict: true, warning: 'This employee record already has a different username (' + String(emp.username).trim() + '). It will NOT be changed; the new login is linked by the employee id instead. Fix the record by hand if it is wrong.' } : {}));
}

async function doReject(admin, db, body, owner, now) {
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
  // The request is rejected whatever happens here: role-expiry ends the roles of a rejected request too.
  if (rolesCore.rolesEnabled()) await rolesPeople.quietly('reject', async () => rolesStore.endRequest(admin, db, requestId, owner.uid, (await roleCaller(admin, db, owner)).employeeIds[0] || '', 'Sign-up rejected'));
  return srv.json(200, { ok: true });
}

async function doRegenerate(db, hdb, body, owner, now, pep) {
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
  if (d.employeeId) { const e = await hdb.collection('employees').doc(d.employeeId).get(); sendTo = e.exists ? core.sendToHint(e.data()) : ''; }
  return srv.json(200, { ok: true, code: issued.code, username: d.username, expiresAt: issued.fields.expiresAt, requestId, sendTo });
}

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
