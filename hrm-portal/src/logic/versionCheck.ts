// Pure decision logic of the silent version swap (the runtime part is src/versionWatch.ts). Same rules as
// js/shared.js `_gvUpdDecide` in the main app. /version.json = {"build","min"}, written by scripts/write-version.mjs.
export interface ServedVersion {
  build: string
  min: string
}

/** Parse a /version.json body. Anything that is not the expected JSON is "no information" (null). */
export function parseVersion(text: string): ServedVersion | null {
  let j: unknown
  try {
    j = JSON.parse(text)
  } catch {
    return null
  }
  if (!j || typeof j !== 'object') return null
  const o = j as { build?: unknown; min?: unknown }
  if (typeof o.build !== 'string' || !/^[\w.-]{1,64}$/.test(o.build)) return null
  const m = typeof o.min === 'string' || typeof o.min === 'number' ? String(o.min).trim() : ''
  return { build: o.build, min: /^[\w.-]{0,64}$/.test(m) ? m : '' }
}

function lead(id: string): number {
  const m = /^(\d+)/.exec(String(id || ''))
  return m ? Number(m[1]) : NaN
}

/** Is the running build older than `min`? min blank/0 never forces; ids without a leading number are never forced. */
export function isForced(running: string, min: string): boolean {
  const lo = lead(running)
  const hi = lead(min)
  return !!min && hi > 0 && lo < hi
}

export interface SwapContext {
  running: string | null
  served: ServedVersion | null
  /** A form field was edited since this route loaded. */
  dirty: boolean
  /** A dialog / drawer is open. */
  dialog: boolean
  busy?: boolean
  /** The user is navigating right now: the page is being left anyway. */
  navigating?: boolean
  /** The new build's files are warmed (portal: index.html prefetched). Default true. */
  ready?: boolean
}

export interface SwapDecision {
  pending: boolean
  forced: boolean
  swap: boolean
}

/** Compare by INEQUALITY (a Netlify rollback serves an older build, which must swap too). */
export function decideSwap(c: SwapContext): SwapDecision {
  const s = c.served
  if (!s || !c.running || s.build === c.running) return { pending: false, forced: false, swap: false }
  const safe = !c.dirty && !c.dialog && !c.busy
  return { pending: true, forced: isForced(c.running, s.min), swap: c.ready !== false && (!!c.navigating || safe) }
}
