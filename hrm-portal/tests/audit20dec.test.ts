// Audit of 20 Dec 2026: each fix below has a test that fails on the code before it. Fake people only; no real pay data.
// Stale screens (the page holds an old copy, the database moved on), a plan list shared by two forms, the exit guard wired into payroll, Karachi days, CSV cells.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { FakeAdapter } from '@/data/fakeAdapter'
import { ScopedStore } from '@/data/scope'
import { useAdvancesStore } from '@/stores/advances'
import { useLoansStore } from '@/stores/loans'
import { useRequestsStore } from '@/stores/requests'
import { usePayrollStore } from '@/stores/payroll'
import { approveSlip, saveDraft, type PayEnv, type Row } from '@/stores/payrollWriter'
import * as A from '@/logic/advances'
import * as RQ from '@/logic/requests'
import { csvCell } from '@/logic/csv'
import { registerCsv } from '@/logic/payroll'
import { boot, flushPromises } from './helpers'

const q = (s: string) => document.querySelector<HTMLElement>(s)
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
const p6 = () => devFixtureAdapter({ p6: true })
type Settled = { ok: boolean; message: string; settled?: Promise<{ ok: boolean; message: string }> }
const done = async (r: unknown) => ((r as Settled).settled ? await (r as Settled).settled! : (r as Settled))
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('advances: reject, mark paid and clear judge the LIVE document', () => {
  it('reject refuses a request someone else already approved, and writes nothing', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useAdvancesStore()
    await s.load()
    await f.update('advance_requests', 'ad2', { status: 'approved', approvedBy: 'Mustafa' }) // the screen still shows it pending
    const r = await done(await s.reject('ad2', 'Too soon'))
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/already decided/i)
    expect(f.peek('advance_requests', 'ad2')).toMatchObject({ status: 'approved', approvedBy: 'Mustafa' })
    expect(f.peek('advance_requests', 'ad2')!.rejectionReason).toBeFalsy()
    expect(s.rows.find((x) => x._id === 'ad2')!.status).toBe('pending') // the screen went back to what it held
  })
  it('mark paid refuses a request that is no longer approved (rejected meanwhile), and writes nothing', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useAdvancesStore()
    await s.load()
    await f.update('advance_requests', 'ad3', { status: 'rejected', rejectionReason: 'No' })
    const r = await done(await s.markPaid('ad3'))
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/already decided/i)
    expect(f.peek('advance_requests', 'ad3')).toMatchObject({ status: 'rejected' })
    expect(f.peek('advance_requests', 'ad3')!.paidOn).toBeFalsy()
  })
  it('clear builds each patch and the logged amount from the LIVE balance, and skips someone already at 0', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useAdvancesStore()
    await s.load()
    const shown = { n: s.activeRows.length, total: s.activeTotal }
    expect(shown.n).toBeGreaterThanOrEqual(2)
    const [a, b] = s.activeRows
    await f.update('employees', a._id, { advanceBalance: 7000 }) // the balance moved after the window opened
    await f.update('employees', b._id, { advanceBalance: 0 }) // and this one was cleared elsewhere
    const r = await s.clearActive('Year end', 'CLEAR', shown)
    expect(r.ok).toBe(true)
    const clears = f.peek('employees', a._id)!.advanceClears as Array<{ amount: number }>
    expect(clears[clears.length - 1].amount).toBe(7000)
    expect(f.peek('employees', a._id)!.advanceBalance).toBe(0)
    expect(f.peek('employees', b._id)!.advanceClears ?? []).toEqual([]) // nothing to clear, so no record of a clear
    expect(r.message).toContain('7,000')
  })
})

