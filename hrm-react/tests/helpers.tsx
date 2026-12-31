// Test harness for the screens: a fresh Pinia, a fresh in-memory dev adapter and a simulated session of the given role per render.
// Nothing here can reach Firebase: __setAdapterForTest forces the fake adapter and __setSessionForTest never starts the auth listener.
import type { ReactElement } from 'react'
import { render } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { createPinia, setActivePinia } from 'pinia'
import { __setSessionForTest } from '@hrm/auth/session'
import { __setAdapterForTest, __setAttendanceSourceForTest } from '@hrm/data/provider'
import { devFixtureAdapter } from '@hrm/data/devFixtures'
import type { FakeAdapter } from '@hrm/data/fakeAdapter'
import type { AttendanceSource } from '@hrm/data/attendanceSource'
import { Toaster } from '~/ui/toast'

export type Role = 'owner' | 'manager' | 'worker' | 'qa'
const WHO: Record<Role, string> = { owner: 'dev-owner', manager: 'dev-manager', worker: 'dev-worker', qa: 'dev-qa' }
const ROLE: Record<Role, 'owner' | 'manager' | 'worker'> = { owner: 'owner', manager: 'manager', worker: 'worker', qa: 'owner' }

export function Where() {
  const l = useLocation()
  return <output data-testid="where">{l.pathname + l.search}</output>
}

export interface Boot { role: Role; path?: string; adapter?: FakeAdapter; att?: AttendanceSource | null; fixtures?: Parameters<typeof devFixtureAdapter>[0] }
export function mountScreen(ui: ReactElement, o: Boot) {
  document.body.innerHTML = ''
  localStorage.clear()
  const pinia = createPinia()
  setActivePinia(pinia)
  const adapter = o.adapter ?? devFixtureAdapter(o.fixtures ?? {})
  __setAdapterForTest(adapter)
  __setAttendanceSourceForTest(o.att ?? null)
  __setSessionForTest({ status: 'signedIn', uid: WHO[o.role], username: WHO[o.role], email: `${WHO[o.role]}@localhost`, name: 'Dev ' + o.role, title: 'Simulated session', role: ROLE[o.role], isQa: o.role === 'qa', rawRole: o.role, source: 'dev', dev: true })
  const view = render(
    <MemoryRouter initialEntries={[o.path ?? '/']}>
      <Where />
      <Toaster />
      <Routes><Route path="*" element={ui} /></Routes>
    </MemoryRouter>,
  )
  return { adapter, ...view }
}
/** Take seeded documents out of the simulation (the adapter itself has no delete: the portal never deletes). */
export const dropDocs = (a: FakeAdapter, collection: string, ids: string[]) => { const m = (a as unknown as { store: Map<string, Map<string, unknown>> }).store.get(collection); for (const id of ids) if (!m?.delete(id)) throw new Error(`no ${collection}/${id} in the fixtures`) }
export const settle = (ms = 30) => new Promise<void>((r) => setTimeout(r, ms))
