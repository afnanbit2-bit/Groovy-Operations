// The ported policy decisions (src/logic/ppol.ts) against the ORIGINAL js/payroll-policy.js, loaded in a fresh vm context: grade bands and which grade a person is in,
// loan limits and the calculated installment, eligibility, the legacy suggestion, the staff discount ladder, the regrade plan and every save-path validator.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'
import * as P from '@/logic/ppol'

const root = resolve(__dirname, '../..')
function load(file: string): Record<string, any> {
  const module = { exports: {} as Record<string, any> }
  runInNewContext(readFileSync(resolve(root, file), 'utf8'), { module, console, Date, Math, JSON, Object, Array, String, Number, isNaN, parseInt, parseFloat, RegExp, Set, Map })
  return module.exports
}
const O = load('js/payroll-policy.js')
const j = (x: unknown) => JSON.parse(JSON.stringify(x === undefined ? null : x, (_k, v) => (v === Infinity ? '__inf' : v)))

const POLICIES: unknown[] = [
  undefined, null, {}, [], 'x', { paygrades: {} },
  { paygrades: O.PPOL_DEFAULTS.paygrades },
  { paygrades: { P1: { salaryMax: 30000 }, P2: { salaryMax: 45000 }, P3: { salaryMax: 60000 }, P4: { salaryMax: 90000 }, P5: { salaryMax: 999999 } } },
  { paygrades: { P1: { salaryMax: 30000 }, P2: { salaryMax: 20000 }, P3: { salaryMax: 60000 }, P4: { salaryMax: 90000 } } },
  { P1: { salaryMax: 20000 }, P2: { salaryMax: 40000 }, P3: { salaryMax: 60000 }, P4: { salaryMax: 80000 }, P5: { salaryMax: 100000 } },
  { loanTable: { P1: { maxMultiple: 2, maxMonths: 6, maxInstallmentPct: 20, minServiceMonths: 0 } } },
  { loanRules: { oneActive: false, coolOffDays: 0, interestPct: 2.5 } },
  { loanRules: { oneActive: true, coolOffDays: 400, interestPct: 0 } },
  { deductionOrder: ['loan', 'advance', 'purchases'] }, { deductionOrder: ['loan', 'loan', 'purchases'] },
  { discountLadder: { P1: 5, P2: 10, P3: 15, P4: 20, P5: 30 } }, { discountLadder: { P1: 5 } },
]
const EMPS: any[] = [
  null, {}, { basicSalary: 30000, paygrade: 'P1', joinDate: '2026-01-10' }, { basicSalary: 35000, joinDate: '2025-01-10' }, { basicSalary: 35001, paygrade: 'P1', joinDate: '2024-01-10' },
  { basicSalary: 60000, paygrade: 'P3', joinDate: '2026-06-30', payCycle: 'weekly' }, { basicSalary: 85000, paygrade: 'P4', joinDate: '2025-12-17', payCycle: 'fortnightly', advanceBalance: 5000, _id: 'e1' },
  { basicSalary: 120000, paygrade: 'P5', joinDate: '2020-01-01' }, { basicSalary: 0, paygrade: 'P5' }, { payType: 'piece', referenceIncome: 42000, paygrade: 'P1' }, { payType: 'piece', paygrade: 'P2' },
  { payType: 'piecesimple', paygrade: 'P3', _simplePieceMonthly: 33000, _id: 'e3', name: 'Employee S' }, { payType: 'piecesimple', paygrade: 'P2', _id: 'e4' },
  { basicSalary: 50000, paygrade: 'P3', joinDate: '2026-12-17', loanBalance: 20000, _id: 'e2' }, { basicSalary: 50000, joinDate: 'bad' }, { basicSalary: 40000, joinDate: '2026-02-28', status: 'inactive' },
]
const LOANS: any[][] = [
  [], [{ status: 'active', employeeId: 'e1' }], [{ status: 'completed', completedAt: Date.UTC(2026, 11, 1), employeeId: 'e1' }], [{ status: 'completed', completedAt: Date.UTC(2026, 5, 1), employeeId: 'e1' }],
  [{ status: 'completed' }], [{ status: 'pending', employeeId: 'other' }], [{ status: 'paused' }], [{ status: 'rejected' }, { status: 'removed' }],
]
const TODAYS = ['2026-12-17', '2026-12-31', '2024-02-29', 'nope', undefined]

