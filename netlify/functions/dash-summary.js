// ── Role dashboard summary (Dec 2026), phase 1: data only, no screen yet ──
// GET or POST with `Authorization: Bearer <Firebase ID token>`. Returns ONE JSON the caller's scope may see; the rules live in
// netlify/lib/dash-scope.js and are explained in docs/claude/dashboard-scope.md.
//   WHO: only from the verified token. Query and body fields that try to set scope, empId or department are never read.
//        An act-as token counts as the employee being acted as. `previewRole` (+ optional `previewDepartment`) is honoured ONLY
//        for a verified owner who is not acting, and every use is logged (uid and role, nothing else).
//   WHAT: the response is built key by key from a per-template allow-list (dash-scope.shape). Pay and loan blocks need the same
//        email check the rules use AND an owner / Operations Manager designation.
//   ERRORS: 401 no or bad token, 403 no active employee record (non-owners), 405 other methods, 500 a generic message.
//   CACHE: in memory, about 2 minutes, per verified uid (+ acting + preview), never shared between callers. Every hit re-verifies the token
//          (revocation included) and re-reads the caller's employee record: deactivated = 403, changed role fields = rebuilt.
'use strict';
const srv = require('../lib/signup-server.js');
const actas = require('../lib/actas-core.js');
const scopeLib = require('../lib/dash-scope.js');
const { hrmFirestore } = require('../lib/hrm-firestore.js');
const tiles = require('../lib/dash-tiles.js');

