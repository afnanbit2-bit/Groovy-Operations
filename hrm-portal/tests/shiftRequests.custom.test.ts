// PR B: custom shifts and department requests. buildRequest (person or department, template or custom), requestFor / resolveShift with custom and
// department-scope requests (standing = no dates), late / early / overtime on a custom shift, the preview line, and the golden: templates unchanged.
import { describe, it, expect } from 'vitest'
import * as R from '@/logic/shiftRequests'
import * as S from '@/logic/shifts'

const PEOPLE = [
  { _id: 'e1', name: 'Employee A', department: 'Stitching', paygrade: 'P1' },
  { _id: 'e2', name: 'Employee B', department: 'stitching ', paygrade: 'P1' },
  { _id: 'e3', name: 'Employee C', department: 'Cutting', paygrade: 'P1' },
]
const DEPTS = ['Cutting', 'Stitching', 'Embroidery']
const base = { scope: 'person' as const, empId: 'e1', shift: 'office', from: '2026-12-21', to: '2026-12-23', why: 'Covering the delivery desk.' }
const cust = { shift: 'custom', customStart: '08:00', customEnd: '16:00', customLunch: 45 }
const build = (o: Record<string, unknown> = {}) => R.buildRequest({ ...base, ...o } as R.ReqInput, PEOPLE, 'mustafa', 'Mustafa', 1000, DEPTS)
const data = (o: Record<string, unknown> = {}) => {
  const b = build(o)
  if (!('data' in b)) throw new Error('expected data, got ' + b.error)
  return b.data
}

