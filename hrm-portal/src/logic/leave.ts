// Leave day math and rules: a TypeScript port of js/hrm-leave.js (the main app's leave module, Dec 2026). Pure functions, no I/O.
// Every function below has the original's name in its comment and a parity test (tests/leave.parity.test.ts) that loads the ORIGINAL
// file and runs both on the same inputs. Days are Karachi calendar days as plain YYYY-MM-DD text: no device clock, no time zone maths.

export const LEAVE_APPROVERS = ['afnan', 'ammar', 'mustafa'] as const // HLEAVE_USERS = firestore.rules isHrmExcuser(), by email local part
export const LEAVE_TYPES = ['annual', 'casual', 'sick', 'unpaid'] as const
export type LeaveType = (typeof LEAVE_TYPES)[number]
export const LEAVE_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const
export type LeaveStatus = (typeof LEAVE_STATUSES)[number]
export const LEAVE_TYPE_INFO: Record<LeaveType, { label: string; paid: boolean; key: string }> = {
  annual: { label: 'Annual leave', paid: true, key: 'leaveDaysAnnual' },
  casual: { label: 'Casual leave', paid: true, key: 'leaveDaysCasual' },
  sick: { label: 'Sick leave', paid: true, key: 'leaveDaysSick' },
  unpaid: { label: 'Unpaid leave', paid: false, key: '' },
}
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
  invalid: string[]
}

/** hleaveCan */
export function leaveCan(u: unknown): boolean {
  return (LEAVE_APPROVERS as readonly string[]).indexOf(String(u == null ? '' : u)) >= 0
}
/** hleaveTypeLabel */
export function leaveTypeLabel(t: unknown): string {
  return (LEAVE_TYPE_INFO as Record<string, { label: string }>)[String(t)]?.label ?? String(t || '')
}
/** hleaveIsPaid */
export function leaveIsPaid(t: unknown): boolean {
  return !!(LEAVE_TYPE_INFO as Record<string, { paid: boolean }>)[String(t)]?.paid
}

// ---- days -----------------------------------------------------------------------------------------------------------
/** _hleaveIsDay */
export function isDay(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)))
  return d.getUTCFullYear() === +s.slice(0, 4) && d.getUTCMonth() === +s.slice(5, 7) - 1 && d.getUTCDate() === +s.slice(8, 10)
}
const num = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 86400000
const key = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10)
/** _hleaveAdd */
export const addDays = (s: string, n: number) => key(num(s) + n)
/** _hleaveDow (0 = Sunday) */
export const dow = (s: string) => new Date(num(s) * 86400000).getUTCDay()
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
    if (!k) continue
    const raw = src[k]
    if (raw === undefined || raw === null || raw === '') continue
    const n = Number(raw)
    if (isFinite(n) && Math.floor(n) === n && n >= 0 && n <= 366) allowance[t] = n > 0 ? n : null
    else invalid.push(k)
  }
  return { active: src.leaveActive === true, from: isDay(src.leaveFrom) ? (src.leaveFrom as string) : '', yearStart: leaveYearStartOf(src.leaveYearStart), allowance, invalid }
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

/**
 * hleaveHolidayFn (with hshiftPolicy / hshiftHolidayOf, js/hrm-shifts.js:173-229): a public holiday only counts while department shift
 * templates are in force that day (shiftTemplatesActive, from shiftTemplatesFrom). Returns day -> holiday name or ''.
 */
