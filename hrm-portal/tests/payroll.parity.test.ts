// PAYROLL CORE, ported to TypeScript, against the ORIGINAL JavaScript run in a vm: the golden fixtures of tests/fixtures/payroll-core-*.js (Phase B, C, D and the
// pre-overtime copy, each a verbatim earlier js/payroll-core.js) and thousands of fuzzed cases against the current js/payroll-core.js. "Equal" means the same text
// after a serialiser that keeps undefined, NaN and Infinity apart, so a slip is compared byte for byte. The original is loaded the way the app loads it: the hrm.js
// pay helpers, hrm-shifts.js, payroll-policy.js, purchases-core.js, piece-core.js, then the file under test. Fake people only.
// What this does NOT prove: any real payroll run (no read access to production data exists in this environment) and anything about Firestore.
import { describe, it, expect } from 'vitest'
import * as C from '@/logic/payrollCore'
import * as PP from '@/logic/payPeriods'
import * as PO from '@/logic/ppol'
import * as PB from '@/logic/purchasesCore'
import * as PC from '@/logic/pieceCore'
import { O, world, call, ser, firstDiff, clone, withProblems, rng, CYCLES, DAYS, GOOD_DAYS, dayOf, addDays, LOADED, polOf, empOf, attOf, ORDERS, periodOf, pieceOf, slipCase, runSlip, type R } from './payWorld'

describe('period helpers and hrm.js pay maths', () => {
  it('periods, labels, ids, prorate, overlap over every cycle and day', () => {
    let n = 0
    for (const c of CYCLES) for (const d of DAYS) {
      expect(ser(PP._payPeriodOf(c, d))).toBe(ser(call(O, '_payPeriodOf', c, d)))
      expect(ser(PP._payPeriodList(c, d as any))).toBe(ser(call(O, '_payPeriodList', c, d)))
      expect(PP._payProrate(26000.5, c)).toBe(call(O, '_payProrate', 26000.5, c))
      expect(PP._payCycleOf(c)).toBe(call(O, '_payCycleOf', c))
      expect(ser(PP._payAddDays(d as any, -3))).toBe(ser(call(O, '_payAddDays', d, -3)))
      n++
    }
    for (const x of ['a', undefined, { payCycle: 'weekly' }, { payCycle: ' FORTNIGHTLY ' }, {}]) expect(PP._payCycleOf(x)).toBe(call(O, '_payCycleOf', x))
    for (const d of ['2026-12-05', '2027-02-28', 'bad']) expect(PP._payTodayPkt(Date.parse(d + 'T21:00:00Z') || undefined)).toBe(call(O, '_payTodayPkt', Date.parse(d + 'T21:00:00Z') || undefined))
    expect(n).toBeGreaterThan(100)
  })
  it('doc periods, overlap, same period, ids, file keys', () => {
    const docs: any[] = [null, {}, { month: '2026-12' }, { month: 'x' }, { cycle: 'weekly', periodStart: '2026-12-07', periodEnd: '2026-12-13' }, { cycle: 'fortnightly', periodStart: '2026-12-01', periodEnd: '2026-12-15' }, { cycle: 'monthly', periodStart: '2026-12-01', periodEnd: '2026-12-31', month: '2026-12' }, { cycle: 'weekly', periodStart: 'bad', periodEnd: '2026-12-13', month: '2026-12' }]
    for (const a of docs) {
      expect(ser(PP._payDocPeriod(a))).toBe(ser(call(O, '_payDocPeriod', a)))
      expect(PP._payIsOutside(a)).toBe(call(O, '_payIsOutside', a))
      for (const b of docs) {
        const pa = PP._payDocPeriod(a), pb = PP._payDocPeriod(b)
        expect(PP._payOverlap(pa, pb)).toBe(call(O, '_payOverlap', clone(pa), clone(pb)))
        expect(PP._paySamePeriod(pa, pb)).toBe(call(O, '_paySamePeriod', clone(pa), clone(pb)))
      }
    }
    for (const c of ['monthly', 'fortnightly', 'weekly']) {
      const p = PP._payPeriodOf(c, '2026-12-17')
      expect(PP._payRunId(p)).toBe(call(O, '_payRunId', p))
      expect(PP._paySlipId(PP._payRunId(p), 'a/b')).toBe(call(O, '_paySlipId', call(O, '_payRunId', p), 'a/b'))
      expect(PP._payFileKey(p)).toBe(call(O, '_payFileKey', p))
      expect(PP._payBasicNote(c)).toBe(call(O, '_payBasicNote', c))
      expect(ser(PP._payOverlapSlipIds('e1', p))).toBe(ser(call(O, '_payOverlapSlipIds', 'e1', clone(p))))
    }
  })
  it('allocation helpers (loan and advance targets, oldest first, cleared advances)', () => {
    const r = rng(7)
    for (let i = 0; i < 400; i++) {
      const docs = Array.from({ length: r.int(6) }, (_x, k) => ({ _id: 'd' + k, employeeId: r.pick(['e1', 'e1', 'e2']), status: r.pick(['active', 'approved', 'paid', 'paused', 'completed']), totalAmount: r.pick([8000, 0, 'x']), amount: r.pick([5000, 0]),
        remainingBalance: r.pick([undefined, null, 0, 1500, 8000, 'x', -2]), approvedAt: r.pick([0, 10, 20, 20, undefined]) }))
      const emp = r.pick([null, {}, { advanceClears: [{ at: 15 }, { at: 5 }] }, { advanceClears: 'x' }])
      expect(ser(PP._payLoanTargets(clone(docs), 'e1'))).toBe(ser(call(O, '_payLoanTargets', clone(docs), 'e1')))
      expect(ser(PP._payAdvanceTargets(clone(docs), 'e1', PP._payClearedAt(emp)))).toBe(ser(call(O, '_payAdvanceTargets', clone(docs), 'e1', call(O, '_payClearedAt', emp))))
      const amt = r.pick([0, 700, 5000, 12000, -3, 'x', 99999.4])
      expect(ser(PP._payAllocate(PP._payLoanTargets(clone(docs), 'e1'), amt))).toBe(ser(call(O, '_payAllocate', call(O, '_payLoanTargets', clone(docs), 'e1'), amt)))
      expect(ser(PP._payRunTotals(docs))).toBe(ser(call(O, '_payRunTotals', clone(docs))))
      expect(ser(PP._payAppliedOf(docs[0]))).toBe(ser(call(O, '_payAppliedOf', clone(docs[0]))))
    }
  })
  it('_computeOneRow on 3,000 fuzzed rows, with each loaded-policy variant', { timeout: 120000 }, () => {
    const r = rng(11)
    let n = 0
    for (let i = 0; i < 3000; i++) {
      const loaded = r.pick(LOADED)
      O.hrmPolicies = clone(loaded); PP.setLoadedPolicies(clone(loaded))
      const emp = empOf(r), att = attOf(r), pol = r.chance(0.5) ? C.pcorePolicy(polOf(r)) : polOf(r)
      const period = r.chance(0.2) ? undefined : periodOf(r, r.pick(CYCLES), dayOf(r))
      const a = ser(PP._computeOneRow(clone(emp), clone(att), clone(pol), clone(period)))
      const b = ser(call(O, '_computeOneRow', clone(emp), clone(att), clone(pol), clone(period)))
      expect(a).toBe(b)
      n++
    }
    O.hrmPolicies = {}; PP.setLoadedPolicies(null)
    expect(n).toBe(3000)
  })
})

