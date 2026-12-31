// Sweep of 20 Dec 2026 over the attendance, request and kiosk stores: each fix below has a test that fails on the code before it. Fake people only.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { pinMidMonthDay } from './pinDay'
import { createPinia, setActivePinia } from 'pinia'
import { __setSessionForTest } from '@/auth/session'
import { __setAdapterForTest, __setAttendanceSourceForTest } from '@/data/provider'
import { devFixtureAdapter } from '@/data/devFixtures'
import { FakeAttendanceSource } from '@/data/attendanceSource'
import type { FakeAdapter } from '@/data/fakeAdapter'
import { useAttendanceStore } from '@/stores/attendance'
import { useShiftRequestsStore } from '@/stores/shiftRequests'
import { useRequestsStore } from '@/stores/requests'
import { useLeaveStore } from '@/stores/leave'
import { useOvertimeStore } from '@/stores/overtime'
import { useShiftsStore } from '@/stores/shifts'
import { useKioskStore } from '@/stores/kiosk'
import * as K from '@/logic/kiosk'
import * as R from '@/logic/shiftRequests'
import * as S from '@/logic/shifts'
import { DEPT_DOC_ID } from '@/logic/departments'
import { countsOn } from '@/logic/policyStart'
import { boot, flushPromises } from './helpers'

pinMidMonthDay()

