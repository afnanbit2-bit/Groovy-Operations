// After an owner edits an approved loan (installment, months, balance), the NEXT slip is worked out from the edited figures by the unchanged payroll core:
// it takes the new installment, never more than the new balance, and still obeys the 50% cap. Slips already saved are documents and are never rewritten by the edit
// (the edit writes the loan and the person's two loan figures only; tests/loansAdvancesEdit.test.ts asserts no payslips write). Fake people only.
import { describe, it, expect } from 'vitest'
import * as C from '@/logic/payrollCore'
import * as PP from '@/logic/payPeriods'
import * as PO from '@/logic/ppol'

const POL = { payrollStartDate: '2026-11-01', attendanceCountsFrom: '', workingDaysPerMonth: 26 }
const EMP = (x: any = {}) => ({ _id: 'e1', id: 'e1', name: 'Employee A', designation: 'Tester', department: 'Ops', paygrade: 'P1', basicSalary: 26000, status: 'active', k40UserId: '', payCycle: 'monthly', payType: 'salary', ...x })
const DEC = PP._payPeriodOf('monthly', '2026-12-01')
const slip = (e: any, loans?: any[]) => {
  PP.setLoadedPolicies({})
  return (C.pcoreComputeSlip as any)(e, null, { ...POL }, { ...DEC }, {}, { today: '2027-01-02', deductionPolicy: PO.ppolPolicy({}), capDeductions: true, ...(loans ? { loans } : {}) })
}
describe('the slip after a loan terms edit', () => {
  it('takes the edited installment', () => {
    expect(slip(EMP({ loanBalance: 40000, loanMonthlyDeduction: 777 })).loanDeduction).toBe(777)
    expect(slip(EMP({ loanBalance: 40000, loanMonthlyDeduction: 5000 })).loanDeduction).toBe(5000)
  })
  it('never takes more than the edited balance', () => {
    const d = slip(EMP({ loanBalance: 3000, loanMonthlyDeduction: 5000 }))
    expect(d.loanDeduction).toBe(3000)
    expect(d.deductionDetail.loan.balanceAfter).toBe(0)
  })
  it('still respects the 50% cap: an installment above half of gross is cut and the rest is short', () => {
    const d = slip(EMP({ loanBalance: 40000, loanMonthlyDeduction: 20000 }))
    expect(d.loanDeduction).toBe(13000)
    expect(d.deductionDetail.cap).toMatchObject({ limit: 13000, applied: true })
  })
  it('a calculated loan record: the edited calcInstallment and remainingBalance are what the slip uses', () => {
    const loan = { employeeId: 'e1', status: 'active', calcInstallment: 4000, calcMonths: 5, gradeAtApproval: 'P1', totalAmount: 20000, remainingBalance: 2500, monthlyDeduction: 4000 }
    const d = slip(EMP({ loanBalance: 2500, loanMonthlyDeduction: 4000 }), [loan])
    expect(d.loanDeduction).toBe(2500)
  })
  it('an old opening-balance loan (legacy, no calculated fields) after the edit: the slip takes the new installment and stops at the new balance', () => {
    const legacy = { employeeId: 'e1', status: 'active', totalAmount: 50000, remainingBalance: 30000, monthlyDeduction: 4000, totalMonths: 1 }
    expect(slip(EMP({ loanBalance: 30000, loanMonthlyDeduction: 4000 }), [legacy]).loanDeduction).toBe(4000)
    expect(slip(EMP({ loanBalance: 1500, loanMonthlyDeduction: 4000 }), [{ ...legacy, remainingBalance: 1500 }]).loanDeduction).toBe(1500)
    // before the edit the installment was 0 (variable): nothing is taken unless an owner types an amount
    expect(slip(EMP({ loanBalance: 50000, loanMonthlyDeduction: 0 }), [{ ...legacy, monthlyDeduction: 0, remainingBalance: 50000 }]).loanDeduction).toBe(0)
  })
})
