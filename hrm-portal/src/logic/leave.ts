// Leave day math and rules: a TypeScript port of js/hrm-leave.js (the main app's leave module, Dec 2026). Pure functions, no I/O.
// Every function below has the original's name in its comment and a parity test (tests/leave.parity.test.ts) that loads the ORIGINAL
// file and runs both on the same inputs. Days are Karachi calendar days as plain YYYY-MM-DD text: no device clock, no time zone maths.

import { rolHas } from '@/auth/rolesTable'
import { memoBy } from './dayMemo'
import { holidayClash, holidayLabel, holidayRow, type Holiday } from './shifts'
export const LEAVE_APPROVERS = ['afnan', 'ammar', 'mustafa'] as const // HLEAVE_USERS = firestore.rules isHrmExcuser(), by email local part
// GRVY has NO unpaid leave (owner's decision, 20 Dec 2026): a day with no paid leave left is an absence. An old document that still says type 'unpaid' is not a valid type here,
// so it is ignored everywhere (it covers nothing: the day is an ordinary absence).
export const LEAVE_TYPES = ['annual', 'casual', 'sick'] as const
export type LeaveType = (typeof LEAVE_TYPES)[number]
export const LEAVE_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const
export type LeaveStatus = (typeof LEAVE_STATUSES)[number]
export const LEAVE_TYPE_INFO: Record<LeaveType, { label: string; key: string }> = {
  annual: { label: 'Annual leave', key: 'leaveDaysAnnual' },
  casual: { label: 'Casual leave', key: 'leaveDaysCasual' },
  sick: { label: 'Sick leave', key: 'leaveDaysSick' },
}
/** The order an absence with no request is taken in (Annual, then Casual). Fixed. Sick leave is only ever by request. */
export const AUTO_ORDER: readonly LeaveType[] = ['annual', 'casual']
/** Where a request's days go when its own type runs short: the chosen type first, then the next type in the auto order (a Sick request has none). */
export const SPILL: Record<LeaveType, readonly LeaveType[]> = { annual: ['annual', 'casual'], casual: ['casual'], sick: ['sick'] }
/** Who approves when nobody has chosen: the owners and Mustafa (the three logins the rules let save a decision). */
export const APPROVERS_DEFAULT: readonly string[] = ['owners', 'mustafa']
export const OWNER_LOGINS = ['afnan', 'ammar'] as const
export const APPROVERS_MAX = 20
export const HALF_CAP_MAX = 31
/** Annual leave starts after this many months of continuous service (leaveAnnualAfterMonths: whole number 0 to 36; 0 = from day one; missing or bad = 12). */
export const ANNUAL_AFTER_DEFAULT = 12
export const ANNUAL_AFTER_MAX = 36
export const REASON_MIN = 5
export const REASON_MAX = 300
export const NOTE_MIN = 10
export const NOTE_MAX = 300
export const SPAN_MAX = 60
export const EDITS_MAX = 5

/** A leave_requests document as stored (stored field names), plus `_id` when read. */
export interface LeaveRow {
  _id?: string
  employeeId: string
  employeeName: string
  employeeUsername: string
  type: LeaveType
  from: string
  to: string
  halfDay: boolean
  days: number
  dates: string[]
  reason: string
  status: LeaveStatus
  requestedBy: string
  requestedByName: string
  onBehalf: boolean
  createdAt: number
  decidedBy: string
  decidedByName: string
  decidedAt: number
  note: string
  rev: number
  edits: Array<{ status: string; decidedBy: string; decidedByName: string; decidedAt: number; note: string; rev: number }>
}

export interface LeavePolicy {
  active: boolean
  from: string
  /** The leave year's first day as "MM-DD" (hrm_policies/main.leaveYearStart; missing or bad = "01-01", the calendar year). */
  yearStart: string
  allowance: Record<LeaveType, number | null>
  /** What a half-day counts as against its type: 0.5 (default) or 1 (leaveHalfDayValue). */
  halfDayValue: number
  /** Most half-day requests (pending or approved) one person may have in one calendar month (leaveHalfDayMonthlyCap, default 1, 0 = none). */
  halfDayMonthlyCap: number
  /** Absences with no request come off Annual, then Casual (leaveAutoDeduct, default on). Only while leave is in force. */
  autoDeduct: boolean
  /** Who approves: 'owners' (afnan, ammar) and/or login names (leaveApprovers, a comma-separated list; default owners + mustafa). */
  approvers: string[]
  /** Months of continuous service (from the join date) before Annual leave starts; 0 = from day one. Casual and Sick are always from day one. */
  annualAfter: number
  invalid: string[]
}

/** shown to a listed approver the Firestore rules will not accept (leave_adjustments and leave decisions are create/update only for afnan, ammar, mustafa) */
export const ASK_REVERSE = 'Ask HR to reverse.'
export const NOT_LISTED = 'You are not on the list of people who approve leave. An owner can add you in Policy, Leave.'
/** hleaveCan. `codes` = that person's roles, here and in the two below (ctx.codes in the builds). */
export function leaveCan(u: unknown, codes: readonly string[] = []): boolean {
  return (LEAVE_APPROVERS as readonly string[]).indexOf(String(u == null ? '' : u)) >= 0 || rolHas(codes, 'own', 'opm', 'hra')
}
/** hleaveTypeLabel */
export function leaveTypeLabel(t: unknown): string {
  return (LEAVE_TYPE_INFO as Record<string, { label: string }>)[String(t)]?.label ?? String(t || '')
}
/** Is this a leave type GRVY has (annual, casual, sick)? An old 'unpaid' document is not. */
export function leaveTypeOk(t: unknown): t is LeaveType {
  return (LEAVE_TYPES as readonly unknown[]).indexOf(t) >= 0
}

