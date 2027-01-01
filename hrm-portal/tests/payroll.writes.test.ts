// Phase 7 writer: mark paid, approve, unapprove over the fake adapter. Every refusal code of the main app's writers is driven here and each leaves the database untouched; the happy path is
// checked field by field against what js/hrm.js _payMarkPaidTx writes. (The pure decisions inside are compared with the original JS in payroll.writer.parity.test.ts.)
import { describe, it, expect, beforeEach } from 'vitest'
import { FakeAdapter } from '@/data/fakeAdapter'
import { gateAdapter } from '@/data/gate'
import { ScopedStore } from '@/data/scope'
import { approveSlip, markPaid, paySelected, unapproveSlip, overtimeCounts, type PayEnv, type Row } from '@/stores/payrollWriter'

const MON = { periodStart: '2026-11-01', periodEnd: '2026-11-30', month: '2026-11', cycle: 'monthly', periodLabel: 'November 2026', payDay: '2026-12-05' }
const emp = (o: Row = {}): Row => ({ name: 'Rabia Aslam', username: 'rabia', status: 'active', payCycle: 'monthly', payType: 'fixed', basicSalary: 60000, joinDate: '2025-01-01', paygrade: 'P2', k40UserId: '', advanceBalance: 5000, loanBalance: 20000, ...o })
const slip = (o: Row = {}): Row => ({ employeeId: 'e1', employeeName: 'Rabia Aslam', ...MON, status: 'approved', createdVia: 'individual', rev: 3, payType: 'fixed', basicSalary: 60000, grossSalary: 60000, advanceDeduction: 1000, loanDeduction: 2000, purchasingDeduction: 0, otherDeductions: 0, totalDeductions: 3000, netPayable: 57000, checkedBy: 'ammar', checkedByName: 'Ammar', checkedAt: 5, checkedNet: 57000, ...o })
const seed = (): Record<string, Record<string, Row>> => ({
  employees: { e1: emp() },
  payslips: { s1: slip() },
  loans: { l1: { employeeId: 'e1', status: 'active', totalAmount: 24000, monthlyDeduction: 2000, remainingBalance: 20000, paymentHistory: [] } },
  advance_requests: { a1: { employeeId: 'e1', status: 'approved', amount: 5000, remainingBalance: 5000, approvedAt: 5 } },
})
let fake: FakeAdapter
const rowsOf = (c: string): Row[] => [...((fake['store'].get(c) as Map<string, Row> | undefined) ?? new Map<string, Row>()).entries()].map(([id, d]) => ({ ...d, _id: id }))
function env(over: Partial<PayEnv> = {}, adapter: FakeAdapter = fake, role: 'owner' | 'manager' = 'owner'): PayEnv {
  const store = new ScopedStore(adapter, { uid: 'u', role, username: 'afnan', empId: null } as never)
  return {
    store, u: 'afnan', name: 'Afnan', canManage: true, canProcess: true, writeOn: true, log: undefined,
    lists: () => ({ slips: rowsOf('payslips'), emps: rowsOf('employees'), policies: null }),
    ...over,
  }
}
const writes = (f: FakeAdapter = fake) => f.calls.filter((c) => c.op === 'set' || c.op === 'update' || c.op === 'add')
const PAY = { paidOn: '2026-12-02', handedOverBy: 'Afnan' }
beforeEach(() => { fake = new FakeAdapter(seed()) })

