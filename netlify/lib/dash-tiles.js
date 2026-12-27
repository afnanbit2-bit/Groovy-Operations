// ── Role dashboard: tiles (Dec 2026) ─────────────────────────────────────
// Each tile reuses the app's own calculation so the dashboard cannot disagree with the page it summarises:
//   late arrivals  js/hrm-shifts.js hshiftLateCutoff + js/hrm-corrections.js hcorrApplyDay (REQUIRED here, not copied) and the
//                  counting loop of _updateOwnerLiveKPIs in js/hrm.js (ported: lateCount / punchesByUser below)
//   PO stages      renderDashboard in js/embellishments.js (poByStage / activeJobs counts), as Firestore count() queries
//   courier        _fulfillDashboardInject / _fulfillMissedInfo in js/fulfillment.js (ported: courierTile)
// tests/dash-tiles.test.js runs the ORIGINAL browser functions and these on the same fixtures. Reads are all bounded.
// Docs: docs/claude/dashboard-scope.md.
'use strict';
const HS = require('../../js/hrm-shifts.js');
const HC = require('../../js/hrm-corrections.js');

const lc = (v) => String(v == null ? '' : v).trim().toLowerCase();

// ── late arrivals ────────────────────────────────────────────────────────
// _attPunchesByUser (js/hrm.js): per k40 id, punches sorted by `timestamp`, firstIn = first type 'in' else the first punch.
function punchesByUser(dayData) {
  const out = {};
  if (!dayData) return out;
  Object.keys(dayData).forEach((uid) => {
    const punches = Object.values(dayData[uid] || {}).sort((a, b) => String(a.timestamp || '').localeCompare(String(b.timestamp || '')));
    out[String(uid)] = { punches, firstIn: punches.find((p) => p.type === 'in') || punches[0] };
  });
  return out;
}

// input: {day, rawDay (attendance/{day} as RTDB gives it), employees: [{id, department, shiftStart, shiftEnd, k40UserId}] (the people to
// judge), policies (hrm_policies/main data, {} when absent), deptDoc (settings/hrm_departments data or null), shiftRequests (approved
// shift_requests rows), corrections (attendance_corrections rows of the day)}.
// Returns {count, lateIds: [employee id]}. Counting is _updateOwnerLiveKPIs: a day corrected by hand as unpaid / present is not a late
// arrival; a person is late when the first IN is after the shift's late cutoff (a holiday or day off has none).
function lateArrivals(input) {
  const i = input || {};
  const day = i.day;
  const emps = (i.employees || []).map((e) => Object.assign({ _id: e.id }, e));
  const rawPolicies = i.policies && typeof i.policies === 'object' ? i.policies : {};
  // The Departments page's doc rides in the policy (hshiftPolicy: the policy's own deptShifts wins, else the loaded doc).
  const policies = rawPolicies.deptShifts !== undefined ? rawPolicies : Object.assign({}, rawPolicies, { deptShifts: i.deptDoc || null });
  const pol = HS.hshiftPolicy(policies);
  const reqs = Array.isArray(i.shiftRequests) ? i.shiftRequests : [];
  const map = HC.hcorrMap(i.corrections || []);
  const view = HC.hcorrApplyDay(i.rawDay || null, day, map, emps);
  const flags = view.flags || {};
  const byK40 = {};
  emps.forEach((e) => { const k = String(e.k40UserId == null ? '' : e.k40UserId).trim(); if (k) byK40[k] = e; });
  const users = punchesByUser(view.data);
  const lateIds = [];
  Object.keys(users).forEach((uid) => {
    const d = users[uid];
    if (!d.firstIn) return;
    const fl = flags[String(uid)];
    if (fl && (fl.unpaid || fl.noJudge)) return;
    const emp = byK40[String(uid)];
    if (!emp) return;
    const cut = HS.hshiftLateCutoff(emp, day, pol, reqs);
    if (d.firstIn.time && cut && d.firstIn.time > cut) lateIds.push(emp.id);
  });
  return { count: lateIds.length, lateIds };
}

