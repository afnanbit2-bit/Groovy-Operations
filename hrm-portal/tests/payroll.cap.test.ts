// THE PAYSLIP DEDUCTION CAP in the TypeScript port (src/logic/payrollCore.ts, ppol.ts ppolCapLimit), hand-computed, and each case also run through the ORIGINAL
// js/payroll-core.js in a vm (byte for byte). Advance + loan + purchases together never take more than deductionCapPct (default 50) of the slip's grossSalary;
// "other" and absences are outside it; the cut follows deductionOrder and lands in `short`; input.capOverride {on:true,reason} skips it and is recorded; the cap is
// opt-in per call (ctx.capDeductions) so the frozen fixtures stay byte for byte. The same cases for the original are in tests/payroll-cap.test.js (main app).
// Fake people only; the clock is `today` (pinned).
import { describe, it, expect } from 'vitest'
import * as C from '@/logic/payrollCore'
import * as PP from '@/logic/payPeriods'
import * as PO from '@/logic/ppol'
import { O, call, ser, clone } from './payWorld'
import { slipStatus, slipCapNote, slipView } from '@/logic/payslip'
import { buildPayslipDoc } from '@/logic/payslipDoc'
import { buildPayslipHtml } from '@/logic/payslipHtml'

const TODAY = '2026-12-17'
const POL = { payrollStartDate: '2026-11-01', attendanceCountsFrom: '', workingDaysPerMonth: 26 }
const EMP = (x: any = {}) => ({ _id: 'e1', id: 'e1', name: 'Employee A', designation: 'Tester', department: 'Ops', paygrade: 'P1', basicSalary: 26000, status: 'active', k40UserId: '', payCycle: 'monthly', advanceBalance: 0, loanBalance: 0, loanMonthlyDeduction: 0, purchasingDeduction: 0, joinDate: '2025-01-01', ...x })
const NOV = PP._payPeriodOf('monthly', '2026-11-01'), DEC = PP._payPeriodOf('monthly', '2026-12-01')
const PD = PO.ppolPolicy({})
const BIG = () => EMP({ advanceBalance: 9000, loanBalance: 20000, loanMonthlyDeduction: 6000 })

/** the TS slip, and the original's, which must be byte-equal */
function slip(e: any, o: { pd?: any; period?: any; input?: any; ctx?: any; cap?: boolean; att?: any; pol?: any } = {}): any {
  const ctx = { today: TODAY, deductionPolicy: o.pd || PD, ...(o.cap === false ? {} : { capDeductions: true }), ...(o.ctx || {}) }
  const args = [clone(e), o.att ?? null, clone(o.pol || POL), clone(o.period || NOV), clone(o.input || {}), clone(ctx)] as const
  PP.setLoadedPolicies({})
  const a = (C.pcoreComputeSlip as any)(...args)
  O.hrmPolicies = {}
  const b = call(O, 'pcoreComputeSlip', ...args)
  expect(ser(a)).toBe(ser(b))
  return a
}
const t = (d: any) => [d.advanceDeduction, d.loanDeduction, d.purchasingDeduction].join()

describe('policy: the two new keys', () => {
  it('defaults, validators, the limit', () => {
    expect([PD.deductionCapOn, PD.deductionCapPct]).toEqual([true, 50])
    expect([PO.PPOL_DEFAULTS.deductionCapOn, PO.PPOL_DEFAULTS.deductionCapPct]).toEqual([true, 50])
    const bad = PO.ppolPolicy({ deductionCapOn: 'yes', deductionCapPct: 0 } as any)
    expect([bad.deductionCapOn, bad.deductionCapPct, bad.invalidKeys.join('+')]).toEqual([true, 50, 'deductionCapOn+deductionCapPct'])
    const kept = PO.ppolPolicy({ deductionCapOn: false, deductionCapPct: 30 } as any)
    expect([kept.deductionCapOn, kept.deductionCapPct]).toEqual([false, 30])
    expect([40, 0, 101, 12.5].map((v) => PO.ppolValidate('deductionCapPct', v).ok)).toEqual([true, false, false, false])
    expect([false, 'no'].map((v) => PO.ppolValidate('deductionCapOn', v).ok)).toEqual([true, false])
    expect([PO.ppolCapLimit(1001, PD).limit, PO.ppolCapLimit(26000, { normalised: true, bands: [] }).limit, PO.ppolCapLimit(0, PD).limit]).toEqual([500, 13000, 0])
    expect(PO.ppolCapLimit(1001, PD).limit).toBe(call(O, 'ppolCapLimit', 1001, clone(PD)).limit)
  })
})