describe('policy-engine helpers the payslip uses', () => {
  it('ppolAllocate and ppolCarryIn', () => {
    const r = rng(21)
    for (let i = 0; i < 800; i++) {
      const items = { advance: { due: r.pick([0, 500, 1200.7, -3, 'x']) }, loan: { due: r.pick([0, 3000, 9000]) }, purchases: { due: r.pick([0, 800, 20000]) } }
      const av = r.pick([0, 1000, 4000, 9999, 100000, -5, 'x', 123.9])
      const ord = r.pick([...ORDERS, { deductionOrder: ['loan', 'advance', 'purchases'] }])
      expect(ser(PO.ppolAllocate(av, clone(items), clone(ord)))).toBe(ser(call(O, 'ppolAllocate', av, clone(items), clone(ord))))
      const slips = Array.from({ length: r.int(5) }, (_x, k) => ({ _id: 's' + k, employeeId: r.pick(['e1', 'e2', undefined]), status: r.pick(['paid', 'paid', 'draft']), periodStart: r.pick(['2026-11-01', '2026-11-16', undefined, 'bad']), periodEnd: r.pick(['2026-11-15', '2026-11-30', undefined, '2026-12-31']),
        month: r.pick(['2026-11', 'x', undefined]), cycle: r.pick(['monthly', undefined]), deductionDetail: r.pick([undefined, { loan: { short: 1500 }, purchases: { short: 200.4 } }, { loan: { short: -4 } }, 'x']) }))
      const per = { periodStart: r.pick(['2026-12-01', '2026-11-16', 'bad', undefined]), employeeId: r.pick(['e1', undefined]) }
      expect(ser(PO.ppolCarryIn(clone(slips), per))).toBe(ser(call(O, 'ppolCarryIn', clone(slips), per)))
    }
    expect(ser(PO.ppolCarryIn(null as any, null as any))).toBe(ser(call(O, 'ppolCarryIn', null, null)))
  })
  it('purchases: the payslip side (items, credits, cap, due)', () => {
    const r = rng(31)
    for (let i = 0; i < 600; i++) {
      const recs = Array.from({ length: r.int(8) }, (_x, k) => {
        const unit = r.pick([1000, 2400]), qty = 1 + r.int(2), pct = r.pick([0, 10, 100]), list = unit * qty, disc = Math.floor((list * pct + 50) / 100)
        return { _id: 'p' + k, employeeId: r.pick(['e1', 'e1', 'e2']), status: r.pick(['recorded', 'recorded', 'void', 'billed']), date: r.pick(['2026-12-01', '2026-12-20', 'bad']), qty, unitPrice: unit, listTotal: list, discountPct: pct, discount: r.chance(0.9) ? disc : 1, finalPrice: list - disc,
          articleName: 'A', sku: 'S', billedOnPayslip: r.pick(['', undefined, 'x']), creditOpen: r.pick([true, false, undefined]), creditAmount: r.pick([0, 500, 900]) }
      })
      const it = PB.pbuySlipItems(clone(recs), 'e1', '2026-12-15'), ito = call(O, 'pbuySlipItems', clone(recs), 'e1', '2026-12-15')
      const cr = PB.pbuySlipCredits(clone(recs), 'e1'), cro = call(O, 'pbuySlipCredits', clone(recs), 'e1')
      expect(ser(it)).toBe(ser(ito)); expect(ser(cr)).toBe(ser(cro))
      expect(ser(PB.pbuyCapLines(it.items, cr.credits, 3))).toBe(ser(call(O, 'pbuyCapLines', clone(ito.items), clone(cro.credits), 3)))
      const a: any[] = [r.pick([0, 4000, 9000.5, -1]), r.pick([0, 500]), r.pick([0, 700, 90000]), r.pick([0, 1000])]
      expect(ser(PB.pbuyPurchasesDue(...(a as [number, number, number, number])))).toBe(ser(call(O, 'pbuyPurchasesDue', ...a)))
    }
  })
  it('piece: qty, day, keys, alias map, earnings, the payslip refusals', () => {
    const r = rng(41)
    for (const k of ['po1', 'PO-7', 7, '0007', ' po 12 ', '', null, undefined, 'x', 'PO-0']) expect(ser(PC.ppiecePoKey(k))).toBe(ser(call(O, 'ppiecePoKey', k)))
    for (let i = 0; i < 300; i++) {
      const gp = { date: r.pick(['2026-12-02', 'bad', undefined]), ts: r.pick([0, 1796000000000, undefined, 'x']), qty: r.pick([10, 0, -1, 2.5, '5', undefined]), pieces: r.pick([undefined, 12]), cutQty: r.pick([undefined, { s: 4, m: 5 }]) }
      expect(ser(PC.ppieceDayOf(gp))).toBe(ser(call(O, 'ppieceDayOf', gp)))
      expect(ser(PC.ppieceQty(gp))).toBe(ser(call(O, 'ppieceQty', gp)))
    }
    for (let i = 0; i < 400; i++) {
      const e = empOf(r), piece = pieceOf(r, e), emp = { ...e, payType: 'piece', cutMasterAlias: 'Sajid H', payCycle: 'weekly', _id: 'e1' }
      const slip = { payType: 'piece', employeeId: 'e1', periodStart: '2026-12-07', periodEnd: '2026-12-13', pieceLines: piece.lines, pieceGross: r.pick([1400, 560, 0, 99]), pieceAdjustment: piece.adjustment, piecePassIds: piece.passIds, pieceUnrated: piece.unrated, pieceAliasKey: piece.aliasKey, grossSalary: r.pick([1400, 1900, 0]), pieceAttention: [] }
      const per = { periodStart: r.pick(['2026-12-07', '2026-12-01']), periodEnd: '2026-12-13' }
      expect(ser(PC.ppieceSlipProblems(clone(slip), clone(emp), per, { aliasMap: clone(piece.aliasMap) }))).toBe(ser(call(O, 'ppieceSlipProblems', clone(slip), clone(emp), per, { aliasMap: clone(piece.aliasMap) })))
      const emps = [emp, { _id: 'e2', status: 'active', payType: 'piece', cutMasterAlias: r.pick(['Sajid H', 'Imran']), payCycle: 'weekly' }, { _id: 'e3', status: 'inactive', cutMasterAlias: 'Zed' }]
      expect(ser(PC.ppieceAliasMap(clone(emps).filter(PC.ppieceAliasEligible)))).toBe(ser(call(O, 'ppieceAliasMap', clone(emps).filter((x: any) => call(O, 'ppieceAliasEligible', x)))))
    }
  })
})

