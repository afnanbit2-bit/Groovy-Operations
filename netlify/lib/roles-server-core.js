// ── Roles, not names: the pure rules of the grant tool (step 2) ──────────
// Plain functions, no Firebase, no network, no clock of their own: tests/roles-server.test.js calls them directly.
// The table (which role, who may give it) is js/roles-core.js. Records and order of writes: netlify/lib/roles-server.js.
// Details: docs/claude/roles.md.
//
// One assignment record (role_assignments/{id}):
//   {role, code, employeeId, uid, from, to, givenBy, givenByEmployeeId, reason, closing, endedAt, endedBy, endReason}
//   uid      null for a label (rolIsLabel): it opens nothing, needs no login and never reaches a token.
//   to       null = no end date. A cover holds its future end date here. Ending a record sets it to that moment.
//   closing  null, or {by, reason, at} while a removal is under way: it already counts as NOT held.
//   endedAt  null while the record is open. Set once, never cleared; a record is never deleted.
'use strict';
const ROL = require('../../js/roles-core.js');
const { OWNER_EMAILS } = require('./signup-core.js');

const DAY_MS = 24 * 60 * 60 * 1000;
const COVER_MAX_DAYS = 14;              // a longer cover needs an Owner
const CLAIMS_MAX = 900;                 // same limit as buildClaims (Firebase refuses 1000)
const REASON_MIN = 3, REASON_MAX = 300;

const no = (status, error) => ({ ok: false, status, error });

// Anything unreadable in a record counts as not held.
function isActive(a, now) {
  return !!a && !!ROL.rolByCode(a.code) && !a.closing && a.endedAt === null && typeof a.from === 'number' && a.from <= now
    && (a.to === null || (typeof a.to === 'number' && a.to > now));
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

function cleanReason(v) {
  const s = String(typeof v === 'string' ? v : '').replace(/\s+/g, ' ').trim();
  return s.length >= REASON_MIN && s.length <= REASON_MAX ? s : null;
}

// open: every open record. target: {uid, employeeId, username, claims}; for a label uid is null and claims undefined. to: null or epoch ms.
function decideGrant({ caller, open, target, code, to, reason, now }) {
  const row = ROL.rolByCode(code);
  if (!row) return no(400, 'Unknown role.');
  if (!row.grantable) return no(403, 'This role cannot be given yet.');
  const me = callerStanding(caller, open, now), self = isSelf(caller, target);
  if (!ROL.rolCanGrant(me.codes, code, { self: false })) return no(403, 'You may not give this role.');
  if (!ROL.rolCanGrant(me.codes, code, { self })) return no(403, 'You may not give a role to yourself.');
  if (!cleanReason(reason)) return no(400, 'Write a reason (' + REASON_MIN + ' to ' + REASON_MAX + ' characters).');
  if (to !== null) {
    if (typeof to !== 'number' || !Number.isFinite(to) || to <= now) return no(400, 'The end date must be in the future.');
    // The last Owner must not run out by the clock.
    if (code === 'own') return no(400, 'An Owner role has no end date.');
    if (to - now > COVER_MAX_DAYS * DAY_MS && !ROL.rolHas(me.codes, 'own')) return no(403, 'A cover is at most ' + COVER_MAX_DAYS + ' days. An Owner can give a longer one.');
  }
  // Recording somebody else first would end the built-in standing of the one doing it.
  if (me.bootstrap && code === 'own' && !self) return no(409, 'Record your own Owner role first.');
  // A label belongs to the employee, everything else to a login.
  const holder = a => (ROL.rolIsLabel(code) ? a.employeeId === target.employeeId : a.uid === target.uid);
  if (open.some(a => a.code === code && holder(a) && isActive(a, now))) return no(409, 'This person already holds this role. End it first to change it.');
  if (ROL.rolIsLabel(code)) return { ok: true };       // no conflict and no claims to look at
  // By person, not only by login: two logins must not get around a forbidden pair.
  const person = activeCodes(open.filter(a => a.uid === target.uid || a.employeeId === target.employeeId), now);
  const clash = ROL.rolConflict(person.concat(code));
  if (clash) return no(409, 'One person cannot hold both ' + clash.map(c => ROL.rolByCode(c).label).join(' and ') + '.');
  const mine = activeCodes(open.filter(a => a.uid === target.uid), now);
  try { mergeRoleClaims(target.claims, mine.concat(code)); } catch (_) { return no(409, 'This login cannot carry another role.'); }
  return { ok: true };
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
    if (!record.closing && !open.some(a => a.code === 'own' && a.uid !== record.uid && isActive(a, now))) return no(409, 'The last Owner cannot be removed.');
  } else if (self && !ROL.rolHas(me.codes, 'own')) return no(403, 'You may not end your own role.');
  if (!cleanReason(reason)) return no(400, 'Write a reason (' + REASON_MIN + ' to ' + REASON_MAX + ' characters).');
  return { ok: true };
}

// The fields that end a record, or null when nothing is due.
function endFields(a, now) {
  if (!a || a.endedAt !== null) return null;
  if (a.closing) return { to: typeof a.to === 'number' ? Math.min(a.to, now) : now, closing: null, endedAt: now, endedBy: a.closing.by, endReason: a.closing.reason };
  if (typeof a.to === 'number' && a.to <= now) return { endedAt: now, endedBy: 'expiry', endReason: 'End date reached' };
  return null;
}

// The switch: OFF unless ROLES_ENABLED is exactly '1' or 'true' (any case), read on every call.
function rolesEnabled(env) {
  const v = String((env || process.env).ROLES_ENABLED || '').trim().toLowerCase();
  return v === '1' || v === 'true';
}

module.exports = { DAY_MS, COVER_MAX_DAYS, CLAIMS_MAX, isActive, activeCodes, mergeRoleClaims, claimsSize, callerStanding, isSelf, cleanReason, decideGrant, decideRemove, endFields, rolesEnabled };
