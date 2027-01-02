// ── QC PIN: shared server logic (Jan 2027) ───────────────────────────────
// Used by netlify/functions/qc-pin.js. Bundled into the function (not an endpoint).
// PINs belong to an EMPLOYEE (roster below, mirror of QCF_ROSTER), not to a login: the two shared department logins (qcteam, packing) are where a
// person signs in, and the stamp names the person: {employeeId, name, role, station, iat, exp}.
// This MIRRORS the pure browser module js/qc-flow.js (section 1 roles, section 7 roster + PIN): same role map, same salted PBKDF2
// (sha256, 32 bytes, hex, 100000 iterations, salt >= 16 chars), same lock rule (5 wrong in 15 min = 15 min lock, 20 wrong in 24 h = manager reset; see LOCK RULE below), same
// record {user,salt,hash,iter,fails,lockedAt} and the same log entry {user,at,result,fails}. js/qc-flow.js is a classic browser
// script that Netlify does not bundle, so this is the minimal mirror; tests/qc-pin-fn.test.js loads both and fails on any drift.
// Nothing here logs, and no PIN or hash is ever put in an error message.
'use strict';
const crypto = require('crypto');

const ITER = 100000;
// THE LOCK RULE (Jan 2027, replaces the 24 h count of commit 328247e8, which locked honest checkers: they type the PIN at every save, hundreds a day).
// A WRONG try is remembered for 24 hours as a timestamp (at most DAY_CAP of them, on the qc_pins record: `tries`, flat numbers). A RIGHT PIN erases nothing; old tries
// just age out. Two limits:
//   SHORT  LOCK_AFTER (6) wrong tries inside SHORT_WINDOW_MS (15 min)  -> locked for SHORT_LOCK_MS (15 min), then free again (lockUntil).
//   DAY    DAY_CAP (25)  wrong tries inside DAY_WINDOW_MS (24 h)       -> locked until a manager resets the PIN (lockUntil null).
// So one PIN can be guessed at most 25 times in any 24 hours by anyone, whoever signs in in between (24 without ever being locked): trying every 4-digit PIN takes over a year,
// every 6-digit PIN over a century. An honest day of 300 saves at 2% typos has about 6 wrong tries; 1000 simulated days x 6 checkers at 2% gave no lockout (tests/qc-pin-sim.test.js).
// 5 in 15 minutes (the first idea) locked honest checkers about once in 1000 checker-days at 2% typos, so the short limit is 6.
const LOCK_AFTER = 6;
const SHORT_WINDOW_MS = 15 * 60 * 1000;
const SHORT_LOCK_MS = 15 * 60 * 1000;
const DAY_WINDOW_MS = 24 * 60 * 60 * 1000;
const DAY_CAP = 25;
const STAMP_TTL_MS = 5 * 60 * 1000;      // a stamp is good for 5 minutes
const MIN_SECRET = 32;

// username -> strongest role. Same people and roles as QCF_PEOPLE in js/qc-flow.js (drift test).
const PEOPLE = Object.freeze({
  haris: 'qc_checker', faizan: 'qc_checker', shahmeer: 'qc_manager', mustafa: 'ops_manager',
  afnan: 'owner', ammar: 'owner', claude: 'viewer', qcteam: 'qc_station', packing: 'packing_station'
});
const MANAGERS = Object.freeze(['qc_manager', 'ops_manager', 'owner']);      // QCF_CLOSE_CHAIN: who resets a PIN
/* ===== QC ROSTER: PLACEHOLDER DATA (same block as QCF_ROSTER in js/qc-flow.js; tests/qc-pin-fn.test.js fails on any difference) ============
   employee id -> {name, role, stations}. The keys are the real employees/{id} document ids. */
