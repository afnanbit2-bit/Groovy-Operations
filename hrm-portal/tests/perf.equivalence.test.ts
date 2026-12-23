import { describe, it, expect } from 'vitest'
import * as S from '@/logic/shifts'
import * as A from '@/logic/attendance'
import * as L from '@/logic/leave'
import * as C from '@/logic/corrections'
import * as P from '@/logic/payPeriods'
import * as R from '@/logic/reports'
import * as E from '@/logic/employees'
import * as OS from './legacy/shifts.legacy'
import * as OA from './legacy/attendance.legacy'
import * as OP from './legacy/payPeriods.legacy'
import * as OPS from './legacy/policyStart.legacy'
import * as OR from './legacy/reports.legacy'
import * as OC from './legacy/corrections.legacy'
import { countsOn, countsOnFor, type CountKind } from '@/logic/policyStart'

// Performance change (2000 people, Reports froze for 97 s): date helpers, resolveShift, the month label and the report spans are now remembered, and the placeholder
// join date is found once instead of once per person. None of that may change a single result. The OLD code (frozen copies in tests/legacy, from origin/main before the change)
// is run against the NEW code over thousands of random inputs and the answers must be identical.
function rng(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const j = (x: unknown) => JSON.stringify(x === undefined ? null : x, (_k, v) => (typeof v === 'number' && !isFinite(v) ? String(v) : v))
const pad = (n: number, w = 2) => String(n).padStart(w, '0')
// the OLD leave.ts / corrections.ts isDay and dow, written out here
const oldLeaveIsDay = (s: unknown): boolean => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)))
  return d.getUTCFullYear() === +s.slice(0, 4) && d.getUTCMonth() === +s.slice(5, 7) - 1 && d.getUTCDate() === +s.slice(8, 10)
}
const oldLeaveDow = (s: string) => new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 86400000 * 86400000).getUTCDay()

function randDayish(r: () => number): unknown {
  const x = r()
  if (x < 0.45) return `${pad(2020 + Math.floor(r() * 12), 4)}-${pad(1 + Math.floor(r() * 12))}-${pad(1 + Math.floor(r() * 31))}` // mostly real, some 30/31 of a short month
  if (x < 0.55) return `${pad(Math.floor(r() * 10000), 4)}-${pad(Math.floor(r() * 14))}-${pad(Math.floor(r() * 34))}` // any year incl. 0000-0099, month 0 and 13, day 0 and 33
  if (x < 0.62) return `${pad(Math.floor(r() * 300), 4)}-02-${pad(28 + Math.floor(r() * 3))}` // leap-year edges
  if (x < 0.7) return ['', ' ', '2026-1-5', '2026-12-5 ', ' 2026-12-05', '2026-12-05T00:00:00Z', '26-12-05', 'abcd-ef-gh', '2026/12/05', '٢٠٢٦-١٢-٠٥'][Math.floor(r() * 10)]
  if (x < 0.8) return [null, undefined, 20261205, NaN, {}, [], ['2026-12-05'], true][Math.floor(r() * 8)]
  return `2026-${pad(1 + Math.floor(r() * 12))}-${pad(1 + Math.floor(r() * 28))}`
}

