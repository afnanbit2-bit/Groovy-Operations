// Holidays store over the fake adapter: what is written (and what is not) with the flag off and on, who may write, the one shared list, the gate, and the role matrix.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { __setSessionForTest } from '@/auth/session'
import { __setAdapterForTest } from '@/data/provider'
import { devFixtureAdapter } from '@/data/devFixtures'
import { gateAdapter, FeatureOffError } from '@/data/gate'
import type { FakeAdapter } from '@/data/fakeAdapter'
import { useHolidaysStore } from '@/stores/holidays'
import { useAttendanceStore } from '@/stores/attendance'
import { useLeaveStore } from '@/stores/leave'
import * as H from '@/logic/holidays'
import * as S from '@/logic/shifts'

const W = (f: FakeAdapter) => f.calls.filter((c) => c.op === 'set' || c.op === 'add' || c.op === 'update')
function sign(role: 'owner' | 'manager' | 'worker', username: string, dev = false) {
  setActivePinia(createPinia())
  __setSessionForTest({ status: 'signedIn', uid: 'u-' + username, username, email: username + '@groovy.op', name: 'Real ' + username, title: '', role, rawRole: role, empId: null, source: dev ? 'dev' : 'claims', dev })
}
const today = new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10)
const Y = today.slice(0, 4)
// a day this month, after the shift templates came in force (devFixtures: from the 1st of this month)
const inMonth = (d: number) => today.slice(0, 8) + String(d).padStart(2, '0')
let f: FakeAdapter
beforeEach(() => {
  vi.unstubAllEnvs()
  f = devFixtureAdapter({ floor: true })
  __setAdapterForTest(f)
})
afterEach(() => {
  __setAdapterForTest(null)
  vi.unstubAllEnvs()
})
const draftWith = (rows: Array<[string, string]>): H.Draft => ({ year: Y, err: '', rows: rows.map(([date, name]) => ({ ...H.blankRow(), date, name })) })

