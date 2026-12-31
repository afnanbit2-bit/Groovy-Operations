// ── role-grant: give a role, end a role, list them, repair (Roles, not names: step 2) ──
// POST {action, idToken, ...}. OFF unless ROLES_ENABLED=1 (netlify/lib/roles-server-core.js). Details: docs/claude/roles.md.
//
//   list                                                        the open roles the caller may manage
//   grant   {role, employeeId, username?|uid?, reason, to?}     role: id or code. to: epoch ms, for a cover
//                                                               a label needs no login: only employeeId is read
//   remove  {id, reason}                                        id: the assignment
//   resync  {uid?}                                              Owner only: claims recomputed from the records
//
// WHO: the caller's OWN verified ID token says which login this is, and nothing more. What that login may do is read from
// the live assignment records, never from the token's `r`. Refused: an act-as session, the look-only test login, a
// disabled or revoked login. A change reaches the person when their token refreshes, up to about an hour later.
'use strict';
const ROL = require('../../js/roles-core.js');
const actas = require('../lib/actas-core.js');
const srv = require('../lib/signup-server.js');
const core = require('../lib/roles-server-core.js');
const store = require('../lib/roles-server.js');
const { isActiveEmployee } = require('../lib/signup-core.js');
const { isLegacyLoginUsername } = require('../lib/legacy-logins.js');
const { QA_EMAIL, QA_UID } = require('../lib/bridge-core.js');
const { hrmFirestore } = require('../lib/hrm-firestore.js');

const DOMAIN = '@groovy.op';
const fail = (code, error, extra) => srv.json(code, Object.assign({ ok: false, error }, extra));
const goodId = v => typeof v === 'string' && /^[^/]{1,128}$/.test(v) && v !== '.' && v !== '..';
const lower = v => String(v == null ? '' : v).trim().toLowerCase();
const isQa = u => u.uid === QA_UID || lower(u.email) === QA_EMAIL;
const localPart = email => (email.endsWith(DOMAIN) ? email.slice(0, -DOMAIN.length) : '');

// → {caller} or {res}. The login's own record is asked for the address: a passkey session's token carries none.
async function verifyCaller(admin, db, idToken) {
  const out = { res: fail(401, 'Sign in again and retry.') };
  if (!idToken || typeof idToken !== 'string') return out;
  let t, rec;
  try { t = await admin.auth().verifyIdToken(idToken, true); rec = await admin.auth().getUser(t.uid); } catch (_) { return out; }
  if (actas.isActing(t)) return { res: fail(403, actas.BLOCKED_MSG) };
  if (rec.disabled || isQa(rec) || isQa(t)) return { res: fail(403, 'Not allowed.') };
  const acct = await db.collection('user_accounts').doc(t.uid).get();
  const a = acct.exists ? acct.data() : null;
  if (a && a.status !== 'active') return { res: fail(403, 'Not allowed.') };
  const held = store.rows(await store.openQuery(db).where('uid', '==', t.uid).get());
  const ids = [a && a.employeeId, rec.customClaims && rec.customClaims.empId].concat(held.map(x => x.employeeId)).filter(x => typeof x === 'string' && x);
  const email = lower(rec.email);
  return { caller: { uid: t.uid, email, username: localPart(email), employeeIds: Array.from(new Set(ids)) } };
}

// The person and their login, checked against each other. A label is held by the employee alone. → {target} or {res}
async function resolveTarget(admin, db, body, isLabel) {
  if (!goodId(body.employeeId)) return { res: fail(400, 'Choose an employee.') };
  const es = await hrmFirestore(admin).collection('employees').doc(body.employeeId).get();
  const emp = es.exists ? es.data() : null;
  if (!emp || !isActiveEmployee(emp)) return { res: fail(404, 'No active employee with that id.') };
  const empUser = lower(emp.username);
  if (isLabel) return { target: { uid: null, employeeId: body.employeeId, username: empUser } };
  const none = { res: fail(404, 'This person has no working login.') };
  let user;
  try {
    if (body.uid !== undefined) { if (!goodId(body.uid)) return none; user = await admin.auth().getUser(body.uid); }
    else {
      const name = body.username !== undefined ? lower(body.username) : empUser;
      if (!actas.USERNAME_RE.test(name)) return none;
      user = await admin.auth().getUserByEmail(name + DOMAIN);
    }
  } catch (e) { if (e && e.code === 'auth/user-not-found') return none; throw e; }
  if (user.disabled) return none;
  const username = localPart(lower(user.email));
  if (!username || isQa(user)) return { res: fail(403, 'This login cannot hold a role.') };
  // A sign-up login names its employee in user_accounts. A built-in login has no such document: there the employee
  // record must carry its username.
  const acct = await db.collection('user_accounts').doc(user.uid).get();
  const linked = acct.exists ? acct.data().status === 'active' && acct.data().employeeId === body.employeeId
    : isLegacyLoginUsername(username) && empUser === username;
  if (!linked) return { res: fail(409, 'That login does not belong to that employee.') };
  return { target: { uid: user.uid, employeeId: body.employeeId, username, claims: user.customClaims } };
}

