// The worker's Attendance and HR: a day HR excused is not counted, a day HR corrected is judged on the corrected punches, and the screen says so in plain words.
// Parity: every number is compared with the staff engine (computeRange / dailyRows) given the SAME excuses and corrections. Privacy: the worker's reads are pinned to their own id.
import { describe, it, expect, afterEach } from 'vitest'
import { pinMidMonthDay } from './pinDay'
import { workerMonth, EXCUSED_NOTE, CORRECTED_NOTE, type WorkerInput } from '@/logic/workerAttendance'
import * as A from '@/logic/attendance'
import * as C from '@/logic/corrections'
import * as S from '@/logic/shifts'
import type { DayData } from '@/data/attendanceSource'
import { devFixtureAdapter } from '@/data/devFixtures'
import { __setAttendanceSourceForTest } from '@/data/provider'
import { devAttendanceSource } from '@/data/devAttendance'
import { boot, flushPromises } from './helpers'

pinMidMonthDay()

const TODAY = '2026-12-22'
const POL = { shiftTemplatesActive: true, shiftTemplatesFrom: '2026-12-01', attendanceCountsFrom: '2026-12-01', defaultShiftStart: '09:00', defaultShiftEnd: '18:00', lateGraceMinutes: 30, lateCountBeforeAbsent: 3, earlyLeaveCountBeforeAbsent: 3, missingOutCountBeforeAbsent: 3, earlyLeaveDeductFrom: '2026-12-01', holidays: [] }
const ME = { _id: 'EMP-1', name: 'Sara', k40UserId: '17', department: '', joinDate: '2020-01-01', status: 'active' }
const P = (date: string, t: string, type = 'in') => ({ date, time: t, type, timestamp: date + ' ' + t + ':00' })
const day = (date: string, a: string, b?: string) => [P(date, a), ...(b ? [P(date, b, 'out')] : [])]
const punches = {
  '2026-12-21': day('2026-12-21', '09:02', '18:04'),
  '2026-12-19': day('2026-12-19', '09:44', '18:03'), // late by 14
  '2026-12-17': day('2026-12-17', '09:03'), // In, no Out
  '2026-12-15': day('2026-12-15', '09:00', '17:10'), // left 50 early
  '2026-12-14': day('2026-12-14', '09:01'), // In, no Out
}
const exc = (empId: string, date: string, kind: 'early' | 'missingOut') => ({ employeeId: empId, employeeName: 'x', date, kind, reason: 'machine_fault', by: 'mustafa', byName: 'Mustafa', at: 1 })
const corr = (empId: string, date: string, type: string, ops: unknown[], extra: Record<string, unknown> = {}) => ({ employeeId: empId, employeeName: 'x', date, type, ops, dayStatus: C.DAY_STATUS_OF[type as C.CorrType], reason: 'The machine was down.', status: 'active', by: 'mustafa', byName: 'Mustafa', at: 1, edits: [], ...extra })
const input = (extra: Partial<WorkerInput> = {}): WorkerInput => ({ me: ME, policy: POL, punches, today: TODAY, ...extra })
const row = (m: ReturnType<typeof workerMonth>, d: string) => m.days.find((x) => x.date === d)!
const n = (m: ReturnType<typeof workerMonth>, k: string) => m.counters.find((c) => c.key === k)!.n

