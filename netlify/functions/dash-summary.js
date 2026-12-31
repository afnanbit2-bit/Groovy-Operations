// ── Role dashboard summary (Dec 2026), phase 1: data only, no screen yet ──
// GET or POST with `Authorization: Bearer <Firebase ID token>`. Returns ONE JSON the caller's scope may see; the rules live in
// netlify/lib/dash-scope.js and are explained in docs/claude/dashboard-scope.md.
//   WHO: only from the verified token. Query and body fields that try to set scope, empId or department are never read.
//        An act-as token counts as the employee being acted as. `previewRole` (+ optional `previewDepartment`) is honoured ONLY
//        for a verified owner who is not acting, and every use is logged (uid and role, nothing else). The look-only test login (the pinned
//        identity, role-access.js isLookOnly) is read like an owner for viewing: every template, money blocks included, and never an `approve`.
//   WHAT: the response is built key by key from a per-template allow-list (dash-scope.shape). Pay and loan blocks are granted by role, whatever the
//        template: the role codes of the verified token (the roles build, js/roles-core.js; the owner list OR the Owner role). A caller who holds
//        them by a ROLE (not the owner list) is confirmed against the live assignment records first (role-access.js liveCodes, one read), so a role
//        that just ended stops showing money at once, not when the token refreshes; unreadable records = no money block, the rest still renders.
//   ERRORS: 401 no or bad token, 403 no active employee record (non-owners), 405 other methods, 500 a generic message.
//   CACHE: in memory, about 2 minutes, per verified uid (+ acting + preview), never shared between callers. Every hit re-verifies the token
//          (revocation included) and re-reads the caller's employee record: deactivated = 403, changed role fields = rebuilt. A hit also re-asks
//          the money question (callerMoney below): an entry built with a money block is dropped the moment the caller no longer holds it.
'use strict';
const srv = require('../lib/signup-server.js');
const actas = require('../lib/actas-core.js');
const scopeLib = require('../lib/dash-scope.js');
const { tokenCodes, liveCodes, isLookOnly } = require('../lib/role-access.js');   // the token's role codes (never act-as, the test login, an outside address, a label); the live records; the look-only login
const { hrmFirestore } = require('../lib/hrm-firestore.js');
const tiles = require('../lib/dash-tiles.js');
const ext = require('../lib/dash-ext.js');
const { loanApproveCommand } = require('../lib/cmd-loan-approve.js');

const RTDB_URL = 'https://groovy-gatepass-default-rtdb.firebaseio.com';   // same instance as netlify/functions/iclock.js
const TTL_MS = 2 * 60 * 1000;
const CACHE_MAX = 300;
const EMP_LIMIT = 600;
const REQ_LIMIT = 300;
const SHIFT_REQ_LIMIT = 1000;   // approved shift requests read for the late rule; a full page means "not all read" and late is reported unavailable
const CORR_LIMIT = 500;         // attendance corrections of ONE day
const TREND_DAYS = 14;          // working days drawn by the two trend charts
const TREND_CORR_LIMIT = 1000;  // attendance corrections of the whole trend range, leave rows, approved shift requests: a full page = not all read = no chart
const REQ_ITEM_LIMIT = 25;      // waiting requests listed per kind, newest first
const PAST_DAY_TTL_MS = 30 * 60 * 1000;   // a finished day's punches are re-read at most this often (one RTDB read each)
const cache = new Map();
const dayCache = new Map();    // 'YYYY-MM-DD' -> {at, val}: raw attendance/{day} of finished days only, server memory, never sent as is

const ERR = (status, error) => srv.json(status, { ok: false, error });
const lc = (v) => String(v == null ? '' : v).trim().toLowerCase();
const str = (v, n) => String(v == null ? '' : v).slice(0, n);

function bearer(event) {
  const h = (event && event.headers) || {};
  for (const k of Object.keys(h)) {
    if (k.toLowerCase() === 'authorization') {
      const m = /^Bearer\s+(\S+)$/i.exec(String(h[k]).trim());
      return m ? m[1] : '';
    }
  }
  return '';
}
const pktDay = (nowMs) => new Date(nowMs + 5 * 3600 * 1000).toISOString().slice(0, 10);   // as iclock.js

