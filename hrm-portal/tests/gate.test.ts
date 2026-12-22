import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import App from '@/App.vue'
import { makeRouter } from '@/router'
import { __setSessionForTest, devSimulationAllowed } from '@/auth/session'
import { runGate, useGate, __setGateForTest, STATUS_URL, SESSION_URL, type GateDeps } from '@/auth/gate'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const REAL = { hostname: 'groovyoperations.netlify.app' }

function deps(over: Partial<GateDeps> & { routes?: Record<string, () => Response> } = {}) {
  const calls: { url: string; method: string }[] = []
  const routes = over.routes || {}
  const fetchFn = (async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method || 'GET' })
    const r = routes[(init?.method || 'GET') + ' ' + url]
    if (!r) throw new Error('unrouted ' + url)
    return r()
  }) as unknown as typeof fetch
  const reload = vi.fn()
  const d: GateDeps = { fetch: fetchFn, getToken: async () => 'tok', reload, dev: false, location: REAL, now: () => 1_000_000, storage: { getItem: () => null, setItem: vi.fn() }, ...over }
  return { d, calls, reload }
}

describe('server gate, client half', () => {
  beforeEach(() => __setGateForTest('checking'))

  it('a valid cookie (the edge says ok) opens the portal with no token exchange', async () => {
    const { d, calls } = deps({ routes: { ['GET ' + STATUS_URL]: () => json(200, { ok: true, role: 'owner', exp: 9 }) } })
    expect(await runGate(d)).toBe('ok')
    expect(calls.map((c) => c.method + ' ' + c.url)).toEqual(['GET ' + STATUS_URL])
  })

  it('no cookie: trades the ID token, then reloads', async () => {
    const { d, calls, reload } = deps({ routes: { ['GET ' + STATUS_URL]: () => json(200, { ok: false }), ['POST ' + SESSION_URL]: () => json(200, { ok: true }) } })
    expect(await runGate(d)).toBe('checking')
    expect(reload).toHaveBeenCalledTimes(1)
    expect(calls[1]).toEqual({ url: SESSION_URL, method: 'POST' })
  })

  it('a refused role (403) shows Not available yet and does not reload', async () => {
    const { d, reload } = deps({ routes: { ['GET ' + STATUS_URL]: () => json(200, { ok: false }), ['POST ' + SESSION_URL]: () => json(403, { error: 'not_available' }) } })
    expect(await runGate(d)).toBe('denied')
    expect(useGate().state.status).toBe('denied')
    expect(reload).not.toHaveBeenCalled()
  })

  it('503 (switch or secret not set up) and network failure are errors, never access', async () => {
    const a = deps({ routes: { ['GET ' + STATUS_URL]: () => json(200, { ok: false }), ['POST ' + SESSION_URL]: () => json(503, {}) } })
    expect(await runGate(a.d)).toBe('error')
    const b = deps({ routes: {} })
    expect(await runGate(b.d)).toBe('error')
  })

  it('the status endpoint answering with the SPA page (no edge function) is not access', async () => {
    const html = () => new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } })
    const { d } = deps({ routes: { ['GET ' + STATUS_URL]: html, ['POST ' + SESSION_URL]: () => json(401, {}) } })
    expect(await runGate(d)).toBe('error')
  })

  it('a 401 retries once with a refreshed token', async () => {
    let n = 0
    const forced: boolean[] = []
    const { d } = deps({
      getToken: async (f) => { forced.push(!!f); return 't' },
      routes: { ['GET ' + STATUS_URL]: () => json(200, { ok: false }), ['POST ' + SESSION_URL]: () => (n++ ? json(200, {}) : json(401, {})) },
    })
    await runGate(d)
    expect(forced).toEqual([false, true])
  })

  it('does not reload in a loop when the cookie still does not stick', async () => {
    const { d, reload } = deps({
      storage: { getItem: () => String(1_000_000 - 5000), setItem: vi.fn() },
      routes: { ['GET ' + STATUS_URL]: () => json(200, { ok: false }), ['POST ' + SESSION_URL]: () => json(200, {}) },
    })
    expect(await runGate(d)).toBe('error')
    expect(reload).not.toHaveBeenCalled()
  })

  it('no ID token (not signed in) is an error', async () => {
    const { d } = deps({ getToken: async () => null, routes: { ['GET ' + STATUS_URL]: () => json(200, { ok: false }) } })
    expect(await runGate(d)).toBe('error')
  })
})

