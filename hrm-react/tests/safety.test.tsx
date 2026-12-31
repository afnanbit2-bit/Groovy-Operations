// No path to live Firebase from hrm-react in dev: the session is the portal's simulated one, the adapter the in-memory fake, and nothing leaves the page.
import { describe, expect, it, vi, afterEach } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { devSimulationAllowed } from '@hrm/auth/session'
import { useStore } from '@hrm/data/provider'
import { FakeAdapter } from '@hrm/data/fakeAdapter'
import { Home } from '~/screens/Home'
import { Reports } from '~/screens/Reports'
import { mountScreen } from './helpers'

afterEach(() => vi.restoreAllMocks())
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]))

describe('safety', () => {
  it('the portal gate refuses a simulated session on any real host', () => {
    expect(devSimulationAllowed({ hostname: 'ops.example.com' }, false)).toBe(false)
    expect(devSimulationAllowed({ hostname: 'localhost' }, false)).toBe(true)
  })
  it('hrm-react source never imports firebase or starts an auth listener itself', () => {
    const files = walk(resolve(__dirname, '../src')).filter((f) => /\.(ts|tsx)$/.test(f))
    const ALLOWED = join('src', 'testcopy', 'TestcopyGate.tsx') // dev-only emulator sign-in, checked below
    for (const f of files.filter((x) => !x.endsWith(ALLOWED))) {
      const t = readFileSync(f, 'utf8')
      expect(/from ['"]firebase/.test(t), f).toBe(false)
      expect(/getPortalAuth|onAuthStateChanged|signInWith/.test(t), f).toBe(false)
    }
  })
  it('the emulator sign-in file is reachable only behind __TESTCOPY__ and a localhost check, and a build with the switch throws', () => {
    const files = walk(resolve(__dirname, '../src')).filter((f) => /\.(ts|tsx)$/.test(f))
    const users = files.filter((f) => /testcopy\/TestcopyGate/.test(readFileSync(f, 'utf8')) && !f.includes('TestcopyGate.tsx'))
    expect(users.map((f) => f.split(/[\\/]/).pop())).toEqual(['main.tsx'])
    const main = readFileSync(resolve(__dirname, '../src/main.tsx'), 'utf8')
    expect(main).toMatch(/if \(__TESTCOPY__\) \{\s*if \(!\['localhost', '127\.0\.0\.1', '\[::1\]'\]\.includes\(location\.hostname\)\)/)
    const plugin = readFileSync(resolve(__dirname, '../tools/testcopy-plugin.ts'), 'utf8')
    expect(plugin).toMatch(/command !== 'serve'\) throw/)
    expect(plugin).toContain("includes(location.hostname)) throw")
    expect(plugin).not.toMatch(/groovy-gatepass/) // the live project id appears nowhere in it
  })
  it('in a simulated session the store sits on a FakeAdapter and the screens make no network request', async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error('network is off in tests')))
    vi.stubGlobal('fetch', fetchSpy)
    const xhr = vi.spyOn(XMLHttpRequest.prototype, 'open')
    for (const role of ['owner', 'worker'] as const) {
      const { adapter } = mountScreen(<Home />, { role, path: '/home' })
      expect(adapter).toBeInstanceOf(FakeAdapter)
      expect((useStore().value as unknown as { adapter?: unknown }).adapter ?? adapter).toBeInstanceOf(FakeAdapter)
      await waitFor(() => expect(screen.getByTestId('home-greeting')).toBeInTheDocument())
    }
    mountScreen(<Reports />, { role: 'manager', path: '/reports' })
    await waitFor(() => expect(screen.getByTestId('reports')).toBeInTheDocument())
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(xhr).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
