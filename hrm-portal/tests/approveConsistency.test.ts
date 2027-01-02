// Approve-time consistency check, HR portal side: an approval is refused when the person's pay type or pay basis changed since the payslip or the final settlement was prepared.
// Dummy people and amounts only (this repository is public).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { FakeAdapter } from '@/data/fakeAdapter'
import { FakeAttendanceSource } from '@/data/attendanceSource'
import { storedRow } from '@/data/registry'
import { freshSpanReader } from '@/logic/payrollDraft'
import { ScopedStore } from '@/data/scope'
import { devFixtureAdapter } from '@/data/devFixtures'
import { useExitsStore } from '@/stores/exits'
import { approveSlip, markPaid, saveDraft, type PayEnv, type Row } from '@/stores/payrollWriter'
import { pcorePayBasisChanged } from '@/logic/payrollCore'
import { boot, asChecker } from './helpers'

const CHANGED = 'Pay details changed since this was prepared. Rebuild it before approving.'

/* ───────── payslips ───────── */
const MON = { periodStart: '2026-11-01', periodEnd: '2026-11-30', month: '2026-11', cycle: 'monthly', periodLabel: 'November 2026', payDay: '2026-12-05' }
const emp = (o: Row = {}): Row => ({ name: 'Employee A', username: 'emp.a', status: 'active', payCycle: 'monthly', payType: 'fixed', basicSalary: 60000, joinDate: '2025-01-01', paygrade: 'P2', k40UserId: '', advanceBalance: 0, loanBalance: 0, ...o })
const slip = (o: Row = {}): Row => ({ employeeId: 'e1', employeeName: 'Employee A', ...MON, status: 'draft', createdVia: 'individual', rev: 3, payType: 'fixed', basicSalary: 60000, monthlyBasic: 60000, grossSalary: 60000, advanceDeduction: 0, loanDeduction: 0, purchasingDeduction: 0, otherDeductions: 0, totalDeductions: 0, netPayable: 60000, ...o })
let fake: FakeAdapter
const rowsOf = (c: string): Row[] => [...((fake['store'].get(c) as Map<string, Row> | undefined) ?? new Map<string, Row>()).entries()].map(([id, d]) => ({ ...d, _id: id }))
function env(stale?: { emps: Row[] }): PayEnv {
  const store = new ScopedStore(fake, { uid: 'u', role: 'owner', username: 'afnan', empId: null } as never)
  return { store, u: 'afnan', name: 'Afnan', canManage: true, canProcess: true, writeOn: true, log: undefined, lists: () => ({ slips: rowsOf('payslips'), emps: stale ? stale.emps : rowsOf('employees'), policies: null }) }
}
const PAY = { paidOn: '2026-12-02', handedOverBy: 'Afnan' }

