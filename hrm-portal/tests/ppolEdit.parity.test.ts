// The Policy Engine EDITS (src/logic/ppolEdit.ts + stores/policy.ts) against the ORIGINAL js/policy-engine-c.js (ppeSavePolicy, ppeRegradePreview, ppeBandsPreview, ppeRegradeApply),
// loaded in a vm over a tiny in-memory Firestore, on seeded random worlds. The same world is given to the legacy code and to the store over a FakeAdapter; the answers (ok, code, counts) and EVERY stored
// document afterwards (employees, hrm_policies, hrm_discounts, policy_change_log, staff_directory, bell, activity) must be equal. All names are fake ('Employee 7'); no real pay data.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
afterEach(() => vi.unstubAllEnvs())
import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { FakeAdapter } from '@/data/fakeAdapter'
import { __setAdapterForTest } from '@/data/provider'
import { __setSessionForTest } from '@/auth/session'
import { useDefsStore } from '@/stores/policy'
import * as E from '@/logic/ppolEdit'
import { PPOL_DEFAULTS } from '@/logic/ppol'

const root = resolve(__dirname, '../..')
const src = (f: string) => readFileSync(resolve(root, f), 'utf8')
const j = (x: unknown) => JSON.parse(JSON.stringify(x === undefined ? null : x, (_k, v) => (v === Infinity ? '__inf' : v)))
const clone = <T>(x: T): T => (x === undefined ? x : JSON.parse(JSON.stringify(x)))

// ── a seeded random source ─────────────────────────────────────────────────────────────────────────────────────────────────
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
type R = () => number
const pick = <T,>(r: R, xs: T[]): T => xs[Math.floor(r() * xs.length)]
const int = (r: R, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1))

interface World { employees: Record<string, Record<string, any>>; policy: Record<string, any>; loans: Record<string, any>[] }
const STRESS = [0, 1, 34999, 35000, 35001, 49999, 50000, 50001, 69999, 70000, 70001, 99999, 100000, 100001, 250000]
function randPolicy(r: R): Record<string, any> {
  const p: Record<string, any> = { workingDaysPerMonth: 26 }
  if (r() < 0.85) {
    const a = int(r, 20000, 40000), b = a + int(r, 5000, 20000), c = b + int(r, 5000, 25000), d = c + int(r, 5000, 40000)
    p.paygrades = {
      P1: { label: 'P1', salaryMin: 0, salaryMax: a, incrementPercent: 8, active: r() < 0.5 },
      P2: { label: 'P2', salaryMin: a + 1, salaryMax: b, incrementPercent: 10, active: false },
      P3: { label: 'P3', salaryMin: b + 1, salaryMax: c, incrementPercent: 12, active: false },
      P4: { label: 'P4', salaryMin: c + 1, salaryMax: d, incrementPercent: 15, active: false },
      P5: { label: 'P5', salaryMin: d + 1, salaryMax: 999999, incrementPercent: 20, active: false },
    }
  }
  if (r() < 0.6) p.loanTable = clone(PPOL_DEFAULTS.loanTable)
  if (r() < 0.6) p.loanRules = { oneActive: r() < 0.5, coolOffDays: int(r, 0, 60), interestPct: pick(r, [0, 1, 2.5]) }
  if (r() < 0.5) p.deductionOrder = pick(r, [['advance', 'loan', 'purchases'], ['loan', 'advance', 'purchases'], ['purchases', 'loan', 'advance']])
  if (r() < 0.6) p.discountLadder = { P1: int(r, 0, 30), P2: int(r, 0, 30), P3: int(r, 0, 30), P4: int(r, 0, 40), P5: int(r, 0, 40) }
  if (r() < 0.1) p.discountLadder = { P1: '10', P2: 15, P3: 20, P4: 25, P5: 25 } // a stored form that is not the cleaned one
  return p
}
function randWorld(r: R, n: number, o: { allMove?: boolean } = {}): World {
  const employees: World['employees'] = {}
  for (let i = 0; i < n; i++) {
    const e: Record<string, any> = { name: 'Employee ' + (n - i), username: 'emp' + i, department: pick(r, ['Stitching', 'Cutting', 'Office']), designation: 'Staff', joinDate: '2024-0' + int(r, 1, 9) + '-10', status: r() < 0.12 ? 'inactive' : 'active' }
    if (o.allMove) { e.basicSalary = 1000; e.paygrade = 'P5'; e.status = 'active'; e.payType = 'fixed' } else {
      e.basicSalary = r() < 0.7 ? pick(r, STRESS) : int(r, 0, 150000)
      if (r() < 0.12) e.payType = 'piece'
      if (e.payType === 'piece' && r() < 0.7) e.referenceIncome = int(r, 10000, 130000)
      if (r() < 0.85) e.paygrade = pick(r, ['P1', 'P2', 'P3', 'P4', 'P5'])
      if (r() < 0.04) e.paygrade = 7 // stored junk the sync must refuse to copy
    }
    employees['e' + i] = e
  }
  const loans = r() < 0.5 ? [] : [{ status: 'active', employeeId: 'e0', installment: 5000, remainingBalance: 40000 }, { status: 'pending', employeeId: 'e1' }]
  return { employees, policy: o.allMove ? { paygrades: PPOL_DEFAULTS.paygrades } : randPolicy(r), loans }
}

