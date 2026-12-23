// Server-synced clock for rule-checked stamps. Mirrors (same behaviour, but GET not HEAD) js/hrm.js (hrmServerNow, hrmSyncServerClock, hrmEnsureServerClock).
// Firestore rules refuse a write whose integer client timestamp (at, createdAt, decidedAt, ...) is not within 5 minutes of server time
// (nearMs). Factory PCs drift, so every such stamp is built from serverNow(), never Date.now().
// The offset comes from the Date header of a same-origin GET of /version.json (a GET, not the main app's HEAD: tests/qa.readonly.test.ts forbids any non-GET call from a store, and the file is ~60 bytes) (1 s resolution, fine against 5 minutes), less half the
// round trip; the smallest round trip of the samples wins. A failure is silent and leaves the offset as it was (0 if never synced).
// /version.json sits at the site root (outside /hrm/), is never cached (netlify.toml, sw.js) and is the same file versionWatch.ts polls.
// Display-only times keep using Date.now().

export const CLOCK_URL = '/version.json'
const RESYNC_MS = 600000

let offset = 0
let bestRtt = Infinity
let syncedAt = 0
let busy: Promise<number> | null = null

/** Server time in whole ms: Date.now() plus the last measured offset (0 until a sync succeeds). Always an integer: the offset carries half a round trip, and rules compare stamps with `is int`. */
export function serverNow(): number {
  return Math.round(Date.now() + offset)
}

/** Offset (ms) and round trip from a Date header and the send/receive times; null when the header or times are unusable. */
export function clockOffsetFromResponse(dateHeader: string | null | undefined, sentAt: number, recvAt: number): { offset: number; rtt: number } | null {
  const t = Date.parse(dateHeader || '')
  if (!isFinite(t) || !isFinite(sentAt) || !isFinite(recvAt) || recvAt < sentAt) return null
  const rtt = recvAt - sentAt
  return { offset: t + rtt / 2 - recvAt, rtt }
}

/** Measure the offset against the server. Never throws; a failure leaves the offset as it was. Concurrent calls share one request. */
export function syncServerClock(): Promise<number> {
  if (busy) return busy
  busy = (async () => {
    try {
      if (typeof fetch !== 'function') return offset
      const sent = Date.now()
      const r = await fetch(CLOCK_URL, { method: 'GET', cache: 'no-store', credentials: 'same-origin' })
      const recv = Date.now()
      const o = clockOffsetFromResponse(r && r.headers && r.headers.get ? r.headers.get('Date') : '', sent, recv)
      if (o) {
        // first answer always taken; a later one only when its round trip was shorter, or the last good one is older than 10 minutes
        if (!syncedAt || o.rtt <= bestRtt || Date.now() - syncedAt > RESYNC_MS) {
          offset = o.offset
          bestRtt = o.rtt
        }
        syncedAt = Date.now()
      }
    } catch {
      /* silent: the offset stays as it was */
    } finally {
      busy = null
    }
    return offset
  })()
  return busy
}

/** Await at the top of every save, before any record is built. Cheap: it only fetches when never synced or older than 10 minutes. */
export async function ensureServerClock(): Promise<number> {
  if (!syncedAt || Date.now() - syncedAt > RESYNC_MS) await syncServerClock()
  return offset
}

/** Tests only: forget every measurement. */
export function resetServerClock(): void {
  offset = 0
  bestRtt = Infinity
  syncedAt = 0
  busy = null
}
