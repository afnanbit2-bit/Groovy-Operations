// ── Owner "Sign in as an employee" (act-as), Dec 2026 ────────────────────
// POST {action, idToken, ...}. Owners only (Ammar and Afnan), full act-as with
// writes, logged. Plan: hrm/auth-plan.md sections 13 and 15.
//
//   list    -> {employees:[{employeeId,name,department,designation,grade,username,hasLogin,isOwner}]}
//   start   {employeeId} -> {token,email,expiresAt}: a custom token for the target uid with claims
//             {actAs:<owner uid>, actAsExp:<now+30 min, epoch ms>, actId:<log doc>} (+ empId, like passkey.js)
//   end     (called WITH THE ACTING TOKEN) -> writes the end line of the log
//
// WHO: decided here, from the caller's OWN verified ID token. The uid is resolved to a record by the Admin SDK
// and the owner test runs on THAT email (as admin-reset-password.js does on the token's email), or on the live Owner
// role of that uid (role-access.js byRecords); nothing the page says about its role counts. For list and start the token must also be a FRESH sign-in (auth_time within 2
// minutes, core.FRESH_S): the page signs the owner in again on every use, so a stolen idle session cannot start one.
// Refused: an acting token (no chaining), a stale sign-in, a non-owner, a disabled owner, a target that is an
// owner, the caller themself, or an account with no login. Nothing about pay, CNIC, bank or contacts is read.
// LOG: Firestore `actas_log`, written ONLY here through the Admin SDK (firestore.rules has no match for it, so
// no client can read or write it). Honest limit: the Firestore rules cannot see actAsExp, so after 30 minutes the
// expiry is enforced by the client timer and by the functions, not by the database.
'use strict';
const core = require('../lib/actas-core.js');
const srv = require('../lib/signup-server.js');
const { byRecords, accountHas } = require('../lib/role-access.js');
const { hrmFirestore } = require('../lib/hrm-firestore.js');

const LOG = 'actas_log';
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

// The caller, from their own ID token. Returns {t, rec} or {fail} (a ready response).
async function verifyCaller(admin, idToken, checkRevoked) {
  if (!idToken || typeof idToken !== 'string') return { fail: ERR(401, 'Sign in again and retry.') };
  let t;
  try { t = await admin.auth().verifyIdToken(idToken, !!checkRevoked); } catch (_) { return { fail: ERR(401, 'Sign in again and retry.') }; }
  return { t };
}
async function verifyFreshOwner(admin, idToken, nowMs) {
  const c = await verifyCaller(admin, idToken, true);   // checkRevoked: an owner whose sessions were revoked cannot start one
  if (c.fail) return c;
  if (core.isActing(c.t)) return { fail: ERR(403, core.BLOCKED_MSG) };
  let rec;
  try { rec = await admin.auth().getUser(c.t.uid); } catch (_) { return { fail: ERR(403, 'Not allowed.') }; }
  if (!rec || rec.disabled || !(core.isOwnerEmail(rec.email) || await byRecords(admin, c.t, 'own'))) return { fail: ERR(403, 'Not allowed.') };
  if (!core.freshSignIn(c.t, nowMs)) return { fail: ERR(403, 'Confirm it is you again.', 'reauth') };
  return { owner: { uid: c.t.uid, email: String(rec.email).toLowerCase() } };
}

async function doList(admin, db) {
  const snap = await hrmFirestore(admin).collection('employees').select('name', 'department', 'designation', 'paygrade', 'username', 'status').get();
  const emps = [];
  snap.docs.forEach(d => {
    const e = d.data() || {};
    if (String(e.status || 'active').toLowerCase() === 'inactive') return;
    emps.push([d.id, e]);
  });
  // Which of these usernames really have a sign-in: Auth is asked in batches of 100 (the API limit).
  const emails = [];
  emps.forEach(([, e]) => { const u = String(e.username || '').trim().toLowerCase(); if (core.USERNAME_RE.test(u)) emails.push(u + '@groovy.op'); });
  const byEmail = {};
  for (let i = 0; i < emails.length; i += 100) {
    const r = await admin.auth().getUsers(emails.slice(i, i + 100).map(email => ({ email })));
    (r.users || []).forEach(u => { byEmail[String(u.email || '').toLowerCase()] = u; });
  }
  const rows = emps.map(([id, e]) => {
    const u = String(e.username || '').trim().toLowerCase();
    const acct = byEmail[u + '@groovy.op'] || null, row = core.pickRow(id, e, acct);
    return accountHas(acct, 'own') ? Object.assign(row, { isOwner: true }) : row;
  }).sort((a, b) => a.name.localeCompare(b.name));
  return srv.json(200, { ok: true, employees: rows });
}

