// Shift timings, late / early-leave / missing-punch-out and overtime: a TypeScript port of js/hrm-shifts.js (the main app's module, Dec 2026).
// Pure functions, no I/O, no clock. Each function carries the original's name in its comment, and tests/shifts.parity.test.ts loads the ORIGINAL
// file and runs both on the same inputs (broad tables: midnight punches, Sundays, holidays, split punches, missing punch-outs).
// The CODE is the source of truth for what is live. Where the decided rules (16-17 Dec) and the code differ, this port does what the code does and
// DECISIONS.md "Phase 3" lists the difference. It works on STORED field names (shiftStart, paygrade, ...), like the main app's functions.

/* eslint-disable @typescript-eslint/no-explicit-any */
import { memoBy } from './dayMemo'
type Rec = Record<string, any>

export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
export const LEGACY_LATES_PER_DAY = 3 // HSHIFT_LEGACY_LATES_PER_DAY
export const COMPANY_START = '09:00' // HSHIFT_COMPANY_START
export const COMPANY_END = '17:00'
export const COMPANY_GRACE = 30
export const MIN_STAY_MIN = 30 // HSHIFT_MIN_STAY_MIN
/** Default cap on the minutes one early leave counts (portal-only; the main app has no cap). */
export const EARLY_MAX_DEFAULT = 120
export const HOLIDAY_MAX = 60
export const HOLIDAY_NAME_MAX = 60
/** HSHIFT_EXCUSE_USERS / HSHIFT_OT_USERS = firestore.rules isHrmExcuser(), by email local part. */
export const EXCUSE_USERS = ['afnan', 'ammar', 'mustafa'] as const
export const OT_USERS = ['afnan', 'ammar', 'mustafa'] as const
export const POLICY_EDITORS = ['afnan', 'ammar'] as const // _canEditPolicy
export const OT_KINDS = ['weekday', 'sunday', 'holiday'] as const
export const EXCUSE_KINDS = ['early', 'missingOut'] as const

export const DEPARTMENTS = [
  { key: 'cutting', label: 'Cutting', template: 'cutting' },
  { key: 'stitching', label: 'Stitching', template: 'stitching' },
  { key: 'quality_check', label: 'Quality Check', template: 'quality_check' },
  { key: 'fulfilment', label: 'Fulfilment', template: 'fulfilment' },
  { key: 'store_room', label: 'Store Room', template: 'store_room' },
  { key: 'cleaning', label: 'Cleaning', template: 'cleaning' },
  { key: 'customer_support', label: 'Customer Support', template: 'office' },
  { key: 'e_commerce', label: 'E-Commerce', template: 'office' },
] as const
export const TEMPLATE_ORDER = ['cutting', 'stitching', 'quality_check', 'fulfilment', 'store_room', 'cleaning', 'office'] as const
export type TemplateKey = (typeof TEMPLATE_ORDER)[number]
export const TEMPLATE_LABELS: Record<TemplateKey, string> = { cutting: 'Cutting', stitching: 'Stitching', quality_check: 'Quality Check', fulfilment: 'Fulfilment', store_room: 'Store Room', cleaning: 'Cleaning', office: 'Office' }

export interface Chai {
  at: string
  minutes: number
}
export interface Template {
  label: string
  start: string
  end: string
  lunchStart: string
  lunchMinutes: number
  chai: Chai[]
  workDays: number[]
  graceLate: number
  graceEarly: number
}
function tpl(label: string, start: string, end: string): Template {
  return { label, start, end, lunchStart: '13:00', lunchMinutes: 60, chai: [{ at: '11:00', minutes: 20 }, { at: '15:00', minutes: 20 }], workDays: [1, 2, 3, 4, 5, 6], graceLate: 30, graceEarly: 0 }
}
/** The decided table (HSHIFT_DEFAULT_TEMPLATES). */
export const DEFAULT_TEMPLATES: Record<TemplateKey, Template> = {
  cutting: tpl('Cutting', '09:00', '19:00'),
  stitching: tpl('Stitching', '09:00', '19:00'),
  quality_check: tpl('Quality Check', '10:00', '19:00'),
  fulfilment: tpl('Fulfilment', '10:00', '19:00'),
  store_room: tpl('Store Room', '10:00', '19:00'),
  cleaning: tpl('Cleaning', '09:00', '18:00'),
  office: tpl('Office', '09:00', '17:00'),
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x))
const isDayStr = memoBy((s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(s + 'T00:00:00Z')
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
})
export function isDay(s: unknown): s is string {
  return typeof s === 'string' && isDayStr(s)
}
const dowOfDay = memoBy((s: string): number => new Date(s + 'T00:00:00Z').getUTCDay())
/** 0 = Sunday; -1 = not a day. */
export function dow(s: unknown): number {
  return typeof s === 'string' && isDayStr(s) ? dowOfDay(s) : -1
}
export const timeOk = (t: unknown): t is string => typeof t === 'string' && TIME_RE.test(t)
const intIn = (n: unknown, lo: number, hi: number) => typeof n === 'number' && isFinite(n) && Math.floor(n) === n && n >= lo && n <= hi
const minOfRaw = (t: string): number => {
  const p = t.split(':')
  return Number(p[0]) * 60 + Number(p[1])
}
const minOfStr = memoBy(minOfRaw)
export function minOf(t: string): number {
  return typeof t === 'string' ? minOfStr(t) : minOfRaw(t)
}

/** hshiftTime12: "13:05" to "1:05 pm"; anything that is not an HH:MM time comes back unchanged. */
export function time12(t: unknown): string {
  if (!timeOk(t)) return t == null ? '' : String(t)
  const h = Number(t.slice(0, 2)),
    m = t.slice(3)
  const h12 = h % 12 === 0 ? 12 : h % 12
  return h12 + ':' + m + ' ' + (h >= 12 ? 'pm' : 'am')
}

function normTpl(raw: unknown, def: Template, invalid: string[], key: string): Template {
  const r: Rec = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Rec) : {}
  const out = clone(def) as Rec
  const bad = (f: string) => {
    if (r[f] !== undefined) invalid.push(key + '.' + f)
  }
  for (const f of ['start', 'end', 'lunchStart']) {
    if (r[f] !== undefined) {
      if (timeOk(r[f])) out[f] = r[f]
      else bad(f)
    }
  }
  if (r.lunchMinutes !== undefined) {
    if (intIn(r.lunchMinutes, 0, 240)) out.lunchMinutes = r.lunchMinutes
    else bad('lunchMinutes')
  }
  for (const f of ['graceLate', 'graceEarly']) {
    if (r[f] !== undefined) {
      if (intIn(r[f], 0, 240)) out[f] = r[f]
      else bad(f)
    }
  }
  if (r.workDays !== undefined) {
    const w = Array.isArray(r.workDays) ? r.workDays : null
    if (w && w.length && w.every((d: unknown) => intIn(d, 0, 6)) && new Set(w).size === w.length) out.workDays = w.slice().sort((a: number, b: number) => a - b)
    else bad('workDays')
  }
  if (r.chai !== undefined) {
    const c = Array.isArray(r.chai) ? r.chai : null
    if (c && c.length <= 2 && c.every((x: Rec) => x && timeOk(x.at) && intIn(x.minutes, 0, 120))) out.chai = c.map((x: Rec) => ({ at: x.at, minutes: x.minutes }))
    else bad('chai')
  }
  if (minOf(out.end) <= minOf(out.start)) {
    invalid.push(key + '.end')
    out.start = def.start
    out.end = def.end
  }
  return out as Template
}

