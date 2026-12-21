// Reports: ranges, filters, aggregation from the attendance tallies, stats and deltas, CSV, and the SVG chart builders.
import { describe, it, expect } from 'vitest'
import * as R from '@/logic/reports'
import * as A from '@/logic/attendance'
import { toCsv, csvCell, csvFileName } from '@/logic/csv'
import * as CH from '@/logic/charts'

const TODAY = '2026-12-17' // a Thursday
const POL = {
  attendanceCountsFrom: '2026-11-01',
  shiftTemplatesActive: true, shiftTemplatesFrom: '2026-11-01', lateCountBeforeAbsent: 3, earlyLeaveCountBeforeAbsent: 3, missingOutCountBeforeAbsent: 3, earlyLeaveDeductFrom: '2026-11-01',
  defaultShiftStart: '09:00', defaultShiftEnd: '17:00', lateGraceMinutes: 30, overtimeActive: true, overtimeFrom: '2026-11-01', otMinGrade: 'P4', workingDaysPerMonth: 26,
  leaveActive: true, leaveFrom: '2026-01-01', holidays: [],
}
const emp = (id: string, name: string, dept: string, grade: string, k40: string, over: Record<string, unknown> = {}) => ({ _id: id, name, department: dept, paygrade: grade, k40UserId: k40, status: 'active', joinDate: '2024-02-01', basicSalary: 40000, shiftStart: '09:00', shiftEnd: '17:00', ...over })
const EMPS = [
  emp('E1', 'Ayesha Khan', 'Stitching', 'P1', '1'),
  emp('E2', 'Bilal Shah', 'Stitching', 'P2', '2'),
  emp('E3', 'Chand Ali', 'Cutting', 'P4', '3', { basicSalary: 90000 }),
  emp('E4', 'Dua Noor', 'Cutting', 'P1', '4', { status: 'inactive' }),
  emp('E5', 'Eman Raza', 'Office', 'P3', '', { basicSalary: 70000 }), // no device id: not tracked
]
const p = (time: string, type: string, date: string) => ({ time, type, date, timestamp: date + 'T' + time + ':00', synced: true })
const put = (data: Record<string, any>, date: string, k: string, ...pn: Array<[string, string]>) => {
  const m: Record<string, any> = {}
  pn.forEach((x, i) => (m['-' + i] = p(x[0], x[1], date)))
  ;(data[date] = data[date] || {})[k] = m
}
function env(): R.Env {
  const data: Record<string, any> = {}
  // 1-3 Dec Tue-Thu... build December 2026: Sundays are 6, 13. 
  const days: string[] = []
  for (let d = 1; d <= 17; d++) days.push('2026-12-' + String(d).padStart(2, '0'))
  for (const d of days) {
    if (new Date(d + 'T00:00:00Z').getUTCDay() === 0) continue
    put(data, d, '1', ['09:00', 'in'], ['17:00', 'out'])
    if (d !== '2026-12-10') put(data, d, '2', d === '2026-12-02' ? ['09:50', 'in'] : ['09:00', 'in'], ['17:00', 'out'])
    put(data, d, '3', ['09:00', 'in'], d === '2026-12-03' ? ['19:00', 'out'] : ['17:00', 'out']) // E3 is P4: no overtime (grade)
  }
  put(data, '2026-12-04', '1', ['09:00', 'in'], ['18:30', 'out']) // E1 (P1) works 90 minutes past the end: overtime
  const people = R.peopleOf(EMPS as any)
  const input = { employees: EMPS as any, policies: POL, data, today: TODAY, leave: { E2: { '2026-12-10': { id: 'L1', type: 'casual', paid: true, half: false } } } }
  return { people, policies: POL, input, approvals: {}, approvalsUnread: false, today: TODAY }
}
const F = (o: Partial<R.Filters> = {}): R.Filters => ({ ...R.DEFAULT_FILTERS, ...o })
const rangeOf = (key: R.RangeKey) => R.rangeFor(key, TODAY)
const rows = (id: string, o: Partial<R.Filters> = {}, key: R.RangeKey = 'this') => R.rowsFor(R.findReport(id)!, env(), rangeOf(key).cur, F(o))

