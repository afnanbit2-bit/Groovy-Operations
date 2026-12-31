// FAKE data for the localhost-only dev simulation (?devrole=...) and for Playwright. Invented people, no real names, nothing here
// is ever shipped as data: the module is only used when `session.dev` is true, which `devSimulationAllowed` limits to localhost.
// `?devhier=none` removes every reportsTo so the "Hierarchy not set up yet" state can be shown.
import { FakeAdapter } from './fakeAdapter'
import { openingRuleCheck, sessionActor } from './openingRules'
import * as R from '@/logic/recruitment'
import { shiftMirrorOf } from '@/logic/shiftMirror'
import { loanLimitOf } from '@/logic/loanLimit'

interface P {
  id: string
  user: string
  name: string
  title: string
  dept: string
  grade: string
  boss: string
  about?: string
  ask?: string[]
  banner?: { a: string; b: string }
  mobile?: string
}
const PEOPLE: P[] = [
  { id: 'EMP-0038', user: 'dev-owner', name: 'Imran Sheikh', title: 'Director, Operations', dept: 'Management', grade: 'P5', boss: '', about: 'Runs day to day operations across every floor and keeps the plan moving.', ask: ['Operations', 'Planning'], banner: { a: '#0ea5e9', b: '#6366f1' } },
  { id: 'EMP-0040', user: 'dev-manager', name: 'Bilal Khan', title: 'Head of Merchandising', dept: 'Merchandising', grade: 'P4', boss: 'EMP-0038', about: 'Leads the merchandising team and owns the buyer calendar. Likes clear dates and short updates.', ask: ['Buyer calendar', 'Costing'], banner: { a: '#f97316', b: '#ec4899' } },
  { id: 'EMP-0042', user: 'dev-worker', name: 'Sara Ahmed', title: 'Senior Merchandiser', dept: 'Merchandising', grade: 'P3', boss: 'EMP-0040', about: 'Plans and tracks sample and bulk orders for the knitwear line. Works with the cutting and stitching floors on dates and quantities.', ask: ['Sample orders', 'Cutting dates', 'Fabric swatches'] },
  { id: 'EMP-0043', user: 'hira.s', name: 'Hira Siddiqui', title: 'Senior Merchandiser', dept: 'Merchandising', grade: 'P3', boss: 'EMP-0040', about: 'Looks after the winter knitwear orders from first sample to the last carton.', ask: ['Winter range', 'Sampling'], banner: { a: '#8b5cf6', b: '#ec4899' } },
  { id: 'EMP-0044', user: 'omar.f', name: 'Omar Farooq', title: 'Merchandiser', dept: 'Merchandising', grade: 'P2', boss: 'EMP-0040', about: 'Follows up trims and accessories so nothing waits at the stitching line.', ask: ['Trims', 'Accessories'], banner: { a: '#10b981', b: '#0ea5e9' } },
  { id: 'EMP-0045', user: 'maryam.q', name: 'Maryam Qureshi', title: 'Merchandiser', dept: 'Merchandising', grade: 'P2', boss: 'EMP-0042', about: 'Keeps sample approvals and buyer comments in one tidy place.', ask: ['Sample approvals'], banner: { a: '#e11d48', b: '#7c3aed' } },
  { id: 'EMP-0046', user: 'danish.r', name: 'Danish Raza', title: 'Assistant Merchandiser', dept: 'Merchandising', grade: 'P1', boss: 'EMP-0042', about: 'New to the team and learning order tracking. Ask me where a sample is right now.', ask: ['Sample tracking'], banner: { a: '#22c55e', b: '#a3e635' } },
]

/** Phase 3: shop-floor people for the attendance, overtime and report screens. Only added with `?devfloor=1` (so every Phase 1 and 2 screen keeps its seven people). */
export const FLOOR: Array<{ id: string; name: string; dept: string; grade: string; k40: string; basic: number; pay?: string; join?: string }> = [
  { id: 'EMP-0101', name: 'Zubair Anwar', dept: 'Stitching', grade: 'P1', k40: '101', basic: 32000 },
  { id: 'EMP-0102', name: 'Nadia Perveen', dept: 'Stitching', grade: 'P1', k40: '102', basic: 31000 },
  { id: 'EMP-0103', name: 'Rafiq Ahmed', dept: 'Stitching', grade: 'P2', k40: '103', basic: 38000 },
  { id: 'EMP-0104', name: 'Shabana Kausar', dept: 'Stitching', grade: 'P2', k40: '104', basic: 37000, join: '2026-12-08' },
  { id: 'EMP-0105', name: 'Tariq Mehmood', dept: 'Cutting', grade: 'P2', k40: '105', basic: 39000 },
  { id: 'EMP-0106', name: 'Imtiaz Hussain', dept: 'Cutting', grade: 'P1', k40: '106', basic: 33000 },
  { id: 'EMP-0107', name: 'Sajid Ali', dept: 'Cutting', grade: 'P3', k40: '107', basic: 52000 },
  { id: 'EMP-0108', name: 'Farah Naz', dept: 'Quality Check', grade: 'P2', k40: '108', basic: 40000 },
  { id: 'EMP-0109', name: 'Waseem Akram', dept: 'Quality Check', grade: 'P1', k40: '109', basic: 34000 },
  { id: 'EMP-0110', name: 'Iqbal Hassan', dept: 'Fulfilment', grade: 'P1', k40: '110', basic: 30000 },
  { id: 'EMP-0111', name: 'Rukhsana Bibi', dept: 'Fulfilment', grade: 'P1', k40: '111', basic: 30000 },
  { id: 'EMP-0112', name: 'Naveed Khan', dept: 'Store Room', grade: 'P2', k40: '112', basic: 36000 },
  { id: 'EMP-0113', name: 'Asif Raza', dept: 'Store Room', grade: 'P1', k40: '113', basic: 31000, pay: 'piece' },
  { id: 'EMP-0114', name: 'Mehwish Tariq', dept: 'Office', grade: 'P2', k40: '114', basic: 45000 },
  { id: 'EMP-0115', name: 'Kashif Mir', dept: 'Office', grade: 'P4', k40: '115', basic: 98000 },
]
/** `?devfloor=twins` (localhost simulation only): the floor people PLUS four more: two who share a first name with someone already there (Sajid Raza / Sajid Ali, Nadia Khan / Nadia Perveen), to test that a picked person is told apart by employee id, and two A names (Abbas Tanveer, Abdullah Farooq) for the type-ahead. */
export const FLOOR_TWINS: typeof FLOOR = [
  { id: 'EMP-0116', name: 'Sajid Raza', dept: 'Cutting', grade: 'P2', k40: '116', basic: 41000 },
  { id: 'EMP-0117', name: 'Nadia Khan', dept: 'Stitching', grade: 'P1', k40: '117', basic: 31000 },
  { id: 'EMP-0118', name: 'Abbas Tanveer', dept: 'Cutting', grade: 'P2', k40: '118', basic: 39000 },
  { id: 'EMP-0119', name: 'Abdullah Farooq', dept: 'Stitching', grade: 'P3', k40: '119', basic: 47000 },
]
const devFloorVal = (): string => {
  try {
    return new URLSearchParams(location.search).get('devfloor') || sessionStorage.getItem('hrm-portal-devfloor') || ''
  } catch {
    return ''
  }
}
export function devFloor(): boolean {
  const v = devFloorVal()
  return v === '1' || v === 'twins'
}
export function devTwins(): boolean {
  return devFloorVal() === 'twins'
}
/** `?devholidays=1` (localhost simulation only) seeds a saved 2026 list in the shape the main app stores: [{date, name}], the mock's own list. */
/** `?devleave=upcoming` (localhost simulation only): leave is switched on but opens 10 days from today, so the "Leave opens on" state can be seen. Otherwise leave opened on 1 Jan 2026. */
function devLeaveFrom(): string {
  try {
    if (new URLSearchParams(location.search).get('devleave') === 'upcoming') return new Date(Date.now() + 5 * 3600000 + 10 * 86400000).toISOString().slice(0, 10)
  } catch {
    /* no location: the default */
  }
  return '2026-01-01'
}
/** `?devservice=new` (localhost simulation only, read once when the data is built): the signed-in worker (Sara Ahmed) and two people on the floor have joined less than 12 months ago, so Annual leave has not started for them. Without it everyone has 12+ months. */
export function devServiceNew(): boolean {
  try {
    return new URLSearchParams(location.search).get('devservice') === 'new'
  } catch {
    return false
  }
}
/** `?devdeduct=later` (localhost simulation only): early leave and no punch-out start costing pay on 5 Jan 2027, as the real plan has it, so the "From 5 Jan 2027" wording can be seen. Otherwise they cost pay from the start. */
function devDeductLater(): boolean {
  try {
    return new URLSearchParams(location.search).get('devdeduct') === 'later'
  } catch {
    return false
  }
}
/**
 * `?devloan=` (localhost simulation only, read once when the in-memory data is built) shapes the worker's loan requests: `denied` = the rules refuse the read, `pending` = a request is already
 * with HR, `rejected` = HR did not approve the last request, `approved` = HR approved it, `active` = the worker has a running loan. Otherwise the worker has sent none.
 */
