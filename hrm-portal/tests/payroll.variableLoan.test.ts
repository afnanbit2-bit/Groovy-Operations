// The installment of a VARIABLE loan (a loan with no fixed installment), typed on the payslip: the main app's behaviour (js/payslip-screen.js, js/payroll-core.js readTyped,
// js/hrm.js _payMarkPaidTx) in the portal's slip dialog. Sylvester's case: a loan and an advance, no installment set, and the slip took only the advance.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import type { FakeAdapter } from '@/data/fakeAdapter'
import { FakeAttendanceSource } from '@/data/attendanceSource'
import { __setAttendanceSourceForTest } from '@/data/provider'
import { loanIsVariable, loanTypedText, loanTypedInput } from '@/logic/payroll'
import { boot, flushPromises, asChecker } from './helpers'

const q = (s: string) => document.querySelector<HTMLElement>(s)
const txt = (s: string) => q(s)?.textContent || ''
const btn = (s: string) => q(s) as HTMLButtonElement
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
const click = async (sel: string) => { q(sel)!.click(); await settle() }
const type = async (v: string) => { const e = q('[data-testid=loan-typed]') as HTMLInputElement; e.value = v; e.dispatchEvent(new Event('input')); await new Promise((r) => setTimeout(r, 450)); await settle() }
const DAN = 'monthly_2026-11-01_EMP-0046'
const stores = (f: FakeAdapter) => (f as unknown as { store: Map<string, Map<string, Record<string, unknown>>> }).store
/** Danish Raza as Sylvester: advance 5,000 and a 20,000 loan with NO installment. `fixed` gives the loan a fixed installment (the profile figure the engine reads). */
function fx(o: { fixed?: number; bal?: number; keep?: boolean } = {}) {
  const f = devFixtureAdapter({ p6: true })
  Object.assign(f.peek('employees', 'EMP-0046')!, { k40UserId: '9046', joinDate: '2025-01-01', advanceBalance: 5000, loanBalance: o.bal ?? 20000, loanMonthlyDeduction: o.fixed ?? 0, purchasingDeduction: 0, basicSalary: 60000 })
  Object.assign(f.peek('hrm_policies', 'main')!, { attendanceCountsFrom: '' })
  stores(f).get('loans')!.set('ln-var', { employeeId: 'EMP-0046', employeeName: 'Danish Raza', status: 'active', totalAmount: o.bal ?? 20000, remainingBalance: o.bal ?? 20000, monthlyDeduction: o.fixed ?? 0, paymentHistory: [] })
  stores(f).get('advance_requests')!.set('adv-var', { employeeId: 'EMP-0046', employeeName: 'Danish Raza', status: 'approved', amount: 5000, remainingBalance: 5000, approvedAt: 5 })
  if (!o.keep) stores(f).get('payslips')!.delete(DAN)
  return f
}
async function open(role: 'owner' | 'manager', f: FakeAdapter) {
  await boot({ role, path: '/payroll', adapter: f })
  await settle()
  q('[data-due=EMP-0046] [data-act=open]')!.click()
  await settle()
}
beforeEach(() => {
  __setAttendanceSourceForTest(new FakeAttendanceSource({}))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => { __setAttendanceSourceForTest(null); vi.restoreAllMocks() })

describe('pure helpers (js/payslip-screen.js _pslipInputOf / _pslipWriterInput)', () => {
  it('blank stays "not entered", a number is a number, junk is kept for the core to flag', () => {
    expect(loanTypedInput('')).toEqual({ loanDeduction: '' })
    expect(loanTypedInput(' 2500 ')).toEqual({ loanDeduction: 2500 })
    expect(loanTypedInput('0')).toEqual({ loanDeduction: 0 })
    expect(loanTypedInput('abc')).toEqual({ loanDeduction: 'abc' })
  })
  it('the box shows the typed amount, a deliberate 0, or blank', () => {
    const v = (loanDeduction: number, entered?: boolean) => ({ loanDeduction, loanVariable: !entered, deductionDetail: { loan: { variable: true, ...(entered ? { entered: true } : {}) } } })
    expect(loanTypedText(v(0))).toBe('')
    expect(loanTypedText(v(3000, true))).toBe('3000')
    expect(loanTypedText(v(0, true))).toBe('0')
    expect(loanTypedText({ loanDeduction: 4000, deductionDetail: { loan: { variable: false } } })).toBe('')
    expect(loanIsVariable({ payType: 'piece', loanVariable: true })).toBe(false)
  })
})

describe('Sylvester: a loan with no installment takes nothing until the owner types it', () => {
  it('root cause: the unsaved slip shows the advance only, flagged variable, with the "Deduct this month" box', async () => {
    const f = fx()
    await open('owner', f)
    expect(txt('[data-testid=slip-detail]')).toMatch(/Advance/)
    expect(txt('[data-testid=slip-detail]')).not.toMatch(/Loan\b.*-PKR/)
    expect(q('[data-testid=loan-variable]')).toBeTruthy()
    expect((q('[data-testid=loan-typed]') as HTMLInputElement).value).toBe('')
  })
  it('typing an amount recalculates the slip in memory (nothing written); Save draft stores it as entered', async () => {
    const f = fx()
    await open('owner', f)
    f.calls.length = 0
    await type('3000')
    expect(f.calls.filter((c) => c.op === 'transact' || c.op === 'set' || c.op === 'update')).toEqual([])
    expect(txt('[data-testid=slip-detail]')).toMatch(/Loan/)
    expect(txt('[data-testid=loan-unsaved]')).toMatch(/Not saved yet/)
    await click('[data-act=d-save]')
    const s = f.peek('payslips', DAN)!
    expect(s).toMatchObject({ status: 'draft', loanDeduction: 3000, advanceDeduction: 5000, loanVariable: false })
    expect((s.deductionDetail as { loan: Record<string, unknown> }).loan).toMatchObject({ variable: true, entered: true, installment: 3000 })
    expect((q('[data-testid=loan-typed]') as HTMLInputElement).value).toBe('3000')
  })
  it('the amount is capped to the loan balance and the box says so', async () => {
    const f = fx({ bal: 2000 })
    await open('owner', f)
    await type('9000')
    expect(txt('[data-testid=loan-capped]')).toMatch(/Only .*2,000 can be taken/)
    await click('[data-act=d-save]')
    expect(f.peek('payslips', DAN)).toMatchObject({ loanDeduction: 2000 })
  })
  it('a typed 0 is a deliberate "none this month" (kept entered), a negative is refused with the core message', async () => {
    const f = fx()
    await open('owner', f)
    await type('-5')
    expect(txt('[data-testid=loan-error]')).toMatch(/0 or more/)
    await type('0')
    await click('[data-act=d-save]')
    const s = f.peek('payslips', DAN)!
    expect(s).toMatchObject({ loanDeduction: 0, loanVariable: false })
    expect((s.deductionDetail as { loan: Record<string, unknown> }).loan.entered).toBe(true)
  })
  it('Approve with no draft saves the typed amount and approves it; the slip is then locked', async () => {
    const f = fx()
    await open('owner', f)
    await type('4000')
    await click('[data-act=approve]')
    expect(f.peek('payslips', DAN)).toMatchObject({ status: 'approved', loanDeduction: 4000 })
    expect(q('[data-testid=loan-typed]')).toBeNull()
    expect(txt('[data-testid=loan-variable-note]')).toMatch(/4,000 entered on this payslip/)
  })
  it('Recalculate on a saved draft keeps the typed amount and takes a new one', async () => {
    const f = fx()
    await open('owner', f)
    await type('1000')
    await click('[data-act=d-save]')
    await click('[data-act=d-recalc]')
    expect(f.peek('payslips', DAN)).toMatchObject({ loanDeduction: 1000 })
    await type('1500')
    await click('[data-act=d-recalc]')
    expect(f.peek('payslips', DAN)).toMatchObject({ loanDeduction: 1500 })
  })
  it('Approve of a saved draft with an unsaved change saves it first', async () => {
    const f = fx()
    await open('owner', f)
    await type('1000')
    await click('[data-act=d-save]')
    await type('2500')
    await click('[data-act=approve]')
    expect(f.peek('payslips', DAN)).toMatchObject({ status: 'approved', loanDeduction: 2500 })
  })
})

describe('a loan with a fixed installment is taken automatically', () => {
  it('no box, the installment is on the slip', async () => {
    const f = fx({ fixed: 2500 })
    await open('owner', f)
    expect(q('[data-testid=loan-variable]')).toBeNull()
    await click('[data-act=d-save]')
    expect(f.peek('payslips', DAN)).toMatchObject({ loanDeduction: 2500, loanVariable: false })
  })
})

describe('Mark paid applies the typed installment once', () => {
  it('paying reduces the employee balance and the loan record by the typed amount, one payment row, and a second pay changes nothing', async () => {
    const f = fx()
    await open('owner', f)
    await type('3000')
    await click('[data-act=approve]')
    asChecker('ammar')                 // the second check by a named checker (the approver here is the dev owner)
    await settle()
    await click('[data-act=check]')
    await click('[data-act=markpaid]')
    expect(q('[data-testid=pay-loan-none]')).toBeNull()
    const by = q('#pf-by') as HTMLInputElement
    by.value = 'Afnan'; by.dispatchEvent(new Event('input'))
    await click('[data-act=paynow]')
    await vi.waitFor(() => expect(f.peek('payslips', DAN)!.status).toBe('paid'))
    expect(f.peek('employees', 'EMP-0046')).toMatchObject({ loanBalance: 17000, advanceBalance: 0 })
    const ln = f.peek('loans', 'ln-var') as { remainingBalance: number; paymentHistory: unknown[] }
    expect(ln.remainingBalance).toBe(17000)
    expect(ln.paymentHistory).toHaveLength(1)
    expect(f.peek('payslips', DAN)).toMatchObject({ applied: { loan: 3000, advance: 5000 } })
    // the paid slip is locked and shows what was entered
    expect(q('[data-testid=loan-typed]')).toBeNull()
    expect(q('[data-testid=draft-bar]')).toBeNull()
    expect(q('[data-act=markpaid]')).toBeNull()
    expect(txt('[data-testid=loan-variable-note]')).toMatch(/3,000 entered on this payslip/)
    await settle()
    expect(f.peek('employees', 'EMP-0046')).toMatchObject({ loanBalance: 17000 })
    expect((f.peek('loans', 'ln-var') as { paymentHistory: unknown[] }).paymentHistory).toHaveLength(1)
  })
  it('paying a slip with no installment entered warns that nothing is taken from the loan', async () => {
    const f = fx()
    await open('owner', f)
    await click('[data-act=approve]')
    asChecker('ammar')                 // the second check by a named checker (the approver here is the dev owner)
    await settle()
    await click('[data-act=check]')
    await click('[data-act=markpaid]')
    expect(txt('[data-testid=pay-loan-none]')).toMatch(/nothing will be taken from the loan/)
  })
})

describe('who may type', () => {
  it('Mustafa (not an owner) sees the variable-loan note but no box and can not save', async () => {
    const f = fx()
    f.calls.length = 0
    await open('manager', f)
    expect(q('[data-testid=loan-typed]')).toBeNull()
    expect(txt('[data-testid=loan-variable-note]')).toMatch(/An owner types it/)
    expect(btn('[data-act=d-save]').disabled).toBe(true)
  })
})
