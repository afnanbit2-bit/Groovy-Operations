/* Roles, not names, steps 2 and 4: the grant tool. netlify/lib/roles-server-core.js (rules), netlify/lib/roles-server.js (records, claims and
   their order), roles-people.js, roles-leaver.js, netlify/functions/role-grant.js and role-expiry.js, against the in-memory Firestore and Auth of tests/signup-stub.js.
   NOT run against live Firebase: that a real token carries `r` after a refresh, and Firestore's own locking of a query inside a
   transaction, are not proved here. The test people are made up. */
'use strict';
const fs = require('fs');
const path = require('path');
const Module = require('module');
const { suite, ROOT } = require('./harness');
const stub = require('./signup-stub');
const C = require('../netlify/lib/roles-server-core.js');
const R = require('../js/roles-core.js');
const G = require('../js/roles-give.js');
const { OWNER_EMAILS, buildClaims, ROLE_TEMPLATES } = require('../netlify/lib/signup-core.js');
const { QA_EMAIL, QA_UID } = require('../netlify/lib/bridge-core.js');

const J = JSON.stringify, DAY = C.DAY_MS;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const ALL = R.ROL_TABLE.map(x => x.code).filter(c => !R.rolIsLabel(c));   // what a token can carry

module.exports = async function () {
  const s = suite('roles-server');
  const saved = {}, keep = ['ROLES_ENABLED', 'HRM_DB', 'FIREBASE_SERVICE_ACCOUNT'];
  keep.forEach(k => { saved[k] = process.env[k]; delete process.env[k]; });
  const orig = Module._load, realNow = Date.now, oe = console.error, ol = console.log;
  const logs = [];
  let env = null;
  Module._load = function (req) { return req === 'firebase-admin' ? env.fake : orig.apply(this, arguments); };
  try {
    pure(s);
    await tool(s, e => { env = e; }, logs);
    sources(s);
  } finally {
    Module._load = orig; Date.now = realNow; console.error = oe; console.log = ol;
    keep.forEach(k => { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });
  }
  return s;
};

const T0 = Date.UTC(2027, 0, 4, 6);
const rec = (code, uid, o) => Object.assign({ id: code + '-' + uid, role: R.rolByCode(code) ? R.rolByCode(code).id : code, code, uid, employeeId: 'E-' + uid, from: T0 - DAY, to: null, closing: null, endedAt: null }, o);

function pure(s) {
  s.section('which records count');
  s.eq('open, in time, known, not being removed', J(C.activeCodes([
    rec('qcc', 'a'), rec('own', 'a'), rec('pkg', 'a', { to: T0 }), rec('stk', 'a', { to: T0 + 1 }), rec('str', 'a', { from: T0 + 1 }),
    rec('ffl', 'a', { endedAt: T0 - 5 }), rec('ffo', 'a', { closing: { by: 'x' } }), rec('zzz', 'a')], T0)), J(['own', 'qcc', 'stk']));
  s.eq('a damaged record is not held', J(C.activeCodes([null, {}, rec('qcc', 'a', { to: 'soon' }), rec('qcc', 'a', { from: null }), rec('qcc', 'a', { to: undefined }), rec('qcc', 'a', { endedAt: undefined })], T0)), '[]');

  s.section('mergeRoleClaims: only r changes');
  const old = { role: 'store', empId: 'E1', k40: '7', extra: { a: [1] }, r: ['pkg'] };
  const m = C.mergeRoleClaims(old, ['qcc', 'own', 'qcc', 'zzz']);
  s.eq('every other key is kept, unknown ones too', J(m), J({ role: 'store', empId: 'E1', k40: '7', extra: { a: [1] }, r: ['own', 'qcc'] }));
  s.eq('the claims handed in are not touched', J(old.r), J(['pkg']));
  s.eq('no role left: r is taken away, the rest stays', J(C.mergeRoleClaims(old, [])), J({ role: 'store', empId: 'E1', k40: '7', extra: { a: [1] } }));
  s.ok('no claims yet: only r, never a made-up role', [undefined, null, {}].every(c => J(C.mergeRoleClaims(c, ['str'])) === J({ r: ['str'] })));
  const throws = f => { try { f(); return false; } catch (e) { return e.code === 'claims-too-large'; } };
  const pad = n => ({ x: 'y'.repeat(n) });
  const edge = 900 - C.claimsSize(Object.assign(pad(0), { r: ['qcc'] }));
  s.ok('900 bytes pass, 901 do not', C.claimsSize(C.mergeRoleClaims(pad(edge), ['qcc'])) === 900 && throws(() => C.mergeRoleClaims(pad(edge + 1), ['qcc'])));
  s.ok('bytes are counted, not characters', throws(() => C.mergeRoleClaims({ x: '\u0633'.repeat(450) }, ['qcc'])));
  s.ok('a removal is never refused for size', !('r' in C.mergeRoleClaims(Object.assign(pad(930), { r: ['qcc'] }), [])));
  const longest = Object.keys(ROLE_TEMPLATES).sort((a, b) => b.length - a.length)[0];
  const real = C.claimsSize(C.mergeRoleClaims(buildClaims(longest, 'e'.repeat(20), '1'.repeat(6)), ALL));
  const worst = C.claimsSize(C.mergeRoleClaims(buildClaims('w'.repeat(20), 'e'.repeat(128), '1'.repeat(20)), ALL));
  s.ok('every code at once fits with room', real < 250 && worst < 500, 'longest sign-up role, 20-char employee id, 6-digit k40, all ' + ALL.length + ' codes: ' + real + ' B; oversized ids: ' + worst + ' B');

  s.eq('a label is never written, and one that is there is taken off', J([C.mergeRoleClaims({ role: 'worker' }, ['bnd', 'fac']), C.mergeRoleClaims({ role: 'worker', r: ['bnd', 'str'] }, ['bnd', 'str', 'fac'])]), J([{ role: 'worker' }, { role: 'worker', r: ['str'] }]));
  s.eq('nor does a label record count as a code', J(C.activeCodes([rec('bnd', 'a'), rec('fac', 'a'), rec('str', 'a')], T0)), J(['str']));

  s.section('endFields');
  s.eq('nothing due', J([C.endFields(rec('qcc', 'a'), T0), C.endFields(rec('qcc', 'a', { to: T0 + 1 }), T0), C.endFields(rec('qcc', 'a', { to: 1, endedAt: 2 }), T0), C.endFields(null, T0)]), '[null,null,null,null]');
  s.eq('a cover removed early ends now, one removed after its date keeps the date', J([T0 + DAY, T0 - 5].map(to => C.endFields(rec('qcc', 'a', { to, closing: { by: 'B', reason: 'R' } }), T0).to)), J([T0, T0 - 5]));

  s.section('the switch');
  s.ok('off unless exactly 1 or true', [undefined, '', '0', 'yes', 'false', '11'].every(v => !C.rolesEnabled({ ROLES_ENABLED: v })) && ['1', ' TRUE '].every(v => C.rolesEnabled({ ROLES_ENABLED: v })));
}

