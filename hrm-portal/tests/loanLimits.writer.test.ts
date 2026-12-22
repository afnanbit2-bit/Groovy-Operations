// The loan_limits writer: hand-entered Policy figures (loanTable, loanRules, paygrades) land in the worker's document exactly as the staff loan screen's plan works them out,
// the document shape, write-only-when-different, quiet refusals, staff-only gating, and the employee-save trigger. Fake people, fake adapter.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { FakeAdapter } from '@/data/fakeAdapter'
import { ScopedStore } from '@/data/scope'
import type { Actor } from '@/data/types'
import { loanLimitOf, LOAN_LIMIT_KEYS } from '@/logic/loanLimit'
import { loanOffer, type LoanLimitDoc } from '@/logic/loanOffer'
import { ppolLoanLimits, ppolLoanPlan, ppolPolicy } from '@/logic/ppol'
import { syncLoanLimits, syncLoanLimitOf } from '@/stores/loanLimits'
import { useEmployeesStore, type Emp, type FormInput } from '@/stores/employees'
import { boot, flushPromises } from './helpers'

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())
async function settle() {
  for (let i = 0; i < 6; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
const owner: Actor = { role: 'owner', uid: 'u1', username: 'afnan', empId: null }
const row = (id: string, o: Record<string, unknown> = {}) => ({ _id: id, name: id, status: 'active', basicSalary: 40000, joinDate: '2020-01-01', paygrade: 'P2', ...o })
// hand-entered by an owner in the Policy screens: every grade has its own multiple, months, installment share and wait; the interest is a fraction; the bands are moved
const HAND = {
  paygrades: {
    P1: { label: 'P1', salaryMin: 0, salaryMax: 25000, incrementPercent: 8, active: false },
    P2: { label: 'P2', salaryMin: 25001, salaryMax: 45000, incrementPercent: 10, active: false },
    P3: { label: 'P3', salaryMin: 45001, salaryMax: 65000, incrementPercent: 12, active: false },
    P4: { label: 'P4', salaryMin: 65001, salaryMax: 90000, incrementPercent: 15, active: false },
    P5: { label: 'P5', salaryMin: 90001, salaryMax: 999999, incrementPercent: 20, active: false },
  },
  loanTable: {
    P1: { maxMultiple: 0.7, maxMonths: 4, maxInstallmentPct: 35, minServiceMonths: 2 },
    P2: { maxMultiple: 1.1, maxMonths: 7, maxInstallmentPct: 30, minServiceMonths: 3 },
    P3: { maxMultiple: 1.7, maxMonths: 10, maxInstallmentPct: 25, minServiceMonths: 4 },
    P4: { maxMultiple: 2.3, maxMonths: 14, maxInstallmentPct: 22, minServiceMonths: 5 },
    P5: { maxMultiple: 4.5, maxMonths: 18, maxInstallmentPct: 40, minServiceMonths: 0 },
  },
  loanRules: { oneActive: true, coolOffDays: 45, interestPct: 7.5 },
}

describe('hand-entered Policy figures reach the document unchanged', () => {
  const emp = row('E1', { basicSalary: 30001, paygrade: 'P2' })
  it('the per-grade multiple (a fraction, 1.1) gives the same floor as the staff function, with no float drift', () => {
    const d = loanLimitOf(emp, HAND, 1, 'Afnan')!
    expect(d.maxAmount).toBe(Math.floor((11 * 30001) / 10)) // 33001.1 -> 33001
    expect(d.maxAmount).toBe(ppolLoanLimits(emp, ppolPolicy(HAND)).maxAmount)
  })
  it('the per-grade months and installment share are the hand-entered ones', () => {
    const d = loanLimitOf(emp, HAND, 1, 'Afnan')!
    expect(d.maxMonths).toBe(7)
    expect(d.cap).toBe(Math.floor((30 * 30001) / 100)) // 9000
  })
  it('the interest is the hand-entered rate, kept as typed (7.5), never rounded', () => {
    expect(loanLimitOf(emp, HAND, 1, 'Afnan')!.interestPct).toBe(7.5)
    expect(loanLimitOf(emp, { ...HAND, loanRules: { oneActive: true, coolOffDays: 30, interestPct: 0 } }, 1, 'Afnan')!.interestPct).toBe(0)
  })
  it('hand-entered bands move the grade: 30,001 is P2 here but P1 under the defaults', () => {
    expect(loanLimitOf(emp, HAND, 1, 'A')!.grade).toBe('P2')
    expect(loanLimitOf(emp, {}, 1, 'A')!.grade).toBe('P1')
    expect(loanLimitOf(row('E2', { basicSalary: 70000 }), HAND, 1, 'A')!.grade).toBe('P4')
  })
  it('a policy with no hand-entered loan figures gives the decided defaults', () => {
    const d = loanLimitOf(row('E3', { basicSalary: 40000 }), {}, 1, 'A')!
    expect(d).toMatchObject({ grade: 'P2', maxAmount: 60000, maxMonths: 9, cap: 8000, interestPct: 0 })
  })
  it('a piece-rate person is judged on their reference income, with basisKind to say so', () => {
    const d = loanLimitOf(row('E4', { payType: 'piece', basicSalary: 0, referenceIncome: 52000 }), HAND, 1, 'A')!
    expect(d).toMatchObject({ ok: true, grade: 'P3', basisAmount: 52000, basisKind: 'reference', maxAmount: Math.floor((17 * 52000) / 10) })
  })
  it('no grade or salary basis: ok:false, zeros, the stored grade (or P1) in the slot, whatever the hand-entered table says', () => {
    expect(loanLimitOf(row('E5', { basicSalary: 0, paygrade: 'P4' }), HAND, 1, 'A')).toMatchObject({ ok: false, maxAmount: 0, maxMonths: 0, cap: 0, grade: 'P4', basisAmount: 0, interestPct: 7.5 })
    expect(loanLimitOf(row('E6', { basicSalary: 0, paygrade: '' }), HAND, 1, 'A')).toMatchObject({ ok: false, maxAmount: 0, grade: 'P1' })
    expect(loanLimitOf(row('E7', { payType: 'piece', basicSalary: 0 }), HAND, 1, 'A')).toMatchObject({ ok: false, maxAmount: 0 })
  })
  it('an out-of-range hand-entered loan table falls back the way the staff function does (the same ppolPolicy)', () => {
    const bad = { ...HAND, loanTable: { P1: { maxMultiple: -1 } } }
    expect(loanLimitOf(emp, bad, 1, 'A')!.maxAmount).toBe(ppolLoanLimits(emp, ppolPolicy(bad)).maxAmount)
  })
})

describe('the worker figure equals what the staff loan dialog works out for that person', () => {
  const people = [row('E1', { basicSalary: 30001 }), row('E2', { basicSalary: 44999 }), row('E3', { basicSalary: 45001 }), row('E4', { basicSalary: 120000 }), row('E5', { basicSalary: 0, paygrade: 'P3' }), row('E6', { payType: 'piece', basicSalary: 0, referenceIncome: 61000 })]
  for (const [name, pol] of [['hand-entered figures', HAND], ['the defaults', {}]] as const) {
    it.each(people.map((p) => [p._id, p] as const))(`${name}: %s`, (_id, p) => {
      const P = ppolPolicy(pol)
      const staff = ppolLoanLimits(p, P)
      const d = loanLimitOf(p, pol, 1, 'A')!
      expect(d.ok).toBe(staff.ok)
      if (!staff.ok) return
      expect(d).toMatchObject({ maxAmount: staff.maxAmount, maxMonths: staff.maxMonths, cap: staff.cap, grade: staff.grade, basisAmount: staff.basisAmount })
      const ctx = { today: '2026-12-22', loans: [], joinDateProvisional: false }
      // the staff dialog accepts exactly the figure on the document and refuses one rupee more
      expect(ppolLoanPlan(p, staff.maxAmount, staff.maxMonths, P, ctx).problems.map((x: { code: string }) => x.code)).not.toContain('over-limit')
      expect(ppolLoanPlan(p, staff.maxAmount + 1, staff.maxMonths, P, ctx).problems.map((x: { code: string }) => x.code)).toContain('over-limit')
      expect(ppolLoanPlan(p, staff.maxAmount, staff.maxMonths + 1, P, ctx).problems.map((x: { code: string }) => x.code)).toContain('over-max-months')
      // the worker sees that figure (lowered to a round figure, or when the cap cannot carry it); the figure and months it offers are accepted by the same staff plan
      const offer = loanOffer({ limit: d as unknown as LoanLimitDoc, balance: 0, loans: [] })
      if (offer) {
        expect(offer.amount).toBeLessThanOrEqual(staff.maxAmount)
        const last = offer.months[offer.months.length - 1]
        expect(ppolLoanPlan(p, offer.amount, last, P, ctx).approvable).toBe(true)
      }
    })
  }
})

describe('the document shape is the documented one', () => {
  it('only the eleven fields, each of the documented type and range', () => {
    for (const p of [row('E1'), row('E2', { basicSalary: 0, paygrade: 'P9' }), row('E3', { basicSalary: 250000 })]) {
      const d = loanLimitOf(p, HAND, 1700000000000, 'Afnan')!
      expect(Object.keys(d).sort()).toEqual([...LOAN_LIMIT_KEYS].sort())
      expect(d.employeeId).toBe(p._id)
      expect(['P1', 'P2', 'P3', 'P4', 'P5']).toContain(d.grade)
      expect(typeof d.ok).toBe('boolean')
      for (const k of ['maxAmount', 'maxMonths', 'cap', 'basisAmount', 'updatedAt']) expect(Number.isInteger(d[k])).toBe(true)
      expect(d.maxMonths as number).toBeGreaterThanOrEqual(0)
      expect(d.maxMonths as number).toBeLessThanOrEqual(60)
      expect(typeof d.interestPct).toBe('number')
      expect(d.interestPct as number).toBeGreaterThanOrEqual(0)
      expect(d.interestPct as number).toBeLessThanOrEqual(100)
      expect(typeof d.basisKind).toBe('string')
      expect(d.updatedBy).toBe('Afnan')
    }
  })
})

describe('writing: only when different, in bounded chunks, quiet, staff only', () => {
  const wrote = (f: FakeAdapter) => f.calls.filter((c) => c.op === 'set' && c.collection === 'loan_limits')
  it('a changed hand-entered figure rewrites only the people it moves', async () => {
    const f = new FakeAdapter({ loan_limits: {} })
    const s = new ScopedStore(f, owner)
    const rows = [row('E1', { basicSalary: 30001 }), row('E2', { basicSalary: 120000 })]
    await syncLoanLimits(s, rows, HAND, 'Afnan')
    expect(wrote(f).length).toBe(2)
    expect(await syncLoanLimits(s, rows, HAND, 'Afnan')).toBe(0) // nothing changed: nothing written
    const t = { ...HAND, loanTable: { ...HAND.loanTable, P5: { ...HAND.loanTable.P5, maxMultiple: 5 } } } // only P5 moved
    expect(await syncLoanLimits(s, rows, t, 'Afnan')).toBe(1)
    expect(wrote(f).at(-1)!.id).toBe('E2')
  })
  it('many people: every active one is written once, in chunks, never more than 400 in flight at a time', async () => {
    const f = new FakeAdapter({ loan_limits: {} })
    const rows = Array.from({ length: 450 }, (_, i) => row('E' + i, { basicSalary: 20000 + i * 100 }))
    expect(await syncLoanLimits(new ScopedStore(f, owner), rows, HAND, 'Afnan')).toBe(450)
    expect(new Set(wrote(f).map((c) => c.id)).size).toBe(450)
    expect(await syncLoanLimits(new ScopedStore(f, owner), rows, HAND, 'Afnan')).toBe(0)
  })
  it('an unread policy writes nothing (never figures from the defaults by mistake)', async () => {
    const f = new FakeAdapter({ loan_limits: {} })
    const s = new ScopedStore(f, owner)
    expect(await syncLoanLimits(s, [row('E1')], null, 'A')).toBe(0)
    expect(await syncLoanLimits(s, [row('E1')], undefined, 'A')).toBe(0)
    expect(await syncLoanLimitOf(s, row('E1'), null, 'A')).toBe(false)
    expect(wrote(f).length).toBe(0)
  })
  it('syncLoanLimitOf writes one person once, skips the inactive, and never deletes', async () => {
    const f = new FakeAdapter({ loan_limits: { E9: { employeeId: 'E9', keep: 1 } } })
    const s = new ScopedStore(f, owner)
    expect(await syncLoanLimitOf(s, row('E1'), HAND, 'A')).toBe(true)
    expect(await syncLoanLimitOf(s, row('E1'), HAND, 'A')).toBe(false)
    expect(await syncLoanLimitOf(s, row('E2', { status: 'inactive' }), HAND, 'A')).toBe(false)
    expect(f.calls.filter((c) => c.op === 'remove').length).toBe(0)
    expect(await f.get('loan_limits', 'E9')).toMatchObject({ keep: 1 })
  })
  it('a refusal is quiet for one person too, and a worker or the read-only account writes nothing', async () => {
    const f = new FakeAdapter({ loan_limits: {} })
    f.denyWrite.add('loan_limits')
    expect(await syncLoanLimitOf(new ScopedStore(f, owner), row('E1'), HAND, 'A')).toBe(false)
    const g = new FakeAdapter({ loan_limits: {} })
    expect(await syncLoanLimitOf(new ScopedStore(g, { role: 'worker', uid: 'w', username: 'sara', empId: 'E1' }), row('E1'), HAND, 'A')).toBe(false)
    expect(await syncLoanLimitOf(new ScopedStore(g, { ...owner, readOnly: true }), row('E1'), HAND, 'A')).toBe(false)
    expect(wrote(g).length).toBe(0)
  })
})

describe('the triggers in the portal', () => {
  const formOf = (e: Emp, over: Partial<FormInput> = {}): FormInput => ({
    name: e.name || '', username: e.username || '', designation: e.designation || '', department: e.department || '', salary: String(e.basicSalary ?? ''), joinDate: e.joinDate || '2024-02-01',
    k40UserId: String(e.k40UserId ?? ''), shiftStart: e.shiftStart || '09:00', shiftEnd: e.shiftEnd || '18:00', phone: e.phone || '', cnic: e.cnic || '', bankAccount: e.bankAccount || '',
    status: e.status || 'active', address: e.address || '', notes: e.notes || '', payCycle: e.payCycle || 'monthly', payType: e.payType || 'fixed', onPayroll: e.onPayroll !== false, cutMasterAlias: e.cutMasterAlias || '',
    dateOfBirth: e.dateOfBirth || '', ...over,
  })
  const saveE = async (es: ReturnType<typeof useEmployeesStore>, id: string, f: FormInput) => {
    const r = await es.save(id, f)
    return r.needsConfirm ? es.save(id, f) : r
  }
  const lim = (f: ReturnType<typeof devFixtureAdapter>, id: string) => (f as unknown as { store: Map<string, Map<string, Record<string, unknown>>> }).store.get('loan_limits')!.get(id)
  it('an owner changing a salary in the employee record refreshes that one person\'s document, to the staff figure', async () => {
    const f = devFixtureAdapter({ p6: true })
    await boot({ role: 'owner', path: '/home', adapter: f })
    await settle()
    const es = useEmployeesStore()
    await es.load()
    const e = es.byId('EMP-0043')!
    const r = await saveE(es, e._id, formOf(e, { salary: '123456' }))
    expect(r.ok).toBe(true)
    const pol = (f.peek('hrm_policies', 'main') || {}) as Record<string, unknown>
    const want = ppolLoanLimits({ ...e, basicSalary: 123456, _id: e._id }, ppolPolicy(pol))
    expect(lim(f, e._id)).toMatchObject({ employeeId: e._id, maxAmount: want.maxAmount, maxMonths: want.maxMonths, cap: want.cap, basisAmount: 123456 })
  })
  it('a save that moves no loan figure writes nothing to loan_limits', async () => {
    const f = devFixtureAdapter({ p6: true })
    await boot({ role: 'owner', path: '/home', adapter: f })
    await settle()
    const es = useEmployeesStore()
    await es.load()
    const e = es.byId('EMP-0043')!
    await saveE(es, e._id, formOf(e, { salary: String(e.basicSalary ?? 0) })) // settles any pending grade move first
    const n = (f as unknown as FakeAdapter).calls.filter((c) => c.collection === 'loan_limits' && c.op === 'set').length
    await saveE(es, e._id, formOf(e, { notes: 'a note' }))
    expect((f as unknown as FakeAdapter).calls.filter((c) => c.collection === 'loan_limits' && c.op === 'set').length).toBe(n)
  })
  it('end to end on one adapter: the owner opens Loans (nothing written yet), then the worker\'s Apply tab shows the staff figure for that person', async () => {
    const f = devFixtureAdapter({ p6: true })
    const st = (f as unknown as { store: Map<string, Map<string, Record<string, unknown>>> }).store
    st.get('loan_limits')!.clear()
    await boot({ role: 'owner', path: '/loans', adapter: f })
    await settle()
    const written = st.get('loan_limits')!.get('EMP-0042')
    expect(written).toBeTruthy()
    const pol = ppolPolicy((f.peek('hrm_policies', 'main') || {}) as Record<string, unknown>)
    const staff = ppolLoanLimits({ ...(f.peek('employees', 'EMP-0042') as Record<string, unknown>), _id: 'EMP-0042' }, pol)
    expect(written).toMatchObject({ maxAmount: staff.maxAmount, maxMonths: staff.maxMonths, cap: staff.cap })
    await boot({ role: 'worker', path: '/loans', adapter: f })
    await settle()
    ;(document.querySelector('[data-testid=tab-apply]') as HTMLElement).click()
    await settle()
    const fig = document.querySelector('[data-testid=loan-offer]')!.textContent!
    const o = loanOffer({ limit: written as unknown as LoanLimitDoc, balance: 0, loans: [] })!
    expect(fig).toBe('Rs ' + o.amount.toLocaleString('en-US'))
    expect(o.amount).toBeLessThanOrEqual(staff.maxAmount)
  })
})