describe('buildRequest: scope, custom times, dates', () => {
  it('a template request now also stores scope person and empty custom fields', () => {
    expect(data()).toMatchObject({ scope: 'person', employeeId: 'e1', shift: 'office', customStart: '', customEnd: '', customLunch: 0, fromDate: '2026-12-21', toDate: '2026-12-23' })
  })
  it('input without a scope is a person request (old callers)', () => {
    const { scope: _s, ...old } = base
    const b = R.buildRequest(old as unknown as R.ReqInput, PEOPLE, 'mustafa', 'M', 1, DEPTS)
    expect('data' in b && b.data.scope).toBe('person')
  })
  it('a custom shift for one person stores the times and lunch', () => {
    expect(data(cust)).toMatchObject({ scope: 'person', shift: 'custom', customStart: '08:00', customEnd: '16:00', customLunch: 45 })
  })
  it('lunch comes as a number or as text, 45 or 60 only', () => {
    expect(data({ ...cust, customLunch: '60' }).customLunch).toBe(60)
    for (const l of [30, 0, 50, '', 'x', 90, null]) expect(build({ ...cust, customLunch: l })).toEqual({ error: 'Lunch is 45 minutes or 1 hour.' })
  })
  it.each([['8:00', '16:00'], ['24:00', '16:00'], ['08:00', '16:60'], ['', '16:00'], ['08:00', ''], [null, 5]])('bad time %s to %s is refused', (customStart, customEnd) => {
    expect(build({ ...cust, customStart, customEnd })).toEqual({ error: 'Enter a start and an end time.' })
  })
  it('the end must be after the start', () => {
    expect(build({ ...cust, customStart: '16:00', customEnd: '16:00' })).toEqual({ error: 'The end time must be after the start time.' })
    expect(build({ ...cust, customStart: '16:00', customEnd: '08:00' })).toEqual({ error: 'The end time must be after the start time.' })
  })
  it('an unknown shift key is still refused, and a template ignores any custom times sent along', () => {
    expect(build({ shift: 'nope' })).toEqual({ error: 'Pick a shift.' })
    expect(data({ customStart: '08:00', customEnd: '09:00', customLunch: 45 })).toMatchObject({ customStart: '', customEnd: '', customLunch: 0 })
  })
  it('a person request with dates on still needs both days', () => {
    const DAYS = 'Pick a From day, and a To day that is the same or later.'
    expect(build({ from: '', to: '' })).toEqual({ error: DAYS })
    expect(build({ ...cust, from: '2026-12-22', to: '2026-12-21' })).toEqual({ error: DAYS })
  })
  it('a person request with dates off stores no dates (standing), for a template and for a custom shift', () => {
    expect(data({ dates: false, from: '2026-12-21', to: '2026-12-23' })).toMatchObject({ scope: 'person', employeeId: 'e1', shift: 'office', fromDate: '', toDate: '' })
    expect(data({ ...cust, dates: false, from: '', to: '' })).toMatchObject({ scope: 'person', shift: 'custom', customStart: '08:00', fromDate: '', toDate: '' })
    expect(build({ dates: false, empId: 'nobody' })).toEqual({ error: 'Pick a person.' })
    expect(build({ ...cust, dates: false, customEnd: '07:00' })).toEqual({ error: 'The end time must be after the start time.' })
    expect(build({ dates: true, from: '2026-12-23', to: '2026-12-21' })).toEqual({ error: 'Pick a From day, and a To day that is the same or later.' }) // ticked: From after To is still refused
  })

  const dept = { scope: 'department', department: 'Stitching', empId: '', dates: true }
  it('a department request with dates: the department is the subject, nobody is picked', () => {
    expect(data({ ...dept, ...cust })).toMatchObject({ scope: 'department', department: 'Stitching', employeeId: 'dept:Stitching', employeeName: 'Stitching', fromDate: '2026-12-21', toDate: '2026-12-23', shift: 'custom', status: 'waiting' })
  })
  it('a department request with dates off stores no dates (standing, from the decision day on)', () => {
    expect(data({ ...dept, dates: false, from: '2026-12-21', to: '2026-12-23' })).toMatchObject({ scope: 'department', fromDate: '', toDate: '' })
  })
  it('a department request with dates on needs valid days', () => {
    expect(build({ ...dept, from: '', to: '' })).toEqual({ error: 'Pick a From day, and a To day that is the same or later.' })
  })
  it('the department must be in the list (spelling and case as listed are kept)', () => {
    expect(build({ ...dept, department: 'Nowhere' })).toEqual({ error: 'Pick a department from the list.' })
    expect(build({ ...dept, department: '' })).toEqual({ error: 'Pick a department from the list.' })
    expect(data({ ...dept, department: ' stitching ' }).department).toBe('Stitching')
    expect(R.buildRequest({ ...base, ...dept } as R.ReqInput, PEOPLE, 'm', 'M', 1)).toEqual({ error: 'Pick a department from the list.' })
  })
  it('the reason rule is unchanged for a department request', () => {
    expect(build({ ...dept, why: 'abc' })).toEqual({ error: 'The reason must be 5 to 300 characters (now 3).' })
  })
})

describe('previewLine: the numbers come from the policy, not from the screen', () => {
  const pol = (extra: Record<string, unknown> = {}) => ({ shiftTemplatesActive: true, ...extra })
  it('uses the real grace (30) and overtime threshold (30, so from minute 31)', () => {
    expect(R.previewLine('09:00', '19:00', pol())).toBe('Late after 9:30 am, overtime from 7:31 pm')
  })
  it('follows a changed policy', () => {
    expect(R.previewLine('09:00', '19:00', pol({ otThresholdMinutes: 15 }))).toBe('Late after 9:30 am, overtime from 7:16 pm')
    expect(R.previewLine('09:00', '19:00', pol({ lateGraceMinutes: 10 }))).toBe('Late after 9:10 am, overtime from 7:31 pm')
  })
  it('says what is wrong instead of a line when the times are bad', () => {
    expect(R.previewLine('16:00', '08:00', pol())).toBe('')
    expect(R.previewLine('', '08:00', pol())).toBe('')
  })
})

