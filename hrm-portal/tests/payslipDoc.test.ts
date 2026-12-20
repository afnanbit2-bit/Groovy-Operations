// payslipDoc: parity of the document model with slipView (the stored figures) and the legacy rules; fuzzed with tests/payWorld.ts slips.
import { describe, it, expect } from 'vitest'
import * as PP from '@/logic/payPeriods'
import { slipView, type SlipRecord } from '@/logic/payslip'
import { buildPayslipDoc, safeFileName, karachiDay, PAYSLIP_LABELS, fmtPlain } from '@/logic/payslipDoc'
import { rng, slipCase, runSlip } from './payWorld'

/** the stored camelCase slip -> the portal's SlipRecord (what the payslips store hands the screen) */
function toRecord(d: any, i: number): SlipRecord {
  return {
    name: d.id || `s${i}`, employee: d.employeeId || 'e1', employee_name: d.employeeName, designation: d.designation, department: d.department, month: d.month, cycle: d.cycle,
    start_date: d.periodStart, end_date: d.periodEnd, period_label: d.periodLabel, status: d.status, pay_type: d.payType, basic_salary: d.basicSalary, present_days: d.presentDays,
    late_days: d.lateDays, late_absent_equivalent: d.lateAbsentEquivalent, absent_days: d.actualAbsentDays, daily_rate: d.dailyRate, absent_deduction: d.absentDeduction,
    gross_pay: d.grossSalary, advance_deduction: d.advanceDeduction, loan_deduction: d.loanDeduction, purchase_deduction: d.purchasingDeduction, other_deductions: d.otherDeductions,
    other_note: d.otherNote, total_deduction: d.totalDeductions, net_pay: d.netPayable, piece_pay: d.piecePay, overtime_pay: d.overtimePay, attendance: d.attendance, piece_adjustment: d.pieceAdjustment,
  }
}
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)

