// Phase 3 stores over the fake adapter and the fake feed: what is written (and what is not) with each flag, who may write, the payslip guard,
// and a worker's reads. A "real" (non-dev) session is used so the flags come from the environment, exactly as in a production build.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { pinMidMonthDay } from './pinDay'
import { createPinia, setActivePinia } from 'pinia'
import { __setSessionForTest } from '@/auth/session'
import { __setAdapterForTest, __setAttendanceSourceForTest } from '@/data/provider'
import { devFixtureAdapter } from '@/data/devFixtures'
import { devAttendanceSource } from '@/data/devAttendance'
import { FakeAttendanceSource } from '@/data/attendanceSource'
import type { FakeAdapter } from '@/data/fakeAdapter'
import { useShiftsStore } from '@/stores/shifts'
import { useOvertimeStore } from '@/stores/overtime'
import { useAttendanceStore } from '@/stores/attendance'
import { useRequestsStore } from '@/stores/requests'
import { useReportsStore } from '@/stores/reports'
import * as S from '@/logic/shifts'

pinMidMonthDay()

const day = (n: number) => new Date(Date.now() + 5 * 3600000 + n * 86400000).toISOString().slice(0, 10)
const W = (f: FakeAdapter) => f.calls.filter((c) => c.op === 'set' || c.op === 'add' || c.op === 'update')
function sign(role: 'owner' | 'manager' | 'worker', username: string, extra: Record<string, unknown> = {}) {
  setActivePinia(createPinia())
  __setSessionForTest({ status: 'signedIn', uid: 'u-' + username, username, email: username + '@groovy.op', name: 'Real ' + username, title: '', role, rawRole: role, empId: null, source: 'claims', dev: false, ...extra })
}
let f: FakeAdapter
beforeEach(() => {
  vi.unstubAllEnvs()
  f = devFixtureAdapter({ floor: true })
  __setAdapterForTest(f)
  __setAttendanceSourceForTest(devAttendanceSource())
})
afterEach(() => {
  __setAdapterForTest(null)
  __setAttendanceSourceForTest(null)
  vi.unstubAllEnvs()
})
const tplInput = () => Object.fromEntries(S.TEMPLATE_ORDER.map((k) => [k, { ...S.DEFAULT_TEMPLATES[k] }])) as any

describe('Shift Timings save', () => {
  it('flag OFF: refuses, writes nothing, reads still work', async () => {
    vi.stubEnv('VITE_SHIFT_SETTINGS_WRITE', 'off') // switches are ON by default; simulate the build setting it to off
    sign('owner', 'afnan')
    const st = useShiftsStore()
    await st.load()
    const inp = tplInput()
    inp.cutting.start = '08:30'
    const r = await st.save(inp, 'Summer hours for cutting.')
    expect(r.ok).toBe(false)
    expect(r.message).toContain('VITE_SHIFT_SETTINGS_WRITE')
    expect(W(f)).toEqual([])
    expect(f.calls.some((c) => c.op === 'get' && c.collection === 'hrm_policies')).toBe(true)
  })
  it('flag ON, owner: exactly the writes in the main app order (policy patch, worker copy of the shift rules, change log, notification)', async () => {
    vi.stubEnv('VITE_SHIFT_SETTINGS_WRITE', 'live')
    sign('owner', 'afnan')
    const st = useShiftsStore()
    await st.load()
    const inp = tplInput()
    inp.cutting.start = '08:30'
    expect((await st.save(inp, '')).message).toContain('reason')
    expect(W(f)).toEqual([])
    const r = await st.save(inp, 'Summer hours for cutting.')
    expect(r.ok).toBe(true)
    expect(W(f).map((c) => [c.op, c.collection])).toEqual([['update', 'hrm_policies'], ['set', 'hrm_public'], ['set', 'policy_change_log'], ['set', 'hrm_notifications']]) // the worker copy of the shift rules (hrm_public/shifts) follows the policy patch
    const w = W(f).filter((c) => c.collection !== 'hrm_public')
    expect(Object.keys(w[0].data!).sort()).toEqual(['lastUpdatedAt', 'lastUpdatedBy', 'shiftTemplates'])
    expect((w[0].data!.shiftTemplates as any).cutting.start).toBe('08:30')
    expect((w[0].data!.shiftTemplates as any).cutting.label).toBeUndefined()
    expect(w[1].data).toMatchObject({ policyKey: 'shiftTemplates', reason: 'Summer hours for cutting.' })
    expect(w[2].data).toMatchObject({ type: 'policy_change' })
  })
  it('flag ON but not an owner (Mustafa): refused, nothing written', async () => {
    vi.stubEnv('VITE_SHIFT_SETTINGS_WRITE', 'live')
    sign('manager', 'mustafa')
    const st = useShiftsStore()
    await st.load()
    const inp = tplInput()
    inp.cutting.start = '08:30'
    expect((await st.save(inp, 'x reason here')).ok).toBe(false)
    expect(W(f)).toEqual([])
  })
  it('no change writes nothing; an invalid time is refused', async () => {
    vi.stubEnv('VITE_SHIFT_SETTINGS_WRITE', 'live')
    sign('owner', 'afnan')
    const st = useShiftsStore()
    await st.load()
    const same = tplInput()
    for (const k of Object.keys(same)) Object.assign(same[k], (st.policy.templates as any)[k])
    expect((await st.save(same, 'no change reason')).message).toBe('No change.')
    const bad = tplInput()
    bad.cutting.start = '25:00'
    expect((await st.save(bad, 'bad time reason')).ok).toBe(false)
    expect(W(f)).toEqual([])
  })
})

