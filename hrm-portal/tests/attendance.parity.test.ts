import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import * as A from '@/logic/attendance'
import * as C from '@/logic/corrections'
import * as S from '@/logic/shifts'
import { autoFromDay, leavePolicy } from '@/logic/leave'

// The ORIGINAL js/hrm.js `_computeAttendanceRange` (loaded through the main app's own test harness, over its in-memory Firestore + RTDB) against the
// pure port `computeRange`, on the same synthetic month: Sundays, a public holiday, midnight punches, split punches, missing punch-outs, corrections of
// every type, approved leave (full and half), leave rules v2 (what an absence with no request comes off, reversals, a window that starts before the range), excuses, joiners, people with no K40 id, an unreadable day.
const req = createRequire(resolve(__dirname, '../../tests/harness.js'))
const { loadApp } = req('./harness.js')
const { makeDb, makeRtdb, fixedDate } = req('./hrm-fake-db.js')
const j = (x: unknown) => JSON.parse(JSON.stringify(x === undefined ? null : x))
const NOW = Date.UTC(2026, 11, 17, 8, 0, 0)
const OWNER = { uid: 'u1', name: 'Owner One', u: 'afnan', role: 'owner', email: 'afnan@groovy.op' }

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
const EMP = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  _id: id, id, name, username: id, designation: 'Tester', department: 'Stitching', paygrade: 'L1', basicSalary: 26000, status: 'active', k40UserId: '', advanceBalance: 0, loanMonthlyDeduction: 0, ...extra,
})
const EMPS = [
  EMP('a', 'Aa', { k40UserId: '101' }),
  EMP('b', 'Bb', { k40UserId: '102', department: 'Office', paygrade: 'P3', joinDate: '2026-12-08' }),
  EMP('c', 'Cc', { k40UserId: '103', department: 'Cutting', shiftStart: '10:00', shiftEnd: '18:00' }),
  EMP('d', 'Dd', { k40UserId: ' 104 ', payType: 'piece' }),
  EMP('e', 'Ee'), // no K40
  EMP('f', 'Ff', { k40UserId: '106', status: 'inactive' }),
  EMP('g', 'Gg', { k40UserId: '107', joinDate: '2026-12-01' }), EMP('h', 'Hh', { k40UserId: '108', joinDate: '2026-12-01' }), EMP('i', 'Ii', { k40UserId: '109', joinDate: '2026-12-01' }),
  EMP('k', 'Kk', { k40UserId: '110', joinDate: '2026-12-01' }), EMP('l', 'Ll', { k40UserId: '111', joinDate: '2026-12-01' }), // 5 share a join date = provisional
  EMP('m', 'Mm', { k40UserId: '112', department: 'Stitching', paygrade: 'P4', joinDate: 'not a date' }),
]
const DAYS: string[] = []
for (let d = 1; d <= 16; d++) DAYS.push('2026-12-' + String(d).padStart(2, '0'))
function makeData(seed: number) {
  const r = rng(seed)
  const times = ['00:05', '08:50', '09:00', '09:31', '10:05', '10:31', '23:55']
  const outs = ['03:50', '08:10', '12:00', '17:00', '18:30', '18:59', '19:20', '20:45']
  const data: Record<string, Record<string, Record<string, any>> | null> = {}
  for (const d of DAYS) {
    if (d === '2026-12-12') { data[d] = null; continue }
    const day: Record<string, Record<string, any>> = {}
    for (const k of ['101', '102', '103', '104', '106', '107', '108', '109', '110', '111', '112', '999']) {
      const x = r()
      if (x < 0.2) continue
      const first = times[Math.floor(r() * times.length)]
      const m: Record<string, any> = { p0: { time: first, type: 'in', timestamp: d + 'T' + first + ':00', userId: k } }
      if (x > 0.45) {
        const o = outs[Math.floor(r() * outs.length)]
        m.p1 = { time: o, type: x > 0.9 ? 'in' : 'out', timestamp: d + 'T' + o + ':01', userId: k }
        if (x > 0.7) m.p2 = { time: '13:00', type: 'in', timestamp: d + 'T13:00:02', userId: k }
      }
      day[k] = m
    }
    data[d] = Object.keys(day).length ? day : null
  }
  return data
}
// The portal judges early leave and missing punch-out by its own rules (exit rule and early-leave cap, tested in shifts.parity.test.ts), so those tally fields are
// left out when the two engines are compared; everything else (lates, absences, leave, corrections, overtime) must still be identical.
const JUDGED = ['early', 'earlyExcused', 'earlyDed', 'earlyDays', 'missingOut', 'missingOutExcused', 'missingOutDed', 'missingOutDays']
const sameRules = (byEmp: any) => Object.fromEntries(Object.entries(j(byEmp) || {}).map(([k, v]: [string, any]) => [k, Object.fromEntries(Object.entries(v || {}).filter(([f]) => !JUDGED.includes(f)))]))
const R = 'The machine was down all morning today.'
const CORRS = [
  { employeeId: 'a', date: '2026-12-02', type: 'add_punch', ops: [{ action: 'add', from: '', time: '17:00', punchType: 'out' }], dayStatus: 'none' },
  { employeeId: 'a', date: '2026-12-03', type: 'day_present', ops: [], dayStatus: 'present' },
  { employeeId: 'c', date: '2026-12-04', type: 'day_unpaid', ops: [], dayStatus: 'unpaid' },
  { employeeId: 'c', date: '2026-12-05', type: 'day_present', ops: [{ action: 'add', from: '', time: '10:00', punchType: 'in' }, { action: 'add', from: '', time: '18:00', punchType: 'out' }], dayStatus: 'present' },
  { employeeId: 'b', date: '2026-12-10', type: 'fix_time', ops: [{ action: 'replace', from: '09:31', time: '09:01', punchType: 'in' }], dayStatus: 'none' },
  { employeeId: 'a', date: '2026-12-09', type: 'day_unpaid', ops: [], dayStatus: 'unpaid', status: 'void' },
].map((c) => ({ reason: R, status: 'active', by: 'afnan', byName: 'Owner One', at: 1, edits: [], employeeName: c.employeeId, ...c }))
const LEAVES = [
  { employeeId: 'a', type: 'annual', dates: ['2026-12-07', '2026-12-08'], halfDay: false, status: 'approved', from: '2026-12-07' },
  { employeeId: 'c', type: 'annual', dates: ['2026-12-09'], halfDay: false, status: 'approved', from: '2026-12-09' },
  { employeeId: 'c', type: 'casual', dates: ['2026-12-11'], halfDay: true, status: 'approved', from: '2026-12-11' },
  { employeeId: 'a', type: 'casual', dates: ['2026-12-10'], halfDay: true, status: 'approved', from: '2026-12-10' }, // a half day on a public holiday of the policies that list it
  { employeeId: 'm', type: 'sick', dates: ['2026-12-14', '2026-12-15'], halfDay: false, status: 'pending', from: '2026-12-14' },
  { employeeId: 'g', type: 'sick', dates: ['2026-12-14'], halfDay: false, status: 'approved', from: '2026-12-14' },
]
// reversals (leave_adjustments): the day goes back on the type it came off; a reversal for a day that was no absence changes nothing
const ADJ = [
  { employeeId: 'a', date: '2026-12-02', type: 'annual', days: 1, reason: 'approved on the paper register', by: 'mustafa', createdAt: 5 },
  { employeeId: 'a', date: '2026-12-03', type: 'annual', days: 1, reason: 'approved on the paper register', by: 'mustafa', createdAt: 5 },
  { employeeId: 'c', date: '2026-12-11', type: 'annual', days: 1, reason: 'approved on the paper register', by: 'afnan', createdAt: 5 },
  { employeeId: 'g', date: '2026-12-09', type: 'casual', days: 1, reason: 'approved on the paper register', by: 'afnan', createdAt: 5 },
  { employeeId: 'a', date: '2026-12-12', type: 'annual', days: 1, reason: 'the machine feed was empty that day, approved on the paper register', by: 'mustafa', createdAt: 5 }, // nobody has data on the 12th: every tracked person is absent
  { employeeId: 'h', date: '2026-12-12', type: 'annual', days: 1, reason: 'the machine feed was empty that day, approved on the paper register', by: 'mustafa', createdAt: 5 },
  { employeeId: 'm', date: '2026-12-13', type: 'annual', days: 1, reason: 'a Sunday: no absence to reverse', by: 'afnan', createdAt: 5 },
]
const EXCUSES = [{ employeeId: 'a', date: '2026-12-02', kind: 'missingOut', reason: 'machine_fault' }, { employeeId: 'c', date: '2026-12-08', kind: 'early', reason: 'genuine_mistake' }]
const holidays = [{ date: '2026-12-10', name: 'Test Holiday' }]
const BASE = { attendanceCountsFrom: '2026-12-01', workingDaysPerMonth: 26, defaultShiftStart: '09:00', defaultShiftEnd: '17:00', lateGraceMinutes: 30, lateCountBeforeAbsent: 3 }
const POLICIES: Record<string, unknown> = {
  off: BASE,
  templates: { ...BASE, shiftTemplatesActive: true, earlyLeaveDeductFrom: '2026-12-01', holidays },
  templatesFromMid: { ...BASE, shiftTemplatesActive: true, shiftTemplatesFrom: '2026-12-08', earlyLeaveDeductFrom: '2026-12-08', holidays, lateCountBeforeAbsent: 2 },
  otOn: { ...BASE, shiftTemplatesActive: true, earlyLeaveDeductFrom: '2026-12-01', holidays, overtimeActive: true, overtimeFrom: '2026-12-01', managerialExemptFromDeductions: true },
  // leave on with auto-deduct OFF: approved leave only (the behaviour before leave rules v2)
  leaveOn: { ...BASE, shiftTemplatesActive: true, earlyLeaveDeductFrom: '2026-12-01', holidays, leaveActive: true, leaveFrom: '2026-12-01', leaveAutoDeduct: false },
  leaveOnTemplatesOff: { ...BASE, leaveActive: true, leaveFrom: '2026-12-08', leaveAutoDeduct: false },
  // leave rules v2: an absence with no request comes off Annual, then Casual (small allowances so both run out inside the month)
  leaveAuto: { ...BASE, shiftTemplatesActive: true, earlyLeaveDeductFrom: '2026-12-01', holidays, leaveActive: true, leaveFrom: '2026-12-01', leaveDaysAnnual: 2, leaveDaysCasual: 1, leaveDaysSick: 3 },
  leaveAutoTemplatesOff: { ...BASE, leaveActive: true, leaveFrom: '2026-12-08', leaveDaysAnnual: 3, leaveDaysCasual: 2, leaveDaysSick: 3, leaveHalfDayValue: 1 },
  // leave opened before the range: the days from 20 Nov to 30 Nov (nobody punched in the dummy feed) use the allowance first
  leaveAutoEarly: { ...BASE, shiftTemplatesActive: true, earlyLeaveDeductFrom: '2026-12-01', holidays, leaveActive: true, leaveFrom: '2026-11-25', leaveDaysAnnual: 4, leaveDaysCasual: 3, leaveDaysSick: 3 },
}

