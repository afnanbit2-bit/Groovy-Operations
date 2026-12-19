// The payroll draft bar (mock screen 2): Save draft, Recalculate, Approve, the stale warning that names what changed, the locked state, who may do what, and the write switch. Screens over the dev
// fixtures and a fake attendance feed; a call log on the fake adapter proves what each action wrote. The logic itself is proven in payroll.draft.test.ts.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import type { FakeAdapter } from '@/data/fakeAdapter'
import { FakeAttendanceSource } from '@/data/attendanceSource'
import { __setAttendanceSourceForTest } from '@/data/provider'
import { stampOf } from '@/logic/payrollDraft'
import { usePayrollStore } from '@/stores/payroll'
import { boot, flushPromises } from './helpers'

const q = (s: string) => document.querySelector<HTMLElement>(s)
const txt = (s: string) => q(s)?.textContent || ''
const btn = (s: string) => q(s) as HTMLButtonElement
const W = (f: FakeAdapter) => f.calls.filter((c) => (c.op === 'set' || c.op === 'add' || c.op === 'update' || c.op === 'transact') && c.collection !== 'activity_log')
const payW = (f: FakeAdapter) => f.calls.filter((c) => (c.op === 'set' || c.op === 'update' || c.op === 'add' || c.op === 'transact') && (c.collection === 'payslips' || c.collection === undefined))
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
const click = async (sel: string) => { q(sel)!.click(); await settle() }
const DAN = 'monthly_2026-11-01_EMP-0046'
const NOV2 = '2026-11-02'
const punch = (time: string, type: string) => ({ userId: '9046', time, type, timestamp: NOV2 + 'T' + time })
const dayOf = (...p: Array<[string, string]>) => ({ '9046': Object.fromEntries(p.map(([t, ty], i) => ['p' + i, punch(t, ty)])) })
let src: FakeAttendanceSource
let errors: string[] = []
/** Danish Raza with a K40 id, the Nov 2026 draft removed (so the first Save draft is the owner's) unless `keep`. */
function fx(keep = false) {
  const f = devFixtureAdapter({ p6: true })
  Object.assign(f.peek('employees', 'EMP-0046')!, { k40UserId: '9046', joinDate: '2025-01-01' })
  // November counts for attendance, so the punches of the period are part of what the draft was made from
  Object.assign(f.peek('hrm_policies', 'main')!, { attendanceCountsFrom: '2026-11-01', shiftTemplatesFrom: '2026-11-01', earlyLeaveDeductFrom: '2026-11-01' })
  if (!keep) (f as unknown as { store: Map<string, Map<string, unknown>> }).store.get('payslips')!.delete(DAN)
  return f
}
async function openDan(role: 'owner' | 'manager' | 'qa', f: FakeAdapter) {
  await boot({ role, path: '/payroll', adapter: f })
  await settle()
  q('[data-due=EMP-0046] [data-act=open]')!.click()
  await settle()
}
beforeEach(() => {
  errors = []
  src = new FakeAttendanceSource({ [NOV2]: dayOf(['09:00', 'in'], ['17:00', 'out']) })
  __setAttendanceSourceForTest(src)
  vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a.map(String).join(' ')))
  vi.spyOn(console, 'warn').mockImplementation((...a) => void errors.push('warn: ' + a.map(String).join(' ')))
})
afterEach(() => { __setAttendanceSourceForTest(null); vi.restoreAllMocks() })

