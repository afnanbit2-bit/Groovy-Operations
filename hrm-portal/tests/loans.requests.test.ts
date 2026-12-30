// Worker loan requests (23 Dec 2026): a worker sends a reason and an optional wish; HR (owners, Mustafa) decides the amount, the months and a note. Covers the builders, the store layer, the worker
// screen, the HR requests strip and decide dialog, and (kept from the earlier design) the staff-written loan_limits document. Fake people only.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { FakeAdapter } from '@/data/fakeAdapter'
import { ScopedStore } from '@/data/scope'
import type { Actor } from '@/data/types'
import { loanLimitOf, loanLimitSame, LOAN_LIMIT_KEYS } from '@/logic/loanLimit'
import { ppolLoanLimits, ppolPolicy } from '@/logic/ppol'
import { syncLoanLimits } from '@/stores/loanLimits'
import { useDefsStore } from '@/stores/policy'
import { useLoansStore } from '@/stores/loans'
import { buildLoanRequest, loanCardView, loanDecisionPatch, parseWish, advanceCardView, takenFromPay, WISH_MAX_LOAN } from '@/logic/workerRequests'
import { boot, flushPromises } from './helpers'

const q = (s: string) => document.querySelector<HTMLElement>(s)
const qa = (s: string) => [...document.querySelectorAll<HTMLElement>(s)]
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
const stores = (f: ReturnType<typeof devFixtureAdapter>) => (f as unknown as { store: Map<string, Map<string, Record<string, unknown>>> }).store
const setv = async (sel: string, v: string) => {
  const el = q(sel) as HTMLInputElement
  el.value = v
  el.dispatchEvent(new Event('input'))
  await flushPromises()
}
const click = async (sel: string) => {
  q(sel)!.click()
  await settle()
}
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('loan_limits document (the writer\'s output)', () => {
  const pol = { loanTable: { P1: { maxMultiple: 1, maxMonths: 6, maxInstallmentPct: 40, minServiceMonths: 3 }, P2: { maxMultiple: 2, maxMonths: 9, maxInstallmentPct: 40, minServiceMonths: 3 }, P3: { maxMultiple: 3, maxMonths: 12, maxInstallmentPct: 40, minServiceMonths: 3 }, P4: { maxMultiple: 3, maxMonths: 12, maxInstallmentPct: 40, minServiceMonths: 3 }, P5: { maxMultiple: 3, maxMonths: 12, maxInstallmentPct: 40, minServiceMonths: 3 } }, loanRules: { oneActive: true, coolOffDays: 30, interestPct: 2 } }
  const emp = { _id: 'E1', name: 'T', status: 'active', basicSalary: 40000, joinDate: '2024-01-01', paygrade: 'P2' }
  it('is exactly the documented fields, taken from ppolLoanLimits and the policy interest', () => {
    const d = loanLimitOf(emp, pol, 5, 'Afnan')!
    expect(Object.keys(d).sort()).toEqual([...LOAN_LIMIT_KEYS].sort())
    const l = ppolLoanLimits(emp, ppolPolicy(pol))
    expect(d).toMatchObject({ employeeId: 'E1', grade: l.grade, ok: true, maxAmount: l.maxAmount, maxMonths: l.maxMonths, cap: l.cap, interestPct: 2, basisAmount: l.basisAmount, basisKind: l.basis, updatedAt: 5, updatedBy: 'Afnan' })
    expect(d.maxAmount).toBeGreaterThan(0)
  })
  it('a person with no basis gets ok:false and zero limits, with a grade the rules accept', () => {
    const d = loanLimitOf({ ...emp, basicSalary: 0, paygrade: '' }, pol, 5, 'Afnan')!
    expect(d).toMatchObject({ ok: false, maxAmount: 0, maxMonths: 0, cap: 0, grade: 'P1' })
  })
  it('no employee id, no document; the stamp does not count as a difference', () => {
    expect(loanLimitOf({ name: 'x' }, pol, 5, 'A')).toBeNull()
    const a = loanLimitOf(emp, pol, 5, 'Afnan')!
    expect(loanLimitSame(a, loanLimitOf(emp, pol, 99, 'Someone'))).toBe(true)
    expect(loanLimitSame(a, loanLimitOf({ ...emp, basicSalary: 41000 }, pol, 5, 'Afnan'))).toBe(false)
    expect(loanLimitSame(null, a)).toBe(false)
  })
})

