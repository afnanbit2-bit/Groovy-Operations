// ── Roles, not names: records, claims and the order between them ─────────
// Used by role-grant.js, role-expiry.js, signup-admin.js and signup-activate.js (netlify/functions) and roles-leaver.js.
// The rules themselves are in js/roles-give.js and roles-server-core.js.
//
// Firestore (default database), written ONLY here through the Admin SDK. firestore.rules has no match for either name,
// so no client can read or write them:
//   role_assignments/{id}   one record per role given; ended, never deleted
//   role_log/{id}           append-only: <assignment>-grant and <assignment>-end, <task>-done
//
// ORDER. A login must never carry more than the records say:
//   grant    record + log in one transaction, THEN the claims. A stop in between: recorded, not yet working.
//   removal  the record is marked `closing` (from then on it counts as not held), THEN the claims lose the code, THEN the
//            record is ended with its log line. A stop anywhere: the record is still open, and maintain() finishes it.
//   expiry   the claims first, then the record is ended, for the same reason.
//   sign-up  the records wait with uid null (pending). At activation they get the uid, THEN the claims are written, once.
// A label has no login (uid null): the same records and log, and no claims at any step.
// Claims are never patched from a request: syncClaims recomputes them from the records and looks again after every write,
// so two grants at once end with both codes.
'use strict';
const ROL = require('../../js/roles-core.js');
const GIVE = require('../../js/roles-give.js');
const core = require('./roles-server-core.js');

const ASSIGN = 'role_assignments', LOG = 'role_log';
const PENDING_DAYS = 14;                // a sign-up nobody activates: its roles stop waiting this long after the code ran out
const openQuery = db => db.collection(ASSIGN).where('endedAt', '==', null);
const rows = snap => snap.docs.map(d => Object.assign({}, d.data(), { id: d.id }));
const isPending = a => a.uid === null && !ROL.rolIsLabel(a.code);

const logLine = (action, id, a, at, by, byEmployeeId, reason) => ({
  action, at, by, byEmployeeId: byEmployeeId || '', assignmentId: id, role: a.role, code: a.code, employeeId: a.employeeId, uid: a.uid, reason,
  to: a.to, cover: a.cover || null, handTo: a.handTo || null
});

// → {changed, codes, missing}. Equal is the only way out, so a write is always followed by one more look at the records.
async function syncClaims(admin, db, uid) {
  let changed = false;
  for (let i = 0; i < 8; i++) {
    const codes = core.activeCodes(rows(await openQuery(db).where('uid', '==', uid).get()), Date.now());
    let user;
    try { user = await admin.auth().getUser(uid); }
    catch (e) { if (e && e.code === 'auth/user-not-found') return { changed, codes, missing: true }; throw e; }
    const next = core.mergeRoleClaims(user.customClaims, codes);
    if (JSON.stringify(next) === JSON.stringify(user.customClaims || {})) return { changed, codes, missing: false };
    await admin.auth().setCustomUserClaims(uid, next);
    changed = true;
  }
  throw Object.assign(new Error('claims did not settle'), { code: 'claims-unsettled' });
}

