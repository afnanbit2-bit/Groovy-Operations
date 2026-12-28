/* Role dashboard function against the Firebase emulators (Auth, Firestore, Realtime Database): the REAL firebase-admin calls run, the
   real handler netlify/functions/dash-summary.js answers. Nothing here can reach production: it refuses to start without the three
   emulator host variables, and the project id is a demo- one. All people, ids and numbers are made up.

   Run (from the repo root; firebase-tools 13 and firebase-admin 13 installed in a scratch folder, Java 11+ on the path):
     NODE_PATH=/path/to/scratch/node_modules /path/to/scratch/node_modules/.bin/firebase emulators:exec \
       --only auth,firestore,database --project demo-dash-summary "node dev/emulator/dash-summary.js"
   Exit code 0 = every check passed. */
'use strict';
const crypto = require('crypto');
const path = require('path');

for (const v of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST', 'FIREBASE_DATABASE_EMULATOR_HOST']) {
  if (!process.env[v]) { console.error('Refusing to run: ' + v + ' is not set (run through firebase emulators:exec).'); process.exit(2); }
}
const PROJECT = process.env.GCLOUD_PROJECT || 'demo-dash-summary';
if (!/^demo-/.test(PROJECT)) { console.error('Refusing to run: the project id must start with demo-.'); process.exit(2); }

// A throwaway service account: the emulators do not check the key, the Admin SDK only needs a well-formed one.
const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ project_id: PROJECT, client_email: 'emulator@' + PROJECT + '.iam.gserviceaccount.com', private_key: privateKey });
process.env.GOOGLE_CLOUD_PROJECT = PROJECT;
delete process.env.HRM_DB;

const srv = require(path.join(__dirname, '../../netlify/lib/signup-server.js'));
const mod = require(path.join(__dirname, '../../netlify/functions/dash-summary.js'));
const admin = srv.getAdmin();
const RTDB_URL = 'https://groovy-gatepass-default-rtdb.firebaseio.com';   // the URL the function itself uses

let failed = 0, passed = 0;
const ok = (name, cond, extra) => { if (cond) { passed++; console.log('  ok   ' + name); } else { failed++; console.log('  FAIL ' + name + (extra ? '   -> ' + extra : '')); } };
const section = (t) => console.log('\n' + t);
const J = JSON.stringify;

const pktDay = (ms) => new Date(ms + 5 * 3600 * 1000).toISOString().slice(0, 10);
const day = pktDay(Date.now());
const isSunday = new Date(day + 'T00:00:00Z').getUTCDay() === 0;

async function signIn(email, password) {
  const r = await fetch('http://' + process.env.FIREBASE_AUTH_EMULATOR_HOST + '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true })
  });
  const b = await r.json();
  if (!b.idToken) throw new Error('sign-in failed for ' + email + ': ' + J(b));
  return b.idToken;
}
async function call(token, query, method) {
  mod.cache.clear();
  return callKeep(token, query, method);
}
async function callKeep(token, query, method) {
  const r = await mod.handler({ httpMethod: method || 'GET', headers: token ? { Authorization: 'Bearer ' + token } : {}, queryStringParameters: query || {}, body: '' });
  let body = null;
  try { body = JSON.parse(r.body); } catch (_) { /* leave null */ }
  return { code: r.statusCode, body, raw: r.body };
}