describe('ranges', () => {
  it('this month runs to today and compares with the same days last month', () => {
    const r = rangeOf('this')
    expect(r.cur).toEqual({ start: '2026-12-01', end: '2026-12-17' })
    expect(r.prev).toEqual({ start: '2026-11-01', end: '2026-11-17' })
    expect(r.vs).toBe('vs 1 Nov to 17 Nov 2026')
  })
  it('last month is whole, and the month before it is the comparison', () => {
    const r = rangeOf('last')
    expect(r.cur).toEqual({ start: '2026-11-01', end: '2026-11-30' })
    expect(r.prev).toEqual({ start: '2026-10-01', end: '2026-10-31' })
  })
  it('last 3 months are the three whole months before this one, with no comparison', () => {
    const r = rangeOf('last3')
    expect(r.cur).toEqual({ start: '2026-09-01', end: '2026-11-30' })
    expect(r.prev).toBeNull()
    expect(r.sub).toContain('no earlier period')
  })
  it('today, yesterday and last 7 days are day windows compared with the same-length window just before', () => {
    expect(rangeOf('today')).toMatchObject({ cur: { start: '2026-12-17', end: '2026-12-17' }, prev: { start: '2026-12-16', end: '2026-12-16' }, text: '17 Dec 2026', vs: 'vs 16 Dec 2026' })
    expect(rangeOf('yesterday')).toMatchObject({ cur: { start: '2026-12-16', end: '2026-12-16' }, prev: { start: '2026-12-15', end: '2026-12-15' } })
    const w = rangeOf('days7')
    expect(w.cur).toEqual({ start: '2026-12-11', end: '2026-12-17' })
    expect(w.prev).toEqual({ start: '2026-12-04', end: '2026-12-10' })
    expect(w.vs).toBe('vs 4 Dec to 10 Dec 2026')
  })
  it('day windows cross month and year boundaries (Karachi day passed in as today)', () => {
    expect(R.rangeFor('yesterday', '2027-01-01').cur).toEqual({ start: '2026-12-31', end: '2026-12-31' })
    expect(R.rangeFor('days7', '2027-01-03')).toMatchObject({ cur: { start: '2026-12-28', end: '2027-01-03' }, prev: { start: '2026-12-21', end: '2026-12-27' } })
    expect(R.monthsOf(R.rangeFor('days7', '2027-01-03').cur)).toEqual(['2026-12', '2027-01'])
  })
  it('the range toggle lists six options, day windows first, and a one-day span tallies without error', () => {
    expect(Object.values(R.RANGE_LABEL)).toEqual(['Today', 'Yesterday', 'Last 7 days', 'Last 15 days', 'This month', 'Last month', 'Last 3 months', 'Custom'])
    expect(R.DEFAULT_FILTERS.range).toBe('this')
    expect(() => R.rowsFor(R.findReport('late')!, env(), rangeOf('today').cur, F())).not.toThrow()
  })
  it('the day-of-month is capped by the shorter earlier month', () => {
    expect(R.rangeFor('this', '2026-03-31').prev).toEqual({ start: '2026-02-01', end: '2026-02-28' })
    expect(R.rangeFor('this', '2026-01-05').cur.start).toBe('2026-01-01')
    expect(R.rangeFor('this', '2026-01-05').prev).toEqual({ start: '2025-12-01', end: '2025-12-05' })
  })
  it('monthsOf lists the calendar months a span touches', () => {
    expect(R.monthsOf({ start: '2026-11-20', end: '2027-01-02' })).toEqual(['2026-11', '2026-12', '2027-01'])
  })
})

describe('who is a person in a report', () => {
  it('leaves out inactive people; grade, department and search filters', () => {
    const e = env()
    expect(e.people.map((x) => x.id)).toEqual(['E1', 'E2', 'E3', 'E5'])
    const by = (f: Partial<R.Filters>) => e.people.filter((x) => R.pass(x, F(f))).map((x) => x.id)
    expect(by({ dept: 'Cutting' })).toEqual(['E3'])
    expect(by({ grade: '1-2' })).toEqual(['E1', 'E2'])
    expect(by({ grade: '3-5' })).toEqual(['E3', 'E5'])
    expect(by({ grade: '4' })).toEqual(['E3'])
    expect(by({ q: 'ayesha' })).toEqual(['E1'])
    expect(by({ q: 'e2' })).toEqual(['E2'])
    expect(by({ dept: 'Stitching', grade: '2', q: 'bil' })).toEqual(['E2'])
  })
  it('a person with no stored grade matches no grade filter and shows no badge number', () => {
    const e = R.peopleOf([emp('X', 'No Grade', 'Office', '', '9')] as any)
    expect(e[0].grade).toBeNull()
    expect(R.pass(e[0], F({ grade: '1-2' }))).toBe(false)
    expect(R.pass(e[0], F({ grade: '3-5' }))).toBe(false)
    expect(R.pass(e[0], F({}))).toBe(true)
  })
})

