import { vi } from 'vitest'
import { FEATURE_ENV } from '@/config/flags'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import App from '@/App.vue'
import { makeRouter } from '@/router'
import { __setSessionForTest } from '@/auth/session'
import { __setGateForTest } from '@/auth/gate'
import { __setAdapterForTest } from '@/data/provider'
import { devFixtureAdapter } from '@/data/devFixtures'
import { __setSignupForTest } from '@/api/useSignupApi'
import type { DataAdapter } from '@/data/types'
import type { SignupApi } from '@/api/signup'
import type { SignupMode } from '@/config/flags'

export interface BootOpts {
  /** 'qa' = the read-only QA test account: shown as an owner, every write refused. */
  role: 'owner' | 'manager' | 'worker' | 'qa'
  path: string
  adapter?: DataAdapter
  hierarchy?: boolean
  /** A simulated session that signs in as a real login name (e.g. 'arfat'); the role still decides the navigation. */
  user?: string
  signup?: { mode: SignupMode; api: SignupApi | null }
}
const WHO = { owner: 'dev-owner', manager: 'dev-manager', worker: 'dev-worker', qa: 'dev-qa' }

/** Mounts the whole portal for a simulated session of that role over the in-memory dev fixtures (or a given adapter). */
let current: { unmount: () => void } | null = null
/** Unmount the previous portal first, so a stale app cannot keep calling the next test's adapter. */
export function __unmountPrevious() {
  current?.unmount()
  current = null
}
export async function boot(o: BootOpts) {
  __unmountPrevious()
  document.body.innerHTML = ''
  document.documentElement.setAttribute('data-theme', 'light')
  localStorage.clear()
  const pinia = createPinia()
  setActivePinia(pinia)
  __setGateForTest('ok')
  __setAdapterForTest(o.adapter ?? devFixtureAdapter({ hierarchy: o.hierarchy !== false }))
  __setSignupForTest(o.signup ?? null)
  __setSessionForTest({ status: 'signedIn', uid: WHO[o.role], username: o.user ?? WHO[o.role], email: `${o.user ?? WHO[o.role]}@localhost`, name: 'Dev ' + o.role, title: 'Simulated session', role: o.role === 'qa' ? 'owner' : o.role, rawRole: o.role, isQa: o.role === 'qa', source: 'dev', dev: true })
  const router = makeRouter(createMemoryHistory('/hrm/'))
  router.push(o.path)
  await router.isReady()
  const wrapper = mount(App, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await flushPromises()
  await flushPromises()
  current = wrapper
  return { wrapper, router }
}
export { flushPromises }

/** Simulate a build with the given switches set to `off` (every switch is ON by default). Pass no keys to turn ALL of them off. Callers unstub with vi.unstubAllEnvs(). */
export function stubSwitchesOff(keys?: string[]) {
  const names = keys ?? [...Object.values(FEATURE_ENV), 'VITE_SIGNUP_BACKEND']
  for (const n of names) vi.stubEnv(n, 'off')
}

/** Switch the signed-in test session to a person who may check payslips (afnan or ammar), keeping the owner role and the mounted app: the second check is by a named person, and the dev roles are not named. */
export function asChecker(username: 'afnan' | 'ammar' = 'ammar') {
  __setSessionForTest({ status: 'signedIn', uid: 'u-' + username, username, email: username + '@groovy.op', name: username === 'ammar' ? 'Ammar' : 'Afnan', title: '', role: 'owner', rawRole: 'owner', empId: null, source: 'dev', dev: true })
}
