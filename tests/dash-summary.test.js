/* Role dashboard function (Dec 2026): netlify/functions/dash-summary.js behind a stubbed firebase-admin (tests/signup-stub.js):
   an in-memory Firestore + Auth and a fake Realtime Database. NOT run against live Firebase. */
'use strict';
const Module = require('module');
const path = require('path');
const { suite } = require('./harness');
const stub = require('./signup-stub');

const J = JSON.stringify;
function loadFresh(rel) {
  const abs = path.resolve(__dirname, rel);
  delete require.cache[abs];
  try { return require(abs); } finally { /* keep: the module holds the cache the suite clears */ }
}

module.exports = async function () {
  const env = stub.make();
  const orig = Module._load;
  Module._load = function (req) { return req === 'firebase-admin' ? env.fake : orig.apply(this, arguments); };
  const logs = [];
  const ol = console.log, oe = console.error;
  console.log = (...a) => logs.push(a.join(' ')); console.error = (...a) => logs.push(a.join(' '));
  try { return await body(env, logs); } finally {
    Module._load = orig; console.log = ol; console.error = oe;
    delete require.cache[path.resolve(__dirname, '../netlify/functions/dash-summary.js')];
  }
};

async function body(env, logs) {
  const s = suite('dash-summary');
  const day = new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);

  // fake RTDB: attendance/{day}/{k40}/{pushId}
  const rtdb = {};
  const reads = [];
  rtdb['attendance/' + day] = {
    K1: { a: { time: '09:01', type: 'in' }, b: { time: '17:30', type: 'out' } },   // Shahmeer: out
    K2: { a: { time: '09:10', type: 'in' } },                                      // Haris: in
    K3: { a: { time: '08:55', type: 'in' } },                                      // Kashif: in
    K5: { a: { time: '09:40', type: 'in' } }                                       // Umair: in
  };
  rtdb['attendance/' + day + '/K2'] = rtdb['attendance/' + day].K2;
  env.fake.app = () => ({ database: () => ({ ref: (p) => ({ once: async () => { reads.push(p); return { exists: () => p in rtdb, val: () => rtdb[p] }; } }) }) });
  let rtdbDown = false;
  const baseApp = env.fake.app;
  env.fake.app = () => { if (rtdbDown) throw new Error('no rtdb'); return baseApp(); };

  const byUid = {};
  const user = (uid, email) => { byUid[uid] = { uid, email }; };
  env.auth.getUser = async (uid) => { if (!byUid[uid]) throw new Error('nf'); return byUid[uid]; };
  const baseCol = env.db.collection;
  env.db.collection = (c) => { const q = baseCol(c); q.select = () => q; return q; };

  const E = (name, department, designation, username, extra) => Object.assign({ name, department, designation, username, status: 'active', basicSalary: 77777, cnic: '42101-9999999-9', phone: '0300-1111111', bankAccount: 'PK99SECRET', paygrade: 'P3' }, extra || {});
  env.seed('employees', 'E-MU', E('Mustafa', 'E-Commerce', 'Ecom Manager', 'mustafa', { k40UserId: 'K9' }));
  env.seed('employees', 'E-AF', E('Afnan', 'Management', 'Co-Founder', 'afnan'));
  env.seed('employees', 'E-SH', E('Shahmeer Butt', 'Quality Check', 'QC Manager', 'shahmeer', { k40UserId: 'K1' }));
  env.seed('employees', 'E-HA', E('Haris Basheer', 'Quality Check', 'QC Ops', 'haris', { k40UserId: 'K2' }));
  env.seed('employees', 'E-KA', E('Kashif', 'Cutting', 'Cutting Incharge', 'kashif', { k40UserId: 'K3' }));
  env.seed('employees', 'E-LO', E('Abdul Hameed', 'Cutting', 'Loader', 'hameed', { k40UserId: 'K4' }));
  env.seed('employees', 'E-UM', E('Umair', 'Fulfilment', 'Fulfillment Manager', 'umair', { k40UserId: 'K5' }));
  env.seed('employees', 'E-GONE', E('Left Company', 'Cutting', 'Cutting', 'gone', { status: 'inactive' }));
  user('U-AM', 'ammar@groovy.op'); user('U-AF', 'afnan@groovy.op'); user('U-MU', 'mustafa@groovy.op'); user('U-SH', 'shahmeer@groovy.op');
  user('U-HA', 'haris@groovy.op'); user('U-KA', 'kashif@groovy.op'); user('U-LO', 'hameed@groovy.op'); user('U-GONE', 'gone@groovy.op');
  user('U-NONE', 'stranger@groovy.op'); user('U-PK', ''); user('U-UM', 'umair@groovy.op');
  const T = env.tokens;
  Object.keys(T).forEach((k) => delete T[k]);
  T.ammar = { uid: 'U-AM', email: 'ammar@groovy.op' };
  T.afnan = { uid: 'U-AF', email: 'afnan@groovy.op', empId: 'E-AF' };
  T.mustafa = { uid: 'U-MU', email: 'mustafa@groovy.op' };
  T.head = { uid: 'U-SH', email: 'shahmeer@groovy.op', empId: 'E-SH' };
  T.lead = { uid: 'U-KA', email: 'kashif@groovy.op' };
  T.staff = { uid: 'U-HA', email: 'haris@groovy.op' };
  T.helper = { uid: 'U-LO', email: 'hameed@groovy.op', empId: 'E-LO' };
  T.fulfil = { uid: 'U-UM', email: 'umair@groovy.op' };
  T.inactive = { uid: 'U-GONE', email: 'gone@groovy.op' };
  T.norecord = { uid: 'U-NONE', email: 'stranger@groovy.op' };
  T.passkeyStaff = { uid: 'U-HA', empId: 'E-HA' };                          // custom-token session: no email in the token
  T.actingStaff = { uid: 'U-HA', empId: 'E-HA', actAs: 'U-AM', actAsExp: Date.now() + 600000, actId: 'LOG' };
  T.actingExpired = { uid: 'U-HA', empId: 'E-HA', actAs: 'U-AM', actAsExp: Date.now() - 1000, actId: 'LOG' };
  T.forged = { uid: 'U-HA', email: 'haris@groovy.op', role: 'owner', owner: true, isOwner: true, empId: 'E-HA' };

  const rq = (id, emp, status, extra) => env.seed(id[0], id[1], Object.assign({ employeeId: emp, status }, extra || {}));
  rq(['attendance_requests', 'a1'], 'E-HA', 'waiting'); rq(['attendance_requests', 'a2'], 'E-KA', 'waiting'); rq(['attendance_requests', 'a3'], 'E-LO', 'waiting'); rq(['attendance_requests', 'a4'], 'E-UM', 'waiting');
  rq(['attendance_requests', 'a5'], 'E-HA', 'approved');
  rq(['leave_requests', 'l1'], 'E-SH', 'pending'); rq(['leave_requests', 'l2'], 'E-HA', 'pending'); rq(['leave_requests', 'l3'], 'E-UM', 'pending');
  rq(['shift_requests', 's1'], 'E-HA', 'waiting'); rq(['shift_requests', 's2'], 'dept:Cutting', 'waiting', { department: 'Cutting' });
  rq(['advance_requests', 'v1'], 'E-HA', 'pending'); rq(['advance_requests', 'v2'], 'E-LO', 'pending'); rq(['loans', 'n1'], 'E-KA', 'pending');
  env.seed('job_openings', 'j1', { title: 'Stitcher', dept: 'Stitching', vacancies: 2, status: 'Open', salaryMin: 99999 });
  env.seed('job_openings', 'j2', { title: 'Old', dept: 'X', status: 'Closed' });
  env.seed('announcements', 'n1', { title: 'Eid hours', body: 'Open late', audience: 'Everyone', createdAt: 3, expiresOn: '2999-01-01', pinned: true, important: false, postedBy: 'secretposter' });
  env.seed('announcements', 'n2', { title: 'Cutting only', body: 'Lot plan', audience: 'Cutting', createdAt: 2, expiresOn: '2999-01-01' });
  env.seed('announcements', 'n3', { title: 'QC only', body: 'Checklist', audience: 'Quality Check', createdAt: 1, expiresOn: '2999-01-01' });
  env.seed('announcements', 'n4', { title: 'Expired', body: 'x', audience: 'Everyone', createdAt: 4, expiresOn: '2000-01-01' });
  env.seed('order_holds', '1001', { order: '1001', reason: 'Stock', expectedDate: '2026-12-30', setAt: 5, note: 'internal note', setBy: 'x' });

  process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"demo-test","private_key":"not-a-real-key"}';
  const mod = loadFresh('../netlify/functions/dash-summary.js');
  const H = mod.handler;
  let call = async (tok, query, method) => {
    mod.cache.clear();
    const r = await H({ httpMethod: method || 'GET', headers: tok ? { Authorization: 'Bearer ' + tok } : {}, queryStringParameters: query || {}, body: '' });
    return { code: r.statusCode, body: JSON.parse(r.body), raw: r.body };
  };
  const names = (r) => ((r.body.attendance || {}).people || []).map((p) => p.name).sort();

  s.section('who is let in');
  let r = await call(null);
  s.eq('no token is 401', r.code, 401);
  r = await H({ httpMethod: 'GET', headers: { authorization: 'Basic abc' }, queryStringParameters: {} });
  s.eq('a non-Bearer header is 401', r.statusCode, 401);
  r = await call('garbage');
  s.eq('a token that does not verify is 401', r.code, 401);
  r = await call('actingExpired');
  s.eq('an expired act-as token is 401', r.code, 401);
  r = await H({ httpMethod: 'DELETE', headers: { authorization: 'Bearer ammar' } });
  s.eq('DELETE is 405', r.statusCode, 405);
  r = await call('norecord');
  s.eq('a signed-in person with no employee record is 403', r.code, 403);
  s.ok('… and the 403 holds no data', !/Mustafa|Shahmeer|attendance/.test(r.raw));
  r = await call('inactive');
  s.eq('an inactive employee is 403', r.code, 403);
  r = await call('staff', {}, 'POST');
  s.eq('POST works like GET', r.code, 200);

  s.section('owner');
  r = await call('ammar');
  s.ok('an owner with no employee record still gets the all scope', r.code === 200 && r.body.scope.kind === 'all' && r.body.scope.template === 'owner');
  s.ok('owner sees the whole active floor', names(r).length === 7 && names(r).includes('Mustafa') && !names(r).includes('Left Company'), names(r).join());
  s.ok('owner attendance counts: 3 in, 1 out', r.body.attendance.in === 3 && r.body.attendance.out === 1 && r.body.attendance.notIn === 3, J([r.body.attendance.in, r.body.attendance.out, r.body.attendance.notIn]));
  s.ok('owner request counts', r.body.requests.attendance.count === 4 && r.body.requests.leave.count === 3 && r.body.requests.shift.count === 2, J(r.body.requests));
  s.ok('owner has advances and loans queue, payroll marked unavailable', r.body.loans.advances.count === 2 && r.body.loans.loans.count === 1 && r.body.payroll.unavailable === true);
  s.ok('owner has hiring and holds, un-built tiles say unavailable', r.body.hiring.open === 1 && r.body.tiles.orderHolds.count === 1 && r.body.tiles.qc.unavailable === true && r.body.tiles.poStages.unavailable === true);
  s.ok('all announcements for owner, expired one dropped', r.body.announcements.length === 3);
  s.ok('no pay, id or bank fields anywhere', !/basicSalary|cnic|bankAccount|phone|salaryMin|secretposter|internal note|77777|SECRET/.test(r.raw));
  r = await call('afnan');
  s.ok('owner with empId claim and a record', r.code === 200 && r.body.scope.kind === 'all' && r.body.me.name === 'Afnan');

  s.section('Mustafa (Operations Manager)');
  r = await call('mustafa');
  s.ok('ops scope, template ops', r.code === 200 && r.body.scope.kind === 'ops' && r.body.scope.template === 'ops' && r.body.scope.tier === 'om');
  s.ok('ops sees departments except Management', names(r).includes('Kashif') && !names(r).includes('Afnan') && names(r).includes('Mustafa'), names(r).join());
  s.ok('ops has loans and payroll block (same email check as the rules)', !!r.body.loans && !!r.body.payroll && r.body.loans.advances.count === 2);

  s.section('department head, team lead (own department until reportsTo exists)');
  r = await call('head');
  s.ok('head: dept scope, Quality Check only', r.body.scope.kind === 'dept' && r.body.scope.template === 'head' && names(r).join() === 'Haris Basheer,Shahmeer Butt', names(r).join());
  s.ok('head counts: in 1, out 1', r.body.attendance.in === 1 && r.body.attendance.out === 1);
  s.ok('head request counts only for QC people', r.body.requests.attendance.count === 1 && r.body.requests.leave.count === 2 && r.body.requests.shift.count === 1, J(r.body.requests));
  s.ok('head has no pay, loans, hiring, holds, other-department names', !('payroll' in r.body) && !('loans' in r.body) && !('hiring' in r.body) && !('tiles' in r.body) && !/Kashif|Umair|Abdul|Mustafa|Afnan/.test(r.raw));
  s.ok('head sees Everyone and own-department notices only', r.body.announcements.map((a) => a.title).sort().join() === 'Eid hours,QC only', J(r.body.announcements));
  r = await call('lead');
  s.ok('lead: Cutting only, shift request for the whole department counted', r.body.scope.template === 'lead' && names(r).join() === 'Abdul Hameed,Kashif' && r.body.requests.shift.count === 1 && r.body.requests.attendance.count === 2, names(r).join() + J(r.body.requests));
  r = await call('fulfil');
  s.ok('Fulfillment Manager title is a lead, own department', r.body.scope.template === 'lead' && names(r).join() === 'Umair');

  s.section('staff and helper see nothing about colleagues');
  for (const tok of ['staff', 'helper', 'passkeyStaff', 'forged']) {
    r = await call(tok);
    const other = /Shahmeer|Kashif|Umair|Mustafa|Afnan|Abdul Hameed|Left Company|E-SH|E-KA|E-UM|E-MU/.test(tok === 'helper' ? r.raw.replace(/Abdul Hameed|E-LO/g, '') : r.raw);
    s.ok(tok + ': 200, self scope, no colleague names or ids', r.code === 200 && r.body.scope.kind === 'self' && !other, r.raw.slice(0, 200));
    s.ok(tok + ': no team list, no loans, payroll, hiring, tiles', !('people' in r.body.attendance) && !['loans', 'payroll', 'hiring', 'tiles'].some((k) => k in r.body));
  }
  r = await call('staff');
  s.ok('staff: own punch, own waiting requests only', r.body.attendance.mine.state === 'in' && r.body.requests.attendance.count === 1 && r.body.requests.leave.count === 1 && r.body.requests.shift.count === 1, J(r.body));
  s.ok('staff: reads only their own RTDB path', reads.slice(-1)[0] === 'attendance/' + day + '/K2');
  r = await call('forged');
  s.ok('a token claiming owner in its own claims is still staff', r.body.scope.template === 'staff' || r.body.scope.template === 'self');
  r = await call('helper');
  s.eq('helper template', r.body.scope.template, 'self' === r.body.scope.template ? 'self' : 'helper');

  s.section('act-as is the acting employee');
  logs.length = 0;
  r = await call('actingStaff');
  s.ok('an act-as token gets the target staff view, never the owner view', r.code === 200 && r.body.scope.kind === 'self');
  s.ok('it is logged', logs.some((l) => /dash-summary acting uid=U-HA/.test(l)));
  r = await call('actingStaff', { previewRole: 'owner' });
  s.ok('previewRole on an acting token is ignored', r.body.scope.kind === 'self');

  s.section('tampering with scope in the request');
  const base = J((await call('staff')).body.scope);
  for (const q of [{ scope: 'all' }, { empId: 'E-AF' }, { department: 'Cutting' }, { role: 'owner' }, { template: 'owner' }, { kind: 'all' }, { tier: 'cofounder' }, { uid: 'U-AM' }]) {
    r = await call('staff', q);
    s.ok('staff + ' + J(q) + ' changes nothing', J(r.body.scope) === base && !('people' in r.body.attendance));
  }
  mod.cache.clear();
  r = await H({ httpMethod: 'POST', headers: { authorization: 'Bearer staff' }, queryStringParameters: {}, body: J({ scope: 'all', empId: 'E-AF', previewRole: 'owner', previewDepartment: 'Cutting' }) });
  s.ok('a body that tries the same is ignored', JSON.parse(r.body).scope.kind === 'self');
  r = await call('head', { department: 'Cutting', empId: 'E-KA', scope: 'ops' });
  s.ok('head cannot move to another department', names(r).join() === 'Haris Basheer,Shahmeer Butt');

  s.section('previewRole');
  logs.length = 0;
  for (const tok of ['staff', 'head', 'mustafa', 'inactive']) {
    r = await call(tok, { previewRole: 'owner' });
    s.ok(tok + ' + previewRole=owner is not honoured', (r.code === 200 && r.body.scope.template !== 'owner') || r.code === 403);
  }
  s.ok('refused previews are not logged as previews', !logs.some((l) => /dash-summary preview/.test(l)));
  logs.length = 0;
  r = await call('ammar', { previewRole: 'staff' });
  s.ok('an owner previewing staff gets the staff shape', r.code === 200 && r.body.scope.template === 'staff' && !('people' in (r.body.attendance || {})) && !('loans' in r.body) && !('payroll' in r.body));
  s.ok('the preview is logged with uid and role', logs.some((l) => /dash-summary preview uid=U-AM role=staff/.test(l)));
  r = await call('ammar', { previewRole: 'head', previewDepartment: 'Quality Check' });
  s.ok('an owner previewing a head sees that department only, no pay', r.body.scope.template === 'head' && names(r).join() === 'Haris Basheer,Shahmeer Butt' && !('loans' in r.body));
  r = await call('ammar', { previewRole: 'ops' });
  s.ok('an owner previewing ops sees what Mustafa sees', r.body.scope.kind === 'ops' && !names(r).includes('Afnan') && !!r.body.loans);
  r = await call('ammar', { previewRole: 'lead' });
  s.ok('a head or lead preview without a department is empty, not wide', (r.body.attendance.people || []).length === 0 || r.body.attendance.unavailable);
  r = await call('ammar', { previewRole: 'god' });
  s.ok('an unknown previewRole is ignored', r.body.scope.kind === 'all');

  s.section('cache and failures');
  mod.cache.clear();
  await H({ httpMethod: 'GET', headers: { authorization: 'Bearer head' }, queryStringParameters: {} });
  const n = reads.length;
  const r2 = await H({ httpMethod: 'GET', headers: { authorization: 'Bearer head' }, queryStringParameters: {} });
  s.ok('a second call inside 2 minutes is served from memory', reads.length === n && r2.statusCode === 200);
  const r3 = await H({ httpMethod: 'GET', headers: { authorization: 'Bearer staff' }, queryStringParameters: {} });
  s.ok('the cache is per caller: staff does not get the head answer', JSON.parse(r3.body).scope.kind === 'self');
  s.ok('cache keys are per uid (and preview), one entry each', mod.cache.size === 2 && [...mod.cache.keys()].every((k) => /^U-/.test(k)));
  rtdbDown = true;
  r = await call('head');
  s.ok('RTDB down: attendance says unavailable, the rest still answers', r.code === 200 && r.body.attendance.unavailable === true && r.body.requests.attendance.count === 1);
  rtdbDown = false;
  const savedGet = env.db.collection;
  env.db.collection = () => { throw new Error('boom internals /secret/path'); };
  r = await call('ammar');
  env.db.collection = savedGet;
  s.ok('an unexpected failure is a generic 500 with no internals', r.code === 500 && !/boom|secret|path|stack/.test(r.raw), r.raw);
  s.ok('the response never carries the token or the service account', !/not-a-real-key|Bearer/.test(r.raw));
  return s;
}