describe('Attendance summary', () => {
  it('counts working days, present, absent, leave and late from the same tally as the Attendance screen', () => {
    const r = Object.fromEntries(rows('att').map((x) => [x.id, x]))
    expect(Object.keys(r).sort()).toEqual(['E1', 'E2', 'E3']) // E5 has no device id, E4 is inactive
    // 1..17 Dec has 15 non-Sundays (6 and 13 are Sundays) -- no named holidays
    expect(r.E1.pr).toBe(15); expect(r.E1.ab).toBe(0); expect(r.E1.lv).toBe(0); expect(r.E1.lt).toBe(0); expect(r.E1.pct).toBe(100)
    // E2: 14 days punched (not on the 10th: that day is approved casual leave), one of them late (09:50 > 30 min grace)
    expect(r.E2.pr).toBe(14); expect(r.E2.lv).toBe(1); expect(r.E2.ab).toBe(0); expect(r.E2.lt).toBe(1)
    expect(r.E2.days).toBe(15)
    expect(r.E2.pct).toBe(100)
    expect(r.E1.st).toEqual({ t: 'Good', th: 'green' })
  })
  it('equals computeRange directly (no second count of its own)', () => {
    const e = env()
    const direct = A.computeRange({ ...e.input, startDay: '2026-12-01', endDay: TODAY })
    const r = R.rowsFor(R.findReport('att')!, e, { start: '2026-12-01', end: TODAY }, F())
    for (const x of r) {
      const t = direct.byEmp[x.id]
      expect(x.pr).toBe(t.present); expect(x.lt).toBe(t.late)
    }
  })
  it('an approved full day and an approved half day are shown as leave, not also as absent', () => {
    const e = env()
    e.input.leave = { E1: { '2026-12-02': { id: 'a', type: 'annual', paid: true, half: false }, '2026-12-03': { id: 'b', type: 'casual', paid: true, half: true } } } as any
    delete (e.input.data['2026-12-02'] as any)['1']
    delete (e.input.data['2026-12-03'] as any)['1']
    const r = R.rowsFor(R.findReport('att')!, e, { start: '2026-12-01', end: TODAY }, F()).find((x) => x.id === 'E1')!
    expect(r.lv).toBe(1.5); expect(r.ab).toBe(0); expect(r.pr).toBe(13)
  })
  it('leave rules v2: an absence with no request is leave (taken automatically), not an absence, until Annual and Casual run out; the Leave report shows it and takes it off what is left', () => {
    const e = env()
    const pol = { ...(POL as object), leaveActive: true, leaveFrom: '2026-12-01', leaveDaysAnnual: 1, leaveDaysCasual: 1, leaveDaysSick: 7 }
    e.policies = pol as any
    e.input = { ...e.input, policies: pol as any, auto: { rows: [], adjustments: [], from: '2026-12-01' } }
    for (const d of ['2026-12-02', '2026-12-03', '2026-12-07']) delete (e.input.data[d] as any)['1']
    e.leave = { rows: [], unread: false, auto: { absences: { E1: [{ d: '2026-12-02', n: 1 }, { d: '2026-12-03', n: 1 }, { d: '2026-12-07', n: 1 }] }, adjustments: [] } }
    const att = R.rowsFor(R.findReport('att')!, e, { start: '2026-12-01', end: TODAY }, F()).find((x) => x.id === 'E1')!
    expect(att.lv).toBe(2); expect(att.ab).toBe(1)
    const lv = R.rowsFor(R.findReport('leave')!, e, { start: '2026-12-01', end: TODAY }, F()).find((x) => x.id === 'E1')!
    expect(lv.au).toBe(2); expect(lv.ann).toBe(1); expect(lv.cas).toBe(1); expect(lv.t).toBe(2)
    expect(lv.la).toBe(0); expect(lv.lc).toBe(0); expect(lv.none).toBe(1)
    // the same person with the attendance read failing: the report says the balances are too high
    const bad = { ...e, leave: { ...e.leave!, autoUnread: true } }
    expect(R.findReport('leave')!.note!(bad)).toMatch(/too high/)
  })
  it('stats, totals and the rate', () => {
    const def = R.findReport('att')!
    const cur = rows('att')
    const st = R.statsOf(def, cur, null)
    expect(st.map((s) => s.l)).toEqual(['Attendance rate', 'Absent days', 'Late marks', 'Leave days taken'])
    expect(st[0].v).toBe(100); expect(st[2].v).toBe(1); expect(st[3].v).toBe(1)
    const prev = rows('att', {}, 'last')
    // nobody punched in November in this fixture: the main app counts every working day as absent, and the report says so instead of hiding it
    expect(prev.every((x) => x.pr === 0 && x.ab === 25)).toBe(true)
    const f = R.spanFacts(env(), rangeOf('last').cur)
    expect(f.noPunchDays).toHaveLength(25)
    expect(R.factsText(f)[0]).toContain('Nobody punched on 25 days')
    expect(R.factsText(R.spanFacts(env(), rangeOf('this').cur))).toEqual([])
    expect(R.totalOf(def.cols.find((c) => c.k === 'pr')!, cur)).toBe(15 + 14 + 15)
    expect(R.totalOf(def.cols.find((c) => c.k === 'pct')!, cur)).toBe(100)
  })
  it('a filter narrows rows and the totals follow', () => {
    const cur = rows('att', { dept: 'Cutting' })
    expect(cur.map((x) => x.id)).toEqual(['E3'])
    expect(R.statsOf(R.findReport('att')!, cur, null)[2].v).toBe(0)
  })
})