// ── identity ─────────────────────────────────────────────────────────────
async function emailOf(admin, t) {
  let email = lc(t.email);
  if (!email && t.uid) {   // a passkey or act-as session is a custom-token session: ask Firebase who the verified uid is
    try { email = lc((await admin.auth().getUser(t.uid)).email); } catch (_) { email = ''; }
  }
  return email;
}
function empRow(id, e) {
  return {
    id, name: str(e.name, 80), department: str(e.department, 60), designation: str(e.designation, 60),
    // the HRM portal's rule (hrm-portal/src/logic/active.ts isActiveEmployee): inactive when status is 'inactive' OR active === false; blank status is active
    status: (lc(e.status) === 'inactive' || e.active === false) ? 'inactive' : lc(e.status || 'active'), username: lc(e.username), k40UserId: e.k40UserId == null ? '' : str(e.k40UserId, 32),
    shiftStart: str(e.shiftStart, 8), shiftEnd: str(e.shiftEnd, 8),
    reportsTo: typeof e.reportsTo === 'string' ? e.reportsTo : '',
    joinDate: typeof e.joinDate === 'string' ? e.joinDate.slice(0, 10) : ''
  };
}
const fingerprint = (r) => [r.status, r.designation, r.department, r.reportsTo, r.username].join('|');
// The caller's employee, found in this order: the id in the verified token, the one `user_accounts/{uid}` names (the same link role-grant uses),
// then the one whose username is the built-in login's name (what the dashboard always did). The last step only finds a record to read; it grants
// nothing: access comes from the codes, the owner list and the record's designation, never from this lookup. No record: a non-owner is refused (403).
async function loadOwnRecord(hdb, admin, t, email) {
  const take = (v) => (typeof v === 'string' && v && v.indexOf('/') < 0 ? v : '');
  const byId = async (id) => { if (!id) return null; const s = await hdb.collection('employees').doc(id).get(); return s.exists ? empRow(s.id || id, s.data() || {}) : null; };
  let row = await byId(take(t.empId));
  if (row) return row;
  if (t.uid) {
    const a = await admin.firestore().collection('user_accounts').doc(t.uid).get();
    row = await byId(take(a && a.exists ? (a.data() || {}).employeeId : ''));
    if (row) return row;
  }
  const m = /^([a-z0-9._]{1,40})@groovy\.op$/.exec(email || '');
  if (!m) return null;
  const q = await hdb.collection('employees').where('username', '==', m[1]).limit(2).get();
  return q.docs.length ? empRow(q.docs[0].id, q.docs[0].data() || {}) : null;
}
async function loadAllEmployees(hdb) {
  let q = hdb.collection('employees');
  if (typeof q.select === 'function') q = q.select('name', 'department', 'designation', 'status', 'active', 'username', 'k40UserId', 'shiftStart', 'shiftEnd', 'reportsTo', 'joinDate');
  const snap = await q.limit(EMP_LIMIT).get();
  const out = {};
  snap.docs.forEach((d) => { const r = empRow(d.id, d.data() || {}); if (r.status !== 'inactive') out[d.id] = r; });
  return out;
}