describe('perf equivalence: date helpers', () => {
  it('isDay / dow (shifts, leave) equal the old code on 20000 random inputs, twice (cold and remembered)', () => {
    const r = rng(1)
    const inputs = Array.from({ length: 20000 }, () => randDayish(r))
    for (let pass = 0; pass < 2; pass++)
      for (const s of inputs) {
        expect(S.isDay(s)).toBe(OS.isDay(s))
        expect(S.dow(s)).toBe(OS.dow(s))
        expect(L.isDay(s)).toBe(oldLeaveIsDay(s))
        if (typeof s === 'string' && oldLeaveIsDay(s)) expect(L.dow(s)).toBe(oldLeaveDow(s))
        if (typeof s === 'string') expect(Object.is(L.dow(s), oldLeaveDow(s))).toBe(true)
      }
  })
  it('minOf equals the old one (including junk, which gives NaN)', () => {
    const r = rng(2)
    for (let i = 0; i < 5000; i++) {
      const t = r() < 0.7 ? `${pad(Math.floor(r() * 26))}:${pad(Math.floor(r() * 70))}` : ['', ':', '9:5', 'x:y', '12', '12:30:45', ' 09:00'][Math.floor(r() * 7)]
      expect(Object.is(S.minOf(t), OS.minOf(t))).toBe(true)
      expect(Object.is(S.minOf(t), OS.minOf(t))).toBe(true)
    }
  })
  it('the payroll day helpers and the month label equal the old ones', () => {
    const r = rng(3)
    for (let i = 0; i < 8000; i++) {
      const s = randDayish(r)
      expect(Object.is(P._payDayNum(s), OP._payDayNum(s))).toBe(true)
      expect(Object.is(P._payDow(s), OP._payDow(s))).toBe(true)
      const n = Math.floor(r() * 80) - 40
      expect(P._payAddDays(s, n)).toBe(OP._payAddDays(s, n))
      const cy = ['monthly', 'weekly', 'fortnightly', 'x'][Math.floor(r() * 4)]
      expect(j(P._payPeriodOf(cy, s))).toBe(j(OP._payPeriodOf(cy, s)))
    }
    for (let n = -400; n < 30000; n += 37) expect(P._payDayKey(n)).toBe(OP._payDayKey(n))
    for (const k of ['2026-12', '2026-01', '2025-02', '1999-07', '2026-13', '2026-00', 'x', '', null, undefined, '2026-12-05']) expect(P._payrollMonthLabel(k)).toBe(OP._payrollMonthLabel(k))
    for (let i = 0; i < 4000; i++) {
      const k = `${2015 + Math.floor(r() * 20)}-${pad(1 + Math.floor(r() * 12))}`
      expect(P._payrollMonthLabel(k)).toBe(OP._payrollMonthLabel(k))
    }
    expect(() => P._payrollMonthLabel(5 as never)).toThrow()
    expect(() => OP._payrollMonthLabel(5 as never)).toThrow()
  })
  it('pay periods for random days equal the old ones, all three cycles', () => {
    const r = rng(33)
    for (let i = 0; i < 6000; i++) {
      const s = `${2024 + Math.floor(r() * 4)}-${pad(1 + Math.floor(r() * 12))}-${pad(1 + Math.floor(r() * 28))}`
      for (const c of ['monthly', 'weekly', 'fortnightly']) expect(j(P._payPeriodOf(c, s))).toBe(j(OP._payPeriodOf(c, s)))
    }
  })
})

