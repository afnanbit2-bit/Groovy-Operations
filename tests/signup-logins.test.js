/* signup-admin `logins` (Dec 2026): the owners' read-only list of who has a login, against the in-memory Firestore stub.
   Calls the real handler. NOT run against live Firebase. */
'use strict';
const { suite } = require('./harness');
const stub = require('./signup-stub');
const J = JSON.stringify;

const hrmDbLegacySuite = async function () {
  const s = suite('signup-logins');
  const env = stub.make();
  process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"demo-test","private_key":"not-a-real-key"}';
  const L = stub.load(env, '../netlify/functions/signup-admin.js');
  try {
    const ADM = L.mod.handler;
    const call = async (tok, action, extra) => {
      const x = await ADM({ httpMethod: 'POST', headers: {}, body: J(Object.assign({ idToken: tok, action }, extra || {})) });
      return { code: x.statusCode, raw: x.body, body: JSON.parse(x.body) };
    };
    const { LEGACY_LOGIN_USERNAMES } = require('../netlify/lib/legacy-logins.js');

    // Employees carry personal fields on purpose: none of them may reach the output.
    const personal = { cnic: '42101-1234567-8', phone: '0300 1234567', bankAccount: 'PK36SCBL0000001123456702', salary: 91000, address: '12 Hidden Road', fatherName: 'Zed' };
    env.seed('employees', 'E1', Object.assign({ name: 'Sara Khan', k40UserId: '7', department: 'Stitching', joinDate: '2026-01-05' }, personal));            // sign-up account
    env.seed('employees', 'E2', Object.assign({ name: 'Imran Leghari', k40UserId: 96, department: 'Cutting', username: 'Haris', joinDate: '2025-03-01' }, personal)); // built-in (case-insensitive)
    env.seed('employees', 'E3', Object.assign({ name: 'Ali Raza', k40UserId: '9', department: 'Packing', username: 'ali.raza', joinDate: '2026-12-18' }, personal)); // pre-filled only
    env.seed('employees', 'E4', Object.assign({ name: 'Bina Noor', k40UserId: '10', department: 'Packing', joinDate: '2026-12-12' }, personal));                  // no login at all
    env.seed('employees', 'E5', Object.assign({ name: 'Old Hand', k40UserId: '11', status: 'inactive' }, personal));                                             // inactive: not listed
    env.seed('employees', 'E6', Object.assign({ name: 'Taken Name', k40UserId: '12', username: 'sara.k' }, personal));                                         // username belongs to E1's account
    env.seed('user_accounts', 'U1', { username: 'sara.k', role: 'Worker', employeeId: 'E1', k40Id: '7', createdAt: 1767600000000, createdFrom: 'signup:SR1', fingerprintAllowed: false, payBlockedUntil: null, status: 'active', passwordHash: 'SECRETHASH' });
    env.seed('user_accounts', 'U2', { username: 'orphan.u', role: 'Supervisor', employeeId: 'GONE', k40Id: '55', createdAt: 1767700000000, status: 'active' });

    s.section('signup-admin logins: owner only');
    for (const [label, tok] of [['no token', ''], ['unknown token', 'nobody'], ['a non-owner (manager)', 'mustafa'], ['a worker', 'uzaib'], ['an act-as token', 'actas']]) {
      const r = await call(tok, 'logins');
      s.eq(label + ' is refused (403) and gets no list', J([r.code, r.body.logins === undefined, r.body.noLogin === undefined]), J([403, true, true]));
    }
    const ok = await call('afnan', 'logins');
    s.eq('an owner gets ok with both lists', J([ok.code, ok.body.ok, Array.isArray(ok.body.logins), Array.isArray(ok.body.noLogin)]), J([200, true, true, true]));
    const ci = await call('ammar', 'logins');
    s.eq('the second owner (mixed-case email) too', ci.code, 200);

    s.section('signup-admin logins: sign-up accounts and built-in logins');
    const L1 = ok.body.logins, su = L1.filter(x => x.source === 'signup'), bi = L1.filter(x => x.source === 'builtin');
    s.eq('two user_accounts docs become two sign-up rows, newest first', J(su.map(x => x.username)), J(['orphan.u', 'sara.k']));
    const sara = su.find(x => x.username === 'sara.k');
    s.eq('a sign-up row joins the employee (name, machine id, department) and keeps role, created, real status', J([sara.name, sara.employeeId, sara.machineId, sara.department, sara.role, sara.createdAt, sara.status]), J(['Sara Khan', 'E1', '7', 'Stitching', 'Worker', 1767600000000, 'active']));
    const orph = su.find(x => x.username === 'orphan.u');
    s.eq('an account whose employee is gone still lists, from its own fields', J([orph.name, orph.employeeId, orph.machineId, orph.role]), J(['', '', '55', 'Supervisor']));
    s.eq('every legacy username has a built-in row', J(bi.map(x => x.username)), J(LEGACY_LOGIN_USERNAMES));
    const haris = bi.find(x => x.username === 'haris');
    s.eq('a built-in row takes its name, machine id and department from the employee whose username matches (any case)', J([haris.name, haris.employeeId, haris.machineId, haris.department]), J(['Imran Leghari', 'E2', '96', 'Cutting']));
    s.ok('built-in rows have no created date, no status and no invented role', bi.every(x => x.createdAt === null && x.status === '' && x.role === ''));
    s.ok('no invented Locked/Disabled status anywhere', !/locked|disabled/i.test(J(L1.map(x => x.status))));
    s.eq('a built-in row with no matching employee is still listed, unlinked', J(bi.filter(x => x.username === 'afnan').map(x => [x.name, x.employeeId])), J([['', '']]));

    s.section('signup-admin logins: employees with no login');
    const N = ok.body.noLogin;
    s.eq('only active employees with neither an account nor a built-in login', J(N.map(x => x.employeeId)), J(['E3', 'E4', 'E6']));
    s.eq('sorted by name', J(N.map(x => x.name)), J(['Ali Raza', 'Bina Noor', 'Taken Name']));
    const ali = N.find(x => x.employeeId === 'E3'), bina = N.find(x => x.employeeId === 'E4'), tk = N.find(x => x.employeeId === 'E6');
    s.eq('pre-filled username that is neither legacy nor in user_accounts: flagged for the note', J([ali.usernamePrefilled, ali.machineId, ali.department, ali.joinDate]), J([true, '9', 'Packing', '2026-12-18']));
    s.eq('no username at all: no note', bina.usernamePrefilled, false);
    s.eq('a username that IS in user_accounts (another person) is not a pre-filled note', tk.usernamePrefilled, false);
    s.ok('the employee with a sign-up account (E1) and the built-in one (E2) are not here', !N.some(x => x.employeeId === 'E1' || x.employeeId === 'E2'));
    s.ok('an inactive employee (E5) is not here', !N.some(x => x.employeeId === 'E5'));

    s.section('signup-admin logins: nothing personal or secret leaves the server');
    for (const bad of ['42101', '1234567', '0300', 'PK36', '91000', 'Hidden Road', 'Zed', 'SECRETHASH', 'passwordHash', 'fingerprint', 'payBlocked', 'createdFrom', '@groovy.op']) {
      s.ok('the output does not contain ' + bad, !ok.raw.includes(bad));
    }
    const keys = new Set([].concat(L1.map(x => Object.keys(x)), N.map(x => Object.keys(x))).reduce((a, b) => a.concat(b), []));
    s.eq('only the documented fields appear', J([...keys].sort()), J(['createdAt', 'department', 'employeeId', 'joinDate', 'machineId', 'name', 'role', 'source', 'status', 'username', 'usernamePrefilled']));
    s.eq('the action writes nothing', env.writes.length, 0);

    s.section('signup-admin list: the plain reason on each matched employee');
    env.seed('signup_requests', 'R1', { name: 'Sara Khan', machineId: '7', cnicLast6: '234567', mobile: '03001234567', status: 'pending', createdAt: 1767800000000, flags: { matchedEmployeeIds: ['E1', 'E2', 'E3', 'E4'] } });
    const lr = await call('afnan', 'list');
    const row = lr.body.requests.find(x => x.id === 'R1');
    const m = id => row.matchedEmployees.find(x => x.id === id);
    s.eq('sign-up account: reason carries username and created date', J(m('E1').login), J({ source: 'signup', username: 'sara.k', createdAt: 1767600000000 }));
    s.eq('built-in login: reason carries the username', J(m('E2').login), J({ source: 'builtin', username: 'haris', createdAt: null }));
    s.eq('pre-filled only: no login, flagged as pre-filled', J([m('E3').hasLogin, m('E3').login, m('E3').usernamePrefilled]), J([false, null, true]));
    s.eq('nothing: no login, not pre-filled', J([m('E4').hasLogin, m('E4').login, m('E4').usernamePrefilled]), J([false, null, false]));
    s.eq('the request flag is on only because of E1/E2', row.flags.alreadyHasLogin, true);
  } finally { L.restore(); }
  return s;
};

// These suites stub ONE in-memory database (the pre-cutover shape). HRM_DB='0' is the kill switch that routes the HRM collections
// back to the default database; the default (ON) and the 'hrm-db' routing are proved in tests/hrm-db-netlify.test.js.
module.exports = async function () {
  const prev = process.env.HRM_DB;
  process.env.HRM_DB = '0';
  try { return await hrmDbLegacySuite(); }
  finally { if (prev === undefined) delete process.env.HRM_DB; else process.env.HRM_DB = prev; }
};
