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
      // the portal adds ONE key the main app does not have: deptShifts (the Departments page's stored shifts), empty when the input has none
      // and earlyLeaveMaxMinutes (the early-leave cap, 120 unless the policy sets it); the main app has no cap
      const { deptShifts, earlyLeaveMaxMinutes, ...rest } = S.shiftPolicy(p)
      expect(deptShifts).toEqual({})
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
    const pu = [P('09:20'), P('17:40', 'out')]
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
      expect(facts('2026-12-15', l).early).toBe(true) // 5:40 pm is before the 7:00 pm end of the office shift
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
