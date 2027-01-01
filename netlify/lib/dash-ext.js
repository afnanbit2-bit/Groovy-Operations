// ── Role dashboard: the `ext` cards (Dec 2026, phase 2b) ─────────────────
// Extra cards the screen reads from `model.ext`. Each reuses the app's own calculation, the same rule as netlify/lib/dash-tiles.js:
//   attendance and late trend  js/hrm.js _computeAttendanceRange (the per-day loop; ported: dayTally) with js/hrm-shifts.js,
//                              js/hrm-corrections.js and js/hrm-leave.js REQUIRED here (hshiftLateCutoff, hshiftHolidayOf, hcorrApplyDay, hleaveMap)
//   stock alerts               js/fabric.js fabTrimAlertsCard (_fabAlertLevel, _dsAlertLevel) and js/store.js getStatus / getBalance / _thresholdOf (ported)
//   waiting requests           the lists the HR pages read (attendance_requests, shift_requests, leave_requests, advance_requests, loan_requests)
// tests/dash-ext.test.js runs the ORIGINAL browser functions in a node vm sandbox beside these on the same fixtures. Reads are all bounded.
// Docs: docs/claude/dashboard-scope.md.
'use strict';
const crypto = require('crypto');
const HS = require('../../js/hrm-shifts.js');
const HC = require('../../js/hrm-corrections.js');
// hrm-leave.js reaches two hrm-shifts.js names by bare name (one shared script scope in the browser); node needs them on the global once.
if (typeof global.hshiftPolicy !== 'function') global.hshiftPolicy = HS.hshiftPolicy;
if (typeof global.hshiftHolidayOf !== 'function') global.hshiftHolidayOf = HS.hshiftHolidayOf;
const HL = require('../../js/hrm-leave.js');
const { punchesByUser } = require('./dash-tiles.js');
const { loanVersion } = require('./cmd-loan-approve.js');   // the version token the command `loan.approve` compares; one function, never a copy

const lc = (v) => String(v == null ? '' : v).trim().toLowerCase();
const str = (v, n) => String(v == null ? '' : v).slice(0, n);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ── day helpers ──────────────────────────────────────────────────────────
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
function dayNum(k) {   // _payDayNum (js/hrm.js): NaN for anything that is not a real calendar day
  if (typeof k !== 'string' || !DAY_RE.test(k)) return NaN;
  const [y, m, d] = k.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d), c = new Date(t);
  if (c.getUTCFullYear() !== y || c.getUTCMonth() !== m - 1 || c.getUTCDate() !== d) return NaN;
  return t / 86400000;
}
const addDays = (ymd, n) => new Date((dayNum(ymd) + n) * 86400000).toISOString().slice(0, 10);
const dow = (ymd) => new Date(dayNum(ymd) * 86400000).getUTCDay();   // 0 = Sunday
const dayLabel = (ymd) => (+ymd.slice(8, 10)) + ' ' + MON[+ymd.slice(5, 7) - 1];

// ── attendance and late trend ────────────────────────────────────────────
// The people judged: [{id, department, k40UserId, shiftStart, shiftEnd, joinDate}]. `all` (every active person) decides which join date is the
// seeded placeholder (_provisionalJoinDateValue: a date shared by 5 or more people), the same rule js/hrm.js uses.
function joinFromMap(emps, all) {
  const counts = {};
  (all || emps).forEach((e) => { if (e.joinDate) counts[e.joinDate] = (counts[e.joinDate] || 0) + 1; });
  let seed = null, n = 0;
  Object.keys(counts).forEach((d) => { if (counts[d] > n) { seed = d; n = counts[d]; } });
  if (n < 5) seed = null;
  const out = {};
  emps.forEach((e) => {
    const bad = isNaN(dayNum(e.joinDate));
    const provisional = !e.joinDate || (seed != null && e.joinDate === seed);   // _isProvisionalJoinDate
    out[e.id] = (typeof e.joinDate === 'string' && !bad && !provisional) ? e.joinDate : '';
  });
  return out;
}

// Everything the per-day rule needs besides the day's punches. input: {policies (hrm_policies/main data, {} when absent), deptDoc, shiftRequests
// (approved rows), corrections (rows of the whole range), leaveRows (leave_requests rows, any status)}.
function prepare(input) {
  const i = input || {};
  const rawPolicies = i.policies && typeof i.policies === 'object' ? i.policies : {};
  const policies = rawPolicies.deptShifts !== undefined ? rawPolicies : Object.assign({}, rawPolicies, { deptShifts: i.deptDoc || null });
  const pol = HS.hshiftPolicy(policies);
  const lpol = HL.hleavePolicy(rawPolicies);
  return {
    pol, lpol,
    reqs: Array.isArray(i.shiftRequests) ? i.shiftRequests : [],
    corrMap: HC.hcorrMap(i.corrections || []),
    hasCorr: (i.corrections || []).length > 0,
    leaveRows: Array.isArray(i.leaveRows) ? i.leaveRows : []
  };
}