const day = (n: number) => new Date(Date.now() + 5 * 3600000 + n * 86400000).toISOString().slice(0, 10)
const W = (f: FakeAdapter) => f.calls.filter((c) => c.op === 'set' || c.op === 'add' || c.op === 'update')
const q = (s: string) => document.querySelector<HTMLElement>(s)
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
function sign(role: 'owner' | 'manager' | 'worker', username: string) {
  setActivePinia(createPinia())
  __setSessionForTest({ status: 'signedIn', uid: 'u-' + username, username, email: username + '@groovy.op', name: 'Real ' + username, title: '', role, rawRole: role, empId: null, source: 'claims', dev: false })
}
/** Make every read of one collection (and optionally one document) fail with a plain connection error. */
function breakReads(f: FakeAdapter, collection: string, id?: string) {
  const get = f.get.bind(f)
  const query = f.query.bind(f)
  f.get = async (c: string, i: string) => {
    if (c === collection && (!id || i === id)) throw new Error('network down')
    return get(c, i)
  }
  if (!id) {
    f.query = async (c: string, ...rest: any[]) => {
      if (c === collection) throw new Error('network down')
      return (query as any)(c, ...rest)
    }
  }
}
// the most recent day before today that is not a Sunday and is in this month (the fixture policy counts from the 1st)
const workDay = () => {
  for (let n = -1; n >= -6; n--) {
    const d = day(n)
    if (new Date(d + 'T00:00:00Z').getUTCDay() !== 0 && d >= day(0).slice(0, 8) + '01') return d
  }
  return ''
}
let f: FakeAdapter
beforeEach(() => {
  vi.unstubAllEnvs()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  f = devFixtureAdapter({ floor: true })
  __setAdapterForTest(f)
  __setAttendanceSourceForTest(new FakeAttendanceSource())
})
afterEach(() => {
  __setAdapterForTest(null)
  __setAttendanceSourceForTest(null)
  vi.unstubAllEnvs()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('1. a failed Policy or Department List read is an error with a retry, never an empty policy', () => {
  it('Policy read fails: baseStatus is error (not ready) and the people are not judged against {}', async () => {
    sign('owner', 'afnan')
    breakReads(f, 'hrm_policies', 'main')
    const a = useAttendanceStore()
    await a.loadBase()
    expect(a.baseStatus).toBe('error')
    expect(a.baseError).toMatch(/Could not load/)
  })
  it('Department List read fails: error too, because a department shift would silently not apply', async () => {
    sign('owner', 'afnan')
    breakReads(f, 'settings', DEPT_DOC_ID)
    const a = useAttendanceStore()
    await a.loadBase()
    expect(a.baseStatus).toBe('error')
  })
  it('a missing Department List document is fine (built-in table only)', async () => {
    sign('owner', 'afnan')
    const a = useAttendanceStore()
    await a.loadBase()
    expect(a.baseStatus).toBe('ready')
  })
  it('the Attendance screen shows the error with a Try again button, and the button loads it once the connection is back', async () => {
    breakReads(f, 'hrm_policies', 'main')
    await boot({ role: 'owner', path: '/attendance', adapter: f })
    await settle()
    expect(q('[role=alert]')!.textContent).toContain('Could not load attendance')
    expect(q('[data-testid=att-retry]')).toBeTruthy()
    f.get = Object.getPrototypeOf(f).get.bind(f) // the connection is back
    q('[data-testid=att-retry]')!.click()
    await settle()
    expect(q('[data-testid=att-retry]')).toBeNull()
    expect(q('[data-tab=daily]')).toBeTruthy()
  })
})

describe('2. the daily view carries leaveUnread and shiftRequestsUnread', () => {
  it('both flags are false on a clean read and true when those reads fail', async () => {
    sign('owner', 'afnan')
    const a = useAttendanceStore()
    const ok = await a.loadDay(day(-1))
    expect(ok.leaveUnread).toBe(false)
    expect(ok.shiftRequestsUnread).toBe(false)
    breakReads(f, 'leave_requests')
    breakReads(f, 'shift_requests')
    const bad = await a.loadDay(day(-1))
    expect(bad.leaveUnread).toBe(true)
    expect(bad.shiftRequestsUnread).toBe(true)
  })
  it('the screen says so in plain grey banners', async () => {
    breakReads(f, 'leave_requests')
    breakReads(f, 'shift_requests')
    await boot({ role: 'owner', path: '/attendance', adapter: f })
    await settle()
    const l = q('[data-testid=day-leave-unread]')!
    const s = q('[data-testid=day-srq-unread]')!
    expect(l.className).toContain('gray')
    expect(s.className).toContain('gray')
    expect(l.className + s.className).not.toMatch(/blue|green/)
  })
})

describe('4. approving a shift request is refused when it touches a day inside a PAID payslip', () => {
  const seed = async (status: string) => {
    await f.set('shift_requests', 'sqp', { employeeId: 'EMP-0101', employeeName: 'Zubair Anwar', department: 'Stitching', shift: 'office', fromDate: day(-3), toDate: day(-2), reason: 'Covering the front desk.', status: 'waiting', requestedBy: 'afnan', requestedByName: 'Afnan', createdAt: 1, decidedBy: '', decidedByName: '', decidedAt: 0, decisionNote: '' }, { merge: false })
    await f.set('payslips', 'sp1', { employeeId: 'EMP-0101', status, month: day(-3).slice(0, 7), periodStart: day(-3).slice(0, 7) + '-01', periodEnd: day(-3).slice(0, 7) + '-31' }, { merge: false })
  }
  it('paid: refused with the payslip words, the request stays waiting, nothing is written', async () => {
    await seed('paid')
    sign('owner', 'afnan')
    const s = useShiftRequestsStore()
    await s.load()
    f.calls.length = 0
    const r = await s.answer('sqp', 'approve')
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/PAID payslip/)
    expect(r.message).toMatch(/shift on it/)
    expect(W(f)).toEqual([])
    expect(f.peek('shift_requests', 'sqp')!.status).toBe('waiting')
  })
  it('a draft payslip does not block, and a reject is never blocked', async () => {
    await seed('draft')
    sign('owner', 'afnan')
    const s = useShiftRequestsStore()
    await s.load()
    const r = await s.answer('sqp', 'approve')
    expect(r.ok).toBe(true)
    await seed('paid')
    await f.update('shift_requests', 'sqp', { status: 'waiting' })
    await s.load()
    expect((await s.answer('sqp', 'reject')).ok).toBe(true)
  })
  it('fails closed when the payslips cannot be read', async () => {
    await seed('paid')
    sign('owner', 'afnan')
    const s = useShiftRequestsStore()
    await s.load()
    breakReads(f, 'payslips')
    const r = await s.answer('sqp', 'approve')
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/Could not read the payslips/)
    expect(f.peek('shift_requests', 'sqp')!.status).toBe('waiting')
  })
  it('guardDays: the past part of the request only; a standing or future request reaches back nowhere', () => {
    expect(R.guardDays({ fromDate: '2026-12-10', toDate: '2026-12-12' }, '2026-12-20')).toEqual(['2026-12-10', '2026-12-11', '2026-12-12'])
    expect(R.guardDays({ fromDate: '2026-12-19', toDate: '2026-12-30' }, '2026-12-20')).toEqual(['2026-12-19', '2026-12-20'])
    expect(R.guardDays({ fromDate: '2026-12-25', toDate: '2026-12-26' }, '2026-12-20')).toEqual([])
    expect(R.guardDays({ fromDate: '', toDate: '' }, '2026-12-20')).toEqual(['2026-12-20'])
  })
})