describe('an excused day', () => {
  const excuses = S.excuseMap([exc('EMP-1', '2026-12-17', 'missingOut'), exc('EMP-1', '2026-12-15', 'early')])
  const before = workerMonth(input())
  const after = workerMonth(input({ excuses }))
  it('is not counted: the No punch-out and Early leave counters drop by the excused days, Late is untouched', () => {
    expect([n(before, 'noOut'), n(before, 'early'), n(before, 'late')]).toEqual([2, 1, 1])
    expect([n(after, 'noOut'), n(after, 'early'), n(after, 'late')]).toEqual([1, 0, 1])
  })
  it('says HR excused it in plain words, muted, with no red or amber bar and no cost line', () => {
    expect(row(after, '2026-12-17')).toMatchObject({ kind: 'excused', bar: '', problem: false, cost: '', line: 'In 9:03 am, Out --', tags: [{ text: EXCUSED_NOTE, tone: 'muted' }] })
    expect(row(after, '2026-12-15')).toMatchObject({ kind: 'excused', bar: '', problem: false, tags: [{ text: EXCUSED_NOTE, tone: 'muted' }] })
    expect(row(before, '2026-12-17').bar).toBe('red')
  })
  it('leaves the banner to the days still missing a punch-out', () => {
    expect(after.missingOutDays).toEqual(['2026-12-14'])
    const all = workerMonth(input({ excuses: S.excuseMap([exc('EMP-1', '2026-12-17', 'missingOut'), exc('EMP-1', '2026-12-14', 'missingOut')]) }))
    expect(all.missingOutDays).toEqual([])
    expect(all.banner).toBe('')
  })
  it('an excuse of another person (or another kind, or a day with nothing to excuse) changes nothing for this worker', () => {
    const other = S.excuseMap([exc('EMP-2', '2026-12-17', 'missingOut'), exc('EMP-1', '2026-12-17', 'early'), exc('EMP-1', '2026-12-21', 'early')])
    const m = workerMonth(input({ excuses: other }))
    expect(m.counters.map((c) => c.n)).toEqual(before.counters.map((c) => c.n))
    expect(row(m, '2026-12-17').bar).toBe('red')
    expect(row(m, '2026-12-21').tags).toEqual([])
  })
  it('a late day that is also excused for the missing punch-out stays late and counted', () => {
    const m = workerMonth(input({ punches: { ...punches, '2026-12-19': day('2026-12-19', '09:44') }, excuses: S.excuseMap([exc('EMP-1', '2026-12-19', 'missingOut')]) }))
    expect(row(m, '2026-12-19')).toMatchObject({ bar: 'amber', problem: true })
    expect(row(m, '2026-12-19').tags.map((t) => t.text)).toEqual(['Late by 14 min', EXCUSED_NOTE])
    expect(n(m, 'late')).toBe(1)
  })
})

describe('a day HR corrected', () => {
  const addOut = corr('EMP-1', '2026-12-17', 'add_punch', [{ action: 'add', from: '', time: '18:00', punchType: 'out' }])
  const wholeDay = corr('EMP-1', '2026-12-16', 'add_punch', [{ action: 'add', from: '', time: '09:00', punchType: 'in' }, { action: 'add', from: '', time: '18:00', punchType: 'out' }])
  const fixTime = corr('EMP-1', '2026-12-19', 'fix_time', [{ action: 'replace', from: '09:44', time: '09:20', punchType: 'in' }])
  const unpaid = corr('EMP-1', '2026-12-18', 'day_unpaid', [])
  const corrMap = C.map([addOut, wholeDay, fixTime, unpaid])
  const m = workerMonth(input({ corrMap }))
  it('is judged on the corrected punches: no more No punch-out, no more Late, the missing day is filled in', () => {
    expect(row(m, '2026-12-17')).toMatchObject({ kind: 'normal', bar: '', line: '9:03 am to 6:00 pm', tags: [{ text: CORRECTED_NOTE, tone: 'muted' }] })
    expect(row(m, '2026-12-16')).toMatchObject({ kind: 'normal', bar: '', line: '9:00 am to 6:00 pm', tags: [{ text: CORRECTED_NOTE, tone: 'muted' }] })
    expect(row(m, '2026-12-19')).toMatchObject({ kind: 'normal', bar: '' })
    expect(n(m, 'late')).toBe(0)
    expect(n(m, 'noOut')).toBe(1) // only the 14th is still missing
    expect(m.missingOutDays).toEqual(['2026-12-14'])
  })
  it('an unpaid day set by HR is muted, not a red No punch', () => {
    expect(row(m, '2026-12-18')).toMatchObject({ bar: '', problem: false, line: 'Marked unpaid by HR', tags: [{ text: CORRECTED_NOTE, tone: 'muted' }] })
  })
  it('a voided correction, or one of another person, changes nothing', () => {
    const v = workerMonth(input({ corrMap: C.map([corr('EMP-1', '2026-12-17', 'add_punch', addOut.ops, { status: 'void' }), corr('EMP-2', '2026-12-14', 'add_punch', addOut.ops)]) }))
    expect(row(v, '2026-12-17').bar).toBe('red')
    expect(row(v, '2026-12-14').bar).toBe('red')
    expect(v.counters.map((c) => c.n)).toEqual(workerMonth(input()).counters.map((c) => c.n))
  })
})

