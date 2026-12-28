// 21 Dec 2026 (Ammar): approve in Loans and Advances, and Edit for the owners and Mustafa.
//  1. Firestore refuses a transaction read after a staged write; the in-memory adapter must refuse it too, or a body that only works in tests ships (it did: an owner's
//     on-the-spot advance approval failed on every try in the live app).
//  2. Edit: what may change, what stays locked, and that no balance or payment history is ever touched by it.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { FakeAdapter } from '@/data/fakeAdapter'
import { useAdvancesStore } from '@/stores/advances'
import { useEmployeesStore } from '@/stores/employees'
import { useLoansStore } from '@/stores/loans'
import * as A from '@/logic/advances'
import * as LE from '@/logic/loanEdit'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { boot, flushPromises } from './helpers'

const q = (s: string) => document.querySelector<HTMLElement>(s)
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
const p6 = () => devFixtureAdapter({ p6: true }) as FakeAdapter
const writes = (f: FakeAdapter, c: string) => f.calls.filter((x) => (x.op === 'set' || x.op === 'update') && x.collection === c)
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())
const type = async (sel: string, v: string) => {
  const el = q(sel) as HTMLInputElement
  el.value = v
  el.dispatchEvent(new Event('input'))
  await settle(2)
}

describe('a transaction reads before it writes (as Firestore demands)', () => {
  it('the in-memory adapter refuses a read after a staged write, with the SDK wording, and applies nothing', async () => {
    const f = new FakeAdapter({ a: { x: { n: 1 } }, b: { y: { n: 1 } } })
    await expect(f.transact(async (tx) => { tx.update('a', 'x', { n: 2 }); await tx.get('b', 'y') })).rejects.toThrow('all reads to be executed before all writes')
    expect(f.peek('a', 'x')).toEqual({ n: 1 })
  })
  it('an owner\'s new advance is approved on the spot: request approved, balance up by the amount, one transaction', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    await useEmployeesStore().load()
    const s = useAdvancesStore()
    await s.load()
    const before = Number(f.peek('employees', 'EMP-0044')!.advanceBalance) || 0
    const r = await s.create({ employeeId: 'EMP-0044', amount: 4000, reason: 'Medicine', plan: 2 })
    expect(r).toEqual({ ok: true, message: 'Advance approved.' })
    expect(f.peek('employees', 'EMP-0044')!.advanceBalance).toBe(before + 4000)
    expect(s.rows[0]).toMatchObject({ status: 'approved', amount: 4000, monthDeductionPlan: 2 })
    expect(useEmployeesStore().byId('EMP-0044')!.advanceBalance).toBe(before + 4000)
  })
  it('a manager approves a pending advance of another person (request + balance in one transaction)', async () => {
    const f = p6()
    await boot({ role: 'manager', path: '/home', adapter: f })
    const s = useAdvancesStore()
    await s.load()
    expect(s.canApprove).toBe(true)
    const before = Number(f.peek('employees', 'EMP-0043')!.advanceBalance) || 0
    expect((await s.approve('ad2', 'cash', 3)).ok).toBe(true)
    expect(f.peek('advance_requests', 'ad2')).toMatchObject({ status: 'approved', monthDeductionPlan: 3 })
    expect(f.peek('employees', 'EMP-0043')!.advanceBalance).toBe(before + 12000)
  })
})