export function devLoan(): string {
  try {
    return new URLSearchParams(location.search).get('devloan') || ''
  } catch {
    return ''
  }
}
/** `?devmirror=off` (localhost simulation only, read once when the in-memory data is built): the worker copy of the leave rules does not exist yet. */
export function devMirrorOff(): boolean {
  try {
    return new URLSearchParams(location.search).get('devmirror') === 'off'
  } catch {
    return false
  }
}
/** `?devatt=hr` (localhost simulation only): HR excused two of the worker Sara's days (an In with no Out, an early leave) and corrected two others (a day with no punch, a wrong In time); her late day stays (the dates match devAttendance.ts saraDay). */
export function devAttHr(): boolean {
  try {
    return new URLSearchParams(location.search).get('devatt') === 'hr'
  } catch {
    return false
  }
}
export function devHolidays(): boolean {
  try {
    return new URLSearchParams(location.search).get('devholidays') === '1' || sessionStorage.getItem('hrm-portal-devholidays') === '1'
  } catch {
    return false
  }
}
export function rememberDevHolidays() {
  try {
    if (new URLSearchParams(location.search).get('devholidays') === '1') sessionStorage.setItem('hrm-portal-devholidays', '1')
  } catch {
    /* ignore */
  }
}
export const DEV_HOLIDAYS = [
  { date: '2026-02-05', name: 'Kashmir Solidarity Day' }, { date: '2026-03-21', name: 'Eid al-Fitr' }, { date: '2026-03-23', name: 'Pakistan Day' },
  { date: '2026-05-01', name: 'Labour Day' }, { date: '2026-05-28', name: 'Eid al-Adha' }, { date: '2026-06-26', name: 'Ashura' },
  { date: '2026-08-14', name: 'Independence Day' }, { date: '2026-08-26', name: 'Mawlid (Eid Milad un Nabi)' }, { date: '2026-11-09', name: 'Iqbal Day' }, { date: '2026-12-25', name: 'Quaid-e-Azam Day' },
]
export function rememberDevFloor() {
  try {
    const v = new URLSearchParams(location.search).get('devfloor')
    if (v === '1' || v === 'twins') sessionStorage.setItem('hrm-portal-devfloor', v)
  } catch {
    /* ignore */
  }
}

/** `?devp6=1` (localhost simulation only) adds three records the Employees screens need to show: an archived person, a username that exists twice, and a piece-rate cutter. */
export function devP6(): boolean {
  try {
    return new URLSearchParams(location.search).get('devp6') === '1' || sessionStorage.getItem('hrm-portal-devp6') === '1'
  } catch {
    return false
  }
}
export function rememberDevP6() {
  try {
    if (new URLSearchParams(location.search).get('devp6') === '1') sessionStorage.setItem('hrm-portal-devp6', '1')
  } catch {
    /* ignore */
  }
}

/** `?devcap=1` (localhost simulation only) adds two November payslips for the deduction cap: one cut to 50% of pay, one under it. */
function devCap(): boolean {
  try {
    return new URLSearchParams(location.search).get('devcap') === '1'
  } catch {
    return false
  }
}
/** `?devcards=1` (localhost simulation only) gives the dev worker a loan, an approved advance, an approved leave and a birthdays copy, so the Home cards show their "with data" state. */
export function devCards(): boolean {
  try {
    return new URLSearchParams(location.search).get('devcards') === '1' || sessionStorage.getItem('hrm-portal-devcards') === '1'
  } catch {
    return false
  }
}
export function rememberDevCards() {
  try {
    if (new URLSearchParams(location.search).get('devcards') === '1') sessionStorage.setItem('hrm-portal-devcards', '1')
  } catch {
    /* ignore */
  }
}
function cardsFixtures() {
  const now = Date.now()
  const iso = (n: number) => new Date(now + 5 * 3600000 + n * 86400000).toISOString().slice(0, 10)
  const md = (n: number) => ({ day: +iso(n).slice(8, 10), month: +iso(n).slice(5, 7) })
  const a = iso(9), b = iso(10)
  return {
    loans: { cardsLoan: { employeeId: 'EMP-0042', employeeName: 'Sara Ahmed', status: 'active', totalAmount: 60000, remainingBalance: 42000, monthlyDeduction: 6000, totalMonths: 10, startMonth: iso(-60).slice(0, 7), endMonth: iso(210).slice(0, 7), paymentHistory: [{ month: iso(-60).slice(0, 7), amount: 6000, remaining: 54000 }, { month: iso(-30).slice(0, 7), amount: 6000, remaining: 48000 }, { month: iso(0).slice(0, 7), amount: 6000, remaining: 42000 }], approvedAt: now - 70 * 86400000 } },
    advance_requests: { cardsAdv: { employeeId: 'EMP-0042', employeeName: 'Sara Ahmed', amount: 15000, reason: 'School fees.', requestedBy: 'dev-worker', requestedAt: now - 25 * 86400000, status: 'approved', approvedBy: 'afnan', approvedAt: now - 24 * 86400000, rejectionReason: '', paidVia: '', paidOn: '', paidBy: '', notes: '', monthDeductionPlan: 1, remainingBalance: 15000 } },
    leave_requests: { cardsLeave: { employeeId: 'EMP-0042', employeeName: 'Sara Ahmed', employeeUsername: 'dev-worker', type: 'casual', from: a, to: b, halfDay: false, days: 2, dates: [a, b], reason: 'Family visit.', status: 'approved', requestedBy: 'dev-worker', requestedByName: 'Sara Ahmed', onBehalf: false, createdAt: now - 3 * 86400000, decidedBy: 'mustafa', decidedByName: 'Bilal Khan', decidedAt: now - 2 * 86400000, note: '', rev: 1, edits: [] } },
    birthdays: { items: [{ name: 'Sana Malik', ...md(0), department: 'Stitching' }, { name: 'Bilal Ahmed', ...md(3), department: 'Packing' }, { name: 'Hira Noor', ...md(9), department: 'Merchandising' }, { name: 'Omar Farooq', ...md(15), department: 'Cutting' }, { name: 'Zainab Ali', ...md(23), department: 'Finishing' }], updatedAt: now, updatedBy: 'Afnan' },
  }
}

