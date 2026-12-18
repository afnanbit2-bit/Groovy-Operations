// Public holidays (Phase 4). The STORED shape is the main app's and is not changed here: hrm_policies/main.holidays = [{date:'YYYY-MM-DD', name}]
// (js/hrm-shifts.js, read by `shiftPolicy`, which the leave maths (logic/leave.ts) and the attendance maths (logic/attendance.ts) both consume).
// The save-time checks below are a port of hshiftValidateHolidays / hshiftHolidaySummary / hshiftDayWords; tests/holidays.parity.test.ts runs the
// ORIGINALS on the same inputs. What is NEW here is only the suggestion step (the `date-holidays` package, Pakistan) and the draft rows that carry
// "where did this row come from" and "has HR confirmed the moon date". None of that is stored: a stored row is just {date, name}.
import { HOLIDAY_MAX, HOLIDAY_NAME_MAX, isDay, dow, shiftPolicy, type Holiday } from './shifts'

export type { Holiday }
export { HOLIDAY_MAX, HOLIDAY_NAME_MAX }

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const DOW_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const holName = (n: unknown) => (typeof n === 'string' ? n.trim().replace(/\s+/g, ' ') : '')
const byDay = (a: Holiday, b: Holiday) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)

/** hshiftDayWords: '2026-08-14' to '14 Aug 2026'; anything else comes back unchanged. */
export function dayWords(d: unknown): string {
  if (!isDay(d)) return String(d == null ? '' : d)
  const t = new Date(d + 'T00:00:00Z')
  return t.getUTCDate() + ' ' + MON[t.getUTCMonth()] + ' ' + t.getUTCFullYear()
}

/** hshiftValidateHolidays: strict where the read is forgiving. Every row must be valid or the whole save is refused with the reasons. */
export function validateHolidays(input: unknown): { ok: true; value: Holiday[]; errors: [] } | { ok: false; errors: string[] } {
  const errors: string[] = []
  if (!Array.isArray(input)) return { ok: false, errors: ['Holidays must be a list.'] }
  if (input.length > HOLIDAY_MAX) errors.push('At most ' + HOLIDAY_MAX + ' holidays can be saved.')
  const seen: Record<string, boolean> = {}
  const out: Holiday[] = []
  input.forEach((x: any, i: number) => {
    const row = 'Holiday ' + (i + 1) + ': '
    if (!x || typeof x !== 'object' || Array.isArray(x)) {
      errors.push(row + 'not valid.')
      return
    }
    const date = typeof x.date === 'string' ? x.date.trim() : ''
    const name = holName(x.name)
    let bad = false
    if (!isDay(date)) {
      errors.push(row + (date ? '"' + date + '" is not a real date.' : 'pick a date.'))
      bad = true
    }
    if (!name) {
      errors.push(row + 'give it a name.')
      bad = true
    } else if (name.length > HOLIDAY_NAME_MAX) {
      errors.push(row + 'the name can be at most ' + HOLIDAY_NAME_MAX + ' characters.')
      bad = true
    }
    if (bad) return
    if (Object.prototype.hasOwnProperty.call(seen, date)) {
      errors.push(row + dayWords(date) + ' is already on the list.')
      return
    }
    seen[date] = true
    out.push({ date, name })
  })
  if (errors.length) return { ok: false, errors }
  out.sort(byDay)
  return { ok: true, value: out, errors: [] }
}

/** hshiftHolidaySummary: one short sentence for the notification and the activity row. */
export function holidaySummary(oldList: Holiday[] | null | undefined, newList: Holiday[] | null | undefined): string {
  const o: Record<string, string> = {},
    n: Record<string, string> = {}
  ;(oldList || []).forEach((h) => (o[h.date] = h.name))
  ;(newList || []).forEach((h) => (n[h.date] = h.name))
  const has = (m: Record<string, string>, d: string) => Object.prototype.hasOwnProperty.call(m, d)
  const part = (label: string, items: string[]) => (items.length ? label + ' ' + items.slice(0, 3).join(', ') + (items.length > 3 ? ' and ' + (items.length - 3) + ' more' : '') : '')
  const added = Object.keys(n).sort().filter((d) => !has(o, d)).map((d) => dayWords(d) + ' ' + n[d])
  const removed = Object.keys(o).sort().filter((d) => !has(n, d)).map((d) => dayWords(d) + ' ' + o[d])
  const renamed = Object.keys(n).sort().filter((d) => has(o, d) && o[d] !== n[d]).map((d) => dayWords(d) + ' to ' + n[d])
  const bits = [part('added', added), part('removed', removed), part('renamed', renamed)].filter(Boolean)
  return 'Public holidays changed: ' + (bits.length ? bits.join('; ') : 'no change')
}