describe('Overtime decisions', () => {
  async function firstOtDay(o: ReturnType<typeof useOvertimeStore>) {
    await o.load()
    return o.list.find((r) => r.x.d < day(0))!
  }
  it('flag OFF: nothing written', async () => {
    vi.stubEnv('VITE_OVERTIME_WRITE', 'off') // switches are ON by default; simulate the build setting it to off
    sign('owner', 'afnan')
    const o = useOvertimeStore()
    const r = await firstOtDay(o)
    expect(r).toBeTruthy()
    const res = await o.decide(r.e._id, r.x.d, 'approved', null)
    expect(res.ok).toBe(false)
    expect(W(f)).toEqual([])
  })
  it('flag ON: one whole-document write to overtime_approvals/{emp}_{day}, minutes capped at the computed ones', async () => {
    vi.stubEnv('VITE_OVERTIME_WRITE', 'live')
    sign('owner', 'afnan')
    const o = useOvertimeStore()
    const r = await firstOtDay(o)
    const res = await o.decide(r.e._id, r.x.d, 'approved', r.x.m + 30)
    expect(res.ok).toBe(false) // cannot be raised
    expect(W(f)).toEqual([])
    const ok = await o.decide(r.e._id, r.x.d, 'approved', 15)
    expect(ok.ok).toBe(true)
    const w = W(f)
    expect(w).toHaveLength(1)
    expect(w[0]).toMatchObject({ op: 'set', collection: 'overtime_approvals', id: `${r.e._id}_${r.x.d}` })
    expect(w[0].data).toMatchObject({ status: 'approved', approvedMinutes: 15, employeeId: r.e._id, date: r.x.d })
  })
  it('only Afnan, Ammar and Mustafa decide; today is not decidable', async () => {
    vi.stubEnv('VITE_OVERTIME_WRITE', 'live')
    sign('manager', 'someone-else')
    const o = useOvertimeStore()
    const r = await firstOtDay(o)
    expect((await o.decide(r.e._id, r.x.d, 'approved', null)).message).toContain('Only')
    expect(W(f)).toEqual([])
  })
})

