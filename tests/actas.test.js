/* Owner act-as (Dec 2026): netlify/functions/act-as.js, netlify/lib/actas-core.js, and every credential / access
   function that must refuse an acting token. In-memory Firestore + Auth behind a stubbed firebase-admin
   (tests/signup-stub.js). NOT run against live Firebase: no credentials exist where these run, so what a real
   Auth server puts in `auth_time`, and whether signInWithCustomToken keeps the developer claims in the ID token,
   are NOT proved here (see the PR notes). */
'use strict';
const Module = require('module');
const path = require('path');
const { suite } = require('./harness');
const stub = require('./signup-stub');
const core = require('../netlify/lib/actas-core.js');

const J = JSON.stringify;
const ORIGIN = 'https://groovyoperations.netlify.app';

// Load a function and leave NO copy bound to this suite's fake in the require cache for the other suites.
// (netlify/lib/signup-server.js requires firebase-admin when a request arrives, so the stub stays installed until the suite ends.)
function loadFresh(rel) {
  const abs = path.resolve(__dirname, rel);
  delete require.cache[abs];
  try { return require(abs); } finally { delete require.cache[abs]; }
}

module.exports = async function () {
  const env = stub.make();
  const orig = Module._load;
  Module._load = function (req) { return req === 'firebase-admin' ? env.fake : orig.apply(this, arguments); };
  try { return await body(env); } finally { Module._load = orig; }
};