describe('Late and early leave', () => {
  it('lists only people with a late mark or an early leave, with the level from the policy lates-per-absence', () => {
    const r = rows('late')
    expect(r.map((x) => x.id)).toEqual(['E2'])
    expect(r[0].lt).toBe(1)
    expect(r[0].st).toEqual({ t: 'Low', th: 'green' }) // 1 late of 3 allowed
  })
  it('has a Missing punch-outs column between Early-leave time and Level, counts non-excused missing punch-outs, and includes people who only have those', () => {
    const def = R.findReport('late')!
    expect(def.cols.map((c) => c.label).slice(-3)).toEqual(['Early-leave time', 'Missing punch-outs', 'Level'])
    const e = env()
    const data = e.input.data as Record<string, any>
    put(data, '2026-12-08', '1', ['09:00', 'in']) // E1: in, never out
    put(data, '2026-12-09', '1', ['09:00', 'in'], ['11:08', 'in']) // E1: untyped, before the midpoint: also a missing punch-out
    const r = R.rowsFor(def, e, rangeOf('this').cur, F())
    const e1 = r.find((x) => x.id === 'E1')!
    expect(e1.mo).toBe(2)
    expect(e1.el).toBe(0)
    expect(e1.lt).toBe(0)
    expect(r.find((x) => x.id === 'E2')!.mo).toBe(0)
    expect(R.totalOf(def.cols.find((c) => c.k === 'mo')!, r)).toBe(2)
    expect(R.statsOf(def, r, null).find((s) => s.l === 'Missing punch-outs')!.v).toBe(2)
    // the CSV is built from these columns, so the header carries it
    expect(toCsv(def.cols.map((c) => c.label), [def.cols.map((c) => e1[c.k] ?? '')]).split('\r\n')[0]).toContain('Missing punch-outs')
  })
  it('says so when templates are off (early leaves are not judged)', () => {
    const e = env()
    e.policies = { ...POL, shiftTemplatesActive: false }
    expect(R.findReport('late')!.note!(e)).toContain('templates are off')
    expect(R.findReport('late')!.note!(env())).toBe('') // templates on: no note
  })
})

describe('Overtime', () => {
  it('only an eligible person (not P3 or above) with minutes past the shift end waits for approval', () => {
    const r = rows('ot')
    expect(r.map((x) => x.id)).toEqual(['E1'])
    expect(r[0].od).toBe(1)
    expect(r[0].counted).toBe(1) // 17:00 to 18:30, the first 30 minutes are not counted (afterThreshold default), rounded down to 15 minutes
    expect(r[0].h).toBe(0); expect(r[0].pay).toBe(0)
    expect(r[0].st).toEqual({ t: 'Waiting', th: 'amber' })
  })
  it('an approval pays it, a rejection does not, and an unreadable approval list pays nothing', () => {
    const e = env()
    e.approvals = { 'E1|2026-12-04': { employeeId: 'E1', date: '2026-12-04', status: 'approved', approvedMinutes: 60, kind: 'weekday' } }
    const ap = R.rowsFor(R.findReport('ot')!, e, rangeOf('this').cur, F())[0]
    expect(ap.h).toBe(1); expect(ap.pay).toBeGreaterThan(0); expect(ap.st.t).toBe('Approved')
    e.approvals = { 'E1|2026-12-04': { employeeId: 'E1', date: '2026-12-04', status: 'rejected' } }
    const rj = R.rowsFor(R.findReport('ot')!, e, rangeOf('this').cur, F())[0]
    expect(rj.pay).toBe(0); expect(rj.st.t).toBe('Rejected')
    e.approvals = { 'E1|2026-12-04': { employeeId: 'E1', date: '2026-12-04', status: 'approved', approvedMinutes: 60 } }
    e.approvalsUnread = true
    const un = R.rowsFor(R.findReport('ot')!, e, rangeOf('this').cur, F())[0]
    expect(un.pay).toBe(0)
    expect(R.findReport('ot')!.note!(e)).toContain('could not be read')
  })
  it('is empty and says why when the policy switch is off', () => {
    const e = env()
    e.policies = { ...POL, overtimeActive: false }
    e.input = { ...e.input, policies: e.policies }
    expect(R.rowsFor(R.findReport('ot')!, e, rangeOf('this').cur, F())).toEqual([])
    expect(R.findReport('ot')!.note!(e)).toContain('Overtime is off')
  })
})

