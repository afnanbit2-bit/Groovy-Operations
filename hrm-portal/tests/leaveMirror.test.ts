// The worker-readable copy of the leave rules (the six of v1 plus half-day value and monthly cap, auto-deduct and the holiday dates) (hrm_policy_public/leave): the pure shape, the Policy save that writes it, the worker's My leave that reads it, and the owner's one-click fix.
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
  it('copies exactly the eleven keys plus updatedAt, with the leave maths\' own defaults for a missing or bad value', () => {
    expect(leaveMirrorOf({ leaveActive: true, leaveFrom: '2026-12-18', leaveYearStart: '01-01', leaveDaysAnnual: 7, leaveDaysCasual: 5, leaveDaysSick: 7, leaveHalfDayValue: 1, leaveHalfDayMonthlyCap: 2, leaveAutoDeduct: false, leaveApprovers: 'owners,sara', holidays: [{ date: '2026-12-25', name: 'Quaid-e-Azam Day' }], shiftTemplatesActive: true, paygrades: {} }, 5)).toEqual({
      leaveActive: true, leaveFrom: '2026-12-18', leaveYearStart: '01-01', leaveDaysAnnual: 7, leaveDaysCasual: 5, leaveDaysSick: 7, leaveHalfDayValue: 1, leaveHalfDayMonthlyCap: 2, leaveAutoDeduct: false, leaveAnnualAfterMonths: 12, leaveHolidays: ['2026-12-25'], updatedAt: 5,
    })
    // the approvers list is NOT copied: a worker has no use for it
    expect(leaveMirrorOf({ leaveApprovers: 'owners' }, 1)).not.toHaveProperty('leaveApprovers')
    expect(leaveMirrorOf({}, 9)).toEqual({ leaveActive: false, leaveFrom: '', leaveYearStart: '01-01', leaveDaysAnnual: 0, leaveDaysCasual: 0, leaveDaysSick: 0, leaveHalfDayValue: 0.5, leaveHalfDayMonthlyCap: 1, leaveAutoDeduct: true, leaveAnnualAfterMonths: 12, leaveHolidays: [], updatedAt: 9 })
    expect(leaveMirrorOf(null, 1).leaveDaysAnnual).toBe(0)
    const bad = leaveMirrorOf({ leaveActive: 'true', leaveFrom: 'soon', leaveYearStart: '13-40', leaveDaysAnnual: 7.5, leaveDaysCasual: 999, leaveDaysSick: '', leaveHalfDayValue: 0.75, leaveHalfDayMonthlyCap: 40, leaveAutoDeduct: 'maybe' }, 1)
    expect(bad).toMatchObject({ leaveActive: false, leaveFrom: '', leaveYearStart: '01-01', leaveDaysAnnual: 0, leaveDaysCasual: 0, leaveDaysSick: 0, leaveHalfDayValue: 0.5, leaveHalfDayMonthlyCap: 1, leaveAutoDeduct: true })
    expect(Object.keys(leaveMirrorOf({}, 1)).sort()).toEqual([...LEAVE_MIRROR_KEYS, 'updatedAt'].sort())
  })
  it('gives leavePolicy the same answer from the copy as from the policy document', () => {
    const p = { leaveActive: true, leaveFrom: '2026-12-18', leaveYearStart: '04-01', leaveDaysAnnual: 7, leaveDaysCasual: 7, leaveDaysSick: 0 }
    expect(leavePolicy(leaveMirrorRead(leaveMirrorOf(p, 1) as unknown as Record<string, unknown>))).toEqual(leavePolicy(p))
  })
  it('leaveMirrorRead refuses a copy of the wrong shape, takes a v1 copy (defaults for the new keys), and touchesLeaveMirror knows the leave keys and the holiday inputs only', () => {
    expect(leaveMirrorRead(null)).toBeNull()
    expect(leaveMirrorRead({ leaveActive: 'yes', leaveDaysAnnual: 1, leaveDaysCasual: 1, leaveDaysSick: 1 })).toBeNull()
    expect(leaveMirrorRead({ leaveActive: true, leaveDaysAnnual: '7', leaveDaysCasual: 1, leaveDaysSick: 1 })).toBeNull()
    for (const k of LEAVE_MIRROR_KEYS.filter((x) => x !== 'leaveHolidays')) expect(touchesLeaveMirror(k)).toBe(true)
    for (const k of ['holidays', 'shiftTemplatesActive', 'shiftTemplatesFrom']) expect(touchesLeaveMirror(k)).toBe(true) // they decide leaveHolidays
    for (const k of ['lateGraceMinutes', 'leaveEncashOnExit', 'updatedAt', 'leaveApprovers']) expect(touchesLeaveMirror(k)).toBe(false)
    // a copy written before leave rules v2 is still read, with the defaults
    expect(leavePolicy(leaveMirrorRead({ leaveActive: true, leaveDaysAnnual: 7, leaveDaysCasual: 5, leaveDaysSick: 7 }))).toMatchObject({ halfDayValue: 0.5, halfDayMonthlyCap: 1, autoDeduct: true })
  })
  it('the 12-month rule: the copy carries leaveAnnualAfterMonths (bad = 12); a copy without the key reads as 12; one with it is read as written', () => {
    expect(leaveMirrorOf({ leaveAnnualAfterMonths: 6 }, 1).leaveAnnualAfterMonths).toBe(6)
    expect(leaveMirrorOf({ leaveAnnualAfterMonths: 0 }, 1).leaveAnnualAfterMonths).toBe(0)
    for (const bad of [37, -1, 1.5, 'x', '', null, undefined]) expect(leaveMirrorOf({ leaveAnnualAfterMonths: bad }, 1).leaveAnnualAfterMonths).toBe(12)
    const base = { leaveActive: true, leaveDaysAnnual: 7, leaveDaysCasual: 5, leaveDaysSick: 7 }
    expect(leavePolicy(leaveMirrorRead(base)).annualAfter).toBe(12) // key absent (rules not yet published, or an old copy)
    expect(leavePolicy(leaveMirrorRead({ ...base, leaveAnnualAfterMonths: 3 })).annualAfter).toBe(3) // key present
    expect(leavePolicy(leaveMirrorRead({ ...base, leaveAnnualAfterMonths: 0 })).annualAfter).toBe(0)
    // an old copy without the key is stale, so the owner is asked to press Update worker copy again
    const p = { leaveActive: true, leaveDaysAnnual: 7 }
    const old = { ...leaveMirrorOf(p, 1) } as Record<string, unknown>
    delete old.leaveAnnualAfterMonths
    expect(leaveMirrorSame(old, p)).toBe(false)
  })
  it('leaveMirrorSame compares the eleven keys only, and a missing or older copy is never the same', () => {
    const p = { leaveActive: true, leaveDaysAnnual: 7 }
    const c = leaveMirrorOf(p, 1)
    expect(leaveMirrorSame(c as unknown as Record<string, unknown>, p)).toBe(true)
    expect(leaveMirrorSame({ ...c, updatedAt: 99 } as unknown as Record<string, unknown>, p)).toBe(true)
    expect(leaveMirrorSame({ ...c, leaveDaysSick: 3 } as unknown as Record<string, unknown>, p)).toBe(false)
    expect(leaveMirrorSame(null, p)).toBe(false)
    const v1 = { ...c } as Record<string, unknown>
    delete v1.leaveHalfDayMonthlyCap
    expect(leaveMirrorSame(v1, p)).toBe(false) // written before leave rules v2: stale, so the owner is asked to update it
  })
})