describe('loans: reject, pause, resume and remove judge the LIVE loan', () => {
  it('reject refuses a loan that is no longer pending', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useLoansStore()
    await s.load()
    await f.update('loans', 'ln2', { status: 'active' })
    const r = await done(await s.reject('ln2', 'Not this month'))
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/not pending/)
    expect(f.peek('loans', 'ln2')!.status).toBe('active')
    expect(f.peek('loans', 'ln2')!.rejectReason).toBeFalsy()
  })
  it('pause refuses a loan that is already completed live, and leaves the person untouched', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useLoansStore()
    await s.load()
    const before = f.peek('employees', 'EMP-0043')!.loanMonthlyDeduction
    await f.update('loans', 'ln1', { status: 'completed' })
    const r = await s.pauseResume('ln1', true)
    expect(r.ok).toBe(false)
    expect(f.peek('loans', 'ln1')!.status).toBe('completed')
    expect(f.peek('employees', 'EMP-0043')!.loanMonthlyDeduction).toBe(before)
  })
  it('a loan the screen shows as active but is paused live cannot be paused again; resume of a loan live-active is refused', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useLoansStore()
    await s.load()
    await f.update('loans', 'ln1', { status: 'paused' })
    expect((await s.pauseResume('ln1', true)).ok).toBe(false)
    await f.update('loans', 'ln1', { status: 'active' })
    // the screen row is still 'active': a resume is not a valid move for it either
    expect((await s.pauseResume('ln1', false)).ok).toBe(false)
  })
  it('remove refuses a loan already removed live (the first removal is never overwritten)', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useLoansStore()
    await s.load()
    await f.update('loans', 'ln1', { status: 'removed', removeReason: 'First reason', removedAt: 5 })
    const r = await s.remove('ln1', 'Second reason')
    expect(r.ok).toBe(false)
    expect(f.peek('loans', 'ln1')).toMatchObject({ removeReason: 'First reason', removedAt: 5 })
  })
  it('remove records the LIVE status it removed from, and leaves the person alone when the loan was paused live', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useLoansStore()
    await s.load()
    const before = f.peek('employees', 'EMP-0043')!.loanMonthlyDeduction
    await f.update('loans', 'ln1', { status: 'paused' }) // the screen still says active
    const r = await s.remove('ln1', 'Entered twice')
    expect(r.ok).toBe(true)
    expect(f.peek('loans', 'ln1')).toMatchObject({ status: 'removed', removedFromStatus: 'paused' })
    expect(f.peek('loans', 'ln1')!.removedEmployeeEffect).toBeUndefined()
    expect(f.peek('employees', 'EMP-0043')!.loanMonthlyDeduction).toBe(before)
  })
  it('approve takes the busy lock before its first await, and the dialog treats "not pending" as final (no override box)', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/loans', adapter: f })
    await settle()
    const s = useLoansStore()
    const p = s.approve({ loanId: 'ln2', override: '' })
    expect(s.busy).toBe(true)
    await p
    expect(s.busy).toBe(false)
    // a pending loan that was decided elsewhere: Approve shows the refusal and no way to override it
    const f2 = p6()
    await boot({ role: 'owner', path: '/loans', adapter: f2 })
    await settle()
    await f2.update('loans', 'ln2', { status: 'rejected' })
    q('[data-tab=pending]')!.click()
    await settle()
    q('[data-loan=ln2] [data-act=approve]')!.click()
    await settle()
    expect(q('[data-testid=approve-override]')).toBeNull()
    expect(document.body.textContent).toMatch(/not pending/)
  })
})

describe('repayment plans: one list, a stranger is refused', () => {
  it('the worker form and the staff form share the main app list [1,2,3,4,6]', () => {
    expect([...RQ.ADVANCE_PLANS]).toEqual([1, 2, 3, 4, 6])
    const who = { u: 'afnan', name: 'Afnan' }
    const emp = { _id: 'e1', name: 'Sara' }
    for (const plan of [1, 2, 3, 4, 6]) expect(A.buildRequest(emp, { employeeId: 'e1', amount: 1000, reason: 'x', plan }, who, 1, 'id').ok).toBe(true)
    for (const plan of [5, 7, 'abc', -1, 2.5]) expect(A.buildRequest(emp, { employeeId: 'e1', amount: 1000, reason: 'x', plan }, who, 1, 'id')).toMatchObject({ ok: false })
  })
  it('a plan that is not in the list is never stored (no NaN on the document)', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    await (await import('@/stores/employees')).useEmployeesStore().load()
    const s = useAdvancesStore()
    await s.load()
    const n = s.rows.length
    expect((await s.create({ employeeId: 'EMP-0043', amount: 5000, reason: 'Medical', plan: 'abc' })).ok).toBe(false)
    expect(s.rows.length).toBe(n)
    expect((await s.create({ employeeId: 'EMP-0043', amount: 5000, reason: 'Medical', plan: 4 })).ok).toBe(true)
    expect(s.rows[0].monthDeductionPlan).toBe(4)
  })
})

