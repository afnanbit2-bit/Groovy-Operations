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
      expect(normOut(S.shiftPolicy(p))).toEqual(normOut(O.hshiftPolicy(p)))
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
          for (const ex of excusedSets) expect(normOut(S.dayFacts(e, d, pu, p, ex, ended))).toEqual(normOut(O.hshiftDayFacts(e, d, pu, p, ex, ended)))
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