describe('5. approving an attendance request never silently replaces a standing correction', () => {
  it('refused with a clear message; the existing correction and the request are untouched', async () => {
    vi.stubEnv('VITE_CORRECTIONS_WRITE', 'live')
    const d = day(-2)
    await f.set('attendance_requests', 'arx', { employeeId: 'EMP-0101', employeeName: 'Zubair Anwar', employeeUsername: 'zubair', day: d, reason: 'Forgot to punch', fix: 'OUT', time: '18:05', note: 'Left on time but forgot to punch out.', status: 'waiting', createdAt: 1, decidedBy: '', decidedByName: '', decidedAt: 0, decisionNote: '' }, { merge: false })
    const mine = { employeeId: 'EMP-0101', employeeName: 'Zubair Anwar', date: d, type: 'day_present', ops: [], dayStatus: 'present', reason: 'The machine was down all morning that day.', status: 'active', by: 'mustafa', byName: 'Mustafa', at: 5, edits: [] }
    await f.set('attendance_corrections', 'EMP-0101_' + d, mine, { merge: false })
    sign('owner', 'afnan')
    const rq = useRequestsStore()
    await rq.loadAtt()
    f.calls.length = 0
    const r = await rq.decideAtt('arx', 'approve')
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/already has a correction/)
    expect(W(f)).toEqual([])
    expect(f.peek('attendance_corrections', 'EMP-0101_' + d)).toMatchObject({ type: 'day_present', by: 'mustafa' })
    expect(f.peek('attendance_requests', 'arx')!.status).toBe('waiting')
  })
  it('a VOID correction does not stand in the way', async () => {
    vi.stubEnv('VITE_CORRECTIONS_WRITE', 'live')
    const d = day(-2)
    await f.set('attendance_requests', 'arx', { employeeId: 'EMP-0101', employeeName: 'Zubair Anwar', employeeUsername: 'zubair', day: d, reason: 'Forgot to punch', fix: 'OUT', time: '18:05', note: 'Left on time but forgot to punch out.', status: 'waiting', createdAt: 1, decidedBy: '', decidedByName: '', decidedAt: 0, decisionNote: '' }, { merge: false })
    await f.set('attendance_corrections', 'EMP-0101_' + d, { employeeId: 'EMP-0101', employeeName: 'Zubair Anwar', date: d, type: 'day_present', ops: [], dayStatus: 'none', reason: 'Voided: wrong person.', status: 'void', by: 'mustafa', byName: 'Mustafa', at: 5, edits: [] }, { merge: false })
    sign('owner', 'afnan')
    const rq = useRequestsStore()
    await rq.loadAtt()
    expect((await rq.decideAtt('arx', 'approve')).ok).toBe(true)
  })
})

describe('6. "Correct a day": the person picks which punch of the day is wrong', () => {
  it('fixing an OUT punch typed IN by the K40 offers the day\'s punches in 12-hour time and replaces the chosen one', async () => {
    const d = day(-1)
    const feed = new FakeAttendanceSource({ [d]: { '101': { p1: { time: '09:02', type: 'in', date: d, timestamp: d + ' 09:02:00' }, p2: { time: '17:40', type: 'in', date: d, timestamp: d + ' 17:40:00' } } } })
    __setAttendanceSourceForTest(feed)
    await boot({ role: 'owner', path: '/attendance', adapter: f })
    await settle()
    q('[data-testid=open-corr]')!.click()
    await settle()
    const set = (sel: string, v: string) => {
      const el = q(sel) as HTMLInputElement
      el.value = v
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }
    set('#sbc-p', 'EMP-0101')
    set('#sbc-d', d)
    await settle()
    set('#sbc-w', 'fix')
    await settle()
    const sel = q('[data-testid=corr-from]') as HTMLSelectElement
    expect([...sel.options].map((o) => o.textContent)).toEqual(['9:02 am', '5:40 pm'])
    expect(sel.value).toBe('17:40') // fixing an OUT starts on the last punch of the day
    set('#sbc-t', '18:30')
    set('#sbc-r', 'The exit punch was taken late by the machine.')
    await settle()
    f.calls.length = 0
    q('[data-testid=corr-save]')!.click()
    await settle()
    const w = W(f).find((c) => c.collection === 'attendance_corrections')
    expect(w).toBeTruthy()
    expect(w!.data).toMatchObject({ type: 'fix_time', ops: [{ action: 'replace', from: '17:40', time: '18:30', punchType: 'out' }] })
  })
})