describe("a worker's own advance request tells the owners and Mustafa", () => {
  it('sendAdvance writes one notice for the owners and one for mustafa', async () => {
    const f = p6()
    await boot({ role: 'worker', path: '/home', adapter: f })
    const rq = useRequestsStore()
    const r = await rq.sendAdvance({ wish: 2000, reason: 'Fees for school' }, true)
    expect(r.ok).toBe(true)
    await settle()
    const notes = f.calls.filter((c) => c.op === 'add' && c.collection === 'hrm_notifications').map((c) => c.data as Record<string, unknown>)
    expect(notes).toHaveLength(2)
    expect(notes.map((n) => [n.forRole, n.forUser]).sort()).toEqual([['', 'mustafa'], ['owner', '']])
    for (const n of notes) expect(n).toMatchObject({ type: 'advance_request', actionRequired: true, readBy: [] })
  })
})

describe('payroll writer: the person is judged as they are NOW', () => {
  const MON = { periodStart: '2026-11-01', periodEnd: '2026-11-30', month: '2026-11', cycle: 'monthly', periodLabel: 'November 2026', payDay: '2026-12-05' }
  const emp = (o: Row = {}): Row => ({ name: 'Rabia Aslam', username: 'rabia', status: 'active', payCycle: 'monthly', payType: 'fixed', basicSalary: 60000, joinDate: '2025-01-01', paygrade: 'P2', advanceBalance: 0, loanBalance: 0, ...o })
  const draft = (): Row => ({ employeeId: 'e1', employeeName: 'Rabia Aslam', ...MON, status: 'draft', createdVia: 'individual', rev: 1, payType: 'fixed', basicSalary: 60000, grossSalary: 60000, advanceDeduction: 0, loanDeduction: 0, purchasingDeduction: 0, otherDeductions: 0, totalDeductions: 0, netPayable: 60000, attendance: { tracked: false, failedDays: [] } })
  const mk = (fake: FakeAdapter, stale: Row[]): PayEnv => ({
    store: new ScopedStore(fake, { uid: 'u', role: 'owner', username: 'afnan', empId: null } as never), u: 'afnan', name: 'Afnan', canManage: true, canProcess: true, writeOn: true,
    lists: () => ({ slips: [{ ...draft(), _id: 's1' }], emps: stale, policies: null }), today: () => '2026-12-17',
  })
  it('approve re-checks payable on the live employee: taken off payroll since the page loaded', async () => {
    const fake = new FakeAdapter({ employees: { e1: emp({ onPayroll: false }) }, payslips: { s1: draft() }, loans: {}, advance_requests: {} })
    const r = await approveSlip(mk(fake, [{ ...emp(), _id: 'e1' }]), 's1')
    expect(r).toMatchObject({ ok: false, code: 'not-payable' })
    expect(fake.peek('payslips', 's1')!.status).toBe('draft')
  })
  it('approve waits while a holiday of the period is still expected, names it, and works once it is confirmed or outside the period', async () => {
    const go = async (holidays: Row[]) => {
      const fake = new FakeAdapter({ employees: { e1: emp() }, payslips: { s1: draft() }, loans: {}, advance_requests: {}, hrm_policies: { main: { holidays } } })
      const r = (await approveSlip(mk(fake, [{ ...emp(), _id: 'e1' }]), 's1')) as Row
      return { r, status: fake.peek('payslips', 's1')!.status }
    }
    const held = await go([{ date: '2026-11-30', name: 'Moon Day', status: 'expected' }])
    expect(held.r).toMatchObject({ ok: false, code: 'holiday-expected' })
    expect(JSON.stringify(held.r)).toMatch(/Moon Day.*30 Nov 2026/)
    expect(held.status).toBe('draft')
    for (const h of [{ date: '2026-11-30', name: 'Moon Day', status: 'confirmed' }, { date: '2026-11-30', name: 'Moon Day' }, { date: '2026-12-01', name: 'Moon Day', status: 'expected' }]) expect((await go([h])).r.code).not.toBe('holiday-expected')
  })
  it('approve re-checks payable on the live employee: made inactive since the page loaded', async () => {
    const fake = new FakeAdapter({ employees: { e1: emp({ status: 'inactive' }) }, payslips: { s1: draft() }, loans: {}, advance_requests: {} })
    expect(await approveSlip(mk(fake, [{ ...emp(), _id: 'e1' }]), 's1')).toMatchObject({ ok: false, code: 'not-payable' })
    expect(fake.peek('payslips', 's1')!.status).toBe('draft')
  })
  it('save re-checks payable inside the transaction (the pre-read list still says payable)', async () => {
    const fake = new FakeAdapter({ employees: { e1: emp({ basicSalary: 0 }) }, payslips: {}, loans: {}, advance_requests: {}, employee_purchases: {}, hrm_policies: { main: { workingDaysPerMonth: 26 } } })
    const env = mk(fake, [{ ...emp(), _id: 'e1' }])
    env.readSpan = async () => ({ ok: true, days: {} }) as never
    const r = await saveDraft(env, 'e1', '2026-11-01')
    expect(r.ok).toBe(false)
    expect((r as { code: string }).code).toBe('not-payable')
    expect(fake.calls.filter((c) => c.op === 'set' && c.collection === 'payslips')).toEqual([])
  })
})

