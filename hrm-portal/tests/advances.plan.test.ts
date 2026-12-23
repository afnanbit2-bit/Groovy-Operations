// Advances, owner decision 20 Dec 2026: a worker asks for ONE option (full deduction next month); only an owner or manager sets a split, while approving or creating.
// Fake people only.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { useAdvancesStore } from '@/stores/advances'
import { useRequestsStore } from '@/stores/requests'
import { buildAdvanceRequest } from '@/logic/requests'
import { boot, flushPromises } from './helpers'

const q = (s: string) => document.querySelector<HTMLElement>(s)
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
const p6 = () => devFixtureAdapter({ p6: true })
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('a worker request is always plan 1', () => {
  it('the builder ignores any plan or amount sent (6, 3, junk): plan 1, amount 0, exactly the 9 keys the rules accept', () => {
    for (const plan of [6, 3, 2, 'x', -1, undefined]) {
      const r = buildAdvanceRequest({ id: 'e1', name: 'Sara', username: 'Sara' }, { amount: 9000, reason: 'School fees', wish: '5,000', plan } as never, 1)
      if ('error' in r) throw new Error(r.error)
      expect(r.data.monthDeductionPlan).toBe(1)
      expect(r.data.amount).toBe(0)
      expect(Object.keys(r.data).sort()).toEqual(['amount', 'employeeId', 'employeeName', 'monthDeductionPlan', 'reason', 'requestedAt', 'requestedBy', 'status', 'wishAmount'])
      expect(r.data).toMatchObject({ wishAmount: 5000, requestedBy: 'sara', status: 'pending' })
    }
  })
  it('sendAdvance stores plan 1 even when a split is sent', async () => {
    const f = p6()
    await boot({ role: 'worker', path: '/home', adapter: f })
    const rq = useRequestsStore()
    expect((await rq.sendAdvance({ wish: 2000, reason: 'Fees for school', plan: 6 } as never, true)).ok).toBe(true)
    const adds = f.calls.filter((c) => c.op === 'add' && c.collection === 'advance_requests')
    expect(adds).toHaveLength(1)
    expect((adds[0].data as Record<string, unknown>).monthDeductionPlan).toBe(1)
  })
  it('the worker form has no repayment plan box', async () => {
    await boot({ role: 'worker', path: '/advances', adapter: p6() })
    await settle()
    expect(q('[data-testid=advances]')).not.toBeNull()
    expect(q('#adv-plan')).toBeNull()
    expect(q('[data-testid=adv-send]')).not.toBeNull()
  })
})

describe('the owner or manager sets the split while approving', () => {
  it('approve with plan 3 stores 3 on the request; a plan outside the list refuses and changes nothing', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    await (await import('@/stores/employees')).useEmployeesStore().load()
    const s = useAdvancesStore()
    await s.load()
    const bad = await s.approve('ad1', 'cash', 5)
    expect(bad.ok).toBe(false)
    expect(f.peek('advance_requests', 'ad1')).toMatchObject({ status: 'pending', monthDeductionPlan: 2 })
    const r = await s.approve('ad1', 'cash', 3)
    expect(r.ok).toBe(true)
    expect(f.peek('advance_requests', 'ad1')).toMatchObject({ status: 'approved', monthDeductionPlan: 3 })
    expect(s.rows.find((a) => a._id === 'ad1')?.monthDeductionPlan).toBe(3)
  })
  it('approve without a plan keeps the request plan', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    await (await import('@/stores/employees')).useEmployeesStore().load()
    const s = useAdvancesStore()
    await s.load()
    expect((await s.approve('ad1', 'cash')).ok).toBe(true)
    expect(f.peek('advance_requests', 'ad1')).toMatchObject({ status: 'approved', monthDeductionPlan: 2 })
  })
  it('the card is decided in place: months chips, and the chosen split is saved', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/advances', adapter: f })
    await settle()
    expect(q('[data-adv=ad1] [data-decide=ad1]')).not.toBeNull()
    q('[data-adv=ad1] [data-plan="4"]')!.click()
    await settle()
    expect(q('[data-adv=ad1] [data-plan="4"]')!.getAttribute('aria-pressed')).toBe('true')
    q('[data-adv=ad1] [data-act=approve]')!.click()
    await settle()
    expect(f.peek('advance_requests', 'ad1')).toMatchObject({ status: 'approved', monthDeductionPlan: 4 })
  })
})

describe('a worker sees only their own advance requests', () => {
  it('the query is filtered by their employee id, other people\'s requests never arrive, and the plan shown is the one an owner set', async () => {
    const f = p6()
    await boot({ role: 'worker', path: '/advances', adapter: f })
    await settle()
    const qs = f.calls.filter((c) => c.collection === 'advance_requests' && (c.op as string) === 'query')
    expect(qs.length).toBeGreaterThan(0)
    for (const c of qs) expect(JSON.stringify(c)).toMatch(/employeeId/)
    const rq = useRequestsStore()
    expect(rq.advStatus).toBe('ready')
    expect(rq.adv.length).toBeGreaterThan(0)
    expect(new Set(rq.adv.map((a) => a.employeeId))).toEqual(new Set(['EMP-0042']))
  })
  it('refused by the rules: the calm denied state, no list', async () => {
    const f = p6()
    f.denyRead.add('advance_requests')
    await boot({ role: 'worker', path: '/advances', adapter: f })
    await settle()
    expect(q('[data-testid=adv-denied]')).not.toBeNull()
    expect(q('[data-testid=adv-denied]')!.textContent).not.toMatch(/\u2014/)
  })
})
