// The worker Home cards (My loan, My advances, My leave, Upcoming birthdays): the pure figures, then each state on the real Home screen over the fake adapter, the independence of the
// four loads, role gating (owners and managers keep their Home), the birthdays card reading only the copy, and the date of birth field on the Employee form. Fake people only.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { FakeAdapter } from '@/data/fakeAdapter'
import { advanceCard, leaveCard, loanCard } from '@/logic/homeCards'
import { leavePolicy, todayKarachi } from '@/logic/leave'
import type { LoanRow } from '@/stores/loans'
import type { AdvanceRequest } from '@/logic/requests'
import { boot, flushPromises } from './helpers'
// the clock is pinned (Date only): the approved leave at today+9..+10 must not straddle the end of the 2026 leave year
vi.useFakeTimers({ toFake: ['Date'] })
vi.setSystemTime(new Date('2026-12-14T07:00:00Z'))


const q = (s: string) => document.querySelector<HTMLElement>(s)
const text = (s: string) => q(s)?.textContent?.replace(/\s+/g, ' ').trim() || ''
async function settle() {
  for (let i = 0; i < 6; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 60))
  await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

const today = todayKarachi()
const addDays = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10)
const mm = (iso: string) => ({ day: +iso.slice(8, 10), month: +iso.slice(5, 7) })

// ---- the figures --------------------------------------------------------------------------------------------------------
describe('loanCard', () => {
  const loan = (o: Partial<LoanRow>): LoanRow => ({ _id: 'l', employeeId: 'E', status: 'active', totalAmount: 60000, remainingBalance: 42000, monthlyDeduction: 6000, totalMonths: 10, paymentHistory: [{}, {}, {}], ...o }) as LoanRow
  it('an active loan: balance, share repaid, months paid, monthly deduction, months left', () => {
    const c = loanCard([loan({})])
    expect(c).toMatchObject({ kind: 'loan', paused: false, total: 60000, left: 42000, pct: 30, monthly: 6000, monthsLeft: 7, paid: 3, months: 10 })
  })
  it('a paused loan is still shown; a pending one is the requested amount; none is none', () => {
    expect(loanCard([loan({ status: 'paused' })])).toMatchObject({ kind: 'loan', paused: true })
    expect(loanCard([loan({ status: 'pending', totalAmount: 30000 })])).toEqual({ kind: 'pending', amount: 30000 })
    expect(loanCard([loan({ status: 'completed' })])).toEqual({ kind: 'none' })
    expect(loanCard([])).toEqual({ kind: 'none' })
  })
  it('no fixed deduction: months left is unknown, never a divide by zero', () => {
    expect(loanCard([loan({ monthlyDeduction: 0 })])).toMatchObject({ monthly: 0, monthsLeft: null })
  })
})
describe('advanceCard', () => {
  const adv = (o: Partial<AdvanceRequest>): AdvanceRequest => ({ _id: 'a', employeeId: 'E', employeeName: 'X', amount: 15000, reason: 'r', requestedBy: 'u', requestedAt: Date.UTC(2026, 11, 19, 6), status: 'approved', monthDeductionPlan: 1, remainingBalance: 15000, ...o }) as AdvanceRequest
  it('approved and paid advances are still to be deducted, in full at the next payroll', () => {
    const c = advanceCard([adv({}), adv({ _id: 'b', status: 'paid', amount: 5000, remainingBalance: 5000 }), adv({ _id: 'c', status: 'cleared', remainingBalance: 0 })])
    expect(c).toMatchObject({ none: false, toDeduct: 20000, nextDeduction: 20000 })
  })
  it('a manager split shows the part due next; pending ones are counted apart; the latest request is worded plainly', () => {
    const c = advanceCard([adv({ status: 'pending', amount: 5000, requestedAt: Date.UTC(2026, 11, 19, 6) }), adv({ _id: 'b', amount: 12000, remainingBalance: 12000, monthDeductionPlan: 3 })])
    expect(c).toMatchObject({ toDeduct: 12000, nextDeduction: 4000, pendingCount: 1, pendingAmount: 5000 })
    expect(c.latest).toEqual({ amount: 5000, day: '19 Dec', text: 'waiting for your manager' })
  })
  it('no rows is none', () => {
    expect(advanceCard([])).toMatchObject({ none: true, toDeduct: 0, latest: null })
  })
})
describe('leaveCard', () => {
  const pol = leavePolicy({ leaveActive: true, leaveFrom: '2020-01-01', leaveDaysAnnual: 20, leaveDaysCasual: 10, leaveDaysSick: 10 })
  const row = (o: Record<string, unknown>) => ({ employeeId: 'E', status: 'approved', type: 'casual', from: '2026-12-29', to: '2026-12-30', days: 2, halfDay: false, dates: ['2026-12-29', '2026-12-30'], ...o }) as never
  it('days remaining by type of the allowance, and the next approved leave', () => {
    const c = leaveCard(pol, [row({}), row({ _id: 'x', type: 'annual', from: '2026-03-02', to: '2026-03-03', days: 2, dates: ['2026-03-02', '2026-03-03'] })], 'E', '2026', '2026-12-20')
    expect(c.lines.map((l) => [l.name, l.remaining, l.allowance, l.pct])).toEqual([['Annual', 18, 20, 90], ['Casual', 8, 10, 80], ['Sick', 10, 10, 100]])
    expect(c.next!.text).toBe('Tue 29 Dec to Wed 30 Dec, Casual (2 days)')
  })
  it('only the person\'s own approved leave that has not ended counts as next; none is null', () => {
    expect(leaveCard(pol, [row({ employeeId: 'other' }), row({ status: 'pending' }), row({ to: '2026-12-10', from: '2026-12-09' })], 'E', '2026', '2026-12-20').next).toBeNull()
  })
  it('a type with no allowance set has no line', () => {
    const p = leavePolicy({ leaveActive: true, leaveFrom: '2020-01-01', leaveDaysAnnual: 20 })
    expect(leaveCard(p, [], 'E', '2026', today).lines.map((l) => l.name)).toEqual(['Annual'])
  })
})