describe('advance edit: what may change', () => {
  it('advEditKind: pending = full, approved or paid and still owing = terms, repaid or rejected = locked', () => {
    expect(A.advEditKind({ status: 'pending', amount: 5000 })).toBe('full')
    expect(A.advEditKind({ status: 'approved', amount: 5000, remainingBalance: 5000 })).toBe('terms')
    expect(A.advEditKind({ status: 'paid', amount: 5000, remainingBalance: 2000 })).toBe('terms')
    expect(A.advEditKind({ status: 'approved', amount: 5000 })).toBe('terms') // no remainingBalance = owes its amount
    expect(A.advEditKind({ status: 'paid', amount: 5000, remainingBalance: 0 })).toBeNull()
    expect(A.advEditKind({ status: 'paid', amount: 5000, remainingBalance: 5000, repaidAt: 9 })).toBeNull()
    expect(A.advEditKind({ status: 'rejected', amount: 5000, remainingBalance: 5000 })).toBeNull()
    expect(A.advEditKind(null)).toBeNull()
  })
  it('editPatch writes only what changed, moves remainingBalance with a pending amount, and stamps who edited', () => {
    const live = { status: 'pending', amount: 5000, remainingBalance: 5000, reason: 'a', notes: '', monthDeductionPlan: 1 }
    const actor = { u: 'mustafa', name: 'Mustafa' }
    expect(A.editPatch(live, { amount: '7000', reason: 'a', plan: 1, notes: '' }, actor, 9)).toEqual({ ok: true, kind: 'full', patch: { amount: 7000, remainingBalance: 7000, editedAt: 9, editedBy: 'mustafa', editedByName: 'Mustafa' } })
    expect(A.editPatch(live, { amount: 5000, reason: 'a', plan: 1, notes: '' }, actor, 9)).toEqual({ ok: false, error: 'Nothing was changed.' })
    expect(A.editPatch(live, { amount: 0, reason: 'a', plan: 1, notes: '' }, actor, 9).ok).toBe(false)
    expect(A.editPatch(live, { amount: 5000, reason: ' ', plan: 1, notes: '' }, actor, 9).ok).toBe(false)
    expect(A.editPatch(live, { amount: 5000, reason: 'a', plan: 5, notes: '' }, actor, 9).ok).toBe(false)
    const appr = { ...live, status: 'approved' }
    expect(A.editPatch(appr, { amount: 9000, reason: 'a', plan: 3, notes: '' }, actor, 9).ok).toBe(false) // the amount is in the balance
    expect(A.editPatch(appr, { amount: 5000, reason: 'b', plan: 3, notes: 'n' }, actor, 9)).toMatchObject({ ok: true, kind: 'terms', patch: { reason: 'b', monthDeductionPlan: 3, notes: 'n' } })
    expect(A.editPatch({ ...live, status: 'rejected' }, { amount: 5000, reason: 'b', plan: 1, notes: '' }, actor, 9).ok).toBe(false)
  })
})