const POL = { shiftTemplatesActive: true, overtimeActive: true, overtimeFrom: '2026-12-01', otCountFrom: 'shiftEnd' }
const apr = (id: string, extra: Record<string, unknown>) => ({ _id: id, status: 'approved', createdAt: 10, decidedAt: 20, reason: 'x', ...extra })
const cust8 = { shift: 'custom', customStart: '08:00', customEnd: '16:00', customLunch: 45 }
const person = (id: string, empId: string, from: string, to: string, extra: Record<string, unknown> = {}) => apr(id, { scope: 'person', employeeId: empId, fromDate: from, toDate: to, ...cust8, ...extra })
const deptReq = (id: string, department: string, from: string, to: string, extra: Record<string, unknown> = {}) => apr(id, { scope: 'department', employeeId: 'dept:' + department, employeeName: department, department, fromDate: from, toDate: to, ...cust8, ...extra })
const E = (id: string) => PEOPLE.find((p) => p._id === id)!

describe('resolveShift: custom values win over templates', () => {
  it('a custom person request gives its own times, 45 minutes lunch, source request, no template', () => {
    const sh = S.resolveShift(E('e1'), '2026-12-22', POL, [person('a', 'e1', '2026-12-22', '2026-12-22')] as S.ShiftRequest[])
    expect(sh).toMatchObject({ start: '08:00', end: '16:00', source: 'request', template: null, requestId: 'a', lunchMinutes: 45, graceLate: 30, graceEarly: 0, workDay: true })
  })
  it('paid minutes use the custom lunch', () => {
    const sh = S.resolveShift(E('e1'), '2026-12-22', POL, [person('a', 'e1', '2026-12-22', '2026-12-22')] as S.ShiftRequest[])
    expect(S.paidMinutes(sh, S.shiftPolicy(POL))).toBe(8 * 60 - 45)
  })
  it('the day before and after the dates are untouched', () => {
    const l = [person('a', 'e1', '2026-12-22', '2026-12-22')] as S.ShiftRequest[]
    expect(S.resolveShift(E('e1'), '2026-12-21', POL, l)).toMatchObject({ start: '09:00', end: '19:00', source: 'department', template: 'stitching' })
    expect(S.resolveShift(E('e1'), '2026-12-23', POL, l).source).toBe('department')
  })
  it('a custom request with broken times is ignored and flagged', () => {
    const l = [person('a', 'e1', '2026-12-22', '2026-12-22', { customStart: '17:00', customEnd: '08:00' })] as S.ShiftRequest[]
    expect(S.requestFor(l, 'e1', '2026-12-22')).toBeNull()
    expect(S.requestIssues(l)).toEqual([{ id: 'a', employeeId: 'e1', kind: 'unknown_shift' }])
  })
  it('a Sunday stays a day off for a custom request', () => {
    expect(S.resolveShift(E('e1'), '2026-12-20', POL, [person('a', 'e1', '2026-12-20', '2026-12-20')] as S.ShiftRequest[]).workDay).toBe(false)
  })
})