describe('Leave', () => {
  it('counts days taken by type and flags who is out today', () => {
    const e = env()
    e.input.leave = { E2: { '2026-12-10': { id: 'L1', type: 'casual', paid: true, half: false }, [TODAY]: { id: 'L2', type: 'sick', paid: true, half: false } } } as any
    delete (e.input.data[TODAY] as any)['2']
    const r = R.rowsFor(R.findReport('leave')!, e, rangeOf('this').cur, F())
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ id: 'E2', cas: 1, sick: 1, ann: 0, t: 2 })
    expect(r[0].st).toEqual({ t: 'On leave today', th: 'gray' })
  })
})

describe('Last 15 days and Custom ranges', () => {
  it('Last 15 days is the 15 days to today, compared with the 15 before', () => {
    const r = rangeOf('days15')
    expect(r.cur).toEqual({ start: '2026-12-03', end: '2026-12-17' })
    expect(r.prev).toEqual({ start: '2026-11-18', end: '2026-12-02' })
  })
  it('Custom runs from the first to the last day with no comparison', () => {
    const r = R.rangeFor('custom', TODAY, { from: '2026-12-08', to: '2026-12-12' })
    expect(r.cur).toEqual({ start: '2026-12-08', end: '2026-12-12' })
    expect(r.prev).toBeNull()
    expect(r.error).toBeUndefined()
    expect(R.rangeFor('custom', TODAY, { from: '2026-12-08', to: '2026-12-08' }).text).toBe('8 Dec 2026')
  })
  it('Custom says why it cannot run: missing, backwards, a bad day, or longer than the cap', () => {
    expect(R.rangeFor('custom', TODAY, {}).error).toMatch(/first and a last day/)
    expect(R.rangeFor('custom', TODAY, { from: '2026-12-12', to: '2026-12-08' }).error).toMatch(/after the last day/)
    expect(R.rangeFor('custom', TODAY, { from: '2026-02-30', to: '2026-12-08' }).error).toMatch(/first and a last day/)
    expect(R.rangeFor('custom', TODAY, { from: '2026-01-01', to: '2026-12-08' }).error).toMatch(/at most 100 days/)
  })
  it('the other ranges are the same as before', () => {
    expect(rangeOf('days7').cur).toEqual({ start: '2026-12-11', end: '2026-12-17' })
    expect(rangeOf('this').cur).toEqual({ start: '2026-12-01', end: '2026-12-17' })
  })
})