// ---- the real Home ------------------------------------------------------------------------------------------------------
const LEAVE_COPY = { leaveActive: true, leaveFrom: '2020-01-01', leaveYearStart: '01-01', leaveDaysAnnual: 20, leaveDaysCasual: 10, leaveDaysSick: 10, leaveHalfDayValue: 0.5, leaveHalfDayMonthlyCap: 1, leaveAutoDeduct: false, leaveHolidays: [], updatedAt: 1 }
async function withData(): Promise<FakeAdapter> {
  const f = devFixtureAdapter({ p6: true })
  await f.set('loans', 'mine', { employeeId: 'EMP-0042', employeeName: 'Sara Ahmed', status: 'active', totalAmount: 60000, remainingBalance: 42000, monthlyDeduction: 6000, totalMonths: 10, startMonth: '2026-09', endMonth: '2027-06', paymentHistory: [{ month: '2026-10', amount: 6000, remaining: 54000 }, { month: '2026-11', amount: 6000, remaining: 48000 }, { month: '2026-12', amount: 6000, remaining: 42000 }], approvedAt: 5 }, { merge: false })
  await f.set('loans', 'theirs', { employeeId: 'EMP-0043', employeeName: 'Hira Siddiqui', status: 'active', totalAmount: 99000, remainingBalance: 99000, monthlyDeduction: 9000, totalMonths: 11, approvedAt: 5 }, { merge: false })
  await f.set('advance_requests', 'ad9', { employeeId: 'EMP-0042', employeeName: 'Sara Ahmed', amount: 15000, reason: 'Fee', requestedBy: 'dev-worker', requestedAt: Date.now() - 864e5 * 20, status: 'approved', approvedAt: 5, monthDeductionPlan: 1, remainingBalance: 15000 }, { merge: false })
  await f.set('hrm_policy_public', 'leave', LEAVE_COPY, { merge: false })
  const a = addDays(today, 9), b = addDays(today, 10)
  await f.set('leave_requests', 'lvn', { employeeId: 'EMP-0042', employeeName: 'Sara Ahmed', employeeUsername: 'dev-worker', type: 'casual', from: a, to: b, halfDay: false, days: 2, dates: [a, b], reason: 'x', status: 'approved', requestedBy: 'dev-worker', requestedByName: 'Sara Ahmed', onBehalf: false, createdAt: 1, decidedBy: 'mustafa', decidedByName: 'M', decidedAt: 2, note: '', rev: 1, edits: [] }, { merge: false })
  const next = addDays(today, 3)
  await f.set('hrm_public', 'birthdays', { items: [{ name: 'Sana Malik', ...mm(today), department: 'Stitching' }, { name: 'Bilal Ahmed', ...mm(next), department: 'Packing' }, { name: 'Far Away', ...mm(addDays(today, 120)), department: 'X' }], updatedAt: 1, updatedBy: 'Afnan' }, { merge: false })
  return f
}
describe('worker Home, with data', () => {
  it('shows the four cards with the person\'s own figures, each linked to its page', async () => {
    const f = await withData()
    await boot({ role: 'worker', path: '/home', adapter: f })
    await settle()
    expect(q('[data-testid=worker-new-cards]')).not.toBeNull()
    expect(text('[data-testid=card-loan]')).toMatch(/My loan.*Active.*Rs 42,000.*of Rs 60,000.*3 of 10 months paid.*30%.*Rs 6,000.*7/)
    expect(text('[data-testid=card-advances]')).toMatch(/My advances.*Rs 15,000.*still to be deducted.*Rs 15,000, next payroll/)
    expect(text('[data-testid=card-leave]')).toMatch(/Annual.*20 of 20 days.*Casual.*6 of 10 days.*Sick.*8 of 10 days/)
    expect(text('[data-testid=leave-next]')).toMatch(/Next approved leave.*Casual \(2 days\)/)
    expect(q('[data-testid=card-loan]')!.getAttribute('href')).toBe('/hrm/loans')
    expect(q('[data-testid=card-advances]')!.getAttribute('href')).toBe('/hrm/advances')
    expect(q('[data-testid=card-leave]')!.getAttribute('href')).toBe('/hrm/leave-self')
    // nobody else's loan on this person's card
    expect(document.body.textContent).not.toMatch(/99,000/)
  })
  it('birthdays: Today first in the accent, then the next, only inside 30 days, name and day-month, no year', async () => {
    const f = await withData()
    await boot({ role: 'worker', path: '/home', adapter: f })
    await settle()
    const rows = [...document.querySelectorAll('[data-testid=birthday-row]')].map((r) => r.textContent!.replace(/\s+/g, ' ').trim())
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatch(/Sana Malik.*Today/)
    expect(rows[1]).toMatch(/Bilal Ahmed/)
    expect(document.querySelector('[data-testid=birthday-row].t')).not.toBeNull()
    expect(text('[data-testid=card-birthdays]')).toMatch(/1 today/)
    expect(text('[data-testid=card-birthdays]')).not.toMatch(/Far Away|19\d\d|20\d\d/)
  })
  it('the birthdays card reads only the copy: no employee list, no staff directory', async () => {
    const f = await withData()
    f.calls.length = 0 // the fixture setup above is not the screen
    await boot({ role: 'worker', path: '/home', adapter: f })
    await settle()
    expect(f.calls.some((c) => c.collection === 'hrm_public' && c.id === 'birthdays')).toBe(true)
    // the person's own employee record only (by login name or id), never the list
    expect(f.calls.filter((c) => c.collection === 'employees').every((c) => /dev-worker|EMP-0042/.test(JSON.stringify(c)))).toBe(true)
    expect(f.calls.some((c) => c.collection === 'staff_directory' || c.collection === 'user_accounts')).toBe(false)
    expect(f.calls.filter((c) => c.collection === 'loans').every((c) => JSON.stringify(c).includes('EMP-0042'))).toBe(true)
    expect(f.calls.filter((c) => c.collection === 'advance_requests' && (c.op as string) === 'query').every((c) => JSON.stringify(c).match(/EMP-0042|dev-worker/))).toBe(true)
    expect(f.calls.some((c) => (c.op === 'set' || c.op === 'add' || c.op === 'update'))).toBe(false)
  })
  it('the rest of the worker Home is still there: leave tiles and the last payslip', async () => {
    await boot({ role: 'worker', path: '/home', adapter: await withData() })
    await settle()
    expect(q('[data-testid=worker-cards]')).not.toBeNull()
    expect(document.body.textContent).toMatch(/Last Payslip/)
    expect(q('[data-testid=home-leave]')).not.toBeNull() // the leave tiles are now one card that knows about automatic days
  })
})
describe('worker Home, empty', () => {
  it('no loan, no advances, no allowance copy, no birthdays: calm empty cards, never a crash', async () => {
    const f = devFixtureAdapter({ p6: true })
    await f.set('advance_requests', 'ad1', { ...f.peek('advance_requests', 'ad1')!, employeeId: 'someone-else' }, { merge: false })
    await f.set('hrm_policy_public', 'leave', LEAVE_COPY, { merge: false })
    await boot({ role: 'worker', path: '/home', adapter: f })
    await settle()
    expect(text('[data-testid=card-loan-empty]')).toMatch(/No active loan/)
    expect(text('[data-testid=card-advances-empty]')).toMatch(/No advances yet/)
    expect(text('[data-testid=card-birthdays-empty]')).toMatch(/No birthdays in the next 30 days/)
    expect(q('[data-testid=card-leave]')).not.toBeNull() // the allowance copy exists
  })
  it('no leave rules copy: the leave card is the muted one-liner, the others are fine', async () => {
    const f = devFixtureAdapter({ p6: true })
    ;(f as unknown as { store: Map<string, Map<string, unknown>> }).store.get('hrm_policy_public')?.delete('leave')
    await boot({ role: 'worker', path: '/home', adapter: f })
    await settle()
    expect(text('[data-testid=card-leave-denied]')).toMatch(/cannot read leave yet/)
    expect(q('[data-testid=card-loan-empty]')).not.toBeNull()
  })
})
describe('worker Home, needs rules: one refused read never blanks the others', () => {
  it('loans refused: only the loan card is muted', async () => {
    const f = await withData()
    f.denyRead.add('loans')
    await boot({ role: 'worker', path: '/home', adapter: f })
    await settle()
    expect(text('[data-testid=card-loan-denied]')).toMatch(/cannot read loans yet/)
    expect(q('[data-testid=card-advances]')).not.toBeNull()
    expect(q('[data-testid=card-leave]')).not.toBeNull()
    expect(q('[data-testid=card-birthdays]')).not.toBeNull()
    expect(q('[data-testid=home]')).not.toBeNull()
  })
  it('advances refused: only that card; birthdays refused: only that card', async () => {
    const f = await withData()
    f.denyRead.add('advance_requests')
    f.denyRead.add('hrm_public')
    await boot({ role: 'worker', path: '/home', adapter: f })
    await settle()
    expect(text('[data-testid=card-advances-denied]')).toMatch(/cannot read advances yet/)
    expect(text('[data-testid=card-birthdays-denied]')).toMatch(/cannot read birthdays yet/)
    expect(q('[data-testid=card-loan]')).not.toBeNull()
    expect(q('[data-testid=card-leave]')).not.toBeNull()
    expect(document.querySelector('[data-testid=worker-new-cards] .bn, [data-testid=worker-new-cards] .red')).toBeNull() // never an alarming banner inside the cards
  })
  it('a read that fails for another reason is a calm one-liner too', async () => {
    const f = await withData()
    const orig = f.query.bind(f)
    f.query = async (c: string, ...r: never[]) => {
      if (c === 'loans') throw new Error('network')
      return (orig as (...a: unknown[]) => Promise<never>)(c, ...r)
    }
    await boot({ role: 'worker', path: '/home', adapter: f })
    await settle()
    expect(text('[data-testid=card-loan-error]')).toMatch(/Could not load your loan right now/)
    expect(q('[data-testid=card-advances]')).not.toBeNull()
  })
})
describe('People tile', () => {
  it('counts active employees from the employees store even when the leave switch is off', async () => {
    const f = devFixtureAdapter({ p6: true })
    await f.set('hrm_policies', 'main', { leaveActive: false }, { merge: true })
    await boot({ role: 'owner', path: '/home', adapter: f })
    await settle()
    expect(text('[data-testid=kpi-people] .v')).toMatch(/^[1-9]\d*$/)
  })
})
describe('role gating', () => {
  it('owners and managers keep their Home: no worker cards', async () => {
    for (const role of ['owner', 'manager'] as const) {
      await boot({ role, path: '/home', adapter: await withData() })
      await settle()
      expect(q('[data-testid=kpis]')).not.toBeNull()
      expect(q('[data-testid=worker-new-cards]')).toBeNull()
      expect(q('[data-testid=card-loan]')).toBeNull()
    }
  })
})

