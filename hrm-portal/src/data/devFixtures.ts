// FAKE data for the localhost-only dev simulation (?devrole=...) and for Playwright. Invented people, no real names, nothing here
// is ever shipped as data: the module is only used when `session.dev` is true, which `devSimulationAllowed` limits to localhost.
// `?devhier=none` removes every reportsTo so the "Hierarchy not set up yet" state can be shown.
import { FakeAdapter } from './fakeAdapter'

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
export function devFloor(): boolean {
  try {
    return new URLSearchParams(location.search).get('devfloor') === '1' || sessionStorage.getItem('hrm-portal-devfloor') === '1'
  } catch {
    return false
  }
}
/** `?devholidays=1` (localhost simulation only) seeds a saved 2026 list in the shape the main app stores: [{date, name}], the mock's own list. */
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
    if (new URLSearchParams(location.search).get('devfloor') === '1') sessionStorage.setItem('hrm-portal-devfloor', '1')
  } catch {
    /* ignore */
  }
}

export function devFixtureAdapter(opts: { hierarchy?: boolean; floor?: boolean; holidays?: boolean } = {}): FakeAdapter {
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
    for (const f of FLOOR)
      employees[f.id] = { name: f.name, username: f.name.toLowerCase().replace(/\s+/g, '.'), designation: f.dept + ' operator', department: f.dept, joinDate: f.join || '2024-02-01', k40UserId: f.k40, paygrade: f.grade, status: 'active', basicSalary: f.basic, advanceBalance: f.id === 'EMP-0103' ? 5000 : 0, loanMonthlyDeduction: 0, ...(f.pay ? { payType: f.pay } : {}) }
  const fx = phase3Fixtures(!!opts.floor)
  if (opts.holidays) (fx.hrm_policies.main as Record<string, unknown>).holidays = DEV_HOLIDAYS.map((h) => ({ ...h }))
  return new FakeAdapter({ employees, user_profiles: profiles, ...phase2Fixtures(), ...fx })
}