// ── blocks ───────────────────────────────────────────────────────────────
function punchSummary(recs) {
  const rows = Object.keys(recs || {}).map((k) => recs[k]).filter((r) => r && typeof r.time === 'string');
  if (!rows.length) return { state: 'notIn', firstIn: '', lastPunch: '' };
  rows.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
  const ins = rows.filter((r) => lc(r.type) === 'in');
  return { state: lc(rows[rows.length - 1].type) === 'out' ? 'out' : 'in', firstIn: ins.length ? ins[0].time : '', lastPunch: rows[rows.length - 1].time };
}
function rtdbOf(admin) {
  const app = typeof admin.app === 'function' ? admin.app() : admin;
  return app.database(RTDB_URL);
}
async function rtdbRead(admin, path) {
  const snap = await rtdbOf(admin).ref(path).once('value');
  return snap.exists() ? snap.val() : null;
}
// The inputs of the late rule (js/hrm-shifts.js): the policy, the Departments page doc, the approved shift requests and the day's
// corrections. Any failed or cut-short read throws, so the caller reports late as unavailable rather than a wrong number.
async function lateInputs(hdb, db, day) {
  const [pol, dept, reqs, corr] = await Promise.all([
    (async () => hdb.collection('hrm_policies').doc('main').get())(),   // each read built inside its own promise: a failure to build one never strands another
    (async () => db.collection('settings').doc('hrm_departments').get())(),
    (async () => hdb.collection('shift_requests').where('status', '==', 'approved').limit(SHIFT_REQ_LIMIT).get())(),
    (async () => hdb.collection('attendance_corrections').where('date', '==', day).limit(CORR_LIMIT).get())()
  ]);
  if (reqs.docs.length >= SHIFT_REQ_LIMIT || corr.docs.length >= CORR_LIMIT) throw new Error('cut');
  const rows = (snap) => snap.docs.map((d) => Object.assign({ _id: d.id }, d.data() || {}));
  return { policies: pol.exists ? (pol.data() || {}) : {}, deptDoc: dept.exists ? (dept.data() || null) : null, shiftRequests: rows(reqs), corrections: rows(corr) };
}
async function teamAttendance(admin, hdb, db, day, scope, employees, memo) {
  try {
    const [data0, lateIn] = await Promise.all([rtdbRead(admin, 'attendance/' + day), lateInputs(hdb, db, day).catch(() => null)]);
    const data = data0 || {};
    if (memo) { memo.rawToday = data0; memo.lateIn = lateIn; }   // the trend reuses today's punches and the policy reads
    const inScope = Object.keys(employees).map((id) => employees[id]).filter((e) => scopeLib.inScope(scope, e));
    let late = null;
    if (lateIn) { try { late = tiles.lateArrivals(Object.assign({ day, rawDay: data, employees: inScope }, lateIn)); } catch (_) { late = null; } }
    const lateSet = new Set(late ? late.lateIds : []);
    const people = inScope.map((e) => {
      const p = e.k40UserId && data[e.k40UserId] ? punchSummary(data[e.k40UserId]) : { state: 'notIn', firstIn: '', lastPunch: '' };
      const row = { id: e.id, name: e.name, department: e.department, designation: e.designation, state: p.state, firstIn: p.firstIn, lastPunch: p.lastPunch };
      if (late) row.late = lateSet.has(e.id);
      return row;
    });
    people.sort((a, b) => a.name.localeCompare(b.name));
    const n = (st) => people.filter((p) => p.state === st).length;
    const out = { day, total: people.length, in: n('in'), out: n('out'), notIn: n('notIn'), people };
    if (late) out.late = late.count; else out.lateUnavailable = true;
    return out;
  } catch (_) { return { unavailable: true }; }
}
async function myAttendance(admin, day, emp) {
  if (!emp || !emp.k40UserId || !/^[A-Za-z0-9_-]{1,32}$/.test(emp.k40UserId)) return { unavailable: true };
  try {
    return { day, mine: punchSummary(await rtdbRead(admin, 'attendance/' + day + '/' + emp.k40UserId)) };
  } catch (_) { return { unavailable: true }; }
}

// Waiting requests: team callers get the count inside their scope, own-scope callers only their own. Returns {res, rows}: `res` is the count block
// of the response, `rows` the in-scope documents (id, data, the person) the request list is built from, so each source is read once.
async function waiting(hdb, coll, status, scope, employees, ownId, ownEmp) {
  try {
    let q = hdb.collection(coll).where('status', '==', status);
    const own = scope.kind === 'self';
    if (own) q = q.where('employeeId', '==', ownId || '__none__');
    const lim = own ? 50 : REQ_LIMIT;
    const snap = await q.limit(lim).get();
    let n = 0;
    const rows = [];
    snap.docs.forEach((d) => {
      const r = d.data() || {};
      const id = String(r.employeeId == null ? '' : r.employeeId);
      let emp = employees[id];
      if (!emp && id.indexOf('dept:') === 0) emp = { id, name: 'Everyone in ' + str(r.department || id.slice(5), 40), department: r.department || id.slice(5) };   // a department-wide shift request
      if (own) { n++; rows.push({ id: d.id, r, emp: emp || ownEmp || { id, name: str(r.employeeName, 80), department: str(r.department, 60) } }); return; }
      if (emp && scopeLib.inScope(scope, emp)) { n++; rows.push({ id: d.id, r, emp }); }
    });
    return { res: snap.docs.length >= lim ? { count: n, truncated: true } : { count: n }, rows };
  } catch (_) { return { res: { unavailable: true }, rows: [] }; }
}
// Would the command `loan.approve` accept this caller? It reads `staff_roles/{uid}` in the default database and asks its own authorize() (policy:
// role owner or hr_approver, status active, not disabled). The dashboard's own loans block (the roles of ROLE_ROWS.loans) is wider, so `approve` is
// attached only when this is true. A missing or unreadable document, or any error, is false (fail closed).
async function commandAllows(admin, uid) {
  try {
    if (typeof uid !== 'string' || !uid) return false;
    const snap = await admin.firestore().collection('staff_roles').doc(uid).get();
    return !!(snap && snap.exists) && loanApproveCommand(null).authorize(snap.data()) === null;
  } catch (_) { return false; }
}
async function plainCount(hdb, coll, status) {
  try {
    const snap = await hdb.collection(coll).where('status', '==', status).limit(REQ_LIMIT).get();
    const rows = snap.docs.map((d) => ({ id: d.id, r: d.data() || {} }));
    return { res: snap.docs.length >= REQ_LIMIT ? { count: snap.docs.length, truncated: true } : { count: snap.docs.length }, rows };
  } catch (_) { return { res: { unavailable: true }, rows: [] }; }
}
async function announcements(hdb, day, scope, dept) {
  try {
    const snap = await hdb.collection('announcements').orderBy('createdAt', 'desc').limit(20).get();
    const wide = scope.kind === 'all' || scope.kind === 'ops';
    const rows = [];
    snap.docs.forEach((d) => {
      const a = d.data() || {};
      if (a.expired === true || (typeof a.expiresOn === 'string' && a.expiresOn < day)) return;
      const aud = String(a.audience || '');
      if (!(wide || aud === 'Everyone' || (dept && lc(aud) === lc(dept)))) return;   // a grade-band notice is not shown here
      rows.push({ id: d.id, title: str(a.title, 120), body: str(a.body, 1000), important: a.important === true, pinned: a.pinned === true, createdAt: Number(a.createdAt) || 0, expiresOn: str(a.expiresOn, 10) });
    });
    return rows.slice(0, 5);
  } catch (_) { return []; }
}
async function hiring(hdb) {
  try {
    const snap = await hdb.collection('job_openings').where('status', '==', 'Open').limit(50).get();
    const openings = snap.docs.map((d) => { const o = d.data() || {}; return { id: d.id, title: str(o.title, 80), dept: str(o.dept, 60), vacancies: Number(o.vacancies) || 0 }; });
    return { open: openings.length, openings };
  } catch (_) { return { unavailable: true }; }
}
async function orderHolds(db) {
  try {
    const snap = await db.collection('order_holds').orderBy('setAt', 'desc').limit(100).get();
    const latest = snap.docs.slice(0, 5).map((d) => { const h = d.data() || {}; return { order: str(h.order || d.id, 40), reason: str(h.reason, 80), expectedDate: str(h.expectedDate, 10) }; });
    return { count: snap.docs.length, latest };
  } catch (_) { return { unavailable: true }; }
}

