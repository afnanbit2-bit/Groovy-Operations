// Chooses the adapter and builds the ScopedStore for the current session. A real (non-dev) session ALWAYS gets Firestore; the fake
// adapter is only ever reachable through a dev simulation session, which devSimulationAllowed() restricts to localhost.
import { computed } from 'vue'
import { useSession } from '@/auth/session'
import { FirestoreAdapter } from './firestoreAdapter'
import { gateAdapter } from './gate'
import { devFixtureAdapter } from './devFixtures'
import { ScopedStore } from './scope'
import type { Actor, DataAdapter } from './types'

let override: DataAdapter | null = null
/** Test seam: make every store use this adapter (Vitest injects a FakeAdapter). Pass null to restore. */
export function __setAdapterForTest(a: DataAdapter | null) {
  override = a
  cache = null
}

let devAdapter: DataAdapter | null = null
let realAdapter: DataAdapter | null = null
let cache: { key: string; store: ScopedStore } | null = null

function devHierarchy(): boolean {
  try {
    return new URLSearchParams(location.search).get('devhier') !== 'none' && sessionStorage.getItem('hrm-portal-devhier') !== 'none'
  } catch {
    return true
  }
}
export function rememberDevHier() {
  try {
    const q = new URLSearchParams(location.search).get('devhier')
    if (q) sessionStorage.setItem('hrm-portal-devhier', q)
  } catch {
    /* ignore */
  }
}

export function useStore() {
  const s = useSession()
  const actor = computed<Actor>(() => ({ role: s.role.value, uid: s.uid.value, username: s.username.value, empId: s.empId.value, email: s.email.value }))
  return computed(() => {
    const a = actor.value
    const dev = s.isDev.value
    const key = `${dev ? 'dev' : 'real'}|${a.uid}|${a.role}|${a.username}|${a.empId}|${override ? 'o' : ''}`
    if (cache && cache.key === key) return cache.store
    let adapter: DataAdapter
    if (override) adapter = override
    else if (dev) {
      rememberDevHier()
      adapter = devAdapter ||= devFixtureAdapter({ hierarchy: devHierarchy() })
    } else adapter = gateAdapter((realAdapter ||= new FirestoreAdapter()), () => a.role)
    const store = new ScopedStore(adapter, a)
    cache = { key, store }
    return store
  })
}