// ---- days -----------------------------------------------------------------------------------------------------------
/** _hleaveIsDay */
const isDayStr = memoBy((s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)))
  return d.getUTCFullYear() === +s.slice(0, 4) && d.getUTCMonth() === +s.slice(5, 7) - 1 && d.getUTCDate() === +s.slice(8, 10)
})
export function isDay(s: unknown): s is string {
  return typeof s === 'string' && isDayStr(s)
}
const num = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 86400000
const key = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10)
/** _hleaveAdd */
export const addDays = (s: string, n: number) => key(num(s) + n)
/** _hleaveDow (0 = Sunday) */
export const dow = memoBy((s: string) => new Date(num(s) * 86400000).getUTCDay())
/** _hleaveToday without the payroll helper: Karachi is UTC+5, no daylight saving. */
export const todayKarachi = (now: number = Date.now()) => key(Math.floor((now + 5 * 3600000) / 86400000))
/** _hleaveClean */
export const clean = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '')

// ---- the policy -------------------------------------------------------------------------------------------------------
/** hleavePolicy(hrm_policies/main) */
export function leavePolicy(p: unknown): LeavePolicy {
  const src = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>
  const invalid: string[] = []
  const allowance = {} as Record<LeaveType, number | null>
  for (const t of LEAVE_TYPES) {
    allowance[t] = null
    const k = LEAVE_TYPE_INFO[t].key
    const raw = src[k]
    if (raw === undefined || raw === null || raw === '') continue
    const n = Number(raw)
    if (isFinite(n) && Math.floor(n) === n && n >= 0 && n <= 366) allowance[t] = n > 0 ? n : null
    else invalid.push(k)
  }
  const capRaw = src.leaveHalfDayMonthlyCap
  let cap = 1
  if (capRaw !== undefined && capRaw !== null && capRaw !== '') {
    const n = Number(capRaw)
    if (isFinite(n) && Math.floor(n) === n && n >= 0 && n <= HALF_CAP_MAX) cap = n
    else invalid.push('leaveHalfDayMonthlyCap')
  }
  let annualAfter = ANNUAL_AFTER_DEFAULT
  const aaRaw = src.leaveAnnualAfterMonths
  if (aaRaw !== undefined && aaRaw !== null && aaRaw !== '') {
    const n = Number(aaRaw)
    if (isFinite(n) && Math.floor(n) === n && n >= 0 && n <= ANNUAL_AFTER_MAX) annualAfter = n
    else invalid.push('leaveAnnualAfterMonths')
  }
  const hv = Number(src.leaveHalfDayValue)
  return {
    active: src.leaveActive === true, from: isDay(src.leaveFrom) ? (src.leaveFrom as string) : '', yearStart: leaveYearStartOf(src.leaveYearStart), allowance,
    halfDayValue: hv === 1 ? 1 : 0.5, halfDayMonthlyCap: cap, autoDeduct: src.leaveAutoDeduct !== false, approvers: approversOf(src.leaveApprovers), annualAfter, invalid,
  }
}
/** The approvers list as stored: a comma-separated string, or a list (max 20, no repeats, 'owners' or a login name); anything else = the default. */
export function approversOf(v: unknown): string[] {
  const list = typeof v === 'string' ? v.split(',') : v
  if (!Array.isArray(list)) return APPROVERS_DEFAULT.slice()
  const out: string[] = []
  for (const x of list) {
    const t = typeof x === 'string' ? x.trim().toLowerCase() : ''
    if (t && t.length <= 64 && out.indexOf(t) < 0 && out.length < APPROVERS_MAX) out.push(t)
  }
  return out.length ? out : APPROVERS_DEFAULT.slice()
}
/** Is this login on the approvers list? ('owners' covers afnan and ammar.) The Firestore rules still only let afnan, ammar and mustafa SAVE a decision, see leaveCan. */
export function approverListed(pol: LeavePolicy | null | undefined, u: unknown, codes: readonly string[] = []): boolean {
  const name = String(u == null ? '' : u).toLowerCase()
  const list = pol && Array.isArray(pol.approvers) ? pol.approvers : (APPROVERS_DEFAULT as string[])
  return list.indexOf(name) >= 0 || (list.indexOf('owners') >= 0 && ((OWNER_LOGINS as readonly string[]).indexOf(name) >= 0 || rolHas(codes, 'own')))
}
/** May this login decide leave and reverse absences? Rules-allowed (afnan, ammar, mustafa) AND on the list. */
export function leaveApprover(pol: LeavePolicy | null | undefined, u: unknown, codes: readonly string[] = []): boolean {
  return leaveCan(u, codes) && approverListed(pol, u, codes)
}