describe('7. decisions are built from a fresh read', () => {
  it('leave: a rejection of a request someone else already decided is refused', async () => {
    sign('owner', 'afnan')
    const l = useLeaveStore()
    await l.load(true)
    const pend = l.rows.find((r) => r.status === 'pending')!
    await f.update('leave_requests', pend._id!, { status: 'approved', rev: 7 })
    f.calls.length = 0
    const r = await l.decide(pend._id!, 'reject', 'Not this week')
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/changed by someone else/)
    expect(W(f)).toEqual([])
  })
  it('overtime: the decision keeps the STORED approval\'s history, not the screen\'s older copy', async () => {
    const d = workDay()
    __setAttendanceSourceForTest(new FakeAttendanceSource({ [d]: { '101': { p1: { time: '09:00', type: 'in', date: d, timestamp: d + ' 09:00:00' }, p2: { time: '21:00', type: 'out', date: d, timestamp: d + ' 21:00:00' } } } }))
    sign('owner', 'afnan')
    const o = useOvertimeStore()
    await o.load(d.slice(0, 7))
    const row = o.list.find((r) => r.e._id === 'EMP-0101' && r.x.d === d)
    expect(row).toBeTruthy() // the feed really holds an overtime day
    // someone decided this day after the page loaded: the stored document carries an earlier edit the screen does not know about
    const id = S.otApprovalId('EMP-0101', d)
    await f.set('overtime_approvals', id, { employeeId: 'EMP-0101', employeeName: 'Zubair Anwar', date: d, kind: 'weekday', computedMinutes: row!.x.m, approvedMinutes: 30, status: 'approved', by: 'mustafa', byName: 'Mustafa', at: 1, edits: [{ by: 'marker-edit', at: 0 }] }, { merge: false })
    f.calls.length = 0
    const r = await o.decide('EMP-0101', d, 'rejected', null)
    expect(r.ok).toBe(true)
    const w = W(f).find((c) => c.collection === 'overtime_approvals')
    expect(JSON.stringify(w?.data)).toContain('marker-edit') // the stored earlier edit rode along into the new document
  })
  it('shift timings: a save from a stale page is refused when the stored templates moved', async () => {
    vi.stubEnv('VITE_SHIFT_SETTINGS_WRITE', 'live')
    sign('owner', 'afnan')
    const s = useShiftsStore()
    await s.load()
    const input = Object.fromEntries(S.TEMPLATE_ORDER.map((k) => [k, { ...S.DEFAULT_TEMPLATES[k] }])) as any
    input.cutting = { ...input.cutting, start: '07:00', end: '15:00' }
    await f.update('hrm_policies', 'main', { shiftTemplates: { cutting: { start: '08:00', end: '16:00', lunchMinutes: 45 } } }) // someone else saved meanwhile
    f.calls.length = 0
    const r = await s.save(input, 'Moving cutting earlier')
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/changed by someone else/)
    expect(W(f).filter((c) => !(c.collection === 'hrm_public' && c.id === 'shifts'))).toEqual([]) // re-reading the moved policy refreshes the worker copy of the shift rules, nothing else
  })
})

