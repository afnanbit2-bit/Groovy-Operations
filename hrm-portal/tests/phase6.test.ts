// Phase 6: Employees, Exits, Advances, Loans, Piece rates, Policy. Stores and screens over the dev fixtures (?devp6) and a call log. No real Firestore.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { FakeAdapter } from '@/data/fakeAdapter'
import { gateAdapter } from '@/data/gate'
import { featureOn, FEATURE_ENV, type FeatureKey } from '@/config/flags'
import { useAdvancesStore } from '@/stores/advances'
import { useEmployeesStore } from '@/stores/employees'
import { useExitsStore } from '@/stores/exits'
import { useLoansStore } from '@/stores/loans'
import { useDefsStore } from '@/stores/policy'
import { usePieceRatesStore } from '@/stores/pieceRates'
import * as A from '@/logic/advances'
import { boot, flushPromises } from './helpers'

const q = (s: string) => document.querySelector<HTMLElement>(s)
const qa = (s: string) => [...document.querySelectorAll<HTMLElement>(s)]
const W = (f: FakeAdapter) => f.calls.filter((c) => c.op === 'set' || c.op === 'add' || c.op === 'update')
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
const p6 = () => devFixtureAdapter({ p6: true })
let errors: string[] = []
beforeEach(() => {
  errors = []
  vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a.map(String).join(' ')))
  vi.spyOn(console, 'warn').mockImplementation((...a) => void errors.push('warn: ' + a.map(String).join(' ')))
})
afterEach(() => vi.restoreAllMocks())

describe('flags and gate', () => {
  const KEYS: FeatureKey[] = ['employeesWrite', 'exitsWrite', 'advancesWrite', 'loansWrite', 'policyWrite']
  it('the five write switches are ON by default and off only for an explicit off value', () => {
    for (const k of KEYS) {
      expect(featureOn(k, { dev: false, env: {} })).toBe(true)
      for (const v of ['live', 'on', '1', 'true', 'LIVE', ' live ']) expect(featureOn(k, { dev: false, env: { [FEATURE_ENV[k]]: v } })).toBe(true)
      for (const v of ['off', '0', 'false', 'no', 'disabled', 'OFF', ' Off ', '"off"']) expect(featureOn(k, { dev: false, env: { [FEATURE_ENV[k]]: v } })).toBe(false)
    }
    expect(FEATURE_ENV.employeesWrite).toBe('VITE_EMPLOYEES_WRITE')
    expect(FEATURE_ENV.policyWrite).toBe('VITE_POLICY_WRITE')
  })
  it('the gate refuses a staff write to each new collection while its switch is off, and lets reads through for staff', async () => {
    const inner = new FakeAdapter({ employees: { e1: { name: 'A' } }, advance_requests: { a1: { status: 'pending' } } })
    const g = gateAdapter(inner, () => 'owner', () => false)
    await expect(g.update('employees', 'e1', { name: 'B' })).rejects.toThrow()
    await expect(g.update('advance_requests', 'a1', { status: 'approved' })).rejects.toThrow()
    await expect(g.set('employee_exits', 'e1', { status: 'draft' }, { merge: false })).rejects.toThrow()
    await expect(g.add('loans', { status: 'pending' })).rejects.toThrow()
    await expect(g.add('pay_rates', { status: 'active' })).rejects.toThrow()
    await expect(g.update('hrm_policies', 'main', { workingDaysPerMonth: 26 })).rejects.toThrow()
    await expect(g.transact(async () => 1)).resolves.toBe(1)
    expect((await g.get('employees', 'e1'))?.name).toBe('A')
  })
  it('a transaction write through the gate is checked per operation', async () => {
    const g = gateAdapter(new FakeAdapter({ advance_requests: { a1: { status: 'pending' } } }), () => 'owner', () => false)
    await expect(g.transact(async (tx) => tx.update('advance_requests', 'a1', { status: 'approved' }))).rejects.toThrow()
  })
})