describe('advance edit: the store and the screen', () => {
  it('Mustafa edits a pending request (amount, plan, reason); no employee record is written', async () => {
    const f = p6()
    await boot({ role: 'manager', path: '/home', adapter: f })
    const s = useAdvancesStore()
    await s.load()
    const bal = f.peek('employees', 'EMP-0043')!.advanceBalance
    const r = await s.edit('ad2', { amount: '9000', reason: 'School fee', plan: 3, notes: 'asked by phone' })
    expect(r).toEqual({ ok: true, message: 'Advance updated.' })
    expect(f.peek('advance_requests', 'ad2')).toMatchObject({ status: 'pending', amount: 9000, remainingBalance: 9000, reason: 'School fee', monthDeductionPlan: 3, notes: 'asked by phone', editedBy: 'mustafa' })
    expect(writes(f, 'employees')).toHaveLength(0)
    expect(f.peek('employees', 'EMP-0043')!.advanceBalance).toBe(bal)
    expect(s.rows.find((a) => a._id === 'ad2')).toMatchObject({ amount: 9000, monthDeductionPlan: 3 })
  })
  it('after approval the amount is locked; the plan, reason and notes still change, and the balance does not move', async () => {
    const f = p6()
    await boot({ role: 'manager', path: '/home', adapter: f })
    const s = useAdvancesStore()
    await s.load()
    const bal = f.peek('employees', 'EMP-0044')!.advanceBalance
    expect((await s.edit('ad3', { amount: 9999, reason: 'Family expense.', plan: 2, notes: '' })).ok).toBe(false)
    expect(f.peek('advance_requests', 'ad3')!.amount).toBe(8000)
    expect((await s.edit('ad3', { amount: 8000, reason: 'Family expense.', plan: 4, notes: '' })).ok).toBe(true)
    expect(f.peek('advance_requests', 'ad3')).toMatchObject({ status: 'approved', amount: 8000, remainingBalance: 8000, monthDeductionPlan: 4 })
    expect(writes(f, 'employees')).toHaveLength(0)
    expect(f.peek('employees', 'EMP-0044')!.advanceBalance).toBe(bal)
  })
  it('a rejected or fully repaid advance is never edited, and a request decided meanwhile is not rewritten', async () => {
    const f = p6()
    await f.set('advance_requests', 'adR', { employeeId: 'EMP-0045', employeeName: 'Maryam Qureshi', amount: 5000, reason: 'x', status: 'paid', remainingBalance: 0, repaidAt: 5, monthDeductionPlan: 1, notes: '', requestedAt: 1 }, { merge: false })
    await boot({ role: 'manager', path: '/home', adapter: f })
    const s = useAdvancesStore()
    await s.load()
    expect((await s.edit('ad5', { amount: 3000, reason: 'again', plan: 1, notes: '' })).ok).toBe(false)
    expect((await s.edit('adR', { amount: 5000, reason: 'again', plan: 2, notes: '' })).ok).toBe(false)
    expect(writes(f, 'advance_requests')).toHaveLength(1) // the seed above only
    // someone approves ad2 after this page loaded: the edit of its amount is refused inside the transaction
    await f.set('advance_requests', 'ad2', { ...f.peek('advance_requests', 'ad2')!, status: 'approved' }, { merge: false })
    const r = await s.edit('ad2', { amount: 20000, reason: 'Family expense.', plan: 2, notes: '' })
    expect(r.ok).toBe(false)
    expect(f.peek('advance_requests', 'ad2')!.amount).toBe(12000)
  })
  it('Arfat (a manager who does not approve advances) cannot edit, and the QA account cannot either', async () => {
    const f = p6()
    await boot({ role: 'manager', user: 'arfat', path: '/advances', adapter: f })
    await settle()
    expect(q('[data-adv=ad2] [data-act=edit]')).toBeNull()
    expect((await useAdvancesStore().edit('ad2', { amount: 1, reason: 'x', plan: 1, notes: '' })).ok).toBe(false)
    await boot({ role: 'qa', path: '/advances', adapter: f })
    await settle()
    expect(q('[data-act=edit]')).toBeNull()
    expect(writes(f, 'advance_requests')).toHaveLength(0)
  })
  it('the screen: a manager has Edit on pending and approved cards, none on rejected; the dialog locks the amount after approval and saves', async () => {
    const f = p6()
    await boot({ role: 'manager', path: '/advances', adapter: f })
    await settle()
    q('[data-tab=all]')!.click()
    await settle()
    expect(q('[data-adv=ad2] [data-act=edit]')).not.toBeNull()
    expect(q('[data-adv=ad3] [data-act=edit]')).not.toBeNull()
    expect(q('[data-adv=ad5] [data-act=edit]')).toBeNull()
    q('[data-adv=ad3] [data-act=edit]')!.click()
    await settle()
    expect((q('#na-amt') as HTMLInputElement).disabled).toBe(true)
    expect(q('[data-testid=edit-hint]')!.textContent).toContain('locked')
    q('[data-close]')!.click()
    await settle()
    q('[data-adv=ad2] [data-act=edit]')!.click()
    await settle()
    expect((q('#na-amt') as HTMLInputElement).disabled).toBe(false)
    expect((q('#na-amt') as HTMLInputElement).value).toBe('12000')
    await type('#na-amt', '10000')
    q('[data-testid=edit-go]')!.click()
    await settle()
    expect(f.peek('advance_requests', 'ad2')).toMatchObject({ amount: 10000, remainingBalance: 10000, status: 'pending' })
    expect(q('[data-adv=ad2] [data-testid=adv-edited]')!.textContent).toContain('Edited by')
  })
})

