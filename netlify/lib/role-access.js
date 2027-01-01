// ── Roles, not names, step 3: the role half of a function's own check ────
// Every function keeps its old address list and asks here only when the caller is not on it:
//   if (!OLD_LIST.includes(email) && !(email = await byToken(admin, caller, 'own'))) → refuse
// Both questions take the VERIFIED ID token and answer with the caller's address (what the function stamps), '' = refused.
//   byToken    the codes in the token. A removed role keeps working until the token is refreshed, up to about an hour.
//   byRecords  the token AND the live assignment records: a removed role stops at once. For whatever changes a password,
//              an access or a name, removes data for good, or opens Master Accounts. An unreadable record is a refusal.
// Never by role, whatever the token says: an act-as session, the look-only test login, an outside address, a label.
// A passkey sign-in's token has no address but does carry the codes: Firebase is asked for the address.
// Which codes a check takes: the same as its twin in firestore.rules. Details: docs/claude/roles.md.
'use strict';
const ROL = require('../../js/roles-core.js');
const actas = require('./actas-core.js');
const store = require('./roles-server.js');
const { activeCodes } = require('./roles-server-core.js');

const DOMAIN = '@groovy.op';
const lower = v => String(v == null ? '' : v).trim().toLowerCase();

async function staffAddress(admin, t) {
  const { QA_EMAIL, QA_UID } = require('./bridge-core.js');     // here, not at the top: bridge-core asks this file
  const uid = t.uid || t.sub;
  let email = lower(t.email);
  if (uid === QA_UID) return '';
  if (!email) {
    try { const u = await admin.auth().getUser(uid); email = u.disabled ? '' : lower(u.email); } catch (_) { return ''; }
  }
  return email.endsWith(DOMAIN) && email !== QA_EMAIL ? email : '';
}

async function byToken(admin, t, ...codes) {
  if (!t || actas.isActing(t) || !ROL.rolHas(ROL.rolCodes(t), ...codes)) return '';
  return staffAddress(admin, t);
}

// The codes this login holds RIGHT NOW, from the live assignment records (one query). null = the records could not be read: the caller refuses.
async function liveCodes(admin, t) {
  try {
    const held = store.rows(await store.openQuery(admin.firestore()).where('uid', '==', t.uid || t.sub).get());
    return activeCodes(held, Date.now());
  } catch (e) {
    console.error('role records unreadable', e && e.code ? e.code : 'error');
    return null;
  }
}

async function byRecords(admin, t, ...codes) {
  const email = await byToken(admin, t, ...codes);
  if (!email) return '';
  const live = await liveCodes(admin, t);
  return live && ROL.rolHas(live, ...codes) ? email : '';
}

// Is this verified token the look-only test login? The pinned identity (address AND uid, as the HRM gate pins it); the same pin the gates above refuse.
// For a function that gives it a full READ view and never a write. Not a role and not a name list.
function isLookOnly(t, email) {
  const { QA_EMAIL, QA_UID } = require('./bridge-core.js');     // here, not at the top: bridge-core asks this file
  return !!t && (t.uid || t.sub) === QA_UID && lower(email) === QA_EMAIL && !actas.isActing(t);
}

// The caller's role codes from a VERIFIED token, for a function that is open to every signed-in employee and only WIDENS what it shows by role
// (the role dashboard). `email` is the caller's address as the function already resolved it (a passkey token carries none). Synchronous, token only:
// no record is read. [] for an act-as session, the look-only test login, an outside address, no token; labels never count (rolCodes drops them).
// It is not a gate: nothing here says yes or no to a request, so it is not in the table of tests/roles-access.test.js; its own cases are there too.
function tokenCodes(t, email) {
  const { QA_EMAIL, QA_UID } = require('./bridge-core.js');     // here, not at the top: bridge-core asks this file
  if (!t || actas.isActing(t) || (t.uid || t.sub) === QA_UID) return [];
  const e = lower(email);
  if (!e.endsWith(DOMAIN) || e === QA_EMAIL) return [];
  return ROL.rolCodes(t);
}

// Does this ACCOUNT hold the role? For a target, not a caller: `user` is a fresh Admin SDK user record, whose stored
// claims are kept equal to the assignment records.
function accountHas(user, code) {
  return ROL.rolHas(ROL.rolCodes(user && user.customClaims), code);
}

module.exports = { byToken, byRecords, liveCodes, isLookOnly, accountHas, tokenCodes };