// One day, the loop inside _computeAttendanceRange (js/hrm.js): who is present, who is late, who is absent. A person with no clock id, or before
// their real join date, is not applicable. Present = any punch (or a day marked present by hand); an unpaid day is absent; a day on approved leave with
// no punch is not an absence (a half day is half); nothing is judged late on leave or on a day corrected as present. Sundays and public holidays
// carry no absence (and are not drawn: `working` is false). Returns {working, present, late, absent, lateIds, lateByDept, anyPunch}.
function dayTally(ctx, day, rawDay, emps, joinFrom) {
  const isSunday = dow(day) === 0;
  const isHoliday = !!(HS.hshiftActiveOn(ctx.pol, day) && HS.hshiftHolidayOf(ctx.pol, day));
  const withId = emps.map((e) => Object.assign({ _id: e.id }, e));
  const cd = ctx.hasCorr ? HC.hcorrApplyDay(rawDay || null, day, ctx.corrMap, withId) : { data: rawDay || null, flags: {} };
  const flags = cd.flags || {};
  const users = punchesByUser(cd.data);
  const leaveMap = HL.hleaveMap(ctx.leaveRows, day, day);
  const leaveOn = HL.hleaveActiveOn(ctx.lpol, day);
  const out = { working: !isSunday && !isHoliday, present: 0, late: 0, absent: 0, lateIds: [], lateByDept: {}, anyPunch: false };
  withId.forEach((e) => {
    const k40 = String(e.k40UserId == null ? '' : e.k40UserId).trim();
    if (!k40) return;
    if (joinFrom && joinFrom[e.id] && day < joinFrom[e.id]) return;
    const u = users[k40];
    const hasAnyPunch = !!(u && Array.isArray(u.punches) && u.punches.length > 0);
    const fl = flags[k40] || null;
    const lv = leaveOn && leaveMap[e.id] && leaveMap[e.id][day] ? leaveMap[e.id][day] : null;
    if (fl && fl.unpaid) {
      if (hasAnyPunch) out.anyPunch = true;
      if (out.working) out.absent++;
    } else if (hasAnyPunch || (fl && fl.present)) {
      out.anyPunch = true;
      out.present++;
      const judge = !(fl && fl.noJudge) && !lv;
      if (judge && u && u.firstIn && u.firstIn.time) {
        const cut = HS.hshiftLateCutoff(e, day, ctx.pol, ctx.reqs);
        if (cut && u.firstIn.time > cut) {
          out.late++; out.lateIds.push(e.id);
          const d = str(e.department, 60) || 'No department';
          out.lateByDept[d] = (out.lateByDept[d] || 0) + 1;
        }
      }
    } else if (out.working) {
      if (lv) { if (lv.half) out.absent += 0.5; } else out.absent++;
    }
  });
  return out;
}

const leaveActiveOn = (policies, day) => HL.hleaveActiveOn(HL.hleavePolicy(policies || {}), day);   // the app's own test for "is leave in force that day"

// The last `n` working days up to and including `today` (Sundays and public holidays skipped), oldest first. A holiday needs shift templates in force.
function workingDays(ctx, today, n) {
  const out = [];
  for (let d = today, guard = 0; out.length < n && guard < 60; d = addDays(d, -1), guard++) {
    if (dow(d) === 0) continue;
    if (HS.hshiftActiveOn(ctx.pol, d) && HS.hshiftHolidayOf(ctx.pol, d)) continue;
    out.unshift(d);
  }
  return out;
}

