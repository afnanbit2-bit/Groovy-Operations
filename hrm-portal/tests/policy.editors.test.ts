// The Grade bands and Loan table editors on the Policy screen (payroll extras, screens 4 and 5), over the dev fixtures and the fake adapter. No real Firestore.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import type { FakeAdapter } from '@/data/fakeAdapter'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import App from '@/App.vue'
import { makeRouter } from '@/router'
import { __setSessionForTest } from '@/auth/session'
import { __setGateForTest } from '@/auth/gate'
import { __setAdapterForTest } from '@/data/provider'
import { boot, flushPromises, stubSwitchesOff, __unmountPrevious } from './helpers'
import { useDefsStore } from '@/stores/policy'

const q = (s: string) => document.querySelector<HTMLElement>(s)
const qa = (s: string) => [...document.querySelectorAll<HTMLElement>(s)]
const W = (f: FakeAdapter) => f.calls.filter((c) => c.op === 'set' || c.op === 'add' || c.op === 'update')
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
async function type(sel: string, v: string) {
  const el = q(sel) as HTMLInputElement | HTMLTextAreaElement
  el.value = v
  el.dispatchEvent(new Event('input', { bubbles: true }))
  await settle(2)
}
async function click(sel: string) {
  q(sel)!.click()
  await settle()
}
/** A NON-dev owner session (a real build): the VITE_* switches are read from the environment, not forced on. */
async function bootReal(f: FakeAdapter) {
  __unmountPrevious()
  document.body.innerHTML = ''
  const pinia = createPinia()
  setActivePinia(pinia)
  __setGateForTest('ok')
  __setAdapterForTest(f)
  __setSessionForTest({ status: 'signedIn', uid: 'u1', username: 'afnan', email: 'x@groovy.op', name: 'Afnan', title: '', role: 'owner', rawRole: 'owner', source: 'claims', dev: false })
  const router = makeRouter(createMemoryHistory('/hrm/'))
  router.push('/policy')
  await router.isReady()
  mount(App, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await settle()
}
const p6 = () => devFixtureAdapter({ p6: true })
let errors: string[] = []
beforeEach(() => {
  errors = []
  vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a.map(String).join(' ')))
  vi.spyOn(console, 'warn').mockImplementation((...a) => void errors.push('warn: ' + a.map(String).join(' ')))
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})
const noDash = () => expect(q('[data-testid=policy]')!.textContent).not.toMatch(/[\u2014\u2013]/)

