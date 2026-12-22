// Apply for loan (worker), the loan_requests / loan_limits design: the one figure from the person's own loan_limits document, the months and their monthly cut, "No loan available right now" with no reason,
// a pending request with Cancel, the exact document a request writes (checked against a copy of the rules in hrm-portal/rules/loan_requests.rules.txt), and the writer of loan_limits. Fake people only.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { FakeAdapter } from '@/data/fakeAdapter'
import { ScopedStore } from '@/data/scope'
import type { Actor } from '@/data/types'
import { loanOffer, loanMonthlyCut, loanRequestDoc, reasonOk, type LoanLimitDoc, type LoanOfferInput } from '@/logic/loanOffer'
import { loanLimitOf, loanLimitSame, loanInterest, LOAN_LIMIT_KEYS } from '@/logic/loanLimit'
import { ppolLoanLimits, ppolLoanPlan, ppolPolicy } from '@/logic/ppol'
import { syncLoanLimits } from '@/stores/loanLimits'
import { useDefsStore } from '@/stores/policy'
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

const lim = (over: Partial<LoanLimitDoc> = {}): LoanLimitDoc => ({ employeeId: 'E1', grade: 'P2', ok: true, maxAmount: 80000, maxMonths: 9, cap: 16000, interestPct: 0, basisAmount: 40000, basisKind: 'salary', ...over })
const input = (over: Partial<LoanOfferInput> = {}): LoanOfferInput => ({ limit: lim(), balance: 0, loans: [], ...over })

describe('the figure and the months, from loan_limits', () => {
  it('offers maxAmount as one whole-rupee figure, months from the fewest the cap allows to maxMonths, and the monthly cut', () => {
    const i = input()
    const o = loanOffer(i)!
    expect(o.amount).toBe(80000)
    expect(o.months).toEqual([5, 6, 7, 8, 9]) // 80,000 under a 16,000 cap needs 5 months at least
    expect(loanMonthlyCut(i, o, 8)).toBe(10000)
    expect(loanMonthlyCut(i, o, 5)).toBe(16000)
    expect(loanMonthlyCut(i, o, 3)).toBeNull()
    expect(loanMonthlyCut(i, o, 10)).toBeNull()
  })
  it('the monthly cut rounds up so the loan clears inside the months', () => {
    const i = input({ limit: lim({ maxAmount: 74000, cap: 15111, maxMonths: 12 }) })
    const o = loanOffer(i)!
    const m = o.months[Math.floor(o.months.length / 2)]
    const cut = loanMonthlyCut(i, o, m)!
    expect(cut * m).toBeGreaterThanOrEqual(o.amount)
    expect(cut * (m - 1)).toBeLessThan(o.amount)
    expect(o.amount % m).not.toBe(0)
    for (const x of o.months) expect(loanMonthlyCut(i, o, x)!).toBeLessThanOrEqual(15111)
  })
  it('keeps the track at 12 months', () => {
    const o = loanOffer(input({ limit: lim({ maxAmount: 300000, maxMonths: 36, cap: 40000 }) }))!
    expect(Math.max(...o.months)).toBe(12)
  })
  it('lowers the figure when the monthly cap cannot carry maxAmount over maxMonths', () => {
    const o = loanOffer(input({ limit: lim({ maxAmount: 120000, maxMonths: 3 }) }))!
    expect(o.amount).toBe(48000) // 3 months x 16,000, kept to a round hundred
    expect(o.months).toEqual([3])
  })
  it('interest is part of what must fit: the figure shrinks and the cut includes it', () => {
    const i = input({ limit: lim({ maxAmount: 100000, maxMonths: 5, cap: 20000, interestPct: 10 }) })
    const o = loanOffer(i)!
    expect(o.amount).toBeLessThan(100000)
    expect(loanMonthlyCut(i, o, 5)!).toBeLessThanOrEqual(20000)
    expect(loanMonthlyCut(i, o, 5)).toBe(Math.ceil((o.amount + loanInterest(o.amount, 10)) / 5))
  })
})