describe('policy and bands', () => {
  it.each(POLICIES.map((p, i) => [i, p]))('ppolPolicy %i', (_i, p) => {
    const a = P.ppolPolicy(p), b = O.ppolPolicy(p)
    expect(j(a)).toEqual(j(b))
    expect(P.ppolBandsHash(p as any)).toBe(O.ppolBandsHash(p))
  })
  it('defaults', () => expect(j(P.PPOL_DEFAULTS)).toEqual(j(O.PPOL_DEFAULTS)))
  it('save-path validators on every key', () => {
    const vals: unknown[] = [undefined, null, 0, 'x', [], {}, ...POLICIES.map((p: any) => p && (p.loanTable || p.loanRules || p.deductionOrder || p.discountLadder || p.paygrades)).filter(Boolean),
      O.PPOL_DEFAULTS.loanTable, O.PPOL_DEFAULTS.loanRules, O.PPOL_DEFAULTS.deductionOrder, O.PPOL_DEFAULTS.discountLadder, O.PPOL_DEFAULTS.paygrades,
      { P1: { maxMultiple: '1.5', maxMonths: '6', maxInstallmentPct: '20', minServiceMonths: '3' }, P2: {}, P3: {}, P4: {}, P5: {} },
      { oneActive: true, coolOffDays: '30', interestPct: '1.5' }, { oneActive: 'yes', coolOffDays: 1, interestPct: 0 }, ['advance', 'loan', 'purchases'], ['advance', 'loan'],
      { P1: 5, P2: 10, P3: 15, P4: 20, P5: 25 }, { P1: 5, P2: 10, P3: 15, P4: 20, P5: 125 }]
    for (const k of ['loanTable', 'loanRules', 'deductionOrder', 'discountLadder', 'paygrades', 'nope']) for (const v of vals) expect(j(P.ppolValidate(k, v))).toEqual(j(O.ppolValidate(k, v)))
  })
  it('ppolBandsFromMaxes', () => {
    const cases: any[] = [[{ P1: 30000, P2: 45000, P3: 60000, P4: 90000 }, undefined], [{ P1: 30000, P2: 20000, P3: 60000, P4: 90000 }, undefined], [{}, O.PPOL_DEFAULTS.paygrades], [null, null], [{ P1: '30000', P2: 45000, P3: 60000, P4: 90000 }, undefined]]
    for (const [m, old] of cases) expect(j(P.ppolBandsFromMaxes(m, old))).toEqual(j(O.ppolBandsFromMaxes(m, old)))
  })
  it('days and service months', () => {
    const days = ['2026-01-31', '2024-02-29', '2026-02-28', 'x', '', undefined, '2026-13-01']
    for (const d of days) for (const n of [0, 1, 12, -1, 1.5, 'x' as any]) expect(P.ppolAddMonths(d as any, n)).toBe(O.ppolAddMonths(d, n))
    for (const a of days) for (const b of days) expect(P.ppolServiceMonths(a as any, b as any)).toBe(O.ppolServiceMonths(a, b))
  })
})