describe('the writer', () => {
  const owner: Actor = { role: 'owner', uid: 'u1', username: 'afnan', empId: null }
  const pol = {}
  const rows = [
    { _id: 'E1', name: 'A', status: 'active', basicSalary: 40000, joinDate: '2024-01-01', paygrade: 'P2' },
    { _id: 'E2', name: 'B', status: 'active', basicSalary: 90000, joinDate: '2024-01-01', paygrade: 'P4' },
    { _id: 'E3', name: 'C', status: 'inactive', basicSalary: 40000, paygrade: 'P2' },
    { _id: 'E4', name: 'D', status: 'active', basicSalary: 0 },
  ]
  const wrote = (f: FakeAdapter) => f.calls.filter((c) => c.op === 'set' && c.collection === 'loan_limits')
  it('writes each active person once, nothing for the inactive, and nothing again when nothing changed', async () => {
    const f = new FakeAdapter({ loan_limits: {} })
    const s = new ScopedStore(f, owner)
    expect(await syncLoanLimits(s, rows, pol, 'Afnan')).toBe(3)
    expect(wrote(f).map((c) => c.id).sort()).toEqual(['E1', 'E2', 'E4'])
    for (const c of wrote(f)) expect(Object.keys(c.data!).sort()).toEqual([...LOAN_LIMIT_KEYS].sort())
    expect(await syncLoanLimits(s, rows, pol, 'Afnan')).toBe(0)
    expect(wrote(f).length).toBe(3)
  })
  it('rewrites only the people whose figures moved (a salary or a policy change), and leaves every other document alone', async () => {
    const f = new FakeAdapter({ loan_limits: { E9: { employeeId: 'E9', note: 'leave me' } } })
    const s = new ScopedStore(f, owner)
    await syncLoanLimits(s, rows, pol, 'Afnan')
    const before = wrote(f).length
    expect(await syncLoanLimits(s, [{ ...rows[0], basicSalary: 50000 }, rows[1]], pol, 'Afnan')).toBe(1)
    expect(wrote(f).length).toBe(before + 1)
    expect(await syncLoanLimits(s, rows.slice(0, 2), { loanRules: { oneActive: true, coolOffDays: 30, interestPct: 5 } }, 'Afnan')).toBe(2)
    expect(await f.get('loan_limits', 'E9')).toMatchObject({ note: 'leave me' })
  })
  it('a refusal (rules not published) stops it quietly: no throw, nothing counted', async () => {
    const f = new FakeAdapter({ loan_limits: {} })
    f.denyWrite.add('loan_limits')
    expect(await syncLoanLimits(new ScopedStore(f, owner), rows, pol, 'Afnan')).toBe(0)
    const g = new FakeAdapter({})
    g.denyRead.add('loan_limits')
    expect(await syncLoanLimits(new ScopedStore(g, owner), rows, pol, 'Afnan')).toBe(0)
    expect(wrote(g).length).toBe(0)
  })
  it('the read-only account and a worker write nothing', async () => {
    const f = new FakeAdapter({ loan_limits: {} })
    expect(await syncLoanLimits(new ScopedStore(f, { ...owner, readOnly: true }), rows, pol, 'Afnan')).toBe(0)
    expect(await syncLoanLimits(new ScopedStore(f, { role: 'worker', uid: 'w', username: 'sara', empId: 'E1' }), rows, pol, 'Sara')).toBe(0)
    expect(wrote(f).length).toBe(0)
  })
  it('opening staff Loans as an owner fills in what is missing', async () => {
    const f = devFixtureAdapter({ p6: true })
    stores(f).get('loan_limits')!.delete('EMP-0042')
    await boot({ role: 'owner', path: '/loans', adapter: f })
    await settle()
    expect(stores(f).get('loan_limits')!.get('EMP-0042')).toMatchObject({ employeeId: 'EMP-0042', ok: true })
    expect(Object.keys(stores(f).get('loan_limits')!.get('EMP-0042')!).sort()).toEqual([...LOAN_LIMIT_KEYS].sort())
  })
  it('saving the loan rules (interest) or the loan table in Policy rewrites every active person\'s limit', async () => {
    const f = devFixtureAdapter({ p6: true })
    await boot({ role: 'owner', path: '/policy', adapter: f })
    await settle()
    expect((stores(f).get('loan_limits')!.get('EMP-0042') as Record<string, unknown>).interestPct).toBe(0)
    const r = await useDefsStore().saveEngineKey('loanRules', { oneActive: true, coolOffDays: 30, interestPct: 5 }, 'Test')
    expect(r.ok).toBe(true)
    await settle()
    for (const id of ['EMP-0042', 'EMP-0043']) expect((stores(f).get('loan_limits')!.get(id) as Record<string, unknown>).interestPct).toBe(5)
  })
  it('opening staff Loans as a manager does the same', async () => {
    const f = devFixtureAdapter({ p6: true })
    stores(f).get('loan_limits')!.delete('EMP-0042')
    await boot({ role: 'manager', path: '/loans', adapter: f })
    await settle()
    expect(stores(f).get('loan_limits')!.has('EMP-0042')).toBe(true)
  })
})