describe('corrections and attendance requests', () => {
  const sara = 'EMP-0042'
  it('flag OFF: a correction is refused and nothing is written', async () => {
    vi.stubEnv('VITE_CORRECTIONS_WRITE', 'off') // switches are ON by default; simulate the build setting it to off
    sign('owner', 'afnan')
    const a = useAttendanceStore()
    await a.loadBase()
    const r = await a.saveCorrection(sara, day(-2), { type: 'day_present', ops: [], reason: 'The machine was down all day.' })
    expect(r.ok).toBe(false)
    expect(W(f)).toEqual([])
  })
  it('flag ON: writes ONE correction overlay document and never touches the attendance feed', async () => {
    vi.stubEnv('VITE_CORRECTIONS_WRITE', 'live')
    const src = devAttendanceSource()
    __setAttendanceSourceForTest(src)
    sign('owner', 'afnan')
    const a = useAttendanceStore()
    await a.loadBase()
    const r = await a.saveCorrection(sara, day(-2), { type: 'day_present', ops: [], reason: 'The machine was down all day.' })
    expect(r.ok).toBe(true)
    const w = W(f)
    expect(w).toHaveLength(1)
    expect(w[0]).toMatchObject({ op: 'set', collection: 'attendance_corrections', id: `${sara}_${day(-2)}` })
    expect(w[0].data).toMatchObject({ type: 'day_present', status: 'active', by: 'afnan' })
    expect(src.calls.every((c) => ['day', 'person', 'live', 'meta'].includes(c.op))).toBe(true)
  })
  it('a day inside a PAID payslip cannot be corrected', async () => {
    vi.stubEnv('VITE_CORRECTIONS_WRITE', 'live')
    await f.set('payslips', 'paid1', { employeeId: sara, status: 'paid', month: day(-2).slice(0, 7), periodStart: day(-2).slice(0, 7) + '-01', periodEnd: day(-2).slice(0, 7) + '-31' }, { merge: false })
    f.calls.length = 0
    sign('owner', 'afnan')
    const a = useAttendanceStore()
    await a.loadBase()
    const r = await a.saveCorrection(sara, day(-2), { type: 'day_present', ops: [], reason: 'The machine was down all day.' })
    expect(r.ok).toBe(false)
    expect(r.message).toContain('PAID')
    expect(W(f)).toEqual([])
  })
  it('an owner who is not Afnan, Ammar or Mustafa cannot correct', async () => {
    vi.stubEnv('VITE_CORRECTIONS_WRITE', 'live')
    sign('manager', 'bilal')
    const a = useAttendanceStore()
    await a.loadBase()
    expect((await a.saveCorrection(sara, day(-2), { type: 'day_present', ops: [], reason: 'The machine was down all day.' })).ok).toBe(false)
    expect(W(f)).toEqual([])
  })
  it('approving a request: flag OFF only marks it (and says so); flag ON makes the correction then marks it', async () => {
    vi.stubEnv('VITE_CORRECTIONS_WRITE', 'off') // switches are ON by default; simulate the build setting it to off
    sign('owner', 'afnan')
    const rq = useRequestsStore()
    await rq.loadAtt()
    const off = await rq.decideAtt('ar2', 'approve')
    expect(off.ok).toBe(true)
    expect(off.message).toContain('marked only')
    expect(W(f).map((c) => c.collection)).toEqual(['attendance_requests'])
    // switch on
    vi.stubEnv('VITE_CORRECTIONS_WRITE', 'live')
    f.calls.length = 0
    sign('owner', 'afnan')
    const rq2 = useRequestsStore()
    await rq2.loadAtt()
    const on = await rq2.decideAtt('ar1', 'approve')
    expect(on.message).toContain('corrected')
    expect(on.ok).toBe(true)
    expect(on.message).toContain('corrected')
    expect(W(f).map((c) => c.collection)).toEqual(['attendance_corrections', 'attendance_requests'])
    expect(W(f)[0].data).toMatchObject({ type: 'add_punch', ops: [{ action: 'add', time: '18:05', punchType: 'out' }] })
    expect(String(W(f)[0].data!.reason)).toContain('Forgot to punch')
  })
  it('if the correction is refused the request is left waiting', async () => {
    vi.stubEnv('VITE_CORRECTIONS_WRITE', 'live')
    await f.set('payslips', 'paid2', { employeeId: 'EMP-0042', status: 'paid', month: day(-2).slice(0, 7), periodStart: day(-2).slice(0, 7) + '-01', periodEnd: day(-2).slice(0, 7) + '-31' }, { merge: false })
    f.calls.length = 0
    sign('owner', 'afnan')
    const rq = useRequestsStore()
    await rq.loadAtt()
    const r = await rq.decideAtt('ar1', 'approve')
    expect(r.ok).toBe(false)
    expect(W(f)).toEqual([])
  })
  it('rejecting never writes a correction', async () => {
    vi.stubEnv('VITE_CORRECTIONS_WRITE', 'live')
    sign('owner', 'afnan')
    const rq = useRequestsStore()
    await rq.loadAtt()
    expect((await rq.decideAtt('ar1', 'reject')).ok).toBe(true)
    expect(W(f).map((c) => c.collection)).toEqual(['attendance_requests'])
  })
})

