// My loan (worker): only the worker's own loan(s), read only; the calm denied card when the rules are not published. Fake people only.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { findItem, itemAllowed, itemLabel } from '@/nav'
import { boot, flushPromises } from './helpers'

const q = (s: string) => document.querySelector<HTMLElement>(s)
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
function withLoans() {
  const f = devFixtureAdapter({ p6: true })
  const l = stores(f).get('loans')!
  l.set('mine', { employeeId: 'EMP-0042', employeeName: 'Sara Ahmed', status: 'active', totalAmount: 12000, remainingBalance: 9000, monthlyDeduction: 3000, totalMonths: 4, startMonth: '2026-10', endMonth: '2027-01', paymentHistory: [{ month: '2026-11', amount: 3000, remaining: 9000 }], approvedAt: 5 })
  return f
}

describe('nav', () => {
  it('Loans is open to a worker as "My loan"; the staff name is unchanged', () => {
    const it = findItem('loans')!
    expect(itemAllowed(it, 'worker')).toBe(true)
    expect(itemLabel(it, 'worker')).toBe('My loan')
    expect(itemLabel(it, 'owner')).toBe('Loans')
  })
})
describe('the worker screen', () => {
  it('shows only their own loan: balance, monthly deduction, months left; nobody else\'s', async () => {
    const f = withLoans()
    await boot({ role: 'worker', path: '/loans', adapter: f })
    await settle()
    expect(q('[data-testid=loans-self]')).not.toBeNull()
    expect(q('[data-testid=loans]')).toBeNull()
    const cards = document.querySelectorAll('[data-testid=my-loans] [data-loan]')
    expect([...cards].map((c) => c.getAttribute('data-loan'))).toEqual(['mine'])
    expect(q('[data-testid=my-loan-left]')!.textContent).toMatch(/9,000/)
    expect(q('[data-testid=my-loan-monthly]')!.textContent).toMatch(/3,000/)
    expect(q('[data-testid=my-loan-monthly]')!.textContent).toMatch(/3 months left/)
    expect(q('[data-testid=my-loan-status]')!.textContent).toBe('Active')
    const qs = f.calls.filter((c) => c.collection === 'loans' && (c.op as string) === 'query')
    expect(qs.length).toBeGreaterThan(0)
    for (const c of qs) expect(JSON.stringify(c)).toMatch(/EMP-0042/)
    expect(document.body.textContent).not.toMatch(/Pause|Remove Loan|New Loan/)
  })
  it('no loan: a calm empty state', async () => {
    await boot({ role: 'worker', path: '/loans', adapter: devFixtureAdapter({ p6: true }) })
    await settle()
    expect(q('[data-testid=my-loans]')!.textContent).toMatch(/no loan/i)
  })
  it('refused by the rules: the denied card, no list', async () => {
    const f = withLoans()
    f.denyRead.add('loans')
    await boot({ role: 'worker', path: '/loans', adapter: f })
    await settle()
    expect(q('[data-testid=loans-denied]')!.textContent).toMatch(/cannot be shown right now/)
    expect(q('[data-testid=my-loans]')).toBeNull()
  })
  it('owners still get the full Loans screen', async () => {
    await boot({ role: 'owner', path: '/loans', adapter: withLoans() })
    await settle()
    expect(q('[data-testid=loans]')).not.toBeNull()
    expect(q('[data-testid=loans-self]')).toBeNull()
  })
})