// Shift requests (22 Dec 2026 design): every kind of request, so both engines see the same days. `decidedAt` decides an overlap (the later one wins).
const sr = (id: string, employeeId: string, shift: string, fromDate: string, toDate: string, extra: Record<string, unknown> = {}) => ({ _id: id, employeeId, shift, fromDate, toDate, reason: 'covering the desk', status: 'approved', requestedBy: 'mustafa', createdAt: 100, decidedBy: 'afnan', decidedAt: 200, decisionNote: '', ...extra })
const REQUESTS = [
  sr('r1', 'a', 'office', '2026-12-02', '2026-12-04'),
  sr('r2', 'a', 'cutting', '2026-12-03', '2026-12-05', { decidedAt: 300 }), // overlaps r1 on the 3rd and 4th: decided later, so it wins there
  sr('r3', 'c', 'stitching', '2026-12-01', '2026-12-01'), // the first day of the range
  sr('r4', 'c', 'stitching', '2026-12-16', '2026-12-16'), // the last day of the range
  sr('r5', 'c', 'office', '2026-12-07', '2026-12-09', { status: 'waiting' }),
  sr('r6', 'c', 'office', '2026-12-07', '2026-12-09', { status: 'rejected' }),
  sr('r7', 'c', 'office', '2026-12-07', '2026-12-09', { status: 'cancelled' }),
  sr('r8', 'm', 'night_owl', '2026-12-10', '2026-12-12'), // an unknown shift key: ignored
  sr('r9', 'g', 'cutting', '2026-12-06', '2026-12-06'), // a Sunday
  sr('r10', 'g', 'cutting', '2026-12-10', '2026-12-10'), // a public holiday in the policies that list it
  sr('r11', 'a', 'office', '2026-11-28', '2026-12-01'), // starts before the range and ends inside it
  sr('r12', 'h', 'fulfilment', '2026-12-15', '2026-12-20'), // starts inside the range and ends after it
  sr('r13', 'i', 'quality_check', '2026-12-08', '2026-12-12', { toDate: '2026-12-07' }), // a bad range (to before from): ignored
]
const inRange = (r: { fromDate: string; toDate: string }) => r.fromDate <= '2026-12-16' && r.toDate >= '2026-12-01'