export interface OtPolicy {
  active: boolean
  from: string
  thresholdMinutes: number
  roundMinutes: number
  dailyCapMinutes: number
  /** cap for a Sunday or public holiday (kind sunday / holiday); weekdays use dailyCapMinutes */
  offDayCapMinutes: number
  multiplier: number
  minGrade: string
  countFrom: 'shiftEnd' | 'afterThreshold'
  lunchMinutes: number
  managerialExempt: boolean
}
export const OT_DEFAULTS: OtPolicy = { active: false, from: '', thresholdMinutes: 30, roundMinutes: 15, dailyCapMinutes: 180, offDayCapMinutes: 360, multiplier: 1, minGrade: 'P4', countFrom: 'afterThreshold', lunchMinutes: 60, managerialExempt: false }
/** The daily overtime cap for a day of this kind: weekday = dailyCapMinutes, sunday and holiday = offDayCapMinutes. */
export function otCapFor(o: OtPolicy, kind: string): number {
  return kind === 'weekday' ? o.dailyCapMinutes : o.offDayCapMinutes
}
const OT_COUNT_FROM = ['shiftEnd', 'afterThreshold']

function otPolicy(p: Rec, invalid: string[]): OtPolicy {
  const D = OT_DEFAULTS
  const num = (raw: unknown, name: string, lo: number, hi: number, def: number) => {
    if (raw === undefined || raw === null || raw === '') return def
    const n = Number(raw)
    if (typeof raw !== 'boolean' && isFinite(n) && Math.floor(n) === n && n >= lo && n <= hi) return n
    invalid.push(name)
    return def
  }
  let mult = D.multiplier
  if (p.otMultiplier !== undefined && p.otMultiplier !== null && p.otMultiplier !== '') {
    const m = Number(p.otMultiplier)
    if (typeof p.otMultiplier !== 'boolean' && isFinite(m) && m > 0 && m <= 5) mult = Math.round(m * 100) / 100
    else invalid.push('otMultiplier')
  }
  let minGrade = D.minGrade
  if (p.otMinGrade !== undefined && p.otMinGrade !== null && p.otMinGrade !== '') {
    if (/^P[1-9]$/.test(String(p.otMinGrade))) minGrade = String(p.otMinGrade)
    else invalid.push('otMinGrade')
  }
  let countFrom: OtPolicy['countFrom'] = D.countFrom
  if (p.otCountFrom !== undefined && p.otCountFrom !== null && p.otCountFrom !== '') {
    if (OT_COUNT_FROM.indexOf(p.otCountFrom) >= 0) countFrom = p.otCountFrom
    else invalid.push('otCountFrom')
  }
  return {
    active: p.overtimeActive === true,
    from: isDay(p.overtimeFrom) ? p.overtimeFrom : '',
    thresholdMinutes: num(p.otThresholdMinutes, 'otThresholdMinutes', 0, 240, D.thresholdMinutes),
    roundMinutes: num(p.otRoundMinutes, 'otRoundMinutes', 1, 60, D.roundMinutes),
    dailyCapMinutes: num(p.otDailyCapMinutes, 'otDailyCapMinutes', 0, 720, D.dailyCapMinutes),
    offDayCapMinutes: num(p.otOffDayCapMinutes, 'otOffDayCapMinutes', 0, 720, D.offDayCapMinutes),
    multiplier: mult,
    minGrade,
    countFrom,
    lunchMinutes: num(p.lunchMinutes, 'lunchMinutes', 0, 240, D.lunchMinutes),
    managerialExempt: p.managerialExemptFromDeductions === true,
  }
}

/** Set on a holiday that follows the moon: 'expected' (saved before the moon was sighted) or 'confirmed'. A row without one counts as confirmed. */
export type HolidayStatus = 'expected' | 'confirmed'
export function holidayRow(date: string, name: string, status?: unknown): Holiday {
  return status === 'expected' || status === 'confirmed' ? { date, name, status } : { date, name }
}
/** The name as every attendance and leave view shows it. */
export const holidayLabel = (h: Holiday): string => h.name + (h.status === 'expected' ? ' (expected)' : '')
/** _hshiftHolClash: two holidays share a day only when one of them follows the moon (and they are not the same one twice). */
export const holidayClash = (list: Holiday[], row: Holiday): boolean => list.some((h) => h.date === row.date && (h.name.toLowerCase() === row.name.toLowerCase() || (!h.status && !row.status)))
export interface Holiday {
  date: string
  name: string
  status?: HolidayStatus
}
const holName = (n: unknown) => (typeof n === 'string' ? n.trim().replace(/\s+/g, ' ') : '')
function holidayList(raw: unknown, bad: string[]): Holiday[] {
  const out: Holiday[] = []
  if (raw === undefined || raw === null) return out
  if (!Array.isArray(raw)) {
    bad.push('holidays')
    return out
  }
  raw.forEach((x: any, i: number) => {
    const ok = x && typeof x === 'object' && !Array.isArray(x) && isDay(x.date)
    const name = ok ? holName(x.name) : ''
    if (!ok || !name || name.length > HOLIDAY_NAME_MAX || holidayClash(out, holidayRow(x.date, name, x.status)) || out.length >= HOLIDAY_MAX) {
      bad.push('holidays[' + i + ']')
      return
    }
    out.push(holidayRow(x.date, name, x.status))
  })
  out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  return out
}

export interface NormPolicy {
  holidays: Holiday[]
  holidayMap: Record<string, string>
  ot: OtPolicy
  workingDays: number
  active: boolean
  from: string
  templates: Record<TemplateKey, Template>
  lateCountBeforeAbsent: number
  earlyLeaveCountBeforeAbsent: number
  missingOutCountBeforeAbsent: number
  earlyLeaveDeductFrom: string
  /** The most early-leave minutes one day can count (30 to 600, default 120). A longer day still counts as ONE early leave, is capped and flagged for review. */
  earlyLeaveMaxMinutes: number
  invalid: string[]
  rawDefaultStart: string
  rawDefaultEnd: string
  graceLate: number
  lateCutoffActive: boolean
  /** The Departments page's stored shifts (settings/hrm_departments), keyed by normalised department name. Empty = only the built-in table applies. */
  deptShifts: Record<string, StoredDept>
}

/** One department's stored default shift: a template key, or 'custom' with its own times. */
export interface StoredDept {
  label: string
  template: TemplateKey | 'custom'
  custom?: { start: string; end: string; lunchMinutes: number }
}
/** What matchDept finds: a built-in or stored department and the shift it uses. */
export interface DeptMatch {
  key: string
  label: string
  template: TemplateKey | 'custom'
  custom?: { start: string; end: string; lunchMinutes: number }
}

/** Read the stored department map ({names, shifts, custom}) into StoredDept entries. A broken entry is dropped, so the built-in table or the default applies. */
function storedDepts(raw: unknown): Record<string, StoredDept> {
  const out: Record<string, StoredDept> = Object.create(null)
  const r: Rec = raw && typeof raw === 'object' ? (raw as Rec) : {}
  const shifts: Rec = r.shifts && typeof r.shifts === 'object' && !Array.isArray(r.shifts) ? r.shifts : {}
  const custom: Rec = r.custom && typeof r.custom === 'object' && !Array.isArray(r.custom) ? r.custom : {}
  for (const label of Object.keys(shifts)) {
    const v = shifts[label]
    const k = normText(label)
    if (!k) continue
    if (typeof v === 'string' && (TEMPLATE_ORDER as readonly string[]).includes(v)) out[k] = { label, template: v as TemplateKey }
    else if (v === 'custom') {
      const c: Rec = custom[label] && typeof custom[label] === 'object' ? custom[label] : {}
      if (timeOk(c.start) && timeOk(c.end) && intIn(c.lunchMinutes, 0, 240)) out[k] = { label, template: 'custom', custom: { start: c.start, end: c.end, lunchMinutes: c.lunchMinutes } }
    }
  }
  return out
}