describe('8. the kiosk', () => {
  const people = [
    { id: 'a', name: 'A', machineId: '10017', department: 'Cutting' },
    { id: 'b', name: 'B', machineId: '20017', department: 'Cutting' },
    { id: 'c', name: 'C', machineId: '55', department: 'Cutting' },
  ]
  it('two machine ids that end in the same four digits are refused, never settled by taking the first', () => {
    const r = K.lookupByMachineId(people, '0017')
    expect(r).toEqual({ error: K.KIOSK_AMBIGUOUS })
    expect(K.findByMachineId(people, '0017')).toBeNull()
    expect(K.lookupByMachineId(people, '0055')).toEqual({ worker: people[2] })
    expect(K.lookupByMachineId(people, '9999')).toBeNull()
  })
  it('the shift choices come from the policy templates in 12-hour time, not a fixed list', () => {
    const pol = S.shiftPolicy({ shiftTemplates: { stitching: { start: '08:30', end: '17:30', lunchMinutes: 45 } } })
    const opts = K.kioskShiftOptions(pol.templates)
    expect(opts).toContain('Stitching, 8:30 am to 5:30 pm')
    expect(opts.some((o) => /^Cleaning/.test(o))).toBe(false)
    expect(opts.every((o) => !/\b(1[3-9]|2[0-3]):/.test(o))).toBe(true)
    expect(K.detailFields(opts)['Shift change'].find((x) => x.label === 'New shift')!.options).toEqual(opts)
    expect(K.buildKioskRequest({ worker: { id: 'a', name: 'A', machineId: '17', department: 'Cutting' }, type: 'Shift change', values: { 'From date': day(1), 'New shift': 'Stitching, 8:30 am to 5:30 pm', Reason: 'Cover' }, confirmedInPerson: true, via: 'supervisor' }, 'afnan', 'Afnan', 1, opts)).toHaveProperty('data')
    expect(K.buildKioskRequest({ worker: { id: 'a', name: 'A', machineId: '17', department: 'Cutting' }, type: 'Shift change', values: { 'From date': day(1), 'New shift': 'Morning, 6:00 to 14:00', Reason: 'Cover' }, confirmedInPerson: true, via: 'supervisor' }, 'afnan', 'Afnan', 1, opts)).toHaveProperty('error')
  })
  it('the leave type is asked for, from the leave module\'s own list (no unpaid), not hard-coded to Casual', () => {
    expect(K.KIOSK_LEAVE_TYPES).toEqual(['Annual', 'Casual', 'Sick'])
    expect(K.stationDetails('leave', { from: day(1), to: day(1), why: 'x', ltype: 'Sick' }).values['Leave type']).toBe('Sick')
    expect(K.stationDetails('leave', { from: day(1), to: day(1), why: 'x' }).values['Leave type']).toBe('') // not chosen: the builder then refuses it
  })
  it('the station: an ambiguous ID shows the message; the station goes back to home after 25 s idle', async () => {
    await f.set('employees', 'EMP-0098', { name: 'Kamran Ali', department: 'Cutting', k40UserId: '10017', status: 'active', paygrade: 'P1' }, { merge: false })
    await f.set('employees', 'EMP-0099', { name: 'Imran Ali', department: 'Cutting', k40UserId: '20017', status: 'active', paygrade: 'P1' }, { merge: false })
    const idleTimers: Array<() => void> = []
    const real = globalThis.setTimeout
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number, ...a: unknown[]) => {
      if (ms === K.KIOSK_IDLE_MS) {
        idleTimers.push(fn)
        return 0 as any
      }
      return (real as any)(fn, ms, ...a)
    }) as any)
    await boot({ role: 'owner', path: '/kiosk-station', adapter: f })
    await settle()
    const tap = async (s: string) => {
      q(s)!.click()
      await flushPromises()
    }
    expect(idleTimers).toHaveLength(0) // no clock on the home step
    await tap('[data-act=adv]')
    expect(idleTimers).toHaveLength(1) // a worker is mid-way: the clock runs
    for (const d of ['0', '0', '1', '7']) {
      ;[...document.querySelectorAll<HTMLElement>('.kr-key')].find((b) => b.textContent === d)!.click()
      await flushPromises()
    }
    await tap('[data-testid=station-next]')
    expect(q('[data-testid=station-bad]')!.textContent).toBe(K.KIOSK_AMBIGUOUS)
    q('[data-testid=kiosk-station]')!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(idleTimers).toHaveLength(2) // a touch restarts the 25 seconds
    expect(document.querySelector('.kr-key')).toBeTruthy() // still on the ID step
    idleTimers[idleTimers.length - 1]() // 25 s without a touch
    await flushPromises()
    expect(document.querySelector('[data-act=adv]')).toBeTruthy() // home again
    expect(document.querySelector('.kr-key')).toBeNull()
  })
  it('the kiosk store builds its shift choices from the loaded policy', async () => {
    sign('owner', 'afnan')
    await f.update('hrm_policies', 'main', { shiftTemplates: { stitching: { start: '08:30', end: '17:30', lunchMinutes: 45 } } })
    const k = useKioskStore()
    await k.loadWorkers()
    expect(k.shiftOptions).toContain('Stitching, 8:30 am to 5:30 pm')
  })
})

