// ── Roles, not names: records, claims and the order between them (step 2) ─
// Used by netlify/functions/role-grant.js and role-expiry.js. The rules themselves are in roles-server-core.js.
//
// Firestore (default database), written ONLY here through the Admin SDK. firestore.rules has no match for either name,
// so no client can read or write them:
//   role_assignments/{id}   one record per role given; ended, never deleted
//   role_log/{id}           append-only: <assignment>-grant and <assignment>-end
//
// ORDER. A login must never carry more than the records say:
//   grant    record + log in one transaction, THEN the claims. A stop in between: recorded, not yet working.
//   removal  the record is marked `closing` (from then on it counts as not held), THEN the claims lose the code, THEN the
//            record is ended with its log line. A stop anywhere: the record is still open, and maintain() finishes it.
//   expiry   the claims first, then the record is ended, for the same reason.
// A label has no login (uid null): the same records and log, and no claims at any step.
// Claims are never patched from a request: syncClaims recomputes them from the records and looks again after every write,
// so two grants at once end with both codes.
'use strict';
const core = require('./roles-server-core.js');

const ASSIGN = 'role_assignments', LOG = 'role_log';
const openQuery = db => db.collection(ASSIGN).where('endedAt', '==', null);
const rows = snap => snap.docs.map(d => Object.assign({}, d.data(), { id: d.id }));

const logLine = (action, id, a, at, by, reason) => ({
  action, at, by, assignmentId: id, role: a.role, code: a.code, employeeId: a.employeeId, uid: a.uid, reason, to: a.to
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

// caller: {uid, email, username, employeeIds}. target: {uid, employeeId, username, claims}. → a decision, + {id}.
async function recordGrant(db, caller, target, row, to, reason) {
  const ref = db.collection(ASSIGN).doc();
  return db.runTransaction(async tx => {
    const now = Date.now();
    const open = rows(await tx.get(openQuery(db)));
    const d = core.decideGrant({ caller, open, target, code: row.code, to, reason, now });
    if (!d.ok) return d;
    const a = {
      role: row.id, code: row.code, employeeId: target.employeeId, uid: target.uid, from: now, to,
      givenBy: caller.uid, givenByEmployeeId: caller.employeeIds[0] || '', reason: core.cleanReason(reason),
      closing: null, endedAt: null, endedBy: null, endReason: null
    };
    tx.set(ref, a);
    tx.set(db.collection(LOG).doc(ref.id + '-grant'), logLine('grant', ref.id, a, now, caller.uid, a.reason));
    return { ok: true, id: ref.id };
  });
}

// The first half of a removal. → a decision, + {uid} (null for a label). Asking again for one that is under way continues it.
async function beginRemove(db, caller, id, targetUsername, reason) {
  const ref = db.collection(ASSIGN).doc(id);
  return db.runTransaction(async tx => {
    const now = Date.now();
    const open = rows(await tx.get(openQuery(db)));
    const record = open.find(a => a.id === id);
    if (!record) return { ok: false, status: 404, error: 'This role is not held any more.' };
    const d = core.decideRemove({ caller, open, record, targetUsername, reason, now });
    if (!d.ok) return d;
    if (!record.closing) tx.update(ref, { closing: { by: caller.uid, reason: core.cleanReason(reason), at: now } });
    return { ok: true, uid: record.uid };
  });
}

// The last half of a removal or an expiry: only after syncClaims. → was a record ended?
async function finishEnd(db, id) {
  const ref = db.collection(ASSIGN).doc(id);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const a = snap.exists ? snap.data() : null;
    const now = Date.now();
    const f = core.endFields(a, now);
    if (!f) return false;
    tx.update(ref, f);
    tx.set(db.collection(LOG).doc(id + '-end'), logLine(f.endedBy === 'expiry' ? 'expiry' : 'removal', id, Object.assign({}, a, f), now, f.endedBy, f.endReason));
    return true;
  });
}

// The repair, and the clock: for everybody with an open record, or one ended within a day (or one uid), the claims are made
// equal to the records, then whatever is past its end date or half removed is ended. One failing login never stops the
// others. Only counts come back.
async function maintain(admin, db, opts) {
  const uid = (opts && opts.uid) || '', until = (opts && opts.until) || Infinity;
  const open = rows(await (uid ? openQuery(db).where('uid', '==', uid) : openQuery(db)).get());
  // What is due is settled BEFORE the claims are looked at: a record that runs out in between waits for the next run, or it
  // would be ended while the login still carries its code.
  const due = open.filter(a => core.endFields(a, Date.now()));
  const recent = uid ? [] : rows(await db.collection(ASSIGN).where('endedAt', '>=', Date.now() - core.DAY_MS).get());
  const people = uid ? [uid] : Array.from(new Set(open.concat(recent).map(a => a.uid)));
  const out = { people: people.filter(Boolean).length, repaired: 0, ended: 0, noLogin: 0, failed: 0, left: 0 };
  for (const u of people) {
    if (Date.now() > until) { out.left++; continue; }      // the next run takes them
    try {
      if (u) {                                             // null: the labels, which have no login to look at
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

module.exports = { ASSIGN, openQuery, rows, syncClaims, recordGrant, beginRemove, finishEnd, maintain, liveRolesOf };