// ---- the leave year ---------------------------------------------------------------------------------------------------
// leaveYearStart is "MM-DD" (default "01-01" = the calendar year, exactly as before). A leave year runs from the most recent occurrence of MM-DD on or before a day,
// to the day before the next one, and is named by the calendar year it STARTS in ("2026" with 04-01 = 1 Apr 2026 to 31 Mar 2027). 02-29 is allowed: in a year that
// is not a leap year it falls on 28 Feb.
export const YEAR_START_DEFAULT = '01-01'
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
/** Is this a real "MM-DD" (02-29 allowed)? */
export function yearStartOk(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{2}-\d{2}$/.test(s)) return false
  const m = +s.slice(0, 2)
  const d = +s.slice(3, 5)
  return m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(2024, m, 0)).getUTCDate()
}
export const leaveYearStartOf = (v: unknown): string => (yearStartOk(v) ? v : YEAR_START_DEFAULT)
/** The day the leave year named `year` starts. */
export function leaveYearFrom(year: number | string, ys?: unknown): string {
  const y = +year
  const s = leaveYearStartOf(ys)
  return String(y).padStart(4, '0') + '-' + (s === '02-29' && !isLeap(y) ? '02-28' : s)
}
/** The first and last day of the leave year named `year`. */
export function leaveYearRange(year: number | string, ys?: unknown): { from: string; to: string } {
  return { from: leaveYearFrom(year, ys), to: addDays(leaveYearFrom(+year + 1, ys), -1) }
}
/** The leave year (its name) that a day falls in; '' for a bad day. */
export function leaveYearOf(day: unknown, ys?: unknown): string {
  if (!isDay(day)) return ''
  const y = +day.slice(0, 4)
  return String(day >= leaveYearFrom(y, ys) ? y : y - 1)
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "2026" for a calendar leave year, "1 Apr 2026 to 31 Mar 2027" otherwise. */
export function leaveYearWords(year: number | string, ys?: unknown): string {
  if (leaveYearStartOf(ys) === YEAR_START_DEFAULT) return String(year)
  const w = leaveYearRange(year, ys)
  const f = (d: string) => +d.slice(8, 10) + ' ' + MONTHS[+d.slice(5, 7) - 1] + ' ' + d.slice(0, 4)
  return f(w.from) + ' to ' + f(w.to)
}
/** hleaveActiveOn: leave in force on this day? Off, or a day before leaveFrom = no. */
export function leaveActiveOn(pol: LeavePolicy | null | undefined, day: string): boolean {
  if (!pol || !pol.active) return false
  if (!pol.from) return true
  return isDay(day) && day >= pol.from
}

// ---- Annual leave starts after N months of continuous service ----------------------------------------------------------
/** A day plus whole calendar months; the day of the month is kept, or clamped to the last day of a shorter month (31 Aug + 6 = 28 Feb). */
export function addMonths(day: string, n: number): string {
  const y = +day.slice(0, 4)
  const m0 = +day.slice(5, 7) - 1 + n
  const ty = y + Math.floor(m0 / 12)
  const tm = ((m0 % 12) + 12) % 12
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate()
  return String(ty).padStart(4, '0') + '-' + String(tm + 1).padStart(2, '0') + '-' + String(Math.min(+day.slice(8, 10), last)).padStart(2, '0')
}
/**
 * The day Annual leave starts for one person: join date + leaveAnnualAfterMonths. '' = no wait (the rule is 0 months, leave is off, or there is no usable join date:
 * a blank or invalid one counts as ELIGIBLE so nobody loses Annual to a data gap). `join` must already be the usable join date (no batch-seed placeholder).
 */
export function annualStart(pol: LeavePolicy | null | undefined, join: unknown): string {
  if (!pol || !pol.active || !pol.annualAfter || !isDay(join)) return ''
  return addMonths(join, pol.annualAfter)
}
/** Can this person use Annual leave on this leave day? Judged on the leave date, never on the day the request is made. */
export function annualOpenOn(pol: LeavePolicy | null | undefined, join: unknown, day: string): boolean {
  const s = annualStart(pol, join)
  return !s || day >= s
}
/** "3 Mar 2027" */
export const dayText = (d: string) => +d.slice(8, 10) + ' ' + MONTHS[+d.slice(5, 7) - 1] + ' ' + d.slice(0, 4)
/** "after 12 months" / "after 1 month" */
export const monthsWords = (n: number) => n + (n === 1 ? ' month' : ' months')
/** The plain line for a person whose Annual leave has not started. */
export const annualStartLine = (pol: LeavePolicy | null | undefined, start: string) => 'Annual leave starts on ' + dayText(start) + ', after ' + monthsWords(pol ? pol.annualAfter : ANNUAL_AFTER_DEFAULT) + ' of service.'

/**
 * hleaveHolidayFn (with hshiftPolicy / hshiftHolidayOf, js/hrm-shifts.js:173-229): a public holiday only counts while department shift
 * templates are in force that day (shiftTemplatesActive, from shiftTemplatesFrom). Returns day -> holiday name or ''.
 */
export function holidayFn(policies: unknown): (d: string) => string {
  return holidayParts(policies).fn
}
/** The dates that are public holidays right now by the same guard (templates in force, from their start day), sorted. The worker copy carries them so a worker's own screen never calls a holiday an absence. */
export function holidayDates(policies: unknown): string[] {
  const { map, fn } = holidayParts(policies)
  return Array.from(map.keys()).filter((d) => fn(d)).sort()
}
function holidayParts(policies: unknown): { map: Map<string, string>; fn: (d: string) => string } {
  const p = (policies && typeof policies === 'object' ? policies : {}) as Record<string, unknown>
  const map = new Map<string, string>()
  const seen: Holiday[] = []
  const raw = p.holidays
  if (Array.isArray(raw)) {
    raw.forEach((x) => {
      const o = x as { date?: unknown; name?: unknown } | null
      const ok = !!o && typeof o === 'object' && !Array.isArray(o) && isDay(o.date)
      const name = ok && typeof o!.name === 'string' ? (o!.name as string).trim().replace(/\s+/g, ' ') : ''
      if (!ok || !name || name.length > 60 || seen.length >= 60) return
      const h = holidayRow(o!.date as string, name, (o as { status?: unknown }).status)
      if (holidayClash(seen, h)) return
      seen.push(h)
      const had = map.get(h.date)
      map.set(h.date, had ? had + ' and ' + holidayLabel(h) : holidayLabel(h))
    })
  }
  const active = p.shiftTemplatesActive === true
  const from = isDay(p.shiftTemplatesFrom) ? (p.shiftTemplatesFrom as string) : ''
  const fn = (d: string) => {
    if (!active || !isDay(d)) return ''
    if (from && d < from) return ''
    return map.get(d) ?? ''
  }
  return { map, fn }
}

// ---- counting ---------------------------------------------------------------------------------------------------------
export interface CountResult {
  days: number
  dates: string[]
  skipped: Array<{ d: string; why: string }>
  error: string
}
/** hleaveCountDays: Sundays (a Mon-Sat week) and public holidays inside the range do not use any leave. */
export function countDays(from: unknown, to: unknown, half: boolean, holidayOf?: (d: string) => string): CountResult {
  const out: CountResult = { days: 0, dates: [], skipped: [], error: '' }
  if (!isDay(from) || !isDay(to) || to < from) {
    out.error = 'Pick a real From day and a To day that is not before it.'
    return out
  }
  if (num(to) - num(from) + 1 > SPAN_MAX) {
    out.error = 'A request can cover at most ' + SPAN_MAX + ' days. Split it into two.'
    return out
  }
  if (half && from !== to) {
    out.error = 'A half day is one day: set From and To to the same day.'
    return out
  }
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (dow(d) === 0) {
      out.skipped.push({ d, why: 'Sunday' })
      continue
    }
    const hn = typeof holidayOf === 'function' ? holidayOf(d) : ''
    if (hn) {
      out.skipped.push({ d, why: 'Holiday: ' + hn })
      continue
    }
    out.dates.push(d)
  }
  if (!out.dates.length) {
    out.error = half ? 'That day is a Sunday or a public holiday, so no leave is needed.' : 'Every day in that range is a Sunday or a public holiday, so no leave is needed.'
    return out
  }
  out.days = half ? 0.5 : out.dates.length
  return out
}