describe('Leave report: half-days and what is left', () => {
  const LP = { ...POL, leaveDaysAnnual: 7, leaveDaysCasual: 7, leaveDaysSick: 7 }
  const lrow = (o: Record<string, unknown>) => ({ _id: 'x', employeeId: 'E2', type: 'casual', status: 'approved', halfDay: false, dates: [] as string[], ...o })
  function lenv(rowsIn: any[], unread = false): R.Env {
    const e = env()
    e.policies = LP
    e.input.policies = LP
    e.input.leave = { E2: { '2026-12-10': { id: 'L1', type: 'casual', paid: true, half: true }, '2026-12-11': { id: 'L2', type: 'sick', paid: true, half: true } } } as any
    delete (e.input.data['2026-12-11'] as any)['2']
    e.leave = { rows: rowsIn as any, unread }
    return e
  }
  const run = (e: R.Env) => R.rowsFor(R.findReport('leave')!, e, rangeOf('this').cur, F())
  it('lists every active person with their balance when leave is on, half-days counted once each', () => {
    const e = lenv([lrow({ _id: 'a', halfDay: true, dates: ['2026-12-10'] }), lrow({ _id: 'b', type: 'sick', halfDay: true, dates: ['2026-12-11'] }), lrow({ _id: 'c', type: 'annual', status: 'pending', dates: ['2026-12-21', '2026-12-22'] })])
    const r = run(e)
    expect(r.map((x) => x.id).sort()).toEqual(['E1', 'E2', 'E3', 'E5'])
    const b = r.find((x) => x.id === 'E2')!
    expect(b).toMatchObject({ cas: 0.5, sick: 0.5, hd: 2, t: 1, lc: 6.5, ls: 6.5, la: 5, pend: 1 })
    expect(r.find((x) => x.id === 'E1')).toMatchObject({ t: 0, hd: 0, la: 7, lc: 7, ls: 7, none: 0 })
  })
  it('pending days count against what is left and are counted as pending requests', () => {
    const r = run(lenv([lrow({ _id: 'c', employeeId: 'E1', type: 'annual', status: 'pending', dates: ['2026-12-21', '2026-12-22'] })]))
    expect(r.find((x) => x.id === 'E1')).toMatchObject({ la: 5, pend: 1 })
  })
  it('flags a person with none left in a paid type', () => {
    const used = lrow({ _id: 'u', employeeId: 'E3', type: 'sick', dates: ['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-09', '2026-03-10'] })
    const r = run(lenv([used]))
    expect(r.find((x) => x.id === 'E3')).toMatchObject({ ls: 0, none: 1 })
    expect(R.statsOf(R.findReport('leave')!, r, null).find((s) => s.l === 'None left now')!.v).toBe(1)
  })
  it('the balance follows the leave year start', () => {
    const e = lenv([lrow({ _id: 'u', employeeId: 'E3', type: 'sick', dates: ['2026-03-02', '2026-03-03'] })])
    e.policies = { ...LP, leaveYearStart: '04-01' }
    expect(run(e).find((x) => x.id === 'E3')).toMatchObject({ ls: 7 })
    e.policies = { ...LP, leaveYearStart: '01-01' }
    expect(run(e).find((x) => x.id === 'E3')).toMatchObject({ ls: 5 })
  })
  it('with the requests unreadable it falls back to the days taken and says so', () => {
    const e = lenv([], true)
    expect(run(e).map((x) => x.id)).toEqual(['E2'])
    expect(R.findReport('leave')!.note!(e)).toMatch(/could not be read/)
  })
  it('exports the new columns', () => {
    expect(R.findReport('leave')!.cols.map((c) => c.label)).toEqual(['Person', 'Department', 'Grade', 'Annual', 'Casual', 'Sick', 'Half-days', 'Taken automatically', 'Days taken', 'Annual left', 'Casual left', 'Sick left', 'Today'])
  })
})

describe('linked reports and Headcount', () => {
  it('the payroll register and the outstanding report are links to their own screens, neither with figures here (owner only)', () => {
    for (const id of ['reg', 'out']) {
      const d = R.findReport(id)!
      expect(d.kind).toBe('link'); expect(d.owner).toBe(true)
      expect(R.rowsFor(d, env(), rangeOf('this').cur, F())).toEqual([])
    }
    expect(R.findReport('reg')!.link).toBe('/payroll?tab=sheet')
    expect(R.findReport('out')!.link).toBe('/loans')
    expect(R.reportsFor('manager').map((d) => d.id)).toEqual(['att', 'late', 'ot', 'leave', 'head'])
    expect(R.reportsFor('owner')).toHaveLength(7)
    expect(R.reportsFor('worker')).toEqual([])
  })
  it('headcount rolls up by department and grade and ignores future joiners', () => {
    const e = env()
    e.people = R.peopleOf([...EMPS, emp('E6', 'Future Joiner', 'Cutting', 'P2', '6', { joinDate: '2027-01-05' })] as any)
    const def = R.findReport('head')!
    const cur = R.rowsFor(def, e, { start: '', end: TODAY }, F())
    expect(cur.map((x) => x.id)).toEqual(['E1', 'E2', 'E3', 'E5'])
    const roll = def.roll!(cur)
    expect(roll.map((x) => [x.name, x.t, x.p1, x.p2, x.p3, x.p4, x.p5])).toEqual([['Cutting', 1, 0, 0, 0, 1, 0], ['Office', 1, 0, 0, 1, 0, 0], ['Stitching', 2, 1, 1, 0, 0, 0]])
    expect(R.totalOf(def.rcols!.find((c) => c.k === 't')!, roll)).toBe(4)
    expect(R.totalOf(def.rcols!.find((c) => c.k === 'avg')!, roll)).toBe(Math.round((40000 + 40000 + 90000 + 70000) / 4))
    const prev = R.rowsFor(def, e, { start: '', end: R.snapPrevDay(TODAY) }, F())
    expect(prev).toHaveLength(4)
  })
  it('joiners per month ignore a batch-seed placeholder join date and count a real one in its month', () => {
    const many = Array.from({ length: 6 }, (_, i) => emp('S' + i, 'Seed ' + i, 'Stitching', 'P1', String(20 + i), { joinDate: '2022-03-14' }))
    const people = R.peopleOf([...many, emp('N1', 'New One', 'Cutting', 'P1', '30', { joinDate: '2026-10-09' })] as any)
    expect(people.filter((x) => x.joined === '').length).toBe(6)
    const m = R.headModel(people.map((x) => ({ id: x.id, name: x.name, dept: x.dept, grade: x.grade, basic: x.basic })) as any, people, TODAY, F())
    expect(m.joinTotal).toBe(1)
    expect(m.monLabels).toHaveLength(12); expect(m.monLabels[11]).toBe('Dec'); expect(m.joiners[9]).toBe(1)
    expect(m.top).toBe(1)
  })
})