const WHY_ORDERS = 'Needs the 45-day order and parcel window (about 16,800 reads); no cheap source yet';
const WHY_QC = 'The app has no pass rate; the QC Live POs model scans pos, po_qc_recon and po_qc_lots';
async function poStageTile(db) {
  try { return await tiles.poStages(db); } catch (_) { return { unavailable: true, why: 'Stage counts could not be read' }; }
}
async function courierTile(db, day) {
  try { return await tiles.courier(db, day); } catch (_) { return { unavailable: true, why: 'Courier report could not be read' }; }
}

// ── ext cards (docs/claude/dashboard-scope.md, "Phase 2b") ───────────────
const WHY_NONE = 'The app has no ready-made calculation for this yet; it needs its own first.';
const WHY_TREND = 'The attendance days could not all be read just now';
const UNAVAIL_BY_VIEW = {   // keys the screen draws that nothing in the app computes today (checked in the app's js/, see the doc): they say so instead of a number
  wide: { qcRate: 'The app has no QC pass rate; the QC Live POs model scans pos, po_qc_recon and po_qc_lots' },
  qc: { qcRate: 'The app has no QC pass rate; the QC Live POs model scans pos, po_qc_recon and po_qc_lots', defects: 'QC records where pieces went (passed, rework, washing, alteration, B-stock), not a defect type', qcLots: WHY_NONE },
  cutting: { cutting: 'The app records each cut on its gate pass; it has no daily plan to compare it with' },
  fulfil: { dispatch: WHY_NONE, courierPerf: WHY_NONE, lateOrders: 'The Late orders list reads the whole 45-day order and parcel window; no cheap source yet' },
  support: { lateByDue: 'The Late orders list reads the whole 45-day order and parcel window; no cheap source yet', holdsByReason: WHY_NONE },
  store: { flow: WHY_NONE },
  sales: { ads: WHY_NONE, creators: WHY_NONE },
  design: { cards: WHY_NONE, dueWeek: WHY_NONE }
};
const DEPT_VIEW = [['qc', /(^|\W)qc(\W|$)|quality/], ['cutting', /cutting/], ['fulfil', /fulfil|dispatch|warehouse/], ['support', /support/], ['store', /(^|\W)store(\W|$)/], ['sales', /sales|marketing|product(?!ion)/], ['design', /design/]];   // as ui-kit/src/logic/dashboard.js
function unavailableFor(scope, dept) {
  if (scope.kind === 'all' || scope.kind === 'ops') return UNAVAIL_BY_VIEW.wide;
  if (scope.template !== 'head' && scope.template !== 'lead') return null;
  const d = lc(dept);
  for (const [k, re] of DEPT_VIEW) if (re.test(d)) return UNAVAIL_BY_VIEW[k];
  return null;
}