describe('department requests', () => {
  it('apply to every person in that department (case and spaces ignored), not to others', () => {
    const l = [deptReq('d', 'Stitching', '2026-12-22', '2026-12-24')] as S.ShiftRequest[]
    for (const id of ['e1', 'e2']) expect(S.resolveShift(E(id), '2026-12-23', POL, l)).toMatchObject({ start: '08:00', source: 'request', requestId: 'd' })
    expect(S.resolveShift(E('e3'), '2026-12-23', POL, l)).toMatchObject({ source: 'department', template: 'cutting' })
    expect(S.resolveShift(E('e1'), '2026-12-25', POL, l).source).toBe('department')
  })
  it('a department request can ask for a template too', () => {
    const l = [deptReq('d', 'Stitching', '2026-12-22', '2026-12-22', { shift: 'office', customStart: '', customEnd: '', customLunch: 0 })] as S.ShiftRequest[]
    expect(S.resolveShift(E('e1'), '2026-12-22', POL, l)).toMatchObject({ start: '09:00', end: '17:00', template: 'office', source: 'request' })
  })
  it('a person without a department is not matched by a department request', () => {
    expect(S.requestFor([deptReq('d', 'Stitching', '2026-12-22', '2026-12-22')] as S.ShiftRequest[], 'e9', '2026-12-22', '')).toBeNull()
  })
  it('standing: no dates applies from the DAY IT WAS DECIDED, forever', () => {
    const decidedAt = Date.parse('2026-12-21T10:00:00+05:00')
    const l = [deptReq('d', 'Stitching', '', '', { decidedAt })] as S.ShiftRequest[]
    expect(S.resolveShift(E('e1'), '2026-12-20', POL, l).source).toBe('department')
    expect(S.resolveShift(E('e1'), '2026-12-21', POL, l)).toMatchObject({ source: 'request', start: '08:00' })
    expect(S.resolveShift(E('e1'), '2030-01-05', POL, l).source).toBe('request')
  })
  it('the decision day is the Karachi day, not the UTC day', () => {
    expect(S.karachiDay(Date.parse('2026-12-21T23:30:00+05:00'))).toBe('2026-12-21')
    expect(S.karachiDay(Date.parse('2026-12-22T00:30:00+05:00'))).toBe('2026-12-22')
  })
  it('a From day and no To day is open-ended from that day', () => {
    const l = [deptReq('d', 'Stitching', '2026-12-22', '')] as S.ShiftRequest[]
    expect(S.resolveShift(E('e1'), '2026-12-21', POL, l).source).toBe('department')
    expect(S.resolveShift(E('e1'), '2027-06-01', POL, l).source).toBe('request')
  })
  it('a standing request does not overwrite the department default: lift it and the default is back', () => {
    const l = [deptReq('d', 'Stitching', '', '', { decidedAt: Date.parse('2026-12-21T10:00:00+05:00') })] as S.ShiftRequest[]
    expect(S.resolveShift(E('e1'), '2026-12-22', POL, l).source).toBe('request')
    expect(S.resolveShift(E('e1'), '2026-12-22', POL, []).template).toBe('stitching')
  })
  it('waiting, rejected and cancelled requests change nothing', () => {
    for (const status of ['waiting', 'rejected', 'cancelled']) expect(S.resolveShift(E('e1'), '2026-12-23', POL, [deptReq('d', 'Stitching', '2026-12-22', '2026-12-24', { status })] as S.ShiftRequest[]).source).toBe('department')
  })
})