describe('save', () => {
  it('flag OFF (a real build): refuses, writes nothing, reads still work', async () => {
    vi.stubEnv('VITE_HOLIDAYS_WRITE', 'off') // switches are ON by default; simulate the build setting it to off
    sign('owner', 'afnan')
    const st = useHolidaysStore()
    await st.load()
    expect(st.status).toBe('ready')
    const r = await st.save(draftWith([[inMonth(20), 'Test Day']]), 'A fine reason')
    expect(r.ok).toBe(false)
    expect(r.message).toContain('VITE_HOLIDAYS_WRITE')
    expect(W(f)).toEqual([])
    expect(f.calls.some((c) => c.op === 'get' && c.collection === 'hrm_policies')).toBe(true)
  })
  it('flag ON, owner: the main app writes in the main app order and shape, plus the shared copy right after the policy', async () => {
    vi.stubEnv('VITE_HOLIDAYS_WRITE', 'live')
    sign('owner', 'afnan')
    const st = useHolidaysStore()
    await st.load()
    const d = draftWith([[inMonth(20), 'Test Day'], [inMonth(10), '  Other   Day ']])
    expect((await st.save(d, '')).message).toContain('reason')
    expect(W(f)).toEqual([])
    const r = await st.save(d, 'New office holidays.')
    expect(r.ok).toBe(true)
    const w = W(f)
    const copy = w.filter((c) => c.collection === 'hrm_public')
    expect(copy).toHaveLength(1)
    expect(copy[0]).toMatchObject({ op: 'set', id: 'holidays' })
    expect(Object.keys(copy[0].data!).sort()).toEqual(['holidays', 'updatedAt', 'updatedBy'])
    expect(copy[0].data!.holidays).toEqual(w[0].data!.holidays)
    w.splice(w.indexOf(copy[0]), 1)
    const leave = w.filter((c) => c.collection === 'hrm_policy_public') // the workers' leave copy holds the dates too, so a moved day off moves there as well
    expect(leave).toHaveLength(1)
    expect(leave[0].data!.leaveHolidays).toEqual([inMonth(10), inMonth(20)])
    w.splice(w.indexOf(leave[0]), 1) // the rest is the main app's three writes, untouched
    expect(w.map((c) => [c.op, c.collection])).toEqual([['update', 'hrm_policies'], ['set', 'policy_change_log'], ['set', 'hrm_notifications']])
    expect(w[0].id).toBe('main')
    expect(Object.keys(w[0].data!).sort()).toEqual(['holidays', 'lastUpdatedAt', 'lastUpdatedBy'])
    expect(w[0].data!.holidays).toEqual([{ date: inMonth(10), name: 'Other Day' }, { date: inMonth(20), name: 'Test Day' }])
    expect(w[1].data).toMatchObject({ policyKey: 'holidays', oldValue: [], newValue: w[0].data!.holidays, reason: 'New office holidays.' })
    expect(w[2].data).toMatchObject({ type: 'policy_change', forRole: 'all', relatedTo: w[1].data!.id })
    expect(String(w[2].data!.message)).toContain('Public holidays changed: added')
  })
  it('flag ON but a manager (Mustafa): refused, nothing written; a worker the same', async () => {
    vi.stubEnv('VITE_HOLIDAYS_WRITE', 'live')
    for (const [role, user] of [['manager', 'mustafa'], ['worker', 'sara']] as const) {
      f = devFixtureAdapter({ floor: true })
      __setAdapterForTest(f)
      sign(role, user)
      const st = useHolidaysStore()
      await st.load()
      expect(st.isOwner).toBe(false)
      const r = await st.save(draftWith([[inMonth(20), 'Test Day']]), 'A fine reason')
      expect(r.ok).toBe(false)
      expect(W(f)).toEqual([])
    }
  })
  it('duplicate days and no change write nothing', async () => {
    vi.stubEnv('VITE_HOLIDAYS_WRITE', 'live')
    sign('owner', 'afnan')
    const st = useHolidaysStore()
    await st.load()
    expect((await st.save(draftWith([[inMonth(20), 'A'], [inMonth(20), 'B']]), 'A fine reason')).message).toContain('already on the list')
    expect((await st.save(draftWith([]), 'A fine reason')).message).toBe('No change.')
    expect(W(f)).toEqual([])
  })
  it('an expected date saves and tells nobody; moving and confirming it tells everyone, in one row that moves', async () => {
    vi.stubEnv('VITE_HOLIDAYS_WRITE', 'live')
    sign('owner', 'afnan')
    const st = useHolidaysStore()
    await st.load()
    const d = draftWith([[inMonth(10), 'Eid al-Fitr']])
    d.rows[0] = { ...H.setRowName(d.rows[0], 'Eid al-Fitr'), days: 3 }
    expect((await st.save(d, 'Dates for the year')).ok).toBe(true)
    const days = (a: number, status: string) => [0, 1, 2].map((i) => ({ date: inMonth(a + i), name: 'Eid al-Fitr', status }))
    let w = W(f)
    expect(w.map((c) => c.collection)).not.toContain('hrm_notifications')
    expect(w.find((c) => c.collection === 'hrm_policies')!.data!.holidays).toEqual(days(10, 'expected'))
    expect(w.find((c) => c.collection === 'hrm_public')!.data!.holidays).toEqual(days(10, 'expected')) // the copy workers read carries the mark
    expect((await st.mark(H.holidayGroups(st.list)[0], 1, 'expected')).message).toMatch(/moved to .* still expected\. Everyone is told/)
    expect(st.list).toEqual(days(11, 'expected'))
    expect((await st.mark(H.holidayGroups(st.list)[0], 0, 'confirmed')).ok).toBe(true)
    expect(st.list).toEqual(days(11, 'confirmed'))
    w = W(f)
    const notes = w.filter((c) => c.collection === 'hrm_notifications').map((c) => String(c.data!.message))
    expect(notes).toHaveLength(2)
    expect(notes[0]).toContain(H.EXPECTED_UR)
    expect(notes[1]).toMatch(/confirmed/)
    const logs = w.filter((c) => c.collection === 'policy_change_log')
    expect(logs).toHaveLength(3) // every change is in the log
    expect(logs[1].data).toMatchObject({ oldValue: days(10, 'expected'), newValue: days(11, 'expected') })
  })
  it('a list somebody else changed meanwhile is not written over', async () => {
    vi.stubEnv('VITE_HOLIDAYS_WRITE', 'live')
    sign('owner', 'afnan')
    const st = useHolidaysStore()
    await st.load()
    await f.update('hrm_policies', 'main', { holidays: [{ date: inMonth(5), name: 'Theirs' }] })
    const n = W(f).length
    expect((await st.save(draftWith([[inMonth(20), 'Mine']]), 'A fine reason')).message).toMatch(/changed by someone else/)
    expect(W(f)).toHaveLength(n)
    expect(st.list).toEqual([{ date: inMonth(5), name: 'Theirs' }])
  })
  it('the store refuses when the rules refuse (denied write): not saved, the shared list is untouched', async () => {
    vi.stubEnv('VITE_HOLIDAYS_WRITE', 'live')
    sign('owner', 'afnan')
    f.denyWrite.add('hrm_policies')
    const st = useHolidaysStore()
    await st.load()
    const r = await st.save(draftWith([[inMonth(20), 'Test Day']]), 'A fine reason')
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/rules do not allow/)
    expect(st.list).toEqual([])
  })
})

describe('one source for the leave maths and the attendance maths', () => {
  it('after a save the attendance policy and the leave store see the SAME list (no second copy)', async () => {
    vi.stubEnv('VITE_HOLIDAYS_WRITE', 'live')
    sign('owner', 'afnan')
    const st = useHolidaysStore()
    const att = useAttendanceStore()
    const lv = useLeaveStore()
    await st.load()
    await lv.load()
    expect(lv.holidayOf(inMonth(20))).toBe('')
    expect((await st.save(draftWith([[inMonth(20), 'Test Day']]), 'A fine reason')).ok).toBe(true)
    expect(st.list).toEqual([{ date: inMonth(20), name: 'Test Day' }])
    expect(att.rawPolicy.holidays).toEqual(st.list)
    expect(S.holidayOf(att.policy, inMonth(20))).toBe('Test Day')
    await lv.load() // the next load re-reads hrm_policies/main from the (fake) database the save wrote to
    expect(lv.holidayOf(inMonth(20))).toBe('Test Day')
  })
  it('the screens read the stored field exactly as written by the main app (a list of {date, name})', async () => {
    f = devFixtureAdapter({ floor: true, holidays: true })
    __setAdapterForTest(f)
    sign('owner', 'afnan')
    const st = useHolidaysStore()
    await st.load()
    expect(st.list).toHaveLength(10)
    expect(st.list.find((h) => h.name === 'Independence Day')!.date).toBe('2026-08-14')
    expect(st.next === null || st.next.date >= st.today).toBe(true)
  })
})