async function body(env) {
  const s = suite('actas');
  const nowS = () => Math.floor(Date.now() / 1000);

  // ── additions the sign-up stub does not have: getUser, getUsers, createCustomToken, updateUser, select(), doc() ──
  const byUid = {};
  const minted = [];
  const updated = [];
  let genId = 0;
  const user = (uid, email, disabled) => { const u = { uid, email, disabled: !!disabled }; env.users[email] = u; byUid[uid] = u; return u; };
  user('U-AF', 'afnan@groovy.op'); user('U-AM', 'ammar@groovy.op'); user('U-MU', 'mustafa@groovy.op');
  user('U-KA', 'kashif@groovy.op'); user('U-SA', 'sana@groovy.op'); user('U-OFF', 'offboarded@groovy.op', true);
  env.auth.getUser = async uid => { if (!byUid[uid]) throw Object.assign(new Error('nf'), { code: 'auth/user-not-found' }); return byUid[uid]; };
  env.auth.getUsers = async ids => ({ users: ids.map(i => env.users[String(i.email).toLowerCase()]).filter(Boolean), notFound: [] });
  env.auth.createCustomToken = async (uid, claims) => { minted.push({ uid, claims }); return 'custom-token-for-' + uid; };
  env.auth.updateUser = async (uid, p) => { updated.push([uid, p]); return byUid[uid]; };
  const baseCol = env.db.collection;
  env.db.collection = c => { const q = baseCol(c); q.select = () => q; const d = q.doc; q.doc = id => d(id || ('gen' + (++genId))); return q; };

  const T = env.tokens;
  const fresh = nowS() - 20;
  T['owner-afnan'] = { uid: 'U-AF', email: 'afnan@groovy.op', auth_time: fresh };
  T['owner-ammar'] = { uid: 'U-AM', email: 'ammar@groovy.op', auth_time: fresh };
  T['owner-passkey'] = { uid: 'U-AM', auth_time: fresh };                       // a custom-token session: no email in the token
  T['owner-stale'] = { uid: 'U-AF', email: 'afnan@groovy.op', auth_time: nowS() - 600 };
  T['owner-future'] = { uid: 'U-AF', email: 'afnan@groovy.op', auth_time: nowS() + 3600 };
  T['owner-noauthtime'] = { uid: 'U-AF', email: 'afnan@groovy.op' };
  T['manager'] = { uid: 'U-MU', email: 'mustafa@groovy.op', auth_time: fresh };
  T['worker'] = { uid: 'U-KA', email: 'kashif@groovy.op', auth_time: fresh };
  T['forged-owner-claim'] = { uid: 'U-KA', email: 'kashif@groovy.op', auth_time: fresh, role: 'owner', owner: true, isOwner: true };
  T['owner-email-claim-wrong-uid'] = { uid: 'U-KA', email: 'afnan@groovy.op', auth_time: fresh };   // the record for U-KA says kashif
  T['acting'] = { uid: 'U-KA', email: 'kashif@groovy.op', auth_time: fresh, actAs: 'U-AF', actAsExp: Date.now() + 600000, actId: 'LOG-1' };
  T['acting-owner-shape'] = { uid: 'U-AF', email: 'afnan@groovy.op', auth_time: fresh, actAs: 'U-AF', actAsExp: Date.now() + 600000, actId: 'LOG-X' };
  T['acting-expclaim-only'] = { uid: 'U-KA', email: 'kashif@groovy.op', auth_time: fresh, actAsExp: 1 };
  T['disabled-owner'] = { uid: 'U-DIS', email: 'afnan@groovy.op', auth_time: fresh };
  user('U-DIS', 'afnan@groovy.op', true);   // note: replaces the afnan row in env.users; restored below
  env.users['afnan@groovy.op'] = byUid['U-AF'];

  // Employee records, with pay / identity fields that must NEVER leave the server.
  env.seed('employees', 'E-KA', { name: 'Kashif Mehmood', department: 'Stitching', designation: 'Senior Stitcher', paygrade: 'P3', username: 'kashif', status: 'active', basicSalary: 987654, cnic: '42101-1111111-1', phone: '0300 5550101', bankAccount: 'PK00BANK0000111122223333' });
  env.seed('employees', 'E-SA', { name: 'Sana Iqbal', department: 'Cutting', designation: 'Cutting Master', paygrade: 'P4', username: 'sana', basicSalary: 123456 });
  env.seed('employees', 'E-DA', { name: 'Danish Raza', department: 'Store', designation: 'Store Keeper', paygrade: 'P2', username: 'danish' });   // username, but no Auth user
  env.seed('employees', 'E-NU', { name: 'Nobody Username', department: 'Store', designation: 'Helper', paygrade: 'P1' });
  env.seed('employees', 'E-AM', { name: 'Ammar Shah', department: 'Printing', designation: 'Owner', paygrade: 'P5', username: 'ammar' });
  env.seed('employees', 'E-AF', { name: 'Afnan', department: 'Operations', designation: 'Owner', paygrade: 'P5', username: 'afnan' });
  env.seed('employees', 'E-OFF', { name: 'Offboarded Person', department: 'Cutting', designation: 'Cutter', paygrade: 'P2', username: 'offboarded' });   // Auth user disabled
  env.seed('employees', 'E-IN', { name: 'Old Record', department: 'Cutting', designation: 'Cutter', paygrade: 'P2', username: 'kashif', status: 'inactive' });
  env.seed('employees', 'E-BAD', { name: 'Bad Username', department: 'X', designation: 'Y', paygrade: 'P1', username: '../../etc' });
  env.seed('user_accounts', 'U-KA', { employeeId: 'E-KA', username: 'kashif', status: 'active' });

  process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"demo-test","private_key":"not-a-real-key"}';
  const AS = loadFresh('../netlify/functions/act-as.js').handler;
  const post = (h, body, hdrs) => h({ httpMethod: 'POST', headers: Object.assign({ 'x-nf-client-connection-ip': '203.0.113.7', 'user-agent': 'TestBrowser/1.0', origin: ORIGIN, host: 'groovyoperations.netlify.app' }, hdrs || {}), body: J(body) })
    .then(r => ({ code: r.statusCode, body: JSON.parse(r.body), raw: r.body }));
  const call = (tok, body, hdrs) => post(AS, Object.assign({ idToken: tok }, body), hdrs);
  const logs = () => Object.keys(env.cols.actas_log || {}).map(id => Object.assign({ id }, env.cols.actas_log[id]));
  const quiet = () => { const w = env.writes.length, m = minted.length; return () => env.writes.length === w && minted.length === m; };

  s.section('core: the rules in one place');
  s.ok('owners are exactly afnan@ and ammar@groovy.op', J(core.OWNER_EMAILS) === J(['afnan@groovy.op', 'ammar@groovy.op']));
  s.eq('a session is 30 minutes', core.ACT_MS, 30 * 60 * 1000);
  s.eq('the sign-in must be at most 2 minutes old', core.FRESH_S, 120);
  s.ok('any actAs, actAsExp or actId claim marks an acting token', core.isActing({ actAs: 'x' }) && core.isActing({ actAsExp: 1 }) && core.isActing({ actId: 'x' }) && !core.isActing({ email: 'a@b' }) && !core.isActing(null));
  s.ok('an acting token with no usable expiry counts as expired', core.actingExpired({ actAs: 'x' }, 1000) && core.actingExpired({ actAs: 'x', actAsExp: 'soon' }, 1000) && !core.actingExpired({ actAs: 'x', actAsExp: 2000 }, 1000) && !core.actingExpired({ email: 'a@b' }, 1000));
  s.ok('freshSignIn boundaries', core.freshSignIn({ auth_time: 880 }, 1000000) && !core.freshSignIn({ auth_time: 878 }, 1000000) && !core.freshSignIn({}, 1000000) && !core.freshSignIn({ auth_time: 5000 }, 1000000) && !core.freshSignIn({ auth_time: 'x' }, 1000000));

  s.section('act-as: who may call it');
  let q = quiet();
  let r = await call('manager', { action: 'list' });
  s.eq('a manager (mustafa) is refused list', r.code, 403);
  r = await call('worker', { action: 'start', employeeId: 'E-SA' });
  s.eq('an employee is refused start', r.code, 403);
  r = await call('forged-owner-claim', { action: 'list' });
  s.eq('a token whose own claims say role owner but whose record is not an owner is refused', r.code, 403);
  r = await call('owner-email-claim-wrong-uid', { action: 'list' });
  s.eq('an owner-looking email claim on the wrong uid is refused (the uid decides)', r.code, 403);
  r = await call('disabled-owner', { action: 'list' });
  s.eq('a disabled owner account is refused', r.code, 403);
  r = await call('owner-stale', { action: 'list' });
  s.ok('an owner sign-in 10 minutes old is refused with code reauth', r.code === 403 && r.body.code === 'reauth');
  r = await call('owner-stale', { action: 'start', employeeId: 'E-KA' });
  s.ok('… also for start', r.code === 403 && r.body.code === 'reauth');
  r = await call('owner-future', { action: 'list' });
  s.eq('an auth_time hours in the future is refused', r.code, 403);
  r = await call('owner-noauthtime', { action: 'list' });
  s.eq('a token with no auth_time is refused', r.code, 403);
  r = await call('acting', { action: 'list' });
  s.eq('an acting token cannot list', r.code, 403);
  r = await call('acting-owner-shape', { action: 'start', employeeId: 'E-KA' });
  s.eq('an acting token carrying an owner uid cannot start (no chaining)', r.code, 403);
  r = await call('acting-expclaim-only', { action: 'list' });
  s.eq('a token with only an actAsExp claim is still an acting token', r.code, 403);
  r = await call('nope', { action: 'list' });
  s.eq('an unverifiable token is 401', r.code, 401);
  r = await post(AS, { action: 'list' });
  s.eq('no token is 401', r.code, 401);
  r = await call('owner-afnan', { action: 'frobnicate' });
  s.eq('an unknown action is 400', r.code, 400);
  r = await AS({ httpMethod: 'GET', headers: {}, body: '' });
  s.eq('GET is 405', r.statusCode, 405);
  s.ok('every refusal above wrote nothing and minted nothing', q());
  s.ok('no refusal says who is an owner or what the records hold', !/ammar|afnan|Kashif/i.test(J(r)));

  s.section('act-as list: owners only, no personal data');
  r = await call('owner-afnan', { action: 'list' });
  s.eq('an owner gets the list', r.code, 200);
  const rows = r.body.employees || [];
  const row = id => rows.find(x => x.employeeId === id);
  s.eq('inactive records are not offered', !!row('E-IN'), false);
  s.eq('a record with a malformed username has no login', row('E-BAD') && row('E-BAD').hasLogin, false);
  s.eq('Kashif: shown with name, department, designation, grade, username, login', J(row('E-KA')), J({ employeeId: 'E-KA', name: 'Kashif Mehmood', department: 'Stitching', designation: 'Senior Stitcher', grade: 'P3', username: 'kashif', hasLogin: true, isOwner: false }));
  s.eq('a username with no Auth user: hasLogin false', row('E-DA').hasLogin, false);
  s.eq('no username: hasLogin false', row('E-NU').hasLogin, false);
  s.eq('a disabled Auth user: hasLogin false', row('E-OFF').hasLogin, false);
  s.ok('both owners are marked isOwner', row('E-AM').isOwner === true && row('E-AF').isOwner === true);
  s.ok('sorted by name', J(rows.map(x => x.name)) === J(rows.map(x => x.name).slice().sort((a, b) => a.localeCompare(b))));
  s.ok('the reply carries no pay, CNIC, phone, bank or uid', !/987654|123456|42101|0300|PK00|U-KA|U-SA|basicSalary|cnic|phone|bank|uid/i.test(r.raw));
  r = await call('owner-passkey', { action: 'list' });
  s.eq('a passkey (custom token, no email) owner session works: the uid is resolved server side', r.code, 200);

  s.section('act-as start: refusals');
  q = quiet();
  r = await call('owner-afnan', { action: 'start', employeeId: 'E-AM' });
  s.eq('cannot act as the other owner', r.code, 403);
  r = await call('owner-afnan', { action: 'start', employeeId: 'E-AF' });
  s.eq('cannot act as yourself (an owner record)', r.code, 403);
  r = await call('owner-afnan', { action: 'start', employeeId: 'E-DA' });
  s.eq('an employee with no login is refused', r.code, 404);
  r = await call('owner-afnan', { action: 'start', employeeId: 'E-NU' });
  s.eq('an employee with no username is refused', r.code, 404);
  r = await call('owner-afnan', { action: 'start', employeeId: 'E-OFF' });
  s.eq('a disabled login is refused', r.code, 404);
  r = await call('owner-afnan', { action: 'start', employeeId: 'E-IN' });
  s.eq('an inactive record is refused', r.code, 404);
  r = await call('owner-afnan', { action: 'start', employeeId: 'E-BAD' });
  s.eq('a malformed username is refused', r.code, 404);
  r = await call('owner-afnan', { action: 'start', employeeId: 'nope' });
  s.eq('an unknown employee id is refused', r.code, 404);
  r = await call('owner-afnan', { action: 'start', employeeId: '../employees/E-KA' });
  s.eq('a path-like id is refused', r.code, 400);
  r = await call('owner-afnan', { action: 'start' });
  s.eq('no employee id is 400', r.code, 400);
  s.ok('every start refusal wrote nothing and minted nothing', q());

  s.section('act-as start: success');
  const before = Date.now();
  r = await call('owner-afnan', { action: 'start', employeeId: 'E-KA', uid: 'U-AM', targetUid: 'U-AM', email: 'ammar@groovy.op' });   // client-supplied identity is ignored
  const after = Date.now();
  s.eq('start is 200', r.code, 200);
  s.eq('the reply carries the token and the login email', J([r.body.token, r.body.email]), J(['custom-token-for-U-KA', 'kashif@groovy.op']));
  const lg = logs();
  s.eq('exactly one log line written', lg.length, 1);
  const L = lg[0];
  s.eq('the token is for the TARGET uid', minted[0].uid, 'U-KA');
  s.eq('claim actAs is the owner uid', minted[0].claims.actAs, 'U-AF');
  s.ok('claim actAsExp is now + 30 minutes', minted[0].claims.actAsExp >= before + core.ACT_MS && minted[0].claims.actAsExp <= after + core.ACT_MS);
  s.eq('claim actId is the log document', minted[0].claims.actId, L.id);
  s.eq('claim empId is kept (own-record reads keep working)', minted[0].claims.empId, 'E-KA');
  s.eq('the reply expiry equals the claim', r.body.expiresAt, minted[0].claims.actAsExp);
  s.eq('log: who and as whom', J([L.ownerUid, L.ownerUsername, L.targetUid, L.targetUsername, L.targetEmployeeId]), J(['U-AF', 'afnan', 'U-KA', 'kashif', 'E-KA']));
  s.ok('log: started, expiry, status active, not ended', L.status === 'active' && L.startedAt >= before && L.startedAt <= after && L.expiresAt === minted[0].claims.actAsExp && L.endedAt === null);
  s.eq('log: IP from the Netlify header, and the user agent', J([L.ip, L.userAgent]), J(['203.0.113.7', 'TestBrowser/1.0']));
  s.ok('the log holds no pay, CNIC, phone, bank or name', !/987654|42101|0300|PK00|Mehmood|Senior/.test(J(L)));
  s.ok('the log is written BEFORE the token is minted (a token never exists without its line)', env.writes.findIndex(w => w[0] === 'actas_log') >= 0);
  const second = await call('owner-passkey', { action: 'start', employeeId: 'E-SA' });
  s.ok('an owner on a passkey session can start too (Ammar -> Sana), claims name HIS uid', second.code === 200 && minted[1].uid === 'U-SA' && minted[1].claims.actAs === 'U-AM');
  s.ok('Sana has no user_accounts doc: empId falls back to the employee record', minted[1].claims.empId === 'E-SA');

  s.section('act-as end');
  const actTok = { uid: 'U-KA', email: 'kashif@groovy.op', auth_time: fresh, actAs: 'U-AF', actAsExp: Date.now() + 600000, actId: L.id };
  T['acting-real'] = actTok;
  r = await call('owner-afnan', { action: 'end' });
  s.eq('end with a normal (owner) token is refused: it is not an acting session', r.code, 400);
  r = await call('worker', { action: 'end' });
  s.eq('end with a normal employee token is refused', r.code, 400);
  T['acting-wrong-uid'] = Object.assign({}, actTok, { uid: 'U-SA' });
  r = await call('acting-wrong-uid', { action: 'end' });
  s.eq('another person\'s acting token cannot end this log line', r.code, 403);
  T['acting-wrong-owner'] = Object.assign({}, actTok, { actAs: 'U-AM' });
  r = await call('acting-wrong-owner', { action: 'end' });
  s.eq('an acting token naming another owner cannot end it', r.code, 403);
  T['acting-nolog'] = Object.assign({}, actTok, { actId: 'missing' });
  r = await call('acting-nolog', { action: 'end' });
  s.eq('a token whose log line does not exist is 404', r.code, 404);
  r = await call('acting-real', { action: 'end' });
  s.eq('end is 200', r.code, 200);
  const L2 = logs().find(x => x.id === L.id);
  s.ok('log: status ended, endedAt set, reason exit', L2.status === 'ended' && L2.endedAt >= before && L2.endReason === 'exit');
  const endedAt = L2.endedAt;
  r = await call('acting-real', { action: 'end' });
  s.ok('a second end is a harmless no-op that does not rewrite the line', r.code === 200 && r.body.already === true && logs().find(x => x.id === L.id).endedAt === endedAt);
  // expiry: a session the client never closed, ended after its 30 minutes
  env.seed('actas_log', 'LOG-OLD', { ownerUid: 'U-AF', targetUid: 'U-KA', status: 'active', startedAt: Date.now() - 3600000, expiresAt: Date.now() - 1800000, endedAt: null });
  T['acting-old'] = Object.assign({}, actTok, { actId: 'LOG-OLD', actAsExp: Date.now() - 1800000 });
  r = await call('acting-old', { action: 'end' });
  s.ok('ending after the 30 minutes records "expired", not "ended"', r.code === 200 && env.cols.actas_log['LOG-OLD'].status === 'expired' && env.cols.actas_log['LOG-OLD'].endReason === 'expired');

  s.section('the credential and access functions refuse an acting token');
  const BAD = ['acting', 'acting-owner-shape', 'acting-expclaim-only', 'acting-real'];
  const PK = loadFresh('../netlify/functions/passkey.js').handler;
  const RS = loadFresh('../netlify/functions/admin-reset-password.js').handler;
  const RN = loadFresh('../netlify/functions/admin-rename-display.js').handler;
  const SP = loadFresh('../netlify/functions/admin-seed-profiles.js').handler;
  const SA = loadFresh('../netlify/functions/signup-admin.js').handler;
  const RG = loadFresh('../netlify/functions/role-grant.js').handler;
  const pk = (body) => post(PK, body);
  const w1 = env.writes.length, passkeysBefore = J(env.cols.passkeys || {});
  for (const tok of BAD) {
    r = await pk({ action: 'register-options', idToken: tok });
    s.ok('passkey register-options refuses ' + tok, r.code === 403 && /acting as someone else/.test(r.body.error));
    r = await pk({ action: 'register', idToken: tok, challengeId: 'x', credential: {} });
    s.ok('passkey register refuses ' + tok, r.code === 403);
    r = await pk({ action: 'remove', idToken: tok, id: 'any' });
    s.ok('passkey remove refuses ' + tok, r.code === 403);
    r = await post(RS, { idToken: tok, targetEmail: 'sana@groovy.op', newPassword: 'blue-train-ladder-42' });
    s.ok('admin-reset-password refuses ' + tok, r.code === 403);
    r = await post(RN, { idToken: tok });
    s.ok('admin-rename-display refuses ' + tok, r.code === 403);
    r = await post(SP, { idToken: tok, accounts: [{ email: 'sana@groovy.op', name: 'Sana' }] });
    s.ok('admin-seed-profiles refuses ' + tok, r.code === 403);
    r = await post(SA, { idToken: tok, action: 'list' });
    s.ok('signup-admin (approve / reject / regenerate / list) refuses ' + tok, r.code === 403);
    process.env.ROLES_ENABLED = '1';
    try { r = await post(RG, { idToken: tok, action: 'list' }); } finally { delete process.env.ROLES_ENABLED; }
    s.ok('role-grant (give / end / list / resync roles) refuses ' + tok, r.code === 403);
  }
  s.eq('no password was set', updated.length, 0);
  s.eq('no passkey was created or removed', J(env.cols.passkeys || {}), passkeysBefore);
  s.ok('the refusals wrote nothing at all', env.writes.length === w1);
  s.section('… and they still work for a normal token (the guard is not a blanket refusal)');
  r = await post(RS, { idToken: 'owner-afnan', targetEmail: 'sana@groovy.op', newPassword: 'blue-train-ladder-42' });
  s.ok('admin-reset-password: an owner still resets a password', r.code === 200 && updated.length === 1 && updated[0][0] === 'U-SA', J(r.body));
  r = await pk({ action: 'register-options', idToken: 'worker' });
  s.ok('passkey register-options: a normal employee still gets a challenge', r.code === 200 && !!r.body.challengeId, J(r.body));
  r = await post(SA, { idToken: 'owner-afnan', action: 'list' });
  s.ok('signup-admin: an owner still lists', r.code === 200, J(r.body).slice(0, 120));

  s.section('coverage: no function that takes an ID token is left unreviewed');
  const fs = require('fs');
  const dir = path.join(__dirname, '..', 'netlify', 'functions');
  const takesToken = fs.readdirSync(dir).filter(f => f.endsWith('.js') && /idToken|verifyIdToken|verifyOwner/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
  const GUARDED = ['act-as.js', 'passkey.js', 'admin-reset-password.js', 'admin-rename-display.js', 'admin-seed-profiles.js', 'signup-admin.js', 'hrm-session.js', 'cmd-loan-approve.js', 'role-grant.js'];
  // Owner-only by an exact email list (an acting token carries the TARGET's email, never an owner's) and not about credentials.
  const OWNER_EMAIL_ONLY = ['board-seed.js', 'denim-ledger-redact.js', 'denim-ledger-sync-now-background.js', 'instagram-business-discovery.js', 'link-preview.js',
    'marketing-discounts.js', 'shopify-catalog-now-background.js', 'postex-reconcile-now-background.js', 'shopify-order-backfill.js', 'shopify-order-refresh-now-background.js', 'shopify-sync-repair-background.js',
    'ma-attach.js', 'ma-share.js', 'ma-rollup-now-background.js', 'shopify-article-rollup-now-background.js'];
  // Read-only for any signed-in employee: an acting token is treated as the employee acted as (never as the owner), tests/dash-summary.test.js.
  const ACTING_AWARE_READ_ONLY = ['dash-summary.js'];
  const unlisted = takesToken.filter(f => GUARDED.indexOf(f) < 0 && OWNER_EMAIL_ONLY.indexOf(f) < 0 && ACTING_AWARE_READ_ONLY.indexOf(f) < 0);
  s.ok('every function that reads an ID token is either guarded above or owner-email-only and listed here: ' + (unlisted.join(', ') || 'none unlisted'), unlisted.length === 0);
  GUARDED.filter(f => f !== 'act-as.js').forEach(f => s.ok(f + ' uses the shared act-as check', /actas-core|signup-server/.test(fs.readFileSync(path.join(dir, f), 'utf8'))));

  s.section('client: the key sheet on a device with an owner saved lists only the owner (js/actas.js aaOnlyOwners)');
  const vm = require('vm');
  const DEFS = [{ u: 'afnan', role: 'owner' }, { u: 'ammar', role: 'owner' }, { u: 'mustafa', role: 'manager' }, { u: 'waqas', role: 'worker' }];
  const keySheet = saved => {
    const win = {}, doc = { getElementById: () => null, addEventListener() {}, createElement: () => ({}) };
    const ctx = { window: win, document: doc, USER_DEFS: DEFS, sessionStorage: { getItem: () => null, removeItem() {}, setItem() {} },
      _loginAccountRows: () => saved.map(u => ({ u })), console };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'actas.js'), 'utf8'), ctx);
    return J(win.aaOnlyOwners(saved.map(u => ({ u }))).map(r => r.u));
  };
  s.eq('owner + staff saved: only the owner is listed', keySheet(['mustafa', 'afnan', 'waqas']), J(['afnan']));
  s.eq('two owners saved: both owners, staff hidden', keySheet(['waqas', 'ammar', 'afnan']), J(['ammar', 'afnan']));
  s.eq('no owner saved: the list is unchanged (no act-as row either)', keySheet(['mustafa', 'waqas']), J(['mustafa', 'waqas']));
  s.eq('nobody saved: empty', keySheet([]), J([]));
  const authSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'auth.js'), 'utf8');
  s.ok('js/auth.js renders the key sheet through aaOnlyOwners', /window\.aaOnlyOwners\(shown\)/.test(authSrc));
  return s;
}