describe('overlap: the person\'s own request beats the department\'s; within one scope the one decided last wins', () => {
  // OWNER RULE 20 Dec 2026. CHANGED from "the one decided last wins, person or department": scope now decides first, decision order only inside a scope.
  const d = (id: string, at: number, extra: Record<string, unknown> = {}) => deptReq(id, 'Stitching', '2026-12-22', '2026-12-24', { decidedAt: at, customStart: '07:00', customEnd: '15:00', ...extra })
  const p = (id: string, emp: string, at: number, start = '10:00') => person(id, emp, '2026-12-23', '2026-12-23', { decidedAt: at, customStart: start, customEnd: '18:00' })
  const at = (l: unknown[], emp = 'e1') => S.resolveShift(E(emp), '2026-12-23', POL, l as S.ShiftRequest[])
  it('person decided AFTER the department: the person wins (unchanged)', () => {
    const l = [d('d', 100), p('p', 'e1', 200)]
    expect(at(l)).toMatchObject({ start: '10:00', requestId: 'p' })
    expect(at(l, 'e2')).toMatchObject({ start: '07:00', requestId: 'd' }) // the person request is for e1 only
  })
  it('person decided BEFORE the department: the person STILL wins (this assertion changed: the department used to win here)', () => {
    const l = [d('d', 100), p('p', 'e1', 50)]
    expect(at(l)).toMatchObject({ start: '10:00', requestId: 'p' })
    expect(at(l.slice().reverse())).toMatchObject({ start: '10:00', requestId: 'p' }) // list order does not matter
    expect(at(l, 'e2')).toMatchObject({ requestId: 'd' })
  })
  it('two person requests for one person: the later decision wins', () => {
    const l = [p('a', 'e1', 10, '09:00'), p('b', 'e1', 20, '11:00')]
    expect(at(l)).toMatchObject({ start: '11:00', requestId: 'b' })
    expect(at(l.slice().reverse())).toMatchObject({ start: '11:00', requestId: 'b' })
  })
  it('two department requests for one department: the later decision wins', () => {
    const l = [d('a', 10, { customStart: '06:00' }), d('b', 20, { customStart: '08:30' })]
    expect(at(l)).toMatchObject({ start: '08:30', requestId: 'b' })
    expect(at(l.slice().reverse())).toMatchObject({ start: '08:30', requestId: 'b' })
  })
  it('a person request that does not cover the day does not hide the department one', () => {
    const l = [d('d', 100), person('p', 'e1', '2026-12-30', '2026-12-30', { decidedAt: 500 })]
    expect(at(l)).toMatchObject({ requestId: 'd' })
  })
  it('two department requests for one department overlap (reported); different departments do not', () => {
    const a = deptReq('a', 'Stitching', '2026-12-22', '2026-12-24', { decidedAt: 1 })
    const b = deptReq('b', 'stitching', '2026-12-23', '2026-12-30', { decidedAt: 2 })
    const c = deptReq('c', 'Cutting', '2026-12-23', '2026-12-30', { decidedAt: 3 })
    expect(S.requestIssues([a, b, c] as S.ShiftRequest[])).toEqual([{ id: 'a', employeeId: 'dept:Stitching', kind: 'overlap', other: 'b' }])
  })
  it('two standing requests of one department overlap, the later one wins', () => {
    const a = deptReq('a', 'Stitching', '', '', { decidedAt: Date.parse('2026-12-10T10:00:00+05:00') })
    const b = deptReq('b', 'Stitching', '', '', { decidedAt: Date.parse('2026-12-15T10:00:00+05:00'), customStart: '07:00', customEnd: '15:00' })
    expect(S.resolveShift(E('e1'), '2026-12-22', POL, [a, b] as S.ShiftRequest[])).toMatchObject({ start: '07:00', requestId: 'b' })
    expect(S.requestIssues([a, b] as S.ShiftRequest[]).map((i) => i.kind)).toEqual(['overlap'])
  })
})

describe('late, early leave and overtime on a custom shift', () => {
  const l = [person('a', 'e1', '2026-12-22', '2026-12-22')] as S.ShiftRequest[] // 8:00 am to 4:00 pm, 45 minutes lunch
  const P = (time: string, type = 'in') => ({ time, type, timestamp: '2026-12-22T' + time })
  it('late is judged from the custom start plus the 30 minutes of grace', () => {
    expect(S.lateCutoff(E('e1'), '2026-12-22', POL, l)).toBe('08:30')
    expect(S.isLatePunch(P('08:29'), E('e1'), '2026-12-22', POL, l)).toBe(false)
    expect(S.isLatePunch(P('08:31'), E('e1'), '2026-12-22', POL, l)).toBe(true)
    expect(S.lateCutoff(E('e1'), '2026-12-22', POL)).toBe('09:30') // without the request: the Stitching 9:00 start
  })
  it('early leave is judged against the custom end', () => {
    expect(S.dayFacts(E('e1'), '2026-12-22', [P('08:00'), P('15:10', 'out')], POL, null, true, l)).toMatchObject({ end: '16:00', early: true, earlyMinutes: 50 })
    expect(S.dayFacts(E('e1'), '2026-12-22', [P('08:00'), P('16:00', 'out')], POL, null, true, l).early).toBe(false)
    expect(S.dayFacts(E('e1'), '2026-12-22', [P('08:00'), P('16:00', 'out')], POL, null, true).early).toBe(true) // Stitching ends at 7:00 pm
  })
  it('overtime counts from the custom end, after the threshold, with the custom lunch in the paid minutes', () => {
    const ot = S.computeOt(E('e1'), '2026-12-22', [P('08:00'), P('17:00', 'out')], POL, true, l)
    expect(ot).toMatchObject({ end: '16:00', minutes: 60, paidMin: 435, reason: '' })
    expect(S.computeOt(E('e1'), '2026-12-22', [P('08:00'), P('16:30', 'out')], POL, true, l).reason).toBe('within_threshold')
    expect(S.computeOt(E('e1'), '2026-12-22', [P('08:00'), P('17:00', 'out')], POL, true).reason).not.toBe('')
  })
  it('a standing department shift drives the same maths for the whole department', () => {
    const st = [deptReq('d', 'Stitching', '', '', { decidedAt: Date.parse('2026-12-21T10:00:00+05:00') })] as S.ShiftRequest[]
    expect(S.lateCutoff(E('e2'), '2026-12-23', POL, st)).toBe('08:30')
    expect(S.lateCutoff(E('e3'), '2026-12-23', POL, st)).toBe('09:30')
  })
})