describe('deltas, views, buckets', () => {
  const fmt = (_f: string, v: number) => String(v)
  it('a rise in a "down is good" figure is bad; no earlier period shows nothing; no change is flat', () => {
    expect(R.deltaOf({ l: 'x', v: 12, pv: 10, fmt: 'int', good: 'down' }, fmt)).toEqual({ kind: 'bad', text: 'Up 20%' })
    expect(R.deltaOf({ l: 'x', v: 8, pv: 10, fmt: 'int', good: 'down' }, fmt)).toEqual({ kind: 'good', text: 'Down 20%' })
    expect(R.deltaOf({ l: 'x', v: 8, pv: 10, fmt: 'int', good: 'none' }, fmt).kind).toBe('flat')
    expect(R.deltaOf({ l: 'x', v: 8, pv: null, fmt: 'int', good: 'up' }, fmt).kind).toBe('none')
    expect(R.deltaOf({ l: 'x', v: 10, pv: 10, fmt: 'int', good: 'up' }, fmt)).toEqual({ kind: 'flat', text: 'No change' })
    expect(R.deltaOf({ l: 'rate', v: 97.5, pv: 95, fmt: 'pct', good: 'up', pts: true }, fmt)).toEqual({ kind: 'good', text: 'Up 2.5 pts' })
    expect(R.deltaOf({ l: 'x', v: 5, pv: 0, fmt: 'int', good: 'up' }, fmt).text).toBe('Up 5')
  })
  it('saved views apply and are recognised; reset clears everything but the chart choice', () => {
    const f = F({ chart: 'line' })
    const v = R.findReport('att')!.views[2]
    R.applyView(f, v)
    expect(f).toMatchObject({ grade: '1-2', group: 'dept', range: 'this', chart: 'line' })
    expect(R.viewOn(f, v)).toBe(true)
    f.dept = 'Cutting'
    expect(R.viewOn(f, v)).toBe(false)
    R.applyView(f, { f: {} })
    expect(f).toMatchObject({ dept: '', grade: '', group: 'none', sort: null, chart: 'line' })
    expect(R.activeCount(R.findReport('att')!, F({ dept: 'x', range: 'last', group: 'dept' }))).toBe(3)
    expect(R.activeCount(R.findReport('head')!, F({ group: 'dept', range: 'last' }))).toBe(0)
  })
  it('buckets are working days up to 31 days, weeks beyond, never Sundays or no-punch days', () => {
    const b = R.buckets({ start: '2026-12-01', end: '2026-12-17' }, new Set(['2026-12-25']))
    expect(b).toHaveLength(15)
    expect(b.some((x) => x.d1 === '2026-12-06')).toBe(false)
    const w = R.buckets({ start: '2026-09-01', end: '2026-11-30' }, new Set())
    expect(w.length).toBeGreaterThan(10); expect(w.length).toBeLessThan(15)
    expect(w[0].full).toContain(' to ')
    expect(R.buckets({ start: '2026-12-01', end: '2026-12-17' }, new Set(['2026-12-02'])).some((x) => x.d1 === '2026-12-02')).toBe(false)
  })
  it('sorting is by the column type, text without case, numbers numerically, pills by text', () => {
    const def = R.findReport('att')!
    const rs = rows('att')
    expect(rs.slice().sort(R.cmpFor(def.cols.find((c) => c.k === 'name')!, 1)).map((x) => x.name)).toEqual(['Ayesha Khan', 'Bilal Shah', 'Chand Ali'])
    expect(rs.slice().sort(R.cmpFor(def.cols.find((c) => c.k === 'pr')!, -1))[0].id).toMatch(/E1|E3/)
  })
})

