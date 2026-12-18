// The PURE parts of the payroll writers, ported (src/logic/payIndividual.ts) against the ORIGINAL js/payroll-individual.js and js/purchases.js loaded in a vm: the carry-in guard of mark
// paid (earlier unpaid period, carry changed), the purchases plan and its difference test, the figures an approver is judged on and the mark-paid extension that bills purchases.
// The writers themselves (reads, transactions) are tested over the fake adapter in payroll.writes.test.ts.
import { describe, it, expect } from 'vitest'
import { runInContext } from 'node:vm'
import * as W from '@/logic/payIndividual'
import * as PP from '@/logic/payPeriods'
import { writerWorld, call, ser, clone, rng, dayOf, GOOD_DAYS, periodOf, empOf, type R } from './payWorld'

const O = writerWorld()
const snap = (id: string, data: any) => ({ id, exists: () => data !== null && data !== undefined, data: () => (data === null || data === undefined ? undefined : JSON.parse(JSON.stringify(data))) })
const trapped = (f: () => unknown) => { try { return { v: f() } } catch (e: any) { return { threw: e && e.code, message: e && e.message, short: e && e.short } } }

function slipOf(r: R, empId: string, k: number): any {
  const per = periodOf(r, r.pick(['monthly', 'fortnightly', 'weekly']), dayOf(r))
  const s: any = { _id: 'S' + k, employeeId: r.pick([empId, empId, 'other']), employeeName: 'Sana', status: r.pick(['paid', 'paid', 'draft', 'approved']), ...per, deductionDetail: undefined, advanceDeduction: r.pick([0, 1000]), loanDeduction: r.pick([0, 2000]), purchasingDeduction: r.pick([0, 400]) }
  if (r.chance(0.7)) {
    s.deductionDetail = { order: ['advance', 'loan', 'purchases'], advance: { due: r.pick([0, 500]), short: r.pick([0, 100]) }, loan: { due: r.pick([0, 3000]), short: r.pick([0, 1500]), scheduled: 1000 },
      purchases: { due: r.pick([0, 800]), short: r.pick([0, 200]), itemsTotal: r.pick([0, 900]), creditsTotal: r.pick([0, 100]), refund: r.pick([0, 50]) }, carryIn: r.pick([{ loan: 0, purchases: 0 }, { loan: 1500, purchases: 0 }, { loan: 100, purchases: 200 }, undefined, 'x']) }
  }
  return s
}