describe('payroll core: the decisions', () => {
  it('policy, payable, grade, start day, pay day, attendance window, paid through, due state', { timeout: 120000 }, () => {
    const r = rng(51)
    for (let i = 0; i < 1500; i++) {
      const pol = polOf(r), emp = empOf(r), ctx = r.chance(0.3) ? { aliasConflicts: r.pick([['sajid h'], new Set(['sajid h']), { 'sajid h': 1 }, [], 'x']) } : undefined
      expect(ser(C.pcorePolicy(clone(pol)))).toBe(ser(call(O, 'pcorePolicy', clone(pol))))
      expect(ser(C.pcorePolicy(C.pcorePolicy(clone(pol))))).toBe(ser(C.pcorePolicy(clone(pol))))
      expect(ser(C.pcorePayable(clone(emp), ctx as any))).toBe(ser(call(O, 'pcorePayable', clone(emp), ctx)))
      expect(ser(C.pcoreStartDay(clone(emp), clone(pol)))).toBe(ser(call(O, 'pcoreStartDay', clone(emp), clone(pol))))
      const per = periodOf(r, r.pick(CYCLES), dayOf(r)), today = r.pick([...GOOD_DAYS, 'bad', undefined]) as any
      expect(ser(C.pcorePayDay(clone(per), clone(pol)))).toBe(ser(call(O, 'pcorePayDay', clone(per), clone(pol))))
      expect(ser(C.pcoreAttendanceWindow(clone(per), today, clone(pol)))).toBe(ser(call(O, 'pcoreAttendanceWindow', clone(per), today, clone(pol))))
      const slips = Array.from({ length: r.int(6) }, (_x, k) => { const p = periodOf(r, r.pick(['monthly', 'fortnightly', 'weekly']), dayOf(r)); return { _id: 'S' + k, employeeId: r.pick(['e1', 'e1', undefined, 'e2']), status: r.pick(['paid', 'paid', 'draft', 'approved']), ...(r.chance(0.8) ? p : { month: p.month }) } })
      const rawEmp = { ...emp, _id: 'e1' }
      expect(ser(C.pcoreDueState(clone(per), today, clone(pol), clone(slips), 'e1'))).toBe(ser(call(O, 'pcoreDueState', clone(per), today, clone(pol), clone(slips), 'e1')))
      const sd = dayOf(r)
      expect(ser(C.pcorePaidThrough(clone(slips), sd))).toBe(ser(call(O, 'pcorePaidThrough', clone(slips), sd)))
      expect(ser(C.pcorePersonPlan(clone(rawEmp), clone(slips), today, clone(pol)))).toBe(ser(call(O, 'pcorePersonPlan', clone(rawEmp), clone(slips), today, clone(pol))))
      const amt = r.pick([0, 20000, 35000, 35001, 60000, 100001, 'x', -1, 1e9, 35000.5]), bands = r.pick([undefined, { P1: { salaryMin: 0, salaryMax: 35000 }, P2: { salaryMin: 35001, salaryMax: 50000 }, P3: { salaryMin: '50001', salaryMax: 70000 }, junk: null }, 'x', {}] as any[])
      expect(ser(C.pcoreGradeFor(amt, clone(bands)))).toBe(ser(call(O, 'pcoreGradeFor', amt, clone(bands))))
    }
    // the plan on long histories (the 120-period cap and its truncation)
    for (const cycle of ['weekly', 'fortnightly', 'monthly']) for (const slipsN of [0, 3, 200]) {
      const emp: any = { _id: 'e1', basicSalary: 30000, payCycle: cycle, joinDate: '2021-01-01', cutMasterAlias: '' }
      const slips: any[] = []
      for (let k = 0; k < slipsN; k++) { const p = call(O, '_payPeriodOf', cycle, addDays('2024-01-01', k * (cycle === 'weekly' ? 7 : 20))); slips.push({ _id: 'x' + k, employeeId: 'e1', status: 'paid', ...clone(p) }) }
      expect(ser(C.pcorePersonPlan(clone(emp), clone(slips), '2026-12-17', {}))).toBe(ser(call(O, 'pcorePersonPlan', clone(emp), clone(slips), '2026-12-17', {})))
    }
  })
  it('strip counts, due count, previous month end, validate paid, seen figures, loan legacy', { timeout: 120000 }, () => {
    const r = rng(61)
    for (let i = 0; i < 400; i++) {
      const emps = Array.from({ length: r.int(6) }, (_x, k) => ({ ...empOf(r, 'e' + k), joinDate: r.pick(['2024-01-01', '2026-11-20', undefined]) }))
      const by: any = {}
      emps.forEach((e) => { by[e._id] = Array.from({ length: r.int(4) }, (_x, k) => ({ _id: e._id + 's' + k, employeeId: e._id, status: r.pick(['paid', 'draft']), ...periodOf(r, e.payCycle, dayOf(r)) })) })
      const ref = r.pick([...GOOD_DAYS, 'bad']), pol = polOf(r), today = dayOf(r)
      expect(ser(C.pcoreStripCounts(clone(emps), clone(by), ref, clone(pol)))).toBe(ser(call(O, 'pcoreStripCounts', clone(emps), clone(by), ref, clone(pol))))
      expect(C.pcoreDueCount(clone(emps), clone(by), today, clone(pol))).toBe(call(O, 'pcoreDueCount', clone(emps), clone(by), today, clone(pol)))
      expect(C.pcorePrevMonthEnd(today)).toBe(call(O, 'pcorePrevMonthEnd', today))
      const inp = r.pick([undefined, {}, { paidOn: today, handedOverBy: ' Afnan ' }, { paidOn: '2027-02-01', handedOverBy: 'x' }, { paidOn: 'bad' }, { paidOn: '2026-11-01', handedOverBy: '' }, { paidOn: '2026-12-17', handedOverBy: 'y'.repeat(61) }])
      const slip = r.pick([null, periodOf(r, 'monthly', dayOf(r)), { month: '2026-12' }])
      const td = r.pick(['2026-12-17', 'bad', '2026-11-20', undefined])
      expect(ser(C.pcoreValidatePaid(clone(inp) as any, clone(slip), td as any))).toBe(ser(call(O, 'pcoreValidatePaid', clone(inp), clone(slip), td)))
      const doc = r.pick([null, {}, { grossSalary: 5000.4, attendance: { manualDeduction: 300 }, deductionDetail: { loan: { short: 100 }, purchases: { short: 5, itemsTotal: 9, creditsTotal: 1 } }, purchaseRefund: 4, overtimePay: 90, overtimeMinutes: 30, pieceGross: 700, pieceAdjustment: { amount: -4 } }, { netPayable: 'x' }])
      expect(ser(C.pcoreSeenOf(clone(doc)))).toBe(ser(call(O, 'pcoreSeenOf', clone(doc))))
      const loan = r.pick([null, {}, { calcInstallment: 5 }, { calcInstallment: '' }, { gradeAtApproval: 'P2' }, undefined])
      expect(C.pcoreLoanIsLegacy(loan as any)).toBe(call(O, 'pcoreLoanIsLegacy', loan))
    }
  })
})

