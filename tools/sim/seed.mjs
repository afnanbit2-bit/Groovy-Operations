#!/usr/bin/env node
// tools/sim/seed.mjs: seed the LOCAL Firebase emulators with a SYNTHETIC company for the HRM portal rig.
// Safe by construction: refuses to run unless the emulator env vars point at loopback and the project is a demo- one.
// Deterministic: same --seed + --employees + --asof => same people, same punches, same documents.
//
//   node tools/sim/seed.mjs [--employees 2000] [--seed 20261223] [--asof YYYY-MM-DD] [--days 92] [--no-rtdb] [--no-auth]
//
// Everything below is invented: names come from word lists, ids/CNIC/phone/bank numbers are obvious placeholders, salaries are
// random draws inside the policy's grade bands. No real staff data is read or copied from anywhere.
import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const here = dirname(fileURLToPath(import.meta.url))
const OUT = join(here, 'out')

// ---------- args + safety ----------
const argv = process.argv.slice(2)
const arg = (k, d) => {
  const i = argv.indexOf('--' + k)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d
}
const flag = (k) => argv.includes('--' + k)
const N = Math.max(40, parseInt(arg('employees', '2000'), 10))
const SEED = parseInt(arg('seed', '20261223'), 10)
const DAYS = parseInt(arg('days', '92'), 10)
const PROJECT = 'demo-grvy-sim'

const FS_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080'
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099'
const DB_HOST = process.env.FIREBASE_DATABASE_EMULATOR_HOST || '127.0.0.1:9000'
for (const h of [FS_HOST, AUTH_HOST, DB_HOST]) {
  if (!/^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(h)) {
    console.error('REFUSED: emulator host "' + h + '" is not loopback. This seeder only ever talks to local emulators.')
    process.exit(2)
  }
}
process.env.FIRESTORE_EMULATOR_HOST = FS_HOST
process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH_HOST
process.env.FIREBASE_DATABASE_EMULATOR_HOST = DB_HOST
process.env.GCLOUD_PROJECT = PROJECT
for (const k of ['GOOGLE_APPLICATION_CREDENTIALS']) delete process.env[k] // never pick up a real credentials file

const admin = require('firebase-admin')
const { getFirestore } = require('firebase-admin/firestore')
const app = admin.initializeApp({ projectId: PROJECT, databaseURL: 'http://' + DB_HOST + '?ns=' + PROJECT })
const dbDefault = getFirestore(app)
const dbHrm = getFirestore(app, 'hrm-db')
dbDefault.settings({ ignoreUndefinedProperties: true })
dbHrm.settings({ ignoreUndefinedProperties: true })

// The collections the portal routes to hrm-db when its flag is on (hrm-portal/src/data/hrmDb.ts HRM_DB_COLLECTIONS). They are written to BOTH
// databases so the rig runs in either mode (localStorage gv_hrm_db=1 for the named db) without a reseed.
const HRM_COLS = new Set(['employees', 'payslips', 'payroll_runs', 'hrm_policies', 'hrm_policy_public', 'hrm_public', 'leave_adjustments', 'hrm_discounts', 'increment_logs', 'staff_directory',
  'employee_purchases', 'pay_rates', 'piece_paid', 'advance_requests', 'loans', 'policy_change_log', 'attendance_excuses', 'overtime_approvals', 'attendance_corrections',
  'leave_requests', 'employee_exits', 'attendance_requests', 'purchase_prices', 'announcements', 'announcement_reads', 'kiosk_requests', 'shift_requests', 'job_openings',
  'job_applicants', 'interviews', 'onboarding_tasks', 'loan_requests', 'loan_limits'])

// ---------- deterministic RNG ----------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rnd = mulberry32(SEED)
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1))
const pick = (arr) => arr[Math.floor(rnd() * arr.length)]
const chance = (p) => rnd() < p
const wpick = (pairs) => {
  const tot = pairs.reduce((s, p) => s + p[1], 0)
  let r = rnd() * tot
  for (const [v, w] of pairs) if ((r -= w) <= 0) return v
  return pairs[pairs.length - 1][0]
}
const pad = (n, w) => String(n).padStart(w, '0')

// ---------- dates (Karachi, UTC+5, no DST) ----------
const PKT = 5 * 3600000
const nowMs = Date.now()
const pktNow = new Date(nowMs + PKT)
const todayStr = pktNow.toISOString().slice(0, 10)
const ASOF = arg('asof', todayStr)
const asofMs = Date.parse(ASOF + 'T00:00:00Z')
const day = (n) => new Date(asofMs + n * 86400000).toISOString().slice(0, 10)
const dow = (s) => new Date(s + 'T00:00:00Z').getUTCDay()
const atMs = (n, h = 12) => asofMs + n * 86400000 + h * 3600000 - PKT
const hhmm = (min) => pad(Math.floor(min / 60), 2) + ':' + pad(min % 60, 2)
const toMin = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5)