// ── the legacy side: js/policy-engine-c.js in a vm over a tiny in-memory Firestore ────────────────────────────────────────────
type Store = Record<string, Record<string, any>>
interface Legacy { api: any; ctx: any; db: Store; notes: any[]; acts: any[]; opened: any[]; toasts: string[]; boxes: Record<string, string> }
function legacy(w: World, opts: { failOn?: string } = {}): Legacy {
  const db: Store = { employees: clone(w.employees), hrm_policies: { main: clone(w.policy) }, hrm_discounts: {}, policy_change_log: {}, staff_directory: {}, loans: clone(Object.fromEntries(w.loans.map((l, i) => ['l' + i, l]))) }
  const notes: any[] = [], acts: any[] = [], opened: any[] = [], toasts: string[] = []
  const boxes: Record<string, string> = {}
  let seq = 0
  const col = (n: string) => (db[n] ||= {})
  const snapOf = (id: string, d: any) => ({ id, exists: () => d !== undefined, data: () => clone(d), metadata: { fromCache: false } })
  const ref = (c: string, id: string) => ({ c, id })
  const ctx: any = {
    console, Date, Math, JSON, Object, Array, String, Number, Set, Map, RegExp, isNaN, parseInt, parseFloat, setTimeout, clearTimeout,
    module: { exports: {} }, window: {}, db: {}, hdb: {},
    session: { u: 'afnan', name: 'Afnan' }, _canEditPolicy: () => true, _HRM_REASON_MAX: 300,
    hrmDataLoaded: true, allEmployees: Object.entries(clone(w.employees)).map(([id, e]) => ({ _id: id, ...e })), hrmPolicies: clone(w.policy), allLoans: clone(w.loans),
    collection: (_db: any, n?: string) => ({ col: n }),
    doc: (a: any, c?: string, id?: string) => (id !== undefined ? ref(c as string, id) : ref(a.col, 'auto' + ++seq)),
    getDocs: async (cr: any) => ({ metadata: { fromCache: false }, docs: Object.entries(col(cr.col)).map(([id, d]) => snapOf(id, d)) }),
    getDoc: async (r: any) => snapOf(r.id, col(r.c)[r.id]),
    setDoc: async (r: any, d: any) => { col(r.c)[r.id] = clone(d) },
    runTransaction: async (_db: any, fn: any) => {
      const staged: Array<() => void> = []
      const tx = {
        get: async (r: any) => snapOf(r.id, col(r.c)[r.id]),
        set: (r: any, d: any) => { staged.push(() => { col(r.c)[r.id] = clone(d) }) },
        update: (r: any, p: any) => { staged.push(() => { if (!col(r.c)[r.id]) throw new Error('no document'); col(r.c)[r.id] = { ...col(r.c)[r.id], ...clone(p) } }) },
      }
      const out = await fn(tx)
      if (opts.failOn && staged.length) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' })
      staged.forEach((s) => s())
      return out
    },
    _hrmNotify: async (n: any) => void notes.push(n), logActivity: async (a: string, d: string) => void acts.push({ action: a, detail: d }), showToast: (t: string) => void toasts.push(t),
    document: { getElementById: (id: string) => (id in boxes ? { value: boxes[id] } : null) },
  }
  ctx.globalThis = ctx
  createContext(ctx)
  for (const f of ['js/payroll-policy.js', 'js/staff-directory.js', 'js/policy-engine-c.js']) runInContext(src(f), ctx, { filename: f })
  ctx._ppeOpenRegrade = (pv: any) => void opened.push(pv)
  const api = runInContext('({ppeSavePolicy,ppeRegradePreview,ppeRegradeApply})', ctx)
  api.ppeBandsPreview = ctx.window.ppeBandsPreview
  return { api, ctx, db, notes, acts, opened, toasts, boxes }
}