/** hshiftPolicy: normalise hrm_policies/main with a per-key fallback to the decided defaults. */
export function shiftPolicy(policies: unknown): NormPolicy {
  const p: Rec = policies && typeof policies === 'object' ? (policies as Rec) : {}
  const invalid: string[] = []
  const holidays = holidayList(p.holidays, invalid)
  const holidayMap: Record<string, string> = Object.create(null)
  holidays.forEach((h) => {
    const w = holidayLabel(h)
    holidayMap[h.date] = holidayMap[h.date] ? holidayMap[h.date] + ' and ' + w : w
  })
  const rawT: Rec = p.shiftTemplates && typeof p.shiftTemplates === 'object' && !Array.isArray(p.shiftTemplates) ? p.shiftTemplates : {}
  const templates = {} as Record<TemplateKey, Template>
  TEMPLATE_ORDER.forEach((k) => {
    templates[k] = normTpl(rawT[k], DEFAULT_TEMPLATES[k], invalid, k)
  })
  const from = p.shiftTemplatesFrom
  let lates = Number(p.lateCountBeforeAbsent)
  if (!(isFinite(lates) && Math.floor(lates) === lates && lates >= 1 && lates <= 31)) {
    if (p.lateCountBeforeAbsent !== undefined && p.lateCountBeforeAbsent !== '') invalid.push('lateCountBeforeAbsent')
    lates = LEGACY_LATES_PER_DAY
  }
  const cnt = (raw: unknown, name: string) => {
    const n = Number(raw)
    if (isFinite(n) && Math.floor(n) === n && n >= 1 && n <= 31 && raw !== '' && raw !== null) return n
    if (raw !== undefined && raw !== '' && raw !== null) invalid.push(name)
    return LEGACY_LATES_PER_DAY
  }
  const earlyCount = cnt(p.earlyLeaveCountBeforeAbsent, 'earlyLeaveCountBeforeAbsent')
  const missingOutCount = cnt(p.missingOutCountBeforeAbsent, 'missingOutCountBeforeAbsent')
  let earlyMax = EARLY_MAX_DEFAULT
  if (p.earlyLeaveMaxMinutes !== undefined && p.earlyLeaveMaxMinutes !== null && p.earlyLeaveMaxMinutes !== '') {
    const n = Number(p.earlyLeaveMaxMinutes)
    if (typeof p.earlyLeaveMaxMinutes !== 'boolean' && isFinite(n) && Math.floor(n) === n && n >= 30 && n <= 600) earlyMax = n
    else invalid.push('earlyLeaveMaxMinutes')
  }
  return {
    holidays,
    holidayMap,
    ot: otPolicy(p, invalid),
    workingDays: typeof p.workingDaysPerMonth === 'number' && isFinite(p.workingDaysPerMonth) && p.workingDaysPerMonth > 0 ? p.workingDaysPerMonth : 26,
    active: p.shiftTemplatesActive === true,
    from: isDay(from) ? from : '',
    templates,
    lateCountBeforeAbsent: lates,
    earlyLeaveCountBeforeAbsent: earlyCount,
    missingOutCountBeforeAbsent: missingOutCount,
    earlyLeaveDeductFrom: isDay(p.earlyLeaveDeductFrom) ? p.earlyLeaveDeductFrom : '',
    earlyLeaveMaxMinutes: earlyMax,
    invalid,
    rawDefaultStart: p.defaultShiftStart || COMPANY_START,
    rawDefaultEnd: p.defaultShiftEnd || COMPANY_END,
    graceLate: Math.max(0, Number(p.lateGraceMinutes != null ? p.lateGraceMinutes : COMPANY_GRACE) || 0),
    lateCutoffActive: p.lateCutoffActive !== false,
    deptShifts: storedDepts(p.deptShifts),
  }
}
const isNorm = (p: any): p is NormPolicy => !!(p && p.templates && p.rawDefaultStart !== undefined)
const norm = (p: unknown): NormPolicy => (isNorm(p) ? p : shiftPolicy(p))

/** hshiftActiveOn: are templates in force on this day? */
export function activeOn(pol: NormPolicy | null | undefined, dateStr: string): boolean {
  if (!pol || !pol.active) return false
  if (!pol.from) return true
  return isDay(dateStr) && dateStr >= pol.from
}
/** hshiftHolidayOf: the holiday name on `dateStr`, or ''. */
export function holidayOf(pol: NormPolicy | null | undefined, dateStr: string): string {
  if (!pol || !pol.holidayMap || !activeOn(pol, dateStr) || !isDay(dateStr)) return ''
  return Object.prototype.hasOwnProperty.call(pol.holidayMap, dateStr) ? pol.holidayMap[dateStr] : ''
}
const normText = (s: unknown) => String(s == null ? '' : s).trim().replace(/\s+/g, ' ').toLowerCase()
/** hshiftMatchDept, with the Departments page in front: a stored shift for the name wins, then the built-in table. `pol` is optional; without it only the built-in table applies. */
export function matchDept(text: unknown, pol?: NormPolicy | null): DeptMatch | null {
  const t = normText(text)
  if (!t) return null
  const st = pol && pol.deptShifts ? pol.deptShifts[t] : undefined
  if (st) return { key: t, label: st.label, template: st.template, custom: st.custom }
  for (const d of DEPARTMENTS) if (normText(d.label) === t) return d
  return null
}

export interface Shift {
  start: string
  end: string
  graceLate: number
  graceEarly: number
  workDay: boolean
  isHoliday: boolean
  source: 'employee' | 'department' | 'default' | 'request'
  template: TemplateKey | null
  /** only when an approved shift request decides the day */
  requestId?: string
  /** only when a custom shift decides the day (a department's, from the Departments page, or a request's): its lunch minutes, since there is no template to read them from */
  lunchMinutes?: number
}

// ---- Shift requests (js/hrm-shifts.js: hshiftRequestFor, hshiftRequestIssues). An APPROVED request covering a day changes that person's shift for that day only.
export interface ShiftRequest {
  _id?: string
  employeeId?: string
  empId?: string
  /** a template key (TEMPLATE_ORDER), or 'custom' (then customStart, customEnd and customLunch decide) */
  shift?: string
  /** 'person' (default, also for old documents) or 'department' (everyone in `department`) */
  scope?: string
  department?: string
  customStart?: string
  customEnd?: string
  customLunch?: number
  /** both days, or both empty (standing: from the day it was decided, no end); a department request may also give only a From */
  fromDate?: string
  toDate?: string
  status?: string
  createdAt?: number
  decidedAt?: number
  [k: string]: unknown
}
const reqId = (r: Rec | null | undefined): string => {
  const v = r ? (r.employeeId != null ? r.employeeId : r.empId) : null
  return v == null ? '' : String(v)
}
const isDeptReq = (r: Rec): boolean => r.scope === 'department'
/** The department a department request is for, in the form people's departments are compared in (matchDept's normText). */
const reqDept = (r: Rec): string => normText(r.department)
/** The subject a request is about: one person or one department. Requests overlap only inside one subject. */
const reqSubject = (r: Rec): string => (isDeptReq(r) ? 'd:' + reqDept(r) : 'p:' + reqId(r))
/** Karachi has no daylight saving: a fixed +5 hours. */
export const karachiDay = (ms: number): string => new Date(ms + 5 * 3600000).toISOString().slice(0, 10)
/** The inclusive days a request covers, or null when it has none that can be used. A request (department or person) with no dates is standing: from the day it was decided on. */
function reqSpan(r: Rec): { from: string; to: string } | null {
  if (isDeptReq(r)) {
    if (reqDept(r) === '') return null
    const hasFrom = isDay(r.fromDate),
      hasTo = isDay(r.toDate)
    if (r.fromDate && !hasFrom) return null
    if (r.toDate && !hasTo) return null
    let from = hasFrom ? (r.fromDate as string) : ''
    if (!from) {
      if (typeof r.decidedAt !== 'number' || !isFinite(r.decidedAt) || r.decidedAt <= 0) return null
      from = karachiDay(r.decidedAt)
    }
    const to = hasTo ? (r.toDate as string) : '9999-12-31'
    return to >= from ? { from, to } : null
  }
  if (reqId(r) === '') return null
  if (!r.fromDate && !r.toDate) {
    // a person request with no dates is standing too: from the Karachi day it was decided on, no end
    if (typeof r.decidedAt !== 'number' || !isFinite(r.decidedAt) || r.decidedAt <= 0) return null
    return { from: karachiDay(r.decidedAt), to: '9999-12-31' }
  }
  return isDay(r.fromDate) && isDay(r.toDate) && r.toDate >= r.fromDate ? { from: r.fromDate as string, to: r.toDate as string } : null
}
const reqUsable = (r: Rec | null | undefined): boolean => !!r && typeof r === 'object' && r.status === 'approved' && reqSpan(r) !== null
/** A request's shift is known: a template key, or custom times that are valid (HH:MM, end after start, lunch 0 to 240 minutes). */
const reqKnown = (r: Rec): boolean => {
  if (r.shift === 'custom') return timeOk(r.customStart) && timeOk(r.customEnd) && minOf(r.customEnd) > minOf(r.customStart) && intIn(r.customLunch, 0, 240)
  return typeof r.shift === 'string' && (TEMPLATE_ORDER as readonly string[]).indexOf(r.shift) >= 0
}
function reqLater(a: Rec, b: Rec): boolean {
  const n = (x: unknown) => (typeof x === 'number' && isFinite(x) ? x : 0)
  if (n(a.decidedAt) !== n(b.decidedAt)) return n(a.decidedAt) > n(b.decidedAt)
  if (n(a.createdAt) !== n(b.createdAt)) return n(a.createdAt) > n(b.createdAt)
  return String(a._id || '') > String(b._id || '')
}
// The requests of ONE person (or one department), found without scanning the whole list for every person and day. Cached per list, rebuilt when its length changes.
const reqIdx = new WeakMap<object, { n: number; m: Record<string, ShiftRequest[]> }>()
function reqBySubject(requests: ShiftRequest[]): Record<string, ShiftRequest[]> {
  const hit = reqIdx.get(requests)
  if (hit && hit.n === requests.length) return hit.m
  const m: Record<string, ShiftRequest[]> = Object.create(null)
  for (const r of requests) {
    if (!r || typeof r !== 'object') continue
    const k = isDeptReq(r) ? (reqDept(r) === '' ? '' : reqSubject(r)) : reqId(r) === '' ? '' : reqSubject(r)
    if (k !== '') (m[k] || (m[k] = [])).push(r)
  }
  reqIdx.set(requests, { n: requests.length, m })
  return m
}
/** hshiftRequestFor: the approved request that decides `empId`'s shift on `dateStr` (the person's own request beats the department's; within one scope the one decided latest wins an overlap), or null.
 *  `dept` is the person's department text: a department request matches the person when it names the same department (matchDept compares the same way). */