// ---- Announcements and the Employee form --------------------------------------------------------------------------------
describe('Announcements auto Birthdays block', () => {
  it('a manager sees the birthdays from the copy', async () => {
    const f = await withData()
    await boot({ role: 'manager', path: '/announcements', adapter: f })
    await settle()
    expect(document.body.textContent).toMatch(/Sana Malik/)
    expect(document.body.textContent).toMatch(/Bilal Ahmed/)
    expect(q('[data-testid=no-birthdays]')).toBeNull()
  })
  it('with no copy it says so and points at the Employees screen', async () => {
    await boot({ role: 'manager', path: '/announcements', adapter: devFixtureAdapter({ p6: true }) })
    await settle()
    expect(text('[data-testid=no-birthdays]')).toMatch(/Add a date of birth on the Employees screen/)
  })
})
describe('Employee form', () => {
  it('has an optional Date of birth field for owners and managers, and a worker cannot reach the form', async () => {
    for (const role of ['owner', 'manager'] as const) {
      await boot({ role, path: '/employees', adapter: devFixtureAdapter({ p6: true }) })
      await settle()
      q('[data-testid=add-employee]')!.click()
      await flushPromises()
      const inp = q('[data-testid=ef-dob]') as HTMLInputElement
      expect(inp).not.toBeNull()
      expect(inp.type).toBe('date')
      expect(document.querySelector('label[for=ef-dob]')!.textContent).toBe('Date of birth')
    }
    const { router } = await boot({ role: 'worker', path: '/employees', adapter: devFixtureAdapter({ p6: true }) })
    await settle()
    expect(router.currentRoute.value.path).toBe('/home')
    expect(q('[data-testid=ef-dob]')).toBeNull()
  })
})