const SLIP = (id: string, end: string, gross: unknown, o: Record<string, unknown> = {}) => ({ id, employeeId: 'e3', status: 'paid', payType: 'piecesimple', cycle: 'monthly', periodStart: end.slice(0, 8) + '01', periodEnd: end, grossSalary: gross, ...o })
const SLIPSETS: any[][] = [
  [], [SLIP('a', '2026-10-31', 30000), SLIP('b', '2026-11-30', 36000)],
  [SLIP('a', '2026-09-30', 30000), SLIP('b', '2026-10-31', 36000), SLIP('c', '2026-11-30', 33000)],
  [SLIP('a', '2026-11-08', 8000, { cycle: 'weekly' }), SLIP('b', '2026-11-15', 8000, { cycle: 'weekly' }), SLIP('c', '2026-11-22', 8000, { cycle: 'weekly' })],
  [SLIP('a', '2026-09-30', 30000), SLIP('b', '2026-10-15', 15000, { cycle: 'fortnightly' }), SLIP('c', '2026-11-08', 6000, { cycle: 'weekly' }), SLIP('d', '2026-11-30', 1, { status: 'draft' })],
  [['s1', '2026-05-31'], ['s2', '2026-06-30'], ['s3', '2026-07-31'], ['s4', '2026-08-31'], ['s5', '2026-09-30'], ['s6', '2026-10-31'], ['s7', '2026-11-30']].map(([id, end], n) => SLIP(id, end, (n + 1) * 1000)),
  // no stored cycle: derived from the dates (weekly / fortnightly / monthly), or left out when the dates are odd or missing
  [SLIP('a', '2026-11-08', 6000, { cycle: undefined, periodStart: '2026-11-02' }), SLIP('b', '2026-11-15', 6000, { cycle: undefined, periodStart: '2026-11-09' }), SLIP('c', '2026-11-22', 6000, { cycle: undefined, periodStart: '2026-11-16' })],
  [SLIP('a', '2026-10-15', 15000, { cycle: undefined, periodStart: '2026-10-01' }), SLIP('b', '2026-10-31', 15000, { cycle: undefined, periodStart: '2026-10-16' }), SLIP('c', '2026-11-15', 15000, { cycle: undefined, periodStart: '2026-11-01' })],
  [SLIP('a', '2026-11-08', 6000, { cycle: undefined, periodStart: '2026-11-02' }), SLIP('b', '2026-11-15', 6000, { cycle: undefined, periodStart: '2026-11-09' }), SLIP('c', '2026-11-25', 6000, { cycle: undefined, periodStart: '2026-11-16' })],
  [SLIP('a', '2026-11-08', 6000, { cycle: undefined, periodStart: '2026-11-02' }), SLIP('b', '2026-11-15', 6000, { cycle: undefined, periodStart: '2026-11-09' }), SLIP('c', '2026-11-22', 6000, { cycle: undefined, periodStart: '2026-11-16' }), SLIP('z', '2026-12-04', 999999, { cycle: undefined, periodStart: '2026-11-23' })],
  [SLIP('a', '2026-09-30', 30000), SLIP('b', '2026-10-15', 15000, { cycle: undefined, periodStart: '2026-10-01' }), SLIP('c', '2026-11-08', 6000, { cycle: undefined, periodStart: '2026-11-02' }), SLIP('d', '2026-11-30', 7, { cycle: 'Weekly!', periodStart: undefined }), SLIP('e', '2026-11-30', 7, { cycle: undefined, periodStart: 'soon' }), { id: 'f', status: 'paid', payType: 'piecesimple', grossSalary: 5 }],
  [SLIP('a', '2026-09-30', 30000), SLIP('a', '2026-09-30', 30000), SLIP('b', '2026-10-31', 1.5), SLIP('c', '2026-11-30', -1), SLIP('d', '2026-11-30', '5'), null, 'x', SLIP('e', '2026-08-31', 1)],
]
describe('simple piece pay basis', () => {
  it('ppolSimplePieceBasis and ppolWithSimplePiece', () => {
    for (const sl of [...SLIPSETS, null, undefined] as any[]) {
      expect(j(P.ppolSimplePieceBasis(sl))).toEqual(j(O.ppolSimplePieceBasis(sl)))
      for (const e of [...EMPS, { payType: 'piecesimple', _id: 'e3' }, { payType: 'piecesimple', id: 'e3' }]) expect(j(P.ppolWithSimplePiece(e, sl))).toEqual(j(O.ppolWithSimplePiece(e, sl)))
    }
    for (const sl of SLIPSETS) for (const e of EMPS) for (const p of [undefined, POLICIES[7]]) expect(j(P.ppolTargetGrade(e, p, sl))).toEqual(j(O.ppolTargetGrade(e, p, sl)))
    const w = SLIPSETS.slice(6, 10).map((sl: any) => P.ppolSimplePieceBasis(sl))
    expect(w[0].amount).toBe(26000) // no cycle, 7-day dates: weekly
    expect(w[1].amount).toBe(30000) // no cycle, 15/16-day dates: fortnightly x2
    expect(w[2].amount).toBeNull() // one slip unreadable -> only 2 count
    expect(j(w[3])).toEqual({ amount: 26000, slips: 3, slipIds: ['c', 'b', 'a'] }) // the unreadable 4th is left out
    expect(P.PPOL_SIMPLE_MIN_SLIPS).toBe(O.PPOL_SIMPLE_MIN_SLIPS)
    expect(P.PPOL_SIMPLE_MAX_SLIPS).toBe(O.PPOL_SIMPLE_MAX_SLIPS)
  })
  it('regrade plan and loan plan with the slips attached', () => {
    for (const sl of SLIPSETS) for (const p of [undefined, POLICIES[7]]) {
      expect(j(P.ppolRegradePlan(EMPS, p, { slips: sl }))).toEqual(j(O.ppolRegradePlan(EMPS, p, { slips: sl })))
      for (const e of EMPS.filter((x: any) => x && x.payType === 'piecesimple')) {
        const a = P.ppolWithSimplePiece(e, sl), b = O.ppolWithSimplePiece(e, sl)
        expect(j(P.ppolLoanLimits(a, p))).toEqual(j(O.ppolLoanLimits(b, p)))
        expect(j(P.ppolLoanPlan(a, 20000, 6, p, { today: '2026-12-17' }))).toEqual(j(O.ppolLoanPlan(b, 20000, 6, p, { today: '2026-12-17' })))
      }
    }
  })
})

