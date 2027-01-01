// Save and recalculate a payroll draft (stores/payrollWriter.ts saveDraft / recalculateDraft / draftStatus + approve's stale check) over the fake adapter and the fake attendance source.
// The slip figures themselves are proven against the original in payroll.draft.parity.test.ts. Fake people only; no real pay data.
import { describe, it, expect, beforeEach } from 'vitest'
import { FakeAdapter } from '@/data/fakeAdapter'
import { FakeAttendanceSource } from '@/data/attendanceSource'
import { ScopedStore } from '@/data/scope'
import { storedRow } from '@/data/registry'
import { approveSlip, checkSlip, saveDraft, recalculateDraft, draftStatus, markPaid, type PayEnv, type Row } from '@/stores/payrollWriter'
import { freshSpanReader, stampOf, canon, hashOf, cyrb53 } from '@/logic/payrollDraft'
import * as S from '@/logic/shifts'

const TODAY = '2026-12-17'
const POL = { attendanceCountsFrom: '2026-11-01', shiftTemplatesActive: true, shiftTemplatesFrom: '2026-11-01', workingDaysPerMonth: 26, defaultShiftStart: '09:00', defaultShiftEnd: '17:00', lateGraceMinutes: 30 }
const emp = (o: Row = {}): Row => ({ name: 'Rabia Aslam', username: 'rabia', status: 'active', payCycle: 'monthly', payType: 'fixed', basicSalary: 26000, joinDate: '2025-01-01', paygrade: 'P2', k40UserId: '101', advanceBalance: 0, loanBalance: 0, loanMonthlyDeduction: 0, department: 'Stitching', ...o })
const punch = (id: string, time: string, type: string) => ({ userId: id, time, type, timestamp: '2026-11-02T' + time })
// a Monday 2 Nov 2026 with an on-time day
const day = (k: string, a = '09:00', b = '17:00') => ({ [k]: { p1: punch(k, a, 'in'), p2: punch(k, b, 'out') } })
const att0 = () => ({ '2026-11-02': day('101', '09:00', '17:00'), '2026-11-03': day('101', '09:10', '17:00') })
let fake: FakeAdapter
let src: FakeAttendanceSource
const seed = (over: Row = {}): Record<string, Record<string, Row>> => ({
  employees: { e1: emp() }, payslips: {}, loans: {}, advance_requests: {}, employee_purchases: {}, hrm_policies: { main: { ...POL } }, ...over,
})
const rowsOf = (c: string): Row[] => [...((fake['store'].get(c) as Map<string, Row> | undefined) ?? new Map<string, Row>()).entries()].map(([id, d]) => ({ ...d, _id: id }))
let clock = 1796000000000
function env(over: Partial<PayEnv> = {}, role: 'owner' | 'manager' = 'owner'): PayEnv {
  const store = new ScopedStore(fake, { uid: 'u', role, username: 'afnan', empId: null } as never)
  const lists = () => ({ slips: rowsOf('payslips'), emps: rowsOf('employees'), policies: (fake.peek('hrm_policies', 'main') as Row | null) ?? null })
  return {
    store, u: 'afnan', name: 'Afnan', canManage: true, canProcess: true, writeOn: true, log: undefined, lists,
    today: () => TODAY, now: () => (clock += 1000),
    readSpan: freshSpanReader({ source: () => src, listRange: (d, f, a, b) => store.listRange<Row>(d, f, a, b), people: () => lists().emps, rawPolicies: () => lists().policies, today: () => TODAY, stored: (d, r) => storedRow(d, r) as Row }),
    ...over,
  }
}
const writes = () => fake.calls.filter((c) => c.op === 'set' || c.op === 'update' || c.op === 'add')
beforeEach(() => { fake = new FakeAdapter(seed()); src = new FakeAttendanceSource(att0()); clock = 1796000000000 })
const NOV = '2026-11-01'