// One finished day's punches, from the server's memory when read in the last 30 minutes. A day that cannot be read is simply absent from the result.
async function trendDay(admin, day, today, memo) {
  if (day === today && memo && memo.rawToday !== undefined) return { ok: true, val: memo.rawToday };
  const hit = day === today ? null : dayCache.get(day);
  if (hit && Date.now() - hit.at < PAST_DAY_TTL_MS) return { ok: true, val: hit.val };
  try {
    const val = await rtdbRead(admin, 'attendance/' + day);
    if (day !== today && val !== null) {   // an empty day is never remembered: the clock upload may simply be late
      if (dayCache.size >= 40) dayCache.clear();
      dayCache.set(day, { at: Date.now(), val });
    }
    return { ok: true, val };
  } catch (_) { return { ok: false }; }
}
// The 14-working-day attendance and late charts (netlify/lib/dash-ext.js trend). Only for the wide templates, which are the only ones that draw them.
// Reads: up to 14 RTDB days (past days kept 30 minutes), one range of corrections, one of leave requests; the policy and the approved shift requests
// are the ones the late tile already read. Any read that fails or fills its page = no chart (never a partial number).
async function trendBlock(admin, hdb, day, scope, employees, memo) {
  const fail = (why) => ({ attendance14: undefined, late14: undefined, why });
  try {
    const lateIn = memo.lateIn || (await lateInputs(hdb, admin.firestore(), day));
    const base = ext.prepare({ policies: lateIn.policies, deptDoc: lateIn.deptDoc, shiftRequests: lateIn.shiftRequests });
    const days = ext.workingDays(base, day, TREND_DAYS);
    const from = days[0];
    const leaveOn = ext.leaveActiveOn(lateIn.policies, day);
    const [corr, leave, got] = await Promise.all([
      hdb.collection('attendance_corrections').where('date', '>=', from).where('date', '<=', day).limit(TREND_CORR_LIMIT).get(),
      leaveOn ? hdb.collection('leave_requests').where('from', '>=', ext.addDays(from, -92)).where('from', '<=', day).limit(TREND_CORR_LIMIT).get() : Promise.resolve({ docs: [] }),
      Promise.all(days.map((d) => trendDay(admin, d, day, memo)))
    ]);
    if (corr.docs.length >= TREND_CORR_LIMIT || leave.docs.length >= TREND_CORR_LIMIT) return fail(WHY_TREND);
    const rawByDay = {};
    days.forEach((d, i) => { if (got[i].ok) rawByDay[d] = got[i].val; });
    if (!Object.keys(rawByDay).length) return fail(WHY_TREND);
    const rows = (snap) => snap.docs.map((d) => Object.assign({ _id: d.id }, d.data() || {}));
    const all = Object.keys(employees).map((id) => employees[id]);
    const people = all.filter((e) => scopeLib.inScope(scope, e));
    const t = ext.trend({
      today: day, days, rawByDay, employees: people, allEmployees: all,
      policies: lateIn.policies, deptDoc: lateIn.deptDoc, shiftRequests: lateIn.shiftRequests, corrections: rows(corr), leaveRows: rows(leave)
    });
    if (!t.attendance14.length) return fail(WHY_TREND);
    return t;
  } catch (_) { return fail(WHY_TREND); }
}

// Low and out stock: the rib and drawstring lists of fabTrimAlertsCard (js/fabric.js) and the store room items (js/store.js getStatus). Three bounded reads
// of the default database; a page that fills up is "not all read" and gives no list.
async function stockBlock(db) {
  const FAB = 400, DS = 200, IT = 600;
  try {
    const [fab, ds, it] = await Promise.all([
      db.collection('fabric_inventory').select('fabType', 'color', 'unit', 'totalWeight', 'thresholds').limit(FAB).get(),
      db.collection('fabric_drawstrings').select('color', 'balance', 'threshold').limit(DS).get(),
      db.collection('store_items').select('name', 'code', 'unit', 'balance', 'sizeSpecific', 'sizes', 'lowStockThreshold').limit(IT).get()
    ]);
    if (fab.docs.length >= FAB || ds.docs.length >= DS || it.docs.length >= IT) return { why: 'There are more stock lines than one read can cover' };
    const rows = (snap) => snap.docs.map((d) => d.data() || {});
    return { stock: ext.stockAlerts({ fabrics: rows(fab), drawstrings: rows(ds), items: rows(it) }) };
  } catch (_) { return { why: 'Stock could not be read just now' }; }
}

