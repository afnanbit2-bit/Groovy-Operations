// Client half of the server-side gate (README, "Server-side gate"). The fence itself is the Netlify Edge Function in
// front of /hrm/*: it serves the bundle only with a valid signed `hrm_gate` cookie whose role the HRM_ACCESS switch
// allows. This module only (1) asks the edge whether the cookie is good (GET /hrm/_session, answered at the edge),
// (2) when it is not, trades the current Firebase ID token for a cookie (POST hrm-session) and reloads, and (3) says
// "Not available yet" when the server refuses. Nothing here grants anything: hiding or showing a page is cosmetic.
import { reactive, readonly } from 'vue'
import { devSimulationAllowed } from './session'

export type GateStatus = 'checking' | 'ok' | 'denied' | 'error'

export const STATUS_URL = '/hrm/_session'
export const SESSION_URL = '/.netlify/functions/hrm-session'
const RELOAD_KEY = 'hrm-gate-reload-at'
const RELOAD_WINDOW_MS = 20000

const state = reactive<{ status: GateStatus; role: string | null }>({ status: 'checking', role: null })

export interface GateDeps {
  fetch: typeof fetch
  /** A Firebase ID token for the signed-in person (force = refresh it first). */
  getToken: (force?: boolean) => Promise<string | null>
  reload: () => void
  /** The session is the localhost-only simulation. Honoured ONLY where devSimulationAllowed(location) is true. */
  dev: boolean
  location?: Pick<Location, 'hostname'>
  now?: () => number
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
  devAllowed?: boolean
}

async function readJson(res: Response): Promise<any> {
  try {
    const ct = res.headers.get('content-type') || ''
    if (!ct.includes('json')) return null
    return await res.json()
  } catch {
    return null
  }
}

async function postToken(deps: GateDeps, force: boolean): Promise<Response | null> {
  const token = await deps.getToken(force).catch(() => null)
  if (!token) return null
  try {
    return await deps.fetch(SESSION_URL, { method: 'POST', headers: { Authorization: 'Bearer ' + token }, credentials: 'same-origin', cache: 'no-store' })
  } catch {
    return null
  }
}

/** The whole client decision. Returns the status it set. 'checking' is returned only while a reload is pending. */
export async function runGate(deps: GateDeps): Promise<GateStatus> {
  const loc = deps.location ?? location
  // Local development only: a simulated session has no Firebase token to trade. The same host check that starts the
  // simulation is re-applied here, so a stray dev flag on a real host still goes through the server.
  const devOk = deps.devAllowed ?? devSimulationAllowed(loc)
  if (deps.dev && devOk) return set('ok', 'dev')

  const now = deps.now ?? (() => Date.now())
  try {
    const res = await deps.fetch(STATUS_URL, { credentials: 'same-origin', cache: 'no-store' })
    const body = res.ok ? await readJson(res) : null
    if (body && body.ok === true) return set('ok', String(body.role || ''))
  } catch {
    /* fall through: try to get a cookie */
  }

  const store = deps.storage === undefined ? safeStorage() : deps.storage
  const last = Number(store?.getItem(RELOAD_KEY) || 0)
  if (last && now() - last < RELOAD_WINDOW_MS) return set('error') // we just reloaded and the cookie still did not stick

  let res = await postToken(deps, false)
  if (res && res.status === 401) res = await postToken(deps, true)
  if (!res) return set('error')
  if (res.status === 200) {
    try { store?.setItem(RELOAD_KEY, String(now())) } catch { /* ignore */ }
    deps.reload()
    return state.status === 'ok' ? 'ok' : 'checking'
  }
  if (res.status === 403) return set('denied')
  return set('error')
}

/** The "Try again" button on the error screen: show the checking screen, then run the same decision again. It is runGate itself, so the reload guard (no second reload within the window) still stops a loop. */
export async function retryGate(deps: GateDeps): Promise<GateStatus> {
  set('checking')
  return runGate(deps)
}

/** Keep the cookie alive while the portal stays open (it lasts 1 hour). Silent: no reload. */
export async function refreshGate(deps: GateDeps): Promise<void> {
  if (deps.dev && (deps.devAllowed ?? devSimulationAllowed(deps.location ?? location))) return
  const res = await postToken(deps, false)
  if (res && res.status === 403) set('denied')
}

function set(status: GateStatus, role: string | null = null): GateStatus {
  state.status = status
  state.role = role
  return status
}
function safeStorage() {
  try { return sessionStorage } catch { return null }
}

export function useGate() {
  return { state: readonly(state) }
}
export function __setGateForTest(status: GateStatus) {
  set(status)
}