/** Phase 3: shift templates + overtime switched on, one correction, one excuse, one approved overtime day. Relative to today. */
function phase3Fixtures(floor: boolean): Record<string, Record<string, Record<string, unknown>>> {
  const day = (n: number) => new Date(Date.now() + 5 * 3600000 + n * 86400000).toISOString().slice(0, 10)
  const month1 = day(0).slice(0, 8) + '01'
  const out: Record<string, Record<string, Record<string, unknown>>> = {
    attendance_corrections: {},
    attendance_excuses: {},
    overtime_approvals: {},
    policy_change_log: {},
  }
  if (floor) {
    out.attendance_corrections['EMP-0102_' + day(-3)] = { employeeId: 'EMP-0102', employeeName: 'Nadia Perveen', date: day(-3), type: 'day_present', ops: [], dayStatus: 'present', reason: 'The machine was down all morning that day.', status: 'active', by: 'mustafa', byName: 'Mustafa', at: Date.now() - 3 * 86400000, edits: [] }
    out.attendance_excuses['EMP-0103_' + day(-2) + '_missingOut'] = { employeeId: 'EMP-0103', employeeName: 'Rafiq Ahmed', date: day(-2), kind: 'missingOut', reason: 'machine_fault', by: 'mustafa', byName: 'Mustafa', at: Date.now() - 2 * 86400000 }
    out.overtime_approvals['EMP-0105_' + day(-4)] = { employeeId: 'EMP-0105', employeeName: 'Tariq Mehmood', date: day(-4), kind: 'weekday', computedMinutes: 90, approvedMinutes: 75, status: 'approved', by: 'mustafa', byName: 'Mustafa', at: Date.now() - 4 * 86400000, edits: [] }
  }
  return {
    ...out,
    hrm_policies: {
      main: {
        leaveActive: true, leaveFrom: '2026-01-01', leaveDaysAnnual: 14, leaveDaysCasual: 8, leaveDaysSick: 8, holidays: [],
        shiftTemplatesActive: true, shiftTemplatesFrom: month1, lateCountBeforeAbsent: 3, earlyLeaveCountBeforeAbsent: 3, missingOutCountBeforeAbsent: 3, earlyLeaveDeductFrom: month1,
        defaultShiftStart: '09:00', defaultShiftEnd: '17:00', lateGraceMinutes: 30, overtimeActive: true, overtimeFrom: month1, otMinGrade: 'P3', workingDaysPerMonth: 26,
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
      ['ar2', { employeeId: 'EMP-0044', employeeName: 'Omar Farooq', employeeUsername: 'omar.f', day: day(-3), reason: 'Machine fault', fix: 'Whole day', time: '', note: 'The machine at the gate was down all morning.', status: 'waiting', createdAt: at(40), decidedBy: '', decidedByName: '', decidedAt: 0, decisionNote: '' }],
    ),
    advance_requests: o(['ad1', { employeeId: 'EMP-0042', employeeName: 'Sara Ahmed', amount: 15000, reason: 'Medical bill for a parent.', requestedBy: 'dev-worker', requestedAt: at(50), status: 'pending', approvedBy: '', approvedAt: 0, rejectionReason: '', paidVia: '', paidOn: '', paidBy: '', notes: '', monthDeductionPlan: 2, remainingBalance: 0 }]),
    kiosk_requests: o(
      ['kr1', { employeeId: 'EMP-0046', employeeName: 'Danish Raza', machineId: '0017', department: 'Merchandising', type: 'Leave', details: [{ label: 'From', value: day(3) }, { label: 'To', value: day(4) }, { label: 'Leave type', value: 'Casual' }, { label: 'Reason', value: 'Family function' }], loggedBy: 'dev-manager', loggedByName: 'Bilal Khan', via: 'supervisor', sentTo: 'HR', status: 'Open', createdAt: at(6), seenAt: 0, doneAt: 0, rev: 1, history: [{ at: at(6), by: 'dev-manager', byName: 'Bilal Khan', action: 'Logged by supervisor' }] }],
      ['kr2', { employeeId: 'EMP-0046', employeeName: 'Danish Raza', machineId: '0017', department: 'Merchandising', type: 'Advance', details: [{ label: 'Amount', value: 'PKR 8,000' }, { label: 'Reason', value: 'Asked at the kiosk' }], loggedBy: 'dev-manager', loggedByName: 'Bilal Khan', via: 'kiosk', sentTo: 'Accounts', status: 'In progress', createdAt: at(30), seenAt: at(20), doneAt: 0, rev: 2, history: [] }],
    ),
    announcements: o(
      ann('an1', 'Eid holiday timings', 'The office is closed on the two days of Eid. Factory shifts follow the posted roster.', 'Everyone', true, false, 12),
      ann('an2', 'Fire drill on Thursday', 'A fire drill happens at 11 am. Please follow your floor warden and gather at the front gate.', 'Everyone', false, true, 5),
      ann('an3', 'Merchandising weekly review', 'The weekly review moves to Wednesday at 3 pm this month.', 'Merchandising', false, false, 20),
    ),
    announcement_reads: {},
    hrm_notifications: o(
      ['nt1', { type: 'leave', title: 'Leave request received', message: 'Your leave request is waiting for Mustafa.', forUser: 'dev-worker', forRole: '', relatedTo: 'lv1', createdAt: at(5), readBy: [], priority: 'normal', actionRequired: false, actionUrl: 'hrm-leave' }],
      ['nt2', { type: 'leave', title: 'New leave request', message: 'Sara Ahmed asked for 2 days of casual leave.', forUser: '', forRole: 'owner_manager', relatedTo: 'lv1', createdAt: at(5), readBy: [], priority: 'high', actionRequired: true, actionUrl: 'hrm-leave' }],
    ),
    staff_directory: o(...PEOPLE.map((p) => [p.id, { employeeId: p.id, name: p.name, department: p.dept, designation: p.title, grade: p.grade, active: true }] as const)),
  }
}
