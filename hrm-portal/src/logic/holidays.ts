// Public holidays (Phase 4). The STORED shape is the main app's: hrm_policies/main.holidays = [{date:'YYYY-MM-DD', name, status?}], one row per day
// (js/hrm-shifts.js, read by `shiftPolicy`, which the leave maths (logic/leave.ts) and the attendance maths (logic/attendance.ts) both consume).
// The save-time checks below are a port of hshiftValidateHolidays / hshiftHolidaySummary / hshiftDayWords; tests/holidays.parity.test.ts runs the
// ORIGINALS on the same inputs. What is NEW here is only the suggestion step (the `date-holidays` package, Pakistan) and the draft rows.
// 30 Dec 2026: a holiday that follows the moon is saved as `status: 'expected'` before the moon is sighted and 'confirmed' after. It counts as a holiday either way.
// A row without a status counts as confirmed. A holiday of several days is that many rows in a row with one name (`holidayGroups`).
import { HOLIDAY_MAX, HOLIDAY_NAME_MAX, isDay, dow, shiftPolicy, holidayRow, holidayClash, type Holiday, type HolidayStatus } from './shifts'

export type { Holiday, HolidayStatus }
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
    const r = holidayRow(date, name, x.status)
    if (holidayClash(out, r)) {
      errors.push(row + dayWords(date) + ' is already on the list.')
      return
    }
    out.push(r)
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
export const storedList = (rawPolicy: unknown): Holiday[] => shiftPolicy(rawPolicy).holidays.map((h) => holidayRow(h.date, h.name, h.status))

// ---- whole holidays (ports of hshiftHolidayGroups and its readers in js/hrm-shifts.js; the parity test runs both) ----------------------------

export interface HolidayGroup {
  name: string
  /** the first day */
  date: string
  days: number
  /** 'expected' while any of its days is; '' for a fixed date */
  status: HolidayStatus | ''
}
/** Days in a row with one name are one holiday. */
export function holidayGroups(list: Holiday[] | null | undefined): HolidayGroup[] {
  const out: HolidayGroup[] = []
  for (const h of list || []) {
    const g = out.find((x) => x.name.toLowerCase() === h.name.toLowerCase() && addDays(x.date, x.days) === h.date)
    if (g) {
      g.days++
      if (h.status === 'expected' || !g.status) g.status = h.status || g.status
    } else out.push({ name: h.name, date: h.date, days: 1, status: h.status || '' })
  }
  return out
}
export const lastDay = (g: { date: string; days: number }): string => addDays(g.date, g.days - 1)
export const holidaySpan = (g: { date: string; days: number }): string => dayWords(g.date) + (g.days > 1 ? ' to ' + dayWords(lastDay(g)) : '')
/** The holidays still expected with a day between two days, inclusive. */
export const expectedIn = (raw: unknown, from: string, to: string): HolidayGroup[] => holidayGroups(storedList({ holidays: raw })).filter((g) => g.status === 'expected' && g.date <= to && lastDay(g) >= from)
/** Why a pay period cannot be approved yet, or ''. */
export function payHoldText(raw: unknown, from: string, to: string): string {
  const e = expectedIn(raw, from, to)
  if (!e.length) return ''
  const one = e.length === 1
  return "This period can't be approved yet: " + e.map((g) => g.name + ' (' + holidaySpan(g) + ')').join(' and ') + (one ? ' is' : ' are') + ' still expected. Confirm ' + (one ? 'it' : 'them') + ' in Holidays first.'
}
/** The expected holidays to confirm now: from 5 days before the first day until somebody confirms, also after the day has passed. */
export const holidaysDue = (raw: unknown, today: string): HolidayGroup[] => holidayGroups(storedList({ holidays: raw })).filter((g) => g.status === 'expected' && addDays(g.date, -5) <= today)
/** What everyone is told after a save. null: nothing that follows the moon changed (the plain summary goes out, as before). '': only expected dates were added, nobody is told yet. */
export function holidayNotice(oldList: Holiday[], newList: Holiday[]): string | null {
  const key = (g: HolidayGroup) => g.name.toLowerCase() + '|' + g.date.slice(0, 4)
  const same = (a: HolidayGroup, b: HolidayGroup) => a.date === b.date && a.days === b.days && a.status === b.status && a.name === b.name
  const o = holidayGroups(oldList)
  const n = holidayGroups(newList)
  const gone = o.filter((a) => !n.some((b) => same(a, b)))
  const came = n.filter((b) => !o.some((a) => same(a, b)))
  if (![...gone, ...came].some((g) => g.status)) return null
  const bits: string[] = []
  for (const b of came) {
    const i = gone.findIndex((a) => key(a) === key(b))
    const a = i >= 0 ? gone.splice(i, 1)[0] : null
    const span = holidaySpan(b)
    const st = b.status === 'expected' ? ', still expected' : b.status ? ', confirmed' : ''
    if (!a) {
      if (b.status !== 'expected') bits.push(b.name + ' added, ' + span)
    } else if (a.date !== b.date) bits.push(b.name + ' moved to ' + span + st)
    else if (a.status === 'expected' && b.status !== 'expected') bits.push(b.name + ' confirmed, ' + span)
    else if (b.status === 'expected' && a.status !== 'expected') bits.push(b.name + ' is expected again, ' + span)
    else bits.push(b.name + ' is now ' + span + st)
  }
  gone.forEach((a) => bits.push(a.name + ' removed, was ' + holidaySpan(a)))
  return bits.join('. ')
}
/** Confirm a saved holiday (by 0) or move it a day (by -1 / 1). The same holiday moves: its old days go, none is ever left behind. */
export function markHoliday(stored: Holiday[], g: HolidayGroup, by: -1 | 0 | 1, status: HolidayStatus): { ok: true; newList: Holiday[] } | { ok: false; error: string } {
  const mine = (h: Holiday) => h.name.toLowerCase() === g.name.toLowerCase() && h.date >= g.date && h.date <= lastDay(g)
  if (stored.filter(mine).length !== g.days) return { ok: false, error: 'This holiday was changed by someone else. Look at the list and try again.' }
  const v = validateHolidays(stored.map((h) => (mine(h) ? holidayRow(addDays(h.date, by), h.name, status) : h)))
  return v.ok ? { ok: true, newList: v.value } : { ok: false, error: v.errors[0] }
}
export const EXPECTED_EN = 'Expected, depends on moon sighting'
export const EXPECTED_UR = 'متوقع، چاند نظر آنے پر منحصر ہے'
export const CONFIRMED_UR = 'تصدیق شدہ'
export const CONFIRMED_LONG_UR = 'تاریخ کی تصدیق ہو گئی ہے'
export const URDU_NAMES: Record<string, string> = { 'Eid al-Fitr': 'عید الفطر', 'Eid al-Adha': 'عید الاضحیٰ', Ashura: 'عاشورہ', 'Mawlid (Eid Milad un Nabi)': 'عید میلاد النبی' }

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
  /** how many days it lasts (1 when the package does not say) */
  days?: number
  type?: string
  rule?: string
}
export type Source = 'saved' | 'suggested' | 'manual'
export interface DraftRow {
  id: string
  name: string
  date: string
  source: Source
  /** How many days in a row, from `date`. */
  days: number
  /** The date follows the moon sighting. */
  moon: boolean
  /** Saved as expected: nobody has confirmed the date yet. It can be saved like this. */
  expected: boolean
  /** Somebody chose Expected or Confirmed on this row, so typing the name no longer changes it. */
  picked?: boolean
  /** A saved moon holiday from before the mark existed: it stays without one, so an unrelated save does not change it. */
  unmarked?: boolean
  /** The date that was suggested (moon rows), kept so the screen can say "usual date". */
  suggestedDate: string
}
export interface Draft {
  year: string
  rows: DraftRow[]
  err: string
}