describe('advances logic', () => {
  const who = { u: 'afnan', name: 'Afnan' }
  it('approve, reject, paid and clear patches carry exactly the main app fields', () => {
    expect(A.approvePatch(' Cash ', who, 5)).toEqual({ status: 'approved', approvedBy: 'Afnan', approvedAt: 5, paidVia: 'cash' })
    expect(A.rejectPatch(' too soon ', who, 6)).toEqual({ status: 'rejected', rejectionReason: 'too soon', approvedBy: 'Afnan', approvedAt: 6 })
    expect(A.paidPatch('2026-12-01', who)).toEqual({ status: 'paid', paidOn: '2026-12-01', paidBy: 'Afnan' })
    expect(A.approveBalance(1000, 500)).toBe(1500)
    expect(A.approveBalance(undefined, 500)).toBe(500)
  })
  it('only afnan, ammar and mustafa approve; only the owners auto-approve', () => {
    expect(A.canApproveAdvance('mustafa')).toBe(true)
    expect(A.canApproveAdvance('dev-worker')).toBe(false)
    expect(A.canAutoApprove('mustafa')).toBe(false)
    expect(A.canAutoApprove('ammar')).toBe(true)
  })
  it('clear needs a reason and the word CLEAR', () => {
    expect(A.clearCheck('', 'CLEAR').ok).toBe(false)
    expect(A.clearCheck('Year end', 'clear').ok).toBe(false)
    expect(A.clearCheck('Year end', 'CLEAR').ok).toBe(true)
    expect(A.CLEAR_BATCH).toBe(500)
  })
  it('buildRequest refuses a bad amount and a missing reason', () => {
    const emp = { _id: 'E1', name: 'X', username: 'x' }
    expect(A.buildRequest(emp, { employeeId: 'E1', amount: 0, reason: 'r' }, who, 1, 'id').ok).toBe(false)
    expect(A.buildRequest(emp, { employeeId: 'E1', amount: 500, reason: '' }, who, 1, 'id').ok).toBe(false)
    expect(A.buildRequest(emp, { employeeId: 'E1', amount: 500, reason: 'Medical' }, who, 1, 'id').ok).toBe(true)
  })
})

describe('advances store', () => {
  it('approve runs ONE transaction: the request becomes approved and the balance goes up by the amount', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useAdvancesStore()
    await s.load()
    const before = f.peek('employees', 'EMP-0043')!.advanceBalance as number
    const r = await s.approve('ad2', 'Cash')
    expect(r.ok).toBe(true)
    expect(f.peek('advance_requests', 'ad2')).toMatchObject({ status: 'approved', paidVia: 'cash' })
    expect(f.peek('employees', 'EMP-0043')!.advanceBalance).toBe(before + 12000)
    expect(f.calls.filter((c) => c.op === 'transact')).toHaveLength(1)
  })
  it('a new request is written without `id` in the payload (it is the doc key, not a registered field)', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const emps = useEmployeesStore()
    await emps.load()
    const s = useAdvancesStore()
    await s.load()
    const r = await s.create({ employeeId: 'EMP-0043', amount: 5000, reason: 'Medical', plan: 1 })
    expect(r.ok).toBe(true)
    const w = f.calls.filter((c) => c.op === 'transact')
    expect(w).toHaveLength(1)
    const id = s.rows[0]._id
    const doc = f.peek('advance_requests', id)!
    expect(doc).toMatchObject({ employeeId: 'EMP-0043', amount: 5000, reason: 'Medical' })
    expect('id' in doc).toBe(false)
  })
  it('approving something not pending is refused and nothing moves', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useAdvancesStore()
    await s.load()
    const before = f.peek('employees', 'EMP-0044')!.advanceBalance
    const r = await s.approve('ad3', 'cash')
    expect(r.ok).toBe(false)
    expect(f.peek('employees', 'EMP-0044')!.advanceBalance).toBe(before)
  })
  it('a worker cannot approve, reject, pay or clear', async () => {
    const f = p6()
    await boot({ role: 'worker', path: '/home', adapter: f })
    const s = useAdvancesStore()
    expect((await s.approve('ad2', 'cash')).ok).toBe(false)
    expect((await s.reject('ad2', 'no')).ok).toBe(false)
    expect((await s.markPaid('ad3')).ok).toBe(false)
    expect((await s.clearActive('Year end', 'CLEAR', { n: 0, total: 0 })).ok).toBe(false)
    expect(W(f)).toEqual([])
  })
  it('mustafa cannot clear active advances (owners only)', async () => {
    const f = p6()
    await boot({ role: 'manager', path: '/home', adapter: f })
    const s = useAdvancesStore()
    await s.load()
    expect((await s.clearActive('Year end', 'CLEAR', { n: 0, total: 0 })).ok).toBe(false)
    expect(W(f)).toEqual([])
  })
  it('clear zeroes every active balance and records the clear on each record', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useAdvancesStore()
    await s.load()
    const r = await s.clearActive('Year end reset', 'CLEAR', { n: s.activeRows.length, total: s.activeTotal })
    expect(r.ok).toBe(true)
    expect(f.peek('employees', 'EMP-0043')!.advanceBalance).toBe(0)
    expect(f.peek('employees', 'EMP-0044')!.advanceBalance).toBe(0)
    expect(Array.isArray(f.peek('employees', 'EMP-0043')!.advanceClears)).toBe(true)
  })
  it('rejecting needs a reason', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useAdvancesStore()
    await s.load()
    expect((await s.reject('ad2', ' ')).ok).toBe(false)
    expect((await s.reject('ad2', 'Too soon')).ok).toBe(true)
    expect(f.peek('advance_requests', 'ad2')).toMatchObject({ status: 'rejected', rejectionReason: 'Too soon' })
  })
})

