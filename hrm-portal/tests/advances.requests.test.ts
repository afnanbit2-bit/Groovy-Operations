// Worker advance requests (23 Dec 2026): a worker sends a reason and an optional wish; HR (owners, Mustafa) decides the amount, the months and a note. Fake people only.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { useAdvancesStore } from '@/stores/advances'
import { decisionExtras } from '@/logic/advances'
import { boot, flushPromises } from './helpers'

const q = (s: string) => document.querySelector<HTMLElement>(s)
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
const stores = (f: ReturnType<typeof devFixtureAdapter>) => (f as unknown as { store: Map<string, Map<string, Record<string, unknown>>> }).store
const setv = async (sel: string, v: string) => {
  const el = q(sel) as HTMLInputElement
  el.value = v
  el.dispatchEvent(new Event('input'))
  await flushPromises()
}
const click = async (sel: string) => {
  q(sel)!.click()
  await settle()
}
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
const mine = (f: ReturnType<typeof devFixtureAdapter>) => [...stores(f).get('advance_requests')!.entries()].filter(([, d]) => d.employeeId === 'EMP-0042')
const workerOpen = async (f = devFixtureAdapter({ p6: true })) => {
  await boot({ role: 'worker', path: '/advances', adapter: f })
  await settle()
  return f
}

describe('decisionExtras', () => {
  it('uses the chosen amount, keeps the request amount when none is given, refuses 0 and junk, trims the note', () => {
    expect(decisionExtras(0, { amount: '4,000', note: ' Fine ' })).toEqual({ ok: true, patch: { amount: 4000, remainingBalance: 4000, hrNote: 'Fine' } })
    expect(decisionExtras(5000, {})).toEqual({ ok: true, patch: {} })
    expect(decisionExtras(5000, { amount: '5000' })).toEqual({ ok: true, patch: {} })
    for (const bad of [0, '0', '-5', '10.5', 'abc']) expect(decisionExtras(0, { amount: bad })).toMatchObject({ ok: false })
    expect(decisionExtras(0, {})).toMatchObject({ ok: false })
    expect(decisionExtras(0, { amount: 100, note: 'x'.repeat(301) })).toMatchObject({ ok: false })
  })
})