// The request list: every in-scope waiting request of the four HR kinds (and, for callers who may see them, advances and loans), newest first, 25 per kind.
function requestItemsOf(sources, scope, people, approvers, nowMs, approveOk) {
  const items = [];
  const add = (type, list) => list.forEach((x) => {
    const e = x.emp || {};
    const who = e.name || x.r.employeeName || '';
    // `approve` (loan only): the caller may see loans, is not previewing or acting as someone, and the row is a real `loans` document (the one the command reads).
    const approveId = type === 'loan' && approveOk === true && scope.canSeeLoans === true && x.src === 'loans' ? x.id : '';
    items.push(ext.requestItem(type, ext.safeId(type, x.id, x.r.employeeId), x.r, who, e.department || x.r.department || '', type === 'leave' ? approvers.leave : approvers.other, nowMs, scope.canSeeLoans === true, approveId));
  });
  add('attendance', sources.attendance); add('shift', sources.shift); add('leave', sources.leave);
  if (scope.canSeeLoans) {
    // `people` is every active person: a money caller on a narrower scope (a role, not the tier) still places the loan rows by person. The ops scope keeps its
    // own reach (no Management department); anything else with the cap sees the company's loans, as the counts already are.
    const known = (x) => {
      const e = people[String(x.r.employeeId == null ? '' : x.r.employeeId)];
      if (e) return scope.kind === 'ops' && !scopeLib.inScope(scope, e) ? null : e;
      return scope.kind === 'all' ? { name: x.r.employeeName, department: '' } : null;   // a person nobody can place goes to the owner only
    };
    const place = (list) => list.map((x) => { const e = known(x); return e ? { id: x.id, r: x.r, emp: e, src: x.src } : null; }).filter(Boolean);
    add('advance', place(sources.advance)); add('loan', place(sources.loan)); add('loanRequest', place(sources.loanRequest || []));
  }
  return ext.requestList(items, REQ_ITEM_LIMIT);
}

async function build(admin, ctx) {
  const { scope, emp, employees, day, dept } = ctx;
  const people = ctx.people || employees;
  const hdb = hrmFirestore(admin);
  const memo = {};
  const raw = {
    scope: Object.assign({ kind: scope.kind, template: scope.template, department: dept, tier: scope.tier }, ctx.lookOnly === true ? { lookOnly: true } : {}),
    generatedAt: new Date(ctx.nowMs).toISOString()
  };
  if (emp) raw.me = { id: emp.id, name: emp.name, department: emp.department, designation: emp.designation };
  const ownId = emp ? emp.id : '';
  const mine = scope.kind === 'self';
  const jobs = [
    mine ? myAttendance(admin, day, emp) : teamAttendance(admin, hdb, admin.firestore(), day, scope, employees, memo),
    waiting(hdb, 'attendance_requests', 'waiting', scope, employees, ownId, emp),
    waiting(hdb, 'shift_requests', 'waiting', scope, employees, ownId, emp),
    waiting(hdb, 'leave_requests', 'pending', scope, employees, ownId, emp),
    announcements(hdb, day, scope, dept)
  ];
  const [att, ra, rs, rl, ann] = await Promise.all(jobs);
  raw.attendance = att;
  raw.requests = { attendance: ra.res, shift: rs.res, leave: rl.res };
  raw.announcements = ann;
  const sources = { attendance: ra.rows, shift: rs.rows, leave: rl.rows, advance: [], loan: [], loanRequest: [] };
  const wide = scope.kind === 'all' || scope.kind === 'ops';
  const extra = {};
  const un = unavailableFor(scope, dept);
  if (un) extra.unavailable = Object.assign({}, un);
  if (wide) {
    const db = admin.firestore();
    const [h, holds, po, cr, tr] = await Promise.all([hiring(hdb), orderHolds(db), poStageTile(db), courierTile(db, day), trendBlock(admin, hdb, day, scope, employees, memo)]);
    raw.hiring = h;
    // ordersLate and qc have no cheap source: marked so the screen can say so instead of showing zero.
    raw.tiles = { orderHolds: holds, ordersLate: { unavailable: true, why: WHY_ORDERS }, poStages: po, qc: { unavailable: true, why: WHY_QC }, courier: cr };
    if (tr.attendance14) { extra.attendance14 = tr.attendance14; extra.late14 = tr.late14; }
    else extra.unavailable = Object.assign({}, extra.unavailable, { attendance14: tr.why, late14: tr.why });
  }
  // The money blocks belong to the ROLE, not the template (dash-scope.js ROLE_ROWS; shape() adds them through the caps): any scope that carries the cap reads them.
  if (scope.canSeeLoans) {
    // Two queues, counted and listed apart: `loans` = pending loan documents (what the command `loan.approve` decides), `loanRequests` = a worker's own
    // `loan_requests` document. A request a pending loan already stands for is dropped (ext.loanRequestsLeft), so one ask is never in both.
    const [adv, reqs, plain] = await Promise.all([plainCount(hdb, 'advance_requests', 'pending'), plainCount(hdb, 'loan_requests', 'pending'), plainCount(hdb, 'loans', 'pending')]);
    const kept = ext.loanRequestsLeft(reqs.rows, plain.rows);
    const reqRes = reqs.res.unavailable ? reqs.res : (reqs.res.truncated ? { count: kept.length, truncated: true } : { count: kept.length });
    raw.loans = { advances: adv.res, loans: plain.res, loanRequests: reqRes };
    sources.advance = adv.rows; sources.loan = plain.rows.map((x) => Object.assign({ src: 'loans' }, x)); sources.loanRequest = kept;
  }
  if (scope.canSeePayroll) raw.payroll = { unavailable: true };   // amounts are not read in phase 1
  if (scopeLib.extKeys(scope.template, dept).indexOf('stock') >= 0) {
    const st = await stockBlock(admin.firestore());
    if (st.stock) extra.stock = st.stock; else extra.unavailable = Object.assign({}, extra.unavailable, { stock: st.why });
  }
  const leavePol = memo.lateIn ? memo.lateIn.policies : null;
  const approvers = ext.approverLines(leavePol ? leavePol.leaveApprovers : undefined, ['own'].map(scopeLib.roleLabel), ['own', 'opm'].map(scopeLib.roleLabel));
  extra.requestItems = requestItemsOf(sources, scope, people, approvers, ctx.nowMs, ctx.approveOk === true);
  raw.ext = extra;
  return scopeLib.shape(scope.template, raw, Object.assign({}, scope, { department: dept, canApproveLoans: ctx.approveOk === true && scope.canSeeLoans === true }));
}

