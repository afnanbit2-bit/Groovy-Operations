import { describe, it, expect } from 'vitest'
import { createMemoryHistory } from 'vue-router'
import { makeRouter } from '@/router'
import { __setSessionForTest } from '@/auth/session'

// A reload or typed URL runs the first navigation while the session is still 'loading' (role defaults to worker).
// The guard must wait for the session to resolve before applying the role filter.
async function reload(path: string, role: 'owner' | 'manager' | 'worker') {
  __setSessionForTest({ status: 'loading' })
  const router = makeRouter(createMemoryHistory('/hrm/'))
  const nav = router.push(path)
  await new Promise((r) => setTimeout(r, 10))
  __setSessionForTest({ status: 'signedIn', uid: 'u', role, rawRole: role, source: 'userdefs' })
  await nav
  await router.isReady()
  return router.currentRoute.value.path
}

describe('deep link survives reload', () => {
  it.each(['/departments', '/shift-requests', '/reports', '/employees'])('owner keeps %s', async (p) => {
    expect(await reload(p, 'owner')).toBe(p)
  })
  it('manager keeps an allowed non-worker page', async () => {
    expect(await reload('/departments', 'manager')).toBe('/departments')
  })
  it('worker is still sent home from a non-worker page', async () => {
    expect(await reload('/departments', 'worker')).toBe('/home')
    expect(await reload('/payroll', 'worker')).toBe('/home')
  })
  it('worker keeps a worker page', async () => {
    expect(await reload('/leave-self', 'worker')).toBe('/leave-self')
  })
  it('signed out does not redirect (the sign-in gate handles it)', async () => {
    __setSessionForTest({ status: 'signedOut' })
    const router = makeRouter(createMemoryHistory('/hrm/'))
    await router.push('/departments')
    expect(router.currentRoute.value.path).toBe('/departments')
  })
})