async function doList(db, caller) {
  const now = Date.now();
  const open = store.rows(await store.openQuery(db).get());
  const me = core.callerStanding(caller, open, now);
  const mine = ROL.ROL_TABLE.filter(r => ROL.rolHas(me.codes, ...r.grantedBy)).map(r => r.code);
  if (!mine.length) return fail(403, 'Not allowed.');
  return srv.json(200, {
    ok: true, bootstrap: me.bootstrap, grantable: mine.filter(c => ROL.rolCanGrant(me.codes, c, { self: false })),
    assignments: open.filter(a => mine.indexOf(a.code) >= 0).sort((a, b) => a.from - b.from).map(a => ({
      id: a.id, role: a.role, code: a.code, employeeId: a.employeeId, uid: a.uid, from: a.from, to: a.to, givenBy: a.givenBy, reason: a.reason,
      state: a.closing ? 'ending' : (core.isActive(a, now) ? 'active' : 'expired')
    }))
  });
}

async function doGrant(admin, db, caller, body) {
  const row = ROL.rolById(body.role) || ROL.rolByCode(body.role);
  if (!row) return fail(400, 'Unknown role.');
  const t = await resolveTarget(admin, db, body, ROL.rolIsLabel(row.code));
  if (t.res) return t.res;
  const d = await store.recordGrant(db, caller, t.target, row, body.to === undefined ? null : body.to, body.reason);
  if (!d.ok) return fail(d.status, d.error);
  if (t.target.uid === null) return srv.json(200, { ok: true, id: d.id, codes: [] });
  try {
    const s = await store.syncClaims(admin, db, t.target.uid);
    if (s.missing) throw Object.assign(new Error('gone'), { code: 'auth/user-not-found' });
    return srv.json(200, { ok: true, id: d.id, codes: s.codes });
  } catch (e) {
    console.error('role-grant claims failed', e && e.code ? e.code : 'error');
    return fail(502, 'The role is recorded but does not work yet. It is tried again within 15 minutes.', { recorded: true, id: d.id });
  }
}

async function doRemove(admin, db, caller, body) {
  if (!goodId(body.id)) return fail(400, 'Choose a role to end.');
  const rec = await db.collection(store.ASSIGN).doc(body.id).get();
  if (!rec.exists) return fail(404, 'This role is not held any more.');
  const es = await hrmFirestore(admin).collection('employees').doc(rec.data().employeeId).get();
  const d = await store.beginRemove(db, caller, body.id, es.exists ? lower(es.data().username) : '', body.reason);
  if (!d.ok) return fail(d.status, d.error);
  try {
    // A deleted login has nothing left to take away, a label (no uid) never put anything there.
    const s = d.uid ? await store.syncClaims(admin, db, d.uid) : { codes: [] };
    await store.finishEnd(db, body.id);
    return srv.json(200, { ok: true, id: body.id, codes: s.codes });
  } catch (e) {
    console.error('role-grant removal unfinished', e && e.code ? e.code : 'error');
    return fail(502, 'The removal has begun but is not finished. It is tried again within 15 minutes.', { recorded: true, id: body.id });
  }
}

async function doResync(admin, db, caller, body) {
  const open = store.rows(await store.openQuery(db).get());
  if (!ROL.rolHas(core.callerStanding(caller, open, Date.now()).codes, 'own')) return fail(403, 'Not allowed.');
  if (body.uid !== undefined && !goodId(body.uid)) return fail(400, 'Unknown login.');
  const report = await store.maintain(admin, db, { uid: body.uid, until: Date.now() + 40000 });
  return srv.json(report.failed ? 502 : 200, { ok: !report.failed, report });
}

const handler = async function (event) {
  if (event.httpMethod !== 'POST') return fail(405, 'POST only');
  if (!core.rolesEnabled()) return fail(503, 'Roles are not switched on yet.');
  const body = srv.parseBody(event);
  if (!body) return fail(400, 'Invalid request.');
  try {
    const admin = srv.getAdmin();
    const db = admin.firestore();
    const v = await verifyCaller(admin, db, body.idToken);
    if (v.res) return v.res;
    switch (body.action) {
      case 'list': return await doList(db, v.caller);
      case 'grant': return await doGrant(admin, db, v.caller, body);
      case 'remove': return await doRemove(admin, db, v.caller, body);
      case 'resync': return await doResync(admin, db, v.caller, body);
      default: return fail(400, 'Unknown action.');
    }
  } catch (e) {
    console.error('role-grant failed', e && e.code ? e.code : 'error');
    return fail(500, 'Something went wrong. Try again.');
  }
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
