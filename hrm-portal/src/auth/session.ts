import { computed, reactive, readonly } from 'vue'
import { onAuthStateChanged, signOut as fbSignOut, type User } from 'firebase/auth'
import { getPortalAuth } from './firebase'
import { USER_DEFS } from './userDefs'
import { rolCodes, rolHas } from './rolesTable'
import { portalRoleFor, PORTAL_ROLES, type PortalRole } from './roles'
import { goToMainApp } from './leave'

export type SessionStatus = 'loading' | 'signedIn' | 'signedOut'
export type RoleSource = 'claims' | 'userdefs' | 'dev' | 'none'

interface SessionState {
  status: SessionStatus
  uid: string | null
  email: string | null
  username: string | null
  name: string
  title: string
  rawRole: string | null
  role: PortalRole
  empId: string | null
  isQa: boolean
  /** The role codes in the token (claims.r, js/roles-core.js), unknown codes and labels dropped. [] for the test login, a simulated session and claims that could not be read. */
  r: string[]
  source: RoleSource
  /** true when the session is the localhost-only simulated one (see README, "Role simulation"). */
  dev: boolean
}

const state = reactive<SessionState>(blank())

function blank(): SessionState {
  return { status: 'loading', uid: null, email: null, username: null, name: '', title: '', rawRole: null, role: 'worker', empId: null, isQa: false, r: [], source: 'none', dev: false }
}

/** Pure: pick role, empId and display fields from token claims, falling back to the USER_DEFS lookup by email. */
export function resolveIdentity(email: string | null, claims: Record<string, unknown> | null | undefined) {
  const e = String(email || '').toLowerCase()
  const def = USER_DEFS.find((d) => d.email === e) || null
  const claimRole = claims && typeof claims.role === 'string' && claims.role ? (claims.role as string) : null
  const claimEmp = claims && typeof claims.empId === 'string' && claims.empId ? (claims.empId as string) : null
  const rawRole = claimRole || def?.role || null
  return {
    rawRole,
    role: portalRoleFor(rawRole),
    empId: claimEmp,
    // The rules link a worker to their records by the email local part (employees.username, leave_requests.employeeUsername).
    username: def?.u ?? (e.includes('@') ? e.split('@')[0] : null),
    name: def?.name ?? (e ? e.split('@')[0] : ''),
    title: def?.title ?? '',
    isQa: rawRole === 'qa',
    r: rawRole === 'qa' ? [] : rolCodes(claims),
    source: (claimRole ? 'claims' : def ? 'userdefs' : 'none') as RoleSource,
  }
}

async function applyUser(user: User) {
  let claims: Record<string, unknown> | null = null
  try {
    claims = (await user.getIdTokenResult()).claims
  } catch {
    // Offline or a token refresh problem: the USER_DEFS lookup below still gives a role to show navigation with.
  }
  Object.assign(state, resolveIdentity(user.email, claims), { status: 'signedIn', uid: user.uid, email: user.email, dev: false })
}

// ---- localhost-only simulation ------------------------------------------------------------------------------
// ?devrole=owner|manager|worker|qa on localhost / 127.0.0.1 / [::1] (or a Vite dev server) starts a SIMULATED
// session so the shell can be developed and tested without a Firebase account. It never activates on a real
// host, reads no data, and the main app's rules still decide what any real session can read.
const DEV_KEY = 'hrm-portal-devrole'
export function devSimulationAllowed(loc: Pick<Location, 'hostname'> = location, dev = import.meta.env.DEV): boolean {
  return !!dev || ['localhost', '127.0.0.1', '[::1]', '::1'].includes(loc.hostname)
}
/** The simulated roles: the three portal roles plus the read-only QA test account (shows as an owner, writes nothing). */
export type DevRole = PortalRole | 'qa'
const DEV_ROLES: string[] = [...PORTAL_ROLES, 'qa']
function readDevRole(): DevRole | null {
  if (!devSimulationAllowed()) return null
  try {
    const q = new URLSearchParams(location.search).get('devrole')
    if (q && DEV_ROLES.includes(q)) {
      sessionStorage.setItem(DEV_KEY, q)
      return q as DevRole
    }
    const s = sessionStorage.getItem(DEV_KEY)
    if (s && DEV_ROLES.includes(s)) return s as DevRole
  } catch {
    /* storage blocked: no simulation */
  }
  return null
}
function applyDev(role: DevRole) {
  const names: Record<DevRole, string> = { owner: 'Dev Owner', manager: 'Dev Manager', worker: 'Dev Worker', qa: 'Dev QA (read only)' }
  Object.assign(state, blank(), {
    status: 'signedIn', uid: `dev-${role}`, email: `dev-${role}@localhost`, username: `dev-${role}`, name: names[role], title: 'Simulated session',
    rawRole: role, role: portalRoleFor(role), isQa: role === 'qa', source: 'dev' as RoleSource, dev: true,
  })
}

let started = false
let unsub: (() => void) | null = null

/** Start listening. Safe to call once at boot (main.ts). Tests may call it with `redirect` replaced. */
export function initSession() {
  if (started) return
  started = true
  const dev = readDevRole()
  if (dev) {
    applyDev(dev)
    return
  }
  const auth = getPortalAuth()
  unsub = onAuthStateChanged(
    auth,
    (user) => {
      if (user) void applyUser(user)
      else Object.assign(state, blank(), { status: 'signedOut' })
    },
    () => Object.assign(state, blank(), { status: 'signedOut' }),
  )
}

/** The current person's Firebase ID token (the gate trades it for a cookie). Null with no real session. */
export async function getIdToken(force = false): Promise<string | null> {
  if (state.dev) return null
  const u = getPortalAuth().currentUser
  return u ? u.getIdToken(force) : null
}

export function stopSession() {
  unsub?.()
  unsub = null
  started = false
}

/** Test seam: put the singleton into a known state without Firebase. */
export function __setSessionForTest(patch: Partial<SessionState>) {
  started = true
  Object.assign(state, blank(), patch)
}

export function useSession() {
  return {
    state: readonly(state),
    status: computed(() => state.status),
    role: computed(() => state.role),
    rawRole: computed(() => state.rawRole),
    empId: computed(() => state.empId),
    uid: computed(() => state.uid),
    username: computed(() => state.username),
    email: computed(() => state.email),
    name: computed(() => state.name),
    title: computed(() => state.title),
    isQa: computed(() => state.isQa),
    isDev: computed(() => state.dev),
    /** The person's role codes: a check in stores/ is "the old list OR one of these"; pure logic gets them passed in. */
    codes: computed<readonly string[]>(() => state.r),
    has: (...codes: string[]) => rolHas(state.r, ...codes),
    source: computed(() => state.source),
    signedIn: computed(() => state.status === 'signedIn'),
    /** Simulated sessions only: switch the role the nav is filtered for. No effect on a real session. */
    setDevRole(role: DevRole) {
      if (!state.dev) return
      try { sessionStorage.setItem(DEV_KEY, role) } catch { /* ignore */ }
      applyDev(role)
    },
    async signOut() {
      if (!state.dev) {
        // Drop the gate cookie too (best effort; it expires in an hour anyway), then the Firebase session.
        try { await fetch('/.netlify/functions/hrm-session', { method: 'DELETE', credentials: 'same-origin' }) } catch { /* ignore */ }
        try { await fbSignOut(getPortalAuth()) } catch { /* going to the main app either way */ }
      }
      goToMainApp({ fade: false })
    },
  }
}
