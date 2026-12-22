// Apply for loan (worker): the one figure, the months and their monthly cut, the "No loan available right now" state, and the exact shape of what a request writes. Fake people only.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { loanOffer, loanOfferPlan, loanMonthlyCut, reasonOk, loanTermsOf, loanTermsSame, type LoanOfferInput } from '@/logic/loanOffer'
import { plnRequestDoc } from '@/logic/loans'
import { boot, flushPromises } from './helpers'

const q = (s: string) => document.querySelector<HTMLElement>(s)
const qa = (s: string) => [...document.querySelectorAll<HTMLElement>(s)]
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
const stores = (f: ReturnType<typeof devFixtureAdapter>) => (f as unknown as { store: Map<string, Map<string, Record<string, unknown>>> }).store
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

const TERMS = {
  loanTable: { P1: { maxMultiple: 1, maxMonths: 6, maxInstallmentPct: 40, minServiceMonths: 3 }, P2: { maxMultiple: 2, maxMonths: 9, maxInstallmentPct: 40, minServiceMonths: 3 }, P3: { maxMultiple: 3, maxMonths: 12, maxInstallmentPct: 40, minServiceMonths: 3 }, P4: { maxMultiple: 3, maxMonths: 12, maxInstallmentPct: 40, minServiceMonths: 3 }, P5: { maxMultiple: 3, maxMonths: 12, maxInstallmentPct: 40, minServiceMonths: 3 } },
  loanRules: { oneActive: true, coolOffDays: 30, interestPct: 0 },
}
const input = (over: Partial<LoanOfferInput> = {}, basic = 40000): LoanOfferInput => ({
  emp: { _id: 'E1', name: 'Test Person', status: 'active', basicSalary: basic, joinDate: '2024-01-01', paygrade: 'P2' },
  terms: TERMS, loans: [], today: '2026-12-22', ...over,
})

describe('the figure and the months', () => {
  it('offers the grade limit as one whole-rupee figure, months within the grade, and the monthly cut', () => {
    const i = input()
    const o = loanOffer(i)!
    expect(o.amount).toBe(80000) // P2: 2 x 40,000
    expect(o.months[0]).toBe(5) // 40% of 40,000 = 16,000 a month cap: 80,000 needs at least 5 months
    expect(o.months[o.months.length - 1]).toBe(9) // the grade's longest
    expect(o.months).toEqual([5, 6, 7, 8, 9])
    expect(loanMonthlyCut(i, o, 8)).toBe(10000)
    expect(loanMonthlyCut(i, o, 5)).toBe(16000)
    expect(loanMonthlyCut(i, o, 3)).toBeNull() // not on offer
    expect(loanMonthlyCut(i, o, 10)).toBeNull()
  })
  it('the monthly cut rounds up so the loan clears inside the months', () => {
    const i = input({}, 37777)
    const o = loanOffer(i)!
    const m = o.months[Math.floor(o.months.length / 2)]
    const cut = loanMonthlyCut(i, o, m)!
    expect(cut * m).toBeGreaterThanOrEqual(o.amount)
    expect(cut * (m - 1)).toBeLessThan(o.amount)
    expect(o.amount % m).not.toBe(0) // a figure that does not divide evenly, so the rounding is really exercised
  })
  it('keeps the track at 12 months and the figure inside the monthly cap for a long grade', () => {
    const o = loanOffer(input({}, 100000))!
    expect(Math.max(...o.months)).toBeLessThanOrEqual(12)
    expect(o.amount).toBeLessThanOrEqual(300000)
  })
  it('lowers the figure when the monthly cap cannot carry the grade limit over the longest term', () => {
    const t = { ...TERMS, loanTable: { ...TERMS.loanTable, P2: { maxMultiple: 3, maxMonths: 3, maxInstallmentPct: 40, minServiceMonths: 3 } } }
    const o = loanOffer(input({ terms: t }))!
    expect(o.amount).toBeLessThan(120000) // 3 x 40,000
    expect(o.amount).toBe(48000) // 3 months x 16,000, kept to a round hundred
    expect(o.months).toEqual([3])
  })
  it('the copy of the terms carries only the three keys and is compared by value', () => {
    const c = loanTermsOf({ loanTable: TERMS.loanTable, holidays: [1], secret: 'x' }, 5, 'Afnan')
    expect(Object.keys(c).sort()).toEqual(['loanTable', 'updatedAt', 'updatedBy'])
    expect(loanTermsSame(c, { loanTable: TERMS.loanTable })).toBe(true)
    expect(loanTermsSame(c, { loanTable: { ...TERMS.loanTable, P1: {} } })).toBe(false)
    expect(loanTermsSame(null, {})).toBe(false)
  })
})

