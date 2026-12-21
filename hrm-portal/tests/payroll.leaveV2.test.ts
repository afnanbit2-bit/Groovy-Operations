// Golden payroll cases for leave rules v2 (what an absence with no request comes off, and what pay is docked), through the real draft path:
// freshSpanReader (reads the leave year, the requests and the reversals) -> computeRange -> the slip. Fake people only; no real pay data.
//  - legacy: with leave off, auto-deduct off, or before leaveFrom the slip is exactly what it was before
//  - an absence with Annual left costs nothing; Annual 0 with Casual left costs nothing; both 0 docks one day; a half-day absence docks nothing while Annual has 0.5 left
//  - Sundays and approved holidays are never absences; a reversal puts the day back; a request spills over onto Casual and Annual-with-no-request days are judged after it
import { describe, it, expect, beforeEach } from 'vitest'
import { FakeAdapter } from '@/data/fakeAdapter'
import { FakeAttendanceSource } from '@/data/attendanceSource'
import { ScopedStore } from '@/data/scope'
import { storedRow } from '@/data/registry'
import { saveDraft, type PayEnv, type Row } from '@/stores/payrollWriter'
import { freshSpanReader } from '@/logic/payrollDraft'

const TODAY = '2026-12-17'
const HOLIDAY = '2026-11-23' // a Monday
const POL = { attendanceCountsFrom: '2026-11-01', shiftTemplatesActive: true, shiftTemplatesFrom: '2026-11-01', workingDaysPerMonth: 26, defaultShiftStart: '09:00', defaultShiftEnd: '17:00', lateGraceMinutes: 30, holidays: [{ date: HOLIDAY, name: 'Test Holiday' }] }
const LEAVE = { leaveActive: true, leaveFrom: '2026-11-01', leaveDaysAnnual: 7, leaveDaysCasual: 5, leaveDaysSick: 7 }
const emp = (o: Row = {}): Row => ({ name: 'Rabia Aslam', username: 'rabia', status: 'active', payCycle: 'monthly', payType: 'fixed', basicSalary: 26000, joinDate: '2025-01-01', paygrade: 'P2', k40UserId: '101', advanceBalance: 0, loanBalance: 0, loanMonthlyDeduction: 0, department: 'Stitching', ...o })
const punch = (d: string, time: string, type: string) => ({ userId: '101', time, type, timestamp: d + 'T' + time })
const NOV = '2026-11-01'
const dow = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay()
const NOV_DAYS = Array.from({ length: 30 }, (_, i) => '2026-11-' + String(i + 1).padStart(2, '0'))
/** Everyone punches on time on every working day of November except `absent` (and Sundays and the holiday, when nobody comes). */
const feed = (absent: string[]) => Object.fromEntries(NOV_DAYS.filter((d) => dow(d) !== 0 && d !== HOLIDAY && !absent.includes(d)).map((d) => [d, { '101': { a: punch(d, '09:00', 'in'), b: punch(d, '17:00', 'out') } }]))
let fake: FakeAdapter
let src: FakeAttendanceSource
const rowsOf = (c: string): Row[] => [...((fake['store'].get(c) as Map<string, Row> | undefined) ?? new Map<string, Row>()).entries()].map(([id, d]) => ({ ...d, _id: id }))
let clock = 1796000000000
function env(): PayEnv {
  const store = new ScopedStore(fake, { uid: 'u', role: 'owner', username: 'afnan', empId: null } as never)
  const lists = () => ({ slips: rowsOf('payslips'), emps: rowsOf('employees'), policies: (fake.peek('hrm_policies', 'main') as Row | null) ?? null })
  return {
    store, u: 'afnan', name: 'Afnan', canManage: true, canProcess: true, writeOn: true, log: undefined, lists,
    today: () => TODAY, now: () => (clock += 1000),
    readSpan: freshSpanReader({ source: () => src, listRange: (d, f, a, b) => store.listRange<Row>(d, f, a, b), listAll: (d) => store.list<Row>(d), people: () => lists().emps, rawPolicies: () => lists().policies, today: () => TODAY, stored: (d, r) => storedRow(d, r) as Row }),
  }
}
const lv = (id: string, type: string, dates: string[], o: Row = {}): [string, Row] => [id, { employeeId: 'e1', employeeName: 'Rabia Aslam', employeeUsername: 'rabia', type, from: dates[0], to: dates[dates.length - 1], halfDay: false, days: dates.length, dates, reason: 'A family matter', status: 'approved', requestedBy: 'afnan', requestedByName: 'Afnan', onBehalf: true, createdAt: 1, decidedBy: 'mustafa', decidedByName: 'Mustafa', decidedAt: 2, note: '', rev: 2, edits: [], ...o }]
const adj = (date: string, type = 'annual', days = 1): [string, Row] => ['e1_' + date, { employeeId: 'e1', employeeName: 'Rabia Aslam', employeeUsername: 'rabia', date, type, days, reason: 'approved on the paper register', by: 'mustafa', byName: 'Mustafa', createdAt: 5 }]
interface Setup { policy?: Row; absent?: string[]; requests?: Array<[string, Row]>; adjustments?: Array<[string, Row]> }
async function slipOf(o: Setup) {
  fake = new FakeAdapter({
    employees: { e1: emp() }, payslips: {}, loans: {}, advance_requests: {}, employee_purchases: {},
    hrm_policies: { main: { ...POL, ...(o.policy ?? {}) } }, leave_requests: Object.fromEntries(o.requests ?? []), leave_adjustments: Object.fromEntries(o.adjustments ?? []),
  })
  src = new FakeAttendanceSource(feed(o.absent ?? []))
  const r = await saveDraft(env(), 'e1', NOV)
  if (!r.ok) throw new Error('save failed: ' + JSON.stringify(r))
  const att = r.slip.attendance as Row
  return { slip: r.slip as Row, absent: r.slip.effectiveAbsentDays as number, dock: r.slip.absentDeduction as number, ld: ((att.leaveDays as Row[]) || []).map((x) => x.d + ':' + x.t + (x.half ? ':half' : '') + (x.auto ? ':auto' : '')) }
}
beforeEach(() => { clock = 1796000000000 })
const RATE = Math.round(26000 / 26)