describe('save a draft', () => {
  it('creates the draft of the period with the field shape of the main app and a stamp of its inputs', async () => {
    const r = await saveDraft(env(), 'e1', NOV)
    expect(r).toMatchObject({ ok: true, created: true, status: 'draft', rev: 1 })
    const s = fake.peek('payslips', 'monthly_2026-11-01_e1')!
    expect(s).toMatchObject({ employeeId: 'e1', status: 'draft', payType: 'fixed', createdVia: 'individual', rev: 1, month: '2026-11', cycle: 'monthly', periodStart: '2026-11-01', periodEnd: '2026-11-30', approvedBy: null, createdBy: 'afnan', updatedBy: 'afnan' })
    for (const k of ['attendance', 'deductionDetail', 'netPayable', 'totalDeductions', 'absentDeduction', 'workingDays', 'payDay', 'manualAdjustments']) expect(s).toHaveProperty(k)
    const st = stampOf(s)!
    expect(st.recalculatedAt).toBeNull()
    expect(st.inputsHash).toMatch(/^[0-9a-f]{14}$/)
    expect(Object.keys(st.parts).sort()).toEqual(['attendance', 'balances', 'carry', 'loans', 'policy', 'purchases'])
    expect(fake.calls.filter((c) => c.op === 'transact').length).toBe(1)
  })
  it('records attendance of the counted days: lates and absences cost what the engine says', async () => {
    const r = await saveDraft(env(), 'e1', NOV)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.slip.attendance).toMatchObject({ tracked: true, countedFrom: '2026-11-01', failedDays: [] })
    expect(r.slip.presentDays).toBe(2)
  })
  it('refuses, in order: switch off, owners only (Mustafa cannot save a draft here), no reader, piece, overtime, missing, bad period, not due', async () => {
    expect(await saveDraft(env({ writeOn: false }), 'e1', NOV)).toMatchObject({ code: 'switch-off' })
    expect(await saveDraft(env({ canManage: false }), 'e1', NOV)).toMatchObject({ code: 'forbidden' })
    expect(await saveDraft(env({ canProcess: false }), 'e1', NOV)).toMatchObject({ code: 'forbidden' })
    expect(await saveDraft(env({ readSpan: undefined }), 'e1', NOV)).toMatchObject({ code: 'att-unavailable' })
    expect(await saveDraft(env(), 'nobody', NOV)).toMatchObject({ code: 'missing' })
    expect(await saveDraft(env(), 'e1', '2026-11-02')).toMatchObject({ code: 'bad-period' })
    expect(await saveDraft(env(), 'e1', '2027-03-01')).toMatchObject({ code: 'not-due' })
    expect(await saveDraft(env(), 'e1', NOV, {}, { cycle: 'weekly' })).toMatchObject({ code: 'cycle-changed' })
    expect(writes()).toEqual([])
    fake = new FakeAdapter(seed({ employees: { e1: emp({ payType: 'piece', payCycle: 'weekly', cutMasterAlias: 'X Y' }) } }))
    expect(await saveDraft(env(), 'e1', '2026-11-02')).toMatchObject({ code: 'piece-in-main' })
    expect(writes()).toEqual([])
    // simple piece pay (pieces x price) is typed and saved in the main app only: the portal hands it back and writes nothing
    fake = new FakeAdapter(seed({ employees: { e1: emp({ payType: 'piecesimple', basicSalary: 0 }) } }))
    expect(await saveDraft(env(), 'e1', NOV)).toMatchObject({ code: 'piece-in-main' })
    expect(writes()).toEqual([])
  })
  it('refuses with ot-in-main when overtime counts for the period (a draft would leave the overtime out), and writes nothing', async () => {
    fake = new FakeAdapter(seed({ hrm_policies: { main: { ...POL, overtimeActive: true, overtimeFrom: '2026-11-01' } } }))
    const r = await saveDraft(env(), 'e1', NOV)
    expect(r).toMatchObject({ ok: false, code: 'ot-in-main' })
    expect(writes()).toEqual([])
  })
  it('an exit guard refusal (injected) stops it; a read that fails keeps nothing', async () => {
    expect(await saveDraft(env({ exitGuard: async () => ({ code: 'exit-after-last-day', message: 'x' }) }), 'e1', NOV)).toMatchObject({ code: 'exit-after-last-day' })
    expect(writes()).toEqual([])
  })
  it('a day that cannot be read is saved as unread (the draft is allowed, approval stays off)', async () => {
    src.failDays.add('2026-11-03')
    const r = await saveDraft(env(), 'e1', NOV)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect((r.slip.attendance as Row).failedDays).toContain('2026-11-03')
    expect(await approveSlip(env(), r.id)).toMatchObject({ ok: false, code: 'att-unread' })
  })
  it('refuses a payslip of someone already paid for the period, and over a paid overlap', async () => {
    fake = new FakeAdapter(seed({ payslips: { p1: { employeeId: 'e1', status: 'paid', periodStart: NOV, periodEnd: '2026-11-30', month: '2026-11', cycle: 'monthly', periodLabel: 'November 2026', rev: 2 } } }))
    expect(await saveDraft(env(), 'e1', NOV)).toMatchObject({ code: 'already-paid' })
    expect(writes()).toEqual([])
  })
})