describe('builders: what a worker sends and what HR writes', () => {
  const me = { id: 'E1', name: 'Sara Ahmed', username: 'Sara' }
  it('parseWish: empty is 0, commas and spaces are fine, anything else is refused in plain words', () => {
    expect(parseWish('', 100)).toEqual({ ok: true, value: 0 })
    expect(parseWish(' 40,000 ', WISH_MAX_LOAN)).toEqual({ ok: true, value: 40000 })
    for (const bad of ['5k', '10.5', '-5', 'lots', '1e3']) expect(parseWish(bad, WISH_MAX_LOAN)).toMatchObject({ ok: false, error: 'Use whole rupees, or leave this empty.' })
    expect(parseWish('101', 100).ok).toBe(false)
  })
  it('buildLoanRequest: exactly the 7 keys, the doc id is employee id + requestedAt, login lower-cased', () => {
    const b = buildLoanRequest(me, { reason: '  Roof   repair at home ', wish: '40,000', months: 6, amount: 1 } as never, 1700000000000)
    if ('error' in b) throw new Error(b.error)
    expect(b.id).toBe('E1_1700000000000')
    expect(b.data).toEqual({ employeeId: 'E1', employeeName: 'Sara Ahmed', reason: 'Roof repair at home', wishAmount: 40000, requestedBy: 'sara', requestedAt: 1700000000000, status: 'pending' })
    expect(buildLoanRequest(me, { reason: 'abcd' }, 1)).toMatchObject({ field: 'reason' })
    expect(buildLoanRequest(me, { reason: 'Roof repair', wish: 'x' }, 1)).toMatchObject({ field: 'wish' })
  })
  it('loanDecisionPatch: an approval carries both figures; a decline needs a note and carries none', () => {
    expect(loanDecisionPatch({ approve: true, amount: 30000, months: 6, note: ' ok ' }, 'mustafa', 5)).toEqual({ patch: { status: 'approved', decidedBy: 'mustafa', decidedAt: 5, decisionNote: 'ok', approvedAmount: 30000, approvedMonths: 6 } })
    expect(loanDecisionPatch({ approve: false, note: 'Not now' }, 'afnan', 5)).toEqual({ patch: { status: 'declined', decidedBy: 'afnan', decidedAt: 5, decisionNote: 'Not now' } })
    expect(loanDecisionPatch({ approve: false, note: '  ' }, 'afnan', 5)).toHaveProperty('error')
    expect(loanDecisionPatch({ approve: true, amount: 0, months: 6, note: '' }, 'afnan', 5)).toHaveProperty('error')
    expect(loanDecisionPatch({ approve: true, amount: 100, months: 0, note: '' }, 'afnan', 5)).toHaveProperty('error')
  })
  it('card words: Sent, With HR, Approved (amount, months, monthly cut), Not approved (note); an older advance falls back to its amount', () => {
    const r = { _id: 'x', employeeId: 'E1', reason: 'Roof', wishAmount: 40000, requestedAt: 1, status: 'pending' as const }
    expect(loanCardView(r, true)).toMatchObject({ pill: 'Sent', big: 'Asked for Rs 40,000' })
    expect(loanCardView({ ...r, wishAmount: 0 })).toMatchObject({ pill: 'With HR', big: 'No amount given' })
    expect(loanCardView({ ...r, status: 'approved', approvedAmount: 30000, approvedMonths: 6, decisionNote: 'Approved for 6 months.' })).toMatchObject({ pill: 'Approved', big: 'Rs 30,000 approved', takenText: 'Rs 5,000 a month for 6 months', note: 'Approved for 6 months.' })
    expect(loanCardView({ ...r, status: 'declined', decisionNote: 'Ask again later.' })).toMatchObject({ pill: 'Not approved', note: 'Ask again later.' })
    expect(takenFromPay(4000, 2)).toBe('Rs 2,000 a month for 2 months')
    expect(advanceCardView({ status: 'pending', amount: 5000, requestedAt: 1 })).toMatchObject({ big: 'Asked for Rs 5,000' })
    expect(advanceCardView({ status: 'approved', amount: 4000, wishAmount: 5000, monthDeductionPlan: 2, hrNote: 'Fine' })).toMatchObject({ big: 'Rs 4,000 approved', takenText: 'Rs 2,000 a month for 2 months', note: 'Fine' })
    expect(advanceCardView({ status: 'rejected', amount: 0, wishAmount: 5000, rejectionReason: 'After the 5th.' })).toMatchObject({ pill: 'Not approved', note: 'After the 5th.' })
  })
})