async function run(policyKey: string, seed: number, o: { corr?: boolean; unreadDay?: string; unreadCorr?: boolean; requests?: typeof REQUESTS; srFail?: 'unread' | 'denied' } = {}) {
  const policies = POLICIES[policyKey]
  const data = makeData(seed)
  const seedDocs: Record<string, any> = { 'hrm_policies/main': j(policies) }
  EMPS.forEach((e) => (seedDocs['employees/' + e._id] = j(e)))
  if (o.corr !== false) CORRS.forEach((c) => (seedDocs['attendance_corrections/' + c.employeeId + '_' + c.date] = j(c)))
  LEAVES.forEach((l, i) => (seedDocs['leave_requests/L' + i] = j(l)))
  ADJ.forEach((x) => (seedDocs['leave_adjustments/' + x.employeeId + '_' + x.date] = j(x)))
  EXCUSES.forEach((x) => (seedDocs['attendance_excuses/' + x.employeeId + '_' + x.date + '_' + x.kind] = j({ by: 'mustafa', byName: 'M', at: 1, employeeName: 'x', ...x })))
  ;(o.requests || []).forEach((r) => (seedDocs['shift_requests/' + r._id] = j(r)))
  const db = makeDb(seedDocs, {})
  if (o.unreadCorr) db.fail.getDocs = 'boom'
  if (o.srFail === 'unread') db.fail.getDocs = (path: string) => (path === 'shift_requests' ? new Error('network down') : null)
  if (o.srFail === 'denied') db.fail.getDocs = (path: string) => (path === 'shift_requests' ? Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }) : null)
  const rt = makeRtdb(JSON.parse(JSON.stringify(data)), { failDays: o.unreadDay ? [o.unreadDay] : [] })
  const globals = Object.assign({}, db.api, { rtdb: rt.rtdb, rtdbRef: rt.rtdbRef, rtdbGet: rt.rtdbGet }, {
    Date: fixedDate(NOW), console: { log() {}, warn() {}, error() {}, info() {} }, hrmPolicies: policies, allEmployees: j(EMPS), allPayrollRuns: [], allPayslips: [], allLoans: [], allAdvances: [], allIncrementLogs: [], allPolicyChanges: [],
    monthlyAttendanceCache: {}, payrollDataLoaded: true, hrmDataLoaded: true, hrmS4DataLoaded: true, _icon: () => '', auth: { currentUser: null }, attendanceDate: '2026-12-08', attendanceMonth: '2026-12',
  })
  const app = loadApp({ files: ['js/hrm.js', 'js/hrm-shifts.js', 'js/hrm-corrections.js', 'js/hrm-leave.js'], session: OWNER, currentPage: 'hrm-payroll', globals })
  const orig = await app.ctx._computeAttendanceRange('2026-12-01', '2026-12-16', { today: '2026-12-17' })
  const failed = o.unreadDay ? [o.unreadDay] : []
  const corrRows = o.corr === false ? [] : CORRS.map((c) => ({ ...c, _id: c.employeeId + '_' + c.date }))
  const mine = A.computeRange({
    employees: j(EMPS), policies, data: data as any, failed, startDay: '2026-12-01', endDay: '2026-12-16', today: '2026-12-17',
    corrMap: C.map(corrRows), corrUnread: !!o.unreadCorr, leave: A.leaveMap(LEAVES.map((l, i) => ({ ...l, _id: 'L' + i }))), leaveUnread: false,
    excuses: S.excuseMap(EXCUSES), excusesUnread: false,
    // leave rules v2: the whole leave year's requests and the reversals (what the store reads when auto-deduction is in force)
    auto: { rows: LEAVES.map((l, i) => ({ ...l, _id: 'L' + i })) as any, adjustments: ADJ as any, from: autoFromDay(leavePolicy(policies as any), '2026-12-17') },
    // what the portal's store hands over: the APPROVED requests that touch the range; a failure other than a server refusal is unread, a refusal means none exist
    shiftRequests: o.srFail ? [] : (o.requests || []).filter((r) => r.status === 'approved' && inRange(r)), shiftRequestsUnread: o.srFail === 'unread',
  })
  return { orig, mine }
}