(async () => {
  const fs = admin.firestore();
  const rt = admin.app().database(RTDB_URL);

  section('seed (made-up people; owner and Operations Manager use the two real login addresses the code lists, nobody else does)');
  const E = (name, department, designation, username, extra) => Object.assign({ name, department, designation, username, status: 'active', basicSalary: 77777, cnic: '00000-0000000-0', phone: '0000-0000000', bankAccount: 'PK00SECRETSECRET', paygrade: 'P3' }, extra || {});
  const people = [
    // [employee id, uid, email, record or null, custom claims]
    ['E-OWN', 'U-OWN', 'ammar@groovy.op', null, {}],
    ['E-OM', 'U-OM', 'mustafa@groovy.op', E('Ops Manager', 'E-Commerce', 'Ecom Manager', 'mustafa', { k40UserId: 'K9' }), { empId: 'E-OM' }],
    ['E-HEAD', 'U-HEAD', 'qc.head@groovy.op', E('Quality Head', 'Quality Check', 'QC Manager', 'qc.head', { k40UserId: 'K1' }), { empId: 'E-HEAD' }],
    ['E-QC2', 'U-QC2', 'qc.staff@groovy.op', E('Quality Staff', 'Quality Check', 'QC Ops', 'qc.staff', { k40UserId: 'K2' }), { empId: 'E-QC2' }],
    ['E-LEAD', 'U-LEAD', 'cut.lead@groovy.op', E('Cutting Lead', 'Cutting', 'Cutting Incharge', 'cut.lead', { k40UserId: 'K3' }), { empId: 'E-LEAD' }],
    ['E-HELP', 'U-HELP', 'cut.helper@groovy.op', E('Cutting Helper', 'Cutting', 'Loader', 'cut.helper', { k40UserId: 'K4' }), { empId: 'E-HELP' }],
    ['E-FUL', 'U-FUL', 'ful.late@groovy.op', E('Fulfilment Late', 'Fulfilment', 'Fulfillment Ops', 'ful.late', { k40UserId: 'K5' }), { empId: 'E-FUL' }],
    ['E-GONE', 'U-GONE', 'left.co@groovy.op', E('Left Company', 'Cutting', 'Cutting', 'left.co', { status: 'inactive' }), { empId: 'E-GONE' }],
    ['E-MIRR', 'U-MIRR', 'mirror.off@groovy.op', E('Mirror Off', 'Cutting', 'Cutting', 'mirror.off', { active: false }), { empId: 'E-MIRR' }],
    ['E-NONE', 'U-NONE', 'stranger@groovy.op', null, {}]
  ];
  const pw = 'Emulator-only-1';
  const tok = {};
  for (const [eid, uid, email, rec, claims] of people) {
    await admin.auth().createUser({ uid, email, password: pw });
    if (Object.keys(claims).length) await admin.auth().setCustomUserClaims(uid, claims);
    if (rec) await fs.collection('employees').doc(eid).set(rec);
    tok[eid] = await signIn(email, pw);
  }
  // attendance in the Realtime Database, attendance/{day}/{k40}/{pushId}
  const P = (time, type) => ({ time, type, timestamp: day + ' ' + time + ':00' });
  await rt.ref('attendance/' + day).set({
    K1: { a: P('09:01', 'in'), b: P('17:30', 'out') }, K2: { a: P('09:10', 'in') }, K3: { a: P('08:55', 'in') },
    K4: { a: P('09:20', 'in') }, K5: { a: P('09:40', 'in') }, K9: { a: P('09:05', 'in') }
  });
  await rt.ref('attendance/2000-01-01').set({ K1: { a: P('09:00', 'in') } });   // another day, must never be read
  // requests, loans, openings, announcements, holds
  const rq = (coll, id, emp, status, extra) => fs.collection(coll).doc(id).set(Object.assign({ employeeId: emp, status }, extra || {}));
  await Promise.all([
    rq('attendance_requests', 'a1', 'E-QC2', 'waiting'), rq('attendance_requests', 'a2', 'E-LEAD', 'waiting'), rq('attendance_requests', 'a3', 'E-FUL', 'waiting'),
    rq('leave_requests', 'l1', 'E-HEAD', 'pending'), rq('leave_requests', 'l2', 'E-QC2', 'pending'),
    rq('shift_requests', 's1', 'E-QC2', 'waiting'), rq('shift_requests', 's2', 'dept:Cutting', 'waiting', { department: 'Cutting' }),
    rq('advance_requests', 'v1', 'E-QC2', 'pending'), rq('advance_requests', 'v2', 'E-HELP', 'pending'), rq('loan_requests', 'n1', 'E-LEAD', 'pending'), rq('loans', 'n2', 'E-LEAD', 'active'),
    fs.collection('job_openings').doc('j1').set({ title: 'Stitcher', dept: 'Stitching', vacancies: 2, status: 'Open', salaryMin: 99999 }),
    fs.collection('announcements').doc('n1').set({ title: 'Everyone notice', body: 'b', audience: 'Everyone', createdAt: 3, expiresOn: '2999-01-01' }),
    fs.collection('announcements').doc('n2').set({ title: 'Cutting notice', body: 'b', audience: 'Cutting', createdAt: 2, expiresOn: '2999-01-01' }),
    fs.collection('announcements').doc('n3').set({ title: 'Quality notice', body: 'b', audience: 'Quality Check', createdAt: 1, expiresOn: '2999-01-01' }),
    fs.collection('order_holds').doc('1001').set({ order: '1001', reason: 'Stock', expectedDate: '2026-12-30', setAt: 5, note: 'internal note', setBy: 'x' }),
    fs.collection('pos').doc('PO-1').set({ currentStage: 'cutting' }), fs.collection('pos').doc('PO-2').set({ currentStage: 'qc' }),
    fs.collection('printing_jobs').doc('J1').set({ currentStage: 'bulk_printing' }), fs.collection('printing_jobs').doc('J2').set({ currentStage: 'final_qc', cancelled: true }),
    fs.collection('hrm_policies').doc('main').set({ defaultShiftStart: '09:00', defaultShiftEnd: '17:00', lateGraceMinutes: 30, lateCountBeforeAbsent: 3 })
  ]);
  const yday = pktDay(Date.now() - 86400000);
  await fs.collection('fulfillment_reports').doc(yday).set({ date: yday, dispatchedTotal: { shipments: 100 }, returnsTotal: { shipments: 7 }, returnsRecorded: true });

  const names = (r) => ((r.body.attendance || {}).people || []).map((p) => p.name).sort();
  const noPay = (raw) => !/basicSalary|cnic|bankAccount|phone|salaryMin|77777|SECRET|internal note|0000000/.test(raw);

  section('who is let in (real Auth emulator tokens)');
  let r = await call(null);
  ok('no token: 401', r.code === 401);
  r = await call('not.a.token');
  ok('a token that does not verify: 401', r.code === 401);
  r = await call(tok['E-NONE']);
  ok('signed in, no employee record: 403, no data', r.code === 403 && !/Quality|attendance/.test(r.raw), r.raw);
  r = await call(tok['E-GONE']);
  ok('inactive employee: 403', r.code === 403);
  r = await call(tok['E-MIRR']);
  ok('active:false (status still "active"): 403', r.code === 403);

  section('owner');
  r = await call(tok['E-OWN']);
  ok('owner with no employee record: all scope', r.code === 200 && r.body.scope.kind === 'all' && r.body.scope.template === 'owner', r.raw.slice(0, 200));
  ok('owner sees every active person on the floor and not the inactive one', names(r).length === 6 && !names(r).includes('Left Company'), names(r).join());
  ok('the RTDB read worked through app.database(url).ref().once("value"): all six have punches today: five in, one out', r.body.attendance && r.body.attendance.in === 5 && r.body.attendance.out === 1, J(r.body.attendance && [r.body.attendance.in, r.body.attendance.out, r.body.attendance.notIn]));
  ok('late count from the app rule: the 09:40 arrival is the only one late (nobody on a Sunday)', r.body.attendance.late === (isSunday ? 0 : 1), String(r.body.attendance.late));
  ok('request counts (statuses waiting / pending are the strings the queries use)', r.body.requests.attendance.count === 3 && r.body.requests.leave.count === 2 && r.body.requests.shift.count === 2, J(r.body.requests));
  ok('advances and loans queue (status "pending"), payroll marked unavailable', r.body.loans.advances.count === 2 && r.body.loans.loans.count === 1 && r.body.payroll.unavailable === true, J([r.body.loans, r.body.payroll]));
  ok('hiring, holds', r.body.hiring.open === 1 && r.body.tiles.orderHolds.count === 1);
  ok('PO stages by count() queries: cutting 1, final QC 1, embellishments 1, cancelled job not counted', r.body.tiles.poStages.cutting === 1 && r.body.tiles.poStages.finalQc === 1 && r.body.tiles.poStages.embellishments === 1 && r.body.tiles.poStages.embellishmentQc === 0, J(r.body.tiles.poStages));
  ok('courier tile', r.body.tiles.courier.dispatched === 100 && r.body.tiles.courier.returnRatePct === 7 && r.body.tiles.courier.date === yday, J(r.body.tiles.courier));
  ok('QC and orders late say unavailable with a reason', r.body.tiles.qc.unavailable === true && r.body.tiles.qc.why && r.body.tiles.ordersLate.unavailable === true);
  ok('three announcements (all audiences)', r.body.announcements.length === 3);
  ok('no pay, id, bank or internal-note field anywhere', noPay(r.raw));

  section('Operations Manager (Mustafa)');
  r = await call(tok['E-OM']);
  ok('ops scope with loans and the payroll block', r.code === 200 && r.body.scope.kind === 'ops' && !!r.body.loans && !!r.body.payroll, r.raw.slice(0, 160));
  ok('ops sees the floor including himself', names(r).includes('Ops Manager') && names(r).length === 6, names(r).join());

  section('department head and team lead (own department)');
  r = await call(tok['E-HEAD']);
  ok('head: Quality Check only', r.body.scope.template === 'head' && names(r).join() === 'Quality Head,Quality Staff', names(r).join());
  ok('head: no payroll, loans, hiring, holds, tiles, other names', !['payroll', 'loans', 'hiring', 'tiles'].some((k) => k in r.body) && !/Cutting Lead|Fulfilment Late|Ops Manager/.test(r.raw));
  ok('head: request counts only for the department', r.body.requests.attendance.count === 1 && r.body.requests.leave.count === 2, J(r.body.requests));
  ok('head: Everyone and own-department notices only', r.body.announcements.map((a) => a.title).sort().join() === 'Everyone notice,Quality notice', J(r.body.announcements.map((a) => a.title)));
  ok('head: nobody late in the department', r.body.attendance.late === 0);
  ok('head: no pay fields', noPay(r.raw));
  r = await call(tok['E-LEAD']);
  ok('lead: Cutting only, the department-wide shift request is counted', r.body.scope.template === 'lead' && names(r).join() === 'Cutting Helper,Cutting Lead' && r.body.requests.shift.count === 1, names(r).join() + J(r.body.requests));

  section('staff and helper: nothing about colleagues');
  for (const [who, eid] of [['staff', 'E-QC2'], ['helper', 'E-HELP'], ['late fulfilment staff', 'E-FUL']]) {
    r = await call(tok[eid]);
    const body = r.raw;
    const others = /Quality Head|Cutting Lead|Ops Manager|Left Company|E-HEAD|E-LEAD|E-OM/.test(body) || (eid !== 'E-HELP' && /Cutting Helper|E-HELP/.test(body)) || (eid === 'E-HELP' && /Quality Staff|E-QC2/.test(body));
    ok(who + ': 200, self scope, no colleague name or id', r.code === 200 && r.body.scope.kind === 'self' && !others, body.slice(0, 160));
    ok(who + ': no team list, loans, payroll, hiring, tiles, late', !('people' in r.body.attendance) && !['loans', 'payroll', 'hiring', 'tiles'].some((k) => k in r.body) && !/"late"/.test(body));
    ok(who + ': no pay fields', noPay(body));
  }
  r = await call(tok['E-QC2']);
  ok('staff: own punch only (reads the one RTDB path of their k40 id)', r.body.attendance.mine.state === 'in' && r.body.attendance.mine.firstIn === '09:10', J(r.body.attendance));
  ok('staff: own waiting requests only', r.body.requests.attendance.count === 1 && r.body.requests.leave.count === 1 && r.body.requests.shift.count === 1, J(r.body.requests));

  section('tampered scope parameters and previewRole');
  const base = J((await call(tok['E-QC2'])).body.scope);
  for (const q of [{ scope: 'all' }, { empId: 'E-OWN' }, { department: 'Cutting' }, { role: 'owner' }, { template: 'owner' }, { kind: 'all' }, { tier: 'cofounder' }, { uid: 'U-OWN' }, { previewRole: 'owner' }]) {
    r = await call(tok['E-QC2'], q);
    ok('staff + ' + J(q) + ' changes nothing', J(r.body.scope) === base && !('people' in r.body.attendance));
  }
  mod.cache.clear();
  r = await mod.handler({ httpMethod: 'POST', headers: { authorization: 'Bearer ' + tok['E-QC2'] }, queryStringParameters: {}, body: J({ scope: 'all', empId: 'E-OWN', previewRole: 'owner', previewDepartment: 'Cutting' }) });
  ok('a POST body that tries the same is ignored', JSON.parse(r.body).scope.kind === 'self');
  r = await call(tok['E-HEAD'], { department: 'Cutting', empId: 'E-LEAD', scope: 'ops' });
  ok('head cannot move to another department', names(r).join() === 'Quality Head,Quality Staff');
  for (const [who, eid] of [['head', 'E-HEAD'], ['Operations Manager', 'E-OM'], ['lead', 'E-LEAD']]) {
    r = await call(tok[eid], { previewRole: 'owner' });
    ok(who + ' + previewRole=owner is not honoured', r.code === 200 && r.body.scope.template !== 'owner');
  }
  r = await call(tok['E-OWN'], { previewRole: 'staff' });
  ok('an owner previewing staff gets the staff shape', r.code === 200 && r.body.scope.template === 'staff' && !('people' in r.body.attendance) && !('loans' in r.body) && !('payroll' in r.body));
  r = await call(tok['E-OWN'], { previewRole: 'head', previewDepartment: 'Quality Check' });
  ok('an owner previewing a head sees that department only', r.body.scope.template === 'head' && names(r).join() === 'Quality Head,Quality Staff' && !('loans' in r.body));
  r = await call(tok['E-OWN'], { previewRole: 'ops' });
  ok('an owner previewing ops sees what the Operations Manager sees', r.body.scope.kind === 'ops' && !!r.body.loans);
  r = await call(tok['E-OWN'], { previewRole: 'god' });
  ok('an unknown previewRole is ignored', r.body.scope.kind === 'all');

  section('cache: deactivated inside the 2 minute window');
  mod.cache.clear();
  let c = await callKeep(tok['E-HEAD']);
  ok('first call 200', c.code === 200);
  c = await callKeep(tok['E-HEAD']);
  ok('second call 200 (served from memory)', c.code === 200 && mod.cache.size === 1);
  await fs.collection('employees').doc('E-HEAD').update({ status: 'inactive' });
  c = await callKeep(tok['E-HEAD']);
  ok('after the record is deactivated: 403 with no cached data', c.code === 403 && !/Quality|attendance/.test(c.raw), c.raw);
  await fs.collection('employees').doc('E-HEAD').update({ status: 'active' });
  mod.cache.clear();
  await callKeep(tok['E-HEAD']);
  await fs.collection('employees').doc('E-HEAD').update({ designation: 'QC Ops' });
  c = await callKeep(tok['E-HEAD']);
  ok('a changed designation rebuilds the answer for the new role', c.code === 200 && c.body.scope.kind === 'self' && !('people' in c.body.attendance), c.raw.slice(0, 120));
  mod.cache.clear();
  await callKeep(tok['E-QC2']);
  await admin.auth().updateUser('U-QC2', { disabled: true });
  c = await callKeep(tok['E-QC2']);
  ok('a disabled Auth account is 401 even with a cached answer (revocation check)', c.code === 401 && !/attendance/.test(c.raw), c.code + ' ' + c.raw.slice(0, 100));
  await admin.auth().updateUser('U-QC2', { disabled: false });

  section('ext: request list, 14-day trends and stock alerts (the real function over the emulators)');
  await fs.collection('employees').doc('E-HEAD').update({ designation: 'QC Manager' });   // put back after the cache section
  const minAgo = (m) => Date.now() - m * 60000;
  const dayAdd = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const more = [
    ['E-STORE', 'U-STORE', 'store.head@groovy.op', E('Store Head', 'Store', 'Store Manager', 'store.head', { k40UserId: 'K7' }), { empId: 'E-STORE' }],
    ['E-SUP', 'U-SUP', 'support.head@groovy.op', E('Support Head', 'Customer Support', 'Support Lead', 'support.head', { k40UserId: 'K8' }), { empId: 'E-SUP' }]
  ];
  for (const [eid, uid, email, rec, claims] of more) {
    await admin.auth().createUser({ uid, email, password: pw });
    await admin.auth().setCustomUserClaims(uid, claims);
    await fs.collection('employees').doc(eid).set(rec);
    tok[eid] = await signIn(email, pw);
  }
  await fs.collection('employees').doc('E-SUP').update({ designation: 'Department Manager' });   // the title table has no Support title: a department head
  const P2 = (d, time) => ({ a: { time, type: 'in', timestamp: d + ' ' + time + ':00' } });
  for (let i = 1; i <= 20; i++) {
    const d = dayAdd(day, -i);
    await rt.ref('attendance/' + d).set({ K1: P2(d, '09:00'), K2: P2(d, '09:10'), K3: P2(d, i % 3 === 0 ? '10:05' : '08:55') });
  }
  await Promise.all([
    fs.collection('attendance_requests').doc('a1').update({ createdAt: minAgo(90), day: '2026-12-20', fix: 'OUT', time: '18:05', employeeName: 'Quality Staff', reason: 'PRIVATE-REASON', note: 'PRIVATE-NOTE' }),
    fs.collection('attendance_requests').doc('a2').update({ createdAt: minAgo(30), day: '2026-12-21', fix: 'Whole day', time: '09:00', employeeName: 'Cutting Lead' }),
    fs.collection('leave_requests').doc('l1').update({ createdAt: minAgo(200), employeeName: 'Quality Head', type: 'annual', from: '2026-12-29', to: '2026-12-30', days: 2, halfDay: false, reason: 'PRIVATE-REASON' }),
    fs.collection('leave_requests').doc('l2').update({ createdAt: minAgo(10), employeeName: 'Quality Staff', type: 'sick', from: '2026-12-28', to: '2026-12-28', days: 1, halfDay: false, reason: 'PRIVATE-REASON' }),
    fs.collection('shift_requests').doc('s1').update({ createdAt: minAgo(5), employeeName: 'Quality Staff', department: 'Quality Check', shift: 'office', fromDate: '2026-12-29', toDate: '2026-12-29', reason: 'PRIVATE-REASON' }),
    fs.collection('advance_requests').doc('v1').update({ employeeName: 'Quality Staff', amount: 15000, monthDeductionPlan: 2, requestedAt: minAgo(60 * 30), reason: 'PRIVATE-REASON' }),
    fs.collection('loan_requests').doc('n1').update({ employeeName: 'Cutting Lead', principal: 90000, totalMonths: 6, requestedAt: minAgo(60 * 50), reason: 'PRIVATE-REASON' }),
    fs.collection('store_items').doc('NL1').set({ code: 'NL1', name: 'Neck label black', unit: 'pcs', sizeSpecific: false, balance: 0, lowStockThreshold: 100 }),
    fs.collection('store_items').doc('NL2').set({ code: 'NL2', name: 'Neck label cream', unit: 'pcs', sizeSpecific: true, sizes: { S: 20, M: 30 }, lowStockThreshold: 100 }),
    fs.collection('store_items').doc('NL3').set({ code: 'NL3', name: 'Neck label red', unit: 'pcs', sizeSpecific: false, balance: 900, lowStockThreshold: 100 }),
    fs.collection('fabric_inventory').doc('rib1').set({ fabType: 'Rib', color: 'Black', unit: 'kg', totalWeight: 5 }),
    fs.collection('fabric_inventory').doc('rib2').set({ fabType: 'Rib', color: 'White', unit: 'kg', totalWeight: 400 }),
    fs.collection('fabric_drawstrings').doc('ds1').set({ color: 'Black', balance: 0, threshold: 50 }),
    fs.collection('fabric_drawstrings').doc('ds2').set({ color: 'Sand', balance: 30, threshold: 50 })
  ]);
  const items = (rr) => ((rr.body.ext || {}).requestItems || []);
  r = await call(tok['E-OWN']);
  const ew = r.body.ext || {};
  ok('owner: attendance trend has 14 working days, in against expected, from the real RTDB reads', Array.isArray(ew.attendance14) && ew.attendance14.length === 14 && ew.attendance14.slice(0, 13).every((x) => x.in === 3 && x.exp === 8), J(ew.attendance14 || ew.unavailable));
  ok('owner: late trend counts the 10:05 arrivals with the department split', Array.isArray(ew.late14) && ew.late14.length === 14 && ew.late14.some((x) => x.total === 1 && x.split.Cutting === 1) && ew.late14.slice(0, 13).every((x) => x.total <= 1), J(ew.late14 || ew.unavailable));
  ok('owner: the request list holds every kind, advances and loans included, newest first', ['attendance', 'leave', 'shift', 'advance', 'loan'].every((t) => items(r).some((x) => x.type === t)) && items(r)[0].type === 'shift', items(r).map((x) => x.type).join());
  ok('owner: no employee id, reason or note in the list; the loan id is a hash', !/E-[A-Z]{2,6}\b|PRIVATE-/.test(J(ew.requestItems)) && items(r).filter((x) => x.type === 'loan').every((x) => /^loan:h[0-9a-f]{12}$/.test(x.id)));
  ok('owner: each item has the approver line', items(r).every((x) => /^Approver: /.test(x.approver)), J(items(r)[0]));
  ok('owner: QC pass rate says it is not available', !!(ew.unavailable || {}).qcRate && !('qcRate' in ew));
  const dump = (name, rr) => { if (process.env.DASH_DUMP_DIR) require('fs').writeFileSync(path.join(process.env.DASH_DUMP_DIR, name + '.json'), J(rr.body, null, 1)); };
  dump('owner', r);
  r = await call(tok['E-OM']); dump('ops', r);
  ok('ops: the same wide trend and lists', r.body.scope.kind === 'ops' && Array.isArray(r.body.ext.attendance14) && items(r).some((x) => x.type === 'loan'));
  r = await call(tok['E-HEAD']); dump('qc', r);
  ok('QC head: only requests of the department, no advances or loans, no trend, no stock', items(r).length === 4 && items(r).every((x) => x.dept === 'Quality Check' && ['leave', 'attendance', 'shift'].includes(x.type)) && !('attendance14' in r.body.ext) && !('stock' in r.body.ext) && !/Cutting Lead|Fulfilment/.test(J(r.body.ext)), J(items(r)));
  ok('QC head: the QC pass rate and defects say not available', !!r.body.ext.unavailable.qcRate && !!r.body.ext.unavailable.defects);
  r = await call(tok['E-LEAD']);
  ok('Cutting lead: own department only, the whole-department shift request shown as such', items(r).every((x) => x.dept === 'Cutting') && items(r).some((x) => x.who === 'Everyone in Cutting') && !/Quality/.test(J(r.body.ext)), J(items(r)));
  r = await call(tok['E-SUP']); dump('support', r);
  ok('Support head: no requests of other departments, no stock', items(r).length === 0 && !('stock' in r.body.ext) && !!r.body.ext.unavailable.lateByDue, J(r.body.ext));
  r = await call(tok['E-STORE']); dump('store', r);
  const st = r.body.ext.stock;
  ok('Store head: low and out stock, worst first (store items, the rib and the drawstrings)', Array.isArray(st) && st.length === 5 && st[0].tone === 'bad' && st.some((x) => x.n === 'Rib Black') && !st.some((x) => /White|red/.test(x.n)), J(st));
  r = await call(tok['E-QC2']); dump('staff', r);
  ok('staff: only their own requests (attendance, leave, shift), nothing of a colleague', items(r).length === 3 && items(r).every((x) => x.who === 'Quality Staff') && !/Quality Head|Cutting|PKR|PRIVATE-/.test(J(r.body.ext)), J(items(r)));
  ok('staff: no trend, no stock, no advance or loan', !['attendance14', 'late14', 'stock'].some((k) => k in r.body.ext) && !items(r).some((x) => x.type === 'advance' || x.type === 'loan'));
  r = await call(tok['E-HELP']);
  ok('helper: own requests only (none of the QC staff\'s)', items(r).every((x) => x.who === 'Cutting Helper') && !/Quality/.test(J(r.body.ext)), J(items(r)));
  r = await call(tok['E-OWN'], { previewRole: 'staff' });
  ok('owner previewing staff gets the staff ext shape: no trend, no loans', r.body.scope.template === 'staff' && !('attendance14' in (r.body.ext || {})) && !items(r).some((x) => x.type === 'loan'));

  section('failures');
  mod.cache.clear();
  await rt.ref('attendance/' + day).remove();
  r = await call(tok['E-OWN']);
  ok('an empty attendance day is a zero floor, not an error', r.code === 200 && r.body.attendance.in === 0 && r.body.attendance.notIn === 8, J(r.body.attendance));

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('script error:', e && e.stack || e); process.exit(3); });