describe('grade bands editor', () => {
  it('previews who moves, then applies with a reason: employees, policy and both log rows in one go', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/policy', adapter: f })
    await settle()
    expect(q('[data-testid=bands-ro]')).toBeNull()
    expect(q('[data-testid=bands-preview-card]')).toBeNull()
    // P1 up to 60,000 pulls many people down into P1
    await type('[data-max=P1]', '60000')
    expect(q('[data-from=P2]')!.textContent).toBe('60,001')
    expect(q('[data-testid=bands-invalid]')).toBeTruthy() // P2 up to (50,000) is now below P1's
    expect(q('[data-testid=bands-preview]')!.hasAttribute('disabled')).toBe(true)
    await type('[data-max=P2]', '70000')
    await type('[data-max=P3]', '80000')
    await type('[data-max=P4]', '120000')
    expect(q('[data-testid=bands-invalid]')).toBeNull()
    await click('[data-testid=bands-preview]')
    expect(q('[data-testid=bands-preview-card]')).toBeTruthy()
    const count = q('[data-testid=bands-count]')!.textContent!
    expect(count).toMatch(/^\d+ of \d+ employees would change grade$/)
    expect(q('[data-testid=bands-stale]')).toBeNull()
    expect(W(f)).toEqual([]) // a preview writes nothing
    // reason required
    await click('[data-testid=bands-apply]')
    expect(q('[data-testid=bands-msg]')!.textContent).toBe('Add a reason first.')
    expect(W(f)).toEqual([])
    await type('[data-testid=bands-reason]', 'Yearly review')
    await click('[data-testid=bands-apply]')
    expect(errors).toEqual([])
    expect(q('[data-testid=bands-msg]')!.textContent).toMatch(/^Grade bands saved\./)
    expect(f.peek('hrm_policies', 'main')!.paygrades).toMatchObject({ P1: { salaryMax: 60000 }, P2: { salaryMin: 60001, salaryMax: 70000 } })
    const logs = W(f).filter((c) => c.collection === 'policy_change_log').map((c) => c.data!.policyKey)
    expect(logs).toContain('paygrades')
    expect(logs).toContain('regrade')
    expect(q('[data-testid=bands-history]')!.textContent).toMatch(/P1 up to 35000 to 60000/)
    expect(q('[data-testid=bands-history]')!.textContent).toMatch(/Reason: Yearly review/)
    expect(q('[data-testid=bands-preview-card]')).toBeNull()
    noDash()
  })
  it('refuses a stale preview: edits after the preview, and an employee changing under it', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/policy', adapter: f })
    await settle()
    await click('[data-testid=bands-apply]')
    expect(q('[data-testid=bands-msg]')!.textContent).toBe('Preview first. Apply needs a preview.')
    await type('[data-max=P1]', '30000')
    await click('[data-testid=bands-preview]')
    expect(q('[data-testid=bands-preview-card]')).toBeTruthy()
    // 1. the person edits a band after the preview
    await type('[data-max=P1]', '31000')
    expect(q('[data-testid=bands-stale]')).toBeTruthy()
    await type('[data-testid=bands-reason]', 'Because')
    await click('[data-testid=bands-apply]')
    expect(q('[data-testid=bands-msg]')!.textContent).toBe('Refused: the preview is out of date. Preview again.')
    expect(W(f)).toEqual([])
    // 2. a fresh preview, then somebody's pay changes on the server
    await click('[data-testid=bands-preview]')
    expect(q('[data-testid=bands-stale]')).toBeNull()
    const movers = useDefsStore()
    expect(movers.status).toBe('ready')
    const pv = (await movers.bandsPreview({ P1: 31000, P2: 50000, P3: 70000, P4: 100000 }, { P1: { incrementPercent: 8, active: false }, P2: { incrementPercent: 10, active: false }, P3: { incrementPercent: 12, active: false }, P4: { incrementPercent: 15, active: false }, P5: { incrementPercent: 20, active: false } })) as any
    expect(pv.ok).toBe(true)
    const mover = pv.preview.plan.rows[0]
    await f.update('employees', mover.employeeId, { basicSalary: 1 })
    await click('[data-testid=bands-apply]')
    expect(q('[data-testid=bands-msg]')!.textContent).not.toMatch(/saved/i)
    expect(W(f).filter((c) => c.collection === 'policy_change_log')).toEqual([])
    expect(q('[data-testid=bands-stale]')).toBeTruthy()
  })
  it('blocks invalid values inline and writes nothing', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/policy', adapter: f })
    await settle()
    await type('[data-max=P2]', 'abc')
    expect(q('[data-testid=bands-invalid]')!.textContent).toMatch(/P2 "up to" must be a whole number of rupees/)
    expect(q('[data-testid=bands-preview]')!.hasAttribute('disabled')).toBe(true)
    await type('[data-max=P2]', '50000')
    await type('[data-inc=P3]', '-5')
    expect(q('[data-testid=bands-invalid]')!.textContent).toMatch(/P3 annual % must be a number, 0 or more/)
    await type('[data-inc=P3]', '12')
    expect(q('[data-testid=bands-invalid]')).toBeNull()
    expect(W(f)).toEqual([])
  })
  it('a manager and the QA account see the bands read only, with no inputs and no buttons', async () => {
    for (const role of ['manager', 'qa'] as const) {
      await boot({ role, path: '/policy', adapter: p6() })
      await settle()
      expect(q('[data-testid=bands-ro]')).toBeTruthy()
      expect(q('[data-testid=bands]')!.textContent).toMatch(/P5/)
      expect(q('[data-testid=bands] input')).toBeNull()
      expect(q('[data-testid=bands-preview]')).toBeNull()
      expect(q('[data-testid=bands-apply]')).toBeNull()
    }
  })
  it('the policy switch off makes it read only with its note; the employees switch off still allows a preview but not Apply', async () => {
    stubSwitchesOff(['VITE_POLICY_WRITE'])
    await bootReal(p6())
    expect(q('[data-testid=bands-off]')!.textContent).toMatch(/VITE_POLICY_WRITE/)
    expect(q('[data-testid=bands] input')).toBeNull()
    vi.unstubAllEnvs()
    stubSwitchesOff(['VITE_EMPLOYEES_WRITE'])
    const f = p6()
    await bootReal(f)
    expect(q('[data-testid=bands-emp-off]')!.textContent).toMatch(/VITE_EMPLOYEES_WRITE/)
    await type('[data-max=P1]', '30000')
    await click('[data-testid=bands-preview]')
    expect(q('[data-testid=bands-preview-card]')).toBeTruthy()
    expect(q('[data-testid=bands-apply]')!.hasAttribute('disabled')).toBe(true)
    expect(W(f)).toEqual([])
  })
})