// ------------------------------------------------------------------------------------------------------------------------------------------------
const DEPTS = ['Stitching', 'Cutting', 'Office', 'Quality Check', 'Fulfilment', 'Store Room', 'Cleaning', ' stitching ', 'OFFICE', 'Unknown Dept', '', null, undefined]
const KEYS = ['cutting', 'stitching', 'quality_check', 'fulfilment', 'store_room', 'cleaning', 'office']
const holidays = [{ date: '2026-12-10', name: 'Test Holiday' }, { date: '2026-12-21', name: 'Another' }]
const BASE = { attendanceCountsFrom: '2026-12-01', workingDaysPerMonth: 26, defaultShiftStart: '09:00', defaultShiftEnd: '17:00', lateGraceMinutes: 30, lateCountBeforeAbsent: 3 }
const POLICIES: Record<string, Record<string, unknown>> = {
  off: BASE,
  templates: { ...BASE, shiftTemplatesActive: true, earlyLeaveDeductFrom: '2026-12-01', holidays },
  templatesFromMid: { ...BASE, shiftTemplatesActive: true, shiftTemplatesFrom: '2026-12-08', earlyLeaveDeductFrom: '2026-12-08', holidays, lateCountBeforeAbsent: 2 },
  otOn: { ...BASE, shiftTemplatesActive: true, earlyLeaveDeductFrom: '2026-12-01', holidays, overtimeActive: true, overtimeFrom: '2026-12-01', managerialExemptFromDeductions: true },
  leaveOn: { ...BASE, shiftTemplatesActive: true, earlyLeaveDeductFrom: '2026-12-01', holidays, leaveActive: true, leaveFrom: '2026-12-01', leaveAutoDeduct: false },
  leaveAuto: { ...BASE, shiftTemplatesActive: true, earlyLeaveDeductFrom: '2026-12-01', holidays, overtimeActive: true, overtimeFrom: '2026-12-01', leaveActive: true, leaveFrom: '2026-12-01', leaveDaysAnnual: 2, leaveDaysCasual: 1, leaveDaysSick: 3 },
}
function randRequests(r: () => number, ids: string[], days: string[]) {
  const out: Record<string, unknown>[] = []
  const n = Math.floor(r() * 10)
  for (let i = 0; i < n; i++) {
    const a = days[Math.floor(r() * days.length)],
      b = days[Math.floor(r() * days.length)]
    const dept = r() < 0.2
    const shift = r() < 0.15 ? 'custom' : r() < 0.05 ? 'night_owl' : KEYS[Math.floor(r() * KEYS.length)]
    out.push({
      _id: 'rq' + i, employeeId: ids[Math.floor(r() * ids.length)], ...(dept ? { scope: 'department', department: DEPTS[Math.floor(r() * 7)] } : {}), shift,
      ...(shift === 'custom' ? { customStart: r() < 0.9 ? '10:00' : 'bad', customEnd: '16:00', customLunch: Math.floor(r() * 90) } : {}),
      fromDate: a < b ? a : b, toDate: a < b ? b : a, status: r() < 0.8 ? 'approved' : 'waiting', decidedAt: Math.floor(r() * 400), createdAt: Math.floor(r() * 400),
    })
  }
  return out as unknown as S.ShiftRequest[]
}
function randEmps(r: () => number, n: number) {
  return Array.from({ length: n }, (_, i) => ({
    _id: 'E' + i, id: 'E' + i, name: 'P' + i, department: DEPTS[Math.floor(r() * DEPTS.length)], status: r() < 0.05 ? 'inactive' : 'active', k40UserId: r() < 0.08 ? '' : r() < 0.05 ? ' ' + (1000 + i) + ' ' : String(1000 + i),
    ...(r() < 0.12 ? { shiftStart: ['10:00', '08:30', 'x', ' 11:00 ', ''][Math.floor(r() * 5)] } : {}), ...(r() < 0.12 ? { shiftEnd: ['18:00', '16:30', 'y', ''][Math.floor(r() * 4)] } : {}),
    ...(r() < 0.5 ? { joinDate: r() < 0.3 ? '2026-12-02' : r() < 0.1 ? 'not a date' : `2026-1${Math.floor(r() * 3)}-${pad(1 + Math.floor(r() * 28))}` } : {}), paygrade: 'P' + (1 + Math.floor(r() * 5)),
  }))
}
const DAYS = Array.from({ length: 24 }, (_, i) => `2026-12-${pad(i + 1)}`)

describe('perf equivalence: resolveShift', () => {
  it('equals the old resolveShift for random people, days, policies and request lists (cold and remembered, caller edits do not leak)', () => {
    const r = rng(11)
    let checked = 0
    for (const [pk, raw] of Object.entries(POLICIES)) {
      const newPol = S.shiftPolicy(raw),
        oldPol = OS.shiftPolicy(raw)
      for (let round = 0; round < 6; round++) {
        const emps = randEmps(r, 40)
        const withReq = round % 2 === 1
        const reqs = withReq ? randRequests(r, emps.map((e) => e._id), DAYS) : round === 4 ? [] : null
        for (let pass = 0; pass < 2; pass++)
          for (const e of emps)
            for (const d of [...DAYS, 'bad', '2026-02-30']) {
              const a = S.resolveShift(e, d, newPol, reqs)
              const b = OS.resolveShift(e, d, oldPol, reqs)
              expect(j(a), pk + ' ' + e._id + ' ' + d).toBe(j(b))
              ;(a as { start: string }).start = 'HACKED' // a caller changing its copy must not change later answers
              checked++
            }
        // also through the raw (un-normalised) policy path
        for (const e of emps.slice(0, 5)) expect(j(S.resolveShift(e, DAYS[3], raw, reqs))).toBe(j(OS.resolveShift(e, DAYS[3], raw, reqs)))
        for (const e of emps.slice(0, 10))
          for (const d of DAYS) {
            expect(S.lateCutoff(e, d, newPol, reqs)).toBe(OS.lateCutoff(e, d, oldPol, reqs))
            expect(S.isLatePunch({ time: '09:45' }, e, d, newPol, reqs)).toBe(OS.isLatePunch({ time: '09:45' }, e, d, oldPol, reqs))
          }
      }
    }
    expect(checked).toBeGreaterThan(5000)
  })
})