describe('legacy: nothing changes unless leave is in force, from leaveFrom, with auto-deduct on', () => {
  const absent = ['2026-11-04', '2026-11-05']
  it('leave off: two absences are two docked days and no leave day is recorded', async () => {
    const x = await slipOf({ absent })
    expect(x.absent).toBe(2)
    expect(x.dock).toBe(2 * RATE)
    expect(x.ld).toEqual([])
    expect(x.slip.attendance).not.toHaveProperty('leaveDays')
  })
  it('leave on but auto-deduct off, or leave opening after the period: the same slip, figure for figure', async () => {
    const off = await slipOf({ absent })
    for (const policy of [{ ...LEAVE, leaveAutoDeduct: false }, { ...LEAVE, leaveFrom: '2027-01-01' }, { ...LEAVE, leaveActive: false }]) {
      const x = await slipOf({ absent, policy })
      expect(x.absent).toBe(off.absent)
      expect(x.dock).toBe(off.dock)
      expect(x.ld).toEqual([])
      expect(x.slip.netPayable).toBe(off.slip.netPayable)
      expect(x.slip.attendance).toEqual(off.slip.attendance)
    }
  })
  it('approved leave is not an absence with auto-deduct off either (the old behaviour)', async () => {
    const x = await slipOf({ absent, policy: { ...LEAVE, leaveAutoDeduct: false }, requests: [lv('l1', 'annual', ['2026-11-04', '2026-11-05'])] })
    expect(x.absent).toBe(0)
    expect(x.dock).toBe(0)
    expect(x.ld).toEqual(['2026-11-04:annual', '2026-11-05:annual'])
  })
})