// rawByDay: {day: attendance/{day} as RTDB gives it, or null for a quiet day}; a day missing from it (its read failed) is left out, never drawn as zero.
// A past working day on which nobody punched is also left out: the app itself reports that as "no punches", an outage or a missed upload, not as 0 in.
// Returns {attendance14: [{d, in, exp}], late14: [{d, total, split}]}, oldest first.
function trend(input) {
  const i = input || {};
  const ctx = prepare(i);
  const emps = i.employees || [];
  const joinFrom = joinFromMap(emps, i.allEmployees);
  const attendance14 = [], late14 = [];
  (i.days || []).forEach((day) => {
    if (!Object.prototype.hasOwnProperty.call(i.rawByDay || {}, day)) return;
    const t = dayTally(ctx, day, i.rawByDay[day], emps, joinFrom);
    if (!t.working) return;
    if (!t.anyPunch && day < i.today) return;
    const exp = Math.round((t.present + t.absent) * 10) / 10;
    attendance14.push({ d: dayLabel(day), in: t.present, exp });
    const keys = Object.keys(t.lateByDept).sort((a, b) => t.lateByDept[b] - t.lateByDept[a] || a.localeCompare(b));
    const split = {};
    keys.slice(0, 4).forEach((k) => { split[k] = t.lateByDept[k]; });
    const rest = keys.slice(4).reduce((s, k) => s + t.lateByDept[k], 0);
    if (rest) split['Other departments'] = rest;
    late14.push({ d: dayLabel(day), total: t.late, split });
  });
  return { attendance14, late14 };
}

// ── stock alerts ─────────────────────────────────────────────────────────
// Ported 1:1 from js/fabric.js (_fabAlertCfg, _fabAlertLevel, _dsAlertLevel, the lists of fabTrimAlertsCard) and js/store.js (getBalance, _thresholdOf, getStatus).
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };   // _storeNum is the same guard
function fabAlertLevel(s) {
  const w = (s && s.totalWeight) || 0, t = (s && s.thresholds) || {};
  const t1 = Number(t.t1) || 50, t2 = Number(t.t2) || 25, t3 = Number(t.t3) || 10;
  if (w <= 0) return 'Out of stock';
  if (w <= t3) return 'Critical';
  if (w <= t2) return 'Very low';
  if (w <= t1) return 'Low';
  return 'OK';
}
function dsAlertLevel(d) {
  const bal = d.balance || 0, t = Number(d.threshold) || 0;
  if (bal <= 0) return 'Out';
  if (t > 0 && bal <= t) return 'Low';
  return 'OK';
}
// The Store's own rule, from the one shared core (js/gvd-core.js, what js/store.js shows): no copy here, so the default threshold cannot drift.
const GVD = require('../../js/gvd-core.js');
const storeBalance = (item) => GVD.gvdBalance(item);
const storeThreshold = (item) => GVD.gvdThresholdOf(item);
const storeStatus = (item) => GVD.gvdStockStatus(item);
const STOCK_CAP = 24;
// input: {fabrics: fabric_inventory rows, drawstrings: fabric_drawstrings rows, items: store_items rows}. Lists only what is low or out, worst first.
function stockAlerts(input) {
  const i = input || {};
  const rows = [];
  (i.fabrics || []).filter((s) => /rib/i.test(s.fabType || '')).forEach((s) => {
    const lvl = fabAlertLevel(s);
    if (lvl === 'OK') return;
    const t = (s.thresholds) || {};
    rows.push({ n: str((s.fabType || '') + ' ' + (s.color || ''), 60).trim(), left: Math.max(0, Math.round((s.totalWeight || 0) * 10) / 10), of: Number(t.t1) || 50, u: str(s.unit || 'kg', 12), tone: (lvl === 'Out of stock' || lvl === 'Critical') ? 'bad' : 'wait' });
  });
  (i.drawstrings || []).forEach((d) => {
    const lvl = dsAlertLevel(d);
    if (lvl === 'OK') return;
    rows.push({ n: str('Drawstring ' + (d.color || ''), 60).trim(), left: Math.max(0, Math.round((d.balance || 0) * 10) / 10), of: Number(d.threshold) || 0, u: 'm', tone: lvl === 'Out' ? 'bad' : 'wait' });
  });
  (i.items || []).forEach((it) => {
    const st = storeStatus(it);
    if (st === 'green') return;
    rows.push({ n: str(it.name || it.code || 'Item', 60), left: storeBalance(it), of: num(storeThreshold(it)), u: str(it.unit || 'pcs', 12), tone: st === 'red' ? 'bad' : 'wait' });
  });
  rows.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === 'bad' ? -1 : 1) || (a.of ? a.left / a.of : 0) - (b.of ? b.left / b.of : 0) || a.n.localeCompare(b.n));
  return rows.slice(0, STOCK_CAP);
}

