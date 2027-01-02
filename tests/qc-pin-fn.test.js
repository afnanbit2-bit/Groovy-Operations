/* QC PIN server function (Jan 2027): netlify/functions/qc-pin.js + netlify/lib/qc-pin-core.js.
   In-memory Firestore + Auth behind a stubbed firebase-admin (tests/signup-stub.js). NOT run against live Firebase.
   Also proves the lib mirrors js/qc-flow.js (roles, hash, lock) so the browser logic and the server cannot drift. */
'use strict';
const Module = require('module');
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');
const harness = require('./harness');
const { suite } = harness;
const stub = require('./signup-stub');
const core = require('../netlify/lib/qc-pin-core.js');

const J = JSON.stringify;
function loadFresh(rel) {
  const abs = path.resolve(__dirname, rel);
  delete require.cache[abs];
  try { return require(abs); } finally { delete require.cache[abs]; }
}

module.exports = async function () {
  const env = stub.make();
  const orig = Module._load;
  Module._load = function (req) { return req === 'firebase-admin' ? env.fake : orig.apply(this, arguments); };
  const oe = console.error; const errs = [];
  console.error = (...a) => { errs.push(a.map(String).join(' ')); };
  try { return await body(env, errs); } finally { Module._load = orig; console.error = oe; }
};