/** The package gives Saudi Arabia's dates. Pakistan usually sights the moon a day later, so these are suggested a day after. Ashura is left on the package's 9 and 10 Muharram:
 *  Ammar expects 14 and 15 June in 2027 (30 Dec 2026), and it is saved as expected and can be moved by a day. */
const PK_DAY_LATER = /^(eid al-fitr|eid al-adha|mawlid)/i
/** Library rows for one year to suggestion rows. Public holidays only; duplicates by date are KEPT (the save check names the clash, HR shifts one).
 *  Only dates that are `today` (Karachi day) or later are suggested, never a holiday that has already passed (Ammar, 18 Dec 2026: only the days left of the year). */
export function suggestFor(year: number | string, lib: LibRow[], today: string): DraftRow[] {
  const y = String(year)
  const out: DraftRow[] = []
  lib.forEach((r, i) => {
    const name = tidyName(r.name)
    if (!name || (r.type && r.type !== 'public')) return
    const lib = String(r.date || '').slice(0, 10)
    const date = PK_DAY_LATER.test(name) ? addDays(lib, 1) : lib
    if (!isDay(date) || date.slice(0, 4) !== y) return
    if (isDay(today) && date < today) return
    const moon = isMoonName(name) || ISLAMIC_RULE_RE.test(String(r.rule || ''))
    out.push({ id: 'sug' + y + '-' + i, name, date, days: Math.min(MAX_DAYS, Math.max(1, Math.round(r.days || 1))), source: 'suggested', moon, expected: moon, suggestedDate: moon ? date : '' })
  })
  out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  return out
}

/** The longest one holiday can be. */
export const MAX_DAYS = 10
let seq = 1
export const newRowId = () => 'h' + seq++
export function blankRow(): DraftRow {
  return { id: newRowId(), name: '', date: '', days: 1, source: 'manual', moon: false, expected: false, suggestedDate: '' }
}

