// src/logic/loans.ts against the ORIGINAL js/loans-policy.js (loaded with js/payroll-policy.js in one vm context, as the browser shares one scope).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext, createContext } from 'node:vm'
import { resolve } from 'node:path'
import * as L from '@/logic/loans'

const root = resolve(__dirname, '../..')
const ctx: any = { module: { exports: {} }, console, Date, Math, JSON, Object, Array, String, Number, isNaN, parseInt, parseFloat, RegExp, Set, Map, Promise, navigator: { onLine: true }, window: {} }
createContext(ctx)
for (const f of ['js/payroll-policy.js', 'js/loans-policy.js']) runInNewContext(readFileSync(resolve(root, f), 'utf8'), ctx)
const j = (x: unknown) => JSON.parse(JSON.stringify(x === undefined ? null : x, (_k, v) => (v === Infinity ? '__inf' : v)))
const noAt = (x: any) => { const o = j(x); if (o && o.override) delete o.override.at; return o }

const EMPS: any[] = [
  { _id: 'e1', name: 'Sana', basicSalary: 40000, paygrade: 'P2', joinDate: '2024-01-10', status: 'active' },
  { _id: 'e2', name: 'Bilal', basicSalary: 90000, paygrade: 'P4', joinDate: '2026-12-01', status: 'active' },
  { _id: 'e3', name: 'Zed', basicSalary: 25000, paygrade: 'P1', joinDate: '2026-11-20', status: 'active', loanBalance: 1000 },
  { _id: 'e4', name: 'Piece', payType: 'piece', referenceIncome: 42000, paygrade: 'P1', joinDate: '2020-01-01' },
]
const LOANS: any[][] = [[], [{ _id: 'l1', status: 'active', employeeId: 'e1', remainingBalance: 5000, monthlyDeduction: 1000 }], [{ _id: 'l2', status: 'paused', employeeId: 'e1', totalAmount: 9000 }],
  [{ _id: 'l3', status: 'active', employeeId: 'e1', calcInstallment: 1000, totalAmount: 12000, principal: 12000, remainingBalance: 4000, calcMonths: 12, gradeAtApproval: 'P2' }], [{ _id: 'l4', status: 'completed', employeeId: 'e1', completedAt: Date.UTC(2026, 11, 1) }]]
const POLS: any[] = [null, {}, { loanRules: { oneActive: false, coolOffDays: 0, interestPct: 0 } }, { loanTable: { P2: { maxMultiple: 3, maxMonths: 12, maxInstallmentPct: 40, minServiceMonths: 3 } } }]

describe('loans parity', () => {
  it('small helpers', () => {
    for (const s of ['  a   b ', '', null, undefined, 5]) expect(L.plnClean(s)).toBe(ctx._plnClean(s))
    for (const [ym, n] of [['2026-12', 0], ['2026-12', 1], ['2026-01', 12], ['2026-11', 14]] as any) expect(L.plnMonthAdd(ym, n)).toBe(ctx._plnMonthAdd(ym, n))
    for (const v of [5, ' 12 ', '', null, undefined, 'x']) { expect(j(L.plnAmountIn(v))).toEqual(j(ctx._plnAmountIn(v))); expect(j(L.plnMonthsIn(v))).toEqual(j(ctx._plnMonthsIn(v))) }
    for (const l of [null, {}, { remainingBalance: 5.4 }, { totalAmount: 100 }, { remainingBalance: -5 }, { remainingBalance: 'x' }]) expect(L.plnLeft(l)).toBe(ctx._plnLeft(l))
    expect(L.PLN_REASON_MAX).toBe(runInNewContext('PLN_REASON_MAX', ctx))
  })
  it('compute, judge, legacy guard, fields', () => {
    let n = 0
    for (const emp of EMPS) for (const loans of LOANS) for (const policy of POLS) for (const [principal, months] of [[20000, 6], ['30000', '12'], [0, 1], [500000, 36], [10000, null], ['x', 'y']] as any) for (const override of [null, { reason: 'Owner decided' }, { reason: 'x'.repeat(301) }]) for (const expect_ of [null, { installment: 1, total: 2, months: 3, grade: 'P9' }]) {
      const a = { emp, loans, policy, principal, months, today: '2026-12-17', selfId: 'zz', expect: expect_, direct: n % 2 === 0, override, provisional: false }
      ctx.session = { u: 'afnan', name: 'Afnan' }
      expect(noAt(L.plnJudge({ ...a, actor: { u: 'afnan', name: 'Afnan' } }))).toEqual(noAt(ctx._plnJudge(a)))
      expect(j(L.plnCompute(a))).toEqual(j(ctx._plnCompute(a)))
      n++
    }
    expect(n).toBeGreaterThan(1000)
    const plan = ctx._plnCompute({ emp: EMPS[0], loans: [], policy: null, principal: 20000, months: 6, today: '2026-12-17', selfId: '' }).plan
    expect(j(L.plnCalcFields(plan))).toEqual(j(ctx._plnCalcFields(plan)))
    expect(j(L.plnEligibility(plan))).toEqual(j(ctx._plnEligibility(plan)))
    expect(j(L.plnFigures(plan))).toEqual(j(ctx._plnFigures(plan)))
    const pol = L.plnCompute({ emp: EMPS[0], loans: [], policy: null, principal: 20000, months: 6, today: '2026-12-17' }).pol
    expect(j(L.plnSnapshotOf(pol, 'P2'))).toEqual(j(ctx._plnSnapshotOf(pol, 'P2')))
    for (const e of [{ calcInstallment: 5 }, { installment: 1, total: 2, months: 3, grade: 'P9' }, null]) expect(L.plnMoved(e, plan)).toBe(ctx._plnMoved(e, plan))
    expect(L.plnLegacyText(LOANS[1])).toBe(ctx._plnLegacyText(LOANS[1]))
    expect(j(L.plnActiveLegacy(LOANS[1], 'x'))).toEqual(j(ctx._plnActiveLegacy(LOANS[1], 'x')))
  })
})
