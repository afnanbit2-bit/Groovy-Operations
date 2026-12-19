// New Loan months slider (Option A): a snap slider of whole months over the unchanged ppolLoanPlan. Months stays the stored text; blank = the fewest allowed.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { useLoansStore } from '@/stores/loans'
import { loanMonthsView, loanMonthsText } from '@/logic/loanMonths'
import { boot, flushPromises } from './helpers'

const q = (s: string) => document.querySelector<HTMLElement>(s)
const qa = (s: string) => [...document.querySelectorAll<HTMLElement>(s)]
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
const range = () => q('[data-testid=loan-months-range]') as HTMLInputElement
const go = () => q('[data-testid=loan-go]') as HTMLButtonElement
const readout = () => q('[data-testid=loan-months-readout]')!.textContent!.replace(/\s+/g, ' ').trim()
async function setAmount(v: string) {
  const el = q('#nl-amt') as HTMLInputElement
  el.value = v
  el.dispatchEvent(new Event('input'))
  await settle(2)
}
async function drag(n: number) {
  range().value = String(n)
  range().dispatchEvent(new Event('input'))
  await settle(2)
}
const click = async (id: string) => {
  ;(q(`[data-testid=${id}]`) as HTMLButtonElement).click()
  await settle(2)
}

let spies: ReturnType<typeof vi.spyOn>[] = []
beforeEach(() => {
  spies = [vi.spyOn(console, 'error').mockImplementation(() => {}), vi.spyOn(console, 'warn').mockImplementation(() => {})]
})
afterEach(() => spies.forEach((s) => s.mockRestore()))

async function openNew(amount = '20000') {
  await boot({ role: 'owner', path: '/loans', adapter: devFixtureAdapter({ p6: true }) })
  await settle()
  await click('new-loan')
  const ls = useLoansStore()
  const emp = (q('#nl-emp') as HTMLSelectElement).value
  await setAmount(amount)
  return { ls, emp }
}
const planFor = (ls: ReturnType<typeof useLoansStore>, emp: string, amount: string, months: string | null) => ls.preview(emp, amount, months)!.plan

describe('loanMonthsView (pure)', () => {
  const plan = { months: 3, minMonths: 3, suggestedMonths: 3, limits: { ok: true, maxMonths: 9 } }
  it('blank = the plan months; zones split at the fewest and the longest', () => {
    const v = loanMonthsView('', plan)
    expect(v).toMatchObject({ value: 3, lo: 3, hi: 9, allowed: true, untouched: true, blocked: false, fewest: 3 })
    expect(v.pct.blockedLow).toBeCloseTo((2 / 11) * 100)
    expect(v.pct.blockedLow + v.pct.ok + v.pct.blockedHigh).toBeCloseTo(100)
  })
  it('a typed stop below or above the range is blocked; none fits = all blocked', () => {
    expect(loanMonthsView('2', plan).blocked).toBe(true)
    expect(loanMonthsView('10', plan).blocked).toBe(true)
    expect(loanMonthsView('9', plan).blocked).toBe(false)
    const none = loanMonthsView('', { months: 9, minMonths: 11, suggestedMonths: null, limits: { ok: true, maxMonths: 9 } })
    expect(none).toMatchObject({ allowed: false, blocked: true, fewest: null })
    expect(none.pct).toEqual({ blockedLow: 100, ok: 0, blockedHigh: 0 })
  })
  it('a grade longer than 12 months still ends the track at 12', () => {
    expect(loanMonthsView('', { months: 2, minMonths: 2, suggestedMonths: 2, limits: { ok: true, maxMonths: 18 } }).hi).toBe(12)
  })
  it('readout text', () => {
    expect(loanMonthsText(6, 3334, (n) => 'PKR ' + n.toLocaleString('en-PK'))).toBe('6 months, PKR 3,334 a month')
    expect(loanMonthsText(1, null, String)).toBe('1 month')
  })
})

