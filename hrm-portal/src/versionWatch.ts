// Silent version swap for the portal: no bar, no banner, no button. Polls /version.json (outside /hrm/, so the edge gate
// does not see it) every 30 s while visible, on visible, on focus and on navigation; a build different from the one
// embedded at build time (vite define __APP_BUILD__) is warmed (index.html prefetched) and the page is reloaded at the
// first safe moment: the next route change (router.beforeEach), or at once when idle (no edited field, no dialog).
// Running build below `min`: same rules, retried every 5 s. Offline / non-ok / non-JSON = no information.
import { decideSwap, parseVersion, type ServedVersion } from './logic/versionCheck'

export const VERSION_URL = '/version.json'
const POLL_MS = 30_000
const FORCE_MS = 5_000
const FIELD = 'input,textarea,select,[contenteditable=""],[contenteditable="true"]'

let served: ServedVersion | null = null
let dirty = false
let warmed = false
let started = false
let forceTimer: ReturnType<typeof setInterval> | null = null
let flight = false

function running(): string | null {
  return typeof __APP_BUILD__ === 'string' && __APP_BUILD__ && __APP_BUILD__ !== 'dev' ? __APP_BUILD__ : null
}

function dialogOpen(): boolean {
  return Array.from(document.querySelectorAll('[role="dialog"]')).some((el) => el.getClientRects().length > 0)
}

function decide(navigating: boolean) {
  return decideSwap({ running: running(), served, dirty, dialog: dialogOpen(), navigating })
}

/** Reload now if a swap is due. Returns true when a reload was started. */
export function trySwap(navigating = false, to?: string): boolean {
  const d = decide(navigating)
  if (d.forced && !forceTimer) forceTimer = setInterval(() => trySwap(false), FORCE_MS)
  if (d.swap && navigator.onLine !== false) {
    if (to) window.location.assign(to)
    else window.location.reload()
    return true
  }
  return false
}

/** Called by the router for every navigation after the first: the new route starts clean. */
export function onRouted() {
  dirty = false
  void poll()
}

async function warm() {
  try {
    await fetch('/hrm/index.html', { cache: 'reload', credentials: 'same-origin', redirect: 'manual' })
  } catch {
    /* best effort: the swap goes ahead either way */
  }
}

async function poll() {
  if (flight || navigator.onLine === false || !running()) return
  flight = true
  try {
    const res = await fetch(VERSION_URL, { cache: 'no-store', credentials: 'same-origin' })
    const v = res.ok ? parseVersion(await res.text()) : null
    if (!v) return
    served = v
    if (v.build !== running()) {
      if (!warmed) {
        warmed = true
        void warm() // best effort: pulls the new index.html into the HTTP cache ahead of the swap
      }
      trySwap(false)
    } else {
      warmed = false
    }
  } catch {
    /* offline or a network error: no information */
  } finally {
    flight = false
  }
}

export function startVersionWatch() {
  if (started || typeof document === 'undefined' || !running()) return
  started = true
  const mark = (e: Event) => {
    const t = e.target as Element | null
    if (t && typeof t.matches === 'function' && t.matches(FIELD)) dirty = true
  }
  document.addEventListener('input', mark, true)
  document.addEventListener('change', mark, true)
  setInterval(() => {
    if (document.visibilityState === 'visible') void poll()
  }, POLL_MS)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void poll()
      trySwap(false)
    }
  })
  window.addEventListener('focus', () => {
    void poll()
    trySwap(false)
  })
  void poll()
}
