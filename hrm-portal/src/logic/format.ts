// Formatters from the approved mock (portal-mock/kit.js: date, time12). Same output, no locale dependence.
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** '2026-12-17' to '17 Dec 2026'; anything else is returned as given. */
export function fmtDate(iso: unknown): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''))
  if (!m) return String(iso ?? '')
  return `${+m[3]} ${MON[+m[2] - 1]} ${m[1]}`
}

/** The sign-up server writes dates as '17-12-2026'; shown like every other date, '17 Dec 2026'. Anything else is returned as given. */
export function fmtDmy(d: unknown): string {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(d ?? ''))
  return m ? fmtDate(`${m[3]}-${m[2]}-${m[1]}`) : String(d ?? '')
}

/** '09:05' to '9:05 am'. */
export function fmtTime12(t: unknown): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t ?? ''))
  if (!m) return String(t ?? '')
  let h = +m[1]
  const ap = h >= 12 ? 'pm' : 'am'
  h = h % 12
  if (h === 0) h = 12
  return `${h}:${m[2]} ${ap}`
}

/** Karachi (UTC+5, no DST) wall time of an epoch ms as { day: yyyy-mm-dd, time: hh:mm }, or null when it is missing or not a usable number. The ONE helper behind the policy change log rows. */
export function karachiParts(ms: unknown): { day: string; time: string } | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return null
  const d = new Date(ms + 5 * 3600000)
  if (Number.isNaN(d.getTime())) return null
  const iso = d.toISOString()
  return { day: iso.slice(0, 10), time: iso.slice(11, 16) }
}
/** 'Unknown time' for a missing stamp; the Karachi date (and the 12-hour time when asked) otherwise. */
export function karachiWhen(ms: unknown, withTime = false): string {
  const p = karachiParts(ms)
  if (!p) return 'Unknown time'
  return withTime ? `${fmtDate(p.day)}, ${fmtTime12(p.time)}` : fmtDate(p.day)
}