describe('pcoreComputeSlip with ctx.capDeductions', () => {
  it('under the cap the slip is what it was', () => {
    const e = EMP({ advanceBalance: 3000, loanBalance: 10000, loanMonthlyDeduction: 2000 })
    const on = slip(e, { ctx: { purchasesDue: 1000 } }), off = slip(e, { cap: false, ctx: { purchasesDue: 1000 } })
    expect(t(on)).toBe('3000,2000,1000')
    const strip = (d: any) => { const c = JSON.parse(JSON.stringify(d)); delete c.deductionDetail.cap; return JSON.stringify(c) }
    expect(strip(on)).toBe(strip(off))
    expect(on.deductionDetail.cap).toEqual({ limit: 13000, pct: 50, applied: false, cutAmount: 0 })
    expect(on.deductionDetail.capOverride).toBeUndefined()
    expect(off.deductionDetail.cap).toBeUndefined()
  })
  it('over the cap with all three: the end of the order is cut and carried', () => {
    const d = slip(BIG(), { ctx: { purchasesDue: 5000 } })
    expect(t(d)).toBe('9000,4000,0')
    expect([d.totalDeductions, d.netPayable]).toEqual([13000, 13000])
    const dd = d.deductionDetail
    expect([dd.advance.short, dd.loan.short, dd.purchases.short]).toEqual([0, 2000, 5000])
    expect(dd.cap).toEqual({ limit: 13000, pct: 50, applied: true, cutAmount: 7000 })
    expect(dd.flags).toEqual(['loan-short', 'purchases-short', 'cap-applied'])
    expect(dd.loan.balanceAfter).toBe(16000)
    expect(d.problems.length).toBe(0)
  })
  it('the cut order follows deductionOrder', () => {
    const lf = slip(BIG(), { pd: PO.ppolPolicy({ deductionOrder: ['loan', 'purchases', 'advance'] }), ctx: { purchasesDue: 5000 } })
    expect(t(lf)).toBe('2000,6000,5000')
    expect([lf.deductionDetail.advance.short, lf.deductionDetail.advance.balanceAfter, lf.deductionDetail.advance.carried]).toEqual([7000, 7000, 7000])
    expect(t(slip(BIG(), { pd: PO.ppolPolicy({ deductionOrder: ['purchases', 'advance', 'loan'] }), ctx: { purchasesDue: 5000 } }))).toBe('8000,0,5000')
  })
  it('carry-over: the next payslip picks up what the cap cut', () => {
    const d1 = slip(BIG(), { ctx: { purchasesDue: 5000 } })
    const carry = PO.ppolCarryIn([{ ...clone(d1), status: 'paid', _id: d1.id }], { periodStart: '2026-12-01', employeeId: 'e1' } as any)
    expect([carry.loan, carry.purchases]).toEqual([2000, 5000])
    const e2 = EMP({ advanceBalance: 0, loanBalance: 16000, loanMonthlyDeduction: 6000 })
    const d2 = slip(e2, { period: DEC, ctx: { carryIn: carry } })
    expect([t(d2), d2.deductionDetail.cap.applied]).toEqual(['0,8000,5000', false])
    const d3 = slip(e2, { period: DEC, ctx: { carryIn: { loan: 2000, purchases: 9000, fromSlipId: 'x' } } })
    expect([t(d3), d3.deductionDetail.purchases.short, d3.deductionDetail.cap.cutAmount]).toEqual(['0,8000,5000', 4000, 4000])
  })
  it('cap off, another percent, "other" and absences are outside the cap', () => {
    const off = slip(BIG(), { pd: PO.ppolPolicy({ deductionCapOn: false } as any), ctx: { purchasesDue: 5000 } })
    expect(t(off)).toBe('9000,6000,5000')
    expect(off.deductionDetail.cap).toBeUndefined()
    const p30 = slip(BIG(), { pd: PO.ppolPolicy({ deductionCapPct: 30 } as any), ctx: { purchasesDue: 5000 } })
    expect([t(p30), p30.deductionDetail.cap.limit]).toEqual(['7800,0,0', 7800])
    const oth = slip(EMP({ advanceBalance: 20000 }), { input: { other: 5000, otherNote: 'fine' } })
    expect([oth.advanceDeduction, oth.otherDeductions, oth.totalDeductions, oth.netPayable]).toEqual([13000, 5000, 18000, 8000])
    const abs = slip(EMP({ advanceBalance: 20000 }), { pol: { ...POL, attendanceCountsFrom: '2026-11-01' }, att: { present: 13, late: 0, absent: 13 } })
    expect([abs.advanceDeduction, abs.deductionDetail.cap.limit]).toEqual([Math.floor(abs.grossSalary / 2), Math.floor(abs.grossSalary / 2)])
    expect(abs.grossSalary).toBeLessThan(26000)
    expect(abs.absentDeduction).toBeGreaterThan(0)
  })
  it('owner override', () => {
    const ov = slip(BIG(), { ctx: { purchasesDue: 5000 }, input: { capOverride: { on: true, reason: '  Medical emergency, owner approved  ' } } })
    expect(t(ov)).toBe('9000,6000,5000')
    expect(ov.deductionDetail.capOverride).toEqual({ reason: 'Medical emergency, owner approved' })
    expect([ov.deductionDetail.cap.applied, ov.deductionDetail.cap.cutAmount, ov.deductionDetail.flags.includes('cap-applied')]).toEqual([false, 0, false])
    for (const reason of ['', ' ', undefined]) {
      const d = slip(BIG(), { ctx: { purchasesDue: 5000 }, input: { capOverride: { on: true, reason } } })
      expect([t(d), d.deductionDetail.capOverride === undefined]).toEqual(['9000,4000,0', true])
    }
    expect(t(slip(BIG(), { ctx: { purchasesDue: 5000 }, input: { capOverride: { reason: 'x' } } }))).toBe('9000,4000,0')
    const off = slip(BIG(), { pd: PO.ppolPolicy({ deductionCapOn: false } as any), ctx: { purchasesDue: 5000 }, input: { capOverride: { on: true, reason: 'x' } } })
    expect(off.deductionDetail.capOverride).toBeUndefined()
  })
  it('piece worker, 0 gross, rounding', () => {
    const wk = PP._payPeriodOf('weekly', '2026-11-02')
    const line = { articleCode: 'GST001', rateId: 'r', ratePaisa: 200, unit: 'piece', effectiveFrom: '2026-11-01', rateScope: 'generic', qty: 200, amount: 400, passes: [] }
    const pe = EMP({ payType: 'piece', payCycle: 'weekly', basicSalary: 0, advanceBalance: 1000, cutMasterAlias: 'Master B' })
    const d = slip(pe, { period: wk, ctx: { piece: { lines: [line], passIds: [], unrated: [], attention: [], aliasKey: 'master b', aliasMap: null, adjustment: null } } })
    expect([d.grossSalary, d.advanceDeduction, d.deductionDetail.cap.limit, d.deductionDetail.advance.carried, d.netPayable]).toEqual([400, 200, 200, 800, 200])
    const z = slip(EMP({ basicSalary: 0, advanceBalance: 500 }))
    expect([z.grossSalary, z.advanceDeduction, z.deductionDetail.cap.limit, z.deductionDetail.cap.applied, z.deductionDetail.advance.carried]).toEqual([0, 0, 0, false, 500])
    const r = slip(EMP({ basicSalary: 1001, advanceBalance: 800 }))
    expect([r.grossSalary, r.advanceDeduction, r.deductionDetail.cap.limit, r.deductionDetail.cap.cutAmount]).toEqual([1001, 500, 500, 300])
    const ex = slip(EMP({ basicSalary: 1000, advanceBalance: 500 }))
    expect([ex.advanceDeduction, ex.deductionDetail.cap.applied]).toEqual([500, false])
  })
})