describe('draft bar: no draft yet (an unsaved preview)', () => {
  it('opens the computed slip as "Not saved yet" with nothing written; Save draft writes the stamped draft', async () => {
    const f = fx()
    f.calls.length = 0
    await openDan('owner', f)
    expect(W(f)).toEqual([])
    expect(f.peek('payslips', DAN)).toBeUndefined()
    expect(q('[data-testid=draft-bar]')!.dataset.state).toBe('none')
    expect(q('[data-testid=no-slip]')).toBeNull()
    expect(txt('[data-testid=slip-state]')).toBe('Not saved yet')
    expect(txt('[data-testid=draft-chip]')).toBe('Not saved yet')
    expect(txt('[data-testid=draft-note]')).toMatch(/Approve saves it as a draft and approves it in one step/)
    expect(btn('[data-act=approve]').disabled).toBe(false)
    expect(btn('[data-act=d-recalc]').disabled).toBe(false)
    expect(btn('[data-act=d-save]').disabled).toBe(false)
    f.calls.length = 0
    await click('[data-act=d-save]')
    const s = f.peek('payslips', DAN)!
    expect(s).toMatchObject({ status: 'draft', employeeId: 'EMP-0046', createdVia: 'individual', rev: 1 })
    expect(stampOf(s)!.recalculatedAt).toBeNull()
    expect(f.calls.filter((c) => c.op === 'transact').length).toBe(1)
    expect(q('[data-testid=slip-detail]')).toBeTruthy()
    expect(txt('[data-testid=draft-chip]')).toMatch(/^Draft saved \d{1,2}:\d{2} (AM|PM)$/)
    expect(btn('[data-act=approve]').disabled).toBe(false)
    expect(errors).toEqual([])
  })
  it('Recalculate on the preview re-reads and still writes nothing', async () => {
    const f = fx()
    await openDan('owner', f)
    f.calls.length = 0
    await click('[data-act=d-recalc]')
    expect(W(f)).toEqual([])
    expect(txt('[data-testid=slip-state]')).toBe('Not saved yet')
  })
  it('Approve with no draft saves the draft and approves it in one action', async () => {
    const f = fx()
    await openDan('owner', f)
    await click('[data-act=approve]')
    expect(f.peek('payslips', DAN)).toMatchObject({ status: 'approved', employeeId: 'EMP-0046' })
    expect(txt('[data-testid=draft-chip]')).toBe('Approved and locked')
    expect(errors).toEqual([])
  })
  it('Mustafa sees the computed slip, can not save or approve it, and nothing is written', async () => {
    const f = fx()
    f.calls.length = 0
    await openDan('manager', f)
    expect(q('[data-testid=slip-detail]')).toBeTruthy()
    expect(txt('[data-testid=slip-state]')).toBe('Not saved yet')
    expect(btn('[data-act=d-save]').disabled).toBe(true)
    expect(btn('[data-act=approve]').disabled).toBe(true)
    expect(W(f)).toEqual([])
  })
  it('a piece-rate person shows the plain reason in the dialog, nothing written', async () => {
    const f = fx()
    await boot({ role: 'owner', path: '/payroll', adapter: f })
    await settle()
    const s = usePayrollStore()
    const piece = s.due.find((r) => !r.slip && r.payType === 'piece')
    if (!piece) throw new Error('fixture has no piece-rate person due')
    f.calls.length = 0
    ;(q(`[data-due=${piece.empId}] [data-act=open]`) as HTMLElement).click()
    await settle()
    expect(txt('[data-testid=slip-unavailable]')).toMatch(/GRVY Ops/)
    expect(W(f)).toEqual([])
  })
})

