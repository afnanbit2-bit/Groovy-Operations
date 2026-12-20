import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'
import * as S from '@/logic/shifts'
import * as O from '@/logic/overtime'

// Ammar, 20 Dec 2026: Sunday and holiday overtime is capped at otOffDayCapMinutes (default 360); weekdays keep otDailyCapMinutes (180). Port = original.
const root = resolve(__dirname, '../..')
const module = { exports: {} as Record<string, any> } // eslint-disable-line @typescript-eslint/no-explicit-any
runInNewContext(readFileSync(resolve(root, 'js/hrm-shifts.js'), 'utf8'), { module, console, Date, Math, JSON, Object, Array, String, Number, isNaN, parseInt, parseFloat, RegExp, Set, Map })
const J = module.exports
const j = (x: unknown) => JSON.parse(JSON.stringify(x === undefined ? null : x))
const EMP = { _id: 'c', name: 'Cutting A', department: 'Cutting', paygrade: 'P1', basicSalary: 26000, status: 'active' }
const BASE = { workingDaysPerMonth: 26, defaultShiftStart: '09:00', defaultShiftEnd: '17:00', lateGraceMinutes: 30, shiftTemplatesActive: true, overtimeActive: true, overtimeFrom: '2026-12-01', holidays: [{ date: '2026-12-25', name: 'Quaid day' }] }
const MON = '2026-12-07', SUN = '2026-12-06', HOL = '2026-12-25'
const IO = (a: string, b: string) => [{ time: a, type: 'in' }, { time: b, type: 'out' }]
const both = (day: string, a: string, b: string, extra: Record<string, unknown> = {}) => {
  const pol = { ...BASE, ...extra }
  const p = S.computeOt(EMP, day, IO(a, b), pol, true)
  const q = J.hshiftComputeOt(EMP, day, IO(a, b), pol, true)
  expect(j(p)).toEqual(j(q))
  return p.minutes
}

describe('otOffDayCapMinutes (20 Dec 2026)', () => {
  it('Sunday 9am-7pm = 600 counts 360; weekday still 180; holiday 360', () => {
    expect(both(SUN, '09:00', '19:00')).toBe(360)
    expect(both(MON, '09:00', '23:59')).toBe(180)
    expect(both(HOL, '09:00', '19:00')).toBe(360)
  })
  it('under the cap is untouched and rounds down to 15', () => {
    expect(both(SUN, '09:00', '13:00')).toBe(240)
    expect(both(SUN, '09:00', '10:20')).toBe(75)
  })
  it('the two caps are independent', () => {
    expect(both(SUN, '09:00', '19:00', { otOffDayCapMinutes: 120 })).toBe(120)
    expect(both(MON, '09:00', '23:59', { otOffDayCapMinutes: 120 })).toBe(180)
    expect(both(SUN, '09:00', '19:00', { otDailyCapMinutes: 60 })).toBe(360)
    expect(both(SUN, '09:00', '19:00', { otOffDayCapMinutes: 0 })).toBe(0)
    expect(both(SUN, '09:00', '23:59', { otOffDayCapMinutes: 720 })).toBe(Math.min(720, 899 - (899 % 15)))
  })
  it('policy parse: default 360, range 0..720, bad values fall back and are named, both engines agree', () => {
    expect(S.shiftPolicy(BASE).ot.offDayCapMinutes).toBe(360)
    for (const v of [0, 1, 360, 720]) expect(S.shiftPolicy({ ...BASE, otOffDayCapMinutes: v }).ot.offDayCapMinutes).toBe(v)
    for (const v of [-1, 721, 1.5, 'x', true]) {
      const p = S.shiftPolicy({ ...BASE, otOffDayCapMinutes: v })
      expect(p.ot.offDayCapMinutes).toBe(360)
      expect(p.invalid).toContain('otOffDayCapMinutes')
      expect(j(J.hshiftPolicy({ ...BASE, otOffDayCapMinutes: v }).ot)).toEqual(j(p.ot))
    }
    expect(j(J.hshiftPolicy(BASE).ot)).toEqual(j(S.shiftPolicy(BASE).ot))
  })
  it('summary: approved minutes above the day cap do not pay, both engines agree', () => {
    const days = [
      { d: '2026-12-06', m: 600, a: 0, k: 'sunday', p: 540, first: '09:00', last: '19:00', end: '17:00' },
      { d: '2026-12-25', m: 600, a: 0, k: 'holiday', p: 540, first: '09:00', last: '19:00', end: '17:00' },
      { d: '2026-12-02', m: 300, a: 0, k: 'weekday', p: 540, first: '09:00', last: '23:00', end: '17:00' },
    ]
    const aps: Record<string, unknown> = {}
    days.forEach((x) => (aps['c|' + x.d] = { status: 'approved', approvedMinutes: x.m }))
    const a = S.otSummary(EMP, days, aps as never, BASE, {})
    expect(a.minutes).toBe(360 + 360 + 180)
    expect(j(a)).toEqual(j(J.hshiftOtSummary(EMP, days, aps, BASE, {})))
    expect(S.otSummary(EMP, days, {}, BASE, {}).pendingMinutes).toBe(900)
  })
  it('Overtime manager: a Sunday clamps at 360 and the ruler spans 360, a weekday 180 (+ hatch)', () => {
    const pol = S.shiftPolicy(BASE)
    const sun = { d: '2026-12-06', m: 600, a: 0, k: 'sunday', p: 540, first: '09:00', last: '19:00', end: '17:00' }
    const wk = { d: '2026-12-02', m: 600, a: 0, k: 'weekday', p: 540, first: '09:00', last: '23:00', end: '17:00' }
    const row = (x: typeof sun) => ({ e: EMP, x, ap: { status: 'approved', approvedMinutes: 999 } }) as never
    expect(O.toItem(row(sun), pol, 26, {}, false).computed).toBe(360)
    expect(O.toItem(row(sun), pol, 26, {}, false).minutes).toBe(360)
    expect(O.toItem(row(wk), pol, 26, {}, false).computed).toBe(180)
    expect(O.rulerGeo(sun, pol).span).toBe(360)
    expect(O.rulerGeo(wk, pol).span).toBe(pol.ot.thresholdMinutes + 180)
  })
})
