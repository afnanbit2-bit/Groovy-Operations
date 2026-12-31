// ── Roles, not names: the server's half of the rules ─────────────────────
// Plain functions, no Firebase, no network, no clock of their own: tests/roles-server.test.js calls them directly.
// Whether a role may be given is decided by js/roles-give.js (rogCheck), the same file the screens ask; the table is
// js/roles-core.js. Here is only what a screen cannot know: who the caller is by the live records, the claims, and how a
// record ends. Records and order of writes: netlify/lib/roles-server.js. Details: docs/claude/roles.md.
//
// One assignment record (role_assignments/{id}):
//   {role, code, employeeId, uid, from, to, cover, givenBy, givenByEmployeeId, givenAt, reason, extendReason, requestId,
//    closing, endedAt, endedBy, endReason, handTo}
//   uid      null for a label (rolIsLabel): it opens nothing, needs no login and never reaches a token. null for any other
//            role = pending: the person has no login yet. It is filled in when the sign-up is activated.
//   from     may lie ahead: the clock (role-expiry) switches it on.
//   to       null = no end date. A cover holds its future end date here. Ending a record sets it to that moment.
//   cover    null, or {forEmployeeId}: stands in for the holder of a one-holder seat.
//   requestId  the sign-up request it was given with, or null.
//   closing  null, or {by, byEmployeeId, reason, at, how, handTo} while it is being ended: it already counts as NOT held.
//   endedAt  null while the record is open. Set once, never cleared; a record is never deleted.
'use strict';
const ROL = require('../../js/roles-core.js');
const GIVE = require('../../js/roles-give.js');
const { OWNER_EMAILS } = require('./signup-core.js');

const DAY_MS = GIVE.ROG_DAY_MS;
const CLAIMS_MAX = 900;                 // same limit as buildClaims (Firebase refuses 1000)

const no = (status, error, extra) => Object.assign({ ok: false, status, error }, extra);
const STATUS = { unknown: 400, date: 400, closed: 403, right: 403, self: 403 };     // every other refusal of rogCheck is a 409

// Anything unreadable in a record counts as not held. A role that waits for a login or a later start is not held yet.
function isActive(a, now) {
  return !!a && !!ROL.rolByCode(a.code) && a.endedAt === null && a.to !== undefined && GIVE.rogState(a, now) === 'active';
}
// The codes that open something: rolCodes leaves labels out.
function activeCodes(assignments, now) {
  return ROL.rolCodes({ r: (assignments || []).filter(a => isActive(a, now)).map(a => a.code) });
}

// The ONLY way roles reach a login that already exists. Every other key stays exactly as it is; `r` alone is set, or
// taken away when there is no role left. Firebase replaces the whole claim set on a write, so a forgotten key is lost
// access. Too big is refused, unless the result is no bigger than what is there now: a removal must always get through.
function mergeRoleClaims(existingClaims, codes) {
  const old = existingClaims && typeof existingClaims === 'object' && !Array.isArray(existingClaims) ? existingClaims : {};
  const next = Object.assign({}, old);
  const clean = ROL.rolCodes({ r: codes });
  if (clean.length) next.r = clean; else delete next.r;
  const size = claimsSize(next);
  if (size > CLAIMS_MAX && size > claimsSize(old)) throw Object.assign(new Error('claims too large'), { code: 'claims-too-large' });
  return next;
}
function claimsSize(c) { return Buffer.byteLength(JSON.stringify(c)); }

// What the caller holds NOW, from the live records, never from their token: a removed role stops working at once.
// Bootstrap: until the first Owner is recorded, the built-in owner logins count as Owner.
function callerStanding(caller, open, now) {
  const codes = activeCodes(open.filter(a => a.uid === caller.uid), now);
  const bootstrap = !open.some(a => a.code === 'own' && isActive(a, now)) && OWNER_EMAILS.indexOf(caller.email) >= 0;
  return { codes: bootstrap ? ['own'].concat(codes) : codes, bootstrap };
}

// The same person by login, by employee id, or by the username on the employee record.
function isSelf(caller, target) {
  return caller.uid === target.uid || (!!target.employeeId && caller.employeeIds.indexOf(target.employeeId) >= 0)
    || (!!target.username && target.username === caller.username);
}

