import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'
import * as S from '@/logic/shifts'
import * as C from '@/logic/corrections'

// The ORIGINALS, run from the main app's own source files (Node-requireable: they end with module.exports). The ports must return the same
// answers on a broad table: midnight punches, Sundays, public holidays, split punches, missing punch-outs, bad input of every kind.
const root = resolve(__dirname, '../..')
function load(files: string[], extra = ''): Record<string, any> {
  const module = { exports: {} as Record<string, any> }
  const src = files.map((f) => readFileSync(resolve(root, f), 'utf8')).join('\n')
  runInNewContext(src + extra, { module, console, Date, Math, JSON, Object, Array, String, Number, isNaN, parseInt, parseFloat, RegExp, Set, Map })
  return module.exports
}
const O = load(['js/hrm-shifts.js'])
const OC = load(['js/hrm-shifts.js', 'js/hrm-corrections.js'])
const j = (x: unknown) => JSON.parse(JSON.stringify(x === undefined ? null : x))

const T = (start: string, end: string, extra: Record<string, unknown> = {}) => ({ start, end, graceLate: 30, graceEarly: 0, lunchMinutes: 60, workDays: [1, 2, 3, 4, 5, 6], ...extra })
const POLS: unknown[] = [
  null, undefined, {}, [], 'x',
  { shiftTemplatesActive: true },
  { shiftTemplatesActive: true, shiftTemplatesFrom: '2026-12-10' },
  { shiftTemplatesActive: true, shiftTemplatesFrom: '2026-12-10', lateCountBeforeAbsent: 2, earlyLeaveCountBeforeAbsent: 3, missingOutCountBeforeAbsent: 2, earlyLeaveDeductFrom: '2026-12-15' },
  { shiftTemplatesActive: true, holidays: [{ date: '2026-12-25', name: 'Quaid-e-Azam Day' }, { date: '2026-12-24', name: 'Dup' }, { date: 'bad', name: 'x' }] },
  { shiftTemplatesActive: true, shiftTemplates: { stitching: T('08:00', '18:00', { graceLate: 15, graceEarly: 10 }), office: T('10:00', '19:00', { workDays: [1, 2, 3, 4, 5] }), cutting: T('20:00', '04:00') } },
  { shiftTemplatesActive: true, overtimeActive: true, overtimeFrom: '2026-12-01', shiftTemplates: { stitching: T('08:00', '17:00') } },
  { shiftTemplatesActive: true, overtimeActive: true, overtimeFrom: '2026-12-01', otCountFrom: 'afterThreshold', otThresholdMinutes: 45, otRoundMinutes: 10, otMultiplier: 1.5, otMinGrade: 'P4', managerialExemptFromDeductions: true, workingDaysPerMonth: 26 },
  { shiftTemplatesActive: true, defaultShiftStart: '09:30', defaultShiftEnd: '18:00', lateGraceMinutes: 15, lateCutoffActive: true },
  { shiftTemplatesActive: 'yes', shiftTemplatesFrom: '2026-02-30' },
  { shiftTemplates: { stitching: { start: '25:00', end: '17:00' } }, shiftTemplatesActive: true },
]
const EMPS: Record<string, unknown>[] = [
  { _id: 'e1', name: 'Stitcher', department: 'Stitching', paygrade: 'L2', k40UserId: '11', basicSalary: 30000 },
  { _id: 'e2', name: 'Office P3', department: 'Office', paygrade: 'P3', k40UserId: '12', basicSalary: 90000 },
  { _id: 'e3', name: 'Cutter', department: 'Cutting Dept', paygrade: 'P1', k40UserId: '13', basicSalary: 40000 },
  { _id: 'e4', name: 'Piece', department: 'Stitching', paygrade: 'L1', payType: 'piece', k40UserId: '14' },
  { _id: 'e5', name: 'Nobody', department: '', k40UserId: '15' },
  { _id: 'e6', name: 'Override', department: 'Office', paygrade: 'P1', shiftStart: '07:00', shiftEnd: '15:00', k40UserId: '16' },
  { _id: 'e7', name: 'Weird', department: 'Quality Check', paygrade: 'P9', k40UserId: '17' },
  null as any, undefined as any, {} as any,
]
// 2026-12-13 is a Sunday, 12-14 Mon, 12-24 Thu, 12-25 Fri (holiday in some policies), 12-19 Sat.
const DATES = ['2026-12-09', '2026-12-10', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-19', '2026-12-24', '2026-12-25', '2026-12-31', 'bad', '']
const P = (time: string, type = 'in', ts?: string) => ({ time, type, timestamp: ts ?? '2026-12-14T' + time })
const PUNCHES: unknown[][] = [
  [],
  [P('08:05')],                                   // missing punch-out
  [P('08:05'), P('17:02', 'out')],
  [P('08:50'), P('17:30', 'out')],
  [P('09:45'), P('13:10', 'out')],                // early leave
  [P('08:00'), P('08:10', 'out')],                // split, under the minimum stay
  [P('08:00', 'in'), P('08:05', 'in'), P('18:10', 'in')], // untyped K40: stayed long enough
  [P('00:05'), P('03:50', 'out')],                // midnight punch
  [P('23:55'), P('07:58', 'out')],                // night shift crossing midnight
  [P('08:00'), P('20:40', 'out')],                // long day, overtime
  [P('07:45'), P('17:31', 'out')],                // threshold edge
  [P('07:45'), P('17:30', 'out')],
  [P('09:00'), P('12:00', 'out'), P('13:00', 'in'), P('19:05', 'out')], // split punches
  [{ time: '' }, { time: null }, { type: 'out' }],
  [{ time: '9:5', type: 'IN' }, { time: '17:00:30', type: 'Out' }],
]
const normOut = (x: unknown) => j(x)
// dayFacts is the one place the portal deliberately differs from the original (see the last describe): needsReview is new, the exit rule (a lunch punch is not an
// exit, a typed out followed by an in is no exit) and the early-leave cap change the judgment. On a day that is not judged, or where the rules agree, the two must be
// identical; where they differ only the judgment fields may differ.
const JUDGMENT = ['hasOut', 'last', 'earlyMinutes', 'early', 'earlyExcused', 'missingOut', 'missingOutExcused']
function factsAgree(s: any, o: any): boolean {
  const { needsReview, ...rest } = j(s)
  if (JSON.stringify(rest) === JSON.stringify(j(o))) return true
  const strip = (x: any) => Object.fromEntries(Object.entries(x).filter(([k]) => !JUDGMENT.includes(k)))
  expect(rest.judged).toBe(true) // only a judged day can differ
  expect(strip(rest)).toEqual(strip(j(o)))
  return false
}

describe('policy / resolve / cutoff parity', () => {
  it('constants', () => {
    expect([...S.EXCUSE_USERS]).toEqual(O.HSHIFT_EXCUSE_USERS)
    expect([...S.OT_USERS]).toEqual(O.HSHIFT_OT_USERS)
    expect(j(S.DEFAULT_TEMPLATES)).toEqual(j(O.HSHIFT_DEFAULT_TEMPLATES))
    expect([...S.TEMPLATE_ORDER]).toEqual(O.HSHIFT_TEMPLATE_ORDER)
    expect(j(S.DEPARTMENTS)).toEqual(j(O.HSHIFT_DEPARTMENTS))
    expect(j(S.OT_DEFAULTS)).toEqual(j(O.HSHIFT_OT_DEFAULTS))
    expect(S.MIN_STAY_MIN).toBe(O.HSHIFT_MIN_STAY_MIN)
  })
  POLS.forEach((p, pi) => {
    it('policy #' + pi, () => {
      // deptShifts (the Departments page's stored shifts) is on both sides, empty when the input has none.
      // The portal adds ONE key the main app does not have: earlyLeaveMaxMinutes (the early-leave cap, 120 unless the policy sets it).
      const { earlyLeaveMaxMinutes, ...rest } = S.shiftPolicy(p)
      expect(rest.deptShifts).toEqual({})
      expect(earlyLeaveMaxMinutes).toBe(120)
      expect(normOut(rest)).toEqual(normOut(O.hshiftPolicy(p)))
      for (const d of DATES) {
        expect(S.activeOn(S.shiftPolicy(p), d)).toBe(O.hshiftActiveOn(O.hshiftPolicy(p), d))
        expect(S.holidayOf(S.shiftPolicy(p), d)).toBe(O.hshiftHolidayOf(O.hshiftPolicy(p), d))
        expect(S.lateCount(p, d)).toBe(O.hshiftLateCount(p, d))
        expect(S.deductsOn(p, d)).toBe(O.hshiftDeductsOn(p, d))
        expect(S.otActiveOn(S.shiftPolicy(p), d)).toBe(O.hshiftOtActiveOn(O.hshiftPolicy(p), d))
        for (const e of EMPS) {
          expect(normOut(S.resolveShift(e, d, p))).toEqual(normOut(O.hshiftResolve(e, d, p)))
          expect(S.lateCutoff(e, d, p)).toBe(O.hshiftLateCutoff(e, d, p))
          expect(S.exemptFromDeductions(e, p, d)).toBe(O.hshiftExemptFromDeductions(e, p, d))
        }
      }
      expect(normOut(S.unassigned(EMPS as any))).toEqual(normOut(O.hshiftUnassigned(EMPS, p)))
    })
  })
  it('matchDept, grade rank, time12, otNoGrade, eligibility', () => {
    for (const t of ['Stitching', ' stitching  ', 'Cutting Dept', 'quality check', 'QC', 'Fulfilment', 'store room', 'Office', '', null, undefined, 4, 'zzz']) expect(j(S.matchDept(t))).toEqual(j(O.hshiftMatchDept(t)))
    for (const g of ['P3', ' p4 ', 'P0', 'L2', 'P10', '', null, undefined, 'P 5']) expect(S.gradeRank(g)).toBe(O.hshiftGradeRank(g))
    for (const t of ['00:00', '12:00', '13:05', '09:30', '23:59', 'x', '', null, '24:00', '9:30']) expect(S.time12(t)).toBe(O.hshiftTime12(t))
    expect(normOut(S.otNoGrade(EMPS as any))).toEqual(normOut(O.hshiftOtNoGrade(EMPS)))
    for (const p of POLS) for (const e of EMPS) expect(normOut(S.otEligible(e, p))).toEqual(normOut(O.hshiftOtEligible(e, p)))
  })
})

describe('day facts, tally, overtime: parity on a broad table', () => {
  const excusedSets = [null, { early: true, missingOut: false }, { early: false, missingOut: true }, { early: true, missingOut: true }]
  for (const [pi, p] of POLS.entries())
    it('policy #' + pi + ' x dates x punches x people', () => {
      for (const d of DATES) for (const e of EMPS.slice(0, 7)) for (const pu of PUNCHES) {
        expect(normOut(S.punchShape(pu))).toEqual(normOut(O.hshiftPunchShape(pu)))
        for (const ended of [true, false, undefined]) {
          for (const ex of excusedSets) factsAgree(S.dayFacts(e, d, pu, p, ex, ended), O.hshiftDayFacts(e, d, pu, p, ex, ended))
          expect(normOut(S.computeOt(e, d, pu, p, ended))).toEqual(normOut(O.hshiftComputeOt(e, d, pu, p, ended)))
        }
      }
    })
  it('tally over a month of mixed days equals the original', () => {
    const p = POLS[7]
    const e = EMPS[0]
    const a: any = S.tallyNew(), b: any = O.hshiftTallyNew()
    expect(j(a)).toEqual(j(b))
    for (const d of DATES.slice(0, 9)) for (const pu of PUNCHES) {
      if (!factsAgree(S.dayFacts(e, d, pu, p, null, true), O.hshiftDayFacts(e, d, pu, p, null, true))) continue // the portal rules differ on this day: covered by the last describe
      S.tallyDay(a, S.dayFacts(e, d, pu, p, null, true), d, p)
      O.hshiftTallyDay(b, O.hshiftDayFacts(e, d, pu, p, null, true), d, p)
    }
    expect(j(a)).toEqual(j(b))
    expect(j(S.earlyMissingEq(a, p, '2026-12-31'))).toEqual(j(O.hshiftEarlyMissingEq(b, p, '2026-12-31')))
    expect(j(S.earlyMissingEq({ ...a, excusesUnread: true }, p, '2026-12-31'))).toEqual(j(O.hshiftEarlyMissingEq({ ...b, excusesUnread: true }, p, '2026-12-31')))
    expect(j(S.earlyMissingEq(null, p, '2026-12-31'))).toEqual(j(O.hshiftEarlyMissingEq(null, p, '2026-12-31')))
  })
  it('overtime summary + approvals equal the original', () => {
    const p = POLS[10]
    const e = EMPS[0]
    const aD: any = { otDays: [] }, bD: any = { otDays: [] }
    for (const d of ['2026-12-14', '2026-12-15', '2026-12-13', '2026-12-19'])
      for (const pu of PUNCHES) {
        S.otTallyDay(aD, S.computeOt(e, d, pu, p, true), d)
        O.hshiftOtTallyDay(bD, O.hshiftComputeOt(e, d, pu, p, true), d)
      }
    expect(j(aD)).toEqual(j(bD))
    const rows = [
      { _id: 'e1_2026-12-14', employeeId: 'e1', date: '2026-12-14', status: 'approved', approvedMinutes: 60, computedMinutes: 90, kind: 'weekday' },
      { _id: 'e1_2026-12-15', employeeId: 'e1', date: '2026-12-15', status: 'rejected', approvedMinutes: 0 },
      { _id: 'x', employeeId: 'e1', date: 'bad', status: 'approved' },
    ]
    expect(j(S.otApprovalMap(rows as any))).toEqual(j(O.hshiftOtApprovalMap(rows)))
    for (const ap of [null, S.otApprovalMap(rows as any)])
      for (const pol of [p, POLS[11], POLS[0]])
        for (const em of [EMPS[0], EMPS[1], EMPS[3], EMPS[4]])
          for (const opts of [{}, { unread: true }, { workingDays: 26 }])
            expect(j(S.otSummary(em, aD.otDays, ap as any, pol, opts))).toEqual(j(O.hshiftOtSummary(em, bD.otDays, ap === null ? null : O.hshiftOtApprovalMap(rows), pol, opts)))
    for (const m of [0, 1, 59, 60, 61, 125, -5, 'x', null, undefined, 1.5]) expect(S.otHM(m)).toBe(O.hshiftOtHM(m))
    expect(S.otApprovalId('e1', '2026-12-14')).toBe(O.hshiftOtApprovalId('e1', '2026-12-14'))
  })
  it('overtime approval build: same document, same refusals', () => {
    const e = EMPS[0]
    const prevs = [null, { status: 'approved', approvedMinutes: 45, computedMinutes: 60, kind: 'weekday', edits: [] }, { status: 'pending', edits: new Array(30).fill({}) }]
    for (const prev of prevs)
      for (const [kind, comp, st, app] of [['weekday', 90, 'approved', 60], ['weekday', 90, 'approved', 120], ['sunday', 30, 'rejected', 0], ['bogus', 30, 'approved', 30], ['weekday', 0, 'approved', 0], ['weekday', 45, 'maybe', 15], ['weekday', 45, 'approved', -5], ['holiday', 60, 'approved', 'x']] as any[])
        for (const by of ['afnan', 'mustafa', 'arfat'])
          for (const date of ['2026-12-14', 'bad'])
            expect(j(S.otApprovalBuild(e, date, kind, comp, st, app, by, by.toUpperCase(), 1000, prev as any))).toEqual(j(O.hshiftOtApprovalBuild(e, date, kind, comp, st, app, by, by.toUpperCase(), 1000, prev)))
    expect(j(S.otApprovalBuild(EMPS[3], '2026-12-14', 'weekday', 60, 'approved', 60, 'afnan', 'A', 1))).toEqual(j(O.hshiftOtApprovalBuild(EMPS[3], '2026-12-14', 'weekday', 60, 'approved', 60, 'afnan', 'A', 1)))
  })
})

describe('excuses', () => {
  it('build / map / lookup equal the original', () => {
    expect(j(S.EXCUSE_REASONS)).toEqual(j(O.HSHIFT_EXCUSE_REASONS))
    for (const kind of ['early', 'missingOut', 'bogus'])
      for (const reason of ['machine_fault', 'genuine_mistake', 'x'])
        for (const by of ['afnan', 'mustafa', 'arfat']) expect(j(S.excuseBuild(EMPS[0], '2026-12-14', kind, reason, by, 'N', 5))).toEqual(j(O.hshiftExcuseBuild(EMPS[0], '2026-12-14', kind, reason, by, 'N', 5)))
    expect(j(S.excuseBuild(EMPS[0], 'bad', 'early', 'machine_fault', 'afnan', 'N', 5))).toEqual(j(O.hshiftExcuseBuild(EMPS[0], 'bad', 'early', 'machine_fault', 'afnan', 'N', 5)))
    const rows = [{ _id: 'e1_2026-12-14_early', employeeId: 'e1', date: '2026-12-14', kind: 'early', reason: 'machine_fault' }, { employeeId: 'e1', date: '2026-12-14', kind: 'missingOut' }, null, { kind: 'early' }]
    const m = S.excuseMap(rows as any), om = O.hshiftExcuseMap(rows)
    expect(j(m)).toEqual(j(om))
    for (const [id, d] of [['e1', '2026-12-14'], ['e2', '2026-12-14'], ['e1', '2026-12-15']]) expect(j(S.excusedOf(m, id, d))).toEqual(j(O.hshiftExcusedOf(om, id, d)))
    expect(j(S.excusedOf(null, 'e1', '2026-12-14'))).toEqual(j(O.hshiftExcusedOf(null, 'e1', '2026-12-14')))
  })
})

describe('template validation equals the original', () => {
  const tpl = (o: Record<string, unknown> = {}) => ({ start: '08:00', end: '17:00', lunchMinutes: 60, graceLate: 30, graceEarly: 0, workDays: [1, 2, 3, 4, 5, 6], chai: { enabled: true, minutes: 15, count: 2 }, ...o })
  const inputs: unknown[] = [
    null, undefined, {}, 'x', [],
    { stitching: tpl() },
    { stitching: tpl({ start: '25:00' }) },
    { stitching: tpl({ end: '08:00' }) },
    { stitching: tpl({ lunchMinutes: -1 }) },
    { stitching: tpl({ lunchMinutes: 500 }) },
    { stitching: tpl({ graceLate: 999 }) },
    { stitching: tpl({ workDays: [] }) },
    { stitching: tpl({ workDays: [7, 8] }) },
    { stitching: tpl({ chai: { enabled: true, minutes: 0, count: 0 } }) },
    { stitching: tpl(), office: tpl({ start: '10:00', end: '19:00', workDays: [1, 2, 3, 4, 5] }), bogus: tpl() },
    { cutting: tpl({ start: '20:00', end: '04:00' }) },
  ]
  inputs.forEach((i, n) => it('input #' + n, () => expect(j(S.validateTemplates(i as any))).toEqual(j(O.hshiftValidateTemplates(i)))))
})

describe('corrections port equals hcorr*', () => {
  it('constants and permission', () => {
    expect([...C.USERS]).toEqual(OC.HCORR_USERS)
    expect([...C.TYPES]).toEqual(OC.HCORR_TYPES)
    expect(j(C.TYPE_LABELS)).toEqual(j(OC.HCORR_TYPE_LABELS))
    for (const u of ['afnan', 'ammar', 'mustafa', 'arfat', '', null, undefined]) expect(C.can(u)).toBe(OC.hcorrCan(u))
    expect(C.corrId('e1', '2026-12-14')).toBe(OC.hcorrId('e1', '2026-12-14'))
  })
  const R = 'The machine was down all morning today.'
  const inputs: any[] = [
    null, {}, { type: 'x' }, { type: 'add_punch', reason: R }, { type: 'add_punch', reason: 'short', ops: [{ action: 'add', time: '09:00', punchType: 'in' }] },
    { type: 'add_punch', reason: R, ops: [{ action: 'add', time: '09:00', punchType: 'in' }] },
    { type: 'add_punch', reason: R, ops: [{ action: 'add', time: '09:00', punchType: 'in' }, { action: 'add', time: '17:00', punchType: 'out' }, { action: 'add', time: '18:00', punchType: 'out' }] },
    { type: 'add_punch', reason: R, ops: [{ action: 'add', time: '9:00', punchType: 'in' }] },
    { type: 'fix_time', reason: R, ops: [{ action: 'replace', from: '09:41', time: '09:01', punchType: 'in' }] },
    { type: 'fix_time', reason: R, ops: [{ action: 'replace', from: '', time: '09:01', punchType: 'in' }] },
    { type: 'day_present', reason: R, ops: [] },
    { type: 'day_present', reason: R, ops: [{ action: 'add', time: '09:00', punchType: 'in' }, { action: 'add', time: '17:00', punchType: 'out' }] },
    { type: 'day_unpaid', reason: R, ops: [] },
    { type: 'day_unpaid', reason: R, ops: [{ action: 'add', time: '09:00', punchType: 'in' }] },
    { type: 'add_punch', reason: 'x'.repeat(301), ops: [{ action: 'add', time: '09:00', punchType: 'in' }] },
  ]
  it('validate', () => inputs.forEach((i) => expect(j(C.validate(i))).toEqual(j(OC.hcorrValidate(i)))))
  it('build / void / merge / applyDay / map / slip', () => {
    const e = { _id: 'e1', id: 'e1', name: 'Ali', k40UserId: '11' }
    const prevs = [null, { status: 'active', type: 'add_punch', ops: [], reason: R, edits: [], at: 1, by: 'afnan' }, { status: 'void', edits: [] }, { status: 'active', edits: new Array(25).fill({}) }]
    for (const i of inputs) for (const prev of prevs) for (const by of ['afnan', 'arfat']) for (const date of ['2026-12-14', 'bad', '2099-01-01'])
      expect(j(C.build(e, date, i, by, 'N', 1000, prev, { today: '2026-12-17' }))).toEqual(j(OC.hcorrBuild(e, date, i, by, 'N', 1000, prev, { today: '2026-12-17' })))
    for (const prev of prevs) for (const reason of [R, 'short', '']) for (const by of ['afnan', 'arfat'])
      expect(j(C.voidBuild(prev, reason, by, 'N', 5))).toEqual(j(OC.hcorrVoidBuild(prev, reason, by, 'N', 5)))
    const raw = { a: { time: '09:41', type: 'in', timestamp: '2026-12-14T09:41' }, b: { time: '17:02', type: 'out', timestamp: '2026-12-14T17:02' } }
    const corrs = inputs.filter((i) => i && i.type && i.reason === R).map((i) => {
      const b: any = OC.hcorrBuild(e, '2026-12-14', i, 'afnan', 'A', 1, null, {})
      return b && b.data ? { ...b.data, _id: b.id } : null
    }).filter(Boolean)
    for (const c of corrs as any[]) for (const punches of [raw, undefined, null, Object.values(raw)]) {
      expect(j(C.merge(e, '2026-12-14', punches as any, c))).toEqual(j(OC.hcorrMerge(e, '2026-12-14', punches, c)))
    }
    const rows = (corrs as any[]).map((c) => ({ ...c, employeeId: 'e1', date: '2026-12-14', status: 'active' }))
    for (const r of rows) {
      const cm = C.map([r]), om = OC.hcorrMap([r])
      expect(j(cm)).toEqual(j(om))
      for (const day of [{ '11': raw }, null, {}]) expect(j(C.applyDay(day as any, '2026-12-14', cm, [e]))).toEqual(j(OC.hcorrApplyDay(day, '2026-12-14', om, [e])))
    }
    const slips = [{ employeeId: 'e1', periodStart: '2026-12-01', periodEnd: '2026-12-31', status: 'paid' }, { employeeId: 'e1', periodStart: '2026-12-01', periodEnd: '2026-12-31', status: 'approved' }, { employeeId: 'e2', periodStart: '2026-12-01', periodEnd: '2026-12-31', status: 'paid' }, { employeeId: 'e1', from: '2026-11-01', to: '2026-11-30', status: 'paid' }]
    for (const s of [[], [slips[0]], [slips[1]], [slips[2]], slips]) {
      const a = C.slipState('e1', '2026-12-14', s), b = OC.hcorrSlipState('e1', '2026-12-14', s)
      expect(j(a)).toEqual(j(b))
      expect(C.slipText(a)).toBe(OC.hcorrSlipText(b))
    }
  })
})

// ---- Shift requests: an APPROVED request covering a day changes that person's shift for that day only (the highest priority step).
// Original (js/hrm-shifts.js hshiftRequestFor / hshiftResolve / hshiftLateCutoff / hshiftDayFacts / hshiftComputeOt) against the port, on every request edge.
describe('shift requests: pure parity of the per-day shift', () => {
  const rq = (id: string, employeeId: string, shift: string, fromDate: string, toDate: string, extra: Record<string, unknown> = {}) => ({ _id: id, employeeId, shift, fromDate, toDate, status: 'approved', createdAt: 10, decidedAt: 20, ...extra })
  const LISTS: Array<[string, unknown[]]> = [
    ['one request over some days', [rq('a', 'e1', 'office', '2026-12-14', '2026-12-16')]],
    ['first day and last day', [rq('a', 'e1', 'cutting', '2026-12-14', '2026-12-14'), rq('b', 'e2', 'stitching', '2026-12-31', '2026-12-31')]],
    ['overlap: the one decided last wins', [rq('a', 'e1', 'office', '2026-12-10', '2026-12-20', { decidedAt: 20 }), rq('b', 'e1', 'cutting', '2026-12-14', '2026-12-15', { decidedAt: 30 })]],
    ['overlap tie on decidedAt falls to createdAt, then to id', [rq('a', 'e1', 'office', '2026-12-10', '2026-12-20', { decidedAt: 20, createdAt: 5 }), rq('b', 'e1', 'cutting', '2026-12-10', '2026-12-20', { decidedAt: 20, createdAt: 6 }), rq('c', 'e1', 'fulfilment', '2026-12-10', '2026-12-20', { decidedAt: 20, createdAt: 6 })]],
    ['waiting, rejected and cancelled are ignored', [rq('a', 'e1', 'office', '2026-12-09', '2026-12-31', { status: 'waiting' }), rq('b', 'e1', 'office', '2026-12-09', '2026-12-31', { status: 'rejected' }), rq('c', 'e1', 'office', '2026-12-09', '2026-12-31', { status: 'cancelled' }), rq('d', 'e1', 'office', '2026-12-09', '2026-12-31', { status: 'APPROVED' })]],
    ['unknown shift key is ignored', [rq('a', 'e1', 'night', '2026-12-09', '2026-12-31'), rq('b', 'e1', '', '2026-12-09', '2026-12-31'), rq('c', 'e1', undefined as any, '2026-12-09', '2026-12-31'), rq('d', 'e1', 'Office', '2026-12-09', '2026-12-31')]],
    ['a Sunday and a holiday', [rq('a', 'e1', 'cutting', '2026-12-13', '2026-12-13'), rq('b', 'e2', 'stitching', '2026-12-24', '2026-12-25')]],
    ['mid-range exits: starts before, ends after', [rq('a', 'e1', 'office', '2026-11-20', '2026-12-10'), rq('b', 'e2', 'office', '2026-12-25', '2027-01-10')]],
    ['bad days, bad range, no person', [rq('a', 'e1', 'office', 'x', '2026-12-31'), rq('b', 'e1', 'office', '2026-12-20', '2026-12-10'), rq('c', '', 'office', '2026-12-09', '2026-12-31'), { status: 'approved', shift: 'office', fromDate: '2026-12-09', toDate: '2026-12-31' }, null, 'x', 7]],
    ['the empId field name is accepted', [{ _id: 'a', empId: 'e1', shift: 'office', fromDate: '2026-12-14', toDate: '2026-12-15', status: 'approved' }]],
    ['a person nobody has', [rq('a', 'zz', 'office', '2026-12-01', '2026-12-31')]],
    ['empty', []],
  ]
  const POL_ON = POLS.filter((p) => p && typeof p === 'object' && (p as any).shiftTemplatesActive === true)
  it('requestFor and requestIssues equal the original', () => {
    for (const [, l] of LISTS) {
      for (const id of ['e1', 'e2', 'zz', '', null, undefined, 1])
        for (const d of [...DATES, '2026-12-16', '2026-12-20', '2027-01-10'])
          expect(j(S.requestFor(l as any, id, d)), `${id} ${d}`).toEqual(j(O.hshiftRequestFor(l, id, d)))
      expect(j(S.requestIssues(l as any))).toEqual(j(O.hshiftRequestIssues(l)))
    }
    for (const bad of [null, undefined, 'x', {}, 7]) {
      expect(S.requestFor(bad as any, 'e1', '2026-12-14')).toBe(null)
      expect(O.hshiftRequestFor(bad, 'e1', '2026-12-14')).toBe(null)
      expect(j(S.requestIssues(bad as any))).toEqual(j(O.hshiftRequestIssues(bad)))
    }
  })
  it('the latest decided wins an overlap, and the loser is reported', () => {
    const l = LISTS[2][1] as any[]
    expect(S.requestFor(l, 'e1', '2026-12-14')!._id).toBe('b')
    expect(S.requestFor(l, 'e1', '2026-12-16')!._id).toBe('a')
    expect(S.requestIssues(l)).toEqual([{ id: 'a', employeeId: 'e1', kind: 'overlap', other: 'b' }])
    const t = LISTS[3][1] as any[]
    expect(S.requestFor(t, 'e1', '2026-12-12')!._id).toBe('c')
  })
  it('unknown shift key and bad ranges are ignored and flagged; the rest is untouched', () => {
    expect(S.requestFor(LISTS[5][1] as any, 'e1', '2026-12-14')).toBe(null)
    expect(S.requestIssues(LISTS[5][1] as any).map((i) => i.kind)).toEqual(['unknown_shift', 'unknown_shift', 'unknown_shift', 'unknown_shift'])
    expect(S.requestIssues(LISTS[8][1] as any).map((i) => i.kind)).toEqual(['bad_dates', 'bad_dates', 'bad_dates', 'bad_dates'])
  })
  it('resolve, late cutoff, day facts and overtime equal the original for every list, policy, person, date and punch set', () => {
    for (const [name, l] of LISTS)
      for (const p of POLS)
        for (const d of DATES)
          for (const e of EMPS.slice(0, 7)) {
            expect(normOut(S.resolveShift(e, d, p, l as any)), name).toEqual(normOut(O.hshiftResolve(e, d, p, l)))
            expect(S.lateCutoff(e, d, p, l as any), name).toBe(O.hshiftLateCutoff(e, d, p, l))
          }
    for (const [name, l] of LISTS)
      for (const p of POL_ON)
        for (const d of ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-24', '2026-12-25'])
          for (const e of EMPS.slice(0, 3)) for (const pu of PUNCHES.slice(0, 11)) {
            factsAgree(S.dayFacts(e, d, pu, p, null, true, l as any), O.hshiftDayFacts(e, d, pu, p, null, true, l))
            expect(normOut(S.computeOt(e, d, pu, p, true, l as any)), name).toEqual(normOut(O.hshiftComputeOt(e, d, pu, p, true, l)))
          }
  }, 60000)
  it('no requests (undefined, [] or null) is byte-identical to today, for every call', () => {
    for (const p of POLS) for (const d of DATES) for (const e of EMPS.slice(0, 7)) {
      for (const none of [undefined, [], null]) {
        expect(j(O.hshiftResolve(e, d, p, none as any))).toEqual(j(O.hshiftResolve(e, d, p)))
        expect(j(S.resolveShift(e, d, p, none as any))).toEqual(j(S.resolveShift(e, d, p)))
        expect(O.hshiftLateCutoff(e, d, p, none as any)).toBe(O.hshiftLateCutoff(e, d, p))
      }
      expect(Object.keys(O.hshiftResolve(e, d, p))).not.toContain('requestId')
    }
    for (const pu of PUNCHES) expect(j(O.hshiftDayFacts(EMPS[0], '2026-12-14', pu, POLS[7], null, true, []))).toEqual(j(O.hshiftDayFacts(EMPS[0], '2026-12-14', pu, POLS[7], null, true)))
  })
  it('what an approved request does: the new shift decides late, early leave and overtime on those days only', () => {
    const p = { shiftTemplatesActive: true, overtimeActive: true, overtimeFrom: '2026-12-01', shiftTemplates: { stitching: T('08:00', '17:00'), office: T('10:00', '19:00') } }
    const e = { ...(EMPS[0] as any), paygrade: 'P1' } // Stitching, 08:00 to 17:00, 30 minutes of grace
    const l = [rq('a', 'e1', 'office', '2026-12-15', '2026-12-15')]
    const pu = [P('09:20'), P('17:50', 'out')]
    for (const eng of [S as any, null]) {
      const resolve = eng ? (d: string, ls?: any) => eng.resolveShift(e, d, p, ls) : (d: string, ls?: any) => O.hshiftResolve(e, d, p, ls)
      const cutoff = eng ? (d: string, ls?: any) => eng.lateCutoff(e, d, p, ls) : (d: string, ls?: any) => O.hshiftLateCutoff(e, d, p, ls)
      const facts = eng ? (d: string, ls?: any) => eng.dayFacts(e, d, pu, p, null, true, ls) : (d: string, ls?: any) => O.hshiftDayFacts(e, d, pu, p, null, true, ls)
      expect(cutoff('2026-12-15')).toBe('08:30')
      expect(cutoff('2026-12-15', l)).toBe('10:30') // the office shift starts at 10:00
      expect(cutoff('2026-12-14', l)).toBe('08:30') // the day before: unchanged
      expect(cutoff('2026-12-16', l)).toBe('08:30') // the day after: unchanged
      expect(resolve('2026-12-15', l)).toMatchObject({ start: '10:00', end: '19:00', source: 'request', template: 'office', requestId: 'a' })
      expect(facts('2026-12-15').early).toBe(false)
      expect(facts('2026-12-15', l).early).toBe(true) // 5:50 pm is before the 7:00 pm end of the office shift
      expect(facts('2026-12-15', l).end).toBe('19:00')
    }
    expect(O.hshiftComputeOt(e, '2026-12-15', pu, p, true).minutes).toBeGreaterThan(0)
    expect(O.hshiftComputeOt(e, '2026-12-15', pu, p, true, l).minutes).toBe(0) // the shift now ends at 7:00 pm: no overtime
    expect(S.computeOt(e, '2026-12-15', pu, p, true, l as any).minutes).toBe(0)
  })
  it('a request applies only while templates are in force that day, and a holiday stays a holiday', () => {
    const l = [rq('a', 'e1', 'office', '2026-12-01', '2026-12-31')]
    const off = { shiftTemplatesActive: false }
    const from = { shiftTemplatesActive: true, shiftTemplatesFrom: '2026-12-10', holidays: [{ date: '2026-12-25', name: 'Quaid-e-Azam Day' }] }
    expect(O.hshiftResolve(EMPS[0], '2026-12-14', off, l).source).not.toBe('request')
    expect(O.hshiftResolve(EMPS[0], '2026-12-09', from, l).source).not.toBe('request')
    expect(O.hshiftResolve(EMPS[0], '2026-12-14', from, l).source).toBe('request')
    expect(O.hshiftResolve(EMPS[0], '2026-12-25', from, l)).toMatchObject({ source: 'request', isHoliday: true })
    expect(O.hshiftLateCutoff(EMPS[0], '2026-12-25', from, l)).toBe(null)
    expect(O.hshiftResolve(EMPS[0], '2026-12-13', from, l)).toMatchObject({ source: 'request', workDay: false }) // office does not work a Sunday
    expect(O.hshiftLateCutoff(EMPS[0], '2026-12-13', from, l)).toBe(null)
  })
  it('an approved request beats the person\u2019s own shift times', () => {
    const p = { shiftTemplatesActive: true }
    const own = EMPS[5] // Override: 07:00 to 15:00
    expect(O.hshiftResolve(own, '2026-12-14', p).start).toBe('07:00')
    expect(O.hshiftResolve(own, '2026-12-14', p, [rq('a', 'e6', 'cutting', '2026-12-14', '2026-12-14')])).toMatchObject({ source: 'request', template: 'cutting' })
  })
})

// ---- Custom shifts and department-wide requests (PR B). js/hrm-shifts.js must answer exactly like the portal port.
describe('custom and department shift requests: parity with js/hrm-shifts.js', () => {
  const base = { status: 'approved', createdAt: 10, decidedAt: 20, fromDate: '2026-12-14', toDate: '2026-12-16' }
  const cust = (id: string, employeeId: string, extra: Record<string, unknown> = {}) => ({ _id: id, employeeId, shift: 'custom', customStart: '08:00', customEnd: '16:00', customLunch: 45, ...base, ...extra })
  const dept = (id: string, department: string, extra: Record<string, unknown> = {}) => ({ _id: id, scope: 'department', employeeId: 'dept:' + department, department, shift: 'office', ...base, ...extra })
  // 2026-12-19 08:00 Karachi (UTC+5) = 2026-12-19 03:00 UTC
  const KHI = (day: string, hh: number) => Date.parse(day + 'T00:00:00Z') + (hh - 5) * 3600000
  const LISTS: Array<[string, unknown[]]> = [
    ['custom beats the template', [cust('a', 'e1')]],
    ['custom with 1 hour lunch, early start', [cust('a', 'e1', { customStart: '06:00', customEnd: '14:30', customLunch: 60 })]],
    ['custom with bad times, end before start, bad lunch', [cust('a', 'e1', { customStart: '25:00' }), cust('b', 'e1', { customEnd: '07:00' }), cust('c', 'e1', { customLunch: 241 }), cust('d', 'e1', { customLunch: '45' }), cust('e', 'e1', { customStart: undefined })]],
    ['department request with dates', [dept('a', 'Stitching')]],
    ['department matched like matchDept (case, spaces)', [dept('a', '  office  ', { fromDate: '2026-12-14', toDate: '2026-12-31' }), dept('b', 'CUTTING   DEPT', { shift: 'custom', customStart: '20:00', customEnd: '03:00', customLunch: 45 })]],
    ['department custom', [dept('a', 'Stitching', { shift: 'custom', customStart: '07:30', customEnd: '15:30', customLunch: 60 })]],
    ['standing department request, open-ended from the Karachi day decided', [dept('a', 'Stitching', { fromDate: '', toDate: '', decidedAt: KHI('2026-12-15', 9) })]],
    ['standing: decided just before and just after Karachi midnight', [dept('a', 'Stitching', { fromDate: '', toDate: '', decidedAt: Date.parse('2026-12-14T18:59:59Z') }), dept('b', 'Office', { fromDate: '', toDate: '', decidedAt: Date.parse('2026-12-14T19:00:00Z') })]],
    ['standing without decidedAt, or with a bad one', [dept('a', 'Stitching', { fromDate: '', toDate: '', decidedAt: undefined }), dept('b', 'Office', { fromDate: '', toDate: '', decidedAt: 0 }), dept('c', 'Cutting Dept', { fromDate: '', toDate: '', decidedAt: 'x' })]],
    ['department with only one date, or a bad one', [dept('a', 'Stitching', { fromDate: '2026-12-15', toDate: '' }), dept('b', 'Office', { fromDate: '', toDate: '2026-12-20' }), dept('c', 'Cutting Dept', { fromDate: 'x', toDate: '' }), dept('d', 'Stitching', { fromDate: '2026-12-20', toDate: '2026-12-10' })]],
    ['department with no name', [dept('a', ''), dept('b', '   ')]],
    ['standing person request, open-ended from the Karachi day decided', [cust('a', 'e1', { fromDate: '', toDate: '', decidedAt: KHI('2026-12-15', 9) })]],
    ['standing person: just before and just after Karachi midnight', [cust('a', 'e1', { fromDate: '', toDate: '', decidedAt: Date.parse('2026-12-14T18:59:59Z') }), cust('b', 'e2', { fromDate: '', toDate: '', decidedAt: Date.parse('2026-12-14T19:00:00Z') })]],
    ['standing person without decidedAt, or with a bad one, or with one date only', [cust('a', 'e1', { fromDate: '', toDate: '', decidedAt: undefined }), cust('b', 'e2', { fromDate: '', toDate: '', decidedAt: 0 }), cust('c', 'e3', { fromDate: '', toDate: '', decidedAt: 'x' }), cust('d', 'e1', { fromDate: '2026-12-15', toDate: '' }), cust('e', 'e2', { fromDate: '', toDate: '2026-12-20', decidedAt: 5 })]],
    ['two standing person requests: the later decision wins; a dated one and a standing one overlap', [cust('a', 'e1', { fromDate: '', toDate: '', decidedAt: KHI('2026-12-14', 9) }), rqT('b', 'e1', 'office', KHI('2026-12-16', 9)), cust('c', 'e1', { fromDate: '', toDate: '', decidedAt: KHI('2026-12-20', 9) }), cust('d', 'e2', { fromDate: '', toDate: '', decidedAt: KHI('2026-12-14', 9) }), dept('e', 'Stitching', { fromDate: '', toDate: '', decidedAt: KHI('2026-12-17', 9) })]],
    ['person and department overlap: the person wins (scope first, then latest decided inside a scope)', [cust('a', 'e1', { decidedAt: 40 }), dept('b', 'Stitching', { decidedAt: 30 }), dept('c', 'Stitching', { fromDate: '', toDate: '', decidedAt: KHI('2026-12-14', 9), createdAt: 50 })]],
    ['a later department request does NOT beat an earlier person request (the person wins)', [rqT('a', 'e1', 'cutting', 10), dept('b', 'Stitching', { decidedAt: 99 })]],
    ['two department requests of one department overlap', [dept('a', 'Office', { decidedAt: 20 }), dept('b', 'Office', { fromDate: '2026-12-15', toDate: '2026-12-15', decidedAt: 25, shift: 'custom', customStart: '10:00', customEnd: '18:00', customLunch: 60 })]],
    ['person older than department, person newer than department (two people)', [cust('a', 'e1', { decidedAt: 10 }), dept('b', 'Stitching', { decidedAt: 50 }), cust('c', 'e2', { decidedAt: 90 }), dept('d', 'Stitching', { decidedAt: 50, customStart: '07:00' })]],
    ['two persons for one person and two departments for one department', [cust('a', 'e1', { decidedAt: 10 }), cust('b', 'e1', { decidedAt: 30, customStart: '09:00' }), dept('c', 'Office', { decidedAt: 20 }), dept('d', 'Office', { decidedAt: 25, customStart: '07:00' })]],
    ['not approved department and custom requests', [dept('a', 'Stitching', { status: 'waiting' }), cust('b', 'e1', { status: 'rejected' }), dept('c', 'Office', { status: 'cancelled' })]],
    ['scope written wrongly is a person request', [{ ...cust('a', 'e1'), scope: 'Department' }, { ...cust('b', 'e2'), scope: 'person' }, { ...cust('c', 'e3'), scope: 7 }]],
    ['a department request never matches a person id', [dept('a', 'Stitching', { employeeId: 'e2' })]],
  ]
  function rqT(id: string, employeeId: string, shift: string, decidedAt: number) {
    return { _id: id, employeeId, shift, ...base, decidedAt }
  }
  // a seeded generator: the same table every run
  function rng(seed: number) {
    return () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296
      return seed / 4294967296
    }
  }
  function randomList(r: () => number): unknown[] {
    const pick = <T,>(a: T[]): T => a[Math.floor(r() * a.length)]
    const days = ['2026-12-09', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-19', '2026-12-24', '2026-12-25', '2026-12-31', 'x', '']
    const times = ['06:00', '07:30', '08:00', '09:30', '14:00', '16:00', '19:00', '23:00', '03:00', '25:00', '']
    const out: unknown[] = []
    const n = 1 + Math.floor(r() * 6)
    for (let i = 0; i < n; i++) {
      const isDept = r() < 0.5
      const shift = pick(['custom', 'custom', 'office', 'stitching', 'cutting', 'night', ''])
      const o: Record<string, unknown> = {
        _id: 'r' + i,
        shift,
        status: r() < 0.9 ? 'approved' : pick(['waiting', 'rejected']),
        createdAt: Math.floor(r() * 5) * 10,
        decidedAt: r() < 0.9 ? KHI(pick(['2026-12-10', '2026-12-14', '2026-12-15', '2026-12-20']), Math.floor(r() * 24)) : pick([0, undefined, 'x']),
        fromDate: pick(days),
        toDate: pick(days),
      }
      if (shift === 'custom') Object.assign(o, { customStart: pick(times), customEnd: pick(times), customLunch: pick([45, 60, 0, 240, 241, '45', undefined]) })
      if (isDept) {
        const d = pick(['Stitching', ' stitching ', 'Office', 'Cutting Dept', 'Quality Check', 'Nowhere', ''])
        Object.assign(o, { scope: 'department', department: d, employeeId: 'dept:' + d })
        if (r() < 0.5) Object.assign(o, { fromDate: '', toDate: '' })
      } else {
        Object.assign(o, { employeeId: pick(['e1', 'e2', 'e3', 'e6', 'zz', '']) })
        if (r() < 0.2) o.scope = 'person'
      }
      out.push(o)
    }
    return out
  }
  const DAYS = [...DATES, '2026-12-16', '2026-12-20', '2027-01-10', '9999-12-31']
  const POL_ON = POLS.filter((p) => p && typeof p === 'object' && (p as any).shiftTemplatesActive === true)
  const check = (name: string, l: unknown[]) => {
    for (const id of ['e1', 'e2', 'e3', 'zz', '', null, undefined])
      for (const dep of ['Stitching', ' office ', 'Cutting Dept', 'Nowhere', '', null, undefined, 7])
        for (const d of DAYS) expect(j(S.requestFor(l as any, id, d, dep)), `${name} ${id} ${dep} ${d}`).toEqual(j(O.hshiftRequestFor(l, id, d, dep)))
    expect(j(S.requestIssues(l as any)), name).toEqual(j(O.hshiftRequestIssues(l)))
    for (const r of l) for (const [a, b] of [['2026-12-01', '2026-12-31'], ['2026-12-14', '2026-12-14'], ['2026-12-17', '2026-12-18'], ['2027-01-01', '2027-01-31']]) expect(S.requestTouches(r as any, a, b), name).toBe(O.hshiftRequestTouches(r, a, b))
  }
  it('requestFor, requestIssues and the reader filter equal the original on the written cases', () => {
    for (const [name, l] of LISTS) check(name, l)
  })
  it('OWNER RULE 20 Dec: the person\'s own request beats the department\'s whatever the decision order; inside one scope the later decision wins (both engines)', () => {
    const one = (l: any[], emp: string) => [S.requestFor(l as any, emp, '2026-12-15', 'Stitching')?._id ?? null, O.hshiftRequestFor(l, emp, '2026-12-15', 'Stitching')?._id ?? null]
    const dOld = dept('d', 'Stitching', { decidedAt: 10 }), dNew = dept('d', 'Stitching', { decidedAt: 90 })
    const pOld = cust('p', 'e1', { decidedAt: 10 }), pNew = cust('p', 'e1', { decidedAt: 90 })
    // person older than department, person newer than department: the person wins either way, in either list order
    for (const l of [[pOld, dNew], [dNew, pOld], [pNew, dOld], [dOld, pNew]]) expect(one(l, 'e1')).toEqual(['p', 'p'])
    // another person of the department only gets the department's request
    expect(one([pOld, dNew], 'e2')).toEqual(['d', 'd'])
    // two persons for one person: the later decision; two departments: the later decision (list order does not matter)
    const p1 = cust('p1', 'e1', { decidedAt: 10 }), p2 = cust('p2', 'e1', { decidedAt: 30 }), d1 = dept('d1', 'Stitching', { decidedAt: 20 }), d2 = dept('d2', 'Stitching', { decidedAt: 25 })
    for (const l of [[p1, p2], [p2, p1]]) expect(one(l, 'e1')).toEqual(['p2', 'p2'])
    for (const l of [[d1, d2], [d2, d1]]) expect(one(l, 'e1')).toEqual(['d2', 'd2'])
    // a person request that does not cover the day does not hide the department one
    expect(one([cust('q', 'e1', { decidedAt: 99, fromDate: '2026-12-30', toDate: '2026-12-30' }), d1], 'e1')).toEqual(['d1', 'd1'])
  })
  it('requestFor, requestIssues and the reader filter equal the original on 300 random lists', () => {
    const r = rng(20261219)
    for (let i = 0; i < 300; i++) check('random ' + i, randomList(r))
  }, 120000)
  it('resolve, late cutoff, day facts, overtime and paid minutes equal the original', () => {
    for (const [name, l] of LISTS)
      for (const p of POLS)
        for (const d of DATES)
          for (const e of EMPS.slice(0, 7)) {
            expect(normOut(S.resolveShift(e, d, p, l as any)), name).toEqual(normOut(O.hshiftResolve(e, d, p, l)))
            expect(S.lateCutoff(e, d, p, l as any), name).toBe(O.hshiftLateCutoff(e, d, p, l))
          }
    for (const [name, l] of LISTS)
      for (const p of POL_ON)
        for (const d of ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-25'])
          for (const e of EMPS.slice(0, 3)) for (const pu of PUNCHES.slice(0, 11)) {
            factsAgree(S.dayFacts(e, d, pu, p, null, true, l as any), O.hshiftDayFacts(e, d, pu, p, null, true, l))
            expect(normOut(S.computeOt(e, d, pu, p, true, l as any)), name).toEqual(normOut(O.hshiftComputeOt(e, d, pu, p, true, l)))
          }
  }, 120000)
  it('resolve and overtime equal the original on random lists', () => {
    const r = rng(777)
    for (let i = 0; i < 60; i++) {
      const l = randomList(r)
      for (const p of POL_ON)
        for (const d of ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-25', '2026-12-31'])
          for (const e of EMPS.slice(0, 7)) {
            expect(normOut(S.resolveShift(e, d, p, l as any)), 'random ' + i).toEqual(normOut(O.hshiftResolve(e, d, p, l)))
            for (const pu of PUNCHES.slice(0, 4)) expect(normOut(S.computeOt(e, d, pu, p, true, l as any)), 'random ' + i).toEqual(normOut(O.hshiftComputeOt(e, d, pu, p, true, l)))
          }
    }
  }, 120000)
  it('what they do: custom times win, a department request reaches everyone in it, no end means open-ended, the latest decided wins', () => {
    const p = { shiftTemplatesActive: true, overtimeActive: true, overtimeFrom: '2026-12-01', shiftTemplates: { stitching: T('08:00', '17:00'), office: T('10:00', '19:00') } }
    const stitcher = EMPS[0] as any
    const l = [dept('d', 'Stitching', { shift: 'custom', customStart: '07:00', customEnd: '15:00', customLunch: 45, fromDate: '', toDate: '', decidedAt: KHI('2026-12-15', 9) })]
    for (const eng of [{ resolve: (e: any, d: string, ls: any) => S.resolveShift(e, d, p, ls) }, { resolve: (e: any, d: string, ls: any) => O.hshiftResolve(e, d, p, ls) }]) {
      expect(eng.resolve(stitcher, '2026-12-14', l)).toMatchObject({ source: 'department', start: '08:00' }) // before it was decided
      expect(eng.resolve(stitcher, '2026-12-15', l)).toMatchObject({ source: 'request', start: '07:00', end: '15:00', template: null, lunchMinutes: 45, requestId: 'd' })
      expect(eng.resolve(stitcher, '2027-06-01', l)).toMatchObject({ source: 'request', start: '07:00' }) // no end
      expect(j(eng.resolve(EMPS[1], '2026-12-15', l))).toEqual(j(eng.resolve(EMPS[1], '2026-12-15', undefined))) // another department: untouched
      const own = [...l, cust('p', 'e1', { decidedAt: KHI('2026-12-16', 9), fromDate: '2026-12-16', toDate: '2026-12-16' })]
      expect(eng.resolve(stitcher, '2026-12-16', own)).toMatchObject({ start: '08:00', end: '16:00', lunchMinutes: 45, requestId: 'p' }) // decided later
      expect(eng.resolve(stitcher, '2026-12-17', own)).toMatchObject({ start: '07:00', requestId: 'd' })
    }
    // paid minutes use the request's own lunch: 07:00 to 15:00 minus 45 = 435
    const sh = O.hshiftResolve(stitcher, '2026-12-15', p, l)
    expect(O.hshiftPaidMinutes(sh, O.hshiftPolicy(p))).toBe(435)
    expect(S.paidMinutes(S.resolveShift(stitcher, '2026-12-15', p, l as any), S.shiftPolicy(p))).toBe(435)
  })
  it('a standing person request: custom times win from the Karachi day decided, no end, only for that person, equal in both engines', () => {
    const p = { shiftTemplatesActive: true, overtimeActive: true, overtimeFrom: '2026-12-01', shiftTemplates: { stitching: T('08:00', '17:00'), office: T('10:00', '19:00') } }
    const e1 = EMPS[0] as any
    const l = [cust('s', 'e1', { customStart: '07:00', customEnd: '15:00', customLunch: 45, fromDate: '', toDate: '', decidedAt: KHI('2026-12-15', 9) })]
    for (const eng of [{ resolve: (e: any, d: string, ls: any) => S.resolveShift(e, d, p, ls) }, { resolve: (e: any, d: string, ls: any) => O.hshiftResolve(e, d, p, ls) }]) {
      expect(eng.resolve(e1, '2026-12-14', l).source).not.toBe('request')
      expect(eng.resolve(e1, '2026-12-15', l)).toMatchObject({ source: 'request', start: '07:00', end: '15:00', lunchMinutes: 45, requestId: 's' })
      expect(eng.resolve(e1, '2030-06-01', l)).toMatchObject({ source: 'request', start: '07:00' })
      expect(eng.resolve({ ...e1, shiftStart: '11:00', shiftEnd: '19:00' }, '2026-12-16', l)).toMatchObject({ source: 'request', start: '07:00' }) // beats the person's own times
      expect(j(eng.resolve(EMPS[1], '2026-12-16', l))).toEqual(j(eng.resolve(EMPS[1], '2026-12-16', undefined)))
      const later = [...l, cust('t', 'e1', { customStart: '09:00', customEnd: '17:00', customLunch: 60, fromDate: '', toDate: '', decidedAt: KHI('2026-12-18', 9) })]
      expect(eng.resolve(e1, '2026-12-17', later)).toMatchObject({ start: '07:00', requestId: 's' })
      expect(eng.resolve(e1, '2026-12-18', later)).toMatchObject({ start: '09:00', requestId: 't' }) // the later standing request replaces it
    }
  })
  it('requests without dates are not dropped by the reader filter, and everything legacy is untouched', () => {
    const standing = dept('d', 'Stitching', { fromDate: '', toDate: '', decidedAt: KHI('2026-12-15', 9) })
    expect(O.hshiftRequestTouches(standing, '2026-12-01', '2026-12-31')).toBe(true)
    expect(O.hshiftRequestTouches(standing, '2026-11-01', '2026-12-14')).toBe(false) // before it was decided
    expect(O.hshiftRequestTouches(standing, '2027-03-01', '2027-03-31')).toBe(true)
    expect(O.hshiftRequestTouches({ _id: 'x', employeeId: 'e1', shift: 'office', status: 'approved', fromDate: '2026-12-14', toDate: '2026-12-16' }, '2026-12-16', '2026-12-20')).toBe(true)
    expect(O.hshiftRequestTouches({ _id: 'x', employeeId: 'e1', shift: 'office', status: 'approved', fromDate: '2026-12-14', toDate: '2026-12-16' }, '2026-12-17', '2026-12-20')).toBe(false)
    // a person request with no dates and no decision time has no days; once decided it is standing, like a department one
    expect(O.hshiftRequestTouches({ _id: 'x', employeeId: 'e1', shift: 'office', status: 'approved', fromDate: '', toDate: '' }, '2026-12-01', '2026-12-31')).toBe(false)
    const sp = { _id: 'x', employeeId: 'e1', shift: 'office', status: 'approved', fromDate: '', toDate: '', decidedAt: KHI('2026-12-15', 9) }
    expect(O.hshiftRequestTouches(sp, '2026-12-01', '2026-12-31')).toBe(true)
    expect(O.hshiftRequestTouches(sp, '2026-11-01', '2026-12-14')).toBe(false)
    expect(O.hshiftRequestTouches(sp, '2027-03-01', '2027-03-31')).toBe(true)
    for (const x of [sp, { ...sp, fromDate: '2026-12-15' }, { ...sp, toDate: '2026-12-20' }, { ...sp, decidedAt: 0 }]) for (const [a2, b2] of [['2026-11-01', '2026-12-14'], ['2026-12-15', '2026-12-15'], ['2027-03-01', '2027-03-31']]) expect(S.requestTouches(x as any, a2, b2)).toBe(O.hshiftRequestTouches(x, a2, b2))
  })
})

describe('department default shifts (settings/hrm_departments): parity with js/hrm-shifts.js', () => {
  const DOCS: Array<[string, unknown]> = [
    ['legacy names only', { names: ['Stitching', 'Cutting', 'Brand Team'], updatedBy: 'afnan' }],
    ['template defaults', { names: ['Stitching', 'Quality Check'], shifts: { Stitching: 'office', 'Quality Check': 'cutting', 'Brand Team': 'fulfilment' } }],
    ['custom default', { names: ['Brand Team'], shifts: { 'Brand Team': 'custom', Stitching: 'custom' }, custom: { 'Brand Team': { start: '11:00', end: '19:00', lunchMinutes: 45 }, Stitching: { start: '06:00', end: '14:00', lunchMinutes: 30 } } }],
    ['case and spacing', { names: [], shifts: { '  BRAND   team ': 'custom', STITCHING: 'store_room', OFFICE: 'cleaning' }, custom: { '  BRAND   team ': { start: '12:00', end: '20:00', lunchMinutes: 0 } } }],
    ['broken entries dropped', { names: [], shifts: { 'Brand Team': 'custom', Stitching: 'bogus', Office: 7, '': 'office', Cutting: 'custom' }, custom: { 'Brand Team': { start: '25:00', end: '19:00', lunchMinutes: 45 }, Cutting: { start: '08:00', end: '16:00', lunchMinutes: 241 } } }],
    ['shifts is an array', { shifts: ['office'], custom: 'x' }],
    ['not an object', 'junk'],
    ['null', null],
    ['empty', {}],
  ]
  const DEPT_EMPS: Record<string, unknown>[] = [
    { _id: 'e1', name: 'Stitcher', department: 'Stitching', k40UserId: '11', paygrade: 'L2', basicSalary: 30000 },
    { _id: 'e2', name: 'Brand', department: 'brand team', k40UserId: '12', paygrade: 'P2', basicSalary: 50000 },
    { _id: 'e3', name: 'Brand caps', department: '  BRAND  TEAM ', k40UserId: '13', paygrade: 'P3', basicSalary: 60000 },
    { _id: 'e4', name: 'QC', department: 'Quality Check', k40UserId: '14', paygrade: 'P1', basicSalary: 40000 },
    { _id: 'e5', name: 'Own times', department: 'Brand Team', shiftStart: '07:00', shiftEnd: '15:00', k40UserId: '15' },
    { _id: 'e6', name: 'Nobody', department: '', k40UserId: '16' },
    { _id: 'e7', name: 'Cutting', department: 'Cutting', k40UserId: '17' },
    { _id: 'e8', name: 'Elsewhere', department: 'Elsewhere', k40UserId: '18' },
  ]
  const base = { shiftTemplatesActive: true, overtimeActive: true, overtimeFrom: '2026-12-01', shiftTemplates: { stitching: T('08:00', '17:00'), office: T('10:00', '19:00', { workDays: [1, 2, 3, 4, 5] }) } }
  const pols = (doc: unknown): unknown[] => [{ ...base, deptShifts: doc }, { ...base, shiftTemplatesFrom: '2026-12-10', deptShifts: doc }, { shiftTemplatesActive: false, deptShifts: doc }, { deptShifts: doc }]
  const KHI = (day: string, hh: number) => Date.parse(day + 'T00:00:00Z') + (hh - 5) * 3600000
  const D2 = ['2026-12-09', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-19', '2026-12-25']

  it('the policy carries the same deptShifts on both sides', () => {
    for (const [name, doc] of DOCS) for (const p of pols(doc)) { const { earlyLeaveMaxMinutes, ...rest } = S.shiftPolicy(p); expect(normOut(rest), name).toEqual(normOut(O.hshiftPolicy(p))) }
  })
  it('matchDept: a stored shift wins, then the built-in table', () => {
    for (const [name, doc] of DOCS)
      for (const t of ['Stitching', ' stitching ', 'Brand Team', 'BRAND TEAM', 'brand  team', 'Quality Check', 'Cutting', 'Cutting Dept', 'Office', 'Nowhere', '', null, undefined, 4])
        expect(j(S.matchDept(t, S.shiftPolicy({ deptShifts: doc }))), name + ' ' + String(t)).toEqual(j(O.hshiftMatchDept(t, O.hshiftPolicy({ deptShifts: doc }))))
  })
  it('resolve, late cutoff, day facts, overtime, paid minutes and unassigned equal the original', () => {
    for (const [name, doc] of DOCS)
      for (const p of pols(doc)) {
        for (const d of D2)
          for (const e of DEPT_EMPS) {
            expect(normOut(S.resolveShift(e, d, p)), name).toEqual(normOut(O.hshiftResolve(e, d, p)))
            expect(S.lateCutoff(e, d, p), name).toBe(O.hshiftLateCutoff(e, d, p))
            for (const pu of PUNCHES.slice(0, 6)) {
              factsAgree(S.dayFacts(e, d, pu, p, null, true), O.hshiftDayFacts(e, d, pu, p, null, true))
              expect(normOut(S.computeOt(e, d, pu, p, true)), name).toEqual(normOut(O.hshiftComputeOt(e, d, pu, p, true)))
            }
          }
        expect(normOut(S.unassigned(DEPT_EMPS as any, S.shiftPolicy(p)))).toEqual(normOut(O.hshiftUnassigned(DEPT_EMPS, p)))
      }
  }, 120000)
  it('with a request the request still wins; without dates nothing else changes', () => {
    const p = { ...base, deptShifts: DOCS[2][1] }
    const l = [{ _id: 'r1', employeeId: 'e2', shift: 'cutting', status: 'approved', fromDate: '2026-12-15', toDate: '2026-12-15', decidedAt: KHI('2026-12-14', 9) }]
    for (const d of D2) for (const e of DEPT_EMPS) expect(normOut(S.resolveShift(e, d, p, l as any))).toEqual(normOut(O.hshiftResolve(e, d, p, l)))
    expect(O.hshiftResolve(DEPT_EMPS[1], '2026-12-15', p, l)).toMatchObject({ source: 'request', template: 'cutting' })
  })
  it('what a stored default does', () => {
    const tpl = O.hshiftResolve(DEPT_EMPS[0], '2026-12-15', { ...base, deptShifts: DOCS[1][1] })
    expect(tpl).toMatchObject({ source: 'department', start: '10:00', end: '19:00', template: 'office' })
    const cus = O.hshiftResolve(DEPT_EMPS[2], '2026-12-15', { ...base, deptShifts: DOCS[2][1] })
    expect(cus).toMatchObject({ source: 'department', start: '11:00', end: '19:00', template: null, lunchMinutes: 45, graceLate: 30, graceEarly: 0, workDay: true })
    expect(O.hshiftResolve(DEPT_EMPS[2], '2026-12-13', { ...base, deptShifts: DOCS[2][1] }).workDay).toBe(false) // Sunday off
    expect(O.hshiftPaidMinutes(cus, O.hshiftPolicy(base))).toBe(435) // 11:00 to 19:00 minus 45
    // the person's own times still beat the department's, and their lunch is not the department's
    expect(O.hshiftResolve(DEPT_EMPS[4], '2026-12-15', { ...base, deptShifts: DOCS[2][1] })).toMatchObject({ source: 'employee', start: '07:00', end: '15:00' })
    expect(O.hshiftResolve(DEPT_EMPS[4], '2026-12-15', { ...base, deptShifts: DOCS[2][1] }).lunchMinutes).toBeUndefined()
  })
  it('legacy docs and templates-off days are byte-identical to no doc at all', () => {
    for (const p0 of [base, { shiftTemplatesActive: false }, {}])
      for (const d of D2) for (const e of DEPT_EMPS) {
        const none = j(O.hshiftResolve(e, d, p0))
        expect(j(O.hshiftResolve(e, d, { ...p0, deptShifts: DOCS[0][1] }))).toEqual(none)
        expect(j(O.hshiftResolve(e, d, { ...p0, deptShifts: 'junk' }))).toEqual(none)
      }
    for (const e of DEPT_EMPS) for (const d of D2) expect(j(O.hshiftResolve(e, d, { shiftTemplatesActive: false, deptShifts: DOCS[2][1] }))).toEqual(j(O.hshiftResolve(e, d, { shiftTemplatesActive: false })))
  })
  it('the page-level doc (hshiftSetDeptDoc) is read when the policy carries none, and never throws', () => {
    const p = { ...base }
    const want = (e: any, d: string) => j(S.resolveShift(e, d, { ...p, deptShifts: DOCS[2][1] }))
    try {
      O.hshiftSetDeptDoc(DOCS[2][1])
      for (const e of DEPT_EMPS) for (const d of D2) expect(j(O.hshiftResolve(e, d, p))).toEqual(want(e, d))
      // a policy that carries its own doc wins over the page-level one
      expect(j(O.hshiftResolve(DEPT_EMPS[1], '2026-12-15', { ...p, deptShifts: DOCS[0][1] }))).toEqual(j(S.resolveShift(DEPT_EMPS[1], '2026-12-15', p)))
      for (const bad of ['junk', null, undefined, 5, [], { shifts: 'x' }]) expect(() => O.hshiftSetDeptDoc(bad)).not.toThrow()
      O.hshiftSetDeptDoc('junk')
      for (const e of DEPT_EMPS) expect(j(O.hshiftResolve(e, '2026-12-15', p))).toEqual(j(S.resolveShift(e, '2026-12-15', p)))
    } finally {
      O.hshiftSetDeptDoc(null)
    }
  })
})

// Portal-only rules (the main app has none of these, so there is no original to compare with): the exit rule, the early-leave cap, the deduction start.
describe('exit rule, early-leave cap and deduction start (portal rules)', () => {
  const E = { _id: 'x1', name: 'Nine to five', shiftStart: '09:00', shiftEnd: '17:00', k40UserId: '99' }
  const POL = { shiftTemplatesActive: true, earlyLeaveDeductFrom: '2026-12-01' }
  const D = '2026-12-14' // a Monday
  const f = (pu: unknown[], pol: unknown = POL, ex: any = null) => S.dayFacts(E, D, pu, pol, ex, true)
  it('a single punch is a missing punch-out', () => {
    const r = f([P('09:00')])
    expect(r).toMatchObject({ judged: true, missingOut: true, early: false, hasOut: false })
  })
  it('untyped punches before the midpoint (Mustafa case, 9:00 and 11:08) are a missing punch-out, not an early leave', () => {
    const r = f([P('09:00'), P('11:08')])
    expect(r).toMatchObject({ missingOut: true, early: false, earlyMinutes: 0, needsReview: false, hasOut: false })
  })
  it('untyped punches with the last at the midpoint (13:00) count as the exit: early leave, 240 min raw, capped to 120, needs review', () => {
    const r = f([P('09:00'), P('13:00')])
    expect(r).toMatchObject({ missingOut: false, early: true, earlyMinutes: 120, needsReview: true, last: '13:00', hasOut: true })
  })
  it('one minute before the midpoint is still not an exit', () => {
    expect(f([P('09:00'), P('12:59')])).toMatchObject({ missingOut: true, early: false })
  })
  it('untyped punches under the 30 minute stay are a missing punch-out whatever the time', () => {
    expect(f([P('15:00'), P('15:20')])).toMatchObject({ missingOut: true, early: false })
  })
  it('untyped punches ending after the shift end are a normal day', () => {
    expect(f([P('09:00'), P('17:05')])).toMatchObject({ missingOut: false, early: false, earlyMinutes: 0, needsReview: false })
  })
  it('a real early leave: 9:05 in, typed out 14:00 is 180 minutes, over the 120 cap: capped and flagged', () => {
    expect(f([P('09:05'), P('14:00', 'out')])).toMatchObject({ early: true, earlyMinutes: 120, needsReview: true })
  })
  it('a typed out inside the cap is counted in full and not flagged (16:00 is 60 minutes)', () => {
    expect(f([P('09:05'), P('16:00', 'out')])).toMatchObject({ early: true, earlyMinutes: 60, needsReview: false, last: '16:00' })
  })
  it('exactly at the cap is not flagged', () => {
    expect(f([P('09:05'), P('15:00', 'out')])).toMatchObject({ earlyMinutes: 120, needsReview: false })
  })
  it('a typed out is the exit even before the midpoint, and a later untyped lunch punch does not matter if the out is last', () => {
    expect(f([P('09:00'), P('11:30', 'out')])).toMatchObject({ early: true, earlyMinutes: 120, needsReview: true })
  })
  it('a typed out followed by a later in means no final exit: missing punch-out', () => {
    const r = f([P('09:00'), P('12:00', 'out'), P('13:00', 'in')])
    expect(r).toMatchObject({ missingOut: true, early: false, hasOut: false })
  })
  it('the LAST typed out is the exit when there are several', () => {
    expect(f([P('09:00'), P('12:00', 'out'), P('13:00', 'in'), P('17:10', 'out')])).toMatchObject({ missingOut: false, early: false, last: '17:10' })
  })
  it('the cap comes from earlyLeaveMaxMinutes (30 to 600); a bad value falls back to 120 and is listed as invalid', () => {
    const pu = [P('09:05'), P('14:00', 'out')]
    expect(f(pu, { ...POL, earlyLeaveMaxMinutes: 300 })).toMatchObject({ earlyMinutes: 180, needsReview: false })
    expect(f(pu, { ...POL, earlyLeaveMaxMinutes: 30 })).toMatchObject({ earlyMinutes: 30, needsReview: true })
    expect(S.shiftPolicy({}).earlyLeaveMaxMinutes).toBe(120)
    for (const bad of [29, 601, 'x', 90.5, true]) {
      const sp = S.shiftPolicy({ earlyLeaveMaxMinutes: bad })
      expect(sp.earlyLeaveMaxMinutes).toBe(120)
      expect(sp.invalid).toContain('earlyLeaveMaxMinutes')
    }
    expect(S.shiftPolicy({ earlyLeaveMaxMinutes: '' }).invalid).not.toContain('earlyLeaveMaxMinutes')
  })
  it('excused days are not counted: an excused early leave is not early and not flagged, an excused missing punch-out is not missing', () => {
    expect(f([P('09:05'), P('14:00', 'out')], POL, { early: true })).toMatchObject({ early: false, earlyExcused: true, needsReview: false, earlyMinutes: 120 })
    expect(f([P('09:00')], POL, { missingOut: true })).toMatchObject({ missingOut: false, missingOutExcused: true })
    const t = S.tallyNew()
    S.tallyDay(t, f([P('09:05'), P('14:00', 'out')], POL, { early: true }), D, POL)
    S.tallyDay(t, f([P('09:00')], POL, { missingOut: true }), D, POL)
    expect(t).toMatchObject({ early: 0, missingOut: 0, earlyExcused: 1, missingOutExcused: 1, earlyDed: 0, missingOutDed: 0 })
  })
  it('a capped day is still ONE early leave in the tally, with the capped minutes', () => {
    const t = S.tallyNew()
    S.tallyDay(t, f([P('09:05'), P('11:00', 'out')]), D, POL)
    expect(t.early).toBe(1)
    expect(t.earlyDays).toEqual([{ d: D, m: 120, last: '11:00', ex: false }])
  })
  it('deductions only count when earlyLeaveDeductFrom is set and the day is on or after it; blank = report only, never a hardcoded date', () => {
    const fx = (pol: unknown, d = D) => {
      const t = S.tallyNew()
      S.tallyDay(t, S.dayFacts(E, d, [P('09:05'), P('14:00', 'out')], pol, null, true), d, pol)
      S.tallyDay(t, S.dayFacts(E, d, [P('09:00')], pol, null, true), d, pol)
      return t
    }
    expect(fx({ shiftTemplatesActive: true })).toMatchObject({ early: 1, missingOut: 1, earlyDed: 0, missingOutDed: 0 }) // report only
    expect(fx({ shiftTemplatesActive: true, earlyLeaveDeductFrom: '2026-12-15' })).toMatchObject({ early: 1, missingOut: 1, earlyDed: 0, missingOutDed: 0 })
    expect(fx({ shiftTemplatesActive: true, earlyLeaveDeductFrom: '2026-12-14' })).toMatchObject({ earlyDed: 1, missingOutDed: 1 })
    expect(fx({ shiftTemplatesActive: true, earlyLeaveDeductFrom: '2027-01-05' })).toMatchObject({ earlyDed: 0, missingOutDed: 0 })
    expect(S.deductsOn({ shiftTemplatesActive: true, earlyLeaveDeductFrom: '2027-01-05' }, '2027-01-05')).toBe(true)
  })
})