describe('the store layer: what a worker may write', () => {
  const sara: Actor = { role: 'worker', uid: 'w1', username: 'sara', empId: 'E1', email: 'sara@groovy.op' }
  const doc = (over: Record<string, unknown> = {}) => ({ employeeId: 'E1', employeeName: 'Sara', reason: 'School fees', wishAmount: 8000, requestedBy: 'sara', requestedAt: 1700000000000, status: 'pending', ...over })
  it('createOwnDoc writes loan_requests/{employee id}_{requestedAt} and nothing else', async () => {
    const f = new FakeAdapter({ employees: { E1: { username: 'sara' } } })
    expect(await new ScopedStore(f, sara).createOwnDoc('Loan Request', doc())).toBe('E1_1700000000000')
    expect(f.calls.filter((c) => c.op === 'set').map((c) => [c.collection, c.id])).toEqual([['loan_requests', 'E1_1700000000000']])
  })
  it.each([
    ['another person\'s id', { employeeId: 'E2' }],
    ['an extra key', { role: 'owner' }],
    ['a decided amount', { approvedAmount: 5 }],
    ['someone else\'s name', { requestedBy: 'omar' }],
    ['already approved', { status: 'approved' }],
  ])('refuses %s before anything is sent', async (_n, over) => {
    const f = new FakeAdapter({})
    await expect(new ScopedStore(f, sara).createOwnDoc('Loan Request', doc(over))).rejects.toThrow()
    expect(f.calls.filter((c) => c.op === 'set')).toEqual([])
  })
  it('a worker may not create through the auto-id path, may not update, and staff may not use the own-id path', async () => {
    const f = new FakeAdapter({})
    await expect(new ScopedStore(f, sara).createDoc('Loan Request', doc())).rejects.toThrow(/not creatable/)
    await expect(new ScopedStore(f, sara).updateStaff('Loan Request', 'E1_1', { status: 'approved' })).rejects.toThrow()
    await expect(new ScopedStore(f, { role: 'owner', uid: 'u', username: 'afnan', empId: null }).createOwnDoc('Loan Request', doc())).rejects.toThrow(/only a worker/)
  })
  it('staff patch only the decision keys', async () => {
    const f = new FakeAdapter({ loan_requests: { r1: doc() } })
    const s = new ScopedStore(f, { role: 'owner', uid: 'u', username: 'afnan', empId: null })
    await expect(s.updateStaff('Loan Request', 'r1', { reason: 'changed' })).rejects.toThrow(/not patchable/)
    await s.updateStaff('Loan Request', 'r1', { status: 'declined', decidedBy: 'afnan', decidedAt: 9, decisionNote: 'No' })
    expect(f.peek('loan_requests', 'r1')).toMatchObject({ status: 'declined', reason: 'School fees' })
  })
})

