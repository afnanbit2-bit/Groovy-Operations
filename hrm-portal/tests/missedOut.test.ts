// The bell's "you did not punch out" warning: which days are told, the wording, one notice per day for ever, and who may write it.
import { describe, it, expect } from 'vitest'
import { workerMonth, type WorkerInput } from '@/logic/workerAttendance'
import { daysToWarn, missedOutId, missedOutNotice } from '@/logic/missedOut'
import * as C from '@/logic/corrections'
import * as S from '@/logic/shifts'
import { FakeAdapter } from '@/data/fakeAdapter'
import { ScopedStore } from '@/data/scope'
import type { Actor } from '@/data/types'
import { afterEach, beforeEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { __setAttendanceSourceForTest } from '@/data/provider'
import { devAttendanceSource } from '@/data/devAttendance'
import { boot, flushPromises } from './helpers'

const TODAY = '2026-12-22' // a Tuesday
const POL = { shiftTemplatesActive: true, shiftTemplatesFrom: '2026-12-01', attendanceCountsFrom: '2026-12-01', defaultShiftStart: '09:00', defaultShiftEnd: '18:00', lateGraceMinutes: 30, lateCountBeforeAbsent: 3, earlyLeaveCountBeforeAbsent: 3, missingOutCountBeforeAbsent: 3, earlyLeaveDeductFrom: '2026-12-01', holidays: [] }
const ME = { _id: 'EMP-1', name: 'Sara', k40UserId: '17', department: '', joinDate: '2020-01-01', status: 'active' }
const P = (date: string, t: string, type = 'in') => ({ date, time: t, type, timestamp: date + ' ' + t + ':00' })
const inOnly = (d: string) => [P(d, '09:03')]
const full = (d: string) => [P(d, '09:00'), P(d, '18:00', 'out')]
const exc = (date: string) => ({ employeeId: 'EMP-1', employeeName: 'x', date, kind: 'missingOut', reason: 'machine_fault', by: 'mustafa', byName: 'x', at: 1 })
const month = (extra: Partial<WorkerInput> = {}) =>
  workerMonth({
    me: ME, policy: POL, today: TODAY,
    punches: {
      [TODAY]: inOnly(TODAY), // today is not over: never told
      '2026-12-21': full('2026-12-21'),
      '2026-12-19': inOnly('2026-12-19'), // missed
      '2026-12-17': inOnly('2026-12-17'), // missed
      '2026-12-16': inOnly('2026-12-16'), // excused by HR (when passed)
      '2026-12-15': inOnly('2026-12-15'), // corrected by HR (when passed)
    },
    ...extra,
  })

describe('which days are told', () => {
  it('a past working day with an In and no Out, oldest first; today is not', () => {
    const w = daysToWarn(month())
    expect(w).toEqual(['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-19'])
    expect(w).not.toContain(TODAY)
    expect(w).not.toContain('2026-12-20')
  })
  it('a Sunday and a named holiday with no punches are skipped', () => {
    const hol = { ...POL, holidays: [{ date: '2026-12-18', name: 'Test holiday' }] }
    const w = daysToWarn(month({ policy: hol }))
    expect(w).not.toContain('2026-12-20')
    expect(w).not.toContain('2026-12-18')
  })
  it('an In with no Out on a Sunday is told only because the staff engine counts it as a worked day (the screen shows it red too)', () => {
    const m = workerMonth({ me: ME, policy: POL, today: TODAY, punches: { '2026-12-20': inOnly('2026-12-20') } })
    expect(m.days.find((x) => x.date === '2026-12-20')!.kind).toBe('noout')
    expect(daysToWarn(m)).toEqual(['2026-12-20'])
  })
  it('a day HR excused is skipped', () => {
    expect(daysToWarn(month({ excuses: S.excuseMap([exc('2026-12-16')]) }))).not.toContain('2026-12-16')
  })
  it('a day HR corrected (an Out added) is skipped', () => {
    const corr = C.map([{ employeeId: 'EMP-1', employeeName: 'x', date: '2026-12-15', type: 'add_punch', ops: [{ action: 'add', from: '', time: '18:00', punchType: 'out' }], dayStatus: C.DAY_STATUS_OF['add_punch' as C.CorrType], reason: 'The machine was down.', status: 'active', edits: [] }])
    expect(daysToWarn(month({ corrMap: corr }))).not.toContain('2026-12-15')
  })
  it('nothing is told when the shift rules could not be read (nothing is judged)', () => {
    expect(daysToWarn(month({ policy: null }))).toEqual([])
    expect(daysToWarn(null)).toEqual([])
  })
})

describe('the notice', () => {
  const m = month()
  const n = missedOutNotice(m, '2026-12-17', 'sara', 1700000000000)
  it('has a fixed id per person and day', () => expect(missedOutId('EMP-1', '2026-12-17')).toBe('EMP-1_missedout_2026-12-17'))
  it('is for the worker alone, unread, and uses only the stored keys', () => {
    expect(n).toMatchObject({ type: 'missed_punch_out', forUser: 'sara', forRole: '', relatedTo: '2026-12-17', readBy: [], actionRequired: false, actionUrl: '' })
    expect(Object.keys(n).sort()).toEqual(['actionRequired', 'actionUrl', 'createdAt', 'forRole', 'forUser', 'message', 'priority', 'readBy', 'relatedTo', 'title', 'type'])
  })
  it('says HR, a 12-hour time, plain words: no name, no em dash', () => {
    expect(n.message).toBe('You did not punch out on Thu 17 Dec. You punched in at 9:03 am. Ask HR to fix it from Attendance Requests.')
    expect(n.title).toBe('You did not punch out')
    expect(`${n.title} ${n.message}`).not.toMatch(/—|–|Mustafa|Afnan|Ammar/)
  })
})

const seed = () => ({ employees: { 'EMP-1': { name: 'Sara', username: 'sara' }, 'EMP-2': { name: 'Bilal', username: 'bilal' } }, hrm_notifications: {} as Record<string, Record<string, unknown>> })
const sara: Actor = { role: 'worker', uid: 'u1', username: 'sara', empId: 'EMP-1' }
const sets = (f: FakeAdapter) => f.calls.filter((c) => c.op === 'set' && c.collection === 'hrm_notifications')

describe('createOwnNoticeOnce', () => {
  const doc = () => missedOutNotice(month(), '2026-12-17', 'sara', 1)
  it('writes the first time and never again, not even over a notice the worker already dismissed', async () => {
    const f = new FakeAdapter(seed())
    const s = new ScopedStore(f, sara)
    const id = missedOutId('EMP-1', '2026-12-17')
    expect(await s.createOwnNoticeOnce(id, doc())).toBe(true)
    expect(await s.createOwnNoticeOnce(id, doc())).toBe(false)
    await s.updateSelf('Notification', id, { readBy: ['sara'] })
    expect(await s.createOwnNoticeOnce(id, doc())).toBe(false)
    expect((await f.get('hrm_notifications', id))!.readBy).toEqual(['sara'])
    expect(sets(f)).toHaveLength(1)
  })
  it('refuses another person id, another person address, a role address and an extra key', async () => {
    const f = new FakeAdapter(seed())
    const s = new ScopedStore(f, sara)
    await expect(s.createOwnNoticeOnce(missedOutId('EMP-2', '2026-12-17'), doc())).rejects.toThrow()
    await expect(s.createOwnNoticeOnce(missedOutId('EMP-1', '2026-12-17'), { ...doc(), forUser: 'bilal' })).rejects.toThrow()
    await expect(s.createOwnNoticeOnce(missedOutId('EMP-1', '2026-12-17'), { ...doc(), forUser: '', forRole: 'all' })).rejects.toThrow()
    await expect(s.createOwnNoticeOnce(missedOutId('EMP-1', '2026-12-17'), { ...doc(), extra: 1 })).rejects.toThrow()
    await expect(s.createOwnNoticeOnce('EMP-1_anything', doc())).rejects.toThrow()
    expect(sets(f)).toHaveLength(0)
  })
  it('is for a worker only, and the read-only account writes nothing', async () => {
    const f = new FakeAdapter(seed())
    await expect(new ScopedStore(f, { role: 'owner', uid: 'u9', username: 'afnan', empId: null }).createOwnNoticeOnce(missedOutId('EMP-1', '2026-12-17'), doc())).rejects.toThrow()
    await expect(new ScopedStore(f, { ...sara, readOnly: true }).createOwnNoticeOnce(missedOutId('EMP-1', '2026-12-17'), doc())).rejects.toThrow()
    expect(sets(f)).toHaveLength(0)
  })
})

afterEach(() => {
  history.replaceState({}, '', '/')
  __setAttendanceSourceForTest(null)
})
async function settle() {
  for (let i = 0; i < 8; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 60))
  await flushPromises()
}
describe('a worker opens Attendance', () => {
  // pinned to a Thursday (Date only): the fake month skips Sundays, so on a Friday its "In, no Out" day (5 days back) disappears
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-10T07:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  it('gets one notice per missed day in the bell, and opening it again adds none', async () => {
    history.replaceState({}, '', '/?devatt=problems&devdeduct=later')
    __setAttendanceSourceForTest(devAttendanceSource())
    const adapter = devFixtureAdapter({ floor: true })
    await boot({ role: 'worker', path: '/attendance', adapter })
    await settle()
    const mine = adapter.calls.filter((c) => c.op === 'set' && c.collection === 'hrm_notifications' && String(c.id).includes('_missedout_'))
    expect(mine.length).toBeGreaterThan(0)
    expect(new Set(mine.map((c) => c.id)).size).toBe(mine.length)
    mine.forEach((c) => expect(c.id).toMatch(/^EMP-0042_missedout_\d{4}-\d{2}-\d{2}$/))
    expect(document.querySelector('[data-testid="bell-dot"]')).toBeTruthy()
    __setAttendanceSourceForTest(devAttendanceSource())
    await boot({ role: 'worker', path: '/attendance', adapter })
    await settle()
    const after = adapter.calls.filter((c) => c.op === 'set' && c.collection === 'hrm_notifications' && String(c.id).includes('_missedout_'))
    expect(after).toHaveLength(mine.length)
  })
  it('a manager gets no such notice, and a clean month writes nothing', async () => {
    history.replaceState({}, '', '/?devatt=problems')
    __setAttendanceSourceForTest(devAttendanceSource())
    const a1 = devFixtureAdapter({ floor: true })
    await boot({ role: 'manager', path: '/home', adapter: a1 })
    await settle()
    expect(a1.calls.filter((c) => c.collection === 'hrm_notifications' && String(c.id).includes('_missedout_'))).toHaveLength(0)
    history.replaceState({}, '', '/?devatt=clean')
    __setAttendanceSourceForTest(devAttendanceSource())
    const a2 = devFixtureAdapter({ floor: true })
    await boot({ role: 'worker', path: '/attendance', adapter: a2 })
    await settle()
    expect(a2.calls.filter((c) => c.collection === 'hrm_notifications' && String(c.id).includes('_missedout_'))).toHaveLength(0)
  })
  it('an unreadable record writes nothing and shows no error', async () => {
    history.replaceState({}, '', '/?devatt=problems')
    __setAttendanceSourceForTest(devAttendanceSource())
    const adapter = devFixtureAdapter({ floor: true })
    adapter.denyWrite.add('hrm_notifications')
    await boot({ role: 'worker', path: '/attendance', adapter })
    await settle()
    expect(adapter.calls.filter((c) => c.op === 'set' && c.collection === 'hrm_notifications')).toHaveLength(0)
    expect(document.body.textContent).not.toMatch(/Could not/i)
  })
})