describe('mark paid', () => {
  it('pays in ONE transaction and writes exactly what _payMarkPaidTx writes', async () => {
    const r = await markPaid(env(), 's1', PAY)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(fake.calls.filter((c) => c.op === 'transact').length).toBe(1)
    const s = fake.peek('payslips', 's1')!
    expect(s).toMatchObject({ status: 'paid', paidOn: '2026-12-02', paidBy: 'Afnan', handedOverBy: 'Afnan', appliedLoans: [{ loanId: 'l1', amount: 2000 }], appliedAdvances: [{ requestId: 'a1', amount: 1000 }] })
    expect(s.applied).toMatchObject({ by: 'afnan', advance: 1000, loan: 2000 })
    expect(fake.peek('employees', 'e1')).toMatchObject({ advanceBalance: 4000, loanBalance: 18000 })
    expect(fake.peek('loans', 'l1')).toMatchObject({ remainingBalance: 18000 })
    expect((fake.peek('loans', 'l1')!.paymentHistory as Row[])[0]).toMatchObject({ month: '2026-11', slipId: 's1', amountDeducted: 2000, remainingAfter: 18000 })
    expect(fake.peek('advance_requests', 'a1')).toMatchObject({ remainingBalance: 4000 })
    expect(r.notes).toEqual([])
  })
  it('settles a loan or advance that reaches zero', async () => {
    fake = new FakeAdapter({ ...seed(), employees: { e1: emp({ advanceBalance: 1000, loanBalance: 2000 }) }, loans: { l1: { employeeId: 'e1', status: 'active', totalAmount: 24000, remainingBalance: 2000, paymentHistory: [] } }, advance_requests: { a1: { employeeId: 'e1', status: 'approved', amount: 1000, remainingBalance: 1000, approvedAt: 5 } } })
    const r = await markPaid(env(), 's1', PAY)
    expect(r.ok).toBe(true)
    expect(fake.peek('loans', 'l1')).toMatchObject({ status: 'completed', remainingBalance: 0 })
    expect(fake.peek('advance_requests', 'a1')).toMatchObject({ status: 'paid', remainingBalance: 0, paidOn: '2026-12-02' })
  })
  it('refuses with balance-changed when the balance no longer covers the deduction, nothing written', async () => {
    fake = new FakeAdapter({ ...seed(), employees: { e1: emp({ advanceBalance: 100 }) } })
    const r = await markPaid(env(), 's1', PAY)
    expect(r).toMatchObject({ ok: false, code: 'balance-changed' })
    expect(writes()).toEqual([])
  })
  it('refuses with loan-changed when a calculated loan lost its active record', async () => {
    fake = new FakeAdapter({ ...seed(), payslips: { s1: slip({ deductionDetail: { loan: { calc: true } } }) }, loans: { l1: { employeeId: 'e1', status: 'paused', totalAmount: 24000, remainingBalance: 20000 } } })
    const r = await markPaid(env(), 's1', PAY)
    expect(r).toMatchObject({ ok: false, code: 'loan-changed' })
    expect(writes()).toEqual([])
  })
  it('refuses in the main app\'s order: forbidden, switch off, missing, paid, not approved, bad details', async () => {
    expect(await markPaid(env({ canManage: false }), 's1', PAY)).toMatchObject({ code: 'forbidden' })
    expect(await markPaid(env({ writeOn: false }), 's1', PAY)).toMatchObject({ code: 'switch-off' })
    expect(await markPaid(env(), 'nope', PAY)).toMatchObject({ code: 'missing' })
    expect(await markPaid(env(), 's1', { paidOn: '2099-01-01', handedOverBy: 'Afnan' })).toMatchObject({ code: 'paid-in-future' })
    expect(await markPaid(env(), 's1', { paidOn: '2026-12-02', handedOverBy: '  ' })).toMatchObject({ code: 'no-handover' })
    expect(await markPaid(env(), 's1', { paidOn: '2026-10-01', handedOverBy: 'A' })).toMatchObject({ code: 'paid-before-period' })
    fake = new FakeAdapter({ ...seed(), payslips: { s1: slip({ status: 'draft' }) } })
    expect(await markPaid(env(), 's1', PAY)).toMatchObject({ code: 'not-approved' })
    fake = new FakeAdapter({ ...seed(), payslips: { s1: slip({ status: 'paid' }) } })
    expect(await markPaid(env(), 's1', PAY)).toMatchObject({ code: 'already-paid' })
    expect(writes()).toEqual([])
  })
  it('refuses when a paid payslip of an overlapping period exists', async () => {
    fake = new FakeAdapter({ ...seed(), payslips: { s1: slip(), p0: slip({ status: 'paid', periodStart: '2026-11-16', periodEnd: '2026-12-15', month: '2026-11', cycle: 'fortnightly', periodLabel: '16 Nov to 15 Dec 2026' }) } })
    const r = await markPaid(env(), 's1', PAY)
    expect(r).toMatchObject({ ok: false, code: 'overlap' })
    expect(fake.peek('payslips', 's1')!.status).toBe('approved')
  })
  it('a payslip that another tab paid between the read and the commit is refused on the re-read', async () => {
    let once = true
    fake.beforeCommit = () => { if (once) { once = false; fake['store'].get('payslips')!.set('s1', slip({ status: 'paid' })) } }
    const r = await markPaid(env(), 's1', PAY)
    expect(r).toMatchObject({ ok: false, code: 'already-paid' })
    expect(fake.peek('loans', 'l1')).toMatchObject({ remainingBalance: 20000 })
  })
  it('the gate refuses the whole transaction while the switch is off: nothing commits', async () => {
    const inner = new FakeAdapter(seed()); fake = inner
    const gated = gateAdapter(inner, () => 'owner', () => false)
    const r = await markPaid(env({}, gated as never), 's1', PAY)
    expect(r.ok).toBe(false)
    expect(writes(inner)).toEqual([])
    expect(inner.peek('payslips', 's1')!.status).toBe('approved')
  })
  it('the gate lets it through when only the payroll switch is on (employees, loans and advance_requests open for it)', async () => {
    const inner = new FakeAdapter(seed()); fake = inner
    const gated = gateAdapter(inner, () => 'owner', (k) => k === 'payrollWrite')
    expect((await markPaid(env({}, gated as never), 's1', PAY)).ok).toBe(true)
  })
  it('pays selected one at a time and reports each', async () => {
    fake = new FakeAdapter({ ...seed(), payslips: { s1: slip(), s2: slip({ employeeId: 'e2', employeeName: 'Z', status: 'draft' }) }, employees: { e1: emp(), e2: emp({ name: 'Z' }) } })
    const out = await paySelected(env(), ['s1', 's2'], PAY)
    expect(out.map((o) => (o.r.ok ? 'ok' : (o.r as { code: string }).code))).toEqual(['ok', 'not-approved'])
  })
})