describe('golden: template requests are unchanged', () => {
  it('a template person request resolves exactly as before (no lunchMinutes key, template set)', () => {
    const l = [apr('a', { employeeId: 'e1', shift: 'office', fromDate: '2026-12-22', toDate: '2026-12-22' })] as S.ShiftRequest[]
    const sh = S.resolveShift(E('e1'), '2026-12-22', POL, l)
    expect(sh).toEqual({ start: '09:00', end: '17:00', graceLate: 30, graceEarly: 0, workDay: true, isHoliday: false, source: 'request', template: 'office', requestId: 'a' })
  })
  it('an old document without scope is a person request', () => {
    const l = [apr('a', { employeeId: 'e1', shift: 'cutting', fromDate: '2026-12-22', toDate: '2026-12-22' })] as S.ShiftRequest[]
    expect(S.requestFor(l, 'e1', '2026-12-22')!._id).toBe('a')
    expect(S.requestFor(l, 'e3', '2026-12-22')).toBeNull()
  })
  it('a person request with no dates is standing: from the Karachi day it was decided, no end', () => {
    const decidedAt = Date.parse('2026-12-21T10:00:00+05:00')
    const l = [apr('a', { scope: 'person', employeeId: 'e1', shift: 'cutting', fromDate: '', toDate: '', decidedAt })] as S.ShiftRequest[]
    expect(S.requestFor(l, 'e1', '2026-12-20')).toBeNull()
    expect(S.requestFor(l, 'e1', '2026-12-21')!._id).toBe('a')
    expect(S.requestFor(l, 'e1', '2031-01-01')!._id).toBe('a')
    expect(S.requestFor(l, 'e3', '2026-12-22')).toBeNull()
    expect(S.requestIssues(l)).toEqual([])
  })
  it('a person request with no dates and no decision time, or with one date only, is unusable', () => {
    const none = [apr('a', { scope: 'person', employeeId: 'e1', shift: 'cutting', fromDate: '', toDate: '', decidedAt: 0 })] as S.ShiftRequest[]
    expect(S.requestFor(none, 'e1', '2026-12-22')).toBeNull()
    expect(S.requestIssues(none).map((i) => i.kind)).toEqual(['bad_dates'])
    const half = [apr('b', { scope: 'person', employeeId: 'e1', shift: 'cutting', fromDate: '2026-12-20', toDate: '', decidedAt: 1 })] as S.ShiftRequest[]
    expect(S.requestFor(half, 'e1', '2026-12-22')).toBeNull()
  })
  it('a later standing person request replaces the earlier one; a later dated one wins its days, then the standing one is back', () => {
    const d1 = Date.parse('2026-12-21T10:00:00+05:00'), d2 = Date.parse('2026-12-24T10:00:00+05:00'), d3 = Date.parse('2026-12-26T10:00:00+05:00')
    const l = [
      apr('s1', { employeeId: 'e1', shift: 'cutting', fromDate: '', toDate: '', decidedAt: d1 }),
      apr('s2', { employeeId: 'e1', shift: 'office', fromDate: '', toDate: '', decidedAt: d2 }),
      apr('x', { employeeId: 'e1', shift: 'stitching', fromDate: '2026-12-28', toDate: '2026-12-29', decidedAt: d3 }),
    ] as S.ShiftRequest[]
    expect(S.requestFor(l, 'e1', '2026-12-22')!._id).toBe('s1')
    expect(S.requestFor(l, 'e1', '2026-12-25')!._id).toBe('s2')
    expect(S.requestFor(l, 'e1', '2026-12-28')!._id).toBe('x')
    expect(S.requestFor(l, 'e1', '2026-12-30')!._id).toBe('s2')
    expect(S.requestIssues(l).filter((i) => i.kind === 'overlap').length).toBe(3)
  })
  it('a standing person request beats the person\'s own override and the department default, and drives the maths', () => {
    const l = [apr('s', { employeeId: 'e1', shift: 'custom', customStart: '08:00', customEnd: '16:00', customLunch: 45, fromDate: '', toDate: '', decidedAt: Date.parse('2026-12-21T10:00:00+05:00') })] as S.ShiftRequest[]
    expect(S.resolveShift({ ...E('e1'), shiftStart: '10:00', shiftEnd: '18:00' }, '2026-12-23', POL, l)).toMatchObject({ start: '08:00', end: '16:00', source: 'request', requestId: 's' })
    expect(S.lateCutoff(E('e1'), '2026-12-23', POL, l)).toBe('08:30')
    expect(S.lateCutoff(E('e1'), '2026-12-20', POL, l)).not.toBe('08:30')
  })
})