describe('payslipDoc parity', () => {
  it('fuzzed slips: totals, earnings and deduction amounts equal slipView; zero rows omitted', () => {
    const r = rng(77)
    let built = 0
    for (let i = 0; i < 400; i++) {
      const c = slipCase(r, 'all')
      const res: any = runSlip(null, true, c)
      const d = res && res.doc && res.doc.employeeId ? res.doc : null
      if (!d) continue
      const rec = toRecord(d, i), v = slipView(rec), doc = buildPayslipDoc({ slip: rec, employee: { id: d.employeeId, name: d.employeeName } })
      built++
      expect(doc.net.amount).toBe(v.net)
      expect(doc.deductions.total).toBe(v.deductions)
      expect(doc.earnings.gross).toBe(v.gross || sum(doc.earnings.rows.map((x) => x.amount)))
      // every non-basic earnings line and the sum of deduction lines match slipView's lines
      const vEarn = sum(v.lines.filter((l) => !l.neg).map((l) => l.amount)), vDed = sum(v.lines.filter((l) => l.neg).map((l) => l.amount))
      // absence and unpaid days are printed as reductions of the earnings (they are not in Total Deductions): earnings rows = positive lines minus them
      const reduction = (rec.absent_deduction || 0) + Math.max(0, rec.attendance?.manualDeduction || 0) + Math.max(0, -(rec.piece_adjustment?.amount || 0)) // (the fuzz also throws negative figures at it; an unpaid-days figure counts only when > 0)
      expect(sum(doc.earnings.rows.map((x) => x.amount))).toBe(vEarn - reduction)
      expect(sum(doc.deductions.rows.map((x) => x.amount))).toBe(vDed - reduction)
      // the printed rows add up to the printed totals
      if (Number.isFinite(rec.total_deduction)) expect(sum(doc.deductions.rows.map((x) => x.amount))).toBe(doc.deductions.total) // (a refused draft in the fuzz carries NaN totals)
      // zero rows: only the Basic row and the lone "None" placeholder may be 0
      for (const x of doc.deductions.rows) if (!x.placeholder) expect(x.amount).not.toBe(0)
      for (const x of doc.earnings.rows.slice(1)) expect(x.amount).not.toBe(0)
      expect(doc.deductions.rows.every((x) => x.placeholder || x.text === fmtPlain(x.amount))).toBe(true)
      expect(doc.deductions.rows.length).toBeGreaterThan(0)
      expect(doc.deductions.rows.every((x) => x.text === fmtPlain(x.amount))).toBe(true)
    }
    expect(built).toBeGreaterThan(100)
  })
  it('unpaid days and the piece adjustment are shown, and the printed rows add up to the printed totals (absence is a reduction of the earnings)', () => {
    const fixed: SlipRecord = { name: 's', employee: 'e', employee_name: 'Ali Raza', basic_salary: 30000, absent_days: 2, daily_rate: 1000, absent_deduction: 2000, attendance: { manualDays: 3, manualDeduction: 3000 }, overtime_pay: 500, gross_pay: 25500, advance_deduction: 1000, other_deductions: 500, total_deduction: 1500, net_pay: 24000, status: 'approved', month: '2026-12' }
    const d = buildPayslipDoc({ slip: fixed })
    expect(d.earnings.rows.map((x) => [x.label.en, x.amount, x.text])).toEqual([
      ['Basic Salary', 30000, '30,000'], ['Overtime', 500, '500'], ['Absent Deduction (2 days × PKR 1,000)', -2000, '-2,000'], ['Unpaid days (3)', -3000, '-3,000'],
    ])
    expect(sum(d.earnings.rows.map((x) => x.amount))).toBe(d.earnings.gross)
    expect(sum(d.deductions.rows.map((x) => x.amount))).toBe(d.deductions.total)
    expect(d.deductions.rows.map((x) => x.label.en)).not.toContain('Absent Deduction')
    const v = slipView(fixed)
    expect(v.lines.map((l) => l.label)).toContain('Unpaid days (3)')
    const piece: SlipRecord = { name: 'p', employee: 'e', pay_type: 'piece', piece_pay: 10000, piece_adjustment: { amount: -400, reason: 'Re-stitch' }, gross_pay: 9600, total_deduction: 0, net_pay: 9600, status: 'paid', month: '2026-12' }
    const pd = buildPayslipDoc({ slip: piece })
    expect(pd.earnings.rows.map((x) => [x.label.en, x.amount, x.text])).toEqual([['Basic Salary (paid by piece)', 0, '0'], ['Piece earnings', 10000, '10,000'], ['Piece adjustment', -400, '-400']])
    expect(sum(pd.earnings.rows.map((x) => x.amount))).toBe(pd.earnings.gross)
    expect(slipView(piece).lines.find((l) => l.label === 'Piece adjustment')).toMatchObject({ amount: 400, neg: true })
    expect(slipView({ ...piece, piece_adjustment: { amount: 250 } }).lines.find((l) => l.label === 'Piece adjustment')).toMatchObject({ amount: 250 })
  })
  it('legacy figures: Other / Purchasing joins purchasing and other, None when empty', () => {
    const base: SlipRecord = { name: 's', employee: 'e', employee_name: 'Ali Raza', basic_salary: 30000, gross_pay: 30000, total_deduction: 1500, net_pay: 28500, purchase_deduction: 1000, other_deductions: 500, status: 'approved', month: '2026-12' }
    const a = buildPayslipDoc({ slip: base })
    expect(a.deductions.rows.map((x) => [x.label.en, x.amount])).toEqual([['Other / Purchasing', 1500]])
    expect(a.deductions.rows[0].text).toBe('1,500')
    expect(a.net.text).toBe('PKR 28,500')
    const b = buildPayslipDoc({ slip: { ...base, purchase_deduction: 0, other_deductions: 0, total_deduction: 0 } })
    expect(b.deductions.rows).toHaveLength(1)
    expect(b.deductions.rows[0]).toMatchObject({ placeholder: true, amount: 0 })
    expect(b.deductions.rows[0].label).toEqual(PAYSLIP_LABELS.none)
  })
  it('draft flag follows status; missing status is draft', () => {
    const s: SlipRecord = { name: 's', employee: 'e', month: '2026-12' }
    expect(buildPayslipDoc({ slip: s }).draft).toBe(true)
    expect(buildPayslipDoc({ slip: { ...s, status: 'draft' } }).draft).toBe(true)
    expect(buildPayslipDoc({ slip: { ...s, status: 'approved' } }).draft).toBe(false)
    expect(buildPayslipDoc({ slip: { ...s, status: 'paid' } }).draft).toBe(false)
  })
  it('filename: legacy shape per cycle, and sanitising', () => {
    const s: SlipRecord = { name: 's', employee: 'e', employee_name: 'Ali  Raza', month: '2026-12', cycle: 'monthly' }
    expect(buildPayslipDoc({ slip: s }).filename).toBe('Payslip-Ali-Raza-2026-12.pdf')
    for (const cy of ['weekly', 'fortnightly']) {
      const per: any = PP._payPeriodOf(cy, '2026-12-09')
      const rec = { ...s, cycle: cy, start_date: per.periodStart, end_date: per.periodEnd, month: per.month }
      expect(buildPayslipDoc({ slip: rec }).filename).toBe(`Payslip-Ali-Raza-${PP._payFileKey(per)}.pdf`)
    }
    expect(safeFileName('../Ali/Raza: "x"?*')).toBe('AliRaza-x')
    expect(safeFileName('   ')).toBe('employee')
    expect(safeFileName('علی رضا')).toBe('علی-رضا')
    expect(buildPayslipDoc({ slip: { ...s, employee_name: undefined } }).filename).toMatch(/^Payslip-/)
  })
  it('Karachi day, piece / outside attendance blocks, balances, paid line', () => {
    expect(karachiDay(Date.parse('2026-12-17T20:30:00Z'))).toBe('2026-12-18')
    expect(karachiDay(Date.parse('2026-12-17T18:59:00Z'))).toBe('2026-12-17')
    const s: SlipRecord = { name: 's', employee: 'e', month: '2026-12', status: 'paid', paid_on: '2026-12-18', paid_by: 'Afnan', present_days: 20 }
    const d = buildPayslipDoc({ slip: s, balances: { advance: 0, loan: 5000 }, now: Date.parse('2026-12-17T20:30:00Z') })
    expect(d.header.issuedDate).toBe('2026-12-18')
    expect(d.attendance.kind).toBe('tiles')
    expect(d.attendance.tiles[0].value).toBe(20)
    expect(d.balances!.rows.map((x) => x.text)).toEqual(['PKR 0', 'PKR 5,000'])
    expect(d.paidLine).toBe('Paid on 2026-12-18 by Afnan')
    expect(buildPayslipDoc({ slip: { ...s, pay_type: 'piece' } }).attendance.kind).toBe('piece')
    expect(buildPayslipDoc({ slip: { ...s, paid_via: 'Paid outside' } }).attendance.kind).toBe('outside')
    expect(buildPayslipDoc({ slip: s }).balances).toBeNull()
  })
  it('every label has non-empty English and Urdu', () => {
    for (const [k, v] of Object.entries(PAYSLIP_LABELS)) { expect(v.en, k).toBeTruthy(); expect(/[\u0600-\u06FF]/.test(v.ur), k).toBe(true) }
  })
})