describe('computeRange equals the original _computeAttendanceRange', () => {
  for (const pk of Object.keys(POLICIES))
    for (const seed of [1, 2, 3, 4])
      it(`${pk} seed ${seed}`, async () => {
        const { orig, mine } = await run(pk, seed)
        expect(sameRules(mine.byEmp)).toEqual(sameRules(orig.byEmp))
        expect(mine.noPunchDays).toEqual(orig.noPunchDays)
        expect(mine.failedDays).toEqual(orig.failedDays)
        expect(mine.days).toEqual(orig.days)
        expect(mine.trackedCount).toBe(orig.trackedCount)
        expect(!!mine.excusesUnread).toBe(!!orig.excusesUnread)
        expect(mine.endDay).toBe(orig.endDay)
      })
  it('the scenario is not vacuous: corrections, leave, early and missing-out all show up', async () => {
    const { orig } = await run('leaveOn', 1)
    const a = orig.byEmp.a, c = orig.byEmp.c
    expect(a.corrDays.length).toBeGreaterThan(0)
    expect(a.leaveDays?.length).toBeGreaterThan(0)
    expect(Object.values(orig.byEmp).some((x: any) => (x.leavePaid || 0) > 0)).toBe(true)
    expect(c.corrDays.length).toBeGreaterThan(0)
    expect(Object.values(orig.byEmp).some((x: any) => x.late > 0)).toBe(true)
    expect(Object.values(orig.byEmp).some((x: any) => x.absent > 0)).toBe(true)
    expect(Object.values(orig.byEmp).some((x: any) => x.missingOut > 0 || x.earlyExcused > 0 || x.missingOutExcused > 0)).toBe(true)
  })
  it('leave rules v2 is not vacuous: days come off Annual then Casual, some are cut, some reversed, and none of it exists with auto-deduct off', async () => {
    for (const pk of ['leaveAuto', 'leaveAutoEarly']) {
      const { orig } = await run(pk, 1)
      const all = Object.values(orig.byEmp) as any[]
      expect(all.some((x) => x.leaveAuto > 0), pk).toBe(true)
      expect(all.some((x) => (x.autoCut || []).length > 0), pk).toBe(true)
      expect(all.some((x) => (x.leaveDays || []).some((d: any) => d.auto && d.t === 'casual')), pk).toBe(true)
    }
    expect(((await run('leaveAuto', 1)).orig.byEmp.a.autoReversed || []).length).toBeGreaterThan(0)
    for (const x of Object.values((await run('leaveOn', 1)).orig.byEmp) as any[]) {
      expect(x.leaveAuto).toBeUndefined()
      expect(x.autoCut).toBeUndefined()
      expect(x.autoReversed).toBeUndefined()
    }
  })
  it('with no corrections', async () => {
    const { orig, mine } = await run('templates', 7, { corr: false })
    expect(sameRules(mine.byEmp)).toEqual(sameRules(orig.byEmp))
  })
  it('an unreadable day is reported as failed, not as a day nobody punched', async () => {
    const { orig, mine } = await run('templates', 5, { unreadDay: '2026-12-09' })
    expect(mine.failedDays).toEqual(orig.failedDays)
    expect(mine.failedDays).toContain('2026-12-09')
    expect(mine.noPunchDays).toEqual(orig.noPunchDays)
  })
  it('an unread corrections read fails closed (every day unread)', async () => {
    const { orig, mine } = await run('templates', 5, { unreadCorr: true })
    expect(!!mine.correctionsUnread).toBe(!!orig.correctionsUnread)
    expect(mine.failedDays).toEqual(orig.failedDays)
  })
})