describe('the worker loan screen', () => {
  const open = async (loan = '', f?: ReturnType<typeof devFixtureAdapter>) => {
    window.history.replaceState({}, '', loan ? `/?devloan=${loan}` : '/') // the fixture reads ?devloan= when it is built, so build it AFTER this
    const adapter = f ?? devFixtureAdapter({ p6: true })
    await boot({ role: 'worker', path: '/loans', adapter })
    await settle()
    return adapter
  }
  const askTab = async () => click('[data-testid=tab-ask]')
  it('Ask for a loan: three plain steps, an optional wish, no limit, grade, months or offer anywhere, no em dash', async () => {
    await open()
    expect(q('[data-testid=my-loan-none]')).not.toBeNull()
    await askTab()
    const t = document.body.textContent || ''
    expect(q('[data-testid=loan-apply]')).not.toBeNull()
    expect(t).toContain('HR decides the amount and the number of months.')
    expect(t).toContain('2 to 3 working days')
    expect(t).toContain('This is only a wish.')
    expect(t).toContain('Nothing sent yet')
    expect(t).not.toMatch(/You can ask for|grade|P[1-5]\b|installment cap|Pay it back over|\u2014|Mustafa|Afnan|Ammar/i)
    expect(qa('.ls-chip, [data-m]')).toHaveLength(0)
  })
  it('sends a reason and a wish: the stored document has exactly the 7 keys, the worker sees Sent, the form closes, and it is still there after a reload', async () => {
    const f = devFixtureAdapter({ p6: true })
    await open('', f)
    await askTab()
    await setv('#ls-why', 'Roof repair at home')
    await setv('#ls-amt', '40,000')
    await click('[data-testid=loan-send]')
    const docs = [...stores(f).get('loan_requests')!.entries()].filter(([, d]) => d.employeeId === 'EMP-0042')
    expect(docs).toHaveLength(1)
    const [id, d] = docs[0]
    expect(id).toBe(`EMP-0042_${d.requestedAt}`)
    expect(Object.keys(d).sort()).toEqual(['employeeId', 'employeeName', 'reason', 'requestedAt', 'requestedBy', 'status', 'wishAmount'])
    expect(d).toMatchObject({ status: 'pending', wishAmount: 40000, reason: 'Roof repair at home', requestedBy: 'dev-worker' })
    expect(stores(f).get('loans')!.size).toBe(stores(devFixtureAdapter({ p6: true })).get('loans')!.size) // nothing lands in loans
    expect(q('[data-testid=loan-sent-note]')!.textContent).toContain('Request sent to HR')
    expect(q('[data-testid=loan-pending]')).not.toBeNull()
    expect(q('[data-testid=loan-apply]')).toBeNull()
    expect(q('[data-testid=req-status]')!.textContent).toBe('Sent')
    await open('', f) // reload
    await askTab()
    expect(q('[data-testid=loan-pending]')!.textContent).toContain('form is closed')
    expect(q('[data-testid=req-status]')!.textContent).toBe('With HR')
    expect(document.body.textContent).toContain('Asked for Rs 40,000')
  })
  it('the wish may stay empty ("No amount given"); a short reason and a bad wish are told in place and nothing is written', async () => {
    const f = devFixtureAdapter({ p6: true })
    await open('', f)
    await askTab()
    await setv('#ls-why', 'abc')
    await setv('#ls-amt', '5k')
    await click('[data-testid=loan-send]')
    expect(q('[data-testid=loan-reason-err]')!.textContent).toMatch(/at least 5 characters/)
    expect([...stores(f).get('loan_requests')!.values()].filter((d) => d.employeeId === 'EMP-0042')).toHaveLength(0)
    await setv('#ls-why', 'Wedding in the family')
    await click('[data-testid=loan-send]')
    expect(q('[data-testid=loan-wish-err]')!.textContent).toBe('Use whole rupees, or leave this empty.')
    await setv('#ls-amt', '')
    await click('[data-testid=loan-send]')
    expect(document.body.textContent).toContain('No amount given')
    expect([...stores(f).get('loan_requests')!.values()].find((d) => d.employeeId === 'EMP-0042')).toMatchObject({ wishAmount: 0 })
  })
  it('with the rules refusing the create, the worker is told in plain words and nothing is shown as sent', async () => {
    const f = devFixtureAdapter({ p6: true })
    f.denyWrite.add('loan_requests')
    await open('', f)
    await askTab()
    await setv('#ls-why', 'Roof repair at home')
    await click('[data-testid=loan-send]')
    expect(q('[data-testid=loan-err]')!.textContent).toContain('HR has not switched requests on for your login yet. Tell HR.')
    expect(q('[data-testid=loan-sent-note]')).toBeNull()
    expect(q('[data-testid=loan-apply]')).not.toBeNull()
    expect(document.body.textContent).not.toMatch(/rules update|new rules|permission/i)
  })
  it('already with HR: the form is closed and the request is listed', async () => {
    await open('pending')
    await askTab()
    expect(q('[data-testid=loan-pending]')).not.toBeNull()
    expect(q('[data-testid=loan-apply]')).toBeNull()
    expect(q('[data-testid=req-status]')!.textContent).toBe('With HR')
  })
  it('not approved: the note from HR is shown and the form is open again', async () => {
    await open('rejected')
    await askTab()
    expect(q('[data-testid=req-status]')!.textContent).toBe('Not approved')
    expect(document.body.textContent).toContain('Please ask again next month.')
    expect(q('[data-testid=loan-apply]')).not.toBeNull()
  })
  it('approved: what HR decided, the monthly cut and the note, on My loan', async () => {
    await open('approved')
    const t = q('[data-testid=my-loan-request]')!.textContent!
    expect(t).toContain('Rs 24,000 approved')
    expect(t).toContain('Rs 4,000 a month for 6 months')
    expect(t).toContain('Approved for 6 months.')
    expect(q('[data-testid=my-loan-status]')!.textContent).toBe('Approved')
  })
  it('a running loan does not block asking; the screen says so in one line', async () => {
    const f = devFixtureAdapter({ p6: true })
    stores(f).get('loans')!.set('mine', { employeeId: 'EMP-0042', employeeName: 'Sara Ahmed', status: 'active', totalAmount: 12000, remainingBalance: 9000, monthlyDeduction: 3000, totalMonths: 4, paymentHistory: [] })
    await open('', f)
    expect(q('[data-testid=my-loan-left]')!.textContent).toMatch(/9,000/)
    await askTab()
    expect(q('[data-testid=loan-running-note]')!.textContent).toContain('You can still ask')
    expect(q('[data-testid=loan-apply]')).not.toBeNull()
  })
  it('the rules refusing the list: a calm card, no list, no developer words', async () => {
    await open('denied')
    expect(q('[data-testid=loans-denied]')).not.toBeNull()
    expect(document.body.textContent).not.toMatch(/rules update|new rules/i)
  })
})