// ── PO stages ────────────────────────────────────────────────────────────
// renderDashboard (js/embellishments.js): cards = pos by currentStage; embellishment cards (owner / manager) = printing_jobs that are
// not cancelled, by currentStage group. Same stage lists as the page.
const EMB_EXEC = ['po_received', 'pp_sample', 'bulk_printing'];
const EMB_QC = ['pp_approval', 'final_qc', 'rework', 'final_qc_post_stitch'];
const PO_STAGE_KEYS = [['cutting', 'cutting'], ['bundling', 'bundling'], ['stitching', 'stitching'], ['washing', 'washing'], ['finalQc', 'qc']];

async function countOf(makeQuery) {   // a factory, so even a query that fails to build is a rejection of THIS promise, never a stray one
  const snap = await makeQuery().count().get();
  const d = snap && typeof snap.data === 'function' ? snap.data() : null;
  const n = d && Number(d.count);
  if (!Number.isFinite(n)) throw new Error('count');
  return n;
}
// db: the default Firestore (pos, printing_jobs live there). Each number is one count() aggregation (billed as 1 read per 1,000 index entries).
async function poStages(db) {
  const out = {};
  const jobs = [];
  PO_STAGE_KEYS.forEach(([key, stage]) => jobs.push(countOf(() => db.collection('pos').where('currentStage', '==', stage)).then((n) => { out[key] = n; })));
  const emb = (key, stages) => jobs.push(Promise.all([
    countOf(() => db.collection('printing_jobs').where('currentStage', 'in', stages)),
    countOf(() => db.collection('printing_jobs').where('currentStage', 'in', stages).where('cancelled', '==', true))
  ]).then(([all, cancelled]) => { out[key] = Math.max(0, all - cancelled); }));   // allPrintingJobs keeps cancelled !== true
  emb('embellishments', EMB_EXEC);
  emb('embellishmentQc', EMB_QC);
  const done = await Promise.allSettled(jobs);   // allSettled: a second failure is never left unhandled
  const bad = done.find((d) => d.status === 'rejected');
  if (bad) throw bad.reason;
  return out;
}

// ── courier ──────────────────────────────────────────────────────────────
// _fulfillDashboardInject: the latest recorded day, its dispatched shipments and return rate (only when returns were recorded that day);
// _fulfillMissedInfo: yesterday (a Sunday steps back one more day) is "missed" when no report exists for it.
const addDays = (ymd, n) => new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) + n * 86400000).toISOString().slice(0, 10);
function courierTile(latest, today, hasReport) {
  let day = addDays(today, -1);
  if (new Date(day + 'T00:00:00Z').getUTCDay() === 0) day = addDays(day, -1);
  const out = { missedDate: day, missed: !hasReport(day) };
  if (latest) {
    const ds = (latest.dispatchedTotal && latest.dispatchedTotal.shipments) || 0;
    out.date = latest.date;
    out.dispatched = ds;
    out.returnRatePct = (latest.returnsRecorded !== false && ds) ? Math.round(100 * ((latest.returnsTotal && latest.returnsTotal.shipments) || 0) / ds) : null;
  }
  return out;
}
// db: default Firestore. Two bounded reads: the newest report, and the report of the missed-check day (the document id is the day).
async function courier(db, today) {
  const q = await db.collection('fulfillment_reports').orderBy('date', 'desc').limit(1).get();
  const latest = q.docs.length ? q.docs[0].data() : null;
  let day = addDays(today, -1);
  if (new Date(day + 'T00:00:00Z').getUTCDay() === 0) day = addDays(day, -1);
  const doc = await db.collection('fulfillment_reports').doc(day).get();
  const t = courierTile(latest, today, () => !!(doc && doc.exists));
  // the app compares against its 400 newest reports; a report older than that for the day just before today cannot exist
  if (t.returnRatePct === null) delete t.returnRatePct;
  return t;
}

module.exports = { lateArrivals, punchesByUser, poStages, courier, courierTile, EMB_EXEC, EMB_QC, PO_STAGE_KEYS };
