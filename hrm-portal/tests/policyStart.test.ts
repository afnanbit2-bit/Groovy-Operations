import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'
import { isActiveEmployee, activeEmployees } from '@/logic/active'
import { countsOn, policyStarts, countingFrom } from '@/logic/policyStart'
import { pcoreAttendanceWindow } from '@/logic/payrollCore'
import * as S from '@/logic/shifts'
import * as L from '@/logic/leave'
import * as A from '@/logic/attendance'

// The ORIGINALS: js/hrm-shifts.js, js/hrm-leave.js and js/payroll-core.js, run from the main app's own files.
const root = resolve(__dirname, '../..')
const read = (f: string) => readFileSync(resolve(root, f), 'utf8')
function load(src: string, extra = ''): Record<string, any> {
  const module = { exports: {} as Record<string, any> }
  const ctx: Record<string, any> = { module, console, Date, Math, JSON, Object, Array, String, Number, isNaN, parseInt, parseFloat, RegExp, Set, Map }
  runInNewContext(src + extra, ctx)
  return Object.assign({}, ctx, module.exports)
}
const OS = load(read('js/hrm-shifts.js'))
const OL = load(read('js/hrm-leave.js'))
// payroll-core.js calls _payDayNum from js/hrm.js at call time: take the original function text from hrm.js itself.
const hrm = read('js/hrm.js')
const dayNumSrc = hrm.slice(hrm.indexOf('function _payDayNum'), hrm.indexOf('\n}\n', hrm.indexOf('function _payDayNum')) + 3)
const OP = load(`const _PAY_DAY_RE=/^\\d{4}-\\d{2}-\\d{2}$/;\n${dayNumSrc}\n${read('js/payroll-core.js')}`, '\nthis.pcorePolicy=pcorePolicy;')