export function requestFor(requests: ShiftRequest[] | null | undefined, empId: unknown, dateStr: string, dept?: unknown): ShiftRequest | null {
  if (!Array.isArray(requests) || !requests.length || !isDay(dateStr)) return null
  const idx = reqBySubject(requests)
  const mine = empId == null ? undefined : idx['p:' + String(empId)]
  const dk = normText(dept)
  const ours = dk === '' ? undefined : idx['d:' + dk]
  if (!mine && !ours) return null
  // owner rule (20 Dec): the person's OWN approved request beats the department's whatever the decision order; within one scope the one decided latest wins
  for (const list of [mine, ours]) {
    if (!list) continue
    let best: ShiftRequest | null = null
    for (const r of list) {
      if (r.status !== 'approved') continue
      if (!isDeptReq(r) && r.fromDate && (dateStr < (r.fromDate as string) || dateStr > (r.toDate as string))) continue // cheap checks first: this runs for every person and day of a payroll window
      if (!reqUsable(r) || !reqKnown(r)) continue
      const sp = reqSpan(r)!
      if (dateStr < sp.from || dateStr > sp.to) continue
      if (!best || reqLater(r, best)) best = r
    }
    if (best) return best
  }
  return null
}
/** Whether an approved request can matter for [start, end] (a reader's cheap filter; an unusable one is dropped here and flagged by requestIssues). */
export function requestTouches(r: ShiftRequest, start: string, end: string): boolean {
  const sp = reqSpan(r)
  return !!sp && sp.from <= end && sp.to >= start
}
export interface RequestIssue {
  id: string
  employeeId: string
  kind: 'unknown_shift' | 'bad_dates' | 'overlap'
  other?: string
}
/** hshiftRequestIssues: what is wrong with the approved requests (ignored: unknown shift, bad dates; an overlap is won by the later decision). */
export function requestIssues(requests: ShiftRequest[] | null | undefined): RequestIssue[] {
  const out: RequestIssue[] = [],
    ok: ShiftRequest[] = []
  ;(Array.isArray(requests) ? requests : []).forEach((r) => {
    if (!r || typeof r !== 'object' || r.status !== 'approved') return
    if (!reqUsable(r)) {
      out.push({ id: String(r._id || ''), employeeId: reqId(r), kind: 'bad_dates' })
      return
    }
    if (!reqKnown(r)) {
      out.push({ id: String(r._id || ''), employeeId: reqId(r), kind: 'unknown_shift' })
      return
    }
    ok.push(r)
  })
  for (let i = 0; i < ok.length; i++)
    for (let j = i + 1; j < ok.length; j++) {
      const a = ok[i],
        b = ok[j]
      const sa = reqSpan(a)!,
        sb = reqSpan(b)!
      if (reqSubject(a) === reqSubject(b) && sa.from <= sb.to && sb.from <= sa.to) {
        const w = reqLater(a, b) ? a : b,
          l = w === a ? b : a
        out.push({ id: String(l._id || ''), employeeId: reqId(l), kind: 'overlap', other: String(w._id || '') })
      }
    }
  return out
}
/** hshiftResolve: THE shift of `emp` on `dateStr` (employee override beats department beats default). */
export function resolveShift(emp: unknown, dateStr: string, policies: unknown, requests?: ShiftRequest[] | null): Shift {
  const pol = norm(policies)
  const e: Rec = (emp as Rec) || {}
  // A range walks person x day, and every one of those asks for the shift again although it only depends on the person's department, own times (and id, when
  // requests exist) and the day. Answers are kept per normalised policy and per requests list (a list is replaced, never edited, like reqIdx above); a copy is returned.
  const rl = Array.isArray(requests) && requests.length ? requests : null
  const dept = e.department,
    ss = e.shiftStart,
    se = e.shiftEnd
  const plain = (x: unknown) => x == null || typeof x === 'string'
  if (typeof dateStr === 'string' && plain(dept) && plain(ss) && plain(se) && (!rl || plain(e._id) || plain(e.id)) && (!rl || typeof (e._id || e.id) !== 'object')) {
    let byReq = shiftMemo.get(pol)
    if (!byReq) shiftMemo.set(pol, (byReq = new WeakMap()))
    let slot = byReq.get(rl || NO_REQUESTS)
    if (!slot || slot.n !== (rl ? rl.length : 0)) byReq.set(rl || NO_REQUESTS, (slot = { n: rl ? rl.length : 0, m: new Map() }))
    const key = (dept == null ? '' : dept) + '\u0001' + (ss == null ? '' : ss) + '\u0001' + (se == null ? '' : se) + '\u0001' + (rl ? String(e._id || e.id || '') + (e._id ? 'a' : e.id ? 'b' : 'c') : '') + '\u0001' + dateStr
    const hit = slot.m.get(key)
    if (hit) return { ...hit }
    const made = resolveShiftRaw(e, dateStr, pol, requests)
    if (slot.m.size >= 200000) slot.m.clear()
    slot.m.set(key, made)
    return { ...made }
  }
  return resolveShiftRaw(e, dateStr, pol, requests)
}
const NO_REQUESTS: object = {}
const shiftMemo = new WeakMap<object, WeakMap<object, { n: number; m: Map<string, Shift> }>>()
function resolveShiftRaw(e: Rec, dateStr: string, pol: NormPolicy, requests?: ShiftRequest[] | null): Shift {
  const d = dow(dateStr)
  if (!activeOn(pol, dateStr)) {
    const ownStart = String(e.shiftStart || '').trim(),
      ownEnd = String(e.shiftEnd || '').trim()
    return {
      start: String(e.shiftStart || pol.rawDefaultStart).trim(),
      end: String(e.shiftEnd || pol.rawDefaultEnd).trim(),
      graceLate: pol.graceLate,
      graceEarly: 0,
      workDay: d !== 0,
      isHoliday: false,
      source: ownStart || ownEnd ? 'employee' : 'default',
      template: null,
    }
  }
  // an APPROVED shift request covering this day beats everything below, for that day only
  const rq = requestFor(requests, e._id || e.id, dateStr, e.department)
  if (rq && rq.shift === 'custom') {
    // custom times written on the request win over every template: same shape as a department's custom shift (the policy's grace, Monday to Saturday)
    return {
      start: rq.customStart as string,
      end: rq.customEnd as string,
      graceLate: pol.graceLate,
      graceEarly: 0,
      workDay: d >= 0 ? DEFAULT_TEMPLATES.office.workDays.indexOf(d) >= 0 : true,
      isHoliday: !!holidayOf(pol, dateStr),
      source: 'request',
      template: null,
      requestId: String(rq._id || ''),
      lunchMinutes: rq.customLunch as number,
    }
  }
  if (rq) {
    const rt = pol.templates[rq.shift as TemplateKey]
    return {
      start: rt.start,
      end: rt.end,
      graceLate: rt.graceLate,
      graceEarly: rt.graceEarly,
      workDay: d >= 0 ? rt.workDays.indexOf(d) >= 0 : true,
      isHoliday: !!holidayOf(pol, dateStr),
      source: 'request',
      template: rq.shift as TemplateKey,
      requestId: String(rq._id || ''),
    }
  }
  const dept = matchDept(e.department, pol)
  const custom = dept && dept.template === 'custom' ? dept.custom! : null
  const t: Template | null = custom
    ? { ...DEFAULT_TEMPLATES.office, label: dept!.label, start: custom.start, end: custom.end, lunchMinutes: custom.lunchMinutes, graceLate: pol.graceLate }
    : dept
      ? pol.templates[dept.template as TemplateKey]
      : null
  const ownStart = String(e.shiftStart || '').trim(),
    ownEnd = String(e.shiftEnd || '').trim()
  const useOwnStart = timeOk(ownStart),
    useOwnEnd = timeOk(ownEnd)
  let start: string,
    end: string,
    from = 'default'
  if (useOwnStart) {
    start = ownStart
    from = 'employee'
  } else if (t) {
    start = t.start
    from = 'department'
  } else start = String(pol.rawDefaultStart).trim()
  let endFrom = 'default'
  if (useOwnEnd) {
    end = ownEnd
    endFrom = 'employee'
  } else if (t) {
    end = t.end
    endFrom = 'department'
  } else end = String(pol.rawDefaultEnd).trim()
  const source = from === 'employee' || endFrom === 'employee' ? 'employee' : from === 'department' || endFrom === 'department' ? 'department' : 'default'
  const workDays = t ? t.workDays : [1, 2, 3, 4, 5, 6]
  const hn = holidayOf(pol, dateStr)
  return {
    start,
    end,
    graceLate: t ? t.graceLate : pol.graceLate,
    graceEarly: t ? t.graceEarly : 0,
    workDay: d >= 0 ? workDays.indexOf(d) >= 0 : true,
    isHoliday: !!hn,
    source,
    template: dept && !custom ? (dept.template as TemplateKey) : null,
    ...(custom && source === 'department' ? { lunchMinutes: custom.lunchMinutes } : {}),
  }
}