export function devFixtureAdapter(opts: { hierarchy?: boolean; floor?: boolean; holidays?: boolean; p6?: boolean; cards?: boolean } = {}): FakeAdapter {
  const hier = opts.hierarchy !== false
  const employees: Record<string, Record<string, unknown>> = {}
  const profiles: Record<string, Record<string, unknown>> = {}
  PEOPLE.forEach((p, i) => {
    employees[p.id] = {
      name: p.name, username: p.user, designation: p.title, department: p.dept, joinDate: '2022-03-14', k40UserId: p.id === 'EMP-0042' ? '17' : String(30 + i),
      shiftStart: '09:00', shiftEnd: '18:00', paygrade: p.grade, status: 'active', basicSalary: 60000 + i * 5000, advanceBalance: 0, loanMonthlyDeduction: 0, ...(hier && p.boss ? { reportsTo: p.boss } : {}),
    }
    // `empId` and `reportsTo` on a profile are ADDITIVE fields that do not exist in live data yet; the fixture shows the state once
    // the hierarchy builder (Ammar, later) has written them.
    const uid = p.user.startsWith('dev-') ? p.user : `dev-${p.id}`
    profiles[uid] = { uid, username: p.user, displayName: p.name, jobTitle: p.title, department: p.dept, about: p.about || '', askMe: p.ask || [], ...(p.banner ? { banner: p.banner } : {}), ...(hier ? { empId: p.id, ...(p.boss ? { reportsTo: p.boss } : {}) } : {}) }
  })
  if (opts.floor)
    for (const f of devTwins() ? [...FLOOR, ...FLOOR_TWINS] : FLOOR)
      employees[f.id] = { name: f.name, username: f.name.toLowerCase().replace(/\s+/g, '.'), designation: f.dept + ' operator', department: f.dept, joinDate: f.join || '2024-02-01', k40UserId: f.k40, paygrade: f.grade, status: 'active', basicSalary: f.basic, advanceBalance: f.id === 'EMP-0103' ? 5000 : 0, loanMonthlyDeduction: 0, ...(f.pay ? { payType: f.pay } : {}) }
  if (devServiceNew()) {
    const ago = (n: number) => new Date(Date.now() + 5 * 3600000 - n * 86400000).toISOString().slice(0, 10)
    const set = (id: string, n: number) => employees[id] && (employees[id].joinDate = ago(n))
    set('EMP-0042', 100)
    set('EMP-0107', 200)
    set('EMP-0108', 30)
  }
  const fx = phase3Fixtures(!!opts.floor)
  if (opts.holidays) (fx.hrm_policies.main as Record<string, unknown>).holidays = DEV_HOLIDAYS.map((h) => ({ ...h }))
  // the copy a worker reads (hrm_public/holidays), as an owner's save or opening the screen leaves it
  const pub: Record<string, Record<string, unknown>> = opts.holidays ? { holidays: { holidays: DEV_HOLIDAYS.map((h) => ({ ...h })), updatedAt: 1, updatedBy: 'Afnan' } } : {}
  const p2 = phase2Fixtures()
  const p6 = phase6Fixtures(employees, !!opts.p6)
  if (devCap()) Object.assign(employees['EMP-0038'], { advanceBalance: 20000, loanBalance: 40000, loanMonthlyDeduction: 12000 }) // the balances behind the capped draft below
  const cd = opts.cards ? cardsFixtures() : null
  fx.hrm_policies.main = { ...(fx.hrm_policies.main as Record<string, unknown>), ...p6.policy }
  // the copy a worker reads for their own Attendance (hrm_public/shifts), as a policy save leaves it. `?devmirror=off` leaves it out: a worker's days then show hours only.
  if (!devMirrorOff()) pub.shifts = shiftMirrorOf(fx.hrm_policies.main as Record<string, unknown>, Date.now() - 86400000, 'Afnan')
  // what each person may borrow (loan_limits/{employee id}), as an owner's policy save or opening Loans leaves it (staff side only: workers never read it)
  const limits: Record<string, Record<string, unknown>> = {}
  const lp = devLoan()
  for (const [id, e] of Object.entries(employees)) {
    const d = loanLimitOf({ ...e, _id: id }, fx.hrm_policies.main as Record<string, unknown>, Date.now() - 86400000, 'Afnan')
    if (d && e.status !== 'inactive') limits[id] = d
  }
  // worker loan requests (loan_requests/{employee id}_{requestedAt}): a reason and a wish; HR's decision adds the amount, the months and a note
  const reqs: Record<string, Record<string, unknown>> = {}
  const at0 = Date.now() - 3600000
  const wish = (id: string, name: string, login: string, reason: string, wishAmount: number, at: number, over: Record<string, unknown> = {}) => (reqs[`${id}_${at}`] = { employeeId: id, employeeName: name, reason, wishAmount, requestedBy: login, requestedAt: at, status: 'pending', ...over })
  if (lp === 'pending') wish('EMP-0042', 'Sara Ahmed', 'dev-worker', 'School fees for the new term.', 30000, at0)
  if (lp === 'rejected') wish('EMP-0042', 'Sara Ahmed', 'dev-worker', 'School fees for the new term.', 30000, at0, { status: 'declined', decidedBy: 'mustafa', decidedAt: at0 + 1800000, decisionNote: 'Please ask again next month.' })
  if (lp === 'approved') wish('EMP-0042', 'Sara Ahmed', 'dev-worker', 'School fees for the new term.', 30000, at0, { status: 'approved', decidedBy: 'mustafa', decidedAt: at0 + 1800000, decisionNote: 'Approved for 6 months.', approvedAmount: 24000, approvedMonths: 6 })
  if (lp === 'active') Object.assign(employees['EMP-0042'], { loanBalance: 12000, loanMonthlyDeduction: 3000 })
  // another worker's waiting request: what HR sees in "Requests from workers"
  wish('EMP-0043', employees['EMP-0043'] ? String((employees['EMP-0043'] as Record<string, unknown>).name || 'Another worker') : 'Another worker', 'dev-other', 'Roof repair at home.', 40000, at0 - 86400000)
  const fake = new FakeAdapter({ loan_limits: limits, loan_requests: reqs, employees, user_profiles: profiles, hrm_public: { ...pub, ...(cd ? { birthdays: cd.birthdays } : {}) }, ...p2, ...(cd ? { leave_requests: { ...p2.leave_requests, ...cd.leave_requests } } : {}), ...fx, ...phase5Fixtures(), advance_requests: { ...p2.advance_requests, ...p6.advance_requests, ...(cd ? cd.advance_requests : {}) }, payslips: { ...p2.payslips, ...phase7Slips(employees), ...(opts.floor ? floorOtSlip() : {}) }, loans: { ...p6.loans, ...(cd ? cd.loans : {}) }, employee_exits: p6.employee_exits, pay_rates: p6.pay_rates, ...(opts.p6 ? { user_accounts: p6.user_accounts } : {}), increment_logs: p6.increment_logs })
  if (lp === 'denied') fake.denyRead.add('loan_requests')
  // the same shape rules the live Firestore rules apply to job_openings: a screen cannot pass here and be refused there
  fake.writeRules.set('job_openings', (e, n) => openingRuleCheck(e, n, sessionActor()))
  return fake
}

/**
 * Phase 7: the November 2026 monthly payslips of four more people, in the states payroll screens show (approved with a loan, approved with an advance, paid, draft). Stored names, invented figures.
 * The balances line up with the Phase 6 fixtures (Hira's loan, Omar's approved advance) so a mark-paid in the dev simulation moves real-looking records.
 */
function phase7Slips(employees: Record<string, Record<string, unknown>>): Record<string, Record<string, unknown>> {
  const base = { cycle: 'monthly', month: '2026-11', periodStart: '2026-11-01', periodEnd: '2026-11-30', periodLabel: 'November 2026', payDay: '2026-12-05', payType: 'fixed', workingDays: 26, presentDays: 26, effectiveAbsentDays: 0, lateDays: 0, absentDeduction: 0, purchasingDeduction: 0, otherDeductions: 0, createdVia: 'individual', createdBy: 'afnan', createdAt: Date.now() - 9 * 86400000, rev: 2 }
  const mk = (id: string, emp: string, status: string, adv: number, loan: number, extra: Record<string, unknown> = {}) => {
    const e = employees[emp] as { name: string; designation: string; department: string; basicSalary: number; paygrade: string }
    const ded = adv + loan
    return [id, { ...base, employeeId: emp, employeeName: e.name, designation: e.designation, department: e.department, paygrade: e.paygrade, status, basicSalary: e.basicSalary, monthlyBasic: e.basicSalary, dailyRate: Math.round(e.basicSalary / 26), grossSalary: e.basicSalary, advanceDeduction: adv, loanDeduction: loan, totalDeductions: ded, netPayable: e.basicSalary - ded, ...extra }] as const
  }
  // prepared and approved by the manager (mustafa), the way January payroll will go; the second check is by afnan or ammar
  const by = { approvedBy: 'mustafa', approvedByName: 'Dev Manager', approvedAt: Date.now() - 3 * 86400000 }
  const checked = (e: readonly [string, { netPayable?: unknown }]): [string, Record<string, unknown>] => [e[0], { ...e[1], checkedBy: 'ammar', checkedByName: 'Ammar', checkedAt: Date.now() - 2 * 86400000, checkedNet: e[1].netPayable }]
  return Object.fromEntries([
    mk('monthly_2026-11-01_EMP-0043', 'EMP-0043', 'approved', 0, 6000, by),
    checked(mk('monthly_2026-11-01_EMP-0044', 'EMP-0044', 'approved', 1000, 0, by)),   // approved AND checked (by ammar); EMP-0043 above is approved and still waiting for its check
    mk('monthly_2026-11-01_EMP-0045', 'EMP-0045', 'paid', 0, 0, { ...by, paidOn: '2026-12-01', paidBy: 'Imran Sheikh', handedOverBy: 'Afnan', paidAt: Date.now() - 2 * 86400000 }),
    mk('monthly_2026-11-01_EMP-0046', 'EMP-0046', 'draft', 0, 0),
    // `?devcap=1`: two slips made by the real engine (js/payroll-core.js, cap on) for a 60,000 gross: a DRAFT over the 50% cap (advance 20,000 + loan due 12,000, loan cut by 2,000 to 30,000; the owner's record carries the same balances so Recalculate and the override reproduce it), and an approved one under it.
    ...(devCap()
      ? [
          mk('monthly_2026-11-01_EMP-0038', 'EMP-0038', 'draft', 0, 0, { grossSalary: 60000, basicSalary: 60000, monthlyBasic: 60000, advanceDeduction: 20000, loanDeduction: 10000, purchasingDeduction: 0, totalDeductions: 30000, netPayable: 30000, deductionDetail: {'advance': {'balanceBefore': 20000, 'deducted': 20000, 'balanceAfter': 0, 'carried': 0, 'due': 20000, 'short': 0}, 'loan': {'installment': 12000, 'balanceBefore': 40000, 'balanceAfter': 30000, 'monthsLeft': 3, 'legacy': null, 'variable': false, 'scheduled': 12000, 'carriedIn': 0, 'due': 12000, 'short': 2000, 'calc': false, 'source': 'profile'}, 'purchases': {'flat': 0, 'flatRetired': true, 'items': [], 'carriedIn': 0, 'due': 0, 'short': 0}, 'other': {'amount': 0, 'note': ''}, 'order': ['advance', 'loan', 'purchases'], 'carryIn': {'loan': 0, 'purchases': 0, 'fromSlipId': ''}, 'cap': {'limit': 30000, 'pct': 50, 'applied': true, 'cutAmount': 2000}, 'flags': ['loan-short', 'cap-applied']} }),
          mk('monthly_2026-11-01_EMP-0040', 'EMP-0040', 'approved', 0, 0, { ...by, grossSalary: 60000, basicSalary: 60000, monthlyBasic: 60000, advanceDeduction: 5000, loanDeduction: 3000, purchasingDeduction: 2000, totalDeductions: 10000, netPayable: 50000, deductionDetail: {'advance': {'balanceBefore': 5000, 'deducted': 5000, 'balanceAfter': 0, 'carried': 0, 'due': 5000, 'short': 0}, 'loan': {'installment': 3000, 'balanceBefore': 20000, 'balanceAfter': 17000, 'monthsLeft': 6, 'legacy': null, 'variable': false, 'scheduled': 3000, 'carriedIn': 0, 'due': 3000, 'short': 0, 'calc': false, 'source': 'profile'}, 'purchases': {'flat': 0, 'flatRetired': true, 'items': [], 'carriedIn': 0, 'due': 2000, 'short': 0}, 'other': {'amount': 0, 'note': ''}, 'order': ['advance', 'loan', 'purchases'], 'carryIn': {'loan': 0, 'purchases': 0, 'fromSlipId': ''}, 'cap': {'limit': 30000, 'pct': 50, 'applied': false, 'cutAmount': 0}, 'flags': []} }),
        ]
      : []),
  ])
}