describe('pcoreComputeSlip: current file, byte for byte', () => {
  it('8,000 fuzzed payslips (every cycle, fixed and piece pay, deduction policy on and off, carry, purchases, overtime, loans of every shape) are equal, problems included', { timeout: 300000 }, () => {
    const r = rng(20261218)
    let piece = 0, withPol = 0, withPur = 0, withOt = 0, probs = 0, short = 0
    for (let i = 0; i < 8000; i++) {
      const c = slipCase(r, 'all')
      const a = runSlip(O, true, c), b = runSlip(O, false, c)
      const sa = ser(a), sb = ser(b)
      if (sa !== sb) throw new Error('case ' + i + ' differs\n' + JSON.stringify(c).slice(0, 1500) + '\n' + firstDiff(sa, sb))
      if (a && a.doc && a.doc.payType === 'piece') piece++
      if (c.ctx.deductionPolicy) withPol++
      if (c.ctx.purchases) withPur++
      if (c.ctx.overtime) withOt++
      if (a && a.problems && a.problems.length) probs++
      if (a && a.doc && a.doc.deductionDetail && a.doc.deductionDetail.flags && a.doc.deductionDetail.flags.length) short++
    }
    O.hrmPolicies = {}; PP.setLoadedPolicies(null)
    // the generator really reached the branches
    expect(piece).toBeGreaterThan(80); expect(withPol).toBeGreaterThan(2500); expect(withPur).toBeGreaterThan(800); expect(withOt).toBeGreaterThan(400); expect(probs).toBeGreaterThan(500); expect(short).toBeGreaterThan(100)
  })
})