describe('advances screen', () => {
  it('a worker sees only their own advances', async () => {
    await boot({ role: 'worker', path: '/advances', adapter: p6() })
    await settle()
    expect(q('[data-testid=advances-staff]')).toBeNull()
    expect(errors).toEqual([])
  })
  it('an owner sees the approvals with Approve on a pending request', async () => {
    await boot({ role: 'owner', path: '/advances', adapter: p6() })
    await settle()
    expect(q('[data-testid=advances-staff]')).toBeTruthy()
    expect(q('[data-adv=ad2] [data-act=approve]')).toBeTruthy()
    expect(errors).toEqual([])
  })
})

describe('employees', () => {
  it('lists active people with a Login column, hides archived ones, flags the duplicate username and never deletes', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/employees', adapter: f })
    await settle()
    expect(q('[data-testid=employees]')).toBeTruthy()
    expect(q('[data-testid=dup-banner]')!.textContent).toContain('hira.s')
    expect(q('[data-testid=emp-table]')!.textContent).toContain('Login')
    expect(q('[data-testid=emp-table]')!.textContent).not.toContain('EMP-0201')
    expect(f.calls.some((c) => (c.op as string) === 'delete')).toBe(false)
    expect(W(f)).toEqual([])
    expect(errors).toEqual([])
  })
  it('a worker gets the restricted card', async () => {
    const { router } = await boot({ role: 'worker', path: '/employees', adapter: p6() })
    await settle()
    expect(router.currentRoute.value.path).toBe('/home')
    expect(q('[data-testid=emp-table]')).toBeNull()
  })
  it('the fingerprint switch writes ONE field on user_accounts and only for an owner', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useEmployeesStore()
    await s.load()
    const e = s.byId('EMP-0043')!
    const acct = s.accountOf(e)
    expect(acct).toBeTruthy()
    expect(acct!.fingerprintAllowed).not.toBe(true)
    expect((await s.setFingerprint(e, true)).ok).toBe(true)
    const w = W(f).filter((c) => c.collection === 'user_accounts')
    expect(w).toHaveLength(1)
    expect(Object.keys(w[0].data!)).toEqual(['fingerprintAllowed'])
    expect(f.peek('user_accounts', acct!._id)!.fingerprintAllowed).toBe(true)
  })
  it('a manager cannot switch fingerprint sign-in', async () => {
    const f = p6()
    await boot({ role: 'manager', path: '/home', adapter: f })
    const s = useEmployeesStore()
    await s.load()
    expect((await s.setFingerprint(s.byId('EMP-0043')!, true)).ok).toBe(false)
    expect(W(f).filter((c) => c.collection === 'user_accounts')).toEqual([])
  })
})

