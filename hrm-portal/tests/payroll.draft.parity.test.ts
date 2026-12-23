// Save a draft, against the ORIGINAL js/payroll-individual.js pindSaveSlip run in a vm (its Firestore calls replaced by an in-memory store, its attendance range reader by the portal's
// computeRange over the same days, which attendance.parity.test.ts proves separately). Random people, cycles, balances, loans, purchases, policies, typed values, existing slips and
// unreadable days; the same refusal code, or the same stored document byte for byte (key order aside), on both sides. The portal adds ONE key, deductionDetail.draftStamp, which is
// removed before comparing. Intentional differences are asserted separately: the portal does not overwrite an APPROVED slip (the original does), a piece person and overtime are
// refused (`piece-in-main`, `ot-in-main`), and Mustafa cannot save a draft here. Fake people only.
import { describe, it, expect } from 'vitest'
import { runInContext } from 'node:vm'
import { FakeAdapter } from '@/data/fakeAdapter'
import { ScopedStore } from '@/data/scope'
import * as A from '@/logic/attendance'
import { saveDraft, type PayEnv, type Row } from '@/stores/payrollWriter'
import { canon } from '@/logic/payrollDraft'
import { writerWorld, rng, clone, type R } from './payWorld'

const TODAY = '2026-12-17'
const NOW = Date.parse('2026-12-17T08:00:00Z')
const punch = (u: string, t: string, ty: string) => ({ userId: u, time: t, type: ty, timestamp: 'x' + t })

function memDb(w: any, init: Record<string, Record<string, any>>) {
  const data: Record<string, Map<string, any>> = {}
  for (const [c, docs] of Object.entries(init)) data[c] = new Map(Object.entries(docs).map(([id, d]) => [id, JSON.parse(JSON.stringify(d))]))
  const col = (c: string) => data[c] || (data[c] = new Map())
  const snap = (c: string, id: string) => ({ id, exists: () => col(c).has(id), data: () => (col(c).has(id) ? JSON.parse(JSON.stringify(col(c).get(id))) : undefined) })
  w.db = {}
  w.hdb = w.db
  w.collection = (_db: unknown, c: string) => ({ c })
  w.where = (f: string, _op: string, v: unknown) => ({ f, v })
  w.query = (cc: { c: string }, ...ws: Array<{ f: string; v: unknown }>) => ({ c: cc.c, ws })
  w.getDocs = async (q: { c: string; ws: Array<{ f: string; v: unknown }> }) => ({ metadata: { fromCache: false }, docs: [...col(q.c).entries()].filter(([, d]) => q.ws.every((x) => d[x.f] === x.v)).map(([id, d]) => ({ id, data: () => JSON.parse(JSON.stringify(d)) })) })
  w.doc = (_db: unknown, c: string, id: string) => ({ c, id })
  w.runTransaction = async (_db: unknown, fn: (tx: unknown) => Promise<unknown>) => {
    const staged: Array<[string, string, any]> = []
    const tx = { get: async (r: { c: string; id: string }) => snap(r.c, r.id), set: (r: { c: string; id: string }, d: any) => { staged.push([r.c, r.id, JSON.parse(JSON.stringify(d))]) } }
    const out = await fn(tx)
    staged.forEach(([c, id, d]) => col(c).set(id, d))
    return out
  }
  return data
}