// The rules and the writes of one or more roles for one person, inside the caller's transaction. Every role is decided before
// the first is written. ask: {caller, target, roles:[ids], from, to, cover, reason, extendReason, requestId, action, nameOf}.
// caller: {uid, email, username, employeeIds}. target: {uid, employeeId, username, claims}. → a refusal, or {ok, write()}: Firestore
// wants every read of a transaction before its first write. write() → the records, with their ids.
async function planGrants(tx, db, ask) {
  const now = Date.now(), open = rows(await tx.get(openQuery(db))), out = [];
  for (const id of ask.roles) {
    const row = ROL.rolById(id);
    const d = core.decideGrant({
      caller: ask.caller, open, target: ask.target, code: row ? row.code : '', from: ask.from, to: ask.to === undefined ? null : ask.to,
      cover: ask.cover ? { forEmployeeId: ask.cover.forEmployeeId, reason: ask.extendReason } : null, extra: ask.roles.filter(r => r !== id), reason: ask.reason, now, nameOf: ask.nameOf
    });
    if (!d.ok) return row ? Object.assign(d, { role: id }) : d;
    out.push({
      role: row.id, code: row.code, employeeId: ask.target.employeeId, uid: ROL.rolIsLabel(row.code) ? null : ask.target.uid, from: d.from, to: d.to,
      cover: ask.cover ? { forEmployeeId: ask.cover.forEmployeeId } : null,
      givenBy: ask.caller.uid, givenByEmployeeId: ask.caller.employeeIds[0] || '', givenAt: now, reason: GIVE.rogReason(ask.reason),
      extendReason: ask.cover ? GIVE.rogReason(ask.extendReason) : null, requestId: ask.requestId || null,
      closing: null, endedAt: null, endedBy: null, endReason: null, handTo: null
    });
  }
  return {
    ok: true,
    write: () => out.map(a => {
      const ref = db.collection(ASSIGN).doc();
      tx.set(ref, a);
      const why = a.extendReason ? a.reason + ' (longer cover: ' + a.extendReason + ')' : a.reason;
      tx.set(db.collection(LOG).doc(ref.id + '-grant'), logLine(ask.action || 'grant', ref.id, a, now, a.givenBy, a.givenByEmployeeId, why));
      return Object.assign({}, a, { id: ref.id });
    })
  };
}

// One role. → a refusal, or {ok, record}.
async function recordGrant(db, ask) {
  return db.runTransaction(async tx => {
    const p = await planGrants(tx, db, Object.assign({}, ask, { roles: [ask.role] }));
    return p.ok ? { ok: true, record: p.write()[0] } : p;
  });
}

// The first half of a removal. → a decision, + {uid} (null for a label and for a role that waits for a login). Asking again
// for one that is under way continues it.
async function beginRemove(db, caller, id, targetUsername, reason, handTo) {
  const ref = db.collection(ASSIGN).doc(id);
  return db.runTransaction(async tx => {
    const now = Date.now();
    const open = rows(await tx.get(openQuery(db)));
    const record = open.find(a => a.id === id);
    if (!record) return { ok: false, status: 404, error: 'This role is not held any more.' };
    const d = core.decideRemove({ caller, open, record, targetUsername, reason, now });
    if (!d.ok) return d;
    if (!record.closing) tx.update(ref, { closing: { by: caller.uid, byEmployeeId: caller.employeeIds[0] || '', reason: GIVE.rogReason(reason), at: now, how: 'removal', handTo: handTo || null } });
    return { ok: true, uid: record.uid };
  });
}

// The first half of ending several at once, with no question of who may: for a leaver and for a sign-up that came to nothing.
// pick(record) says which. The last Owner is left alone and comes back in `kept`.
async function beginEnd(db, pick, closing) {
  return db.runTransaction(async tx => {
    const now = Date.now(), open = rows(await tx.get(openQuery(db))), list = open.filter(pick);
    const kept = list.filter(a => !a.closing && core.isActive(a, now) && core.isLastOwner(a, open, now));
    const going = list.filter(a => !kept.includes(a));
    going.filter(a => !a.closing).forEach(a => tx.update(db.collection(ASSIGN).doc(a.id), { closing: Object.assign({ byEmployeeId: '', handTo: null, at: now }, closing) }));
    return { going, kept };
  });
}

// The last half of a removal or an expiry: only after syncClaims. → the ended record, or null when nothing was due.
async function finishEnd(db, id) {
  const ref = db.collection(ASSIGN).doc(id);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const a = snap.exists ? snap.data() : null;
    const now = Date.now();
    const f = core.endFields(a, now);
    if (!f) return null;
    const after = Object.assign({}, a, f), how = f.endedBy === 'expiry' ? 'expiry' : ((a.closing && a.closing.how) || 'removal');
    tx.update(ref, f);
    tx.set(db.collection(LOG).doc(id + '-end'), logLine(how, id, after, now, f.endedBy, a.closing && a.closing.byEmployeeId, f.endReason));
    return Object.assign(after, { id });
  });
}

