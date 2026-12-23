// The owner's override of the payslip deduction cap, and the Policy Engine's cap switch and percent (Ammar approved the mockup in /mnt/project-files/hrm/cap-override-mock).
// Whole portal over the in-memory dev fixtures (the same boot as payroll.variableLoan.test.ts): Danish Raza has an advance of 20,000 and a loan of 40,000 with a 12,000
// installment on a 60,000 gross, so the 50% cap (30,000) cuts the loan to 10,000 and carries 2,000. The engine itself is covered in payroll.cap.test.ts.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import type { FakeAdapter } from '@/data/fakeAdapter'
import { FakeAttendanceSource } from '@/data/attendanceSource'
import { __setAttendanceSourceForTest } from '@/data/provider'
import { POLICY_DEFS, policyParse } from '@/logic/policy'
import { inputOfDraft } from '@/logic/payrollDraft'
import { slipCapNote } from '@/logic/payslip'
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
const tick = async (on: boolean) => { const e = q('[data-testid=cap-override]') as HTMLInputElement; e.checked = on; e.dispatchEvent(new Event('change')); await new Promise((r) => setTimeout(r, 450)); await settle() }
const why = async (v: string) => { const e = q('[data-testid=cap-reason]') as HTMLTextAreaElement; e.value = v; e.dispatchEvent(new Event('input')); await new Promise((r) => setTimeout(r, 450)); await settle() }
const DAN = 'monthly_2026-11-01_EMP-0046'
const stores = (f: FakeAdapter) => (f as unknown as { store: Map<string, Map<string, Record<string, unknown>>> }).store
function fx(policy: Record<string, unknown> = {}, keep = false) {
  const f = devFixtureAdapter({ p6: true })
  Object.assign(f.peek('employees', 'EMP-0046')!, { k40UserId: '9046', joinDate: '2025-01-01', advanceBalance: 20000, loanBalance: 40000, loanMonthlyDeduction: 12000, purchasingDeduction: 0, basicSalary: 60000 })
  Object.assign(f.peek('hrm_policies', 'main')!, { attendanceCountsFrom: '', ...policy })
  stores(f).get('loans')!.set('ln-cap', { employeeId: 'EMP-0046', employeeName: 'Danish Raza', status: 'active', totalAmount: 40000, remainingBalance: 40000, monthlyDeduction: 12000, paymentHistory: [] })
  stores(f).get('advance_requests')!.set('adv-cap', { employeeId: 'EMP-0046', employeeName: 'Danish Raza', status: 'approved', amount: 20000, remainingBalance: 20000, approvedAt: 5 })
  if (!keep) stores(f).get('payslips')!.delete(DAN)
  return f
}
async function open(role: 'owner' | 'manager', f: FakeAdapter) {
  await boot({ role, path: '/payroll', adapter: f })
  await settle()
  q('[data-due=EMP-0046] [data-act=open]')!.click()
  await settle()
}
const net = () => txt('.sc-net b')
const ded = (label: string) => [...document.querySelectorAll('.sb-tt tr')].find((r) => r.textContent!.startsWith(label))?.lastElementChild?.textContent || ''
beforeEach(() => {
  __setAttendanceSourceForTest(new FakeAttendanceSource({}))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => { __setAttendanceSourceForTest(null); vi.restoreAllMocks() })

describe('pure helpers', () => {
  it('the slip note carries the owner reason, and a recalculation keeps a stored override unless told otherwise', () => {
    expect(slipCapNote({ deduction_detail: { cap: { applied: false }, capOverride: { reason: '  Medical  ' } } } as any)!.en).toBe('Cap overridden by owner: Medical')
    expect(slipCapNote({ deduction_detail: { cap: { applied: true, pct: 50 }, capOverride: { reason: '' } } } as any)!.en).toMatch(/^Capped at 50%/)
    expect(inputOfDraft({ deductionDetail: { capOverride: { reason: 'Medical' } } })).toMatchObject({ capOverride: { on: true, reason: 'Medical' } })
    expect(inputOfDraft({ deductionDetail: { loan: {} } }).capOverride).toBeUndefined()
  })
})

describe('the override on the payslip dialog', () => {
  it('an owner sees it on a capped slip, labelled with the live percent; the reason box appears when it is ticked', async () => {
    const f = fx({ deductionCapPct: 40 })
    await open('owner', f)
    expect(txt('[data-testid=cap-flag]')).toMatch(/Capped at 40% of pay/)
    expect(txt('[data-testid=cap-flag]')).toMatch(/Override 40% cap \(owner only\)/)
    expect(q('[data-testid=cap-reason-box]')).toBeNull()
    await tick(true)
    expect(q('[data-testid=cap-reason-box]')).toBeTruthy()
  })
  it('a manager (Mustafa) never sees it, and the capped note is plain text', async () => {
    const f = fx()
    await open('manager', f)
    expect(q('[data-testid=cap-override]')).toBeNull()
    expect(q('[data-testid=cap-flag]')).toBeNull()
    expect(txt('[data-testid=slip-capped]')).toMatch(/Capped at 50% of pay/)
  })
  it('it is not offered on a slip the cap did not cut', async () => {
    const f = fx()
    Object.assign(f.peek('employees', 'EMP-0046')!, { advanceBalance: 5000, loanBalance: 0, loanMonthlyDeduction: 0 })
    stores(f).get('loans')!.clear()
    await open('owner', f)
    expect(q('[data-testid=cap-override]')).toBeNull()
  })
  it('a ticked box with no reason blocks Save draft, Recalculate and Approve; the figures keep the cap', async () => {
    const f = fx()
    await open('owner', f)
    expect([ded('Advance'), ded('Loan'), net()]).toEqual(['-PKR 20,000', '-PKR 10,000', 'PKR 30,000'])
    await tick(true)
    expect(btn('[data-act=d-save]').disabled).toBe(true)
    expect(btn('[data-act=d-recalc]').disabled).toBe(true)
    expect(btn('[data-act=approve]').disabled).toBe(true)
    expect(net()).toBe('PKR 30,000')
    await why('   ')
    expect(txt('[data-testid=cap-reason-error]')).toMatch(/reason is needed/)
    expect(btn('[data-act=approve]').disabled).toBe(true)
    f.calls.length = 0
    await click('[data-act=approve]')
    expect(f.peek('payslips', DAN)).toBeUndefined()
  })
  it('with a reason the slip is worked out uncapped in memory and says so; unticking goes back', async () => {
    const f = fx()
    await open('owner', f)
    await tick(true)
    f.calls.length = 0
    await why('Medical emergency, owner approved')
    expect(f.calls.filter((c) => c.op === 'transact' || c.op === 'set' || c.op === 'update')).toEqual([])
    expect([ded('Advance'), ded('Loan'), ded('Total deductions'), net()]).toEqual(['-PKR 20,000', '-PKR 12,000', '-PKR 32,000', 'PKR 28,000'])
    expect(txt('[data-testid=slip-capped]')).toBe('Cap overridden by owner: Medical emergency, owner approved')
    expect(btn('[data-act=approve]').disabled).toBe(false)
    await tick(false)
    expect([ded('Loan'), net()]).toEqual(['-PKR 10,000', 'PKR 30,000'])
    expect(txt('[data-testid=slip-capped]')).toMatch(/^Capped at 50%/)
  })
  it('Save draft stores the reason on the slip and in the activity log; Recalculate keeps it; unticking and recalculating takes it away', async () => {
    const f = fx()
    await open('owner', f)
    await tick(true)
    await why('Owner approved, medical')
    await click('[data-act=d-save]')
    const s = f.peek('payslips', DAN)!
    expect(s).toMatchObject({ status: 'draft', loanDeduction: 12000, advanceDeduction: 20000, netPayable: 28000 })
    expect((s.deductionDetail as any).capOverride).toEqual({ reason: 'Owner approved, medical' })
    expect((s.deductionDetail as any).cap).toMatchObject({ applied: false, cutAmount: 0, limit: 30000 })
    const acts = [...stores(f).get('activity')!.values()].map((a) => JSON.stringify(a))
    expect(acts.some((a) => /deduction cap overridden by owner: Owner approved, medical/.test(a))).toBe(true)
    expect((q('[data-testid=cap-override]') as HTMLInputElement).checked).toBe(true)
    expect((q('[data-testid=cap-reason]') as HTMLTextAreaElement).value).toBe('Owner approved, medical')
    await click('[data-act=d-recalc]')
    expect(f.peek('payslips', DAN)).toMatchObject({ loanDeduction: 12000 })
    await tick(false)
    await click('[data-act=d-recalc]')
    const back = f.peek('payslips', DAN)!
    expect([back.loanDeduction, (back.deductionDetail as any).capOverride]).toEqual([10000, undefined])
  })
  it('Approve saves the override with the slip and locks it; the locked slip shows the note and no box is editable', async () => {
    const f = fx()
    await open('owner', f)
    await tick(true)
    await why('Approved by owner')
    await click('[data-act=approve]')
    const s = f.peek('payslips', DAN)!
    expect(s).toMatchObject({ status: 'approved', loanDeduction: 12000 })
    expect((s.deductionDetail as any).capOverride.reason).toBe('Approved by owner')
    expect(txt('[data-testid=slip-capped]')).toBe('Cap overridden by owner: Approved by owner')
    expect(q('[data-testid=cap-override]')).toBeNull()
  })
  it('a manager cannot save a draft at all', async () => {
    const f = fx()
    await open('manager', f)
    expect(btn('[data-act=d-save]').disabled).toBe(true)
  })
})

describe('Policy Engine: the cap switch and the percent', () => {
  it('both are policy cards (typed, bounded, defaults On and 50) and the percent follows the switch', () => {
    const on = POLICY_DEFS.find((d: any) => d.key === 'deductionCapOn') as any
    const pct = POLICY_DEFS.find((d: any) => d.key === 'deductionCapPct') as any
    expect([on.type, on.def, pct.type, pct.min, pct.max, pct.def, pct.disabledWhen]).toEqual(['toggle', true, 'number', 1, 100, 50, 'deductionCapOn'])
    expect(policyParse(on, 'false')).toEqual({ ok: true, value: false })
    expect(policyParse(on, 'true')).toEqual({ ok: true, value: true })
    for (const v of ['1', '50', '100', ' 75 ']) expect(policyParse(pct, v).ok).toBe(true)
    for (const v of ['', '0', '101', '-5', '50.5', 'abc']) expect(policyParse(pct, v).ok).toBe(false)
    expect(policyParse(pct, '40')).toEqual({ ok: true, value: 40 })
    expect(`${on.label}${on.desc}${pct.label}${pct.desc}`).not.toMatch(/\u2014|\u2013/)
  })
  it('an owner sees both cards in their own group, the percent is disabled while the switch reads Off and enabled again On', async () => {
    const f = fx()
    await boot({ role: 'owner', path: '/policy', adapter: f })
    await settle()
    const sel = q('[data-pcard=deductionCapOn] select') as HTMLSelectElement
    const inp = q('[data-pcard=deductionCapPct] input') as HTMLInputElement
    expect([sel.value, inp.value, inp.disabled]).toEqual(['true', '50', false])
    sel.value = 'false'; sel.dispatchEvent(new Event('change')); await settle()
    expect((q('[data-pcard=deductionCapPct] input') as HTMLInputElement).disabled).toBe(true)
    sel.value = 'true'; sel.dispatchEvent(new Event('change')); await settle()
    expect((q('[data-pcard=deductionCapPct] input') as HTMLInputElement).disabled).toBe(false)
  })
  it('a manager reads them but cannot change them', async () => {
    await boot({ role: 'manager', path: '/policy', adapter: fx() })
    await settle()
    expect(q('[data-pcard=deductionCapOn]')).toBeTruthy()
    expect(q('[data-pcard=deductionCapOn] select')).toBeNull()
    expect(q('[data-pcard=deductionCapPct] input')).toBeNull()
  })
  it('saving the percent validates, needs a reason, writes one key and logs it; a bad number is flagged under the box', async () => {
    const f = fx()
    await boot({ role: 'owner', path: '/policy', adapter: f })
    await settle()
    const set = async (v: string) => { const i = q('[data-pcard=deductionCapPct] input') as HTMLInputElement; i.value = v; i.dispatchEvent(new Event('input')); await settle() }
    await set('150')
    expect(txt('[data-err=deductionCapPct]')).toMatch(/whole number from 1 to 100/)
    expect(btn('[data-save=deductionCapPct]').disabled).toBe(true)
    await set('40')
    expect(q('[data-err=deductionCapPct]')).toBeNull()
    await click('[data-save=deductionCapPct]')
    await click('[data-testid=policy-go]')
    expect(txt('[data-testid=dlg-error]')).toMatch(/Reason needed/)
    const r = q('[data-testid=policy-reason]') as HTMLInputElement
    r.value = 'Owners decided on 40'; r.dispatchEvent(new Event('input')); await settle()
    await click('[data-testid=policy-go]')
    expect(f.peek('hrm_policies', 'main')!.deductionCapPct).toBe(40)
    const log = [...stores(f).get('policy_change_log')!.values()].find((l) => l.policyKey === 'deductionCapPct')!
    expect([log.oldValue, log.newValue, log.reason]).toEqual([50, 40, 'Owners decided on 40'])
  })
  it('the switch Off is saved and a reload (new portal over the same data) still reads Off; slips are then uncapped and carry no cap line or override box', async () => {
    const f = fx()
    await boot({ role: 'owner', path: '/policy', adapter: f })
    await settle()
    const sel = q('[data-pcard=deductionCapOn] select') as HTMLSelectElement
    sel.value = 'false'; sel.dispatchEvent(new Event('change')); await settle()
    await click('[data-save=deductionCapOn]')
    const r = q('[data-testid=policy-reason]') as HTMLInputElement
    r.value = 'Trial without the cap'; r.dispatchEvent(new Event('input')); await settle()
    await click('[data-testid=policy-go]')
    expect(f.peek('hrm_policies', 'main')!.deductionCapOn).toBe(false)
    await boot({ role: 'owner', path: '/policy', adapter: f })
    await settle()
    expect((q('[data-pcard=deductionCapOn] select') as HTMLSelectElement).value).toBe('false')
    expect((q('[data-pcard=deductionCapPct] input') as HTMLInputElement).disabled).toBe(true)
    await open('owner', f)
    expect([ded('Advance'), ded('Loan'), net()]).toEqual(['-PKR 20,000', '-PKR 12,000', 'PKR 28,000'])
    expect(q('[data-testid=cap-flag]')).toBeNull()
    expect(q('[data-testid=slip-capped]')).toBeNull()
  })
  it('the percent changes the slip: at 40 the limit is 24,000', async () => {
    const f = fx({ deductionCapPct: 40 })
    await open('owner', f)
    expect([ded('Advance'), ded('Loan'), net()]).toEqual(['-PKR 20,000', '-PKR 4,000', 'PKR 36,000'])
  })
})