// ── the portal side: the store over a FakeAdapter ───────────────────────────────────────────────────────────────────────────
const TIME = ['updatedAt', 'lastUpdatedAt', 'paygradeSetAt', 'regradeLastRunAt', 'changedAt', 'createdAt', 'ts', 'date']
const strip = (d: any): any => (Array.isArray(d) ? d.map(strip) : d && typeof d === 'object' ? Object.fromEntries(Object.entries(d).filter(([k]) => !TIME.includes(k) && k !== 'id').map(([k, v]) => [k, strip(v)])) : d)
function portalWorld(w: World, sess: { user: string; role: 'owner' | 'manager' | 'worker'; qa?: boolean } = { user: 'dev-owner', role: 'owner' }) {
  const f = new FakeAdapter({ employees: clone(w.employees), hrm_policies: { main: clone(w.policy) }, loans: clone(Object.fromEntries(w.loans.map((l, i) => ['l' + i, l]))) })
  setActivePinia(createPinia())
  __setAdapterForTest(f)
  __setSessionForTest({ status: 'signedIn', uid: sess.user, username: sess.user, email: sess.user + '@localhost', name: 'Afnan', title: 'Simulated session', role: sess.role, rawRole: sess.qa ? 'qa' : sess.role, isQa: !!sess.qa, source: 'dev', dev: true })
  return { f, s: useDefsStore() }
}
const dump = (f: FakeAdapter, names: string[]) => Object.fromEntries(names.map((n) => [n, Object.fromEntries([...(((f as any).store as Map<string, Map<string, any>>).get(n) ?? new Map()).entries()])]))
const logsOf = (docs: Record<string, any>) => Object.values(docs).map(strip).sort((a: any, b: any) => (a.policyKey + JSON.stringify(a.newValue)).localeCompare(b.policyKey + JSON.stringify(b.newValue)))
const CH = ['employees', 'hrm_policies', 'hrm_discounts', 'policy_change_log', 'staff_directory']
/** Both sides' stored documents, with times and auto ids stripped. */
function bothStores(L: Legacy, f: FakeAdapter) {
  const p = dump(f, [...CH, 'hrm_notifications', 'activity'])
  const lg = { ...L.db, policy_change_log: logsOf(L.db.policy_change_log) }
  const pt = { ...p, policy_change_log: logsOf(p.policy_change_log) }
  const view = (o: any) => j(strip(Object.fromEntries(CH.map((n) => [n, o[n]]))))
  return { legacy: view(lg), portal: view(pt) }
}
const note = (n: any) => `${n.type}|${n.title}|${n.message}|${n.forRole}`
const answer = (r: any) => j({ ok: r.ok, code: r.ok ? undefined : r.code, changed: r.changed, moved: r.moved, bandsChanged: r.bandsChanged, synced: r.synced, syncFailed: r.syncFailed, trigger: r.trigger })
const REASONS = ['Annual review', '  spaced   out ', 'x'.repeat(301), '', '   ']

beforeEach(() => __setAdapterForTest(null))

describe('pure helpers equal the legacy ones', () => {
  it('fingerprint, bands key and base on random documents', () => {
    const L = legacy({ employees: {}, policy: {}, loans: [] })
    const r = rng(7)
    for (let i = 0; i < 40; i++) {
      const p = randPolicy(r)
      expect(E.ppeBase(p)).toEqual(L.ctx._ppeBase(p))
      expect(j(E.ppeEffPaygrades(p))).toEqual(j(L.ctx._ppeEffPaygrades(p)))
      expect(E.ppePgKey(E.ppeEffPaygrades(p))).toBe(L.ctx._ppePgKey(L.ctx._ppeEffPaygrades(p)))
    }
    for (const e of [null, {}, { basicSalary: 1 }, { payType: 'piece', referenceIncome: 5, status: 'inactive', paygrade: 'P2' }]) expect(E.ppeEmpFp(e)).toBe(L.ctx._ppeEmpFp(e))
    for (const x of [null, undefined, 5, 'x', {}, { P1: {} }, { paygrades: PPOL_DEFAULTS.paygrades }, PPOL_DEFAULTS.paygrades, { paygrades: { P1: { salaryMax: 5 } } }]) expect(j(E.ppeNewPaygrades(x))).toEqual(j(L.ctx._ppeNewPaygrades(x)))
    for (const s of ['a  b', null, undefined, ' x ', 4]) expect(E.ppeCleanReason(s)).toBe(L.ctx._ppeCleanReason(s))
  })
  it('the staff directory copy equals sdEntryFor and sdMirrorProblem', () => {
    const L = legacy({ employees: {}, policy: {}, loans: [] })
    for (const e of [{}, { name: 'A', department: 'D', designation: 'X', paygrade: 'P2', status: 'inactive', basicSalary: 9 }, { name: 4 }, { paygrade: null }, { department: 'Q', status: 'active' }]) {
      expect(E.ppeSdProblem(e)).toBe(L.ctx.sdMirrorProblem(e))
      expect(j(E.ppeSdEntry('e1', e, 'afnan', 123))).toEqual(j(L.ctx.sdEntryFor('e1', e, 'afnan', 123)))
    }
    for (const id of ['e1', '', 'a/b', 'x'.repeat(65), 'ok_id-9', 4]) expect(E.ppeSdValidId(id)).toBe(L.ctx._sdValidId(id))
  })
})