describe('mark paid: purchases extension', () => {
  const pur = (o: Row = {}): Row => ({ employeeId: 'e1', status: 'recorded', finalPrice: 800, date: '2026-11-10', billedOnPayslip: '', ...o })
  const withPur = (): Record<string, Record<string, Row>> => ({
    ...seed(),
    payslips: { s1: slip({ purchaseIds: ['EP-20261110-AAAAAAAA'], creditIds: [], purchasingDeduction: 800, deductionDetail: { purchases: { items: [{ id: 'EP-20261110-AAAAAAAA', finalPrice: 800 }], credits: [], itemsTotal: 800, creditsTotal: 0 } } }) },
    employee_purchases: { 'EP-20261110-AAAAAAAA': pur() },
  })
  it('bills the purchase in the same commit', async () => {
    fake = new FakeAdapter(withPur())
    const r = await markPaid(env(), 's1', PAY)
    expect(r.ok).toBe(true)
    expect(fake.peek('employee_purchases', 'EP-20261110-AAAAAAAA')).toMatchObject({ status: 'billed', billedOnPayslip: 's1' })
  })
  it('refuses with purchases-changed when the purchase was billed elsewhere, nothing written', async () => {
    const w = withPur(); w.employee_purchases['EP-20261110-AAAAAAAA'] = pur({ status: 'billed', billedOnPayslip: 'other' })
    fake = new FakeAdapter(w)
    expect(await markPaid(env(), 's1', PAY)).toMatchObject({ ok: false, code: 'purchases-changed' })
    expect(writes()).toEqual([])
  })
  it('refuses a payslip that lists purchases no extension wants (extension-missing is the fail-closed code)', async () => {
    const w = withPur(); w.payslips.s1.purchaseIds = ['not-an-id']
    fake = new FakeAdapter(w)
    const r = await markPaid(env(), 's1', PAY)
    expect(r.ok).toBe(false)
    expect(writes()).toEqual([])
  })
})