/** hshiftLateCutoff: 'HH:MM' after which a first IN is late, or null when nobody can be late. */
export function lateCutoff(emp: unknown, dateStr: string, policies: unknown, requests?: ShiftRequest[] | null): string | null {
  const pol = norm(policies)
  if (!pol.lateCutoffActive) return null
  const sh = resolveShift(emp, dateStr, pol, requests)
  if (sh.isHoliday || !sh.workDay) return null // a public holiday or a day off (Sunday): nobody is late (18 Dec 2026, Ammar)
  const start = sh.start
  if (!/^\d{2}:\d{2}$/.test(start)) return null
  const grace = sh.graceLate
  if (!grace) return start
  const parts = start.split(':').map(Number)
  const total = parts[0] * 60 + parts[1] + grace
  return String(Math.floor(total / 60) % 24).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0')
}
/** hshiftLateCount: how many lates make one absent day (3 until templates are in force). */
export function lateCount(policies: unknown, dateStr: string): number {
  const pol = norm(policies)
  return activeOn(pol, dateStr) ? pol.lateCountBeforeAbsent : LEGACY_LATES_PER_DAY
}
/** _isLatePunch (js/hrm.js:1132) on a punch's text time. */
export function isLatePunch(p: Rec | null | undefined, emp: unknown, dateStr: string, policies: unknown, requests?: ShiftRequest[] | null): boolean {
  if (!p || !p.time) return false
  const cut = lateCutoff(emp, dateStr, policies, requests)
  return !!(cut && p.time > cut)
}
/** _attLateMinutes (js/hrm.js:1162): minutes after the cutoff, via _attMinutesBetween. */
export function lateMinutes(time: string, emp: unknown, dateStr: string, policies: unknown, requests?: ShiftRequest[] | null): number {
  if (!time) return 0
  const cut = lateCutoff(emp, dateStr, policies, requests)
  if (!cut) return 0
  return minutesBetween(cut, time)
}
/** _attMinutesBetween (js/hrm.js:1152) */
export function minutesBetween(start: string, end: string): number {
  if (!start || !end || end <= start) return 0
  const [h1, m1] = start.split(':').map(Number)
  const [h2, m2] = end.split(':').map(Number)
  return h2 * 60 + m2 - (h1 * 60 + m1)
}

/** hshiftUnassigned: active people who fall back to the company default. */
export function unassigned(employees: unknown[], pol?: NormPolicy | null): Array<{ id: string; name: string; department: string; reason: string }> {
  const out: Array<{ id: string; name: string; department: string; reason: string }> = []
  ;(employees || []).forEach((x) => {
    const e: Rec = x as Rec
    if (!e || e.status === 'inactive') return
    if (String(e.shiftStart || '').trim() || String(e.shiftEnd || '').trim()) return
    if (matchDept(e.department, pol)) return
    const dep = String(e.department == null ? '' : e.department).trim()
    out.push({ id: e._id || e.id || '', name: e.name || '', department: dep, reason: dep ? 'Department "' + dep + '" is not on the list' : 'No department' })
  })
  out.sort((a, b) => String(a.name).localeCompare(String(b.name)))
  return out
}

// ---------------------------------------------------------------------------------------------------------------------------
// Early leave and missing punch-out (hshiftPunchShape, hshiftDayFacts, hshiftTallyDay, ...)
// ---------------------------------------------------------------------------------------------------------------------------
function clock(p: Rec | null | undefined): string {
  const t = p && typeof p.time === 'string' ? p.time.trim() : ''
  const m = /^([01]\d|2[0-3]):([0-5]\d)/.exec(t)
  return m ? m[1] + ':' + m[2] : ''
}
export interface PunchShape {
  n: number
  first: string
  last: string
  hasOut: boolean
}
/** hshiftPunchShape. `punches` is the sorted list attendance.ts builds (like _attPunchesByUser). */
export function punchShape(punches: unknown): PunchShape {
  const list = (Array.isArray(punches) ? punches : []).map((p: Rec) => ({ time: clock(p), type: String((p && p.type) || 'in').toLowerCase() })).filter((p) => p.time)
  if (!list.length) return { n: 0, first: '', last: '', hasOut: false }
  const first = list[0].time,
    last = list[list.length - 1].time
  const typedOut = list.some((p) => p.type === 'out')
  const stayed = list.length >= 2 && minOf(last) - minOf(first) >= MIN_STAY_MIN
  return { n: list.length, first, last, hasOut: typedOut || stayed }
}