describe('words', () => {
  it('shiftLabel and the notice say the custom times in 12-hour form', () => {
    expect(R.shiftLabel(POL, 'custom', { customStart: '08:00', customEnd: '16:00', customLunch: 45 })).toBe('Custom: 8:00 am to 4:00 pm, 45 minutes lunch')
    expect(R.shiftLabel(POL, 'custom', { customStart: '08:00', customEnd: '16:00', customLunch: 60 })).toBe('Custom: 8:00 am to 4:00 pm, 1 hour lunch')
  })
  it('the notice for an approved custom request names the times', () => {
    const r = { ...data(cust), _id: 'x' } as R.ShiftReq
    expect(R.noticeFor(r, 'approved', POL).message).toBe('You are on the Custom shift (8:00 am to 4:00 pm) for 21 Dec 2026 to 23 Dec 2026.')
  })
  it('standing and appliesTo helpers', () => {
    const d = data({ scope: 'department', department: 'Stitching', dates: false, ...cust }) as R.ShiftReq
    expect(R.isStanding(d)).toBe(true)
    expect(R.isStanding(data())).toBe(false)
    const p = data({ dates: false, ...cust }) as R.ShiftReq
    expect(R.isStanding(p)).toBe(true)
    expect(R.isDeptRequest(p)).toBe(false)
    expect(R.periodText(p, 'waiting')).toEqual({ from: 'On approval', to: 'No end date' })
    expect(R.periodText({ ...p, decidedAt: Date.parse('2026-12-21T10:00:00+05:00') }, 'approved')).toEqual({ from: '21 Dec 2026', to: 'No end date' })
    expect(R.noticeFor({ ...p, _id: 'x' }, 'approved', POL).message).toBe('You are on the Custom shift (8:00 am to 4:00 pm) from now on.')
    // a standing PERSON request is never the department's standing note
    expect(R.standingByDept([{ ...p, status: 'approved', decidedAt: 5 }])).toEqual({})
    expect(R.periodText(d, 'waiting')).toEqual({ from: 'On approval', to: 'No end date' })
    expect(R.periodText({ ...d, decidedAt: Date.parse('2026-12-21T10:00:00+05:00') }, 'approved')).toEqual({ from: '21 Dec 2026', to: 'No end date' })
  })
})