describe('no loan available (no reason is ever given)', () => {
  it.each([
    ['no document', { limit: null }],
    ['ok:false', { limit: lim({ ok: false, maxAmount: 0, maxMonths: 0, cap: 0 }) }],
    ['a running loan on the employee record', { balance: 5000 }],
    ['an active loan', { loans: [{ _id: 'l', status: 'active' }] }],
    ['a paused loan', { loans: [{ _id: 'l', status: 'paused' }] }],
    ['a loan waiting for approval', { loans: [{ _id: 'l', status: 'pending' }] }],
    ['no months', { limit: lim({ maxMonths: 0 }) }],
    ['no cap', { limit: lim({ cap: 0 }) }],
    ['no amount', { limit: lim({ maxAmount: 0 }) }],
  ] as Array<[string, Partial<LoanOfferInput>]>)('%s: no offer', (_n, over) => {
    expect(loanOffer(input(over))).toBeNull()
  })
  it('a rejected or completed loan does not block', () => {
    expect(loanOffer(input({ loans: [{ _id: 'l', status: 'rejected' }, { _id: 'm', status: 'completed' }] }))).not.toBeNull()
  })
  it('the reason needs 5 characters once spaces are collapsed', () => {
    expect(reasonOk('abcd')).toBe(false)
    expect(reasonOk('  ab   c  ')).toBe(false)
    expect(reasonOk('fees!')).toBe(true)
  })
})

describe('the interest rounding matches the staff plan and the rules bound', () => {
  it.each([0, 1, 1.5, 2.5, 7.3, 10, 12.5, 33.3, 100])('interestPct %s', (pct) => {
    const pol = { loanRules: { oneActive: true, coolOffDays: 30, interestPct: pct } }
    const emp = { _id: 'E1', name: 'T', status: 'active', basicSalary: 40000, joinDate: '2024-01-01' }
    for (const p of [1, 99, 1000, 12345, 80000, 99999]) {
      const mine = loanInterest(p, pct)
      expect(Math.abs(mine * 100 - p * pct)).toBeLessThanOrEqual(50) // the rules: within 0.5 rupee
      if (pct <= 12.5) {
        const plan = ppolLoanPlan(emp, p, 6, ppolPolicy(pol), { today: '2026-12-22', loans: [], joinDateProvisional: false })
        expect(mine).toBe(plan.interestAmount)
      }
    }
  })
})

// a copy of lnReqOk (rules/loan_requests.rules.txt) for what the portal can check without a server
const REQ_KEYS = ['id', 'requestNote', 'employeeId', 'employeeName', 'startMonth', 'endMonth', 'reason', 'approvedBy', 'approvedAt', 'status', 'paidVia', 'paidOn', 'remainingBalance', 'paymentHistory', 'notes', 'eligibility', 'override', 'requestedBy', 'requestedByName', 'requestedAt', 'createdVia', 'calcInstallment', 'calcMonths', 'gradeAtApproval', 'principal', 'interestAmount', 'totalAmount', 'monthlyDeduction', 'totalMonths', 'basisAmount', 'basisKind']
const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x)
function rulesWhy(n: Record<string, unknown>, id: string, l: Record<string, unknown>, e: Record<string, unknown>, user: string, now: number): string {
  const no = (c: boolean, w: string) => (c ? '' : w)
  const bad = Object.keys(n).find((k) => !REQ_KEYS.includes(k))
  if (bad) return 'key ' + bad
  const P = n.principal as number, M = n.calcMonths as number, pct = l.interestPct as number
  return [
    no(n.employeeId === id, 'employeeId'),
    no(e.status !== 'inactive' && (e.loanBalance ?? 0) === 0, 'employee'),
    no(l.ok === true && n.gradeAtApproval === l.grade && n.basisAmount === l.basisAmount, 'limit'),
    no(isInt(P) && P > 0 && P <= (l.maxAmount as number), 'principal'),
    no(isInt(M) && M >= 1 && M <= 60 && M <= (l.maxMonths as number) && n.totalMonths === M, 'months'),
    no(isInt(n.calcInstallment) && (n.calcInstallment as number) > 0 && (n.calcInstallment as number) <= (l.cap as number) && n.monthlyDeduction === n.calcInstallment, 'installment'),
    no(isInt(n.interestAmount) && (n.interestAmount as number) >= 0 && Math.abs((n.interestAmount as number) * 100 - P * pct) <= 50, 'interest'),
    no(n.totalAmount === P + (n.interestAmount as number) && n.remainingBalance === n.totalAmount, 'total'),
    no(n.requestedBy === user && typeof n.requestedByName === 'string', 'requestedBy'),
    no(n.status === 'pending' && n.approvedBy === '' && (n.approvedAt ?? null) === null && (n.override ?? null) === null && n.createdVia === 'policy', 'status'),
    no(typeof n.reason === 'string' && n.reason.length >= 5 && n.reason.length <= 300, 'reason'),
    no(typeof n.employeeName === 'string' && n.employeeName.length <= 80, 'name'),
    no(Array.isArray(n.paymentHistory) && n.paymentHistory.length === 0 && ['startMonth', 'endMonth', 'paidVia', 'paidOn', 'notes'].every((k) => n[k] === ''), 'blanks'),
    no(n.id === 'req-' + id, 'id'),
    no(isInt(n.requestedAt) && Math.abs((n.requestedAt as number) - now) <= 300000, 'requestedAt'),
  ].find(Boolean) || ''
}

