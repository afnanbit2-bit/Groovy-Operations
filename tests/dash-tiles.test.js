/* Role dashboard tiles (Dec 2026): netlify/lib/dash-tiles.js against the app's ORIGINAL browser functions.
   Each tile is run twice on the same fixtures: once through the real classic script in a node vm sandbox (js/hrm.js
   _updateOwnerLiveKPIs, js/embellishments.js renderDashboard, js/fulfillment.js _fulfillDashboardInject / _fulfillMissedInfo) and once through
   the function the dashboard uses; the numbers must be equal. All names, ids and numbers are made up. Nothing touches Firebase. */
'use strict';
const { loadApp, suite } = require('./harness');
const { fixedDate } = require('./hrm-fake-db');
const stub = require('./signup-stub');
const T = require('../netlify/lib/dash-tiles.js');

const clone = (x) => JSON.parse(JSON.stringify(x));
const OWNER = { uid: 'u1', name: 'Owner One', u: 'afnan', role: 'owner', email: 'afnan@groovy.op' };
const QUIET = { log() {}, warn() {}, error() {}, info() {} };

// Thursday 10 Dec 2026, 13:00 in Pakistan. 6 Dec is a Sunday.
const DAY = '2026-12-10', SUNDAY = '2026-12-06';
const noonOf = (ymd) => Date.parse(ymd + 'T08:00:00Z');   // 13:00 PKT
const punch = (day, time, type) => ({ time, type, timestamp: day + ' ' + time + ':00' });
const pushes = (day, list) => { const m = {}; list.forEach((p, i) => { m['p' + i] = punch(day, p[0], p[1]); }); return m; };

// people: E1 Cutting, E2 Quality Check, E3 own shift 08:00, E4 Cutting with an approved request for the Quality Check template,
// E5 day marked unpaid by hand, E6 a wrong time fixed by hand, E7 only an OUT punch, E8 Office (Customer Support), E9 no punches
const emps = () => [
  { id: 'E1', name: 'Fake One', department: 'Cutting', k40UserId: '101' },
  { id: 'E2', name: 'Fake Two', department: 'Quality Check', k40UserId: '102' },
  { id: 'E3', name: 'Fake Three', department: 'Cutting', k40UserId: '103', shiftStart: '08:00' },
  { id: 'E4', name: 'Fake Four', department: 'Cutting', k40UserId: '104' },
  { id: 'E5', name: 'Fake Five', department: 'Cutting', k40UserId: '105' },
  { id: 'E6', name: 'Fake Six', department: 'Quality Check', k40UserId: '106' },
  { id: 'E7', name: 'Fake Seven', department: 'Cutting', k40UserId: '107' },
  { id: 'E8', name: 'Fake Eight', department: 'Customer Support', k40UserId: '108' },
  { id: 'E9', name: 'Fake Nine', department: 'Cutting', k40UserId: '109' }
];
const rawDay = (day) => ({
  101: pushes(day, [['09:20', 'in'], ['18:00', 'out']]),    // 09:20: on time with templates (cutoff 09:30), late on the plain 09:00 + 30 = 09:30? equal -> not late
  102: pushes(day, [['10:45', 'in']]),                       // after 10:30
  103: pushes(day, [['08:45', 'in']]),                       // own start 08:00 -> cutoff 08:30
  104: pushes(day, [['10:20', 'in']]),                       // request moves him to the 10:00 template: not late; on his own department it would be
  105: pushes(day, [['11:30', 'in']]),
  106: pushes(day, [['12:00', 'in']]),                       // corrected to 09:45 below
  107: pushes(day, [['17:50', 'out']]),
  108: pushes(day, [['09:31', 'in'], ['09:05', 'out']]),     // Office template, 09:30 cutoff
  999: pushes(day, [['13:00', 'in']])                        // a machine id nobody owns
});
const POL_OFF = { workingDaysPerMonth: 26, defaultShiftStart: '09:00', defaultShiftEnd: '17:00', lateGraceMinutes: 30, lateCountBeforeAbsent: 3 };
const POL_ON = Object.assign({}, POL_OFF, { shiftTemplatesActive: true, shiftTemplatesFrom: '2026-12-01', lateCountBeforeAbsent: 2 });
const reqs = (day) => [
  { _id: 'R1', employeeId: 'E4', shift: 'quality_check', fromDate: day, toDate: day, status: 'approved', decidedAt: 5, createdAt: 4 },
  { _id: 'R2', employeeId: 'E2', shift: 'cutting', fromDate: day, toDate: day, status: 'waiting', decidedAt: 5, createdAt: 4 }   // not approved: ignored
];
const corrs = (day) => [
  { _id: 'C1', employeeId: 'E5', employeeName: 'Fake Five', date: day, type: 'day_unpaid', ops: [], dayStatus: 'unpaid', reason: 'Unpaid day for a test', status: 'active' },
  { _id: 'C2', employeeId: 'E6', employeeName: 'Fake Six', date: day, type: 'fix_time', ops: [{ action: 'replace', from: '12:00', time: '09:45', punchType: 'in' }], dayStatus: 'none', reason: 'Wrong time on the machine', status: 'active' },
  { _id: 'C3', employeeId: 'E9', employeeName: 'Fake Nine', date: day, type: 'day_present', ops: [], dayStatus: 'present', reason: 'Machine was down all day', status: 'active' },
  { _id: 'C4', employeeId: 'E1', employeeName: 'Fake One', date: day, type: 'day_unpaid', ops: [], dayStatus: 'unpaid', reason: 'This one was voided', status: 'void' }
];