// ---------- names (invented combinations) ----------
const FIRST_M = ['Zubair', 'Rafiq', 'Tariq', 'Imtiaz', 'Sajid', 'Waseem', 'Iqbal', 'Naveed', 'Asif', 'Kashif', 'Danish', 'Omar', 'Bilal', 'Hamza', 'Usman', 'Adnan', 'Faisal', 'Shahid', 'Nadeem', 'Irfan', 'Arslan', 'Junaid', 'Kamran', 'Salman', 'Yasir', 'Zeeshan', 'Rizwan', 'Haider', 'Fahad', 'Imran', 'Atif', 'Babar', 'Dawood', 'Ehsan', 'Farhan', 'Ghulam', 'Hassan', 'Ibrahim', 'Jawad', 'Khalid', 'Luqman', 'Mansoor', 'Noman', 'Owais', 'Qasim', 'Rehan', 'Saad', 'Talha', 'Umar', 'Wasif']
const FIRST_F = ['Nadia', 'Shabana', 'Farah', 'Rukhsana', 'Mehwish', 'Hira', 'Maryam', 'Sana', 'Zainab', 'Ayesha', 'Fatima', 'Saima', 'Bushra', 'Kiran', 'Rabia', 'Sobia', 'Uzma', 'Nimra', 'Amna', 'Iqra', 'Komal', 'Laiba', 'Madiha', 'Noor', 'Palwasha', 'Rida', 'Samina', 'Tahira', 'Urooj', 'Zoya']
const LAST = ['Anwar', 'Perveen', 'Ahmed', 'Kausar', 'Mehmood', 'Hussain', 'Ali', 'Naz', 'Akram', 'Hassan', 'Bibi', 'Tariq', 'Khan', 'Mir', 'Raza', 'Farooq', 'Siddiqui', 'Qureshi', 'Malik', 'Sheikh', 'Butt', 'Chaudhry', 'Awan', 'Baig', 'Dar', 'Gill', 'Javed', 'Lodhi', 'Mughal', 'Niazi', 'Rana', 'Saeed', 'Tahir', 'Yousaf', 'Zaman', 'Abbasi', 'Bhatti', 'Cheema', 'Durrani', 'Ghauri', 'Hashmi', 'Iqbal', 'Jatoi', 'Kayani', 'Lashari', 'Memon', 'Noorani', 'Pasha', 'Rajput', 'Shah']

// ---------- departments ----------
// weight = share of headcount; tpl = shift template key (hrm-portal/src/logic/shifts.ts); desig = designations for workers.
const DEPTS = [
  { name: 'Stitching', tpl: 'stitching', w: 0.28, mgr: 'Stitching Manager', tl: 'Stitching Line Lead', desig: ['Machine Operator', 'Helper', 'Overlock Operator', 'Flatlock Operator'] },
  { name: 'Cutting', tpl: 'cutting', w: 0.09, mgr: 'Cutting Manager', tl: 'Cutting Supervisor', desig: ['Cutter', 'Spreader', 'Marker Assistant'] },
  { name: 'Quality Check', tpl: 'quality_check', w: 0.10, mgr: 'QC Manager', tl: 'QC Team Lead', desig: ['QC Inspector', 'Thread Cutter', 'Checker'] },
  { name: 'Finishing', tpl: 'fulfilment', w: 0.08, mgr: 'Finishing Manager', tl: 'Finishing Lead', desig: ['Presser', 'Folder', 'Finisher'] },
  { name: 'Packing', tpl: 'fulfilment', w: 0.07, mgr: 'Packing Manager', tl: 'Packing Lead', desig: ['Packer', 'Carton Handler', 'Labeller'] },
  { name: 'Fulfilment', tpl: 'fulfilment', w: 0.08, mgr: 'Fulfilment Manager', tl: 'Dispatch Lead', desig: ['Dispatch Associate', 'Picker', 'Returns Handler'] },
  { name: 'Store Room', tpl: 'store_room', w: 0.05, mgr: 'Store Manager', tl: 'Store Supervisor', desig: ['Store Keeper', 'Fabric Handler', 'Loader'] },
  { name: 'Cleaning', tpl: 'cleaning', w: 0.03, mgr: 'Facilities Manager', tl: 'Cleaning Supervisor', desig: ['Cleaner', 'Janitor'] },
  { name: 'Customer Support', tpl: 'office', w: 0.07, mgr: 'Support Manager', tl: 'Support Team Lead', desig: ['Support Agent', 'WhatsApp Agent'] },
  { name: 'E-Commerce', tpl: 'office', w: 0.05, mgr: 'E-Commerce Manager', tl: 'E-Commerce Lead', desig: ['Catalogue Executive', 'Order Desk Executive'] },
  { name: 'Merchandising', tpl: 'office', w: 0.04, mgr: 'Head of Merchandising', tl: 'Senior Merchandiser', desig: ['Merchandiser', 'Assistant Merchandiser'] },
  { name: 'HR & Accounts', tpl: 'office', w: 0.03, mgr: 'Accounts Manager', tl: 'HR Lead', desig: ['Accounts Clerk', 'HR Assistant'] },
]
const MGMT = 'Management'
const HOLIDAYS = [
  { date: '2026-02-05', name: 'Kashmir Solidarity Day' }, { date: '2026-03-21', name: 'Eid al-Fitr' }, { date: '2026-03-23', name: 'Pakistan Day' },
  { date: '2026-05-01', name: 'Labour Day' }, { date: '2026-05-28', name: 'Eid al-Adha' }, { date: '2026-06-26', name: 'Ashura' },
  { date: '2026-08-14', name: 'Independence Day' }, { date: '2026-08-26', name: 'Mawlid (Eid Milad un Nabi)' }, { date: '2026-11-09', name: 'Iqbal Day' },
  { date: '2026-12-25', name: 'Quaid-e-Azam Day' }, { date: '2027-02-05', name: 'Kashmir Solidarity Day' }, { date: '2027-03-23', name: 'Pakistan Day' },
]
const HOLSET = new Set(HOLIDAYS.map((h) => h.date))
const TPL = { // mirrors DEFAULT_TEMPLATES in hrm-portal/src/logic/shifts.ts
  cutting: ['Cutting', '09:00', '19:00'], stitching: ['Stitching', '09:00', '19:00'], quality_check: ['Quality Check', '10:00', '19:00'], fulfilment: ['Fulfilment', '10:00', '19:00'],
  store_room: ['Store Room', '10:00', '19:00'], cleaning: ['Cleaning', '09:00', '18:00'], office: ['Office', '09:00', '17:00'],
}
const tplDoc = ([label, start, end]) => ({ label, start, end, lunchStart: '13:00', lunchMinutes: 60, chai: [{ at: '11:00', minutes: 20 }, { at: '15:00', minutes: 20 }], workDays: [1, 2, 3, 4, 5, 6], graceLate: 30, graceEarly: 0 })
const BAND = { P1: [25000, 35000], P2: [35500, 50000], P3: [50500, 70000], P4: [70500, 100000], P5: [100500, 200000] } // the policy's grade bands
const LOAN_TABLE = { P1: [1.0, 6, 20], P2: [1.5, 9, 20], P3: [2.0, 12, 20], P4: [3.0, 12, 25], P5: [3.0, 12, 25] }
const salary = (g) => Math.round(ri(BAND[g][0], BAND[g][1]) / 500) * 500