// ── waiting requests ─────────────────────────────────────────────────────
const TYPE_ORDER = ['leave', 'attendance', 'shift', 'advance', 'loan', 'loanRequest'];
const capital = (s) => { const t = str(s, 24).trim(); return t ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : ''; };
const pkr = (n) => 'PKR ' + Math.round(Number(n) || 0).toLocaleString('en-US');
const dayRange = (a, b) => (!b || b === a) ? dayLabel(a) : dayLabel(a) + ' to ' + dayLabel(b);
const okDay = (v) => typeof v === 'string' && !isNaN(dayNum(v));

function ageText(createdMs, nowMs) {
  const t = Number(createdMs);
  if (!Number.isFinite(t) || t <= 0) return '';
  const min = Math.max(0, Math.floor((nowMs - t) / 60000));
  if (min < 60) return (min < 1 ? 'Just now' : min + ' min ago');
  const h = Math.floor(min / 60);
  if (h < 24) return h + 'h ago';
  const d = Math.floor(h / 24);
  return d === 1 ? 'Yesterday' : d + ' days ago';
}
// An id that carries the employee's id (the loan request document IS the employee id) is replaced by a short hash, so no item ever holds an employee id.
function safeId(type, docId, empId) {
  const id = String(docId == null ? '' : docId), e = String(empId == null ? '' : empId);
  const leaks = !id || (e && (id === e || lc(id).indexOf(lc(e)) >= 0)) || type === 'loan' || type === 'loanRequest';
  return type + ':' + (leaks ? 'h' + crypto.createHash('sha256').update(type + '|' + id).digest('hex').slice(0, 12) : id.slice(0, 40));
}
const SHIFT_NAME = { office: 'Office', stitching: 'Stitching', cutting: 'Cutting', fulfilment: 'Fulfilment', quality_check: 'Quality Check' };