describe('payroll store', () => {
  it('the exit guard is wired: a person whose last working day is before the period is not given a draft', async () => {
    const f = p6()
    Object.assign(f.peek('employees', 'EMP-0046')!, { k40UserId: '9046', joinDate: '2025-01-01' })
    Object.assign(f.peek('hrm_policies', 'main')!, { attendanceCountsFrom: '2026-11-01', exitActive: true })
    await f.set('employee_exits', 'EMP-0046', { employeeId: 'EMP-0046', employeeName: 'Danish Raza', type: 'resignation', status: 'notice', lastWorkingDay: '2026-10-15' }, { merge: false })
    ;(f as unknown as { store: Map<string, Map<string, unknown>> }).store.get('payslips')!.delete('monthly_2026-11-01_EMP-0046')
    await boot({ role: 'owner', path: '/payroll', adapter: f })
    await settle()
    const r = await usePayrollStore().saveDraft('EMP-0046', '2026-11-01')
    expect(r).toMatchObject({ ok: false, code: 'exit-after-lwd' })
    expect(f.peek('payslips', 'monthly_2026-11-01_EMP-0046')).toBeUndefined()
  })
  it('a failed read of the old payroll runs shows a warning instead of silently hiding them', async () => {
    const f = p6()
    f.denyRead.add('payroll_runs')
    await boot({ role: 'owner', path: '/payroll', adapter: f })
    await settle()
    expect(usePayrollStore().legacyRunsFailed).toBe(true)
    const tab = [...document.querySelectorAll<HTMLElement>('button, [role=tab]')].find((b) => /^Runs$/i.test((b.textContent || '').trim()))
    tab?.click()
    await settle()
    expect(q('[data-testid=legacy-runs-failed]')).toBeTruthy()
  })
  it('a read that works shows no warning', async () => {
    await boot({ role: 'owner', path: '/payroll', adapter: p6() })
    await settle()
    expect(usePayrollStore().legacyRunsFailed).toBe(false)
  })
})

describe('the register CSV uses the shared cell writer', () => {
  it('numbers are never formula-escaped, text is, and a carriage return is quoted', () => {
    expect(csvCell(-5)).toBe('-5')
    expect(csvCell('-5')).toBe("'-5")
    expect(csvCell('a\rb')).toBe('"a\rb"')
    const row = { n: 1, id: 's', empId: 'e', name: '=1+1', department: 'x\ry', grade: 'P1', basic: 100, piece: false, days: 26, present: 20, absent: 0, gross: 100, advance: 0, loan: 0, purchases: 0, other: -50, ded: 0, net: 100, state: 'draft' } as never
    const csv = registerCsv([row])
    expect(csv).toContain(',-50,') // a negative figure stays a number
    expect(csv).not.toContain("'-50")
    expect(csv).toContain("'=1+1")
    expect(csv).toContain('"x\ry"')
  })
})

describe('Karachi days, read when they are used', () => {
  it('an advance approved just after midnight in Karachi counts in the Karachi month', () => {
    const ms = Date.UTC(2026, 11, 31, 20, 0, 0) // 1 Jan 2027, 01:00 in Karachi
    expect(A.advanceMonthBucket(ms)).toBe('2027-01')
  })
  it('loans cleared this year counts a loan completed after Karachi midnight of New Year in the new year', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 31, 20, 30, 0)))
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    await f.update('loans', 'ln1', { status: 'completed', completedAt: Date.UTC(2026, 11, 31, 20, 10, 0), totalAmount: 50000 })
    const s = useLoansStore()
    await s.load(true)
    expect(s.today.startsWith('2027')).toBe(true)
    expect(s.clearedYtd).toBe(50000)
  })
  it('mark paid dates the payment by the day it is done, not the day the page was opened', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 17, 10, 0, 0)))
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useAdvancesStore()
    await s.load()
    expect(s.today).toBe('2026-12-17')
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 18, 10, 0, 0)))
    const r = await done(await s.markPaid('ad3'))
    expect(r.ok).toBe(true)
    expect(f.peek('advance_requests', 'ad3')!.paidOn).toBe('2026-12-18')
  })
})
