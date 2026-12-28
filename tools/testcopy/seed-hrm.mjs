// tools/testcopy/seed-hrm.mjs: the HRM portal's depth. Takes the portal's own invented dev fixtures (seed-data/hrm-fixtures.json, made by
// gen-hrm-fixtures.mjs from hrm-portal/src/data/devFixtures.ts), maps their invented people onto the seed's ten employees, moves every date to the
// seed day, and switches on every policy flag the portal hides features behind (leave, exit, overtime, shift templates, ...).
import fs from 'node:fs';
import path from 'node:path';
import { HERE } from './lib.mjs';

const DAY = 864e5;
export function loadHrmFixtures() { return JSON.parse(fs.readFileSync(path.join(HERE, 'seed-data', 'hrm-fixtures.json'), 'utf8')); }

// fixture person -> index of the seed employee (EMP order in seed.mjs). 0038/0040 are the fixture's boss and head: given to the two seed incharges.
const MAP = { 'EMP-0038': 6, 'EMP-0040': 7, 'EMP-0042': 0, 'EMP-0043': 1, 'EMP-0044': 2, 'EMP-0045': 3, 'EMP-0046': 4 };
const SKIP = new Set(['employees', 'user_profiles', 'staff_directory', 'payslips', 'user_accounts', 'hrm_policies', 'hrm_public', 'loan_requests', 'increment_logs']);
export const POLICY_FLAGS_ON = ['leaveActive', 'leaveAutoDeduct', 'exitActive', 'overtimeActive', 'shiftTemplatesActive', 'lateCutoffActive', 'deductionCapOn'];

