import { describe, it, expect } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { karachiWhen, karachiParts } from '@/logic/format'
import { boot, flushPromises } from './helpers'

describe('karachiWhen', () => {
  it('uses Karachi time and labels a missing or bad stamp', () => {
    expect(karachiParts(Date.UTC(2026, 0, 1, 20, 30))).toEqual({ day: '2026-01-02', time: '01:30' })
    for (const bad of [undefined, null, NaN, Infinity, 'x', 1e20]) expect(karachiWhen(bad)).toBe('Unknown time')
    expect(karachiWhen(Date.UTC(2026, 0, 1, 20, 30), true)).toMatch(/1:30/)
  })
})
describe('policy log rows with no usable time', () => {
  it.each(['/policy-log', '/policy'])('%s renders Unknown time instead of throwing', async (path) => {
    const f = devFixtureAdapter({ hierarchy: true })
    await f.set('policy_change_log', 'bad1', { id: 'bad1', policyKey: 'k', oldValue: 1, newValue: 2, changedBy: 'x', reason: 'r', affectedEmployees: 0 }, { merge: false })
    await f.set('policy_change_log', 'bad2', { id: 'bad2', policyKey: 'k', oldValue: 1, newValue: 2, changedBy: 'x', changedAt: 'soon', reason: 'r', affectedEmployees: 0 }, { merge: false })
    await boot({ role: 'owner', path, adapter: f })
    for (let i = 0; i < 8; i++) await flushPromises()
    await new Promise((r) => setTimeout(r, 40))
    await flushPromises()
    expect(document.body.textContent).toContain('Unknown time')
  })
})
