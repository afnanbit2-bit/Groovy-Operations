// 31 Dec 2026: the Activity Log row for "Loan edited" said "undefined months" for an older manual loan (no calcMonths) because the sentence was built with the raw
// field. The sentence is now logic/loanEdit.ts loanEditSummary: a missing months figure reads "no fixed term". Existing rows are never rewritten (no data migration).
// Made-up people and figures only.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { FakeAdapter } from '@/data/fakeAdapter'
import { useLoansStore } from '@/stores/loans'
import * as LE from '@/logic/loanEdit'
import { boot, flushPromises } from './helpers'

const money = (n: unknown) => 'PKR ' + Math.round(Number(n) || 0).toLocaleString('en-PK')
const p6 = () => devFixtureAdapter({ p6: true }) as FakeAdapter
const logged = (f: FakeAdapter) => f.calls.filter((c) => c.collection === 'activity' && /Loan edited/.test(JSON.stringify(c.data))).map((c) => String((c.data as Record<string, unknown>).detail))
async function settle() {
  for (let i = 0; i < 6; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('the sentence kept for a loan edit (logic)', () => {
  const calc = { monthlyDeduction: 4000, calcMonths: 9, remainingBalance: 30000, totalAmount: 36000 }
  const legacy = { monthlyDeduction: 4000, remainingBalance: 30000, totalAmount: 50000 }
  it('a calculated loan: the months are said on both sides, exactly as before', () => {
    expect(LE.loanEditSummary('terms', false, calc, { monthlyDeduction: 3000, calcMonths: 12, remainingBalance: 28000 }, [], money)).toBe('terms: PKR 4,000/month, 9 months, PKR 30,000 owed → PKR 3,000/month, 12 months, PKR 28,000 owed')
    expect(LE.loanEditSummary('terms', false, calc, { remainingBalance: 28000 }, [], money)).toBe('terms: PKR 4,000/month, 9 months, PKR 30,000 owed → PKR 4,000/month, 9 months, PKR 28,000 owed')
  })
  it('an older manual loan has no months: "no fixed term" on both sides, never "undefined"', () => {
    const t = LE.loanEditSummary('terms', false, legacy, { monthlyDeduction: 3000 }, [], money)
    expect(t).toBe('terms: PKR 4,000/month, no fixed term, PKR 30,000 owed → PKR 3,000/month, no fixed term, PKR 30,000 owed')
    expect(t).not.toMatch(/undefined|null|NaN/)
    expect(LE.loanEditSummary('terms', false, { ...legacy, calcMonths: null }, { monthlyDeduction: 3000 }, [], money)).not.toMatch(/undefined|null|NaN/)
  })
  it('the figures sentence (a pending request) is built the same way', () => {
    const f = LE.loanEditSummary('figures', true, { totalAmount: 36000, calcMonths: 6 }, { totalAmount: 30000, calcMonths: 5, monthlyDeduction: 6000 }, [], money)
    expect(f).toBe('PKR 36,000 over 6 months → PKR 30,000 over 5 months · PKR 6,000/month')
    expect(LE.loanEditSummary('figures', true, { totalAmount: 36000 }, { totalAmount: 30000, monthlyDeduction: 6000 }, [], money)).not.toMatch(/undefined|null|NaN/)
  })
  it('a text edit still names the changed fields', () => {
    expect(LE.loanEditSummary('text', false, calc, { reason: 'x' }, ['reason', 'notes'], money)).toBe('reason, notes')
  })
  it('months text: a number of months, or no fixed term for anything else', () => {
    expect([LE.loanMonthsText(6), LE.loanMonthsText('6'), LE.loanMonthsText(undefined), LE.loanMonthsText(null), LE.loanMonthsText(''), LE.loanMonthsText(0), LE.loanMonthsText('abc')]).toEqual(['6 months', '6 months', 'no fixed term', 'no fixed term', 'no fixed term', 'no fixed term', 'no fixed term'])
  })
})

describe('the row the store writes to the Activity Log', () => {
  it('an owner edits an older manual loan (no months): the logged row says "no fixed term", not "undefined months"', async () => {
    const f = p6()
    await f.set('loans', 'lnL', { id: 'lnL', employeeId: 'EMP-0044', employeeName: 'Omar Farooq', status: 'active', reason: 'Opening balance', totalAmount: 50000, remainingBalance: 50000, monthlyDeduction: 0, totalMonths: 1, paymentHistory: [], notes: '', approvedAt: 1, approvedBy: 'AFNAN' }, { merge: false })
    await f.set('employees', 'EMP-0044', { ...f.peek('employees', 'EMP-0044')!, loanBalance: 50000, loanMonthlyDeduction: 0 }, { merge: false })
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useLoansStore()
    await s.load()
    const r = await s.edit('lnL', { installment: '4000', months: '', balance: '30000', reason: 'Opening balance', note: '' })
    expect(r.ok, r.message).toBe(true)
    await settle()
    const rows = logged(f)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toContain('terms: PKR 0/month, no fixed term, PKR 50,000 owed → PKR 4,000/month, no fixed term, PKR 30,000 owed')
    expect(rows[0]).not.toMatch(/undefined/)
  })
  it('an owner edits a calculated loan: the row keeps the months, as before', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useLoansStore()
    await s.load()
    const before = { ...f.peek('loans', 'ln1')! }
    const left = Number(before.remainingBalance)
    const r = await s.edit('ln1', { installment: '777', months: '9', balance: String(left - 1000), reason: before.reason, note: before.notes })
    expect(r.ok, r.message).toBe(true)
    await settle()
    const rows = logged(f)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toContain(`${before.calcMonths} months`)
    expect(rows[0]).toContain('9 months')
    expect(rows[0]).not.toMatch(/undefined/)
  })
})