describe('?devrole never bypasses the gate on a real host', () => {
  beforeEach(() => __setGateForTest('checking'))
  it('the simulation itself is refused off localhost', () => {
    expect(devSimulationAllowed(REAL, false)).toBe(false)
    expect(devSimulationAllowed({ hostname: 'deploy-preview-118--groovyoperations.netlify.app' }, false)).toBe(false)
    expect(devSimulationAllowed({ hostname: 'localhost' }, false)).toBe(true)
  })
  it('a dev session flag on a real host still goes to the server', async () => {
    const { d, calls } = deps({ dev: true, devAllowed: false, routes: { ['GET ' + STATUS_URL]: () => json(200, { ok: false }), ['POST ' + SESSION_URL]: () => json(403, {}) } })
    expect(await runGate(d)).toBe('denied')
    expect(calls.length).toBe(2)
  })
  it('on localhost the simulated session skips the network entirely', async () => {
    const { d, calls } = deps({ dev: true, location: { hostname: 'localhost' }, devAllowed: undefined })
    expect(await runGate(d)).toBe('ok')
    expect(calls.length).toBe(0)
  })
  it('a real (non-dev) session on localhost is NOT bypassed', async () => {
    const { d, calls } = deps({ dev: false, location: { hostname: 'localhost' }, routes: { ['GET ' + STATUS_URL]: () => json(200, { ok: false }), ['POST ' + SESSION_URL]: () => json(403, {}) } })
    expect(await runGate(d)).toBe('denied')
    expect(calls.length).toBe(2)
  })
})

describe('App with the gate', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    __setGateForTest('checking')
  })
  async function mountApp() {
    const pinia = createPinia()
    setActivePinia(pinia)
    const router = makeRouter(createMemoryHistory('/hrm/'))
    router.push('/')
    await router.isReady()
    const w = mount(App, { global: { plugins: [pinia, router] }, attachTo: document.body })
    await flushPromises()
    return w
  }
  it('shows the shell only when the gate is ok', async () => {
    __setSessionForTest({ status: 'signedIn', uid: 'u', name: 'T', role: 'owner', rawRole: 'owner', dev: true })
    // dev session in jsdom (localhost): gate ok without network
    const w = await mountApp()
    expect(w.find('[data-testid=shell]').exists()).toBe(true)
  })
  it('shows "Not available yet" for a denied role, and no shell, no nav', async () => {
    __setSessionForTest({ status: 'signedIn', uid: 'u', name: 'T', role: 'worker', rawRole: 'worker' })
    __setGateForTest('denied')
    const w = await mountApp()
    expect(w.find('[data-testid=not-available]').text()).toContain('Not available yet')
    expect(w.find('[data-testid=shell]').exists()).toBe(false)
    expect(w.find('[data-nav]').exists()).toBe(false)
  })
  it('shows a checking screen, not the shell, while the gate is undecided', async () => {
    __setSessionForTest({ status: 'signedIn', uid: 'u', name: 'T', role: 'owner', rawRole: 'owner' })
    ;(globalThis as any).fetch = () => new Promise(() => {}) // never settles
    const w = await mountApp()
    expect(w.find('[data-testid=shell]').exists()).toBe(false)
    expect(w.find('[data-testid=gate]').exists()).toBe(true)
  })
})

describe('gate error screen', () => {
  it('offers Try again, which runs the gate again; a still-failing gate keeps the reload guard', async () => {
    const { boot } = await import('./helpers')
    await boot({ role: 'owner', path: '/home' })
    __setGateForTest('error')
    await flushPromises()
    const btn = document.querySelector<HTMLElement>('[data-testid="gate-retry"]')
    expect(btn?.textContent).toBe('Try again')
    expect(document.querySelector('[data-testid="back-to-ops"]')).not.toBeNull()
    btn!.click()
    for (let i = 0; i < 5; i++) await flushPromises()
    expect(useGate().state.status).toBe('ok') // the dev simulation passes the gate
    // the guard: a reload less than 20 s ago still ends in 'error' (no second reload)
    const { d, reload } = deps({ storage: { getItem: () => String(1_000_000 - 1000), setItem: vi.fn() }, routes: { ['GET ' + STATUS_URL]: () => json(200, { ok: false }) } })
    const { retryGate } = await import('@/auth/gate')
    expect(await retryGate(d)).toBe('error')
    expect(reload).not.toHaveBeenCalled()
  }, 30_000) // boots the whole app on a cold import; the 5 s default flaked on a loaded CI runner
})