function scenario(r: R) {
  const cycle = r.pick(['monthly', 'monthly', 'fortnightly', 'weekly'])
  const start = cycle === 'monthly' ? r.pick(['2026-11-01', '2026-10-01', '2026-12-01']) : cycle === 'fortnightly' ? r.pick(['2026-11-16', '2026-12-01', '2026-11-01']) : r.pick(['2026-11-09', '2026-12-07', '2026-12-14'])
  const k40 = r.pick(['101', '101', '', ' 101 '])
  const emp: Row = { name: r.pick(['Sana', 'Bilal', '']), designation: 'Tailor', department: r.pick(['Stitching', 'Office', 'Cutting']), paygrade: r.pick(['P1', 'P2', 'P4', '']), basicSalary: r.pick([12000, 26000, 31234, 85000, 26000, 17500.5, 0]), k40UserId: k40,
    status: r.pick(['active', 'active', 'active', 'active', 'active', 'active', 'active', 'inactive']), payCycle: cycle, payType: 'fixed', joinDate: r.pick(['2025-01-01', '2026-11-12', '2026-12-05']) }
  if (r.chance(0.7)) emp.advanceBalance = r.pick([0, 1000, 5000, 45000])
  if (r.chance(0.7)) emp.loanBalance = r.pick([0, 3000, 24000])
  if (r.chance(0.7)) emp.loanMonthlyDeduction = r.pick([0, 1000, 4000, 8000])
  if (r.chance(0.3)) emp.purchasingDeduction = r.pick([0, 1500])
  const polOpts = [{}, { attendanceCountsFrom: '2026-11-01' }, { attendanceCountsFrom: '2026-11-15', shiftTemplatesActive: true }, { attendanceCountsFrom: '2026-10-01', shiftTemplatesActive: true, lateCountBeforeAbsent: 2 },
    { attendanceCountsFrom: '2026-11-01', workingDaysPerMonth: 26 }, { attendanceCountsFrom: '2026-11-01', deductionOrder: ['loan', 'advance', 'purchases'] }, { attendanceCountsFrom: '2026-11-01', shiftTemplatesActive: true, leaveActive: true }]
  const pol: Row = { ...r.pick(polOpts) }
  const loans: Record<string, Row> = {}
  for (let i = 0; i < r.int(3); i++) loans['L' + i] = { employeeId: 'e1', status: r.pick(['active', 'active', 'paused', 'completed']), totalAmount: r.pick([8000, 24000]), monthlyDeduction: r.pick([0, 1000, 4000]), remainingBalance: r.pick([0, 500, 8000, 20000]), ...(r.chance(0.5) ? { calcInstallment: r.pick([2000, 4000]), calcMonths: 6, gradeAtApproval: 'P2' } : {}) }
  const purchases: Record<string, Row> = {}
  for (let i = 0; i < r.int(3); i++) {
    const unit = r.pick([1000, 2400]), qty = 1 + r.int(2), list = unit * qty
    purchases[`EP-2026110${i + 1}-AbCdEfG${i}h`.slice(0, 20)] = { employeeId: 'e1', status: 'recorded', date: '2026-11-0' + (i + 2), qty, unitPrice: unit, listTotal: list, discountPct: 0, discount: 0, finalPrice: list, articleName: 'Kurta', sku: 'K' + i, billedOnPayslip: '' }
  }
  const slips: Record<string, Row> = {}
  const per = { cycle, periodStart: start }
  const kind = r.pick(['none', 'none', 'none', 'draft', 'draft', 'paidOther', 'paidSame'])
  if (kind === 'draft') slips['monthly_x'] = { employeeId: 'e1', employeeName: 'Sana', status: 'draft', ...per, month: start.slice(0, 7), periodEnd: start, periodLabel: 'x', rev: r.pick([1, 3]), createdBy: 'ammar', createdAt: 5, manualAdjustments: r.chance(0.3) ? [{ by: 'x' }] : [] }
  if (kind === 'paidSame') slips['paid_x'] = { employeeId: 'e1', status: 'paid', ...per, month: start.slice(0, 7), periodEnd: start, periodLabel: 'x', rev: 2 }
  const days: Record<string, any> = {}
  const failed: string[] = []
  for (let d = new Date(Date.parse('2026-10-01T00:00:00Z')); d <= new Date(Date.parse(TODAY + 'T00:00:00Z')); d = new Date(d.getTime() + 86400000)) {
    const k = d.toISOString().slice(0, 10)
    if (r.chance(0.12)) { failed.push(k); days[k] = null; continue }
    if (r.chance(0.7)) {
      const inn = r.pick(['08:55', '09:00', '09:20', '10:05', '11:30']), out = r.pick(['17:00', '16:00', '18:30', '19:30'])
      days[k] = { '101': { a: punch('101', inn, 'in'), b: punch('101', out, 'out') } }
    } else days[k] = null
  }
  const leave: Row = r.chance(0.3) && pol.leaveActive ? { e1: { '2026-11-17': { type: 'unpaid', paid: false, half: r.chance(0.5) }, '2026-11-18': { type: 'annual', paid: true, half: false } } } : {}
  const input: Row = {}
  if (r.chance(0.4)) input.manualDays = r.pick([0, 0.5, 1, 2, 3.3, -1, 'x', '', null])
  if (r.chance(0.3)) input.manualNote = r.pick(['', 'unpaid by request', '  '])
  if (r.chance(0.4)) input.other = r.pick([0, 500, 100000, -5, 'x', '250'])
  if (r.chance(0.3)) input.otherNote = r.pick(['', 'late fee'])
  if (r.chance(0.3)) input.loanDeduction = r.pick([0, 1000, 99999, -1])
  return { emp, start, pol, loans, purchases, slips, days, failed, leave, input }
}

