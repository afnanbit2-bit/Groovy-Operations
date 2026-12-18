// Display helpers for ISO days (YYYY-MM-DD): "5 Dec 2026". Pure, no clock.
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function whenText(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '')
  return m ? `${+m[3]} ${MON[+m[2] - 1]} ${m[1]}` : String(iso || '')
}
/** The live clock, Karachi time, 12-hour with AM/PM: "1:39 PM" (Ammar, 18 Dec 2026: 12-hour everywhere, never 24-hour). */
export function clock12(ms: number): string {
  const d = new Date(ms + 5 * 3600000).toISOString()
  const h = +d.slice(11, 13)
  return `${h % 12 || 12}:${d.slice(14, 16)} ${h < 12 ? 'AM' : 'PM'}`
}
export function stamp(ms: number): string {
  if (!ms) return ''
  const d = new Date(ms + 5 * 3600000).toISOString()
  const [h, mi] = [+d.slice(11, 13), d.slice(14, 16)]
  return `${whenText(d.slice(0, 10))}, ${h % 12 || 12}:${mi} ${h < 12 ? 'am' : 'pm'}`
}