// ------------------------------------------------------------------------------------------------------------------------------------------------
function randData(r: () => number, emps: { k40UserId: string }[], days: string[]) {
  const times = ['00:05', '08:50', '09:00', '09:31', '10:05', '10:31', '23:55', '09:15']
  const outs = ['03:50', '08:10', '12:00', '17:00', '18:30', '18:59', '19:20', '20:45', '21:30']
  const data: Record<string, Record<string, Record<string, unknown>> | null> = {}
  for (const d of days) {
    if (r() < 0.05) {
      data[d] = null
      continue
    }
    const day: Record<string, Record<string, unknown>> = {}
    for (const e of emps) {
      const k = String(e.k40UserId).trim()
      if (!k || r() < 0.2) continue
      const first = times[Math.floor(r() * times.length)]
      const m: Record<string, unknown> = { p0: { time: first, type: 'in', timestamp: d + 'T' + first + ':00', userId: k } }
      if (r() > 0.4) {
        const o = outs[Math.floor(r() * outs.length)]
        m.p1 = { time: o, type: r() > 0.9 ? 'in' : 'out', timestamp: d + 'T' + o + ':01', userId: k }
        if (r() > 0.75) m.p2 = { time: '13:00', type: 'in', timestamp: d + 'T13:00:02', userId: k }
      }
      day[k] = m
    }
    data[d] = Object.keys(day).length ? day : null
  }
  return data
}
function randRangeInput(seed: number, pk: string) {
  const r = rng(seed)
  const emps = randEmps(r, 35 + Math.floor(r() * 30))
  const ids = emps.map((e) => e._id)
  const data = randData(r, emps, DAYS)
  const corrMap: Record<string, unknown> = {}
  for (let i = 0; i < 6; i++) {
    const e = emps[Math.floor(r() * emps.length)],
      d = DAYS[Math.floor(r() * DAYS.length)]
    corrMap[e._id + '|' + d] = r() < 0.5
      ? { employeeId: e._id, date: d, type: 'add_punch', ops: [{ action: 'add', from: '', time: '17:00', punchType: 'out' }], dayStatus: 'none', status: 'active', reason: 'x' }
      : { employeeId: e._id, date: d, type: r() < 0.5 ? 'day_present' : 'day_unpaid', ops: [], dayStatus: r() < 0.5 ? 'present' : 'unpaid', status: 'active', reason: 'x' }
  }
  const leave: Record<string, Record<string, unknown>> = {}
  for (let i = 0; i < 8; i++) {
    const e = ids[Math.floor(r() * ids.length)]
    ;(leave[e] = leave[e] || {})[DAYS[Math.floor(r() * DAYS.length)]] = { type: ['annual', 'casual', 'sick'][Math.floor(r() * 3)], paid: true, half: r() < 0.3 }
  }
  const excuses: Record<string, unknown> = {}
  for (let i = 0; i < 10; i++) excuses[ids[Math.floor(r() * ids.length)] + '|' + DAYS[Math.floor(r() * DAYS.length)] + '|' + (r() < 0.5 ? 'early' : 'missingOut')] = { reason: 'machine_fault' }
  const start = DAYS[Math.floor(r() * 6)],
    end = DAYS[12 + Math.floor(r() * 12)]
  return { employees: emps, policies: POLICIES[pk], data, failed: r() < 0.2 ? [DAYS[5]] : [], corrMap: r() < 0.7 ? corrMap : {}, leave, excuses, shiftRequests: r() < 0.7 ? randRequests(r, ids, DAYS) : [], startDay: start, endDay: end, today: DAYS[Math.floor(15 + r() * 8)], collectAbsences: r() < 0.3 } as unknown as A.RangeInput
}

