// ── Employee self sign-up: the pure core (Dec 2026) ──────────────────────
// Everything here is a plain function with no Firebase, no network and no
// clock of its own, so tests/signup-core.test.js can exercise it directly.
// Used by signup-request.js, signup-admin.js and signup-activate.js
// (netlify/functions) through netlify/lib/signup-server.js.
//
// Plan: hrm/auth-plan.md sections 3.2, 9, 19 and 20. NOTHING in this file
// logs, and nothing returns a personal value it was given.
'use strict';
const crypto = require('crypto');
const { isLegacyLoginUsername, LEGACY_LOGIN_USERNAMES } = require('./legacy-logins');

// Mirrors firestore.rules isOwner() and admin-reset-password.js OWNER_EMAILS.
const OWNER_EMAILS = ['afnan@groovy.op', 'ammar@groovy.op'];

// Usernames that exist today (js/auth.js USER_DEFS, 16 accounts) plus words
// nobody may take. A person's username is immutable and is the key that old
// documents compare against (uzaib), so a new account must never collide.
// tests/signup-core.test.js fails if USER_DEFS grows a name that is not here.
const RESERVED_USERNAMES = [
  'afnan', 'ammar', 'mustafa', 'arfat', 'raees', 'haris', 'abbas', 'waqas',
  'asghar', 'zohaib', 'uzaib', 'faizan', 'umair', 'daniyal', 'sami', 'saim',
  'claude',
  // the two shared QC-flow station logins (1 Jan 2027; js/auth.js USER_DEFS): nobody may sign up under these names
  'qcteam', 'packing',
  // the four external Project Denim logins (real Babar Enterprise addresses, not @groovy.op; reserved so no sign-up can take their username) (js/pdv2-roles.js)
  'babar', 'takhlique', 'denim_accounts', 'denim_restock',
  // never a person
  'admin', 'administrator', 'root', 'owner', 'hr', 'groovy', 'operations',
  'support', 'system', 'test', 'qa', 'null', 'undefined', 'api', 'staff'
];

// The roles HR may give a new account at approval. These are the real
// USER_DEFS roles that describe ordinary staff. owner, manager and every
// scoped lead role are NOT here: those are decided by hand, never by a
// sign-up queue. `worker` is the default.
const ROLE_TEMPLATES = {
  worker: { label: 'Worker' },
  viewer: { label: 'Viewer' },
  store: { label: 'Store' },
  packing: { label: 'Packing' },
  fulfillment: { label: 'Fulfilment' }
};
const DEFAULT_ROLE = 'worker';

// ── Activation code: HR-dddd-cc ──────────────────────────────────────────
// Group one: 4 digits from 2-9. Group two: 2 symbols from the 31-symbol set
// (2-9 plus A-Z without I, L, O). 8^4 x 31^2 = 3,936,256 codes (plan s.20).
const CODE_DIGITS = '23456789';
const CODE_SYMBOLS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_RE = /^HR-[0-9]{4}-[A-Z0-9]{2}$/;
// How long an activation code works: 48 hours (17 Dec 2026, Ammar; was 24). Used by signup-admin when it issues
// or regenerates a code; signup-activate only compares against the stored expiresAt.
const CODE_TTL_MS = 48 * 60 * 60 * 1000;

function generateCode(randomInt) {
  const rnd = randomInt || crypto.randomInt;   // CSPRNG, never Math.random
  let a = '', b = '';
  for (let i = 0; i < 4; i++) a += CODE_DIGITS[rnd(CODE_DIGITS.length)];
  for (let i = 0; i < 2; i++) b += CODE_SYMBOLS[rnd(CODE_SYMBOLS.length)];
  return 'HR-' + a + '-' + b;
}

// Lenient input -> canonical HR-dddd-cc, or '' when the input is not a
// complete code. Uppercase, ignore every character that is not A-Z/0-9,
// drop a leading HR, then 4 digits and 2 letters-or-digits (characters that
// fit neither slot are skipped, exactly as the screen does). The same rule
// the activation screen applies while typing (js/auth.js authNormCode).
function normaliseCode(input) {
  let r = String(input == null ? '' : input).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (r.indexOf('HR') === 0) r = r.slice(2);
  let d = '', l = '';
  for (let i = 0; i < r.length; i++) {
    const c = r.charAt(i);
    if (d.length < 4) { if (/[0-9]/.test(c)) d += c; }
    else if (l.length < 2) { if (/[A-Z0-9]/.test(c)) l += c; }
  }
  const out = 'HR-' + d + '-' + l;
  return CODE_RE.test(out) ? out : '';
}