// ---------- people ----------
const people = [] // {id, idx, name, username, email, role (claim), portalGroup, dept, desig, grade, boss, status, pay, k40, join, ...}
const usedUser = new Map()
function uniqueUser(first, last) {
  const base = (first + '.' + last).toLowerCase().replace(/[^a-z.]/g, '')
  const n = (usedUser.get(base) || 0) + 1
  usedUser.set(base, n)
  return n === 1 ? base : base + n
}
function mk(o) {
  const idx = people.length + 1
  const id = 'EMP-' + pad(idx, 4)
  const female = o.female ?? chance(0.22)
  const first = o.first || pick(female ? FIRST_F : FIRST_M)
  const last = o.last || pick(LAST)
  const username = o.username || uniqueUser(first, last)
  const p = {
    id, idx, name: o.name || first + ' ' + last, username, email: username + '@groovy.op', claimRole: o.claimRole || 'worker', group: o.group || 'worker',
    dept: o.dept, desig: o.desig, grade: o.grade, boss: o.boss || '', status: o.status || 'active', payType: o.payType || 'fixed',
    basic: o.basic ?? salary(o.grade), k40: String(idx), join: o.join || day(-ri(20, 2600)), tpl: o.tpl || 'office',
  }
  people.push(p)
  return p
}
const own1 = mk({ name: 'Afnan (sim owner)', username: 'afnan', claimRole: 'owner', group: 'owner', dept: MGMT, desig: 'Co-founder', grade: 'P5', basic: 200000, join: '2019-01-07', tpl: 'office' })
const own2 = mk({ name: 'Ammar (sim owner)', username: 'ammar', claimRole: 'owner', group: 'owner', dept: MGMT, desig: 'Co-founder', grade: 'P5', basic: 200000, join: '2019-01-07', tpl: 'office' })
const must = mk({ name: 'Mustafa (sim ops manager)', username: 'mustafa', claimRole: 'manager', group: 'manager', dept: MGMT, desig: 'Operations Manager', grade: 'P5', basic: 150000, join: '2019-06-03', boss: own1.id, tpl: 'office' })
const arf = mk({ name: 'Arfat (sim advisor)', username: 'arfat', claimRole: 'manager', group: 'manager', dept: MGMT, desig: 'Advisory', grade: 'P5', basic: 120000, join: '2020-02-03', tpl: 'office' })

const rest = N - people.length
const shares = DEPTS.map((d) => Math.max(14, Math.round(d.w * rest)))
// fix rounding so the total is exactly N
let diff = rest - shares.reduce((a, b) => a + b, 0)
for (let i = 0; diff !== 0; i = (i + 1) % shares.length) { const s = diff > 0 ? 1 : -1; if (shares[i] + s >= 14) { shares[i] += s; diff -= s } else if (shares.every((x) => x <= 14)) break }
const TEAM = 12
DEPTS.forEach((d, di) => {
  const share = shares[di]
  const mgr = mk({ dept: d.name, desig: d.mgr, grade: chance(0.3) ? 'P5' : 'P4', boss: must.id, group: 'deptManager', tpl: d.tpl, basic: undefined, join: day(-ri(700, 2500)) })
  const nTl = Math.max(1, Math.round((share - 1) / (TEAM + 1)))
  const tls = []
  for (let i = 0; i < nTl; i++) tls.push(mk({ dept: d.name, desig: d.tl, grade: 'P3', boss: mgr.id, group: 'teamLeader', tpl: d.tpl, join: day(-ri(500, 2400)) }))
  const workers = share - 1 - nTl
  for (let i = 0; i < workers; i++) {
    const grade = wpick([['P1', 45], ['P2', 33], ['P3', 15], ['P4', 6], ['P5', 1]])
    const piece = (d.name === 'Stitching' || d.name === 'Cutting') && chance(0.06)
    const p = mk({ dept: d.name, desig: pick(d.desig), grade, boss: tls[i % nTl].id, group: 'worker', tpl: d.tpl, payType: piece ? 'piece' : 'fixed', basic: piece ? 0 : undefined, join: chance(0.12) ? day(-ri(20, 330)) : day(-ri(335, 2600)) })
    p.refIncome = piece ? salary(grade) : 0
  }
})
// ~4% have left (inactive, off payroll); never a manager/owner/TL
for (const p of people) if (p.group === 'worker' && chance(0.04)) { p.status = 'inactive'; p.exitDate = day(-ri(15, 200)) }
const byId = new Map(people.map((p) => [p.id, p]))
const active = people.filter((p) => p.status === 'active')

const fakeCnic = (i) => '00000-' + pad(i * 7919 % 10000000, 7) + '-0'
const fakePhone = (i) => '0300-555' + pad(i % 10000, 4)

