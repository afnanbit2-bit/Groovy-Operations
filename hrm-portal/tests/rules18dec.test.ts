import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'
import * as S from '@/logic/shifts'

// Ammar's payroll rule changes of 18 Dec 2026, in the portal port AND the original js/hrm-shifts.js, side by side:
//   1. the 3-hour daily overtime cap is enforced (computed minutes and approved minutes), 2. a Sunday arrival is never late.
// (3. the overtime hourly rate is unchanged; 4. the unpaid half day is covered in attendance.parity.test.ts and the main app's tests/hrm-leave.test.js.)
const root = resolve(__dirname, '../..')
const module = { exports: {} as Record<string, any> }
runInNewContext(readFileSync(resolve(root, 'js/hrm-shifts.js'), 'utf8'), { module, console, Date, Math, JSON, Object, Array, String, Number, isNaN, parseInt, parseFloat, RegExp, Set, Map })
const O = module.exports
const AP = (x: unknown) => x as any // eslint-disable-line @typescript-eslint/no-explicit-any
const j = (x: unknown) => JSON.parse(JSON.stringify(x === undefined ? null : x))

const EMP = { _id: 'c', name: 'Cutting A', department: 'Cutting', paygrade: 'P1', basicSalary: 26000, status: 'active' }
const BASE = { workingDaysPerMonth: 26, defaultShiftStart: '09:00', defaultShiftEnd: '17:00', lateGraceMinutes: 30, shiftTemplatesActive: true, overtimeActive: true, overtimeFrom: '2026-12-01' }
const MON = '2026-12-07', SUN = '2026-12-06', SAT = '2026-12-12'
const IO = (a: string, b: string) => [{ time: a, type: 'in' }, { time: b, type: 'out' }]

describe('18 Dec 2026: daily overtime cap enforced (port = original)', () => {
  const cases: Array<[string, string, string, Record<string, unknown>]> = [
    ['weekday 300', MON, '23:59', {}], ['weekday 195', MON, '22:15', {}], ['weekday 180', MON, '22:00', {}], ['weekday 165', MON, '21:45', {}],
    ['sunday 240', SUN, '13:00', {}], ['afterThreshold 210', MON, '23:00', { otCountFrom: 'afterThreshold' }],
    ['cap 120', MON, '23:00', { otDailyCapMinutes: 120 }], ['cap 0', MON, '23:00', { otDailyCapMinutes: 0 }], ['cap 720', MON, '23:59', { otDailyCapMinutes: 720 }],
  ]
  for (const [name, day, out, extra] of cases) {
    it('computeOt ' + name, () => {
      const pol = { ...BASE, ...extra }
      const first = day === SUN ? '09:00' : '09:00'
      const a = S.computeOt(EMP, day, IO(first, out), pol, true)
      const b = O.hshiftComputeOt(EMP, day, IO(first, out), pol, true)
      expect(j(a)).toEqual(j(b))
      const cap = day === SUN ? 360 : ((extra.otDailyCapMinutes as number | undefined) ?? 180) // Sunday: otOffDayCapMinutes default 360 (20 Dec 2026)
      expect(a.minutes).toBeLessThanOrEqual(cap)
    })
  }
  it('values: 300 -> 180, 165 stays, a Sunday of 4 h -> 240 (own cap, 20 Dec 2026), cap 0 -> nothing, cap 720 keeps it', () => {
    const m = (day: string, out: string, extra = {}) => S.computeOt(EMP, day, IO('09:00', out), { ...BASE, ...extra }, true).minutes
    expect(m(MON, '23:59')).toBe(180)
    expect(m(MON, '22:15')).toBe(165)
    expect(m(SUN, '13:00')).toBe(240)
    expect(m(MON, '23:00', { otDailyCapMinutes: 0 })).toBe(0)
    expect(m(MON, '23:00', { otDailyCapMinutes: 720 })).toBe(210)
  })
  it('summary: a stored 300-minute day approved for 300 pays 180 minutes; approval 240 pays 180; pending shows 180', () => {
    const days = [{ d: '2026-12-02', m: 300, a: 0, k: 'weekday', p: 540, first: '09:00', last: '23:59', end: '19:00' }]
    for (const aps of [{ 'c|2026-12-02': { status: 'approved', approvedMinutes: 300 } }, { 'c|2026-12-02': { status: 'approved', approvedMinutes: 240 } }, {}]) {
      const a = S.otSummary(EMP, days, AP(aps), BASE, {})
      const b = O.hshiftOtSummary(EMP, days, aps, BASE, {})
      expect(j(a)).toEqual(j(b))
    }
    const a = S.otSummary(EMP, days, AP({ 'c|2026-12-02': { status: 'approved', approvedMinutes: 300 } }), BASE, {})
    expect(a.minutes).toBe(180)
    expect(a.days[0].computed).toBe(180)
    expect(S.otSummary(EMP, days, {}, BASE, {}).pendingMinutes).toBe(180)
    expect(S.otSummary(EMP, days, AP({ 'c|2026-12-02': { status: 'approved', approvedMinutes: 300 } }), { ...BASE, otDailyCapMinutes: 720 }, {}).minutes).toBe(300)
  })
})

describe('18 Dec 2026: a Sunday arrival is never late (port = original)', () => {
  it('cutoff is null on a Sunday and on a holiday, 09:30 on a work day', () => {
    for (const pol of [BASE, { ...BASE, shiftTemplatesActive: false }, { ...BASE, holidays: [{ date: SAT, name: 'H' }] }]) {
      for (const day of [MON, SUN, SAT]) expect(S.lateCutoff(EMP, day, pol)).toBe(O.hshiftLateCutoff(EMP, day, pol))
    }
    expect(S.lateCutoff(EMP, SUN, BASE)).toBeNull()
    expect(S.lateCutoff(EMP, SAT, BASE)).toBe('09:30')
    expect(S.lateCutoff(EMP, SAT, { ...BASE, holidays: [{ date: SAT, name: 'H' }] })).toBeNull()
  })
  it('a template with Sunday as a work day keeps Sunday late', () => {
    const pol = { ...BASE, shiftTemplates: { cutting: { workDays: [0, 1, 2, 3, 4, 5, 6] } } }
    expect(S.lateCutoff(EMP, SUN, pol)).toBe('09:30')
    expect(O.hshiftLateCutoff(EMP, SUN, pol)).toBe('09:30')
  })
})
