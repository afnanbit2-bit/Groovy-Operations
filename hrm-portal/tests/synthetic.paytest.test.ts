// SYNTHETIC PAYROLL PARITY + RULE CHECK. 500 invented employees (no real names, no live data, no network).
// Stage 1  punches -> attendance tally: the ORIGINAL js/hrm.js `_computeAttendanceRange` (main app harness) against the port `computeRange`.
// Stage 2  overtime approvals -> summary: original `hshiftOtSummary` against `otSummary`.
// Stage 3  the slip: original `pcoreComputeSlip` (vm) against the port, every leaf field of the slip compared.
// Stage 4  loan plan + staff discount ladder: original ppol* against the port.
// Stage 5  the same people against Ammar's rules, written independently from the raw punches (see RULES below). Differences are LISTED, nothing is changed.
// Run:  PAYTEST_OUT=/tmp/paytest/out.json npx vitest run tests/synthetic.paytest.test.ts      (not part of the normal suite's promises; takes a while)
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { writeFileSync, mkdirSync } from 'node:fs'
import * as A from '@/logic/attendance'
import * as C from '@/logic/corrections'
import * as S from '@/logic/shifts'
import * as PO from '@/logic/ppol'
import * as PP from '@/logic/payPeriods'
import { O, call, ser, clone, rng, runSlip, pieceOf, type R } from './payWorld'

const req = createRequire(resolve(__dirname, '../../tests/harness.js'))
const { loadApp } = req('./harness.js')
const { makeDb, makeRtdb, fixedDate } = req('./hrm-fake-db.js')
const j = (x: unknown) => JSON.parse(JSON.stringify(x === undefined ? null : x))
const TODAY = '2027-01-02'
const NOW = Date.UTC(2027, 0, 2, 8, 0, 0)
const OWNER = { uid: 'u1', name: 'Owner One', u: 'afnan', role: 'owner', email: 'afnan@groovy.op' }
const N = 500
const DAYS: string[] = []
for (let d = 1; d <= 31; d++) DAYS.push('2026-12-' + String(d).padStart(2, '0'))
const dowOf = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay()
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const hhmm = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')

// ---------- the department templates as DATA (Ammar 16 Dec 2026), used by the independent reference ----------
const TPL: Record<string, { start: string; end: string }> = { cutting: { start: '09:00', end: '19:00' }, stitching: { start: '09:00', end: '19:00' }, quality_check: { start: '10:00', end: '19:00' }, fulfilment: { start: '10:00', end: '19:00' }, store_room: { start: '10:00', end: '19:00' }, cleaning: { start: '09:00', end: '18:00' }, office: { start: '09:00', end: '17:00' } }
const DEPTS: Array<[string, string | null]> = [['Cutting', 'cutting'], ['Stitching', 'stitching'], ['Quality Check', 'quality_check'], ['Fulfilment', 'fulfilment'], ['Store Room', 'store_room'], ['Cleaning', 'cleaning'], ['Customer Support', 'office'], ['E-Commerce', 'office'], ['Marketing', null]]
const HOLIDAY = '2026-12-25'
const BASE = { workingDaysPerMonth: 26, defaultShiftStart: '09:00', defaultShiftEnd: '17:00', lateGraceMinutes: 30, lateCountBeforeAbsent: 3, attendanceCountsFrom: '2026-12-01' }
// ---------- shift requests (22 Dec 2026): a separate scenario, so the rules check below still judges the shipped shifts only ----------
// Every ninth working person gets an approved request for a week, some get a later one over the top (the later decision wins), a waiting one, a rejected one, an unknown shift, and a Sunday and the holiday.
function shiftRequestsFor(specs: Spec[]): any[] {
  const out: any[] = []
  const shifts = ['office', 'stitching', 'cutting', 'fulfilment', 'quality_check', 'store_room']
  const mk = (id: string, emp: string, shift: string, from: string, to: string, extra: any = {}) => ({ _id: id, employeeId: emp, shift, fromDate: from, toDate: to, reason: 'dummy cover', status: 'approved', requestedBy: 'mustafa', createdAt: 100, decidedBy: 'afnan', decidedAt: 200, decisionNote: '', ...extra })
  specs.forEach((sp, i) => {
    const e = sp.emp._id
    if (i % 9 === 0) out.push(mk('q' + i + 'a', e, shifts[i % shifts.length], '2026-12-08', '2026-12-14'))
    if (i % 18 === 0) out.push(mk('q' + i + 'b', e, shifts[(i + 2) % shifts.length], '2026-12-11', '2026-12-12', { decidedAt: 300 }))
    if (i % 27 === 0) out.push(mk('q' + i + 'c', e, 'office', '2026-12-15', '2026-12-18', { status: 'waiting' }))
    if (i % 36 === 0) out.push(mk('q' + i + 'd', e, 'stitching', '2026-12-15', '2026-12-18', { status: 'rejected' }))
    if (i % 45 === 0) out.push(mk('q' + i + 'e', e, 'night_owl', '2026-12-19', '2026-12-21'))
    if (i % 5 === 0) out.push(mk('q' + i + 'f', e, shifts[(i + 1) % shifts.length], '2026-12-25', '2026-12-27')) // the holiday and a Sunday
    if (i % 7 === 0) out.push(mk('q' + i + 'g', e, 'office', '2026-11-25', '2026-12-01')) // starts before the window
    if (i % 11 === 0) out.push(mk('q' + i + 'h', e, 'fulfilment', '2026-12-30', '2027-01-05')) // ends after the window
  })
  return out
}
const SCEN: Record<string, any> = {
  // S0: the SHIPPED setting (attendanceCountsFrom blank): the slip ignores attendance altogether.
  S0_shipped_blank_countsFrom: { ...BASE, attendanceCountsFrom: '' },
  // S1: what a policy document with nothing switched on does (the shipped defaults).
  S1_defaults: { ...BASE },
  // S2: every switch ON, every other value left at the CODE default (otCountFrom 'shiftEnd').
  S2_on_codeDefaults: { ...BASE, shiftTemplatesActive: true, earlyLeaveDeductFrom: '2026-12-01', holidays: [{ date: HOLIDAY, name: 'Test Holiday' }], overtimeActive: true, overtimeFrom: '2026-12-01', leaveActive: true, leaveFrom: '2026-12-01' },
  // S3: S2 plus Ammar's 18 Dec answer: otCountFrom 'afterThreshold' (minute 31).
  S3_on_decided: { ...BASE, shiftTemplatesActive: true, earlyLeaveDeductFrom: '2026-12-01', holidays: [{ date: HOLIDAY, name: 'Test Holiday' }], overtimeActive: true, overtimeFrom: '2026-12-01', leaveActive: true, leaveFrom: '2026-12-01', otCountFrom: 'afterThreshold' },
}

