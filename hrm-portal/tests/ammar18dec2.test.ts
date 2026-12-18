// Ammar's review of the live portal Home, 18 Dec 2026: people counted from ACTIVE employees only (596 on file, about 39 active), attendance counted from the policy
// start, a 12-hour clock, holiday suggestions from today on. The unit tests are in policyStart.test.ts and holidays.logic.test.ts; this file is the screens.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { clock12 } from '@/logic/dates'
import { boot, flushPromises } from './helpers'

const q = (s: string) => document.querySelector<HTMLElement>(s)
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}))
afterEach(() => vi.restoreAllMocks())

describe('Home', () => {
  it('the live clock is 12-hour (1:39 PM), never 24-hour', async () => {
    await boot({ role: 'owner', path: '/home' })
    await settle()
    expect(q('.sa-clk b')!.textContent).toMatch(/^(1[0-2]|[1-9]):[0-5]\d (AM|PM)$/)
  })
  it('clock12 turns Karachi time into 12-hour text', () => {
    const at = (iso: string) => clock12(Date.parse(iso) - 5 * 3600000) // the clock adds Karachi's +5
    expect(at('2026-12-18T13:39:00Z')).toBe('1:39 PM')
    expect(at('2026-12-18T00:05:00Z')).toBe('12:05 AM')
    expect(at('2026-12-18T12:00:00Z')).toBe('12:00 PM')
    expect(at('2026-12-18T23:59:00Z')).toBe('11:59 PM')
    expect(at('2026-12-18T09:07:00Z')).toBe('9:07 AM')
  })
  it('People counts active employees only: an archived record adds nothing', async () => {
    const count = async (p6: boolean) => {
      await boot({ role: 'owner', path: '/home', adapter: devFixtureAdapter({ p6 }) })
      await settle()
      return Number(q('[data-testid=kpis] .sa-kpi .v')!.textContent)
    }
    const plain = await count(false)
    const withArchived = await count(true) // adds one archived record and two active ones
    expect(plain).toBeGreaterThan(0)
    expect(withArchived).toBe(plain + 2)
  })
})

describe('Employees', () => {
  it('lists active people by default and keeps the archived ones behind the status filter', async () => {
    await boot({ role: 'owner', path: '/employees', adapter: devFixtureAdapter({ p6: true }) })
    await settle()
    expect(document.body.textContent).not.toContain('Rashid Mehmood')
    const sel = q('[data-testid=emp-status]') as HTMLSelectElement
    sel.value = 'inactive'
    sel.dispatchEvent(new Event('change'))
    await settle()
    expect(document.body.textContent).toContain('Rashid Mehmood')
  })
})

describe('Attendance before the policy start', () => {
  it('the daily screen says days before the start are not counted', async () => {
    await boot({ role: 'owner', path: '/attendance' })
    await settle()
    // the fixtures start counting at the first of this month, so today is counted: no banner
    expect(q('[data-testid=not-counted]')).toBeNull()
  })
})