describe('grades', () => {
  it('basis, grade, target', () => {
    for (const e of EMPS) for (const p of POLICIES) {
      expect(j(P.ppolGradeBasis(e))).toEqual(j(O.ppolGradeBasis(e)))
      expect(j(P.ppolTargetGrade(e, p))).toEqual(j(O.ppolTargetGrade(e, p)))
    }
    for (const a of [-1, 0, 1, 35000, 35000.4, 35000.5, 35001, 50000, 100000, 100001, 5e6, NaN, 'x', null, undefined, '42000']) for (const p of POLICIES) expect(P.ppolGradeFor(a, p)).toBe(O.ppolGradeFor(a, p))
  })
  it('regrade plan', () => {
    for (const p of POLICIES) for (const loans of LOANS) {
      const emps = EMPS.filter(Boolean).map((e, i) => ({ ...e, _id: e._id || 'x' + i, name: 'Person ' + (EMPS.length - i) }))
      expect(j(P.ppolRegradePlan(emps, p, { loans }))).toEqual(j(O.ppolRegradePlan(emps, p, { loans })))
      expect(j(P.ppolRegradePlan(emps, p, { loans, polOld: POLICIES[7] }))).toEqual(j(O.ppolRegradePlan(emps, p, { loans, polOld: POLICIES[7] })))
    }
    expect(j((P as any).ppolRegradePlan(null, null))).toEqual(j(O.ppolRegradePlan(null, null)))
  })
  it('grade effects', () => {
    for (const e of EMPS) for (const loans of LOANS) expect(j(P.ppolGradeEffects(e, 'P1', 'P3', POLICIES[6], POLICIES[7], loans))).toEqual(j(O.ppolGradeEffects(e, 'P1', 'P3', POLICIES[6], POLICIES[7], loans)))
  })
})

describe('loans', () => {
  it('limits', () => {
    for (const e of EMPS) for (const p of POLICIES) expect(j(P.ppolLoanLimits(e, p))).toEqual(j(O.ppolLoanLimits(e, p)))
  })
  it('plan on a wide grid', () => {
    const amounts: unknown[] = [0, 1, 5000, 29999, 30000, 45000, 60000, 90000, 120000, 300000, 1e12, 1.5, -5, '15000', '15k', null, undefined, NaN]
    const months: unknown[] = [null, undefined, '', 1, 3, 6, 9, 12, 13, 60, 0, 1.5, 'x', '4']
    let n = 0
    for (const e of EMPS) for (const p of [POLICIES[0], POLICIES[7], POLICIES[11], POLICIES[10]]) for (const a of amounts) for (const m of months) {
      const loans = LOANS[n++ % LOANS.length], today = TODAYS[n % TODAYS.length]
      const ctx = { today, loans, joinDateProvisional: n % 7 === 0 }
      expect(j(P.ppolLoanPlan(e, a, m, p, ctx))).toEqual(j(O.ppolLoanPlan(e, a, m, p, ctx)))
    }
    expect(j(P.ppolLoanPlan(null, 1000, null, null, null))).toEqual(j(O.ppolLoanPlan(null, 1000, null, null, null)))
  })
  it('legacy suggestion and legacy test', () => {
    const loans: any[] = [null, {}, { remainingBalance: 0 }, { remainingBalance: 90000 }, { remainingBalance: 500 }, { remainingBalance: '12000' }, { remainingBalance: -4 }, { calcInstallment: 5000 }, { gradeAtApproval: 'P2' }, { calcMonths: '' }]
    for (const l of loans) {
      expect(P.ppolIsLegacy(l)).toBe(O.ppolIsLegacy(l))
      for (const e of EMPS) for (const p of POLICIES) expect(j(P.ppolLoanSuggestLegacy(l, e, p))).toEqual(j(O.ppolLoanSuggestLegacy(l, e, p)))
    }
  })
  it('staff discount', () => {
    for (const g of ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', '', null, undefined, 3]) for (const p of POLICIES) expect(P.ppolDiscountFor(g as any, p)).toBe(O.ppolDiscountFor(g, p))
    for (const price of [0, 100, 1999, 2499.5, -1, '', null, true, 'abc', '500']) for (const pct of [0, 10, 25, 100, 101, -1, 12.5, '10', NaN]) expect(j(P.ppolDiscountPrice(price as any, pct as any))).toEqual(j(O.ppolDiscountPrice(price, pct)))
  })
})
