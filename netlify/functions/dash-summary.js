// ── Role dashboard summary (Dec 2026), phase 1: data only, no screen yet ──
// GET or POST with `Authorization: Bearer <Firebase ID token>`. Returns ONE JSON the caller's scope may see; the rules live in
// netlify/lib/dash-scope.js and are explained in docs/claude/dashboard-scope.md.
//   WHO: only from the verified token. Query and body fields that try to set scope, empId or department are never read.
//        An act-as token counts as the employee being acted as. `previewRole` (+ optional `previewDepartment`) is honoured ONLY
//        for a verified owner who is not acting, and every use is logged (uid and role, nothing else).
//   WHAT: the response is built key by key from a per-template allow-list (dash-scope.shape). Pay and loan blocks need the same
//        email check the rules use AND an owner / Operations Manager designation.
//   ERRORS: 401 no or bad token, 403 no active employee record (non-owners), 405 other methods, 500 a generic message.
//   CACHE: in memory, about 2 minutes, per verified uid (+ acting + preview), never shared between callers.
'use strict';
const srv = require('../lib/signup-server.js');
const actas = require('../lib/actas-core.js');
const scopeLib = require('../lib/dash-scope.js');
const { hrmFirestore } = require('../lib/hrm-firestore.js');

const RTDB_URL = 'https://groovy-gatepass-default-rtdb.firebaseio.com';   // same instance as netlify/functions/iclock.js
const TTL_MS = 2 * 60 * 1000;
const CACHE_MAX = 300;
const EMP_LIMIT = 600;
const REQ_LIMIT = 300;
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
    reportsTo: typeof e.reportsTo === 'string' ? e.reportsTo : ''
  };
}
async function loadOwnRecord(hrm, t, email) {
  const claim = typeof t.empId === 'string' && t.empId && t.empId.indexOf('/') < 0 ? t.empId : '';
  if (claim) {
    const s = await hrm.collection('employees').doc(claim).get();
    if (s.exists) return empRow(s.id || claim, s.data() || {});
  }
  const m = /^([a-z0-9._]{1,40})@groovy\.op$/.exec(email);
  if (!m) return null;
  const q = await hrm.collection('employees').where('username', '==', m[1]).limit(2).get();
  if (!q.docs.length) return null;
  return empRow(q.docs[0].id, q.docs[0].data() || {});
}
async function loadAllEmployees(hrm) {
  let q = hrm.collection('employees');
  if (typeof q.select === 'function') q = q.select('name', 'department', 'designation', 'status', 'username', 'k40UserId', 'reportsTo');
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
async function teamAttendance(admin, day, scope, employees) {
  try {
    const data = (await rtdbRead(admin, 'attendance/' + day)) || {};
    const people = [];
    Object.keys(employees).forEach((id) => {
      const e = employees[id];
      if (!scopeLib.inScope(scope, e)) return;
      const p = e.k40UserId && data[e.k40UserId] ? punchSummary(data[e.k40UserId]) : { state: 'notIn', firstIn: '', lastPunch: '' };
      people.push({ id, name: e.name, department: e.department, designation: e.designation, state: p.state, firstIn: p.firstIn, lastPunch: p.lastPunch });
    });
    people.sort((a, b) => a.name.localeCompare(b.name));
    const n = (s) => people.filter((p) => p.state === s).length;
    return { day, total: people.length, in: n('in'), out: n('out'), notIn: n('notIn'), people };
  } catch (_) { return { unavailable: true }; }
}
async function myAttendance(admin, day, emp) {
  if (!emp || !emp.k40UserId || !/^[A-Za-z0-9_-]{1,32}$/.test(emp.k40UserId)) return { unavailable: true };
  try {
    return { day, mine: punchSummary(await rtdbRead(admin, 'attendance/' + day + '/' + emp.k40UserId)) };
  } catch (_) { return { unavailable: true }; }
}

// Waiting requests: team callers get the count inside their scope, own-scope callers only their own.
async function waiting(hrm, coll, status, scope, employees, ownId) {
  try {
    let q = hrm.collection(coll).where('status', '==', status);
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
async function plainCount(hrm, coll, status) {
  try {
    const snap = await hrm.collection(coll).where('status', '==', status).limit(REQ_LIMIT).get();
    return snap.docs.length >= REQ_LIMIT ? { count: snap.docs.length, truncated: true } : { count: snap.docs.length };
  } catch (_) { return { unavailable: true }; }
}
async function announcements(hrm, day, scope, dept) {
  try {
    const snap = await hrm.collection('announcements').orderBy('createdAt', 'desc').limit(20).get();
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
async function hiring(hrm) {
  try {
    const snap = await hrm.collection('job_openings').where('status', '==', 'Open').limit(50).get();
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

async function build(admin, ctx) {
  const { scope, emp, employees, day, dept } = ctx;
  const hrm = hrmFirestore(admin);
  const raw = {
    scope: { kind: scope.kind, template: scope.template, department: dept, tier: scope.tier },
    generatedAt: new Date(ctx.nowMs).toISOString()
  };
  if (emp) raw.me = { id: emp.id, name: emp.name, department: emp.department, designation: emp.designation };
  const ownId = emp ? emp.id : '';
  const mine = scope.kind === 'self';
  const jobs = [
    mine ? myAttendance(admin, day, emp) : teamAttendance(admin, day, scope, employees),
    waiting(hrm, 'attendance_requests', 'waiting', scope, employees, ownId),
    waiting(hrm, 'shift_requests', 'waiting', scope, employees, ownId),
    waiting(hrm, 'leave_requests', 'pending', scope, employees, ownId),
    announcements(hrm, day, scope, dept)
  ];
  const [att, ra, rs, rl, ann] = await Promise.all(jobs);
  raw.attendance = att;
  raw.requests = { attendance: ra, shift: rs, leave: rl };
  raw.announcements = ann;
  if (scope.kind === 'all' || scope.kind === 'ops') {
    const [h, holds] = await Promise.all([hiring(hrm), orderHolds(admin.firestore())]);
    raw.hiring = h;
    // Not read from a cheap rollup yet: marked so the screen can say so instead of showing zero.
    raw.tiles = { orderHolds: holds, ordersLate: { unavailable: true }, poStages: { unavailable: true }, qc: { unavailable: true }, courier: { unavailable: true } };
    if (scope.canSeeLoans) {
      const [adv, loans] = await Promise.all([plainCount(hrm, 'advance_requests', 'pending'), plainCount(hrm, 'loans', 'pending')]);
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
    try { t = await admin.auth().verifyIdToken(token); } catch (_) { return ERR(401, 'Sign in again and retry.'); }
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
    const hit = cache.get(key);
    if (hit && nowMs - hit.at < TTL_MS) return srv.json(200, hit.body);

    const hrm = hrmFirestore(admin);
    const day = pktDay(nowMs);
    let scope, emp = null, employees = {}, dept = '';
    if (preview) {
      console.log('dash-summary preview uid=' + t.uid + ' role=' + preview);
      const base = { empId: 'preview', department: previewDept, employees: {} };
      if (preview === 'owner') scope = scopeLib.decideScope(Object.assign(base, { email, isOwner: true }));
      else if (preview === 'ops') scope = scopeLib.decideScope(Object.assign(base, { email: scopeLib.OM_EMAILS[0], tier: 'om', isOm: true }));
      else scope = scopeLib.decideScope(Object.assign(base, { email: 'preview@groovy.op', tier: preview }));
      dept = previewDept;
      if (scope.kind !== 'self') employees = await loadAllEmployees(hrm);
    } else {
      if (acting) console.log('dash-summary acting uid=' + t.uid);
      emp = await loadOwnRecord(hrm, t, email);
      if (!owner && (!emp || emp.status === 'inactive')) return ERR(403, 'No access.');
      const tier = emp ? scopeLib.tierFromDesignation(emp.designation) : 'staff';
      dept = emp ? emp.department : '';
      const wide = owner || tier === 'om' || tier === 'head' || tier === 'lead' || tier === 'cofounder';
      if (wide) employees = await loadAllEmployees(hrm);
      scope = scopeLib.decideScope({ email, tier, department: dept, empId: emp ? emp.id : '', employees, isOwner: owner, isOm: scopeLib.isOmEmail(email) });
      if (scope.kind !== 'all' && scope.kind !== 'ops' && scope.kind !== 'dept') employees = {};
    }
    const body = await build(admin, { scope, emp, employees, day, dept, nowMs });
    if (cache.size >= CACHE_MAX) {
      for (const [k, v] of cache) if (nowMs - v.at >= TTL_MS) cache.delete(k);
      if (cache.size >= CACHE_MAX) cache.clear();
    }
    cache.set(key, { at: nowMs, body });
    return srv.json(200, body);
  } catch (e) {
    console.error('dash-summary failed', e && e.code ? e.code : 'error');
    return ERR(500, 'Something went wrong. Try again.');
  }
};

exports.cache = cache;   // tests clear it between callers

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