describe('shift requests: computeRange equals the original with approved requests changing a person\u2019s shift', () => {
  for (const pk of Object.keys(POLICIES))
    for (const seed of [1, 2, 3])
      it(`${pk} seed ${seed}`, async () => {
        const { orig, mine } = await run(pk, seed, { requests: REQUESTS })
        expect(sameRules(mine.byEmp)).toEqual(sameRules(orig.byEmp))
        expect(mine.failedDays).toEqual(orig.failedDays)
        expect(mine.noPunchDays).toEqual(orig.noPunchDays)
        expect(!!mine.shiftRequestsUnread).toBe(!!orig.shiftRequestsUnread)
      })
  it('the scenario is not vacuous: requests change the numbers while templates are in force, and only then', async () => {
    for (const pk of ['templates', 'otOn']) {
      let moved = 0
      for (const seed of [1, 2, 3, 4]) {
        const withR = (await run(pk, seed, { requests: REQUESTS })).orig
        const without = (await run(pk, seed)).orig
        if (JSON.stringify(withR.byEmp) !== JSON.stringify(without.byEmp)) moved++
      }
      expect(moved, pk).toBeGreaterThan(0)
    }
    for (const pk of ['off', 'leaveOnTemplatesOff'])
      for (const seed of [1, 2]) expect(j((await run(pk, seed, { requests: REQUESTS })).orig.byEmp), pk).toEqual(j((await run(pk, seed)).orig.byEmp))
  })
  it('only an approved request counts: waiting, rejected, cancelled, unknown shift and bad range change nothing', async () => {
    const ignored = REQUESTS.filter((r) => ['r5', 'r6', 'r7', 'r8', 'r13'].includes(r._id))
    for (const seed of [1, 2, 3]) {
      const a = (await run('templates', seed, { requests: ignored })).orig
      const b = (await run('templates', seed)).orig
      expect(j(a.byEmp)).toEqual(j(b.byEmp))
      expect(a.shiftRequestsUnread).toBeUndefined()
    }
  })
  it('with no requests the result is exactly what it was (no new key anywhere)', async () => {
    const { orig, mine } = await run('templates', 2)
    expect(orig.shiftRequestsUnread).toBeUndefined()
    expect(mine.shiftRequestsUnread).toBeUndefined()
    expect(Object.keys(orig).sort()).toEqual(['byEmp', 'days', 'endDay', 'excusesUnread', 'failedDays', 'noPunchDays', 'startDay', 'trackedCount'])
  })
  it('a failed read applies no override, lists every day as unread and says why (both engines)', async () => {
    for (const pk of ['templates', 'otOn']) {
      const { orig, mine } = await run(pk, 2, { requests: REQUESTS, srFail: 'unread' })
      const none = (await run(pk, 2)).orig
      expect(orig.shiftRequestsUnread).toBe(true)
      expect(mine.shiftRequestsUnread).toBe(true)
      expect(orig.failedDays).toEqual(orig.days)
      expect(mine.failedDays).toEqual(orig.failedDays)
      expect(j(orig.byEmp)).toEqual(j(none.byEmp))
      expect(sameRules(mine.byEmp)).toEqual(sameRules(orig.byEmp))
    }
  })
  it('a server refusal (rules not published) means no request exists: nothing changes and nothing is unread', async () => {
    const { orig, mine } = await run('templates', 2, { requests: REQUESTS, srFail: 'denied' })
    const none = (await run('templates', 2)).orig
    expect(orig.shiftRequestsUnread).toBeUndefined()
    expect(orig.failedDays).toEqual(none.failedDays)
    expect(j(orig.byEmp)).toEqual(j(none.byEmp))
    expect(sameRules(mine.byEmp)).toEqual(sameRules(orig.byEmp))
  })
  it('a failed read with templates off is not even attempted: nothing is unread', async () => {
    const { orig, mine } = await run('off', 2, { requests: REQUESTS, srFail: 'unread' })
    expect(orig.shiftRequestsUnread).toBeUndefined()
    expect(mine.shiftRequestsUnread).toBeUndefined()
  })
})