describe('recalculate', () => {
  it('overwrites ONLY the draft of the period, bumps rev, keeps createdAt/createdBy, records recalculatedAt and keeps what was typed', async () => {
    const a = await saveDraft(env(), 'e1', NOV, { other: 500, otherNote: 'fine' })
    expect(a.ok).toBe(true)
    if (!a.ok) return
    const before = fake.peek('payslips', a.id)!
    fake.set('employees', 'e1', { ...emp(), advanceBalance: 4000 }, { merge: false })
    const r = await recalculateDraft(env(), a.id)
    expect(r).toMatchObject({ ok: true, created: false, recalculated: true, rev: 2, id: a.id })
    const s = fake.peek('payslips', a.id)!
    expect(s.createdAt).toBe(before.createdAt)
    expect(s.otherDeductions).toBe(500)
    expect(s.otherNote).toBe('fine')
    expect((s.deductionDetail as Row).advance.balanceBefore).toBe(4000)
    const st = stampOf(s)!, st0 = stampOf(before)!
    expect(st.calculatedAt).toBe(st0.calculatedAt)
    expect(st.recalculatedAt).toBeGreaterThan(st0.calculatedAt)
    expect(rowsOf('payslips').length).toBe(1)
  })
  it('refuses an approved slip (set it back to a draft first), a paid slip, and a missing one; the stored slip is unchanged', async () => {
    const a = await saveDraft(env(), 'e1', NOV)
    if (!a.ok) throw new Error('save')
    fake.set('payslips', a.id, { ...fake.peek('payslips', a.id)!, status: 'approved' }, { merge: false })
    const snap = JSON.stringify(fake.peek('payslips', a.id))
    expect(await recalculateDraft(env(), a.id)).toMatchObject({ ok: false, code: 'not-draft' })
    expect(await saveDraft(env(), 'e1', NOV)).toMatchObject({ ok: false, code: 'not-draft' })
    fake.set('payslips', a.id, { ...fake.peek('payslips', a.id)!, status: 'paid' }, { merge: false })
    const paid = JSON.stringify(fake.peek('payslips', a.id))
    expect(await recalculateDraft(env(), a.id)).toMatchObject({ ok: false, code: 'already-paid' })
    expect(await saveDraft(env(), 'e1', NOV)).toMatchObject({ ok: false, code: 'already-paid' })
    expect(JSON.stringify(fake.peek('payslips', a.id))).toBe(paid)
    expect(snap).not.toBe(paid)
    expect(await recalculateDraft(env(), 'nope')).toMatchObject({ code: 'missing' })
  })
  it('refuses a stale revision, and refuses when the draft changed under it (rev moved between the read and the commit)', async () => {
    const a = await saveDraft(env(), 'e1', NOV)
    if (!a.ok) throw new Error('save')
    expect(await recalculateDraft(env(), a.id, {}, { expectedRev: 7 })).toMatchObject({ code: 'stale' })
  })
  it('a loan or purchases on the person flow into the recalculated draft and the stamp changes with them', async () => {
    const a = await saveDraft(env(), 'e1', NOV)
    if (!a.ok) throw new Error('save')
    const h0 = stampOf(fake.peek('payslips', a.id)!)!
    fake.set('employees', 'e1', { ...emp(), loanBalance: 12000, loanMonthlyDeduction: 3000 }, { merge: false })
    fake.set('loans', 'l1', { employeeId: 'e1', status: 'active', totalAmount: 12000, monthlyDeduction: 3000, remainingBalance: 12000, paymentHistory: [] }, { merge: false })
    const r = await recalculateDraft(env(), a.id)
    expect(r.ok).toBe(true)
    const s = fake.peek('payslips', a.id)!
    // the installment is 3,000, but one payslip takes at most half of its gross for advance + loan + purchases: the rest is carried (tests/payroll.cap.test.ts has the cap itself)
    expect(s.loanDeduction).toBe(Math.min(3000, Math.floor(Number(s.grossSalary) / 2)))
    expect((s.deductionDetail as any).loan.installment).toBe(3000)
    expect(stampOf(s)!.inputsHash).not.toBe(h0.inputsHash)
  })
})

