/* signup-admin `add` and `username-available`, and the machine-id match that ignores leading zeros (Dec 2026),
   against the in-memory Firestore + Auth stub. NOT run against live Firebase. */
'use strict';
const { suite } = require('./harness');
const stub = require('./signup-stub');
const J = JSON.stringify;

module.exports = async function () {
  const s = suite('signup-admin-actions');
  const restores = [];
  const prev = process.env.SIGNUP_ENABLED;
  process.env.SIGNUP_ENABLED = '1';
  try { await body(s, restores); } finally { restores.forEach(f => f()); if (prev === undefined) delete process.env.SIGNUP_ENABLED; else process.env.SIGNUP_ENABLED = prev; }
  return s;
};

async function body(s, restores) {
  const core = require('../netlify/lib/signup-core.js');

  s.section('core: machine id normalisation');
  s.eq("'007' -> '7'", core.normMachineId('007'), '7');
  s.eq("' 7 ' -> '7'", core.normMachineId(' 7 '), '7');
  s.eq('number 7 -> 7', core.normMachineId(7), '7');
  s.eq("'0' stays '0'", core.normMachineId('0'), '0');
  s.eq("'000' -> '0'", core.normMachineId('000'), '0');
  s.eq("'0412' -> '412'", core.normMachineId('0412'), '412');
  s.eq('null -> empty', core.normMachineId(null), '');
  s.ok("'007' equals '7' and 7 and ' 07 '", core.machineIdEquals('007', '7') && core.machineIdEquals('007', 7) && core.machineIdEquals(7, ' 07 '));
  s.ok("'7' does not equal '70' or '17'", !core.machineIdEquals('7', '70') && !core.machineIdEquals('7', '17'));
  s.ok('empty never equals empty', !core.machineIdEquals('', '') && !core.machineIdEquals(null, undefined));
  s.eq('query spellings for 7 cover number and every padding', J(core.machineIdQueryValues('007')), J(['7', 7, '07', '007', '0007', '00007', '000007']));
  s.eq('non-numeric id asks nothing', J(core.machineIdQueryValues('12a')), '[]');

  const env = stub.make();
  process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"demo-test","private_key":"not-a-real-key"}';
  const L1 = stub.load(env, '../netlify/functions/signup-request.js');
  const L2 = stub.load(env, '../netlify/functions/signup-admin.js');
  restores.push(L2.restore, L1.restore);
  const post = (h, b, ip) => h({ httpMethod: 'POST', headers: { 'x-nf-client-connection-ip': ip || '10.0.0.1' }, body: JSON.stringify(b) }).then(r => ({ code: r.statusCode, body: JSON.parse(r.body), raw: r.body }));
  const adm = (tok, b) => post(L2.mod.handler, Object.assign({ idToken: tok }, b));
  const reqDocs = () => Object.keys(env.cols.signup_requests || {}).map(id => Object.assign({ id }, env.cols.signup_requests[id]));

  env.seed('employees', 'Z1', { name: 'Zero Pad', cnic: '42101-1111111-1', phone: '0300 1111111', k40UserId: '007' });
  env.seed('employees', 'Z2', { name: 'Plain Num', cnic: '42101-2222222-2', phone: '0300 2222222', k40UserId: 12 });
  env.seed('employees', 'Z3', { name: 'Padded Text', cnic: '42101-3333333-3', phone: '0300 3333333', k40UserId: '0034' });
  env.seed('employees', 'Z4', { name: 'Has Username', cnic: '42101-4444444-4', phone: '0300 4444444', k40UserId: '44', username: 'taken.emp' });

  s.section('machine id match ignores leading zeros (public form)');
  const matchOf = async (machineId, cnic, ip) => {
    env.cols.signup_requests = {};   // a clean slate: the 3-open-requests limit would otherwise drop later ones
    const r = await post(L1.mod.handler, { name: 'Test Person', machineId, cnicLast6: cnic, mobile: '0300 0000000' }, ip);
    const d = reqDocs()[0];
    return { code: r.code, ids: d ? d.flags.matchedEmployeeIds : null, stored: d && d.machineId };
  };
  s.eq("typed '7' finds the record stored as '007'", J((await matchOf('7', '111111', '10.1.0.1')).ids), J(['Z1']));
  s.eq("typed '007' finds the record stored as '007'", J((await matchOf('007', '111111', '10.1.0.2')).ids), J(['Z1']));
  s.eq("typed '0007' finds the record stored as '007'", J((await matchOf('0007', '111111', '10.1.0.3')).ids), J(['Z1']));
  s.eq("typed '012' finds the record stored as number 12", J((await matchOf('012', '222222', '10.1.0.4')).ids), J(['Z2']));
  s.eq("typed '34' finds the record stored as '0034'", J((await matchOf('34', '333333', '10.1.0.5')).ids), J(['Z3']));
  s.eq("typed '70' does not find '007'", J((await matchOf('70', '111111', '10.1.0.6')).ids), '[]');
  s.eq('stored employee ids are untouched', J([env.cols.employees.Z1.k40UserId, env.cols.employees.Z2.k40UserId, env.cols.employees.Z3.k40UserId]), J(['007', 12, '0034']));
  s.eq("the request keeps the id as typed ('0007')", (await matchOf('0007', '111111', '10.1.0.9')).stored, '0007');
  env.cols.signup_requests = {};
  // '7' and '007' are ONE person for the 3-open-requests limit
  const n0 = 0;
  for (const [i, m] of ['5', '05', '005', '0005'].entries()) await post(L1.mod.handler, { name: 'Same Person', machineId: m, cnicLast6: '555555', mobile: '0300 0000000' }, '10.2.0.' + i);
  s.eq("'5', '05', '005', '0005' are one person: only 3 pending kept", reqDocs().filter(d => d.cnicLast6 === '555555').length - n0, 3);

  s.section('signup-admin add: owner only, validation, match');
  const good = { name: 'Hand Added', machineId: '7', cnicLast6: '111111', mobile: '0300 1111111' };
  const w0 = env.writes.length;
  s.eq('no token refused', (await adm('', Object.assign({ action: 'add' }, good))).code, 403);
  s.eq('a manager (mustafa) refused', (await adm('mustafa', Object.assign({ action: 'add' }, good))).code, 403);
  s.eq('a worker (uzaib) refused', (await adm('uzaib', Object.assign({ action: 'add' }, good))).code, 403);
  s.eq('refused adds wrote nothing', env.writes.length, w0);
  for (const [label, o] of [['name', { name: 'x' }], ['machine id', { machineId: '12a' }], ['machine id 7 digits', { machineId: '1234567' }], ['cnic', { cnicLast6: '123' }], ['mobile', { mobile: '021123' }]]) {
    const c = reqDocs().length;
    const r = await adm('afnan', Object.assign({ action: 'add' }, good, o));
    s.eq('invalid ' + label + ' is 400 and writes nothing', J([r.code, reqDocs().length === c, r.body.ok]), J([400, true, false]));
  }
  const c1 = reqDocs().length;
  let r = await adm('ammar', Object.assign({ action: 'add' }, good));
  s.eq('an owner adds', J([r.code, r.body.ok, reqDocs().length]), J([200, true, c1 + 1]));
  const rq = r.body.request;
  s.ok('reply is the list shape: id, pending, flags object, matched employee', rq.id && rq.status === 'pending' && rq.flags.matchedEmployeeIds[0] === 'Z1' && rq.matchedEmployees[0].id === 'Z1' && rq.name === 'Hand Added');
  s.ok('no hash, key or typed mobile in the reply', !/personKey|ipKey|codeLookup|03001111111/.test(r.raw));
  const stored = env.cols.signup_requests[rq.id];
  s.ok('stored pending, mobile normalised, who added recorded', stored.status === 'pending' && stored.mobile === '03001111111' && stored.addedBy === 'ammar@groovy.op' && stored.createdAt > 0);
  const list = await adm('afnan', { action: 'list' });
  s.ok('it appears in the list', list.body.requests.some(x => x.id === rq.id));
  await adm('afnan', Object.assign({ action: 'add' }, good));
  await adm('afnan', Object.assign({ action: 'add' }, good));
  r = await adm('afnan', Object.assign({ action: 'add' }, good));
  s.eq('a 4th open request for one person is refused 409', r.code, 409);

  s.section('signup-admin username-available');
  env.users['taken@groovy.op'] = { uid: 'UT', email: 'taken@groovy.op' };
  const avail = (u, id) => adm('afnan', { action: 'username-available', username: u, id });
  s.eq('no token refused', (await post(L2.mod.handler, { action: 'username-available', username: 'fresh.one' })).code, 403);
  s.eq('a manager refused', (await adm('mustafa', { action: 'username-available', username: 'fresh.one' })).code, 403);
  r = await avail('fresh.one');
  s.eq('a free name is available', J([r.code, r.body.ok, r.body.available]), J([200, true, true]));
  for (const [label, u, ok] of [['too short', 'ab', false], ['too long', 'a'.repeat(21), false], ['uppercase', 'Fresh', false], ['bad char', 'a-b', false], ['reserved', 'admin', false], ['reserved person', 'mustafa', false], ['empty', '', false]]) {
    r = await avail(u);
    s.eq(label + ' is unavailable with a reason', J([r.code, r.body.available, typeof r.body.reason === 'string' && r.body.reason.length > 0]), J([200, ok, true]));
  }
  r = await avail('taken');
  s.eq('an Auth user is taken', J([r.body.available, r.body.reason]), J([false, 'That username is taken.']));
  r = await avail('taken.emp');
  s.eq("another employee's username is taken", r.body.available, false);
  env.seed('signup_usernames', 'held.name', { requestId: 'REQ-A', employeeId: 'Z1', createdAt: 1 });
  s.eq('a name reserved by another request is taken', (await avail('held.name', 'REQ-B')).body.available, false);
  s.eq('a name reserved by the same request is available to it', (await avail('held.name', 'REQ-A')).body.available, true);
  const w1 = env.writes.length;
  await avail('fresh.two');
  s.eq('the check writes nothing', env.writes.length, w1);
  s.eq('approve and the check agree: approve refuses the Auth user too', (await adm('afnan', { action: 'approve', requestId: rq.id, employeeId: 'Z1', username: 'taken', role: 'worker' })).code, 409);
  r = await adm('afnan', { action: 'approve', requestId: rq.id, employeeId: 'Z1', username: 'fresh.one', role: 'worker' });
  s.eq('a request added by hand can be approved (employee stored as 007 matched by 7)', J([r.code, r.body.ok, r.body.username]), J([200, true, 'fresh.one']));
}