const badReason = () => no(400, 'Write a reason (3 to 300 characters).');

// open: every open record. target: {uid, employeeId, username, claims}; uid null = a label, or no login yet.
// extra: ids of the other roles given in the same go. cover: null or {forEmployeeId, reason}, with `to` as its last day.
// → {ok:true, from, to} as they are to be stored, or a refusal in the words of rogCheck.
function decideGrant({ caller, open, target, code, from, to, cover, extra, reason, now, nameOf }) {
  const row = ROL.rolByCode(code), me = callerStanding(caller, open, now);
  if (cover && typeof to !== 'number') return no(400, 'A cover needs an end date.');
  const start = typeof from === 'number' && from > now ? from : now;
  const c = GIVE.rogCheck({
    codes: me.codes, bootstrapOwner: me.bootstrap, self: isSelf(caller, target), role: row ? row.id : '',
    target: { employeeId: target.employeeId, uid: target.uid, login: !!target.uid }, assignments: open, extra, from, to, now, nameOf,
    cover: cover ? { forEmployeeId: cover.forEmployeeId, days: GIVE.rogDays(start, to), reason: cover.reason } : null
  });
  if (!c.ok) return no(STATUS[c.why] || 409, c.reason + '.', { why: c.why, useCover: c.useCover });
  if (!GIVE.rogReason(reason)) return badReason();
  if (!ROL.rolIsLabel(code)) {
    const all = open.filter(a => a.employeeId === target.employeeId || (!!target.uid && a.uid === target.uid)).map(a => a.code)
      .concat((extra || []).map(id => (ROL.rolById(id) || {}).code), code);
    try { mergeRoleClaims(target.claims, all); } catch (_) { return no(409, 'This login cannot carry another role.'); }
  }
  return { ok: true, from: c.from, to: c.to };
}

// Would no Owner be left without this record? Another record of the same person does not count.
function isLastOwner(record, open, now) {
  return record.code === 'own' && !open.some(a => a.code === 'own' && a.uid !== record.uid && a.employeeId !== record.employeeId && isActive(a, now));
}

// Not rolCanGrant: a role that is closed for granting must still be removable.
function decideRemove({ caller, open, record, targetUsername, reason, now }) {
  const row = ROL.rolByCode(record.code);
  const me = callerStanding(caller, open, now);
  if (!row || !ROL.rolHas(me.codes, ...row.grantedBy)) return no(403, 'You may not end this role.');
  const self = isSelf(caller, { uid: record.uid, employeeId: record.employeeId, username: targetUsername });
  if (record.code === 'own') {
    if (self) return no(403, 'Only another Owner can end an Owner role.');
    // A removal already under way was checked when it began: it may always be finished.
    if (!record.closing && isLastOwner(record, open, now)) return no(409, 'The last Owner cannot be removed.');
  } else if (self && !ROL.rolHas(me.codes, 'own')) return no(403, 'You may not end your own role.');
  if (!GIVE.rogReason(reason)) return badReason();
  return { ok: true };
}

// The fields that end a record, or null when nothing is due.
function endFields(a, now) {
  if (!a || a.endedAt !== null) return null;
  if (a.closing) return { to: typeof a.to === 'number' ? Math.min(a.to, now) : now, closing: null, endedAt: now, endedBy: a.closing.by, endReason: a.closing.reason, handTo: a.closing.handTo || null };
  if (typeof a.to === 'number' && a.to <= now) return { endedAt: now, endedBy: 'expiry', endReason: 'End date reached' };
  return null;
}

// The switch: OFF unless ROLES_ENABLED is exactly '1' or 'true' (any case), read on every call.
function rolesEnabled(env) {
  const v = String((env || process.env).ROLES_ENABLED || '').trim().toLowerCase();
  return v === '1' || v === 'true';
}

module.exports = { DAY_MS, CLAIMS_MAX, isActive, activeCodes, mergeRoleClaims, claimsSize, callerStanding, isSelf, isLastOwner, decideGrant, decideRemove, endFields, rolesEnabled };