describe('approve and unapprove', () => {
  it('approves a stored draft and bumps the revision', async () => {
    fake = new FakeAdapter({ ...seed(), payslips: { s1: slip({ status: 'draft' }) } })
    const r = await approveSlip(env(), 's1', { expectedRev: 3 })
    expect(r).toMatchObject({ ok: true, rev: 4, status: 'approved' })
    expect(fake.peek('payslips', 's1')).toMatchObject({ status: 'approved', approvedBy: 'afnan', approvedByName: 'Afnan', rev: 4, updatedBy: 'afnan' })
  })
  it('refuses a stale revision, an approved or paid slip, changed balances, a missing person', async () => {
    fake = new FakeAdapter({ ...seed(), payslips: { s1: slip({ status: 'draft' }) } })
    expect(await approveSlip(env(), 's1', { expectedRev: 1 })).toMatchObject({ code: 'stale' })
    fake = new FakeAdapter({ ...seed(), payslips: { s1: slip({ status: 'draft', deductionDetail: { advance: { balanceBefore: 4000 }, loan: { balanceBefore: 20000 } } }) } })
    expect(await approveSlip(env(), 's1')).toMatchObject({ code: 'changed' })
    fake = new FakeAdapter({ ...seed(), payslips: { s1: slip({ status: 'approved' }) } })
    expect(await approveSlip(env(), 's1')).toMatchObject({ code: 'not-draft' })
    fake = new FakeAdapter({ ...seed(), payslips: { s1: slip({ status: 'draft', employeeId: 'gone' }) } })
    expect(await approveSlip(env(), 's1')).toMatchObject({ code: 'missing' })
    expect(await approveSlip(env({ canManage: false }), 's1')).toMatchObject({ code: 'forbidden' })
    expect(await approveSlip(env({ writeOn: false }), 's1')).toMatchObject({ code: 'switch-off' })
  })
  it('hands a piece payslip and an overtime period back to the main app instead of guessing', async () => {
    fake = new FakeAdapter({ ...seed(), employees: { e1: emp({ payType: 'piece', payCycle: 'weekly', cutMasterAlias: 'rabia a' }) }, payslips: { s1: slip({ status: 'draft', payType: 'piece', cycle: 'weekly', periodStart: '2026-11-02', periodEnd: '2026-11-08', periodLabel: '2 to 8 Nov 2026' }) } })
    expect(await approveSlip(env(), 's1')).toMatchObject({ code: 'piece-in-main' })
    fake = new FakeAdapter({ ...seed(), employees: { e1: emp({ payType: 'piecesimple', basicSalary: 0 }) }, payslips: { s1: slip({ status: 'draft', payType: 'piecesimple', basicSalary: 0 }) } })
    expect(await approveSlip(env(), 's1')).toMatchObject({ code: 'piece-in-main' })
    expect(overtimeCounts({ payType: 'fixed', paygrade: 'P1', k40UserId: '7' }, { periodStart: '2026-11-01', periodEnd: '2026-11-30' }, null)).toBe(false)
  })
  it('a stale screen cannot approve a slip that turned into a simple piece slip (the check inside the transaction)', async () => {
    // the portal's cached lists still say "fixed"; the database already holds the piece-simple draft (made in the main app after the portal page loaded)
    fake = new FakeAdapter({ ...seed(), payslips: { s1: slip({ status: 'draft', payType: 'piecesimple', basicSalary: 0, pieceSimpleLines: [{ variant: 'A', qty: 1, pricePaisa: 100, amount: 1 }], pieceSimpleGross: 1 }) } })
    const stale = env({ lists: () => ({ slips: [{ ...slip({ status: 'draft' }), _id: 's1' }], emps: [{ ...emp(), _id: 'e1' }], policies: null }) })
    const before = JSON.stringify(fake.peek('payslips', 's1'))
    expect(await approveSlip(stale, 's1')).toMatchObject({ ok: false, code: 'stale' })
    expect(JSON.stringify(fake.peek('payslips', 's1'))).toBe(before)
    // and the same when only the EMPLOYEE record turned into a simple piece person
    fake = new FakeAdapter({ ...seed(), employees: { e1: emp({ payType: 'piecesimple', basicSalary: 0 }) }, payslips: { s1: slip({ status: 'draft' }) } })
    expect(await approveSlip(stale, 's1')).toMatchObject({ ok: false, code: 'stale' })
  })
  it('unapproves: back to a draft with a note in manualAdjustments, refuses a draft or a paid slip', async () => {
    const r = await unapproveSlip(env(), 's1', { expectedRev: 3 })
    expect(r).toMatchObject({ ok: true, rev: 4, status: 'draft' })
    const s = fake.peek('payslips', 's1')!
    expect(s).toMatchObject({ status: 'draft', approvedBy: null, approvedAt: null })
    expect((s.manualAdjustments as Row[])[0]).toMatchObject({ by: 'Afnan', reason: 'unapproved' })
    expect(await unapproveSlip(env(), 's1')).toMatchObject({ code: 'not-approved' })
    fake = new FakeAdapter({ ...seed(), payslips: { s1: slip({ status: 'paid' }) } })
    expect(await unapproveSlip(env(), 's1')).toMatchObject({ code: 'already-paid' })
  })
})

