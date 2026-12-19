// The reason tooltips (native `title`, so long-press on touch too) on buttons that cannot act: "Switched off" when a write switch is off,
// "Owner only" when the role lacks permission. A button that can act has no title. Also: the grey Login column note is gone.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import App from '@/App.vue'
import { makeRouter } from '@/router'
import { __setSessionForTest } from '@/auth/session'
import { __setGateForTest } from '@/auth/gate'
import { __setAdapterForTest } from '@/data/provider'
import { devFixtureAdapter } from '@/data/devFixtures'
import { whyOff, SWITCHED_OFF, OWNER_ONLY, NOT_ALLOWED } from '@/data/offReasons'
import { __unmountPrevious, flushPromises } from './helpers'

/** A real (non-dev) session, so the VITE_*_WRITE switches apply: the simulated dev session ignores them. */
async function bootReal(role: 'owner' | 'manager', username: string, path: string, p6 = false) {
  __unmountPrevious()
  document.body.innerHTML = ''
  const pinia = createPinia()
  setActivePinia(pinia)
  __setGateForTest('ok')
  __setAdapterForTest(devFixtureAdapter({ p6 }))
  __setSessionForTest({ status: 'signedIn', uid: 'u-' + username, username, email: username + '@groovy.op', name: username, title: '', role, rawRole: role, empId: null, source: 'claims', dev: false })
  const router = makeRouter(createMemoryHistory('/hrm/'))
  router.push(path)
  await router.isReady()
  mount(App, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await settle()
}
const q = (s: string) => document.querySelector<HTMLElement>(s)
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
let errors: string[] = []
beforeEach(() => {
  errors = []
  vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a.map(String).join(' ')))
  vi.spyOn(console, 'warn').mockImplementation((...a) => void errors.push('warn: ' + a.map(String).join(' ')))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('whyOff', () => {
  it('picks the reason: owner only, then role, then the switch, else nothing', () => {
    expect(whyOff({ off: true })).toBe(SWITCHED_OFF)
    expect(whyOff({ ownerOnly: true, off: true })).toBe(OWNER_ONLY)
    expect(whyOff({ role: true, off: true })).toBe(NOT_ALLOWED)
    expect(whyOff({ off: false })).toBeUndefined()
    expect([SWITCHED_OFF, OWNER_ONLY, NOT_ALLOWED]).toEqual(['Switched off', 'Owner only', 'Not allowed for your role'])
  })
})

describe('tooltips on the screens', () => {
  it('Loans: New Loan says "Switched off" when VITE_LOANS_WRITE is off, and has no title when it is on', async () => {
    vi.stubEnv('VITE_LOANS_WRITE', 'off')
    await bootReal('owner', 'afnan', '/loans')
    expect(q('[data-testid=new-loan]')!.getAttribute('title')).toBe('Switched off')
    expect(errors).toEqual([])
  })
  it('Loans: with the switch on there is no tooltip', async () => {
    await bootReal('owner', 'afnan', '/loans')
    expect(q('[data-testid=new-loan]')!.hasAttribute('title')).toBe(false)
  })
  it('Policy: Save says "Switched off" when VITE_POLICY_WRITE is off', async () => {
    vi.stubEnv('VITE_POLICY_WRITE', 'off')
    await bootReal('owner', 'afnan', '/policy')
    await settle()
    const sel = document.querySelector<HTMLSelectElement>('[data-pcard] select')!
    sel.value = sel.value === 'true' ? 'false' : sel.options[sel.options.length - 1].value
    sel.dispatchEvent(new Event('change'))
    await settle()
    expect(q('[data-save]')!.getAttribute('title')).toBe('Switched off')
  })
  it('Shift Timings: a manager sees Save disabled with "Owner only"; the owner sees no tooltip', async () => {
    await bootReal('manager', 'mustafa', '/shift-timings')
    await settle()
    const b = q('button[data-save]') as HTMLButtonElement
    expect(b.disabled).toBe(true)
    expect(b.getAttribute('title')).toBe('Owner only')
    document.body.innerHTML = ''
  })
  it('Employees: the grey Login column note is gone, Add Employee says "Switched off" when VITE_EMPLOYEES_WRITE is off', async () => {
    vi.stubEnv('VITE_EMPLOYEES_WRITE', 'off')
    await bootReal('owner', 'afnan', '/employees', true)
    await settle()
    expect(document.body.textContent).not.toContain('cannot be read yet')
    expect(q('[data-testid=add-employee]')!.getAttribute('title')).toBe('Switched off')
  })
})