// Two hashes of the CANONICAL code, both keyed with a server-only pepper so
// a leaked database cannot be brute-forced (the whole space is only 3.9M).
//   lookup  : unsalted, so signup-activate can find the request by code alone.
//   verify  : per-code random salt, the one that is actually compared.
function lookupHash(code, pepper) {
  return crypto.createHmac('sha256', pepper).update('lookup:' + code).digest('hex');
}
function verifyHash(code, salt, pepper) {
  return crypto.createHmac('sha256', pepper).update('verify:' + salt + ':' + code).digest('hex');
}
function newSalt() { return crypto.randomBytes(16).toString('hex'); }
function safeEqualHex(a, b) {
  const x = Buffer.from(String(a || ''), 'hex'), y = Buffer.from(String(b || ''), 'hex');
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
}
// A one-way key for a throttle counter or a "same person" key, so the
// throttle collection never holds an IP, a machine id or a CNIC in the clear.
function keyHash(label, value, pepper) {
  return crypto.createHmac('sha256', pepper).update(label + ':' + String(value)).digest('hex').slice(0, 40);
}

// ── Field validation ─────────────────────────────────────────────────────
function cleanName(v) {
  const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  if (s.length < 2 || s.length > 80) return null;
  if (/[<>]/.test(s) || /[\u0000-\u001f]/.test(s)) return null;
  return s;
}
function cleanMachineId(v) {
  const s = String(v == null ? '' : v).trim();
  return /^[0-9]{1,6}$/.test(s) ? s : null;
}
function cleanCnicLast6(v) {
  const s = String(v == null ? '' : v).trim();
  return /^[0-9]{6}$/.test(s) ? s : null;
}
// Pakistani mobile: 03xx xxxxxxx, 03xxxxxxxxx, +92 3xx xxxxxxx, 0092..., 92...
// Canonical: 03xxxxxxxxx (11 digits). null when it is not one.
function normalisePhone(v) {
  let s = String(v == null ? '' : v).replace(/[\s\-().]/g, '');
  if (!/^\+?[0-9]+$/.test(s)) return null;
  s = s.replace(/^\+/, '');
  if (s.indexOf('0092') === 0) s = s.slice(4);
  else if (s.indexOf('92') === 0 && s.length === 12) s = s.slice(2);
  else if (s.indexOf('0') === 0 && s.length === 11) s = s.slice(1);
  return /^3[0-9]{9}$/.test(s) ? '0' + s : null;
}

// HR types the username at approval (plan s.19): 3 to 20 characters,
// lowercase letters, digits, dot, underscore. Returns an error string or ''.
function usernameError(v) {
  const s = typeof v === 'string' ? v : '';
  if (s.length < 3 || s.length > 20) return 'Username must be 3 to 20 characters.';
  if (!/^[a-z0-9._]+$/.test(s)) return 'Use lowercase letters, digits, dot or underscore only.';
  if (RESERVED_USERNAMES.indexOf(s.toLowerCase()) >= 0) return 'That username is reserved.';
  return '';
}