// ---- balances (derived, never stored) ---------------------------------------------------------------------------------
type RowLike = Partial<LeaveRow> & { _id?: string }
const dayShare = (r: RowLike, hv = 0.5) => (r && r.halfDay === true ? hv : 1)
/** hleaveDaysInYear: days of one request that fall in `year` (a request over New Year is split by its counted days). A half-day counts `hv` (0.5 or 1). */
export function daysInYear(r: RowLike | null | undefined, year: number | string, ys?: unknown, hv = 0.5): number {
  if (!r || !Array.isArray(r.dates)) return 0
  const y = String(year)
  if (leaveYearStartOf(ys) !== YEAR_START_DEFAULT) {
    const w = leaveYearRange(y, ys)
    return r.dates.filter((d) => typeof d === 'string' && isDay(d) && d >= w.from && d <= w.to).length * dayShare(r, hv)
  }
  return r.dates.filter((d) => typeof d === 'string' && d.slice(0, 4) === y).length * dayShare(r, hv)
}
/** One absence with no request: the day and how much of it (1, or 0.5 for the open half of a half-day leave). */
export interface Absence {
  d: string
  n: number
}
/** A stored reversal (leave_adjustments): an approver found the absence on `date` was approved. Its id is employeeId + '_' + date, so a day can be reversed once. */
export interface AdjustmentLike {
  employeeId?: string
  employeeName?: string
  employeeUsername?: string
  date?: string
  type?: string
  days?: number
  reason?: string
  by?: string
  byName?: string
  createdAt?: number
}
export interface AutoEvent {
  d: string
  /** how much of the day was absent */
  n: number
  /** what came off, per type (empty when reversed or when nothing was left) */
  taken: Array<{ type: LeaveType; days: number }>
  /** the part nothing covered: it stays an absence and pay is docked */
  cut: number
  reversed: boolean
  reversedBy?: string
  reason?: string
  /** a reversed day: the type it had come off (stored on the reversal) */
  backOn?: LeaveType | ''
}
export interface BalanceLine {
  allowance: number | null
  /** approved requests (days of this type, including days a request of another type spilled over onto it) */
  used: number
  pending: number
  /** taken automatically for absences with no request */
  auto: number
  remaining: number | null
}
export interface Allocation {
  lines: Record<LeaveType, BalanceLine>
  events: AutoEvent[]
  /** days of requests nothing covered (only an old or hand-edited document can cause it; fits() refuses a new one) */
  short: number
}
/**
 * The ONE function that decides what comes off what, for one person and one leave year. Everything else (balances, the worker list, payroll, reports) reads it.
 *  1. Requests first: approved ones, then pending (they reserve their days). A request takes its own type first and, if that runs short, the next type in SPILL
 *     (an Annual request that runs past Annual takes the rest from Casual). Single-type chains go first so the order of requests cannot change the total.
 *  2. Then absences with no request, in date order (autoDeduct on): the first type in AUTO_ORDER with days left (Annual is skipped on a day before the person's Annual start, see annualStart); a half-day absence takes 0.5; what nothing covers is `cut`.
 *  3. A day an approver reversed takes nothing and is not an absence either (it was approved). Sick leave is never taken automatically.
 * Nothing is stored: the same inputs always give the same answer.
 */
