/* signup-request, signup-admin, signup-activate (Dec 2026) against an in-memory
   Firestore + Auth behind a stubbed firebase-admin. NOT run against live Firebase. */
'use strict';
const { suite } = require('./harness');
const stub = require('./signup-stub');
const J = JSON.stringify;

module.exports = async function () {
  const s = suite('signup-flow');
  const restores = [];
  const prevSwitch = process.env.SIGNUP_ENABLED;
  process.env.SIGNUP_ENABLED = '1';          // the flows below run with sign-up OPEN; the switch itself is tested at the end
  try { await body(s, restores); } finally { restores.forEach(f => f()); if (prevSwitch === undefined) delete process.env.SIGNUP_ENABLED; else process.env.SIGNUP_ENABLED = prevSwitch; }
  return s;
};

async function body(s, restores) {
  const env = stub.make();
  const seededEmps = {};      // the employee documents as seeded, to prove activation changes nothing but `username`
  { const o = env.seed; env.seed = (c, id, d) => { if (c === 'employees') seededEmps[id] = J(d); o(c, id, d); }; }
  process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"demo-test","private_key":"not-a-real-key"}';
  const L1 = stub.load(env, '../netlify/functions/signup-request.js');
  const L2 = stub.load(env, '../netlify/functions/signup-admin.js');
  const L3 = stub.load(env, '../netlify/functions/signup-activate.js');
  restores.push(L3.restore, L2.restore, L1.restore);
  const core = require('../netlify/lib/signup-core.js');
  const REQ = L1.mod.handler, ADM = L2.mod.handler, ACT = L3.mod.handler;
  const post = (h, body, ip) => h({ httpMethod: 'POST', headers: { 'x-nf-client-connection-ip': ip || '10.0.0.1' }, body: JSON.stringify(body) }).then(r => ({ code: r.statusCode, body: JSON.parse(r.body), raw: r.body }));
  const req = (b, ip) => post(REQ, b, ip);
  const adm = (tok, b) => post(ADM, Object.assign({ idToken: tok }, b));
  const act = (b, ip) => post(ACT, b, ip);
  const good = { name: 'Sara Khan', machineId: '7', cnicLast6: '345678', mobile: '0300 1234567' };
  const reqDocs = () => Object.keys(env.cols.signup_requests || {}).map(id => Object.assign({ id }, env.cols.signup_requests[id]));
  const logs = () => env.logs.join('\n');
  const STRONG = 'blue-train-ladder-42';

  env.seed('employees', 'E1', { name: 'Sara Khan', cnic: '42101-1234567-8', phone: '0300 1234567', k40UserId: '7' });
  env.seed('employees', 'E2', { name: 'Old Record', cnic: '42101-1234567-8', phone: '0300 1234567', k40UserId: 7, status: 'inactive' });
  env.seed('employees', 'E3', { name: 'Ali Raza', cnic: '35201-7654321-1', phone: '0321 7654321', k40UserId: '9', username: 'ali.raza' });

  s.section('signup-request: validation and the generic reply');
  let r = await post(REQ, good, '10.0.0.1').then(x => x);
  s.eq('a valid request is received', J([r.code, r.body]), J([200, { ok: true, status: 'received' }]));
  s.eq('one pending doc, status pending', J([reqDocs().length, reqDocs()[0].status]), J([1, 'pending']));
  const d0 = reqDocs()[0];
  s.eq('stored fields (mobile normalised)', J([d0.name, d0.machineId, d0.cnicLast6, d0.mobile]), J(['Sara Khan', '7', '345678', '03001234567']));
  s.eq('match flags stored server side', J(d0.flags), J({ matchedEmployeeIds: ['E1'], ambiguous: false, alreadyHasLogin: false, nameDiffers: false, phoneDiffers: false }));
  s.ok('the reply carries none of the personal values or match results', !/345678|0300|Sara|E1|matched|flags/.test(r.raw));
  s.ok('the throttle collection holds no raw IP, id or CNIC', !/10\.0\.0\.1|345678/.test(JSON.stringify(env.cols.signup_throttle || {})) && !/10\.0\.0\.1/.test(JSON.stringify(d0)));
  r = await req({ name: 'Zed Nobody', machineId: '4444', cnicLast6: '000000', mobile: '0333 0000000' }, '10.0.0.2');
  s.eq('an unmatched person gets the SAME reply', J([r.code, r.body]), J([200, { ok: true, status: 'received' }]));
  s.eq('and is stored with an empty match', J(reqDocs().find(d => d.machineId === '4444').flags.matchedEmployeeIds), J([]));
  const bads = [
    ['name too short', { name: 'S' }], ['name too long', { name: 'a'.repeat(81) }], ['machine id letters', { machineId: '12a' }],
    ['machine id 7 digits', { machineId: '1234567' }], ['cnic 5 digits', { cnicLast6: '12345' }], ['cnic 7 digits', { cnicLast6: '1234567' }],
    ['mobile landline', { mobile: '0211234567' }], ['mobile letters', { mobile: 'abc' }], ['missing mobile', { mobile: undefined }]];
  for (const [label, o] of bads) {
    const before = reqDocs().length;
    r = await req(Object.assign({}, good, o), '10.0.1.' + Math.floor(Math.random() * 200));
    s.eq('refused: ' + label, J([r.code, reqDocs().length === before]), J([400, true]));
  }
  r = await REQ({ httpMethod: 'GET', headers: {}, body: '' }); s.eq('GET is 405', r.statusCode, 405);
  r = await REQ({ httpMethod: 'POST', headers: {}, body: '{bad' }); s.eq('bad JSON is 400', r.statusCode, 400);
  r = await REQ({ httpMethod: 'POST', headers: {}, body: '[1]' }); s.eq('a JSON array is 400', r.statusCode, 400);

  s.section('signup-request: flags');
  await req({ name: 'Different Name', machineId: '7', cnicLast6: '345678', mobile: '0300 1234567' }, '10.0.2.1');
  s.ok('a name that differs is flagged', reqDocs().some(d => d.name === 'Different Name' && d.flags.nameDiffers === true));
  await req({ name: 'Sara Khan', machineId: '7', cnicLast6: '345678', mobile: '0311 5555555' }, '10.0.2.2');
  s.ok('a phone that differs is flagged, employee still surfaced', reqDocs().some(d => d.mobile === '03115555555' && d.flags.phoneDiffers === true && d.flags.matchedEmployeeIds[0] === 'E1'));
  await req({ name: 'Ali Raza', machineId: '9', cnicLast6: '543211', mobile: '0321 7654321' }, '10.0.2.3');
  s.ok('an employee with only a pre-filled username (no account, not a legacy login) is NOT flagged alreadyHasLogin', reqDocs().some(d => d.machineId === '9' && d.flags.alreadyHasLogin === false && d.flags.matchedEmployeeIds[0] === 'E3'));
  env.seed('employees', 'E3L', { name: 'Legacy Person', cnic: '22222-2222222-2', phone: '0300 2222222', k40UserId: '88', username: 'Uzaib' });
  await req({ name: 'Legacy Person', machineId: '88', cnicLast6: '222222', mobile: '0300 2222222' }, '10.0.2.9');
  s.ok('an employee whose username is a legacy USER_DEFS login IS flagged alreadyHasLogin', reqDocs().some(d => d.machineId === '88' && d.flags.alreadyHasLogin === true));
  env.seed('employees', 'E4', { name: 'Twin A', cnic: '11111-1111111-1', phone: '0300 1111111', k40UserId: '55' });
  env.seed('employees', 'E5', { name: 'Twin B', cnic: '11111-1111111-1', phone: '0300 1111111', k40UserId: 55 });
  await req({ name: 'Twin A', machineId: '55', cnicLast6: '111111', mobile: '0300 1111111' }, '10.0.2.4');
  s.ok('two active records on one machine id are ambiguous (string and number ids both found)', reqDocs().some(d => d.machineId === '55' && d.flags.ambiguous === true && d.flags.matchedEmployeeIds.length === 2));
  env.seed('user_accounts', 'UX', { employeeId: 'E4', username: 'twin.a' });
  await req({ name: 'Twin A', machineId: '55', cnicLast6: '111111', mobile: '0300 1111111' }, '10.0.2.5');
  s.ok('an existing user_accounts row is flagged alreadyHasLogin', reqDocs().filter(d => d.machineId === '55').some(d => d.flags.alreadyHasLogin === true));

  s.section('signup-request: rate limits');
  {
    const before = reqDocs().length;
    const codes = [];
    for (let i = 0; i < 7; i++) codes.push((await req({ name: 'Rate Test ' + i, machineId: String(100 + i), cnicLast6: '123456', mobile: '0300 1234567' }, '10.9.9.9')).code);
    s.eq('per IP: 5 an hour, then 429', J(codes), J([200, 200, 200, 200, 200, 429, 429]));
    s.eq('the refused ones wrote nothing', reqDocs().length - before, 5);
    r = await req(good, '10.9.9.10');
    s.eq('another IP is unaffected', r.code, 200);
    const t = env.cols.signup_throttle;
    const key = Object.keys(t).find(k => k.indexOf('req-ip-') === 0 && t[k].count >= 5);
    t[key].start -= 61 * 60 * 1000;
    r = await req({ name: 'Rate Test X', machineId: '199', cnicLast6: '123456', mobile: '0300 1234567' }, '10.9.9.9');
    s.eq('the window expires after an hour', r.code, 200);
    // per person: 3 pending
    const pc = () => reqDocs().filter(d => d.machineId === '31' && d.cnicLast6 === '999999').length;
    const rc = [];
    for (let i = 0; i < 5; i++) rc.push((await req({ name: 'Per Person', machineId: '31', cnicLast6: '999999', mobile: '0300 9999999' }, '10.8.8.' + i)).code);
    s.eq('per person: every reply is the same 200', J(rc), J([200, 200, 200, 200, 200]));
    s.eq('but only 3 pending are kept', pc(), 3);
  }

  s.section('signup-admin: owner only');
  {
    const pend = reqDocs().find(d => d.machineId === '7' && d.flags.matchedEmployeeIds[0] === 'E1' && !d.flags.nameDiffers && !d.flags.phoneDiffers);
    env.pend = pend;
    s.eq('no token is refused', (await adm('', { action: 'list' })).code, 403);
    s.eq('an unverifiable token is refused', (await adm('nobody', { action: 'list' })).code, 403);
    s.eq('a manager (mustafa) is refused', (await adm('mustafa', { action: 'list' })).code, 403);
    s.eq('a worker (uzaib) is refused', (await adm('uzaib', { action: 'list' })).code, 403);
    s.eq('an act-as token is refused', (await adm('actas', { action: 'list' })).code, 403);
    r = await ADM({ httpMethod: 'GET', headers: {}, body: '' }); s.eq('GET is 405', r.statusCode, 405);
    r = await adm('afnan', { action: 'nope' }); s.eq('an unknown action is 400', r.code, 400);
    const w0 = env.writes.length;
    await adm('uzaib', { action: 'approve', requestId: pend.id, employeeId: 'E1', username: 'sara.khan', role: 'worker' });
    s.eq('a refused approve wrote nothing', env.writes.length, w0);
    r = await adm('ammar', { action: 'list' });
    s.eq('an owner (case-insensitive email) lists', J([r.code, r.body.ok, Array.isArray(r.body.requests)]), J([200, true, true]));
    const row = r.body.requests.find(x => x.id === pend.id);
    s.ok('the list shows flags, matched employee name and the CNIC digits to the owner', row.flags.matchedEmployeeIds[0] === 'E1' && row.matchedEmployees[0].name === 'Sara Khan' && row.cnicLast6 === '345678');
    s.ok('the list never carries a hash, salt or lookup', !/codeLookup|codeSalt|codeVerify|personKey|ipKey/.test(JSON.stringify(r.body)));
    s.eq('newest first', J(r.body.requests.map(x => x.createdAt).slice(0, 3).every((v, i, a) => i === 0 || a[i - 1] >= v)), 'true');
    s.eq('roles offered', r.body.roles.join(), 'worker,viewer,store,packing,fulfillment');
    // The HRM portal's Approve dialog offers SIGNUP_ROLES (hrm-portal/src/api/signup.ts): every value must be one the server accepts.
    const portalSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'hrm-portal', 'src', 'api', 'signup.ts'), 'utf8');
    const portalRoles = (/export const SIGNUP_ROLES: SignupRole\[\] = \[([^\]]*)\]/.exec(portalSrc) || [, ''])[1].split(',').map(x => x.trim().replace(/'/g, '')).filter(Boolean);
    s.ok('the portal Approve dialog offers roles', portalRoles.length > 0);
    s.eq('every role the portal dialog offers is one the server accepts', J(portalRoles.filter(x => !r.body.roles.includes(x))), '[]');
    s.eq('the portal dialog offers exactly the server roles', portalRoles.join(), r.body.roles.join());
  }

  s.section('signup-admin: username-available (advisory pre-check)');
  {
    const pend = env.pend;
    const U = (tok, username, id) => adm(tok, { action: 'username-available', username, id: id === undefined ? pend.id : id });
    const w0 = env.writes.length;
    r = await U('afnan', 'free.name');
    s.eq('a free username is available', J([r.code, r.body]), J([200, { ok: true, available: true }]));
    r = await U('afnan', 'AB');
    s.eq('an invalid username is unavailable with reason invalid', J([r.code, r.body]), J([200, { ok: true, available: false, reason: 'invalid' }]));
    r = await U('afnan', 'ali.raza');
    s.eq('another employee\'s pre-filled username is taken', J([r.code, r.body]), J([200, { ok: true, available: false, reason: 'taken' }]));
    env.users['someone.else@groovy.op'] = { uid: 'u-x' };
    r = await U('afnan', 'someone.else');
    s.eq('an existing Auth user is taken', J(r.body), J({ ok: true, available: false, reason: 'taken' }));
    delete env.users['someone.else@groovy.op'];
    env.cols.signup_usernames = env.cols.signup_usernames || {};
    env.cols.signup_usernames['held.name'] = { requestId: 'OTHER-REQ', employeeId: 'E99', createdAt: 1 };
    r = await U('afnan', 'held.name');
    s.eq('a reservation by another request is taken', J(r.body), J({ ok: true, available: false, reason: 'taken' }));
    r = await U('afnan', 'held.name', 'OTHER-REQ');
    s.eq('a reservation by the SAME request is not taken', J(r.body), J({ ok: true, available: true }));
    delete env.cols.signup_usernames['held.name'];
    // Shahmeer case: the request's matched employee carries a pre-filled username but no login; that must not count.
    env.cols.signup_requests['SR-SAME'] = { status: 'pending', flags: { matchedEmployeeIds: ['E3'] }, createdAt: 1 };
    r = await U('afnan', 'ali.raza', 'SR-SAME');
    s.eq('the matched employee\'s own pre-filled username is allowed', J(r.body), J({ ok: true, available: true }));
    delete env.cols.signup_requests['SR-SAME'];
    s.ok('the reply never names another person', !/E3|Ali|OTHER-REQ|E99|u-x/.test(J(r.body)));
    s.eq('the check wrote nothing', env.writes.length, w0);
    s.eq('a manager is refused', (await U('mustafa', 'free.name')).code, 403);
    s.eq('a worker is refused', (await U('uzaib', 'free.name')).code, 403);
    s.eq('no token is refused', (await U('', 'free.name')).code, 403);
  }

  s.section('signup-admin: approve');
  let issued;
  {
    const pend = env.pend;
    const A = o => adm('afnan', Object.assign({ action: 'approve', requestId: pend.id, employeeId: 'E1', username: 'sara.khan', role: 'worker' }, o));
    s.eq('uppercase username refused', (await A({ username: 'Sara.Khan' })).code, 400);
    s.eq('too short refused', (await A({ username: 'ab' })).code, 400);
    s.eq('reserved (a USER_DEFS name) refused', (await A({ username: 'uzaib' })).code, 400);
    s.eq('a role that is not a template is refused', (await A({ role: 'owner' })).code, 400);
    s.eq('an inactive employee is refused', (await A({ employeeId: 'E2' })).code, 409);
    s.eq('a missing employee is refused', (await A({ employeeId: 'NOPE' })).code, 409);
    s.eq('a missing request is 404', (await A({ requestId: 'nope' })).code, 404);
    env.users['taken@groovy.op'] = { uid: 'UT', email: 'taken@groovy.op' };
    s.eq('a username that is an Auth email is refused (case ignored)', (await A({ username: 'taken' })).code, 409);
    s.eq('a username used on another employee is refused', (await A({ username: 'ali.raza' })).code, 409);
    s.eq('none of the refusals changed the request', env.cols.signup_requests[pend.id].status, 'pending');

    r = await A({});
    s.eq('approve is 200 with a code', J([r.code, r.body.ok, r.body.username]), J([200, true, 'sara.khan']));
    issued = r.body;
    s.ok('the code has the HR-dddd-cc form and the good alphabet', /^HR-[2-9]{4}-[2-9A-HJKMNP-Z]{2}$/.test(issued.code));
    const st = env.cols.signup_requests[pend.id];
    s.eq('status approved, mapped to the employee, role and username saved', J([st.status, st.employeeId, st.username, st.role, st.decidedBy]), J(['approved', 'E1', 'sara.khan', 'worker', 'afnan@groovy.op']));
    s.ok('decidedAt recorded', typeof st.decidedAt === 'number');
    s.eq('expires in 48 hours (was 24, 17 Dec 2026)', J(st.expiresAt - st.decidedAt), J(48 * 3600 * 1000));
    s.eq('attempts 0, not used', J([st.attempts, st.used]), J([0, false]));
    s.ok('only hashes are stored: no field holds the code, or its digits and letters joined', !JSON.stringify(env.cols).includes(issued.code) && !JSON.stringify(env.cols).replace(/-/g, '').includes(issued.code.replace(/-/g, '')));
    s.ok('the salted verify hash is 64 hex and a salt exists', /^[0-9a-f]{64}$/.test(st.codeVerify) && st.codeSalt.length === 32 && /^[0-9a-f]{64}$/.test(st.codeLookup));
    s.ok('no Auth user was created yet', !env.users['sara.khan@groovy.op']);
    s.eq('the username is reserved', J(!!env.cols.signup_usernames['sara.khan']), 'true');
    s.ok('nothing logged contains the code', logs().indexOf(issued.code) < 0 && logs().replace(/-/g, '').indexOf(issued.code.replace(/-/g, '')) < 0);
    s.eq('approving twice is refused', (await A({})).code, 409);
    const other = reqDocs().find(d => d.id !== pend.id && d.flags.nameDiffers);
    s.eq('a second request for the same employee is refused while a code is open', (await adm('afnan', { action: 'approve', requestId: other.id, employeeId: 'E1', username: 'sara2', role: 'worker' })).code, 409);
    s.eq('the same username for another request is refused', (await adm('afnan', { action: 'approve', requestId: other.id, employeeId: 'E3', username: 'sara.khan', role: 'worker' })).code, 409);
    const withAcct = reqDocs().find(d => d.machineId === '55' && d.status === 'pending');
    s.eq('an employee that already has a user_accounts row is refused', (await adm('afnan', { action: 'approve', requestId: withAcct.id, employeeId: 'E4', username: 'twin.a', role: 'worker' })).code, 409);
  }

  s.section('signup-admin: reject and regenerate');
  {
    const x = reqDocs().find(d => d.status === 'pending' && d.flags.nameDiffers);
    r = await adm('ammar', { action: 'reject', requestId: x.id, reason: 'Not an employee' });
    s.eq('reject', J([r.code, env.cols.signup_requests[x.id].status, env.cols.signup_requests[x.id].rejectReason]), J([200, 'rejected', 'Not an employee']));
    s.eq('a decided request cannot be rejected again', (await adm('ammar', { action: 'reject', requestId: x.id })).code, 409);
    s.eq('uzaib may not reject', (await adm('uzaib', { action: 'reject', requestId: x.id })).code, 403);
    s.eq('regenerate on a rejected request is refused', (await adm('ammar', { action: 'regenerate', requestId: x.id })).code, 409);
    s.eq('regenerate on a pending request is refused', (await adm('ammar', { action: 'regenerate', requestId: reqDocs().find(d => d.status === 'pending').id })).code, 409);
    const id = env.pend.id;
    const oldLookup = env.cols.signup_requests[id].codeLookup;
    env.cols.signup_requests[id].attempts = 5;        // locked
    r = await adm('afnan', { action: 'regenerate', requestId: id });
    s.eq('regenerate returns a new code', J([r.code, r.body.ok, /^HR-/.test(r.body.code), r.body.code !== issued.code]), J([200, true, true, true]));
    const st = env.cols.signup_requests[id];
    s.eq('attempts reset and the lock lifted', J([st.attempts, st.used]), J([0, false]));
    s.ok('the old code is dead (new hash)', st.codeLookup !== oldLookup);
    s.ok('the new code is not stored in plain text', !JSON.stringify(env.cols).includes(r.body.code));
    env.oldCode = issued.code; issued = r.body;
    // rejecting an approved, unused request frees its username
    const y = reqDocs().find(d => d.status === 'pending' && d.machineId === '9');
    const ap = await adm('afnan', { action: 'approve', requestId: y.id, employeeId: 'E3', username: 'ali.r', role: 'viewer' });
    s.eq('approved (viewer role)', J([ap.code, env.cols.signup_requests[y.id].role]), J([200, 'viewer']));
    await adm('afnan', { action: 'reject', requestId: y.id, reason: 'x' });
    s.ok('rejecting an approved request frees the username and kills the code', !env.cols.signup_usernames['ali.r'] && env.cols.signup_requests[y.id].codeVerify === null);
  }

  s.section('signup-activate: refusals are all the same');
  {
    const G = 'That code did not work. Check it and try again, or ask HR for a new one.';
    const id = env.pend.id;
    const same = async (label, body, ip) => { const x = await act(body, ip); s.eq(label, J([x.code, x.body.error]), J([400, G])); return x; };
    await same('a wrong code', { code: 'HR-2222-AA', password: STRONG }, '20.0.0.1');
    await same('an unknown username with the real code', { username: 'nobody', code: issued.code, password: STRONG }, '20.0.0.1');
    await same('an incomplete code', { code: 'HR-48', password: STRONG }, '20.0.0.1');
    await same('no code', { password: STRONG }, '20.0.0.1');
    await same('the OLD (regenerated) code', { code: env.oldCode, password: STRONG }, '20.0.0.1');
    const w = await act({ code: issued.code, username: 'wrong.name', password: STRONG }, '20.0.0.2');
    s.eq('a real code with the wrong username is the same refusal', J([w.code, w.body.error]), J([400, G]));
    s.eq('and counted no attempt against the real request', env.cols.signup_requests[id].attempts, 0);
    s.ok('no refusal said which part was wrong', !/expired|locked|used|username|unknown/i.test(JSON.stringify([w.body])));

    // lockout after 5 wrong attempts against a named request
    for (let i = 1; i <= 4; i++) await act({ username: 'sara.khan', code: 'HR-2222-BB', password: STRONG }, '21.0.0.' + i);
    s.eq('4 wrong attempts counted', env.cols.signup_requests[id].attempts, 4);
    await same('the 5th wrong attempt is refused like the rest', { username: 'sara.khan', code: 'HR-2222-BB', password: STRONG }, '21.0.0.5');
    s.eq('and locks the code', env.cols.signup_requests[id].attempts, 5);
    await same('the RIGHT code is now refused (locked)', { username: 'sara.khan', code: issued.code, password: STRONG }, '21.0.0.6');
    await same('and without a username too', { code: issued.code, password: STRONG }, '21.0.0.7');
    s.ok('no user was made', !env.users['sara.khan@groovy.op']);
    r = await adm('afnan', { action: 'list' });
    s.ok('the owner sees it locked', r.body.requests.find(x => x.id === id).locked === true);
    r = await adm('afnan', { action: 'regenerate', requestId: id });
    issued = r.body;
    s.eq('regenerate unlocks', env.cols.signup_requests[id].attempts, 0);

    // expiry
    env.cols.signup_requests[id].expiresAt = Date.now() - 1000;
    await same('an expired code', { code: issued.code, password: STRONG }, '22.0.0.1');
    env.cols.signup_requests[id].expiresAt = Date.now() + 3600000;

    // per-IP throttle: 10 failures an hour
    const ip = '23.0.0.1';
    for (let i = 0; i < 10; i++) await act({ code: 'HR-3333-CC', password: STRONG }, ip);
    await same('after 10 failures from one IP even the right code is refused', { code: issued.code, password: STRONG }, ip);
    s.ok('another IP is fine (checked below by the success)', true);
    const tk = Object.keys(env.cols.signup_throttle).find(k => k.indexOf('act-ip-') === 0 && env.cols.signup_throttle[k].count >= 10);
    env.cols.signup_throttle[tk].start -= 61 * 60 * 1000;
    s.ok('the IP counter is kept as a hash, not the address', !/23\.0\.0\.1/.test(JSON.stringify(env.cols.signup_throttle)));
  }

  s.section('signup-activate: password policy and success');
  {
    const id = env.pend.id;
    let x = await act({ code: issued.code, password: 'short' }, '30.0.0.1');
    s.eq('a weak password is refused with the reason, code kept', J([x.code, x.body.reason, env.cols.signup_requests[id].used]), J([400, 'password', false]));
    x = await act({ code: issued.code, password: 'sarakhan-train-77' }, '30.0.0.1');
    s.eq('the username inside the password is refused (shared policy)', J([x.code, x.body.reason]), J([400, 'password']));
    x = await act({ code: issued.code, password: 'password1234' }, '30.0.0.1');
    s.eq('a common password is refused', x.body.reason, 'password');
    s.ok('the password is never in a reply or a log', !JSON.stringify(x.body).includes('password1234') && logs().indexOf('password1234') < 0);
    s.ok('no user yet', !env.users['sara.khan@groovy.op']);

    x = await act({ code: ' ' + issued.code.toLowerCase().replace(/-/g, ' ') + ' ', password: STRONG }, '30.0.0.1');
    s.eq('lenient input (spaces, lowercase) with the right code is accepted', J([x.code, x.body.ok, x.body.username]), J([200, true, 'sara.khan']));
    const u = env.users['sara.khan@groovy.op'];
    s.ok('the Auth user exists with the groovy.op email and the employee name', !!u && u.displayName === 'Sara Khan' && u.disabled === false);
    s.eq('custom claims set', J(env.claims[u.uid]), J({ role: 'worker', empId: 'E1', k40: '7' }));
    const ua = env.cols.user_accounts[u.uid];
    s.eq('user_accounts doc', J([ua.username, ua.role, ua.employeeId, ua.k40Id, ua.fingerprintAllowed, ua.payBlockedUntil, ua.status]), J(['sara.khan', 'worker', 'E1', '7', false, null, 'active']));
    s.ok('createdAt and createdFrom recorded', typeof ua.createdAt === 'number' && /^signup:/.test(ua.createdFrom));
    const st = env.cols.signup_requests[id];
    s.eq('the request is marked used and Activated', J([st.status, st.used, st.uid === u.uid]), J(['activated', true, true]));
    s.ok('the hashes are cleared after use', st.codeVerify === null && st.codeLookup === null);
    s.ok('the response is just ok and the username (no session, no token)', J(Object.keys(x.body).sort()) === J(['ok', 'username']));
    s.ok('the password was never stored anywhere in Firestore', !JSON.stringify(env.cols).includes(STRONG));
    x = await act({ code: issued.code, password: STRONG }, '30.0.0.2');
    s.eq('single use: the same code again is refused', J([x.code, x.body.error.indexOf('That code did not work') === 0]), J([400, true]));
    s.ok('nothing logged held the code or the password', logs().indexOf(issued.code) < 0 && logs().indexOf(STRONG) < 0);
  }

  s.section('signup-activate: failure mid-way gives the code back');
  {
    env.seed('employees', 'E6', { name: 'Hina Malik', cnic: '22222-2222222-2', phone: '0301 2222222', k40UserId: '66' });
    await req({ name: 'Hina Malik', machineId: '66', cnicLast6: '222222', mobile: '0301 2222222' }, '40.0.0.1');
    const rq = reqDocs().find(d => d.machineId === '66');
    const ap = await adm('afnan', { action: 'approve', requestId: rq.id, employeeId: 'E6', username: 'hina_m', role: 'store' });
    s.eq('approved (store role)', ap.code, 200);
    env.authFail = 'claims';
    let x = await act({ code: ap.body.code, password: STRONG }, '40.0.0.2');
    s.eq('a failing step is a 500, not a success', x.code, 500);
    s.ok('the half-made user was removed', !env.users['hina_m@groovy.op']);
    s.eq('the code was given back', J([env.cols.signup_requests[rq.id].used, env.cols.signup_requests[rq.id].status]), J([false, 'approved']));
    s.ok('no user_accounts row was left', !Object.values(env.cols.user_accounts).some(a => a.username === 'hina_m'));
    env.authFail = 'create';
    x = await act({ code: ap.body.code, password: STRONG }, '40.0.0.2');
    s.eq('createUser failing also gives the code back', J([x.code, env.cols.signup_requests[rq.id].used]), J([500, false]));
    env.authFail = null;
    x = await act({ code: ap.body.code, password: STRONG }, '40.0.0.2');
    s.eq('and the same code then works', J([x.code, x.body.username]), J([200, 'hina_m']));
    s.eq('store role in the claims', env.claims[env.users['hina_m@groovy.op'].uid].role, 'store');
  }

  s.section('signup-activate: two at once');
  {
    env.seed('employees', 'E7', { name: 'Race Test', cnic: '33333-3333333-3', phone: '0302 3333333', k40UserId: '77' });
    await req({ name: 'Race Test', machineId: '77', cnicLast6: '333333', mobile: '0302 3333333' }, '41.0.0.1');
    const rq = reqDocs().find(d => d.machineId === '77');
    const ap = await adm('afnan', { action: 'approve', requestId: rq.id, employeeId: 'E7', username: 'race.t', role: 'worker' });
    const [a, b] = await Promise.all([act({ code: ap.body.code, password: STRONG }, '41.0.0.2'), act({ code: ap.body.code, password: STRONG }, '41.0.0.3')]);
    s.eq('exactly one of two simultaneous activations wins', J([a.code, b.code].sort()), J([200, 400]));
    s.eq('exactly one Auth user', Object.keys(env.users).filter(e => e.indexOf('race.t@') === 0).length, 1);
  }

  s.section('one account per employee, send-to hint, username link, zero access before activation (17 Dec 2026)');
  {
    const emp = (id, o) => env.seed('employees', id, Object.assign({ name: 'Person ' + id, cnic: '40000-0000000-0', phone: '0345 9876543', k40UserId: id.replace(/\D/g, '') }, o));
    const mkReq = async (mid, ip) => { await req({ name: 'Person', machineId: mid, cnicLast6: '000000', mobile: '0300 5550000' }, ip); return reqDocs().filter(d => d.machineId === mid).pop(); };
    // (f) pending accounts have no access at all
    emp('E21'); emp('E22', { username: 'Old.Name' }); emp('E23', { phone: '' });
    const r21 = await mkReq('21', '70.0.0.1');
    const usersBefore = Object.keys(env.users).length, claimsBefore = Object.keys(env.claims).length, acctsBefore = env.count('user_accounts');
    const a21 = await adm('afnan', { action: 'approve', requestId: r21.id, employeeId: 'E21', username: 'person.21', role: 'worker' });
    s.eq('approve is 200', a21.code, 200);
    s.ok('(f) an approved but not activated request has NO Auth user, no claims and no user_accounts doc',
      Object.keys(env.users).length === usersBefore && Object.keys(env.claims).length === claimsBefore && env.count('user_accounts') === acctsBefore && !env.users['person.21@groovy.op']);
    // (d) send-to hint
    s.eq('(d) approve returns the number ON FILE for the employee, masked but for the last 4 digits', a21.body.sendTo, '*******6543');
    s.ok('(d) approve never returns the typed mobile (0300 5550000)', !/5550000/.test(JSON.stringify(a21.body)));
    s.ok('(d) the code is not tied to a number: no stored field on the request is a send-to phone', !('sendTo' in env.cols.signup_requests[r21.id]) && !('sendToPhone' in env.cols.signup_requests[r21.id]));
    const lst = await adm('afnan', { action: 'list' });
    s.ok('(d) list never returns any request\'s typed mobile', !/"mobile"|5550000|0300 1234567|03001234567/.test(JSON.stringify(lst.body)));
    s.eq('(d) list gives the on-file masked number for the approved employee', lst.body.requests.find(x => x.id === r21.id).sendTo, '*******6543');
    const r23 = await mkReq('23', '70.0.0.2');
    const a23 = await adm('afnan', { action: 'approve', requestId: r23.id, employeeId: 'E23', username: 'person.23', role: 'worker' });
    s.eq('(d) an employee with no phone on file gets an empty hint (never the typed number)', J([a23.code, a23.body.sendTo]), J([200, '']));
    const rg = await adm('afnan', { action: 'regenerate', requestId: r21.id });
    s.eq('(d) regenerate returns the same masked on-file hint', rg.body.sendTo, '*******6543');
    s.eq('(a) a regenerated code also lasts 48 hours', env.cols.signup_requests[r21.id].expiresAt - env.cols.signup_requests[r21.id].regeneratedAt, 48 * 3600 * 1000);
    // (b) one account per employee
    const r21b = await mkReq('21', '70.0.0.3');
    const dup = await adm('afnan', { action: 'approve', requestId: r21b.id, employeeId: 'E21', username: 'person.21b', role: 'worker' });
    s.eq('(b) a second request for an employee with an open code is refused, clearly', J([dup.code, /open code/.test(dup.body.error)]), J([409, true]));
    // (e) username link on the employee record, only when empty or equal
    const a22 = await adm('afnan', { action: 'approve', requestId: (await mkReq('22', '70.0.0.4')).id, employeeId: 'E22', username: 'person.22', role: 'worker' });
    s.eq('(e) approve warns the owner when the employee already has a DIFFERENT username', J([a22.code, a22.body.usernameConflict === true, /Old\.Name/.test(a22.body.warning)]), J([200, true, true]));
    s.ok('(e) a conflict-free approval carries no warning', !('warning' in a21.body));
    const ok21 = await act({ code: a21.body.code === rg.body.code ? a21.body.code : rg.body.code, password: STRONG }, '70.1.0.1');
    s.eq('activation succeeds', ok21.code, 200);
    s.eq('(e) the empty username on the employee record is set (lowercase)', env.cols.employees.E21.username, 'person.21');
    s.eq('(e) and the request says so', env.cols.signup_requests[r21.id].usernameLink, 'set');
    const ok22 = await act({ code: a22.body.code, password: STRONG }, '70.1.0.2');
    s.eq('(e) activation still succeeds for a conflicting record', ok22.code, 200);
    s.eq('(e) a different non-empty username is NEVER overwritten', env.cols.employees.E22.username, 'Old.Name');
    s.eq('(e) the conflict is recorded for HR', env.cols.signup_requests[(Object.keys(env.cols.signup_requests).find(k => env.cols.signup_requests[k].username === 'person.22'))].usernameLink, 'conflict');
    s.ok('(e) the claims still carry the employee id, so own-record reads work without the link', Object.keys(env.claims).some(u => env.claims[u].empId === 'E22'));
    // (b) activate refuses when the employee already has an account
    const r21c = await mkReq('21', '70.0.0.5');
    const dup2 = await adm('afnan', { action: 'approve', requestId: r21c.id, employeeId: 'E21', username: 'person.21c', role: 'worker' });
    s.eq('(b) approve refuses an employee who already has a login', dup2.code, 409);
    // force an approved request for an employee who already has a login (as a race or hand edit would): activation refuses generically
    emp('E24');
    const r24 = await mkReq('24', '70.0.0.6');
    const a24 = await adm('afnan', { action: 'approve', requestId: r24.id, employeeId: 'E24', username: 'person.24', role: 'worker' });
    env.seed('user_accounts', 'UX-24', { username: 'someone.else', employeeId: 'E24', role: 'worker', status: 'active' });
    const usersN = Object.keys(env.users).length;
    const rf = await act({ code: a24.body.code, password: STRONG }, '70.1.0.3');
    s.eq('(b) activate refuses (generic) when the employee already has an active account', J([rf.code, rf.body.error]), J([400, 'That code did not work. Check it and try again, or ask HR for a new one.']));
    s.eq('(b) and created nothing', J([Object.keys(env.users).length, env.cols.signup_requests[r24.id].status, env.cols.signup_requests[r24.id].used]), J([usersN, 'approved', false]));
    // (c) the code belongs to its own request and username
    emp('E25'); emp('E26');
    const a25 = await adm('afnan', { action: 'approve', requestId: (await mkReq('25', '70.0.0.7')).id, employeeId: 'E25', username: 'person.25', role: 'worker' });
    const a26 = await adm('afnan', { action: 'approve', requestId: (await mkReq('26', '70.0.0.8')).id, employeeId: 'E26', username: 'person.26', role: 'worker' });
    const x1 = await act({ username: 'person.26', code: a25.body.code, password: STRONG }, '70.1.0.4');
    s.eq('(c) request A\'s code with request B\'s username is refused (generic)', x1.code, 400);
    const x2 = await act({ username: 'person.25', code: a26.body.code, password: STRONG }, '70.1.0.5');
    s.eq('(c) request B\'s code with request A\'s username is refused (generic)', x2.code, 400);
    s.ok('(c) neither account exists', !env.users['person.25@groovy.op'] && !env.users['person.26@groovy.op']);
    const y1 = await act({ username: 'person.25', code: a25.body.code, password: STRONG }, '70.1.0.6');
    s.eq('(c) the right code with its own username works and builds ITS username and employee', J([y1.code, y1.body.username, env.cols.user_accounts[Object.keys(env.cols.user_accounts).find(k => env.cols.user_accounts[k].username === 'person.25')].employeeId]), J([200, 'person.25', 'E25']));
    // a pre-filled non-legacy username without an account does not block approval or activation; a legacy one does
    emp('E29', { username: 'prefilled.only' }); emp('E30', { username: 'Uzaib' });
    const r29 = await mkReq('29', '70.0.1.1'), r30 = await mkReq('30', '70.0.1.2');
    // the stored flags of a request submitted before the fix are stale: the list recomputes them from current data
    env.cols.signup_requests[r29.id].flags = Object.assign({}, env.cols.signup_requests[r29.id].flags, { alreadyHasLogin: true });
    const lst29 = await adm('afnan', { action: 'list' });
    const v29 = lst29.body.requests.find(x => x.id === r29.id), v30 = lst29.body.requests.find(x => x.id === r30.id);
    s.eq('list recomputes alreadyHasLogin: a stale true for a pre-filled username is now false', v29.flags.alreadyHasLogin, false);
    s.eq('list recomputes alreadyHasLogin: a legacy username is true', v30.flags.alreadyHasLogin, true);
    s.eq('list carries per employee cnicMatches (tick), department and hasLogin', J([v29.matchedEmployees[0].cnicMatches, v29.matchedEmployees[0].hasLogin, v30.matchedEmployees[0].hasLogin, typeof v29.matchedEmployees[0].department]), J([true, false, true, 'string']));
    s.ok('list never returns a CNIC', !/40000-0000000-0|4000000000000/.test(JSON.stringify(lst29.body)));
    const ap29 = await adm('afnan', { action: 'approve', requestId: r29.id, employeeId: 'E29', username: 'person.29', role: 'worker' });
    s.eq('approve is allowed for a pre-filled non-legacy username with no account', ap29.code, 200);
    const ap30 = await adm('afnan', { action: 'approve', requestId: r30.id, employeeId: 'E30', username: 'person.30', role: 'worker' });
    s.eq('approve refuses an employee whose username is a legacy login', J([ap30.code, ap30.body.error]), J([409, 'That employee already has a login.']));
    const ok29 = await act({ code: ap29.body.code, password: STRONG }, '70.1.0.8');
    s.eq('activation works for the pre-filled username (different one is never overwritten, login links by employee id)', J([ok29.code, env.cols.employees.E29.username, env.cols.signup_requests[r29.id].usernameLink]), J([200, 'prefilled.only', 'conflict']));
    // forced: an approved request whose employee carries a legacy username is refused at activation, generically
    const r31 = await mkReq('31', '70.0.1.3'); emp('E31');
    const ap31 = await adm('afnan', { action: 'approve', requestId: r31.id, employeeId: 'E31', username: 'person.31', role: 'worker' });
    env.cols.employees.E31.username = 'afnan';
    const rej31 = await act({ code: ap31.body.code, password: STRONG }, '70.1.0.9');
    s.eq('activation refuses (generic) when the employee turns out to hold a legacy login', J([rej31.code, !!env.users['person.31@groovy.op']]), J([400, false]));
    // another employee holding the username at activation time refuses (the link would hand over their record)
    emp('E27');
    const a27 = await adm('afnan', { action: 'approve', requestId: (await mkReq('27', '70.0.0.9')).id, employeeId: 'E27', username: 'person.27', role: 'worker' });
    emp('E28', { username: 'person.27' });
    const z = await act({ code: a27.body.code, password: STRONG }, '70.1.0.7');
    s.eq('(b/e) activation is refused if another employee record holds the username by then', J([z.code, !!env.users['person.27@groovy.op']]), J([400, false]));
  }

  s.section('existing accounts are untouched');
  {
    s.eq('no user_profiles document was written', env.writes.filter(w => w[0] === 'user_profiles').length, 0);
    const empW = env.writes.filter(w => w[0] === 'employees');
    s.ok('the only change ever made to an employee record is its username (set, never overwritten)', empW.length > 0 && empW.every(w => {
      const n = JSON.parse(J(w[2])), o = JSON.parse(seededEmps[w[1]]); delete n.username; delete o.username; return J(n) === J(o);
    }));
    s.ok('nothing claimed for an existing user', !Object.keys(env.claims).some(u => /^U-/.test(u)));
    s.ok('no personal value (CNIC digits, mobile, machine id) appears in any log line', !/345678|03001234567|0300 1234567|222222|333333/.test(logs()));
  }

  s.section('the sign-up switch: SIGNUP_ENABLED (default OFF)');
  {
    const L4 = stub.load(env, '../netlify/functions/signup-status.js');
    restores.unshift(L4.restore);   // loaded last, restored first
    const STA = L4.mod.handler;
    const sta = async (m) => { const x = await STA({ httpMethod: m || 'GET', headers: {}, body: '' }); return { code: x.statusCode, body: JSON.parse(x.body) }; };
    const dbBefore = J([Object.keys(env.cols.signup_requests || {}).length, Object.keys(env.users || {}).length]);
    const closedShape = J([503, { ok: false, error: 'Sign-up is not open yet.' }]);
    for (const v of [undefined, '', '0', 'no', 'false', 'yes', '2', ' on ']) {
      if (v === undefined) delete process.env.SIGNUP_ENABLED; else process.env.SIGNUP_ENABLED = v;
      const q = await req(good, '10.7.0.1'), a = await act({ code: 'HR-2345-AB', password: STRONG }, '10.7.0.2'), st = await sta();
      s.eq('off (' + J(v) + '): request refuses 503 with the generic shape', J([q.code, q.body]), closedShape);
      s.eq('off (' + J(v) + '): activate refuses 503 with the generic shape', J([a.code, a.body]), closedShape);
      s.eq('off (' + J(v) + '): status says open:false', J([st.code, st.body]), J([200, { open: false }]));
    }
    s.eq('off: nothing was written and no account was made', J([Object.keys(env.cols.signup_requests || {}).length, Object.keys(env.users || {}).length]), dbBefore);
    for (const v of ['1', 'true', 'TRUE', ' True ']) {
      process.env.SIGNUP_ENABLED = v;
      s.eq('on (' + J(v) + '): status says open:true', J((await sta()).body), J({ open: true }));
    }
    process.env.SIGNUP_ENABLED = '1';
    const q1 = await req({ name: 'Switch Check', machineId: '8888', cnicLast6: '111222', mobile: '0300 9998887' }, '10.7.0.9');
    s.eq('on: request is accepted again', J([q1.code, q1.body]), J([200, { ok: true, status: 'received' }]));
    s.eq('status refuses POST (405)', (await sta('POST')).code, 405);
    s.ok('status carries no other field', J(Object.keys((await sta()).body)) === J(['open']));
    delete process.env.SIGNUP_ENABLED;
    const l = await adm('afnan', { action: 'list' });
    s.eq('admin still works while OFF (list 200)', l.code, 200);
    s.eq('admin list reports signupEnabled false', l.body.signupEnabled, false);
    process.env.SIGNUP_ENABLED = '1';
    s.eq('admin list reports signupEnabled true when on', (await adm('afnan', { action: 'list' })).body.signupEnabled, true);
    delete process.env.SIGNUP_ENABLED;
    s.eq('admin owner check still applies while off (a worker is 403)', (await adm('uzaib', { action: 'list' })).code, 403);
    const rej = reqDocs().find(d => d.machineId === '8888');
    r = await adm('afnan', { action: 'reject', requestId: rej.id });
    s.eq('admin can reject while OFF', r.code, 200);
    process.env.SIGNUP_ENABLED = '1';
  }

  s.section('signup-admin: add (HR enters a request for a worker; the portal\'s "Add Sign-up Request")');
  {
    const mine = { name: 'Sara Khan', machineId: '7', cnicLast6: '345678', mobile: '0300 1234567' };
    const before = reqDocs().length;
    r = await adm('uzaib', Object.assign({ action: 'add' }, mine));
    s.eq('a worker may not add', J([r.code, reqDocs().length]), J([403, before]));
    r = await adm('mustafa', Object.assign({ action: 'add' }, mine));
    s.eq('a manager may not add (owner only, like every action)', r.code, 403);
    for (const [label, o] of [['name', { name: 'S' }], ['machine id', { machineId: '12a' }], ['cnic', { cnicLast6: '123' }], ['mobile', { mobile: 'abc' }]]) {
      r = await adm('afnan', Object.assign({ action: 'add' }, mine, o));
      s.eq('add refused: bad ' + label + ' (400, nothing written)', J([r.code, r.body.ok, reqDocs().length]), J([400, false, before]));
    }
    r = await adm('afnan', Object.assign({ action: 'add' }, mine));
    s.eq('an owner adds: 200 with the request', J([r.code, r.body.ok, r.body.request && r.body.request.status, r.body.request && r.body.request.name]), J([200, true, 'pending', 'Sara Khan']));
    const added = env.cols.signup_requests[r.body.request.id];
    s.eq('stored like a public request, mobile normalised, plus addedBy', J([added.status, added.mobile, added.addedBy, !!added.personKey]), J(['pending', '03001234567', 'afnan@groovy.op', true]));
    s.eq('the match is computed on the server', J(added.flags.matchedEmployeeIds), J(['E1']));
    // Inspect the reply's keys and STRING values, not the raw text: createdAt is a Date.now() number and can contain "0300" by chance.
    const leaks = [];
    (function walk(v, path) {
      if (Array.isArray(v)) return v.forEach((x, i) => walk(x, path + '[' + i + ']'));
      if (v && typeof v === 'object') return Object.keys(v).forEach(k => { if (/codeLookup|codeSalt|codeVerify|personKey|ipKey|mobile/i.test(k)) leaks.push('key ' + path + '.' + k); walk(v[k], path + '.' + k); });
      if (typeof v === 'string' && /3001234567/.test(v.replace(/\D/g, ''))) leaks.push('mobile in ' + path);
    })(r.body, 'reply');
    s.eq('the reply carries no hash, salt, personKey or typed mobile', J(leaks), '[]');
    r = await adm('afnan', { action: 'list' });
    s.ok('the added request shows in the list with its matched employee', r.body.requests.some(x => x.id === added.id || (x.name === 'Sara Khan' && x.matchedEmployees.length > 0)));
    const cnt = () => reqDocs().filter(d => d.personKey === added.personKey && d.status === 'pending').length;
    while (cnt() < 3) await adm('afnan', Object.assign({ action: 'add' }, mine));
    r = await adm('afnan', Object.assign({ action: 'add' }, mine));
    s.eq('a person with 3 open requests cannot get a 4th (409)', J([r.code, cnt()]), J([409, 3]));
  }

}