describe('no loan available', () => {
  it.each([
    ['an active loan', { loans: [{ _id: 'l', employeeId: 'E1', status: 'active', remainingBalance: 5000, totalAmount: 9000 }] }],
    ['a loan waiting for approval', { loans: [{ _id: 'l', employeeId: 'E1', status: 'pending', totalAmount: 9000 }] }],
    ['a loan finished 5 days ago', { loans: [{ _id: 'l', employeeId: 'E1', status: 'completed', completedAt: Date.parse('2026-12-17T08:00:00Z') }] }],
    ['no terms copy', { terms: null }],
    ['too little service', { emp: { _id: 'E1', name: 'T', status: 'active', basicSalary: 40000, joinDate: '2026-11-15' } }],
    ['no join date', { emp: { _id: 'E1', name: 'T', status: 'active', basicSalary: 40000 } }],
    ['no basic salary', { emp: { _id: 'E1', name: 'T', status: 'active', basicSalary: 0, joinDate: '2024-01-01' } }],
  ] as Array<[string, Partial<LoanOfferInput>]>)('%s: no offer', (_n, over) => {
    expect(loanOffer(input(over))).toBeNull()
  })
  it('a rejected loan does not block a new one', () => {
    expect(loanOffer(input({ loans: [{ _id: 'l', employeeId: 'E1', status: 'rejected' }] }))).not.toBeNull()
  })
})