/**
 * Phase 6: people records and money, STORED field names. Pay and personal data here are invented. The first seven people get the personal and pay fields the Employees screens show;
 * balances sit on Hira and Omar so Advances, Loans and Exits have something to act on. With `extra` (?devp6=1) three more records are added (archived, duplicate username, piece cutter).
 */
function phase6Fixtures(employees: Record<string, Record<string, unknown>>, extra: boolean) {
  const day = (n: number) => new Date(Date.now() + 5 * 3600000 + n * 86400000).toISOString().slice(0, 10)
  const at = (h: number) => Date.now() - h * 3600000
  Object.entries(employees).forEach(([id, e], i) => {
    if (!id.startsWith('EMP-00')) return
    Object.assign(e, { phone: '0300-55512' + (10 + i), cnic: '3520' + (1000000000 + i * 1111).toString().slice(0, 1) + '-' + (1234560 + i) + '-' + ((i % 9) + 1), bankAccount: 'HBL 0123456789' + i, address: 'House ' + (10 + i) + ', Lahore', notes: '', payCycle: 'monthly', payType: 'fixed', onPayroll: true, loanBalance: 0 })
  })
  Object.assign(employees['EMP-0043'], { advanceBalance: 12000, loanBalance: 54000, loanMonthlyDeduction: 6000 })
  Object.assign(employees['EMP-0044'], { advanceBalance: 8000 })
  if (extra) {
    employees['EMP-0201'] = { name: 'Rashid Mehmood', username: 'rashid.m', designation: 'Cutter', department: 'Cutting', joinDate: '2023-05-01', k40UserId: '', shiftStart: '09:00', shiftEnd: '18:00', paygrade: 'P1', status: 'inactive', basicSalary: 30000, advanceBalance: 0, loanBalance: 0, loanMonthlyDeduction: 0, phone: '0301-5550101', cnic: '35202-1111111-1', bankAccount: '', address: 'Lahore', notes: 'Left in March.', payCycle: 'monthly', payType: 'fixed', onPayroll: false, deactivatedReason: 'exit: resignation', exitDate: '2026-03-31' }
    employees['EMP-0202'] = { name: 'Hira S (old record)', username: 'Hira.S', designation: 'Merchandiser', department: 'Merchandising', joinDate: '2022-03-14', k40UserId: '', shiftStart: '09:00', shiftEnd: '18:00', paygrade: 'P3', status: 'active', basicSalary: 65000, advanceBalance: 0, loanBalance: 0, loanMonthlyDeduction: 0, phone: '', cnic: '', bankAccount: '', address: '', notes: '', payCycle: 'monthly', payType: 'fixed', onPayroll: true }
    employees['EMP-0203'] = { name: 'Imran Cutter', username: 'imran.c', designation: 'Cutting master', department: 'Cutting', joinDate: '2024-08-01', k40UserId: '203', shiftStart: '09:00', shiftEnd: '18:00', paygrade: 'P2', status: 'active', basicSalary: 0, advanceBalance: 0, loanBalance: 0, loanMonthlyDeduction: 0, phone: '0302-5550203', cnic: '35202-2222222-2', bankAccount: 'MCB 5550203', address: 'Lahore', notes: '', payCycle: 'weekly', payType: 'piece', onPayroll: true, cutMasterAlias: 'Imran', referenceIncome: 52000 }
  }
  const adv = (id: string, emp: string, name: string, amount: number, status: string, hAgo: number, extra2: Record<string, unknown> = {}) => [id, { id, employeeId: emp, employeeName: name, amount, reason: 'Family expense.', requestedBy: 'Mustafa', requestedAt: at(hAgo), status, approvedBy: status === 'pending' ? '' : 'Imran Sheikh', approvedAt: status === 'pending' ? 0 : at(hAgo - 1), rejectionReason: '', paidVia: '', paidOn: '', paidBy: '', notes: '', monthDeductionPlan: 2, remainingBalance: amount, ...extra2 }] as const
  const ln = (id: string, emp: string, name: string, status: string, total: number, months: number, extra2: Record<string, unknown> = {}) => [id, { id, employeeId: emp, employeeName: name, status, reason: 'Medical.', remainingBalance: total, totalAmount: total, principal: total, calcMonths: months, totalMonths: months, calcInstallment: Math.round(total / months), monthlyDeduction: Math.round(total / months), gradeAtApproval: 'P3', startMonth: day(-60).slice(0, 7), endMonth: day(300).slice(0, 7), approvedAt: status === 'pending' ? null : at(1400), requestedBy: 'mustafa', requestedByName: 'Mustafa', requestedAt: at(1500), paymentHistory: [], eligibility: { ok: true, reasons: [] }, override: null, createdVia: 'policy', ...extra2 }] as const
  return {
    policy: { exitActive: true, exitNoticeDays: 30, gratuityRule: [{ minYears: 5, daysPerYear: 15 }], autoIncrementActive: false, payrollStartDate: '2026-11-01', payDayMonthly: 5 },
    advance_requests: Object.fromEntries([
      adv('ad2', 'EMP-0043', 'Hira Siddiqui', 12000, 'pending', 20),
      adv('ad3', 'EMP-0044', 'Omar Farooq', 8000, 'approved', 70, { paidVia: 'cash' }),
      adv('ad4', 'EMP-0045', 'Maryam Qureshi', 5000, 'paid', 500, { paidOn: day(-8), paidBy: 'Imran Sheikh', paidVia: 'bank' }),
      adv('ad5', 'EMP-0046', 'Danish Raza', 3000, 'rejected', 300, { rejectionReason: 'Too soon after the last one.' }),
    ]),
    loans: Object.fromEntries([ln('ln1', 'EMP-0043', 'Hira Siddiqui', 'active', 72000, 12, { remainingBalance: 54000 }), ln('ln2', 'EMP-0044', 'Omar Farooq', 'pending', 36000, 6)]),
    employee_exits: (extra
      ? { 'EMP-0201': { employeeId: 'EMP-0201', employeeName: 'Rashid Mehmood', employeeUsername: 'rashid.m', type: 'resignation', noticeGivenDate: '2026-03-01', lastWorkingDay: '2026-03-31', reason: 'Moved to another city.', noticeNote: '', status: 'closed', checklist: ['loans', 'advances', 'store', 'idcard', 'keys', 'other'].map((k) => ({ key: k, label: k, done: true, by: 'afnan', byName: 'Imran Sheikh', at: 1, note: '' })), settlement: { state: 'approved', figures: {} }, voidReason: '', createdBy: 'afnan', createdByName: 'Imran Sheikh', createdAt: 1, updatedAt: 2, rev: 6, audit: [] } }
      : {}) as Record<string, Record<string, unknown>>,
    pay_rates: {
      pr1: { operation: 'cutting', articleCode: '', unit: 'piece', ratePaisa: 1400, effectiveFrom: day(-40), createdAt: at(960), createdBy: 'afnan', createdByName: 'Imran Sheikh', note: 'Standard rate', status: 'active' },
      pr2: { operation: 'cutting', articleCode: 'KW-1044', unit: 'piece', ratePaisa: 3800, effectiveFrom: day(-20), createdAt: at(480), createdBy: 'afnan', createdByName: 'Imran Sheikh', note: '', status: 'active' },
      pr3: { operation: 'cutting', articleCode: 'KW-1150', unit: 'piece', ratePaisa: 2200, effectiveFrom: day(-10), createdAt: at(240), createdBy: 'afnan', createdByName: 'Imran Sheikh', note: '', status: 'void', voidReason: 'Entered against the wrong article.', voidedBy: 'afnan', voidedAt: at(200) },
    },
    user_accounts: (!extra ? {} : {
      'dev-owner': { uid: 'dev-owner', username: 'dev-owner', email: 'dev-owner@localhost', employeeId: 'EMP-0038', status: 'active', role: 'owner', fingerprintAllowed: true },
      'dev-worker': { uid: 'dev-worker', username: 'dev-worker', email: 'dev-worker@localhost', employeeId: 'EMP-0042', status: 'active', role: 'worker', fingerprintAllowed: false },
      'u-hira': { uid: 'u-hira', username: 'hira.s', email: 'hira.s@groovy.op', employeeId: 'EMP-0043', status: 'active', role: 'worker', fingerprintAllowed: false },
    }) as Record<string, Record<string, unknown>>,
    increment_logs: {
      in1: { id: 'in1', employeeId: 'EMP-0043', employeeName: 'Hira Siddiqui', oldSalary: 60000, newSalary: 65000, incrementAmount: 5000, incrementPercent: 8.33, paygrade: 'P3', paygradeSuggestedPercent: 8, wasOverridden: false, reason: 'Annual review.', approvedBy: 'Imran Sheikh', approvedAt: at(2400), effectiveFrom: '2026-07-01', type: 'Annual' },
    },
  }
}

