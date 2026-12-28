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
    for (const f of files) {
      const t = readFileSync(f, 'utf8')
      expect(/from ['"]firebase/.test(t), f).toBe(false)
      expect(/getPortalAuth|onAuthStateChanged|signInWith/.test(t), f).toBe(false)
    }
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