// The ORIGINAL builder (js/hrm-leave.js hleaveMirror, which js/hrm.js uses) must give the same document as the portal's.
const O = runInNewContext(readFileSync(resolve(__dirname, '../../js/hrm-shifts.js'), 'utf8') + '\n' + readFileSync(resolve(__dirname, '../../js/hrm-leave.js'), 'utf8') + '\n;({hleaveMirror})', {}) as { hleaveMirror: (p: unknown, n: number) => unknown }
describe('parity with the main app builder', () => {
  it('the same copy for every kind of policy, good and bad', () => {
    const cases: unknown[] = [
      {}, null, undefined, 5, 'x', [],
      { leaveActive: true, leaveFrom: '2026-12-18', leaveYearStart: '01-01', leaveDaysAnnual: 7, leaveDaysCasual: 7, leaveDaysSick: 7 },
      { leaveActive: true, leaveFrom: '2027-01-01', leaveDaysAnnual: 7, leaveDaysCasual: 5, leaveDaysSick: 7, leaveHalfDayValue: 1, leaveHalfDayMonthlyCap: 0, leaveAutoDeduct: false, holidays: [{ date: '2027-03-23', name: 'Pakistan Day' }, { date: '2027-05-01', name: 'Labour Day' }], shiftTemplatesActive: true },
      { leaveActive: true, holidays: [{ date: '2027-03-23', name: 'Pakistan Day' }], shiftTemplatesActive: true, shiftTemplatesFrom: '2027-04-01' },
      { leaveActive: true, leaveFrom: '2027-01-01', leaveYearStart: '04-01', leaveDaysAnnual: 14, leaveDaysCasual: 0, leaveDaysSick: 366 },
      { leaveActive: 'true', leaveFrom: 'soon', leaveYearStart: '13-40', leaveDaysAnnual: 7.5, leaveDaysCasual: 999, leaveDaysSick: '' },
      { leaveActive: false, leaveFrom: '2026-02-30', leaveYearStart: '02-29', leaveDaysAnnual: '7', leaveDaysCasual: -1, leaveDaysSick: null },
      { leaveDaysAnnual: undefined, leaveYearStart: 5, holidays: [{ date: '2026-12-25' }], paygrades: { P1: {} } },
      { leaveActive: true, leaveAnnualAfterMonths: 0 }, { leaveActive: true, leaveAnnualAfterMonths: 36 }, { leaveAnnualAfterMonths: 37 }, { leaveAnnualAfterMonths: '6' }, { leaveAnnualAfterMonths: 2.5 }, { leaveAnnualAfterMonths: '' }, { leaveAnnualAfterMonths: null },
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
    expect(cards).toMatch(/left of 7/) // annual 7 in the fixture copy
    expect(cards).toMatch(/taken automatically/)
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
    expect(Object.keys(w[0].data!).sort()).toEqual(['leaveActive', 'leaveAnnualAfterMonths', 'leaveAutoDeduct', 'leaveDaysAnnual', 'leaveDaysCasual', 'leaveDaysSick', 'leaveFrom', 'leaveHalfDayMonthlyCap', 'leaveHalfDayValue', 'leaveHolidays', 'leaveYearStart', 'updatedAt'])
    expect(w[0].data).toMatchObject({ leaveActive: true, leaveDaysAnnual: 7, leaveDaysCasual: 9, leaveDaysSick: 7, leaveYearStart: '01-01', leaveHalfDayValue: 0.5, leaveHalfDayMonthlyCap: 1, leaveAutoDeduct: true, leaveHolidays: [] })
    expect(typeof w[0].data!.updatedAt).toBe('number')
    expect(f.peek('hrm_policy_public', 'leave')).toMatchObject({ leaveDaysCasual: 9 })
    expect(s.mirrorNotice).toBe('')
  })
  it('a key that is not a leave key never touches the copy', async () => {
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
    expect(f.peek('hrm_policy_public', 'leave')).toMatchObject({ leaveDaysSick: 7 }) // still the old copy
    expect(s.mirrorStale).toBe(true)
  })
  it('saving the holidays rebuilds the copy too (leaveHolidays is derived from them), and saving the approvers does not', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useDefsStore()
    await s.load()
    expect((await s.saveCard('leaveApprovers', 'owners,mustafa,arfat', 'Arfat helps with approvals')).ok).toBe(true)
    expect(W(f).some((c) => c.collection === 'hrm_policy_public')).toBe(false)
    expect(f.peek('hrm_policies', 'main')).toMatchObject({ leaveApprovers: 'owners,mustafa,arfat' })
    expect((await s.saveCard('leaveHalfDayMonthlyCap', '2', 'Ammar allows two')).ok).toBe(true)
    expect(f.peek('hrm_policy_public', 'leave')).toMatchObject({ leaveHalfDayMonthlyCap: 2 })
    expect(Object.keys(f.peek('hrm_policy_public', 'leave') as object)).not.toContain('leaveApprovers')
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
    expect(f.peek('hrm_policy_public', 'leave')).toMatchObject({ leaveActive: true, leaveDaysAnnual: 7, leaveDaysCasual: 5, leaveDaysSick: 7, leaveHalfDayMonthlyCap: 1, leaveAutoDeduct: true })
    expect(JSON.stringify(f.peek('hrm_policies', 'main'))).toBe(before)
    expect(q('[data-testid=mirror-notice]')).toBeNull()
    expect(W(f).filter((c) => c.id !== 'shifts').map((c) => c.collection)).toEqual(['hrm_policy_public']) // (opening Policy also backfills the worker copy of the shift rules, hrm_public/shifts)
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