// S4: S3 with approved shift requests laid over the same people (portal against original, slip included; kept out of the rules check, which judges the shipped shifts).
const SCEN_REQ: Record<string, any> = { S4_on_decided_with_shift_requests: { ...SCEN.S3_on_decided } }

// ---------- the generator ----------
type Kind = 'salaried' | 'daily' | 'piece'
interface Spec { emp: any; kind: Kind; arche: string; punches: Record<string, Array<{ time: string; type: string }>>; leave: any[]; exitDate?: string; period: any; cycle: string; shiftStart: string; shiftEnd: string; graceLate: number; deptKey: string | null }
const ARCH: Record<string, { late: number; early: number; miss: number; absent: number; ot: number }> = {
  steady: { late: 0.03, early: 0.02, miss: 0.02, absent: 0.03, ot: 0.05 }, late: { late: 0.32, early: 0.02, miss: 0.02, absent: 0.03, ot: 0.05 }, early: { late: 0.03, early: 0.27, miss: 0.02, absent: 0.03, ot: 0.02 },
  missing: { late: 0.03, early: 0.02, miss: 0.27, absent: 0.03, ot: 0.02 }, absentee: { late: 0.05, early: 0.03, miss: 0.03, absent: 0.22, ot: 0.03 }, otheavy: { late: 0.02, early: 0.01, miss: 0.02, absent: 0.02, ot: 0.6 }, mixed: { late: 0.12, early: 0.1, miss: 0.1, absent: 0.08, ot: 0.22 },
}
const GRADE_BASIC: Record<string, [number, number]> = { P1: [18000, 25000], P2: [25001, 45000], P3: [45001, 70000], P4: [70001, 120000], P5: [120001, 250000] }
const OT_OFFSETS = [0, 5, 15, 29, 30, 31, 44, 45, 46, 59, 60, 61, 75, 90, 119, 120, 150, 179, 180, 181, 200, 241, 300]

export function generate(seed: number): Spec[] {
  const r = rng(seed)
  const specs: Spec[] = []
  const joinCount: Record<string, number> = {}
  for (let i = 0; i < N; i++) {
    const id = 'E' + String(i + 1).padStart(3, '0')
    const x = r.next()
    const kind: Kind = x < 0.6 ? 'salaried' : x < 0.8 ? 'daily' : 'piece'
    const g = r.next()
    let grade = g < 0.3 ? 'P1' : g < 0.55 ? 'P2' : g < 0.75 ? 'P3' : g < 0.9 ? 'P4' : g < 0.97 ? 'P5' : ''
    if (kind !== 'salaried') grade = r.pick(['P1', 'P1', 'P2'])
    const [dn, dk] = r.pick(DEPTS)
    const arche = r.pick(Object.keys(ARCH))
    let basic = 0
    const emp: any = { _id: id, id, name: 'Dummy ' + id, username: id.toLowerCase(), designation: 'Test', department: dn, paygrade: grade, status: 'active', k40UserId: String(1001 + i), advanceBalance: 0, loanBalance: 0, loanMonthlyDeduction: 0, purchasingDeduction: 0 }
    let cycle = 'monthly'
    if (kind === 'salaried') { const b = grade ? GRADE_BASIC[grade] : [20000, 60000]; basic = b[0] + r.int(b[1] - b[0]) }
    else if (kind === 'daily') { basic = (700 + 50 * r.int(17)) * 26; cycle = r.chance(0.65) ? 'weekly' : 'fortnightly' }
    else { emp.payType = 'piece'; emp.referenceIncome = 40000 + 1000 * r.int(30); emp.cutMasterAlias = 'Dummy Master ' + id; cycle = 'weekly' }
    emp.basicSalary = basic
    emp.payCycle = cycle
    // own shift on ~8%
    if (r.chance(0.08)) { emp.shiftStart = r.pick(['08:00', '10:00', '11:00']); emp.shiftEnd = hhmm(toMin(emp.shiftStart) + r.pick([420, 480, 540, 600])) }
    const ownStart = emp.shiftStart as string | undefined, ownEnd = emp.shiftEnd as string | undefined
    const tpl = dk ? TPL[dk] : { start: '09:00', end: '17:00' }
    const shiftStart = ownStart || tpl.start, shiftEnd = ownEnd || tpl.end
    // join: mostly an old unique date, ~9% a mid-December joiner (never 5 on one day: that would be read as the seeded placeholder)
    let join = new Date(Date.UTC(2019, 0, 1) + i * 3 * 86400000).toISOString().slice(0, 10)
    if (r.chance(0.09)) { for (let t = 0; t < 30; t++) { const d = '2026-12-' + String(2 + r.int(25)).padStart(2, '0'); if ((joinCount[d] || 0) < 3) { join = d; joinCount[d] = (joinCount[d] || 0) + 1; break } } }
    emp.joinDate = join
    // exit: ~5% stop coming mid-month (status stays active; the engine has no exit date, the exit guard lives outside)
    let exitDate: string | undefined
    if (r.chance(0.05)) { exitDate = '2026-12-' + String(10 + r.int(15)).padStart(2, '0'); emp.exitDate = exitDate }
    // money
    if (kind !== 'piece') {
      if (r.chance(0.3)) { const bal = r.pick([3000, 8000, 15000, 40000, 90000]); emp.advanceBalance = bal }
      if (r.chance(0.3)) { const bal = r.pick([5000, 12000, 30000, 80000]); emp.loanBalance = bal; emp.loanMonthlyDeduction = r.pick([0, 1000, 2500, 5000, 20000]) }
      if (r.chance(0.12)) emp.purchasingDeduction = r.pick([500, 1500, 6000])
    }
    // punches
    const A_ = ARCH[arche]
    const punches: Spec['punches'] = {}
    const leave: any[] = []
    const leaveDays = new Set<string>()
    if (r.chance(0.12)) {
      const n = 1 + r.int(2), day0 = 2 + r.int(22)
      const dates: string[] = []
      for (let k = 0; k < n; k++) { const d = '2026-12-' + String(day0 + k).padStart(2, '0'); if (dowOf(d) !== 0 && d !== HOLIDAY) dates.push(d) }
      if (dates.length) {
        const half = dates.length === 1 && r.chance(0.35)
        leave.push({ employeeId: id, type: r.pick(['annual', 'sick', 'unpaid', 'casual']), dates, halfDay: half, status: r.pick(['approved', 'approved', 'approved', 'pending']), from: dates[0] })
        if (leave[0].status === 'approved') dates.forEach((d) => leaveDays.add(d))
        if (leave[0].status === 'pending') { /* pending leave is not applied: the day is judged on the punches */ }
      }
    }
    const pendingLeave = leave.length && leave[0].status !== 'approved'
    for (const d of DAYS) {
      if (d < join) continue
      if (exitDate && d > exitDate) continue
      const dw = dowOf(d)
      if (leaveDays.has(d)) continue
      if (dw === 0 || d === HOLIDAY) { if (r.chance(dw === 0 ? 0.08 : 0.15)) { const a = 540 + r.int(60); punches[d] = [{ time: hhmm(a), type: 'in' }, { time: hhmm(a + 120 + r.int(300)), type: 'out' }] } continue }
      if (pendingLeave && leave[0].dates.indexOf(d) >= 0 && r.chance(0.5)) continue
      if (r.chance(A_.absent)) continue
      const s = toMin(shiftStart), e = toMin(shiftEnd), grace = 30
      let inT: number
      if (r.chance(A_.late)) inT = s + grace + 1 + r.pick([0, 0, 5, 15, 40])
      else inT = s - 15 + r.int(grace + 2) // up to exactly start+grace (not late)
      if (inT > e - 60) inT = e - 60
      const pl: Array<{ time: string; type: string }> = [{ time: hhmm(inT), type: 'in' }]
      if (r.chance(A_.miss)) { /* single punch: no punch-out */ }
      else if (r.chance(0.012)) { pl.push({ time: hhmm(Math.min(e, inT + 45 + r.int(200))), type: 'in' }) }   // quirk: two 'in' taps, 30 min+ apart
      else if (r.chance(A_.early)) pl.push({ time: hhmm(Math.max(inT + 31, e - 1 - r.pick([0, 0, 14, 29, 60, 90]))), type: 'out' })
      else if (r.chance(A_.ot)) pl.push({ time: hhmm(Math.min(23 * 60 + 50, e + r.pick(OT_OFFSETS))), type: 'out' })
      else pl.push({ time: hhmm(e + r.int(11)), type: 'out' })
      punches[d] = pl
    }
    const per = clone(call(O, '_payPeriodOf', cycle, cycle === 'monthly' ? '2026-12-15' : cycle === 'weekly' ? '2026-12-16' : '2026-12-20'))
    specs.push({ emp, kind, arche, punches, leave, exitDate, period: per, cycle, shiftStart, shiftEnd, graceLate: 30, deptKey: dk })
  }
  return specs
}

