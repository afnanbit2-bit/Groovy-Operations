// Formatters from the approved mock (portal-mock/kit.js: date, time12). Same output, no locale dependence.
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** '2026-12-17' to '17 Dec 2026'; anything else is returned as given. */
export function fmtDate(iso: unknown): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''))
  if (!m) return String(iso ?? '')
  return `${+m[3]} ${MON[+m[2] - 1]} ${m[1]}`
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