describe('HR: requests from workers', () => {
  const asOwner = async (f?: ReturnType<typeof devFixtureAdapter>) => {
    window.history.replaceState({}, '', '/')
    const a = f ?? devFixtureAdapter({ p6: true })
    await boot({ role: 'owner', user: 'afnan', path: '/loans', adapter: a })
    await settle()
    return a
  }
  const asMustafa = async (f?: ReturnType<typeof devFixtureAdapter>) => {
    window.history.replaceState({}, '', '/')
    const a = f ?? devFixtureAdapter({ p6: true })
    await boot({ role: 'manager', user: 'mustafa', path: '/loans', adapter: a })
    await settle()
    return a
  }
  const waiting = (f: ReturnType<typeof devFixtureAdapter>) => [...stores(f).get('loan_requests')!.entries()].filter(([, d]) => d.status === 'pending')
  it('the strip lists waiting requests with the wish and a Decide button; a manager who is not Mustafa sees no strip', async () => {
    await asOwner()
    expect(q('[data-testid=wish-strip]')!.textContent).toContain('Requests from workers')
    expect(q('[data-testid=wish-count]')!.textContent).toBe('1 waiting')
    expect(q('[data-testid=wish-strip]')!.textContent).toMatch(/Wish\s*Rs 40,000/)
    await boot({ role: 'manager', user: 'arfat', path: '/loans', adapter: devFixtureAdapter({ p6: true }) })
    await settle()
    expect(q('[data-testid=wish-strip]')).toBeNull()
  })
  it('Decide opens the dialog with the wish prefilled; Decline needs a note, then the worker reads it', async () => {
    const f = await asOwner()
    await click('[data-wish] [data-act=decide]')
    expect((q('[data-testid=decide-amount]') as HTMLInputElement).value).toBe('40000')
    expect(q('[data-testid=decide-reason]')!.textContent).toContain('Roof repair at home')
    await click('[data-testid=decide-decline]')
    expect(q('[data-testid=decide-note]')!.tagName).toBe('TEXTAREA')
    await click('[data-testid=decide-decline]')
    expect(q('[data-testid=dlg-error]')!.textContent).toMatch(/note is needed/i)
    expect(waiting(f)).toHaveLength(1)
    await setv('[data-testid=decide-note]', 'Please ask again after your current loan is cleared.')
    await click('[data-testid=decide-decline]')
    expect(waiting(f)).toHaveLength(0)
    const d = [...stores(f).get('loan_requests')!.values()].find((x) => x.employeeId === 'EMP-0043')!
    expect(d).toMatchObject({ status: 'declined', decidedBy: 'afnan', decisionNote: 'Please ask again after your current loan is cleared.' })
    expect(Object.keys(d).sort()).toEqual(['decidedAt', 'decidedBy', 'decisionNote', 'employeeId', 'employeeName', 'reason', 'requestedAt', 'requestedBy', 'status', 'wishAmount'])
    expect(q('[data-testid=wish-strip]')).toBeNull()
  })
  it('an owner approves: the loan is made, the request is marked approved with the amount and months HR chose', async () => {
    const f = await asOwner()
    const loansBefore = stores(f).get('loans')!.size
    await click('[data-wish] [data-act=decide]')
    await setv('[data-testid=decide-amount]', '30000')
    await click('[data-m="6"]')
    expect(q('[data-testid=decide-preview]')!.textContent).toMatch(/Rs 5,000 for 6 months/)
    expect(q('[data-testid=decide-staffinfo]')!.textContent).toMatch(/Staff only: grade/)
    expect((q('[data-testid=decide-go]') as HTMLButtonElement).disabled).toBe(true) // this fixture person is not eligible: an owner needs an override reason
    await setv('[data-testid=decide-override]', 'Owner agreed in person')
    await setv('[data-testid=decide-note]', 'Approved for 6 months.')
    await click('[data-testid=decide-go]')
    const d = [...stores(f).get('loan_requests')!.values()].find((x) => x.employeeId === 'EMP-0043')!
    expect(d).toMatchObject({ status: 'approved', approvedAmount: 30000, approvedMonths: 6, decisionNote: 'Approved for 6 months.', decidedBy: 'afnan' })
    expect(stores(f).get('loans')!.size).toBe(loansBefore + 1)
  })
  it('Mustafa approves a person who is not eligible: the loan is made as a pending request for an owner (he cannot override), and the worker request is marked approved', async () => {
    const f = await asMustafa()
    const before = [...stores(f).get('loans')!.keys()]
    await click('[data-wish] [data-act=decide]')
    await setv('[data-testid=decide-amount]', '20000')
    await click('[data-m="4"]')
    await setv('[data-testid=decide-note]', 'Checked with the owner')
    await click('[data-testid=decide-go]')
    const d = [...stores(f).get('loan_requests')!.values()].find((x) => x.employeeId === 'EMP-0043')!
    expect(d).toMatchObject({ status: 'approved', approvedAmount: 20000, approvedMonths: 4, decidedBy: 'mustafa' })
    const made = [...stores(f).get('loans')!.entries()].filter(([id]) => !before.includes(id))
    expect(made).toHaveLength(1)
    expect(made[0][1]).toMatchObject({ employeeId: 'EMP-0043', status: 'pending', principal: 20000, calcMonths: 4 })
  })
  it('a refused decision write leaves the request waiting and says so', async () => {
    const f = devFixtureAdapter({ p6: true })
    f.denyWrite.add('loan_requests')
    await asOwner(f)
    await click('[data-wish] [data-act=decide]')
    await setv('[data-testid=decide-note]', 'x')
    await click('[data-testid=decide-decline]')
    await setv('[data-testid=decide-note]', 'Not now')
    await click('[data-testid=decide-decline]')
    expect(q('[data-testid=dlg-error]')).not.toBeNull()
    expect(waiting(f)).toHaveLength(1)
  })
  it('the store refuses a second decision on a request that is already decided', async () => {
    const f = await asOwner()
    const ls = useLoansStore()
    const id = [...stores(f).get('loan_requests')!.keys()][0]
    expect((await ls.declineWish(id, 'No')).ok).toBe(true)
    expect((await ls.decideWish(id, { amount: 1000, months: 3, note: '' })).ok).toBe(false)
  })
  const wishId = (f: ReturnType<typeof devFixtureAdapter>) => [...stores(f).get('loan_requests')!.keys()][0]
  const newLoans = (f: ReturnType<typeof devFixtureAdapter>, before: string[]) => [...stores(f).get('loans')!.entries()].filter(([i]) => !before.includes(i))
  it('the loan made from a worker request carries fromRequestId (the loan_requests doc id), for an owner and for Mustafa', async () => {
    const f = await asOwner()
    const before = [...stores(f).get('loans')!.keys()]
    const id = wishId(f)
    const r = await useLoansStore().decideWish(id, { amount: 30000, months: 6, note: 'ok', override: 'Owner agreed' })
    expect(r.ok).toBe(true)
    const made = newLoans(f, before)
    expect(made).toHaveLength(1)
    expect(made[0][1]).toMatchObject({ employeeId: 'EMP-0043', status: 'active', fromRequestId: id })
  })
  it('Mustafa\'s pending loan carries fromRequestId too', async () => {
    const f = await asMustafa()
    const before = [...stores(f).get('loans')!.keys()]
    const id = wishId(f)
    expect((await useLoansStore().decideWish(id, { amount: 20000, months: 4, note: 'ok' })).ok).toBe(true)
    expect(newLoans(f, before)[0][1]).toMatchObject({ status: 'pending', fromRequestId: id })
  })
  it('a second approval of the same request makes no second loan, it only marks the request approved', async () => {
    const f = devFixtureAdapter({ p6: true })
    f.denyWrite.add('loan_requests')
    await asOwner(f)
    const ls = useLoansStore()
    const before = [...stores(f).get('loans')!.keys()]
    const id = wishId(f)
    const first = await ls.decideWish(id, { amount: 30000, months: 6, note: 'ok', override: 'Owner agreed' })
    expect(first.ok).toBe(false) // the loan was made, the mark was refused
    expect(newLoans(f, before)).toHaveLength(1)
    f.denyWrite.delete('loan_requests')
    const again = await ls.decideWish(id, { amount: 30000, months: 6, note: 'ok', override: 'Owner agreed' })
    expect(again.ok).toBe(true)
    expect(newLoans(f, before)).toHaveLength(1)
    expect(stores(f).get('loan_requests')!.get(id)).toMatchObject({ status: 'approved', approvedAmount: 30000, approvedMonths: 6 })
  })
  it('a direct loan (no worker request) has no fromRequestId', async () => {
    const f = await asOwner()
    const before = [...stores(f).get('loans')!.keys()]
    const r = await useLoansStore().approve({ employeeId: 'EMP-0043', amount: 30000, months: 6, reason: 'x', override: 'Owner agreed' })
    expect(r.ok).toBe(true)
    const made = newLoans(f, before)
    expect(made).toHaveLength(1)
    expect('fromRequestId' in made[0][1]).toBe(false)
  })
})