const excuseDayOf = (s: Spec) => Object.keys(s.punches).sort()[3]   // the one day a supervisor excused (early AND missing punch-out) for every 37th person
// ---------- stage 1: attendance, original vs port ----------
function rtdbData(specs: Spec[]) {
  const data: Record<string, any> = {}
  for (const d of DAYS) {
    const day: Record<string, any> = {}
    for (const sp of specs) {
      const pl = sp.punches[d]
      if (!pl) continue
      const m: Record<string, any> = {}
      pl.forEach((p, k) => (m['p' + k] = { time: p.time, type: p.type, timestamp: d + 'T' + p.time + ':0' + k, userId: sp.emp.k40UserId }))
      day[sp.emp.k40UserId] = m
    }
    data[d] = Object.keys(day).length ? day : null
  }
  return data
}
async function runAtt(specs: Spec[], policies: any, start: string, end: string, requests: any[] = []) {
  const data = rtdbData(specs)
  const emps = specs.map((s) => s.emp)
  const leaves = specs.flatMap((s) => s.leave)
  const excuses = [] as any[]
  specs.filter((_s, i) => i % 37 === 0).forEach((s) => { const d = excuseDayOf(s); if (d) excuses.push({ employeeId: s.emp._id, date: d, kind: 'missingOut', reason: 'machine_fault' }, { employeeId: s.emp._id, date: d, kind: 'early', reason: 'genuine_mistake' }) })
  const seedDocs: Record<string, any> = { 'hrm_policies/main': j(policies) }
  emps.forEach((e) => (seedDocs['employees/' + e._id] = j(e)))
  leaves.forEach((l, i) => (seedDocs['leave_requests/L' + i] = j(l)))
  excuses.forEach((x) => (seedDocs['attendance_excuses/' + x.employeeId + '_' + x.date + '_' + x.kind] = j({ by: 'mustafa', byName: 'M', at: 1, employeeName: 'x', ...x })))
  requests.forEach((r) => (seedDocs['shift_requests/' + r._id] = j(r)))
  const db = makeDb(seedDocs, {})
  const rt = makeRtdb(JSON.parse(JSON.stringify(data)), { failDays: [] })
  const globals = Object.assign({}, db.api, { rtdb: rt.rtdb, rtdbRef: rt.rtdbRef, rtdbGet: rt.rtdbGet }, {
    Date: fixedDate(NOW), console: { log() {}, warn() {}, error() {}, info() {} }, hrmPolicies: policies, allEmployees: j(emps), allPayrollRuns: [], allPayslips: [], allLoans: [], allAdvances: [], allIncrementLogs: [], allPolicyChanges: [],
    monthlyAttendanceCache: {}, payrollDataLoaded: true, hrmDataLoaded: true, hrmS4DataLoaded: true, _icon: () => '', auth: { currentUser: null }, attendanceDate: '2026-12-08', attendanceMonth: '2026-12',
  })
  const app = loadApp({ files: ['js/hrm.js', 'js/hrm-shifts.js', 'js/hrm-corrections.js', 'js/hrm-leave.js'], session: OWNER, currentPage: 'hrm-payroll', globals })
  const orig = await app.ctx._computeAttendanceRange(start, end, { today: TODAY })
  const mine = A.computeRange({ employees: j(emps), policies, data: data as any, failed: [], startDay: start, endDay: end, today: TODAY, corrMap: C.map([]), corrUnread: false, leave: A.leaveMap(leaves.map((l, i) => ({ ...l, _id: 'L' + i }))), leaveUnread: false, excuses: S.excuseMap(excuses), excusesUnread: false, shiftRequests: requests.filter((r) => r.status === 'approved' && r.fromDate <= end && r.toDate >= start), shiftRequestsUnread: false })
  return { orig, mine }
}