// Both halves after beginEnd. → the records that were ended.
async function completeEnds(admin, db, list) {
  const done = [];
  for (const uid of new Set(list.map(a => a.uid))) {
    if (uid) await syncClaims(admin, db, uid);
    for (const a of list) if (a.uid === uid) { const e = await finishEnd(db, a.id); if (e) done.push(e); }
  }
  return done;
}

// The roles that waited for this person's login now belong to it. requestId: the sign-up being activated, or null when the clock
// repairs. A uid left by an earlier try of the same sign-up, whose login was taken away again, is replaced. → the codes that work now.
async function attachPending(db, employeeId, uid, requestId) {
  return db.runTransaction(async tx => {
    const now = Date.now(), open = rows(await tx.get(openQuery(db).where('employeeId', '==', employeeId)));
    const mine = open.filter(a => !a.closing && (isPending(a) || (!!requestId && a.attachedBy === requestId && a.uid !== uid)));
    mine.forEach(a => tx.update(db.collection(ASSIGN).doc(a.id), { uid, attachedBy: requestId || 'repair' }));
    return core.activeCodes(open.filter(a => a.uid === uid && !mine.includes(a)).concat(mine.map(a => Object.assign({}, a, { uid }))), now);
  });
}
// The way back when an activation fails after that: only for a login that was made a moment ago and is being taken away.
async function detachLogin(db, uid) {
  return db.runTransaction(async tx => {
    rows(await tx.get(openQuery(db).where('uid', '==', uid))).forEach(a => tx.update(db.collection(ASSIGN).doc(a.id), { uid: null }));
  });
}
// The roles given with a sign-up request that was rejected.
async function endRequest(admin, db, requestId, by, byEmployeeId, reason) {
  const b = await beginEnd(db, a => a.requestId === requestId && a.uid === null, { by, byEmployeeId, reason, how: 'removal' });
  return completeEnds(admin, db, b.going);
}

// Roles that wait for a login: attached when the person has one (an activation that could not do it), ended when their
// sign-up was rejected or its code ran out long ago. A role given straight to an employee without a login waits on.
async function settlePending(admin, db, open, out, until) {
  const waiting = open.filter(a => isPending(a) && !a.closing);
  for (const employeeId of new Set(waiting.map(a => a.employeeId))) {
    if (Date.now() > until) { out.left++; continue; }
    try {
      const accts = (await db.collection('user_accounts').where('employeeId', '==', employeeId).get()).docs.filter(d => d.data().status === 'active');
      if (accts.length) { await attachPending(db, employeeId, accts[0].id, null); out.attached++; continue; }
      for (const id of new Set(waiting.filter(a => a.employeeId === employeeId && a.requestId).map(a => a.requestId))) {
        const snap = await db.collection('signup_requests').doc(id).get(), r = snap.exists ? snap.data() : { status: 'rejected' };
        const lapsed = r.status === 'approved' && !r.used && typeof r.expiresAt === 'number' && r.expiresAt + PENDING_DAYS * core.DAY_MS < Date.now();
        if (r.status === 'rejected' || lapsed) out.ended += (await endRequest(admin, db, id, 'system', '', lapsed ? 'Sign-up was never activated' : 'Sign-up rejected')).length;
      }
    } catch (e) {
      out.failed++;
      console.error('roles pending failed', e && e.code ? e.code : 'error');
    }
  }
}