describe('payroll writer: pure parts, against the original files', () => {
  it('the carry-in guard (earlier unpaid, carry changed, unread) on 3,000 cases', { timeout: 120000 }, () => {
    const r = rng(77)
    let earlier = 0, carry = 0, unread = 0, none = 0
    for (let i = 0; i < 3000; i++) {
      const empId = 'e1'
      const emps = [{ ...empOf(r, empId), _id: empId, basicSalary: 30000, joinDate: '2026-01-01', payCycle: r.pick(['monthly', 'weekly', 'fortnightly']), status: 'active' }, ...(r.chance(0.2) ? [{ ...empOf(r, 'e2'), _id: 'e2' }] : [])]
      if (r.chance(0.1)) emps.shift()
      const pages = Array.from({ length: r.int(6) }, (_x, k) => slipOf(r, empId, k))
      const paid = Array.from({ length: r.int(5) }, (_x, k) => ({ ...slipOf(r, empId, 10 + k), status: 'paid' }))
      const live = slipOf(r, empId, 99); live.status = 'approved'
      if (r.chance(0.15)) live.deductionDetail = r.pick([undefined, {}, { order: 'x' }])
      const period = periodOf(r, r.pick(['monthly', 'fortnightly', 'weekly']), dayOf(r))
      const carrySnaps = pages.slice(0, 3).map((s) => snap(s._id, r.chance(0.8) ? s : null))
      const empData = r.pick([null, { loanBalance: 0, advanceBalance: 0 }, { loanBalance: 5000 }, { advanceBalance: 100 }])
      const purPend = r.pick([null, { pending: 0 }, { pending: 2 }])
      const canProc = r.chance(0.5)
      O.__canProcess = canProc
      W.setPageLists(clone(pages), clone(emps), canProc, null)
      O.allPayslips = clone(pages); O.allEmployees = clone(emps)
      PP.setLoadedPolicies(null); O.hrmPolicies = {}
      // today for the plan: the original reads the PKT clock; pin both
      const real = Date.now
      Date.now = () => Date.parse('2026-12-17T08:00:00Z')
      try {
        const a = trapped(() => W.pindCarryProblem(clone(live), 'S99', empId, clone(period), clone(paid), carrySnaps, clone(empData), clone(purPend)))
        const b = trapped(() => call(O, 'pindCarryProblem', clone(live), 'S99', empId, clone(period), clone(paid), carrySnaps, clone(empData), clone(purPend)))
        expect(ser(a)).toBe(ser(b))
        const code = (a as any).v && (a as any).v.code
        if (code === 'earlier-unpaid') earlier++
        else if (code === 'carry-changed') carry++
        else if (code === 'unread') unread++
        else none++
        expect(ser(W.pindCarryCandidateIds(empId, clone(period), 'S99', clone(paid)))).toBe(ser(call(O, 'pindCarryCandidateIds', empId, clone(period), 'S99', clone(paid))))
      } finally { Date.now = real }
    }
    expect(earlier).toBeGreaterThan(100); expect(carry).toBeGreaterThan(30); expect(none).toBeGreaterThan(100)
    expect(unread).toBeGreaterThanOrEqual(0)
  })

  it('purchases plan and its difference test on 1,500 cases', () => {
    const r = rng(88)
    let ok = 0, thrown = 0
    for (let i = 0; i < 1500; i++) {
      const recs = Array.from({ length: r.int(26) }, (_x, k) => {
        const unit = r.pick([1000, 2400]), qty = 1 + r.int(2), pct = r.pick([0, 10, 100]), list = unit * qty, disc = Math.floor((list * pct + 50) / 100)
        return { _id: 'EP-20261201-ABCD' + String(1000 + k), id: 'EP-20261201-ABCD' + String(1000 + k), employeeId: r.pick(['e1', 'e1', 'e1', 'e2']), status: r.pick(['recorded', 'recorded', 'void', 'billed']), date: r.pick(['2026-12-01', '2026-12-20', 'bad']), qty, unitPrice: unit, listTotal: list, discountPct: pct, discount: r.chance(0.95) ? disc : 1, finalPrice: list - disc,
          articleName: 'A', sku: 'S', billedOnPayslip: r.pick(['', undefined]), creditOpen: r.pick([true, false, undefined]), creditAmount: r.pick([0, 500, 900]) }
      })
      const a = trapped(() => W.pindPurPlan(clone(recs), 'e1', '2026-12-15')), b = trapped(() => call(O, 'pindPurPlan', clone(recs), 'e1', '2026-12-15'))
      expect(ser(a)).toBe(ser(b))
      if ((a as any).threw) thrown++; else ok++
      const slip = r.pick([null, {}, { purchaseIds: [], creditIds: [] }, { purchaseIds: (a as any).v ? (a as any).v.ids : [], creditIds: (a as any).v ? (a as any).v.creditIds : [], deductionDetail: { purchases: { itemsTotal: (a as any).v ? (a as any).v.ctx.itemsTotal : 0, creditsTotal: 0, waiting: { items: 1 } } } }])
      if ((a as any).v) expect(W.pindPurDiffers(clone(slip), (a as any).v)).toBe(call(O, 'pindPurDiffers', clone(slip), clone((b as any).v)))
    }
    expect(ok).toBeGreaterThan(300); expect(thrown).toBeGreaterThan(100)
  })

  it('what the approver is judged on, the refusal wording, the day label', () => {
    expect(ser(W._pindSeenKeys())).toBe(ser(call(O, '_pindSeenKeys')))
    expect(ser(W.PIND_NOT_PAYABLE)).toBe(ser(runInContext('PIND_NOT_PAYABLE', O)))
    expect(W.PIND_CHANGED_TEXT).toBe(runInContext('PIND_CHANGED_TEXT', O))
    expect(W.PIND_OT_UNREAD_TEXT).toBe(runInContext('PIND_OT_UNREAD_TEXT', O))
    expect(ser(W.PIND_PIECE_TEXT)).toBe(ser(runInContext('PIND_PIECE_TEXT', O)))
    for (const d of [...GOOD_DAYS, 'bad', undefined, 5]) expect(W._pindDayLabel(d as any)).toBe(call(O, '_pindDayLabel', d))
    for (const v of [{ a: undefined, b: [1, undefined, { c: undefined, d: 2 }] }, null, 5, [undefined]]) expect(ser(W._pindClean(v))).toBe(ser(call(O, '_pindClean', v)))
  })

  it('the mark-paid extension that bills purchases: wants, preIds, check and writes on 2,500 cases', { timeout: 120000 }, () => {
    const r = rng(99)
    const E = O._payExt.find((e: any) => e.id === 'purchases')
    expect(E).toBeTruthy()
    let refused = 0, passed = 0
    for (let i = 0; i < 2500; i++) {
      const n = r.int(4), m = r.int(3)
      const idOf = (p: string, k: number) => 'EP-20261201-' + p + String(1000 + k).slice(0, 4).padEnd(8, 'x').slice(0, 8)
      const pIds = Array.from({ length: n }, (_x, k) => idOf('P', k)), cIds = Array.from({ length: m }, (_x, k) => idOf('C', k))
      const items = pIds.map((id) => ({ id, finalPrice: r.pick([1000, 2400, 0, -1]) }))
      const credits = cIds.map((id) => ({ id, amount: r.pick([500, 0, 900]) }))
      const sumI = items.reduce((a, x) => a + x.finalPrice, 0), sumC = credits.reduce((a, x) => a + x.amount, 0)
      const live: any = { employeeId: r.pick(['e1', 'e1', undefined]), periodEnd: r.pick(['2026-12-15', 'bad', undefined]), purchaseIds: r.pick([pIds, pIds, [...pIds, pIds[0]], ['bad id']]), creditIds: r.pick([cIds, cIds, [...cIds, ...pIds.slice(0, 1)]]),
        deductionDetail: { purchases: { items, credits, itemsTotal: r.pick([sumI, sumI, sumI + 1]), creditsTotal: r.pick([sumC, sumC, undefined, sumC + 1]) } } }
      if (r.chance(0.05)) { live.purchaseIds = Array.from({ length: 19 }, (_x, k) => idOf('Z', k)) }
      const snaps = (side: 'ts' | 'js') => {
        const mk = (id: string, kind: 'item' | 'credit') => {
          const it = kind === 'item' ? items.find((x) => x.id === id) : null
          const cr = kind === 'credit' ? credits.find((x) => x.id === id) : null
          const base: any = kind === 'item' ? { employeeId: 'e1', status: r.pick(['recorded', 'recorded', 'billed', 'void']), finalPrice: it ? it.finalPrice : 1, date: r.pick(['2026-12-01', '2026-12-20']), billedOnPayslip: r.pick(['', '', undefined, 'x']) }
            : { employeeId: 'e1', status: r.pick(['void', 'void', 'recorded']), creditOpen: r.pick([true, true, false]), creditAmount: cr ? cr.amount : 1 }
          if (r.chance(0.08)) return snap(id, null)
          return snap(id, base)
        }
        const o: any = { employee_purchases: {} }
        pIds.forEach((id) => { o.employee_purchases[id] = mk(id, 'item') })
        cIds.forEach((id) => { o.employee_purchases[id] = mk(id, 'credit') })
        return o
      }
      // same random snapshots for both sides: build once, reuse
      const sn = snaps('ts')
      const ctx = { slipId: r.pick(['weekly_2026-12-07_e1', '', undefined]), now: r.pick([1796000000000, 'x', undefined]) }
      expect(E.wants(clone(live))).toBe(W.PBUY_TX_EXT.wants(clone(live)))
      expect(ser(W.PBUY_TX_EXT.preIds(clone(live)))).toBe(ser(E.preIds(clone(live))))
      const a = trapped(() => W.PBUY_TX_EXT.check(clone(live), sn, ctx)), b = trapped(() => E.check(clone(live), sn, ctx))
      expect(ser(a)).toBe(ser(b))
      if ((a as any).v) refused++; else passed++
      const wa = trapped(() => W.PBUY_TX_EXT.writes(null, clone(live), sn, ctx)), wb = trapped(() => E.writes(null, clone(live), sn, ctx))
      // with no valid ctx.now each side stamps its own Date.now(), which can differ by a millisecond
      const mask = (x: string) => ctx.now !== 1796000000000 ? x.replace(/"(billedAt|creditAppliedAt)":\d+/g, '"$1":T') : x
      expect(mask(ser(wa))).toBe(mask(ser(wb)))
    }
    expect(refused).toBeGreaterThan(500); expect(passed).toBeGreaterThan(50)
  })
})
