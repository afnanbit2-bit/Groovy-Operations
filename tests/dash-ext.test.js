/* Role dashboard ext cards (Dec 2026): netlify/lib/dash-ext.js against the app's ORIGINAL browser functions.
   Each is run twice on the same made-up fixtures: once through the real classic scripts in a node vm sandbox (js/hrm.js _computeAttendanceRange over the
   fake Firestore and RTDB of tests/hrm-corr-scenario.js; js/fabric.js fabTrimAlertsCard, _fabAlertLevel, _dsAlertLevel; js/store.js getStatus, getBalance)
   and once through the function the dashboard uses; the numbers must be equal. All names, ids and numbers are made up. Nothing touches Firebase. */
'use strict';
const { loadApp, suite } = require('./harness');
const SC = require('./hrm-corr-scenario');
const X = require('../netlify/lib/dash-ext.js');

const J = JSON.stringify;
const clone = (x) => JSON.parse(J(x));
const QUIET = { log() {}, warn() {}, error() {}, info() {} };
const OWNER = { uid: 'u1', name: 'Owner One', u: 'afnan', role: 'owner', email: 'afnan@groovy.op' };

// 1 to 10 Dec 2026: the 1st is a Tuesday, the 3rd a public holiday (templates on), the 6th a Sunday, the 10th "today".
const DAYS = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'];
const EMP = (id, k40, over) => SC.EMP(id, 'Employee ' + id.toUpperCase(), Object.assign({ k40UserId: k40 }, over || {}));
const staff = () => [
  EMP('e1', '101', { department: 'Cutting' }), EMP('e2', '102', { department: 'Office', paygrade: 'P2' }), EMP('e3', '103', { department: 'Cutting', joinDate: '2026-12-04' }),
  EMP('e4', ''), EMP('e5', '105', { department: 'Cutting' }), EMP('e6', '106', { department: 'Quality Check' }), EMP('e7', '107', { department: 'Quality Check' }),
  EMP('e8', '108', { department: 'Office' }), EMP('e9', '109', { department: 'Cutting', joinDate: '2026-12-09' }),
  EMP('e10', '110', { joinDate: '2026-12-08' }), EMP('e11', '111', { joinDate: '2026-12-08' }), EMP('e12', '112', { joinDate: '2026-12-08' }),   // five people share one join date:
  EMP('e13', '113', { joinDate: '2026-12-08' }), EMP('e14', '114', { joinDate: '2026-12-08' }),                                                       // the placeholder, ignored as the app does
  EMP('e15', '115', { shiftStart: '08:00', joinDate: 'not-a-date' })
];
const IO = (a, b) => [[a, 'in'], [b, 'out']];
const SPEC = {
  '2026-12-01': { 101: IO('09:00', '19:00'), 102: IO('09:00', '17:00'), 103: IO('09:00', '19:00'), 105: IO('09:00', '17:00'), 106: IO('09:50', '17:00'), 115: IO('08:45', '17:00') },
  '2026-12-02': { 101: IO('09:50', '19:00'), 102: IO('09:05', '17:00'), 105: IO('09:00', '17:00'), 108: IO('11:00', '17:00') },
  '2026-12-03': { 101: IO('10:00', '15:00') },                                                   // the holiday
  '2026-12-04': { 101: [['09:00', 'in']], 102: IO('09:00', '17:00'), 103: IO('09:00', '19:00'), 106: IO('09:00', '17:00'), 110: IO('09:00', '17:00') },
  '2026-12-05': { 101: IO('09:00', '18:00'), 102: IO('09:00', '16:00'), 107: IO('10:40', '17:00'), 111: IO('09:00', '17:00') },
  '2026-12-06': { 101: IO('10:00', '14:00') },                                                   // a Sunday
  '2026-12-07': { 101: IO('09:00', '20:30'), 102: IO('10:45', '17:00'), 103: IO('09:00', '19:00'), 106: IO('09:00', '17:00'), 108: IO('09:00', '17:00'), 112: IO('09:00', '17:00') },
  '2026-12-08': { 101: IO('09:00', '17:00'), 105: IO('09:45', '17:00'), 107: IO('09:00', '17:00'), 108: IO('09:00', '17:00'), 113: IO('09:00', '17:00'), 115: IO('08:20', '17:00') },
  '2026-12-09': { 101: IO('09:00', '19:00'), 103: IO('09:40', '19:00'), 109: IO('09:00', '17:00'), 114: IO('09:00', '17:00') },
  '2026-12-10': { 101: [['09:00', 'in']], 102: [['09:55', 'in']], 115: [['08:10', 'in']] }          // today
};
const corr = (over) => Object.assign({ employeeName: 'x', status: 'active', reason: 'The machine was down', by: 'afnan', byName: 'Afnan', at: 1, edits: [], ops: [], dayStatus: 'none' }, over);
const CORRS = [
  corr({ employeeId: 'e6', date: '2026-12-07', type: 'day_unpaid', dayStatus: 'unpaid' }),                                  // punched, but the day is unpaid: absent, not present
  corr({ employeeId: 'e7', date: '2026-12-07', type: 'day_present', dayStatus: 'present' }),                                // no punch at all, but present by hand
  corr({ employeeId: 'e1', date: '2026-12-02', type: 'fix_time', ops: [{ action: 'replace', from: '09:50', time: '09:20', punchType: 'in' }] }),   // a wrong time fixed: not late any more
  corr({ employeeId: 'e2', date: '2026-12-07', type: 'day_present', dayStatus: 'present', status: 'void' })                   // voided: nothing
];
const lv = (id, emp, over) => Object.assign({ _id: id, employeeId: emp, employeeName: 'x', employeeUsername: emp, type: 'annual', from: '2026-12-07', to: '2026-12-07', halfDay: false, days: 1, dates: ['2026-12-07'], reason: 'A test reason here', status: 'approved', requestedBy: 'mustafa', requestedByName: 'M', onBehalf: true, createdAt: 1, decidedBy: 'mustafa', decidedByName: 'M', decidedAt: 2, note: '', rev: 1, edits: [] }, over);
const LEAVES = [
  lv('L1', 'e8', { from: '2026-12-04', to: '2026-12-05', days: 2, dates: ['2026-12-04', '2026-12-05'] }),   // e8 on leave, no punch: not absent
  lv('L2', 'e5', { from: '2026-12-04', to: '2026-12-04', dates: ['2026-12-04'], halfDay: true }),                   // half a day: half an absence
  lv('L3', 'e2', { from: '2026-12-02', to: '2026-12-02', dates: ['2026-12-02'] }),                                  // on leave but punched at 09:05: present, never judged late
  lv('L4', 'e1', { from: '2026-12-08', to: '2026-12-08', dates: ['2026-12-08'], status: 'pending' })                // pending: counts for nothing
];
const POL_OFF = Object.assign({}, SC.POLICY, { leaveActive: true, leaveDaysAnnual: 14, leaveAutoDeduct: false });
const POL_ON = Object.assign({}, SC.ON, { leaveActive: true, leaveDaysAnnual: 14, leaveAutoDeduct: false });
const POL_LEAVE_OFF = Object.assign({}, SC.ON);   // leave not switched on: a leave row covers nothing