const POLS: unknown[] = [
  null, undefined, {}, [], 'x',
  { attendanceCountsFrom: '2026-12-18' },
  { attendanceCountsFrom: '' }, { attendanceCountsFrom: '2026-02-30' }, { attendanceCountsFrom: 5 },
  { attendanceCountsFrom: '2026-12-18', shiftTemplatesActive: true, shiftTemplatesFrom: '2026-12-18', earlyLeaveDeductFrom: '2026-12-18', overtimeActive: true, overtimeFrom: '2026-12-18', leaveActive: true, leaveFrom: '2026-12-18' },
  { attendanceCountsFrom: '2026-12-18', shiftTemplatesActive: true },
  { attendanceCountsFrom: '2026-12-18', shiftTemplatesActive: true, shiftTemplatesFrom: '2026-12-20', earlyLeaveDeductFrom: '2026-12-22', overtimeActive: true, overtimeFrom: '2026-12-21', leaveActive: true, leaveFrom: '2026-12-19' },
  { attendanceCountsFrom: '2026-12-18', shiftTemplatesActive: false, shiftTemplatesFrom: '2026-12-01', overtimeActive: true, overtimeFrom: '2026-12-01', leaveActive: false, leaveFrom: '2026-12-01' },
  { attendanceCountsFrom: '2026-12-18', shiftTemplatesActive: true, earlyLeaveDeductFrom: '', overtimeActive: true, overtimeFrom: '', leaveActive: true },
]
const DAYS = ['2026-12-01', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-31', 'bad', '']

describe('isActiveEmployee: one rule, the main app\'s (status is not inactive)', () => {
  const table: Array<[unknown, boolean]> = [
    [{ status: 'active' }, true], [{ status: '' }, true], [{}, true], [{ status: undefined }, true], [{ status: null }, true],
    [{ status: 'inactive' }, false], [{ status: 'Inactive' }, false], [{ status: ' inactive ' }, false],
    [{ status: 'active', active: false }, false], [{ active: true }, true], [{ status: 'on leave' }, true],
    [null, false], [undefined, false], ['x', false],
  ]
  for (const [e, want] of table) it(JSON.stringify(e) + ' -> ' + want, () => expect(isActiveEmployee(e)).toBe(want))
  it('equals the original filter (e.status!==\'inactive\' of js/hrm.js) on every stored shape', () => {
    for (const s of ['active', 'inactive', '', undefined, null, 'archived', 'on leave']) {
      const e = { status: s }
      expect(isActiveEmployee(e)).toBe(e.status !== 'inactive')
    }
  })
  it('596 records with 557 archived duplicates count 39', () => {
    const recs = Array.from({ length: 596 }, (_, i) => ({ _id: 'e' + i, status: i < 39 ? 'active' : 'inactive', deactivatedReason: i < 39 ? undefined : 'duplicate cleanup' }))
    expect(activeEmployees(recs)).toHaveLength(39)
    expect(activeEmployees(null)).toEqual([])
  })
})

describe('policy start dates: the helper agrees with the originals', () => {
  it('attendanceCountsFrom is cleaned exactly like payroll-core pcorePolicy', () => {
    for (const p of POLS) {
      expect(policyStarts(p).attendanceCountsFrom).toBe(OP.pcorePolicy(p).attendanceCountsFrom)
      expect(countingFrom(p)).toBe(OP.pcorePolicy(p).attendanceCountsFrom)
    }
  })
  it('templates, overtime and leave follow hshiftActiveOn, hshiftOtActiveOn and hleaveActiveOn on every date', () => {
    for (const p of POLS) {
      const op = OS.hshiftPolicy(p)
      const olp = OL.hleavePolicy(p)
      for (const d of DAYS) {
        expect(countsOn(p, d, 'overtime')).toBe(!!OS.hshiftOtActiveOn(op, d))
        expect(countsOn(p, d, 'leave')).toBe(!!OL.hleaveActiveOn(olp, d))
      }
    }
  })
  it('early leaves and missing punch-outs need templates in force (hshiftActiveOn), the policy start and earlyLeaveDeductFrom when set', () => {
    for (const p of POLS) {
      const op = OS.hshiftPolicy(p)
      const from = OP.pcorePolicy(p).attendanceCountsFrom
      for (const d of DAYS) {
        const want = !!from && /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= from && !!OS.hshiftActiveOn(op, d) && (!op.earlyLeaveDeductFrom || d >= op.earlyLeaveDeductFrom)
        expect(countsOn(p, d, 'early')).toBe(want)
      }
    }
  })
  it('a day is attendance-counted exactly when pcoreAttendanceWindow counts it (payroll agrees with every screen)', () => {
    for (const p of POLS) {
      for (const d of DAYS.filter((x) => /^\d{4}/.test(x))) {
        const w = pcoreAttendanceWindow({ periodStart: d, periodEnd: d }, '2099-01-01', p)
        expect(countsOn(p, d, 'attendance')).toBe(w.treatment === 'counted')
      }
    }
  })
})

describe('before, on and after the start (live values 2026-12-18)', () => {
  const POL = { attendanceCountsFrom: '2026-12-18', shiftTemplatesActive: true, shiftTemplatesFrom: '2026-12-18', earlyLeaveDeductFrom: '2026-12-18', overtimeActive: true, overtimeFrom: '2026-12-18', leaveActive: true, leaveFrom: '2026-12-18' }
  for (const kind of ['attendance', 'late', 'early', 'overtime', 'leave'] as const) {
    it(kind + ': not before, yes on and after', () => {
      expect(countsOn(POL, '2026-12-17', kind)).toBe(false)
      expect(countsOn(POL, '2026-12-18', kind)).toBe(true)
      expect(countsOn(POL, '2026-12-19', kind)).toBe(true)
    })
  }
  it('a blank attendanceCountsFrom counts nothing (the engine: never), and a blank templates date counts from the start', () => {
    for (const kind of ['attendance', 'late', 'early'] as const) expect(countsOn({ shiftTemplatesActive: true }, '2026-12-18', kind)).toBe(false)
    expect(countsOn({ attendanceCountsFrom: '2026-01-01', shiftTemplatesActive: true }, '2026-01-02', 'early')).toBe(true)
    expect(countsOn({ attendanceCountsFrom: '2026-01-01' }, '2026-01-02', 'early')).toBe(false) // templates off: early leaves are not judged
    expect(countsOn({ attendanceCountsFrom: '2026-01-01', overtimeActive: true, shiftTemplatesActive: true }, '2026-01-02', 'overtime')).toBe(false) // blank overtimeFrom = never
  })
})

describe('computeRange and dailyRows count only from the start', () => {
  const emp = { _id: 'e1', name: 'A', department: 'Stitching', paygrade: 'L1', k40UserId: '1', status: 'active', basicSalary: 30000 }
  const punch = (d: string, t: string) => ({ '1': { p0: { time: t, type: 'in', timestamp: d + 'T' + t + ':00', userId: '1' } } })
  const data: any = { '2026-12-16': punch('2026-12-16', '11:30'), '2026-12-17': null, '2026-12-18': punch('2026-12-18', '11:30'), '2026-12-19': null }
  const POL = { attendanceCountsFrom: '2026-12-18', defaultShiftStart: '09:00', defaultShiftEnd: '17:00', lateGraceMinutes: 30, lateCountBeforeAbsent: 3 }
  const run = (policies: unknown, startDay = '2026-12-16') => A.computeRange({ employees: [emp] as any, policies, data, failed: [], startDay, endDay: '2026-12-19', today: '2026-12-20' })
  it('days before the start are not late, not absent and not present', () => {
    const r = run(POL)
    expect(r.days).toEqual(['2026-12-18', '2026-12-19'])
    expect(r.byEmp.e1.late).toBe(1) // 18 Dec only; the late 16 Dec punch is not counted
    expect(r.byEmp.e1.present).toBe(1)
    expect(r.byEmp.e1.absent).toBe(1) // 19 Dec only; 17 Dec is not an absence
  })
  it('a range wholly before the start counts nothing; a blank start counts nothing; an early start is the old behaviour', () => {
    const before = A.computeRange({ employees: [emp] as any, policies: POL, data, failed: [], startDay: '2026-12-01', endDay: '2026-12-17', today: '2026-12-20' })
    expect(before.days).toEqual([])
    expect(before.byEmp.e1).toMatchObject({ late: 0, present: 0, absent: 0 })
    expect(run({ ...POL, attendanceCountsFrom: '' }).days).toEqual([])
    const all = run({ ...POL, attendanceCountsFrom: '2026-01-01' })
    expect(all.byEmp.e1).toMatchObject({ late: 2, present: 2, absent: 2 })
  })
  it('the daily view: a punch before the start is IN (never LATE), no punch is "untracked" (never absent); on the start it is judged', () => {
    const d = (date: string) => A.dailyRows({ employees: [emp] as any, policies: POL, date, day: data[date], today: '2026-12-20' })[0]
    expect(d('2026-12-16').status).toBe('in')
    expect(d('2026-12-17').status).toBe('untracked')
    expect(d('2026-12-18').status).toBe('late')
    expect(d('2026-12-19').status).toBe('absent')
    expect(A.dailyTotals([d('2026-12-17')])).toMatchObject({ absent: 0, late: 0, in: 0 })
  })
  it('archived people never appear in the daily rows', () => {
    const rows = A.dailyRows({ employees: [emp, { ...emp, _id: 'e2', k40UserId: '2', status: 'inactive' }] as any, policies: POL, date: '2026-12-18', day: data['2026-12-18'], today: '2026-12-20' })
    expect(rows.map((r) => r.e._id)).toEqual(['e1'])
  })
  it('S.isDay is the one day check', () => { expect(S.isDay('2026-12-18')).toBe(true); expect(L.isDay('2026-13-01')).toBe(false) })
})
