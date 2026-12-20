// The pending loan and advance balance on a due payslip (owner ask, 20 Dec 2026), on the fixtures of tests/payroll.variableLoan.test.ts. Fake people only.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import type { FakeAdapter } from '@/data/fakeAdapter'
import { FakeAttendanceSource } from '@/data/attendanceSource'
import { __setAttendanceSourceForTest } from '@/data/provider'
import { loanIsVariable, loanTypedText, loanTypedInput } from '@/logic/payroll'
import { boot, flushPromises } from './helpers'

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


describe('a due payslip shows what the person still owes', () => {
  it('a variable loan: loan balance, "Not fixed" installment and the advance balance', async () => {
    const f = fx()
    await open('owner', f)
    expect(txt('[data-testid=owing-loan]')).toMatch(/20,000/)
    expect(txt('[data-testid=owing-monthly]')).toMatch(/Not fixed/)
    expect(txt('[data-testid=owing-adv]')).toMatch(/5,000/)
  })
  it('a fixed installment loan shows the monthly figure; the manager sees it too', async () => {
    const f = fx({ fixed: 2500 })
    await open('manager', f)
    expect(txt('[data-testid=owing-loan]')).toMatch(/20,000/)
    expect(txt('[data-testid=owing-monthly]')).toMatch(/2,500/)
  })
  it('no loan and no advance: nothing is shown', async () => {
    const f = fx({ bal: 0 })
    Object.assign(f.peek('employees', 'EMP-0046')!, { advanceBalance: 0 })
    await open('owner', f)
    expect(q('[data-testid=owing]')).toBeNull()
  })
})