export function buildHrm(h) {
  const { EMP, empId, SEED_NOW, ms, dayStr } = h;
  const fx = loadHrmFixtures(), col = fx.collections;
  const shiftDays = Math.round((SEED_NOW - Date.parse(fx.anchor)) / DAY);
  const idx = id => (id in MAP ? MAP[id] : (Number(String(id).replace(/\D/g, '')) || 0) % 10);
  const repl = [];   // [from, to], longest first
  const old = col.employees || {};
  for (const [id, e] of Object.entries(old)) {
    const i = idx(id), me = EMP[i];
    repl.push([id, empId(i)], [e.name, me[0]], [e.username, me[1]]);
  }
  repl.push(['dev-worker', EMP[0][1]], ['dev-owner', 'afnan'], ['dev-manager', 'mustafa'], ['Imran Sheikh', 'Afnan'], ['Bilal Khan', 'Mustafa']);
  repl.sort((a, b) => String(b[0]).length - String(a[0]).length);
  const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(repl.filter(r => r[0]).map(r => esc(r[0])).join('|'), 'g'), to = new Map(repl);
  const dayRe = /\b(20\d\d)-(\d\d)-(\d\d)\b/g;
  const shiftStr = s => shiftDays ? s.replace(dayRe, (m, y, mo, d) => new Date(Date.UTC(+y, +mo - 1, +d) + shiftDays * DAY).toISOString().slice(0, 10)) : s;
  const conv = v => {
    if (typeof v === 'string') return shiftStr(v.replace(re, m => to.get(m)));
    if (typeof v === 'number') return v > 1.6e12 && v < 2.1e12 ? v + shiftDays * DAY : v;
    if (Array.isArray(v)) return v.map(conv);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [conv(k), conv(x)]));
    return v;
  };
  const out = {};
  for (const [c, docs] of Object.entries(col)) if (!SKIP.has(c)) out[c] = conv(docs);
  // payslips: the fixtures' unpaid November ones (approved / draft, pay day already past) so Payroll has people due; the base seed's paid slip of the same person and month is dropped (_dropSlips)
  const slips = conv(col.payslips || {});
  out.payslips = Object.fromEntries(Object.entries(slips).filter(([k, v]) => /^monthly_/.test(k) && v.status !== 'paid'));
  out._dropSlips = Object.values(out.payslips).map(v => v.employeeId + '_' + v.month);
  // an exit still in its notice period, so Exits has an open case (the fixture's own is closed): copy of the shape the portal writes
  const ex = Object.values(out.employee_exits || {})[0];
  if (ex) { const who = 9; out.employee_exits[empId(who)] = Object.assign({}, ex, { employeeId: empId(who), employeeName: EMP[who][0], employeeUsername: EMP[who][1], type: 'resignation', status: 'notice', noticeGivenDate: dayStr(-10), lastWorkingDay: dayStr(20), reason: 'Invented: moving city.',
    checklist: ex.checklist.map(c => Object.assign({}, c, { done: false, by: '', byName: '', at: 0 })), settlement: {}, createdAt: ms(-10), updatedAt: ms(-9), rev: 2 }); }
  // keep the fixtures' own keys readable, but a bell notice is for the seed's role names
  // policy: the seed's own, plus everything the fixture sets, plus every flag ON
  const pol = conv((col.hrm_policies || {}).main || {});
  out.hrm_policies = { main: Object.assign({ workingDaysPerMonth: 26, lateAfter: '09:15' }, pol, Object.fromEntries(POLICY_FLAGS_ON.map(k => [k, true])), { overtimeFrom: dayStr(-14), otThresholdMinutes: 30, otRoundMinutes: 15, exitNoticeDays: 30, leaveDaysAnnual: 14, leaveDaysCasual: 10, leaveDaysSick: 8, updatedAt: ms(-5), updatedBy: 'afnan' }) };
  out.hrm_public = conv(col.hrm_public || {});
  out.hrm_policy_public = Object.assign({}, out.hrm_policy_public, { main: { workingDaysPerMonth: 26, lateAfter: '09:15', updatedAt: ms(-60) } });
  out.policy_change_log = Object.assign({}, out.policy_change_log, {
    pcl1: { id: 'pcl1', policyKey: 'leaveActive', oldValue: false, newValue: true, changedBy: 'afnan', changedAt: ms(-5), reason: 'Test copy: every switch on', affectedEmployees: 10, notificationsSent: [] },
    pcl2: { id: 'pcl2', policyKey: 'overtimeActive', oldValue: false, newValue: true, changedBy: 'afnan', changedAt: ms(-5), reason: 'Test copy: every switch on', affectedEmployees: 10, notificationsSent: [] },
    pcl3: { id: 'pcl3', policyKey: 'lateGraceMinutes', oldValue: 15, newValue: 30, changedBy: 'mustafa', changedAt: ms(-20), reason: 'Invented change', affectedEmployees: 10, notificationsSent: [] } });
  // the signed-up worker's own records: a leave request, a pending loan request, a payslip are in the base seed already; add a loan request by them
  out.loan_requests = {};
  // people pickers: departments (settings/hrm_departments lives in the DEFAULT database only)
  // sign-up requests (written by the signup-* functions only; default database)
  const su = (n, name, status, extra) => Object.assign({ name, machineId: String(600 + n), cnicLast6: '00000' + n, mobile: '030000010' + n, status, createdAt: ms(-n), personKey: 'tc-person-' + n, ipKey: 'tc-ip-' + n, flags: [] }, extra || {});
  out.signup_requests = { su1: su(1, 'Naeem Sample', 'pending'), su2: su(2, 'Owais Demo', 'pending', { flags: ['name_close_to_existing'] }), su3: su(3, 'Pervaiz Mock', 'approved', { decidedBy: 'mustafa', decidedAt: ms(-2) }) };
  out._settings = { hrm_departments: { names: [...new Set(EMP.map(e => e[3]))].concat(['Management', 'E-Commerce', 'Embroidery']), updatedAt: ms(-30), updatedBy: 'afnan' } };
  // reports-to chain so the org chart and My Team show a hierarchy (employees and the worker's profile)
  out._reportsTo = { 0: 6, 1: 7, 2: 6, 3: 6, 4: 7, 5: 7, 6: 7, 8: 7, 9: 7 };
  // the pay rates of the fixtures are per person: keep them (mapped)
  return out;
}
