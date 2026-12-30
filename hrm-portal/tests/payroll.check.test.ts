// The second check on a payslip (a status GATE, no money): Mustafa prepares, Afnan or Ammar checks, Mustafa clears. Ports of js/hrm.js _canCheckPayslips / _payCheckGate and
// js/payroll-individual.js _pindCheck, driven over the fake adapter (nothing real; invented people and figures). The two pure helpers are compared with the ORIGINAL js/hrm.js run in a vm.
import { describe, it, expect, beforeEach } from 'vitest'
import { FakeAdapter } from '@/data/fakeAdapter'
import { ScopedStore } from '@/data/scope'
import { approveSlip, canCheckPayslips, checkSlip, markPaid, paidPreflight, paySelected, payCheckGate, payNoCheckReason, payUnchecked, unapproveSlip, type PayEnv, type Row } from '@/stores/payrollWriter'
import { writerWorld, call, ser } from './payWorld'

const MON = { periodStart: '2026-11-01', periodEnd: '2026-11-30', month: '2026-11', cycle: 'monthly', periodLabel: 'November 2026', payDay: '2026-12-05' }
const emp = (o: Row = {}): Row => ({ name: 'Rabia Aslam', username: 'rabia', status: 'active', payCycle: 'monthly', payType: 'fixed', basicSalary: 60000, joinDate: '2025-01-01', paygrade: 'P2', k40UserId: '', advanceBalance: 5000, loanBalance: 20000, ...o })
/** An approved slip, prepared and approved by mustafa (the preparer), not yet checked. */
const slip = (o: Row = {}): Row => ({ employeeId: 'e1', employeeName: 'Rabia Aslam', ...MON, status: 'approved', createdVia: 'individual', rev: 3, payType: 'fixed', basicSalary: 60000, grossSalary: 60000, advanceDeduction: 1000, loanDeduction: 2000, purchasingDeduction: 0, otherDeductions: 0, totalDeductions: 3000, netPayable: 57000, approvedBy: 'mustafa', approvedByName: 'Mustafa', approvedAt: 1, manualAdjustments: [], ...o })
const CHECKED = { checkedBy: 'afnan', checkedByName: 'Afnan', checkedAt: 5, checkedNet: 57000 }
const seed = (s: Row = slip()): Record<string, Record<string, Row>> => ({
  employees: { e1: emp() },
  payslips: { s1: s },
  loans: { l1: { employeeId: 'e1', status: 'active', totalAmount: 24000, monthlyDeduction: 2000, remainingBalance: 20000, paymentHistory: [] } },
  advance_requests: { a1: { employeeId: 'e1', status: 'approved', amount: 5000, remainingBalance: 5000, approvedAt: 5 } },
})
let fake: FakeAdapter
const rowsOf = (c: string): Row[] => [...((fake['store'].get(c) as Map<string, Row> | undefined) ?? new Map<string, Row>()).entries()].map(([id, d]) => ({ ...d, _id: id }))
const NAMES: Record<string, string> = { afnan: 'Afnan', ammar: 'Ammar', mustafa: 'Mustafa' }
function env(u = 'afnan', over: Partial<PayEnv> = {}): PayEnv {
  const store = new ScopedStore(fake, { uid: 'u', role: u === 'mustafa' ? 'manager' : 'owner', username: u, empId: null } as never)
  return { store, u, name: NAMES[u] || u, canManage: true, canProcess: u !== 'mustafa', writeOn: true, log: undefined, lists: () => ({ slips: rowsOf('payslips'), emps: rowsOf('employees'), policies: null }), ...over }
}
const writes = () => fake.calls.filter((c) => c.op === 'set' || c.op === 'update' || c.op === 'add')
const PAY = { paidOn: '2026-12-02', handedOverBy: 'Mustafa' }
beforeEach(() => { fake = new FakeAdapter(seed()) })