/** Overtime manager: a PAID fortnightly payslip (1st to 15th of this month) for one floor person, so her overtime days in that period show as locked (pay run closed). */
function floorOtSlip(): Record<string, Record<string, unknown>> {
  const m = new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 7)
  return { 'fortnightly_ot_lock_EMP-0102': { employeeId: 'EMP-0102', employeeName: 'Nadia Perveen', month: m, cycle: 'fortnightly', periodStart: m + '-01', periodEnd: m + '-15', periodLabel: 'Fortnight 1', status: 'paid', paidOn: m + '-16', payDay: m + '-16', basicSalary: 15500, workingDays: 13, grossSalary: 15500, netPayable: 15500, totalDeductions: 0 } }
}

/** Phase 3: shift templates + overtime switched on, one correction, one excuse, one approved overtime day. Relative to today. */
function phase3Fixtures(floor: boolean): Record<string, Record<string, Record<string, unknown>>> {
  const day = (n: number) => new Date(Date.now() + 5 * 3600000 + n * 86400000).toISOString().slice(0, 10)
  const month1 = day(0).slice(0, 8) + '01'
  // `?devfloor=twins` only: counting starts on the 1st of the month BEFORE last, so the Monthly tab has late marks and offences for last month and for the month before it (to test the last-month and older-month links)
  const start1 = devTwins() ? new Date(Date.UTC(+month1.slice(0, 4), +month1.slice(5, 7) - 3, 1)).toISOString().slice(0, 10) : month1
  const out: Record<string, Record<string, Record<string, unknown>>> = {
    attendance_corrections: {},
    attendance_excuses: {},
    overtime_approvals: {},
    policy_change_log: {},
  }
  if (devAttHr()) {
    const hr = { employeeId: 'EMP-0042', employeeName: 'Sara Ahmed', by: 'mustafa', byName: 'Mustafa', at: Date.now() - 86400000 }
    out.attendance_excuses['EMP-0042_' + day(-5) + '_missingOut'] = { ...hr, date: day(-5), kind: 'missingOut', reason: 'machine_fault' }
    out.attendance_excuses['EMP-0042_' + day(-8) + '_early'] = { ...hr, date: day(-8), kind: 'early', reason: 'machine_fault' }
    out.attendance_corrections['EMP-0042_' + day(-6)] = { ...hr, date: day(-6), type: 'add_punch', ops: [{ action: 'add', from: '', time: '09:00', punchType: 'in' }, { action: 'add', from: '', time: '18:00', punchType: 'out' }], dayStatus: 'none', reason: 'The machine was down that day.', status: 'active', edits: [] }
    out.attendance_corrections['EMP-0042_' + day(-4)] = { ...hr, date: day(-4), type: 'fix_time', ops: [{ action: 'replace', from: '09:02', time: '09:00', punchType: 'in' }], dayStatus: 'none', reason: 'The machine read the wrong time.', status: 'active', edits: [] }
  }
  if (floor) {
    out.attendance_corrections['EMP-0102_' + day(-3)] = { employeeId: 'EMP-0102', employeeName: 'Nadia Perveen', date: day(-3), type: 'day_present', ops: [], dayStatus: 'present', reason: 'The machine was down all morning that day.', status: 'active', by: 'mustafa', byName: 'Mustafa', at: Date.now() - 3 * 86400000, edits: [] }
    out.attendance_excuses['EMP-0103_' + day(-2) + '_missingOut'] = { employeeId: 'EMP-0103', employeeName: 'Rafiq Ahmed', date: day(-2), kind: 'missingOut', reason: 'machine_fault', by: 'mustafa', byName: 'Mustafa', at: Date.now() - 2 * 86400000 }
    out.overtime_approvals['EMP-0105_' + day(-4)] = { employeeId: 'EMP-0105', employeeName: 'Tariq Mehmood', date: day(-4), kind: 'weekday', computedMinutes: 90, approvedMinutes: 75, status: 'approved', by: 'mustafa', byName: 'Mustafa', at: Date.now() - 4 * 86400000, edits: [] }
    // December 2026 decisions on days the dev feed really computes overtime for (the feed is seeded by date and person), so History and the locked-day view have rows to show.
    const ap = (emp: string, name: string, date: string, status: string, computed: number, approved: number, by: string) => (out.overtime_approvals[emp + '_' + date] = { employeeId: emp, employeeName: name, date, kind: 'weekday', computedMinutes: computed, approvedMinutes: approved, status, by: by.toLowerCase(), byName: by, at: Date.now() - 86400000, edits: [] })
    ap('EMP-0102', 'Nadia Perveen', '2026-12-08', 'approved', 45, 45, 'Mustafa')
    ap('EMP-0103', 'Rafiq Ahmed', '2026-12-09', 'approved', 60, 30, 'Mustafa')
    ap('EMP-0107', 'Sajid Ali', '2026-12-11', 'rejected', 60, 0, 'Afnan')
  }
  return {
    ...out,
    // The worker copy of the leave rules, as the Policy save writes it. `?devmirror=off` (localhost simulation) leaves it out: a worker then sees the "ask Mustafa" fallback and an owner sees the one-click fix.
    ...(devMirrorOff() ? {} : { hrm_policy_public: { leave: { leaveActive: true, leaveFrom: devLeaveFrom(), leaveYearStart: '01-01', leaveDaysAnnual: 7, leaveDaysCasual: 5, leaveDaysSick: 7, leaveHalfDayValue: 0.5, leaveHalfDayMonthlyCap: 1, leaveAutoDeduct: true, leaveAnnualAfterMonths: 12, leaveHolidays: [], updatedAt: Date.now() - 86400000 } } }),
    hrm_policies: {
      main: {
        attendanceCountsFrom: start1, leaveActive: true, leaveFrom: devLeaveFrom(), leaveDaysAnnual: 7, leaveDaysCasual: 5, leaveDaysSick: 7, leaveHalfDayValue: 0.5, leaveHalfDayMonthlyCap: 1, leaveAutoDeduct: true, leaveAnnualAfterMonths: 12, leaveApprovers: 'owners,mustafa', holidays: [],
        // earlyLeaveDeductFrom: the real policy leaves it blank until the planned start, 5 Jan 2027 (report only before that); the fixture sets it so deductions show up
        shiftTemplatesActive: true, shiftTemplatesFrom: start1, lateCountBeforeAbsent: 3, earlyLeaveCountBeforeAbsent: 3, missingOutCountBeforeAbsent: 3, earlyLeaveDeductFrom: devDeductLater() ? '2027-01-05' : start1,
        defaultShiftStart: '09:00', defaultShiftEnd: '17:00', lateGraceMinutes: 30, overtimeActive: true, overtimeFrom: month1, otMinGrade: 'P4', workingDaysPerMonth: 26,
      },
    },
  }
}

