// Advance repayment plans (owner decision, 20 Dec 2026): a request's monthDeductionPlan caps what the payslip takes from the advance balance each period.
// The ported core (src/logic/payrollCore.ts) is run next to the ORIGINAL js/payroll-core.js (the main app's slip) on the same inputs: both must agree.
// Fake people only. Plan 1 / no plan / no advance list = exactly what the payslip took before.
import { describe, it, expect } from 'vitest'
import * as PO from '@/logic/ppol'
import { O, ser, runSlip, slipCase, rng } from './payWorld'

const att = { present: 26, late: 0, absent: 0 }
const adv = (id: string, amount: number, plan: unknown, over: Record<string, unknown> = {}) => ({ _id: id, employeeId: 'e1', status: 'approved', amount, remainingBalance: amount, monthDeductionPlan: plan, approvedAt: 1000, ...over })
function slip(balance: number, advances: unknown, withPolicy = true, extra: Record<string, unknown> = {}) {
  const c = {
    emp: { _id: 'e1', name: 'Employee A', basicSalary: 60000, payCycle: 'monthly', advanceBalance: balance, loanBalance: 0, loanMonthlyDeduction: 0 },
    att, pol: { workingDaysPerMonth: 26 }, period: { cycle: 'monthly', periodStart: '2026-11-01', periodEnd: '2026-11-30' }, input: {},
    ctx: { today: '2026-12-17', ...(withPolicy ? { deductionPolicy: PO.ppolPolicy({}) } : {}), ...(advances === undefined ? {} : { advances }), ...extra },
    loaded: {},
  } as any
  const ts = runSlip(O, true, c)
  const js = runSlip(O, false, c)
  expect(ser(ts)).toBe(ser(js)) // portal core = main app core
  return (ts as any).doc ?? ts
}
const taken = (d: any) => d.advanceDeduction

describe.each([true, false])('advance plan caps the advance due per period (deduction policy %s)', (pol) => {
  it('plan 1, no plan, no advances, junk plan: the whole balance, exactly as before', () => {
    const none = slip(9000, undefined, pol)
    expect(taken(none)).toBe(9000)
    for (const list of [[adv('a', 9000, 1)], [adv('a', 9000, undefined)], [adv('a', 9000, 0)], [adv('a', 9000, 'x')], [adv('a', 9000, -3)], []]) {
      expect(ser(slip(9000, list, pol))).toBe(ser(none))
    }
  })
  it('plan 3 takes a third; the balance is what is left', () => {
    const d = slip(9000, [adv('a', 9000, 3)], pol)
    expect(taken(d)).toBe(3000)
    expect(d.deductionDetail.advance.balanceAfter).toBe(6000)
    if (pol) expect(d.deductionDetail.advance.deferred).toBe(6000)
  })
  it('rounds up (ceil) and the final period takes the remainder', () => {
    expect(taken(slip(10000, [adv('a', 10000, 3)], pol))).toBe(3334)
    expect(taken(slip(6666, [adv('a', 10000, 3, { remainingBalance: 6666 })], pol))).toBe(3334)
    expect(taken(slip(3332, [adv('a', 10000, 3, { remainingBalance: 3332 })], pol))).toBe(3332) // last period: only what is left
  })
  it('never negative and never above the balance (balance moved below the request)', () => {
    expect(taken(slip(1000, [adv('a', 9000, 3, { remainingBalance: 9000 })], pol))).toBeGreaterThanOrEqual(0)
    expect(taken(slip(1000, [adv('a', 9000, 3, { remainingBalance: 9000 })], pol))).toBeLessThanOrEqual(1000)
    expect(taken(slip(0, [adv('a', 9000, 3)], pol))).toBe(0)
  })
  it('several advances: each keeps its own plan; balance no request backs stays fully due', () => {
    expect(taken(slip(15000, [adv('a', 9000, 3, { approvedAt: 1 }), adv('b', 6000, 1, { approvedAt: 2 })], pol))).toBe(3000 + 6000)
    expect(taken(slip(15000, [adv('a', 9000, 3, { approvedAt: 1 }), adv('b', 6000, 2, { approvedAt: 2 })], pol))).toBe(3000 + 3000)
    expect(taken(slip(12000, [adv('a', 9000, 3)], pol))).toBe(3000 + 3000) // 3000 of older balance is not backed by a request
  })
  it('requests that are not active do not defer anything (pending, rejected, repaid, cleared before)', () => {
    for (const o of [{ status: 'pending' }, { status: 'rejected' }, { remainingBalance: 0 }]) expect(taken(slip(9000, [adv('a', 9000, 3, o)], pol))).toBe(9000)
    expect(taken(slip(9000, [adv('a', 9000, 3, { approvedAt: 50 })], pol, {}))).toBe(3000)
  })
  it('another person\'s request is ignored', () => {
    expect(taken(slip(9000, [adv('a', 9000, 3, { employeeId: 'e2' })], pol))).toBe(9000)
  })
  it('a weekly person is prorated, never above what is left', () => {
    const c: any = { emp: { _id: 'e1', name: 'Employee A', basicSalary: 60000, payCycle: 'weekly', advanceBalance: 9000, loanBalance: 0 }, att, pol: { workingDaysPerMonth: 26 }, period: { cycle: 'weekly', periodStart: '2026-11-02', periodEnd: '2026-11-08' }, input: {}, ctx: { today: '2026-12-17', advances: [adv('a', 9000, 3)] }, loaded: {} }
    const a = runSlip(O, true, c), b = runSlip(O, false, c)
    expect(ser(a)).toBe(ser(b))
    const t = ((a as any).doc ?? a).advanceDeduction
    expect(t).toBeGreaterThan(0)
    expect(t).toBeLessThan(3000)
  })
})
it('fuzz: with advances in the context both cores agree and the deduction stays between 0 and the balance', () => {
  const r = rng(2012)
  let n = 0
  for (let i = 0; i < 400; i++) {
    const c = slipCase(r, 'all')
    const bal = Math.max(0, Math.round(Number(c.emp.advanceBalance) || 0))
    c.ctx.advances = [adv('a', r.pick([6000, 9000, 10000]), r.pick([1, 2, 3, 4, 6, undefined]), { employeeId: c.emp._id, remainingBalance: r.pick([1000, 3000, 9000]) })]
    const a = runSlip(O, true, c), b = runSlip(O, false, c)
    expect(ser(a)).toBe(ser(b))
    const d = (a as any).doc
    if (d && Number.isFinite(d.advanceDeduction)) { expect(d.advanceDeduction).toBeGreaterThanOrEqual(0); expect(d.advanceDeduction).toBeLessThanOrEqual(bal); n++ }
  }
  expect(n).toBeGreaterThan(50)
})
