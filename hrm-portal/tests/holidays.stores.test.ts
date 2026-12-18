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
  it('flag ON, owner: exactly three writes in the main app order, in the main app shape', async () => {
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
  it('moon dates not confirmed, duplicate days and no change write nothing', async () => {
    vi.stubEnv('VITE_HOLIDAYS_WRITE', 'live')
    sign('owner', 'afnan')
    const st = useHolidaysStore()
    await st.load()
    const moon = draftWith([[inMonth(20), 'Eid al-Fitr']])
    moon.rows[0] = { ...moon.rows[0], moon: true, confirmed: false, source: 'suggested', suggestedDate: inMonth(20) }
    expect((await st.save(moon, 'A fine reason')).message).toMatch(/moon sighting/)
    expect((await st.save(draftWith([[inMonth(20), 'A'], [inMonth(20), 'B']]), 'A fine reason')).message).toContain('already on the list')
    expect((await st.save(draftWith([]), 'A fine reason')).message).toBe('No change.')
    expect(W(f)).toEqual([])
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
  it('today\'s rules (hrm_policies is isOM read): a worker gets the denied state and no broad read', async () => {
    f.denyRead.add('hrm_policies')
    sign('worker', 'sara')
    const st = useHolidaysStore()
    await st.load()
    expect(st.status).toBe('denied')
    expect(st.list).toEqual([])
    expect(W(f)).toEqual([])
  })
  it('if a rule ever lets a worker read the policy, the list shows and nothing can be written', async () => {
    f = devFixtureAdapter({ floor: true, holidays: true })
    __setAdapterForTest(f)
    sign('worker', 'sara')
    const st = useHolidaysStore()
    await st.load()
    expect(st.status).toBe('ready')
    expect(st.list).toHaveLength(10)
    expect(st.isOwner).toBe(false)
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