const FIXTURES: Array<{ name: string; file: string; flavour: 'b' | 'c' | 'd' | 'preot'; files: string[] }> = [
  { name: 'Phase B (d9c9435)', file: 'tests/fixtures/payroll-core-phaseb.js', flavour: 'b', files: [] },
  { name: 'Phase C', file: 'tests/fixtures/payroll-core-phasec.js', flavour: 'c', files: ['js/payroll-policy.js'] },
  { name: 'Phase D', file: 'tests/fixtures/payroll-core-phased.js', flavour: 'd', files: ['js/payroll-policy.js', 'js/purchases-core.js'] },
  { name: 'pre-overtime (ccb16f4)', file: 'tests/fixtures/payroll-core-pre-ot.js', flavour: 'preot', files: ['js/payroll-policy.js', 'js/purchases-core.js', 'js/piece-core.js'] },
]
describe('golden fixtures: the ported core equals each earlier merged payroll-core.js on what that version knew', () => {
  for (const f of FIXTURES) {
    it(f.name + ': 2,000 fuzzed payslips', { timeout: 120000 }, () => {
      const G = world(f.file, f.files)
      const r = rng(f.name.length * 977)
      let compared = 0
      for (let i = 0; i < 2000; i++) {
        const c = slipCase(r, f.flavour)
        if (f.flavour === 'preot' && c.ctx.overtime) delete c.ctx.overtime
        // the fixtures predate the manual-correction, leave and shift-timing keys of the attendance tally: judge them on the tally they knew
        if (c.att) { for (const k of ['corrDays', 'leaveDays', 'early', 'missingOut', 'earlyDed', 'missingOutDed', 'excusesUnread']) delete c.att[k] }
        // the fixtures predate the 26 fallback of workingDaysPerMonth (Dec 2026; they fall back to 30): judge them with the value stored, as they knew it. The 26 fallback is held in payroll.wdDefault.test.ts
        if (!c.pol || typeof c.pol !== 'object' || Array.isArray(c.pol)) c.pol = { workingDaysPerMonth: 30 }
        else if (!(typeof c.pol.workingDaysPerMonth === 'number' && isFinite(c.pol.workingDaysPerMonth) && c.pol.workingDaysPerMonth > 0)) c.pol.workingDaysPerMonth = 30
        c.loaded = LOADED[i % 2]
        const a = ser(runSlip(O, true, c)), b = ser(runSlip(G, false, c))
        if (a !== b) throw new Error(f.name + ' case ' + i + ' differs\n' + JSON.stringify(c).slice(0, 1200) + '\n' + firstDiff(a, b))
        compared++
      }
      PP.setLoadedPolicies(null)
      expect(compared).toBe(2000)
    })
  }
  it('pcoreSeenOf of a Phase B payslip is still exactly the nine keys, and the fixtures are what the repo says they are', () => {
    const G = world('tests/fixtures/payroll-core-phaseb.js', [])
    const emp = { _id: 'e1', name: 'Sana', basicSalary: 26000, payCycle: 'monthly', advanceBalance: 3000, loanBalance: 9000, loanMonthlyDeduction: 3000 }
    const doc = (C.pcoreComputeSlip as any)(clone(emp), { present: 20, late: 3, absent: 1 }, { workingDaysPerMonth: 26 }, { cycle: 'monthly', periodStart: '2026-11-01' }, {}, { today: '2026-12-17' })
    expect(Object.keys(C.pcoreSeenOf(doc))).toEqual(['grossSalary', 'absentDeduction', 'manualDeduction', 'advanceDeduction', 'loanDeduction', 'purchasingDeduction', 'otherDeductions', 'totalDeductions', 'netPayable'])
    expect(ser(runSlip(G, false, { emp, att: { present: 20, late: 3, absent: 1 }, pol: { workingDaysPerMonth: 26 }, period: { cycle: 'monthly', periodStart: '2026-11-01' }, input: {}, ctx: { today: '2026-12-17' }, loaded: {} }))).toBe(ser(withProblems(doc)))
  })
})
