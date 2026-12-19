// The exits store settlement actions (Phase 7 logic) over the dev fixtures: prepare / preview / approve / payroll guard. No real Firestore.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { useExitsStore } from '@/stores/exits'
import { flushPromises } from '@vue/test-utils'
import { boot } from './helpers'

const p6 = () => devFixtureAdapter({ p6: true })
const W = (f: ReturnType<typeof p6>) => f.calls.filter((c) => c.op === 'set' || c.op === 'add' || c.op === 'update')
let errors: string[] = []
beforeEach(() => {
  errors = []
  vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a.map(String).join(' ')))
})
afterEach(() => vi.restoreAllMocks())
const input = { type: 'resignation', noticeGivenDate: '2026-11-10', lastWorkingDay: '2026-12-30', reason: 'Moving to another city' }
async function toClearance(f: ReturnType<typeof p6>) {
  await boot({ role: 'owner', path: '/home', adapter: f })
  const s = useExitsStore()
  await s.load()
  await s.start('EMP-0043', input)
  for (const to of ['notice', 'clearance']) expect((await s.move('EMP-0043', to, '')).ok).toBe(true)
  await flushPromises() // the activity row and notices are fire-and-forget
  return s
}

describe('exit settlement store actions', () => {
  it('preview writes nothing; prepare saves the settlement map on the exit with rev + audit, in one transaction', async () => {
    const f = p6()
    const s = await toClearance(f)
    const before = f.peek('employee_exits', 'EMP-0043')!
    await flushPromises()
    const writes = W(f).length
    const pv = await s.preview('EMP-0043', { payFrom: '2026-12-01' })
    expect(pv.ok).toBe(true)
    expect(pv.settlement).toMatchObject({ state: 'prepared' })
    await flushPromises()
    expect(W(f).length).toBe(writes)
    const r = await s.prepare('EMP-0043', { payFrom: '2026-12-01' }, before.rev as number)
    expect(r.ok).toBe(true)
    await flushPromises()
    const d: any = f.peek('employee_exits', 'EMP-0043')!
    expect(d.settlement).toMatchObject({ state: 'prepared', preparedBy: 'afnan', approvedBy: '' })
    expect(d.rev).toBe((before.rev as number) + 1)
    expect(d.audit[d.audit.length - 1].action).toBe('settlement:prepare')
    expect(Number.isInteger(d.settlement.net) && d.settlement.net >= 0).toBe(true)
    // the same person cannot approve a settlement that pays something (second person rule), nothing is written
    if (d.settlement.net > 0) {
      await flushPromises()
      const w2 = W(f).length
      const ap = await s.approve('EMP-0043', '')
      expect(ap.ok).toBe(false)
      expect(ap.message).toMatch(/second person/)
      expect(W(f).length).toBe(w2)
    }
  })
  it('a stale rev, a missing exit and a wrong status are refused and write nothing', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useExitsStore()
    await s.load()
    expect((await s.prepare('NOPE', { payFrom: '2026-12-01' })).ok).toBe(false)
    await s.start('EMP-0043', input)
    await flushPromises() // start's activity row and notices are fire-and-forget
    const w = W(f).length
    const r = await s.prepare('EMP-0043', { payFrom: '2026-12-01' })
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/clearance/)
    expect((await s.prepare('EMP-0043', { payFrom: '2026-12-01' }, 99)).ok).toBe(false)
    expect(W(f).length).toBe(w)
  })
  it('the payroll guard is off with the policy switch, and refuses a period after the last working day', async () => {
    const f = p6()
    const s = await toClearance(f)
    expect(await s.payrollGuard('EMP-0043', { periodStart: '2026-12-01', periodEnd: '2026-12-31' })).toBeNull()
    const g = await s.payrollGuard('EMP-0043', { periodStart: '2027-01-01', periodEnd: '2027-01-31' })
    expect(g?.code).toBe('exit-after-lwd')
    expect(await s.payrollGuard('NOBODY', { periodStart: '2027-01-01', periodEnd: '2027-01-31' })).toBeNull()
  })
})