describe('loan table editor', () => {
  it('edits a limit, a rule and the order, then saves one reason: a log row per key and the history shows it', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/policy', adapter: f })
    await settle()
    await type('[data-lt="P3:maxMonths"]', '10')
    await type('[data-rule=cool]', '45')
    await click('[data-up=loan]')
    expect(qa('[data-order]').map((e) => e.dataset.order)).toEqual(['loan', 'advance', 'purchases'])
    // reason required
    await click('[data-testid=loans-save]')
    expect(q('[data-testid=loans-msg]')!.textContent).toBe('Add a reason first.')
    expect(W(f)).toEqual([])
    await type('[data-testid=loans-reason]', 'Matched the new pay band')
    await click('[data-testid=loans-save]')
    expect(errors).toEqual([])
    expect(q('[data-testid=loans-msg]')!.textContent).toBe('Policy saved.')
    const pol = f.peek('hrm_policies', 'main')!
    expect((pol.loanTable as any).P3.maxMonths).toBe(10)
    expect((pol.loanRules as any).coolOffDays).toBe(45)
    expect(pol.deductionOrder).toEqual(['loan', 'advance', 'purchases'])
    expect(W(f).filter((c) => c.collection === 'policy_change_log').map((c) => c.data!.policyKey).sort()).toEqual(['deductionOrder', 'loanRules', 'loanTable'])
    const h = q('[data-testid=loans-history]')!.textContent!
    expect(h).toMatch(/P3 max months 12 to 10/)
    expect(h).toMatch(/cool-off days 30 to 45/)
    expect(h).toMatch(/Loan installment/)
    expect(h).toMatch(/Reason: Matched the new pay band/)
    noDash()
  })
  it('blocks invalid values inline with the ppol wording and writes nothing', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/policy', adapter: f })
    await settle()
    await type('[data-lt="P2:maxMonths"]', '0')
    expect(q('[data-testid=loan-row-errors]')!.textContent).toMatch(/P2 maximum months must be a whole number from 1 to 60/)
    expect(q('[data-lt="P2:maxMonths"]')!.getAttribute('aria-invalid')).toBe('true')
    expect(q('[data-testid=loans-save]')!.hasAttribute('disabled')).toBe(true)
    await type('[data-lt="P2:maxMonths"]', '9')
    await type('[data-lt="P1:maxMultiple"]', '')
    expect(q('[data-testid=loan-row-errors]')!.textContent).toMatch(/P1 maximum multiple of basic/)
    await type('[data-lt="P1:maxMultiple"]', '1')
    await type('[data-rule=int]', '150')
    expect(q('[data-testid=loan-rules-error]')!.textContent).toMatch(/Interest must be a number from 0 to 100/)
    await type('[data-rule=int]', '0')
    expect(q('[data-testid=loan-rules-error]')).toBeNull()
    await type('[data-testid=loans-reason]', 'x')
    await click('[data-testid=loans-save]')
    expect(q('[data-testid=loans-msg]')!.textContent).toBe('No change.')
    expect(W(f)).toEqual([])
  })
  it('a policy that moved since the page opened is refused as stale and nothing is saved', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/policy', adapter: f })
    await settle()
    await type('[data-rule=cool]', '45')
    await type('[data-testid=loans-reason]', 'Because')
    await f.update('hrm_policies', 'main', { loanRules: { oneActive: true, coolOffDays: 10, interestPct: 0 } })
    await click('[data-testid=loans-save]')
    expect(q('[data-testid=loans-msg]')!.textContent).toMatch(/changed since you opened it/)
    expect(W(f).filter((c) => c.collection === 'policy_change_log')).toEqual([])
  })
  it('a manager and the QA account see it read only; the policy switch off adds its note', async () => {
    for (const role of ['manager', 'qa'] as const) {
      await boot({ role, path: '/policy', adapter: p6() })
      await settle()
      expect(q('[data-testid=loans-ro]')).toBeTruthy()
      expect(q('[data-testid=loan-limits] input')).toBeNull()
      expect(q('[data-testid=loan-limits] textarea')).toBeNull()
      expect(q('[data-testid=loans-save]')).toBeNull()
      expect(q('[data-up]')).toBeNull()
      expect(qa('[data-testid=order] li').length).toBe(3)
    }
    stubSwitchesOff(['VITE_POLICY_WRITE'])
    await bootReal(p6())
    expect(q('[data-testid=loans-off]')!.textContent).toMatch(/VITE_POLICY_WRITE/)
    expect(q('[data-testid=loans-save]')).toBeNull()
  })
})