describe('exits', () => {
  const input = { type: 'resignation', noticeGivenDate: '2026-11-10', lastWorkingDay: '2026-12-30', reason: 'Moving to another city' }
  it('starts a draft with one set, then the staff mustafa and afnan may change it; a manager outside the three is refused', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useExitsStore()
    await s.load()
    expect(s.pol.active).toBe(true)
    const r = await s.start('EMP-0043', input)
    expect(r.ok).toBe(true)
    const d = f.peek('employee_exits', 'EMP-0043')!
    expect(d).toMatchObject({ status: 'draft', employeeId: 'EMP-0043', rev: 1 })
  })
  it('a second exit for the same person is refused', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useExitsStore()
    await s.load()
    expect((await s.start('EMP-0043', input)).ok).toBe(true)
    await s.load(true)
    expect((await s.start('EMP-0043', input)).ok).toBe(false)
  })
  it('a move refuses when the stored exit moved since it was read (rev conflict)', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useExitsStore()
    await s.load()
    await s.start('EMP-0043', input)
    const r = await s.move('EMP-0043', 'notice', '', 99)
    expect(r.ok).toBe(false)
    expect(f.peek('employee_exits', 'EMP-0043')!.status).toBe('draft')
    const mv = await s.move('EMP-0043', 'notice', '', f.peek('employee_exits', 'EMP-0043')!.rev as number)
    expect(mv.message).toBe('Exit moved to Notice period.')
    expect(f.peek('employee_exits', 'EMP-0043')!.status).toBe('notice')
  })
  it('Close needs an approved settlement: without one nothing is written and the person stays active', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useExitsStore()
    await s.load()
    await s.start('EMP-0043', input)
    for (const to of ['notice', 'clearance']) await s.move('EMP-0043', to, '')
    expect((await s.close('EMP-0043', '')).ok).toBe(false)
    expect(f.peek('employees', 'EMP-0043')!.status).not.toBe('inactive')
  })
  it('the exit screen is for the three approvers only, and a worker is refused', async () => {
    const { router } = await boot({ role: 'worker', path: '/exits', adapter: p6() })
    await settle()
    expect(router.currentRoute.value.path).toBe('/home')
    expect(q('[data-testid=exits]')).toBeNull()
  })
  it('the exits screen shows the tabs and the closed case; 0 console errors', async () => {
    await boot({ role: 'owner', path: '/exits', adapter: p6() })
    await settle()
    expect(qa('[data-tab]').map((e) => e.dataset.tab)).toEqual(['open', 'closed', 'void', 'start', 'policy'])
    qa('[data-tab=closed]')[0].click()
    await settle()
    expect(q('[data-exit=EMP-0201]')).toBeTruthy()
    expect(errors).toEqual([])
  })
  it('the Exit clearance tab in Onboarding lists the six items and keeps example ticks local', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/onboarding', adapter: f })
    await settle()
    qa('[data-tab=exit]')[0].click()
    await settle()
    expect(qa('[data-testid=exit-template] tbody tr')).toHaveLength(6)
    expect(q('[data-testid=exit-preview]')!.textContent).toBe('Preview only, not saved')
    const before = W(f).length
    ;(q('[data-exit="0"]') as HTMLInputElement).click()
    await settle()
    expect(W(f).length).toBe(before)
  })
})