const RTDB_URL = 'https://groovy-gatepass-default-rtdb.firebaseio.com';   // same instance as netlify/functions/iclock.js
const TTL_MS = 2 * 60 * 1000;
const CACHE_MAX = 300;
const EMP_LIMIT = 600;
const REQ_LIMIT = 300;
const SHIFT_REQ_LIMIT = 1000;   // approved shift requests read for the late rule; a full page means "not all read" and late is reported unavailable
const CORR_LIMIT = 500;         // attendance corrections of ONE day
const cache = new Map();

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
    status: lc(e.status || 'active'), username: lc(e.username), k40UserId: e.k40UserId == null ? '' : str(e.k40UserId, 32),
    shiftStart: str(e.shiftStart, 8), shiftEnd: str(e.shiftEnd, 8),
    reportsTo: typeof e.reportsTo === 'string' ? e.reportsTo : ''
  };
}
const fingerprint = (r) => [r.status, r.designation, r.department, r.reportsTo, r.username].join('|');
async function loadOwnRecord(hdb, t, email) {
  const claim = typeof t.empId === 'string' && t.empId && t.empId.indexOf('/') < 0 ? t.empId : '';
  if (claim) {
    const s = await hdb.collection('employees').doc(claim).get();
    if (s.exists) return empRow(s.id || claim, s.data() || {});
  }
  const m = /^([a-z0-9._]{1,40})@groovy\.op$/.exec(email);
  if (!m) return null;
  const q = await hdb.collection('employees').where('username', '==', m[1]).limit(2).get();
  if (!q.docs.length) return null;
  return empRow(q.docs[0].id, q.docs[0].data() || {});
}
async function loadAllEmployees(hdb) {
  let q = hdb.collection('employees');
  if (typeof q.select === 'function') q = q.select('name', 'department', 'designation', 'status', 'username', 'k40UserId', 'shiftStart', 'shiftEnd', 'reportsTo');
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
async function teamAttendance(admin, hdb, db, day, scope, employees) {
  try {
    const [data0, lateIn] = await Promise.all([rtdbRead(admin, 'attendance/' + day), lateInputs(hdb, db, day).catch(() => null)]);
    const data = data0 || {};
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

// Waiting requests: team callers get the count inside their scope, own-scope callers only their own.
async function waiting(hdb, coll, status, scope, employees, ownId) {
  try {
    let q = hdb.collection(coll).where('status', '==', status);
    const own = scope.kind === 'self';
    if (own) q = q.where('employeeId', '==', ownId || '__none__');
    const lim = own ? 50 : REQ_LIMIT;
    const snap = await q.limit(lim).get();
    let n = 0;
    snap.docs.forEach((d) => {
      const r = d.data() || {};
      if (own) { n++; return; }
      let id = String(r.employeeId == null ? '' : r.employeeId);
      let emp = employees[id];
      if (!emp && id.indexOf('dept:') === 0) emp = { id, department: r.department || id.slice(5) };   // a department-wide shift request
      if (emp && scopeLib.inScope(scope, emp)) n++;
    });
    return snap.docs.length >= lim ? { count: n, truncated: true } : { count: n };
  } catch (_) { return { unavailable: true }; }
}
async function plainCount(hdb, coll, status) {
  try {
    const snap = await hdb.collection(coll).where('status', '==', status).limit(REQ_LIMIT).get();
    return snap.docs.length >= REQ_LIMIT ? { count: snap.docs.length, truncated: true } : { count: snap.docs.length };
  } catch (_) { return { unavailable: true }; }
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

async function build(admin, ctx) {
  const { scope, emp, employees, day, dept } = ctx;
  const hdb = hrmFirestore(admin);
  const raw = {
    scope: { kind: scope.kind, template: scope.template, department: dept, tier: scope.tier },
    generatedAt: new Date(ctx.nowMs).toISOString()
  };
  if (emp) raw.me = { id: emp.id, name: emp.name, department: emp.department, designation: emp.designation };
  const ownId = emp ? emp.id : '';
  const mine = scope.kind === 'self';
  const jobs = [
    mine ? myAttendance(admin, day, emp) : teamAttendance(admin, hdb, admin.firestore(), day, scope, employees),
    waiting(hdb, 'attendance_requests', 'waiting', scope, employees, ownId),
    waiting(hdb, 'shift_requests', 'waiting', scope, employees, ownId),
    waiting(hdb, 'leave_requests', 'pending', scope, employees, ownId),
    announcements(hdb, day, scope, dept)
  ];
  const [att, ra, rs, rl, ann] = await Promise.all(jobs);
  raw.attendance = att;
  raw.requests = { attendance: ra, shift: rs, leave: rl };
  raw.announcements = ann;
  if (scope.kind === 'all' || scope.kind === 'ops') {
    const db = admin.firestore();
    const [h, holds, po, cr] = await Promise.all([hiring(hdb), orderHolds(db), poStageTile(db), courierTile(db, day)]);
    raw.hiring = h;
    // ordersLate and qc have no cheap source: marked so the screen can say so instead of showing zero.
    raw.tiles = { orderHolds: holds, ordersLate: { unavailable: true, why: WHY_ORDERS }, poStages: po, qc: { unavailable: true, why: WHY_QC }, courier: cr };
    if (scope.canSeeLoans) {
      const [adv, loans] = await Promise.all([plainCount(hdb, 'advance_requests', 'pending'), plainCount(hdb, 'loan_requests', 'pending')]);
      raw.loans = { advances: adv, loans };
    }
    if (scope.canSeePayroll) raw.payroll = { unavailable: true };   // amounts are not read in phase 1
  }
  return scopeLib.shape(scope.template, raw, scope);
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
    const owner = scopeLib.isOwnerEmail(email) && !acting;

    // previewRole: an owner's review tool. Anyone else's value is simply not looked at.
    let preview = '', previewDept = '';
    if (owner) {
      const r = lc(param(event, 'previewRole'));
      if (r && scopeLib.PREVIEW_ROLES.includes(r)) { preview = r; previewDept = str(param(event, 'previewDepartment'), 60); }
    }
    const key = t.uid + '|' + (acting ? 'a' : '') + '|' + preview + '|' + previewDept;
    const hdb = hrmFirestore(admin);
    // A cached answer is served only after the caller is checked again: the token was verified (and not revoked) above; a non-owner's
    // employee record is read once more and must still be active with the same designation, department, line and username
    // (otherwise the entry is dropped and rebuilt, or the caller is refused). A failed re-check never falls back to the cache.
    const hit = cache.get(key);
    if (hit && nowMs - hit.at < TTL_MS) {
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
      if (preview === 'owner') scope = scopeLib.decideScope(Object.assign(base, { email, isOwner: true }));
      else if (preview === 'ops') scope = scopeLib.decideScope(Object.assign(base, { email: scopeLib.OM_EMAILS[0], tier: 'om', isOm: true }));
      else scope = scopeLib.decideScope(Object.assign(base, { email: 'preview@groovy.op', tier: preview }));
      dept = previewDept;
      if (scope.kind !== 'self') employees = await loadAllEmployees(hdb);
    } else {
      if (acting) console.log('dash-summary acting uid=' + t.uid);
      emp = await loadOwnRecord(hdb, t, email);
      if (!owner && (!emp || emp.status === 'inactive')) return ERR(403, 'No access.');
      const tier = emp ? scopeLib.tierFromDesignation(emp.designation) : 'staff';
      dept = emp ? emp.department : '';
      const wide = owner || tier === 'om' || tier === 'head' || tier === 'lead' || tier === 'cofounder';
      if (wide) employees = await loadAllEmployees(hdb);
      scope = scopeLib.decideScope({ email, tier, department: dept, empId: emp ? emp.id : '', employees, isOwner: owner, isOm: scopeLib.isOmEmail(email) });
      if (scope.kind !== 'all' && scope.kind !== 'ops' && scope.kind !== 'dept') employees = {};
    }
    const body = await build(admin, { scope, emp, employees, day, dept, nowMs });
    if (cache.size >= CACHE_MAX) {
      for (const [k, v] of cache) if (nowMs - v.at >= TTL_MS) cache.delete(k);
      if (cache.size >= CACHE_MAX) cache.clear();
    }
    cache.set(key, { at: nowMs, body, check: !owner && emp ? { empId: emp.id, fp: fingerprint(emp) } : null });
    return srv.json(200, body);
  } catch (e) {
    console.error('dash-summary failed', e && e.code ? e.code : 'error');
    return ERR(500, 'Something went wrong. Try again.');
  }
};

exports.cache = cache;   // tests clear it between callers

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