export interface DayFacts {
  judged: boolean
  workDay: boolean
  hasOut: boolean
  last: string
  end: string
  earlyMinutes: number
  /** True when the raw early minutes passed earlyLeaveMaxMinutes: the day still counts as one early leave, the minutes are capped, and someone should look at the punches. */
  needsReview: boolean
  early: boolean
  earlyExcused: boolean
  missingOut: boolean
  missingOutExcused: boolean
}
export interface Excused {
  early?: boolean
  missingOut?: boolean
}
/**
 * Which punch is the person's exit for the day? ('' = none, the day is a missing punch-out.)
 * Portal rule (the main app takes the last punch as the exit, whatever its type):
 *  - Any punch typed 'out': the exit is the LAST typed-out punch. A typed 'in' after it means the person came back and never left again: no exit.
 *  - No punch typed 'out' (the K40 sends almost everything as 'in'): the person must have stayed at least MIN_STAY_MIN between first and last punch, and the
 *    LAST punch counts as the exit only at or after the midpoint of the shift (9:00 to 5:00 -> 1:00 pm). An earlier last punch is a lunch or chai punch,
 *    not an exit: that day is a missing punch-out, NOT an early leave. Overnight shifts (end not after start) have no midpoint rule here.
 */
export function exitOf(punches: unknown, shiftStart: string, shiftEnd: string): { exit: string } {
  const list = (Array.isArray(punches) ? punches : []).map((p: Rec) => ({ time: clock(p), type: String((p && p.type) || 'in').toLowerCase() })).filter((p) => p.time)
  if (!list.length) return { exit: '' }
  let lastOut = -1
  list.forEach((p, i) => {
    if (p.type === 'out') lastOut = i
  })
  if (lastOut >= 0) return { exit: lastOut === list.length - 1 ? list[lastOut].time : '' } // anything after the last typed-out punch is an 'in': came back, no final exit
  const first = list[0].time,
    last = list[list.length - 1].time
  if (list.length < 2 || minOf(last) - minOf(first) < MIN_STAY_MIN) return { exit: '' }
  if (timeOk(shiftStart) && timeOk(shiftEnd) && minOf(shiftEnd) > minOf(shiftStart) && minOf(last) < (minOf(shiftStart) + minOf(shiftEnd)) / 2) return { exit: '' }
  return { exit: last }
}
/** hshiftDayFacts (portal rules: see exitOf and the early-leave cap) */
export function dayFacts(emp: unknown, dateStr: string, punches: unknown, policies: unknown, excused?: Excused | null, ended?: boolean, requests?: ShiftRequest[] | null): DayFacts {
  const pol = norm(policies)
  const none: DayFacts = { judged: false, workDay: true, hasOut: false, last: '', end: '', earlyMinutes: 0, needsReview: false, early: false, earlyExcused: false, missingOut: false, missingOutExcused: false }
  if (!activeOn(pol, dateStr)) return none
  const sh = resolveShift(emp, dateStr, pol, requests)
  if (!sh.workDay || sh.isHoliday) return { ...none, workDay: false }
  const shape = punchShape(punches)
  if (!shape.n || ended === false || !timeOk(sh.end)) return { ...none, hasOut: shape.hasOut, last: shape.last, end: sh.end }
  const ex = exitOf(punches, sh.start, sh.end)
  const out: DayFacts = { ...none, judged: true, hasOut: ex.exit !== '', last: shape.last, end: sh.end }
  if (!ex.exit) {
    out.missingOutExcused = !!(excused && excused.missingOut)
    out.missingOut = !out.missingOutExcused
    return out
  }
  const limit = minOf(sh.end) - (Number(sh.graceEarly) || 0)
  const lastMin = minOf(ex.exit)
  out.last = ex.exit
  if (lastMin < limit) {
    const raw = minOf(sh.end) - lastMin
    out.earlyMinutes = Math.min(raw, pol.earlyLeaveMaxMinutes)
    out.earlyExcused = !!(excused && excused.early)
    out.early = !out.earlyExcused
    out.needsReview = out.early && raw > pol.earlyLeaveMaxMinutes
  }
  return out
}
/** hshiftDeductsOn */
export function deductsOn(policies: unknown, dateStr: string): boolean {
  const pol = norm(policies)
  return activeOn(pol, dateStr) && !!pol.earlyLeaveDeductFrom && isDay(dateStr) && dateStr >= pol.earlyLeaveDeductFrom
}
export interface Tally {
  early: number
  missingOut: number
  earlyExcused: number
  missingOutExcused: number
  earlyDed: number
  missingOutDed: number
  earlyDays: Array<{ d: string; m: number; last: string; ex: boolean }>
  missingOutDays: Array<{ d: string; ex: boolean }>
}
/** hshiftTallyNew */
export function tallyNew(): Tally {
  return { early: 0, missingOut: 0, earlyExcused: 0, missingOutExcused: 0, earlyDed: 0, missingOutDed: 0, earlyDays: [], missingOutDays: [] }
}
/** hshiftTallyDay (mutates and returns t) */
export function tallyDay<T extends Tally>(t: T, facts: DayFacts | null, dateStr: string, policies: unknown): T {
  if (!t || !facts || !facts.judged) return t
  const ded = deductsOn(policies, dateStr)
  if (facts.early || facts.earlyExcused) {
    t.earlyDays.push({ d: dateStr, m: facts.earlyMinutes, last: facts.last, ex: !!facts.earlyExcused })
    if (facts.early) {
      t.early++
      if (ded) t.earlyDed++
    } else t.earlyExcused++
  }
  if (facts.missingOut || facts.missingOutExcused) {
    t.missingOutDays.push({ d: dateStr, ex: !!facts.missingOutExcused })
    if (facts.missingOut) {
      t.missingOut++
      if (ded) t.missingOutDed++
    } else t.missingOutExcused++
  }
  return t
}
/** hshiftEarlyMissingEq */
export function earlyMissingEq(att: Rec | null, policies: unknown, dayForCount: string) {
  const zero = { earlyEq: 0, missingOutEq: 0, has: false, unread: false }
  if (!att || att.earlyDed === undefined) return zero
  const pol = norm(policies)
  if (!activeOn(pol, dayForCount)) return zero
  if (att.excusesUnread) return { ...zero, has: true, unread: true }
  return { earlyEq: Math.floor((att.earlyDed || 0) / pol.earlyLeaveCountBeforeAbsent), missingOutEq: Math.floor((att.missingOutDed || 0) / pol.missingOutCountBeforeAbsent), has: true, unread: false }
}