describe('who may check, and the gate: the same as the original js/hrm.js', () => {
  it('only afnan and ammar', () => {
    const O = writerWorld()
    for (const u of ['afnan', 'ammar', 'mustafa', 'arfat', 'dev-owner', '', 'Afnan', 'afnan ', null, undefined]) {
      O.session = u === null || u === undefined ? null : { u, name: 'x' }
      expect(canCheckPayslips(u as never)).toBe(call(O, '_canCheckPayslips'))
    }
    expect(canCheckPayslips('afnan') && canCheckPayslips('ammar') && !canCheckPayslips('mustafa')).toBe(true)
  })
  it('the gate on 400 slips: approved needs a check whose net is the net now; nothing else is judged', () => {
    const O = writerWorld()
    const slips: unknown[] = [null, undefined, {}, { status: 'draft' }, { status: 'paid' }, { status: 'paid', paidExternally: true }]
    for (const status of ['draft', 'approved', 'paid', undefined]) for (const checkedBy of [undefined, null, '', 'afnan']) for (const checkedNet of [undefined, null, 57000, '57000', 56999, NaN]) for (const netPayable of [57000, 0, undefined])
      slips.push({ status, checkedBy, checkedNet, netPayable })
    expect(slips.length).toBeGreaterThan(190)
    for (const s of slips) expect(ser(payCheckGate(s as never))).toBe(ser(call(O, '_payCheckGate', s)))
    // the reason route too: 5 to 200 characters trimmed, from a payer only (the original judges _canManagePayslips() on its session)
    const reasons: unknown[] = [undefined, null, '', '    ', 'abcd', '  abcd  ', 'abcde', '  abcde  ', 'x'.repeat(200), ' ' + 'x'.repeat(200) + ' ', 'x'.repeat(201), 7, {}, ['abcdef']]
    for (const u of ['afnan', 'ammar', 'mustafa', 'arfat', 'worker1']) for (const reason of reasons) for (const s of slips) {
      O.session = { u, name: 'x' }
      expect(ser(payCheckGate(s as never, reason, ['afnan', 'ammar', 'mustafa'].includes(u)))).toBe(ser(call(O, '_payCheckGate', s, reason)))
    }
    for (const reason of reasons) expect(ser(payNoCheckReason(reason))).toBe(ser(call(O, '_payNoCheckReason', reason)))
    for (const s of slips) expect(payUnchecked(s as never)).toBe(call(O, '_payUnchecked', s))
  })
})

describe('check slip', () => {
  it('afnan checks an approved slip: who, when and the net seen are recorded, history and rev move, nothing else', async () => {
    const r = await checkSlip(env('afnan'), 's1', { expectedRev: 3, seen: { netPayable: 57000 } })
    expect(r).toMatchObject({ ok: true, rev: 4, status: 'approved' })
    const s = fake.peek('payslips', 's1')!
    expect(s).toMatchObject({ status: 'approved', checkedBy: 'afnan', checkedByName: 'Afnan', checkedNet: 57000, rev: 4, updatedBy: 'afnan', approvedBy: 'mustafa', netPayable: 57000 })
    expect(typeof s.checkedAt).toBe('number')
    expect((s.manualAdjustments as Row[]).map((h) => ({ by: h.by, reason: h.reason, changes: h.changes }))).toEqual([{ by: 'Afnan', reason: 'checked', changes: {} }])
    expect(fake.peek('employees', 'e1')).toMatchObject({ advanceBalance: 5000, loanBalance: 20000 })
    expect(fake.calls.filter((c) => c.op === 'transact').length).toBe(1)
  })
  it('ammar may too', async () => {
    expect(await checkSlip(env('ammar'), 's1')).toMatchObject({ ok: true })
    expect(fake.peek('payslips', 's1')).toMatchObject({ checkedBy: 'ammar', checkedByName: 'Ammar' })
  })
  it('mustafa and anyone else is refused, nothing written', async () => {
    for (const u of ['mustafa', 'arfat', 'dev-owner']) expect(await checkSlip(env(u), 's1')).toMatchObject({ ok: false, code: 'forbidden' })
    expect(writes()).toEqual([])
  })
  it('the person who approved it cannot check it', async () => {
    fake = new FakeAdapter(seed(slip({ approvedBy: 'afnan', approvedByName: 'Afnan' })))
    expect(await checkSlip(env('afnan'), 's1')).toMatchObject({ ok: false, code: 'same-person', message: 'Someone else must check this: you approved it.' })
    expect(writes()).toEqual([])
    expect(await checkSlip(env('ammar'), 's1')).toMatchObject({ ok: true })
  })
  it('a draft or a paid slip, or a slip already checked, is refused', async () => {
    for (const [o, code] of [[{ status: 'draft' }, 'not-approved'], [{ status: 'paid' }, 'already-paid'], [{ ...CHECKED }, 'already-checked']] as Array<[Row, string]>) {
      fake = new FakeAdapter(seed(slip(o)))
      expect(await checkSlip(env('afnan'), 's1')).toMatchObject({ ok: false, code })
      expect(writes()).toEqual([])
    }
    expect(await checkSlip(env('afnan'), 'nope')).toMatchObject({ ok: false, code: 'missing' })
  })
  it('judges what the checker saw: a moved revision or a different net is refused', async () => {
    expect(await checkSlip(env('afnan'), 's1', { expectedRev: 2 })).toMatchObject({ ok: false, code: 'stale' })
    expect(await checkSlip(env('afnan'), 's1', { seen: { netPayable: 58000 } })).toMatchObject({ ok: false, code: 'changed' })
    expect(writes()).toEqual([])
  })
  it('is off with the payroll write switch', async () => {
    expect(await checkSlip(env('afnan', { writeOn: false }), 's1')).toMatchObject({ ok: false, code: 'switch-off' })
  })
})