describe('regrade preview', () => {
  it('equals ppeRegradePreview on 60 random worlds, for a first run, a manual check and a band change', () => {
    const r = rng(11)
    for (let i = 0; i < 60; i++) {
      const w = randWorld(r, int(r, 0, 25))
      const L = legacy(w)
      const loadedEmps = Object.entries(w.employees).map(([id, e]) => ({ _id: id, ...clone(e) }))
      const input = { emps: loadedEmps, doc: clone(w.policy), loans: clone(w.loans), loaded: true }
      const a = r() * 20000 + 20000 | 0
      const bands = { paygrades: { P1: { salaryMax: a }, P2: { salaryMax: a + 15000 }, P3: { salaryMax: a + 30000 }, P4: { salaryMax: a + 60000 }, P5: { salaryMax: 999999 } } }
      const cases: Array<[unknown, string]> = [[null, 'first-run'], [null, 'manual'], [bands, 'bands'], [bands, 'manual'], [null, 'bands'], [{ P1: 1 }, 'bands'], [null, 'nope'], [PPOL_DEFAULTS.paygrades, 'bands']]
      for (const [pn, t] of cases) {
        const a1 = j(L.api.ppeRegradePreview(clone(pn), t)), b1 = j(E.ppeRegradePreview(clone(input), clone(pn), t))
        expect(b1).toEqual(a1)
      }
    }
  })
  it('refuses while the data is not loaded', () => {
    const L = legacy({ employees: {}, policy: {}, loans: [] })
    L.ctx.hrmDataLoaded = false
    expect(j(L.api.ppeRegradePreview(null, 'manual'))).toEqual(j(E.ppeRegradePreview({ emps: [], doc: {}, loans: [], loaded: false }, null, 'manual')))
    expect(j(L.api.ppeRegradePreview(null, 'manual'))).toMatchObject({ ok: false, code: 'unread' })
  })
  it('the bands boxes: ppeBandsPreview equals ppeBandsFromInputs then the preview, for good, bad and unchanged boxes', async () => {
    const r = rng(23)
    for (let i = 0; i < 40; i++) {
      const w = randWorld(r, int(r, 0, 15))
      const L = legacy(w)
      const maxes: Record<string, string> = {}
      const oldPg = E.ppeEffPaygrades(w.policy)
      for (const g of ['P1', 'P2', 'P3', 'P4']) maxes[g] = String(r() < 0.3 ? oldPg[g].salaryMax : r() < 0.15 ? pick(r, ['abc', '0', '-5', '1.5', '']) : int(r, 10000, 150000))
      const inc = Object.fromEntries(['P1', 'P2', 'P3', 'P4', 'P5'].map((g) => [g, { incrementPercent: r() < 0.3 ? String(oldPg[g].incrementPercent) : r() < 0.1 ? pick(r, ['', 'x', '-1']) : String(int(r, 0, 25)), active: r() < 0.5 ? 'true' : 'false' }]))
      for (const g of Object.keys(maxes)) L.boxes['ppe-band-' + g] = maxes[g]
      for (const g of Object.keys(inc)) { L.boxes['ppe-inc-' + g] = inc[g].incrementPercent; L.boxes['ppe-act-' + g] = inc[g].active }
      L.api.ppeBandsPreview()
      const legacyPv = L.opened[0] ? j(L.opened[0]) : null
      const legacyMsg = L.toasts[0] ?? null
      // portal
      const { s } = portalWorld(w)
      const res = await s.bandsPreview(maxes, inc)
      if (legacyPv) {
        expect(res.ok).toBe(true)
        expect(j((res as any).preview)).toEqual(legacyPv)
      } else {
        expect(res.ok).toBe(false)
        expect(res.message).toBe(legacyMsg)
      }
    }
  })
})