describe('the worker Advances screen', () => {
  it('shows the three steps, a reason and an optional wish; no limits, no names, no old "rules" wording, no em dash', async () => {
    await workerOpen()
    const t = document.body.textContent || ''
    expect(t).toContain('HR decides the amount')
    expect(t).toContain('2 to 3 working days')
    expect(t).toContain('This is only a wish. HR may approve a different amount.')
    expect(t).not.toMatch(/rules update|new rules|limit|\u2014|Mustafa|Afnan|Ammar|self-off/i)
    expect(q('[data-testid=self-off]')).toBeNull()
  })
  it('send: nine keys stored, amount 0, plan 1, the card shows Sent, then With HR after a reload; a second request is allowed with a plain line', async () => {
    const f = devFixtureAdapter({ p6: true })
    stores(f).get('advance_requests')!.clear()
    await workerOpen(f)
    expect(q('[data-testid=adv-empty]')).not.toBeNull()
    await setv('#adv-why', 'School fees this month')
    await setv('#adv-amt', '5,000')
    await click('[data-testid=adv-send]')
    const [[id, d]] = mine(f)
    expect(Object.keys(d).sort()).toEqual(['amount', 'employeeId', 'employeeName', 'monthDeductionPlan', 'reason', 'requestedAt', 'requestedBy', 'status', 'wishAmount'])
    expect(d).toMatchObject({ status: 'pending', amount: 0, wishAmount: 5000, monthDeductionPlan: 1, requestedBy: 'dev-worker' })
    expect(q('[data-testid=adv-sent]')!.textContent).toContain('Request sent to HR')
    expect(q(`[data-adv="${id}"] [data-testid=adv-status]`)!.textContent).toBe('Sent')
    expect(q('[data-testid=adv-already]')).not.toBeNull()
    await workerOpen(f)
    expect(q(`[data-adv="${id}"] [data-testid=adv-status]`)!.textContent).toBe('With HR')
    expect(document.body.textContent).toContain('Asked for Rs 5,000')
  })
  it('an empty wish is fine ("No amount given"); a short reason or a bad wish is told in place and nothing is written', async () => {
    const f = devFixtureAdapter({ p6: true })
    stores(f).get('advance_requests')!.clear()
    await workerOpen(f)
    await setv('#adv-why', 'abc')
    await setv('#adv-amt', '5k')
    await click('[data-testid=adv-send]')
    expect(q('[data-testid=adv-reason-err]')!.textContent).toMatch(/at least 5 characters/)
    expect(mine(f)).toHaveLength(0)
    await setv('#adv-why', 'Medicine for my mother')
    await click('[data-testid=adv-send]')
    expect(q('[data-testid=adv-wish-err]')!.textContent).toBe('Use whole rupees, or leave this empty.')
    await setv('#adv-amt', '')
    await click('[data-testid=adv-send]')
    expect(mine(f)[0][1]).toMatchObject({ wishAmount: 0 })
    expect(document.body.textContent).toContain('No amount given')
  })
  it('a refused create: plain words, the text stays, nothing shown as sent', async () => {
    const f = devFixtureAdapter({ p6: true })
    f.denyWrite.add('advance_requests')
    await workerOpen(f)
    await setv('#adv-why', 'School fees this month')
    await click('[data-testid=adv-send]')
    expect(q('[data-testid=adv-msg]')!.textContent).toContain('HR has not switched requests on for your login yet. Tell HR.')
    expect((q('#adv-why') as HTMLTextAreaElement).value).toBe('School fees this month')
    expect(q('[data-testid=adv-sent]')).toBeNull()
  })
  it('approved and not approved cards: what HR decided, how it is taken back, the note from HR', async () => {
    const f = devFixtureAdapter({ p6: true })
    const a = stores(f).get('advance_requests')!
    a.clear()
    a.set('ok1', { employeeId: 'EMP-0042', employeeName: 'Sara Ahmed', reason: 'School fees this month', wishAmount: 5000, amount: 4000, monthDeductionPlan: 2, requestedBy: 'dev-worker', requestedAt: 1000, status: 'approved', hrNote: 'Fine' })
    a.set('no1', { employeeId: 'EMP-0042', employeeName: 'Sara Ahmed', reason: 'School fees this month', wishAmount: 5000, amount: 0, monthDeductionPlan: 1, requestedBy: 'dev-worker', requestedAt: 900, status: 'rejected', rejectionReason: 'Please ask again after the 5th.' })
    await workerOpen(f)
    expect(q('[data-adv=ok1]')!.textContent).toContain('Rs 4,000 approved')
    expect(q('[data-adv=ok1]')!.textContent).toContain('Rs 2,000 a month for 2 months')
    expect(q('[data-adv=ok1]')!.textContent).toContain('You asked for Rs 5,000')
    expect(q('[data-adv=no1] [data-testid=adv-status]')!.textContent).toBe('Not approved')
    expect(q('[data-adv=no1]')!.textContent).toContain('Please ask again after the 5th.')
  })
  it('the read refused: a calm card, no developer words', async () => {
    const f = devFixtureAdapter({ p6: true })
    f.denyRead.add('advance_requests')
    await workerOpen(f)
    expect(q('[data-testid=adv-denied]')!.textContent).toContain('cannot be shown right now')
    expect(document.body.textContent).not.toMatch(/rules update|new rules/i)
  })
})