describe('draft bar: a saved draft', () => {
  async function saved() {
    const f = fx()
    await openDan('owner', f)
    await click('[data-act=d-save]')
    return f
  }
  it('is current: Approve is on, then approving locks it ("Approved and locked", every button off)', async () => {
    const f = await saved()
    expect(q('[data-testid=draft-stale]')).toBeNull()
    await click('[data-act=approve]')
    expect(f.peek('payslips', DAN)).toMatchObject({ status: 'approved', rev: 2 })
    expect(q('[data-testid=draft-bar]')!.dataset.state).toBe('approved')
    expect(txt('[data-testid=draft-chip]')).toBe('Approved and locked')
    expect(txt('[data-testid=draft-locked]')).toMatch(/^Locked on .*\d{1,2}:\d{2} (am|pm) by /)
    for (const a of ['d-save', 'd-recalc', 'approve']) expect(btn(`[data-act=${a}]`).disabled).toBe(true)
    expect(errors).toEqual([])
  })
  it('attendance changed after the draft: the chip and banner name it, Approve is off, and Approve through the store is refused with nothing written', async () => {
    const f = await saved()
    // a late arrival uploaded after the draft was calculated
    src = new FakeAttendanceSource({ [NOV2]: dayOf(['10:40', 'in'], ['17:00', 'out']) })
    __setAttendanceSourceForTest(src)
    await click('.dlg [data-close], [data-close]')
    q('[data-due=EMP-0046] [data-act=open]')!.click()
    await settle()
    expect(txt('[data-testid=draft-stale-chip]')).toMatch(/^Calculated \d{1,2}:\d{2} (AM|PM), attendance changed since$/)
    expect(txt('[data-testid=draft-stale]')).toMatch(/Attendance \(punches, corrections or leave\) changed after the draft was calculated\. Press Recalculate before you approve\./)
    expect(btn('[data-act=approve]').disabled).toBe(true)
    f.calls.length = 0
    const r = await usePayrollStore().approve(DAN)
    expect(r).toMatchObject({ ok: false, code: 'stale-draft' })
    expect(f.peek('payslips', DAN)!.status).toBe('draft')
    expect(payW(f)).toEqual([])
  })
  it('Recalculate clears the warning, records "Recalculated" and turns Approve back on', async () => {
    await saved()
    src = new FakeAttendanceSource({ [NOV2]: dayOf(['10:40', 'in'], ['17:00', 'out']) })
    __setAttendanceSourceForTest(src)
    await click('[data-close]')
    q('[data-due=EMP-0046] [data-act=open]')!.click()
    await settle()
    expect(btn('[data-act=approve]').disabled).toBe(true)
    await click('[data-act=d-recalc]')
    expect(q('[data-testid=draft-stale]')).toBeNull()
    expect(txt('[data-testid=draft-fresh-chip]')).toMatch(/^Recalculated \d{1,2}:\d{2} (AM|PM)$/)
    expect(btn('[data-act=approve]').disabled).toBe(false)
    await click('[data-act=approve]')
    expect(q('[data-testid=draft-bar]')!.dataset.state).toBe('approved')
  })
  it('a change to the employee record is named too (balances)', async () => {
    const f = await saved()
    Object.assign(f.peek('employees', 'EMP-0046')!, { advanceBalance: 1500 })
    await click('[data-close]')
    await usePayrollStore().load(true)
    await settle()
    q('[data-due=EMP-0046] [data-act=open]')!.click()
    await settle()
    expect(txt('[data-testid=draft-stale-chip]')).toMatch(/balances changed since$/)
    expect(btn('[data-act=approve]').disabled).toBe(true)
  })
  it('a draft made in GRVY Ops (no stamp) says the portal cannot tell, and Approve stays available', async () => {
    const f = fx(true)
    await openDan('owner', f)
    expect(txt('[data-testid=draft-chip]')).toBe('Draft made in GRVY Ops')
    expect(txt('[data-testid=draft-unstamped]')).toMatch(/cannot tell whether anything changed/)
    expect(btn('[data-act=approve]').disabled).toBe(false)
  })
  it('an unreadable attendance feed is said in words and keeps Approve off', async () => {
    await saved()
    src.failDays.add(NOV2)
    await click('[data-close]')
    q('[data-due=EMP-0046] [data-act=open]')!.click()
    await settle()
    // a day that cannot be read is recorded as unread: the inputs differ from the stamp, never "nobody punched"
    expect(btn('[data-act=approve]').disabled).toBe(true)
    expect(q('[data-testid=draft-stale]') || q('[data-testid=draft-check-error]')).toBeTruthy()
  })
})

