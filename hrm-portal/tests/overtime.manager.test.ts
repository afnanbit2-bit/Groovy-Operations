// The Overtime manager screen's own logic: rupees per day (the same rate as payroll's otSummary), the Week / 15 days / Month windows, the pay-run lock (logic and the
// write path), the ruler's minute snapping and the History action.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { pinMidMonthDay } from './pinDay'
import { createPinia, setActivePinia } from 'pinia'
import * as O from '@/logic/overtime'
import * as S from '@/logic/shifts'
import { __setSessionForTest } from '@/auth/session'
import { __setAdapterForTest, __setAttendanceSourceForTest } from '@/data/provider'
import { devFixtureAdapter } from '@/data/devFixtures'
import { devAttendanceSource } from '@/data/devAttendance'
import type { FakeAdapter } from '@/data/fakeAdapter'
import { useOvertimeStore } from '@/stores/overtime'

pinMidMonthDay()

const POL = { overtimeActive: true, overtimeFrom: '2026-12-01', shiftTemplatesActive: true, otCountFrom: 'afterThreshold', workingDaysPerMonth: 26 }
const pol = S.shiftPolicy(POL)
const emp = { _id: 'e1', name: 'Abbas Akhlaq', paygrade: 'P2', basicSalary: 38000, k40UserId: '5' }
const day = (d: string, m = 90, extra: Record<string, unknown> = {}): S.OtTallyDay => ({ d, m, a: 0, k: 'weekday', p: 600, first: '09:00', last: '20:30', end: '19:00', ...extra })
const row = (x: S.OtTallyDay, ap: Record<string, unknown> | null = null): O.OtRow => ({ e: emp, x, ap })

describe('rupees per day', () => {
  it('the per-day rate is the one otSummary pays with: same days, same rupees', () => {
    const days = [day('2026-12-02', 90), day('2026-12-03', 45, { p: 540 }), day('2026-12-04', 180)]
    const aps = { ['e1|2026-12-02']: { status: 'approved', approvedMinutes: 60, computedMinutes: 90 }, ['e1|2026-12-03']: { status: 'approved', approvedMinutes: 45, computedMinutes: 45 } }
    const sm = S.otSummary(emp, days, aps as never, POL)
    const items = days.map((x) => O.toItem(row(x, ((aps as Record<string, unknown>)['e1|' + x.d] as Record<string, unknown>) || null), pol, pol.workingDays, {}, false))
    const approved = items.filter((i) => i.state === 'approved').reduce((s, i) => s + O.dayPkr(i, i.minutes, pol.ot.multiplier), 0)
    expect(Math.round(approved)).toBe(sm.pay)
    expect(items[0].rate).toBeCloseTo((38000 * 60) / (26 * 600), 6)
    expect(items[1].rate).toBeCloseTo((38000 * 60) / (26 * 540), 6)
  })
  it('uses the policy working days, never a fixed 26 or 30', () => {
    const p30 = S.shiftPolicy({ ...POL, workingDaysPerMonth: 30 })
    expect(O.toItem(row(day('2026-12-02')), p30, p30.workingDays, {}, false).rate).toBeCloseTo((38000 * 60) / (30 * 600), 6)
  })
  it('no salary or no paid minutes: rate 0, never NaN', () => {
    expect(S.otDayRate(0, 600, 26)).toBe(0)
    expect(S.otDayRate(38000, 0, 26)).toBe(0)
    expect(S.otDayRate(38000, 600, 0)).toBe(0)
    expect(S.otDayRate(undefined, 600, 26)).toBe(0)
  })
  it('a day never counts above the daily cap, and approved minutes never above computed', () => {
    const it = O.toItem(row(day('2026-12-02', 400), { status: 'approved', approvedMinutes: 999 }), pol, 26, {}, false)
    expect(it.computed).toBe(pol.ot.dailyCapMinutes)
    expect(it.minutes).toBe(pol.ot.dailyCapMinutes)
  })
  it('totals split waiting, approved and rejected', () => {
    const a = O.toItem(row(day('2026-12-02', 60)), pol, 26, {}, false)
    const b = O.toItem(row(day('2026-12-03', 60), { status: 'approved', approvedMinutes: 30 }), pol, 26, {}, false)
    const c = O.toItem(row(day('2026-12-04', 60), { status: 'rejected' }), pol, 26, {}, false)
    const t = O.totals([a, b, c], { [a.key]: 30 }, 1)
    expect(t.waitingDays).toBe(1)
    expect(t.waitingMin).toBe(30)
    expect(t.waitingPkr).toBeCloseTo(O.dayPkr(a, 30, 1), 6)
    expect(t.approvedMin).toBe(30)
    expect(t.rejectedPkr).toBeCloseTo(O.dayPkr(c, 60, 1), 6)
  })
})