// The ORIGINAL, one day at a time: what _computeAttendanceRange makes of a one-day range, summed over everybody.
async function original(sc, day) {
  const a = SC.mkApp({ leave: true, corr: true, employees: clone(sc.emps), policies: clone(sc.policies), days: SC.buildDays(clone(sc.spec)), corrections: clone(sc.corrs), leaveRequests: clone(sc.leaves), now: Date.UTC(2026, 11, 10, 8, 0, 0) });
  if (sc.deptDoc) a.app.run('hshiftSetDeptDoc(' + J(sc.deptDoc) + ')');
  const r = await a.F._computeAttendanceRange(day, day, { today: '2026-12-10' });
  const by = r.byEmp;
  const ids = Object.keys(by);
  return { present: ids.reduce((n, k) => n + by[k].present, 0), late: ids.reduce((n, k) => n + by[k].late, 0), absent: ids.reduce((n, k) => n + by[k].absent, 0), lateIds: ids.filter((k) => by[k].late > 0).sort() };
}
// The PORT on the same fixtures.
function ported(sc, day) {
  const ctx = X.prepare({ policies: clone(sc.policies), deptDoc: sc.deptDoc || null, shiftRequests: [], corrections: clone(sc.corrs), leaveRows: clone(sc.leaves) });
  const emps = sc.emps.map((e) => ({ id: e._id, department: e.department, k40UserId: e.k40UserId, shiftStart: e.shiftStart, shiftEnd: e.shiftEnd, joinDate: e.joinDate }));
  const t = X.dayTally(ctx, day, clone(SC.buildDays(clone(sc.spec))[day] || null), emps, X.joinFromMap(emps, emps));
  return { present: t.present, late: t.late, absent: t.absent, lateIds: t.lateIds.slice().sort(), working: t.working };
}