describe('mark paid needs the check (single, and inside the transaction)', () => {
  it('an unchecked approved slip is refused with a clear reason, nothing written', async () => {
    const r = await markPaid(env('mustafa'), 's1', PAY)
    expect(r).toMatchObject({ ok: false, code: 'not-checked', message: 'Not checked. Add a reason to pay it anyway.' })   // CHANGED: new wording, the reason route is offered
    expect(writes()).toEqual([])
    expect(paidPreflight(env('mustafa'), 's1', PAY)).toMatchObject({ ok: false, code: 'not-checked' })
  })
  it('the transaction refuses it too when the page is out of date (the page thinks it is checked, the database says not)', async () => {
    const stale = env('mustafa', { lists: () => ({ slips: [{ ...slip(CHECKED), _id: 's1' }], emps: rowsOf('employees'), policies: null }) })
    expect(await markPaid(stale, 's1', PAY)).toMatchObject({ ok: false, code: 'not-checked' })
    expect(writes()).toEqual([])
    expect(fake.peek('payslips', 's1')).toMatchObject({ status: 'approved' })
  })
  it('a check against another net counts as unchecked (CHANGED: code not-checked, it was check-stale), the page or the database', async () => {
    fake = new FakeAdapter(seed(slip({ ...CHECKED, checkedNet: 50000 })))
    expect(await markPaid(env('mustafa'), 's1', PAY)).toMatchObject({ ok: false, code: 'not-checked' })
    expect(writes()).toEqual([])
  })
  it('after the check, mustafa marks it paid and the money moves exactly as before', async () => {
    expect(await checkSlip(env('afnan'), 's1')).toMatchObject({ ok: true })
    const r = await markPaid(env('mustafa'), 's1', PAY)
    expect(r.ok).toBe(true)
    expect(fake.peek('payslips', 's1')).toMatchObject({ status: 'paid', paidBy: 'Mustafa', checkedBy: 'afnan', checkedNet: 57000 })
    expect(fake.peek('employees', 'e1')).toMatchObject({ advanceBalance: 4000, loanBalance: 18000 })
  })
  it('a slip paid before the feature (no check fields) is still a plain already-paid slip, never touched', async () => {
    fake = new FakeAdapter(seed(slip({ status: 'paid', paidOn: '2026-12-01', paidBy: 'Afnan' })))
    const before = JSON.stringify(fake.peek('payslips', 's1'))
    expect(await markPaid(env('mustafa'), 's1', PAY)).toMatchObject({ ok: false, code: 'already-paid' })
    expect(await unapproveSlip(env('afnan'), 's1')).toMatchObject({ ok: false, code: 'already-paid' })
    expect(await checkSlip(env('afnan'), 's1')).toMatchObject({ ok: false, code: 'already-paid' })
    expect(JSON.stringify(fake.peek('payslips', 's1'))).toBe(before)
    expect(payCheckGate(fake.peek('payslips', 's1'))).toBeNull()
  })
  it('Pay selected skips the unchecked ones and counts them', async () => {
    fake = new FakeAdapter({
      ...seed(slip(CHECKED)),
      payslips: { s1: slip(CHECKED), s2: slip({ employeeId: 'e2', employeeName: 'Omar Farooq' }), s3: slip({ employeeId: 'e3', employeeName: 'Hira S', ...CHECKED, checkedNet: 1 }) },
      employees: { e1: emp(), e2: emp({ name: 'Omar Farooq', username: 'omar', advanceBalance: 0, loanBalance: 0 }), e3: emp({ name: 'Hira S', username: 'hira', advanceBalance: 0, loanBalance: 0 }) },
    })
    const out = await paySelected(env('mustafa'), ['s1', 's2', 's3'], PAY)
    expect(out.map((x) => [x.id, x.r.ok, x.r.ok ? 'ok' : x.r.code])).toEqual([['s1', true, 'ok'], ['s2', false, 'not-checked'], ['s3', false, 'not-checked']])
    expect(fake.peek('payslips', 's2')).toMatchObject({ status: 'approved' })
    expect(fake.peek('payslips', 's3')).toMatchObject({ status: 'approved' })
    expect(fake.peek('payslips', 's1')).toMatchObject({ status: 'paid' })
  })
})