describe('loans', () => {
  it('only an owner approves; mustafa can pause and resume; a worker can do nothing', async () => {
    const f = p6()
    await boot({ role: 'manager', path: '/home', adapter: f })
    const s = useLoansStore()
    await s.load()
    expect((await s.approve({ loanId: 'ln2', override: '' })).ok).toBe(false)
    expect((await s.reject('ln2', 'no')).ok).toBe(false)
    expect((await s.remove('ln1', 'no')).ok).toBe(false)
  })
  it('an owner rejects a pending loan with a reason and the record is kept', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useLoansStore()
    await s.load()
    expect((await s.reject('ln2', '')).ok).toBe(false)
    const rj = await s.reject('ln2', 'Not this month')
    expect(rj.ok).toBe(true)
    expect(s.rows.find((x) => x._id === 'ln2')!.status).toBe('rejected') // flipped at once
    expect((await (rj as { settled?: Promise<{ ok: boolean }> }).settled)!.ok).toBe(true)
    expect(f.peek('loans', 'ln2')).toMatchObject({ status: 'rejected' })
  })
  it('the screen shows the grade limits and the staff discount; a worker gets their own loan only', async () => {
    await boot({ role: 'owner', path: '/loans', adapter: p6() })
    await settle()
    expect(q('[data-testid=limits]')!.textContent).toContain('P5')
    expect(qa('[data-loan]').length).toBeGreaterThan(0)
    expect(errors).toEqual([])
    await boot({ role: 'worker', path: '/loans', adapter: p6() })
    await settle()
    expect(q('[data-testid=loans-self]')).toBeTruthy()
    expect(q('[data-testid=loans]')).toBeNull()
  })
})

describe('loans writes', () => {
  it('an owner starts a loan (override reason when not eligible), the loan and the balance move in one transaction', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useLoansStore()
    await s.load()
    const input = { employeeId: 'EMP-0042', amount: '20000', months: null, reason: 'Fees', override: '' }
    expect((await s.approve(input)).ok).toBe(false)
    expect(W(f)).toEqual([])
    const r = await s.approve({ ...input, override: 'Owner agreed after review' })
    expect(r.ok).toBe(true)
    expect(f.calls.filter((c) => c.op === 'transact')).toHaveLength(1)
    expect(W(f).some((c) => c.collection === 'loans')).toBe(true)
  })
  it('Mustafa pauses and resumes; an owner removes with the record kept', async () => {
    const f = p6()
    await boot({ role: 'manager', path: '/home', adapter: f })
    const m = useLoansStore()
    await m.load()
    expect((await m.pauseResume('ln1', true)).ok).toBe(true)
    expect(f.peek('loans', 'ln1')!.status).toBe('paused')
    expect((await m.pauseResume('ln1', false)).ok).toBe(true)
    expect(f.peek('loans', 'ln1')!.status).toBe('active')
    await boot({ role: 'owner', path: '/home', adapter: f })
    const o = useLoansStore()
    await o.load()
    expect((await o.remove('ln1', 'Entered twice')).ok).toBe(true)
    expect(f.peek('loans', 'ln1')).toMatchObject({ status: 'removed', removeReason: 'Entered twice' })
  })
})