describe('perf equivalence: computeRange', () => {
  it('equals the old computeRange field by field on random months (6 policies x 14 feeds, each run twice)', () => {
    let people = 0
    for (const pk of Object.keys(POLICIES))
      for (let seed = 1; seed <= 14; seed++) {
        const inp = randRangeInput(seed * 97 + pk.length, pk)
        const old = OA.computeRange(inp as never)
        for (let pass = 0; pass < 2; pass++) expect(j(A.computeRange(inp)), pk + ' ' + seed + ' pass ' + pass).toBe(j(old))
        people += inp.employees.length
      }
    expect(people).toBeGreaterThan(2500)
  })
  it('the report spans (tallySpan / spanFacts / noPunchDaysOf) equal a direct old computeRange, and asking again gives the same', () => {
    const inp = randRangeInput(5, 'leaveAuto')
    const base = { ...inp } as Record<string, unknown>
    delete base.startDay
    delete base.endDay
    const env = { people: [], policies: inp.policies, input: base, approvals: {}, approvalsUnread: false, today: inp.today } as unknown as R.Env
    for (const [s, e] of [[DAYS[0], DAYS[10]], [DAYS[3], DAYS[20]], [DAYS[0], DAYS[10]], [DAYS[11], DAYS[11]], [DAYS[20], DAYS[2]]]) {
      const old = s <= e ? OA.computeRange({ ...base, startDay: s, endDay: e } as never) : null
      expect(j(R.tallySpan(env, { start: s, end: e }))).toBe(j(old ? old.byEmp : {}))
      if (!old) continue
      const f = R.spanFacts(env, { start: s, end: e })
      expect(f).toEqual({ noPunchDays: old.noPunchDays, failedDays: old.failedDays, correctionsUnread: !!old.correctionsUnread, leaveUnread: !!old.leaveUnread, excusesUnread: !!old.excusesUnread })
      const counted = new Set(old.days)
      expect([...R.noPunchDaysOf(env, { start: s, end: e })].sort()).toEqual([...new Set([...old.noPunchDays, ...old.failedDays, ...A.rangeDays(s, e).filter((d) => !counted.has(d))])].sort())
    }
    // a reloaded feed is a new object: its answers are not taken from the old one's
    const base2 = { ...base, data: {} }
    const env2 = { ...env, input: base2 } as R.Env
    expect(j(R.tallySpan(env2, { start: DAYS[0], end: DAYS[10] }))).toBe(j(OA.computeRange({ ...base2, startDay: DAYS[0], endDay: DAYS[10] } as never).byEmp))
  })
})

