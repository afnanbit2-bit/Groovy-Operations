// Birthdays. A date of birth is typed on the Employee form (owners and managers) and stored as employees.dateOfBirth (YYYY-MM-DD). Workers never read employee records,
// so they read a small copy, hrm_public/birthdays { items: [{ name, day, month, department }], updatedAt, updatedBy }. The copy NEVER holds the year or the full date, only the
// day and the month of each ACTIVE person. Pure functions only (no clock, no store): the callers pass `today`.
import { isActiveEmployee } from './active'

export interface BirthdayItem { name: string; day: number; month: number; department: string }
export interface BirthdayShown { name: string; department: string; iso: string; today: boolean; label: string; initials: string }

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const MIN_AGE = 14
const MIN_YEAR = 1930
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/

/** A real calendar day typed as YYYY-MM-DD, or null. */
function parts(s: unknown): { y: number; m: number; d: number } | null {
  const m = DAY_RE.exec(typeof s === 'string' ? s : '')
  if (!m) return null
  const y = +m[1], mo = +m[2], d = +m[3]
  const c = new Date(Date.UTC(y, mo - 1, d))
  return c.getUTCFullYear() === y && c.getUTCMonth() === mo - 1 && c.getUTCDate() === d ? { y, m: mo, d } : null
}
/** '' when fine (an empty value is fine: the field is optional), else the sentence to show. */
export function dobError(value: unknown, today: string): string {
  const v = String(value == null ? '' : value).trim()
  if (!v) return ''
  const p = parts(v)
  if (!p) return 'Date of birth is not a real date. Pick it from the calendar.'
  if (p.y < MIN_YEAR) return `Date of birth cannot be before ${MIN_YEAR}. Check the year.`
  if (v > today) return 'Date of birth cannot be in the future. Check the date.'
  const t = parts(today)
  if (t && (t.y - p.y < MIN_AGE || (t.y - p.y === MIN_AGE && (t.m < p.m || (t.m === p.m && t.d < p.d))))) return `Date of birth makes this person younger than ${MIN_AGE}. Check the year.`
  return ''
}

/** The copy workers read, from the employee rows: active people with a valid date of birth, day and month only, in calendar order. */
export function buildItems(emps: Array<{ name?: string; department?: string; dateOfBirth?: string; status?: string }>): BirthdayItem[] {
  const out: BirthdayItem[] = []
  for (const e of emps) {
    const p = parts(e.dateOfBirth)
    const name = String(e.name || '').trim()
    if (!p || !name || !isActiveEmployee(e)) continue
    out.push({ name, day: p.d, month: p.m, department: String(e.department || '').trim() })
  }
  return out.sort((a, b) => a.month - b.month || a.day - b.day || a.name.localeCompare(b.name))
}
/** Stable text of a list, to see whether the stored copy already matches. */
export const itemsKey = (items: unknown): string => JSON.stringify((Array.isArray(items) ? items : []).map((i) => [i?.name, i?.day, i?.month, i?.department || '']))
/** Read a stored copy defensively (a malformed row is dropped, never thrown on). */
export function cleanItems(raw: unknown): BirthdayItem[] {
  if (!Array.isArray(raw)) return []
  const out: BirthdayItem[] = []
  for (const r of raw as Array<Record<string, unknown>>) {
    const day = Number(r?.day), month = Number(r?.month)
    if (!r || typeof r.name !== 'string' || !r.name.trim() || !Number.isInteger(day) || !Number.isInteger(month) || month < 1 || month > 12 || day < 1 || day > 31) continue
    out.push({ name: r.name.trim(), day, month, department: typeof r.department === 'string' ? r.department : '' })
  }
  return out
}

const pad = (n: number) => String(n).padStart(2, '0')
const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
const dayDiff = (iso: string, today: string) => Math.round((Date.parse(iso + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 864e5)
const initialsOf = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('')
/** The next date this birthday falls on, today included. 29 Feb in a common year is 28 Feb, never a made-up date. */
export function nextOccurrence(day: number, month: number, today: string): string {
  const y = +today.slice(0, 4)
  const at = (yy: number) => {
    const ok = parts(isoOf(yy, month, day))
    return ok ? isoOf(yy, month, day) : isoOf(yy, month, 28)
  }
  const a = at(y)
  return a >= today ? a : at(y + 1)
}
/** Upcoming birthdays, soonest first, within `windowDays` (30) of today, at most `limit`. */
export function upcoming(items: BirthdayItem[], today: string, limit = 5, windowDays = 30): BirthdayShown[] {
  const out: BirthdayShown[] = []
  for (const i of items) {
    const iso = nextOccurrence(i.day, i.month, today)
    const diff = dayDiff(iso, today)
    if (diff > windowDays) continue
    out.push({ name: i.name, department: i.department, iso, today: diff === 0, label: diff === 0 ? 'Today' : `${+iso.slice(8, 10)} ${MON[+iso.slice(5, 7) - 1]}`, initials: initialsOf(i.name) })
  }
  return out.sort((a, b) => (a.iso < b.iso ? -1 : a.iso > b.iso ? 1 : a.name.localeCompare(b.name))).slice(0, limit)
}