async function tool(s, use, logs) {
  // A fresh world. Owners come from the built-in list; everybody else is invented.
  function world() {
    const env = stub.make();
    use(env);
    const byUid = {}, T = env.tokens;
    const login = (uid, email, claims, o) => { const u = Object.assign({ uid, email, disabled: false }, o); env.users[email] = u; byUid[uid] = u; if (claims) env.claims[uid] = claims; T[uid] = { uid, email }; return u; };
    env.auth.getUser = async uid => { if (!byUid[uid]) throw Object.assign(new Error('nf'), { code: 'auth/user-not-found' }); return Object.assign({}, byUid[uid], { customClaims: env.claims[uid] && JSON.parse(J(env.claims[uid])) }); };
    const byEmail = env.auth.getUserByEmail;
    env.auth.getUserByEmail = async e => env.auth.getUser((await byEmail(e)).uid);
    login('U-O1', OWNER_EMAILS[0]); login('U-O2', OWNER_EMAILS[1]);
    OWNER_EMAILS.forEach((e, i) => env.seed('employees', 'E-O' + (i + 1), { username: e.split('@')[0], status: 'active' }));
    for (const n of ['testa', 'testb', 'testc', 'testd']) {
      const uid = 'U-' + n, e = 'E-' + n;
      login(uid, n + '@groovy.op', { role: 'worker', empId: e, k40: '9', later: { keep: true } });
      env.seed('user_accounts', uid, { username: n, employeeId: e, role: 'worker', status: 'active' });
      env.seed('employees', e, { username: n, status: 'active' });
    }
    const call = async (tok, body) => { const r = await H.role({ httpMethod: 'POST', headers: {}, body: J(Object.assign({ idToken: tok }, body)) }); return Object.assign({ http: r.statusCode }, JSON.parse(r.body)); };
    const grant = (tok, role, n, o) => call(tok, Object.assign({ action: 'grant', role, employeeId: 'E-' + n, reason: 'Test reason' }, o));
    const remove = (tok, id, o) => call(tok, Object.assign({ action: 'remove', id, reason: 'Test reason' }, o));
    const hold = (code, uid, o) => env.seed('role_assignments', code + '-' + uid, (({ id, ...d }) => d)(rec(code, uid, Object.assign({ employeeId: 'E-' + uid.slice(2), from: Date.now() - DAY }, o))));
    const owners = () => { hold('own', 'U-O1'); hold('own', 'U-O2'); };
    const A = () => env.cols.role_assignments || {}, L = () => env.cols.role_log || {};
    const r = uid => ((env.claims[uid] || {}).r || []).join();
    return { env, T, login, byUid, call, grant, remove, hold, owners, A, L, r };
  }
  // What the functions print while they run is kept in `logs`; the suite's own lines still show.
  const say = console.log; let running = 0;
  console.log = (...a) => (running ? logs.push(a.map(String).join(' ')) : say(...a));
  console.error = (...a) => logs.push(a.map(String).join(' '));
  const quiet = async f => { running++; try { return await f(); } finally { running--; } };
  const H = {
    role: ev => quiet(() => require('../netlify/functions/role-grant.js').handler(ev)),
    expiry: () => quiet(() => require('../netlify/functions/role-expiry.js').handler({}))
  };
  process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"demo-test"}';
  let clock = null;
  const realNow = Date.now;
  Date.now = () => (clock === null ? realNow() : clock);
  let w = world(), x;

  s.section('switched off, nothing happens');
  x = await w.grant('U-O1', 'qcc', 'testa');
  s.ok('the grant tool answers 503 and writes nothing', x.http === 503 && !w.env.writes.length);
  w.hold('qcc', 'U-testa', { to: 5 });
  await H.expiry();
  s.ok('the clock does nothing either', w.A()['qcc-U-testa'].endedAt === null && !w.env.writes.length);
  process.env.ROLES_ENABLED = '1';

  s.section('who is asking');
  w = world(); w.owners();
  w.T.acting = { uid: 'U-O1', email: OWNER_EMAILS[0], actAs: 'U-O2', actAsExp: Date.now() + 60000, actId: 'L' };
  w.login(QA_UID, QA_EMAIL); w.hold('own', QA_UID);
  w.T.passkey = { uid: 'U-O1' };
  w.T.fake = { uid: 'U-testa', email: 'testa@groovy.op', r: ['own'], role: 'owner' };
  w.login('U-off', 'off@groovy.op', null, { disabled: true }); w.hold('own', 'U-off');
  s.eq('no token, a bad token', J([(await w.grant(undefined, 'qcc', 'testa')).http, (await w.grant('nope', 'qcc', 'testa')).http]), '[401,401]');
  s.eq('an act-as session is refused', (await w.grant('acting', 'qcc', 'testa')).http, 403);
  s.eq('the test login is refused, whatever a record says', (await w.grant(QA_UID, 'qcc', 'testa')).http, 403);
  s.eq('a disabled Owner is refused', (await w.grant('U-off', 'qcc', 'testa')).http, 403);
  s.eq('roles in the token count for nothing', (await w.grant('fake', 'qcc', 'testb')).http, 403);
  s.eq('a plain worker gives nothing and lists nothing', J([(await w.grant('U-testa', 'qcc', 'testb')).http, (await w.call('U-testa', { action: 'list' })).http, (await w.call('U-testa', { action: 'resync' })).http]), '[403,403,403]');
  s.ok('nothing was written by any of these', !w.env.writes.length && w.r('U-testa') === '');
  s.eq('a passkey session (no address in its token) works', (await w.grant('passkey', 'qcc', 'testa')).http, 200);
  s.eq('GET, bad JSON and an unknown action', J([(await H.role({ httpMethod: 'GET' })).statusCode, (await H.role({ httpMethod: 'POST', body: '[' })).statusCode, (await w.call('U-O1', { action: 'x' })).http]), '[405,400,400]');

  s.section('a grant');
  w = world(); w.owners();
  x = await w.grant('U-O1', 'qc_checker', 'testa');
  const a1 = w.A()[x.id];
  s.ok('the record says who, what, since when, by whom and why', x.http === 200 && a1.role === 'qc_checker' && a1.code === 'qcc' && a1.employeeId === 'E-testa' && a1.uid === 'U-testa' && a1.from > 0 && a1.to === null && a1.givenBy === 'U-O1' && a1.reason === 'Test reason' && a1.endedAt === null, J(a1));
  s.ok('and holds no name or address', !/testa@|groovy\.op|"name/.test(J(a1)));
  s.ok('one log line', J(Object.keys(w.L())) === J([x.id + '-grant']) && w.L()[x.id + '-grant'].action === 'grant');
  s.eq('claims: r added, every other key kept', J(w.env.claims['U-testa']), J({ role: 'worker', empId: 'E-testa', k40: '9', later: { keep: true }, r: ['qcc'] }));
  s.eq('the same role twice', (await w.grant('U-O2', 'qcc', 'testa')).http, 409);
  await w.grant('U-O1', 'pkg', 'testa');
  s.eq('a second role adds up', w.r('U-testa'), 'qcc,pkg');
  s.eq('unknown role, no reason, a blank one, a long one', J([(await w.grant('U-O1', 'boss', 'testa')).http, (await w.grant('U-O1', 'stk', 'testa', { reason: undefined })).http, (await w.grant('U-O1', 'stk', 'testa', { reason: '   ' })).http, (await w.grant('U-O1', 'stk', 'testa', { reason: 'x'.repeat(301) })).http]), '[400,400,400,400]');
  s.ok('a role that is not open yet is refused, to an Owner too', (await Promise.all(['dnm', 'dna', 'dnr', 'qat'].map(c => w.grant('U-O1', c, 'testb')))).every(q => q.http === 403));
  s.eq('end date in the past, now-ish text, seconds instead of ms', J([(await w.grant('U-O1', 'stk', 'testa', { to: Date.now() - 1 })).http, (await w.grant('U-O1', 'stk', 'testa', { to: 'tomorrow' })).http, (await w.grant('U-O1', 'stk', 'testa', { to: Math.floor(Date.now() / 1000) + 9e4 })).http]), '[400,400,400]');

  s.section('the person and the login');
  w = world(); w.owners();
  w.env.seed('employees', 'E-gone', { username: 'gone', status: 'active' });
  w.env.seed('employees', 'E-left', { username: 'testb', status: 'inactive' });
  w.env.seed('employees', 'E-pre', { username: 'prefilled', status: 'active' }); w.login('U-pre', 'prefilled@groovy.op');
  w.env.seed('employees', 'E-out', { username: 'outside', status: 'active' }); w.login('U-out', 'outside@partner.test');
  w.login(QA_UID, QA_EMAIL); w.env.seed('employees', 'E-qa', { username: QA_EMAIL.split('@')[0], status: 'active' });
  s.eq('no employee, an unknown one, an inactive one', J([(await w.call('U-O1', { action: 'grant', role: 'qcc', reason: 'abc' })).http, (await w.grant('U-O1', 'qcc', 'nobody')).http, (await w.grant('U-O1', 'qcc', 'left')).http]), '[400,404,404]');
  s.eq('a login that is named and does not exist', J([(await w.grant('U-O1', 'qcc', 'gone', { username: 'gone' })).http, (await w.grant('U-O1', 'qcc', 'gone', { uid: 'U-none' })).http]), '[404,404]');
  w.env.seed('employees', 'E-old', { username: require('../netlify/lib/legacy-logins.js').LEGACY_LOGIN_USERNAMES[5], status: 'active' });
  s.eq('a built-in username whose login is gone: no sign-up can ever make it', (await w.grant('U-O1', 'qcc', 'old')).http, 404);
  w.byUid['U-testd'].disabled = true;
  s.eq('a disabled login', (await w.grant('U-O1', 'qcc', 'testd')).http, 404);
  s.eq('somebody else\'s login, by uid and by username', J([(await w.grant('U-O1', 'qcc', 'testa', { uid: 'U-testb' })).http, (await w.grant('U-O1', 'qcc', 'testa', { username: 'testb' })).http]), '[409,409]');
  s.eq('a login with no account that is not a built-in one', (await w.grant('U-O1', 'qcc', 'pre')).http, 409);
  s.eq('an outside address, the test login', J([(await w.grant('U-O1', 'qcc', 'out', { uid: 'U-out' })).http, (await w.grant('U-O1', 'qcc', 'qa')).http]), '[403,403]');
  s.ok('none of these wrote anything', !w.env.writes.length);
  x = await w.grant('U-O1', 'acl', 'O2', { username: OWNER_EMAILS[1].split('@')[0] });
  s.ok('a built-in login (no account document) can hold a role; its claims get r and nothing else', x.http === 200 && J(w.env.claims['U-O2']) === J({ r: ['own', 'acl'] }));
  s.eq('by uid', (await w.grant('U-O1', 'stk', 'O2', { uid: 'U-O2' })).http, 200);

  s.section('nobody gives a role to themselves, except an Owner');
  w = world(); w.owners(); w.hold('opm', 'U-testa'); w.hold('qcm', 'U-testb');
  s.eq('the Operations Manager gives a floor role and HR Approver', J([(await w.grant('U-testa', 'ctl', 'testc')).http, (await w.grant('U-testa', 'hra', 'testc')).http]), '[200,200]');
  s.eq('but not to themselves', (await w.grant('U-testa', 'hra', 'testa')).http, 403);
  s.ok('and never Owner, Operations Manager, Payroll, Accounts or Partner', (await Promise.all(['own', 'opm', 'mgr', 'ppr', 'pck', 'pcl', 'acl', 'acc', 'ppv', 'xpr'].map(c => w.grant('U-testa', c, 'testd')))).every(q => q.http === 403));
  s.eq('the QC Manager gives checker and packing only', J([(await w.grant('U-testb', 'qcc', 'testd')).http, (await w.grant('U-testb', 'pkg', 'testd')).http, (await w.grant('U-testb', 'stk', 'testd')).http]), '[200,200,403]');
  w.login('U-second', 'second@groovy.op'); w.env.seed('user_accounts', 'U-second', { employeeId: 'E-testa', status: 'active' });
  s.eq('a second login of the same person is still themselves', (await w.grant('U-testa', 'hra', 'testa', { uid: 'U-second' })).http, 403);
  s.eq('an Owner may', (await w.grant('U-O1', 'pcl', 'O1')).http, 200);

  s.section('preparer and checker are two people');
  w = world(); w.owners();
  await w.grant('U-O1', 'ppr', 'testa');
  s.eq('refused, for an Owner too', (await w.grant('U-O1', 'pck', 'testa')).http, 409);
  w.login('U-second', 'second@groovy.op'); w.env.seed('user_accounts', 'U-second', { employeeId: 'E-testa', status: 'active' });
  s.eq('a second login does not get around it', (await w.grant('U-O1', 'pck', 'testa', { uid: 'U-second' })).http, 409);
  x = await Promise.all([w.grant('U-O1', 'ppr', 'testb'), w.grant('U-O2', 'pck', 'testb')]);
  s.eq('nor do two grants at the same moment', J(x.map(q => q.http).sort()), '[200,409]');

  s.section('ending a role');
  w = world(); w.owners(); w.hold('opm', 'U-testa');
  const g1 = await w.grant('U-testa', 'str', 'testb'), g2 = await w.grant('U-testa', 'stk', 'testb');
  s.eq('a stranger, no reason, an unknown id', J([(await w.remove('U-testc', g1.id)).http, (await w.remove('U-testa', g1.id, { reason: '' })).http, (await w.remove('U-testa', 'x')).http]), '[403,400,404]');
  x = await w.remove('U-testa', g1.id);
  const e1 = w.A()[g1.id];
  s.ok('the record is ended, not deleted, and says who and why', x.http === 200 && e1.to > 0 && e1.endedAt === e1.to && e1.endedBy === 'U-testa' && e1.endReason === 'Test reason' && e1.closing === null && e1.reason === 'Test reason', J(e1));
  s.ok('logged; the grant line is still there', w.L()[g1.id + '-end'].action === 'removal' && w.L()[g1.id + '-grant'].to === null);
  s.eq('the other role and every other claim stay', J(w.env.claims['U-testb']), J({ role: 'worker', empId: 'E-testb', k40: '9', later: { keep: true }, r: ['stk'] }));
  s.eq('ending it twice', (await w.remove('U-testa', g1.id)).http, 404);
  await w.remove('U-testa', g2.id);
  s.ok('the last role leaves no r behind', J(w.env.claims['U-testb']) === J({ role: 'worker', empId: 'E-testb', k40: '9', later: { keep: true } }));
  s.eq('the Operations Manager cannot end their own role', (await w.remove('U-testa', 'opm-U-testa')).http, 403);
  await w.remove('U-O1', 'opm-U-testa');
  s.eq('a role that was ended stops giving at once, whatever the old token says', (await w.grant('U-testa', 'str', 'testb')).http, 403);
  w.hold('qcc', 'U-testc'); delete w.byUid['U-testc'];
  s.eq('the role of a deleted login can be ended', (await w.remove('U-O1', 'qcc-U-testc')).http, 200);
  w.hold('qcc', 'U-testd'); w.env.claims['U-testd'].r = ['qcc']; w.byUid['U-testd'].disabled = true;
  s.ok('and of a disabled one, whose claims are cleaned too', (await w.remove('U-O1', 'qcc-U-testd')).http === 200 && w.r('U-testd') === '');
  w.hold('dnm', 'U-testb');
  s.eq('a role that may not be given can still be ended', (await w.remove('U-O1', 'dnm-U-testb')).http, 200);

  s.section('Owners');
  w = world();
  x = await w.call('U-O1', { action: 'list' });
  s.ok('before anyone is recorded the built-in owner logins count as Owner', x.http === 200 && x.bootstrap === true && x.grantable.length === R.ROL_TABLE.filter(y => y.grantable).length && !x.assignments.length);
  s.eq('a role given before that does not end it', J([(await w.grant('U-O2', 'qcc', 'testa')).http, (await w.grant('U-O2', 'pkg', 'testa')).http]), '[200,200]');
  s.eq('the first Owner to record is oneself, not somebody else', (await w.grant('U-O1', 'own', 'testa')).http, 409);
  s.eq('then oneself', (await w.grant('U-O1', 'own', 'O1')).http, 200);
  s.eq('from now on only recorded Owners count', (await w.grant('U-O2', 'qcc', 'testb')).http, 403);
  const only = Object.keys(w.A()).find(k => w.A()[k].code === 'own');
  s.eq('the only Owner cannot be ended, not by themselves', (await w.remove('U-O1', only)).http, 403);
  s.eq('no end date on an Owner role', (await w.grant('U-O1', 'own', 'O2', { to: Date.now() + DAY })).http, 400);
  const o2 = await w.grant('U-O1', 'own', 'O2');
  s.eq('an Owner cannot end their own Owner role, another Owner can', J([(await w.remove('U-O2', o2.id)).http, (await w.remove('U-O1', o2.id)).http]), '[403,200]');
  w = world(); w.owners(); w.hold('opm', 'U-testa');
  s.eq('nobody else can', (await w.remove('U-testa', 'own-U-O1')).http, 403);
  x = await Promise.all([w.remove('U-O1', 'own-U-O2'), w.remove('U-O2', 'own-U-O1')]);
  s.ok('two Owners ending each other at once: one stays', J(x.map(q => q.http).sort()) === '[200,403]' && Object.values(w.A()).filter(a => a.code === 'own' && a.endedAt === null).length === 1, J(x));
  s.eq('decideRemove refuses the last one by count as well', C.decideRemove({ caller: { uid: 'X', employeeIds: [], email: OWNER_EMAILS[0], username: 'x' }, open: [rec('own', 'Y', { from: T0 + 5 })], record: rec('own', 'Y', { from: T0 + 5 }), targetUsername: 'y', reason: 'abc', now: T0 }).status, 409);

  s.section('a cover and its end date');
  w = world(); w.owners(); w.hold('opm', 'U-testa');
  s.eq('at most 14 days, unless an Owner gives it', J([(await w.grant('U-testa', 'stl', 'testb', { to: G.rogDayEnd(Date.now() + 14 * DAY) + 1 })).http, (await w.grant('U-testa', 'stl', 'testb', { to: Date.now() + 14 * DAY })).http, (await w.grant('U-O1', 'stl', 'testc', { to: Date.now() + 40 * DAY })).http]), '[403,200,200]');
  await w.grant('U-O1', 'stk', 'testb');
  s.eq('it works while it lasts', w.r('U-testb'), 'stk,stl');
  clock = realNow() + 13 * DAY; await H.expiry();
  s.eq('a day early nothing ends', w.r('U-testb'), 'stk,stl');
  clock = realNow() + 15 * DAY;
  s.eq('a cover past its end gives nothing even before the clock has run', J((await w.call('U-O1', { action: 'list' })).assignments.filter(a => a.uid === 'U-testb').map(a => a.state).sort()), J(['active', 'expired']));
  x = JSON.parse((await H.expiry()).body).report;
  const cov = Object.keys(w.A()).find(k => w.A()[k].uid === 'U-testb' && w.A()[k].code === 'stl');
  s.ok('then the claims lose it, the record is ended and logged', w.r('U-testb') === 'stk' && w.r('U-testc') === 'stl' && x.ended === 1 && w.A()[cov].endedBy === 'expiry' && w.A()[cov].to < clock && w.L()[cov + '-end'].action === 'expiry', J(x));
  const n = w.env.writes.length; await H.expiry();
  s.eq('a second run writes nothing', w.env.writes.length, n);
  s.eq('it can be given again', (await w.grant('U-testa', 'stl', 'testb')).http, 200);
  clock = null;

  s.section('a record that runs out while the clock is looking');
  w = world(); w.owners(); clock = realNow();
  w.hold('ctl', 'U-testb', { to: clock + 10 }); w.env.claims['U-testb'].r = ['ctl'];
  { const gu = w.env.auth.getUser; w.env.auth.getUser = async u => { const v = await gu(u); if (u === 'U-testb') clock += 20; return v; }; }
  await H.expiry();
  s.ok('is left open until its code is really gone', w.A()['ctl-U-testb'].endedAt === null || w.r('U-testb') === '');
  await H.expiry();
  s.ok('and the next run ends both', w.A()['ctl-U-testb'].endedAt !== null && w.r('U-testb') === '');
  clock = null;

  s.section('a label needs no login and touches no claims');
  for (const [code, id] of [['bnd', 'bundling_worker'], ['fac', 'facilities_staff']]) {
    s.section(id);
    w = world(); w.owners(); w.hold('opm', 'U-testa');
    w.env.seed('employees', 'E-nologin', { status: 'active' }); w.env.seed('employees', 'E-nologin2', { username: '', status: 'active' }); w.env.seed('employees', 'E-left', { status: 'inactive' });
    // Any look at a login other than the caller's, and any claims write, is counted.
    let touched = 0; const gu = w.env.auth.getUser, set = w.env.auth.setCustomUserClaims, before = J(w.env.claims);
    w.env.auth.getUser = async u => { if (u !== 'U-O1' && u !== 'U-testa') touched++; return gu(u); };
    w.env.auth.setCustomUserClaims = async (u, c) => { touched++; return set(u, c); };
    x = await w.grant('U-testa', code, 'nologin');
    const la = w.A()[x.id];
    s.ok('the Operations Manager gives it to an employee without a login', x.http === 200 && J(x.codes) === '[]' && la.role === id && la.uid === null && la.employeeId === 'E-nologin' && la.reason === 'Test reason' && w.L()[x.id + '-grant'].uid === null, J(la));
    s.eq('twice is refused, the next person is not', J([(await w.grant('U-O1', code, 'nologin')).http, (await w.grant('U-O1', code, 'nologin2')).http]), '[409,200]');
    const lb = await w.grant('U-O1', code, 'testb', { uid: 'U-testb' });
    s.ok('a login that is named is not recorded', lb.http === 200 && w.A()[lb.id].uid === null);
    s.eq('unknown or inactive employee, no reason, a past end date', J([(await w.grant('U-O1', code, 'nobody')).http, (await w.grant('U-O1', code, 'left')).http, (await w.grant('U-O1', code, 'testc', { reason: '' })).http, (await w.grant('U-O1', code, 'testc', { to: 5 })).http]), '[404,404,400,400]');
    s.eq('not to oneself, except an Owner', J([(await w.grant('U-testa', code, 'testa')).http, (await w.grant('U-O1', code, 'O1')).http]), '[403,200]');
    s.eq('a cover is at most 14 days here too', (await w.grant('U-testa', code, 'testc', { to: Date.now() + 15 * DAY })).http, 403);
    s.ok('it shows in the list', (await w.call('U-testa', { action: 'list' })).assignments.filter(a => a.code === code && a.uid === null && a.state === 'active').length === 4);
    s.eq('ending it needs a reason', (await w.remove('U-testa', x.id, { reason: '' })).http, 400);
    const end = await w.remove('U-testa', x.id);
    s.ok('it is ended and logged the same way', end.http === 200 && w.A()[x.id].endedBy === 'U-testa' && w.A()[x.id].closing === null && w.L()[x.id + '-end'].action === 'removal');
    s.ok('and nobody else\'s label with it', w.A()[lb.id].endedAt === null);
    const cv = await w.grant('U-O1', code, 'nologin', { to: Date.now() + DAY });
    s.ok('no login was looked at and no claims were written', touched === 0 && J(w.env.claims) === before, touched + ' touches');
    clock = realNow() + 2 * DAY; x = JSON.parse((await H.expiry()).body); clock = null;
    s.ok('its end date works, and the clock does not count it as a failing login', x.ok && x.report.ended === 1 && x.report.people === 3 && w.A()[cv.id].endedBy === 'expiry', J(x));
    w.hold(code, 'U-testd', { uid: null, closing: { by: 'U-O1', reason: 'abc', at: 1 } });
    await H.expiry();
    s.ok('a half removal of one is finished', w.A()[code + '-U-testd'].endedAt !== null);
    w.env.claims['U-testc'].r = [code, 'str']; w.hold('str', 'U-testc');
    await w.call('U-O1', { action: 'resync', uid: 'U-testc' });
    s.eq('a token that carries it loses it at the next repair', w.r('U-testc'), 'str');
    w.hold(code, 'U-testd', { uid: 'U-testd' }); w.env.claims['U-testd'].r = [code];
    s.eq('and it gives its holder no say', (await w.grant('U-testd', 'qcc', 'testb')).http, 403);
  }

  s.section('two at once');
  w = world(); w.owners(); w.hold('opm', 'U-testc');
  { // every claims write is slow, and the first one the slowest: the older answer would land last
    const set = w.env.auth.setCustomUserClaims; let k = 0;
    w.env.auth.setCustomUserClaims = async (u, c) => { const wait = 30 - 8 * Math.min(3, k++); await new Promise(r => setTimeout(r, wait)); return set(u, c); };
  }
  x = await Promise.all([w.grant('U-O1', 'qcc', 'testa'), w.grant('U-O2', 'pkg', 'testa'), w.grant('U-testc', 'stk', 'testa')]);
  s.ok('three grants for one person: no code is lost', x.every(q => q.http === 200) && w.r('U-testa') === 'qcc,pkg,stk', w.r('U-testa'));
  x = await Promise.all([w.remove('U-O1', x[0].id), w.grant('U-O2', 'ffo', 'testa')]);
  s.ok('a removal and a grant together: the removed one stays away', x.every(q => q.http === 200) && w.r('U-testa') === 'pkg,stk,ffo', w.r('U-testa'));
  x = await Promise.all([w.grant('U-O1', 'str', 'testb'), w.grant('U-O2', 'str', 'testb')]);
  s.eq('the same role twice at once is recorded once', J(x.map(q => q.http).sort()), '[200,409]');

  s.section('a stop between the writes never leaves more than is recorded');
  w = world(); w.owners(); w.env.authFail = 'claims';
  x = await w.grant('U-O1', 'qcc', 'testa');
  s.ok('grant: recorded, not working yet, and it says so', x.http === 502 && x.recorded === true && w.A()[x.id].endedAt === null && w.r('U-testa') === '');
  w.env.authFail = null;
  s.ok('the clock repairs it', JSON.parse((await H.expiry()).body).report.repaired >= 1 && w.r('U-testa') === 'qcc');
  w.env.authFail = 'claims';
  const bad = await w.remove('U-O1', x.id);
  s.ok('removal: not finished, so the record is still open and marked', bad.http === 502 && w.A()[x.id].endedAt === null && !!w.A()[x.id].closing && w.r('U-testa') === 'qcc' && !w.L()[x.id + '-end']);
  s.eq('the list shows it as ending', (await w.call('U-O1', { action: 'list' })).assignments.find(a => a.id === x.id).state, 'ending');
  w.env.authFail = null;
  s.ok('asking again finishes it, in the name of who began it', (await w.remove('U-O2', x.id)).http === 200 && w.r('U-testa') === '' && w.A()[x.id].endedBy === 'U-O1');
  w.hold('own', 'U-testd'); w.env.claims['U-testd'].r = ['own']; w.env.authFail = 'claims';
  await w.remove('U-O1', 'own-U-testd');
  s.eq('an Owner whose removal has begun can give nothing', (await w.grant('U-testd', 'qcc', 'testb')).http, 403);
  s.eq('a clock run that fails says so', (await H.expiry()).statusCode, 500);
  w.env.authFail = null; await H.expiry();
  s.ok('the clock finishes a half removal', w.A()['own-U-testd'].endedAt !== null && w.r('U-testd') === '' && w.L()['own-U-testd-end'].by === 'U-O1');
  // A stop after the claims, before the record is ended.
  w.hold('str', 'U-testb', { closing: { by: 'U-O1', reason: 'abc', at: 1 } });
  await H.expiry();
  s.ok('...also when only the record was left', w.A()['str-U-testb'].endedAt !== null);
  // Claims that say too much with no open record: a late write of an older answer.
  w.env.claims['U-testd'].r = ['own', 'str'];
  await H.expiry();
  s.eq('a leftover code of a role ended today is swept', w.r('U-testd'), '');
  { const f = w.env.auth.getUser; w.hold('stk', 'U-testa'); w.hold('stk', 'U-testc'); w.env.auth.getUser = async u => { if (u === 'U-testa') throw new Error('net'); return f(u); };
    await H.expiry(); s.eq('one failing login does not stop the others', w.r('U-testc'), 'stk'); }

  s.section('resync');
  w = world(); w.owners(); w.env.claims['U-testc'] = { role: 'worker', later: 1, r: ['own'] };
  x = await w.call('U-O1', { action: 'resync', uid: 'U-testc' });
  s.ok('a code nobody recorded is taken off, the rest stays', x.http === 200 && x.report.repaired === 1 && J(w.env.claims['U-testc']) === J({ role: 'worker', later: 1 }));
  w.env.claims['U-O2'] = { r: ['own', 'qcc'] };
  s.ok('everyone at once', (await w.call('U-O1', { action: 'resync' })).report.people === 2 && w.r('U-O2') === 'own' && w.r('U-O1') === 'own');
  s.eq('a bad uid', (await w.call('U-O1', { action: 'resync', uid: 'a/b' })).http, 400);

  s.section('too much for one login');
  w = world(); w.owners(); w.env.claims['U-testa'] = { role: 'worker', big: 'x'.repeat(868) };
  x = await w.grant('U-O1', 'qcc', 'testa');
  s.ok('refused before anything is recorded', x.http === 409 && !w.env.writes.length, J(x));

  s.section('list');
  w = world(); w.owners(); w.hold('qcm', 'U-testa'); w.hold('qcc', 'U-testb'); w.hold('ppr', 'U-testc');
  s.eq('an Owner sees every open role', (await w.call('U-O1', { action: 'list' })).assignments.length, 5);
  x = await w.call('U-testa', { action: 'list' });
  s.ok('anyone else only the roles they may give', J(x.assignments.map(a => a.code)) === J(['qcc']) && J(x.grantable) === J(['qcc', 'pkg']));

  s.section('employees in the second HR database');
  {
    w = world(); w.owners(); delete w.env.cols.employees;
    const hr = stub.make(); hr.seed('employees', 'E-testa', { username: 'testa', status: 'active' });
    const inner = Module._load;
    Module._load = function (req) { return req === 'firebase-admin/firestore' ? { getFirestore: () => hr.db } : inner.apply(this, arguments); };
    process.env.HRM_DB = '1';
    try { x = await w.grant('U-O1', 'qcc', 'testa'); } finally { delete process.env.HRM_DB; Module._load = inner; }
    s.ok('the person is read there, the records stay in the default one', x.http === 200 && !!w.A()[x.id] && !hr.writes.length);
  }

  await require('./roles-step4.js')({ s, world, H, logs, setClock: t => { clock = t; }, realNow });

  s.ok('no address, token or reason is ever logged', logs.length > 0 && !logs.some(l => /@|Test reason|U-|E-/.test(l)), logs.length + ' lines');
  Date.now = realNow;
}