function employeeDoc(p) {
  const t = TPL[p.tpl]
  const piece = p.payType === 'piece'
  const advBal = chance(0.04) && !piece ? ri(2, 12) * 1000 : 0
  const loan = chance(0.02) && p.group === 'worker' && !advBal ? { bal: ri(10, 60) * 1000, inst: ri(15, 60) * 100 } : null
  p.advBal = advBal; p.loan = loan
  return {
    name: p.name, username: p.username, designation: p.desig, department: p.dept, joinDate: p.join, k40UserId: p.k40, shiftStart: t[1], shiftEnd: t[2], paygrade: p.grade,
    status: p.status, basicSalary: p.basic, advanceBalance: advBal, loanBalance: loan ? loan.bal : 0, loanMonthlyDeduction: loan ? loan.inst : 0, reportsTo: p.boss,
    phone: fakePhone(p.idx), cnic: fakeCnic(p.idx), bankAccount: 'SIM-' + pad(p.idx, 10), address: 'House ' + ri(1, 300) + ', Sim Colony, Lahore', notes: '',
    payCycle: piece ? 'weekly' : 'monthly', payType: p.payType, onPayroll: p.status === 'active', createdBy: 'sim-seed', createdAt: atMs(-3000), updatedAt: atMs(-30),
    ...(piece ? { referenceIncome: p.refIncome, cutMasterAlias: p.name.split(' ')[0] } : {}),
    ...(p.status === 'inactive' ? { deactivatedReason: 'exit: resignation', exitDate: p.exitDate } : {}),
  }
}

// ---------- writers ----------
const writers = { d: dbDefault.bulkWriter(), h: dbHrm.bulkWriter() }
for (const w of Object.values(writers)) w.onWriteError((e) => { console.error('write failed', e.documentRef.path, e.message); return false })
let writes = 0
const counts = {}
function put(col, id, data) {
  counts[col] = (counts[col] || 0) + 1
  void writers.d.set(dbDefault.collection(col).doc(id), data)
  writes++
  if (HRM_COLS.has(col)) { void writers.h.set(dbHrm.collection(col).doc(id), data); writes++ }
}