// ---------------------------------------------------------------------------------------------------------------------------
// Overtime (hshiftComputeOt, hshiftOtSummary, hshiftOtApprovalBuild, ...)
// ---------------------------------------------------------------------------------------------------------------------------
/** hshiftGradeRank: 'P3' -> 3, anything else 0. */
export function gradeRank(g: unknown): number {
  const m = /^\s*P\s*([1-9])\s*$/i.exec(String(g == null ? '' : g))
  return m ? Number(m[1]) : 0
}
/** hshiftOtActiveOn */
export function otActiveOn(pol: NormPolicy | null | undefined, dateStr: string): boolean {
  if (!pol || !pol.ot || !pol.ot.active || !pol.ot.from) return false
  return activeOn(pol, dateStr) && isDay(dateStr) && dateStr >= pol.ot.from
}
/** hshiftExemptFromDeductions: managerial grades are exempt from attendance deductions while that switch and templates are on. */
export function exemptFromDeductions(emp: unknown, policies: unknown, dateStr: string): boolean {
  const pol = norm(policies)
  if (!pol.ot.managerialExempt || !activeOn(pol, dateStr)) return false
  const r = gradeRank((emp as Rec | null)?.paygrade)
  return r > 0 && r >= gradeRank(pol.ot.minGrade)
}
export type OtReason = '' | 'piece' | 'no_grade' | 'grade'
/** hshiftOtEligible */
export function otEligible(emp: unknown, policies: unknown): { eligible: boolean; reason: OtReason } {
  const pol = norm(policies)
  const e: Rec = (emp as Rec) || {}
  if (e.payType === 'piece' || e.payType === 'piecesimple') return { eligible: false, reason: 'piece' }
  const r = gradeRank(e.paygrade)
  if (!r) return { eligible: false, reason: 'no_grade' }
  if (r >= gradeRank(pol.ot.minGrade)) return { eligible: false, reason: 'grade' }
  return { eligible: true, reason: '' }
}
/** hshiftOtNoGrade */
export function otNoGrade(employees: unknown[]): Array<{ id: string; name: string; department: string; grade: string }> {
  const out: Array<{ id: string; name: string; department: string; grade: string }> = []
  ;(employees || []).forEach((x) => {
    const e: Rec = x as Rec
    if (!e || e.status === 'inactive' || e.payType === 'piece' || e.payType === 'piecesimple') return
    if (gradeRank(e.paygrade)) return
    out.push({ id: e._id || e.id || '', name: e.name || '', department: String(e.department == null ? '' : e.department).trim(), grade: String(e.paygrade == null ? '' : e.paygrade).trim() })
  })
  out.sort((a, b) => String(a.name).localeCompare(String(b.name)))
  return out
}
/** hshiftPaidMinutes: the shift length minus the lunch. */
export function paidMinutes(sh: Shift, pol: NormPolicy): number {
  if (!timeOk(sh.start) || !timeOk(sh.end)) return 0
  const t = sh.template && pol.templates[sh.template]
  const lunch = t ? t.lunchMinutes : sh.lunchMinutes != null ? sh.lunchMinutes : pol.ot.lunchMinutes
  return Math.max(0, minOf(sh.end) - minOf(sh.start) - lunch)
}
export interface OtDay {
  on: boolean
  eligible: boolean
  reason: string
  kind: 'weekday' | 'sunday' | 'holiday'
  minutes: number
  autoMinutes: number
  pendingMinutes: number
  needsApproval: boolean
  first: string
  last: string
  end: string
  paidMin: number
}
/** hshiftComputeOt: what one person's day is worth in overtime minutes (nothing counts without approval). */
export function computeOt(emp: unknown, dateStr: string, punches: unknown, policies: unknown, ended?: boolean, requests?: ShiftRequest[] | null): OtDay {
  const pol = norm(policies)
  const r: OtDay = { on: false, eligible: false, reason: 'off', kind: 'weekday', minutes: 0, autoMinutes: 0, pendingMinutes: 0, needsApproval: false, first: '', last: '', end: '', paidMin: 0 }
  if (!otActiveOn(pol, dateStr)) return r
  r.on = true
  const el = otEligible(emp, pol)
  if (!el.eligible) {
    r.reason = el.reason
    return r
  }
  r.eligible = true
  const sh = resolveShift(emp, dateStr, pol, requests)
  const shape = punchShape(punches)
  r.kind = sh.isHoliday ? 'holiday' : sh.workDay ? 'weekday' : 'sunday'
  r.first = shape.first
  r.last = shape.last
  r.end = sh.end
  r.paidMin = paidMinutes(sh, pol)
  if (!shape.n) {
    r.reason = 'no_punch'
    return r
  }
  if (ended === false) {
    r.reason = 'not_over'
    return r
  }
  if (!shape.hasOut) {
    r.reason = 'no_punch_out'
    return r
  }
  const o = pol.ot,
    lastMin = minOf(shape.last),
    firstMin = minOf(shape.first)
  let counted: number
  if (r.kind === 'weekday') {
    if (!timeOk(sh.end)) {
      r.reason = 'no_shift_end'
      return r
    }
    const endMin = minOf(sh.end)
    if (lastMin - endMin <= o.thresholdMinutes) {
      r.reason = 'within_threshold'
      return r
    }
    counted = lastMin - Math.max(o.countFrom === 'afterThreshold' ? endMin + o.thresholdMinutes : endMin, firstMin)
  } else counted = lastMin - firstMin
  // the daily cap is enforced: weekday otDailyCapMinutes (18 Dec 2026), Sunday and holiday otOffDayCapMinutes (20 Dec 2026, Ammar)
  const minutes = Math.max(0, Math.min(Math.floor(counted / o.roundMinutes) * o.roundMinutes, otCapFor(o, r.kind)))
  if (!minutes) {
    r.reason = 'none'
    return r
  }
  r.reason = ''
  r.minutes = minutes
  r.autoMinutes = 0
  r.pendingMinutes = minutes - r.autoMinutes
  r.needsApproval = r.pendingMinutes > 0
  return r
}
export interface OtTallyDay {
  d: string
  m: number
  a: number
  k: string
  p: number
  first: string
  last: string
  end: string
}
/** hshiftOtTallyDay */
export function otTallyDay<T extends { otDays?: OtTallyDay[] }>(t: T, ot: OtDay | null, dateStr: string): T {
  if (!t || !Array.isArray(t.otDays) || !ot || !ot.on || !ot.eligible || !(ot.minutes > 0)) return t
  t.otDays.push({ d: dateStr, m: ot.minutes, a: ot.autoMinutes, k: ot.kind, p: ot.paidMin, first: ot.first, last: ot.last, end: ot.end })
  return t
}
export interface OtApproval {
  _id?: string
  employeeId: string
  employeeName: string
  date: string
  kind: string
  status: 'approved' | 'rejected'
  computedMinutes: number
  approvedMinutes: number
  by: string
  byName: string
  at: number
  edits: Array<{ status: string; approvedMinutes: number; by: string; byName: string; at: number }>
}
/** hshiftOtApprovalMap: rows -> {'<empId>|<date>': row} */
export function otApprovalMap(rows: OtApproval[]): Record<string, OtApproval> {
  const m: Record<string, OtApproval> = {}
  ;(rows || []).forEach((r) => {
    if (r && r.employeeId && isDay(r.date) && (r.status === 'approved' || r.status === 'rejected')) m[r.employeeId + '|' + r.date] = r
  })
  return m
}
/** The hourly overtime rate payroll uses for one day: basic * 60 / (working days * paid minutes of that day's shift). 0 when any part is missing.
 *  otSummary below calls this, so the Overtime screen's rupee figures can never drift from what a payslip pays. */