describe('draft bar: who may do what', () => {
  it('a manager (Mustafa) sees the bar read-only for save and recalculate, can approve a current draft, and a click on the disabled buttons writes nothing', async () => {
    const f = fx()
    const s0 = f
    // an owner's draft first
    await openDan('owner', s0)
    await click('[data-act=d-save]')
    await click('[data-close]')
    await boot({ role: 'manager', path: '/payroll', adapter: f })
    await settle()
    q('[data-due=EMP-0046] [data-act=open]')!.click()
    await settle()
    expect(btn('[data-act=d-save]').disabled).toBe(true)
    expect(btn('[data-act=d-recalc]').disabled).toBe(true)
    expect(txt('[data-testid=draft-owners-only]')).toMatch(/Owners only/)
    expect(btn('[data-act=approve]').disabled).toBe(false)
    f.calls.length = 0
    q('[data-act=d-save]')!.click()
    q('[data-act=d-recalc]')!.click()
    await settle()
    expect(payW(f)).toEqual([])
    await click('[data-act=approve]')
    expect(f.peek('payslips', DAN)).toMatchObject({ status: 'approved', approvedBy: 'mustafa' })
  })
  it('the manager cannot save a draft even if the store is called directly (refused as owners only)', async () => {
    const f = fx()
    await boot({ role: 'manager', path: '/payroll', adapter: f })
    await settle()
    f.calls.length = 0
    const r = await usePayrollStore().saveDraft('EMP-0046', '2026-11-01')
    expect(r).toMatchObject({ ok: false, code: 'forbidden' })
    expect(W(f)).toEqual([])
  })
  it('the read-only QA account sees the bar, cannot save or recalculate, and nothing is written', async () => {
    const f = fx(true)
    await openDan('qa', f)
    expect(q('[data-testid=draft-bar]')).toBeTruthy()
    for (const a of ['d-save', 'd-recalc', 'approve']) expect(btn(`[data-act=${a}]`).disabled).toBe(true)
    expect(q('[data-testid=switch-off]')).toBeNull()
    f.calls.length = 0
    q('[data-act=d-save]')!.click()
    await settle()
    expect(W(f)).toEqual([])
    const r = await usePayrollStore().saveDraft('EMP-0046', '2026-11-01')
    expect(r.ok).toBe(false)
    expect(W(f)).toEqual([])
  })
})

describe('draft bar: write switch off', () => {
  it('disables Save draft, Recalculate and Approve, shows the sentence, writes nothing', async () => {
    const f = fx(true)
    const flags = await import('@/config/flags')
    const spy = vi.spyOn(flags, 'featureOn').mockImplementation((k) => k !== 'payrollWrite')
    await openDan('owner', f)
    for (const a of ['d-save', 'd-recalc', 'approve']) expect(btn(`[data-act=${a}]`).disabled).toBe(true)
    expect(txt('[data-testid=switch-off]')).toMatch(/VITE_PAYROLL_WRITE/)
    expect(W(f)).toEqual([])
    spy.mockRestore()
  })
})

describe('draft bar: copy', () => {
  it('has no em dash and no 24-hour times', async () => {
    const f = fx()
    await openDan('owner', f)
    await click('[data-act=d-save]')
    const t = txt('[data-testid=draft-bar]')
    expect(t).not.toMatch(/[\u2014\u2013]/)
    expect(t).not.toMatch(/\b(1[3-9]|2[0-3]):\d{2}\b/)
  })
})

describe('attendance warning on the slip', () => {
  it('names the reason when Present, Late, Late to absent and Absent are all 0 (attendance not counted for the period)', async () => {
    const f = fx()
    Object.assign(f.peek('hrm_policies', 'main')!, { attendanceCountsFrom: '' })
    await openDan('owner', f)
    expect(txt('[data-testid=att-warning]')).toMatch(/No attendance found for this period.*not counted/)
  })
  it('no warning when attendance was counted and there are days', async () => {
    const f = fx()
    await openDan('owner', f)
    expect(q('[data-testid=att-warning]')).toBeNull()
  })
})