// ---------- Firestore content ----------
function seedFirestore() {
  const nowT = Date.now()
  const hol = HOLIDAYS.map((h) => ({ ...h }))
  const policy = {
    // shifts + overtime (hrm-portal/src/logic/policy.ts POLICY_DEFS)
    workingDaysPerMonth: 26, defaultShiftStart: '09:00', defaultShiftEnd: '17:00', lateGraceMinutes: 30, lateCountBeforeAbsent: 3, earlyLeaveCountBeforeAbsent: 3, missingOutCountBeforeAbsent: 3,
    shiftTemplatesActive: true, shiftTemplatesFrom: day(-DAYS - 30), earlyLeaveDeductFrom: day(-30), earlyLeaveMaxMinutes: 240, lateCutoffActive: true, attendanceCountsFrom: day(-DAYS - 30),
    shiftTemplates: Object.fromEntries(Object.entries(TPL).map(([k, v]) => [k, tplDoc(v)])),
    overtimeActive: true, overtimeFrom: day(-60), otThresholdMinutes: 60, otCountFrom: 'afterThreshold', otRoundMinutes: 15, otDailyCapMinutes: 180, otOffDayCapMinutes: 480, otMultiplier: 1, otMinGrade: 'P4', lunchMinutes: 60,
    managerialExemptFromDeductions: true,
    // leave: 10 annual / 8 casual / 6 sick (Ammar's live Policy Engine values, 23 Dec 2026; OT: starts after 60 min = minute 61, 1x, as live)
    leaveActive: true, leaveFrom: day(-DAYS - 30), leaveYearStart: '01-01', leaveDaysAnnual: 10, leaveDaysCasual: 8, leaveDaysSick: 6, leaveAnnualAfterMonths: 12, leaveHalfDayValue: 0.5, leaveHalfDayMonthlyCap: 1,
    leaveAutoDeduct: true, leaveApprovers: 'owners,mustafa', holidays: hol,
    exitActive: true, exitNoticeDays: 30, absentDeductionFormula: 'salary_div_workingdays', autoIncrementActive: false,
    payrollStartDate: day(-DAYS - 30).slice(0, 8) + '01', payDayMonthly: 5, payDayFortnightlyFirst: 15, payDayFortnightlySecond: 5, payDayWeeklyWeekday: 2,
    // payroll policy (hrm-portal/src/logic/ppol.ts PPOL_DEFAULTS): 50% deduction cap, deduction order, grade bands, loan table, discount ladder
    paygrades: Object.fromEntries(Object.entries(BAND).map(([g, [lo, hi]], i) => [g, { label: g, salaryMin: g === 'P1' ? 0 : lo - 499, salaryMax: g === 'P5' ? 999999 : hi, incrementPercent: [8, 10, 12, 15, 20][i], active: false }])),
    loanTable: Object.fromEntries(Object.entries(LOAN_TABLE).map(([g, [m, mo, pct]]) => [g, { maxMultiple: m, maxMonths: mo, maxInstallmentPct: pct, minServiceMonths: { P1: 6, P2: 6, P3: 6, P4: 12, P5: 0 }[g] }])),
    loanRules: { oneActive: true, coolOffDays: 30, interestPct: 0 }, deductionOrder: ['advance', 'loan', 'purchases'], discountLadder: { P1: 10, P2: 15, P3: 20, P4: 25, P5: 25 }, deductionCapOn: true, deductionCapPct: 50,
    updatedAt: nowT, updatedBy: 'sim-seed',
  }
  put('hrm_policies', 'main', policy)
  const leavePub = Object.fromEntries(['leaveActive', 'leaveFrom', 'leaveYearStart', 'leaveDaysAnnual', 'leaveDaysCasual', 'leaveDaysSick', 'leaveHalfDayValue', 'leaveHalfDayMonthlyCap', 'leaveAutoDeduct', 'leaveAnnualAfterMonths'].map((k) => [k, policy[k]]))
  put('hrm_policy_public', 'leave', { ...leavePub, leaveHolidays: [], updatedAt: nowT })
  const mirrorKeys = ['shiftTemplates', 'shiftTemplatesActive', 'shiftTemplatesFrom', 'defaultShiftStart', 'defaultShiftEnd', 'lateGraceMinutes', 'lateCountBeforeAbsent', 'earlyLeaveCountBeforeAbsent', 'missingOutCountBeforeAbsent', 'earlyLeaveDeductFrom', 'earlyLeaveMaxMinutes', 'lateCutoffActive', 'attendanceCountsFrom']
  put('hrm_public', 'shifts', { ...Object.fromEntries(mirrorKeys.map((k) => [k, policy[k]])), updatedAt: nowT, updatedBy: 'sim-seed' })
  put('hrm_public', 'holidays', { holidays: hol, updatedAt: nowT, updatedBy: 'sim-seed' })
  const md = (n) => ({ day: +day(n).slice(8, 10), month: +day(n).slice(5, 7) })
  put('hrm_public', 'birthdays', { items: active.filter((p) => chance(0.004)).slice(0, 12).map((p, i) => ({ name: p.name, ...md(i * 2), department: p.dept })), updatedAt: nowT, updatedBy: 'sim-seed' })
  put('hrm_discounts', 'current', { ladder: policy.discountLadder, updatedAt: nowT, updatedBy: 'afnan' })
  put('settings', 'hrm_departments', {
    names: ['Packing', 'Finishing', 'Merchandising', 'HR & Accounts', MGMT],
    shifts: { Packing: 'fulfilment', Finishing: 'fulfilment', Merchandising: 'office', 'HR & Accounts': 'office', [MGMT]: 'office' }, custom: {}, updatedBy: 'sim-seed', updatedAt: nowT,
  })

  for (const p of people) {
    const e = employeeDoc(p)
    put('employees', p.id, e)
    put('staff_directory', p.id, { employeeId: p.id, name: p.name, department: p.dept, designation: p.desig, grade: p.grade, active: p.status === 'active', updatedAt: nowT, updatedBy: 'sim-seed' })
    const uid = 'sim-' + p.id
    p.uid = uid
    put('user_profiles', uid, { uid, username: p.username, displayName: p.name, jobTitle: p.desig, department: p.dept, about: '', askMe: [], empId: p.id, reportsTo: p.boss, photoUrl: '' })
    if (p.status === 'active') put('user_accounts', uid, { uid, username: p.username, email: p.email, employeeId: p.id, status: 'active', role: p.claimRole, fingerprintAllowed: chance(0.1) })
    if (p.status === 'active' && p.payType === 'fixed') {
      const [mult, months, pct] = LOAN_TABLE[p.grade]
      put('loan_limits', p.id, { employeeId: p.id, grade: p.grade, ok: true, maxAmount: Math.round(p.basic * mult), maxMonths: months, cap: Math.round((p.basic * pct) / 100), interestPct: 0, basisAmount: p.basic, basisKind: 'basicSalary', updatedAt: nowT, updatedBy: 'sim-seed' })
    }
  }

  // leave requests: ~13% of active people
  const lvStatus = () => wpick([['approved', 60], ['pending', 25], ['rejected', 15]])
  const leaveRows = []
  active.filter((p) => chance(0.13)).forEach((p, i) => {
    const type = wpick([['casual', 45], ['sick', 30], ['annual', 25]])
    const from = ri(-75, 25)
    const days = wpick([[1, 60], [2, 25], [3, 15]])
    const status = from + days < -3 ? wpick([['approved', 75], ['rejected', 25]]) : lvStatus()
    const dates = Array.from({ length: days }, (_, k) => day(from + k))
    const decided = status !== 'pending'
    const id = 'lv_' + pad(i + 1, 5)
    const doc = { employeeId: p.id, employeeName: p.name, employeeUsername: p.username, type, from: dates[0], to: dates[days - 1], halfDay: false, days, dates, reason: pick(['Family function.', 'Fever and rest.', 'Travel to hometown.', 'Medical appointment.', 'Personal work.']), status, requestedBy: p.username, requestedByName: p.name, onBehalf: false, createdAt: atMs(Math.min(from, 0) - 3), decidedBy: decided ? 'mustafa' : '', decidedByName: decided ? 'Mustafa' : '', decidedAt: decided ? atMs(Math.min(from, 0) - 2) : 0, note: decided ? (status === 'approved' ? 'Approved.' : 'Not possible this week.') : '', rev: decided ? 2 : 1, edits: [] }
    put('leave_requests', id, doc)
    leaveRows.push({ p, status, dates, type })
  })
  // advances (~3%), loans (those with a balance + a few pending), attendance requests, shift requests
  let ai = 0
  for (const p of active.filter((x) => x.advBal > 0)) {
    ai++
    put('advance_requests', 'adv_' + pad(ai, 4), { id: 'adv_' + pad(ai, 4), employeeId: p.id, employeeName: p.name, amount: p.advBal, reason: 'Family expense.', requestedBy: 'mustafa', requestedAt: atMs(-ri(5, 60)), status: 'approved', approvedBy: 'afnan', approvedAt: atMs(-ri(1, 4)), rejectionReason: '', paidVia: '', paidOn: '', paidBy: '', notes: '', monthDeductionPlan: 2, remainingBalance: p.advBal })
  }
  active.filter((p) => chance(0.01) && p.group === 'worker').forEach((p) => { ai++; put('advance_requests', 'adv_' + pad(ai, 4), { id: 'adv_' + pad(ai, 4), employeeId: p.id, employeeName: p.name, amount: ri(3, 15) * 1000, reason: 'School fees.', requestedBy: 'mustafa', requestedAt: atMs(-ri(0, 3)), status: 'pending', approvedBy: '', approvedAt: 0, rejectionReason: '', paidVia: '', paidOn: '', paidBy: '', notes: '', monthDeductionPlan: 2, remainingBalance: 0 }) })
  let li = 0
  for (const p of active.filter((x) => x.loan)) {
    li++
    const total = p.loan.bal + p.loan.inst * 3, months = Math.ceil(total / p.loan.inst)
    put('loans', 'ln_' + pad(li, 4), { id: 'ln_' + pad(li, 4), employeeId: p.id, employeeName: p.name, status: 'active', reason: 'Medical.', remainingBalance: p.loan.bal, totalAmount: total, principal: total, calcMonths: months, totalMonths: months, calcInstallment: p.loan.inst, monthlyDeduction: p.loan.inst, gradeAtApproval: p.grade, startMonth: day(-90).slice(0, 7), endMonth: day(30 * months - 90).slice(0, 7), approvedAt: atMs(-90), requestedBy: 'mustafa', requestedByName: 'Mustafa', requestedAt: atMs(-95), paymentHistory: [], eligibility: { ok: true, reasons: [] }, override: null, createdVia: 'policy' })
  }
  let qi = 0
  active.filter((p) => chance(0.045)).forEach((p) => {
    qi++
    const status = wpick([['waiting', 40], ['approved', 45], ['rejected', 15]])
    const d = day(-ri(1, 30))
    put('attendance_requests', 'atr_' + pad(qi, 4), { employeeId: p.id, employeeName: p.name, employeeUsername: p.username, day: d, reason: pick(['Machine fault', 'Forgot to punch', 'On duty outside']), fix: pick(['IN', 'OUT', 'Whole day']), time: pick(['09:05', '09:30', '17:30', '']), note: 'Placeholder note for the simulation run.', status, createdAt: atMs(-ri(0, 20)), decidedBy: status === 'waiting' ? '' : 'mustafa', decidedByName: status === 'waiting' ? '' : 'Mustafa', decidedAt: status === 'waiting' ? 0 : atMs(-ri(0, 3)), decisionNote: '' })
  })
  let si = 0
  active.filter((p) => p.group === 'worker' && chance(0.012)).forEach((p) => {
    si++
    const status = wpick([['waiting', 50], ['approved', 40], ['rejected', 10]])
    const from = day(ri(-10, 14))
    put('shift_requests', 'srq_' + pad(si, 4), { employeeId: p.id, employeeName: p.name, department: p.dept, shift: pick(['cutting', 'stitching', 'office']), scope: 'person', customStart: '', customEnd: '', customLunch: 0, fromDate: from, toDate: from, reason: 'Needs a different shift this week.', status, requestedBy: p.username, requestedByName: p.name, createdAt: atMs(-ri(0, 10)), decidedBy: status === 'waiting' ? '' : 'mustafa', decidedByName: status === 'waiting' ? '' : 'Mustafa', decidedAt: status === 'waiting' ? 0 : atMs(-1), decisionNote: '' })
  })
  // HR-side attendance records: corrections, excuses, overtime approvals (ids as the main app builds them)
  active.filter((p) => chance(0.02)).forEach((p) => {
    const d = day(-ri(2, 40))
    put('attendance_corrections', p.id + '_' + d, { employeeId: p.id, employeeName: p.name, date: d, type: 'day_present', ops: [], dayStatus: 'present', reason: 'The machine was down that morning.', status: 'active', by: 'mustafa', byName: 'Mustafa', at: atMs(-1), edits: [] })
  })
  active.filter((p) => chance(0.025)).forEach((p) => {
    const d = day(-ri(2, 40))
    put('attendance_excuses', p.id + '_' + d + '_missingOut', { employeeId: p.id, employeeName: p.name, date: d, kind: 'missingOut', reason: 'machine_fault', by: 'mustafa', byName: 'Mustafa', at: atMs(-1) })
  })
  active.filter((p) => p.group !== 'owner' && ['P1', 'P2', 'P3'].includes(p.grade) && chance(0.03)).forEach((p) => {
    const d = day(-ri(3, 50))
    if (dow(d) === 0) return
    const c = ri(2, 10) * 15
    const status = wpick([['approved', 60], ['rejected', 15], ['pending', 25]])
    put('overtime_approvals', p.id + '_' + d, { employeeId: p.id, employeeName: p.name, date: d, kind: 'weekday', computedMinutes: c, approvedMinutes: status === 'approved' ? c : 0, status, by: 'mustafa', byName: 'Mustafa', at: atMs(-1), edits: [] })
  })
  // exits (a few of the inactive people), announcements, an increment
  inactiveExits()
  put('announcements', 'ann_001', { title: 'Welcome to the simulation', body: 'This is a synthetic announcement for the local rig.', audience: 'all', pinned: true, important: false, postedBy: 'afnan', postedByName: 'Afnan', createdAt: atMs(-5), expiresOn: day(60), expired: false, rev: 1 })
  put('announcements', 'ann_002', { title: 'Eid holidays schedule', body: 'Placeholder text: holiday dates are in the policy.', audience: 'all', pinned: false, important: true, postedBy: 'mustafa', postedByName: 'Mustafa', createdAt: atMs(-12), expiresOn: day(30), expired: false, rev: 1 })
  for (const p of active.filter((x) => x.group === 'teamLeader').slice(0, 5)) put('increment_logs', 'inc_' + p.id, { id: 'inc_' + p.id, employeeId: p.id, employeeName: p.name, oldSalary: p.basic - 4000, newSalary: p.basic, incrementAmount: 4000, incrementPercent: Math.round((4000 / (p.basic - 4000)) * 10000) / 100, paygrade: p.grade, paygradeSuggestedPercent: 12, wasOverridden: false, reason: 'Annual review.', approvedBy: 'Afnan', approvedAt: atMs(-100), effectiveFrom: day(-100), type: 'Annual' })
  return leaveRows
}
function inactiveExits() {
  people.filter((p) => p.status === 'inactive').slice(0, 8).forEach((p) => {
    put('employee_exits', p.id, { employeeId: p.id, employeeName: p.name, employeeUsername: p.username, type: 'resignation', noticeGivenDate: day(-60), lastWorkingDay: p.exitDate, reason: 'Moved to another city.', noticeNote: '', status: 'closed', checklist: ['loans', 'advances', 'store', 'idcard', 'keys', 'other'].map((k) => ({ key: k, label: k, done: true, by: 'afnan', byName: 'Afnan', at: 1, note: '' })), settlement: { state: 'approved', figures: {} }, voidReason: '', createdBy: 'afnan', createdByName: 'Afnan', createdAt: 1, updatedAt: 2, rev: 6, audit: [] })
  })
}

