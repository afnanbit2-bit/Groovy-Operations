// Working days per month: the FALLBACK is 26 (Dec 2026, approved by Ammar; it was 30). The portal ports and the old app must agree: a policy with no usable value
// (missing, 0, null, NaN, negative, text) gives 26, a stored 26 gives 26, a stored 30 stays 30, and the old-app value equals the portal value. Twin of tests/payroll-wd-default.test.js.
import { describe, it, expect } from 'vitest'
import * as C from '@/logic/payrollCore'
import * as S from '@/logic/shifts'
import * as PP from '@/logic/payPeriods'
import { O } from './payWorld'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'

const oldShift = (() => {
  const module = { exports: {} as Record<string, any> }
  runInNewContext(readFileSync(resolve(__dirname, '../../js/hrm-shifts.js'), 'utf8'), { module, console, Date, Math, JSON, Object, Array, String, Number, isNaN, parseInt, parseFloat, RegExp, Set, Map })
  return module.exports
})()

const BAD: unknown[] = [undefined, 0, null, NaN, -4, 'x', {}, []]
const wdOf = (v: unknown) => (v === undefined ? {} : { workingDaysPerMonth: v })

describe('workingDaysPerMonth fallback is 26 in both engines', () => {
  it('missing policy documents', () => {
    for (const p of [undefined, null, {}]) {
      expect(C.pcorePolicy(p).workingDaysPerMonth).toBe(26)
      expect(O.pcorePolicy(p).workingDaysPerMonth).toBe(26)
      expect(S.shiftPolicy(p).workingDays).toBe(26)
      expect(oldShift.hshiftPolicy(p).workingDays).toBe(26)
    }
  })
  it('0, null, NaN, negative, text, objects', () => {
    for (const v of BAD) {
      const p = wdOf(v)
      expect(C.pcorePolicy(p).workingDaysPerMonth).toBe(26)
      expect(O.pcorePolicy(p).workingDaysPerMonth).toBe(26)
      expect(S.shiftPolicy(p).workingDays).toBe(26)
      expect(oldShift.hshiftPolicy(p).workingDays).toBe(26)
    }
  })
  it('a stored value wins, and the old app equals the portal', () => {
    for (const n of [26, 30, 22, 31.5]) {
      const p = { workingDaysPerMonth: n }
      expect(C.pcorePolicy(p).workingDaysPerMonth).toBe(n)
      expect(O.pcorePolicy(p).workingDaysPerMonth).toBe(C.pcorePolicy(p).workingDaysPerMonth)
      expect(S.shiftPolicy(p).workingDays).toBe(n)
      expect(oldShift.hshiftPolicy(p).workingDays).toBe(S.shiftPolicy(p).workingDays)
    }
  })
  it('the shipped defaults and the pay divisor', () => {
    expect(PP.HRM_DEFAULT_POLICIES.workingDaysPerMonth).toBe(26)
    const emp = { _id: 'e1', basicSalary: 26000, payType: 'fixed' }
    const per = PP._payPeriodOf('monthly', '2026-11-15')
    const rate = (p: any) => PP._computeOneRow(emp, { present: 26, late: 0, absent: 0 }, p, per).dailyRate
    expect(rate({})).toBe(1000)
    expect(rate({ workingDaysPerMonth: 0 })).toBe(1000)
    expect(rate({ workingDaysPerMonth: 30 })).not.toBe(1000)
  })
})