/** The stored list exactly as the main app reads it (per-key fallback, bad rows dropped). Same function the leave and attendance maths use. */
export const storedList = (rawPolicy: unknown): Holiday[] => shiftPolicy(rawPolicy).holidays.map((h) => ({ date: h.date, name: h.name }))

// ---- moon-dependent days ------------------------------------------------------------------------------------------------------------------

/** Names whose date follows the moon. The package gives Eid al-Fitr, Eid al-Adha, Ashura and Mawlid; Chaand Raat and Eid day 2 are added by hand. */
const MOON_RE = /\b(eid|ashura|ashoora|mawlid|milad|chaand|chand|moon)\b|ramadan|ramzan/i
export const isMoonName = (name: unknown): boolean => MOON_RE.test(String(name ?? ''))
const ISLAMIC_RULE_RE = /(muharram|safar|rabi|jumada|rajab|sha.?ban|ramadan|shawwal|dhu)/i

/** The package's English names, put into the names the mock and the office use. Anything not listed is kept as the package gives it. */
export function tidyName(name: string): string {
  const n = holName(name)
  if (/eid al-fitr/i.test(n)) return 'Eid al-Fitr'
  if (/eid al-adha|feast of the sacrifice/i.test(n)) return 'Eid al-Adha'
  if (/mawlid|birthday of muhammad/i.test(n)) return 'Mawlid (Eid Milad un Nabi)'
  if (/^kashmir day$/i.test(n)) return 'Kashmir Solidarity Day'
  return n
}

// ---- suggestion ---------------------------------------------------------------------------------------------------------------------------

/** One row from the `date-holidays` package (only the three fields read). `date` is 'YYYY-MM-DD HH:MM:SS' in the package's local time. */
export interface LibRow {
  date: string
  name: string
  type?: string
  rule?: string
}
export type Source = 'confirmed' | 'suggested' | 'manual'
export interface DraftRow {
  id: string
  name: string
  date: string
  source: Source
  /** The date follows the moon sighting. */
  moon: boolean
  /** HR has confirmed (or shifted) the date. Fixed-date rows start confirmed; a suggested moon row starts unconfirmed. */
  confirmed: boolean
  /** The date the package suggested (moon rows), kept so the screen can say "usual date" and "moved by one day". */
  suggestedDate: string
}
export interface Draft {
  year: string
  rows: DraftRow[]
  err: string
}

/** Library rows for one year to suggestion rows. Public holidays only; duplicates by date are KEPT (the save check names the clash, HR shifts one).
 *  Only dates that are `today` (Karachi day) or later are suggested, never a holiday that has already passed (Ammar, 18 Dec 2026: only the days left of the year). */
export function suggestFor(year: number | string, lib: LibRow[], today: string): DraftRow[] {
  const y = String(year)
  const out: DraftRow[] = []
  lib.forEach((r, i) => {
    const date = String(r.date || '').slice(0, 10)
    if (!isDay(date) || date.slice(0, 4) !== y) return
    if (isDay(today) && date < today) return
    if (r.type && r.type !== 'public') return
    const name = tidyName(r.name)
    if (!name) return
    const moon = isMoonName(name) || ISLAMIC_RULE_RE.test(String(r.rule || ''))
    out.push({ id: 'sug' + y + '-' + i, name, date, source: 'suggested', moon, confirmed: !moon, suggestedDate: moon ? date : '' })
  })
  out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  return out
}

let seq = 1
export const newRowId = () => 'h' + seq++
export function blankRow(): DraftRow {
  return { id: newRowId(), name: '', date: '', source: 'manual', moon: false, confirmed: true, suggestedDate: '' }
}

/** Start a draft for a year: the saved rows of that year (confirmed) plus the suggestions that are not already there (same date, or same name). */
export function startDraft(year: number | string, stored: Holiday[], suggested: DraftRow[]): Draft {
  const y = String(year)
  const mine = stored.filter((h) => h.date.slice(0, 4) === y)
  const rows: DraftRow[] = mine.map((h) => ({ id: newRowId(), name: h.name, date: h.date, source: 'confirmed', moon: isMoonName(h.name), confirmed: true, suggestedDate: '' }))
  const haveDate = new Set(mine.map((h) => h.date))
  const haveName = new Set(mine.map((h) => h.name.toLowerCase()))
  for (const s of suggested) if (!haveDate.has(s.date) && !haveName.has(s.name.toLowerCase())) rows.push({ ...s, id: newRowId() })
  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  return { year: y, rows, err: '' }
}