describe('worker read', () => {
  it('today\'s rules (no hrm_public block yet): a worker gets the denied state and nothing is written', async () => {
    f.denyRead.add('hrm_public')
    sign('worker', 'sara')
    const st = useHolidaysStore()
    await st.load()
    expect(st.status).toBe('denied')
    expect(st.list).toEqual([])
    expect(W(f)).toEqual([])
  })
  it('a worker reads the shared copy, never the policy, and nothing can be written', async () => {
    f = devFixtureAdapter({ floor: true, holidays: true })
    __setAdapterForTest(f)
    sign('worker', 'sara')
    const st = useHolidaysStore()
    await st.load()
    expect(st.status).toBe('ready')
    expect(st.list).toHaveLength(10)
    expect(st.isOwner).toBe(false)
    expect(f.calls.some((c) => c.collection === 'hrm_policies')).toBe(false)
    expect(f.calls.some((c) => c.collection === 'hrm_public' && c.op === 'get')).toBe(true)
  })
  it('a copy that does not exist yet is an empty list the screen can explain, not a failure', async () => {
    sign('worker', 'sara')
    const st = useHolidaysStore()
    await st.load()
    expect(st.status).toBe('ready')
    expect(st.shared).toBe(false)
    expect(st.list).toEqual([])
  })
})

describe('the shared copy (hrm_public/holidays)', () => {
  it('an owner opening the screen backfills a missing copy from the policy list; an equal copy is left alone', async () => {
    vi.stubEnv('VITE_HOLIDAYS_WRITE', 'live')
    f = devFixtureAdapter({ floor: true })
    ;(f.peek('hrm_policies', 'main') as Record<string, unknown>).holidays = [{ date: '2026-12-25', name: 'Quaid-e-Azam Day' }]
    __setAdapterForTest(f)
    sign('owner', 'afnan')
    await useHolidaysStore().load()
    const w = W(f).filter((c) => c.collection === 'hrm_public')
    expect(w).toHaveLength(1)
    expect(w[0].data!.holidays).toEqual([{ date: '2026-12-25', name: 'Quaid-e-Azam Day' }])
    f.calls.length = 0
    await useHolidaysStore().load(true)
    expect(W(f)).toEqual([])
  })
  it('a manager opening the screen writes nothing', async () => {
    vi.stubEnv('VITE_HOLIDAYS_WRITE', 'live')
    sign('manager', 'mustafa')
    await useHolidaysStore().load()
    expect(W(f)).toEqual([])
  })
  it('the copy refused (rules not published): the policy save still lands and the message says why workers cannot see it', async () => {
    vi.stubEnv('VITE_HOLIDAYS_WRITE', 'live')
    sign('owner', 'afnan')
    f.denyWrite.add('hrm_public')
    const st = useHolidaysStore()
    await st.load()
    const r = await st.save(draftWith([[inMonth(20), 'Test Day']]), 'A fine reason')
    expect(r.ok).toBe(true)
    expect(r.message).toMatch(/worker-read rules/)
    expect(st.list).toEqual([{ date: inMonth(20), name: 'Test Day' }])
    expect(W(f).some((c) => c.collection === 'policy_change_log')).toBe(true)
  })
})

describe('the gate', () => {
  const inner = () => devFixtureAdapter({})
  const on = (...keys: string[]) => (k: string) => keys.includes(k)
  it('hrm_policies writes: refused with both switches off; opened by either switch; reads always allowed', async () => {
    const off = gateAdapter(inner(), () => 'owner', on())
    await expect(off.update('hrm_policies', 'main', { holidays: [] })).rejects.toBeInstanceOf(FeatureOffError)
    await expect(off.add('policy_change_log', {})).rejects.toBeInstanceOf(FeatureOffError)
    await expect(off.get('hrm_policies', 'main')).resolves.toBeTruthy()
    await expect(gateAdapter(inner(), () => 'owner', on('holidaysWrite')).update('hrm_policies', 'main', { holidays: [] })).resolves.toBeUndefined()
    await expect(gateAdapter(inner(), () => 'owner', on('shiftSettingsWrite')).update('hrm_policies', 'main', { holidays: [] })).resolves.toBeUndefined()
    await expect(gateAdapter(inner(), () => 'owner', on('overtimeWrite')).update('hrm_policies', 'main', { holidays: [] })).rejects.toBeInstanceOf(FeatureOffError)
  })
})