describe('periods', () => {
  it('15 days: the half that holds the day', () => {
    expect(O.windowOf('half', '2026-12', '2026-12-09')).toEqual({ from: '2026-12-01', to: '2026-12-15' })
    expect(O.windowOf('half', '2026-12', '2026-12-16')).toEqual({ from: '2026-12-16', to: '2026-12-31' })
    expect(O.windowOf('half', '2026-02', '2026-02-20')).toEqual({ from: '2026-02-16', to: '2026-02-28' })
    expect(O.windowOf('half', '2024-02', '2024-02-29')).toEqual({ from: '2024-02-16', to: '2024-02-29' })
  })
  it('week: Monday to Sunday, cut to the month', () => {
    expect(O.windowOf('week', '2026-12', '2026-12-19')).toEqual({ from: '2026-12-14', to: '2026-12-20' })
    expect(O.windowOf('week', '2026-12', '2026-12-02')).toEqual({ from: '2026-12-01', to: '2026-12-06' })
    expect(O.windowOf('week', '2026-12', '2026-12-31')).toEqual({ from: '2026-12-28', to: '2026-12-31' })
  })
  it('month, and an anchor outside the month is pulled in', () => {
    expect(O.windowOf('month', '2026-12', '2026-12-09')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(O.windowOf('half', '2026-12', '2027-01-03')).toEqual({ from: '2026-12-16', to: '2026-12-31' })
  })
  it('stepping moves one window and stops at the month edge', () => {
    expect(O.stepAnchor('half', '2026-12', '2026-12-20', -1)).toBe('2026-12-15')
    expect(O.stepAnchor('half', '2026-12', '2026-12-10', -1)).toBe('2026-12-10')
    expect(O.stepAnchor('half', '2026-12', '2026-12-10', 1)).toBe('2026-12-16')
    expect(O.stepAnchor('week', '2026-12', '2026-12-19', 1)).toBe('2026-12-21')
    expect(O.stepAnchor('week', '2026-12', '2026-12-30', 1)).toBe('2026-12-30')
  })
})

describe('the pay-run lock', () => {
  const slips = [
    { employeeId: 'e1', status: 'paid', cycle: 'fortnightly', periodStart: '2026-12-01', periodEnd: '2026-12-15' },
    { employeeId: 'e1', status: 'approved', cycle: 'fortnightly', periodStart: '2026-12-16', periodEnd: '2026-12-31' },
    { employeeId: 'e2', status: 'paid', month: '2026-11' },
    { employeeId: 'e3', status: 'paid' }, // no period at all: cannot lock anything
  ]
  const sp = O.paidSpans(slips)
  it('only PAID payslips lock, per person, over their own period', () => {
    expect(O.isLockedDay(sp, 'e1', '2026-12-01')).toBe(true)
    expect(O.isLockedDay(sp, 'e1', '2026-12-15')).toBe(true)
    expect(O.isLockedDay(sp, 'e1', '2026-12-16')).toBe(false) // an approved (not paid) slip does not lock
    expect(O.isLockedDay(sp, 'e2', '2026-11-30')).toBe(true) // the old month-only payslip
    expect(O.isLockedDay(sp, 'e2', '2026-12-02')).toBe(false)
    expect(O.isLockedDay(sp, 'e3', '2026-12-02')).toBe(false)
    expect(O.isLockedDay(sp, 'zz', '2026-12-02')).toBe(false)
  })
  it('a locked day offers no Undo; unreadable payslips lock the decided days only (fail closed)', () => {
    const decided = row(day('2026-12-02'), { status: 'approved', approvedMinutes: 30, edits: [] })
    expect(O.toItem(decided, pol, 26, sp, false).locked).toBe(true)
    expect(O.historyAct(O.toItem(decided, pol, 26, sp, false))).toBeNull()
    expect(O.toItem(decided, pol, 26, null, true).locked).toBe(true)
    expect(O.toItem(row(day('2026-12-02')), pol, 26, null, true).locked).toBe(false)
    expect(O.toItem(decided, pol, 26, {}, false).locked).toBe(false)
  })
  it('History: Undo puts back the previous decision; a day decided once gets the other decision', () => {
    const once = O.toItem(row(day('2026-12-02', 90), { status: 'approved', approvedMinutes: 60, edits: [] }), pol, 26, {}, false)
    expect(O.historyAct(once)).toMatchObject({ kind: 'reject', status: 'rejected' })
    const rej = O.toItem(row(day('2026-12-02', 90), { status: 'rejected', approvedMinutes: 0, edits: [] }), pol, 26, {}, false)
    expect(O.historyAct(rej)).toMatchObject({ kind: 'approve', status: 'approved', minutes: 90 })
    const twice = O.toItem(row(day('2026-12-02', 90), { status: 'rejected', approvedMinutes: 0, edits: [{ status: 'approved', approvedMinutes: 45 }] }), pol, 26, {}, false)
    expect(O.historyAct(twice)).toMatchObject({ kind: 'undo', status: 'approved', minutes: 45 })
    expect(O.historyAct(O.toItem(row(day('2026-12-02')), pol, 26, {}, false))).toBeNull()
  })
})

describe('the time ruler', () => {
  const geo = O.rulerGeo(day('2026-12-02', 90), pol)
  it('hatch is the first threshold minutes when counting from minute 31, the bar spans hatch + cap', () => {
    expect(geo).toMatchObject({ hatch: 30, span: 210, step: 15 })
    expect(O.rulerGeo(day('2026-12-02'), S.shiftPolicy({ ...POL, otCountFrom: 'shiftEnd' }))).toMatchObject({ hatch: 0, span: 180 })
    expect(geo.outPct).toBeCloseTo((90 / 210) * 100, 6) // out 20:30 on a 19:00 end
  })
  it('click and drag snap to 15 minutes, never below 0 nor above the computed minutes', () => {
    expect(O.snapMinutes(0, geo, 90)).toBe(0)
    expect(O.snapMinutes(30 / 210, geo, 90)).toBe(0) // exactly the end of the unpaid part
    expect(O.snapMinutes((30 + 47) / 210, geo, 90)).toBe(45) // 47 rounds to the nearest 15 = 45
    expect(O.snapMinutes((30 + 53) / 210, geo, 90)).toBe(60)
    expect(O.snapMinutes(1, geo, 90)).toBe(90) // beyond computed: capped
    expect(O.snapMinutes(2, geo, 90)).toBe(90)
    expect(O.snapMinutes(-1, geo, 90)).toBe(0)
    expect(O.snapMinutes(NaN, geo, 90)).toBe(0)
  })
  it('arrow keys and the + / - buttons move one step inside 0..computed', () => {
    expect(O.nudgeMinutes(60, 1, geo, 90)).toBe(75)
    expect(O.nudgeMinutes(90, 1, geo, 90)).toBe(90)
    expect(O.nudgeMinutes(10, -1, geo, 90)).toBe(0)
    expect(O.nudgeMinutes(0, -1, geo, 90)).toBe(0)
  })
  it('a Sunday or holiday starts at the first punch and has no hatch, on the Sunday cap (360) scale', () => {
    const g = O.rulerGeo(day('2026-12-06', 120, { k: 'sunday', first: '10:00', last: '12:00' }), pol)
    expect(g.hatch).toBe(0)
    expect(g.outPct).toBeCloseTo((120 / 360) * 100, 6)
  })
})

describe('calendar and groups', () => {
  it('a Monday-first grid with the right leading blanks and every day of the month', () => {
    const c = O.calendar('2026-12', [O.toItem(row(day('2026-12-09')), pol, 26, {}, false)])
    expect(c.filter((x) => x === null)).toHaveLength(1) // 1 Dec 2026 is a Tuesday
    expect(c.filter(Boolean)).toHaveLength(31)
    expect(c.find((x) => x && x.date === '2026-12-09')!.item).toBeTruthy()
    expect(c.find((x) => x && x.date === '2026-12-10')!.item).toBeNull()
  })
  it('initials', () => {
    expect(O.initials('Abbas Akhlaq')).toBe('AA')
    expect(O.initials('Samina')).toBe('S')
    expect(O.initials('')).toBe('?')
  })
})

describe('the write path refuses a locked day', () => {
  let f: FakeAdapter
  const W = () => f.calls.filter((c) => c.op === 'set' || c.op === 'add' || c.op === 'update')
  beforeEach(() => {
    vi.unstubAllEnvs()
    vi.stubEnv('VITE_OVERTIME_WRITE', 'live')
    f = devFixtureAdapter({ floor: true })
    __setAdapterForTest(f)
    __setAttendanceSourceForTest(devAttendanceSource())
    setActivePinia(createPinia())
    __setSessionForTest({ status: 'signedIn', uid: 'u-afnan', username: 'afnan', email: 'afnan@groovy.op', name: 'Afnan', title: '', role: 'owner', rawRole: 'owner', empId: null, source: 'claims', devSim: false } as never)
  })
  afterEach(() => {
    __setAdapterForTest(null)
    __setAttendanceSourceForTest(null)
    vi.unstubAllEnvs()
  })
  it('a day inside a paid payslip is shown locked and decide() writes nothing; another person is not affected', async () => {
    const o = useOvertimeStore()
    await o.load()
    const lockedItem = o.items.find((i) => i.e._id === 'EMP-0102' && i.x.d <= o.monthKey + '-15')
    expect(lockedItem, 'fixture: EMP-0102 has a day in the paid fortnight').toBeTruthy()
    expect(lockedItem!.locked).toBe(true)
    const r = await o.decide('EMP-0102', lockedItem!.x.d, 'approved', 15)
    expect(r.ok).toBe(false)
    expect(r.message).toContain('locked')
    expect(W()).toEqual([])
    const free = o.items.find((i) => i.e._id !== 'EMP-0102' && !i.locked && i.x.d < o.monthKey + '-31')!
    expect(free.locked).toBe(false)
    expect((await o.decide(free.e._id, free.x.d, 'approved', 15)).ok).toBe(true)
    expect(W()).toHaveLength(1)
  })
  it('the UI copy of the payslips is not trusted: a payslip paid after the page loaded still stops the write', async () => {
    const o = useOvertimeStore()
    await o.load()
    const free = o.items.find((i) => i.e._id === 'EMP-0108' && !i.locked)!
    await f.set('payslips', 'late_paid', { employeeId: 'EMP-0108', status: 'paid', cycle: 'monthly', periodStart: o.monthKey + '-01', periodEnd: o.monthKey + '-28', month: o.monthKey }, { merge: false })
    const r = await o.decide('EMP-0108', free.x.d, 'rejected', null)
    expect(r.ok).toBe(false)
    expect(W().filter((c) => c.collection === 'overtime_approvals')).toEqual([])
  })
  it('Undo from History restores the previous decision through the same write', async () => {
    // pinned: this tests Undo, not the default; with shiftEnd the fixture day has the 30 minutes the test approves
    await f.set('hrm_policies', 'main', { otCountFrom: 'shiftEnd' }, { merge: true })
    const o = useOvertimeStore()
    await o.load()
    const free = o.items.find((i) => i.e._id === 'EMP-0108' && !i.locked && i.state === 'pending')!
    expect((await o.decide('EMP-0108', free.x.d, 'approved', 30)).ok).toBe(true)
    expect((await o.decide('EMP-0108', free.x.d, 'rejected', null)).ok).toBe(true)
    const now = o.items.find((i) => i.key === free.key)!
    const act = O.historyAct(now)!
    expect(act).toMatchObject({ kind: 'undo', status: 'approved', minutes: 30 })
    expect((await o.decide('EMP-0108', free.x.d, act.status, act.minutes)).ok).toBe(true)
    const back = o.items.find((i) => i.key === free.key)!
    expect(back).toMatchObject({ state: 'approved', minutes: 30 })
    expect(back.ap!.edits).toHaveLength(2)
  })
})