describe('ppeSavePolicy', () => {
  it('equals the legacy save on 80 random saves of the four keys (valid, invalid, stale, no change, with and without force)', async () => {
    const r = rng(31)
    let okCount = 0, ladder = 0
    for (let i = 0; i < 80; i++) {
      const w = randWorld(r, int(r, 0, 8))
      const key = pick(r, ['loanTable', 'loanRules', 'deductionOrder', 'discountLadder', 'loanTable', 'discountLadder', 'paygrades', 'nope'])
      const good: Record<string, any> = {
        loanTable: { ...clone(PPOL_DEFAULTS.loanTable), P2: { maxMultiple: 1 + int(r, 0, 20) / 10, maxMonths: int(r, 1, 24), maxInstallmentPct: int(r, 5, 50), minServiceMonths: int(r, 0, 12) } },
        loanRules: { oneActive: r() < 0.5, coolOffDays: int(r, 0, 90), interestPct: pick(r, [0, 1, 2.5]) },
        deductionOrder: pick(r, [['advance', 'loan', 'purchases'], ['loan', 'advance', 'purchases'], ['purchases', 'advance', 'loan']]),
        discountLadder: { P1: int(r, 0, 30), P2: int(r, 0, 30), P3: int(r, 0, 30), P4: int(r, 0, 40), P5: int(r, 0, 40) },
        paygrades: PPOL_DEFAULTS.paygrades, nope: 1,
      }
      let value: any = good[key]
      if (r() < 0.2) value = pick(r, [null, 5, 'x', {}, [], { P1: 200, P2: 1, P3: 1, P4: 1, P5: 1 }, ['advance', 'loan']])
      if (r() < 0.12 && w.policy[key] !== undefined) value = clone(w.policy[key]) // the same as stored: no change
      const stored = E.ppeSaveCheck([{ key, value }], 'r')
      const eff = (L0 => L0)(legacy(w))
      const expectOld = r() < 0.3 ? JSON.stringify(eff.ctx.ppolPolicy(w.policy)[key]) : r() < 0.15 ? '"moved"' : undefined
      const force = r() < 0.15
      const reason = pick(r, REASONS.slice(0, 2).concat(['Annual review', 'Annual review', '']))
      const L = legacy(w)
      const lr = await L.api.ppeSavePolicy(key, clone(value), reason, { expectOld, force })
      const { f, s } = portalWorld(w)
      await s.load()
      const pr = await s.saveEngineKey(key, clone(value), reason, { expectOld, force })
      expect(answer(pr), `case ${i} ${key}`).toEqual(answer(lr))
      const st = bothStores(L, f)
      expect(st.portal, `case ${i} ${key} stores`).toEqual(st.legacy)
      expect(Object.values(dump(f, ['hrm_notifications']).hrm_notifications ?? {}).map(note)).toEqual(L.notes.map(note))
      expect(Object.values(dump(f, ['activity']).activity ?? {}).map((a: any) => a.action + '|' + a.detail)).toEqual(L.acts.map((a) => a.action + '|' + a.detail))
      if (lr.ok) { okCount++; if (key === 'discountLadder') ladder++ }
    }
    expect(okCount).toBeGreaterThan(15)
    expect(ladder).toBeGreaterThan(2)
  })
  it('a ladder save writes hrm_discounts/current as an exact copy, and several keys at once write one log row each', async () => {
    const w = randWorld(rng(3), 3)
    w.policy.discountLadder = { P1: 10, P2: 15, P3: 20, P4: 25, P5: 25 }
    const L = legacy(w)
    const entries = [{ key: 'discountLadder', value: { P1: 11, P2: 16, P3: 21, P4: 26, P5: 27 } }, { key: 'loanRules', value: { oneActive: false, coolOffDays: 3, interestPct: 1 } }]
    const lr = await (runInContext('ppeSavePolicy', L.ctx) as any)(entries[0].key, entries[0].value, 'Why')
    expect(lr.ok).toBe(true)
    const { f, s } = portalWorld(w)
    await s.load()
    const pr = await s.saveEngine(entries, 'Why')
    expect(pr).toMatchObject({ ok: true, changed: ['discountLadder', 'loanRules'] })
    expect(f.peek('hrm_discounts', 'current')).toMatchObject({ ladder: entries[0].value, updatedBy: 'afnan' })
    expect(Object.keys(dump(f, ['policy_change_log']).policy_change_log)).toHaveLength(2)
    expect(f.peek('hrm_policies', 'main')).toMatchObject({ discountLadder: entries[0].value, loanRules: entries[1].value, lastUpdatedBy: 'Afnan' })
    expect(f.peek('hrm_policies', 'main')!.workingDaysPerMonth).toBe(26) // a field the engine does not own is untouched
    expect(L.db.hrm_discounts.current.ladder).toEqual(entries[0].value)
  })
  it('a failed commit writes nothing at all (log, mirror and policy together)', async () => {
    const w = randWorld(rng(4), 2)
    const { f, s } = portalWorld(w)
    await s.load()
    f.failTransactionOn.add('hrm_discounts')
    const r = await s.saveEngineKey('discountLadder', { P1: 1, P2: 2, P3: 3, P4: 4, P5: 5 }, 'Why')
    expect(r).toMatchObject({ ok: false, code: 'permission' })
    expect(f.peek('hrm_policies', 'main')).toEqual(w.policy)
    expect(dump(f, ['policy_change_log', 'hrm_discounts', 'hrm_notifications', 'activity'])).toEqual({ policy_change_log: {}, hrm_discounts: {}, hrm_notifications: {}, activity: {} })
  })
})