describe('approve-time consistency: a saved payslip draft (portal)', () => {
  it('pcorePayBasisChanged: same person = false; a different type, basic or cycle = true; nothing stored to compare = false', () => {
    expect(pcorePayBasisChanged(slip(), emp())).toBe(false)
    expect(pcorePayBasisChanged(slip(), emp({ payType: 'piecesimple', basicSalary: 0 }))).toBe(true)
    expect(pcorePayBasisChanged(slip(), emp({ payType: 'piece' }))).toBe(true)
    expect(pcorePayBasisChanged(slip(), emp({ basicSalary: 65000 }))).toBe(true)
    expect(pcorePayBasisChanged(slip(), emp({ payCycle: 'weekly' }))).toBe(true)
    expect(pcorePayBasisChanged(slip({ payType: undefined }), emp({ payType: undefined }))).toBe(false)     // no type on either = fixed
    expect(pcorePayBasisChanged(slip({ monthlyBasic: undefined, cycle: undefined, basicSalary: 1 }), emp())).toBe(false)   // no copy of the basic stored: not judged on it
    expect(pcorePayBasisChanged(slip({ payType: 'piecesimple', basicSalary: 0, monthlyBasic: 0 }), emp({ payType: 'piecesimple', basicSalary: 1234 }))).toBe(false)   // a piece slip is not judged on the basic
  })
  it('a draft made at one basic is not approved after the basic changed (read inside the transaction), nothing written', async () => {
    fake = new FakeAdapter({ employees: { e1: emp({ basicSalary: 72000 }) }, payslips: { s1: slip() } })
    const stale = env({ emps: [{ ...emp(), _id: 'e1' }] })       // this page's copy of the person is the old one
    const before = JSON.stringify(fake.peek('payslips', 's1'))
    const r = await approveSlip(stale, 's1')
    expect(r).toMatchObject({ ok: false, code: 'changed', message: CHANGED })
    expect(JSON.stringify(fake.peek('payslips', 's1'))).toBe(before)
  })
  it('the same when the person was switched to the old piece type or to a different pay cycle after the page loaded', async () => {
    fake = new FakeAdapter({ employees: { e1: emp({ payType: 'piece', payCycle: 'weekly', cutMasterAlias: 'emp a' }) }, payslips: { s1: slip() } })
    const stale = env({ emps: [{ ...emp(), _id: 'e1' }] })
    expect(await approveSlip(stale, 's1')).toMatchObject({ ok: false })
    expect(fake.peek('payslips', 's1')!.status).toBe('draft')
    fake = new FakeAdapter({ employees: { e1: emp({ payCycle: 'fortnightly' }) }, payslips: { s1: slip() } })
    expect(await approveSlip(env({ emps: [{ ...emp(), _id: 'e1' }] }), 's1')).toMatchObject({ ok: false, code: 'changed', message: CHANGED })
  })
  it('an unchanged person is approved as before', async () => {
    fake = new FakeAdapter({ employees: { e1: emp() }, payslips: { s1: slip() } })
    expect(await approveSlip(env(), 's1')).toMatchObject({ ok: true, status: 'approved' })
  })
  it('saving a draft (recalculate) for a person switched to either kind of piece pay since the page loaded is refused inside the transaction, nothing written', async () => {
    const POL = { attendanceCountsFrom: '2026-11-01', workingDaysPerMonth: 26 }
    for (const e of [emp({ payType: 'piecesimple', basicSalary: 0 }), emp({ payType: 'piece', payCycle: 'weekly', cutMasterAlias: 'emp a', basicSalary: 0 })]) {
      fake = new FakeAdapter({ employees: { e1: e }, payslips: {}, hrm_policies: { main: POL } })
      const src = new FakeAttendanceSource({})
      const store = new ScopedStore(fake, { uid: 'u', role: 'owner', username: 'afnan', empId: null } as never)
      const lists = () => ({ slips: rowsOf('payslips'), emps: [{ ...emp({ payCycle: e.payCycle }), _id: 'e1' }] as Row[], policies: POL as Row | null })
      const en: PayEnv = { store, u: 'afnan', name: 'Afnan', canManage: true, canProcess: true, writeOn: true, log: undefined, lists, today: () => '2026-12-17', now: () => 1796000000000,
        readSpan: freshSpanReader({ source: () => src, listRange: (d, f, a, b) => store.listRange<Row>(d, f, a, b), people: () => lists().emps, rawPolicies: () => lists().policies, today: () => '2026-12-17', stored: (d, r) => storedRow(d, r) as Row }) }
      const r = await saveDraft(en, 'e1', e.payType === 'piece' ? '2026-11-02' : '2026-11-01', {})
      expect(r.ok).toBe(false)
      expect(fake.calls.filter((c) => c.op === 'set' || c.op === 'update' || c.op === 'add')).toEqual([])
    }
  })
})