// The repair, and the clock: for everybody with an open record, or one ended within a day (or one uid), the claims are made
// equal to the records, then whatever is past its end date or half removed is ended. A start date that has come is switched on
// by the same step. One failing login never stops the others. Only counts come back.
async function maintain(admin, db, opts) {
  const uid = (opts && opts.uid) || '', until = (opts && opts.until) || Infinity;
  const out = { people: 0, repaired: 0, ended: 0, attached: 0, noLogin: 0, failed: 0, left: 0 };
  if (!uid) await settlePending(admin, db, rows(await openQuery(db).get()), out, until);
  const open = rows(await (uid ? openQuery(db).where('uid', '==', uid) : openQuery(db)).get());
  // What is due is settled BEFORE the claims are looked at: a record that runs out in between waits for the next run, or it
  // would be ended while the login still carries its code.
  const due = open.filter(a => core.endFields(a, Date.now()));
  const recent = uid ? [] : rows(await db.collection(ASSIGN).where('endedAt', '>=', Date.now() - core.DAY_MS).get());
  const people = uid ? [uid] : Array.from(new Set(open.concat(recent).map(a => a.uid)));
  out.people = people.filter(Boolean).length;
  for (const u of people) {
    if (Date.now() > until) { out.left++; continue; }      // the next run takes them
    try {
      if (u) {                                             // null: labels and roles without a login, no claims to look at
        const s = await syncClaims(admin, db, u);
        if (s.changed) out.repaired++;
        if (s.missing) out.noLogin++;
      }
      for (const a of due) if (a.uid === u && await finishEnd(db, a.id)) out.ended++;
    } catch (e) {
      out.failed++;
      console.error('roles maintain failed', e && e.code ? e.code : 'error');
    }
  }
  return out;
}

const readOpen = async db => rows(await openQuery(db).get());
async function readOne(db, id) { const s = await db.collection(ASSIGN).doc(id).get(); return s.exists ? Object.assign({}, s.data(), { id }) : null; }
const endedSince = async (db, ms) => rows(await db.collection(ASSIGN).where('endedAt', '>=', ms).get());

// Newest first. Rows of the same moment (one sign-up, one leaver) are never split between two pages: a page ends after them.
async function readLog(db, before, limit) {
  let q = db.collection(LOG).orderBy('at', 'desc');
  if (before !== null) q = q.where('at', '<', before);
  const got = rows(await q.limit(limit + 1).get());
  if (got.length <= limit) return { rows: got, more: false };
  const last = got[limit - 1].at, kept = got.filter(r => r.at > last);
  const same = rows(await db.collection(LOG).where('at', '==', last).get());
  return { rows: kept.concat(same), more: (await db.collection(LOG).orderBy('at', 'desc').where('at', '<', last).limit(1).get()).size > 0 };
}
// An owner finished the task to disable a login (roles-leaver.js): part of that transaction.
function logTaskDone(tx, db, id, employeeId, now, caller) {
  tx.set(db.collection(LOG).doc(id + '-done'), logLine('exit', id, { role: '', code: '', employeeId, uid: null, to: null }, now, caller.uid, caller.employeeIds[0], 'Login disabled by hand: the owner\'s task is done'));
}

// What this login holds RIGHT NOW, read from the live records on every call: never the token, never a cache. A server command that
// moves money asks this (netlify/functions/cmd-loan-approve.js). Only open, started, not-yet-ended, not-closing records count
// (core.activeCodes), and a login that is disabled, missing or not active in user_accounts holds nothing.
// → {disabled, codes (labels left out), employeeIds (of the records that count), username (the login's own name), displayName}
async function liveRolesOf(admin, db, uid, now) {
  const none = { disabled: true, codes: [], employeeIds: [], username: '', displayName: '' };
  if (typeof uid !== 'string' || !uid) return none;
  let user;
  try { user = await admin.auth().getUser(uid); }
  catch (e) { if (e && e.code === 'auth/user-not-found') return none; throw e; }
  if (user.disabled) return none;
  const acct = await db.collection('user_accounts').doc(uid).get();
  if (acct.exists && acct.data().status !== 'active') return none;
  const mine = rows(await openQuery(db).where('uid', '==', uid).get()).filter(a => core.isActive(a, now));
  const email = String(user.email || '');
  return {
    disabled: false, codes: core.activeCodes(mine, now),
    employeeIds: Array.from(new Set(mine.map(a => a.employeeId).filter(x => typeof x === 'string' && x))),
    username: email.indexOf('@') > 0 ? email.slice(0, email.indexOf('@')) : '', displayName: String(user.displayName || '')
  };
}

module.exports = {
  ASSIGN, PENDING_DAYS, openQuery, rows, isPending, syncClaims, planGrants, recordGrant, beginRemove, beginEnd, finishEnd, completeEnds,
  attachPending, detachLogin, endRequest, maintain, readOpen, readOne, endedSince, readLog, logTaskDone, liveRolesOf
};