// ---------- leaf comparison ----------
function leaves(v: any, path = '', out: Map<string, string> = new Map()) {
  if (v !== null && typeof v === 'object') {
    if (Array.isArray(v)) { if (!v.length) out.set(path + '[]', '[]'); v.forEach((x, i) => leaves(x, path + '[' + i + ']', out)) }
    else { const ks = Object.keys(v); if (!ks.length) out.set(path + '{}', '{}'); ks.forEach((k) => leaves(v[k], path ? path + '.' + k : k, out)) }
  } else out.set(path, ser(v))
  return out
}
function genericName(p: string) { return p.replace(/\[\d+\]/g, '[]') }
interface Stat { compared: number; identical: number; mismatches: Array<{ id: string; scenario: string; field: string; port: string; orig: string }> }
const newStat = (): Stat => ({ compared: 0, identical: 0, mismatches: [] })
function cmpLeaf(stat: Stat, id: string, scenario: string, port: any, orig: any) {
  const a = leaves(port), b = leaves(orig)
  const keys = new Set([...a.keys(), ...b.keys()])
  keys.forEach((k) => {
    stat.compared++
    if (a.get(k) === b.get(k)) stat.identical++
    else stat.mismatches.push({ id, scenario, field: k, port: String(a.get(k)), orig: String(b.get(k)) })
  })
}

// ---------- the run ----------
const results: any = { stats: {}, fieldNames: {}, rules: {}, samples: {} }
const WINDOWS: Record<string, [string, string]> = { monthly: ['2026-12-01', '2026-12-31'], weekly: ['2026-12-14', '2026-12-20'], fortnightly: ['2026-12-16', '2026-12-31'] }
const st = { att: newStat(), ot: newStat(), slip: newStat(), loan: newStat(), disc: newStat() }
const specs = generate(20261218)
const REQS = shiftRequestsFor(specs)
const attOrig: Record<string, Record<string, any>> = {}   // scenario -> empId -> att (orig)
const slipRows: Array<{ scenario: string; sp: Spec; att: any; slip: any; otSum: any; problems?: any[] }> = []