describe('ppeRegradeApply', () => {
  async function both(w: World, pn: unknown, trigger: string, reason: string, mutate?: (w: World, L: Legacy, f: FakeAdapter) => void, failOn = false) {
    const L = legacy(w, failOn ? { failOn: 'x' } : {})
    const { f, s } = portalWorld(w)
    await s.load()
    const lpv = L.api.ppeRegradePreview(clone(pn), trigger)
    const ppv = await s.regradePreview(clone(pn), trigger)
    expect(j((ppv as any).preview ?? { ok: false, code: (ppv as any).code, error: ppv.message })).toEqual(j(lpv))
    mutate?.(w, L, f)
    if (failOn) f.failTransactionOn.add('employees')
    const lr = await L.api.ppeRegradeApply({ plan: lpv.plan, polNew: lpv.polNew, reason, trigger })
    const pr = await s.regradeApply({ plan: (ppv as any).preview?.plan, polNew: (ppv as any).preview?.polNew ?? null, reason, trigger })
    return { L, f, s, lr, pr, lpv }
  }
  it('equals the legacy apply on 60 random worlds: the answers and every stored document, the directory copy included', async () => {
    const r = rng(41)
    let moved = 0, bandsSaved = 0
    for (let i = 0; i < 60; i++) {
      const w = randWorld(r, int(r, 0, 30))
      const a = int(r, 20000, 40000)
      const bands = r() < 0.6 ? { paygrades: { P1: { salaryMax: a }, P2: { salaryMax: a + 12000 }, P3: { salaryMax: a + 33000 }, P4: { salaryMax: a + 70000 }, P5: { salaryMax: 999999 } } } : null
      const trigger = bands ? 'bands' : pick(r, ['first-run', 'manual'])
      const x = await both(w, bands, trigger, pick(r, ['Annual review', 'Annual review', ' spaced  out ']))
      expect(answer(x.pr), `case ${i}`).toEqual(answer(x.lr))
      const st = bothStores(x.L, x.f)
      expect(st.portal, `case ${i} stores`).toEqual(st.legacy)
      expect(x.pr.ok ? Object.values(dump(x.f, ['hrm_notifications']).hrm_notifications ?? {}).map(note) : []).toEqual(x.L.notes.map(note))
      expect(Object.values(dump(x.f, ['activity']).activity ?? {}).map((q: any) => q.action + '|' + q.detail)).toEqual(x.L.acts.map((q) => q.action + '|' + q.detail))
      if (x.lr.ok) { moved += x.lr.moved; if (bands) bandsSaved++ }
    }
    expect(moved).toBeGreaterThan(30)
    expect(bandsSaved).toBeGreaterThan(5)
  })
  it('a stale preview is refused by both and nothing changes: a person, the bands, or a second apply of the same plan', async () => {
    const r = rng(53)
    let sawStale = 0
    for (let i = 0; i < 24; i++) {
      const w = randWorld(r, int(r, 4, 14))
      const bands = { paygrades: { P1: { salaryMax: 25000 }, P2: { salaryMax: 40000 }, P3: { salaryMax: 60000 }, P4: { salaryMax: 90000 }, P5: { salaryMax: 999999 } } }
      const kind = i % 3
      const x = await both(w, bands, 'bands', 'Why', (_w, L, f) => {
        if (kind === 0) {
          // somebody's salary changed after the preview, on both sides
          const id = Object.keys(w.employees).find((k) => w.employees[k].status !== 'inactive') as string
          L.db.employees[id].basicSalary = (L.db.employees[id].basicSalary || 0) + 7777
          ;(f as any).store.get('employees').get(id).basicSalary = L.db.employees[id].basicSalary
        } else if (kind === 1) {
          // the stored bands moved after the preview
          for (const t of [L.db.hrm_policies.main, (f as any).store.get('hrm_policies').get('main')]) t.paygrades = { ...PPOL_DEFAULTS.paygrades, P1: { ...PPOL_DEFAULTS.paygrades.P1, salaryMax: 31111 }, P2: { ...PPOL_DEFAULTS.paygrades.P2, salaryMin: 31112 } }
        }
      })
      if (kind === 2) {
        // the same plan twice: the first may apply, the second must be refused as stale (or "no change")
        const again1 = await x.L.api.ppeRegradeApply({ plan: x.lpv.plan, polNew: x.lpv.polNew, reason: 'Why', trigger: 'bands' })
        const again2 = await x.s.regradeApply({ plan: x.lpv.plan, polNew: x.lpv.polNew, reason: 'Why', trigger: 'bands' })
        expect(answer(again2)).toEqual(answer(again1))
        expect(again2.ok).toBe(false)
        continue
      }
      expect(answer(x.pr), `case ${i}`).toEqual(answer(x.lr))
      const st = bothStores(x.L, x.f)
      expect(st.portal).toEqual(st.legacy)
      if (!x.lr.ok && x.lr.code === 'stale') sawStale++
    }
    expect(sawStale).toBeGreaterThan(4)
  })
  it('refuses a plan that is too long (401 people) and applies exactly 400, as the legacy does', async () => {
    const w = randWorld(rng(5), 401, { allMove: true })
    const x = await both(w, null, 'first-run', 'Why')
    expect(x.lpv.plan.rows).toHaveLength(401)
    expect(x.lr).toMatchObject({ ok: false, code: 'too-many' })
    expect(answer(x.pr)).toEqual(answer(x.lr))
    expect(x.pr.message).toMatch(/Too many people to move at once \(401\)/)
    expect(Object.values(x.f.peek('employees', 'e0')!).includes('P5')).toBe(true) // untouched
    expect(dump(x.f, ['policy_change_log']).policy_change_log).toEqual({})
    const w2 = randWorld(rng(6), 400, { allMove: true })
    const y = await both(w2, null, 'first-run', 'Why')
    expect(y.lr).toMatchObject({ ok: true, moved: 400 })
    expect(answer(y.pr)).toEqual(answer(y.lr))
    expect(bothStores(y.L, y.f).portal).toEqual(bothStores(y.L, y.f).legacy)
    expect(y.f.peek('employees', 'e399')).toMatchObject({ paygrade: 'P1', paygradeFrom: 'P5', paygradeSetBy: 'afnan' })
    // 400 people + the policy + one log row (first run has no band row) = 402 writes, under the 500 limit
    expect(y.f.calls.filter((c) => c.op === 'update' || c.op === 'set').filter((c) => ['employees', 'hrm_policies', 'policy_change_log'].includes(c.collection))).toHaveLength(402)
  })
  it('one failed write rolls back every grade, the policy and the log (all in ONE transaction)', async () => {
    const r = rng(8)
    for (let i = 0; i < 6; i++) {
      const w = randWorld(r, 12, { allMove: i % 2 === 0 })
      const x = await both(w, null, 'first-run', 'Why', undefined, true)
      if (!x.lpv.plan.rows.length) continue
      expect(x.lr).toMatchObject({ ok: false, code: 'permission' })
      expect(x.pr).toMatchObject({ ok: false, code: 'permission' })
      expect(bothStores(x.L, x.f).portal).toEqual(bothStores(x.L, x.f).legacy)
      expect(x.f.peek('hrm_policies', 'main')!.regradeLastRunAt).toBeUndefined()
      expect(dump(x.f, ['policy_change_log', 'staff_directory'])).toEqual({ policy_change_log: {}, staff_directory: {} })
    }
  })
  it('a directory entry that cannot be copied (a stored non-text value) is counted, never rolls the grade back', async () => {
    const w = randWorld(rng(9), 3, { allMove: true })
    w.employees.e1.name = 4
    const x = await both(w, null, 'first-run', 'Why')
    expect(x.lr).toMatchObject({ ok: true, moved: 3, syncFailed: 1, synced: 2 })
    expect(answer(x.pr)).toEqual(answer(x.lr))
    expect(x.f.peek('employees', 'e1')!.paygrade).toBe('P1')
    expect(x.f.peek('staff_directory', 'e1')).toBeUndefined()
  })
  it('checks arguments in the legacy order: no preview, bad trigger, no reason, bands that do not match the trigger', async () => {
    const w = randWorld(rng(10), 4, { allMove: true })
    const L = legacy(w)
    const { s } = portalWorld(w)
    await s.load()
    const pv = L.api.ppeRegradePreview(null, 'first-run')
    const bands = { paygrades: PPOL_DEFAULTS.paygrades }
    const bad: any[] = [
      { plan: null, trigger: 'first-run', reason: 'x' }, { plan: { rows: [] }, trigger: 'first-run', reason: 'x' }, { plan: pv.plan, trigger: 'nope', reason: 'x' }, { plan: pv.plan, trigger: 'first-run', reason: '' },
      { plan: pv.plan, trigger: 'first-run', reason: 'y'.repeat(301) }, { plan: pv.plan, trigger: 'bands', reason: 'x' }, { plan: pv.plan, trigger: 'first-run', reason: 'x', polNew: bands },
      { plan: { ...pv.plan, ppeBase: undefined }, trigger: 'first-run', reason: 'x' }, { plan: pv.plan, trigger: 'bands', reason: 'x', polNew: { paygrades: { P1: {} } } }, undefined,
    ]
    for (const a of bad) {
      const lr = await L.api.ppeRegradeApply(clone(a))
      const pr = await s.regradeApply(clone(a ?? {}))
      expect(answer(pr)).toEqual(answer(lr))
      expect(pr.ok).toBe(false)
    }
  })
})

