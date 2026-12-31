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
  env.seed('employees', 'E-MIRR', E('Mirror Off', 'Cutting', 'Cutting', 'mirror', { active: false }));   // status still 'active', the staff_directory mirror field says off
  env.seed('employees', 'E-GONE', E('Left Company', 'Cutting', 'Cutting', 'gone', { status: 'inactive' }));
  user('U-AM', 'ammar@groovy.op'); user('U-AF', 'afnan@groovy.op'); user('U-MU', 'mustafa@groovy.op'); user('U-SH', 'shahmeer@groovy.op');
  user('U-HA', 'haris@groovy.op'); user('U-KA', 'kashif@groovy.op'); user('U-LO', 'hameed@groovy.op'); user('U-GONE', 'gone@groovy.op');
  user('U-NONE', 'stranger@groovy.op'); user('U-PK', ''); user('U-UM', 'umair@groovy.op');
  const T = env.tokens;
  Object.keys(T).forEach((k) => delete T[k]);
  T.ammar = { uid: 'U-AM', email: 'ammar@groovy.op' };   // on the owner list, no employee record, no code
  T.afnan = { uid: 'U-AF', email: 'afnan@groovy.op', empId: 'E-AF' };
  T.mustafa = { uid: 'U-MU', email: 'mustafa@groovy.op', empId: 'E-MU', r: ['opm'] };   // the Operations Manager ROLE in the token, not the address
  T.head = { uid: 'U-SH', email: 'shahmeer@groovy.op', empId: 'E-SH' };
  T.lead = { uid: 'U-KA', email: 'kashif@groovy.op', empId: 'E-KA' };
  T.staff = { uid: 'U-HA', email: 'haris@groovy.op', empId: 'E-HA' };
  T.helper = { uid: 'U-LO', email: 'hameed@groovy.op', empId: 'E-LO' };
  T.fulfil = { uid: 'U-UM', email: 'umair@groovy.op', empId: 'E-UM' };
  T.inactive = { uid: 'U-GONE', email: 'gone@groovy.op', empId: 'E-GONE' };
  T.mirror = { uid: 'U-MIRR', email: 'mirror@groovy.op', empId: 'E-MIRR' };
  T.norecord = { uid: 'U-NONE', email: 'stranger@groovy.op' };
  T.passkeyStaff = { uid: 'U-HA', empId: 'E-HA' };                          // custom-token session: no email in the token
  T.actingOwnerCodes = { uid: 'U-HA', empId: 'E-HA', r: ['own', 'opm'], actAs: 'U-AM', actAsExp: Date.now() + 600000, actId: 'LOG' };   // an acting token never opens anything by role
  T.actingStaff = { uid: 'U-HA', empId: 'E-HA', actAs: 'U-AM', actAsExp: Date.now() + 600000, actId: 'LOG' };
  T.actingExpired = { uid: 'U-HA', empId: 'E-HA', actAs: 'U-AM', actAsExp: Date.now() - 1000, actId: 'LOG' };
  // Money blocks come from a ROLE and are confirmed against the live assignment records (role_assignments, one open record per role held):
  // a token code without an open record opens no money block. The people are made up.
  let grantN = 0;
  const grant = (uid, code, extra) => env.seed('role_assignments', 'g' + (++grantN), Object.assign({ role: code, code, uid, employeeId: '', from: Date.now() - 1e6, to: null, closing: null, endedAt: null }, extra || {}));
  grant('U-MU', 'opm');
  T.forged = { uid: 'U-HA', email: 'haris@groovy.op', role: 'owner', owner: true, isOwner: true, empId: 'E-HA' };

  const rq = (id, emp, status, extra) => env.seed(id[0], id[1], Object.assign({ employeeId: emp, status }, extra || {}));
  rq(['attendance_requests', 'a1'], 'E-HA', 'waiting'); rq(['attendance_requests', 'a2'], 'E-KA', 'waiting'); rq(['attendance_requests', 'a3'], 'E-LO', 'waiting'); rq(['attendance_requests', 'a4'], 'E-UM', 'waiting');
  rq(['attendance_requests', 'a5'], 'E-HA', 'approved');
  rq(['leave_requests', 'l1'], 'E-SH', 'pending'); rq(['leave_requests', 'l2'], 'E-HA', 'pending'); rq(['leave_requests', 'l3'], 'E-UM', 'pending');
  rq(['shift_requests', 's1'], 'E-HA', 'waiting'); rq(['shift_requests', 's2'], 'dept:Cutting', 'waiting', { department: 'Cutting' });
  rq(['advance_requests', 'v1'], 'E-HA', 'pending'); rq(['advance_requests', 'v2'], 'E-LO', 'pending'); rq(['loan_requests', 'n1'], 'E-KA', 'pending'); rq(['loans', 'n2'], 'E-KA', 'pending');
  env.seed('job_openings', 'j1', { title: 'Stitcher', dept: 'Stitching', vacancies: 2, status: 'Open', salaryMin: 99999 });
  env.seed('job_openings', 'j2', { title: 'Old', dept: 'X', status: 'Closed' });
  env.seed('announcements', 'n1', { title: 'Eid hours', body: 'Open late', audience: 'Everyone', createdAt: 3, expiresOn: '2999-01-01', pinned: true, important: false, postedBy: 'secretposter' });
  env.seed('announcements', 'n2', { title: 'Cutting only', body: 'Lot plan', audience: 'Cutting', createdAt: 2, expiresOn: '2999-01-01' });
  env.seed('announcements', 'n3', { title: 'QC only', body: 'Checklist', audience: 'Quality Check', createdAt: 1, expiresOn: '2999-01-01' });
  env.seed('announcements', 'n4', { title: 'Expired', body: 'x', audience: 'Everyone', createdAt: 4, expiresOn: '2000-01-01' });
  env.seed('pos', 'PO-1', { currentStage: 'cutting' }); env.seed('pos', 'PO-2', { currentStage: 'qc' }); env.seed('pos', 'PO-3', { currentStage: 'qc' });
  env.seed('printing_jobs', 'J1', { currentStage: 'bulk_printing' }); env.seed('printing_jobs', 'J2', { currentStage: 'final_qc' }); env.seed('printing_jobs', 'J3', { currentStage: 'final_qc', cancelled: true });
  const yday = new Date(Date.now() + 5 * 3600 * 1000 - 86400000).toISOString().slice(0, 10);
  env.seed('fulfillment_reports', yday, { date: yday, dispatchedTotal: { shipments: 200 }, returnsTotal: { shipments: 10 }, returnsRecorded: true });
  const isSunday = new Date(day + 'T00:00:00Z').getUTCDay() === 0;
  env.seed('order_holds', '1001', { order: '1001', reason: 'Stock', expectedDate: '2026-12-30', setAt: 5, note: 'internal note', setBy: 'x' });

  process.env.FIREBASE_SERVICE_ACCOUNT = '{"project_id":"demo-test","private_key":"not-a-real-key"}';
  const mod = loadFresh('../netlify/functions/dash-summary.js');
  const H = mod.handler;
  let call = async (tok, query, method) => {
    mod.cache.clear();
    const r = await H({ httpMethod: method || 'GET', headers: tok ? { Authorization: 'Bearer ' + tok } : {}, queryStringParameters: query || {}, body: '' });
    return { code: r.statusCode, body: JSON.parse(r.body), raw: r.body };
  };
  const noApprover = (raw) => raw.replace(/"approver":"[^"]*"/g, "");   // a request line names who decides it (the approvers list), which is not colleague data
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
  r = await call('mirror');
  s.eq('active:false with status active is 403 too (same rule as the HRM portal)', r.code, 403);
  r = await call('staff', {}, 'POST');
  s.eq('POST works like GET', r.code, 200);

  s.section('owner');
  r = await call('ammar');
  s.ok('an owner with no employee record still gets the all scope', r.code === 200 && r.body.scope.kind === 'all' && r.body.scope.template === 'owner');
  s.ok('owner sees the whole active floor', names(r).length === 7 && names(r).includes('Mustafa') && !names(r).includes('Left Company') && !names(r).includes('Mirror Off'), names(r).join());
  s.ok('owner attendance counts: 3 in, 1 out', r.body.attendance.in === 3 && r.body.attendance.out === 1 && r.body.attendance.notIn === 3, J([r.body.attendance.in, r.body.attendance.out, r.body.attendance.notIn]));
  s.ok('owner request counts', r.body.requests.attendance.count === 4 && r.body.requests.leave.count === 3 && r.body.requests.shift.count === 2, J(r.body.requests));
  s.ok('owner has advances, loans (pending loans documents) and loan requests (own by the worker) as three counts, payroll marked unavailable', r.body.loans.advances.count === 2 && r.body.loans.loans.count === 1 && r.body.loans.loanRequests.count === 1 && r.body.payroll.unavailable === true, J(r.body.loans));
  s.ok('owner has hiring and holds', r.body.hiring.open === 1 && r.body.tiles.orderHolds.count === 1);
  s.ok('owner PO stages come from the app\'s stage counts', Object.entries({ cutting: 1, bundling: 0, stitching: 0, washing: 0, finalQc: 2, embellishments: 1, embellishmentQc: 1 }).every(([k, v]) => r.body.tiles.poStages[k] === v), J(r.body.tiles.poStages));
  s.ok('owner courier tile: latest day, dispatched, return rate, yesterday recorded', r.body.tiles.courier.dispatched === 200 && r.body.tiles.courier.returnRatePct === 5 && r.body.tiles.courier.date === yday, J(r.body.tiles.courier));
  s.ok('the two tiles with no cheap source say so, with a reason, and carry no number', r.body.tiles.qc.unavailable === true && r.body.tiles.ordersLate.unavailable === true && /\S/.test(r.body.tiles.qc.why) && /\S/.test(r.body.tiles.ordersLate.why) && Object.keys(r.body.tiles.qc).length === 2);
  s.ok('owner late arrivals: Umair (09:40 against the 09:30 cutoff) is the one late person (nobody on a Sunday)', r.body.attendance.late === (isSunday ? 0 : 1) && r.body.attendance.people.filter((p) => p.late).length === (isSunday ? 0 : 1) && !r.body.attendance.lateUnavailable, J(r.body.attendance.late));
  s.ok('all announcements for owner, expired one dropped', r.body.announcements.length === 3);
  s.ok('no pay, id or bank fields anywhere', !/basicSalary|cnic|bankAccount|phone|salaryMin|secretposter|internal note|77777|SECRET/.test(r.raw));
  r = await call('afnan');
  s.ok('owner with empId claim and a record', r.code === 200 && r.body.scope.kind === 'all' && r.body.me.name === 'Afnan');

  s.section('Operations Manager (by role)');
  r = await call('mustafa');
  s.ok('ops scope, template ops', r.code === 200 && r.body.scope.kind === 'ops' && r.body.scope.template === 'ops' && r.body.scope.tier === 'om');
  s.ok('ops sees departments except Management', names(r).includes('Kashif') && !names(r).includes('Afnan') && names(r).includes('Mustafa'), names(r).join());
  s.ok('ops has the loans block (opm) and NOT the payroll block (own, ppr, pck, pcl only)', !!r.body.loans && !('payroll' in r.body) && r.body.loans.advances.count === 2);

  s.section('department head, team lead (own department until reportsTo exists)');
  r = await call('head');
  s.ok('head: dept scope, Quality Check only', r.body.scope.kind === 'dept' && r.body.scope.template === 'head' && names(r).join() === 'Haris Basheer,Shahmeer Butt', names(r).join());
  s.ok('head counts: in 1, out 1', r.body.attendance.in === 1 && r.body.attendance.out === 1);
  s.ok('head request counts only for QC people', r.body.requests.attendance.count === 1 && r.body.requests.leave.count === 2 && r.body.requests.shift.count === 1, J(r.body.requests));
  s.ok('head late count covers the department only (nobody late there)', r.body.attendance.late === 0);
  s.ok('head has no pay, loans, hiring, holds, other-department names', !('payroll' in r.body) && !('loans' in r.body) && !('hiring' in r.body) && !('tiles' in r.body) && !/Kashif|Umair|Abdul|Mustafa|Afnan/.test(noApprover(r.raw)));
  s.ok('head sees Everyone and own-department notices only', r.body.announcements.map((a) => a.title).sort().join() === 'Eid hours,QC only', J(r.body.announcements));
  r = await call('lead');
  s.ok('lead: Cutting only, shift request for the whole department counted', r.body.scope.template === 'lead' && names(r).join() === 'Abdul Hameed,Kashif' && r.body.requests.shift.count === 1 && r.body.requests.attendance.count === 2, names(r).join() + J(r.body.requests));
  r = await call('fulfil');
  s.ok('Fulfillment Manager title is a lead, own department', r.body.scope.template === 'lead' && names(r).join() === 'Umair');

  s.section('staff and helper see nothing about colleagues');
  for (const tok of ['staff', 'helper', 'passkeyStaff', 'forged']) {
    r = await call(tok);
    const other = /Shahmeer|Kashif|Umair|Mustafa|Afnan|Abdul Hameed|Left Company|E-SH|E-KA|E-UM|E-MU/.test(noApprover(tok === 'helper' ? r.raw.replace(/Abdul Hameed|E-LO/g, '') : r.raw));   // the approver line of a request names who decides, not a colleague
    s.ok(tok + ': 200, self scope, no colleague names or ids', r.code === 200 && r.body.scope.kind === 'self' && !other, r.raw.slice(0, 200));
    s.ok(tok + ': no team list, no loans, payroll, hiring, tiles', !('people' in r.body.attendance) && !['loans', 'payroll', 'hiring', 'tiles'].some((k) => k in r.body));
    s.ok(tok + ': no late count or flag', !('late' in r.body.attendance) && !/"late"/.test(r.raw));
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

  s.section('ext: the request list, the trends and the stock alerts (made-up data)');
  const NOW = Date.now(), minAgo = (m) => NOW - m * 60000;
  env.seed('attendance_requests', 'a1', { employeeId: 'E-HA', employeeName: 'Haris Basheer', status: 'waiting', day: '2026-12-20', fix: 'OUT', time: '18:05', reason: 'PRIVATE-REASON-1', note: 'PRIVATE-NOTE', createdAt: minAgo(90) });
  env.seed('attendance_requests', 'a2', { employeeId: 'E-KA', employeeName: 'Kashif', status: 'waiting', day: '2026-12-21', fix: 'Whole day', time: '09:00', createdAt: minAgo(30) });
  env.seed('leave_requests', 'l1', { employeeId: 'E-SH', employeeName: 'Shahmeer Butt', status: 'pending', type: 'annual', from: '2026-12-29', to: '2026-12-30', days: 2, halfDay: false, reason: 'PRIVATE-REASON-2', createdAt: minAgo(200) });
  env.seed('leave_requests', 'l2', { employeeId: 'E-HA', employeeName: 'Haris Basheer', status: 'pending', type: 'sick', from: '2026-12-28', to: '2026-12-28', days: 1, halfDay: false, reason: 'PRIVATE-REASON-3', createdAt: minAgo(10) });
  env.seed('shift_requests', 's1', { employeeId: 'E-HA', employeeName: 'Haris Basheer', department: 'Quality Check', status: 'waiting', shift: 'office', fromDate: '2026-12-29', toDate: '2026-12-29', reason: 'PRIVATE-REASON-4', createdAt: minAgo(5) });
  env.seed('advance_requests', 'v1', { employeeId: 'E-HA', employeeName: 'Haris Basheer', status: 'pending', amount: 15000, monthDeductionPlan: 2, reason: 'PRIVATE-REASON-5', requestedAt: minAgo(60 * 30) });
  env.seed('loan_requests', 'E-KA', { employeeId: 'E-KA', employeeName: 'Kashif', status: 'pending', principal: 90000, totalMonths: 6, reason: 'PRIVATE-REASON-6', requestedAt: minAgo(60 * 50) });
  const items = (r) => ((r.body.ext || {}).requestItems || []);
  const dayAdd = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  for (let i = 1; i <= 20; i++) {   // 20 earlier days: K1, K2 on time; Kashif (K3) 10:05 on every third day; nobody else
    const d = dayAdd(day, -i);
    rtdb['attendance/' + d] = { K1: { a: { time: '09:00', type: 'in', timestamp: d + ' 09:00:00' } }, K2: { a: { time: '09:10', type: 'in', timestamp: d + ' 09:10:00' } }, K3: { a: { time: i % 3 === 0 ? '10:05' : '08:55', type: 'in', timestamp: d + ' 09:00:00' } } };
  }
  r = await call('ammar');
  const eo = r.body.ext || {};
  s.ok('owner: the list holds every kind, newest first, no id twice', items(r)[0].type === 'shift' && ['advance', 'attendance', 'leave', 'loan', 'shift'].every((t) => items(r).some((x) => x.type === t)) && new Set(items(r).map((x) => x.id)).size === items(r).length, items(r).map((x) => x.type).join());
  s.ok('every item has id, type, who, dept, text, when and the approver line, and nothing else', items(r).every((x) => Object.keys(x).sort().join() === 'approver,dept,id,text,type,when,who'), J(items(r)[0]));
  s.ok('no employee id, no reason, no note ever leaves in the list', !/E-[A-Z]{2,5}\b|PRIVATE-/.test(J(eo.requestItems)), J(eo.requestItems).slice(0, 300));
  s.ok('the loan item id is a hash (the document id IS the employee id)', items(r).filter((x) => x.type === 'loan').every((x) => /^loan:h[0-9a-f]{12}$/.test(x.id)) && items(r).some((x) => x.type === 'loan'));
  s.ok('owner: advance and loan text carry the amount (loans are allowed for owners)', items(r).some((x) => /PKR 15,000/.test(x.text)) && items(r).some((x) => /PKR 90,000/.test(x.text)));
  s.ok('the approver line names the roles that decide (Owner, never a login)', items(r).every((x) => /^Approver: /.test(x.approver)) && items(r).some((x) => x.type === 'leave' && /Owner/.test(x.approver)), J(items(r).filter((x) => x.type === 'leave')[0]));
  s.ok('age is words from the stamp', items(r).some((x) => x.when === '10 min ago' || x.when === '9 min ago' || /min ago|Just now/.test(x.when)) && items(r).some((x) => /h ago|Yesterday|days ago/.test(x.when)));
  s.ok('owner: attendance trend has working days with in against expected', Array.isArray(eo.attendance14) && eo.attendance14.length === 14 && eo.attendance14.slice(0, 13).every((p) => p.in === 3 && p.exp === 6), J(eo.attendance14 || eo.unavailable));
  s.ok('owner: late trend is per working day with a department split', Array.isArray(eo.late14) && eo.late14.length === 14 && eo.late14.some((p) => p.total === 1 && p.split.Cutting === 1) && eo.late14.every((p) => p.total >= 0), J(eo.late14 || eo.unavailable));
  s.ok('owner: no stock card (only the Store view draws it)', !('stock' in eo));
  s.ok('owner: the QC pass rate says it is not available', !!(eo.unavailable || {}).qcRate);
  r = await call('mustafa');
  s.ok('Mustafa (ops): the same wide lists, advances and loans included', r.body.scope.kind === 'ops' && items(r).some((x) => x.type === 'advance') && items(r).some((x) => x.type === 'loan') && Array.isArray(r.body.ext.attendance14));
  r = await call('head');
  s.ok('head: only requests from people in the department, no advances or loans', items(r).length === 4 && items(r).every((x) => x.dept === 'Quality Check' && ['leave', 'attendance', 'shift'].includes(x.type)), J(items(r)));
  s.ok('head: no colleague of another department, no trend, no stock', !/Kashif|Umair|Abdul/.test(J(r.body.ext)) && !('attendance14' in r.body.ext) && !('stock' in r.body.ext) && !('late14' in r.body.ext));
  r = await call('lead');
  s.ok('lead: own department only (a department-wide shift request is shown as such)', items(r).every((x) => x.dept === 'Cutting') && items(r).some((x) => x.who === 'Everyone in Cutting') && !/Haris|Shahmeer/.test(J(r.body.ext)), J(items(r)));
  r = await call('staff');
  s.ok('staff: only their own requests, three of them, newest first', items(r).length === 3 && items(r).every((x) => x.who === 'Haris Basheer') && items(r)[0].type === 'shift', J(items(r)));
  s.ok('staff: no colleague name, no amounts, no loans, no trend', !/Shahmeer|Kashif|Umair|PKR/.test(J(r.body.ext)) && !('attendance14' in r.body.ext) && !items(r).some((x) => x.type === 'advance' || x.type === 'loan'));
  r = await call('helper');
  s.ok('helper: own requests only', items(r).length > 0 && items(r).every((x) => x.who === 'Abdul Hameed'), J(items(r)));
  r = await call('ammar', { previewRole: 'staff' });
  s.ok('owner previewing staff: the staff list is empty for the preview person, never the owner list', !('attendance14' in (r.body.ext || {})) && items(r).length === 0, J(r.body.ext));
  // store: a Store head sees the stock alerts, nobody else below the wide templates does
  env.seed('employees', 'E-RA', E('Raees', 'Store', 'Store Manager', 'raees', { k40UserId: 'K7' })); user('U-RA', 'raees@groovy.op'); T.store = { uid: 'U-RA', email: 'raees@groovy.op', empId: 'E-RA' };
  env.seed('store_items', 'NL1', { code: 'NL1', name: 'Neck label black', unit: 'pcs', sizeSpecific: false, balance: 0, lowStockThreshold: 100 });
  env.seed('store_items', 'NL2', { code: 'NL2', name: 'Neck label cream', unit: 'pcs', sizeSpecific: true, sizes: { S: 20, M: 30 }, lowStockThreshold: 100 });
  env.seed('store_items', 'NL3', { code: 'NL3', name: 'Neck label red', unit: 'pcs', sizeSpecific: false, balance: 900, lowStockThreshold: 100 });
  env.seed('fabric_inventory', 'rib1', { fabType: 'Rib', color: 'Black', unit: 'kg', totalWeight: 5 });
  env.seed('fabric_inventory', 'rib2', { fabType: 'Rib', color: 'White', unit: 'kg', totalWeight: 400 });
  env.seed('fabric_inventory', 'jer1', { fabType: 'Jersey', color: 'Black', unit: 'kg', totalWeight: 1 });
  env.seed('fabric_drawstrings', 'ds1', { color: 'Black', balance: 0, threshold: 50 });
  env.seed('fabric_drawstrings', 'ds2', { color: 'Sand', balance: 30, threshold: 50 });
  r = await call('store');
  const st = (r.body.ext || {}).stock;
  s.ok('Store head: stock alerts list what the app lists as low or out, worst first', Array.isArray(st) && st.length === 5 && st[0].tone === 'bad' && st.slice(-1)[0].tone === 'wait' && st.some((x) => x.n === 'Rib Black') && !st.some((x) => /Jersey|White|red/.test(x.n)), J(st));
  s.ok('stock rows carry only name, left, threshold, unit, tone', st.every((x) => Object.keys(x).sort().join() === 'left,n,of,tone,u'));
  r = await call('lead');
  s.ok('a Cutting lead gets no stock', !('stock' in r.body.ext));

  s.section('loan queues: two counts, two lists, one ask never in both; the `approve` object (the pair the command loan.approve checks)');
  const { loanVersion } = require('../netlify/lib/cmd-loan-approve.js');
  const LN = { employeeId: 'E-KA', employeeName: 'Kashif', status: 'pending', principal: 90000, calcMonths: 6, calcInstallment: 15000, totalAmount: 90000, gradeAtApproval: 'G1', requestedAt: minAgo(60 * 20), reason: 'PRIVATE-REASON-7' };
  env.seed('loans', 'ln-ok_1', LN);   // the same person and figure as loan_requests/E-KA (90000, 6 months): that request is already a loan
  env.seed('loans', 'ln-old', { employeeId: 'E-KA', employeeName: 'Kashif', status: 'pending', principal: 5000, requestedAt: minAgo(60 * 25) });   // no calculated figures: the command would refuse it
  env.seed('loans', 'ln-done', Object.assign({}, LN, { status: 'active' }));
  env.seed('loan_requests', 'E-HA', { employeeId: 'E-HA', employeeName: 'Haris Basheer', status: 'pending', principal: 40000, totalMonths: 3, requestedAt: minAgo(60 * 5), reason: 'PRIVATE-REASON-8' });   // a request nothing stands for: stays
  env.seed('loan_requests', 'E-LO', { employeeId: 'E-LO', employeeName: 'Abdul Hameed', status: 'approved', principal: 30000, totalMonths: 3, requestedAt: minAgo(60 * 6) });   // decided: never listed
  env.seed('loan_requests', 'E-UM', { employeeId: 'E-UM', employeeName: 'Umair', status: 'pending', principal: 20000, totalMonths: 2, requestedAt: minAgo(60 * 7) });
  env.seed('loans', 'ln-ref', { employeeId: 'E-UM', employeeName: 'Umair', status: 'pending', principal: 25000, requestedAt: minAgo(60 * 8), requestId: 'E-UM' });   // names the request by id: that request is hidden
  const loanItems = (r) => items(r).filter((x) => x.type === 'loan');
  const reqItems = (r) => items(r).filter((x) => x.type === 'loanRequest');
  const approveOf = (r) => items(r).filter((x) => x.approve);
  T.actingMustafa = { uid: 'U-MU', email: 'mustafa@groovy.op', empId: 'E-MU', r: ['opm'], actAs: 'U-AM', actAsExp: Date.now() + 600000, actId: 'LOG' };
  grant('U-AM', 'own');   // the Owner role in the assignment records: what the loan command reads now (not a name list, not the token)
  r = await call('ammar');
  const ap = approveOf(r);
  s.ok('two separate counts: loans = pending loan documents (4), loanRequests = requests left after the dedupe (2), never added', r.body.loans.loans.count === 4 && r.body.loans.loanRequests.count === 2 && r.body.loans.advances.count === 2, J(r.body.loans));
  s.ok('two separate lists: loan rows are loans documents, loanRequest rows are requests; the counts match the rows', loanItems(r).length === 4 && reqItems(r).length === 2, items(r).map((x) => x.type).join());
  s.ok('a request already turned into a loan appears once: the 90000/6-month ask is in the loans list only, and so is the request a loan names by id', loanItems(r).some((x) => /PKR 90,000/.test(x.text)) && !reqItems(r).some((x) => /PKR 90,000|PKR 20,000/.test(x.text)) && reqItems(r).some((x) => /PKR 40,000/.test(x.text)), J(reqItems(r)));
  s.ok('a decided request (status approved) is in neither queue', !/PKR 30,000/.test(J(items(r))));
  s.ok('loan request rows never carry approve; loan rows hash their id, request rows too', reqItems(r).every((x) => !('approve' in x) && /^loanRequest:h[0-9a-f]{12}$/.test(x.id)) && loanItems(r).every((x) => /^loan:h[0-9a-f]{12}$/.test(x.id)));
  s.ok('owner with an Owner role record: exactly the one approvable loan carries approve = raw id, requested figure, version computed from the stored loan', ap.length === 1 && ap[0].type === 'loan' && J(ap[0].approve) === J({ loanId: 'ln-ok_1', amount: 90000, version: loanVersion(LN) }), J(ap));
  s.ok('the version is the command\'s own token (status|principal|months|installment|total|editedAt|requestedAt)', ap[0].approve.version === ['pending', 90000, 6, 15000, 90000, 0, LN.requestedAt].join('|'));
  s.ok('a legacy loan and a decided loan carry no approve; an active loan is not listed at all', loanItems(r).filter((x) => x.approve).length === 1 && loanItems(r).length === 4);
  s.ok('no reason or employee id leaves with approve', !/PRIVATE-|E-KA|E-HA|E-UM/.test(J(r.body.ext.requestItems)));
  r = await call('mustafa');
  s.ok('Mustafa with the Operations Manager role alone (allowed to see loans, not to approve them): loans and requests shown, NO approve', loanItems(r).length === 4 && reqItems(r).length === 2 && approveOf(r).length === 0 && !/ln-ok_1/.test(r.raw), J(approveOf(r)));
  grant('U-MU', 'ppr');
  r = await call('mustafa');
  s.ok('Mustafa also holding a role the command refuses (Payroll Preparer): NO approve', loanItems(r).length === 4 && approveOf(r).length === 0);
  grant('U-MU', 'hra'); const gHra = 'g' + grantN;
  const hraRec = (extra) => env.seed('role_assignments', gHra, Object.assign({ role: 'hra', code: 'hra', uid: 'U-MU', employeeId: '', from: Date.now() - 1e6, to: null, closing: null, endedAt: null }, extra));
  hraRec({ endedAt: Date.now() - 1000 });
  r = await call('mustafa');
  s.ok('an ended HR Approver record: NO approve', approveOf(r).length === 0);
  hraRec({ closing: { by: 'x', at: Date.now() } });
  r = await call('mustafa');
  s.ok('an HR Approver record with a removal under way: NO approve', approveOf(r).length === 0);
  hraRec({ to: Date.now() - 1 });
  r = await call('mustafa');
  s.ok('an expired cover as HR Approver: NO approve', approveOf(r).length === 0);
  hraRec({});
  env.seed('user_accounts', 'U-MU', { status: 'inactive' });
  r = await call('mustafa');
  s.ok('an HR Approver record on a login that is not active: NO approve', approveOf(r).length === 0);
  env.seed('user_accounts', 'U-MU', { status: 'active' });
  r = await call('mustafa');
  s.ok('Mustafa with an open HR Approver record: approve on the one approvable loan, none on any request', approveOf(r).length === 1 && approveOf(r)[0].approve.loanId === 'ln-ok_1' && reqItems(r).every((x) => !x.approve));
  const colNow = env.db.collection;
  env.db.collection = (c) => { if (c === 'role_assignments') throw new Error('role_assignments unreadable'); return colNow(c); };
  r = await call('ammar');
  s.ok('an unreadable role record read fails closed: answer still 200, loans listed, NO approve', r.code === 200 && loanItems(r).length === 4 && approveOf(r).length === 0, String(r.code));
  env.db.collection = colNow;
  r = await call('ammar', { previewRole: 'owner' });
  s.ok('owner previewing the owner view: NO approve object (Viewing as)', loanItems(r).length > 0 && approveOf(r).length === 0);
  r = await call('ammar', { previewRole: 'ops' });
  s.ok('owner previewing ops: NO approve object', loanItems(r).length > 0 && approveOf(r).length === 0);
  r = await call('actingMustafa');
  s.ok('an act-as session as a loan-permitted person (with role records): NO approve object and no raw loan id anywhere', r.code === 200 && approveOf(r).length === 0 && !/ln-ok_1/.test(r.raw), String(r.code));
  for (const who of ['head', 'lead', 'staff', 'helper']) { r = await call(who); s.ok(who + ': no loan row, no request row, no loan counts, no approve, no raw loan id', !items(r).some((x) => x.type === 'loan' || x.type === 'loanRequest') && !('loans' in r.body) && !/"approve":|ln-ok_1/.test(r.raw)); }

  s.section('cache and failures');
  mod.cache.clear();
  await H({ httpMethod: 'GET', headers: { authorization: 'Bearer head' }, queryStringParameters: {} });
  const n = reads.length;
  const r2 = await H({ httpMethod: 'GET', headers: { authorization: 'Bearer head' }, queryStringParameters: {} });
  s.ok('a second call inside 2 minutes is served from memory', reads.length === n && r2.statusCode === 200);
  const r3 = await H({ httpMethod: 'GET', headers: { authorization: 'Bearer staff' }, queryStringParameters: {} });
  s.ok('the cache is per caller: staff does not get the head answer', JSON.parse(r3.body).scope.kind === 'self');
  s.ok('cache keys are per uid (and preview), one entry each', mod.cache.size === 2 && [...mod.cache.keys()].every((k) => /^U-/.test(k)));
  s.section('the cache never outlives the caller\'s access');
  const hdr = (t) => ({ httpMethod: 'GET', headers: { authorization: 'Bearer ' + t }, queryStringParameters: {} });
  mod.cache.clear();
  let c1 = await H(hdr('head'));
  s.eq('first call 200', c1.statusCode, 200);
  const nReads = reads.length;
  c1 = await H(hdr('head'));
  s.ok('second call is served from memory (no RTDB read)', c1.statusCode === 200 && reads.length === nReads);
  env.seed('employees', 'E-SH', E('Shahmeer Butt', 'Quality Check', 'QC Manager', 'shahmeer', { k40UserId: 'K1', status: 'inactive' }));
  c1 = await H(hdr('head'));
  s.eq('deactivated between two calls: the second is 403 even inside the 2 minute window', c1.statusCode, 403);
  s.ok('… and carries none of the cached body', !/Shahmeer|attendance|Haris/.test(c1.body));
  s.ok('… the entry was dropped', !mod.cache.has('U-SH|||'));
  c1 = await H(hdr('head'));
  s.eq('a third call stays 403', c1.statusCode, 403);
  env.seed('employees', 'E-SH', E('Shahmeer Butt', 'Quality Check', 'QC Manager', 'shahmeer', { k40UserId: 'K1' }));
  mod.cache.clear();
  await H(hdr('head'));
  env.seed('employees', 'E-SH', E('Shahmeer Butt', 'Quality Check', 'QC Ops', 'shahmeer', { k40UserId: 'K1' }));
  c1 = await H(hdr('head'));
  s.ok('a demotion inside the window rebuilds the answer for the new role (self scope, no team list)', c1.statusCode === 200 && JSON.parse(c1.body).scope.kind === 'self' && !('people' in JSON.parse(c1.body).attendance), c1.body.slice(0, 120));
  env.seed('employees', 'E-SH', E('Shahmeer Butt', 'Quality Check', 'QC Manager', 'shahmeer', { k40UserId: 'K1' }));
  mod.cache.clear();
  await H(hdr('head'));
  delete env.cols.employees['E-SH'];
  c1 = await H(hdr('head'));
  s.ok('an employee record that disappears is refused, not served from memory', c1.statusCode === 403, String(c1.statusCode));
  env.seed('employees', 'E-SH', E('Shahmeer Butt', 'Quality Check', 'QC Manager', 'shahmeer', { k40UserId: 'K1' }));
  mod.cache.clear();
  await H(hdr('ammar'));
  const n2 = reads.length;
  c1 = await H(hdr('ammar'));
  s.ok('an owner is cached (no employee record needed) and still served', c1.statusCode === 200 && reads.length === n2);
  mod.cache.clear();
  await H(hdr('staff'));
  let verifyArgs = null;
  const origVerify = env.auth.verifyIdToken;
  env.auth.verifyIdToken = async (t, rev) => { verifyArgs = rev; return origVerify(t); };
  await H(hdr('staff'));
  env.auth.verifyIdToken = origVerify;
  s.eq('every call (cached or not) asks Firebase to check revocation', verifyArgs, true);
  env.auth.verifyIdToken = async () => { throw Object.assign(new Error('revoked'), { code: 'auth/id-token-revoked' }); };
  c1 = await H(hdr('staff'));
  env.auth.verifyIdToken = origVerify;
  s.ok('a revoked token is 401 even with a cached answer', c1.statusCode === 401 && !/attendance/.test(c1.body));
  mod.cache.clear();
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
  s.section('roles, not names: the verified token decides (no name list, no read of roles)');
  const { QA_EMAIL, QA_UID } = require('../netlify/lib/bridge-core.js');
  const ROLE_ONLY = (codes, o) => Object.assign({ uid: 'U-HA', email: 'haris@groovy.op', empId: 'E-HA', r: codes }, o || {});
  user('U-RO', 'role.owner@groovy.op'); user(QA_UID, QA_EMAIL); user('U-OUT', 'outsider@example.com'); user('U-OM2', 'om2@groovy.op'); user('U-PKR', 'pk.owner@groovy.op');
  env.seed('employees', 'E-OM2', E('Second OM Title', 'Cutting', 'Ecom Manager', 'om2'));
  T.roleOwner = { uid: 'U-RO', email: 'role.owner@groovy.op', r: ['own'] };                    // the Owner ROLE, off the owner list, no employee record
  T.roleOwnerPasskey = { uid: 'U-PKR', r: ['own'] };                                         // a passkey token: no address, the code still counts
  T.qaOwner = { uid: QA_UID, email: QA_EMAIL, empId: 'E-HA', r: ['own', 'opm'] };            // the look-only test login never opens anything by role
  T.outsiderOwner = { uid: 'U-OUT', email: 'outsider@example.com', empId: 'E-HA', r: ['own'] };
  T.omTitleNoRole = { uid: 'U-OM2', email: 'om2@groovy.op', empId: 'E-OM2' };                  // an Operations Manager TITLE, no role
  T.omTitleWithRole = { uid: 'U-OM2', email: 'om2@groovy.op', empId: 'E-OM2', r: ['opm'] };
  T.labelsOnly = ROLE_ONLY(['bnd', 'fac', 'zzz']);
  grant('U-RO', 'own'); grant('U-PKR', 'own'); grant('U-OM2', 'opm');
  grant('U-HA', 'hra'); grant('U-HA', 'ppr'); grant('U-HA', 'pck'); grant('U-HA', 'pcl'); grant('U-SH', 'ppr'); grant('U-SH', 'hra');
  T.hraStaff = ROLE_ONLY(['hra']);
  T.pprStaff = ROLE_ONLY(['ppr', 'pck', 'pcl']);
  T.qcHead = ROLE_ONLY(['ppr', 'hra'], { uid: 'U-SH', email: 'shahmeer@groovy.op', empId: 'E-SH' });
  T.rBadShape = ROLE_ONLY('own');
  T.noCodes = ROLE_ONLY(undefined);
  r = await call('roleOwner');
  s.ok('Owner role with no record and not on the owner list: all scope, loans and payroll blocks', r.code === 200 && r.body.scope.kind === 'all' && r.body.scope.template === 'owner' && !!r.body.loans && !!r.body.payroll);
  r = await call('roleOwner', { previewRole: 'staff' });
  s.ok('the Owner role may preview, and it is logged', r.body.scope.template === 'staff' && logs.some((l) => /dash-summary preview uid=U-RO role=staff/.test(l)));
  r = await call('roleOwnerPasskey');
  s.ok('a passkey token (no address) with the Owner role: all scope', r.code === 200 && r.body.scope.kind === 'all');
  for (const tok of ['outsiderOwner']) {
    r = await call(tok);
    s.ok(tok + ': own and opm in the token open nothing (outside address): never wider than the person\'s own scope', r.code === 200 ? (r.body.scope.kind === 'self' && !('loans' in r.body) && !('payroll' in r.body)) : r.code === 403, String(r.code));
    r = await call(tok, { previewRole: 'owner' });
    s.ok(tok + ': previewRole is not honoured', r.code === 403 || r.body.scope.template !== 'owner');
  }
  r = await call('actingOwnerCodes', { previewRole: 'owner' });
  s.ok('act-as: codes in an acting token open nothing, no preview', r.code === 200 && r.body.scope.kind === 'self' && !('loans' in r.body) && !('payroll' in r.body));
  r = await call('omTitleNoRole');
  s.ok('an Operations Manager title without the role: a department head, no money blocks', r.code === 200 && r.body.scope.template === 'head' && !('loans' in r.body) && !('payroll' in r.body));
  r = await call('omTitleWithRole');
  s.ok('the role gives ops scope and the loans block, not payroll', r.code === 200 && r.body.scope.kind === 'ops' && !!r.body.loans && !('payroll' in r.body));
  for (const tok of ['labelsOnly', 'rBadShape', 'noCodes']) {
    r = await call(tok);
    s.ok(tok + ': labels, made-up codes, a non-list and no codes: the tier scope, no money blocks, no approve', r.code === 200 && r.body.scope.kind === 'self' && !('loans' in r.body) && !('payroll' in r.body) && !/"approve"/.test(r.raw));
  }
  // Money blocks are granted by role, whatever the template (HR Approver alone sees the loans block; the payroll roles see the payroll block); the scope is untouched.
  r = await call('hraStaff');
  s.ok('HR Approver alone (staff scope): the loans block is there, payroll is not, the scope stays self', r.code === 200 && r.body.scope.kind === 'self' && r.body.scope.template === 'staff' && !!r.body.loans && !('payroll' in r.body) && !('people' in r.body.attendance));
  s.ok('… the loans block holds the company\'s three counts', J(r.body.loans) === J((await call('ammar')).body.loans), J(r.body.loans));
  s.ok('… and the request list carries the loan rows (placed by person, company-wide) and, because the same login holds an open HR Approver record (what the loan command reads), Approve on the one approvable loan and on no request', items(r).some((x) => x.type === 'loan') && items(r).some((x) => x.type === 'advance') && approveOf(r).length === 1 && approveOf(r)[0].approve.loanId === 'ln-ok_1' && reqItems(r).every((x) => !x.approve));
  s.ok('… and still only its own attendance / leave / shift rows', items(r).filter((x) => ['attendance', 'leave', 'shift'].includes(x.type)).every((x) => x.who === 'Haris Basheer'), J(items(r).filter((x) => ['attendance', 'leave', 'shift'].includes(x.type)).map((x) => x.who)));
  r = await call('pprStaff');
  s.ok('Payroll roles alone (staff scope): the payroll block, no loans block, no loan rows', r.code === 200 && r.body.scope.kind === 'self' && !!r.body.payroll && !('loans' in r.body) && !items(r).some((x) => ['loan', 'advance', 'loanRequest'].includes(x.type)));
  r = await call('qcHead');
  s.ok('a head with a payroll and an HR role: the department scope stays, both money blocks are added', r.body.scope.template === 'head' && names(r).join() === 'Haris Basheer,Shahmeer Butt' && !!r.body.loans && !!r.body.payroll && !('hiring' in r.body) && !('tiles' in r.body));
  s.ok('… and no colleague outside the department leaks through the loan rows\' names beyond the loan owners', !/Umair|Mustafa|Afnan/.test(noApprover(J(items(r).filter((x) => !['loan', 'advance', 'loanRequest'].includes(x.type))))));
  const readC = []; const colSave = env.db.collection;
  env.db.collection = (c) => { readC.push(c); return colSave(c); };
  await call('staff'); await call('head');
  s.ok('a caller with no money code causes no read of role records', !readC.some((c) => /^role_/.test(c)), readC.join());
  readC.length = 0;
  await call('ammar');
  s.eq('an owner-list caller: one read of role_assignments, the loan command\'s own question for Approve (no money check by role), never role_log', readC.filter((c) => /^role_/.test(c)).join(), 'role_assignments');
  readC.length = 0;
  await call('mustafa');
  s.eq('a caller who holds a money block by a role: two reads of role_assignments (the live check, then the loan command\'s own question for Approve), never role_log', readC.filter((c) => /^role_/.test(c)).join(), 'role_assignments,role_assignments');
  env.db.collection = colSave;
  const srcText = require('fs').readFileSync(path.join(__dirname, '..', 'netlify', 'functions', 'dash-summary.js'), 'utf8');
  const srcCode = srcText.replace(/\/\/[^\n]*/g, '');
  s.ok('the function holds no login, no OM or pay list, and the one address pattern is the record lookup in loadOwnRecord', !/OM_EMAILS|PAY_EMAILS|isOmEmail|isPayEmail/.test(srcCode) && (srcCode.match(/@groovy/g) || []).length === 1 && /loadOwnRecord[\s\S]*@groovy[\s\S]*async function loadAllEmployees/.test(srcCode));

  s.section('a role that ended: the token still carries it, the records say no (money blocks only, one read, cache re-checked)');
  const { tokenCodes } = require('../netlify/lib/role-access.js');
  user('U-ST', 'stale.hr@groovy.op'); user('U-ST2', 'stale.two@groovy.op'); user('U-ST3', 'stale.three@groovy.op'); user('U-ST4', 'stale.four@groovy.op');
  const ST = (uid, codes) => ({ uid, email: ({ 'U-ST': 'stale.hr', 'U-ST2': 'stale.two', 'U-ST3': 'stale.three', 'U-ST4': 'stale.four' })[uid] + '@groovy.op', empId: 'E-HA', r: codes });
  T.stale = ST('U-ST', ['hra', 'ppr']);                 // a login whose token was issued while both roles were held
  T.stale2 = ST('U-ST2', ['hra']);
  T.stale3 = ST('U-ST3', ['opm']);
  T.stale4 = ST('U-ST4', ['own']);
  s.ok('the token path alone keeps the role after the record ended (the gap this closes): tokenCodes still says hra', J(tokenCodes(T.stale, 'stale.hr@groovy.op')) === J(['hra', 'ppr']));
  const gId = (uid, code) => { grant(uid, code); return 'g' + grantN; };
  const gA = gId('U-ST', 'hra'), gB = gId('U-ST', 'ppr');
  const callKeep = async (tok, query) => { const r2 = await H({ httpMethod: 'GET', headers: { Authorization: 'Bearer ' + tok }, queryStringParameters: query || {}, body: '' }); return { code: r2.statusCode, body: JSON.parse(r2.body), raw: r2.body }; };
  const endIt = (id, how) => { const cur = Object.assign({}, env.cols.role_assignments[id]); env.seed('role_assignments', id, Object.assign(cur, how)); };
  r = await call('stale');
  s.ok('both records open: loans and payroll blocks', r.code === 200 && !!r.body.loans && !!r.body.payroll);
  endIt(gA, { endedAt: Date.now() - 1000 });
  r = await call('stale');
  s.ok('the HR record ended, the token still says hra: NO loans block; the payroll role still holds; the rest of the page renders', r.code === 200 && !('loans' in r.body) && !!r.body.payroll && !!r.body.attendance && r.body.scope.template === 'staff' && !items(r).some((x) => ['loan', 'advance', 'loanRequest'].includes(x.type)));
  endIt(gB, { closing: { by: 'x', at: Date.now() - 5 } });
  r = await call('stale');
  s.ok('a removal under way (closing) counts as not held: no payroll block either', r.code === 200 && !('loans' in r.body) && !('payroll' in r.body) && r.body.scope.kind === 'self');
  const g2 = gId('U-ST2', 'hra');
  endIt(g2, { to: Date.now() - 1 });
  r = await call('stale2');
  s.ok('a cover whose end date passed: no loans block', r.code === 200 && !('loans' in r.body));
  r = await call('stale3');
  s.ok('a role in the token with NO record at all (opm): no loans block, and the rest answers', r.code === 200 && !('loans' in r.body) && !('payroll' in r.body) && !!r.body.requests);
  const colKeep = env.db.collection;
  env.db.collection = (c) => { if (c === 'role_assignments') throw new Error('records down'); return colKeep(c); };
  r = await call('hraStaff');
  env.db.collection = colKeep;
  s.ok('records that cannot be read: no money block (refuse), the rest of the dashboard still renders', r.code === 200 && !('loans' in r.body) && !('payroll' in r.body) && r.body.scope.kind === 'self' && !!r.body.attendance && !!r.body.requests, String(r.code));
  s.ok('… the owner list needs no record: an owner-list caller keeps both blocks while the records are down', await (async () => { env.db.collection = (c) => { if (c === 'role_assignments') throw new Error('records down'); return colKeep(c); }; try { const o = await call('ammar'); return o.code === 200 && !!o.body.loans && !!o.body.payroll; } finally { env.db.collection = colKeep; } })());
  r = await call('roleOwner', { previewRole: 'ops' });
  s.ok('control: an owner by role with an open record previews the ops view with its loans block', r.code === 200 && r.body.scope.template === 'ops' && !!r.body.loans);
  grant('U-ST4', 'own'); const g4 = 'g' + grantN;
  r = await call('stale4', { previewRole: 'ops' });
  s.ok('control: the same through a live record', r.code === 200 && !!r.body.loans);
  endIt(g4, { endedAt: Date.now() - 1 });
  r = await call('stale4', { previewRole: 'ops' });
  s.ok('an owner by role whose record ended: the preview carries no money block (the token still says own)', r.code === 200 && !('loans' in r.body) && !('payroll' in r.body));
  r = await call('stale4');
  s.ok('… and the plain view has none either', r.code === 200 && !('loans' in r.body) && !('payroll' in r.body));
  // the cache: no clear between calls
  mod.cache.clear();
  const g5 = gId('U-ST2', 'hra');
  r = await callKeep('stale2');
  s.ok('cache: the first call (record open) shows loans and is cached', r.code === 200 && !!r.body.loans && mod.cache.size === 1);
  const rd = []; const colRd = env.db.collection; env.db.collection = (c) => { rd.push(c); return colRd(c); };
  r = await callKeep('stale2');
  s.ok('cache: a hit serves the same answer and re-asks the records exactly once (no employee-list read)', r.code === 200 && !!r.body.loans && rd.filter((c) => c === 'role_assignments').length === 1 && !rd.includes('attendance_requests'), rd.join());
  env.db.collection = colRd;
  endIt(g5, { endedAt: Date.now() - 1 });
  r = await callKeep('stale2');
  s.ok('cache: the record ends inside the 2 minutes: the entry is dropped and the next answer has NO loans block', r.code === 200 && !('loans' in r.body));
  r = await callKeep('stale2');
  s.ok('… and that smaller answer is what is cached now', r.code === 200 && !('loans' in r.body));
  const g6 = gId('U-ST2', 'hra');
  r = await callKeep('stale2');
  s.ok('cache: a role given again shows at once, not after the 2 minutes', r.code === 200 && !!r.body.loans);
  T.stale2NoCode = { uid: 'U-ST2', email: 'stale.two@groovy.op', empId: 'E-HA' };   // the refreshed token: the code is gone from it
  r = await callKeep('stale2NoCode');
  s.ok('cache: a refreshed token without the code never gets the cached money block', r.code === 200 && !('loans' in r.body));
  mod.cache.clear();
  r = await callKeep('ammar'); r = await callKeep('ammar');
  s.ok('cache: an owner-list caller keeps its cached money block with no record read', r.code === 200 && !!r.body.loans);

  s.section('the look-only test login: a full read view, never Approve (the pinned identity, role-access.js isLookOnly)');
  grant(QA_UID, 'own');   // even a record the command would accept changes nothing
  T.qaPlain = { uid: QA_UID, email: QA_EMAIL };                              // no employee record, no code
  T.qaWrongUid = { uid: 'U-QX', email: QA_EMAIL, r: ['own'] };               // the address alone is not the login
  T.qaWrongMail = { uid: QA_UID, email: 'someone.else@groovy.op' };          // the uid alone is not the login
  T.qaActing = { uid: QA_UID, email: QA_EMAIL, actAs: 'U-AM', actAsExp: Date.now() + 600000, actId: 'LOG' };
  user('U-QX', QA_EMAIL);
  const ownerNames = names(await call('ammar')).join();
  for (const tok of ['qaPlain', 'qaOwner']) {
    r = await call(tok);
    s.ok(tok + ': 200, the owner view, marked lookOnly, with the loans and payroll blocks', r.code === 200 && r.body.scope.template === 'owner' && r.body.scope.lookOnly === true && !!r.body.loans && !!r.body.payroll && names(r).join() === ownerNames, String(r.code));
    s.ok(tok + ': the response never contains an approve object, though an approvable loan exists', loanItems(r).length > 0 && !/"approve"/.test(r.raw));
    for (const role of ['owner', 'ops', 'head', 'lead', 'staff', 'helper']) {
      r = await call(tok, { previewRole: role, previewDepartment: role === 'head' || role === 'lead' ? 'Cutting' : '' });
      const hasLoans = role === 'owner' || role === 'ops';
      s.ok(tok + ' as ' + role + ': template served, lookOnly stays, loans block ' + (hasLoans ? 'present' : 'absent') + ', no approve', r.code === 200 && r.body.scope.template === role && r.body.scope.lookOnly === true && ('loans' in r.body) === hasLoans && !/"approve"/.test(r.raw), String(r.code));
    }
    r = await call(tok, { previewRole: 'owner' });
    s.ok(tok + ': the owner view holds the payroll block too', !!r.body.payroll);
  }
  r = await call('qaPlain');
  s.ok('lookOnly is only ever on the look-only login\'s answers', !JSON.stringify((await call('staff')).body.scope).includes('lookOnly') && !J((await call('ammar')).body.scope).includes('lookOnly'));
  for (const tok of ['qaWrongUid', 'qaWrongMail']) {
    r = await call(tok, { previewRole: 'owner' });
    s.ok(tok + ': half the identity is not the login: no look-only view, no preview', (r.code === 403 || (r.body.scope && r.body.scope.lookOnly !== true && r.body.scope.template !== 'owner')), String(r.code));
  }
  r = await call('qaActing');
  s.ok('an act-as session is never the look-only login', r.code === 403 || (r.body.scope && r.body.scope.lookOnly !== true), String(r.code));
  mod.cache.clear();
  const rq1 = await callKeep('qaPlain'); const rq2 = await callKeep('qaPlain');
  s.ok('cached: the look-only answer stays Approve-free and is served again', rq1.raw === rq2.raw && !/"approve"/.test(rq2.raw));

  s.section('finding the caller\'s record: empId, then user_accounts, then the built-in login name (a lookup, never an access decision)');
  user('U-UA', 'someone.else@groovy.op');
  env.seed('user_accounts', 'U-UA', { employeeId: 'E-KA' });
  T.byEmpId = { uid: 'U-HA', email: 'haris@groovy.op', empId: 'E-KA' };                     // the token's id wins over the name
  T.byAccount = { uid: 'U-UA', email: 'someone.else@groovy.op' };                            // no id in the token: user_accounts names the record
  T.byAccountWins = { uid: 'U-UA', email: 'haris@groovy.op' };                               // user_accounts beats the login name
  T.byNameOnly = { uid: 'U-HA', email: 'haris@groovy.op' };                                  // built-in login, no id, no account link: found by its name
  T.byNameAfterBadId = { uid: 'U-HA', email: 'haris@groovy.op', empId: 'E-NOPE' };           // an id that names nothing falls through to the name
  T.byNameSlashId = { uid: 'U-HA', email: 'haris@groovy.op', empId: 'employees/E-KA' };      // an id with a slash is never used
  T.byNothing = { uid: 'U-NONE', email: 'stranger@groovy.op' };                              // none of the three finds a record
  T.byNothingPasskey = { uid: 'U-PK' };                                                      // no address at all
  T.byNothingOutside = { uid: 'U-OUT', email: 'haris@example.com' };                         // an outside address is never turned into a login name
  r = await call('byEmpId');
  s.ok('the token\'s empId is used first', r.code === 200 && r.body.me.name === 'Kashif', JSON.stringify(r.body && r.body.me));
  r = await call('byAccount');
  s.ok('no empId: user_accounts names the record', r.code === 200 && r.body.me.name === 'Kashif');
  user('U-UA', 'haris@groovy.op');
  r = await call('byAccountWins');
  s.ok('user_accounts is tried before the login name', r.code === 200 && r.body.me.name === 'Kashif');
  r = await call('byNameOnly');
  s.ok('a built-in login with no id and no account link is found by its login name (no new refusal)', r.code === 200 && r.body.me.name === 'Haris Basheer' && r.body.scope.kind === 'self' && !('loans' in r.body) && !('payroll' in r.body));
  r = await call('byNameAfterBadId');
  s.ok('an empId that names no record falls through to the login name', r.code === 200 && r.body.me.name === 'Haris Basheer');
  r = await call('byNameSlashId');
  s.ok('an id with a slash is not used: the login name decides which record is read', r.code === 200 && r.body.me.name === 'Haris Basheer');
  for (const tok of ['byNothing', 'byNothingPasskey', 'byNothingOutside']) {
    r = await call(tok);
    s.ok(tok + ': found by none of the three, not an owner: 403 and no data', r.code === 403 && !/Mustafa|Shahmeer|attendance/.test(r.raw), String(r.code));
  }
  r = await call('ammar');
  s.ok('an owner on the owner list with no employee record still gets the owner view (all scope, loans, payroll)', r.code === 200 && r.body.scope.kind === 'all' && r.body.scope.template === 'owner' && !!r.body.loans && !!r.body.payroll);
  r = await call('roleOwnerPasskey');
  s.ok('the Owner role with no employee record: the owner view too', r.code === 200 && r.body.scope.kind === 'all');
  env.seed('employees', 'E-MU2', E('Name Match Only', 'Cutting', 'Co-Founder', 'matchonly'));
  user('U-MO', 'matchonly@groovy.op');
  T.nameMatchTitle = { uid: 'U-MO', email: 'matchonly@groovy.op' };
  r = await call('nameMatchTitle');
  s.ok('a record found by login name gives the same scope its designation always gave, and no codes: no loans, no payroll', r.code === 200 && !('loans' in r.body) && !('payroll' in r.body));

  return s;
}
