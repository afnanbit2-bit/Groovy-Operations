// ── Owner act-as: shared rules (Dec 2026) ────────────────────────────────
// Pure helpers used by netlify/functions/act-as.js and by every function that
// changes a credential or access. Bundled into each function (not an endpoint).
// Plan: hrm/auth-plan.md section 13.
//
// An "acting" ID token is one minted by act-as `start`: a custom token for the
// TARGET's uid carrying the developer claims `actAs` (the owner's uid),
// `actAsExp` (epoch ms, 30 minutes after start) and `actId` (the log document).
// Nothing that could lock the real person out may run on such a token.
// Portal exception (20 Dec 2026, DECISIONS D6b): hrm-session may issue the hrm_gate cookie for an acting token, but
// only with a valid numeric actAsExp in the future and a cookie whose exp is capped at actAsExp.
'use strict';
const OWNER_EMAILS = require('./signup-core.js').OWNER_EMAILS;   // afnan@ and ammar@groovy.op, one list for the repo's functions

const ACT_MS = 30 * 60 * 1000;      // a session is 30 minutes, no extension
const FRESH_S = 120;                // the owner's own sign-in must be at most this old (auth_time)
const BLOCKED_MSG = 'Not available while acting as someone else.';

// Any token that carries either claim is an acting token, expired or not.
function isActing(t) {
  return !!(t && (t.actAs !== undefined || t.actAsExp !== undefined || t.actId !== undefined));
}
function actingExpired(t, nowMs) {
  return isActing(t) && !(Number(t.actAsExp) > nowMs);    // a missing or non-numeric expiry counts as expired
}
// For credential / access functions: a refusal body, or null when the token is not an acting one.
function actAsRefusal(t) {
  return isActing(t) ? { status: 403, error: BLOCKED_MSG } : null;
}
// auth_time is in SECONDS. A sign-in from the future (clock skew beyond a minute) is refused too.
function freshSignIn(t, nowMs) {
  const at = Number(t && t.auth_time);
  if (!isFinite(at) || at <= 0) return false;
  const nowS = nowMs / 1000;
  return at <= nowS + 60 && nowS - at <= FRESH_S;
}
function isOwnerEmail(email) {
  return OWNER_EMAILS.indexOf(String(email || '').toLowerCase()) >= 0;
}
const USERNAME_RE = /^[a-z0-9._]{1,40}$/;

// One row of the picker. Only these fields ever leave the server: no pay, CNIC, bank or contact data is read at all.
function pickRow(id, emp, authUser) {
  const username = String((emp && emp.username) || '').trim().toLowerCase();
  const email = username && USERNAME_RE.test(username) ? username + '@groovy.op' : '';
  return {
    employeeId: id,
    name: String((emp && emp.name) || '').slice(0, 80),
    department: String((emp && emp.department) || '').slice(0, 60),
    designation: String((emp && emp.designation) || '').slice(0, 60),
    grade: String((emp && emp.paygrade) || '').slice(0, 4),
    username,
    hasLogin: !!(email && authUser && !authUser.disabled),
    isOwner: isOwnerEmail(email)
  };
}

module.exports = { OWNER_EMAILS, ACT_MS, FRESH_S, BLOCKED_MSG, USERNAME_RE, isActing, actingExpired, actAsRefusal, freshSignIn, isOwnerEmail, pickRow };