describe('loan edit', () => {
  it('owner terms edit: installment, months and balance change; amount, total and history never', () => {
    expect(LE.loanEditKind({ status: 'active' }, true)).toBe('terms')
    expect(LE.loanEditKind({ status: 'paused' }, true)).toBe('terms')
    expect(LE.loanEditKind({ status: 'completed' }, true)).toBeNull()
    const live = { monthlyDeduction: 0, calcInstallment: 0, calcMonths: 1, remainingBalance: 50000, totalAmount: 80000, principal: 80000, paymentHistory: [{ a: 1 }] }
    const r = LE.loanTermsPatch(live, { installment: '5,000', months: '10', balance: '50000' })
    expect(r).toEqual({ ok: true, patch: { monthlyDeduction: 5000, calcInstallment: 5000, calcMonths: 10 } })
    expect(LE.loanTermsPatch(live, { installment: '60000', months: '10', balance: '50000' }).ok).toBe(false)
    expect(LE.loanTermsPatch(live, { installment: '5000', months: '61', balance: '50000' }).ok).toBe(false)
    expect(LE.loanTermsPatch(live, { installment: '5000', months: '10', balance: '0' }).ok).toBe(false)
    // a calculated loan: what is owed cannot go above its total
    expect(LE.loanTermsPatch({ ...live, calcInstallment: 1, gradeAtApproval: 'P1' }, { installment: '1', months: '1', balance: '80001' }).ok).toBe(false)
    // a legacy loan keeps its shape: only the installment and balance are written, and 0 installment is allowed
    const leg = { monthlyDeduction: 0, remainingBalance: 50000, totalAmount: 50000 }
    expect(LE.loanTermsPatch(leg, { installment: '0', months: '', balance: '30000' })).toEqual({ ok: true, patch: { remainingBalance: 30000 } })
    expect(LE.loanTermsPatch(leg, { installment: '4000', months: '', balance: '50000' })).toEqual({ ok: true, patch: { monthlyDeduction: 4000 } })
  })
  it('loanEditKind: pending calculated = figures, pending legacy / active / paused = text, the rest locked', () => {
    const calc = { principal: 1000, calcMonths: 2, calcInstallment: 500, gradeAtApproval: 'P1' }
    expect(LE.loanEditKind({ status: 'pending', ...calc })).toBe('figures')
    expect(LE.loanEditKind({ status: 'pending' })).toBe('text')
    expect(LE.loanEditKind({ status: 'active', ...calc })).toBe('text')
    expect(LE.loanEditKind({ status: 'paused', ...calc })).toBe('text')
    for (const st of ['completed', 'rejected', 'removed']) expect(LE.loanEditKind({ status: st, ...calc })).toBeNull()
    expect(LE.loanFiguresChanged({ principal: 36000, calcMonths: 6 }, '36000', '6')).toBe(false)
    expect(LE.loanFiguresChanged({ principal: 36000, calcMonths: 6 }, '30000', '6')).toBe(true)
    expect(LE.loanFiguresChanged({ principal: 36000, calcMonths: 6 }, '36000', null)).toBe(true)
  })
  it('Mustafa edits an ACTIVE loan (terms edit on, 27 Dec): with the figures left as they are only the reason and notes change; balance, history and the employee are untouched', async () => {
    const f = p6()
    await boot({ role: 'manager', path: '/home', adapter: f })
    const s = useLoansStore()
    await s.load()
    const before = { ...f.peek('loans', 'ln1')! }
    const r = await s.edit('ln1', { amount: '999999', installment: String(before.monthlyDeduction), months: String(before.calcMonths), balance: String(before.remainingBalance), reason: 'Surgery', note: 'receipt seen' })
    expect(r).toEqual({ ok: true, message: 'Loan updated.' })
    const after = f.peek('loans', 'ln1')!
    expect(after).toMatchObject({ reason: 'Surgery', notes: 'receipt seen', editedBy: 'mustafa', status: 'active' })
    for (const k of ['principal', 'totalAmount', 'remainingBalance', 'monthlyDeduction', 'calcInstallment', 'calcMonths', 'totalMonths', 'paymentHistory', 'startMonth', 'endMonth', 'approvedAt']) expect(after[k]).toEqual(before[k])
    expect(writes(f, 'employees')).toHaveLength(0)
  })
  it('an OWNER edits an ACTIVE loan: installment and balance move, the person figures follow, total and history stay, a bad value writes nothing', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useLoansStore()
    await s.load()
    const before = { ...f.peek('loans', 'ln1')! }
    const emp0 = { ...f.peek('employees', before.employeeId as string)! }
    const left = Number(before.remainingBalance)
    // refused: more than the total, an installment above the balance
    expect((await s.edit('ln1', { installment: '1000', months: String(before.calcMonths), balance: String(Number(before.totalAmount) + 1) })).ok).toBe(false)
    expect((await s.edit('ln1', { installment: String(left + 1), months: String(before.calcMonths), balance: String(left) })).ok).toBe(false)
    expect(f.peek('loans', 'ln1')).toEqual(before)
    const r = await s.edit('ln1', { installment: '777', months: '9', balance: String(left - 1000), reason: before.reason, note: before.notes })
    expect(r.ok, r.message).toBe(true)
    const after = f.peek('loans', 'ln1')!
    expect(after).toMatchObject({ monthlyDeduction: 777, calcInstallment: 777, calcMonths: 9, remainingBalance: left - 1000, editedBy: expect.any(String) })
    for (const k of ['principal', 'totalAmount', 'paymentHistory', 'status']) expect(after[k]).toEqual(before[k])
    expect((after.termsHistory as unknown[]).length).toBe(1)
    const emp1 = f.peek('employees', before.employeeId as string)!
    expect(emp1.loanBalance).toBe(Number(emp0.loanBalance) - 1000)
    expect(emp1.loanMonthlyDeduction).toBe(777)
    expect(writes(f, 'payslips')).toHaveLength(0)
  })
  it('SCREEN after an owner edit and a reload: total months, progress and balance follow; an old opening-balance loan keeps its shape and its slip uses the new figures', async () => {
    const f = p6()
    const legacy = { id: 'lnL', employeeId: 'EMP-0044', employeeName: 'Omar Farooq', status: 'active', reason: 'Opening balance', totalAmount: 50000, remainingBalance: 50000, monthlyDeduction: 0, totalMonths: 1, paymentHistory: [], notes: '', approvedAt: 1, approvedBy: 'AFNAN' }
    await f.set('loans', 'lnL', legacy, { merge: false })
    await f.set('employees', 'EMP-0044', { ...f.peek('employees', 'EMP-0044')!, loanBalance: 50000, loanMonthlyDeduction: 0 }, { merge: false })
    await boot({ role: 'owner', path: '/loans', adapter: f })
    await settle()
    q('[data-loan=ln1] [data-act=edit]')!.click()
    await settle()
    await type('#nl-mon', '9')
    await type('#nl-bal', '45000')
    q('[data-testid=loan-go]')!.click()
    await settle()
    expect(f.peek('loans', 'ln1')).toMatchObject({ calcMonths: 9, remainingBalance: 45000 })
    // reload: a fresh app over the same stored data
    await boot({ role: 'owner', path: '/loans', adapter: f })
    await settle()
    expect(q('[data-loan=ln1]')!.textContent).toContain('0 of 9 months')
    expect(q('[data-loan=ln1]')!.textContent).toContain('45,000')
    // the old opening-balance loan: no months box, installment 0 -> 4000, balance down, the person follows
    q('[data-loan=lnL] [data-act=edit]')!.click()
    await settle()
    expect(q('#nl-mon')).toBeNull()
    await type('#nl-inst', '4000')
    await type('#nl-bal', '30000')
    q('[data-testid=loan-go]')!.click()
    await settle()
    expect(f.peek('loans', 'lnL')).toMatchObject({ monthlyDeduction: 4000, remainingBalance: 30000, totalAmount: 50000, totalMonths: 1 })
    expect(f.peek('loans', 'lnL')!.calcMonths).toBeUndefined()
    expect(f.peek('employees', 'EMP-0044')).toMatchObject({ loanBalance: 30000, loanMonthlyDeduction: 4000 })
    expect(LE.loanTermsPatch(f.peek('loans', 'lnL')!, { installment: '4000', months: '', balance: '30000' })).toEqual({ ok: true, patch: {} })
  })
  it('Mustafa (manager) corrects installment and balance of an active loan', async () => {
    const f = p6()
    await boot({ role: 'manager', path: '/home', adapter: f })
    const s = useLoansStore()
    await s.load()
    const before = { ...f.peek('loans', 'ln1')! }
    const r = await s.edit('ln1', { installment: '5000', months: String(before.calcMonths), balance: String(Number(before.remainingBalance) - 4000), reason: before.reason, note: before.notes })
    expect(r.ok, r.message).toBe(true)
    expect(f.peek('loans', 'ln1')).toMatchObject({ monthlyDeduction: 5000, calcInstallment: 5000, remainingBalance: Number(before.remainingBalance) - 4000, editedBy: 'mustafa' })
    for (const k of ['principal', 'totalAmount', 'paymentHistory', 'status']) expect(f.peek('loans', 'ln1')![k]).toEqual(before[k])
    expect(f.peek('employees', before.employeeId as string)).toMatchObject({ loanMonthlyDeduction: 5000 })
  })
  it('28 Dec: Mustafa changes the money AND the text: two separate loan writes (money first, then text), never one write with both', async () => {
    const f = p6()
    await boot({ role: 'manager', path: '/home', adapter: f })
    const s = useLoansStore()
    await s.load()
    const before = { ...f.peek('loans', 'ln1')! }
    const n0 = writes(f, 'loans').length
    const r = await s.edit('ln1', { installment: '5000', months: String(before.calcMonths), balance: String(Number(before.remainingBalance) - 4000), reason: 'Changed reason', note: 'Changed note' })
    expect(r).toEqual({ ok: true, message: 'Loan updated.' })
    const w = writes(f, 'loans').slice(n0)
    expect(w).toHaveLength(2)
    const keys = (x: unknown) => Object.keys((x as { data?: Record<string, unknown>; patch?: Record<string, unknown> }).patch ?? (x as { data: Record<string, unknown> }).data)
    expect(keys(w[0]).some((k) => k === 'reason' || k === 'notes')).toBe(false)
    expect(keys(w[0])).toContain('monthlyDeduction')
    expect(keys(w[1]).sort()).toEqual(['editedAt', 'editedBy', 'editedByName', 'notes', 'reason'])
    expect(f.peek('loans', 'ln1')).toMatchObject({ monthlyDeduction: 5000, remainingBalance: Number(before.remainingBalance) - 4000, reason: 'Changed reason', notes: 'Changed note' })
    expect(f.peek('employees', before.employeeId as string)).toMatchObject({ loanMonthlyDeduction: 5000 })
  })
  it('28 Dec: if the text save is refused after the money was saved, the message says which part was saved, and a retry sends only the text', async () => {
    const f = p6()
    await boot({ role: 'manager', path: '/home', adapter: f })
    const s = useLoansStore()
    await s.load()
    const before = { ...f.peek('loans', 'ln1')! }
    const real = f.transact.bind(f)
    let n = 0
    ;(f as unknown as { transact: unknown }).transact = (body: never) => (++n === 2 ? Promise.reject(Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' })) : real(body))
    const input = { installment: '5000', months: String(before.calcMonths), balance: String(Number(before.remainingBalance) - 4000), reason: 'Changed reason', note: 'Changed note' }
    const r = await s.edit('ln1', input)
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/installment and what is still owed were saved/i)
    expect(r.message).toMatch(/reason and notes were not/i)
    expect(f.peek('loans', 'ln1')).toMatchObject({ monthlyDeduction: 5000, reason: before.reason })
    expect(f.peek('loans', 'ln1')!.notes).toBe(before.notes)
    const n0 = writes(f, 'loans').length
    ;(f as unknown as { transact: unknown }).transact = real
    const r2 = await s.edit('ln1', input)
    expect(r2).toEqual({ ok: true, message: 'Loan updated.' })
    expect(writes(f, 'loans').length - n0).toBe(1)
    expect(f.peek('loans', 'ln1')).toMatchObject({ monthlyDeduction: 5000, reason: 'Changed reason', notes: 'Changed note' })
  })
  it('28 Dec: an owner changing the money and the text still saves in ONE write', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useLoansStore()
    await s.load()
    const before = { ...f.peek('loans', 'ln1')! }
    const n0 = writes(f, 'loans').length
    const r = await s.edit('ln1', { installment: '5000', months: String(before.calcMonths), balance: String(Number(before.remainingBalance) - 4000), reason: 'Changed reason', note: 'Changed note' })
    expect(r.ok, r.message).toBe(true)
    expect(writes(f, 'loans').length - n0).toBe(1)
  })
  it('Mustafa edits a PENDING request: amount and months are worked out again by the policy, it stays pending, no employee write', async () => {
    const f = p6()
    await boot({ role: 'manager', path: '/home', adapter: f })
    const s = useLoansStore()
    await s.load()
    const plan = s.preview('EMP-0044', '30000', '5', 'ln2')!.plan
    expect(plan.problems).toEqual([])
    const r = await s.edit('ln2', { amount: '30000', months: '5', reason: 'Medical.', note: 'smaller amount agreed' })
    expect(r.ok, r.message).toBe(true)
    expect(f.peek('loans', 'ln2')).toMatchObject({ status: 'pending', principal: 30000, calcMonths: 5, totalAmount: plan.total, remainingBalance: plan.total, calcInstallment: plan.installment, monthlyDeduction: plan.installment, requestNote: 'smaller amount agreed', requestedBy: 'mustafa', approvedAt: null, paymentHistory: [] })
    expect(writes(f, 'employees')).toHaveLength(0)
  })
  it('the PROPOSED rule (rules/loans_manager_edit.rules.txt) allows exactly the keys Mustafa\'s edit writes', async () => {
    const lists = [...readFileSync(resolve(__dirname, '../rules/loans_manager_edit.rules.txt'), 'utf8').split('// WITH:')[1].matchAll(/k\.hasOnly\(\[([^\]]*)\]\)/g)].map((m) => m[1].split(',').map((x) => x.trim().replace(/'/g, '')))
    const text = lists.find((l) => l.includes('requestNote') && !l.includes('principal'))!
    const figures = lists.find((l) => l.includes('principal'))!
    const f = p6()
    await boot({ role: 'manager', path: '/home', adapter: f })
    const s = useLoansStore()
    await s.load()
    const l1 = f.peek('loans', 'ln1')!
    await s.edit('ln1', { installment: String(l1.monthlyDeduction), months: String(l1.calcMonths), balance: String(l1.remainingBalance), reason: 'Surgery', note: 'receipt seen' })
    await s.edit('ln2', { amount: '30000', months: '5', reason: 'Dental', note: 'smaller amount agreed' })
    const w = writes(f, 'loans')
    expect(w).toHaveLength(2)
    for (const k of Object.keys(w[0].data!)) expect(text, k).toContain(k)
    for (const k of Object.keys(w[1].data!)) expect(figures, k).toContain(k)
    expect(w[1].data).toMatchObject({ editedBy: 'mustafa' })
    for (const k of ['status', 'approvedAt', 'requestedBy', 'employeeId', 'paymentHistory']) expect(figures).not.toContain(k)
    for (const k of ['remainingBalance', 'monthlyDeduction', 'principal', 'totalAmount', 'paymentHistory', 'status']) expect(text).not.toContain(k)
  })
  it('a completed, rejected or removed loan is never edited; a loan that changed status meanwhile is not rewritten', async () => {
    const f = p6()
    await f.set('loans', 'lnC', { ...f.peek('loans', 'ln1')!, status: 'completed', remainingBalance: 0 }, { merge: false })
    await boot({ role: 'manager', path: '/home', adapter: f })
    const s = useLoansStore()
    await s.load()
    expect((await s.edit('lnC', { reason: 'x' })).ok).toBe(false)
    await f.set('loans', 'ln2', { ...f.peek('loans', 'ln2')!, status: 'active' }, { merge: false })
    expect((await s.edit('ln2', { amount: '30000', months: '5', reason: 'Medical.', note: 'n' })).ok).toBe(false)
    expect(writes(f, 'loans')).toHaveLength(2) // the two seeds above only
    expect(f.peek('loans', 'ln2')).toMatchObject({ principal: 36000, status: 'active' })
  })
  it('the screen: a manager has Edit on active and pending loans; the active form has no amount box and saves the reason', async () => {
    const f = p6()
    await boot({ role: 'manager', path: '/loans', adapter: f })
    await settle()
    q('[data-loan=ln1] [data-act=edit]')!.click()
    await settle()
    expect(q('#nl-amt')).toBeNull()
    expect(q('[data-testid=edit-hint]')!.textContent).toContain('Past payments')
    await type('#nl-why', 'Hospital bill')
    q('[data-testid=loan-go]')!.click()
    await settle()
    expect(f.peek('loans', 'ln1')).toMatchObject({ reason: 'Hospital bill', remainingBalance: 54000 })
    expect(q('[data-loan=ln1] [data-testid=loan-reason]')!.textContent).toContain('Hospital bill')
    q('[data-tab=pending]')!.click()
    await settle()
    q('[data-loan=ln2] [data-act=edit]')!.click()
    await settle()
    expect((q('#nl-amt') as HTMLInputElement).value).toBe('36000')
  })
  it('21 Dec 2026: Mustafa approves a pending loan (loan active, balance and installment on the person); Reject stays with the owners; Arfat has neither', async () => {
    // with the fixture join date (not confirmed) the person is not eligible: only an owner's written override approves that, never Mustafa
    const n = p6()
    await boot({ role: 'manager', path: '/home', adapter: n })
    await useLoansStore().load()
    await useLoansStore().edit('ln2', { amount: '36000', months: null, reason: 'Medical.', note: 'checked' })
    await n.update('loans', 'ln2', { editedBy: 'ammar', editedByName: 'Ammar' })
    await useLoansStore().load(true)
    const no = await useLoansStore().approve({ loanId: 'ln2', override: 'I say so' })
    expect(no.ok).toBe(false)
    expect(no.message).toContain('Not eligible')
    expect(n.peek('loans', 'ln2')!.status).toBe('pending')
    const f = p6()
    await f.update('employees', 'EMP-0044', { joinDate: '2021-03-09' })
    await boot({ role: 'manager', path: '/loans', adapter: f })
    await settle()
    q('[data-tab=pending]')!.click()
    await settle()
    expect(q('[data-loan=ln2] [data-act=reject]')).toBeNull()
    const before = Number(f.peek('employees', 'EMP-0044')!.loanBalance) || 0
    // the fixture request carries an out-of-date grade; his own edit plans it again (36000 over 6 stays 6000 a month)
    expect((await useLoansStore().edit('ln2', { amount: '36000', months: null, reason: 'Medical.', note: 'checked' })).ok).toBe(true)
    await useLoansStore().edit('ln2', { amount: '36000', months: '6', reason: 'Medical.', note: 'checked' })
    // the one who changed a request cannot sign it off (22 Dec 2026): refused until someone else is the last editor
    const self = await useLoansStore().approve({ loanId: 'ln2' })
    expect(self.ok).toBe(false)
    expect(self.message).toContain('another approver')
    expect(f.peek('loans', 'ln2')!.status).toBe('pending')
    await f.update('loans', 'ln2', { editedBy: 'ammar', editedByName: 'Ammar' })
    await useLoansStore().load(true)
    await settle()
    q('[data-loan=ln2] [data-act=approve]')!.click()
    await settle()
    expect(q('[role=alert]')?.textContent || '').toBe('')
    expect(f.peek('loans', 'ln2')).toMatchObject({ status: 'active', approvedByU: 'mustafa', override: null })
    expect(f.peek('employees', 'EMP-0044')).toMatchObject({ loanBalance: before + 36000, loanMonthlyDeduction: 6000 })
    // on the spot (no request) stays owners only
    const s = useLoansStore()
    expect((await s.approve({ employeeId: 'EMP-0045', amount: '10000', months: '2' })).ok).toBe(false)
    const g = p6()
    await boot({ role: 'manager', user: 'arfat', path: '/loans', adapter: g })
    await settle()
    q('[data-tab=pending]')!.click()
    await settle()
    expect(q('[data-loan=ln2] [data-act=approve]')).toBeNull()
    expect(q('[data-loan=ln2] [data-act=edit]')).toBeNull()
    expect((await useLoansStore().approve({ loanId: 'ln2' })).ok).toBe(false)
  })
})
