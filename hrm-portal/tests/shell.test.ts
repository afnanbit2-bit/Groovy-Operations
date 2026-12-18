import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import App from '@/App.vue'
import { makeRouter } from '@/router'
import { __setSessionForTest } from '@/auth/session'
import { nav } from '@/auth/leave'
import { __setGateForTest } from '@/auth/gate'
import { __setAdapterForTest } from '@/data/provider'
import { FakeAdapter } from '@/data/fakeAdapter'

async function boot(role: 'owner' | 'manager' | 'worker', path = '/') {
  document.documentElement.setAttribute('data-theme', 'light')
  localStorage.clear()
  const pinia = createPinia()
  setActivePinia(pinia)
  __setAdapterForTest(new FakeAdapter()) // no Firestore in the shell tests
  __setGateForTest('ok') // the server gate is covered in gate.test.ts; here the shell is under test
  __setSessionForTest({ status: 'signedIn', uid: 'u', name: 'Test Person', title: 'Tester', role, rawRole: role, source: 'userdefs' })
  const router = makeRouter(createMemoryHistory('/hrm/'))
  router.push(path)
  await router.isReady()
  const wrapper = mount(App, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await flushPromises()
  return { wrapper, router }
}
const navIds = (w: ReturnType<typeof mount>) => w.findAll('[data-nav]').map((n) => n.attributes('data-nav'))

describe('portal shell', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('renders the shell with the Home placeholder and the signed-in name', async () => {
    const { wrapper } = await boot('owner')
    expect(wrapper.find('[data-testid=shell]').exists()).toBe(true)
    expect(wrapper.find('[data-testid=rail]').exists()).toBe(true)
    expect(wrapper.find('[data-testid=sidebar]').exists()).toBe(true)
    expect(wrapper.find('[data-testid=bell]').exists()).toBe(true)
    expect(wrapper.find('[data-testid=page-title]').text()).toBe('Home')
    expect(wrapper.find('[data-testid=home-greeting]').text()).toContain('Test')
    expect(wrapper.find('[data-testid=chip]').exists()).toBe(true)
  })

  it('filters the nav by role: worker sees the whitelist, owner sees all', async () => {
    const owner = await boot('owner')
    expect(navIds(owner.wrapper)).toContain('employees')
    expect(navIds(owner.wrapper)).toContain('kiosk-requests')
    owner.wrapper.unmount()

    const manager = await boot('manager')
    expect(navIds(manager.wrapper)).toContain('employees')
    // Kiosk Requests needs grade P4+ for managers; the Phase 0 session has no grade, so it stays hidden.
    expect(navIds(manager.wrapper)).not.toContain('kiosk-requests')
    manager.wrapper.unmount()

    const worker = await boot('worker')
    expect(navIds(worker.wrapper)).toEqual(['home', 'my-team', 'my-profile', 'announcements'])
    expect(worker.wrapper.find('[data-testid=rail-policy]').exists()).toBe(false)
    expect(worker.wrapper.find('[data-testid=rail-money]').exists()).toBe(true)
  })

  it('a worker typing a manager-only URL lands on Home', async () => {
    const { wrapper, router } = await boot('worker', '/payroll')
    expect(router.currentRoute.value.path).toBe('/home')
    expect(wrapper.find('[data-testid=page-title]').text()).toBe('Home')
  })

  it('shows "Page not found" for an address with no screen (Roster was cancelled)', async () => {
    const { wrapper } = await boot('owner', '/roster')
    expect(wrapper.find('[data-testid=stub]').text()).toContain('Page not found')
  })

  it('toggles the theme, stamps data-theme and stores it under the main app key', async () => {
    const { wrapper } = await boot('owner')
    await wrapper.find('[data-testid=chip]').trigger('click')
    expect(wrapper.find('[data-testid=chip-menu]').exists()).toBe(true)
    await wrapper.find('[data-testid=theme-toggle]').trigger('click')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem('groovy-theme')).toBe('dark')
    await wrapper.find('[data-testid=theme-toggle]').trigger('click')
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(localStorage.getItem('groovy-theme')).toBe('light')
  })

  it('Back to GRVY Ops fades and then navigates to "/"', async () => {
    vi.useFakeTimers()
    const assign = vi.spyOn(nav, 'assign').mockImplementation(() => {})
    const { wrapper } = await boot('owner')
    await wrapper.find('[data-testid=chip]').trigger('click')
    await wrapper.find('[data-testid=back-to-ops]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid=exitfade]').classes()).toContain('on')
    expect(assign).not.toHaveBeenCalled()
    vi.advanceTimersByTime(700)
    expect(assign).toHaveBeenCalledWith('/')
    vi.useRealTimers()
  })

  it('shows no shell and redirects to sign-in when there is no session', async () => {
    const replace = vi.spyOn(nav, 'replace').mockImplementation(() => {})
    const pinia = createPinia()
    setActivePinia(pinia)
    __setSessionForTest({ status: 'signedOut' })
    const router = makeRouter(createMemoryHistory('/hrm/'))
    router.push('/')
    await router.isReady()
    const wrapper = mount(App, { global: { plugins: [pinia, router] } })
    await flushPromises()
    expect(wrapper.find('[data-testid=shell]').exists()).toBe(false)
    expect(replace).toHaveBeenCalledWith('/')
  })
})