// ---- Home: Out today and the tile links -------------------------------------------------------------------------------------
import { outCount } from '@/logic/attendance'
import { rangeFromQuery, RANGE_KEYS } from '@/logic/reports'
describe('Out today', () => {
  it('outCount counts only rows whose status is out', () => {
    expect(outCount([{ status: 'in' }, { status: 'out' }, { status: 'late' }, { status: 'out' }, { status: 'absent' }])).toBe(2)
    expect(outCount([])).toBe(0)
  })
  it('rangeFromQuery accepts every range key and ignores anything else', () => {
    for (const k of RANGE_KEYS) expect(rangeFromQuery(k)).toBe(k)
    expect(rangeFromQuery('today')).toBe('today')
    for (const bad of ['', 'TODAY', 'week', undefined, null, ['today'], 5]) expect(rangeFromQuery(bad)).toBeNull()
  })
  it('Home shows the Out today tile after Staff IN and both open the Attendance summary on Today; People opens Employees', async () => {
    const { router } = await boot({ role: 'owner', path: '/home' })
    await settle()
    const tiles = [...document.querySelectorAll('[data-testid=kpis] .sa-kpi')].map((t) => t.textContent)
    expect(tiles).toHaveLength(6)
    expect(tiles[4]).toContain('Staff IN today')
    expect(tiles[5]).toContain('Out today')
    expect(text('[data-testid=kpi-out-today]')).toContain('punched out')
    q('[data-testid=kpi-out-today]')!.click()
    await settle()
    expect(router.currentRoute.value.path).toBe('/reports')
    expect(router.currentRoute.value.query).toEqual({ r: 'att', range: 'today' })
    expect(q('[data-rpre=today]')!.className).toContain('on')
    await router.push('/home')
    await settle()
    q('[data-testid=kpi-people]')!.click()
    await settle()
    expect(router.currentRoute.value.path).toBe('/employees')
  })
  it('a report link with an invalid range opens on the default range', async () => {
    await boot({ role: 'owner', path: '/reports?r=att&range=bogus' })
    await settle()
    expect(q('[data-rpre=this]')!.className).toContain('on')
    await boot({ role: 'owner', path: '/reports?r=att&range=days7' })
    await settle()
    expect(q('[data-rpre=days7]')!.className).toContain('on')
  })
})