// ---------- the finished payroll cycle (previous full calendar month) ----------
function seedPayroll(absentByEmp) {
  const first = new Date(asofMs)
  const prev = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() - 1, 1))
  const month = prev.toISOString().slice(0, 7)
  const periodStart = month + '-01'
  const periodEnd = new Date(Date.UTC(prev.getUTCFullYear(), prev.getUTCMonth() + 1, 0)).toISOString().slice(0, 10)
  const label = prev.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  const payDay = new Date(Date.UTC(prev.getUTCFullYear(), prev.getUTCMonth() + 1, 5)).toISOString().slice(0, 10)
  const paid = payDay <= todayStr
  let g = 0, d = 0, n = 0, cnt = 0
  for (const p of people) {
    if (p.status !== 'active' || p.payType !== 'fixed') continue
    const rate = Math.round(p.basic / 26)
    const absent = absentByEmp.get(p.id) || 0
    const absentDed = absent * rate
    const adv = Math.min(p.advBal, Math.round(p.basic * 0.5) - absentDed > 0 ? p.advBal : 0)
    const loan = p.loan ? Math.min(p.loan.inst, p.loan.bal) : 0
    const ded = Math.min(absentDed + adv + loan, p.basic)
    const net = p.basic - ded
    put('payslips', `monthly_${periodStart}_${p.id}`, {
      id: `monthly_${periodStart}_${p.id}`, cycle: 'monthly', month, periodStart, periodEnd, periodLabel: label, payDay, payType: 'fixed', workingDays: 26, presentDays: 26 - absent, effectiveAbsentDays: absent, lateDays: 0,
      absentDeduction: absentDed, purchasingDeduction: 0, otherDeductions: 0, createdVia: 'run', createdBy: 'afnan', createdAt: atMs(-10), rev: 2,
      employeeId: p.id, employeeName: p.name, designation: p.desig, department: p.dept, paygrade: p.grade, status: paid ? 'paid' : 'approved', basicSalary: p.basic, monthlyBasic: p.basic, dailyRate: rate, grossSalary: p.basic,
      advanceDeduction: adv, loanDeduction: loan, totalDeductions: ded, netPayable: net, approvedBy: 'afnan', approvedByName: 'Afnan', approvedAt: atMs(-8),
      ...(paid ? { paidOn: payDay, paidBy: 'Afnan', handedOverBy: 'Afnan', paidAt: atMs(-2) } : {}),
    })
    g += p.basic; d += ded; n += net; cnt++
  }
  put('payroll_runs', 'monthly_' + month, { id: 'monthly_' + month, month, cycle: 'monthly', periodStart, periodEnd, periodLabel: label, payDay, status: paid ? 'paid' : 'approved', totalEmployees: cnt, totalGrossSalary: g, totalDeductions: d, totalNetPayable: n, totalAdvanceCleared: 0, totalLoanCleared: 0, createdAt: atMs(-10), createdBy: 'afnan', createdByName: 'Afnan', paidAt: paid ? atMs(-2) : 0, paidBy: paid ? 'Afnan' : '', notes: 'Synthetic cycle from the simulation seed.' })
  return { month, count: cnt }
}

