// Shared helpers of the payroll parity tests: the ORIGINAL js loaded in a vm (the hrm.js pay helpers, hrm-shifts.js, payroll-policy.js, purchases-core.js, piece-core.js and the
// payroll core), a serialiser that keeps undefined / NaN / Infinity apart, a seeded random and the fuzz generators. Fake people only.
import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'
import { resolve } from 'node:path'
import * as C from '@/logic/payrollCore'
import * as PP from '@/logic/payPeriods'
import * as PO from '@/logic/ppol'

export const root = resolve(__dirname, '../..')
export const read = (f: string) => readFileSync(resolve(root, f), 'utf8')
export const hrmLines = read('js/hrm.js').split('\n')
export function grab(name: string): string {
  const i = hrmLines.findIndex((l) => new RegExp('^(async )?function ' + name + '\\b').test(l) || new RegExp('^const ' + name + '\\b').test(l))
  if (i < 0) throw new Error('not found ' + name)
  if (/^const /.test(hrmLines[i])) { let j = i; if (/[{\[]$/.test(hrmLines[i].trimEnd())) { while (!/^[}\]];$/.test(hrmLines[j].trimEnd())) j++ } else { while (!hrmLines[j].trimEnd().endsWith(';')) j++ } return hrmLines.slice(i, j + 1).join('\n') }
  if ((hrmLines[i].match(/{/g) || []).length > 0 && (hrmLines[i].match(/{/g) || []).length === (hrmLines[i].match(/}/g) || []).length) return hrmLines[i]
  let j = i; while (hrmLines[j] !== '}') j++
  return hrmLines.slice(i, j + 1).join('\n')
}
export const HRM_NAMES = ['HRM_DEFAULT_POLICIES', 'HRM_PAY_CYCLES', '_PAY_MON', '_PAY_DAY_RE', '_payrollMonthLabel', '_payCycleOf', '_payDayNum', '_payDayKey', '_payAddDays', '_payDow', '_payMonthLastDay', '_payTodayPkt',
  '_payMakePeriod', '_payPeriodOf', '_payPeriodList', '_payPeriodLabel', '_payBadDay', '_payProrate', '_payBase', '_payOverlap', '_payDocPeriod', '_paySamePeriod', '_payRunId', '_paySlipId',
  '_payFileKey', '_payBasicNote', '_payIsOutside', '_paySamePeriodPaid', '_payPaidOverlaps', '_computeOneRow', '_payPlain', '_payR2', '_payAppliedOf', '_payRunTotals', '_payOldestFirst', '_payLeft',
  '_payLoanTargets', '_payAdvanceTargets', '_payClearedAt', '_payAllocate', '_payOverlapSlipIds', '_attLatesPerDay']

/** A fresh world: the hrm.js pay helpers and the pure payroll files, loaded in the app's order. `core` swaps in a golden fixture for js/payroll-core.js. */
export function world(core = 'js/payroll-core.js', files: string[] = ['js/payroll-policy.js', 'js/purchases-core.js', 'js/piece-core.js']): any {
  const ctx: any = { module: { exports: {} }, console, Date, Math, JSON, Object, Array, String, Number, isNaN, parseInt, parseFloat, RegExp, Set, Map, Promise, Infinity, hrmPolicies: {} }
  createContext(ctx)
  runInContext(read('js/hrm-shifts.js'), ctx)
  runInContext(HRM_NAMES.map(grab).join('\n'), ctx)
  files.forEach((f) => runInContext(read(f), ctx))
  runInContext(read(core), ctx)
  return ctx
}
export const O = world()
export const call = (w: any, name: string, ...a: unknown[]) => { w.__a = a; return runInContext(name + '(...__a)', w) }

// ---- a serialiser that keeps undefined / NaN / Infinity / -0 apart, keys in insertion order (a slip's key order is part of "byte for byte") ----
export function ser(v: unknown): string {
  return JSON.stringify(v, (_k, x) => {
    if (x === undefined) return '__undef'
    if (typeof x === 'number') { if (Number.isNaN(x)) return '__nan'; if (x === Infinity) return '__inf'; if (x === -Infinity) return '__-inf'; if (Object.is(x, -0)) return '__-0' }
    if (x instanceof Set) return { __set: [...x] }
    return x
  })
}
export function firstDiff(a: string, b: string): string {
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  return 'first difference at ' + i + '\nTS  : ...' + a.slice(Math.max(0, i - 120), i + 160) + '\nORIG: ...' + b.slice(Math.max(0, i - 120), i + 160)
}
export const clone = <T,>(x: T): T => (x === undefined ? x : JSON.parse(JSON.stringify(x)))
export const withProblems = (d: any) => (d && typeof d === 'object' ? { doc: d, problems: d.problems } : d)

// ---- seeded random ----
export function rng(seed0: number) {
  let a = seed0 | 0
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const int = (n: number) => Math.floor(next() * n)
  const pick = <T,>(l: T[]): T => l[int(l.length)]
  return { next, int, pick, chance: (p: number) => next() < p }
}
export type R = ReturnType<typeof rng>

export const CYCLES = ['monthly', 'fortnightly', 'weekly', undefined, 'junk', 'Weekly ', null]
export const DAYS = ['2026-10-26', '2026-11-01', '2026-11-02', '2026-11-15', '2026-11-16', '2026-11-30', '2026-12-01', '2026-12-07', '2026-12-13', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-31', '2027-01-01', '2027-01-05', '2028-02-29', '2026-02-28', 'bad', '', undefined, '2026-13-01']
export const GOOD_DAYS = DAYS.filter((d) => d && !/bad|13/.test(String(d)))
export const dayOf = (r: R) => r.pick(GOOD_DAYS) as string
export const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)

export const LOADED: any[] = [
  {}, { shiftTemplatesActive: false },
  { shiftTemplatesActive: true, shiftTemplatesFrom: '2026-11-01', lateCountBeforeAbsent: 2, earlyLeaveCountBeforeAbsent: 2, missingOutCountBeforeAbsent: 3, earlyLeaveDeductFrom: '2026-11-15' },
  { shiftTemplatesActive: true, managerialExemptFromDeductions: true, otMinGrade: 'P3', overtimeActive: true, overtimeFrom: '2026-11-01', workingDaysPerMonth: 26 },
  { shiftTemplatesActive: true, shiftTemplatesFrom: '2027-06-01', lateCountBeforeAbsent: 4 },
]
export function polOf(r: R): any {
  if (r.chance(0.08)) return r.pick([undefined, null, 'x', [], 5])
  const p: any = {}
  if (r.chance(0.7)) p.workingDaysPerMonth = r.pick([26, 30, 25, 31, 0, -3, '26', NaN, 27.5])
  if (r.chance(0.6)) p.payrollStartDate = r.pick(['2026-11-01', '2026-10-01', '2026-12-01', '2026-11-15', 'bad', '', 5])
  if (r.chance(0.6)) p.attendanceCountsFrom = r.pick(['', '2026-11-01', '2026-12-01', '2026-12-10', '2026-12-16', 'bad', '2027-01-01'])
  if (r.chance(0.4)) p.payDayMonthly = r.pick([5, 1, 28, 29, 0, '7', 'x', 10.5])
  if (r.chance(0.4)) p.payDayFortnightlyFirst = r.pick([15, 28, 14, 29, '20'])
  if (r.chance(0.4)) p.payDayFortnightlySecond = r.pick([5, 1, 28, 0])
  if (r.chance(0.4)) p.payDayWeeklyWeekday = r.pick([2, 0, 6, 7, -1, '3'])
  if (r.chance(0.2)) Object.assign(p, r.pick(LOADED))
  return p
}
export function empOf(r: R, id = 'e1'): any {
  const e: any = { _id: id, name: r.pick(['Sana', 'Bilal', 'Mina', '']), designation: r.pick(['', 'Tailor', 'Cutter']), department: r.pick(['', 'Stitching', 'Office', 'Cutting']), paygrade: r.pick(['', 'P1', 'P3', 'P5', 'X']),
    basicSalary: r.pick([0, 12000, 26000, 25001, 30000, 40000, 85000, 999999, 31234, 'x', -5, null, 17500.5]), k40UserId: r.pick(['', '12', 7, null, ' ']) }
  if (r.chance(0.8)) e.payCycle = r.pick(CYCLES)
  if (r.chance(0.7)) e.advanceBalance = r.pick([0, 1000, 5000, 20000, 45000, 123456, -50, 'x', 999.5])
  if (r.chance(0.7)) e.loanBalance = r.pick([0, 3000, 10000, 24000, 60000, 99999, -1])
  if (r.chance(0.7)) e.loanMonthlyDeduction = r.pick([0, 1000, 2500, 4000, 5000, 8000, 77777, -4])
  if (r.chance(0.5)) e.purchasingDeduction = r.pick([0, 500, 1500, 20000, 7777])
  if (r.chance(0.15)) e.status = r.pick(['inactive', 'active'])
  if (r.chance(0.1)) e.onPayroll = r.pick([false, true])
  if (r.chance(0.5)) e.joinDate = r.pick(['2024-01-10', '2026-11-20', '2026-12-05', '2026-12-17', '2027-01-03', 'bad', '2025-02-30'])
  if (r.chance(0.2)) e.provisional = r.chance(0.5)
  if (r.chance(0.25)) { e.payType = 'piece'; e.cutMasterAlias = r.pick(['Sajid H', ' sajid  h ', '', 'Imran']); e.referenceIncome = r.pick([0, 40000, 52000.4, 'x']); if (r.chance(0.7)) e.payCycle = 'weekly' }
  return e
}
export function attOf(r: R): any {
  if (r.chance(0.12)) return r.pick([null, undefined])
  const a: any = { present: r.int(31), late: r.int(8), absent: r.pick([0, 0, 1, 2, 3, 5, 12, 31]) }
  if (r.chance(0.3)) a.failedDays = r.pick([[], ['2026-12-03'], ['2026-12-03', 'bad', '2026-11-30']])
  if (r.chance(0.4)) { a.early = r.int(6); a.missingOut = r.int(6); a.earlyDed = r.int(6); a.missingOutDed = r.int(6); if (r.chance(0.15)) a.excusesUnread = true }
  if (r.chance(0.15)) a.corrDays = r.pick([[{ d: '2026-12-02' }, { d: '2026-12-09' }], [{ d: '2026-12-02' }]])
  if (r.chance(0.15)) a.leaveDays = r.pick([[{ d: '2026-12-02', t: 'annual', paid: true }, { d: '2026-12-03', t: 'unpaid', half: true }], [{ d: '2026-12-20', worked: true }]])
  return a
}
export function loansOf(r: R, empId: string): any {
  if (r.chance(0.35)) return r.pick([undefined, null, 'x'])
  const n = r.int(4)
  const l: any[] = []
  for (let i = 0; i < n; i++) {
    const o: any = { _id: 'L' + i, employeeId: r.pick([empId, empId, undefined, 'other']), status: r.pick(['active', 'active', 'paused', 'completed', 'pending']), totalAmount: r.pick([8000, 24000, 60000]),
      monthlyDeduction: r.pick([0, 1000, 4000]) }
    if (r.chance(0.7)) o.remainingBalance = r.pick([0, 500, 8000, 20000, 60000, null])
    if (r.chance(0.5)) { o.calcInstallment = r.pick([2000, 4000, 6000, 0, '3000']); o.calcMonths = 6; o.gradeAtApproval = 'P2' }
    l.push(o)
  }
  return l
}
export const ORDERS = [undefined, ['advance', 'loan', 'purchases'], ['loan', 'advance', 'purchases'], ['purchases', 'loan', 'advance'], ['loan', 'purchases', 'advance'], ['bad']]
export function purchasesOf(r: R): any {
  const mk = (i: number) => { const unit = r.pick([1000, 2400, 3600]), qty = 1 + r.int(2), pct = r.pick([0, 10, 25, 100]), list = unit * qty, disc = Math.floor((list * pct + 50) / 100); return { id: 'p' + i, date: '2026-12-03', articleName: 'Kurta', sku: 'K' + i, qty, unitPrice: unit, listTotal: list, discountPct: pct, discount: disc, finalPrice: list - disc } }
  const items = Array.from({ length: r.int(4) }, (_x, i) => mk(i))
  const credits = Array.from({ length: r.int(3) }, (_x, i) => ({ id: 'c' + i, articleName: 'Return', amount: r.pick([500, 1500, 9000, 0, -1]) }))
  const o: any = { items, credits }
  if (r.chance(0.2)) o.waitingItems = r.pick([0, 2, -1, 'x'])
  if (r.chance(0.1)) o.itemsTotal = r.pick([1, items.reduce((a, x) => a + x.finalPrice, 0)])
  if (r.chance(0.1)) items.push(r.pick([{ id: 'p0', qty: 1 }, {}, null, { id: 'z', qty: 1, unitPrice: 5, listTotal: 6, discountPct: 0, discount: 0, finalPrice: 6 }]) as any)
  return o
}
export function otOf(r: R): any {
  if (r.chance(0.6)) return r.pick([undefined, null, { eligible: false }])
  return { eligible: r.pick([true, true, 'yes']), pay: r.pick([0, 1500, 2750.4, -5, 'x']), minutes: r.pick([0, 90, 240]), pendingMinutes: r.pick([0, 45]), pendingDays: r.pick([0, 1]), unread: r.chance(0.2), hourlyRate: r.pick([0, 135.255, 'x']), multiplier: r.pick([1, 1.5, 0, 'x']), countFrom: r.pick(['', 'afterThreshold']),
    days: r.pick([[], [{ d: '2026-12-02', computed: 60, paid: 45, status: 'approved', kind: 'weekday' }], [{ d: 5 }]]) }
}
export function pieceOf(r: R, e: any): any {
  const key = r.pick(['sajid h', 'sajid h', 'imran'])
  const lines = r.pick([[], [{ articleCode: 'KW-1', rateId: 'r1', ratePaisa: 1400, unit: 'piece', effectiveFrom: '2026-01-01', rateScope: 'article', qty: 100, amount: 1400, passes: [{ gpId: 'g1', day: '2026-12-02', qty: 100, poId: 'PO-001' }] }],
    [{ articleCode: 'KW-1', rateId: 'r1', ratePaisa: 1400, unit: 'piece', effectiveFrom: '2026-01-01', rateScope: 'generic', qty: 40, amount: 560, passes: [{ gpId: 'g2', day: '2026-12-09', qty: 40, poId: 'PO-002' }] }], 'junk'])
  const ids = Array.isArray(lines) ? lines.flatMap((l: any) => (l.passes || []).map((p: any) => p.gpId)) : []
  const p: any = { lines, adjustment: r.pick([null, undefined, { amount: 500, reason: 'rework', by: 'afnan', byName: 'Afnan', at: 5 }, { amount: -99999, reason: 'rejects', by: 'afnan' }, { amount: 5.5, reason: 'x' }, 'x', { amount: 100, reason: '' }]),
    passIds: r.chance(0.85) ? ids : r.pick([['gx'], 'bad', undefined]), unrated: r.pick([[], [{ gpId: 'g9' }]]), attention: r.pick([[], [{ gpId: 'g8', why: 'no-date' }]]), aliasKey: key,
    aliasMap: r.chance(0.8) ? { byKey: { [key]: e._id || 'e1' }, conflicts: r.pick([[], ['imran']]) } : undefined }
  return p
}
export function periodOf(r: R, cycle: unknown, day: string): any {
  const p = (O as any)
  const per = call(p, '_payPeriodOf', cycle, day)
  return per ? clone(per) : { cycle: cycle ?? 'monthly', periodStart: day, periodEnd: day }
}

/** One fuzzed pcoreComputeSlip call: the same arguments for both sides. */
export function slipCase(r: R, flavour: 'all' | 'b' | 'c' | 'd' | 'preot') {
  const emp = empOf(r)
  if (flavour !== 'all' && emp.payType === 'piece') delete emp.payType            // the fixtures before Phase E know no piece branch
  const cycle = emp.payCycle
  const day = dayOf(r)
  const per0 = periodOf(r, r.chance(0.8) ? cycle : r.pick(CYCLES), day)
  const period = r.chance(0.7) ? per0 : r.pick([{ cycle: per0.cycle, periodStart: per0.periodStart }, { cycle: per0.cycle, periodStart: per0.periodStart, periodEnd: per0.periodEnd }, { ...per0, label: undefined }, undefined, {}])
  const today = r.pick([per0.periodEnd, addDays(per0.periodEnd, 3), per0.periodStart, addDays(per0.periodStart, 5), '2026-12-17', 'bad', undefined]) as any
  const ctx: any = { today }
  if (r.chance(0.9)) ctx.loans = loansOf(r, emp._id)
  if (r.chance(0.8)) ctx.user = { u: 'afnan', name: 'Afnan' }
  if (r.chance(0.8)) ctx.now = 1796000000000
  if (r.chance(0.3)) ctx.rev = r.pick([2, 0, 'x', 1e10, 7])
  if (r.chance(0.2)) ctx.existing = { _id: 'old1', createdBy: 'ammar', createdAt: 5, manualAdjustments: [{ by: 'x' }] }
  if (r.chance(0.1)) ctx.slipId = 'custom'
  if (r.chance(0.15)) ctx.failedDays = r.pick([['2026-12-03', 'bad', '2026-12-03'], [], 'x'])
  const input: any = {}
  if (r.chance(0.4)) input.manualDays = r.pick([0, 0.5, 1, 2, 3.3, -1, 'x', '', null, 40, '1'])
  if (r.chance(0.3)) input.manualNote = r.pick(['', 'unpaid by request', '  ', null])
  if (r.chance(0.4)) input.other = r.pick([0, 500, 100000, -5, 'x', '', null, '250'])
  if (r.chance(0.3)) input.otherNote = r.pick(['', 'late fee', '   '])
  if (r.chance(0.3)) input.loanDeduction = r.pick([0, 1000, 99999, -1, 'x', '', null])
  if (r.chance(0.1)) ctx.manualDays = 1
  if (flavour === 'all' || flavour === 'c' || flavour === 'd') {
    if (r.chance(0.7)) {
      ctx.deductionPolicy = PO.ppolPolicy({ deductionOrder: r.pick(ORDERS) as any })
      if (r.chance(0.6)) ctx.carryIn = r.pick([{ loan: 1200, purchases: 300, fromSlipId: 'sx' }, { loan: -5, purchases: 'x' }, { loan: 0, purchases: 0 }, null, {}])
      if (r.chance(0.4)) ctx.purchasesDue = r.pick([0, 800, 40000, -9, 'x'])
      if (r.chance(0.3)) ctx.flatPurchasing = r.pick([true, false, 'yes'])
      if ((flavour === 'all' || flavour === 'd') && r.chance(0.5)) ctx.purchases = purchasesOf(r)
    }
  }
  if (flavour === 'all' && r.chance(0.35)) ctx.overtime = otOf(r)
  if (flavour === 'all' && emp.payType === 'piece' && r.chance(0.8)) ctx.piece = pieceOf(r, emp)
  if (flavour === 'preot' || flavour === 'd') { /* no overtime or piece */ }
  if (flavour === 'all') {
    // the deduction cap (opt-in per call; the fixture flavours never pass it, so their results stay what those versions made)
    if (r.chance(0.7)) ctx.capDeductions = true
    if (ctx.deductionPolicy && r.chance(0.5)) ctx.deductionPolicy = PO.ppolPolicy({ deductionOrder: ctx.deductionPolicy.deductionOrder, deductionCapOn: r.pick([true, true, false, 'x']), deductionCapPct: r.pick([50, 50, 30, 100, 1, 0, 'x', 12.5]) } as any)
    if (r.chance(0.2)) input.capOverride = r.pick([{ on: true, reason: 'owner ok' }, { on: true, reason: '  ' }, { reason: 'x' }, null, 'x', { on: true, reason: 5 }])
  }
  const att = attOf(r)
  const loaded = r.pick(LOADED)
  return { emp, att, pol: polOf(r), period, input, ctx, loaded }
}
export function runSlip(w: any, useTs: boolean, c: ReturnType<typeof slipCase>) {
  const args = [clone(c.emp), clone(c.att), clone(c.pol), clone(c.period), clone(c.input), c.ctx === undefined ? undefined : clone(c.ctx)] as const
  if (useTs) {
    PP.setLoadedPolicies(clone(c.loaded))
    return withProblems((C.pcoreComputeSlip as any)(...args))
  }
  w.hrmPolicies = clone(c.loaded)
  return withProblems(call(w, 'pcoreComputeSlip', ...args))
}


/** The world plus js/payroll-individual.js and js/purchases.js (the writers), with the globals their pure functions read (the page lists, the policy, the permission helper). */
export function writerWorld(): any {
  const w = world()
  // the main app's own role helpers (js/auth.js, between the ROLE CHECKS marks), once its checks ask them: this session carries no codes, so the lists alone answer
  runInContext(read('js/roles-core.js') + '\n' + (/\/\/ ROLE CHECKS[\s\S]*?\/\/ END ROLE CHECKS/.exec(read('js/auth.js'))?.[0] ?? ''), w)
  const extra = ['_isProvisionalJoinDate', '_provisionalJoinDateValue', '_hrmFmtPKR', '_canCheckPayslips', '_canManagePayslips', '_payUnchecked', '_payNoCheckReason', '_payCheckGate']
  runInContext(extra.map(grab).join('\n'), w)
  w.allPayslips = []
  w.allEmployees = []
  w._canProcessPayroll = () => !!w.__canProcess
  w.session = { u: 'afnan', name: 'Afnan' }
  w._payExt = []
  w.window = {}
  w.document = { getElementById: () => null, activeElement: null }
  w.payTxRegister = (e: any) => { w._payExt.push(e); return true }
  runInContext(read('js/payroll-individual.js'), w)
  runInContext(read('js/purchases.js'), w)
  return w
}