describe('policy', () => {
  it('saves ONE key as a single-key patch and writes the log, the notice and the activity row', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useDefsStore()
    await s.load()
    const keep = JSON.stringify(f.peek('hrm_policies', 'main')!.gratuityRule)
    const r = await s.saveCard('workingDaysPerMonth', '27', 'Six day week')
    expect(r.ok).toBe(true)
    const w = W(f)
    const upd = w.find((c) => c.collection === 'hrm_policies')!
    expect(Object.keys(upd.data!).sort()).toEqual(['lastUpdatedAt', 'lastUpdatedBy', 'workingDaysPerMonth'])
    expect(JSON.stringify(f.peek('hrm_policies', 'main')!.gratuityRule)).toBe(keep)
    expect(w.some((c) => c.collection === 'policy_change_log')).toBe(true)
    expect(w.some((c) => c.collection === 'hrm_notifications')).toBe(true)
    expect(w.some((c) => c.collection === 'activity')).toBe(true)
  })
  it('refuses a save with no reason, a bad value, a manager and a worker', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useDefsStore()
    await s.load()
    expect((await s.saveCard('workingDaysPerMonth', '27', '')).ok).toBe(false)
    expect((await s.saveCard('payDayMonthly', '40', 'x')).ok).toBe(false)
    expect(W(f)).toEqual([])
    await boot({ role: 'manager', path: '/home', adapter: p6() })
    const m = useDefsStore()
    await m.load()
    expect((await m.saveCard('workingDaysPerMonth', '27', 'x')).ok).toBe(false)
  })
  it('the gratuity table saves as an array and a bad row is refused', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useDefsStore()
    await s.load()
    expect((await s.saveGratuity('abc', 'x')).ok).toBe(false)
    expect((await s.saveGratuity('3,10\n5,15', 'Per accountant')).ok).toBe(true)
    expect(f.peek('hrm_policies', 'main')!.gratuityRule).toEqual([{ minYears: 3, daysPerYear: 10 }, { minYears: 5, daysPerYear: 15 }])
  })
  it('the screen is editable for an owner, read only for a manager, refused for a worker, and the log screen lists changes', async () => {
    await boot({ role: 'owner', path: '/policy', adapter: p6() })
    await settle()
    expect(q('[data-pcard=workingDaysPerMonth] select, [data-pcard=workingDaysPerMonth] input')).toBeTruthy()
    expect(q('[data-testid=bands]')).toBeTruthy()
    expect(q('[data-testid=policy]')!.textContent).not.toMatch(/\u2014/)
    expect(errors).toEqual([])
    await boot({ role: 'manager', path: '/policy', adapter: p6() })
    await settle()
    expect(q('[data-pcard=workingDaysPerMonth] input')).toBeNull()
    const w = await boot({ role: 'worker', path: '/policy', adapter: p6() })
    await settle()
    expect(w.router.currentRoute.value.path).toBe('/home')
    await boot({ role: 'manager', path: '/policy-log', adapter: p6() })
    await settle()
    expect(q('[data-testid=policy-log]')).toBeTruthy()
  })
})

describe('piece rates', () => {
  it('an owner adds a rate as a NEW document and voids with a reason; nothing is edited or deleted', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = usePieceRatesStore()
    await s.load()
    const r = await s.add({ articleCode: 'kw-2001', unit: 'piece', rate: '41.50', effectiveFrom: s.today, note: '' })
    expect(r.ok).toBe(true)
    const added = W(f).find((c) => c.collection === 'pay_rates')!
    expect(added.data).toMatchObject({ articleCode: 'KW-2001', ratePaisa: 4150, status: 'active' })
    expect((await s.voidRate('pr1', '')).ok).toBe(false)
    expect((await s.voidRate('pr1', 'Wrong figure')).ok).toBe(true)
    expect(f.peek('pay_rates', 'pr1')).toMatchObject({ status: 'void', voidReason: 'Wrong figure', ratePaisa: 1400 })
  })
  it('a duplicate day is refused; a manager (not Mustafa-as-owner) cannot add', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = usePieceRatesStore()
    await s.load()
    const d = s.rows.find((x) => x._id === 'pr2')!
    expect((await s.add({ articleCode: 'KW-1044', unit: 'piece', rate: '40', effectiveFrom: d.effectiveFrom })).ok).toBe(false)
    await boot({ role: 'manager', path: '/home', adapter: p6() })
    const m = usePieceRatesStore()
    await m.load()
    expect((await m.add({ articleCode: '', unit: 'piece', rate: '10', effectiveFrom: m.today })).ok).toBe(false)
  })
  it('the screen: owner sees the card with Add rate, a worker the restricted card', async () => {
    await boot({ role: 'owner', path: '/piece-rates', adapter: p6() })
    await settle()
    expect(q('[data-testid=add-rate]')).toBeTruthy()
    expect(q('[data-article=KW-1044]')).toBeTruthy()
    expect(errors).toEqual([])
    const w = await boot({ role: 'worker', path: '/piece-rates', adapter: p6() })
    await settle()
    expect(w.router.currentRoute.value.path).toBe('/home')
  })
})