describe('perf equivalence: every report', () => {
  it('rowsFor of every period report equals the old reports.ts on random feeds, twice (the second time from the remembered spans), for several spans and filters', () => {
    let rows = 0
    for (const pk of ['templates', 'otOn', 'leaveAuto', 'off']) {
      const inp = randRangeInput(31 + pk.length, pk)
      const base = { ...inp } as Record<string, unknown>
      delete base.startDay
      delete base.endDay
      const emps = inp.employees as unknown as Record<string, unknown>[]
      const leaveRows = emps.slice(0, 6).map((e, i) => ({ _id: 'L' + i, employeeId: e._id, employeeName: 'x', employeeUsername: 'x', type: ['annual', 'casual', 'sick'][i % 3], from: DAYS[2 + i], to: DAYS[2 + i], dates: [DAYS[2 + i]], halfDay: i % 2 === 0, status: i % 4 === 3 ? 'pending' : 'approved', createdAt: 1, rev: 1 }))
      const leave = { rows: leaveRows, unread: false, auto: { absences: Object.fromEntries(emps.slice(0, 8).map((e) => [e._id, [{ d: DAYS[3], n: 1 }, { d: DAYS[9], n: 0.5 }]])), adjustments: [] } }
      const mk = (people: unknown, pol: unknown) => ({ people, policies: pol, input: base, approvals: {}, approvalsUnread: false, today: inp.today, leave }) as unknown as R.Env
      const newEnv = mk(R.peopleOf(emps as never), inp.policies)
      const oldEnv = mk(OR.peopleOf(emps as never), inp.policies)
      for (const span of [{ start: DAYS[0], end: DAYS[9] }, { start: DAYS[3], end: DAYS[18] }, { start: DAYS[10], end: DAYS[10] }]) {
        for (const f of [{ dept: '', grade: '', q: '' }, { dept: 'Stitching', grade: '', q: '' }, { dept: '', grade: '3-5', q: '' }]) {
          for (const def of R.REPORTS) {
            const od = OR.findReport(def.id)!
            for (let pass = 0; pass < 2; pass++) {
              const a = R.rowsFor(def, newEnv, span, f)
              const b = OR.rowsFor(od, oldEnv as never, span, f)
              expect(j(a), pk + ' ' + def.id + ' ' + span.start + ' pass ' + pass).toBe(j(b))
              if (pass === 0) rows += a.length
            }
            if (typeof def.note === 'function') expect(def.note(newEnv)).toBe((od.note as (e: unknown) => string)(oldEnv as never))
          }
        }
      }
    }
    expect(rows).toBeGreaterThan(500)
  })
})

describe('perf equivalence: overtime days do not depend on the leave year', () => {
  it('otDays of every person are the same with and without the leave-year walk (what loadMonth({ leaveYear: false }) leaves out)', () => {
    let withOt = 0
    for (let seed = 1; seed <= 12; seed++) {
      const inp = { ...randRangeInput(seed * 13, 'leaveAuto'), startDay: DAYS[8], endDay: DAYS[21], today: DAYS[23] } as A.RangeInput
      const withAuto = A.computeRange({ ...inp, auto: { rows: [], adjustments: [], from: DAYS[0] } })
      const without = A.computeRange(inp)
      for (const e of inp.employees) {
        expect(j(withAuto.byEmp[e._id].otDays), e._id).toBe(j(without.byEmp[e._id].otDays))
        withOt += (without.byEmp[e._id].otDays || []).length
      }
    }
    expect(withOt).toBeGreaterThan(50)
  })
})

describe('perf equivalence: excusedOf', () => {
  it('equals the old excusedOf for no map, an empty map and random maps', () => {
    const r = rng(5)
    for (const map of [null, {}, { 'E1|2026-12-02|early': { reason: 'x' }, 'E2|2026-12-03|missingOut': { reason: 'y' }, 'E3|2026-12-04|early': 0 }] as never[])
      for (let i = 0; i < 300; i++) {
        const id = ['E1', 'E2', 'E3', 'E4', 5, ''][Math.floor(r() * 6)] as string
        const d = DAYS[Math.floor(r() * 4)]
        expect(S.excusedOf(map, id, d)).toEqual(OS.excusedOf(map, id, d))
      }
  })
})

describe('perf equivalence: a policy swapped on the same env', () => {
  it('the leave and overtime reports follow a replaced policy object (the cleaned policy is not kept per env)', () => {
    const inp = randRangeInput(3, 'leaveAuto')
    const base = { ...inp } as Record<string, unknown>
    delete base.startDay
    delete base.endDay
    const emps = inp.employees as unknown as Record<string, unknown>[]
    const leave = { rows: [{ _id: 'u', employeeId: emps[2]._id, employeeName: 'x', employeeUsername: 'x', type: 'sick', from: '2026-03-02', to: '2026-03-03', dates: ['2026-03-02', '2026-03-03'], halfDay: false, status: 'approved', createdAt: 1, rev: 1 }], unread: false }
    const mk = (peopleOf: (e: never) => unknown) => ({ people: peopleOf(emps as never), policies: inp.policies, input: base, approvals: {}, approvalsUnread: false, today: inp.today, leave }) as unknown as R.Env
    const e1 = mk(R.peopleOf as never),
      e0 = mk(OR.peopleOf as never)
    const span = { start: DAYS[0], end: DAYS[9] }
    for (const pol of [inp.policies, { ...(inp.policies as object), leaveYearStart: '04-01', leaveDaysSick: 9 }, { ...(inp.policies as object), leaveYearStart: '01-01', leaveDaysSick: 2, overtimeActive: false, lateCountBeforeAbsent: 1 }, inp.policies]) {
      e1.policies = pol
      e0.policies = pol
      for (const id of ['leave', 'ot', 'late']) expect(j(R.rowsFor(R.findReport(id)!, e1, span, { dept: '', grade: '', q: '' }))).toBe(j(OR.rowsFor(OR.findReport(id)!, e0 as never, span, { dept: '', grade: '', q: '' })))
    }
  })
})

