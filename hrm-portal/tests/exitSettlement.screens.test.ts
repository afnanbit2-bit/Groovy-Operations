// The exit Settlement panel (components/ExitSettlement.vue) on the Exits screen, over the dev fixtures. No real Firestore.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { FakeAdapter } from '@/data/fakeAdapter'
import { useExitsStore } from '@/stores/exits'
import { buildExitStatementHtml } from '@/logic/exitStatementHtml'
import { hexitSettle } from '@/logic/exits'
import { ScopedStore } from '@/data/scope'
import { boot, flushPromises } from './helpers'

const q = (s: string) => document.querySelector<HTMLElement>(s)
const txt = (s: string) => q(s)?.textContent?.replace(/\s+/g, ' ').trim() || ''
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
async function typeIn(sel: string, v: string) {
  const el = q(sel) as HTMLInputElement
  el.value = v
  el.dispatchEvent(new Event('input'))
  await settle()
}
const p6 = () => devFixtureAdapter({ p6: true })
const input = { type: 'resignation', noticeGivenDate: '2026-11-10', lastWorkingDay: '2026-12-30', reason: 'Moving to another city' }
const policy = (f: FakeAdapter, patch: Record<string, unknown>) => f.set('hrm_policies', 'main', patch, { merge: true })
let errors: string[] = []
beforeEach(() => {
  errors = []
  vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a.map(String).join(' ')))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})
/** an exit for EMP-0043 in clearance, then the screen as `role` */
async function open(f: FakeAdapter, role: 'owner' | 'manager' | 'qa' = 'owner') {
  await boot({ role: 'owner', path: '/home', adapter: f })
  const s = useExitsStore()
  await s.load()
  await s.start('EMP-0043', input)
  for (const to of ['notice', 'clearance']) await s.move('EMP-0043', to, '')
  await boot({ role, path: '/exits', adapter: f })
  await settle()
}
const PANEL = '[data-testid=settle-panel]'

