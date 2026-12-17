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

export function devFixtureAdapter(opts: { hierarchy?: boolean } = {}): FakeAdapter {
  const hier = opts.hierarchy !== false
  const employees: Record<string, Record<string, unknown>> = {}
  const profiles: Record<string, Record<string, unknown>> = {}
  for (const p of PEOPLE) {
    employees[p.id] = {
      name: p.name, username: p.user, designation: p.title, department: p.dept, joinDate: '2022-03-14', k40UserId: '17',
      shiftStart: '09:00', shiftEnd: '18:00', paygrade: p.grade, status: 'active', ...(hier && p.boss ? { reportsTo: p.boss } : {}),
    }
    // `empId` and `reportsTo` on a profile are ADDITIVE fields that do not exist in live data yet; the fixture shows the state once
    // the hierarchy builder (Ammar, later) has written them.
    const uid = p.user.startsWith('dev-') ? p.user : `dev-${p.id}`
    profiles[uid] = { uid, username: p.user, displayName: p.name, jobTitle: p.title, department: p.dept, about: p.about || '', askMe: p.ask || [], ...(p.banner ? { banner: p.banner } : {}), ...(hier ? { empId: p.id, ...(p.boss ? { reportsTo: p.boss } : {}) } : {}) }
  }
  return new FakeAdapter({ employees, user_profiles: profiles, ...phase2Fixtures() })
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
    hrm_policies: { main: { leaveActive: true, leaveFrom: '2026-01-01', leaveDaysAnnual: 14, leaveDaysCasual: 8, leaveDaysSick: 8, holidays: [] } },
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