module.exports = async function () {
  const s = suite('dash-ext');

  s.section('attendance and late per day: the app\'s own range rule (js/hrm.js _computeAttendanceRange) and the dashboard agree');
  const base = { emps: staff(), spec: SPEC, corrs: CORRS, leaves: LEAVES, policies: POL_ON, deptDoc: null };
  const scenarios = [
    ['shift templates on, holiday, corrections, leave, join dates', base],
    ['shift templates off (plain 09:00 + 30 min)', Object.assign({}, base, { policies: POL_OFF })],
    ['leave switched off: a leave row covers nothing', Object.assign({}, base, { policies: POL_LEAVE_OFF })],
    ['no corrections and no leave', Object.assign({}, base, { corrs: [], leaves: [] })],
    ['the Departments page sets a custom Office shift', Object.assign({}, base, { deptDoc: { names: ['Office'], shifts: { Office: 'custom' }, custom: { Office: { start: '11:00', end: '19:00' } } } })]
  ];
  for (const [name, sc] of scenarios) {
    let bad = 0;
    const summary = [];
    for (const day of DAYS) {
      const o = await original(sc, day), p = ported(sc, day);
      const same = o.present === p.present && o.late === p.late && o.absent === p.absent && J(o.lateIds) === J(p.lateIds);
      if (!same) { bad++; s.ok(name + ': ' + day, false, 'original ' + J(o) + ' ported ' + J(p)); }
      summary.push(p.present + '/' + p.late + '/' + p.absent);
    }
    s.ok(name + ': all ' + DAYS.length + ' days equal (present/late/absent ' + summary.join(' ') + ')', bad === 0);
  }
  const one = await original(base, '2026-12-07');
  s.ok('the fixtures exercise the rules: unpaid and present-by-hand days, a late arrival, an absence', one.late >= 1 && one.absent >= 1 && one.present >= 4, J(one));

  s.section('trend(): the charts are the per-day numbers on working days, nothing else');
  {
    const emps = base.emps.map((e) => ({ id: e._id, department: e.department, k40UserId: e.k40UserId, shiftStart: e.shiftStart, joinDate: e.joinDate }));
    const raw = SC.buildDays(clone(SPEC));
    const rawByDay = {}; DAYS.forEach((d) => { rawByDay[d] = raw[d] || null; });
    const t = X.trend({ today: '2026-12-10', days: DAYS, rawByDay, employees: emps, allEmployees: emps, policies: POL_ON, shiftRequests: [], corrections: CORRS, leaveRows: LEAVES });
    const labels = t.attendance14.map((p) => p.d);
    s.ok('the Sunday (6 Dec) and the public holiday (3 Dec) are not drawn', !labels.includes('6 Dec') && !labels.includes('3 Dec') && labels.length === 8, labels.join());
    const o7 = await original(base, '2026-12-07'), p7 = t.attendance14.find((p) => p.d === '7 Dec');
    s.ok('7 Dec: in = the original\'s present, expected = present + absent', p7.in === o7.present && p7.exp === o7.present + o7.absent, J(p7) + J(o7));
    s.ok('late14 total = the original\'s late count, and the split adds up to it', t.late14.every((p) => Object.keys(p.split).reduce((n, k) => n + p.split[k], 0) === p.total) && t.late14.find((p) => p.d === '7 Dec').total === o7.late);
    const rb = Object.assign({}, rawByDay); delete rb['2026-12-08'];
    const t2 = X.trend({ today: '2026-12-10', days: DAYS, rawByDay: rb, employees: emps, allEmployees: emps, policies: POL_ON, shiftRequests: [], corrections: CORRS, leaveRows: LEAVES });
    s.ok('a day whose read failed is left out, not drawn as zero', !t2.attendance14.some((p) => p.d === '8 Dec') && t2.attendance14.length === 7);
    const rq = Object.assign({}, rawByDay, { '2026-12-09': null });
    const t3 = X.trend({ today: '2026-12-10', days: DAYS, rawByDay: rq, employees: emps, allEmployees: emps, policies: POL_ON, shiftRequests: [], corrections: [], leaveRows: [] });
    s.ok('a past working day nobody punched on is left out (the app calls that "no punches", not zero people in)', !t3.attendance14.some((p) => p.d === '9 Dec'));
    const only = X.trend({ today: '2026-12-10', days: DAYS, rawByDay, employees: emps.filter((e) => e.department === 'Cutting'), allEmployees: emps, policies: POL_ON, shiftRequests: [], corrections: CORRS, leaveRows: LEAVES });
    const all = new Set(emps.filter((e) => e.department === 'Cutting').map((e) => e.id));
    s.ok('a scoped caller gets numbers for the people in scope only (Cutting is fewer than everyone)', only.attendance14.length === t.attendance14.length && only.attendance14.every((p, i) => p.in <= t.attendance14[i].in && p.exp < t.attendance14[i].exp) && all.size > 0 && only.late14.every((p) => Object.keys(p.split).every((k) => k === 'Cutting')), J(only.attendance14) + J(t.attendance14));
    s.ok('workingDays: skips Sundays and holidays, newest 14', X.workingDays(X.prepare({ policies: POL_ON }), '2026-12-10', 14).length === 14 && !X.workingDays(X.prepare({ policies: POL_ON }), '2026-12-10', 14).includes('2026-12-06') && !X.workingDays(X.prepare({ policies: POL_ON }), '2026-12-10', 14).includes('2026-12-03'));
  }

  s.section('stock alerts: the app\'s own low and out rules (js/fabric.js fabTrimAlertsCard, js/store.js getStatus) and the dashboard agree');
  {
    const fabrics = [
      { _id: 'r1', fabType: 'Rib', color: 'Black', unit: 'kg', totalWeight: 0 }, { _id: 'r2', fabType: 'Rib 1x1', color: 'White', unit: 'kg', totalWeight: 8 },
      { _id: 'r3', fabType: 'Rib', color: 'Red', unit: 'kg', totalWeight: 20 }, { _id: 'r4', fabType: 'Rib', color: 'Sand', unit: 'kg', totalWeight: 45 },
      { _id: 'r5', fabType: 'Rib', color: 'Navy', unit: 'kg', totalWeight: 300 }, { _id: 'r6', fabType: 'Rib', color: 'Olive', unit: 'kg', totalWeight: 70, thresholds: { t1: 80, t2: 40, t3: 5 } },
      { _id: 'j1', fabType: 'Jersey', color: 'Black', unit: 'kg', totalWeight: 1 }   // not a rib: the card does not list it
    ];
    const drawstrings = [{ _id: 'd1', color: 'Black', balance: 0, threshold: 50 }, { _id: 'd2', color: 'Sand', balance: 30, threshold: 50 }, { _id: 'd3', color: 'Navy', balance: 90, threshold: 50 }, { _id: 'd4', color: 'Plum', balance: 10, threshold: 0 }];
    const items = [
      { code: 'A', name: 'Neck label A', unit: 'pcs', sizeSpecific: false, balance: 0, lowStockThreshold: 100 }, { code: 'B', name: 'Neck label B', unit: 'pcs', sizeSpecific: true, sizes: { S: 20, M: 30 }, lowStockThreshold: 100 },
      { code: 'C', name: 'Neck label C', unit: 'pcs', sizeSpecific: false, balance: 900, lowStockThreshold: 100 }, { code: 'D', name: 'Mailer D', unit: 'pcs', sizeSpecific: false, balance: 400 },
      { code: 'E', name: 'Mailer E', unit: 'pcs', sizeSpecific: false, balance: 40, lowStockThreshold: 0 }, { code: 'F', name: 'Mailer F', unit: 'pcs', sizeSpecific: true, sizes: { S: 'x', M: null }, lowStockThreshold: 10 }
    ];
    const app = loadApp({ files: ['js/gvd-core.js', 'js/fabric.js', 'js/store.js'], session: OWNER, currentPage: 'dashboard', globals: { console: QUIET, _gpEsc: (v) => String(v == null ? '' : v) } });
    app.run('allFabricInventory=' + J(fabrics) + ';allDrawstrings=' + J(drawstrings) + ';_dsLoaded=true;');
    const html = app.run('fabTrimAlertsCard()');
    const chips = [...String(html).matchAll(/<strong>([^<]+)<\/strong>/g)].map((m) => m[1]).sort();
    const count = Number((/\((\d+)\)<\/div>/.exec(html) || [])[1]);
    const mine = X.stockAlerts({ fabrics: clone(fabrics), drawstrings: clone(drawstrings), items: [] });
    const names = mine.map((m) => m.n.replace(/^Drawstring /, '')).sort();
    s.ok('the rib and drawstring lists are the card\'s (' + names.join(', ') + ')', J(names) === J(chips) && mine.length === count, J(chips) + ' vs ' + J(names) + ' n=' + count);
    s.ok('the card lists seven lines in all (five ribs, Black out, 1x1 White, Red, Sand and Olive with its own thresholds, and two drawstrings; Navy rib, the Navy and Plum drawstrings and the Jersey are not listed)', count === 7 && mine.length === 7, String(count));
    const orig = app.run('JSON.stringify(' + J(items) + '.map(i=>[gvdStockStatus(i),gvdBalance(i)]))');
    const port = items.map((i) => [X.storeStatus(i), X.storeBalance(i)]);
    s.ok('store items: status (red, amber, green) and balance are gvdStockStatus / gvdBalance (what js/store.js shows) for every row', orig === J(port), orig + ' vs ' + J(port));
    const levels = app.run('JSON.stringify(' + J(fabrics) + '.map(s=>_fabAlertLevel(s).label))');
    s.ok('fabric level words are _fabAlertLevel\'s', levels === J(fabrics.map((f) => X.fabAlertLevel(f))), levels);
    const dl = app.run('JSON.stringify(' + J(drawstrings) + '.map(d=>_dsAlertLevel(d).label))');
    s.ok('drawstring level words are _dsAlertLevel\'s', dl === J(drawstrings.map((d) => X.dsAlertLevel(d))), dl);
    const all = X.stockAlerts({ fabrics, drawstrings, items });
    s.ok('out and critical are "bad", the rest "wait"; the worst come first', all.every((r) => r.tone === 'bad' || r.tone === 'wait') && all.findIndex((r) => r.tone === 'wait') > all.map((r) => r.tone).lastIndexOf('bad'), J(all.map((r) => r.n + ':' + r.tone)));
    s.ok('a long list is cut to the cap, worst first', X.stockAlerts({ fabrics: [], drawstrings: [], items: Array.from({ length: 60 }, (_, k) => ({ code: 'x' + k, name: 'I' + k, balance: k, lowStockThreshold: 1000 })) }).length === X.STOCK_CAP);
  }

  s.section('request items: what leaves, and what never does');
  {
    const now = Date.parse('2026-12-27T10:00:00Z');
    const A = 'Approver: Afnan or Ammar';
    const leave = X.requestItem('leave', 'leave:x1', { type: 'sick', from: '2026-12-29', to: '2026-12-30', days: 2, halfDay: false, createdAt: now - 3 * 3600000, reason: 'SECRET', employeeId: 'E-1' }, 'Fake One', 'Cutting', A, now, false);
    s.ok('leave: type, days and dates; no reason', leave.text === 'Sick leave, 2 days, 29 Dec to 30 Dec' && leave.when === '3h ago' && !/SECRET|E-1/.test(J(leave)), J(leave));
    s.ok('a half day says so', /half day/.test(X.requestItem('leave', 'l', { type: 'casual', from: '2026-12-29', to: '2026-12-29', days: 0.5, halfDay: true }, 'a', 'b', A, now, false).text));
    s.ok('attendance: the fix and the day, no note', X.requestItem('attendance', 'a', { day: '2026-12-24', fix: 'OUT', time: '18:05', note: 'SECRET' }, 'a', 'b', A, now, false).text === 'OUT 18:05 on 24 Dec');
    s.ok('shift: the template and the days', X.requestItem('shift', 's', { shift: 'quality_check', fromDate: '2026-12-29', toDate: '2026-12-29' }, 'a', 'b', A, now, false).text === 'Quality Check shift, 29 Dec');
    s.ok('advance and loan are not built without the loans permission', X.requestItem('advance', 'v', { amount: 5000 }, 'a', 'b', A, now, false) === null && X.requestItem('loan', 'n', { principal: 9000 }, 'a', 'b', A, now, false) === null);
    const adv = X.requestItem('advance', 'v', { amount: 15000, monthDeductionPlan: 2, requestedAt: now - 86400000 * 2 }, 'a', 'b', A, now, true);
    s.ok('advance (permitted): amount and months; age from requestedAt', adv.text === 'Advance of PKR 15,000, repay over 2 months' && adv.when === '2 days ago', J(adv));
    const LNA = { employeeId: 'E-1', status: 'pending', principal: 90000, calcMonths: 6, calcInstallment: 15000, totalAmount: 90000, gradeAtApproval: 'G1', requestedAt: now - 3600000, editedAt: 123 };
    const lv = X.requestItem('loan', 'loan:hx', LNA, 'a', 'b', A, now, true, 'ln_1');
    s.ok('loan with a raw document id: approve = {loanId, amount, version}', J(lv.approve) === J({ loanId: 'ln_1', amount: 90000, version: 'pending|90000|6|15000|90000|123|' + LNA.requestedAt }), J(lv));
    s.ok('the version is exactly the command\'s loanVersion()', lv.approve.version === require('../netlify/lib/cmd-loan-approve.js').loanVersion(LNA));
    s.ok('no raw id passed: no approve (a loan_requests row)', !('approve' in X.requestItem('loan', 'loan:hx', LNA, 'a', 'b', A, now, true)) && !('approve' in X.requestItem('loan', 'loan:hx', LNA, 'a', 'b', A, now, true, '')));
    s.ok('no approve for what the command would refuse: not pending, legacy, fractional or text amount, bad id', [
      Object.assign({}, LNA, { status: 'active' }), { employeeId: 'E', status: 'pending', principal: 5000 }, Object.assign({}, LNA, { principal: 90000.5 }), Object.assign({}, LNA, { principal: '90000' }), Object.assign({}, LNA, { principal: 0 }), Object.assign({}, LNA, { calcMonths: '6' })
    ].every((r) => !('approve' in X.requestItem('loan', 'l', r, 'a', 'b', A, now, true, 'ln_1'))) && ['', 'a b', 'x/y', 'a'.repeat(65), null].every((id) => X.loanApprove(id, LNA) === null));
    s.ok('approve is never added to leave, attendance, shift or advance rows', ['leave', 'attendance', 'shift', 'advance'].every((t) => !('approve' in (X.requestItem(t, 'x', Object.assign({ amount: 5, day: '2026-12-24', from: '2026-12-29' }, LNA), 'a', 'b', A, now, true, 'ln_1') || {}))));
    s.ok('without the loans permission the loan row is not built at all, approve id or not', X.requestItem('loan', 'l', LNA, 'a', 'b', A, now, false, 'ln_1') === null);
    const lr = X.requestItem('loanRequest', 'loanRequest:hx', { employeeId: 'E-1', status: 'pending', principal: 40000, totalMonths: 4, requestedAt: now - 3600000 }, 'a', 'b', A, now, true, 'ln_1');
    s.ok('a worker\'s loan request row: its own type, "Loan request of ..." text, NEVER an approve even when a raw id is passed', lr.type === 'loanRequest' && lr.text === 'Loan request of PKR 40,000, 4 months' && !('approve' in lr) && lv.text.indexOf('Loan request') !== 0 && /^Loan of PKR 90,000/.test(lv.text), J(lr));
    s.ok('a loan request is not built without the loans permission, and its id is hashed', X.requestItem('loanRequest', 'x', { principal: 5 }, 'a', 'b', A, now, false) === null && /^loanRequest:h[0-9a-f]{12}$/.test(X.safeId('loanRequest', 'E-KA', 'E-KA')) && X.TYPE_ORDER.indexOf('loanRequest') > X.TYPE_ORDER.indexOf('loan'));
    // the dedupe: one ask is never in both queues (the link field is NOT known; docs/claude/dashboard-scope.md)
    const rq = (id, r) => ({ id, r: Object.assign({ status: 'pending', employeeId: 'E-' + id, principal: 10000, totalMonths: 3 }, r) });
    const ln = (r) => ({ id: 'L', r: Object.assign({ status: 'pending', employeeId: 'E-other', principal: 1, calcMonths: 1 }, r) });
    const left = (reqs, loans) => X.loanRequestsLeft(reqs, loans).map((x) => x.id).join();
    s.ok('only pending requests stay: approved, rejected, missing and "Pending" statuses are out', left([rq('a', {}), rq('b', { status: 'approved' }), rq('c', { status: 'rejected' }), rq('d', { status: undefined }), rq('e', { status: 'Pending' })], []) === 'a');
    s.ok('a pending loan that names the request (document id, its own id field, or the loan_requests path) hides it, whatever the figures', left([rq('a', {}), rq('b', { id: 'req-b' }), rq('c', {}), rq('d', {})], [ln({ requestId: 'a' }), ln({ loanRequestId: 'req-b' }), ln({ source: 'loan_requests/c' })]) === 'd');
    s.ok('a loan that names the request hides it even when that loan is no longer pending (a decided one in the list)', left([rq('a', {})], [ln({ status: 'active', fromRequest: 'a' })]) === '');
    s.ok('same person, same figure, same months as a pending loan: hidden; any difference (person, figure, months) or a decided loan: stays', left([rq('a', {})], [ln({ employeeId: 'E-a', principal: 10000, calcMonths: 3 })]) === ''
      && left([rq('a', {})], [ln({ employeeId: 'E-z', principal: 10000, calcMonths: 3 })]) === 'a' && left([rq('a', {})], [ln({ employeeId: 'E-a', principal: 10001, calcMonths: 3 })]) === 'a'
      && left([rq('a', {})], [ln({ employeeId: 'E-a', principal: 10000, calcMonths: 4 })]) === 'a' && left([rq('a', {})], [ln({ status: 'active', employeeId: 'E-a', principal: 10000, calcMonths: 3 })]) === 'a');
    s.ok('a request or loan with no figures never matches by figures (no principal: stays)', left([rq('a', { principal: undefined })], [ln({ employeeId: 'E-a', principal: undefined })]) === 'a' && left([], [ln({})]) === '' && left(undefined, undefined) === '');
    s.ok('a loans-collection row says its months from calcMonths', /, 6 months/.test(lv.text) && /PKR 90,000/.test(lv.text));
    s.ok('age words', [[30000, 'Just now'], [5 * 60000, '5 min ago'], [90 * 60000, '1h ago'], [26 * 3600000, 'Yesterday'], [5 * 86400000, '5 days ago'], [0, ''], [-1, '']].every(([ms, w]) => X.ageText(ms === 0 || ms === -1 ? ms : now - ms, now) === w));
    s.ok('an id that holds the employee id is replaced by a hash; a plain one is kept', /^loan:h[0-9a-f]{12}$/.test(X.safeId('loan', 'E-KA', 'E-KA')) && /^leave:h[0-9a-f]{12}$/.test(X.safeId('leave', 'E-KA_2026-12-01', 'E-KA')) && X.safeId('leave', 'Zx81', 'E-KA') === 'leave:Zx81');
    const list = X.requestList([leave, X.requestItem('shift', 's', { shift: 'office', fromDate: '2026-12-29', createdAt: now - 1000 }, 'a', 'b', A, now, false)].concat(Array.from({ length: 40 }, (_, k) => X.requestItem('attendance', 'a' + k, { day: '2026-12-24', fix: 'IN', createdAt: now - k * 1000 - 5000 }, 'a', 'b', A, now, false))), 25);
    s.ok('25 per kind, newest first, the sort stamp is not sent', list.length === 27 && list[0].type === 'shift' && !list.some((x) => 'at' in x));
    const ap = X.approverLines(undefined, ['afnan', 'ammar'], ['afnan', 'ammar', 'mustafa']);
    s.ok('approver lines: leave = the policy list (default owners and mustafa), others = the three who may decide', ap.leave === 'Approver: Afnan, Ammar or Mustafa' && ap.other === 'Approver: Afnan, Ammar or Mustafa');
    s.ok('a custom leave approvers list is honoured', X.approverLines('mustafa', ['afnan', 'ammar'], ['afnan']).leave === 'Approver: Mustafa' && X.approverLines(['owners'], ['afnan', 'ammar'], []).leave === 'Approver: Afnan or Ammar');
  }
  return s;
};