// transition: personal logins (same constant as QCF_TRANSITION_PERSONAL in js/qc-flow.js; set to {} in BOTH to remove): the person whose own login it is may also verify under it.
const TRANSITION_PERSONAL = Object.freeze({ 'zCuTdnXxgp0LfQbWZ2d8': 'haris', 'EgngetnoSn4o5lX0o6sa': 'faizan' });
function tp(id, list) { const x = TRANSITION_PERSONAL[id]; return Object.freeze(x ? list.concat([x]) : list); }
const ROSTER = Object.freeze({
  'zCuTdnXxgp0LfQbWZ2d8':   Object.freeze({ name: 'Haris',    role: 'qc_checker', stations: tp('zCuTdnXxgp0LfQbWZ2d8', ['qcteam']) }),
  'rYUYvHOW5d99nCQUTFYI':    Object.freeze({ name: 'Rida',     role: 'qc_checker', stations: Object.freeze(['qcteam']) }),
  '1ATslTw0wPhTANjZXrRo':   Object.freeze({ name: 'Usman',    role: 'qc_checker', stations: Object.freeze(['qcteam']) }),
  'qtfh2MUMV0n0L8elTr4f':Object.freeze({ name: 'Shahmeer', role: 'qc_manager', stations: Object.freeze(['qcteam', 'shahmeer']) }),
  'EgngetnoSn4o5lX0o6sa':  Object.freeze({ name: 'Faizan',   role: 'packing',    stations: tp('EgngetnoSn4o5lX0o6sa', ['packing']) }),
  '23emq8kecqo1G7P7eO68':   Object.freeze({ name: 'Basit',    role: 'packing',    stations: Object.freeze(['packing']) })
});
/* ===== end of the roster ===== */
const EMP_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{2,39}$/;
function employeeOk(id) { return typeof id === 'string' && EMP_ID_RE.test(id) && Object.prototype.hasOwnProperty.call(ROSTER, id); }
function person(id) { return employeeOk(id) ? Object.assign({ employeeId: id }, ROSTER[id]) : null; }
function mayActUnder(id, station) { const p = person(id), k = userKey(station); return !!p && k !== '' && p.stations.indexOf(k) > -1; }

// "haris", "Haris", "haris@groovy.op" -> "haris"; anything else -> ''.
function userKey(user) {
  if (typeof user !== 'string') return '';
  const t = user.trim().toLowerCase(), at = t.indexOf('@');
  const k = at < 0 ? t : (t.slice(at + 1) === 'groovy.op' ? t.slice(0, at) : '');
  return Object.prototype.hasOwnProperty.call(PEOPLE, k) ? k : '';
}
function roleOf(user) { const k = userKey(user); return k ? PEOPLE[k] : null; }
function canRecord(user) { const r = roleOf(user); return r !== null && r !== 'viewer'; }   // may hold a PIN / be a station
function isManager(user) { return MANAGERS.indexOf(roleOf(user)) > -1; }
// Who may set or reset the PIN of the person `employeeId`. Any manager for a checker or a packer. The QC manager's own PIN only the Operations
// Manager or an owner: a QC manager cannot reset themself back in. (Coordinator's pick, 1 Jan 2027.)
function canManagePinOf(caller, employeeId) {
  const p = person(employeeId);
  if (!p || !isManager(caller)) return false;
  if (p.role !== 'qc_manager') return true;
  const r = roleOf(caller);
  return r === 'ops_manager' || r === 'owner';
}

// The `people` action's rows: ONLY {employeeId, displayName, role, station} for the roster people (QC and Packing roles). `station` is the person's home
// login (the first of their stations). Built field by field from the roster block: nothing else can leak into the answer.
function peopleRows() {
  return Object.keys(ROSTER).map(id => ({ employeeId: id, displayName: ROSTER[id].name, role: ROSTER[id].role, station: ROSTER[id].stations[0] }));
}

function formatOk(pin) { return typeof pin === 'string' && /^\d{4,6}$/.test(pin); }
// Finding 8: a PIN anyone would try first. All one digit (0000, 111111), a run up or down that may wrap past 9 to 0 (1234, 4321, 7890, 654321), or a
// pair / triple repeated (1212, 121212, 123123). Same function in js/qc-flow.js (qcfPinObvious; tests/qc-pin-fn.test.js fails on any drift).
const OBVIOUS_PIN_MESSAGE = 'That PIN is too easy to guess (all one digit, a run like 1234 or 4321, or a repeated pair). Choose another.';
function obviousPin(pin) {
  if (!formatOk(pin)) return false;
  const d = pin.split('').map(Number), n = d.length;
  if (d.every(x => x === d[0])) return true;
  const st = (d[1] - d[0] + 10) % 10;
  if ((st === 1 || st === 9) && d.every((x, i) => i === 0 || (x - d[i - 1] + 10) % 10 === st)) return true;
  return [2, 3].some(p => n > p && n % p === 0 && d.every((x, i) => x === d[i % p]));
}
function kdf(pin, salt, iter) {
  return new Promise((res, rej) => crypto.pbkdf2(pin, salt, iter, 32, 'sha256', (e, k) => (e ? rej(new Error('kdf')) : res(k.toString('hex')))));
}
async function hashPin(pin, salt, iter) {
  if (!formatOk(pin)) throw new Error('A PIN is 4 to 6 digits.');
  if (typeof salt !== 'string' || salt.length < 16) throw new Error('The salt must be at least 16 characters.');
  return kdf(pin, salt, iter || ITER);
}
// Constant-time compare of two hex strings. Different lengths are a plain false (the length is not a secret).
function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || !a) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