describe('CSV', () => {
  it('quotes, escapes and defuses formulas; numbers stay numbers', () => {
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)")
    expect(csvCell('+92 300')).toBe("'+92 300")
    expect(csvCell('@x')).toBe("'@x")
    expect(csvCell(-5)).toBe('-5')
    expect(csvCell(null)).toBe('')
    expect(csvCell('line\nbreak')).toBe('"line\nbreak"')
    expect(toCsv(['A', 'B'], [[1, 'x'], [2, 'y,z']])).toBe('A,B\r\n1,x\r\n2,"y,z"\r\n')
    expect(csvFileName('Late and early leave', '2026-12-17')).toBe('late-and-early-leave-2026-12-17.csv')
  })
})

describe('charts (in-house SVG)', () => {
  const bal = (s: string) => (s.match(/<svg/g) || []).length === (s.match(/<\/svg>/g) || []).length
  it('nice ticks end at or above the maximum', () => {
    for (const mx of [0.4, 1, 7, 23, 95, 100, 4300, 99999]) {
      const t = CH.rpNice(mx, 5)
      expect(t[0]).toBe(0); expect(t[t.length - 1]).toBeGreaterThanOrEqual(mx); expect(t.length).toBeLessThan(12)
    }
    expect(CH.rpNice(0, 5)).toEqual([0, 1])
    expect(CH.rpTicks('min', 600, 4).every((v) => v % 30 === 0)).toBe(true)
  })
  it('bars: one row per category, a tooltip per row, labels escaped', () => {
    const svg = CH.rpBars({ title: 'T', fmt: 'int', cats: [{ label: '<b>Cut</b>' }, { label: 'Sew' }], series: [{ name: 'Now', color: 'var(--b-fg)', vals: [4, 9] }, { name: 'Before', color: 'var(--faint)', vals: [2, 3] }], stacked: false }, 700)
    expect(bal(svg)).toBe(true)
    expect(svg).not.toContain('<b>Cut</b>')
    expect(svg).toContain('&lt;b&gt;Cut')
    expect((svg.match(/data-tip=/g) || []).length).toBe(2)
    expect(svg).toContain('Now: 4')
  })
  it('stacked bars total their series; a phone width uses the narrower layout', () => {
    const spec = { title: 'T', fmt: 'int' as const, cats: [{ label: 'A' }], series: [{ name: 'x', color: 'red', vals: [2] }, { name: 'y', color: 'blue', vals: [3] }], stacked: true }
    expect(CH.rpBars(spec, 700)).toContain('Total: 5')
    expect(CH.rpBars(spec, 360)).toContain('viewBox="0 0 360')
  })
  it('line: draws a gap for a null, a dashed earlier series, and a tooltip per point', () => {
    const svg = CH.rpLine({ title: 'L', fmt: 'pct', labels: ['a', 'b', 'c'], full: ['A', 'B', 'C'], pfull: ['', '', ''], series: [{ name: 'Now', color: 'red', vals: [90, null, 95] }, { name: 'Before', color: 'grey', vals: [80, 85, 88] }] }, 700)
    expect(bal(svg)).toBe(true)
    expect(svg).toContain('stroke-dasharray="5 4"')
    expect((svg.match(/data-tip=/g) || []).length).toBe(3)
  })
  it('donut slices add up to the circle and the legend shows percentages', () => {
    const html = CH.hdDonut([{ label: 'P1', v: 3, color: 'a' }, { label: 'P2', v: 1, color: 'b' }, { label: 'P3', v: 0, color: 'c' }], 4, 'people')
    expect(html).toContain('75%'); expect(html).toContain('25%'); expect((html.match(/data-tip=/g) || []).length).toBe(2)
  })
  it('stack, columns, flow, heat and mini bars render balanced markup', () => {
    expect(bal(CH.hdStack([{ label: 'Cut', vals: [1, 0, 2, 0, 0], tot: 3, avg: 50000 }], 600, CH.COL))).toBe(true)
    expect(bal(CH.hdCols([{ label: 'Cut', v: 50000, n: 3 }, { label: 'Sew', v: 40000, n: 2 }], 600, 45000))).toBe(true)
    expect(bal(CH.hdFlow([0, 1, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0], ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'], 600))).toBe(true)
    const heat = CH.hdHeat(['Cut'], { Cut: [1, 0, 2, 0, 0] }, [1, 0, 2, 0, 0], 3)
    expect(heat).toContain('<table class="sc-hm">'); expect(heat).toContain('All departments')
    expect(bal(CH.miniBars([1, 2, 3]))).toBe(true)
  })
  it('formatters', () => {
    expect(CH.FMT.min(125)).toBe('2 h 5 min'); expect(CH.FMT.min(45)).toBe('45 min')
    expect(CH.FMT.pct(97.25)).toBe('97.3%'); expect(CH.FMT.cnt(0)).toBe('-'); expect(CH.FMT.int(12345)).toBe('12,345')
  })
})
