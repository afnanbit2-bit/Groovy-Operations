// The worker-readable copy of the six leave rules (hrm_policy_public/leave): the pure shape, the Policy save that writes it, the worker's My leave that reads it, and the owner's one-click fix.
// Over the in-memory dev fixtures; no real Firestore. The rules themselves are proved by tests/rules-emulator-leave-mirror.js (needs the emulator) and the text checks in tests/hrm-leave.test.js.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'
import { devFixtureAdapter } from '@/data/devFixtures'
import type { FakeAdapter } from '@/data/fakeAdapter'
import { LEAVE_MIRROR_KEYS, leaveMirrorOf, leaveMirrorRead, leaveMirrorSame, touchesLeaveMirror } from '@/logic/leaveMirror'
import { leavePolicy } from '@/logic/leave'
import { useDefsStore } from '@/stores/policy'
import { boot, flushPromises } from './helpers'

const q = (s: string) => document.querySelector<HTMLElement>(s)
const W = (f: FakeAdapter) => f.calls.filter((c) => c.op === 'set' || c.op === 'add' || c.op === 'update')
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
/** A dev adapter with NO worker copy yet (what a real database has before an owner updates it). */
function noCopy(): FakeAdapter {
  history.replaceState({}, '', '/?devmirror=off')
  try {
    return devFixtureAdapter()
  } finally {
    history.replaceState({}, '', '/')
  }
}
afterEach(() => {
  vi.restoreAllMocks()
  history.replaceState({}, '', '/')
})

describe('logic/leaveMirror', () => {
  it('copies exactly the six keys plus updatedAt, with the leave maths\' own defaults for a missing or bad value', () => {
    expect(leaveMirrorOf({ leaveActive: true, leaveFrom: '2026-12-18', leaveYearStart: '01-01', leaveDaysAnnual: 7, leaveDaysCasual: 7, leaveDaysSick: 7, holidays: [{ date: 'x' }], paygrades: {} }, 5)).toEqual({
      leaveActive: true, leaveFrom: '2026-12-18', leaveYearStart: '01-01', leaveDaysAnnual: 7, leaveDaysCasual: 7, leaveDaysSick: 7, updatedAt: 5,
    })
    expect(leaveMirrorOf({}, 9)).toEqual({ leaveActive: false, leaveFrom: '', leaveYearStart: '01-01', leaveDaysAnnual: 0, leaveDaysCasual: 0, leaveDaysSick: 0, updatedAt: 9 })
    expect(leaveMirrorOf(null, 1).leaveDaysAnnual).toBe(0)
    const bad = leaveMirrorOf({ leaveActive: 'true', leaveFrom: 'soon', leaveYearStart: '13-40', leaveDaysAnnual: 7.5, leaveDaysCasual: 999, leaveDaysSick: '' }, 1)
    expect(bad).toMatchObject({ leaveActive: false, leaveFrom: '', leaveYearStart: '01-01', leaveDaysAnnual: 0, leaveDaysCasual: 0, leaveDaysSick: 0 })
    expect(Object.keys(leaveMirrorOf({}, 1)).sort()).toEqual([...LEAVE_MIRROR_KEYS, 'updatedAt'].sort())
  })
  it('gives leavePolicy the same answer from the copy as from the policy document', () => {
    const p = { leaveActive: true, leaveFrom: '2026-12-18', leaveYearStart: '04-01', leaveDaysAnnual: 7, leaveDaysCasual: 7, leaveDaysSick: 0 }
    expect(leavePolicy(leaveMirrorRead(leaveMirrorOf(p, 1) as unknown as Record<string, unknown>))).toEqual(leavePolicy(p))
  })
  it('leaveMirrorRead refuses a copy of the wrong shape, and touchesLeaveMirror knows the six keys only', () => {
    expect(leaveMirrorRead(null)).toBeNull()
    expect(leaveMirrorRead({ leaveActive: 'yes', leaveDaysAnnual: 1, leaveDaysCasual: 1, leaveDaysSick: 1 })).toBeNull()
    expect(leaveMirrorRead({ leaveActive: true, leaveDaysAnnual: '7', leaveDaysCasual: 1, leaveDaysSick: 1 })).toBeNull()
    for (const k of LEAVE_MIRROR_KEYS) expect(touchesLeaveMirror(k)).toBe(true)
    for (const k of ['holidays', 'lateGraceMinutes', 'leaveEncashOnExit', 'updatedAt']) expect(touchesLeaveMirror(k)).toBe(false)
  })
  it('leaveMirrorSame compares the six keys only, and a missing copy is never the same', () => {
    const p = { leaveActive: true, leaveDaysAnnual: 7 }
    const c = leaveMirrorOf(p, 1)
    expect(leaveMirrorSame(c as unknown as Record<string, unknown>, p)).toBe(true)
    expect(leaveMirrorSame({ ...c, updatedAt: 99 } as unknown as Record<string, unknown>, p)).toBe(true)
    expect(leaveMirrorSame({ ...c, leaveDaysSick: 3 } as unknown as Record<string, unknown>, p)).toBe(false)
    expect(leaveMirrorSame(null, p)).toBe(false)
  })
})