describe('punchesByUser / provisional join date', () => {
  it('sorts by timestamp and takes firstIn from the first typed in', () => {
    const u = A.punchesByUser({ '1': { x: { time: '17:00', type: 'out', timestamp: '2026-12-01T17:00' }, y: { time: '09:00', type: 'in', timestamp: '2026-12-01T09:00' } }, '2': { z: { time: '10:00', type: 'out', timestamp: 't' } } })
    expect(u['1'].punches.map((p) => p.time)).toEqual(['09:00', '17:00'])
    expect(u['1'].firstIn?.time).toBe('09:00')
    expect(u['2'].firstIn?.time).toBe('10:00')
    expect(A.punchesByUser(null)).toEqual({})
  })
  it('five people sharing a join date is the placeholder', () => {
    expect(A.provisionalJoinDate(EMPS)).toBe('2026-12-01')
    expect(A.provisionalJoinDate(EMPS.slice(0, 4))).toBe(null)
  })
})

describe('month rows + daily rows', () => {
  it('month rows use the original maths (deduction, net, tone)', async () => {
    const { mine } = await run('templates', 3)
    const rows = A.monthRows(EMPS, mine.byEmp, POLICIES.templates, '2026-12')
    expect(rows.map((r) => r.e._id)).not.toContain('e') // no K40
    expect(rows.map((r) => r.e._id)).not.toContain('f') // inactive? stays listed only if active
    for (const r of rows) {
      const days = (r.s.absent || 0) + r.lateAbsentEquiv + r.emq.earlyEq + r.emq.missingOutEq
      expect(r.totalDeductDays).toBe(days)
      expect(r.deduction).toBe(Math.round(days * (r.e.basicSalary / 26)))
      expect(r.netEst).toBe(Math.max(0, Math.round(r.e.basicSalary - r.deduction)))
    }
  })
  it('monthRange: the current month runs to Karachi today', () => {
    expect(A.monthRange('2026-12', '2026-12-17')).toEqual({ start: '2026-12-01', end: '2026-12-17', isCurrent: true })
    expect(A.monthRange('2026-11', '2026-12-17')).toEqual({ start: '2026-11-01', end: '2026-11-30', isCurrent: false })
    expect(A.monthEndDay('2026-02')).toBe('2026-02-28')
    expect(A.monthEndDay('x')).toBe('')
  })
  it('daily statuses: out only today, weekly off (not absent) on a Sunday, holiday only when named, leave on a no-punch day', () => {
    const emps = [EMP('a', 'Aa', { k40UserId: '1' }), EMP('b', 'Bb', { k40UserId: '2' }), EMP('c', 'Cc', { k40UserId: '3' })]
    const day = { '1': { p: { time: '09:05', type: 'in', timestamp: 't1' }, q: { time: '17:00', type: 'out', timestamp: 't2' } }, '2': { p: { time: '11:00', type: 'in', timestamp: 't1' } } }
    const live = { '1': { status: 'out' }, '2': { status: 'in' } }
    const pol = { ...BASE, shiftTemplatesActive: true, holidays: [{ date: '2026-12-10', name: 'Test Holiday' }] }
    const today = A.dailyRows({ employees: emps, policies: pol, date: '2026-12-17', day: day as any, live, today: '2026-12-17' })
    expect(Object.fromEntries(today.map((r) => [r.e._id, r.status]))).toEqual({ a: 'out', b: 'late', c: 'absent' })
    const past = A.dailyRows({ employees: emps, policies: pol, date: '2026-12-16', day: day as any, live, today: '2026-12-17' })
    expect(past.find((r) => r.e._id === 'a')!.status).toBe('in')
    const sun = A.dailyRows({ employees: emps, policies: pol, date: '2026-12-13', day: null, today: '2026-12-17' })
    expect(sun.every((r) => r.status === 'holiday' && r.weeklyOff && !r.holiday)).toBe(true)
    expect(A.dailyTotals(sun)).toEqual({ in: 0, late: 0, absent: 0, tracked: 3 })
    const sunPunch = A.dailyRows({ employees: emps, policies: pol, date: '2026-12-13', day: { '2': { p: { time: '11:00', type: 'in', timestamp: 't1' } } } as any, today: '2026-12-17' })
    expect(sunPunch.some((r) => r.status === 'late' || r.status === 'absent')).toBe(false)
    expect(sunPunch.find((r) => r.e._id === 'b')!.status).toBe('in')
    expect(A.dailyTotals(sunPunch)).toEqual({ in: 1, late: 0, absent: 0, tracked: 3 })
    const sat = A.dailyRows({ employees: emps, policies: pol, date: '2026-12-12', day: null, today: '2026-12-17' })
    expect(sat.every((r) => r.status === 'absent' && !r.weeklyOff)).toBe(true)
    const hol = A.dailyRows({ employees: emps, policies: pol, date: '2026-12-10', day: null, today: '2026-12-17' })
    expect(hol.every((r) => r.status === 'holiday')).toBe(true)
    const lv = A.dailyRows({ employees: emps, policies: { ...pol, leaveActive: true }, date: '2026-12-16', day: null, leave: { c: { '2026-12-16': { id: 'x', type: 'sick', paid: true, half: false } } }, today: '2026-12-17' })
    expect(lv.find((r) => r.e._id === 'c')!.status).toBe('leave')
    expect(A.dailyTotals(today)).toEqual({ in: 2, late: 1, absent: 1, tracked: 3 })
  })
})