function sources(s) {
  s.section('in the repo');
  const files = [];
  const walk = d => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).forEach(e => { if (e.name === 'node_modules' || e.name.startsWith('.')) return; const p = d + '/' + e.name; if (e.isDirectory()) walk(p); else if (/\.(c?js|mjs|ts|vue)$/.test(e.name)) files.push(p); });
  ['netlify', 'scripts', 'tools', 'js', 'design', 'hrm-portal/src', 'hrm-portal/scripts'].forEach(walk);
  // The test-copy seed fills a throwaway emulator with fresh users; it can never reach a real login.
  const SEED = 'tools/testcopy/seed.mjs';
  const writers = [], bad = [];
  files.forEach(f => {
    const code = read(f).replace(/^\s*\/\/.*$/gm, '');
    for (const m of code.matchAll(/setCustomUserClaims|customAttributes|customUserClaims/g)) {
      writers.push(f);
      const near = code.slice(0, m.index), call = code.slice(m.index).match(/^setCustomUserClaims\(\s*[\w.]+,\s*([^;\n]+)\)/);
      const arg = call ? call[1].trim() : '';
      const merged = /^\w+$/.test(arg) && new RegExp('const ' + arg + ' = core\\.mergeRoleClaims\\(').test(near);
      if (f !== SEED && !/^rolesCore\.mergeRoleClaims\(core\.buildClaims\(/.test(arg) && !merged) bad.push(f + ': ' + (arg || m[0]));
    }
  });
  s.eq('claims are written only through mergeRoleClaims, for a new login on top of buildClaims', bad.join(' | ') || 'none', 'none');
  s.eq('and only in these files', J(Array.from(new Set(writers)).sort()), J(['netlify/functions/signup-activate.js', 'netlify/lib/roles-server.js', SEED]));
  s.ok('signup-activate writes claims once, on the user it has just created', /createUser\([\s\S]{0,700}?setCustomUserClaims\(uid, rolesCore\.mergeRoleClaims\(core\.buildClaims\(/.test(read('netlify/functions/signup-activate.js')) && read('netlify/functions/signup-activate.js').split('setCustomUserClaims(').length === 2);
  const tokens = files.filter(f => f.startsWith('netlify/')).flatMap(f => read(f).replace(/^\s*\/\/.*$/gm, '').split('createCustomToken(').slice(1).map(t => t.slice(0, t.indexOf(')'))));
  s.ok('no custom token (act-as, passkey) carries r: an acting session has the roles of the person it acts as', tokens.length === 3 && !tokens.some(t => /\br\s*[:,}]/.test(t.replace(/actId: ref\.id/, ''))), J(tokens));
  const rules = ['firestore.rules'].concat(fs.readdirSync(ROOT).filter(f => /\.rules$/.test(f) && f !== 'firestore.rules'));
  s.ok('no rule names the three collections and no catch-all reaches them: clients are refused', rules.every(f => { const t = read(f).replace(/\/\/.*$/gm, ''); return !/role_assignments|role_log|role_tasks/.test(t) && !/=\*\*\}/.test(t) && !/match \/\{(?!database\})[^}]*\}/.test(t); }), rules.join());
  s.ok('only the one module writes the records, and never deletes', files.filter(f => /role_assignments|role_log/.test(read(f).replace(/^\s*(\/\/|\*|\/\*).*$/gm, ''))).join() === 'netlify/lib/roles-server.js' && !/\.delete\(/.test(read('netlify/lib/roles-server.js')));
  s.ok('the tasks likewise, and nothing about roles ever disables or deletes a login', files.filter(f => /['"]role_tasks['"]/.test(read(f))).join() === 'netlify/lib/roles-leaver.js' && ['netlify/lib/roles-server.js', 'netlify/lib/roles-people.js', 'netlify/lib/roles-leaver.js', 'netlify/functions/role-grant.js', 'netlify/functions/role-expiry.js'].every(f => !/updateUser|deleteUser|revokeRefreshTokens|\.delete\(/.test(read(f))));
  s.ok('the server asks js/roles-give.js and keeps no rule of its own', /GIVE\.rogCheck\(/.test(read('netlify/lib/roles-server-core.js')) && files.filter(f => f.startsWith('netlify/') && /rolCanGrant\(|rolConflict\(/.test(read(f)) && !f.endsWith('hrm-roles.mjs')).join() === 'netlify/functions/role-grant.js');
  s.ok('netlify.toml runs the clock every 15 minutes', /\[functions\."role-expiry"\]\n  schedule = "\*\/15 \* \* \* \*"/.test(read('netlify.toml')));
}