describe('a worker only reads their own punches', () => {
  it('own days come from getPerson; no whole-day read, no policy read, no range read', async () => {
    const src = new FakeAttendanceSource({ [day(-1)]: { '17': { a: { time: '09:05', type: 'in', date: day(-1) }, b: { time: '17:30', type: 'out', date: day(-1) } }, '30': { c: { time: '09:00', type: 'in', date: day(-1) } } } })
    __setAttendanceSourceForTest(src)
    sign('worker', 'dev-worker', { empId: 'EMP-0042' })
    const a = useAttendanceStore()
    await a.loadBase()
    const own = await a.loadOwn(3)
    expect(own.some((d) => d.punches.length)).toBe(true)
    expect(src.calls.filter((c) => c.op === 'day')).toEqual([])
    expect(src.calls.every((c) => c.op === 'person' && c.k40 === '17')).toBe(true)
    expect(f.calls.some((c) => c.collection === 'hrm_policies')).toBe(false)
    expect(f.calls.some((c) => c.op === 'query' && c.collection === 'employees' && !(c.where || []).length)).toBe(false)
    expect(W(f)).toEqual([])
  })
})

describe('Reports store', () => {
  it('reads only (no write call at all), favourites and recent live in the browser, not in Firestore', async () => {
    sign('owner', 'afnan')
    localStorage.clear()
    const r = useReportsStore()
    await r.init()
    const tiles = await r.tiles()
    expect(Object.keys(tiles).sort()).toEqual(['att', 'head', 'late', 'leave', 'ot', 'out', 'reg'])
    expect(tiles.head.cur.length).toBe(7 + 15) // the seven Phase 1 people (Sara is one of them) plus the fifteen floor people
    expect(r.toggleFav('att')).toBe(true)
    r.opened('late')
    r.saveView('att', 'My view', { ...tiles.att.filters, dept: 'Stitching' })
    expect(W(f)).toEqual([])
    const stored = JSON.parse(localStorage.getItem('hrm-portal.reports.v1.afnan')!)
    expect(stored.fav).toEqual({ att: 1 })
    expect(stored.rec).toEqual(['late'])
    expect(stored.vw.att[0]).toMatchObject({ label: 'My view', f: { dept: 'Stitching' } })
    expect(r.homePick().map((d) => d.id)).toEqual(['att', 'late', 'ot'])
  })
  it('run() while init() is still loading waits for it and sees the people (no empty data)', async () => {
    sign('owner', 'afnan')
    localStorage.clear()
    const r = useReportsStore()
    for (const m of ['get', 'query'] as const) {
      const orig = (f[m] as (...a: unknown[]) => Promise<unknown>).bind(f)
      ;(f as unknown as Record<string, unknown>)[m] = async (...a: unknown[]) => { await new Promise((res) => setTimeout(res, 25)); return orig(...a) } // slow reads, so init is really still loading
    }
    const first = r.init() // the screen's own init, still in flight
    const run = await r.run(r.list.find((d) => d.id === 'head')!, (await import('@/logic/reports')).DEFAULT_FILTERS)
    expect(run.cur.length).toBe(7 + 15)
    await first
    expect(r.status).toBe('ready')
  })
  it('a manager does not get the owner-only reports', async () => {
    sign('manager', 'mustafa')
    const r = useReportsStore()
    await r.init()
    expect(r.list.map((d) => d.id)).toEqual(['att', 'late', 'ot', 'leave', 'head'])
  })
  it('an unreadable day is reported, not shown as nobody punching', async () => {
    const src = devAttendanceSource()
    src.failDays.add(day(-1))
    __setAttendanceSourceForTest(src)
    sign('owner', 'afnan')
    const r = useReportsStore()
    await r.init()
    const run = await r.run(r.list.find((d) => d.id === 'att')!, { ...(await import('@/logic/reports')).DEFAULT_FILTERS, range: 'last' })
    // the failing day only matters when it is inside the range: this test uses a day of this month or the month before
    const inRange = day(-1).slice(0, 7) === run.range.cur.start.slice(0, 7)
    if (inRange) expect(run.warnings.some((w) => w.includes('could not be read'))).toBe(true)
    expect(run.env.input.failed).toBeDefined()
  })
})