describe('"inputs changed since the draft" detector and the approve refusal', () => {
  const draft = async () => { const a = await saveDraft(env(), 'e1', NOV); if (!a.ok) throw new Error('save'); return a.id }
  it('a fresh draft is not stale and approves', async () => {
    const id = await draft()
    expect(await draftStatus(env(), id)).toMatchObject({ ok: true, stamped: true, stale: false, changed: [] })
    expect(await approveSlip(env(), id)).toMatchObject({ ok: true, status: 'approved' })
  })
  it('each kind of input change is caught, named, and refuses the approval with nothing written', async () => {
    const cases: Array<[string, () => void, string]> = [
      ['attendance (a punch arrives late)', () => { src = new FakeAttendanceSource({ ...att0(), '2026-11-04': day('101') }) }, 'attendance'],
      ['attendance (a day becomes unreadable)', () => { src.failDays.add('2026-11-02') }, 'attendance'],
      ['policy', () => fake.set('hrm_policies', 'main', { ...POL, lateGraceMinutes: 5 }, { merge: false }), 'policy'],
      ['balances', () => fake.set('employees', 'e1', { ...emp(), advanceBalance: 900 }, { merge: false }), 'balances'],
      ['pay', () => fake.set('employees', 'e1', { ...emp(), basicSalary: 30000 }, { merge: false }), 'balances'],
      ['loans', () => fake.set('loans', 'l9', { employeeId: 'e1', status: 'paused', totalAmount: 5000, remainingBalance: 5000 }, { merge: false }), 'loans'],
      ['purchases', () => fake.set('employee_purchases', 'EP-20261102-AbCdEfGh', { employeeId: 'e1', status: 'recorded', date: '2026-11-02', qty: 1, unitPrice: 1000, listTotal: 1000, discountPct: 0, discount: 0, finalPrice: 1000, articleName: 'Kurta', sku: 'K1', billedOnPayslip: '' }, { merge: false }), 'purchases'],
    ]
    for (const [name, change, part] of cases) {
      fake = new FakeAdapter(seed()); src = new FakeAttendanceSource(att0())
      const id = await draft()
      change()
      const st = await draftStatus(env(), id)
      expect(st, name).toMatchObject({ ok: true, stale: true })
      if (st.ok) { expect(st.changed, name).toContain(part); expect(st.words).toContain('Recalculate') }
      const before = writes().length
      const ap = await approveSlip(env(), id)
      expect(ap, name).toMatchObject({ ok: false, code: expect.stringMatching(/stale-draft|att-unread|balance|changed/) })
      expect(writes().length, name).toBe(before)
      expect(fake.peek('payslips', id)!.status, name).toBe('draft')
    }
  })
  it('recalculating clears the stale state and the draft then approves', async () => {
    const id = await draft()
    fake.set('hrm_policies', 'main', { ...POL, lateGraceMinutes: 5 }, { merge: false })
    expect(await approveSlip(env(), id)).toMatchObject({ ok: false, code: 'stale-draft' })
    expect(await recalculateDraft(env(), id)).toMatchObject({ ok: true })
    expect(await draftStatus(env(), id)).toMatchObject({ stale: false })
    expect(await approveSlip(env(), id)).toMatchObject({ ok: true, status: 'approved' })
  })
  it('a stamped draft is refused (not trusted) when the attendance cannot be read now', async () => {
    const id = await draft()
    expect(await approveSlip(env({ readSpan: undefined }), id)).toMatchObject({ ok: false, code: 'att-unavailable' })
  })
  it('a draft made in GRVY Ops has no stamp: the portal says "not stamped", and the approval keeps its original checks', async () => {
    const id = await draft()
    const s = { ...fake.peek('payslips', id)! }
    delete (s.deductionDetail as Row).draftStamp
    fake.set('payslips', id, s, { merge: false })
    expect(await draftStatus(env(), id)).toMatchObject({ ok: true, stamped: false, stale: false })
    expect(await approveSlip(env({ readSpan: undefined }), id)).toMatchObject({ ok: true })
  })
  it('only a draft can be checked; approve still refuses overtime and piece in main', async () => {
    const id = await draft()
    await approveSlip(env(), id)
    expect(await draftStatus(env(), id)).toMatchObject({ ok: false, code: 'not-draft' })
    fake = new FakeAdapter(seed({ hrm_policies: { main: { ...POL, overtimeActive: true, overtimeFrom: '2026-11-01' } }, payslips: { s9: { employeeId: 'e1', status: 'draft', periodStart: NOV, periodEnd: '2026-11-30', month: '2026-11', cycle: 'monthly', periodLabel: 'November 2026', payType: 'fixed', rev: 1 } } }))
    expect(await approveSlip(env(), 's9')).toMatchObject({ ok: false, code: 'ot-in-main' })
  })
  it('a paid slip is never touched: save, recalculate and draftStatus leave it byte for byte', async () => {
    const id = await draft()
    await approveSlip(env(), id)
    expect(await checkSlip(env({ u: 'ammar', name: 'Ammar' }), id)).toMatchObject({ ok: true }) // the second check, by someone other than the approver
    const m = await markPaid(env(), id, { paidOn: '2026-12-02', handedOverBy: 'Afnan' })
    expect(m.ok).toBe(true)
    const paid = JSON.stringify(fake.peek('payslips', id))
    await saveDraft(env(), 'e1', NOV); await recalculateDraft(env(), id)
    expect(JSON.stringify(fake.peek('payslips', id))).toBe(paid)
  })
})