async function newRecord(employeeId, pin) {
  if (!employeeOk(employeeId)) throw new Error('This person is not on the QC list, so cannot hold a QC PIN.');
  const salt = crypto.randomBytes(16).toString('hex');
  return { employeeId, salt, hash: await hashPin(pin, salt), iter: ITER, fails: 0, lockedAt: null, lockUntil: null, tries: [] };
}
const whole = v => typeof v === 'number' && isFinite(v) && Math.floor(v) === v;

// PIN lock clamp (review 7, C2): a request is judged at ITS OWN start time, but the database commits requests in another order, so a try stamped LATER than this request may
// already be on the record. Dropping such a try as "from the future" let parallel guesses beat the lock. The request time is raised to the newest try on record, so no recorded
// try is ever dropped. Same function in js/qc-flow.js (_qcfPinClamp).
function clampAt(record, at) {
  let m = at;
  const r = record !== null && typeof record === 'object' ? record : {};
  (Array.isArray(r.tries) ? r.tries : []).concat([r.failAt, r.lockedAt]).forEach(x => { if (whole(x) && x > m) m = x; });
  return m;
}
// The rule, pure and synchronous. `right`: did the typed PIN match. -> {ok, result:'ok'|'wrong'|'locked', record}. Same rule as qcfPinJudge in js/qc-flow.js.
// A locked record refuses even the right PIN and counts nothing. A timed lock that has run out is cleared first (the tries stay). A record from the first rule
// (fails + failAt, no tries list) is read as `fails` tries at failAt; an old lockedAt with no lockUntil stays a lock a manager must reset.
function judge(record, right, at0, lim) {
  const limit = lim === undefined ? LOCK_AFTER : lim;
  const at = clampAt(record, at0);
  let r = record;
  if (r.lockedAt !== null && r.lockedAt !== undefined) {
    if (whole(r.lockUntil) && at >= r.lockUntil) r = Object.assign({}, r, { lockedAt: null, lockUntil: null });
    else return { ok: false, result: 'locked', record };
  }
  if (right) return { ok: true, result: 'ok', record: Object.assign({}, r) };   // a right PIN erases no wrong tries
  let t = Array.isArray(r.tries) ? r.tries.filter(whole) : (whole(r.fails) && r.fails > 0 && whole(r.failAt) ? new Array(Math.min(r.fails, DAY_CAP)).fill(r.failAt) : []);
  t = t.filter(x => at - x < DAY_WINDOW_MS && x <= at).concat([at]).slice(-DAY_CAP);
  const short = t.filter(x => at - x < SHORT_WINDOW_MS).length;
  const next = Object.assign({}, r, { tries: t, fails: t.length, failAt: at });
  if (t.length >= DAY_CAP) return { ok: false, result: 'locked', record: Object.assign(next, { lockedAt: at, lockUntil: null }) };
  if (short >= limit) return { ok: false, result: 'locked', record: Object.assign(next, { lockedAt: at, lockUntil: at + SHORT_LOCK_MS }) };
  return { ok: false, result: 'wrong', record: next };
}
// How many more wrong tries the person has before a lock: the fewer of "6 inside 15 minutes" and "25 inside 24 hours". Counts only the tries on the record; it says nothing about the PIN itself.
function triesLeft(record, at0) {
  const at = clampAt(record, at0);
  const t = record && Array.isArray(record.tries) ? record.tries.filter(x => whole(x) && x <= at) : [];
  const short = t.filter(x => at - x < SHORT_WINDOW_MS).length, day = t.filter(x => at - x < DAY_WINDOW_MS).length;
  return Math.max(0, Math.min(LOCK_AFTER - short, DAY_CAP - day));
}
// -> {ok, result:'ok'|'wrong'|'locked'|'no_pin', record, log:{employeeId,at,result,fails}}. Same rules as qcfPinCheck.
async function checkPin(record, pin, at0, lim) {
  const r = record !== null && typeof record === 'object' ? record : null;
  const at = clampAt(r, at0);
  const out = (result, rec, ok) => ({ ok: ok === true, result, record: rec, log: { employeeId: rec ? rec.employeeId : '', at, result, fails: rec ? rec.fails : 0 } });
  if (!r || typeof r.hash !== 'string' || !r.hash) return out('no_pin', r);
  const locked = r.lockedAt !== null && r.lockedAt !== undefined && !(whole(r.lockUntil) && at >= r.lockUntil);
  if (locked) return out('locked', r);
  let h = '';
  try { h = await hashPin(pin, r.salt, r.iter); } catch (_) { h = ''; }
  const j = judge(r, !!h && same(h, r.hash), at, lim);
  return out(j.result, j.record, j.ok);
}
// Reset: the lock and the count clear and the PIN is blanked (the person then has no PIN until a manager sets one).
function resetRecord(record) { return Object.assign({}, record, { hash: '', fails: 0, lockedAt: null, lockUntil: null, tries: [] }); }

