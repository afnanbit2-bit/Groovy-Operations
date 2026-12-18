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
    other_note: d.otherNote, total_deduction: d.totalDeductions, net_pay: d.netPayable, piece_pay: d.piecePay, overtime_pay: d.overtimePay,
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
      expect(sum(doc.earnings.rows.map((x) => x.amount))).toBe(vEarn)
      expect(sum(doc.deductions.rows.map((x) => x.amount))).toBe(vDed)
      // zero rows: only the Basic row and the lone "None" placeholder may be 0
      for (const x of doc.deductions.rows) if (!x.placeholder) expect(x.amount).not.toBe(0)
      for (const x of doc.earnings.rows.slice(1)) expect(x.amount).not.toBe(0)
      expect(doc.deductions.rows.length).toBeGreaterThan(0)
      expect(doc.deductions.rows.every((x) => x.text === fmtPlain(x.amount))).toBe(true)
    }
    expect(built).toBeGreaterThan(100)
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