describe('what a request writes (loan_requests/{employee id})', () => {
  const make = (limit: LoanLimitDoc, months: number, extra: Partial<Parameters<typeof loanRequestDoc>[0]> = {}) => {
    const offer = loanOffer({ limit, balance: 0, loans: [] })!
    return loanRequestDoc({ empId: 'E1', empName: 'Test Person', limit, offer, months, reason: '  School   fees ', user: 'Sara', userName: 'Sara Ahmed', now: 1000, ...extra })
  }
  it('carries exactly the documented keys and values', () => {
    const d = make(lim(), 8)
    expect(Object.keys(d).sort()).toEqual(REQ_KEYS.filter((k) => k !== 'requestNote').sort()) // requestNote is optional and not sent
    expect(d).toMatchObject({ id: 'req-E1', employeeId: 'E1', employeeName: 'Test Person', status: 'pending', approvedBy: '', approvedAt: null, override: null, paymentHistory: [], createdVia: 'policy', reason: 'School fees',
      requestedBy: 'sara', requestedByName: 'Sara Ahmed', requestedAt: 1000, principal: 80000, interestAmount: 0, totalAmount: 80000, remainingBalance: 80000, calcMonths: 8, totalMonths: 8, calcInstallment: 10000, monthlyDeduction: 10000, gradeAtApproval: 'P2', basisAmount: 40000, basisKind: 'salary' })
  })
  it.each([
    ['no interest', lim(), 5],
    ['the lowered figure', lim({ maxAmount: 120000, maxMonths: 3 }), 3],
    ['10% interest', lim({ maxAmount: 100000, maxMonths: 5, cap: 20000, interestPct: 10 }), 5],
    ['7.3% interest, odd figures', lim({ maxAmount: 77777, maxMonths: 12, cap: 9999, interestPct: 7.3 }), 12],
    ['the longest track', lim({ maxAmount: 300000, maxMonths: 36, cap: 40000 }), 12],
  ])('%s: every limit the rules check holds, for every month on offer', (_n, l, _m) => {
    const o = loanOffer({ limit: l, balance: 0, loans: [] })!
    for (const m of o.months) {
      const d = make(l, m)
      expect(rulesWhy(d, 'E1', l as Record<string, unknown>, { status: 'active', loanBalance: 0 }, 'sara', 1000), `months ${m}`).toBe('')
    }
  })
  it('the copy of the rules does refuse a document that breaks one (so the check above can fail)', () => {
    const l = lim()
    const good = make(l, 8)
    const e = { status: 'active', loanBalance: 0 }
    expect(rulesWhy({ ...good, principal: 80001 }, 'E1', l as Record<string, unknown>, e, 'sara', 1000)).not.toBe('')
    expect(rulesWhy({ ...good, calcMonths: 10, totalMonths: 10 }, 'E1', l as Record<string, unknown>, e, 'sara', 1000)).not.toBe('')
    expect(rulesWhy({ ...good, extra: 1 }, 'E1', l as Record<string, unknown>, e, 'sara', 1000)).not.toBe('')
    expect(rulesWhy(good, 'E1', l as Record<string, unknown>, { status: 'active', loanBalance: 1 }, 'sara', 1000)).not.toBe('')
  })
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

describe('the store layer: what a worker may write and delete', () => {
  const sara: Actor = { role: 'worker', uid: 'w1', username: 'sara', empId: 'E1', email: 'sara@groovy.op' }
  const l = lim()
  const doc = (over: Record<string, unknown> = {}) => ({ ...loanRequestDoc({ empId: 'E1', empName: 'Sara', limit: l, offer: loanOffer({ limit: l, balance: 0, loans: [] })!, months: 8, reason: 'School fees', user: 'sara', userName: 'Sara', now: Date.now() }), ...over })
  it('createOwnDoc writes loan_requests/{own employee id} and nothing else', async () => {
    const f = new FakeAdapter({ employees: { E1: { username: 'sara' } } })
    expect(await new ScopedStore(f, sara).createOwnDoc('Loan Request', doc())).toBe('E1')
    expect(f.calls.filter((c) => c.op === 'set').map((c) => [c.collection, c.id])).toEqual([['loan_requests', 'E1']])
  })
  it.each([
    ['another person\'s id', { employeeId: 'E2' }],
    ['an extra key', { role: 'owner' }],
    ['someone else\'s name', { requestedBy: 'omar' }],
    ['already approved', { status: 'active' }],
    ['an approval stamp', { approvedAt: 5 }],
  ])('refuses %s before anything is sent', async (_n, over) => {
    const f = new FakeAdapter({})
    await expect(new ScopedStore(f, sara).createOwnDoc('Loan Request', doc(over))).rejects.toThrow()
    expect(f.calls.filter((c) => c.op === 'set')).toEqual([])
  })
  it('a worker may not create through the auto-id path, and staff may not use the own-id path', async () => {
    const f = new FakeAdapter({})
    await expect(new ScopedStore(f, sara).createDoc('Loan Request', doc())).rejects.toThrow(/not creatable/)
    await expect(new ScopedStore(f, { role: 'owner', uid: 'u', username: 'afnan', empId: null }).createOwnDoc('Loan Request', doc())).rejects.toThrow(/only a worker/)
  })
  it('deleteOwnDoc removes only loan_requests/{own employee id}', async () => {
    const f = new FakeAdapter({ loan_requests: { E1: { employeeId: 'E1' }, E2: { employeeId: 'E2' } } })
    await new ScopedStore(f, sara).deleteOwnDoc('Loan Request')
    expect(f.calls.filter((c) => c.op === 'remove').map((c) => [c.collection, c.id])).toEqual([['loan_requests', 'E1']])
    expect(await f.get('loan_requests', 'E2')).not.toBeNull()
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
  const typeReason = async (v = 'School fees') => {
    const ta = q('[data-testid=loan-reason]') as HTMLTextAreaElement
    ta.value = v
    ta.dispatchEvent(new Event('input'))
    await settle(2)
  }
  const send = async () => {
    ;(q('[data-testid=loan-send]') as HTMLButtonElement).click()
    await settle(6)
  }
  const limitOf = (f: ReturnType<typeof devFixtureAdapter>) => stores(f).get('loan_limits')!.get('EMP-0042') as Record<string, unknown>
  it('two tabs; My loan first, with the empty state and a way to apply', async () => {
    await open()
    expect(qa('[role=tab]').map((t) => t.textContent)).toEqual(['My loan', 'Apply for loan'])
    expect(q('[data-testid=tab-my]')!.getAttribute('aria-selected')).toBe('true')
    expect(q('[data-testid=my-loans]')!.textContent).toMatch(/no loan/i)
    expect(q('[data-testid=loan-apply]')).toBeNull()
  })
  it('Apply tab: the figure is the limit\'s maxAmount, months with cuts, preview, none of the grade words, limits or explanation', async () => {
    const f = await open()
    await apply()
    const fig = q('[data-testid=loan-offer]')!.textContent!
    expect(fig).toMatch(/^Rs [\d,]+$/)
    const l = limitOf(f)
    const o = loanOffer({ limit: l as LoanLimitDoc, balance: 0, loans: [] })!
    expect(fig).toBe('Rs ' + o.amount.toLocaleString('en-US'))
    expect(qa('[data-testid=loan-months] .ls-chip').map((c) => c.dataset.m)).toEqual(o.months.map(String))
    expect(q('[data-testid=loan-preview]')!.textContent).toMatch(/comes off your pay each month/)
    const text = q('[data-testid=loan-apply]')!.textContent!
    expect(text).not.toMatch(/P[1-5]\b|grade|limit|multiple|salary|basic|policy|service|eligib|cap\b|interest/i)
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
    const sendBtn = q('[data-testid=loan-send]') as HTMLButtonElement
    expect(sendBtn.disabled).toBe(true)
    await typeReason('abcd')
    expect(sendBtn.disabled).toBe(true)
    await typeReason('Fees')
    expect(sendBtn.disabled).toBe(true)
    await typeReason('School fees')
    expect(sendBtn.disabled).toBe(false)
  })
  it('Send writes loan_requests/{own id} (and nothing to loans), the document is what the rules accept, and the screen says HR will review it', async () => {
    const f = await open()
    await apply()
    await typeReason()
    const before = Date.now()
    await send()
    expect(q('[data-testid=loan-pending]')!.textContent).toMatch(/Request sent\./)
    expect(q('[data-testid=loan-pending]')!.textContent).toMatch(/HR will review it\./)
    expect([...stores(f).get('loans')!.values()].filter((x) => x.employeeId === 'EMP-0042' && x.status === 'pending')).toHaveLength(0)
    const d = stores(f).get('loan_requests')!.get('EMP-0042')!
    expect([...stores(f).get('loan_requests')!.keys()]).toEqual(['EMP-0042'])
    expect(d).toMatchObject({ id: 'req-EMP-0042', employeeId: 'EMP-0042', status: 'pending', createdVia: 'policy', requestedBy: 'dev-worker', reason: 'School fees' })
    expect(rulesWhy(d, 'EMP-0042', limitOf(f), { status: 'active', loanBalance: 0 }, 'dev-worker', Date.now())).toBe('')
    expect(d.requestedAt as number).toBeGreaterThanOrEqual(before)
    // the sent months are the ones chosen, and the figure the one shown
    expect(d.principal).toBe(loanOffer({ limit: limitOf(f) as LoanLimitDoc, balance: 0, loans: [] })!.amount)
    // the owners are told
    expect([...(stores(f).get('hrm_notifications')?.values() || [])].filter((n) => n.type === 'loan_request').length).toBe(2)
    // My loan shows it waiting
    q('[data-testid=back-my]')!.click()
    await settle(2)
    expect(q('[data-testid=my-loan-status]')!.textContent).toBe('Waiting for approval')
    expect(q('[data-testid=loan-sent-note]')!.textContent).toMatch(/HR will review it/)
  })
  it('with the rules refusing the create, the worker is told, nothing is shown as sent', async () => {
    const f = devFixtureAdapter({ p6: true })
    f.denyWrite.add('loan_requests')
    await open(f)
    await apply()
    await typeReason()
    await send()
    expect(q('[data-testid=loan-pending]')).toBeNull()
    expect(q('[data-testid=loan-err]')!.textContent).toMatch(/Not sent: you do not have permission for this change\. Tell HR\./)
    expect(stores(f).get('loan_requests')!.size).toBe(0)
  })
  it('a request already waiting is shown as pending with Cancel request, and no form', async () => {
    const f = devFixtureAdapter({ p6: true })
    const l = limitOf(f)
    const offer = loanOffer({ limit: l as LoanLimitDoc, balance: 0, loans: [] })!
    stores(f).get('loan_requests')!.set('EMP-0042', loanRequestDoc({ empId: 'EMP-0042', empName: 'Sara Ahmed', limit: l as LoanLimitDoc, offer, months: offer.months[0], reason: 'Medical bill', user: 'dev-worker', userName: 'Sara', now: Date.now() }))
    await open(f)
    await apply()
    expect(q('[data-testid=loan-pending]')!.textContent).toMatch(/Your request is waiting\./)
    expect(q('[data-testid=loan-pending]')!.textContent).toMatch(/HR will review it\./)
    expect(q('[data-testid=loan-send]')).toBeNull()
    expect(q('[data-testid=loan-cancel]')!.textContent).toBe('Cancel request')
    // My loan shows it too, not as "no loan"
    q('[data-testid=tab-my]')!.click()
    await settle(2)
    expect(q('[data-testid=my-loan-status]')!.textContent).toBe('Waiting for approval')
    expect(q('[data-testid=my-loans]')!.textContent).not.toMatch(/You have no loan/)
  })
  it('Cancel request deletes the worker\'s own request and brings the form back', async () => {
    const f = await open()
    await apply()
    await typeReason()
    await send()
    expect(stores(f).get('loan_requests')!.has('EMP-0042')).toBe(true)
    ;(q('[data-testid=loan-cancel]') as HTMLButtonElement).click()
    await settle(4)
    expect(stores(f).get('loan_requests')!.has('EMP-0042')).toBe(false)
    expect(q('[data-testid=loan-pending]')).toBeNull()
    expect(q('[data-testid=loan-apply]')).not.toBeNull()
    expect(f.calls.filter((c) => c.op === 'remove').map((c) => [c.collection, c.id])).toEqual([['loan_requests', 'EMP-0042']])
  })
  it('a refused cancel says so and keeps the request showing', async () => {
    const f = await open()
    await apply()
    await typeReason()
    await send()
    f.denyWrite.add('loan_requests')
    ;(q('[data-testid=loan-cancel]') as HTMLButtonElement).click()
    await settle(4)
    expect(q('[data-testid=loan-err]')!.textContent).toMatch(/Not cancelled/)
    expect(q('[data-testid=loan-pending]')).not.toBeNull()
  })
  it('a request HR did not approve is told, and a new one replaces it (the old one is deleted first: a worker cannot update)', async () => {
    const f = devFixtureAdapter({ p6: true })
    const l = limitOf(f) as LoanLimitDoc
    const offer = loanOffer({ limit: l, balance: 0, loans: [] })!
    stores(f).get('loan_requests')!.set('EMP-0042', { ...loanRequestDoc({ empId: 'EMP-0042', empName: 'Sara Ahmed', limit: l, offer, months: offer.months[0], reason: 'Old reason', user: 'dev-worker', userName: 'Sara', now: 1 }), status: 'rejected', rejectedBy: 'afnan', rejectedAt: 5, rejectReason: 'Please ask next month.' })
    await open(f)
    await apply()
    expect(q('[data-testid=loan-not-approved]')!.textContent).toMatch(/not approved/)
    await typeReason('New reason')
    await send()
    expect(q('[data-testid=loan-pending]')).not.toBeNull()
    expect(stores(f).get('loan_requests')!.get('EMP-0042')).toMatchObject({ status: 'pending', reason: 'New reason' })
    expect(f.calls.filter((c) => c.collection === 'loan_requests' && (c.op === 'remove' || c.op === 'set')).map((c) => c.op)).toEqual(['remove', 'set'])
  })
  it.each([
    ['no loan_limits document', (f: ReturnType<typeof devFixtureAdapter>) => stores(f).get('loan_limits')!.delete('EMP-0042')],
    ['ok:false', (f: ReturnType<typeof devFixtureAdapter>) => stores(f).get('loan_limits')!.set('EMP-0042', { ...limitOf(f), ok: false, maxAmount: 0, maxMonths: 0, cap: 0 })],
    ['the rules refusing the read', (f: ReturnType<typeof devFixtureAdapter>) => f.denyRead.add('loan_limits')],
    ['a running loan on the employee record', (f: ReturnType<typeof devFixtureAdapter>) => Object.assign(stores(f).get('employees')!.get('EMP-0042')!, { loanBalance: 9000 })],
    ['an active loan', (f: ReturnType<typeof devFixtureAdapter>) => stores(f).get('loans')!.set('mine', { employeeId: 'EMP-0042', status: 'active', totalAmount: 12000, remainingBalance: 9000, monthlyDeduction: 3000, totalMonths: 4, endMonth: '2027-01', paymentHistory: [], approvedAt: 5 })],
  ])('%s: "No loan available right now" and no reason', async (_n, arrange) => {
    const f = devFixtureAdapter({ p6: true })
    arrange(f)
    await open(f)
    await apply()
    expect(q('[data-testid=loan-none]')!.textContent!.trim()).toBe('No loan available right now')
    expect(q('[data-testid=loan-apply]')).toBeNull()
    expect(q('[data-testid=loan-send]')).toBeNull()
  })
  it('the old hrm_public/loanTerms copy is not read at all', async () => {
    const f = await open()
    expect(f.calls.some((c) => c.collection === 'hrm_public' && c.id === 'loanTerms')).toBe(false)
    expect(f.calls.some((c) => c.op === 'get' && c.collection === 'loan_limits' && c.id === 'EMP-0042')).toBe(true)
  })
  it('owners get the staff Loans screen, not the tabs', async () => {
    await boot({ role: 'owner', path: '/loans', adapter: devFixtureAdapter({ p6: true }) })
    await settle()
    expect(q('[data-testid=loans]')).not.toBeNull()
    expect(q('[data-testid=tab-apply]')).toBeNull()
  })
})