describe('perf equivalence: countsOn', () => {
  it('countsOn and countsOnFor give the old answers for every policy, kind and a mix of good and bad days', () => {
    const r = rng(21)
    const kinds: CountKind[] = ['attendance', 'late', 'early', 'overtime', 'leave']
    for (const raw of [...Object.values(POLICIES), {}, null, undefined, { attendanceCountsFrom: 'junk' }])
      for (let i = 0; i < 400; i++) {
        const d = r() < 0.7 ? DAYS[Math.floor(r() * DAYS.length)] : (randDayish(r) as string)
        const k = kinds[Math.floor(r() * kinds.length)]
        expect(countsOn(raw, d, k)).toBe(OPS.countsOn(raw, d, k))
        expect(countsOnFor(raw)(d, k)).toBe(OPS.countsOn(raw, d, k))
      }
  })
})

describe('perf equivalence: placeholder join date', () => {
  it('one seed for the list gives the same answer as finding it again for every person', () => {
    const r = rng(7)
    for (let round = 0; round < 40; round++) {
      const emps = randEmps(r, 5 + Math.floor(r() * 60)).map((e) => ({ ...e, joinDate: r() < 0.5 ? '2026-12-02' : r() < 0.2 ? undefined : `2026-0${1 + Math.floor(r() * 9)}-0${1 + Math.floor(r() * 9)}` }))
      const seed = E.provisionalJoinDateValue(emps)
      for (const e of emps) expect(E.isProvisionalJoinDate(e, seed, emps)).toBe(E.isProvisionalJoinDate(e, undefined, emps))
    }
  })
  it('corrections.applyDay equals the old one on random corrections, for days with and without a correction and for odd day text', () => {
    const r = rng(9)
    const emps = randEmps(r, 30)
    const data = randData(r, emps, DAYS)
    for (let round = 0; round < 12; round++) {
      const rows: Record<string, unknown>[] = []
      for (let i = 0; i < Math.floor(r() * 12); i++) {
        const e = emps[Math.floor(r() * emps.length)]
        rows.push({ employeeId: e._id, date: DAYS[Math.floor(r() * DAYS.length)], type: ['add_punch', 'day_present', 'day_unpaid', 'fix_time'][Math.floor(r() * 4)], ops: [{ action: 'add', from: '', time: '17:00', punchType: 'out' }], dayStatus: ['none', 'present', 'unpaid'][Math.floor(r() * 3)], status: r() < 0.85 ? 'active' : 'void', reason: 'x' })
      }
      const m = C.map(rows as never)
      const om = OC.map(rows as never)
      expect(j(m)).toBe(j(om))
      for (const d of [...DAYS, 'x', '', '2026-12-02|x']) {
        expect(j(C.applyDay((data[d] ?? null) as never, d, m as never, emps))).toBe(j(OC.applyDay((data[d] ?? null) as never, d, om as never, emps)))
      }
      expect(j(C.applyDay(null, DAYS[1], m as never, emps))).toBe(j(OC.applyDay(null, DAYS[1], om as never, emps)))
      expect(j(C.applyDay(null, DAYS[1], null, emps))).toBe(j(OC.applyDay(null, DAYS[1], null, emps)))
    }
  })
})