describe('sync pill thresholds (js/hrm.js _renderAttSyncPill)', () => {
  const now = Date.UTC(2026, 11, 17, 10, 0, 0)
  const at = (minAgo: number, extra: Record<string, unknown> = {}) => ({ lastSyncAt: new Date(now - minAgo * 60000).toISOString(), lastSyncOk: true, recordsPushed: 5, host: 'h', ...extra })
  it('never, ok, stale after 5 minutes, error beats stale', () => {
    expect(A.syncPill(null, now).state).toBe('never')
    expect(A.syncPill({}, now).state).toBe('never')
    expect(A.syncPill(undefined, now).state).toBe('unreadable')
    expect(A.syncPill(at(2), now)).toMatchObject({ state: 'ok', theme: 'green', text: 'K40 synced 2m ago' })
    expect(A.syncPill(at(5), now).state).toBe('ok')
    expect(A.syncPill(at(6), now)).toMatchObject({ state: 'stale', theme: 'orange' })
    expect(A.syncPill(at(130), now).text).toBe('K40 last synced 2h ago')
    expect(A.syncPill(at(1, { lastSyncOk: false, lastError: 'boom' }), now)).toMatchObject({ state: 'error', theme: 'red' })
    expect(A.syncPill(at(0.2), now).text).toBe('K40 synced just now')
  })
})