// The ORIGINAL builder (js/hrm-leave.js hleaveMirror, which js/hrm.js uses) must give the same document as the portal's.
const O = runInNewContext(readFileSync(resolve(__dirname, '../../js/hrm-leave.js'), 'utf8') + '\n;({hleaveMirror})', {}) as { hleaveMirror: (p: unknown, n: number) => unknown }
describe('parity with the main app builder', () => {
  it('the same copy for every kind of policy, good and bad', () => {
    const cases: unknown[] = [
      {}, null, undefined, 5, 'x', [],
      { leaveActive: true, leaveFrom: '2026-12-18', leaveYearStart: '01-01', leaveDaysAnnual: 7, leaveDaysCasual: 7, leaveDaysSick: 7 },
      { leaveActive: true, leaveFrom: '2027-01-01', leaveYearStart: '04-01', leaveDaysAnnual: 14, leaveDaysCasual: 0, leaveDaysSick: 366 },
      { leaveActive: 'true', leaveFrom: 'soon', leaveYearStart: '13-40', leaveDaysAnnual: 7.5, leaveDaysCasual: 999, leaveDaysSick: '' },
      { leaveActive: false, leaveFrom: '2026-02-30', leaveYearStart: '02-29', leaveDaysAnnual: '7', leaveDaysCasual: -1, leaveDaysSick: null },
      { leaveDaysAnnual: undefined, leaveYearStart: 5, holidays: [{ date: '2026-12-25' }], paygrades: { P1: {} } },
    ]
    for (const c of cases) expect(JSON.parse(JSON.stringify(leaveMirrorOf(c as Record<string, unknown>, 7)))).toEqual(JSON.parse(JSON.stringify(O.hleaveMirror(c, 7))))
  })
})

describe('worker My leave reads the copy', () => {
  it('copy exists: the yearly days and what is left are shown, and the policy document is never asked for', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'worker', path: '/leave-self', adapter: f })
    await settle()
    const cards = q('[data-testid=leave-balances]')!.textContent!
    expect(cards).toMatch(/half-days? left/)
    expect(cards).toMatch(/Of 14 days/) // annual 14 in the fixture copy
    expect(q('[data-testid=rule-line]')!.textContent).not.toMatch(/Ask Mustafa/)
    expect(f.calls.some((c) => c.collection === 'hrm_policies')).toBe(false)
    expect(f.calls.some((c) => c.op === 'get' && c.collection === 'hrm_policy_public' && c.id === 'leave')).toBe(true)
    expect(W(f)).toEqual([])
  })
  it('copy missing: the "ask Mustafa" message and no days left, nothing written', async () => {
    const f = noCopy()
    await boot({ role: 'worker', path: '/leave-self', adapter: f })
    await settle()
    expect(q('[data-testid=rule-line]')).toBeNull() // main dropped the "Ask Mustafa" line: no rule line without the copy
    expect(q('[data-testid=leave-balances]')!.textContent).not.toMatch(/half-days? left|Of \d/)
    expect(q('[data-testid=leave-form]')).toBeNull()
    expect(W(f)).toEqual([])
  })
  it('copy of the wrong shape counts as missing', async () => {
    const f = devFixtureAdapter()
    await f.set('hrm_policy_public', 'leave', { leaveActive: 'yes' }, { merge: false })
    await boot({ role: 'worker', path: '/leave-self', adapter: f })
    await settle()
    expect(q('[data-testid=rule-line]')).toBeNull()
  })
})