// The ORIGINAL: js/hrm.js _updateOwnerLiveKPIs over the same fixtures, read back from the owner's "Late today" tile.
function originalLate(sc) {
  const day = sc.day;
  const app = loadApp({
    files: ['js/hrm-shifts.js', 'js/hrm-corrections.js', 'js/hrm.js'], session: OWNER, currentPage: 'dashboard',
    globals: { Date: fixedDate(noonOf(day)), console: QUIET, _icon: () => '', hrmPolicies: clone(sc.policies), allEmployees: sc.emps.map((e) => Object.assign({ _id: e.id }, clone(e))), liveAttendanceData: {}, dailyAttendanceData: {} }
  });
  app.run('hshiftSetDeptDoc(' + JSON.stringify(sc.deptDoc || null) + ')');
  app.run('hshiftSetLoadedRequests(' + JSON.stringify(sc.reqs) + ')');
  app.run("_hcorrDayStore['" + day + "']={map:hcorrMap(" + JSON.stringify(sc.corrs) + "),unread:false}");
  app.run("_attDayUnsub='" + day + "'");
  app.run('_attSetDay(' + JSON.stringify(day) + ',' + JSON.stringify(sc.raw) + ')');
  app.run('_updateOwnerLiveKPIs()');
  return Number(app.el('owner-kpi-late').textContent);
}
function ported(sc) {
  return T.lateArrivals({ day: sc.day, rawDay: clone(sc.raw), employees: clone(sc.emps), policies: clone(sc.policies), deptDoc: clone(sc.deptDoc || null), shiftRequests: clone(sc.reqs), corrections: clone(sc.corrs) });
}