describe('mark paid: piece extension (gate pass locks)', () => {
  const week = { periodStart: '2026-11-02', periodEnd: '2026-11-08', month: '2026-11', cycle: 'weekly', periodLabel: '2 to 8 Nov 2026', payDay: '2026-11-10' }
  const pieceSlip = (o: Row = {}): Row => slip({
    ...week, payType: 'piece', basicSalary: 0, grossSalary: 1400, pieceGross: 1400, advanceDeduction: 0, loanDeduction: 0, totalDeductions: 0, netPayable: 1400, pieceAliasKey: 'rabia a', piecePassIds: ['g1'], checkedNet: 1400,
    pieceLines: [{ articleCode: 'KW-1', rateId: 'r1', ratePaisa: 1400, unit: 'piece', effectiveFrom: '2026-01-01', rateScope: 'article', qty: 100, amount: 1400, passes: [{ gpId: 'g1', day: '2026-11-03', qty: 100, poId: 'PO-001' }] }], pieceUnrated: [], ...o,
  })
  const base = (): Record<string, Record<string, Row>> => ({
    employees: { e1: emp({ payType: 'piece', payCycle: 'weekly', cutMasterAlias: 'Rabia A', basicSalary: 0, advanceBalance: 0, loanBalance: 0 }) },
    payslips: { s1: pieceSlip() },
    gatepasses: { g1: { gpType: 'fabric', cutMaster: 'Rabia A', date: '2026-11-03', cutQty: 100, articleCode: 'KW-1', poId: 'PO-001' } },
    pay_rates: { r1: { status: 'active', ratePaisa: 1400, unit: 'piece', operation: 'cutting', effectiveFrom: '2026-01-01' } },
    pos: { 'PO-001': { poStatus: 'live' } },
  })
  it('creates one piece_paid lock per gate pass in the same commit as the payslip turning paid', async () => {
    fake = new FakeAdapter(base())
    const r = await markPaid(env(), 's1', PAY)
    expect(r).toMatchObject({ ok: true })
    expect(fake.peek('piece_paid', 'g1')).toMatchObject({ gpId: 'g1', slipId: 's1', employeeId: 'e1', qty: 100, by: 'afnan' })
    expect(fake.peek('payslips', 's1')!.status).toBe('paid')
  })
  it('gate passes and POs (not HRM collections) are read outside the transaction, the moved ones inside it', async () => {
    fake = new FakeAdapter(base())
    const inTx: string[] = []
    const orig = fake.transact.bind(fake)
    fake.transact = ((body: (tx: any) => Promise<unknown>) => orig((tx: any) => body({ ...tx, get: (c: string, id: string) => { inTx.push(c); return tx.get(c, id) } }))) as typeof fake.transact
    expect(await markPaid(env(), 's1', PAY)).toMatchObject({ ok: true })
    expect(inTx).not.toContain('gatepasses')
    expect(inTx).not.toContain('pos')
    expect(inTx).toEqual(expect.arrayContaining(['payslips', 'piece_paid', 'pay_rates', 'employees']))
    expect(fake.calls.filter((c) => c.op === 'get' && c.collection === 'gatepasses').length).toBeGreaterThan(0)
  })
  it('piece-already-paid: a pass already locked on another payslip refuses, nothing written', async () => {
    fake = new FakeAdapter({ ...base(), piece_paid: { g1: { gpId: 'g1', slipId: 'older', employeeId: 'e1', qty: 100 } } })
    expect(await markPaid(env(), 's1', PAY)).toMatchObject({ ok: false, code: 'piece-already-paid' })
    expect(writes()).toEqual([])
  })
  it('passes-changed: a pass edited, a rate changed or a PO cancelled since the payslip was made refuses', async () => {
    for (const mut of [
      (b: Record<string, Record<string, Row>>) => (b.gatepasses.g1.cutQty = 90),
      (b: Record<string, Record<string, Row>>) => (b.gatepasses.g1.cutMaster = 'Someone Else'),
      (b: Record<string, Record<string, Row>>) => (b.pay_rates.r1.status = 'void'),
      (b: Record<string, Record<string, Row>>) => (b.pay_rates.r1.ratePaisa = 1500),
      (b: Record<string, Record<string, Row>>) => (b.pos['PO-001'].poStatus = 'cancelled'),
      (b: Record<string, Record<string, Row>>) => delete b.gatepasses.g1,
    ]) {
      const b = base(); mut(b)
      fake = new FakeAdapter(b)
      expect(await markPaid(env(), 's1', PAY)).toMatchObject({ ok: false, code: 'passes-changed' })
      expect(writes()).toEqual([])
    }
  })
})