describe('HR decides a worker request in place', () => {
  const wishCard = (f: ReturnType<typeof devFixtureAdapter>) => {
    const m = stores(f).get('advance_requests')!
    m.set('w1', { employeeId: 'EMP-0042', employeeName: 'Sara Ahmed', reason: 'School fees this month', wishAmount: 5000, amount: 0, monthDeductionPlan: 1, requestedBy: 'dev-worker', requestedAt: 5000, status: 'pending' })
    m.set('w2', { employeeId: 'EMP-0043', employeeName: 'Hira Siddiqui', reason: 'Medicine for my mother', wishAmount: 0, amount: 0, monthDeductionPlan: 1, requestedBy: 'hira.s', requestedAt: 4000, status: 'pending' })
    return f
  }
  const asMustafa = async (f: ReturnType<typeof devFixtureAdapter>) => {
    await boot({ role: 'manager', user: 'mustafa', path: '/advances', adapter: f })
    await settle()
  }
  it('the card shows the wish (or "No amount given"); a wish card starts open with the amount prefilled, a no-wish card starts closed', async () => {
    const f = wishCard(devFixtureAdapter({ p6: true }))
    await asMustafa(f)
    expect(q('[data-adv=w1] [data-testid=adv-asked]')!.textContent).toContain('Rs 5,000')
    expect((q('[data-testid=dec-amount-w1]') as HTMLInputElement).value).toBe('5000')
    expect(q('[data-adv=w2] [data-testid=adv-asked]')!.textContent).toContain('No amount given')
    expect(q('[data-decide=w2]')).toBeNull()
    await click('[data-adv=w2] [data-act=decide]')
    expect(q('[data-decide=w2]')).not.toBeNull()
  })
  it('Approve with a different amount and months: amount, remainingBalance, plan and the note are written, and the balance moves by the DECIDED amount', async () => {
    const f = wishCard(devFixtureAdapter({ p6: true }))
    const bal0 = Number(stores(f).get('employees')!.get('EMP-0042')!.advanceBalance) || 0
    await asMustafa(f)
    await setv('[data-testid=dec-amount-w1]', '4,000')
    await click('[data-adv=w1] [data-plan="2"]')
    expect(q('[data-adv=w1] [data-testid=dec-preview]')!.textContent).toContain('Rs 2,000 for 2 months')
    await setv('[data-testid=dec-note-w1]', 'Approved a little less.')
    await click('[data-adv=w1] [data-act=approve]')
    expect(f.peek('advance_requests', 'w1')).toMatchObject({ status: 'approved', amount: 4000, remainingBalance: 4000, monthDeductionPlan: 2, wishAmount: 5000, hrNote: 'Approved a little less.', approvedBy: expect.any(String) })
    expect(Number(stores(f).get('employees')!.get('EMP-0042')!.advanceBalance)).toBe(bal0 + 4000)
  })
  it('Approve with no amount on a no-wish request is refused and nothing changes', async () => {
    const f = wishCard(devFixtureAdapter({ p6: true }))
    await asMustafa(f)
    await click('[data-adv=w2] [data-act=decide]')
    await click('[data-adv=w2] [data-act=approve]')
    expect(q('[data-adv=w2] [data-testid=dec-error]')!.textContent).toMatch(/amount to approve/i)
    expect(f.peek('advance_requests', 'w2')).toMatchObject({ status: 'pending', amount: 0 })
  })
  it('Decline needs a note: the first tap opens the note, the second without text is refused, with text it is saved as the note from HR', async () => {
    const f = wishCard(devFixtureAdapter({ p6: true }))
    await asMustafa(f)
    await click('[data-adv=w1] [data-act=reject]')
    expect(q('[data-testid=dec-note-w1]')!.tagName).toBe('TEXTAREA')
    await click('[data-adv=w1] [data-act=reject]')
    expect(q('[data-adv=w1] [data-testid=dec-error]')!.textContent).toMatch(/note is needed/i)
    expect(f.peek('advance_requests', 'w1')).toMatchObject({ status: 'pending' })
    await setv('[data-testid=dec-note-w1]', 'Please ask again after the 5th.')
    await click('[data-adv=w1] [data-act=reject]')
    expect(f.peek('advance_requests', 'w1')).toMatchObject({ status: 'rejected', rejectionReason: 'Please ask again after the 5th.' })
  })
  it('the store: approving an older request (amount already set, no wish) keeps its amount', async () => {
    const f = devFixtureAdapter({ p6: true })
    await boot({ role: 'owner', path: '/advances', adapter: f })
    await settle()
    const s = useAdvancesStore()
    await s.load()
    expect((await s.approve('ad1', 'cash')).ok).toBe(true)
    expect(f.peek('advance_requests', 'ad1')).toMatchObject({ status: 'approved', amount: 15000 })
  })
})