// ---------- attendance (Realtime Database): attendance/{date}/{k40}/{pushId} ----------
async function seedAttendance(leaveRows) {
  const onLeave = new Set()
  for (const r of leaveRows) if (r.status === 'approved') for (const dt of r.dates) onLeave.add(r.p.id + '|' + dt)
  const rtdb = admin.database()
  const absentByEmp = new Map() // previous-month absences, for the payslips
  const prevMonth = new Date(Date.UTC(new Date(asofMs).getUTCFullYear(), new Date(asofMs).getUTCMonth() - 1, 1)).toISOString().slice(0, 7)
  const nowPktMin = pktNow.getUTCHours() * 60 + pktNow.getUTCMinutes()
  let punches = 0, dayCount = 0
  const live = {}
  const lastDay = ASOF > todayStr ? todayStr : ASOF
  for (let n = -DAYS; n <= 0; n++) {
    const date = day(n)
    if (date > lastDay) break
    const dayObj = {}
    const wd = dow(date)
    for (const p of active) {
      if (date < p.join) continue
      const t = TPL[p.tpl]
      if (wd === 0 || HOLSET.has(date)) continue // Sunday / public holiday: nobody punches in the base simulation
      if (onLeave.has(p.id + '|' + date)) continue
      const isToday = date === todayStr
      if (chance(0.045)) { if (date.slice(0, 7) === prevMonth) absentByEmp.set(p.id, (absentByEmp.get(p.id) || 0) + 1); continue } // absent
      const s = toMin(t[1]), e = toMin(t[2])
      const late = chance(0.12)
      const inMin = late ? s + ri(31, 95) : s + ri(-25, 12)
      const recs = {}
      const mk1 = (type, min) => {
        recs[`-Nsim${pad(n + DAYS, 3)}${p.k40}${type[0]}`] = { userId: p.k40, name: p.name, date, time: hhmm(min), type, timestamp: date + 'T' + hhmm(min) + ':00+05:00', synced: true }
        punches++
      }
      if (isToday && inMin > nowPktMin) continue
      mk1('in', inMin)
      if (!(isToday && nowPktMin < e)) {
        if (!chance(0.02)) {
          const early = chance(0.07)
          const ot = !early && chance(0.06) && p.grade !== 'P4' && p.grade !== 'P5'
          const outMin = early ? e - ri(40, 120) : ot ? e + ri(40, 150) : e + ri(-5, 25)
          if (!(isToday && outMin > nowPktMin)) mk1('out', Math.max(inMin + 60, outMin))
        }
      }
      dayObj[p.k40] = recs
      if (isToday) live[p.k40] = { userId: p.k40, name: p.name, status: Object.keys(recs).length > 1 ? 'out' : 'in', lastSeen: date + 'T' + hhmm(inMin) + ':00+05:00', updatedAt: date + 'T' + hhmm(inMin) + ':00+05:00' }
    }
    await rtdb.ref('attendance/' + date).set(dayObj)
    dayCount++
  }
  await rtdb.ref('attendance/live').set(live)
  await rtdb.ref('attendance/_meta').set({ lastSyncAt: new Date(nowMs).toISOString(), lastSyncOk: true, lastError: '', recordsPushed: punches, cursor: 'sim', host: 'sim-rig' })
  return { punches, dayCount, absentByEmp }
}