// One stored request -> one display item, or null when it is not of that kind. Only these fields leave: no employee id, no free-text reason, no note.
// A pay amount (advance, loan) is part of the text only when `canSeeLoans`, and those two kinds are never built otherwise.
function requestItem(type, id, r, who, dept, approver, nowMs, canSeeLoans, approveDocId) {
  if (!r || typeof r !== 'object') return null;
  let text = '', at = r.createdAt;
  if (type === 'leave') {
    const days = Number(r.days) || 0;
    text = capital(r.type) + ' leave, ' + (r.halfDay === true ? 'half day' : days + (days === 1 ? ' day' : ' days')) + (okDay(r.from) ? ', ' + dayRange(r.from, r.to) : '');
  } else if (type === 'attendance') {
    const fix = str(r.fix, 20), time = /^\d{2}:\d{2}$/.test(String(r.time || '')) ? ' ' + r.time : '';
    text = (fix ? fix + time : 'Fix') + ' on ' + (okDay(r.day) ? dayLabel(r.day) : 'a past day');
  } else if (type === 'shift') {
    text = (SHIFT_NAME[r.shift] || capital(r.shift) || 'Other') + ' shift' + (okDay(r.fromDate) ? ', ' + dayRange(r.fromDate, r.toDate) : '');
  } else if (type === 'advance') {
    if (!canSeeLoans) return null;
    text = 'Advance of ' + pkr(r.amount) + (Number(r.monthDeductionPlan) > 0 ? ', repay over ' + Number(r.monthDeductionPlan) + (Number(r.monthDeductionPlan) === 1 ? ' month' : ' months') : '');
    at = r.requestedAt;
  } else if (type === 'loan' || type === 'loanRequest') {
    // `loan` = a pending `loans` document (what the command decides); `loanRequest` = a worker's own `loan_requests` document (never approvable here).
    if (!canSeeLoans) return null;
    const months = Number(r.totalMonths) > 0 ? Number(r.totalMonths) : Number(r.calcMonths);
    text = (type === 'loan' ? 'Loan' : 'Loan request') + (Number(r.principal) > 0 ? ' of ' + pkr(r.principal) : '') + (months > 0 ? ', ' + months + ' months' : '');
    at = r.requestedAt;
  } else return null;
  const item = { id, type, who: str(who, 80), dept: str(dept, 60), text: str(text, 120), when: ageText(at, nowMs), approver: str(approver, 80), at: Number(at) || 0 };
  // The one-tap Approve of a loan: only when the caller passed the raw `loans` document id (the caller decides who may; see approveDocId in dash-summary.js).
  if (type === 'loan' && approveDocId) { const a = loanApprove(approveDocId, r); if (a) item.approve = a; }
  return item;
}
// A worker's request (`loan_requests`, one document per worker, id = employee id) next to the pending `loans` documents. NOTHING in this repo turns a
// request into a loan, so no link field is KNOWN (hypothesis, unverified; docs/claude/dashboard-scope.md). The safest rule that follows from that: a request
// is listed only when its status is exactly 'pending' AND no pending loan refers to it. A loan refers to it when it names it in one of the id fields below
// (requestId / loanRequestId / sourceRequestId / fromRequest / source, holding the request's document id, its `id` field, or the loan_requests path), or
// (the same person, the same requested figure and the same number of months), so one ask is never counted in both queues. Pure.
const REQ_REF_FIELDS = ['requestId', 'loanRequestId', 'sourceRequestId', 'fromRequest', 'source'];
function loanRequestsLeft(requests, loans) {
  const lo = (loans || []).map((x) => x.r || {});
  const monthsOf = (r) => (Number(r.calcMonths) > 0 ? Number(r.calcMonths) : Number(r.totalMonths) > 0 ? Number(r.totalMonths) : 0);
  return (requests || []).filter((q) => {
    const r = q.r || {};
    if (r.status !== 'pending') return false;
    const ids = [String(q.id), String(r.id == null ? '' : r.id), 'loan_requests/' + q.id].filter((v) => v !== '');
    return !lo.some((l) => {
      if (REQ_REF_FIELDS.some((f) => typeof l[f] === 'string' && ids.indexOf(l[f]) >= 0)) return true;
      return l.status === 'pending' && String(l.employeeId || '') !== '' && String(l.employeeId) === String(r.employeeId)
        && Number(l.principal) > 0 && Number(l.principal) === Number(r.principal) && monthsOf(l) > 0 && monthsOf(l) === monthsOf(r);
    });
  });
}
// What the command `loan.approve` (netlify/lib/cmd-loan-approve.js) needs to be asked: the raw loan id, the requested figure exactly as the command
// compares it (a whole number of rupees), and the version token of the loan as it stands now. Null when the command could not accept it anyway
// (not pending, an id it refuses, a request with no calculated figures, a figure that is not a whole number): such a row keeps the Review link.
function loanApprove(docId, r) {
  const id = String(docId == null ? '' : docId);
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !r || typeof r !== 'object') return null;
  if (r.status !== 'pending' || !Number.isSafeInteger(r.principal) || r.principal < 1 || typeof r.calcMonths !== 'number') return null;
  if (['calcInstallment', 'calcMonths', 'gradeAtApproval'].every((f) => r[f] === undefined || r[f] === null || r[f] === '')) return null;
  return { loanId: id, amount: r.principal, version: loanVersion(r) };
}
// Newest first, at most `limit` per kind; the sort key `at` is dropped (the caller sees the order, not the stamp).
function requestList(items, limit) {
  const byType = {};
  items.filter(Boolean).forEach((x) => { (byType[x.type] = byType[x.type] || []).push(x); });
  const out = [];
  Object.keys(byType).forEach((t) => { out.push.apply(out, byType[t].sort((a, b) => b.at - a.at).slice(0, limit)); });
  out.sort((a, b) => b.at - a.at || TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type));
  return out.map((x) => { const c = Object.assign({}, x); delete c.at; return c; });
}
// Approver lines. Leave: the approvers list of the leave policy (hleaveApproversOf, a list in the policy DATA; 'owners' = the Owner role). Everything else: the
// roles that decide those requests (Owner and Operations Manager, ROLE_ROWS.loans in dash-scope.js), written as the role table's labels, never as people.
const cap1 = (s) => { const t = str(s, 40).trim(); return t ? t.charAt(0).toUpperCase() + t.slice(1) : ''; };
function names(list) {
  const n = list.map(cap1);
  return n.length <= 1 ? n.join('') : n.slice(0, -1).join(', ') + ' or ' + n[n.length - 1];
}
function approverLines(leaveApproversRaw, ownerUsers, payUsers) {
  const list = HL.hleaveApproversOf(leaveApproversRaw);
  const flat = [];
  list.forEach((a) => { if (a === 'owners') ownerUsers.forEach((u) => flat.push(u)); else flat.push(a); });
  const uniq = flat.filter((x, k) => flat.indexOf(x) === k);
  return { leave: 'Approver: ' + names(uniq), other: 'Approver: ' + names(payUsers) };
}

module.exports = {
  dayNum, addDays, dayLabel, leaveActiveOn, joinFromMap, prepare, dayTally, workingDays, trend,
  fabAlertLevel, dsAlertLevel, storeBalance, storeThreshold, storeStatus, stockAlerts, STOCK_CAP,
  requestItem, loanApprove, loanRequestsLeft, requestList, ageText, safeId, approverLines, TYPE_ORDER
};