describe('mark paid: a simple piece payslip of PKR 0 without its reason (portal)', () => {
  const zero = (o: Row = {}): Row => slip({ status: 'approved', payType: 'piecesimple', basicSalary: 0, monthlyBasic: 0, grossSalary: 0, netPayable: 0, pieceSimpleGross: 0, pieceSimpleLines: [], checkedBy: 'ammar', checkedByName: 'Ammar', checkedAt: 5, checkedNet: 0, ...o })
  it('is refused with a plain message and nothing is written; with a reason it is paid', async () => {
    fake = new FakeAdapter({ employees: { e1: emp({ payType: 'piecesimple', basicSalary: 0 }) }, payslips: { s1: zero() } })
    const r = await markPaid(env(), 's1', PAY)
    expect(r).toMatchObject({ ok: false, code: 'zero-pay-reason' })
    expect(fake.peek('payslips', 's1')!.status).toBe('approved')
    fake = new FakeAdapter({ employees: { e1: emp({ payType: 'piecesimple', basicSalary: 0 }) }, payslips: { s1: zero({ zeroPayReason: 'No pieces cut this month' }) } })
    expect((await markPaid(env(), 's1', PAY)).ok).toBe(true)
  })
})

/* ───────── final settlement ───────── */
const p6 = () => devFixtureAdapter({ p6: true })
let errors: string[] = []
beforeEach(() => { errors = []; vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a.map(String).join(' '))) })
afterEach(() => vi.restoreAllMocks())
const input = { type: 'resignation', noticeGivenDate: '2026-11-10', lastWorkingDay: '2026-12-30', reason: 'Moving to another city' }
async function prepared(f: ReturnType<typeof p6>) {
  await boot({ role: 'owner', path: '/home', adapter: f })
  const s = useExitsStore()
  await s.load()
  await s.start('EMP-0043', input)
  for (const to of ['notice', 'clearance']) expect((await s.move('EMP-0043', to, '')).ok).toBe(true)
  await flushPromises()
  const rev = f.peek('employee_exits', 'EMP-0043')!.rev as number
  expect((await s.prepare('EMP-0043', { payFrom: '2026-12-01' }, rev)).ok).toBe(true)
  await flushPromises()
  return s
}
const setEmp = (f: ReturnType<typeof p6>, patch: Row) => { const m = f['store'].get('employees') as Map<string, Row>; m.set('EMP-0043', { ...m.get('EMP-0043'), ...patch }) }

describe('approve-time consistency: a final settlement (portal)', () => {
  it('an unchanged person: a second approver approves it', async () => {
    const f = p6()
    const s = await prepared(f)
    asChecker('ammar')
    const r = await s.approve('EMP-0043', '')
    expect(r.ok).toBe(true)
  })
  it('refused when the basic salary, the advance or the loan changed since it was prepared; nothing written', async () => {
    for (const patch of [{ basicSalary: 99000 }, { advanceBalance: 1 }, { loanBalance: 1 }]) {
      const f = p6()
      const s = await prepared(f)
      const cur = f.peek('employees', 'EMP-0043') as Row
      setEmp(f, { basicSalary: cur.basicSalary, ...Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, k === 'basicSalary' ? v : (Number(cur[k]) || 0) + (v as number)])) })
      asChecker('ammar')
      await flushPromises()
      const before = JSON.stringify(f.peek('employee_exits', 'EMP-0043'))
      const r = await s.approve('EMP-0043', '')
      expect(r.ok).toBe(false)
      expect(r.message).toMatch(/changed since the settlement was prepared/)
      expect(JSON.stringify(f.peek('employee_exits', 'EMP-0043'))).toBe(before)
    }
  })
  it('refused when the person was switched to simple piece pay (or back) since it was prepared', async () => {
    const f = p6()
    const s = await prepared(f)
    setEmp(f, { payType: 'piecesimple' })
    asChecker('ammar')
    const r = await s.approve('EMP-0043', '')
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/pay type of this person changed since the settlement was prepared/)
  })
})