describe('anything that takes the approval away takes the check away', () => {
  it('unapprove clears all four fields and the history says so', async () => {
    fake = new FakeAdapter(seed(slip(CHECKED)))
    const r = await unapproveSlip(env('mustafa'), 's1', { expectedRev: 3 })
    expect(r).toMatchObject({ ok: true, status: 'draft' })
    const s = fake.peek('payslips', 's1')!
    expect(s).toMatchObject({ status: 'draft', approvedBy: null, checkedBy: null, checkedByName: null, checkedAt: null, checkedNet: null })
    expect((s.manualAdjustments as Row[]).map((h) => h.reason)).toEqual(['unapproved', 'check cleared'])
  })
  it('unapprove of an unchecked slip writes no check fields at all (the document keeps its shape)', async () => {
    await unapproveSlip(env('mustafa'), 's1')
    const s = fake.peek('payslips', 's1')!
    expect('checkedBy' in s).toBe(false)
    expect((s.manualAdjustments as Row[]).map((h) => h.reason)).toEqual(['unapproved'])
  })
  it('approving again after an edit needs a new check', async () => {
    fake = new FakeAdapter(seed(slip(CHECKED)))
    await unapproveSlip(env('mustafa'), 's1')
    fake = new FakeAdapter({ ...seed(), payslips: { s1: { ...fake.peek('payslips', 's1')!, deductionDetail: undefined } } })
    expect(await approveSlip(env('mustafa'), 's1')).toMatchObject({ ok: true })
    expect(await markPaid(env('mustafa'), 's1', PAY)).toMatchObject({ ok: false, code: 'not-checked' })
  })
})