describe('exit settlement panel', () => {
  it('without leave encashment: pending salary with the days counted, gratuity row, no leave row, deductions in order, net', async () => {
    const f = p6()
    await policy(f, { gratuityRule: [{ minYears: 4, daysPerYear: 25 }] })
    await open(f)
    expect(q(PANEL)).toBeTruthy()
    expect(q('[data-testid=settle-leave]')).toBeNull()
    expect(txt('[data-testid=settle-days]')).toBe('26')
    expect(txt('[data-testid=settle-pending]')).toContain('Days counted')
    expect(txt('[data-testid=settle-gratuity]')).toContain('4 completed years, row for 4 years in the gratuity table: 25 days of pay per year')
    expect(txt('[data-testid=settle-adv]')).toContain('1. Advance owed')
    expect(txt('[data-testid=settle-loan]')).toContain('2. Loan balance')
    const want = hexitSettle({ basic: Number(f.peek('employees', 'EMP-0043')!.basicSalary), workingDays: 26, payFrom: '2026-12-01', lastWorkingDay: '2026-12-30', advanceBalance: 12000, loanBalance: 54000, joinDate: '2022-03-14', leave: { on: false }, gratuity: [{ minYears: 4, daysPerYear: 25 }] })
    expect(txt('[data-testid=settle-net]')).toContain(Math.round(want.figures.net).toLocaleString('en-PK'))
    expect(txt('[data-testid=settle-state]')).toBe('Settlement not started')
    expect(errors).toEqual([])
  })
  it('with leave encashment on: the leave row and the days-to-pay field appear', async () => {
    const f = p6()
    await policy(f, { leaveEncashOnExit: true })
    await open(f)
    expect(q('[data-testid=settle-leave]')).toBeTruthy()
    expect(q('[data-testid=settle-encash]')).toBeTruthy()
  })
  it('a payslip that overlaps the pay days shows the banner and turns Save and Approve off', async () => {
    const f = p6()
    await f.set('payslips', 'ovl1', { employeeId: 'EMP-0043', status: 'approved', periodStart: '2026-12-01', periodEnd: '2026-12-31', month: '2026-12' }, { merge: false })
    await open(f)
    await typeIn('[data-testid=settle-payfrom]', '2026-12-01')
    expect(q('[data-testid=settle-conflict]')).toBeTruthy()
    expect(txt('[data-testid=settle-conflict]')).toContain('A payslip overlaps the last pay period')
    expect((q('[data-testid=settle-save]') as HTMLButtonElement).disabled).toBe(true)
    expect((q('[data-testid=settle-approve]') as HTMLButtonElement).disabled).toBe(true)
  })
  it('an other deduction needs a reason: Save and Approve stay off until it is typed', async () => {
    const f = p6()
    await open(f)
    await typeIn('[data-testid=settle-other]', '500')
    expect(txt('[data-testid=settle-req]')).toBe('(required)')
    expect((q('[data-testid=settle-save]') as HTMLButtonElement).disabled).toBe(true)
    expect(txt('[data-testid=settle-msg]')).toContain('add a reason')
    await typeIn('[data-testid=settle-reason]', 'Lost the warehouse key')
    expect(q('[data-testid=settle-req]')).toBeNull()
    expect((q('[data-testid=settle-save]') as HTMLButtonElement).disabled).toBe(false)
  })
  it('Approve is off until a valid draft is saved; the preparer cannot approve a net above 0; a second approver can', async () => {
    const f = p6()
    await open(f)
    const approve = () => q('[data-testid=settle-approve]') as HTMLButtonElement
    expect(approve().disabled).toBe(true)
    ;(q('[data-testid=settle-save]') as HTMLButtonElement).click()
    await settle()
    expect(f.peek('employee_exits', 'EMP-0043')!.settlement).toMatchObject({ state: 'prepared', preparedBy: 'afnan' })
    expect(txt('[data-testid=settle-state]')).toBe('Settlement draft saved')
    const net = Number((f.peek('employee_exits', 'EMP-0043')!.settlement as any).net)
    if (net > 0) {
      expect(approve().disabled).toBe(true)
      expect(txt('[data-testid=settle-msg]')).toContain('second person')
    }
    await boot({ role: 'manager', path: '/exits', adapter: f })
    await settle()
    expect(approve().disabled).toBe(false)
    approve().click()
    await settle()
    expect(f.peek('employee_exits', 'EMP-0043')!.settlement).toMatchObject({ state: 'approved', approvedBy: 'mustafa' })
    expect(txt('[data-testid=settle-state]')).toBe('Settlement approved')
    expect((q('[data-testid=settle-save]') as HTMLButtonElement).disabled).toBe(true)
    expect(errors).toEqual([])
  })
  it('QA sees the figures but cannot save or approve; nothing is written', async () => {
    const f = p6()
    await open(f, 'qa')
    const w = f.calls.filter((c) => c.op === 'set' || c.op === 'update').length
    expect(q(PANEL)).toBeTruthy()
    expect((q('[data-testid=settle-save]') as HTMLButtonElement).disabled).toBe(true)
    expect((q('[data-testid=settle-approve]') as HTMLButtonElement).disabled).toBe(true)
    expect(f.calls.filter((c) => c.op === 'set' || c.op === 'update').length).toBe(w)
  })
  it('a worker never reaches the panel', async () => {
    const f = p6()
    await boot({ role: 'worker', path: '/exits', adapter: f })
    await settle()
    expect(q(PANEL)).toBeNull()
    expect(q('[data-testid=exits]')).toBeNull()
  })
  it('a legacy approved settlement (old shape) keeps its one-line view and no panel', async () => {
    const f = p6()
    await open(f)
    await f.set('employee_exits', 'EMP-0043', { status: 'settled', settlement: { state: 'approved', figures: { net: 4200 } } }, { merge: true })
    await boot({ role: 'owner', path: '/exits', adapter: f })
    await settle()
    expect(q(PANEL)).toBeNull()
    expect(txt('[data-testid=settlement]')).toContain('approved in GRVY Ops')
  })
})

describe('exit statement page', () => {
  const figures = hexitSettle({ basic: 60000, workingDays: 30, payFrom: '2026-12-01', lastWorkingDay: '2026-12-14', advanceBalance: 2000, loanBalance: 0, otherDeduction: 100, otherNote: 'Lost key', joinDate: '2022-09-03', leave: { on: false }, gratuity: [] }).figures
  const base = { employeeName: 'Demo Employee 07', typeLabel: 'Resignation', lastWorkingDay: '2026-12-14', figures, state: 'prepared' }
  it('is marked DRAFT until approved, then not', () => {
    expect(buildExitStatementHtml(base)).toContain('data-draft="1"')
    const final = buildExitStatementHtml({ ...base, state: 'approved', approvedByName: 'Mustafa' })
    expect(final).not.toContain('data-draft')
    expect(final).toContain('Approved')
  })
  it('escapes every value', () => {
    const evil = '<img src=x onerror=alert(1)>"&\''
    const f2 = { ...figures, other: { amount: 100, note: evil }, payFrom: evil }
    const h = buildExitStatementHtml({ ...base, employeeName: evil, typeLabel: evil, lastWorkingDay: evil, employeeId: evil, preparedByName: evil, figures: f2 })
    expect(h).not.toContain('<img src=x')
    expect(h).toContain('&lt;img src=x onerror=alert(1)&gt;&quot;&amp;&#39;')
  })
  it('prints the lines of the figures with the net last', () => {
    const h = buildExitStatementHtml(base)
    expect(h).toContain('NET PAYABLE TO THE EMPLOYEE')
    expect(h).toContain('Less: other deduction')
    expect(h).not.toContain('\u2014')
  })
})