async function body(env, errs) {
  const s = suite('qc-pin-fn');
  const fresh = Math.floor(Date.now() / 1000);
  const OVERRIDE = 'test-only-secret-0123456789abcdefghij';
  process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"demo-test","private_key":"not-a-real-key"}';
  delete process.env.QC_PIN_STAMP_SECRET;
  delete process.env.SIGNUP_CODE_PEPPER;
  const srvLib = require('../netlify/lib/signup-server.js');
  const SECRET = core.stampKey(srvLib.pepper());          // the DERIVED key: no env var needed

  const T = env.tokens;
  const byUid = {};
  const add = (name, uid, email) => { T[name] = email ? { uid, email, auth_time: fresh } : { uid, auth_time: fresh }; if (email) { byUid[uid] = { uid, email }; } };
  add('haris', 'U-HA', 'haris@groovy.op'); add('faizan', 'U-FA', 'Faizan@groovy.op'); add('shahmeer', 'U-SH', 'shahmeer@groovy.op');
  add('mustafa', 'U-MU', 'mustafa@groovy.op'); add('afnan', 'U-AF', 'afnan@groovy.op'); add('claude', 'U-CL', 'claude@groovy.op');
  add('arfat', 'U-AR', 'arfat@groovy.op'); add('qcteam', 'U-QT', 'qcteam@groovy.op'); add('packing', 'U-PK', 'packing@groovy.op'); add('outsider', 'U-OU', 'haris@example.com');
  add('haris-passkey', 'U-HA2', null); byUid['U-HA2'] = { uid: 'U-HA2', email: 'packing@groovy.op' };
  T['acting'] = { uid: 'U-FA', email: 'haris@groovy.op', auth_time: fresh, actAs: 'U-AF', actAsExp: Date.now() + 600000, actId: 'L' };
  env.auth.getUser = async uid => { if (!byUid[uid]) throw new Error('nf'); return byUid[uid]; };

  const F = loadFresh('../netlify/functions/qc-pin.js').handler;
  const post = (tok, b) => F({ httpMethod: 'POST', headers: { 'x-nf-client-connection-ip': '203.0.113.7' }, body: J(Object.assign({ idToken: tok }, b)) })
    .then(r => ({ code: r.statusCode, body: JSON.parse(r.body), raw: r.body }));
  const rec = p => env.cols.qc_pins && env.cols.qc_pins[p];
  const logRows = () => Object.values(env.cols.qc_pin_log || {});
  const everything = [];   // every response body, for the "no PIN anywhere" check
  const P = async (tok, b) => { const r = await post(tok, b); everything.push(r.raw); return r; };

  const E = { haris: 'zCuTdnXxgp0LfQbWZ2d8', faizan: 'EgngetnoSn4o5lX0o6sa', shahmeer: 'qtfh2MUMV0n0L8elTr4f', basit: '23emq8kecqo1G7P7eO68', rida: 'rYUYvHOW5d99nCQUTFYI', arfat: 'EMP-999', claude: 'EMP-998', mustafa: 'EMP-997', afnan: 'EMP-996' };
  const PIN = '907314', BAD = '135792', NEW = '246801';

  s.section('function shape (guard: tests/netlify-modern.test.js)');
  const src = fs.readFileSync(path.join(__dirname, '..', 'netlify', 'functions', 'qc-pin.js'), 'utf8');
  s.ok('const handler = async function (event) and the two fn-modern lines, no exports.handler', /^const handler = async function \(event\)/m.test(src) && !/exports\.handler\s*=/.test(src) && /^const \{ modern \} = require\("\.\.\/lib\/fn-modern\.js"\);\nexports\.default = modern\(exports, handler\);\s*$/m.test(src));
  s.ok('no credentials in code: secret only via process.env', !/QC_PIN_STAMP_SECRET\s*=\s*['"]/.test(src) && /process\.env\.QC_PIN_STAMP_SECRET/.test(src));

  s.section('who may call');
  let r = await P('nobody-token', { action: 'status' });
  s.eq('a bad token is 401', r.code, 401);
  r = await post('haris', { action: 'nope', employeeId: E.faizan });
  s.eq('an unknown action is 400', r.code, 400);
  s.eq('a stranger (arfat) is 403', (await P('arfat', { action: 'verify', employeeId: E.faizan, pin: PIN })).code, 403);
  s.eq('an outside-domain email is 403', (await P('outsider', { action: 'verify', employeeId: E.faizan, pin: PIN })).code, 403);
  s.eq('the view-only QA account is 403', (await P('claude', { action: 'verify', employeeId: E.faizan, pin: PIN })).code, 403);
  s.eq('Haris on his personal login cannot verify Faizan (he does not work under it): 403', (await P('haris', { action: 'verify', employeeId: E.faizan, pin: PIN })).code, 403);
  s.eq('Haris on the Packing Team login is 403 (he works under QC Team)', (await P('packing', { action: 'verify', employeeId: E.haris, pin: PIN })).code, 403);
  s.eq('an acting (act-as) token is 403', (await P('acting', { action: 'verify', employeeId: E.faizan, pin: PIN })).code, 403);
  s.eq('a passkey session (no email in the token) resolves through the Admin SDK and is allowed in', (await P('haris-passkey', { action: 'verify', employeeId: E.faizan, pin: PIN })).code, 409);
  s.eq('GET is 405', (await F({ httpMethod: 'GET', headers: {}, body: '' })).statusCode, 405);
  s.eq('nothing was written by the refusals', env.count('qc_pins') + env.count('qc_pin_log'), 1 /* only the passkey call's no_pin log */);

  s.section('set / reset: managers only');
  s.eq('a checker cannot set a PIN', (await P('haris', { action: 'set', employeeId: E.faizan, pin: PIN })).code, 403);
  s.eq('a checker cannot set their own PIN', (await P('faizan', { action: 'set', employeeId: E.faizan, pin: PIN })).code, 403);
  s.eq('a checker cannot reset', (await P('haris', { action: 'reset', employeeId: E.faizan })).code, 403);
  s.eq('a checker cannot read status', (await P('haris', { action: 'status' })).code, 403);
  s.ok('no record exists yet', !rec(E.faizan));
  s.eq('a PIN must be 4 to 6 digits (3 digits)', (await P('shahmeer', { action: 'set', employeeId: E.faizan, pin: '123' })).code, 400);
  s.eq('a PIN must be 4 to 6 digits (7 digits)', (await P('shahmeer', { action: 'set', employeeId: E.faizan, pin: '1234567' })).code, 400);
  for (const p of ['0000', '1234', '4321', '1111', '123456', '7890', '1212']) s.ok('an obvious PIN is refused on set: ' + p, (await P('shahmeer', { action: 'set', employeeId: E.faizan, pin: p })).code === 400 && /too easy to guess/.test((await P('shahmeer', { action: 'set', employeeId: E.faizan, pin: p })).raw));
  s.eq('a PIN must be digits', (await P('shahmeer', { action: 'set', employeeId: E.faizan, pin: '12ab' })).code, 400);
  s.eq('a number is not a PIN string', (await P('shahmeer', { action: 'set', employeeId: E.faizan, pin: 123456 })).code, 400);
  s.eq('the view-only account holds no PIN', (await P('shahmeer', { action: 'set', employeeId: E.claude, pin: PIN })).code, 400);
  s.eq('a stranger holds no PIN', (await P('shahmeer', { action: 'set', employeeId: E.arfat, pin: PIN })).code, 400);
  s.eq('the QC manager sets a checker PIN', (await P('shahmeer', { action: 'set', employeeId: E.faizan, pin: PIN })).code, 200);
  const r1 = rec(E.faizan);
  s.ok('stored: salted PBKDF2 record, not the PIN', r1.hash.length === 64 && r1.salt.length >= 16 && r1.iter === 100000 && r1.fails === 0 && r1.lockedAt === null && r1.employeeId === E.faizan && J(r1).indexOf(PIN) < 0);
  s.eq('the QC manager cannot set their own PIN (Claude\'s pick: ops manager or owner does)', (await P('shahmeer', { action: 'set', employeeId: E.shahmeer, pin: PIN })).code, 403);
  s.eq('the QC manager cannot reset the QC manager', (await P('shahmeer', { action: 'reset', employeeId: E.shahmeer })).code, 403);
  s.eq('an owner is not on the roster (nobody holds an owner PIN here): 400', (await P('shahmeer', { action: 'set', employeeId: E.afnan, pin: PIN })).code, 400);
  s.eq('the ops manager sets the QC manager PIN', (await P('mustafa', { action: 'set', employeeId: E.shahmeer, pin: PIN })).code, 200);
  s.eq('an owner sets the QC manager PIN too, and a packer\'s', (await P('afnan', { action: 'set', employeeId: E.shahmeer, pin: PIN })).code === 200 && (await P('afnan', { action: 'set', employeeId: E.basit, pin: PIN })).code === 200, true);
  s.eq('a person who is not on the roster (the ops manager) holds no PIN: 400', (await P('afnan', { action: 'set', employeeId: E.mustafa, pin: PIN })).code, 400);
  s.eq('reset with no record is 404', (await P('shahmeer', { action: 'reset', employeeId: E.haris })).code, 404);
  s.eq('set again replaces the salt', (await P('shahmeer', { action: 'set', employeeId: E.faizan, pin: PIN })).code === 200 && rec(E.faizan).salt !== r1.salt, true);

  s.section('verify: right PIN, wrong PIN, lock');
  r = await P('packing', { action: 'verify', employeeId: E.faizan, pin: PIN });
  s.ok('the right PIN returns a stamp', r.code === 200 && typeof r.body.stamp === 'string');
  const stamp = r.body.stamp;
  const now = Date.now();
  const sp = core.verifyStamp(stamp, SECRET, now);
  s.ok('the stamp verifies and carries {employeeId, name, role, station, iat, exp}', sp && sp.employeeId === E.faizan && sp.name === 'Faizan' && sp.role === 'packing' && sp.station === 'packing' && sp.exp - sp.iat === 5 * 60 * 1000 && Object.keys(sp).length === 6, J(sp));
  r = await P('packing', { action: 'verify', employeeId: E.faizan, pin: BAD });
  s.eq('a wrong PIN is 401', r.code, 401);
  s.ok('… and says how many tries are left before the 6-in-15-minutes lock (5 after the first), and nothing else about the record', r.body.code === 'wrong' && r.body.triesLeft === 5 && !('lockedUntil' in r.body) && !/hash|salt|fails|tries"/.test(r.raw), J(r.body));
  s.eq('… and counts one', rec(E.faizan).fails, 1);
  r = await P('packing', { action: 'verify', employeeId: E.faizan, pin: PIN });
  s.ok('a right PIN does NOT clear the count of wrong tries (finding 8: the lock cannot be stretched by sign-ins)', r.code === 200 && rec(E.faizan).fails === 1);
  s.eq('a malformed PIN is a wrong try, not an error', (await P('packing', { action: 'verify', employeeId: E.faizan, pin: 'x' })).code, 401);
  s.eq('… the malformed try counts too (2 so far)', rec(E.faizan).fails, 2);
  for (let i = 0; i < 2; i++) await P('packing', { action: 'verify', employeeId: E.faizan, pin: BAD });
  s.eq('four wrong tries (one of them before a right PIN): not locked', rec(E.faizan).lockedAt, null);
  s.ok('the right PIN in between still works while the count is 4', (await P('packing', { action: 'verify', employeeId: E.faizan, pin: PIN })).code === 200 && rec(E.faizan).fails === 4);
  r = await P('packing', { action: 'verify', employeeId: E.faizan, pin: BAD });
  s.ok('the 5th wrong try (counted across the right PIN) is still only wrong (lock rule: 6 wrong inside 15 minutes)', r.code === 401 && rec(E.faizan).lockedAt === null && rec(E.faizan).fails === 5);
  s.eq('… with one try left', r.body.triesLeft, 1);
  r = await P('packing', { action: 'verify', employeeId: E.faizan, pin: BAD });
  s.ok('the 6th wrong try inside 15 minutes locks for 15 minutes (423, code locked, `until` = now + 15 min)', r.code === 423 && r.body.code === 'locked' && rec(E.faizan).lockedAt !== null && rec(E.faizan).fails === 6 && typeof r.body.until === 'number' && rec(E.faizan).lockUntil === r.body.until && r.body.until - rec(E.faizan).lockedAt === 15 * 60 * 1000 && /15 minutes/.test(r.body.error));
  s.ok('the locked answer carries `lockedUntil` (ms epoch, = until) and no triesLeft', typeof r.body.lockedUntil === 'number' && r.body.lockedUntil === r.body.until && !('triesLeft' in r.body), J(r.body));
  r = await P('packing', { action: 'verify', employeeId: E.faizan, pin: PIN });
  s.ok('a locked PIN refuses even the right PIN, no stamp, and counts nothing', r.code === 423 && !r.body.stamp && rec(E.faizan).fails === 6);
  s.eq('a checker cannot unlock', (await P('haris', { action: 'reset', employeeId: E.faizan })).code, 403);
  s.eq('the QC manager resets: lock cleared', (await P('shahmeer', { action: 'reset', employeeId: E.faizan })).code === 200 && rec(E.faizan).lockedAt === null && rec(E.faizan).fails === 0, true);
  s.eq('after a reset there is no PIN until set (409)', (await P('packing', { action: 'verify', employeeId: E.faizan, pin: PIN })).code, 409);
  await P('shahmeer', { action: 'set', employeeId: E.faizan, pin: NEW });
  s.eq('the new PIN works', (await P('packing', { action: 'verify', employeeId: E.faizan, pin: NEW })).code, 200);
  s.eq('the old PIN no longer works', (await P('packing', { action: 'verify', employeeId: E.faizan, pin: PIN })).code, 401);
  s.eq('set also clears a lock', (await (async () => { for (let i = 0; i < 6; i++) await P('packing', { action: 'verify', employeeId: E.faizan, pin: BAD }); const l = rec(E.faizan).lockedAt !== null; await P('shahmeer', { action: 'set', employeeId: E.faizan, pin: NEW }); return l && rec(E.faizan).lockedAt === null; })()), true);
  s.eq('verify for a stranger personId is 400', (await P('packing', { action: 'verify', employeeId: E.arfat, pin: PIN })).code, 400);
  s.eq('verify for the view-only account is 400', (await P('packing', { action: 'verify', employeeId: E.claude, pin: PIN })).code, 400);
  s.eq('a manager can also act as the station', (await P('shahmeer', { action: 'verify', employeeId: E.shahmeer, pin: PIN })).code, 200);

  s.section('status: manager only, never a hash');
  r = await P('shahmeer', { action: 'status' });
  const row = u => (r.body.people || []).find(p => p.employeeId === u);
  s.ok('a manager lists the whole roster with has-PIN / locked', r.code === 200 && r.body.people.length === 6 && row(E.faizan).hasPin === true && row(E.haris).hasPin === false && row(E.faizan).locked === false && !row(E.claude) && row(E.shahmeer).role === 'qc_manager' && row(E.shahmeer).name === 'Shahmeer', J(r.body).slice(0, 200));
  await P('afnan', { action: 'set', employeeId: E.basit, pin: PIN });
  for (let i = 0; i < 6; i++) await P('packing', { action: 'verify', employeeId: E.basit, pin: BAD });
  r = await P('mustafa', { action: 'status' });
  s.ok('a locked person shows locked', row(E.basit).locked === true);
  const hashes = Object.values(env.cols.qc_pins).map(x => x.hash).concat(Object.values(env.cols.qc_pins).map(x => x.salt));
  s.ok('status carries no hash, salt or count', hashes.every(h => r.raw.indexOf(h) < 0) && !/"hash"|"salt"|"fails"/.test(r.raw));

  s.section('people: the by-name list, roster people only, managers only');
  r = await P('shahmeer', { action: 'people' });
  const want = Object.keys(core.ROSTER).map(id => ({ employeeId: id, displayName: core.ROSTER[id].name, role: core.ROSTER[id].role, station: core.ROSTER[id].stations[0] }));
  s.ok('the QC manager gets exactly {employeeId, displayName, role, station} for every roster person', r.code === 200 && J(r.body.people) === J(want) && r.body.people.length === 6 && r.body.people.every(p => Object.keys(p).sort().join() === 'displayName,employeeId,role,station'), J(r.body).slice(0, 200));
  s.ok('only QC and Packing roles are listed (no manager-of-managers, no owner, no stranger)', r.body.people.every(p => ['qc_checker', 'packing', 'qc_manager'].indexOf(p.role) > -1) && !r.body.people.some(p => p.employeeId === E.afnan || p.employeeId === E.mustafa || p.employeeId === E.claude));
  s.ok('the answer carries no hash, salt, count, lock or PIN flag', !/"hash"|"salt"|"fails"|"locked"|"hasPin"|"lockedAt"/.test(r.raw));
  s.ok('the ops manager and an owner may read it', (await P('mustafa', { action: 'people' })).code === 200 && (await P('afnan', { action: 'people' })).code === 200);
  s.eq('a checker is refused', (await P('haris', { action: 'people' })).code, 403);
  s.eq('the QC Team station is refused', (await P('qcteam', { action: 'people' })).code, 403);
  s.eq('the Packing station is refused', (await P('packing', { action: 'people' })).code, 403);
  s.eq('the view-only account is refused', (await P('claude', { action: 'people' })).code, 403);
  s.eq('an acting token is refused', (await P('acting', { action: 'people' })).code, 403);
  s.eq('a bad token is 401', (await P('nobody-token', { action: 'people' })).code, 401);
  const readEmp = []; const realColl = env.db.collection;
  env.db.collection = function (n) { readEmp.push(n); return realColl.apply(this, arguments); };
  await P('shahmeer', { action: 'people' });
  env.db.collection = realColl;
  s.ok('people reads no collection at all (the private employees collection is never touched)', readEmp.length === 0, readEmp.join());

  s.section('reset hierarchy');
  const canSet = async (tok, id) => (await P(tok, { action: 'set', employeeId: id, pin: NEW })).code === 200;
  const canReset = async (tok, id) => (await P(tok, { action: 'reset', employeeId: id })).code === 200;
  s.ok('QC manager: sets a checker, a packer, resets a checker, resets a packer', await canSet('shahmeer', E.haris) && await canSet('shahmeer', E.basit) && await canReset('shahmeer', E.haris) && await canReset('shahmeer', E.basit));
  s.ok('QC manager: NOT their own (set and reset)', !(await canSet('shahmeer', E.shahmeer)) && !(await canReset('shahmeer', E.shahmeer)));
  // a second QC manager: the roster is frozen, so load the lib with Rida made a QC manager
  const src2 = fs.readFileSync(path.join(__dirname, '..', 'netlify', 'lib', 'qc-pin-core.js'), 'utf8').replace("name: 'Rida',     role: 'qc_checker'", "name: 'Rida',     role: 'qc_manager'");
  const m2 = { exports: {} }; new Function('module', 'exports', 'require', src2)(m2, m2.exports, require);
  s.ok('(modified roster with a second QC manager) a QC manager cannot manage another QC manager, nor themself; the ops manager and owners can', src2 !== fs.readFileSync(path.join(__dirname, '..', 'netlify', 'lib', 'qc-pin-core.js'), 'utf8') && m2.exports.ROSTER[E.rida].role === 'qc_manager' && m2.exports.canManagePinOf('shahmeer', E.rida) === false && m2.exports.canManagePinOf('shahmeer', E.shahmeer) === false && m2.exports.canManagePinOf('mustafa', E.rida) === true && m2.exports.canManagePinOf('afnan', E.rida) === true && m2.exports.canManagePinOf('shahmeer', E.haris) === true);
  s.ok('Operations Manager: anyone\'s PIN (QC manager, checker, packer), set and reset', await canSet('mustafa', E.shahmeer) && await canReset('mustafa', E.shahmeer) && await canSet('mustafa', E.haris) && await canSet('mustafa', E.faizan) && await canReset('mustafa', E.faizan));
  s.ok('Owner: anyone\'s PIN too', await canSet('afnan', E.shahmeer) && await canReset('afnan', E.shahmeer) && await canSet('afnan', E.rida) && await canReset('afnan', E.rida));
  s.ok('checkers, stations and the view-only account cannot set or reset anybody', !(await canSet('haris', E.rida)) && !(await canSet('qcteam', E.rida)) && !(await canReset('packing', E.faizan)) && !(await canSet('claude', E.rida)));

  s.section('attempt log: who, when, result, never the PIN');
  const rows = logRows();
  s.ok('every verify / set / reset left one entry', rows.length > 30);
  s.ok('entries have {employeeId, at, result, fails, by}', rows.every(x => typeof x.employeeId === 'string' && typeof x.at === 'number' && typeof x.result === 'string' && typeof x.fails === 'number' && typeof x.by === 'string'));
  s.ok('results seen: ok, wrong, locked, no_pin, set, reset', ['ok', 'wrong', 'locked', 'no_pin', 'set', 'reset'].every(k => rows.some(x => x.result === k)));
  s.ok('the sixth wrong try is logged as locked with fails 6', rows.some(x => x.result === 'locked' && x.fails === 6));
  s.ok('the station is recorded', rows.some(x => x.by === 'packing' && x.employeeId === E.faizan));

  s.section('a throw never carries the PIN or the hash');
  const realTx = env.db.runTransaction;
  env.db.runTransaction = async () => { throw Object.assign(new Error('boom pin=' + PIN + ' hash=' + rec(E.faizan).hash), { code: 'unavailable' }); };
  r = await P('packing', { action: 'verify', employeeId: E.faizan, pin: PIN });
  env.db.runTransaction = realTx;
  s.eq('a storage failure answers 500', r.code, 500);
  const sensitive = [PIN, BAD, NEW].concat(hashes);
  const whole = J({ cols: env.cols, writes: env.writes.filter(w => w[0] === 'qc_pin_log'), responses: everything, errs, consoleLogs: env.logs });
  const badStr = sensitive.filter(x => whole.replace(J(env.cols.qc_pins), '').indexOf(x) >= 0);
  s.ok('no PIN appears in any log entry, response, thrown error or console output: ' + (badStr.join(',') || 'none found'), badStr.length === 0);
  s.ok('no hash or salt appears outside qc_pins', hashes.every(h => J({ l: logRows(), responses: everything, errs }).indexOf(h) < 0));
  s.ok('qc_pin_log holds no hash field', !/"hash"|"salt"/.test(J(logRows())));

  s.section('stamp key: derived, override, pepper rotation');
  s.eq('derived key = HMAC-SHA256(pepper, qc-pin-stamp-v1) hex', SECRET, crypto.createHmac('sha256', srvLib.pepper()).update('qc-pin-stamp-v1').digest('hex'));
  await P('shahmeer', { action: 'set', employeeId: E.faizan, pin: PIN });   // fresh, unlocked PIN for this section
  s.ok('no QC_PIN_STAMP_SECRET set: verify still stamps, and the stamp verifies with the derived key', (await P('packing', { action: 'verify', employeeId: E.faizan, pin: PIN })).body.stamp !== undefined);
  process.env.QC_PIN_STAMP_SECRET = 'short';
  r = await P('packing', { action: 'verify', employeeId: E.faizan, pin: PIN });
  s.ok('a short override is ignored: the derived key is used', r.code === 200 && core.verifyStamp(r.body.stamp, SECRET, Date.now()) !== null);
  process.env.QC_PIN_STAMP_SECRET = OVERRIDE;
  r = await P('packing', { action: 'verify', employeeId: E.faizan, pin: PIN });
  s.ok('a >= 32 char override wins: the stamp verifies with it and not with the derived key', r.code === 200 && core.verifyStamp(r.body.stamp, OVERRIDE, Date.now()) !== null && core.verifyStamp(r.body.stamp, SECRET, Date.now()) === null);
  delete process.env.QC_PIN_STAMP_SECRET;
  // Rotate the service account: the pepper changes.
  const oldStamp = (await P('packing', { action: 'verify', employeeId: E.faizan, pin: PIN })).body.stamp;
  s.ok('stamp before rotation verifies', core.verifyStamp(oldStamp, SECRET, Date.now()) !== null);
  process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"demo-test","private_key":"a-different-rotated-key"}';
  const SECRET2 = core.stampKey(srvLib.pepper());
  s.ok('the pepper (so the derived key) changed', SECRET2 !== SECRET);
  s.eq('an old stamp no longer verifies after rotation', core.verifyStamp(oldStamp, SECRET2, Date.now()), null);
  r = await P('packing', { action: 'verify', employeeId: E.faizan, pin: PIN });
  s.ok('the existing PIN still verifies after rotation (hashes hold no pepper) and the new stamp verifies with the new key', r.code === 200 && core.verifyStamp(r.body.stamp, SECRET2, Date.now()) !== null);
  s.ok('the stored hash is the plain salted PBKDF2 of the PIN (no pepper in it)', rec(E.faizan).hash === await core.kdf(PIN, rec(E.faizan).salt, core.ITER));
  process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"demo-test","private_key":"not-a-real-key"}';
  s.ok('no pepper at all: no stamp key, nothing stamped', core.stampKey('') === '' && !core.secretOk(core.stampKey('')));

  s.section('stamp: signature, tampering, expiry');
  const pay = { employeeId: E.faizan, name: 'Faizan', role: 'packing', station: 'packing', iat: 1000000, exp: 1000000 + 300000 };
  const st = core.signStamp(pay, SECRET);
  s.ok('a fresh stamp verifies', J(core.verifyStamp(st, SECRET, 1100000)) === J(pay));
  const [pt, sg] = st.split('.');
  const forged = Buffer.from(J(Object.assign({}, pay, { employeeId: E.shahmeer, role: 'qc_manager' }))).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  s.eq('a tampered payload fails', core.verifyStamp(forged + '.' + sg, SECRET, 1100000), null);
  s.eq('a tampered signature fails', core.verifyStamp(pt + '.' + sg.slice(0, -2) + (sg.slice(-2) === 'AA' ? 'BB' : 'AA'), SECRET, 1100000), null);
  s.eq('a stamp signed with another secret fails', core.verifyStamp(core.signStamp(pay, 'another-secret-0123456789abcdefghijk'), SECRET, 1100000), null);
  s.eq('an expired stamp fails', core.verifyStamp(st, SECRET, pay.exp + 1), null);
  s.eq('a stamp from the future fails', core.verifyStamp(st, SECRET, pay.iat - 120000), null);
  s.ok('junk fails', ['', 'x', 'a.b.c', '.', 'a.', '.b', null, 42, 'x'.repeat(2000)].every(x => core.verifyStamp(x, SECRET, 1100000) === null));
  s.eq('no secret verifies nothing', core.verifyStamp(st, '', 1100000), null);
  let threw = false; try { core.signStamp(pay, ''); } catch (_) { threw = true; }
  s.ok('signing with no secret throws', threw);

  s.section('constant-time compare is used');
  const realTse = crypto.timingSafeEqual; let calls = 0;
  crypto.timingSafeEqual = function () { calls++; return realTse.apply(this, arguments); };
  await P('packing', { action: 'verify', employeeId: E.faizan, pin: NEW });
  const afterVerify = calls;
  core.verifyStamp(st, SECRET, 1100000);
  crypto.timingSafeEqual = realTse;
  s.ok('verify compares the hash with crypto.timingSafeEqual', afterVerify >= 1);
  s.ok('the stamp signature is compared with crypto.timingSafeEqual', calls > afterVerify);
  s.ok('no === / == on a hash or signature in the lib', !/(hash|sig|want|mac)\s*===?\s*(r\.hash|want|sig)/.test(fs.readFileSync(path.join(__dirname, '..', 'netlify', 'lib', 'qc-pin-core.js'), 'utf8')));

  s.section('the lib mirrors js/qc-flow.js (no drift)');
  const a = harness.loadApp({ files: [] });
  for (const f of ['js/ph-core.js', 'js/qc-flow.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), a.ctx, { filename: f });
  const browserPeople = JSON.parse(a.run('JSON.stringify(Object.keys(QCF_PEOPLE).map(function(k){return [k,qcfRoleOf(k),qcfCanRecord(k),qcfCanReset(k)];}))'));
  s.ok('same logins, strongest role, may-record and may-reset as QCF_PEOPLE', browserPeople.every(([k, role, rec2, rst]) => core.PEOPLE[k] === role && core.canRecord(k) === rec2 && core.isManager(k) === rst) && browserPeople.length === Object.keys(core.PEOPLE).length, J(browserPeople));
  const browserRoster = JSON.parse(a.run('JSON.stringify(QCF_ROSTER)'));
  s.ok('the roster block is identical in the browser module and the function lib (ids, names, roles, stations)', J(browserRoster) === J(core.ROSTER), J(browserRoster).slice(0, 160));
  s.ok('every roster station is a login both sides know', Object.values(core.ROSTER).every(p => p.stations.every(st => core.PEOPLE[st] !== undefined && core.canRecord(st))));
  s.ok('same people may set a PIN, for every roster person and every login', Object.keys(core.ROSTER).every(id => Object.keys(core.PEOPLE).every(u => core.canManagePinOf(u, id) === a.run('qcfCanManagePin(' + J(u) + ',' + J(id) + ')'))));
  const a2 = harness.loadApp({ files: [] });
  for (const f of ['js/ph-core.js', 'js/qc-flow.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace("name:'Rida',    role:'qc_checker'", "name:'Rida',    role:'qc_manager'"), a2.ctx, { filename: f });
  s.ok('(modified roster, second QC manager) the browser rule matches the server: QC manager cannot manage another QC manager or self, ops manager and owner can', a2.run('qcfPerson("rYUYvHOW5d99nCQUTFYI").role') === 'qc_manager' && a2.run('qcfCanManagePin("shahmeer","rYUYvHOW5d99nCQUTFYI")') === false && a2.run('qcfCanManagePin("shahmeer","qtfh2MUMV0n0L8elTr4f")') === false && a2.run('qcfCanManagePin("mustafa","rYUYvHOW5d99nCQUTFYI")') === true && a2.run('qcfCanManagePin("afnan","rYUYvHOW5d99nCQUTFYI")') === true && a2.run('qcfCanManagePin("shahmeer","zCuTdnXxgp0LfQbWZ2d8")') === true);
  s.ok('same person / station rule', Object.keys(core.ROSTER).every(id => Object.keys(core.PEOPLE).every(u => core.mayActUnder(id, u) === a.run('qcfMayActUnder(' + J(id) + ',' + J(u) + ')'))));
  s.ok('same employee-id rule on odd inputs', ['constructor', '__proto__', '', null, 'EMP-1', 'zCuTdnXxgp0LfQbWZ2d8', ' zCuTdnXxgp0LfQbWZ2d8'].every(x => core.employeeOk(x) === a.run('qcfEmployeeOk(' + J(x) + ')')));
  s.ok('user-key rules agree on odd inputs', ['Haris@GROOVY.OP', 'haris@x.com', 'constructor', '__proto__', '', null, ' shahmeer '].every(u => core.userKey(u) === a.run('qcfUserKey(' + J(u) + ')')));
  s.eq('iterations match QCF_PIN_ITER', core.ITER, a.run('QCF_PIN_ITER'));
  s.eq('lock rule numbers match (short window, short lock, day window, day cap)', [core.SHORT_WINDOW_MS, core.SHORT_LOCK_MS, core.DAY_WINDOW_MS, core.DAY_CAP].join(), a.run('[QCF_PIN_SHORT_MS,QCF_PIN_LOCK_MS,QCF_PIN_DAY_MS,QCF_PIN_DAY_CAP].join()'));
  s.eq('obvious-PIN message matches', core.OBVIOUS_PIN_MESSAGE, a.run('QCF_PIN_OBVIOUS_MESSAGE'));
  s.ok('same obvious-PIN rule on 0000-9999 and a sample of 5 and 6 digits', (() => { const all = []; for (let i = 0; i < 10000; i++) all.push(String(i).padStart(4, '0')); for (let i = 0; i < 1000000; i += 997) all.push(String(i).padStart(6, '0')); for (let i = 0; i < 100000; i += 101) all.push(String(i).padStart(5, '0')); return all.every(p => core.obviousPin(p) === a.run('qcfPinObvious(' + J(p) + ')')); })());
  s.eq('lock limit matches QCF_POLICY_DEFAULTS.pinLockAfter', core.LOCK_AFTER, a.run('QCF_POLICY_DEFAULTS.pinLockAfter'));
  a.ctx.kdf = core.kdf;
  const SALT = '0123456789abcdef0123456789abcdef';
  const bh = await a.run('qcfPinHash("4821","' + SALT + '",kdf)');
  s.eq('identical hash for the same PIN and salt', await core.hashPin('4821', SALT), bh);
  s.ok('same PIN format rule', ['1234', '123456', '123', '1234567', 'abcd', '12 4', ''].every(p => core.formatOk(p) === a.run('qcfPinFormatOk(' + J(p) + ')')));
  // the same check sequence through both: right, 4 wrong, locked, right-while-locked
  const seq = ['4821', '0000', '0000', '4821', '0000', '0000', '0000', '4821', 'x', '0001', '0002', '4821', '0003'];
  const base = JSON.parse(await a.run('(async()=>JSON.stringify(await qcfPinSet("EgngetnoSn4o5lX0o6sa","4821","' + SALT + '",kdf)))()'));
  const seq2 = seq.concat(['0004', '0005', '0006', '0007', '0008', '0009', '4821', '0010', '0011', '4821', '0012', '0013', '0014', '0015', '0016', '0017', '4821']);
  // three clocks: all within a few ms (short lock), 100 s apart (short lock, then it runs out), 10 minutes apart (only the day count can matter)
  // the fourth clock goes BACKWARDS often (parallel or out-of-order requests: a try stamped later is already on the record): the lock clamp, review 7 C2
  const clocks = [i => i + 1, i => 1000 + i * 100000, i => 1000 + i * 600000, i => 50000 + ((i * 7) % 11) * 1000];
  let agree = true, first = '';
  for (const clock of clocks) {
    let rb = Object.assign({}, base), rs = Object.assign({}, base);
    const outB = [], outS = [];
    for (let i = 0; i < seq2.length; i++) {
      a.ctx.__rec = rb; a.ctx.__pin = seq2[i];
      const cb = JSON.parse(await a.run('(async()=>JSON.stringify(await qcfPinCheck(__rec,__pin,kdf,' + clock(i) + ')))()'));
      const cs = await core.checkPin(rs, seq2[i], clock(i));
      outB.push(J([cb.ok, cb.result, cb.record, cb.log])); outS.push(J([cs.ok, cs.result, cs.record, cs.log]));
      rb = cb.record; rs = cs.record;
    }
    if (J(outB) !== J(outS)) { agree = false; first = outS.join(' | ').slice(0, 300); }
  }
  s.ok('browser and server agree on every step of the lock sequences (result, record, log entry), on four clocks (one goes backwards)', agree, first);
  const nr = await core.newRecord(E.faizan, '4821'); a.ctx.__rec = nr;
  s.ok('a record created by the server verifies in the browser code', JSON.parse(await a.run('(async()=>JSON.stringify(await qcfPinCheck(__rec,"4821",kdf,1)))()')).ok === true);

  s.section('parallel guesses through the real function (review 7, C2) and the station throttle');
  {
    await P('shahmeer', { action: 'set', employeeId: E.rida, pin: PIN });
    await P('shahmeer', { action: 'reset', employeeId: E.rida });
    await P('shahmeer', { action: 'set', employeeId: E.rida, pin: PIN });
    const burst = await Promise.all(Array.from({ length: 8 }, (_, i) => post('qcteam', { action: 'verify', employeeId: E.rida, pin: String(100000 + i * 7) })));
    const answeredWrong = burst.filter(x => x.code === 401).length;
    s.ok('8 parallel wrong PINs at one person: at most 6 are weighed as wrong (' + answeredWrong + '), none is answered a success', answeredWrong <= 6 && burst.every(x => [401, 423, 429, 500].indexOf(x.code) > -1), J(burst.map(x => x.code)));
    const rr = rec(E.rida);
    s.ok('and the record holds no more than 6 tries', rr && Array.isArray(rr.tries) && rr.tries.length <= 6, J(rr && rr.tries));
    s.ok('the right PIN is still refused while the short lock runs', (await P('qcteam', { action: 'verify', employeeId: E.rida, pin: PIN })).code === 423);
    // the station throttle (netlify/lib/signup-server.js throttleHit, 60 a minute per login, one key for all its people), with request times that are not in order
    const db = srvLib.getAdmin().firestore();
    const T1 = 1900000000000, res = [];
    for (let i = 0; i < 70; i++) res.push(await srvLib.throttleHit(db, 'review7-station', 60, 60000, i % 2 ? T1 + i : T1 - 3000 + i));   // every other request has an earlier time
    s.ok('60 of 70 requests in one minute pass, the other 10 are refused, even when their times are out of order', res.filter(Boolean).length === 60 && res.slice(60).every(x => x === false), J(res.map(Number).join('')));
    s.ok('a request one minute later starts a new window', (await srvLib.throttleHit(db, 'review7-station', 60, 60000, T1 + 61000)) === true);
  }

  s.section('coverage');
  s.ok('qc_pins / qc_pin_log have no client rule (default deny): no match in firestore.rules', !/qc_pin/.test(fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8')));
  s.ok('no catch-all allow in firestore.rules', !/\{document=\*\*\}/.test(fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8')));
  return s;
}
