// Simple piece pay (payType 'piecesimple') in the portal: who is payable, the grade basis, overtime, and how a stored payslip reads (slipView / buildPayslipDoc).
// The portal never makes or approves one (payrollWriter refuses with 'piece-in-main', tested in payroll.draft / payroll.writes); it only shows it. Dummy numbers.
import { describe, it, expect } from 'vitest'
import { pcorePayable } from '@/logic/payrollCore'
import { ppolGradeBasis } from '@/logic/ppol'
import { otEligible } from '@/logic/shifts'
import { attendanceWarning } from '@/logic/payroll'
import { slipView, type SlipRecord } from '@/logic/payslip'
import { buildPayslipDoc } from '@/logic/payslipDoc'

const emp = (o: Record<string, unknown> = {}) => ({ _id: 'e1', name: 'Employee A', status: 'active', payType: 'piecesimple', payCycle: 'monthly', basicSalary: 0, paygrade: 'P2', ...o })
const rec = (o: Partial<SlipRecord> = {}): SlipRecord => ({
  name: 's1', employee: 'e1', employee_name: 'Employee A', status: 'draft', pay_type: 'piecesimple', basic_salary: 0, gross_pay: 2000, total_deduction: 500, net_pay: 1500,
  piece_simple_gross: 2000, attendance: { manualDays: 0, manualDeduction: 0 }, ...o,
} as SlipRecord)

describe('simple piece pay in the portal', () => {
  it('is payable on any cycle with no basic salary, and is judged like the main app', () => {
    for (const c of ['monthly', 'fortnightly', 'weekly']) expect(pcorePayable(emp({ payCycle: c }), {})).toEqual({ ok: true, reason: '' })
    expect(pcorePayable(emp({ status: 'inactive' }), {}).reason).toBe('inactive')
    expect(pcorePayable(emp({ payType: 'fixed' }), {}).reason).toBe('no-basic')
  })
  it('keeps the stored grade and pays no overtime', () => {
    expect(ppolGradeBasis(emp({ basicSalary: 30000 }))).toEqual({ kind: 'stored', amount: 0 })
    expect(otEligible(emp({ paygrade: 'P1' }), {})).toEqual({ eligible: false, reason: 'piece' })
  })
  it('says nothing about attendance for a simple piece slip', () => {
    expect(attendanceWarning({ payType: 'piecesimple', presentDays: 0, attendance: { treatment: 'piece' } })).toBe('')
  })
  it('shows the piece pay as the earnings, with no basic salary amount', () => {
    const v = slipView(rec())
    expect(v.gross).toBe(2000)
    expect(v.lines[0]).toMatchObject({ label: 'Basic salary', sub: 'Paid by piece', amount: 0 })
    expect(v.lines.find((l) => l.label === 'Piece pay')).toMatchObject({ amount: 2000 })
    const d = buildPayslipDoc({ slip: rec(), employee: { id: 'e1', name: 'Employee A' } })
    expect(d.earnings.rows.map((r) => r.amount)).toContain(2000)
    expect(d.attendance.kind).toBe('piece')
  })
})