describe('an absence with no request', () => {
  it('Annual left: nothing is docked, and the slip says the day came off Annual', async () => {
    const x = await slipOf({ absent: ['2026-11-04'], policy: LEAVE })
    expect(x.absent).toBe(0)
    expect(x.dock).toBe(0)
    expect(x.ld).toEqual(['2026-11-04:annual:auto'])
  })
  it('Annual 0 and Casual left: nothing is docked, the day comes off Casual', async () => {
    const x = await slipOf({ absent: ['2026-11-04'], policy: { ...LEAVE, leaveDaysAnnual: 0 } })
    expect(x.absent).toBe(0)
    expect(x.dock).toBe(0)
    expect(x.ld).toEqual(['2026-11-04:casual:auto'])
  })
  it('both 0: the day stays an absence and one day of pay is docked, as today', async () => {
    const x = await slipOf({ absent: ['2026-11-04'], policy: { ...LEAVE, leaveDaysAnnual: 0, leaveDaysCasual: 0 } })
    expect(x.absent).toBe(1)
    expect(x.dock).toBe(RATE)
    expect(x.ld).toEqual([])
  })
  it('Annual 1, Casual 1: the third absence is the first to be docked; the first two come off Annual then Casual', async () => {
    const x = await slipOf({ absent: ['2026-11-04', '2026-11-05', '2026-11-06'], policy: { ...LEAVE, leaveDaysAnnual: 1, leaveDaysCasual: 1 } })
    expect(x.ld).toEqual(['2026-11-04:annual:auto', '2026-11-05:casual:auto'])
    expect(x.absent).toBe(1)
    expect(x.dock).toBe(RATE)
  })
  it('sick leave is never taken automatically: with Sick 7 and nothing else, the day is docked', async () => {
    const x = await slipOf({ absent: ['2026-11-04'], policy: { ...LEAVE, leaveDaysAnnual: 0, leaveDaysCasual: 0, leaveDaysSick: 7 } })
    expect(x.absent).toBe(1)
    expect(x.ld).toEqual([])
  })
  it('the allowance of the whole leave year counts, not only this month: absences before the period already used it', async () => {
    // leave opened on Fri 30 Oct (the leave year starts the same day); the dummy feed has no punches for 30 and 31 Oct, so those two days used Annual 1 and Casual 1 before the period starts
    const x = await slipOf({ absent: ['2026-11-04'], policy: { ...LEAVE, leaveFrom: '2026-10-30', leaveYearStart: '10-30', leaveDaysAnnual: 1, leaveDaysCasual: 1 } })
    expect(x.ld).toEqual([])
    expect(x.absent).toBe(1)
    expect(x.dock).toBe(RATE)
  })
})

describe('Sundays and approved holidays', () => {
  it('are never absences and never use leave: nobody punched on them and nothing is docked or deducted', async () => {
    const x = await slipOf({ absent: [], policy: LEAVE })
    expect(NOV_DAYS.filter((d) => dow(d) === 0).length).toBeGreaterThan(3)
    expect(x.absent).toBe(0)
    expect(x.dock).toBe(0)
    expect(x.ld).toEqual([])
  })
  it('a leave request across a Sunday and the holiday is not charged for them', async () => {
    const dates = ['2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24']
    const x = await slipOf({ absent: dates, policy: { ...LEAVE, leaveAutoDeduct: false }, requests: [lv('l1', 'annual', dates.filter((d) => dow(d) !== 0 && d !== HOLIDAY), { days: 3 })] })
    expect(x.absent).toBe(0)
    expect(x.dock).toBe(0)
  })
})

