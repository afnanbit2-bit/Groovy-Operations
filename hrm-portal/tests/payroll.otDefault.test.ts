// Overtime "count from": the CODE DEFAULT is 'afterThreshold' (19 Dec 2026). A missing, empty, null or invalid otCountFrom gives afterThreshold in the port AND the old engine,
// 'shiftEnd' stays selectable, a 7:45 pm exit on a 7:00 pm shift counts 15 minutes in both. Twin of tests/payroll-ot-default.test.js. Fake data only.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import * as S from '@/logic/shifts'
import { POLICY_DEFS } from '@/logic/policy'

const old = (() => {
  const module = { exports: {} as Record<string, any> }
  runInNewContext(readFileSync(resolve(__dirname, '../../js/hrm-shifts.js'), 'utf8'), { module, console, Date, Math, JSON, Object, Array, String, Number, isNaN, parseInt, parseFloat, RegExp, Set, Map })
  return module.exports
})()
const BASE = { workingDaysPerMonth: 26, defaultShiftStart: '09:00', defaultShiftEnd: '17:00', shiftTemplatesActive: true, overtimeActive: true, overtimeFrom: '2026-12-01', otDailyCapMinutes: 720 }
const pol = (v?: unknown) => (v === undefined ? { ...BASE } : { ...BASE, otCountFrom: v })
const emp = { _id: 'c', id: 'c', name: 'Cutting A', department: 'Cutting', paygrade: 'P1', basicSalary: 26000, status: 'active', designation: 'Tester' }
const P = (out: string) => [{ time: '09:00', type: 'in' }, { time: out, type: 'out' }]

describe('otCountFrom code default is afterThreshold (old == portal)', () => {
  const BAD: unknown[] = [undefined, '', null, 'never', 5, {}, [], NaN]
  it.each(BAD.map((v, i) => [i, v]))('bad value #%s -> afterThreshold in both engines', (_i, v) => {
    expect(S.shiftPolicy(pol(v)).ot.countFrom).toBe('afterThreshold')
    expect(old.hshiftPolicy(pol(v)).ot.countFrom).toBe('afterThreshold')
  })
  it('null / undefined / {} policies, and the exported defaults', () => {
    for (const p of [null, undefined, {}]) expect(S.shiftPolicy(p as any).ot.countFrom).toBe(old.hshiftPolicy(p).ot.countFrom)
    expect(S.OT_DEFAULTS.countFrom).toBe('afterThreshold')
  })
  it('the Policy Engine field def is afterThreshold and still offers both options', () => {
    const d = POLICY_DEFS.find((x: any) => x.key === 'otCountFrom') as any
    expect(d.def).toBe('afterThreshold')
    expect(d.options).toEqual(['shiftEnd', 'afterThreshold'])
  })
  it('stored values win, shiftEnd stays selectable', () => {
    for (const v of ['shiftEnd', 'afterThreshold']) {
      expect(S.shiftPolicy(pol(v)).ot.countFrom).toBe(v)
      expect(old.hshiftPolicy(pol(v)).ot.countFrom).toBe(v)
    }
  })
  it('a 7:45 pm exit on a 7:00 pm shift counts 15 minutes with otCountFrom absent, in both engines; 45 only when shiftEnd is stored', () => {
    const run = (v?: unknown) => [S.computeOt(emp as any, '2026-12-07', P('19:45') as any, S.shiftPolicy(pol(v)) as any, true).minutes, old.hshiftComputeOt(emp, '2026-12-07', P('19:45'), old.hshiftPolicy(pol(v)), true).minutes]
    expect(run()).toEqual([15, 15])
    expect(run('never')).toEqual([15, 15])
    expect(run('afterThreshold')).toEqual([15, 15])
    expect(run('shiftEnd')).toEqual([45, 45])
  })
})