/** Phase 2 collections, STORED field names (what ScopedStore maps from). Dates are relative to the real clock so the screens always look current. */
function phase2Fixtures(): Record<string, Record<string, Record<string, unknown>>> {
  const day = (n: number) => new Date(Date.now() + 5 * 3600000 + n * 86400000).toISOString().slice(0, 10)
  const at = (h: number) => Date.now() - h * 3600000
  const lv = (id: string, emp: string, name: string, user: string, type: string, from: number, to: number, days: number, status: string, reason: string, by = user) => [id, { employeeId: emp, employeeName: name, employeeUsername: user, type, from: day(from), to: day(to), halfDay: false, days, dates: Array.from({ length: days }, (_, i) => day(from + i)), reason, status, requestedBy: by, requestedByName: name, onBehalf: false, createdAt: at(30), decidedBy: status === 'pending' ? '' : 'mustafa', decidedByName: status === 'pending' ? '' : 'Mustafa', decidedAt: status === 'pending' ? 0 : at(20), note: status === 'pending' ? '' : 'Approved for the family event.', rev: status === 'pending' ? 1 : 2, edits: status === 'pending' ? [] : [{ status, decidedBy: 'mustafa', decidedByName: 'Mustafa', decidedAt: at(20), note: 'Approved for the family event.', rev: 2 }] }] as const
  const slip = (id: string, month: string, label: string, pay: string, net: number) => [id, { employeeId: 'EMP-0042', employeeName: 'Sara Ahmed', designation: 'Senior Merchandiser', department: 'Merchandising', month, cycle: 'monthly', periodStart: month + '-01', periodEnd: month + '-28', periodLabel: label, payDay: pay, payType: 'salary', status: 'paid', basicSalary: net + 3000, workingDays: 26, presentDays: 25, lateDays: 1, lateAbsentEquivalent: 0, effectiveAbsentDays: 1, dailyRate: 3000, absentDeduction: 3000, grossSalary: net + 3000, advanceDeduction: 0, loanDeduction: 0, purchasingDeduction: 0, otherDeductions: 0, totalDeductions: 3000, netPayable: net, paidOn: pay }] as const
  const ann = (id: string, title: string, body: string, audience: string, pinned: boolean, important: boolean, exp: number) => [id, { title, body, audience, pinned, important, postedBy: 'afnan', postedByName: 'Imran Sheikh', createdAt: at(26), expiresOn: day(exp), expired: false, rev: 1 }] as const
  const o = (...e: ReadonlyArray<readonly [string, Record<string, unknown>]>) => Object.fromEntries(e)
  return {
    leave_requests: o(
      lv('lv1', 'EMP-0042', 'Sara Ahmed', 'dev-worker', 'casual', 6, 7, 2, 'pending', 'Cousin wedding out of town.'),
      lv('lv2', 'EMP-0042', 'Sara Ahmed', 'dev-worker', 'sick', -20, -19, 2, 'approved', 'Fever, doctor advised rest.'),
      lv('lv3', 'EMP-0043', 'Hira Siddiqui', 'hira.s', 'annual', 9, 11, 3, 'pending', 'Family trip, booked in advance.'),
    ),
    payslips: o(slip('ps1', '2026-11', 'November 2026', '2026-12-01', 47000), slip('ps2', '2026-10', 'October 2026', '2026-11-01', 46500)),
    attendance_requests: o(
      ['ar1', { employeeId: 'EMP-0042', employeeName: 'Sara Ahmed', employeeUsername: 'dev-worker', day: day(-2), reason: 'Forgot to punch', fix: 'OUT', time: '18:05', note: 'Left on time but forgot to punch out.', status: 'waiting', createdAt: at(30), decidedBy: '', decidedByName: '', decidedAt: 0, decisionNote: '' }],
      ['ar2', { employeeId: 'EMP-0044', employeeName: 'Omar Farooq', employeeUsername: 'omar.f', day: day(-3), reason: 'Machine fault', fix: 'Whole day', time: '09:00', outTime: '18:00', note: 'The machine at the gate was down all morning.', status: 'waiting', createdAt: at(40), decidedBy: '', decidedByName: '', decidedAt: 0, decisionNote: '' }],
      ['ar3', { employeeId: 'EMP-0043', employeeName: 'Hira Siddiqui', employeeUsername: 'hira.s', day: day(-4), reason: 'Machine fault', fix: 'Whole day', time: '09:00', note: 'In 09:00, Out 17:30. Older request: the Out time sits in the note.', status: 'waiting', createdAt: at(45), decidedBy: '', decidedByName: '', decidedAt: 0, decisionNote: '' }],
    ),
    advance_requests: o(['ad1', { employeeId: 'EMP-0042', employeeName: 'Sara Ahmed', amount: 15000, reason: 'Medical bill for a parent.', requestedBy: 'dev-worker', requestedAt: at(50), status: 'pending', approvedBy: '', approvedAt: 0, rejectionReason: '', paidVia: '', paidOn: '', paidBy: '', notes: '', monthDeductionPlan: 2, remainingBalance: 0 }]),
    kiosk_requests: o(
      ['kr1', { employeeId: 'EMP-0046', employeeName: 'Danish Raza', machineId: '0017', department: 'Merchandising', type: 'Leave', details: [{ label: 'From', value: day(3) }, { label: 'To', value: day(4) }, { label: 'Leave type', value: 'Casual' }, { label: 'Reason', value: 'Family function' }], loggedBy: 'dev-manager', loggedByName: 'Bilal Khan', via: 'supervisor', sentTo: 'HR', status: 'Open', createdAt: at(6), seenAt: 0, doneAt: 0, rev: 1, history: [{ at: at(6), by: 'dev-manager', byName: 'Bilal Khan', action: 'Logged by supervisor' }] }],
      ['kr2', { employeeId: 'EMP-0046', employeeName: 'Danish Raza', machineId: '0017', department: 'Merchandising', type: 'Advance', details: [{ label: 'Amount', value: 'PKR 8,000' }, { label: 'Reason', value: 'Asked at the kiosk' }], loggedBy: 'dev-manager', loggedByName: 'Bilal Khan', via: 'kiosk', sentTo: 'Accounts', status: 'In progress', createdAt: at(30), seenAt: at(20), doneAt: 0, rev: 2, history: [] }],
    ),
    shift_requests: o(
      ['sq1', { employeeId: 'EMP-0042', employeeName: 'Sara Ahmed', department: 'Merchandising', shift: 'office', fromDate: day(2), toDate: day(4), reason: 'Covering the morning delivery desk for three days.', status: 'waiting', requestedBy: 'dev-manager', requestedByName: 'Bilal Khan', createdAt: at(6), decidedBy: '', decidedByName: '', decidedAt: 0, decisionNote: '' }],
      ['sq2', { employeeId: 'EMP-0044', employeeName: 'Omar Farooq', department: 'Merchandising', shift: 'stitching', fromDate: day(5), toDate: day(5), reason: 'Helping the stitching floor with a rush order.', status: 'waiting', requestedBy: 'dev-manager', requestedByName: 'Bilal Khan', createdAt: at(30), decidedBy: '', decidedByName: '', decidedAt: 0, decisionNote: '' }],
      ['sq3', { employeeId: 'EMP-0046', employeeName: 'Danish Raza', department: 'Merchandising', shift: 'fulfilment', fromDate: day(-40), toDate: day(-38), reason: 'Packing support during the sale week.', status: 'approved', requestedBy: 'dev-manager', requestedByName: 'Bilal Khan', createdAt: at(1200), decidedBy: 'mustafa', decidedByName: 'Mustafa', decidedAt: at(1190), decisionNote: 'Fine for those three days.' }],
      ['sq4', { employeeId: 'EMP-0042', employeeName: 'Sara Ahmed', department: 'Merchandising', shift: 'cutting', fromDate: day(-60), toDate: day(-59), reason: 'Asked to learn the cutting table.', status: 'rejected', requestedBy: 'dev-manager', requestedByName: 'Bilal Khan', createdAt: at(1700), decidedBy: 'afnan', decidedByName: 'Afnan', decidedAt: at(1690), decisionNote: 'Not this month.' }],
    ),
    announcements: o(
      ann('an1', 'Eid holiday timings', 'The office is closed on the two days of Eid. Factory shifts follow the posted roster.', 'Everyone', true, false, 12),
      ann('an2', 'Fire drill on Thursday', 'A fire drill happens at 11 am. Please follow your floor warden and gather at the front gate.', 'Everyone', false, true, 5),
      ann('an3', 'Merchandising weekly review', 'The weekly review moves to Wednesday at 3 pm this month.', 'Merchandising', false, false, 20),
    ),
    announcement_reads: {},
    hrm_notifications: o(
      ['nt1', { type: 'leave', title: 'Leave request received', message: 'Your leave request is waiting for HR.', forUser: 'dev-worker', forRole: '', relatedTo: 'lv1', createdAt: at(5), readBy: [], priority: 'normal', actionRequired: false, actionUrl: 'hrm-leave' }],
      ['nt2', { type: 'leave', title: 'New leave request', message: 'Sara Ahmed asked for 2 days of casual leave.', forUser: '', forRole: 'owner_manager', relatedTo: 'lv1', createdAt: at(5), readBy: [], priority: 'high', actionRequired: true, actionUrl: 'hrm-leave' }],
    ),
    staff_directory: o(...PEOPLE.map((p) => [p.id, { employeeId: p.id, name: p.name, department: p.dept, designation: p.title, grade: p.grade, active: true }] as const)),
  }
}