export function allocate(pol: LeavePolicy | null, requests: RowLike[], empId: string, year: number | string, absences: Absence[] = [], adjustments: AdjustmentLike[] = [], join = ''): Allocation {
  const ys = pol?.yearStart
  const hv = pol?.halfDayValue ?? 0.5
  const rem = {} as Record<LeaveType, number>
  const usedBy = {} as Record<LeaveType, number>
  const pendBy = {} as Record<LeaveType, number>
  const autoBy = {} as Record<LeaveType, number>
  for (const t of LEAVE_TYPES) {
    rem[t] = pol && pol.allowance && pol.allowance[t] != null ? (pol.allowance[t] as number) : 0
    usedBy[t] = pendBy[t] = autoBy[t] = 0
  }
  let short = 0
  const mine = (Array.isArray(requests) ? requests : [])
    .filter((r) => r && r.employeeId === empId && leaveTypeOk(r.type))
    .sort((a, b) => SPILL[a.type as LeaveType].length - SPILL[b.type as LeaveType].length || String(a.from || '').localeCompare(String(b.from || '')) || (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || String(a._id || '').localeCompare(String(b._id || '')))
  for (const status of ['approved', 'pending']) {
    const bucket = status === 'approved' ? usedBy : pendBy
    for (const r of mine) {
      if (r.status !== status) continue
      let amt = daysInYear(r, year, ys, hv)
      for (const t of SPILL[r.type as LeaveType]) {
        const take = Math.min(Math.max(rem[t], 0), amt)
        rem[t] -= take
        bucket[t] += take
        amt -= take
      }
      if (amt > 0) {
        short += amt
        rem[r.type as LeaveType] -= amt
        bucket[r.type as LeaveType] += amt
      }
    }
  }
  const events: AutoEvent[] = []
  if (pol && pol.autoDeduct && absences.length) {
    const w = leaveYearRange(year, ys)
    const rev = new Map<string, AdjustmentLike>()
    for (const a of Array.isArray(adjustments) ? adjustments : []) if (a && a.employeeId === empId && typeof a.date === 'string') rev.set(a.date, a)
    const list = absences.filter((a) => a && isDay(a.d) && a.d >= w.from && a.d <= w.to && (!pol.from || a.d >= pol.from)).sort((a, b) => a.d.localeCompare(b.d))
    for (const a of list) {
      const adj = rev.get(a.d)
      const order = AUTO_ORDER.filter((t) => t !== 'annual' || annualOpenOn(pol, join, a.d))
      if (adj) {
      const back = leaveTypeOk(adj.type) ? adj.type : order.find((t) => rem[t] >= a.n) || ''
        events.push({ d: a.d, n: a.n, taken: [], cut: 0, reversed: true, reversedBy: String(adj.byName || adj.by || ''), reason: String(adj.reason || ''), backOn: back })
        continue
      }
      let left = a.n
      const taken: AutoEvent['taken'] = []
      for (const t of order) {
        if (left <= 0) break
        const take = Math.min(Math.max(rem[t], 0), left)
        if (take > 0) {
          rem[t] -= take
          autoBy[t] += take
          left -= take
          taken.push({ type: t, days: take })
        }
      }
      events.push({ d: a.d, n: a.n, taken, cut: left, reversed: false })
    }
  }
  const lines = {} as Record<LeaveType, BalanceLine>
  for (const t of LEAVE_TYPES) {
    const allow = pol && pol.allowance ? pol.allowance[t] : null
    lines[t] = { allowance: allow, used: usedBy[t], pending: pendBy[t], auto: autoBy[t], remaining: allow == null ? null : allow - usedBy[t] - pendBy[t] - autoBy[t] }
  }
  return { lines, events, short }
}
/** hleaveUsed: the raw days of APPROVED/PENDING requests of one type in a year, before any spill-over (kept for the exit settlement, which reads it). */
export function used(requests: RowLike[], empId: string, type: string, year: number | string, statuses: string[], ys?: unknown, hv = 0.5): number {
  let n = 0
  ;(Array.isArray(requests) ? requests : []).forEach((r) => {
    if (!r || r.employeeId !== empId || r.type !== type || statuses.indexOf(r.status as string) < 0) return
    n += daysInYear(r, year, ys, hv)
  })
  return n
}
/** hleaveBalance: remaining = allowance - used - pending - taken automatically. `auto` carries the person's absences (and reversals) when auto-deduct is wanted in the figures. */
export function balance(pol: LeavePolicy | null, requests: RowLike[], empId: string, year: number | string, auto?: { absences: Absence[]; adjustments: AdjustmentLike[] }, join = ''): Record<LeaveType, BalanceLine> {
  return allocate(pol, requests, empId, year, auto?.absences, auto?.adjustments, join).lines
}
/** What auto-deduction does to a list of absences, over every leave year they touch: the events (taken / cut / reversed) in date order. */
export function deriveAuto(pol: LeavePolicy | null, requests: RowLike[], empId: string, absences: Absence[], adjustments: AdjustmentLike[] = [], join = ''): AutoEvent[] {
  if (!pol || !pol.active || !pol.autoDeduct || !absences.length) return []
  const years = new Set<string>()
  for (const a of absences) years.add(leaveYearOf(a.d, pol.yearStart))
  const out: AutoEvent[] = []
  for (const y of Array.from(years).sort()) if (y) out.push(...allocate(pol, requests, empId, y, absences, adjustments, join).events)
  return out.sort((a, b) => a.d.localeCompare(b.d))
}
/** The first day an absence can be taken from leave: the later of leaveFrom and the start of the leave year that holds `startDay`. */
export function autoFromDay(pol: LeavePolicy | null, startDay: string): string {
  const y = leaveYearOf(startDay, pol?.yearStart)
  const ys = y ? leaveYearFrom(y, pol?.yearStart) : startDay
  return pol && pol.from && pol.from > ys ? pol.from : ys
}
/** Is auto-deduction in force on this day? (leave on, from leaveFrom, and the switch on.) Before that nothing changes anywhere. */
export function autoOn(pol: LeavePolicy | null | undefined, day: string): boolean {
  return !!pol && pol.autoDeduct && leaveActiveOn(pol, day)
}

/** _hleaveFits: do the request's own days fit what is left? Returns '' or the reason it does not. `auto` = the person's absences so far (days already taken automatically are not available). */
export function fits(pol: LeavePolicy | null, requests: RowLike[], row: RowLike, statuses: string[], except: string | null, auto?: { absences: Absence[]; adjustments: AdjustmentLike[] }, join = ''): string {
  if (!leaveTypeOk(row.type)) return ''
  const type = row.type as LeaveType
  const aStart = type === 'annual' ? annualStart(pol, join) : ''
  if (aStart && (row.dates || []).some((d) => d < aStart)) return annualStartLine(pol, aStart) + ' Pick Casual or Sick leave, or a day from that date.'
  const allow = pol && pol.allowance ? pol.allowance[type] : null
  const lab = leaveTypeLabel(type)
  if (allow == null) return lab + ' has no yearly allowance set yet. The owners must confirm it with the accountant and enter it in Policy Engine before it can be used.'
  const others = (Array.isArray(requests) ? requests : []).filter((r) => r && r._id !== except && statuses.indexOf(r.status as string) >= 0)
  const years: Record<string, boolean> = {}
  ;(row.dates || []).forEach((d) => {
    years[leaveYearOf(d, pol?.yearStart)] = true
  })
  const hv = pol?.halfDayValue ?? 0.5
  for (const y of Object.keys(years)) {
    const before = allocate(pol, others, row.employeeId as string, y, auto?.absences, auto?.adjustments, join)
    const after = allocate(pol, others.concat([{ ...row, _id: '__new__', status: 'pending', createdAt: Number.MAX_SAFE_INTEGER } as RowLike]), row.employeeId as string, y, auto?.absences, auto?.adjustments, join)
    if (after.short > before.short + 1e-9) {
      const mine = daysInYear(row, y, pol?.yearStart, hv)
      const chain = SPILL[type]
      const left = chain.reduce((n, t) => n + Math.max(0, before.lines[t].remaining ?? 0), 0)
      if (chain.length > 1) return lab + ' for ' + y + ': ' + left + ' day(s) left in ' + chain.map((t) => LEAVE_TYPE_INFO[t].label.replace(' leave', '')).join(' and ') + ' together, and this request needs ' + mine + '.'
      return lab + ' for ' + y + ': ' + left + ' day(s) left of ' + allow + ', and this request needs ' + mine + '.'
    }
  }
  return ''
}

/**
 * A worker's own request must fit what the screen shows as left: the balance AFTER the days taken automatically for absences (fits() lets a request
 * go first and the absences give way, which is right for an approver entering leave, but the worker's tile says "0 left"). '' or the reason it does not fit.
 */
export function fitsAfterAuto(pol: LeavePolicy | null, requests: RowLike[], row: RowLike, auto: { absences: Absence[]; adjustments: AdjustmentLike[] }, join = ''): string {
  if (!leaveTypeOk(row.type) || !pol) return ''
  const type = row.type as LeaveType
  const others = (Array.isArray(requests) ? requests : []).filter((r) => r && ['approved', 'pending'].indexOf(r.status as string) >= 0)
  const hv = pol.halfDayValue ?? 0.5
  const years: Record<string, boolean> = {}
  ;(row.dates || []).forEach((d) => {
    years[leaveYearOf(d, pol.yearStart)] = true
  })
  for (const y of Object.keys(years)) {
    const before = allocate(pol, others, row.employeeId as string, y, auto.absences, auto.adjustments, join)
    const left = SPILL[type].reduce((n, t) => n + Math.max(0, before.lines[t].remaining ?? 0), 0)
    const need = daysInYear(row, y, pol.yearStart, hv)
    if (need > left + 1e-9) return leaveTypeLabel(type) + ' for ' + y + ': ' + left + ' day(s) left after the days taken for absences, and this request needs ' + need + '.'
  }
  return ''
}

/** _hleaveOverlap: two requests of one person overlap when they share a counted day. Only pending and approved ones count. */
export function overlap(requests: RowLike[], empId: string, dates: string[], except: string | null): RowLike | null {
  const mine: Record<string, boolean> = {}
  ;(dates || []).forEach((d) => {
    mine[d] = true
  })
  const hit = (Array.isArray(requests) ? requests : []).find(
    (r) => r && r._id !== except && r.employeeId === empId && (r.status === 'pending' || r.status === 'approved') && Array.isArray(r.dates) && r.dates.some((d) => mine[d]),
  )
  return hit || null
}

// ---- the document: validate and build ---------------------------------------------------------------------------------
export interface LeaveInput {
  type?: unknown
  from?: unknown
  to?: unknown
  halfDay?: unknown
  reason?: unknown
}
export interface EmpLike {
  _id?: string
  id?: string
  name?: string
  username?: string
}
export interface ValidateCtx {
  /** the approver's role codes */
  codes?: readonly string[]
  emp?: EmpLike | null
  policy?: LeavePolicy
  holidayOf?: (d: string) => string
  today?: string
  requests?: RowLike[]
  /** this person's absences with no request, and the reversals, when auto-deduct is on (days already taken automatically are not available to a new request) */
  absences?: Absence[]
  adjustments?: AdjustmentLike[]
  /** the person's usable join date ('' = unknown, which counts as eligible for Annual) */
  join?: string
  /** A worker's own request: a start day before today is refused (owners and HR may enter an earlier day for a person). */
  noPast?: boolean
  /** A worker's own request: it must also fit what is left after the days taken automatically for absences (needs `absences` to be given). */
  afterAbsences?: boolean
}
export interface Validated {
  ok: boolean
  errors: string[]
  value: { type: unknown; from: unknown; to: unknown; halfDay: boolean; days: number; dates: string[]; reason: string; skipped: CountResult['skipped'] }
}
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** The half-day limit: one person may have at most `halfDayMonthlyCap` half-day requests (pending or approved) in a calendar month. '' = fine, else the plain refusal. */
export function halfDayCapError(pol: LeavePolicy | null, requests: RowLike[], empId: string, day: string, name: string): string {
  const cap = pol ? pol.halfDayMonthlyCap : 1
  if (cap <= 0) return 'Half-days are not available. Ask for a full day.'
  const ym = String(day).slice(0, 7)
  const have = (Array.isArray(requests) ? requests : []).filter((r) => r && r.employeeId === empId && r.halfDay === true && (r.status === 'pending' || r.status === 'approved') && String(r.from || '').slice(0, 7) === ym)
  if (have.length < cap) return ''
  const m = MONTH_NAMES[+ym.slice(5, 7) - 1] || ym
  return 'Only ' + cap + (cap === 1 ? ' half-day' : ' half-days') + ' a month. ' + name + ' already has ' + have.length + ' in ' + m + ' (' + have.map((r) => r.from).join(', ') + '). Pick a day in another month, or ask for a full day.'
}
/** hleaveValidate: strict, every problem is listed. */
export function validateLeave(input: LeaveInput | null | undefined, ctx: ValidateCtx = {}): Validated {
  const errors: string[] = []
  const o = (input && typeof input === 'object' ? input : {}) as LeaveInput
  const pol = ctx.policy || leavePolicy({})
  if (!ctx.emp || !(ctx.emp._id || ctx.emp.id)) errors.push('Pick a person.')
  if (!pol.active) errors.push('Leave is switched off. An owner turns it on in Policy Engine (Leave Active).')
  if (!leaveTypeOk(o.type)) errors.push('Pick the type of leave.')
  const reason = clean(o.reason)
  if (reason.length < REASON_MIN) errors.push('Write the reason (at least ' + REASON_MIN + ' characters).')
  else if (reason.length > REASON_MAX) errors.push('The reason can be at most ' + REASON_MAX + ' characters.')
  const half = o.halfDay === true
  const c = countDays(o.from, o.to, half, ctx.holidayOf)
  if (c.error) errors.push(c.error)
  else {
    if (pol.from && (o.from as string) < pol.from) errors.push('Leave counts from ' + pol.from + '. An earlier day cannot be entered.')
    const today = ctx.today || todayKarachi()
    if (ctx.noPast && (o.from as string) < today) errors.push('Pick today or a later day. For a day that has already passed, ask HR to enter it.')
    if ((o.to as string) > addDays(today, 366)) errors.push('That is more than a year ahead.')
  }
  const eid = (ctx.emp && (ctx.emp._id || ctx.emp.id)) as string
  const value = { type: o.type, from: o.from, to: o.to, halfDay: half, days: c.days, dates: c.dates, reason, skipped: c.skipped }
  if (!errors.length) {
    const hit = overlap(ctx.requests || [], eid, c.dates, null)
    if (hit) errors.push((ctx.emp!.name || 'This person') + ' already has ' + hit.status + ' leave (' + hit.from + (hit.to !== hit.from ? ' to ' + hit.to : '') + ') on one of those days.')
    else {
      const cap = half ? halfDayCapError(pol, ctx.requests || [], eid, c.dates[0], ctx.emp!.name || 'This person') : ''
      if (cap) errors.push(cap)
      else {
        const auto = autoOn(pol, c.dates[0]) ? { absences: ctx.absences || [], adjustments: ctx.adjustments || [] } : undefined
        const fit = fits(pol, ctx.requests || [], { employeeId: eid, type: o.type as LeaveType, halfDay: half, dates: c.dates }, ['approved', 'pending'], null, auto, ctx.join || '')
        if (fit) errors.push(fit)
        else if (ctx.afterAbsences && auto) {
          const fa = fitsAfterAuto(pol, ctx.requests || [], { employeeId: eid, type: o.type as LeaveType, halfDay: half, dates: c.dates }, auto, ctx.join || '')
          if (fa) errors.push(fa)
        }
      }
    }
  }
  return { ok: errors.length === 0, errors, value }
}

export type BuildResult = { data: Omit<LeaveRow, '_id'>; skipped: CountResult['skipped'] } | { error: string; errors?: string[] }

/**
 * hleaveBuild: the document for a NEW request entered by an approver for a person (onBehalf = true unless they enter their own).
 * The original refuses anyone who is not afnan, ammar or mustafa; `buildSelf` below is the worker's own request.
 */
export function buildLeave(emp: EmpLike, input: LeaveInput, by: string, byName: string, at: number, ctx: ValidateCtx = {}): BuildResult {
  const c2 = { ...ctx, emp }
  if (!leaveCan(by, ctx.codes)) return { error: 'Only Afnan, Ammar and Mustafa can enter leave.' }
  if (!approverListed(ctx.policy, by, ctx.codes)) return { error: NOT_LISTED }
  const v = validateLeave(input, c2)
  if (!v.ok) return { error: v.errors[0], errors: v.errors }
  const x = v.value
  const data = {
    employeeId: (emp._id || emp.id) as string, employeeName: String(emp.name || '').slice(0, 80), employeeUsername: String(emp.username || '').slice(0, 64),
    type: x.type as LeaveType, from: x.from as string, to: x.to as string, halfDay: x.halfDay, days: x.days, dates: x.dates, reason: x.reason, status: 'pending' as LeaveStatus,
    requestedBy: String(by), requestedByName: String(byName || '').slice(0, 60), onBehalf: String(emp.username || '') !== String(by), createdAt: Number(at) || 0,
    decidedBy: '', decidedByName: '', decidedAt: 0, note: '', rev: 1, edits: [] as LeaveRow['edits'],
  }
  return { data, skipped: x.skipped }
}

/**
 * The worker's OWN request (leave-self in the mock): the same document as buildLeave, validated by the same function, with
 * requestedBy = the worker's own login name and onBehalf = false. The portal sends it only when `selfService` is on; the rule
 * hleaveSelfOk accepts it for the person's own employee record only. The decision fields go blank because HR's decision needs those keys.
 */
export function buildSelf(emp: EmpLike, input: LeaveInput, byName: string, at: number, ctx: ValidateCtx = {}): BuildResult {
  const v = validateLeave(input, { ...ctx, emp })
  if (!v.ok) return { error: v.errors[0], errors: v.errors }
  const x = v.value
  const data = {
    employeeId: (emp._id || emp.id) as string, employeeName: String(emp.name || '').slice(0, 80), employeeUsername: String(emp.username || '').slice(0, 64),
    type: x.type as LeaveType, from: x.from as string, to: x.to as string, halfDay: x.halfDay, days: x.days, dates: x.dates, reason: x.reason, status: 'pending' as LeaveStatus,
    requestedBy: String(emp.username || ''), requestedByName: String(byName || '').slice(0, 60), onBehalf: false, createdAt: Number(at) || 0,
    decidedBy: '', decidedByName: '', decidedAt: 0, note: '', rev: 1, edits: [] as LeaveRow['edits'],
  }
  return { data, skipped: x.skipped }
}

const oldState = (r: LeaveRow) => ({ status: r.status, decidedBy: r.decidedBy, decidedByName: r.decidedByName, decidedAt: r.decidedAt, note: r.note, rev: r.rev })

export type LeaveAction = 'approve' | 'reject' | 'cancel'
export interface DecideCtx {
  emp?: EmpLike | null
  join?: string
  policy?: LeavePolicy
  requests?: RowLike[]
  absences?: Absence[]
  adjustments?: AdjustmentLike[]
  codes?: readonly string[]
}
/**
 * hleaveDecideBuild: approve (pending only; never your own request; a paid type must fit the balance and have an allowance set),
 * reject (pending only, note of 10+), cancel (pending or approved, note of 10+). The OLD decision state is appended to `edits`.
 */
export function decideLeave(prev: LeaveRow | null | undefined, action: string, note: unknown, by: string, byName: string, at: number, ctx: DecideCtx = {}): { data: Omit<LeaveRow, '_id'> } | { error: string } {
  if (!prev || typeof prev !== 'object' || (LEAVE_STATUSES as readonly string[]).indexOf(prev.status) < 0) return { error: 'There is nothing to decide.' }
  if (!leaveCan(by, ctx.codes)) return { error: 'Only Afnan, Ammar and Mustafa can decide leave.' }
  if (!approverListed(ctx.policy, by, ctx.codes)) return { error: NOT_LISTED }
  const n = clean(note)
  const to = ({ approve: 'approved', reject: 'rejected', cancel: 'cancelled' } as Record<string, LeaveStatus>)[action]
  if (!to) return { error: 'Unknown action.' }
  if (to === 'approved') {
    if (prev.status !== 'pending') return { error: 'Only a pending request can be approved (this one is ' + prev.status + ').' }
    if (String(prev.employeeUsername || '') === String(by) || (ctx.emp && String(ctx.emp.username || '') === String(by))) return { error: 'You cannot approve your own leave request. Another approver must.' }
    const pol = ctx.policy || leavePolicy({})
    if (!pol.active) return { error: 'Leave is switched off. An owner turns it on in Policy Engine (Leave Active).' }
    const auto = autoOn(pol, (prev.dates && prev.dates[0]) || prev.from) ? { absences: ctx.absences || [], adjustments: ctx.adjustments || [] } : undefined
    const fit = fits(pol, ctx.requests || [], prev, ['approved'], prev._id ?? null, auto, ctx.join || '')
    if (fit) return { error: fit }
    const hit = overlap((ctx.requests || []).filter((r) => r && r.status === 'approved'), prev.employeeId, prev.dates, prev._id ?? null)
    if (hit) return { error: 'Approved leave (' + hit.from + (hit.to !== hit.from ? ' to ' + hit.to : '') + ') already covers one of those days.' }
    if (n.length > NOTE_MAX) return { error: 'The note can be at most ' + NOTE_MAX + ' characters.' }
  } else {
    if (to === 'rejected' && prev.status !== 'pending') return { error: 'Only a pending request can be rejected (this one is ' + prev.status + ').' }
    if (to === 'cancelled' && prev.status !== 'pending' && prev.status !== 'approved') return { error: 'A ' + prev.status + ' request cannot be cancelled.' }
    if (n.length < NOTE_MIN) return { error: 'Write why (at least ' + NOTE_MIN + ' characters): it is kept as the record.' }
    if (n.length > NOTE_MAX) return { error: 'The note can be at most ' + NOTE_MAX + ' characters.' }
  }
  const old = Array.isArray(prev.edits) ? prev.edits : []
  if (old.length >= EDITS_MAX) return { error: 'This request has been changed too many times. Ask an owner.' }
  const data = { ...prev, status: to, decidedBy: String(by), decidedByName: String(byName || '').slice(0, 60), decidedAt: Number(at) || 0, note: n, rev: (Number(prev.rev) || 1) + 1, edits: old.concat([oldState(prev)]) }
  delete (data as { _id?: string })._id
  return { data }
}

// ---- payslip guard (js/hrm-corrections.js:300-321, used by hleaveDecide) -----------------------------------------------
export interface SlipLike {
  employeeId?: string
  status?: string
  periodStart?: string
  periodEnd?: string
  month?: string
}
/** _hcorrSlipSpan */
export function slipSpan(sl: SlipLike | null | undefined): { start: string; end: string } | null {
  if (!sl) return null
  if (isDay(sl.periodStart) && isDay(sl.periodEnd) && sl.periodEnd >= sl.periodStart) return { start: sl.periodStart, end: sl.periodEnd }
  if (/^\d{4}-\d{2}$/.test(String(sl.month || ''))) {
    const y = +sl.month!.slice(0, 4)
    const m = +sl.month!.slice(5, 7)
    return { start: sl.month + '-01', end: sl.month + '-' + String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0') }
  }
  return null
}
/** hcorrSlipState: 'paid' blocks (the payslip is final), 'approved' needs an explicit confirm, a draft does not count. */
export function slipState(empId: string, date: string, slips: SlipLike[]): { state: 'none' | 'paid' | 'approved'; span: { start: string; end: string } | null } {
  const out: { state: 'none' | 'paid' | 'approved'; span: { start: string; end: string } | null } = { state: 'none', span: null }
  ;(Array.isArray(slips) ? slips : []).forEach((sl) => {
    if (!sl || sl.employeeId !== empId) return
    const sp = slipSpan(sl)
    if (!sp || date < sp.start || date > sp.end) return
    if (sl.status === 'paid') {
      out.state = 'paid'
      out.span = sp
    } else if (sl.status === 'approved' && out.state !== 'paid') {
      out.state = 'approved'
      out.span = sp
    }
  })
  return out
}
/** _hleaveSlipGuard, pure half: what the person's payslips say about these days. */
export function slipGuard(empId: string, dates: string[], slips: SlipLike[]): { block: string; needsConfirm: boolean; text: string } {
  let paid: { d: string; span: { start: string; end: string } } | null = null
  let approved: { d: string; span: { start: string; end: string } } | null = null
  ;(dates || []).forEach((d) => {
    const g = slipState(empId, d, slips)
    if (g.state === 'paid' && !paid) paid = { d, span: g.span! }
    else if (g.state === 'approved' && !approved) approved = { d, span: g.span! }
  })
  if (paid) {
    const p = paid as { d: string; span: { start: string; end: string } }
    return { block: 'The day ' + p.d + ' is inside a PAID payslip (' + p.span.start + ' to ' + p.span.end + '). A paid payslip is final, so leave on it cannot be changed. Nothing was changed.', needsConfirm: false, text: '' }
  }
  if (approved) {
    const a = approved as { d: string; span: { start: string; end: string } }
    return { block: '', needsConfirm: true, text: 'The day ' + a.d + ' is inside an APPROVED payslip (' + a.span.start + ' to ' + a.span.end + ') that is not paid yet. Leave does not change that payslip: it keeps its old figures until it is recalculated and approved again.' }
  }
  return { block: '', needsConfirm: false, text: '' }
}