describe('who may save', () => {
  const w = () => randWorld(rng(77), 6, { allMove: true })
  async function attempt(sess: { user: string; role: 'owner' | 'manager' | 'worker'; qa?: boolean }) {
    const world = w()
    const { f, s } = portalWorld(world, sess)
    const L = legacy(world)
    await s.load().catch(() => {})
    const pv = await s.regradePreview(null, 'first-run')
    const lpv = L.api.ppeRegradePreview(null, 'first-run')
    const save = await s.saveEngineKey('loanRules', { oneActive: false, coolOffDays: 1, interestPct: 0 }, 'Why')
    const reg = await s.regradeApply({ plan: lpv.plan, polNew: null, reason: 'Why', trigger: 'first-run' })
    const writes = f.calls.filter((c) => ['set', 'add', 'update'].includes(c.op) && !(c.collection === 'hrm_public' && c.id === 'shifts')) // opening Policy as an owner or manager backfills the worker copy of the shift rules: not a policy write
    const tx = f.calls.filter((c) => c.op === 'transact')
    return { pv, save, reg, writes, tx, f, world }
  }
  it('a manager (mustafa) cannot save or re-grade, and nothing is written or even attempted', async () => {
    const x = await attempt({ user: 'dev-manager', role: 'manager' })
    expect(x.save).toMatchObject({ ok: false, code: 'forbidden', message: 'Owners only.' })
    expect(x.reg).toMatchObject({ ok: false, code: 'forbidden', message: 'Owners only.' })
    expect(x.pv).toMatchObject({ ok: false, code: 'forbidden' })
    expect(x.writes).toEqual([])
    expect(x.tx).toEqual([])
    expect(x.f.peek('hrm_policies', 'main')).toEqual(x.world.policy)
  })
  it('the read-only QA account cannot save or re-grade, and no write or transaction reaches the adapter', async () => {
    const x = await attempt({ user: 'dev-qa', role: 'owner', qa: true })
    expect(x.save).toMatchObject({ ok: false, code: 'forbidden' })
    expect(x.reg).toMatchObject({ ok: false, code: 'forbidden' })
    expect(x.writes).toEqual([])
    expect(x.tx).toEqual([])
    expect(x.f.peek('employees', 'e0')!.paygrade).toBe('P5')
  })
  it('a worker cannot either', async () => {
    const x = await attempt({ user: 'dev-worker', role: 'worker' })
    expect(x.save).toMatchObject({ ok: false, code: 'forbidden' })
    expect(x.reg).toMatchObject({ ok: false, code: 'forbidden' })
    expect(x.writes).toEqual([])
  })
  it('an owner is refused while the switch is off (a real, non-simulated session with VITE_POLICY_WRITE=off; the default is ON since main)', async () => {
    vi.stubEnv('VITE_POLICY_WRITE', 'off')
    const world = w()
    const f = new FakeAdapter({ employees: clone(world.employees), hrm_policies: { main: clone(world.policy) } })
    setActivePinia(createPinia())
    __setAdapterForTest(f)
    __setSessionForTest({ status: 'signedIn', uid: 'u1', username: 'afnan', email: 'afnan@groovy.op', name: 'Afnan', title: 'Owner', role: 'owner', rawRole: 'owner', isQa: false, source: 'claims', dev: false })
    const s = useDefsStore()
    expect(s.writeOn).toBe(false)
    const r = await s.saveEngineKey('loanRules', { oneActive: false, coolOffDays: 1, interestPct: 0 }, 'Why')
    expect(r).toMatchObject({ ok: false, code: 'forbidden' })
    expect(f.calls.filter((c) => c.op !== 'get' && c.op !== 'query')).toEqual([])
  })
  it('an owner with no reason or a bad value is refused before anything is read', async () => {
    const { f, s } = portalWorld(w())
    await s.load()
    f.calls.length = 0
    expect(await s.saveEngineKey('loanRules', { oneActive: false, coolOffDays: 1, interestPct: 0 }, '  ')).toMatchObject({ ok: false, code: 'reason' })
    expect(await s.saveEngineKey('loanRules', { oneActive: 'x' }, 'Why')).toMatchObject({ ok: false, code: 'invalid' })
    expect(await s.saveEngineKey('paygrades', PPOL_DEFAULTS.paygrades, 'Why')).toMatchObject({ ok: false, code: 'invalid' })
    expect(f.calls).toEqual([])
  })
})