describe('half-days', () => {
  it('a half-day absence takes 0.5 from Annual and nothing is docked', async () => {
    // a person who punched in only (half a day) is not an absence here; the half-day absence comes from an approved half-day request for the other half
    const x = await slipOf({ absent: ['2026-11-04'], policy: LEAVE, requests: [lv('h1', 'casual', ['2026-11-04'], { halfDay: true, days: 0.5 })] })
    // the approved half covers half the day (Casual 0.5); the other half is an absence and comes off Annual 0.5
    expect(x.absent).toBe(0)
    expect(x.dock).toBe(0)
    expect(x.ld.sort()).toEqual(['2026-11-04:annual:half:auto', '2026-11-04:casual:half'])
  })
  it('the other half of an approved half-day is docked when Annual and Casual are used up', async () => {
    const x = await slipOf({ absent: ['2026-11-04'], policy: { ...LEAVE, leaveDaysAnnual: 0, leaveDaysCasual: 1 }, requests: [lv('h1', 'casual', ['2026-11-04'], { halfDay: true, days: 0.5 })] })
    // the request takes Casual 0.5; the other half takes Casual 0.5 automatically (Annual is 0): nothing is docked
    expect(x.dock).toBe(0)
    const y = await slipOf({ absent: ['2026-11-04'], policy: { ...LEAVE, leaveDaysAnnual: 0, leaveDaysCasual: 0.5 }, requests: [lv('h2', 'sick', ['2026-11-04'], { halfDay: true, days: 0.5 })] })
    // Casual 0.5 is not a whole number of days a year (the policy takes whole days): it reads as not set, so half the day is docked
    expect(y.absent).toBe(0.5)
  })
})

describe('a reversal puts the day back', () => {
  it('a reversed absence is no absence at all: nothing docked, nothing used, and the next day takes the allowance', async () => {
    const pol = { ...LEAVE, leaveDaysAnnual: 1, leaveDaysCasual: 0 }
    const before = await slipOf({ absent: ['2026-11-04', '2026-11-05'], policy: pol })
    expect(before.ld).toEqual(['2026-11-04:annual:auto'])
    expect(before.absent).toBe(1)
    const after = await slipOf({ absent: ['2026-11-04', '2026-11-05'], policy: pol, adjustments: [adj('2026-11-04')] })
    expect(after.ld).toEqual(['2026-11-05:annual:auto'])
    expect(after.absent).toBe(0)
    expect(after.dock).toBe(0)
  })
  it('reversing a day that was not an absence changes nothing', async () => {
    const a = await slipOf({ absent: ['2026-11-04'], policy: LEAVE })
    const b = await slipOf({ absent: ['2026-11-04'], policy: LEAVE, adjustments: [adj('2026-11-10')] })
    expect(b.ld).toEqual(a.ld)
    expect(b.slip.netPayable).toBe(a.slip.netPayable)
  })
})

describe('a request spills over', () => {
  it('Casual 2 and a 3 day Casual request: it takes Casual 2 and 1 day of Annual; an absence afterwards comes off Annual (6 left of 7)', async () => {
    const dates = ['2026-11-09', '2026-11-10', '2026-11-11']
    const x = await slipOf({ absent: [...dates, '2026-11-18'], policy: { ...LEAVE, leaveDaysCasual: 2 }, requests: [lv('l1', 'casual', dates)] })
    // the request itself is not an absence; 18 Nov is: Annual 7 - 1 (spill) = 6 left, so it is covered
    expect(x.ld.filter((s) => s.endsWith(':auto'))).toEqual(['2026-11-18:annual:auto'])
    expect(x.ld.filter((s) => !s.endsWith(':auto')).length).toBe(3)
    expect(x.absent).toBe(0)
    expect(x.dock).toBe(0)
  })
  it('a pending request already holds its days: the absences take what is left after it', async () => {
    const dates = ['2026-11-25', '2026-11-26', '2026-11-27']
    const x = await slipOf({ absent: ['2026-11-04', '2026-11-05'], policy: { ...LEAVE, leaveDaysAnnual: 3, leaveDaysCasual: 0 }, requests: [lv('p1', 'annual', dates, { status: 'pending' })] })
    // Annual 3 is all held by the pending request, so both absences are docked
    expect(x.ld).toEqual([])
    expect(x.absent).toBe(2)
  })
})