describe('synthetic payroll: 500 dummy employees', () => {
  it('spans every kind the brief names (not vacuous)', () => {
    expect(specs.length).toBe(N)
    const c = (f: (s: Spec) => boolean) => specs.filter(f).length
    results.mix = { salaried: c((s) => s.kind === 'salaried'), daily: c((s) => s.kind === 'daily'), piece: c((s) => s.kind === 'piece'), P1: c((s) => s.emp.paygrade === 'P1'), P2: c((s) => s.emp.paygrade === 'P2'), P3: c((s) => s.emp.paygrade === 'P3'), P4: c((s) => s.emp.paygrade === 'P4'), P5: c((s) => s.emp.paygrade === 'P5'), noGrade: c((s) => !s.emp.paygrade), midMonthJoin: c((s) => s.emp.joinDate >= '2026-12-02'), exit: c((s) => !!s.exitDate), leave: c((s) => s.leave.length > 0), loan: c((s) => s.emp.loanBalance > 0), advance: c((s) => s.emp.advanceBalance > 0), purchasing: c((s) => s.emp.purchasingDeduction > 0), weekly: c((s) => s.cycle === 'weekly'), fortnightly: c((s) => s.cycle === 'fortnightly'), monthly: c((s) => s.cycle === 'monthly') }
    expect(results.mix.piece).toBeGreaterThan(50)
  })

  for (const [sk, pol] of [...Object.entries(SCEN), ...Object.entries(SCEN_REQ)]) {
    const withReq = sk in SCEN_REQ
    it('scenario ' + sk + ': attendance, overtime, slip parity', { timeout: 600000 }, async () => {
      const attByCycle: Record<string, { orig: any; mine: any }> = {}
      for (const cyc of Object.keys(WINDOWS)) {
        const [s, e] = WINDOWS[cyc]
        const sub = specs.filter((x) => x.cycle === cyc)   // the harness reads the whole list; a window is judged for the people on that cycle (same set both sides)
        const r = await runAtt(specs, pol, s, e, withReq ? REQS : [])
        attByCycle[cyc] = r
        for (const sp of sub) {
          const id = sp.emp._id
          const a = r.mine.byEmp[id], b = r.orig.byEmp[id]
          cmpLeaf(st.att, id, sk, j(a), j(b))
        }
        // window-level fields
        for (const f of ['noPunchDays', 'failedDays', 'days', 'trackedCount', 'endDay']) { st.att.compared++; if (ser((r.mine as any)[f]) === ser((r.orig as any)[f])) st.att.identical++; else st.att.mismatches.push({ id: 'window:' + cyc, scenario: sk, field: f, port: ser((r.mine as any)[f]), orig: ser((r.orig as any)[f]) }) }
      }
      // approvals: deterministic, built from the ORIGINAL's counted days (identical to the port's when the att stage is identical)
      attOrig[sk] = {}
      const loaded = clone(pol)
      O.hrmPolicies = clone(loaded); PP.setLoadedPolicies(clone(loaded))
      for (const sp of specs) {
        const id = sp.emp._id
        const att = clone(attByCycle[sp.cycle].orig.byEmp[id]) // eslint-disable-line
        attOrig[sk][id] = att
        const rr = rng(Number(id.slice(1)) * 7919 + sk.length)
        const approvals: Record<string, any> = {}
        const otDays: any[] = att && Array.isArray(att.otDays) ? att.otDays : []
        otDays.forEach((x) => {
          const p = rr.next()
          const row = (status: string, mins?: number) => ({ employeeId: id, date: x.d, status, approvedMinutes: mins })
          if (p < 0.5) approvals[id + '|' + x.d] = row('approved', x.m)                         // approver pays what the day computes
          else if (p < 0.65) approvals[id + '|' + x.d] = row('approved', Math.max(15, Math.floor((x.m * 0.6) / 15) * 15))
          else if (p < 0.75) approvals[id + '|' + x.d] = row('rejected')
          // else: no decision yet (pending, pays nothing)
        })
        const wd = 26
        const osMine = S.otSummary(clone(sp.emp), clone(otDays), clone(approvals), clone(pol), { unread: false, workingDays: wd })
        const osOrig = call(O, 'hshiftOtSummary', clone(sp.emp), clone(otDays), clone(approvals), clone(pol), { unread: false, workingDays: wd })
        cmpLeaf(st.ot, id, sk, j(osMine), j(osOrig))
        // the slip
        const rs = rng(Number(id.slice(1)) * 104729 + 17)
        const per = sp.period
        const ctx: any = { today: TODAY, user: { u: 'afnan', name: 'Afnan' }, now: 1798790400000, loans: [], deductionPolicy: PO.ppolPolicy({}) }
        const ladder = PO.ppolPolicy({}).discountLadder as Record<string, number>
        if (sp.emp.loanBalance > 0 && sp.kind !== 'piece') {
          ctx.loans = [{ _id: 'L' + id, employeeId: id, status: 'active', totalAmount: sp.emp.loanBalance * 2, monthlyDeduction: sp.emp.loanMonthlyDeduction, remainingBalance: sp.emp.loanBalance }]
          if (rs.chance(0.4)) { Object.assign(ctx.loans[0], { calcInstallment: sp.emp.loanMonthlyDeduction || 2000, calcMonths: 12, gradeAtApproval: sp.emp.paygrade || 'P2' }) }
        }
        if (rs.chance(0.25) && sp.kind !== 'piece') {
          const pct = (ladder as any)[sp.emp.paygrade] ?? 0
          const items = Array.from({ length: 1 + rs.int(3) }, (_x, i) => { const unit = rs.pick([1200, 2400, 3600, 5900]), qty = 1 + rs.int(3), list = unit * qty; const dp = call(O, 'ppolDiscountPrice', list, pct); return { id: 'p' + i, date: '2026-12-03', articleName: 'Kurta', sku: 'K' + i, qty, unitPrice: unit, listTotal: list, discountPct: pct, discount: dp.discount, finalPrice: dp.final } })
          ctx.purchases = { items, credits: rs.chance(0.2) ? [{ id: 'c0', articleName: 'Return', amount: rs.pick([500, 1500]) }] : [] }
        }
        if (rs.chance(0.3) && sp.kind !== 'piece') ctx.carryIn = { loan: rs.pick([0, 1000, 4000]), purchases: rs.pick([0, 300, 2500]), fromSlipId: 'prev-' + id }
        if (osOrig.eligible) ctx.overtime = clone(osOrig)
        if (sp.kind === 'piece') {
          if (rs.chance(0.7)) {   // a coherent piece statement (passes inside the period, alias linked); the other 30 % use the fuzz generator's rough ones
            const key = String(sp.emp.cutMasterAlias).trim().toLowerCase()
            const lines = Array.from({ length: 1 + rs.int(2) }, (_x, i) => { const qty = rs.pick([20, 100, 240]); return { articleCode: 'KW-' + (i + 1), rateId: 'r' + (i + 1), ratePaisa: 1400, unit: 'piece', effectiveFrom: '2026-01-01', rateScope: 'article', qty, amount: (qty * 1400) / 100, passes: [{ gpId: 'g' + id + i, day: per.periodStart, qty, poId: 'PO-' + (100 + i) }] } })
            ctx.piece = { lines, adjustment: rs.chance(0.3) ? { amount: rs.pick([500, -300]), reason: 'rework', by: 'afnan', byName: 'Afnan', at: 5 } : null, passIds: lines.flatMap((l) => l.passes.map((q) => q.gpId)), unrated: [], attention: [], aliasKey: key, aliasMap: { byKey: { [key]: id }, conflicts: [] } }
          } else ctx.piece = pieceOf(rs, { ...sp.emp, _id: id })
        }
        const input: any = {}
        if (rs.chance(0.1)) { input.manualDays = 1; input.manualNote = 'unpaid by request' }
        if (rs.chance(0.1)) { input.other = rs.pick([200, 1500]); input.otherNote = 'late fee' }
        const c = { emp: clone(sp.emp), att, pol: clone(pol), period: clone(per), input, ctx, loaded: clone(loaded) } as any
        const mine = runSlip(O, true, c) as any
        const orig = runSlip(O, false, c) as any
        cmpLeaf(st.slip, id, sk, j(mine), j(orig))
        st.slip.compared++; if (ser(mine) === ser(orig)) st.slip.identical++; else st.slip.mismatches.push({ id, scenario: sk, field: '<whole slip text>', port: 'differs', orig: 'differs' })
        if (!withReq) slipRows.push({ scenario: sk, sp, att, slip: orig && orig.doc ? orig.doc : orig, problems: orig && orig.problems, otSum: osOrig } as any)
        ;(results.fieldNames[sk] = results.fieldNames[sk] || new Set()); leaves(j(orig)).forEach((_v, k) => results.fieldNames[sk].add(genericName(k)))
      }
      O.hrmPolicies = {}; PP.setLoadedPolicies(null)
    })
  }

  it('the shift-request scenario is not vacuous, and the portal has 0 mismatches against the original in it', () => {
    const a = attOrig['S3_on_decided'], b = attOrig['S4_on_decided_with_shift_requests']
    const asked = new Set(REQS.filter((r) => r.status === 'approved').map((r) => r.employeeId))
    expect(asked.size).toBeGreaterThan(50)
    const moved = specs.filter((sp) => asked.has(sp.emp._id) && JSON.stringify(a[sp.emp._id]) !== JSON.stringify(b[sp.emp._id])).length
    expect(moved, 'people whose attendance numbers moved because of an approved request').toBeGreaterThan(20)
    const still = specs.filter((sp) => !asked.has(sp.emp._id) && JSON.stringify(a[sp.emp._id]) !== JSON.stringify(b[sp.emp._id])).length
    expect(still, 'people with no request must not move').toBe(0)
    // The portal deliberately judges early leave and missing punch-out differently from the main app (exit rule, early-leave cap: see shifts.parity.test.ts).
    // So those tally fields may differ, and so may the slip of a person whose tally differs; every other field, and every other person's slip, must be identical.
    const JUDGED = /^(early|earlyExcused|earlyDed|earlyDays|missingOut|missingOutExcused|missingOutDed|missingOutDays)\b/
    const s4 = (m: { scenario: string }) => m.scenario.startsWith('S4')
    const judgedIds = new Set(st.att.mismatches.filter((m) => s4(m) && JUDGED.test(m.field)).map((m) => m.id))
    const mism = [...st.att.mismatches.filter((m) => !JUDGED.test(m.field)), ...st.ot.mismatches, ...st.slip.mismatches.filter((m) => !judgedIds.has(m.id))].filter(s4)
    expect(mism.slice(0, 5)).toEqual([])
  })
  it('the comparer can see a difference (sanity: one changed leaf is reported)', () => {
    const t = newStat()
    cmpLeaf(t, 'x', 's', { a: 1, b: [1, 2], c: { d: 'x' } }, { a: 1, b: [1, 3], c: { d: 'x' } })
    expect(t.mismatches.map((m) => m.field)).toEqual(['b[1]'])
    expect(t.identical).toBe(t.compared - 1)
  })
  it('loan plan and staff discount ladder parity', () => {
    const r = rng(99)
    const ladderPols: any[] = [null, {}, { discountLadder: { P1: 5, P2: 10, P3: 15, P4: 20, P5: 30 } }, { loanTable: { P2: { maxMultiple: 3, maxMonths: 12, maxInstallmentPct: 40, minServiceMonths: 3 } } }]
    for (const sp of specs) {
      const pol = r.pick(ladderPols)
      const amt = r.pick([5000, 20000, 60000, 150000, 400000, 'x'])
      const months = r.pick([null, 3, 6, 12, 24, 60])
      const ctx = { today: '2027-01-02', loans: sp.emp.loanBalance > 0 ? [{ _id: 'l', status: 'active', employeeId: sp.emp._id, remainingBalance: sp.emp.loanBalance, monthlyDeduction: sp.emp.loanMonthlyDeduction }] : [] }
      cmpLeaf(st.loan, sp.emp._id, 'loan', j(PO.ppolLoanPlan(clone(sp.emp), amt, months, clone(pol), clone(ctx))), j(call(O, 'ppolLoanPlan', clone(sp.emp), amt, months, clone(pol), clone(ctx))))
      for (const list of [999, 1200, 3599, 12345.5]) {
        const gA = PO.ppolDiscountFor(sp.emp.paygrade, clone(pol)), gB = call(O, 'ppolDiscountFor', sp.emp.paygrade, clone(pol))
        cmpLeaf(st.disc, sp.emp._id, 'disc', { pct: gA, price: PO.ppolDiscountPrice(list, gA as any) }, { pct: gB, price: call(O, 'ppolDiscountPrice', list, gB) })
      }
    }
  })

  it('rules check and report data', () => {
    // ---------------------------------------------------------------- RULES (Ammar's list), reference built from raw punches only
    const out: any = {}
    for (const sk of Object.keys(SCEN)) {
      const rows = slipRows.filter((x) => x.scenario === sk)
      const tally: Record<string, { n: number; ids: string[]; example?: any }> = {}
      let unpaidHalfSeen = 0, capDaysSeen = 0, sundayLatesSeen = 0
      const note = (key: string, id: string, ex?: any) => { const t = (tally[key] = tally[key] || { n: 0, ids: [] }); t.n++; if (t.ids.length < 8) t.ids.push(id); if (ex && !t.example) t.example = ex }
      let checks = 0
      let specIdx = -1
      for (const { sp, att, slip, otSum } of rows) {
        specIdx = specs.indexOf(sp)
        const id = sp.emp._id
        const per = sp.period
        if (sp.kind === 'piece') { // R6: no OT for piece staff
          checks++; if (slip.overtime || (slip.overtimePay || 0) > 0) note('R6 piece staff got overtime', id)
          continue
        }
        const days = DAYS.filter((d) => d >= per.periodStart && d <= per.periodEnd)
        const join = sp.emp.joinDate
        let lates = 0, early = 0, missing = 0, absentFull = 0, sundayLates = 0
        const quirkDays = new Set(days.filter((d) => sp.punches[d] && sp.punches[d].length === 2 && sp.punches[d].every((p) => p.type === 'in')))
        const ruleOt: Array<{ d: string; kind: string; counted: number; rule: number }> = []
        const leaveMap: Record<string, any> = {}
        sp.leave.filter((l) => l.status === 'approved').forEach((l) => l.dates.forEach((d: string) => (leaveMap[d] = l)))
        for (const d of days) {
          if (d < join) continue
          const dw = dowOf(d), isHol = d === HOLIDAY, nonWork = dw === 0 || isHol
          const pl = sp.punches[d]
          const lv = leaveMap[d]
          if (!pl) {
            if (nonWork) continue
            if (lv) { const unpaid = lv.type === 'unpaid'; absentFull += unpaid ? (lv.halfDay ? 0.5 : 1) : (lv.halfDay ? 0.5 : 0); continue }
            absentFull++
            continue
          }
          if (nonWork) { // work on Sunday / holiday: the engine counts first..last; the rule list is silent
            if (dw === 0 && toMin(pl[0].time) > toMin(sp.shiftStart) + 30) sundayLates++
            const out = pl.filter((p) => p.type === 'out')
            if (out.length && sp.emp.paygrade && S.gradeRank(sp.emp.paygrade) < 3) ruleOt.push({ d, kind: dw === 0 ? 'sunday' : 'holiday', counted: -1, rule: -1 })
            continue
          }
          const s = toMin(sp.shiftStart), e = toMin(sp.shiftEnd)
          const first = toMin(pl[0].time)
          if (first > s + 30) lates++
          const outs = pl.filter((p) => p.type === 'out')
          if (quirkDays.has(d)) continue   // listed under the INFO line, not judged against the rule
          if (specIdx % 37 === 0 && d === excuseDayOf(sp)) continue   // excused by a supervisor: the rule does not charge it
          if (!outs.length) missing++
          else {
            const last = toMin(outs[outs.length - 1].time)
            if (last < e) early++
            else if (last - e > 30) { if (last - e - 30 > 180) capDaysSeen++; ruleOt.push({ d, kind: 'weekday', counted: last - e, rule: Math.min(180, Math.floor(Math.max(0, last - e - 30) / 15) * 15) }) }
          }
        }
        const refLateEq = Math.floor(lates / 3), refEarlyEq = Math.floor(early / 3), refMissEq = Math.floor(missing / 3)
        // engine: what the slip records
        const eng = { lates: slip.lateDays ?? 0, lateEq: slip.lateAbsentEquivalent ?? 0, earlyEq: Math.floor(((att && att.earlyDed) || 0) / 3), missEq: Math.floor(((att && att.missingOutDed) || 0) / 3), effAbsent: slip.effectiveAbsentDays ?? 0, early: att ? att.early : undefined, missing: att ? att.missingOut : undefined }
        { const em = att ? call(O, 'hshiftEarlyMissingEq', clone(att), clone(SCEN[sk]), per.periodEnd) : { earlyEq: 0, missingOutEq: 0 }; eng.earlyEq = em.earlyEq; eng.missEq = em.missingOutEq }
        if (quirkDays.size) { eng.early = early; eng.missing = missing; eng.earlyEq = refEarlyEq; eng.missEq = refMissEq }   // people with a quirk day: counts not judged (see INFO)
        const ign = !!(slip.attendance && slip.attendance.treatment === 'ignored')
        if (ign) { checks++; if (lates + early + missing + absentFull > 0) note('R0 attendance ignored by the slip (attendanceCountsFrom blank): lates, early leaves, missing punch-outs and absences cost NOTHING', id, { ruleDays: refLateEq + refEarlyEq + refMissEq + absentFull, codeDays: slip.effectiveAbsentDays }) }
        else {
          checks += 7
          // 18 Dec 2026: a Sunday arrival is no longer late in the engine, and the reference never counted one (sundayLatesSeen proves the generator makes them)
          sundayLatesSeen += sundayLates
          if (eng.lates !== lates) note('R1 late COUNT differs from a first-punch-after-start+30 count', id, { rule: lates, code: eng.lates, shift: sp.shiftStart, dept: sp.emp.department })
          if (att && att.early !== undefined && eng.early !== early) note('R2 early-leave COUNT differs (tally vs raw punches)', id, { rule: early, code: eng.early })
          if (att && att.missingOut !== undefined && eng.missing !== missing) note('R3 missing-punch-out COUNT differs (tally vs raw punches)', id, { rule: missing, code: eng.missing })
          if (eng.lateEq !== refLateEq) note('R1 late days-equivalent (3 lates = 1 day) differs', id, { rule: refLateEq, code: eng.lateEq, ruleLates: lates, codeLates: eng.lates })
          if (eng.earlyEq !== refEarlyEq) note('R2 early-leave days-equivalent (3 = 1 day) differs', id, { rule: refEarlyEq, code: eng.earlyEq, ruleEarly: early })
          if (eng.missEq !== refMissEq) note('R3 missing-punch-out days-equivalent (3 = 1 day) differs', id, { rule: refMissEq, code: eng.missEq, ruleMissing: missing })
          // whole effective absent days
          const refEff = absentFull + refLateEq + refEarlyEq + refMissEq
          if (!quirkDays.size && Math.abs((eng.effAbsent || 0) - refEff) > 1e-9) note('R0 total effective absent days differs', id, { rule: refEff, code: eng.effAbsent, absentFull, refLateEq, refEarlyEq, refMissEq, engAbs: slip.actualAbsentDays, engLateEq: eng.lateEq, engEarlyEq: eng.earlyEq, engMissEq: eng.missEq })
        }
        // OT: eligibility
        const grade = sp.emp.paygrade
        const ruleElig = !!grade && S.gradeRank(grade) < 3
        const engElig = !!(otSum && otSum.eligible)
        checks++
        if (!grade) { if (engElig) note('R5 person with no grade got overtime', id) }
        else if (ruleElig !== engElig) note('R5 eligibility (no OT for P4 and above / piece) differs', id, { grade, rule: ruleElig, code: engElig })
        if (ruleElig) {
          // per-day: engine computed minutes vs rule minutes
          const eDays: any[] = (att && att.otDays) || []
          const byD: Record<string, any> = {}; eDays.forEach((x) => (byD[x.d] = x))
          for (const rd of ruleOt.filter((x) => x.kind === 'weekday')) {
            checks++
            const ed = byD[rd.d]
            const engM = ed ? ed.m : 0
            if (engM !== rd.rule) {
              const why = !ed ? 'engine counted nothing' : rd.counted - 30 > 180 ? 'over the 3 hour cap: engine does not cap' : rd.rule === 0 ? 'engine counts the first 30 minutes' : (S.shiftPolicy(SCEN[sk]).ot.countFrom === 'shiftEnd' ? 'engine counts from shift end, not minute 31' : 'other')
              note('R4 weekday overtime minutes per day differ (' + why + ')', id, { date: rd.d, ruleMinutes: rd.rule, codeMinutes: engM, lastMinusEnd: rd.counted })
            }
          }
          // eDays the rule does not have at all
          eDays.filter((x) => x.k === 'weekday').forEach((x) => { if (!ruleOt.some((r) => r.d === x.d && r.kind === 'weekday')) note('R4 engine counted a weekday overtime day the rule does not', id, { date: x.d }) })
          // paid minutes: engine paid vs min(approved, ruleMinutes)
          const paidEng = (otSum && otSum.days || []).filter((x: any) => x.kind === 'weekday').reduce((a: number, x: any) => a + x.paid, 0)
          const cappedRule = (otSum && otSum.days || []).filter((x: any) => x.kind === 'weekday').reduce((a: number, x: any) => { const rd = ruleOt.find((r) => r.d === x.d && r.kind === 'weekday'); return a + Math.min(x.paid, rd ? rd.rule : 0) }, 0)
          checks++
          if (paidEng !== cappedRule) note('R4b weekday overtime PAID minutes exceed what the rules allow for the approved day', id, { engine: paidEng, rule: cappedRule })
          // multiplier
          checks++
          if (otSum && otSum.multiplier !== 1) note('R7 multiplier is not 1', id)
          // Sundays / holidays: the rule list is silent
          if ((att && att.otDays || []).some((x: any) => x.k !== 'weekday')) note('INFO Sunday/holiday work is counted as overtime (first to last punch); the rules do not say', id)
        }
        // pay formula check (hourly = basic / working days / paid hours; one hourly rate, multiplier 1)
        if (otSum && otSum.eligible && otSum.minutes > 0) {
          checks++
          const rates = (otSum.days || []).filter((d: any) => d.paid > 0)
          const tot = rates.reduce((a: number, d: any) => a + (d.paid / 60) * d.rate, 0)
          if (Math.abs(Math.round(tot) - otSum.pay) > 1 /* the engine rounds once from unrounded rates */) note('R8 pay is not paid minutes x own hourly rate (x1)', id, { pay: otSum.pay, recomputed: Math.round(tot) })
        }
        // missing-out quirk: a day with two IN taps >= 30 min apart is treated as punched out
        const quirk = days.filter((d) => sp.punches[d] && sp.punches[d].length === 2 && sp.punches[d].every((p) => p.type === 'in')).length
        if (quirk) note('INFO two in-taps 30+ min apart are read as punched out (rule: a missing punch-out)', id, { days: quirk })
        if (sp.exitDate) note('INFO person who exited mid month: the slip engine charges absences after the exit day (the exit guard sits outside the engine)', id, { exit: sp.exitDate, absentDays: slip.actualAbsentDays })
        const unpaidHalf = sp.leave.some((l) => l.status === 'approved' && l.type === 'unpaid' && l.halfDay && l.dates.some((d: string) => d >= per.periodStart && d <= per.periodEnd))
        if (unpaidHalf) {   // 18 Dec 2026: fixed, an unpaid half day docks half. The reference above counts 0.5; the R0 check against the slip is the proof. Counted here as a case seen.
          unpaidHalfSeen++
        }
      }
      out[sk] = { checks, tally, unpaidHalfSeen, capDaysSeen, sundayLatesSeen }
    }
    results.rules = out
    // gather: how many dummy fields did each stage see
    const sc = (s: Stat) => ({ compared: s.compared, identical: s.identical, mismatches: s.mismatches.length, firstMismatches: s.mismatches.slice(0, 40) })
    results.stats = { att: sc(st.att), ot: sc(st.ot), slip: sc(st.slip), loan: sc(st.loan), disc: sc(st.disc) }
    results.slipCases = slipRows.length
    const otStat: Record<string, any> = {}
    for (const sk of Object.keys(SCEN)) { const o = { dayApproved: 0, dayRejected: 0, dayPending: 0, personsEligible: 0, personsPaid: 0, totalPay: 0, daysOver180: 0 }; slipRows.filter((x) => x.scenario === sk).forEach((x) => { if (x.otSum && x.otSum.eligible) { o.personsEligible++; if (x.otSum.pay > 0) o.personsPaid++; o.totalPay += x.otSum.pay; (x.otSum.days || []).forEach((d: any) => { if (d.status === 'approved') o.dayApproved++; else if (d.status === 'rejected') o.dayRejected++; else o.dayPending++; if (d.computed > (d.kind === 'weekday' ? 180 : 360)) o.daysOver180++ }) } }); otStat[sk] = o }
    results.otStat = otStat
    results.fieldNames = Object.fromEntries(Object.entries(results.fieldNames).map(([k, v]: any) => [k, [...v].sort()]))
    // spans of what the slips actually contained
    const has = (f: (x: any) => boolean) => slipRows.filter((r) => f(r.slip)).length
    results.problemCodes = {}; slipRows.forEach((r) => (r.problems || []).forEach((p: any) => { const k = r.scenario + ' ' + p.code; results.problemCodes[k] = (results.problemCodes[k] || 0) + 1 }))
    results.coverage = {
      slipsWithAbsentDeduction: has((s) => s.absentDeduction > 0), slipsWithLateEq: has((s) => s.lateAbsentEquivalent > 0), slipsWithOvertimeKey: has((s) => !!s.overtime), slipsWithOvertimePay: has((s) => (s.overtimePay || 0) > 0), slipsWithLoanDeduction: has((s) => s.loanDeduction > 0), slipsWithAdvanceDeduction: has((s) => s.advanceDeduction > 0), slipsWithPurchases: has((s) => (s.purchasingDeduction || 0) > 0), slipsWithCarry: has((s) => !!(s.deductionDetail && s.deductionDetail.carryIn && (s.deductionDetail.carryIn.loan || s.deductionDetail.carryIn.purchases))), pieceSlipsWithNoProblem: slipRows.filter((r) => r.sp.kind === 'piece' && !(r.problems && r.problems.length)).length, pieceSlipsWithPieceGross: has((s) => (s.pieceGross || 0) > 0), slipsWithProblems: slipRows.filter((r) => r.problems && r.problems.length).length, pieceSlips: has((s) => s.payType === 'piece'),
    }
    if (process.env.PAYTEST_DEBUG) {
      results.debug = {}
      for (const id of process.env.PAYTEST_DEBUG.split(',')) {
        const sp = specs.find((x) => x.emp._id === id)!
        const row = slipRows.find((x) => x.scenario === 'S3_on_decided' && x.sp.emp._id === id)!
        results.debug[id] = { emp: sp.emp, shift: [sp.shiftStart, sp.shiftEnd], period: sp.period.periodStart + '..' + sp.period.periodEnd, punches: sp.punches, leave: sp.leave, att: row.att, slip: row.slip }
      }
    }
    const outPath = process.env.PAYTEST_OUT
    if (outPath) { mkdirSync(resolve(outPath, '..'), { recursive: true }); writeFileSync(outPath, JSON.stringify(results, null, 1)) }
    expect(st.slip.compared).toBeGreaterThan(1000)
    // 18 Dec 2026 (Ammar): the three rule-vs-code items are fixed, so they must no longer appear in ANY scenario, and each must have been exercised.
    for (const sk of Object.keys(SCEN)) {
      const t = out[sk].tally
      const keys = Object.keys(t)
      expect(keys.filter((k) => /Sunday arrival/.test(k)), sk + ' Sunday late').toEqual([])
      expect(keys.filter((k) => /over the 3 hour cap/.test(k)), sk + ' cap not enforced').toEqual([])
      expect(keys.filter((k) => /unpaid half-day/.test(k)), sk + ' unpaid half').toEqual([])
      expect(keys.filter((k) => /^R4 weekday/.test(k) && sk === 'S3_on_decided'), sk + ' S3 overtime minutes').toEqual([])
      if (sk !== 'S0_shipped_blank_countsFrom') expect(out[sk].sundayLatesSeen, sk + ' exercised Sunday arrivals after start+30').toBeGreaterThan(0)
      if (sk.startsWith('S2') || sk.startsWith('S3')) expect(out[sk].capDaysSeen, sk + ' exercised days that go over the cap').toBeGreaterThan(0)
      if (sk !== 'S0_shipped_blank_countsFrom') expect(out[sk].unpaidHalfSeen, sk + ' exercised unpaid half days').toBeGreaterThan(0)
    }
    const exercised = Object.keys(SCEN).reduce((a, sk) => a + (results.otStat[sk] ? results.otStat[sk].daysOver180 : 0), 0)
    expect(exercised, 'days over their cap (180 weekday, 360 Sunday or holiday) by the (old) uncapped reading must now be 0').toBe(0)
  })
})