describe('saveDraft against the original pindSaveSlip', () => {
  it('800 random scenarios: same refusal or the same stored draft', { timeout: 300000 }, async () => {
    const r = rng(20261218)
    const realNow = Date.now
    Date.now = () => NOW
    let ok = 0
    const refused: Record<string, number> = {}
    try {
      for (let i = 0; i < 800; i++) {
        // yield to the event loop each round so vitest's worker RPC is serviced on slow CI runners (a 60 s block ends in "Timeout calling onTaskUpdate")
        await new Promise((res) => setTimeout(res, 0))
        const sc = scenario(r)
        const seed = (): Record<string, Record<string, Row>> => ({ employees: { e1: clone(sc.emp) }, payslips: clone(sc.slips), loans: clone(sc.loans), employee_purchases: clone(sc.purchases), advance_requests: {}, hrm_policies: { main: clone(sc.pol) } })
        // ---- the original ----
        const w = writerWorld()
        const data = memDb(w, seed())
        w._canManagePayslips = () => true
        w.allEmployees = [{ ...clone(sc.emp), _id: 'e1' }]
        w.allPayslips = Object.entries(clone(sc.slips)).map(([id, d]: [string, any]) => ({ ...d, _id: id }))
        w.hrmPolicies = clone(sc.pol)
        w._computeAttendanceRange = async (s: string, e: string) => A.computeRange({ employees: w.allEmployees, policies: clone(sc.pol), data: clone(sc.days), failed: sc.failed.filter((d: string) => d >= s && d <= e), startDay: s, endDay: e, today: TODAY, leave: clone(sc.leave), corrMap: {}, excuses: {} })
        w.__a = [sc.emp && 'e1', sc.start, clone(sc.input), {}]
        const orig: any = await runInContext('pindSaveSlip(...__a)', w)
        // ---- the port ----
        const fake = new FakeAdapter(seed())
        const store = new ScopedStore(fake, { uid: 'u', role: 'owner', username: 'afnan', empId: null } as never)
        const rowsOf = (c: string): Row[] => [...((fake['store'].get(c) as Map<string, Row> | undefined) ?? new Map<string, Row>()).entries()].map(([id, d]) => ({ ...d, _id: id }))
        const lists = () => ({ slips: rowsOf('payslips'), emps: rowsOf('employees'), policies: (fake.peek('hrm_policies', 'main') as Row | null) ?? null })
        const env: PayEnv = { store, u: 'afnan', name: 'Afnan', canManage: true, canProcess: true, writeOn: true, lists, today: () => TODAY, now: () => NOW,
          readSpan: async (s, e) => ({ employees: lists().emps, policies: clone(sc.pol), data: clone(sc.days), failed: sc.failed.filter((d: string) => d >= s && d <= e), today: TODAY, leave: clone(sc.leave), corrMap: {}, excuses: {} }) }
        const mine: any = await saveDraft(env, 'e1', sc.start, clone(sc.input))
        const same = Object.keys(data.payslips || {})
        if (orig.ok !== mine.ok) {
          // the one intended difference: the port never overwrites an approved slip (none is generated), so any other mismatch is a bug
          throw new Error(`scenario ${i}: original ${orig.ok ? 'saved' : 'refused ' + orig.code} but port ${mine.ok ? 'saved' : 'refused ' + mine.code + ' ' + mine.message}\n${JSON.stringify(sc.emp)} ${sc.start} ${JSON.stringify(sc.pol)}`)
        }
        if (!orig.ok) {
          expect(mine.code, `scenario ${i} (${orig.message})`).toBe(orig.code)
          expect(mine.message, `scenario ${i}`).toBe(orig.message)
          refused[orig.code] = (refused[orig.code] || 0) + 1
          // nothing written on either side
          expect(rowsOf('payslips').length).toBe(Object.keys(sc.slips).length)
          continue
        }
        ok++
        expect(mine.id, `scenario ${i}`).toBe(orig.id)
        const a = data.payslips.get(orig.id)
        const b = clone(fake.peek('payslips', mine.id)!) as Row
        const st = b.deductionDetail.draftStamp
        expect(st && st.inputsHash).toBeTruthy()
        delete b.deductionDetail.draftStamp
        if (canon(a) !== canon(b)) throw new Error(`scenario ${i}: stored documents differ\nORIG ${canon(a)}\nPORT ${canon(b)}`)
        expect(same.length).toBeGreaterThanOrEqual(0)
      }
    } finally { Date.now = realNow }
    // the run must have exercised both paths widely
    expect(ok).toBeGreaterThan(100)
    expect(Object.keys(refused).length).toBeGreaterThan(3)
  })

  it('intentional differences: the port will not overwrite an approved slip, a piece person, overtime, or a save by Mustafa', async () => {
    const mk = (over: Row = {}) => {
      const fake = new FakeAdapter({ employees: { e1: { name: 'S', status: 'active', payCycle: 'monthly', payType: 'fixed', basicSalary: 26000, joinDate: '2025-01-01', paygrade: 'P2', k40UserId: '101', ...over.emp } }, payslips: over.slips || {}, loans: {}, employee_purchases: {}, hrm_policies: { main: { attendanceCountsFrom: '2026-11-01', ...(over.pol || {}) } } })
      const store = new ScopedStore(fake, { uid: 'u', role: 'owner', username: 'afnan', empId: null } as never)
      const rowsOf = (c: string): Row[] => [...((fake['store'].get(c) as Map<string, Row> | undefined) ?? new Map<string, Row>()).entries()].map(([id, d]) => ({ ...d, _id: id }))
      const lists = () => ({ slips: rowsOf('payslips'), emps: rowsOf('employees'), policies: (fake.peek('hrm_policies', 'main') as Row | null) ?? null })
      const env: PayEnv = { store, u: 'afnan', name: 'Afnan', canManage: true, canProcess: true, writeOn: true, lists, today: () => TODAY, now: () => NOW, readSpan: async () => ({ employees: lists().emps, policies: {}, data: {}, failed: [], today: TODAY }), ...(over.env || {}) }
      return { fake, env }
    }
    const appr = { a1: { employeeId: 'e1', status: 'approved', cycle: 'monthly', periodStart: '2026-11-01', periodEnd: '2026-11-30', month: '2026-11', periodLabel: 'November 2026', rev: 2 } }
    const x = mk({ slips: appr })
    expect(await saveDraft(x.env, 'e1', '2026-11-01')).toMatchObject({ ok: false, code: 'not-draft' })
    expect(x.fake.peek('payslips', 'a1')!.status).toBe('approved')
    expect(await saveDraft(mk({ emp: { payType: 'piece', payCycle: 'weekly', cutMasterAlias: 'A B' } }).env, 'e1', '2026-11-09')).toMatchObject({ code: 'piece-in-main' })
    expect(await saveDraft(mk({ pol: { shiftTemplatesActive: true, overtimeActive: true, overtimeFrom: '2026-11-01' } }).env, 'e1', '2026-11-01')).toMatchObject({ code: 'ot-in-main' })
    expect(await saveDraft(mk({ env: { canProcess: false } }).env, 'e1', '2026-11-01')).toMatchObject({ code: 'forbidden' })
  })
})