describe('paid without a check: a payer with a typed reason may pay an unchecked slip', () => {
  const WHY = 'Afnan and Ammar are away, pay day is today'
  const logs: Array<[string, string]> = []
  const envL = (u: string, over: Partial<PayEnv> = {}) => env(u, { log: async (a, d) => { logs.push([a, d]) }, ...over })
  const flags = (id = 's1') => Object.keys(fake.peek('payslips', id) || {}).filter((k) => /^paidWithoutCheck/.test(k))
  beforeEach(() => { logs.length = 0 })
  it('refused without a usable reason, nothing written', async () => {
    for (const bad of [undefined, '', '    ', 'abcd', '  abc  ', 'x'.repeat(201)]) {
      expect(await markPaid(env('mustafa'), 's1', { ...PAY, paidWithoutCheckReason: bad })).toMatchObject({ ok: false, code: 'not-checked', message: 'Not checked. Add a reason to pay it anyway.' })
      expect(paidPreflight(env('mustafa'), 's1', { ...PAY, paidWithoutCheckReason: bad })).toMatchObject({ ok: false, code: 'not-checked' })
    }
    expect(writes()).toEqual([])
  })
  it('mustafa, afnan and ammar pay it with a reason: paid, flagged, history line, activity rows', async () => {
    for (const u of ['mustafa', 'afnan', 'ammar']) {
      fake = new FakeAdapter(seed(slip(u === 'mustafa' ? {} : {})))
      logs.length = 0
      const r = await markPaid(envL(u), 's1', { ...PAY, paidWithoutCheckReason: `  ${WHY}  ` })
      expect(r.ok).toBe(true)
      const s = fake.peek('payslips', 's1')!
      expect(s).toMatchObject({ status: 'paid', paidWithoutCheck: true, paidWithoutCheckReason: WHY, paidWithoutCheckBy: u, paidWithoutCheckByName: NAMES[u] })
      expect(typeof s.paidWithoutCheckAt).toBe('number')
      expect((s.manualAdjustments as Row[]).map((h) => [h.reason, h.by])).toEqual([['paid without check', NAMES[u]]])
      await Promise.resolve()
      expect(logs.map((l) => l[0])).toEqual(['Payslip paid', 'Payslip paid without check'])
      expect(fake.peek('employees', 'e1')).toMatchObject({ advanceBalance: 4000, loanBalance: 18000 })   // the money moves exactly as before
    }
  })
  it('5 and 200 characters are enough', async () => {
    expect((await markPaid(env('mustafa'), 's1', { ...PAY, paidWithoutCheckReason: '12345' })).ok).toBe(true)
    fake = new FakeAdapter(seed())
    expect((await markPaid(env('mustafa'), 's1', { ...PAY, paidWithoutCheckReason: 'y'.repeat(200) })).ok).toBe(true)
  })
  it('a login that may not manage payslips stays refused even with a reason, nothing written', async () => {
    expect(await markPaid(env('arfat', { canManage: false }), 's1', { ...PAY, paidWithoutCheckReason: WHY })).toMatchObject({ ok: false, code: 'forbidden' })
    expect(payCheckGate(slip(), WHY, false)).toMatchObject({ code: 'not-checked' })
    expect(writes()).toEqual([])
  })
  it('a checked slip pays with no reason and carries no flag field; a reason given anyway is ignored', async () => {
    fake = new FakeAdapter(seed(slip(CHECKED)))
    expect((await markPaid(env('mustafa'), 's1', PAY)).ok).toBe(true)
    expect(flags()).toEqual([])
    expect((fake.peek('payslips', 's1')!.manualAdjustments as Row[]).map((h) => h.reason)).toEqual([])
    fake = new FakeAdapter(seed(slip(CHECKED)))
    await markPaid(env('mustafa'), 's1', { ...PAY, paidWithoutCheckReason: WHY })
    expect(flags()).toEqual([])
  })
  it('a check against another net is treated as unchecked: needs the reason and is flagged', async () => {
    fake = new FakeAdapter(seed(slip({ ...CHECKED, checkedNet: 50000 })))
    expect(await markPaid(env('mustafa'), 's1', PAY)).toMatchObject({ ok: false, code: 'not-checked' })
    expect((await markPaid(env('mustafa'), 's1', { ...PAY, paidWithoutCheckReason: WHY })).ok).toBe(true)
    expect(fake.peek('payslips', 's1')).toMatchObject({ paidWithoutCheck: true, checkedNet: 50000 })
  })
  it('the transaction judges the live slip: a page that thinks it is unchecked while the database says checked pays with no flag', async () => {
    fake = new FakeAdapter(seed(slip(CHECKED)))
    const stale = envL('mustafa', { lists: () => ({ slips: [{ ...slip(), _id: 's1' }], emps: rowsOf('employees'), policies: null }) })
    expect((await markPaid(stale, 's1', { ...PAY, paidWithoutCheckReason: WHY })).ok).toBe(true)
    expect(flags()).toEqual([])
    await Promise.resolve()
    expect(logs.map((l) => l[0])).toEqual(['Payslip paid'])
  })
  it('Pay selected with one shared reason pays and flags the unchecked ones only; without it they are skipped', async () => {
    const mk = () => new FakeAdapter({
      ...seed(slip(CHECKED)),
      payslips: { s1: slip(CHECKED), s2: slip({ employeeId: 'e2', employeeName: 'Omar Farooq' }), s3: slip({ employeeId: 'e3', employeeName: 'Hira S', ...CHECKED, checkedNet: 1 }) },
      employees: { e1: emp(), e2: emp({ name: 'Omar Farooq', username: 'omar' }), e3: emp({ name: 'Hira S', username: 'hira' }) },
    })
    fake = mk()
    const out = await paySelected(env('mustafa'), ['s1', 's2', 's3'], { ...PAY, paidWithoutCheckReason: WHY })
    expect(out.every((x) => x.r.ok)).toBe(true)
    expect(['s1', 's2', 's3'].map((id) => flags(id).length > 0)).toEqual([false, true, true])
    fake = mk()
    const only = await paySelected(env('mustafa'), ['s1', 's2', 's3'], PAY)
    expect(only.map((x) => x.r.ok)).toEqual([true, false, false])
    expect(['s1', 's2', 's3'].every((id) => flags(id).length === 0)).toBe(true)
  })
  it('the registry accepts the five new fields (the portal rejects an unregistered one)', async () => {
    const reg = await import('@/data/registry')
    const f = JSON.stringify(reg)
    for (const k of ['paidWithoutCheck', 'paidWithoutCheckAt', 'paidWithoutCheckBy', 'paidWithoutCheckByName', 'paidWithoutCheckReason']) expect(f).toContain(`"${k}"`)
  })
})