async function doStart(admin, db, owner, body, event, nowMs) {
  const employeeId = typeof body.employeeId === 'string' ? body.employeeId : '';
  if (!employeeId || employeeId.indexOf('/') >= 0 || employeeId.length > 80) return ERR(400, 'Choose an employee.');
  const empSnap = await hrmFirestore(admin).collection('employees').doc(employeeId).get();
  if (!empSnap.exists) return ERR(404, 'No login yet.');
  const emp = empSnap.data() || {};
  if (String(emp.status || 'active').toLowerCase() === 'inactive') return ERR(404, 'No login yet.');
  const username = String(emp.username || '').trim().toLowerCase();
  if (!core.USERNAME_RE.test(username)) return ERR(404, 'No login yet.');
  const email = username + '@groovy.op';
  if (core.isOwnerEmail(email)) return ERR(403, 'Owners cannot be impersonated.');
  let target;
  try { target = await admin.auth().getUserByEmail(email); }
  catch (e) { return ERR(404, 'No login yet.'); }
  if (!target || target.disabled) return ERR(404, 'No login yet.');
  if (target.uid === owner.uid || String(target.email || '').toLowerCase() === owner.email) return ERR(400, 'You cannot sign in as yourself.');
  if (core.isOwnerEmail(target.email) || accountHas(target, 'own')) return ERR(403, 'Owners cannot be impersonated.');

  const ref = db.collection(LOG).doc();
  const expiresAt = nowMs + core.ACT_MS;
  // Same developer claim as passkey.js (empId), so the target's own-record reads in firestore.rules keep working.
  let empId = employeeId;
  try {
    const acct = await db.collection('user_accounts').doc(target.uid).get();
    if (acct.exists && typeof acct.data().employeeId === 'string' && acct.data().employeeId) empId = acct.data().employeeId;
  } catch (_) { /* the employee record we resolved from is the answer */ }
  // Log FIRST: a token is never minted for a session that has no log line.
  await ref.set({
    ownerUid: owner.uid, ownerUsername: owner.email.split('@')[0],
    targetUid: target.uid, targetUsername: username, targetEmployeeId: employeeId,
    status: 'active', startedAt: nowMs, expiresAt, endedAt: null, endReason: null,
    ip: clientIp(event), userAgent: hdr(event, 'user-agent').slice(0, 200)
  });
  const token = await admin.auth().createCustomToken(target.uid, { empId, actAs: owner.uid, actAsExp: expiresAt, actId: ref.id });
  return srv.json(200, { ok: true, token, email, expiresAt });
}

// Called with the ACTING token. Idempotent; works after expiry too (it then records "expired").
async function doEnd(admin, db, t, nowMs, event) {
  if (!core.isActing(t) || typeof t.actId !== 'string' || !t.actId) return ERR(400, 'Not an acting session.');
  const ref = db.collection(LOG).doc(t.actId);
  const snap = await ref.get();
  if (!snap.exists) return ERR(404, 'Not found.');
  const d = snap.data() || {};
  if (d.targetUid !== t.uid || d.ownerUid !== t.actAs) return ERR(403, 'Not allowed.');
  if (d.status !== 'active') return srv.json(200, { ok: true, already: true });
  const expired = !(Number(d.expiresAt) > nowMs);
  await ref.update({ status: expired ? 'expired' : 'ended', endedAt: nowMs, endReason: expired ? 'expired' : 'exit', endIp: clientIp(event) });
  return srv.json(200, { ok: true });
}

const handler = async function (event) {
  if (event.httpMethod !== 'POST') return ERR(405, 'POST only');
  const body = srv.parseBody(event);
  if (!body) return ERR(400, 'Invalid request.');
  const nowMs = Date.now();
  try {
    const admin = srv.getAdmin();
    const db = admin.firestore();
    if (body.action === 'end') {
      const c = await verifyCaller(admin, body.idToken);
      if (c.fail) return c.fail;
      return await doEnd(admin, db, c.t, nowMs, event);
    }
    if (body.action !== 'list' && body.action !== 'start') return ERR(400, 'Unknown action.');
    const v = await verifyFreshOwner(admin, body.idToken, nowMs);
    if (v.fail) return v.fail;
    return body.action === 'list' ? await doList(admin, db) : await doStart(admin, db, v.owner, body, event, nowMs);
  } catch (e) {
    console.error('act-as failed', e && e.code ? e.code : 'error');
    return ERR(500, 'Something went wrong. Try again.');
  }
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