// ── Matching a request to an employee (server side, never shown) ─────────
function digitsOnly(v) { return String(v == null ? '' : v).replace(/[^0-9]/g, ''); }
function nameTokens(v) {
  return String(v || '').toLowerCase().replace(/[^a-z\u0600-\u06ff\s]/g, ' ').split(/\s+/).filter(t => t.length >= 2);
}
function nameDiffers(a, b) {
  const x = nameTokens(a), y = nameTokens(b);
  if (!x.length || !y.length) return false;           // nothing to compare is not a difference
  return !x.some(t => y.indexOf(t) >= 0);
}
function isActiveEmployee(e) { return !!e && e.status !== 'inactive'; }
function phoneSame(empPhone, mobileCanon) {
  const p = normalisePhone(empPhone);
  if (p) return p === mobileCanon;
  const d = digitsOnly(empPhone);
  return d.length >= 10 && d.slice(-10) === mobileCanon.slice(-10);
}
// Does this employee already have a login? True only when (1) a user_accounts doc carries their id, or (2) their
// `username` is one of the legacy USER_DEFS logins. A pre-filled `username` with neither is NOT a login (25 live
// employees carry one without any account), so it must never block sign-up, approval or activation.
function employeeHasLogin(empId, empData, accountEmployeeIds) {
  if (accountEmployeeIds && accountEmployeeIds.has(empId)) return true;
  return isLegacyLoginUsername(empData && empData.username);
}

// ── Who has a login, for the owners' read-only Logins list (Dec 2026) ─────────────────────────────────────
// accountDocs / empDocs: [{id, data}]. Returns {logins, noLogin}. ONLY these fields leave the server: names, usernames, ids,
// machine id, department, role, dates and a status. Never CNIC, phone, bank, salary or anything else on the employee record.
// Built-in logins are the usernames in legacy-logins.js; their display name comes from the employee whose `username` equals
// it, and their role is not known server side (USER_DEFS lives in js/auth.js), so role stays ''. Status is only reported
// when user_accounts really carries one ('active' is the only value signup-activate.js writes).
const lowerStr = v => String(v == null ? '' : v).trim().toLowerCase();
const plain = v => (v == null || typeof v === 'object' ? '' : String(v));
function loginEmpFields(id, e) {
  e = e || {};
  return { employeeId: e && id ? id : '', name: plain(e.name), machineId: plain(e.k40UserId), department: plain(e.department) };
}
// The plain reason an employee is blocked: {source:'signup', username, createdAt} | {source:'builtin', username} | null.
function loginReasonFor(empId, empData, acctDocs) {
  const a = (acctDocs || []).filter(d => d.data && d.data.employeeId === empId)
    .sort((x, y) => (Number(x.data.createdAt) || 0) - (Number(y.data.createdAt) || 0))[0];
  if (a) return { source: 'signup', username: plain(a.data.username), createdAt: Number(a.data.createdAt) || null };
  if (isLegacyLoginUsername(empData && empData.username)) return { source: 'builtin', username: lowerStr(empData.username), createdAt: null };
  return null;
}
function buildLogins(accountDocs, empDocs) {
  accountDocs = accountDocs || []; empDocs = empDocs || [];
  const empById = {}, empByUser = {};
  empDocs.forEach(e => {
    empById[e.id] = e.data || {};
    const u = lowerStr(e.data && e.data.username);
    if (u && !(u in empByUser)) empByUser[u] = e.id;
  });
  const accEmp = new Set(), accUser = new Set();
  const logins = [];
  accountDocs.forEach(d => {
    const a = d.data || {};
    if (a.employeeId) accEmp.add(a.employeeId);
    if (a.username) accUser.add(lowerStr(a.username));
    const f = loginEmpFields(a.employeeId && empById[a.employeeId] ? a.employeeId : '', empById[a.employeeId]);
    logins.push({
      source: 'signup', username: plain(a.username), name: f.name, employeeId: f.employeeId, machineId: f.machineId || plain(a.k40Id),
      department: f.department, role: plain(a.role), createdAt: Number(a.createdAt) || null, status: plain(a.status)
    });
  });
  logins.sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
  const built = LEGACY_LOGIN_USERNAMES.map(u => {
    const id = empByUser[u] || '';
    const f = loginEmpFields(id, empById[id]);
    return { source: 'builtin', username: u, name: f.name, employeeId: f.employeeId, machineId: f.machineId, department: f.department, role: '', createdAt: null, status: '' };
  });
  const noLogin = [];
  empDocs.forEach(e => {
    const x = e.data || {};
    if (!isActiveEmployee(x) || accEmp.has(e.id) || isLegacyLoginUsername(x.username)) return;
    const u = lowerStr(x.username);
    noLogin.push({
      employeeId: e.id, name: plain(x.name), machineId: plain(x.k40UserId), department: plain(x.department),
      joinDate: typeof x.joinDate === 'string' ? x.joinDate : '', usernamePrefilled: !!u && !accUser.has(u)
    });
  });
  noLogin.sort((a, b) => a.name.localeCompare(b.name));
  return { logins: logins.concat(built), noLogin };
}
// candidates: [{id, data}] employees whose machine id equals the request's.
// accountEmployeeIds: a Set of employee ids that already have a login.
// Returns ONLY the flags HR sees. Primary identity = machine id + CNIC last 6;
// phone confirms it. A phone that differs still surfaces the employee, flagged.
function matchFlags(req, candidates, accountEmployeeIds) {
  const act = (candidates || []).filter(c => isActiveEmployee(c.data));
  const byCnic = act.filter(c => digitsOnly(c.data.cnic).slice(-6) === req.cnicLast6);
  const full = byCnic.filter(c => phoneSame(c.data.phone, req.mobile));
  const chosen = full.length ? full : byCnic;
  const ids = chosen.map(c => c.id);
  const has = accountEmployeeIds || new Set();
  return {
    matchedEmployeeIds: ids,
    ambiguous: ids.length > 1,
    alreadyHasLogin: chosen.some(c => employeeHasLogin(c.id, c.data, has)),
    nameDiffers: chosen.length > 0 && chosen.every(c => nameDiffers(req.name, c.data.name)),
    phoneDiffers: chosen.length > 0 && full.length === 0
  };
}