// Who may see the money blocks (payroll, loans), decided by ROLE and checked against the live records.
//   the owner list, or the look-only login: both blocks, no read (the list is the repo's, the login is the pinned test identity; neither is a role record);
//   a caller whose token codes open neither block: none, no read;
//   any other caller (a role in the token): the token's codes that the live assignment records still confirm (one read, role-access.js liveCodes).
//   A role that ended since the token was issued is not confirmed, and records that cannot be read confirm nothing: no money block (fail closed).
// `moneyCodes` go to decideScope; `mk` is the two answers as text, kept with a cached answer and compared again on every hit.
async function callerMoney(admin, t, codes, ownerList, lookOnly) {
  const both = ownerList || lookOnly;
  const SR = scopeLib.rowHas;
  let moneyCodes = codes;
  if (!both && (SR(codes, 'payroll') || SR(codes, 'loans'))) {
    const live = await liveCodes(admin, t);
    moneyCodes = live ? codes.filter((c) => live.indexOf(c) >= 0) : [];
  }
  const pay = both || SR(moneyCodes, 'payroll'), loans = both || SR(moneyCodes, 'loans');
  return { moneyCodes, pay, loans, mk: (pay ? '1' : '0') + (loans ? '1' : '0') };
}

// ── handler ──────────────────────────────────────────────────────────────
function param(event, k) {
  const q = (event && event.queryStringParameters) || {};
  let v = q[k];
  if (v === undefined) { const b = srv.parseBody(event); v = b ? b[k] : undefined; }
  return typeof v === 'string' ? v : '';
}