describe('New Loan months slider', () => {
  it('untouched = the fewest allowed; the readout matches ppolLoanPlan and the stored months stays blank', async () => {
    const { ls, emp } = await openNew('20000')
    const p = planFor(ls, emp, '20000', null)
    expect(range().type).toBe('range')
    expect(range().value).toBe(String(p.months))
    expect(readout()).toBe(`${p.months} ${p.months === 1 ? 'month' : 'months'}, PKR ${p.installment!.toLocaleString('en-PK')} a month`)
    expect(q('[data-testid=loan-months-fewest]')!.textContent).toContain(`(${p.suggestedMonths})`)
    expect(q('[data-zone=allowed]')!.getAttribute('style')).toContain('width')
    expect(qa('[data-zone]')).toHaveLength(3)
  })
  it('snapping to a month updates the readout, the plan panel and aria-valuetext with that month figures', async () => {
    const { ls, emp } = await openNew('20000')
    const p0 = planFor(ls, emp, '20000', null)
    const hi = p0.limits.maxMonths
    const m = Math.min(hi, p0.months! + 1)
    await drag(m)
    const p = planFor(ls, emp, '20000', String(m))
    expect(readout()).toContain(`${m} months, PKR ${p.installment!.toLocaleString('en-PK')} a month`)
    expect(range().getAttribute('aria-valuetext')).toBe(`${m} months, ${p.installment!.toLocaleString('en-PK')} rupees a month`)
    expect(q('[data-testid=loan-plan]')!.textContent).toContain(`for ${m} months`)
  })
  it('Use fewest puts it back to blank; minus and plus step one month', async () => {
    const { ls, emp } = await openNew('20000')
    const p0 = planFor(ls, emp, '20000', null)
    await drag(p0.limits.maxMonths)
    expect(range().value).toBe(String(p0.limits.maxMonths))
    await click('loan-months-fewest')
    expect(range().value).toBe(String(p0.months))
    await click('loan-months-plus')
    expect(range().value).toBe(String(p0.months! + 1))
    await click('loan-months-minus')
    expect(range().value).toBe(String(p0.months))
  })
  it('a stop below the fewest or above the longest is selectable but red, and Approve loan is disabled with the hard-block message', async () => {
    const { ls, emp } = await openNew('45000')
    const p0 = planFor(ls, emp, '45000', null)
    expect(p0.minMonths).toBeGreaterThan(1) // the amount needs more than one month under the cap
    await drag(p0.minMonths! - 1)
    expect(range().value).toBe(String(p0.minMonths! - 1)) // not clamped
    expect(q('[data-testid=loan-months-readout]')!.className).toContain('bad')
    expect(range().getAttribute('aria-valuetext')).toContain('blocked by the grade limits')
    expect(go().disabled).toBe(true)
    expect(q('[data-testid=loan-problems]')!.textContent).toMatch(/more than the \d+% of basic/)
    await drag(Math.min(12, p0.limits.maxMonths + 1))
    if (p0.limits.maxMonths < 12) {
      expect(go().disabled).toBe(true)
      expect(q('[data-testid=loan-problems]')!.textContent).toContain('The longest this grade can take')
    }
    await click('loan-months-fewest')
    expect(q('[data-testid=loan-months-readout]')!.className).not.toContain('bad')
  })
  it('an allowed stop keeps Approve loan enabled once the eligibility override is written', async () => {
    const { ls, emp } = await openNew('20000')
    const p0 = planFor(ls, emp, '20000', null)
    await drag(p0.months!)
    expect(q('[data-testid=loan-problems]')).toBeNull()
    const ov = q('[data-testid=override]') as HTMLInputElement
    ov.value = 'Owner agreed'
    ov.dispatchEvent(new Event('input'))
    await settle(2)
    expect(go().disabled).toBe(false)
  })
  it('approve sends months as before: null when untouched, the typed number as text when slid', async () => {
    const { ls, emp } = await openNew('20000')
    const spy = vi.spyOn(ls, 'approve').mockResolvedValue({ ok: true, message: 'ok' } as never)
    const ov = q('[data-testid=override]') as HTMLInputElement
    ov.value = 'Owner agreed'
    ov.dispatchEvent(new Event('input'))
    await settle(2)
    await click('loan-go')
    expect(spy.mock.calls[0][0]).toMatchObject({ employeeId: emp, amount: '20000', months: null })
  })
  it('approve with a slid value passes it as a string', async () => {
    const { ls } = await openNew('20000')
    const spy = vi.spyOn(ls, 'approve').mockResolvedValue({ ok: true, message: 'ok' } as never)
    const ov = q('[data-testid=override]') as HTMLInputElement
    ov.value = 'Owner agreed'
    ov.dispatchEvent(new Event('input'))
    await drag(7)
    await click('loan-go')
    expect(spy.mock.calls[0][0]).toMatchObject({ months: '7' })
  })
})

describe('New Loan: Approve loan follows the soft and hard blocks', () => {
  const type = async (v: string) => {
    const ov = q('[data-testid=override]') as HTMLInputElement
    ov.value = v
    ov.dispatchEvent(new Event('input'))
    await settle(2)
  }
  async function notEligible() {
    const r = await openNew('20000')
    for (const o of qa('#nl-emp option') as HTMLOptionElement[]) {
      const sel = q('#nl-emp') as HTMLSelectElement
      sel.value = o.value
      sel.dispatchEvent(new Event('change'))
      await settle(2)
      if (r.ls.preview(o.value, '20000', null)!.plan.reasons.length && !q('[data-testid=loan-problems]')) return o.value
    }
    throw new Error('no not-eligible fixture person')
  }
  it('eligible: enabled with no override', async () => {
    await openNew('20000')
    const sel = q('#nl-emp') as HTMLSelectElement
    let found = false
    for (const o of qa('#nl-emp option') as HTMLOptionElement[]) {
      sel.value = o.value
      sel.dispatchEvent(new Event('change'))
      await settle(2)
      if (q('.bn.green')) { found = true; break }
    }
    expect(found).toBe(true)
    expect(go().disabled).toBe(false)
  })
  it('not eligible: disabled with an empty or whitespace reason, enabled once a reason is typed, text stays visible', async () => {
    await notEligible()
    expect(q('[data-testid=loan-reasons]')!.textContent).toContain('Not eligible')
    expect(go().disabled).toBe(true)
    await type('   ')
    expect(go().disabled).toBe(true)
    await type('Owner agreed')
    expect(go().disabled).toBe(false)
    expect(q('[data-testid=loan-reasons]')).not.toBeNull()
    await type('')
    expect(go().disabled).toBe(true)
  })
  it('hard block stays disabled even with a reason', async () => {
    await openNew('45000')
    await type('Owner agreed')
    await drag(1)
    expect(q('[data-testid=loan-problems]')).not.toBeNull()
    expect(go().disabled).toBe(true)
  })
})
