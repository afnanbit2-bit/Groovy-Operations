// me.load() / directory.load(): one shared load in flight, and a failed load is retried by the next call.
import { describe, it, expect, afterEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { __setSessionForTest } from '@/auth/session'
import { __setAdapterForTest } from '@/data/provider'
import { devFixtureAdapter } from '@/data/devFixtures'
import { FakeAdapter } from '@/data/fakeAdapter'
import { useMeStore } from '@/stores/me'
import { useDirectoryStore } from '@/stores/directory'
import { boot, flushPromises } from './helpers'

function sign(role: 'owner' | 'manager' | 'worker') {
  setActivePinia(createPinia())
  __setSessionForTest({ status: 'signedIn', uid: 'dev-' + role, username: 'dev-' + role, email: 'x@localhost', name: 'Dev', title: '', role, rawRole: role, source: 'dev', dev: true })
}
afterEach(() => __setAdapterForTest(null))

describe('me.load', () => {
  it('a second call while the first is in flight waits for it (the grade is known after it)', async () => {
    __setAdapterForTest(devFixtureAdapter({ hierarchy: true }))
    sign('manager')
    const me = useMeStore()
    const first = me.load()
    await me.load()
    expect(me.status).toBe('ready')
    await first
    expect(me.status).toBe('ready')
  })
  it('retries after an error without force', async () => {
    const f: FakeAdapter = devFixtureAdapter({ hierarchy: true })
    __setAdapterForTest(f)
    sign('manager')
    f.denyRead.add('employees')
    f.denyRead.add('user_profiles')
    const me = useMeStore()
    await me.load()
    expect(me.status).toBe('error')
    f.denyRead.clear()
    await me.load()
    expect(me.status).toBe('ready')
  })
})

describe('directory.load', () => {
  it('retries after an error without force', async () => {
    const f: FakeAdapter = devFixtureAdapter({ hierarchy: true })
    __setAdapterForTest(f)
    sign('manager')
    f.denyRead.add('user_profiles')
    const dir = useDirectoryStore()
    await dir.load()
    expect(dir.status).toBe('error')
    f.denyRead.clear()
    await dir.load()
    expect(dir.status).toBe('ready')
  })
})

describe('profile screens', () => {
  it('a failed directory read shows an error with Try again, not Profile not found', async () => {
    const f: FakeAdapter = devFixtureAdapter({ hierarchy: true })
    f.denyRead.add('user_profiles')
    await boot({ role: 'manager', path: '/public-profile/someone', adapter: f })
    await flushPromises()
    expect(document.querySelector('[data-testid="profile-missing"]')).toBeNull()
    expect(document.querySelector('[data-testid="profile-error"]')).not.toBeNull()
    f.denyRead.clear()
    ;(document.querySelector('[data-testid="profile-retry"]') as HTMLElement).click()
    for (let i = 0; i < 5; i++) await flushPromises()
    expect(document.querySelector('[data-testid="profile-error"]')).toBeNull()
    expect(document.querySelector('[data-testid="profile-missing"]')).not.toBeNull()
  })
})