export function holidayFn(policies: unknown): (d: string) => string {
  const p = (policies && typeof policies === 'object' ? policies : {}) as Record<string, unknown>
  const map = new Map<string, string>()
  const raw = p.holidays
  if (Array.isArray(raw)) {
    raw.forEach((x) => {
      const o = x as { date?: unknown; name?: unknown } | null
      const ok = !!o && typeof o === 'object' && !Array.isArray(o) && isDay(o.date)
      const name = ok && typeof o!.name === 'string' ? (o!.name as string).trim().replace(/\s+/g, ' ') : ''
      if (!ok || !name || name.length > 60 || map.has(o!.date as string) || map.size >= 60) return
      map.set(o!.date as string, name)
    })
  }
  const active = p.shiftTemplatesActive === true
  const from = isDay(p.shiftTemplatesFrom) ? (p.shiftTemplatesFrom as string) : ''
  return (d: string) => {
    if (!active || !isDay(d)) return ''
    if (from && d < from) return ''
    return map.get(d) ?? ''
  }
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
const dayShare = (r: RowLike) => (r && r.halfDay === true ? 0.5 : 1)
/** hleaveDaysInYear: days of one request that fall in `year` (a request over New Year is split by its counted days). */
export function daysInYear(r: RowLike | null | undefined, year: number | string, ys?: unknown): number {
  if (!r || !Array.isArray(r.dates)) return 0
  const y = String(year)
  if (leaveYearStartOf(ys) !== YEAR_START_DEFAULT) {
    const w = leaveYearRange(y, ys)
    return r.dates.filter((d) => typeof d === 'string' && isDay(d) && d >= w.from && d <= w.to).length * dayShare(r)
  }
  return r.dates.filter((d) => typeof d === 'string' && d.slice(0, 4) === y).length * dayShare(r)
}
/** hleaveUsed */
export function used(requests: RowLike[], empId: string, type: string, year: number | string, statuses: string[], ys?: unknown): number {
  let n = 0
  ;(Array.isArray(requests) ? requests : []).forEach((r) => {
    if (!r || r.employeeId !== empId || r.type !== type || statuses.indexOf(r.status as string) < 0) return
    n += daysInYear(r, year, ys)
  })
  return n
}
export interface BalanceLine {
  allowance: number | null
  used: number
  pending: number
  remaining: number | null
}
/** hleaveBalance: remaining = allowance - used - pending. Unpaid has no allowance. */
export function balance(pol: LeavePolicy | null, requests: RowLike[], empId: string, year: number | string): Record<LeaveType, BalanceLine> {
  const out = {} as Record<LeaveType, BalanceLine>
  for (const t of LEAVE_TYPES) {
    const allow = pol && pol.allowance ? pol.allowance[t] : null
    const u = used(requests, empId, t, year, ['approved'], pol?.yearStart)
    const pending = used(requests, empId, t, year, ['pending'], pol?.yearStart)
    out[t] = { allowance: allow, used: u, pending, remaining: allow == null ? null : allow - u - pending }
  }
  return out
}

/** _hleaveFits: does the request's own days fit the balance? Returns '' or the reason it does not. */
export function fits(pol: LeavePolicy | null, requests: RowLike[], row: RowLike, statuses: string[], except: string | null): string {
  if (!leaveIsPaid(row.type)) return ''
  const allow = pol && pol.allowance ? pol.allowance[row.type as LeaveType] : null
  const lab = leaveTypeLabel(row.type)
  if (allow == null) return lab + ' has no yearly allowance set yet. The owners must confirm it with the accountant and enter it in Policy Engine before it can be used.'
  const others = (Array.isArray(requests) ? requests : []).filter((r) => r && r._id !== except)
  const years: Record<string, boolean> = {}
  ;(row.dates || []).forEach((d) => {
    years[leaveYearOf(d, pol?.yearStart)] = true
  })
  for (const y of Object.keys(years)) {
    const u = used(others, row.employeeId as string, row.type as string, y, statuses, pol?.yearStart)
    const mine = daysInYear(row, y, pol?.yearStart)
    if (u + mine > allow) return lab + ' for ' + y + ': ' + (allow - u) + ' day(s) left of ' + allow + ', and this request needs ' + mine + '.'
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
  emp?: EmpLike | null
  policy?: LeavePolicy
  holidayOf?: (d: string) => string
  today?: string
  requests?: RowLike[]
}
export interface Validated {
  ok: boolean
  errors: string[]
  value: { type: unknown; from: unknown; to: unknown; halfDay: boolean; days: number; dates: string[]; reason: string; skipped: CountResult['skipped'] }
}
/** hleaveValidate: strict, every problem is listed. */
export function validateLeave(input: LeaveInput | null | undefined, ctx: ValidateCtx = {}): Validated {
  const errors: string[] = []
  const o = (input && typeof input === 'object' ? input : {}) as LeaveInput
  const pol = ctx.policy || leavePolicy({})
  if (!ctx.emp || !(ctx.emp._id || ctx.emp.id)) errors.push('Pick a person.')
  if (!pol.active) errors.push('Leave is switched off. An owner turns it on in Policy Engine (Leave Active).')
  if ((LEAVE_TYPES as readonly unknown[]).indexOf(o.type) < 0) errors.push('Pick the type of leave.')
  const reason = clean(o.reason)
  if (reason.length < REASON_MIN) errors.push('Write the reason (at least ' + REASON_MIN + ' characters).')
  else if (reason.length > REASON_MAX) errors.push('The reason can be at most ' + REASON_MAX + ' characters.')
  const half = o.halfDay === true
  const c = countDays(o.from, o.to, half, ctx.holidayOf)
  if (c.error) errors.push(c.error)
  else {
    if (pol.from && (o.from as string) < pol.from) errors.push('Leave counts from ' + pol.from + '. An earlier day cannot be entered.')
    const today = ctx.today || todayKarachi()
    if ((o.to as string) > addDays(today, 366)) errors.push('That is more than a year ahead.')
  }
  const eid = (ctx.emp && (ctx.emp._id || ctx.emp.id)) as string
  const value = { type: o.type, from: o.from, to: o.to, halfDay: half, days: c.days, dates: c.dates, reason, skipped: c.skipped }
  if (!errors.length) {
    const hit = overlap(ctx.requests || [], eid, c.dates, null)
    if (hit) errors.push((ctx.emp!.name || 'This person') + ' already has ' + hit.status + ' leave (' + hit.from + (hit.to !== hit.from ? ' to ' + hit.to : '') + ') on one of those days.')
    else {
      const fit = fits(pol, ctx.requests || [], { employeeId: eid, type: o.type as LeaveType, halfDay: half, dates: c.dates }, ['approved', 'pending'], null)
      if (fit) errors.push(fit)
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
  if (!leaveCan(by)) return { error: 'Only Afnan, Ammar and Mustafa can enter leave.' }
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
 * requestedBy = the worker's own login name and onBehalf = false. The portal sends it only when `selfService` is on; today's rules
 * refuse it (leave_requests create is isHrmExcuser() only), see DECISIONS.md.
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
  policy?: LeavePolicy
  requests?: RowLike[]
}
/**
 * hleaveDecideBuild: approve (pending only; never your own request; a paid type must fit the balance and have an allowance set),
 * reject (pending only, note of 10+), cancel (pending or approved, note of 10+). The OLD decision state is appended to `edits`.
 */
export function decideLeave(prev: LeaveRow | null | undefined, action: string, note: unknown, by: string, byName: string, at: number, ctx: DecideCtx = {}): { data: Omit<LeaveRow, '_id'> } | { error: string } {
  if (!prev || typeof prev !== 'object' || (LEAVE_STATUSES as readonly string[]).indexOf(prev.status) < 0) return { error: 'There is nothing to decide.' }
  if (!leaveCan(by)) return { error: 'Only Afnan, Ammar and Mustafa can decide leave.' }
  const n = clean(note)
  const to = ({ approve: 'approved', reject: 'rejected', cancel: 'cancelled' } as Record<string, LeaveStatus>)[action]
  if (!to) return { error: 'Unknown action.' }
  if (to === 'approved') {
    if (prev.status !== 'pending') return { error: 'Only a pending request can be approved (this one is ' + prev.status + ').' }
    if (String(prev.employeeUsername || '') === String(by) || (ctx.emp && String(ctx.emp.username || '') === String(by))) return { error: 'You cannot approve your own leave request. Another approver must.' }
    const pol = ctx.policy || leavePolicy({})
    if (!pol.active) return { error: 'Leave is switched off. An owner turns it on in Policy Engine (Leave Active).' }
    const fit = fits(pol, ctx.requests || [], prev, ['approved'], prev._id ?? null)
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
interface SlipLike {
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