export function otDayRate(basic: unknown, paidMin: number, workingDays: number): number {
  const b = Number(basic) || 0
  return paidMin > 0 && workingDays > 0 ? (b * 60) / (workingDays * paidMin) : 0
}
/** Rupees for `minutes` of overtime at `rate` an hour (unrounded; the multiplier is the policy's). */
export const otMinutesPay = (minutes: number, rate: number, multiplier: number): number => (minutes / 60) * rate * multiplier
/** hshiftOtSummary: what a payslip pays for one person's overtime days (fail closed when unread). */
export function otSummary(emp: unknown, otDays: OtTallyDay[], approvals: Record<string, OtApproval> | null, policies: unknown, opts: { unread?: boolean; workingDays?: number } = {}) {
  const pol = norm(policies)
  const o = pol.ot
  const out = { eligible: false, reason: '', unread: !!opts.unread, minutes: 0, pay: 0, hourlyRate: 0, multiplier: o.multiplier, countFrom: o.countFrom, pendingMinutes: 0, pendingDays: 0, days: [] as Array<{ d: string; computed: number; paid: number; status: string; kind: string; rate: number }> }
  const el = otEligible(emp, pol)
  if (!el.eligible) {
    out.reason = el.reason
    return out
  }
  out.eligible = true
  const e: Rec = (emp as Rec) || {}
  const wd = Number(opts.workingDays) > 0 ? Number(opts.workingDays) : pol.workingDays
  const basic = Number(e.basicSalary) || 0
  let total = 0,
    rate0: number | null = null
  ;(Array.isArray(otDays) ? otDays : []).forEach((x) => {
    if (!x || !isDay(x.d) || !(x.m > 0)) return
    const cm = Math.min(x.m, otCapFor(o, x.k)) // a day never pays above its cap (weekday or Sunday/holiday), whatever was stored or approved
    if (!(cm > 0)) return
    const rate = otDayRate(basic, x.p, wd)
    const ap = approvals && approvals[(e._id || e.id) + '|' + x.d]
    let paid = 0,
      status: string
    if (ap && ap.status === 'rejected') status = 'rejected'
    else if (ap && ap.status === 'approved') {
      paid = Math.max(0, Math.min(Math.floor(Number(ap.approvedMinutes) || 0), cm))
      status = 'approved'
    } else status = 'pending'
    if (status === 'pending') {
      out.pendingMinutes += cm - paid
      out.pendingDays++
    }
    if (opts.unread) paid = 0
    if (paid > 0) {
      out.minutes += paid
      total += otMinutesPay(paid, rate, o.multiplier)
      if (rate0 === null) rate0 = rate
    }
    out.days.push({ d: x.d, computed: cm, paid, status, kind: x.k, rate: Math.round(rate * 100) / 100 })
  })
  out.pay = Math.round(total)
  out.hourlyRate = rate0 === null ? 0 : Math.round(rate0 * 100) / 100
  return out
}
/** hshiftOtHM: "3 h 15 min", "45 min", "2 h". */
export function otHM(m: unknown): string {
  const n = Math.max(0, Math.round(Number(m) || 0))
  const h = Math.floor(n / 60),
    r = n % 60
  return h && r ? h + ' h ' + r + ' min' : h ? h + ' h' : r + ' min'
}
export const otApprovalId = (empId: string, date: string) => String(empId) + '_' + String(date)
/** hshiftOtApprovalBuild: the document for a decision. `prev` = the stored row or null. */
export function otApprovalBuild(emp: unknown, date: string, kind: string, computedMinutes: unknown, status: string, approvedMinutes: unknown, by: string, byName: string, at: number, prev?: Rec | null): { id: string; data: Omit<OtApproval, '_id'> } | { error: string } {
  const e: Rec = (emp as Rec) || {}
  const id = e._id || e.id
  if (!id) return { error: 'Pick a person.' }
  if (!isDay(date)) return { error: 'That is not a day.' }
  if ((OT_KINDS as readonly string[]).indexOf(kind) < 0) return { error: 'That kind of day is not known.' }
  const c = Number(computedMinutes)
  if (!(isFinite(c) && Math.floor(c) === c && c >= 1 && c <= 1440)) return { error: 'There is no overtime to approve on that day.' }
  if (status !== 'approved' && status !== 'rejected') return { error: 'Pick approve or reject.' }
  let m = 0
  if (status === 'approved') {
    m = Number(approvedMinutes)
    if (!(isFinite(m) && Math.floor(m) === m && m >= 0)) return { error: 'Minutes must be a whole number.' }
    if (m > c) return { error: 'Minutes cannot be more than the ' + c + ' the day computed. They can only be reduced.' }
  }
  const data: Omit<OtApproval, '_id'> = { employeeId: id, employeeName: String(e.name || '').slice(0, 80), date, kind, status: status as 'approved' | 'rejected', computedMinutes: c, approvedMinutes: m, by: String(by || ''), byName: String(byName || '').slice(0, 60), at: Number(at) || 0, edits: [] }
  if (prev) {
    const oldEdits = Array.isArray(prev.edits) ? prev.edits : []
    if (oldEdits.length >= 20) return { error: 'This day has been changed too many times. Ask an owner.' }
    data.edits = oldEdits.concat([{ status: prev.status, approvedMinutes: prev.approvedMinutes, by: prev.by, byName: String(prev.byName || '').slice(0, 60), at: prev.at }])
    data.computedMinutes = prev.computedMinutes
    if (m > prev.computedMinutes) return { error: 'Minutes cannot be more than the ' + prev.computedMinutes + ' first approved against.' }
  }
  return { id: otApprovalId(id, date), data }
}

// ---------------------------------------------------------------------------------------------------------------------------
// Excuses (hshiftExcuse*) and the strict template validator used by a save (hshiftValidateTemplates)
// ---------------------------------------------------------------------------------------------------------------------------
export const EXCUSE_REASONS = [{ key: 'machine_fault', label: 'Machine fault' }, { key: 'genuine_mistake', label: 'Genuine mistake' }] as const
export const excuseId = (empId: string, date: string, kind: string) => String(empId) + '_' + String(date) + '_' + String(kind)
/** hshiftExcuseBuild */
export function excuseBuild(emp: unknown, date: string, kind: string, reasonKey: string, by: string, byName: string, at: number): { id: string; data: Rec } | { error: string } {
  const e: Rec = (emp as Rec) || {}
  const id = e._id || e.id
  if (!id) return { error: 'Pick a person.' }
  if (!isDay(date)) return { error: 'That is not a day.' }
  if ((EXCUSE_KINDS as readonly string[]).indexOf(kind) < 0) return { error: 'Pick what is being excused.' }
  if (!EXCUSE_REASONS.some((r) => r.key === reasonKey)) return { error: 'Pick a reason: machine fault or genuine mistake.' }
  return { id: excuseId(id, date, kind), data: { employeeId: id, employeeName: String(e.name || '').slice(0, 80), date, kind, reason: reasonKey, by: String(by || ''), byName: String(byName || '').slice(0, 60), at: Number(at) || 0 } }
}
/** hshiftExcuseMap: rows -> {'<empId>|<date>|<kind>': row} */
export function excuseMap(rows: Rec[]): Record<string, Rec> {
  const m: Record<string, Rec> = {}
  ;(rows || []).forEach((r) => {
    if (r && r.employeeId && isDay(r.date) && (EXCUSE_KINDS as readonly string[]).indexOf(r.kind) >= 0) m[r.employeeId + '|' + r.date + '|' + r.kind] = r
  })
  return m
}
/** hshiftExcusedOf */
export function excusedOf(map: Record<string, Rec> | null, empId: string, date: string): Required<Excused> {
  if (!map) return { early: false, missingOut: false }
  const k = empId + '|' + date + '|' // one key prefix for both lookups: this runs for every person and day of a range
  return { early: !!map[k + 'early'], missingOut: !!map[k + 'missingOut'] }
}

export interface TemplateInput {
  start: string
  end: string
  lunchStart: string
  lunchMinutes: number
  chai: Chai[]
  workDays: number[]
  graceLate: number
  graceEarly: number
}
/** hshiftValidateTemplates: a save is strict where the read is forgiving. */
export function validateTemplates(input: Record<string, TemplateInput> | null): { ok: true; value: Record<string, Template>; errors: [] } | { ok: false; errors: string[] } {
  const errors: string[] = []
  const out: Record<string, Template> = {}
  TEMPLATE_ORDER.forEach((k) => {
    const r: Rec | undefined = input ? (input as Rec)[k] : undefined
    const L = TEMPLATE_LABELS[k]
    if (!r || typeof r !== 'object') {
      errors.push(L + ': missing.')
      return
    }
    const bad0 = errors.length
    for (const f of ['start', 'end', 'lunchStart']) if (!timeOk(r[f])) errors.push(L + ': ' + ({ start: 'start', end: 'end', lunchStart: 'lunch start' } as Rec)[f] + ' needs a time.')
    if (!intIn(r.lunchMinutes, 0, 240)) errors.push(L + ': lunch minutes must be a whole number from 0 to 240.')
    if (!intIn(r.graceLate, 0, 240)) errors.push(L + ': late grace must be a whole number of minutes from 0 to 240.')
    if (!intIn(r.graceEarly, 0, 240)) errors.push(L + ': early-leave grace must be a whole number of minutes from 0 to 240.')
    if (!(Array.isArray(r.workDays) && r.workDays.length && r.workDays.every((d: unknown) => intIn(d, 0, 6)) && new Set(r.workDays).size === r.workDays.length)) errors.push(L + ': tick at least one work day.')
    if (!(Array.isArray(r.chai) && r.chai.length <= 2 && r.chai.every((c: Rec) => c && timeOk(c.at) && intIn(c.minutes, 0, 120)))) errors.push(L + ': each chai break needs a time and minutes from 0 to 120.')
    if (errors.length === bad0 && minOf(r.end) <= minOf(r.start)) errors.push(L + ': the shift must end after it starts.')
    if (errors.length === bad0)
      out[k] = { label: L, start: r.start, end: r.end, lunchStart: r.lunchStart, lunchMinutes: r.lunchMinutes, chai: r.chai.map((c: Rec) => ({ at: c.at, minutes: c.minutes })), workDays: r.workDays.slice().sort((a: number, b: number) => a - b), graceLate: r.graceLate, graceEarly: r.graceEarly }
  })
  return errors.length ? { ok: false, errors } : { ok: true, value: out, errors: [] }
}