// ---------- auth ----------
const PASSWORDS = { owner: 'SimOwner#2026', manager: 'SimManager#2026', worker: 'SimWorker#2026' }
async function seedAuth() {
  const auth = admin.auth()
  let done = 0
  const todo = active.slice()
  async function lane() {
    for (;;) {
      const p = todo.shift()
      if (!p) return
      await auth.createUser({ uid: p.uid, email: p.email, password: PASSWORDS[p.claimRole === 'owner' ? 'owner' : p.claimRole === 'manager' ? 'manager' : 'worker'], displayName: p.name, emailVerified: true })
      await auth.setCustomUserClaims(p.uid, { role: p.claimRole, empId: p.id })
      if (++done % 500 === 0) console.log('  auth users', done)
    }
  }
  await Promise.all(Array.from({ length: 16 }, lane))
  return done
}

// ---------- logins.json ----------
function writeLogins() {
  const login = (p, label) => ({ label, email: p.email, username: p.username, password: PASSWORDS[p.claimRole === 'owner' ? 'owner' : p.claimRole === 'manager' ? 'manager' : 'worker'], uid: p.uid, empId: p.id, name: p.name, department: p.dept, designation: p.desig, grade: p.grade, claimRole: p.claimRole, reportsTo: p.boss })
  const first = (g, k = 1) => active.filter((p) => p.group === g).slice(0, k)
  const special = {
    owner: [login(own1, 'owner (rules: isOwner)'), login(own2, 'owner (rules: isOwner)')],
    manager: [login(must, 'Mustafa, operations manager (rules: isManager + isMustafa + HR excuser)'), login(arf, 'Arfat, advisory manager (rules: isManager)')],
    deptManager: first('deptManager', 12).map((p) => login(p, 'department manager (worker role in claims and rules, like Haris QC Manager in the real USER_DEFS; sees their team through reportsTo)')),
    teamLeader: first('teamLeader', 6).map((p) => login(p, 'team leader (worker role)')),
    worker: ['P1', 'P2', 'P3', 'P4', 'P5'].flatMap((g) => active.filter((p) => p.group === 'worker' && p.grade === g && p.payType === 'fixed').slice(0, 2).map((p) => login(p, 'worker ' + g))),
    pieceWorker: active.filter((p) => p.payType === 'piece').slice(0, 2).map((p) => login(p, 'piece-rate worker (weekly)')),
    newJoiner: active.filter((p) => p.group === 'worker' && p.join > day(-300)).slice(0, 2).map((p) => login(p, 'joined < 12 months ago (annual leave not yet earned)')),
  }
  const doc = {
    note: 'SYNTHETIC. Emulator only (project ' + PROJECT + '). One password per role.',
    project: PROJECT, passwords: PASSWORDS, asof: ASOF, seed: SEED, employees: people.length, activeLogins: active.length,
    howRolesResolve: 'Portal role = ID-token claim `role` (owner|manager|worker; unknown = worker). Firestore rules decide by EMAIL: afnan@/ammar@ = owner, mustafa@/arfat@ = manager, everyone else = signed-in worker linked to their own records by email local part == employees.username or the `empId` claim.',
    special,
    all: active.map((p) => ({ email: p.email, password: PASSWORDS[p.claimRole === 'owner' ? 'owner' : p.claimRole === 'manager' ? 'manager' : 'worker'], empId: p.id, group: p.group, grade: p.grade, department: p.dept, reportsTo: p.boss })),
  }
  mkdirSync(OUT, { recursive: true })
  writeFileSync(join(OUT, 'logins.json'), JSON.stringify(doc, null, 1))
}

// ---------- main ----------
;(async () => {
  console.log(`seeding ${PROJECT}: ${N} employees (${people.length} generated), asof ${ASOF}, seed ${SEED}, emulators ${FS_HOST} / ${AUTH_HOST} / ${DB_HOST}`)
  const leaveRows = seedFirestore()
  let att = { punches: 0, dayCount: 0, absentByEmp: new Map() }
  if (!flag('no-rtdb')) { console.log('attendance (RTDB) ...'); att = await seedAttendance(leaveRows) }
  const pay = seedPayroll(att.absentByEmp)
  console.log('flushing Firestore writes ...')
  await Promise.all([writers.d.close(), writers.h.close()])
  let users = 0
  if (!flag('no-auth')) { console.log('auth users ...'); users = await seedAuth() }
  writeLogins()
  const byDept = {}
  for (const p of people) byDept[p.dept] = (byDept[p.dept] || 0) + 1
  console.log(JSON.stringify({ employees: people.length, active: active.length, authUsers: users, departments: byDept, punches: att.punches, attendanceDays: att.dayCount, payrollMonth: pay.month, payslips: pay.count, firestoreWrites: writes, collections: counts }, null, 1))
  console.log('logins -> ' + join(OUT, 'logins.json'))
  process.exit(0)
})().catch((e) => { console.error(e); process.exit(1) })