const handler = async function (event) {
  if (!event || (event.httpMethod !== 'GET' && event.httpMethod !== 'POST')) return ERR(405, 'GET or POST only');
  const token = bearer(event);
  if (!token) return ERR(401, 'Sign in again and retry.');
  const nowMs = Date.now();
  try {
    const admin = srv.getAdmin();
    let t;
    try { t = await admin.auth().verifyIdToken(token, true); }   // true: a revoked or disabled account is refused, cached answer or not
    catch (_) { return ERR(401, 'Sign in again and retry.'); }
    if (!t || !t.uid) return ERR(401, 'Sign in again and retry.');
    const acting = actas.isActing(t);
    if (acting && actas.actingExpired(t, nowMs)) return ERR(401, 'Sign in again and retry.');
    const email = await emailOf(admin, t);
    const codes = tokenCodes(t, email);                              // [] for act-as, the test login, an outside address
    const ownerList = scopeLib.isOwnerEmail(email) && !acting;        // the repo's one owner list ...
    const lookOnly = isLookOnly(t, email);                            // the test login: a full READ view, never an `approve`
    const owner = ownerList || scopeLib.rowHas(codes, 'all') || lookOnly;   // ... OR the Owner role
    const money = await callerMoney(admin, t, codes, ownerList, lookOnly);

    // previewRole: an owner's review tool. Anyone else's value is simply not looked at.
    let preview = '', previewDept = '';
    if (owner) {
      const r = lc(param(event, 'previewRole'));
      if (r && scopeLib.PREVIEW_ROLES.includes(r)) { preview = r; previewDept = str(param(event, 'previewDepartment'), 60); }
    }
    if (lookOnly && !preview) preview = 'owner';   // the test login has no employee record: with no template asked for it sees the owner's
    const key = t.uid + '|' + (acting ? 'a' : '') + '|' + preview + '|' + previewDept;
    const hdb = hrmFirestore(admin);
    // A cached answer is served only after the caller is checked again: the token was verified (and not revoked) above; a non-owner's
    // employee record is read once more and must still be active with the same designation, department, line and username
    // (otherwise the entry is dropped and rebuilt, or the caller is refused). A failed re-check never falls back to the cache.
    const hit = cache.get(key);
    if (hit && nowMs - hit.at < TTL_MS && hit.mk !== money.mk) cache.delete(key);   // money is asked again on every hit: a role that ended (or a new token that lacks it) drops the entry
    else if (hit && nowMs - hit.at < TTL_MS) {
      if (!hit.check) return srv.json(200, hit.body);
      const cur = await hdb.collection('employees').doc(hit.check.empId).get();
      const row = cur && cur.exists ? empRow(hit.check.empId, cur.data() || {}) : null;
      if (!row || row.status === 'inactive') { cache.delete(key); return ERR(403, 'No access.'); }
      if (fingerprint(row) === hit.check.fp) return srv.json(200, hit.body);
      cache.delete(key);
    }

    const day = pktDay(nowMs);
    let scope, emp = null, employees = {}, dept = '';
    if (preview) {
      console.log('dash-summary preview uid=' + t.uid + ' role=' + preview);
      const base = { empId: 'preview', department: previewDept, employees: {} };
      if (preview === 'owner') scope = scopeLib.decideScope(Object.assign(base, { ownerList: true }));
      else if (preview === 'ops') scope = scopeLib.decideScope(Object.assign(base, { codes: ['opm'], tier: 'om' }));
      else scope = scopeLib.decideScope(Object.assign(base, { codes: [], tier: preview }));
      dept = previewDept;
      if (!(money.pay && money.loans)) { scope.canSeePayroll = false; scope.canSeeLoans = false; }   // an owner by a role the records no longer confirm previews no money
      if (scope.kind !== 'self') employees = await loadAllEmployees(hdb);
    } else {
      if (acting) console.log('dash-summary acting uid=' + t.uid);
      emp = await loadOwnRecord(hdb, admin, t, email);
      if (!owner && (!emp || emp.status === 'inactive')) return ERR(403, 'No access.');
      const tier = emp ? scopeLib.tierFromDesignation(emp.designation) : 'staff';
      dept = emp ? emp.department : '';
      const wide = owner || scopeLib.rowHas(codes, 'ops') || tier === 'om' || tier === 'head' || tier === 'lead' || tier === 'cofounder';
      if (wide) employees = await loadAllEmployees(hdb);
      scope = scopeLib.decideScope({ codes, moneyCodes: money.moneyCodes, ownerList, tier, department: dept, empId: emp ? emp.id : '', employees });
      if (scope.kind !== 'all' && scope.kind !== 'ops' && scope.kind !== 'dept') employees = {};
    }
    // approveOk: a real (not previewing, not acting, not the look-only login) caller who may see loans AND whom the command itself would accept.
    const approveOk = !preview && !acting && !lookOnly && scope.canSeeLoans === true && await commandAllows(admin, t.uid);
    // A money caller on a narrower scope still places loan rows by person: the whole list of active people, read once.
    const people = scope.canSeeLoans === true && !Object.keys(employees).length ? await loadAllEmployees(hdb) : employees;
    const body = await build(admin, { scope, emp, employees, people, day, dept, nowMs, approveOk, lookOnly });
    if (cache.size >= CACHE_MAX) {
      for (const [k, v] of cache) if (nowMs - v.at >= TTL_MS) cache.delete(k);
      if (cache.size >= CACHE_MAX) cache.clear();
    }
    cache.set(key, { at: nowMs, body, mk: money.mk, check: !owner && emp ? { empId: emp.id, fp: fingerprint(emp) } : null });
    return srv.json(200, body);
  } catch (e) {
    console.error('dash-summary failed', e && e.code ? e.code : 'error');
    return ERR(500, 'Something went wrong. Try again.');
  }
};

exports.cache = cache;   // tests clear it between callers

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