module.exports = async function () {
  const s = suite('dash-tiles');

  s.section('late arrivals: the app\'s own late rule (js/hrm.js, js/hrm-shifts.js, js/hrm-corrections.js) and the dashboard agree');
  const base = { day: DAY, emps: emps(), raw: rawDay(DAY), policies: POL_OFF, reqs: reqs(DAY), corrs: corrs(DAY), deptDoc: null };
  const scenarios = [
    ['shift templates off (plain 09:00 + 30 min, own start honoured)', base, null],
    ['shift templates on (department templates, approved request, corrections)', Object.assign({}, base, { policies: POL_ON }), null],
    ['a public holiday: nobody is late', Object.assign({}, base, { policies: Object.assign({}, POL_ON, { holidays: [{ date: DAY, name: 'Test Holiday' }] }) }), 0],
    ['a Sunday: nobody is late', { day: SUNDAY, emps: emps(), raw: rawDay(SUNDAY), policies: POL_ON, reqs: reqs(SUNDAY), corrs: corrs(SUNDAY), deptDoc: null }, 0],
    ['the late-cutoff switch off: nobody is late', Object.assign({}, base, { policies: Object.assign({}, POL_ON, { lateCutoffActive: false }) }), 0],
    ['the Departments page sets a custom Customer Support shift', Object.assign({}, base, { policies: POL_ON, deptDoc: { names: ['Customer Support'], shifts: { 'Customer Support': 'custom' }, custom: { 'Customer Support': { start: '11:00', end: '19:00', lunchMinutes: 30 } } } }), null],
    ['no corrections and no requests', Object.assign({}, base, { policies: POL_ON, reqs: [], corrs: [] }), null],
    ['a policy document that is empty (built-in defaults)', Object.assign({}, base, { policies: {} }), null]
  ];
  const seen = new Set();
  for (const [name, sc, expect] of scenarios) {
    const orig = originalLate(sc), mine = ported(sc);
    seen.add(orig);
    s.eq(name + ': same count as the original (' + orig + ')', mine.count, orig);
    if (expect !== null) s.eq(name + ': expected ' + expect, orig, expect);
  }
  s.ok('the scenarios are not all the same number (the fixtures can tell cases apart)', seen.size >= 3, [...seen].join());
  {
    const on = ported(scenarios[1][1]);
    s.ok('templates on: E2 (10:45 vs 10:30) and E8 (09:31 vs 09:30) are late; E1, E3.. follow the rule', on.lateIds.includes('E2') && on.lateIds.includes('E8') && on.lateIds.includes('E3'), on.lateIds.join());
    s.ok('… E4 is judged by the approved request (10:20 is on time), E5 unpaid, E6 corrected, E9 present by hand: none late', ['E4', 'E5', 'E6', 'E9'].every((id) => !on.lateIds.includes(id)), on.lateIds.join());
    s.ok('… E7 has only an OUT punch: like the app, that first punch is judged (17:50 is after the cutoff); an unknown machine id is never counted', on.lateIds.includes('E7') && on.lateIds.every((id) => /^E\d$/.test(id)));
    const noCorr = ported(Object.assign({}, scenarios[1][1], { corrs: [] }));
    s.ok('without the corrections E5 and E6 are late (the corrections are what change them)', noCorr.lateIds.includes('E5') && noCorr.lateIds.includes('E6'));
    const noReq = ported(Object.assign({}, scenarios[1][1], { reqs: [] }));
    s.ok('without the approved request E4 (10:20) would be late on the Cutting template', noReq.lateIds.includes('E4') && !on.lateIds.includes('E4'));
  }
  s.ok('a person outside the passed list is never counted (scope)', ported(Object.assign({}, scenarios[1][1], { emps: emps().filter((e) => e.id === 'E2') })).count === 1);
  s.ok('a null day and null input do not throw', T.lateArrivals({ day: DAY, rawDay: null, employees: [], policies: {} }).count === 0 && T.lateArrivals().count === 0);

  s.section('PO stages: the stage cards of renderDashboard (js/embellishments.js) and the count() queries agree');
  const env = stub.make();
  const posRows = [];
  const mkPo = (id, stage) => { posRows.push({ id, currentStage: stage, poStatus: stage ? 'in_production' : 'cancelled' }); env.seed('pos', id, { currentStage: stage, poStatus: stage ? 'in_production' : 'cancelled' }); };
  ['cutting', 'cutting', 'cutting', 'bundling', 'stitching', 'stitching', 'washing', 'qc', 'qc', 'qc', 'qc', 'completed', 'printing', null, null].forEach((st, i) => mkPo('PO-' + i, st));
  const jobRows = [];
  const mkJob = (id, stage, cancelled) => { const j = { currentStage: stage }; if (cancelled !== undefined) j.cancelled = cancelled; jobRows.push(Object.assign({ _id: id }, j)); env.seed('printing_jobs', id, j); };
  [['J1', 'po_received'], ['J2', 'pp_sample'], ['J3', 'bulk_printing', true], ['J4', 'bulk_printing', false], ['J5', 'pp_approval'], ['J6', 'final_qc'], ['J7', 'rework', true], ['J8', 'final_qc_post_stitch'], ['J9', 'closed'], ['J10', 'stitching'], ['J11', 'rework']].forEach((a) => mkJob(a[0], a[1], a[2]));
  const origCards = (role) => {
    const app = loadApp({
      files: ['js/embellishments.js'], session: { u: role === 'owner' ? 'afnan' : 'mustafa', role }, currentPage: 'dashboard',
      globals: { allPOs: clone(posRows), slaStatus: () => 'ok', poRowHTML: () => '', PROCESS_TYPES: {}, _embEsc: (x) => x, _embPriorityChipStyle: () => '' }   // loadPrintingData keeps cancelled !== true
    });
    app.run('allPrintingJobs=' + JSON.stringify(jobRows.filter((j) => j.cancelled !== true)));   // loadPrintingData keeps cancelled !== true; the script's own `let` holds it
    const h = app.ctx.renderDashboard();
    const o = {};
    for (const m of h.matchAll(/font-size:17px;font-weight:700;color:var\(--text\)">(\d+)<\/div>\s*<div[^>]*>([^<]+)</g)) o[m[2]] = Number(m[1]);
    return o;
  };
  const mine = await T.poStages(env.db);
  for (const role of ['owner', 'manager']) {
    const c = origCards(role);
    const want = { Cutting: mine.cutting, Embellishments: mine.embellishments, 'Embellishment QC': mine.embellishmentQc, Bundling: mine.bundling, Stitching: mine.stitching, Washing: mine.washing, 'Final QC': mine.finalQc };
    Object.keys(want).forEach((k) => s.eq(role + ' view, card "' + k + '"', want[k], c[k]));
  }
  s.ok('the fixture has a spread (cutting 3, embellishments 3, embellishment QC 4, final QC 4)', mine.cutting === 3 && mine.embellishments === 3 && mine.embellishmentQc === 4 && mine.finalQc === 4, JSON.stringify(mine));
  s.ok('cancelled jobs and jobs at other stages are left out, a cancelled PO (no stage) is not counted', mine.stitching === 2 && mine.washing === 1);
  let threw = false;
  try { await T.poStages({ collection: () => ({ where: () => ({ count: () => ({ get: async () => { throw new Error('x'); } }) }) }) }); } catch (_) { threw = true; }
  s.ok('a failed count throws (the function turns it into "unavailable", never a zero)', threw);

  s.section('courier: the Courier Performance card (js/fulfillment.js) and the dashboard tile agree');
  const origCourier = (reports, nowMs) => {
    const inserted = [];
    const main = { firstChild: null, insertBefore(n) { inserted.push(n); } };
    const document = { getElementById: (id) => (id === 'main-content' ? main : null), createElement: () => ({}), querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
    const app = loadApp({ files: ['js/fulfillment.js'], session: OWNER, currentPage: 'dashboard', globals: { document, Date: fixedDate(nowMs) } });
    app.run('fulfillReportsLoaded=true;fulfillReports=' + JSON.stringify(reports));
    return app.ctx._fulfillDashboardInject().then(() => {
      const html = inserted[0] ? inserted[0].innerHTML : '';
      const mi = app.ctx._fulfillMissedInfo();
      const d = /([\d,]+) dispatched/.exec(html), r = /(\d+)% return/.exec(html);
      return { text: html, dispatched: d ? Number(d[1].replace(/,/g, '')) : null, rate: r ? Number(r[1]) : null, missed: mi.missed, missedDate: mi.date };
    });
  };
  const rep = (date, ship, ret, recorded) => ({ date, dispatchedTotal: { shipments: ship }, returnsTotal: { shipments: ret }, returnsRecorded: recorded });
  const cases = [
    ['latest day has returns recorded, yesterday missing', [rep('2026-12-08', 50, 4, true), rep('2026-12-07', 40, 1, true)], '2026-12-10'],
    ['yesterday recorded', [rep('2026-12-09', 1250, 30, true), rep('2026-12-08', 10, 0, true)], '2026-12-10'],
    ['returns not recorded that day: no rate', [rep('2026-12-09', 80, 0, false)], '2026-12-10'],
    ['nothing dispatched: no rate', [rep('2026-12-09', 0, 0, true)], '2026-12-10'],
    ['a Monday: yesterday is a Sunday, so Saturday is the day that must exist', [rep('2026-12-05', 20, 2, true)], '2026-12-07'],
    ['a Monday with Saturday missing', [rep('2026-12-04', 20, 2, true)], '2026-12-07']
  ];
  for (const [name, reports, today] of cases) {
    const o = await origCourier(reports, noonOf(today));
    const sorted = reports.slice().sort((a, b) => b.date.localeCompare(a.date));
    const e2 = stub.make();
    reports.forEach((r) => e2.seed('fulfillment_reports', r.date, r));
    const m = await T.courier(e2.db, today);
    s.ok(name + ': dispatched ' + o.dispatched, m.dispatched === o.dispatched, JSON.stringify(m));
    s.ok(name + ': return rate ' + o.rate, (m.returnRatePct === undefined ? null : m.returnRatePct) === o.rate, JSON.stringify(m));
    s.ok(name + ': missed ' + o.missed + ' for ' + o.missedDate, m.missed === o.missed && m.missedDate === o.missedDate, JSON.stringify(m));
    s.eq(name + ': latest date', m.date, sorted[0].date);
  }
  {
    const e3 = stub.make();
    const m = await T.courier(e3.db, '2026-12-10');
    s.ok('no report at all: no latest, yesterday is missed', m.date === undefined && m.missed === true && m.missedDate === '2026-12-09', JSON.stringify(m));
    const o = await origCourier([], noonOf('2026-12-10'));
    s.ok('… the card says the same (nothing recorded, yesterday missed)', /No days recorded yet/.test(o.text) && o.missed === true);
  }
  return s;
};