describe('9. today is read at the moment of use, and read faults are said as faults', () => {
  it('attendance: a page left open across midnight judges the new day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
    sign('owner', 'afnan')
    const a = useAttendanceStore()
    await a.loadBase()
    expect(a.today).toBe('2026-12-20')
    vi.setSystemTime(new Date('2026-12-21T10:00:00Z'))
    await a.loadDay('2026-12-21')
    expect(a.today).toBe('2026-12-21')
  })
  it('leave: a connection fault on the policy says so, not "Leave is not switched on yet"', async () => {
    sign('owner', 'afnan')
    breakReads(f, 'hrm_policies', 'main')
    const l = useLeaveStore()
    await l.load(true)
    expect(l.readFault).toBe(true)
    const r = await l.submitOnBehalf('EMP-0101', { type: 'casual', from: day(5), to: day(5), reason: 'Family' } as any)
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/connection problem/)
    expect(r.message).not.toMatch(/not switched on/)
  })
  it('leave: a connection fault on the people list is a screen error, not an empty list', async () => {
    sign('owner', 'afnan')
    breakReads(f, 'employees')
    const l = useLeaveStore()
    await l.load(true)
    expect(l.status).toBe('error')
  })
})

describe('10. early leaves and missing punch-outs before earlyLeaveDeductFrom are listed; only the deduction waits', () => {
  const pol = { attendanceCountsFrom: '2026-12-01', shiftTemplatesActive: true, shiftTemplatesFrom: '2026-12-01', earlyLeaveDeductFrom: '2027-01-05' }
  it('countsOn(early) is true from the template start; deductsOn is false until earlyLeaveDeductFrom', () => {
    expect(countsOn(pol, '2026-12-10', 'early')).toBe(true)
    expect(S.deductsOn(pol, '2026-12-10')).toBe(false)
    expect(S.deductsOn(pol, '2027-01-05')).toBe(true)
  })
  it('a missing punch-out before the deduction start is counted and listed in the tally but adds no deduction', () => {
    const emp = { _id: 'e1', name: 'E', department: 'Cutting', shiftStart: '09:00', shiftEnd: '18:00' }
    const facts = S.dayFacts(emp, '2026-12-10', [{ time: '09:00', type: 'in' }], S.shiftPolicy(pol), null, true, [])
    const t = S.tallyDay(S.tallyNew(), facts, '2026-12-10', pol)
    expect(t.missingOut).toBe(1)
    expect(t.missingOutDays).toHaveLength(1)
    expect(t.missingOutDed).toBe(0)
  })
})

describe('11. the excuse list skips approved-leave days, and an excuse cannot be submitted twice at once', () => {
  it('a missing punch-out on a day of approved leave is not offered to excuse; without the leave it is', async () => {
    const d = workDay()
    expect(d).not.toBe('')
    __setAttendanceSourceForTest(new FakeAttendanceSource({ [d]: { '101': { p1: { time: '09:00', type: 'in', date: d, timestamp: d + ' 09:00:00' } } } }))
    sign('owner', 'afnan')
    const a = useAttendanceStore()
    const before = await a.loadMonth(d.slice(0, 7))
    expect(before.outList.some((o) => o.empId === 'EMP-0101' && o.date === d && o.kind === 'missingOut')).toBe(true)
    await f.set('leave_requests', 'lvx', { employeeId: 'EMP-0101', employeeName: 'Zubair Anwar', employeeUsername: 'zubair', type: 'casual', from: d, to: d, dates: [d], days: 1, halfDay: false, reason: 'Family', status: 'approved', requestedBy: 'afnan', requestedByName: 'Afnan', createdAt: 1, edits: [], rev: 1 }, { merge: false })
    const after = await useAttendanceStore().loadMonth(d.slice(0, 7))
    expect(after.outList.some((o) => o.empId === 'EMP-0101' && o.date === d)).toBe(false)
  })
  it('excuse(): a second click while the first is saving is refused and writes once', async () => {
    sign('owner', 'afnan')
    const a = useAttendanceStore()
    await a.loadBase()
    f.calls.length = 0
    const [r1, r2] = await Promise.all([a.excuse('EMP-0101', day(-1), 'missingOut', 'machine_fault'), a.excuse('EMP-0101', day(-1), 'missingOut', 'machine_fault')])
    expect([r1.ok, r2.ok].sort()).toEqual([false, true])
    expect([r1.message, r2.message].join(' ')).toMatch(/already being excused/)
    expect(W(f).filter((c) => c.collection === 'attendance_excuses')).toHaveLength(1)
  })
})