describe('parity with the staff functions', () => {
  it('the counters, and every day, equal computeRange / dailyRows for the same punches, excuses and corrections', () => {
    const excuses = S.excuseMap([exc('EMP-1', '2026-12-17', 'missingOut'), exc('EMP-1', '2026-12-15', 'early')])
    const corrMap = C.map([corr('EMP-1', '2026-12-14', 'add_punch', [{ action: 'add', from: '', time: '18:00', punchType: 'out' }]), corr('EMP-1', '2026-12-19', 'fix_time', [{ action: 'replace', from: '09:44', time: '09:20', punchType: 'in' }])])
    const m = workerMonth(input({ excuses, corrMap }))
    const data: Record<string, DayData | null> = {}
    const dates = A.rangeDays('2026-12-01', TODAY, TODAY)
    for (const d of dates) data[d] = punches[d as keyof typeof punches] ? { '17': Object.fromEntries((punches[d as keyof typeof punches] as unknown[]).map((p, i) => ['p' + i, p])) } as unknown as DayData : null
    const t = A.computeRange({ employees: [ME], policies: POL, data, corrMap, excuses, startDay: '2026-12-01', endDay: TODAY, today: TODAY }).byEmp['EMP-1']
    expect([n(m, 'late'), n(m, 'early'), n(m, 'noOut')]).toEqual([t.late, t.earlyDed, t.missingOutDed])
    for (const d of dates) {
      const r = A.dailyRows({ employees: [ME], policies: POL, date: d, day: data[d], corrMap, excuses, today: TODAY })[0]
      const w = row(m, d)
      expect(w.kind === 'noout', d).toBe(!!r.noOut && d < TODAY)
      expect(w.tags.some((x) => x.text === EXCUSED_NOTE), d).toBe(!!(r.facts?.missingOutExcused || r.facts?.earlyExcused))
      expect(w.tags.some((x) => x.text === CORRECTED_NOTE), d).toBe(r.corrected && r.status !== 'present')
    }
  })
})

describe('the screen reads only the worker\'s own excuses and corrections', () => {
  afterEach(() => {
    history.replaceState({}, '', '/')
    __setAttendanceSourceForTest(null)
  })
  async function settle() {
    for (let i = 0; i < 8; i++) await flushPromises()
    await new Promise((r) => setTimeout(r, 40))
  }
  const q = (s: string) => document.querySelector<HTMLElement>(s)
  const open = async (deny = false) => {
    history.replaceState({}, '', '/?devatt=hr')
    __setAttendanceSourceForTest(devAttendanceSource())
    const f = devFixtureAdapter({ floor: true })
    if (deny) {
      f.denyRead.add('attendance_excuses')
      f.denyRead.add('attendance_corrections')
    }
    await boot({ role: 'worker', path: '/attendance', adapter: f })
    await settle()
    return f
  }
  it('every read of the two collections is pinned to the worker\'s own id, and another person\'s excuse never shows', async () => {
    const f = await open()
    const reads = f.calls.filter((c) => c.op === 'query' && (c.collection === 'attendance_excuses' || c.collection === 'attendance_corrections'))
    expect(reads.length).toBe(2)
    for (const r of reads) expect(r.where).toContainEqual({ field: 'employeeId', op: '==', value: 'EMP-0042' })
    expect(f.calls.filter((c) => c.op === 'get' && (c.collection === 'attendance_excuses' || c.collection === 'attendance_corrections'))).toEqual([])
    const text = document.body.textContent || ''
    expect(text).not.toContain('Rafiq')
    expect(text).not.toContain('Nadia')
  })
  it('shows the plain-words note on the excused and the corrected days', async () => {
    await open()
    expect(document.querySelectorAll('[data-testid="own-days"] .wa-tag.muted').length).toBeGreaterThan(0)
    expect(document.body.textContent).toContain(EXCUSED_NOTE)
    expect(document.body.textContent).toContain(CORRECTED_NOTE)
    expect(document.querySelectorAll('[data-kind="excused"]').length).toBeGreaterThan(0)
  })
  it('unreadable (rules not published yet): the screen behaves as before, with no note and no error', async () => {
    await open(true)
    expect(q('[data-testid="own-days"]')).toBeTruthy()
    expect(q('[data-testid="wa-strip"]')).toBeTruthy()
    expect(document.body.textContent).not.toContain(EXCUSED_NOTE)
    expect(document.body.textContent).not.toContain(CORRECTED_NOTE)
    expect(document.querySelectorAll('[data-kind="excused"]').length).toBe(0)
    expect(q('[role="alert"].red')).toBeNull()
  })
})