/**
 * Phase 5 recruitment (STORED field names, from the mock's own cast, invented people). Dates are relative to the real clock so the screens always look current.
 * Built with the same logic the screens use (buildOpening / buildCandidate / buildChecklist), so a fixture can never drift from what a save writes.
 */
function phase5Fixtures(): Record<string, Record<string, Record<string, unknown>>> {
  const day = (n: number) => new Date(Date.now() + 5 * 3600000 + n * 86400000).toISOString().slice(0, 10)
  const at = (n: number) => Date.now() + n * 86400000
  const ctx = (n: number): R.Ctx => ({ now: at(n), today: day(n), by: 'dev-owner', byName: 'Imran Sheikh' })
  const form = (o: Partial<R.JobForm>): R.JobForm => ({ ...R.newForm(), ...o })
  const opening = (id: string, ref: string, status: R.OpeningStatus, ago: number, o: Partial<R.JobForm>, extra: Partial<R.OpeningDoc> = {}) => [id, { ...R.buildOpening(form(o), status, ctx(-ago), ref), ...extra } as unknown as Record<string, unknown>] as const
  /** A request that went through approval: filed by Mustafa, `yes` owner said yes at filing time, `no` (login -> reason) said no a little later (that closes it). */
  const request = (id: string, ref: string, ago: number, o: Partial<R.JobForm>, yesBy: string, no: Record<string, string> = {}) => {
    const c = { ...ctx(-ago), by: 'mustafa', byName: 'Mustafa' }
    const doc = R.fileRequest(form(o), c, ref, yesBy)
    for (const [l, why] of Object.entries(no)) {
      const m = R.answerRequest(doc, l, 'no', why, { ...c, now: c.now + 1800000 })
      if (m.ok) Object.assign(doc, m.data)
    }
    return [id, doc as unknown as Record<string, unknown>] as const
  }
  /** A channel row, built by the same logic the Add channel dialog uses. */
  const ch = (channel: string, ago: number, link: string, responses: number, by: string, status: R.ChannelStatus = 'Live', name = '', note = ''): R.Channel =>
    R.buildChannel({ channel, name, postedOn: day(-ago), link, responses: String(responses), status, note }, by, day(0))
  /** An old document has none of the three real fields (grade, notes, neededBy): strip them from a built one. */
  const legacy = (e: readonly [string, Record<string, unknown>]) => { const d = { ...e[1] }; delete d.grade; delete d.notes; delete d.neededBy; return [e[0], d] as const }
  /** An OLD-wizard document (what the 5 step Post a job form wrote): the old keys stay on it, so the screens prove they still read it. */
  const old = (o: Partial<R.OpeningDoc>): Partial<R.OpeningDoc> => ({
    reportsTo: 'Bilal Khan', urgent: false, responsibilities: ['Keep the station clean'], niceSkills: [], languages: ['Urdu'], machines: [], docsNeeded: ['CNIC copy'], benefits: ['Lunch'], payType: 'Fixed salary', overtime: false,
    sources: ['Walk-in', 'Rozee'], rounds: ['HR screen', 'Trade test'], reviewer: 'Bilal Khan', autoReject: false, questions: [], ...o,
  })
  const stitching = form({ title: 'Machine Operator, Stitching', dept: 'Stitching', vac: '4', expMin: '1', expMax: '4', skills: ['Overlock', 'Single needle', 'Reading a target sheet'], salMin: '40000', salMax: '55000', notes: 'We are growing the stitching floor for our winter knitwear orders.' })
  const stitchingOld = old({
    desig: 'Machine Operator', description: 'Stitch winter knitwear on the new line.', shift: R.DEPT_SHIFT.Stitching, issueDate: day(-23), closeDate: day(14), urgent: true, niceSkills: ['Flatlock', 'Knit fabric'], languages: ['Urdu', 'Punjabi'], machines: ['Single needle', 'Overlock'],
    physical: 'Can sit and work steadily for a full shift.', docsNeeded: ['CNIC copy', 'Experience letter', 'Photo'], payType: 'Piece rate', overtime: true, benefits: ['Lunch', 'Chai', 'Transport', 'Annual increment'],
    sources: ['Walk-in', 'Referral', 'Rozee', 'WhatsApp'], rounds: ['HR screen', 'Trade test', 'Manager interview'], autoReject: true,
    questions: [{ t: 'Have you worked on an overlock machine?', type: 'yn', must: true }, { t: 'Which machine did you use last?', type: 'txt', must: false }],
  })
  const plain = (title: string, dept: string, vac: string, a: string, b: string, notes: string, o: Partial<R.JobForm> = {}): Partial<R.JobForm> => ({ title, dept, vac, salMin: a, salMax: b, notes, ...o })
  const cand = (id: string, ref: string, name: string, opening: string, stage: R.Stage, source: string, phone: string, cnic: string, exp: number, ago: number, docs: string[], notes: Array<[number, string]>) =>
    [id, { ...R.buildCandidate({ name, opening, phone, source, expected: String(exp), cnicLast6: cnic, docs }, ctx(-ago), ref), stage, stageAt: at(-Math.max(0, ago - 2)), notes: notes.map(([n, text]) => ({ at: at(-n), by: 'dev-owner', text })) }] as const
  const iv = (id: string, ref: string, applicant: string, opening: string, round: string, who: string, mode: string, off: number, time: string, done?: [number, 'Hire' | 'No hire', string]) =>
    [id, { ...R.buildInterview({ applicant, round, mode, interviewer: who, date: day(off), time }, { opening } as R.CandidateDoc, ctx(Math.min(off, 0) - 1), ref), ...(done ? { status: 'Done', rating: done[0], recommendation: done[1], feedback: done[2], doneAt: at(off) } : {}) }] as const
  const done = (n: number) => R.DEFAULT_TEMPLATE.map((t, i) => ({ ...t, done: i < n, doneAt: i < n ? at(-3) : 0, doneBy: i < n ? 'dev-owner' : '' }))
  const list = (emp: string, name: string, title: string, joined: string, n: number, ago: number, pattern?: number[]) =>
    [emp, { ...R.buildChecklist({ id: emp, name, designation: title, joined }, R.DEFAULT_TEMPLATE, ctx(-ago)), items: pattern ? R.DEFAULT_TEMPLATE.map((t, i) => ({ ...t, done: !!pattern[i], doneAt: pattern[i] ? at(-2) : 0, doneBy: pattern[i] ? 'dev-owner' : '' })) : done(n) }] as const
  const o = (...e: ReadonlyArray<readonly [string, Record<string, unknown>]>) => Object.fromEntries(e)
  return {
    job_openings: o(
      legacy(opening('op1', 'OP-001', 'Open', 23, stitching, stitchingOld)),
      opening('op2', 'OP-002', 'Open', 16, plain('QC Checker', 'Quality Check', '2', '35000', '45000', 'Check finished garments against the approved sample and log defects.', { grade: 'Grade 3', skills: ['Defect logging', 'Reading a sample'], needed: day(12) }), { channels: [ch('LinkedIn', 14, 'https://www.linkedin.com/jobs/view/0000011', 12, 'Afnan'), ch('Rozee', 14, 'https://www.rozee.pk/job/0000012', 7, 'Afnan')] }),
      opening('op3', 'OP-003', 'On hold', 14, plain('Listing Executive', 'E-Commerce', '1', '50000', '65000', 'Write product listings and upload photos to the web store.', { grade: 'Grade 4', expMin: '2', expMax: '4', skills: ['Shopify', 'Product photography'] }), { channels: [ch('Facebook group', 10, 'https://www.facebook.com/groups/0000013/posts/0000014', 21, 'Mustafa')] }),
      opening('op4', 'OP-004', 'Open', 9, plain('Packer', 'Fulfilment', '3', '28000', '32000', 'Pack and label parcels for dispatch. Weekly pay. Replacing two people who left in November.', { grade: 'Grade 2', expMin: '0', expMax: '1', skills: ['Packing', 'Labelling'], needed: day(9) }), {
        channels: [ch('LinkedIn', 8, 'https://www.linkedin.com/jobs/view/0000001', 14, 'Afnan'), ch('Rozee', 8, 'https://www.rozee.pk/job/0000002', 9, 'Afnan'), ch('Facebook group', 6, 'https://www.facebook.com/groups/0000003/posts/0000004', 7, 'Mustafa'),
          ch('HR group', 0, '', 0, '', 'Not posted yet'), ch('Other', 4, '', 3, 'Mustafa', 'Closed', 'WhatsApp broadcast', 'Sent to the stitching leads to forward.')],
      }),
      legacy(opening('op5', 'OP-005', 'Closed', 66, plain('Cleaner', 'Cleaning', '1', '25000', '27000', 'Daily cleaning of the stitching and cutting floors.'), old({ closeDate: day(-40), issueDate: day(-66), description: 'Daily cleaning of the stitching and cutting floors.', sources: ['Walk-in'], rounds: ['HR screen'], reviewer: '' }))),
      opening('op6', 'OP-006', 'Filled', 30, plain('QC Inspector', 'Quality Check', '1', '45000', '55000', 'Final inspection before dispatch.', { grade: 'Grade 4', expMin: '3', expMax: '6', skills: ['AQL inspection'] }), { channels: [ch('LinkedIn', 28, 'https://www.linkedin.com/jobs/view/0000021', 12, 'Afnan'), ch('Rozee', 28, 'https://www.rozee.pk/job/0000022', 7, 'Afnan')] }),
      opening('op7', 'OP-007', 'Open', 2, plain('Embroidery Operator', 'Embroidery', '2', '36000', '46000', 'Run the embroidery heads on the new line.', { grade: 'Grade 3', expMin: '1', expMax: '3', skills: ['Embroidery handling'], needed: day(20) })),
      // Both-owner approval (the dev owner answers as the first owner, afnan): one waiting for him (Ammar already said yes, filed by Mustafa), one that was declined.
      request('op8', 'OP-008', 1, plain('Stitching Helper', 'Stitching', '2', '30000', '38000', 'Replacing two leavers on line 2.', { grade: 'Grade 2', skills: ['Machine stitching'], needed: day(18) }), 'ammar'),
      request('op9', 'OP-009', 4, plain('Packing Assistant', 'Fulfilment', '1', '27000', '30000', 'Extra hand for the weekend dispatch.', { grade: 'Grade 1' }), 'ammar', { afnan: 'Headcount is full until March.' }),
    ),
    job_applicants: o(
      cand('ca1', 'CA-001', 'Hassan Raza', 'op1', 'Screening', 'Walk-in', '0312-4455012', '482913', 38000, 5, ['CNIC copy', 'Experience letter'], [[5, 'Walked in with a friend of Hira Siddiqui. Has 3 years on overlock.'], [2, 'Phone screen done. Can join in 10 days.']]),
      cand('ca2', 'CA-002', 'Fatima Noor', 'op1', 'Interview', 'Referral', '0333-7712980', '305517', 40000, 8, ['CNIC copy', 'Photo'], [[8, 'Referred by Nasreen Bibi.'], [3, 'Passed the machine test, 38 pieces in the hour.']]),
      cand('ca3', 'CA-003', 'Bushra Akram', 'op1', 'Applied', 'Rozee', '0345-2210076', '771204', 36000, 1, ['CV'], [[1, 'Applied on Rozee. Not called yet.']]),
      cand('ca4', 'CA-004', 'Usman Ghani', 'op2', 'Offer', 'LinkedIn', '0300-8854410', '219078', 42000, 13, ['CNIC copy', 'CV', 'Degree'], [[13, 'Found through LinkedIn search.'], [2, 'Final round done, panel says hire.'], [1, 'Offer of PKR 41,000 sent. Waiting for reply.']]),
      cand('ca5', 'CA-005', 'Ali Hamza', 'op2', 'Interview', 'Rozee', '0321-6603391', '640852', 38000, 7, ['CNIC copy', 'CV'], [[7, 'Applied on Rozee.'], [1, 'Phone interview booked.']]),
      cand('ca6', 'CA-006', 'Saira Kanwal', 'op3', 'Screening', 'LinkedIn', '0302-1987734', '893360', 55000, 10, ['CV', 'Portfolio link'], [[10, 'Strong portfolio. Opening is on hold, so we are keeping her warm.']]),
      cand('ca7', 'CA-007', 'Noman Ashraf', 'op4', 'Hired', 'Walk-in', '0313-5540028', '356791', 30000, 8, ['CNIC copy', 'Photo', 'Bank details'], [[8, 'Walked in, packed 40 parcels in a trial hour.'], [3, 'Interview passed. Offer accepted at PKR 30,000.'], [1, 'Joining on the 21st.']]),
      cand('ca8', 'CA-008', 'Zeeshan Butt', 'op4', 'Rejected', 'Instagram', '0334-9082215', '128847', 32000, 6, ['CNIC copy'], [[6, 'Applied through an Instagram post.'], [4, 'Not a fit, wants a desk job.']]),
    ),
    interviews: o(
      iv('iv1', 'IV-001', 'ca6', 'op3', 'Round 1', 'Sara Ahmed', 'Phone', 4, '15:00'),
      iv('iv2', 'IV-002', 'ca2', 'op1', 'Round 1', 'Hira Siddiqui', 'In person', 0, '11:30'),
      iv('iv3', 'IV-003', 'ca5', 'op2', 'Round 1', 'Bilal Khan', 'Phone', 1, '10:00'),
      iv('iv4', 'IV-004', 'ca1', 'op1', 'Round 1', 'Hira Siddiqui', 'In person', 5, '10:30'),
      iv('iv5', 'IV-005', 'ca4', 'op2', 'Round 2', 'Imran Sheikh', 'In person', -2, '14:30', [4, 'Hire', 'Calm, knows the defect list well. Needs a week with the sample room.']),
      iv('iv6', 'IV-006', 'ca7', 'op4', 'Round 1', 'Imran Sheikh', 'In person', -3, '09:30', [5, 'Hire', 'Fast and neat. Ready for the dispatch table.']),
      iv('iv7', 'IV-007', 'ca8', 'op4', 'Round 1', 'Imran Sheikh', 'Phone', -4, '12:00', [2, 'No hire', 'Looking for office work, not floor work.']),
    ),
    onboarding_tasks: o(
      list('EMP-0046', 'Danish Raza', 'Assistant Merchandiser', '2026-11-16', 13, 30),
      list('EMP-0045', 'Maryam Qureshi', 'Merchandiser', '2026-12-01', 0, 15, [1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 0]),
      list('EMP-0044', 'Omar Farooq', 'Merchandiser', '2026-12-08', 0, 8, [1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 0, 0]),
      list('EMP-0043', 'Hira Siddiqui', 'Senior Merchandiser', '2026-12-14', 0, 3, [1, 1, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0]),
    ),
  }
}