describe('the payslip says it', () => {
  const cut = () => slip(BIG(), { ctx: { purchasesDue: 5000 } })
  const rec = (d: any) => ({ name: 'S1', employee_name: 'Employee A', status: 'approved', pay_type: 'fixed', basic_salary: 26000, gross_pay: d.grossSalary, advance_deduction: d.advanceDeduction, loan_deduction: d.loanDeduction, total_deduction: d.totalDeductions, net_pay: d.netPayable, deduction_detail: d.deductionDetail, period_label: 'Nov 2026' } as any)
  it('a capped slip gets the line (English and Urdu), an uncapped one does not', () => {
    const n = slipCapNote(rec(cut()))
    expect(n!.en).toBe('Capped at 50% of pay, rest carried to next payslip')
    expect(n!.ur).toContain('50')
    expect(slipCapNote(rec(slip(EMP({ advanceBalance: 100 }))))).toBeNull()
    expect(slipCapNote({ name: 'x' } as any)).toBeNull()
    // an owner's override says so, with the reason (no longer silent)
    expect(slipCapNote(rec(slip(BIG(), { ctx: { purchasesDue: 5000 }, input: { capOverride: { on: true, reason: 'ok' } } })))!.en).toBe('Cap overridden by owner: ok')
  })
  it('the PDF document and html carry it only when capped', () => {
    const doc = buildPayslipDoc({ slip: rec(cut()), now: 1796000000000 })
    expect(doc.capNote!.en).toMatch(/^Capped at 50% of pay/)
    expect(buildPayslipHtml(doc)).toContain('data-cap="1"')
    const none = buildPayslipDoc({ slip: rec(slip(EMP({ advanceBalance: 100 }))), now: 1796000000000 })
    expect(none.capNote).toBeNull()
    expect(buildPayslipHtml(none)).not.toContain('data-cap')
    expect(slipView(rec(cut())).deductions).toBe(13000)
    expect(slipStatus('approved').label).toBe('Approved')
  })
  it('the portal writer opts in', async () => {
    const fs = await import('node:fs')
    expect(fs.readFileSync('src/logic/payIndividual.ts', 'utf8')).toMatch(/return\{deductionPolicy:ppolPolicy\(src\),capDeductions:true,/)
  })
})
