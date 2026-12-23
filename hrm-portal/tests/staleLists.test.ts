// Lists that used to go stale until a full reload: Reports (module cache), Sign-up Requests (list), and the Kiosk slip months.
import { afterEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { __setSessionForTest } from '@/auth/session'
import { __setAdapterForTest } from '@/data/provider'
import { devFixtureAdapter } from '@/data/devFixtures'
import { __setSignupForTest } from '@/api/useSignupApi'
import { FakeSignupApi } from '@/api/fakeSignup'
import { kioskSlipMonths } from '@/logic/kiosk'
import { useReportsStore } from '@/stores/reports'
import { useSignupStore } from '@/stores/signup'
import { boot, flushPromises } from './helpers'

afterEach(() => {
  __setAdapterForTest(null)
  __setSignupForTest(null)
})

describe('kiosk slip months', () => {
  it('on 23 Dec 2026 it is Nov, Oct, Sep 2026 (what the screen always offered)', () => {
    expect(kioskSlipMonths('2026-12-23')).toEqual(['Nov 2026', 'Oct 2026', 'Sep 2026'])
  })
  it('moves on with the date and wraps the year', () => {
    expect(kioskSlipMonths('2027-01-01')).toEqual(['Dec 2026', 'Nov 2026', 'Oct 2026'])
    expect(kioskSlipMonths('2027-03-15')).toEqual(['Feb 2027', 'Jan 2027', 'Dec 2026'])
    expect(kioskSlipMonths('2026-01-31')).toEqual(['Dec 2025', 'Nov 2025', 'Oct 2025'])
  })
})

describe('Reports store refresh', () => {
  it('drops the cached span and reads the base again; the next run sees the new data', async () => {
    __setAdapterForTest(devFixtureAdapter({ hierarchy: true }))
    setActivePinia(createPinia())
    __setSessionForTest({ status: 'signedIn', uid: 'dev-owner', username: 'dev-owner', email: 'x@localhost', name: 'Dev', title: '', role: 'owner', rawRole: 'owner', source: 'dev', dev: true })
    const rs = useReportsStore()
    await rs.init()
    expect(rs.status).toBe('ready')
    let loads = 0
    const orig = rs.att.loadBase
    rs.att.loadBase = (async (force?: boolean) => {
      if (force) loads++
      return orig(force)
    }) as typeof orig
    await rs.refresh()
    expect(loads).toBe(1)
    expect(rs.status).toBe('ready')
  })
})

describe('Reports screen refresh', () => {
  it('the hub and an open report both have a Refresh button that reads the data again and redraws', async () => {
    const { wrapper, router } = await boot({ role: 'owner', path: '/reports' })
    const btn = () => wrapper.get('[data-testid=reports-refresh]')
    expect(btn().text()).toBe('Refresh')
    await btn().trigger('click')
    await flushPromises()
    await flushPromises()
    expect(wrapper.find('[data-testid=reports-hub]').exists()).toBe(true)
    expect(btn().attributes('disabled')).toBeUndefined()
    const first = wrapper.get('[data-open]').attributes('data-open')!
    await router.push({ path: '/reports', query: { r: first } })
    await flushPromises()
    await flushPromises()
    await btn().trigger('click')
    await flushPromises()
    await flushPromises()
    expect(wrapper.find('[data-testid=reports-refresh]').exists()).toBe(true)
    expect(wrapper.find('[role=alert]').exists()).toBe(false)
  })
})

describe('Sign-up Requests refresh', () => {
  it('the store reloads a ready list in place (no loading flash) and keeps it if the reload fails', async () => {
    setActivePinia(createPinia())
    __setSessionForTest({ status: 'signedIn', uid: 'dev-owner', username: 'dev-owner', email: 'x@localhost', name: 'Dev', title: '', role: 'owner', rawRole: 'owner', source: 'dev', dev: true })
    const api = new FakeSignupApi('owner')
    __setSignupForTest({ mode: 'fake', api })
    const s = useSignupStore()
    await s.load()
    expect(s.status).toBe('ready')
    const n = s.requests.length
    let calls = 0
    const list = api.list.bind(api)
    api.list = async () => (++calls, list())
    const p = s.load(true)
    expect(s.status).toBe('ready') // still showing the list
    await p
    expect(calls).toBe(1)
    api.list = async () => { throw new Error('offline') }
    await s.load(true)
    expect(s.status).toBe('ready')
    expect(s.requests.length).toBe(n)
    expect(s.refreshError).toContain('Could not refresh')
  })
  it('the screen reads the list again on every visit and has a Refresh button that picks up a new request', async () => {
    const api = new FakeSignupApi('owner')
    const { wrapper } = await boot({ role: 'owner', path: '/signup-requests', signup: { mode: 'fake', api } })
    const before = wrapper.findAll('tr[data-row]').length
    await api.add({ name: 'Worker Z', machineId: '0999', cnicLast6: '111111', mobile: '0300 1112223' } as never)
    expect(wrapper.findAll('tr[data-row]').length).toBe(before)
    await wrapper.get('[data-testid=signup-refresh]').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('tr[data-row]').length).toBe(before + 1)
  })
  it('approving or rejecting reloads the list from the server', async () => {
    const api = new FakeSignupApi('owner')
    __setSignupForTest({ mode: 'fake', api })
    setActivePinia(createPinia())
    __setSessionForTest({ status: 'signedIn', uid: 'dev-owner', username: 'dev-owner', email: 'x@localhost', name: 'Dev', title: '', role: 'owner', rawRole: 'owner', source: 'dev', dev: true })
    const s = useSignupStore()
    await s.load()
    let calls = 0
    const list = api.list.bind(api)
    api.list = async () => (++calls, list())
    const pending = s.requests.find((r) => r.status === 'Pending' && !r.flags.length)!
    await s.reject({ id: pending.id, reason: 'Not a worker here' })
    await flushPromises()
    expect(calls).toBe(1)
  })
})
