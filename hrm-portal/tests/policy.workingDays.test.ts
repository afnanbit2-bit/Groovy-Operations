// Working Days Per Month (workingDaysPerMonth): a whole number from 1 to 31 only. Twin of the Working Days block in tests/hrm-policy-save.test.js.
// The store refuses a bad value before anything is written, and the Policy screen shows the error under the box and keeps Save off.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { POLICY_DEFS, policyParse } from '@/logic/policy'
import { useDefsStore } from '@/stores/policy'
import { boot, flushPromises } from './helpers'

const MSG = 'Enter a whole number from 1 to 31'
const q = (s: string) => document.querySelector<HTMLElement>(s)
const W = (f: ReturnType<typeof devFixtureAdapter>) => f.calls.filter((c) => c.op === 'set' || c.op === 'add' || c.op === 'update')
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
async function type(sel: string, v: string) {
  const el = q(sel) as HTMLInputElement
  el.value = v
  el.dispatchEvent(new Event('input', { bubbles: true }))
  await settle(2)
}
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

const def = () => POLICY_DEFS.find((d: { key: string }) => d.key === 'workingDaysPerMonth')

describe('workingDaysPerMonth check', () => {
  it('has min 1 and max 31', () => {
    expect(def()).toMatchObject({ min: 1, max: 31 })
  })
  it('accepts 1, 26 and 31 (typed text too)', () => {
    for (const v of ['1', '26', '31', 26, ' 31 ']) expect(policyParse(def(), v).ok).toBe(true)
    expect(policyParse(def(), '31')).toEqual({ ok: true, value: 31 })
  })
  it('refuses 0, 32, 26.5, empty, spaces, abc, negative, NaN with the plain message', () => {
    for (const v of ['0', '32', '26.5', '', '  ', 'abc', '-5', NaN, null, undefined]) {
      expect(policyParse(def(), v)).toEqual({ ok: false, error: MSG })
    }
    expect(MSG).not.toMatch(/[\u2014\u2013]/)
  })
})

describe('workingDaysPerMonth save', () => {
  it('a refused value writes nothing; 1, 26 (no change) and 31 behave; 27 saves', async () => {
    const f = devFixtureAdapter({ p6: true })
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useDefsStore()
    await s.load()
    for (const v of ['0', '32', '26.5', '', 'abc', '-5']) {
      const r = await s.saveCard('workingDaysPerMonth', v, 'x')
      expect(r.ok).toBe(false)
      expect(r.message).toBe(MSG)
    }
    expect(W(f)).toEqual([])
    expect((await s.saveCard('workingDaysPerMonth', '1', 'x')).ok).toBe(true)
    expect(f.peek('hrm_policies', 'main')!.workingDaysPerMonth).toBe(1)
    expect((await s.saveCard('workingDaysPerMonth', '31', 'x')).ok).toBe(true)
    expect(f.peek('hrm_policies', 'main')!.workingDaysPerMonth).toBe(31)
    expect((await s.saveCard('workingDaysPerMonth', '27', 'x')).ok).toBe(true)
    expect(f.peek('hrm_policies', 'main')!.workingDaysPerMonth).toBe(27)
  })
})

describe('workingDaysPerMonth on the Policy screen', () => {
  it('shows the error under the box, keeps Save off, and leaves another typed card alone', async () => {
    const f = devFixtureAdapter({ p6: true })
    await boot({ role: 'owner', path: '/policy', adapter: f })
    await settle()
    expect(q('[data-err=workingDaysPerMonth]')).toBeNull()
    await type('#p-lateGraceMinutes', '45')
    await type('#p-workingDaysPerMonth', 'abc')
    expect(q('[data-err=workingDaysPerMonth]')!.textContent).toBe(MSG)
    expect(q('#p-workingDaysPerMonth')!.getAttribute('aria-invalid')).toBe('true')
    expect(q('[data-save=workingDaysPerMonth]')!.hasAttribute('disabled')).toBe(true)
    await type('#p-workingDaysPerMonth', '40')
    expect(q('[data-err=workingDaysPerMonth]')!.textContent).toBe(MSG)
    expect(q('[data-save=workingDaysPerMonth]')!.hasAttribute('disabled')).toBe(true)
    expect(q('[data-save=lateGraceMinutes]')!.hasAttribute('disabled')).toBe(false)
    expect((q('#p-lateGraceMinutes') as HTMLInputElement).value).toBe('45')
    expect(W(f)).toEqual([])
    await type('#p-workingDaysPerMonth', '27')
    expect(q('[data-err=workingDaysPerMonth]')).toBeNull()
    expect(q('[data-save=workingDaysPerMonth]')!.hasAttribute('disabled')).toBe(false)
  })
})