export function addDays(day: string, n: number): string {
  if (!isDay(day)) return day
  const t = new Date(day + 'T00:00:00Z')
  t.setUTCDate(t.getUTCDate() + n)
  return t.toISOString().slice(0, 10)
}
/** Confirm the date as it stands. */
export function confirmRow(r: DraftRow): DraftRow {
  return { ...r, confirmed: true, source: r.source === 'manual' ? 'manual' : 'confirmed' }
}
/** Shift the date by one day either way (the moon was seen a day early or late). A shift counts as the confirmation. */
export function shiftRow(r: DraftRow, by: -1 | 1): DraftRow {
  return { ...r, date: addDays(r.date, by), confirmed: true, source: r.source === 'manual' ? 'manual' : 'confirmed' }
}
/** Typing a date on a moon row is HR's decision too, so it counts as the confirmation. */
export function setRowDate(r: DraftRow, date: string): DraftRow {
  return r.moon ? { ...r, date, confirmed: true, source: r.source === 'manual' ? 'manual' : 'confirmed' } : { ...r, date }
}
export const unconfirmed = (d: Draft): DraftRow[] => d.rows.filter((r) => r.moon && !r.confirmed)

/** The list to save: everything stored for OTHER years stays exactly as it is; this year's rows are the draft's (blank rows left out, as the main app does). */
export function mergeForSave(stored: Holiday[], d: Draft): Holiday[] {
  const others = stored.filter((h) => h.date.slice(0, 4) !== d.year)
  const mine = d.rows.filter((r) => r.name.trim() || r.date).map((r) => ({ date: r.date, name: r.name }))
  return [...others, ...mine]
}

/** What the draft would do, or why it cannot be saved yet. */
export function planSave(stored: Holiday[], d: Draft, today?: string): { ok: true; oldList: Holiday[]; newList: Holiday[]; summary: string; changed: boolean } | { ok: false; errors: string[] } {
  const pending = unconfirmed(d)
  if (pending.length) return { ok: false, errors: [pending.length + (pending.length === 1 ? ' date depends' : ' dates depend') + ' on the moon sighting: confirm ' + pending.map((r) => r.name).join(', ') + ' (or move it a day) before saving.'] }
  // A suggested row (not one HR already saved, not one typed by hand) must be today or later: the suggestions never offer a past day, and a row moved into the past is refused.
  if (today && isDay(today)) {
    const past = d.rows.filter((r) => r.source === 'suggested' && isDay(r.date) && r.date < today)
    if (past.length) return { ok: false, errors: ['A suggested holiday cannot be in the past: ' + past.map((r) => (r.name || 'a holiday') + ' (' + r.date + ')').join(', ') + '. Remove it or pick a date from today on.'] }
  }
  const parsed = validateHolidays(mergeForSave(stored, d))
  if (!parsed.ok) return { ok: false, errors: parsed.errors }
  const oldList = [...stored].sort(byDay)
  const changed = JSON.stringify(oldList) !== JSON.stringify(parsed.value)
  return { ok: true, oldList, newList: parsed.value, summary: holidaySummary(oldList, parsed.value), changed }
}

// ---- display helpers ----------------------------------------------------------------------------------------------------------------------

export const dayName = (iso: string): string => (isDay(iso) ? DOW_NAMES[dow(iso)] : '')
export const isSunday = (iso: string): boolean => dow(iso) === 0
/** Days from `today` to `iso` (negative = past). */
export function diffDays(iso: string, today: string): number {
  return Math.round((Date.parse(iso + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000)
}
export function whenLabel(iso: string, today: string): string {
  const d = diffDays(iso, today)
  const p = (n: number) => n + (n === 1 ? ' day' : ' days')
  return d === 0 ? 'Today' : d > 0 ? 'In ' + p(d) : p(-d) + ' ago'
}
/** The next holiday on or after `today` from the stored list, or null. */
export function nextHoliday(list: Holiday[], today: string): Holiday | null {
  return [...list].sort(byDay).find((h) => h.date >= today) ?? null
}
export function yearsOf(list: Holiday[], today: string): string[] {
  const s = new Set<string>([today.slice(0, 4), String(+today.slice(0, 4) + 1)])
  list.forEach((h) => s.add(h.date.slice(0, 4)))
  return [...s].sort()
}

/** The loader: the package is a lazy chunk (it carries every country's data), imported only when HR presses "Suggest". Pakistan, English names. */
export async function libraryHolidays(year: number | string): Promise<LibRow[]> {
  const mod: any = await import('date-holidays')
  const Holidays = mod.default ?? mod
  const hd = new Holidays('PK', { languages: ['en'] })
  return (hd.getHolidays(Number(year)) as LibRow[]).map((r) => ({ date: r.date, name: r.name, type: r.type, rule: r.rule }))
}
export async function suggestHolidays(year: number | string, today: string): Promise<DraftRow[]> {
  return suggestFor(year, await libraryHolidays(year), today)
}
