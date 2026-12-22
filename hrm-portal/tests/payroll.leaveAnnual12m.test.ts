// Golden payroll cases for "Annual leave starts after 12 months of continuous service" (leaveAnnualAfterMonths), through the real draft path (same harness as payroll.leaveV2.test.ts):
//  - a person with 12+ months of service, a blank join date, or the batch-seed join date: byte-for-byte the leave rules v2 slip (Annual first, then Casual)
//  - a person under 12 months: the absence comes off Casual, and when Casual is 0 the day stays an absence and pay is docked; approved requests are unchanged
//  - the policy key 0 = from day one, and a key that is absent = 12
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
interface Setup { policy?: Row; absent?: string[]; requests?: Array<[string, Row]>; adjustments?: Array<[string, Row]>; emp?: Row; others?: Row[] }
async function slipOf(o: Setup) {
  fake = new FakeAdapter({
    employees: { e1: emp(o.emp ?? {}), ...Object.fromEntries((o.others ?? []).map((x, i) => ['x' + i, x])) }, payslips: {}, loans: {}, advance_requests: {}, employee_purchases: {},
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

// the leave starts 2026-11-01 here, so a person who joined 2026-06-15 has Annual from 2027-06-15 (12 months), 2026-12-15 with 6 months
const NEW = { joinDate: '2026-06-15' }
describe('12 months of service: who comes off what', () => {
  it('12+ months of service: the absence comes off Annual, exactly as before', async () => {
    const x = await slipOf({ absent: ['2026-11-04'], policy: LEAVE, emp: { joinDate: '2025-10-31' } })
    expect(x.ld).toEqual(['2026-11-04:annual:auto'])
    expect(x.absent).toBe(0)
    const base = await slipOf({ absent: ['2026-11-04'], policy: LEAVE })
    expect(x.slip.netPayable).toBe(base.slip.netPayable)
    expect(x.slip.attendance).toEqual(base.slip.attendance)
  })
  it('under 12 months: the absence comes off Casual and nothing is docked', async () => {
    const x = await slipOf({ absent: ['2026-11-04'], policy: LEAVE, emp: NEW })
    expect(x.ld).toEqual(['2026-11-04:casual:auto'])
    expect(x.absent).toBe(0)
    expect(x.dock).toBe(0)
  })
  it('under 12 months and Casual used up: the day stays an absence and one day of pay is docked, Annual is not touched', async () => {
    const x = await slipOf({ absent: ['2026-11-04', '2026-11-05', '2026-11-06'], policy: { ...LEAVE, leaveDaysCasual: 2 }, emp: NEW })
    expect(x.ld).toEqual(['2026-11-04:casual:auto', '2026-11-05:casual:auto'])
    expect(x.absent).toBe(1)
    expect(x.dock).toBe(RATE)
  })
  it('under 12 months with Casual 0: docked, as if Annual did not exist', async () => {
    const x = await slipOf({ absent: ['2026-11-04'], policy: { ...LEAVE, leaveDaysCasual: 0 }, emp: NEW })
    expect(x.ld).toEqual([])
    expect(x.absent).toBe(1)
    expect(x.dock).toBe(RATE)
  })
  it('an approved Annual request is unchanged (it was approved before the rule, or by an approver)', async () => {
    const x = await slipOf({ absent: ['2026-11-04'], policy: LEAVE, emp: NEW, requests: [lv('l1', 'annual', ['2026-11-04'])] })
    expect(x.absent).toBe(0)
    expect(x.ld).toEqual(['2026-11-04:annual'])
  })
  it('the day Annual starts: an absence on or after it comes off Annual (join 2025-11-04 + 12 months = 2026-11-04)', async () => {
    const x = await slipOf({ absent: ['2026-11-03', '2026-11-04'], policy: LEAVE, emp: { joinDate: '2025-11-04' } })
    expect(x.ld).toEqual(['2026-11-03:casual:auto', '2026-11-04:annual:auto'])
  })
  it('a blank join date, and the batch-seed join date shared by five people, count as eligible: Annual first', async () => {
    const blank = await slipOf({ absent: ['2026-11-04'], policy: LEAVE, emp: { joinDate: '' } })
    expect(blank.ld).toEqual(['2026-11-04:annual:auto'])
    const seeded = await slipOf({ absent: ['2026-11-04'], policy: LEAVE, emp: { joinDate: '2026-10-01' }, others: [1, 2, 3, 4].map((i) => emp({ name: 'Seed ' + i, username: 'seed' + i, joinDate: '2026-10-01', k40UserId: String(200 + i) })) })
    expect(seeded.ld).toEqual(['2026-11-04:annual:auto'])
  })
  it('leaveAnnualAfterMonths 0 = from day one, 6 = Annual from the sixth month, absent key = 12', async () => {
    expect((await slipOf({ absent: ['2026-11-04'], policy: { ...LEAVE, leaveAnnualAfterMonths: 0 }, emp: { joinDate: '2026-10-20' } })).ld).toEqual(['2026-11-04:annual:auto'])
    expect((await slipOf({ absent: ['2026-11-04'], policy: { ...LEAVE, leaveAnnualAfterMonths: 6 }, emp: { joinDate: '2026-04-01' } })).ld).toEqual(['2026-11-04:annual:auto'])
    expect((await slipOf({ absent: ['2026-11-04'], policy: { ...LEAVE, leaveAnnualAfterMonths: 6 }, emp: { joinDate: '2026-08-01' } })).ld).toEqual(['2026-11-04:casual:auto'])
    expect((await slipOf({ absent: ['2026-11-04'], policy: LEAVE, emp: NEW })).ld).toEqual(['2026-11-04:casual:auto'])
  })
  it('before leaveFrom, or with leave off or auto-deduct off, the rule changes nothing (same slip as a person with 12+ months)', async () => {
    const absent = ['2026-11-04']
    for (const policy of [{ ...LEAVE, leaveFrom: '2027-01-01' }, { ...LEAVE, leaveActive: false }, { ...LEAVE, leaveAutoDeduct: false }]) {
      const a = await slipOf({ absent, policy, emp: NEW })
      const b = await slipOf({ absent, policy, emp: { joinDate: '2020-01-01' } })
      expect(a.slip.netPayable).toBe(b.slip.netPayable)
      expect(a.slip.attendance).toEqual(b.slip.attendance)
    }
  })
  it('a reversal of a day that came off Casual puts it back on Casual', async () => {
    const x = await slipOf({ absent: ['2026-11-04'], policy: LEAVE, emp: NEW, adjustments: [adj('2026-11-04', 'casual')] })
    expect(x.absent).toBe(0)
    expect(x.ld).toEqual([])
  })
})