describe('what a request writes', () => {
  it('is the staff pending-loan shape: figures from the plan, own employee, status pending, nothing approved', () => {
    const i = input()
    const o = loanOffer(i)!
    const doc = plnRequestDoc('', i.emp as never, loanOfferPlan(i, o.amount, 8), { reason: '  School   fees ' }, { u: 'sara', name: 'Sara' }, 123) as Record<string, unknown>
    expect(doc).toMatchObject({ employeeId: 'E1', status: 'pending', approvedAt: null, approvedBy: '', override: null, paymentHistory: [], reason: 'School fees', requestedBy: 'sara', requestedAt: 123, createdVia: 'policy',
      principal: 80000, interestAmount: 0, totalAmount: 80000, remainingBalance: 80000, calcMonths: 8, calcInstallment: 10000, monthlyDeduction: 10000, totalMonths: 8, gradeAtApproval: 'P2' })
  })
  it('the reason needs 5 characters once spaces are collapsed', () => {
    expect(reasonOk('abcd')).toBe(false)
    expect(reasonOk('  ab   c  ')).toBe(false)
    expect(reasonOk('fees!')).toBe(true)
  })
})
describe('the screen', () => {
  const open = async (f = devFixtureAdapter({ p6: true })) => {
    await boot({ role: 'worker', path: '/loans', adapter: f })
    await settle()
    return f
  }
  const apply = async () => {
    q('[data-testid=tab-apply]')!.click()
    await settle(2)
  }
  it('two tabs; My loan first, with the empty state and a way to apply', async () => {
    await open()
    expect(qa('[role=tab]').map((t) => t.textContent)).toEqual(['My loan', 'Apply for loan'])
    expect(q('[data-testid=tab-my]')!.getAttribute('aria-selected')).toBe('true')
    expect(q('[data-testid=my-loans]')!.textContent).toMatch(/no loan/i)
    expect(q('[data-testid=loan-apply]')).toBeNull()
  })
  it('Apply tab: one figure, months with cuts, preview, no grade words, no limits, no explanation', async () => {
    await open()
    await apply()
    const fig = q('[data-testid=loan-offer]')!.textContent!
    expect(fig).toMatch(/^Rs [\d,]+$/)
    const chips = qa('[data-testid=loan-months] .ls-chip')
    expect(chips.length).toBeGreaterThan(1)
    expect(q('[data-testid=loan-preview]')!.textContent).toMatch(/comes off your pay each month/)
    const text = q('[data-testid=loan-apply]')!.textContent!
    expect(text).not.toMatch(/P[1-5]\b|grade|limit|multiple|salary|basic|policy|service|eligib/i)
    expect(text).not.toMatch(/\u2014/)
  })
  it('choosing another month changes the preview', async () => {
    await open()
    await apply()
    const before = q('[data-testid=loan-preview]')!.textContent
    const other = qa('[data-testid=loan-months] .ls-chip').find((c) => c.getAttribute('aria-pressed') === 'false')!
    other.click()
    await settle(2)
    expect(q('[data-testid=loan-preview]')!.textContent).not.toBe(before)
    expect(other.getAttribute('aria-pressed')).toBe('true')
  })
  it('Send stays off until the reason has 5 characters', async () => {
    await open()
    await apply()
    const send = q('[data-testid=loan-send]') as HTMLButtonElement
    const ta = q('[data-testid=loan-reason]') as HTMLTextAreaElement
    expect(send.disabled).toBe(true)
    ta.value = 'abcd'
    ta.dispatchEvent(new Event('input'))
    await settle(2)
    expect(send.disabled).toBe(true)
    ta.value = 'Fees'
    ta.dispatchEvent(new Event('input'))
    await settle(2)
    expect(send.disabled).toBe(true)
    ta.value = 'School fees'
    ta.dispatchEvent(new Event('input'))
    await settle(2)
    expect(send.disabled).toBe(false)
  })
  it('Send writes ONE pending loan for the worker\'s own employee id and says HR will review it', async () => {
    const f = await open()
    await apply()
    const ta = q('[data-testid=loan-reason]') as HTMLTextAreaElement
    ta.value = 'School fees'
    ta.dispatchEvent(new Event('input'))
    await settle(2)
    ;(q('[data-testid=loan-send]') as HTMLButtonElement).click()
    await settle(6)
    expect(q('[data-testid=loan-sent]')!.textContent).toMatch(/Request sent\./)
    expect(q('[data-testid=loan-sent]')!.textContent).toMatch(/HR will review it\./)
    const made = [...stores(f).get('loans')!.values()].filter((l) => l.status === 'pending' && l.employeeId === 'EMP-0042')
    expect(made).toHaveLength(1)
    const d = made[0]
    expect(d).toMatchObject({ employeeId: 'EMP-0042', requestedBy: 'dev-worker', approvedAt: null, approvedBy: '', override: null, paymentHistory: [], createdVia: 'policy', reason: 'School fees', interestAmount: 0 })
    expect(d.totalAmount).toBe(d.principal)
    expect(d.remainingBalance).toBe(d.totalAmount)
    expect(d.monthlyDeduction).toBe(d.calcInstallment)
    expect(d.totalMonths).toBe(d.calcMonths)
    expect('id' in d).toBe(false)
    // the owners are told, like an advance request
    const notes = [...(stores(f).get('hrm_notifications')?.values() || [])].filter((n) => n.type === 'loan_request')
    expect(notes.length).toBe(2)
    // My loan now shows it waiting
    q('[data-testid=back-my]')!.click()
    await settle(2)
    expect(q('[data-testid=my-loan-status]')!.textContent).toBe('Waiting for approval')
    expect(q('[data-testid=loan-sent-note]')!.textContent).toMatch(/HR will review it/)
  })
  it('with the rules refusing the create, the worker is told, nothing is shown as sent', async () => {
    const f = devFixtureAdapter({ p6: true })
    f.denyWrite.add('loans')
    await open(f)
    await apply()
    const ta = q('[data-testid=loan-reason]') as HTMLTextAreaElement
    ta.value = 'School fees'
    ta.dispatchEvent(new Event('input'))
    await settle(2)
    ;(q('[data-testid=loan-send]') as HTMLButtonElement).click()
    await settle(6)
    expect(q('[data-testid=loan-sent]')).toBeNull()
    expect(q('[data-testid=loan-err]')!.textContent).toMatch(/Not sent/)
  })
  it('a worker with an active loan sees "No loan available right now" and no reason', async () => {
    const f = devFixtureAdapter({ p6: true })
    stores(f).get('loans')!.set('mine', { employeeId: 'EMP-0042', status: 'active', totalAmount: 12000, remainingBalance: 9000, monthlyDeduction: 3000, totalMonths: 4, endMonth: '2027-01', paymentHistory: [], approvedAt: 5 })
    await open(f)
    await apply()
    expect(q('[data-testid=loan-none]')!.textContent!.trim()).toBe('No loan available right now')
    expect(q('[data-testid=loan-apply]')).toBeNull()
    expect(q('[data-testid=loan-send]')).toBeNull()
  })
  it('terms copy missing or refused: the same calm card', async () => {
    const f = devFixtureAdapter({ p6: true })
    stores(f).get('hrm_public')!.delete('loanTerms')
    await open(f)
    await apply()
    expect(q('[data-testid=loan-none]')!.textContent!.trim()).toBe('No loan available right now')
    const g = devFixtureAdapter({ p6: true })
    g.denyRead.add('hrm_public')
    await open(g)
    await apply()
    expect(q('[data-testid=loan-none]')!.textContent!.trim()).toBe('No loan available right now')
  })
  it('owners get the staff Loans screen, not the tabs', async () => {
    await boot({ role: 'owner', path: '/loans', adapter: devFixtureAdapter({ p6: true }) })
    await settle()
    expect(q('[data-testid=loans]')).not.toBeNull()
    expect(q('[data-testid=tab-apply]')).toBeNull()
  })
})