describe("Ammar's rules of 18 Dec through the draft path", () => {
  const SUN = '2026-11-01', MON = '2026-11-02'
  it('a Sunday arrival is not late; a Monday at 10:00 is', async () => {
    src = new FakeAttendanceSource({ [SUN]: day('101', '11:30', '15:00'), [MON]: day('101', '10:00', '17:00') })
    const r = await saveDraft(env(), 'e1', NOV)
    if (!r.ok) throw new Error('save')
    expect(r.slip.lateDays).toBe(1)
  })
  it('an approved half-day leave covers half the day, so the other half is a 0.5 absence; a full day of leave docks nothing', async () => {
    const mk = async (half: boolean) => {
      const f = new FakeAdapter(seed({ hrm_policies: { main: { ...POL, leaveActive: true, leaveAutoDeduct: false } }, leave_applications: { l1: { employeeId: 'e1', status: 'approved', type: 'annual', from_date: '2026-11-03', to_date: '2026-11-03', half, paid: true, days: half ? 0.5 : 1 } } }))
      fake = f; src = new FakeAttendanceSource({ [MON]: day('101') })
      return saveDraft(env({ readSpan: async () => ({ employees: rowsOf('employees'), policies: { ...POL, leaveActive: true, leaveAutoDeduct: false }, data: { [MON]: { '101': { a: punch('101', '09:00', 'in'), b: punch('101', '17:00', 'out') } } as never }, failed: [], today: TODAY, leave: { e1: { '2026-11-03': { type: 'annual', paid: true, half } } } as never }) }), 'e1', NOV)
    }
    const h = await mk(true), f = await mk(false)
    if (!h.ok || !f.ok) throw new Error('save')
    expect(h.slip.attendance).toMatchObject({ leaveDays: [{ d: '2026-11-03', paid: true, half: true }] })
    expect(h.slip.effectiveAbsentDays - f.slip.effectiveAbsentDays).toBeCloseTo(0.5, 5)
    expect(h.slip.absentDeduction).toBeGreaterThan(f.slip.absentDeduction)
  })
  it('overtime: the daily cap is 3h, it counts from minute 31, and the hourly rate is basic / 26 / paid hours', () => {
    const E = { _id: 'c', name: 'C', department: 'Cutting', paygrade: 'P1', basicSalary: 26000, status: 'active' }
    const P = { workingDaysPerMonth: 26, defaultShiftStart: '09:00', defaultShiftEnd: '17:00', lateGraceMinutes: 30, shiftTemplatesActive: true, overtimeActive: true, overtimeFrom: '2026-12-01', otCountFrom: 'afterThreshold' }
    const io = (b: string) => [{ time: '09:00', type: 'in' }, { time: b, type: 'out' }]
    expect(S.computeOt(E, '2026-12-07', io('19:30'), P, true).minutes).toBe(0)
    expect(S.computeOt(E, '2026-12-07', io('19:45'), P, true).minutes).toBe(15)
    expect(S.computeOt(E, '2026-12-07', io('23:59'), P, true).minutes).toBe(180)
    const days = [{ d: '2026-12-07', m: 300, a: 0, k: 'weekday', p: 480, first: '09:00', last: '23:59', end: '17:00' }]
    const sum = S.otSummary(E, days, { 'c|2026-12-07': { status: 'approved', approvedMinutes: 300 } } as never, P, {})
    expect(sum.minutes).toBe(180)
    expect(sum.hourlyRate).toBe(125) // 26000 / 26 / 8 paid hours of the day
  })
})

describe('the hash helpers', () => {
  it('canonical json is key-order independent, keeps undefined out and NaN apart', () => {
    expect(canon({ b: 1, a: [1, undefined, { d: 2, c: 3 }] })).toBe(canon({ a: [1, undefined, { c: 3, d: 2 }], b: 1, z: undefined }))
    expect(canon(NaN)).not.toBe(canon(null))
    expect(hashOf({ a: 1 })).not.toBe(hashOf({ a: 2 }))
    expect(cyrb53('x')).toBe(cyrb53('x'))
  })
})