// ── The stamp: base64url(JSON) + '.' + base64url(HMAC-SHA256) ─────────────
const b64 = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
// The stamp key. DERIVED: HMAC-SHA256(key = the server pepper from netlify/lib/signup-server.js, msg = 'qc-pin-stamp-v1'), hex, so no new
// env var is needed. QC_PIN_STAMP_SECRET (>= 32 chars) is an optional override; a shorter one is ignored (the derived key is used).
// PIN HASHES never use this key or the pepper (per-person random salt only, see newRecord), so rotating the service account
// (which changes the pepper) invalidates open 5-minute stamps only and never a PIN.
const STAMP_MSG = 'qc-pin-stamp-v1';
function stampKey(pepper, override) {
  if (typeof override === 'string' && override.length >= MIN_SECRET) return override;
  if (typeof pepper !== 'string' || !pepper) return '';
  return crypto.createHmac('sha256', pepper).update(STAMP_MSG).digest('hex');
}
function secretOk(secret) { return typeof secret === 'string' && secret.length >= MIN_SECRET; }
function mac(part, secret) { return crypto.createHmac('sha256', secret).update(part).digest(); }
// payload: {employeeId, name, role, station, iat, exp} (epoch ms). Throws if the secret is missing or short (the function answers 500, no detail).
function signStamp(payload, secret) {
  if (!secretOk(secret)) throw new Error('stamp secret');
  const part = b64(JSON.stringify({ employeeId: payload.employeeId, name: payload.name, role: payload.role, station: payload.station, iat: payload.iat, exp: payload.exp }));
  return part + '.' + b64(mac(part, secret));
}
// -> the payload, or null (malformed, wrong signature, expired, or not yet valid). Constant-time signature compare.
function verifyStamp(stamp, secret, nowMs) {
  if (!secretOk(secret) || typeof stamp !== 'string' || stamp.length > 1024) return null;
  const i = stamp.indexOf('.');
  if (i < 1 || stamp.indexOf('.', i + 1) >= 0) return null;
  const part = stamp.slice(0, i), sig = stamp.slice(i + 1);
  const want = b64(mac(part, secret));
  if (!same(sig, want)) return null;
  let p;
  try { p = JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')); } catch (_) { return null; }
  if (!p || typeof p !== 'object' || typeof p.employeeId !== 'string' || !whole(p.iat) || !whole(p.exp)) return null;
  if (!(p.exp > nowMs) || p.iat > nowMs + 60000) return null;
  return p;
}

module.exports = { clampAt, ITER, LOCK_AFTER, triesLeft, SHORT_WINDOW_MS, SHORT_LOCK_MS, DAY_WINDOW_MS, DAY_CAP, judge, OBVIOUS_PIN_MESSAGE, obviousPin, STAMP_TTL_MS, PEOPLE, MANAGERS, ROSTER, TRANSITION_PERSONAL, employeeOk, person, mayActUnder, userKey, roleOf, canRecord, isManager, canManagePinOf, peopleRows, formatOk,
  hashPin, kdf, same, newRecord, checkPin, resetRecord, secretOk, stampKey, signStamp, verifyStamp };