describe('the Policy save writes the copy', () => {
  it('saving a leave key rewrites the whole copy from the saved policy, with exactly the keys the rules allow', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useDefsStore()
    await s.load()
    const r = await s.saveCard('leaveDaysCasual', '9', 'Agreed with the accountant')
    expect(r.ok).toBe(true)
    const w = W(f).filter((c) => c.collection === 'hrm_policy_public')
    expect(w).toHaveLength(1)
    expect(w[0].id).toBe('leave')
    expect(Object.keys(w[0].data!).sort()).toEqual(['leaveActive', 'leaveDaysAnnual', 'leaveDaysCasual', 'leaveDaysSick', 'leaveFrom', 'leaveYearStart', 'updatedAt'])
    expect(w[0].data).toMatchObject({ leaveActive: true, leaveDaysAnnual: 14, leaveDaysCasual: 9, leaveDaysSick: 8, leaveYearStart: '01-01' })
    expect(typeof w[0].data!.updatedAt).toBe('number')
    expect(f.peek('hrm_policy_public', 'leave')).toMatchObject({ leaveDaysCasual: 9 })
    expect(s.mirrorNotice).toBe('')
  })
  it('a key that is not one of the six never touches the copy', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useDefsStore()
    await s.load()
    expect((await s.saveCard('workingDaysPerMonth', '27', 'Six day week')).ok).toBe(true)
    expect(W(f).some((c) => c.collection === 'hrm_policy_public')).toBe(false)
  })
  it('a failed copy write never blocks the real save: the policy and the log stand and a plain notice is kept', async () => {
    const f = devFixtureAdapter()
    f.denyWrite.add('hrm_policy_public')
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useDefsStore()
    await s.load()
    const r = await s.saveCard('leaveDaysSick', '10', 'More sick days')
    expect(r.ok).toBe(true)
    expect(f.peek('hrm_policies', 'main')).toMatchObject({ leaveDaysSick: 10 })
    expect(W(f).some((c) => c.collection === 'policy_change_log')).toBe(true)
    expect(s.mirrorNotice).toMatch(/could not be updated/)
    expect(s.mirrorNotice).toMatch(/rules are not published yet/)
    expect(f.peek('hrm_policy_public', 'leave')).toMatchObject({ leaveDaysSick: 8 }) // still the old copy
    expect(s.mirrorStale).toBe(true)
  })
  it('a manager and a worker cannot write the copy', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'manager', path: '/home', adapter: f })
    const s = useDefsStore()
    await s.load()
    expect((await s.syncLeaveMirror()).ok).toBe(false)
    expect(W(f)).toEqual([])
  })
})

describe('the owner\'s one-click update (the one-time step after the rules are published)', () => {
  it('no copy yet: the Leave card says so and one click creates it from the stored policy, changing no rule', async () => {
    const f = noCopy()
    await boot({ role: 'owner', path: '/policy', adapter: f })
    await settle()
    expect(f.peek('hrm_policy_public', 'leave')).toBeUndefined()
    expect(q('[data-testid=mirror-notice]')).toBeTruthy()
    const before = JSON.stringify(f.peek('hrm_policies', 'main'))
    q('[data-testid=mirror-sync]')!.click()
    await settle()
    expect(f.peek('hrm_policy_public', 'leave')).toMatchObject({ leaveActive: true, leaveDaysAnnual: 14, leaveDaysCasual: 8, leaveDaysSick: 8 })
    expect(JSON.stringify(f.peek('hrm_policies', 'main'))).toBe(before)
    expect(q('[data-testid=mirror-notice]')).toBeNull()
    expect(W(f).map((c) => c.collection)).toEqual(['hrm_policy_public'])
  })
  it('a current copy shows no notice', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'owner', path: '/policy', adapter: f })
    await settle()
    expect(q('[data-testid=leave-card]')).toBeTruthy()
    expect(q('[data-testid=mirror-notice]')).toBeNull()
  })
  it('a copy that cannot be read (rules not published) claims nothing: no notice', async () => {
    const f = devFixtureAdapter()
    f.denyRead.add('hrm_policy_public')
    await boot({ role: 'owner', path: '/policy', adapter: f })
    await settle()
    expect(q('[data-testid=mirror-notice]')).toBeNull()
  })
})