// ── Where the code goes (17 Dec 2026) ────────────────────────────────────
// The owner hands the code over to the number HR ALREADY HAS on the employee record, never to a number typed
// into the public form (anyone could type someone else's). sendToHint returns only that on-file number, masked
// to its last 4 digits ('*******4567'), or '' when the record has none. The form's own mobile is used for the
// match flags and nothing else, and is never returned.
function maskPhone(v) {
  const d = digitsOnly(v);
  if (d.length < 4) return '';
  return '*'.repeat(Math.max(3, d.length - 4)) + d.slice(-4);
}
function sendToHint(employee) { return employee && typeof employee === 'object' ? maskPhone(employee.phone) : ''; }

// The employee record's own `username` is the link the rules and the HR screens use (employees.username equals the
// sign-in name). 'set' = empty, safe to write; 'same' = already this username; 'conflict' = a DIFFERENT non-empty
// username, which is never overwritten (the owner is told instead).
function usernameLink(employee, username) {
  const cur = String(employee && employee.username != null ? employee.username : '').trim().toLowerCase();
  if (!cur) return 'set';
  return cur === String(username || '').trim().toLowerCase() ? 'same' : 'conflict';
}

// The custom claims a new account carries (plan 3.1). Kept far under 1000 bytes.
function buildClaims(role, empId, k40) {
  const c = { role: String(role), empId: String(empId), k40: String(k40 == null ? '' : k40) };
  if (Buffer.byteLength(JSON.stringify(c)) > 900) throw new Error('claims too large');
  return c;
}

// The caller's address as Netlify reports it. Never trusted for anything but
// a throttle; a missing value falls into one shared bucket (so it throttles).
function clientIp(event) {
  const h = (event && event.headers) || {};
  const get = k => { const v = h[k] || h[k.toLowerCase()]; return v ? String(v) : ''; };
  const direct = get('x-nf-client-connection-ip');
  if (direct) return direct.trim();
  const xf = get('x-forwarded-for');
  return xf ? xf.split(',')[0].trim() : 'unknown';
}

module.exports = {
  OWNER_EMAILS, RESERVED_USERNAMES, ROLE_TEMPLATES, DEFAULT_ROLE,
  CODE_DIGITS, CODE_SYMBOLS, CODE_RE, CODE_TTL_MS,
  maskPhone, sendToHint, usernameLink,
  generateCode, normaliseCode, lookupHash, verifyHash, newSalt, safeEqualHex, keyHash,
  cleanName, cleanMachineId, cleanCnicLast6, normalisePhone, usernameError,
  digitsOnly, nameDiffers, isActiveEmployee, matchFlags, employeeHasLogin, loginReasonFor, buildLogins, buildClaims, clientIp
};