/** Start a draft for a year: the saved holidays of that year plus the suggestions that are not already there (same date, or same name). */
export function startDraft(year: number | string, stored: Holiday[], suggested: DraftRow[]): Draft {
  const y = String(year)
  const mine = stored.filter((h) => h.date.slice(0, 4) === y)
  const rows: DraftRow[] = holidayGroups(mine).map((g) => ({ id: newRowId(), name: g.name, date: g.date, days: g.days, source: 'saved', moon: !!g.status || isMoonName(g.name), expected: g.status === 'expected', unmarked: !g.status, suggestedDate: '' }))
  const haveDate = new Set(mine.filter((h) => !h.status).map((h) => h.date))
  const haveName = new Set(mine.map((h) => h.name.toLowerCase()))
  for (const s of suggested) if ((s.moon || !haveDate.has(s.date)) && !haveName.has(s.name.toLowerCase())) rows.push({ ...s, id: newRowId() })
  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  return { year: y, rows, err: '' }
}

export function addDays(day: string, n: number): string {
  if (!isDay(day)) return day
  const t = new Date(day + 'T00:00:00Z')
  t.setUTCDate(t.getUTCDate() + n)
  return t.toISOString().slice(0, 10)
}
/** Typing a name on a row added by hand: a moon name starts as Expected until somebody picks. */
export function setRowName(r: DraftRow, name: string): DraftRow {
  if (r.source !== 'manual') return { ...r, name }
  const moon = isMoonName(name) || !!r.picked
  return { ...r, name, moon, expected: r.picked ? r.expected : moon }
}
/** Expected or Confirmed, chosen by hand. A plain fixed date added by hand stays without a mark. */
export function setRowExpected(r: DraftRow, expected: boolean): DraftRow {
  return { ...r, expected, picked: true, moon: expected || isMoonName(r.name) || (r.source !== 'manual' && r.moon) }
}
export const rowStatus = (r: DraftRow): HolidayStatus | undefined => (r.expected ? 'expected' : r.moon && !r.unmarked ? 'confirmed' : undefined)

/** The list to save: everything stored for OTHER years stays exactly as it is; this year's rows are the draft's (blank rows left out, as the main app does). */
export function mergeForSave(stored: Holiday[], d: Draft): Holiday[] {
  const others = stored.filter((h) => h.date.slice(0, 4) !== d.year)
  const mine = d.rows.filter((r) => r.name.trim() || r.date).flatMap((r) => (isDay(r.date) ? Array.from({ length: r.days }, (_, i) => holidayRow(addDays(r.date, i), r.name, rowStatus(r))) : [holidayRow(r.date, r.name, rowStatus(r))]))
  return [...others, ...mine]
}

/** What the draft would do, or why it cannot be saved yet. */
export function planSave(stored: Holiday[], d: Draft, today?: string): { ok: true; oldList: Holiday[]; newList: Holiday[]; summary: string; notice: string | null; changed: boolean } | { ok: false; errors: string[] } {
  for (const [i, r] of d.rows.entries()) {
    if (!r.name.trim() && !r.date) continue
    const who = r.name.trim() || 'Row ' + (i + 1)
    if (!r.name.trim()) return { ok: false, errors: [who + ' has no name.'] }
    if (!isDay(r.date)) return { ok: false, errors: [who + ' has no date.'] }
    if (!(Number.isInteger(r.days) && r.days >= 1 && r.days <= MAX_DAYS)) return { ok: false, errors: [who + ': the number of days must be 1 to ' + MAX_DAYS + '.'] }
  }
  // A suggested row (not one HR already saved, not one typed by hand) must be today or later: the suggestions never offer a past day, and a row moved into the past is refused.
  if (today && isDay(today)) {
    const past = d.rows.filter((r) => r.source === 'suggested' && isDay(r.date) && r.date < today)
    if (past.length) return { ok: false, errors: ['A suggested holiday cannot be in the past: ' + past.map((r) => (r.name || 'a holiday') + ' (' + r.date + ')').join(', ') + '. Remove it or pick a date from today on.'] }
  }
  const parsed = validateHolidays(mergeForSave(stored, d))
  if (!parsed.ok) return { ok: false, errors: parsed.errors }
  const oldList = [...stored].sort(byDay)
  const changed = JSON.stringify(oldList) !== JSON.stringify(parsed.value)
  return { ok: true, oldList, newList: parsed.value, summary: holidaySummary(oldList, parsed.value), notice: holidayNotice(oldList, parsed.value), changed }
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
  const s = new Set<string>([0, 1, 2].map((n) => String(+today.slice(0, 4) + n)))
  list.forEach((h) => s.add(h.date.slice(0, 4)))
  return [...s].sort()
}

/** The loader: the package is a lazy chunk (it carries every country's data), imported only when HR presses "Suggest". Pakistan, English names. */
export async function libraryHolidays(year: number | string): Promise<LibRow[]> {
  const mod: any = await import('date-holidays')
  const Holidays = mod.default ?? mod
  const hd = new Holidays('PK', { languages: ['en'] })
  return (hd.getHolidays(Number(year)) as LibRow[]).map((r: any) => ({ date: r.date, name: r.name, type: r.type, rule: r.rule, days: r.start && r.end ? Math.round((+new Date(r.end) - +new Date(r.start)) / 86400000) : 1 }))
}
export async function suggestHolidays(year: number | string, today: string): Promise<DraftRow[]> {
  return suggestFor(year, await libraryHolidays(year), today)
}
