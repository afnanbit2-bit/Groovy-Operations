// Shift requests (the mock's Shift Requests screen). A manager or owner records, on a person's behalf, that they work a different shift for some days;
// Afnan, Ammar or Mustafa approves or rejects it. An APPROVED request changes that person's shift for those days only, and the late, early leave,
// missing punch-out and overtime maths then use the new shift (js/hrm-shifts.js hshiftRequestFor, ported in logic/shifts.ts requestFor).
// This file is the pure half: validation, the stored shape, the decision patch and the words. No I/O, no clock (the caller passes `now`).
import { rolHas } from '@/auth/rolesTable'
import * as S from './shifts'
import { fmtDate } from './format'
import { stamp } from './dates'
import { addDays } from './leave'

export const REQ_STATUSES = ['waiting', 'approved', 'rejected', 'cancelled'] as const
export type ReqStatus = (typeof REQ_STATUSES)[number]
/** Who answers a request: afnan, ammar and mustafa (= S.OT_USERS = _canViewHRMOps in the main app). Arfat can look and nothing else. */
export const REQUEST_APPROVERS: readonly string[] = S.OT_USERS
/** The shifts a request can ask for: every template except Cleaning (the mock: "Cleaning is not offered here"). */
export const REQUEST_SHIFTS: readonly S.TemplateKey[] = S.TEMPLATE_ORDER.filter((k) => k !== 'cleaning')
export const WHY_MIN = 5
export const WHY_MAX = 300
export const NOTE_MAX = 200
export const VIEW_ONLY_TEXT = 'Only HR answers shift requests. You can look at them here.'

export const CUSTOM = 'custom'
export const SCOPES = ['person', 'department'] as const
export type ReqScope = (typeof SCOPES)[number]
/** The lunch lengths a request can ask for, in minutes. */
export const LUNCH_CHOICES = [45, 60] as const
/** What is stored in shift_requests/{id} (stored field names). Documents written before PR B have no scope or custom fields: they are person requests for a template. */
export interface ShiftReq {
  _id?: string
  /** 'person' (default when missing) or 'department' */
  scope?: ReqScope
  /** a person's id; for a department request 'dept:<name>' (so a worker's own-record read never matches it) */
  employeeId: string
  /** the person's name; for a department request the department's name */
  employeeName: string
  department: string
  /** a template key (S.TEMPLATE_ORDER), or 'custom' */
  shift: string
  /** 'HH:MM' when shift is custom, else '' */
  customStart?: string
  customEnd?: string
  /** 45 or 60 when shift is custom, else 0 */
  customLunch?: number
  /** both '' for a standing request, person or department (applies from the day it is decided, no end) */
  fromDate: string
  toDate: string
  reason: string
  status: ReqStatus
  requestedBy: string
  requestedByName: string
  createdAt: number
  decidedBy: string
  decidedByName: string
  decidedAt: number
  decisionNote: string
}
export interface ReqInput {
  /** 'person' (default) or 'department' */
  scope?: unknown
  empId?: unknown
  /** department scope: the department's name */
  department?: unknown
  shift: unknown
  customStart?: unknown
  customEnd?: unknown
  customLunch?: unknown
  /** false = no dates (standing, both scopes); anything else = both days are needed */
  dates?: unknown
  from: unknown
  to: unknown
  why: unknown
}
export interface ReqPerson {
  _id?: string
  id?: string
  name?: string
  department?: string
  [k: string]: unknown
}

export const canAnswer = (login: string, codes: readonly string[] = []): boolean => REQUEST_APPROVERS.includes(login) || rolHas(codes, 'own', 'opm', 'hra')

export interface CustomBits {
  customStart?: unknown
  customEnd?: unknown
  customLunch?: unknown
}
/** "45 minutes lunch" / "1 hour lunch". */
export const lunchText = (m: unknown): string => (m === 60 ? '1 hour lunch' : `${Number(m) || 0} minutes lunch`)
/** "Stitching: 8:00 am to 6:00 pm" from the policy's template (what the screen shows for a shift); for 'custom', "Custom: 8:00 am to 4:00 pm, 45 minutes lunch". */
export function shiftLabel(policies: unknown, key: string, custom?: CustomBits | null): string {
  if (key === CUSTOM) return custom && S.timeOk(custom.customStart) && S.timeOk(custom.customEnd) ? `Custom: ${S.time12(custom.customStart)} to ${S.time12(custom.customEnd)}, ${lunchText(custom.customLunch)}` : 'Custom shift'
  const pol = S.shiftPolicy(policies)
  const t = pol.templates[key as S.TemplateKey]
  if (!t) return key
  return `${S.TEMPLATE_LABELS[key as S.TemplateKey]}: ${S.time12(t.start)} to ${S.time12(t.end)}`
}
/** The live line under the custom times, from the real policy values: "Late after 9:30 am, overtime from 7:31 pm". Empty while the times are not usable. */
export function previewLine(start: unknown, end: unknown, policies: unknown): string {
  if (!S.timeOk(start) || !S.timeOk(end) || S.minOf(end) <= S.minOf(start)) return ''
  const pol = S.shiftPolicy(policies)
  const at = (m: number) => S.time12(String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'))
  return `Late after ${at(S.minOf(start) + pol.graceLate)}, overtime from ${at(S.minOf(end) + pol.ot.thresholdMinutes + 1)}`
}
/** The explanation under the preview, with the same real numbers. */
export function previewNote(policies: unknown): string {
  const pol = S.shiftPolicy(policies)
  return `Grace is ${pol.graceLate} minutes after the start. Overtime counts from minute ${pol.ot.thresholdMinutes + 1} after the end.`
}
/** The shift the person has now (no request applied), as a label: the department's template, else the company default. */
export function currentShiftLabel(policies: unknown, emp: ReqPerson | null | undefined, day: string): string {
  const pol = S.shiftPolicy(policies)
  const sh = S.resolveShift(emp || {}, day, pol)
  if (sh.template) return shiftLabel(pol, sh.template)
  return `Company default: ${S.time12(sh.start)} to ${S.time12(sh.end)}`
}

const DAYS_ERR = 'Pick a From day, and a To day that is the same or later.'
/** Validate and build a new request (stored shape). Text of the errors is the mock's. `departments` is the list the dialog offers: a department request must name one of them. */
export function buildRequest(input: ReqInput, people: ReqPerson[], by: string, byName: string, now: number, departments: readonly string[] = []): { data: ShiftReq } | { error: string } {
  const scope: ReqScope = input.scope === 'department' ? 'department' : 'person'
  let employeeId: string, employeeName: string, department: string
  if (scope === 'department') {
    const want = normDept(input.department)
    const hit = want ? departments.find((d) => normDept(d) === want) : undefined
    if (!hit) return { error: 'Pick a department from the list.' }
    department = hit.trim().replace(/\s+/g, ' ').slice(0, 60)
    employeeId = 'dept:' + department
    employeeName = department
  } else {
    const emp = people.find((p) => (p._id || p.id) === input.empId)
    if (!emp) return { error: 'Pick a person.' }
    employeeId = String(emp._id || emp.id)
    employeeName = String(emp.name || '').slice(0, 80)
    department = String(emp.department || '').slice(0, 60)
  }
  if (typeof input.shift !== 'string' || !(input.shift === CUSTOM || REQUEST_SHIFTS.includes(input.shift as S.TemplateKey))) return { error: 'Pick a shift.' }
  let customStart = '',
    customEnd = '',
    customLunch = 0
  if (input.shift === CUSTOM) {
    if (!S.timeOk(input.customStart) || !S.timeOk(input.customEnd)) return { error: 'Enter a start and an end time.' }
    if (S.minOf(input.customEnd) <= S.minOf(input.customStart)) return { error: 'The end time must be after the start time.' }
    const l = typeof input.customLunch === 'string' && input.customLunch.trim() !== '' ? Number(input.customLunch) : input.customLunch
    if (!(LUNCH_CHOICES as readonly unknown[]).includes(l)) return { error: 'Lunch is 45 minutes or 1 hour.' }
    customStart = input.customStart
    customEnd = input.customEnd
    customLunch = l as number
  }
  let from = '',
    to = ''
  if (input.dates !== false) {
    from = String(input.from ?? '')
    to = String(input.to ?? '')
    if (!S.isDay(from) || !S.isDay(to) || to < from) return { error: DAYS_ERR }
  }
  const why = String(input.why ?? '').trim()
  if (why.length < WHY_MIN || why.length > WHY_MAX) return { error: `The reason must be ${WHY_MIN} to ${WHY_MAX} characters (now ${why.length}).` }
  return {
    data: {
      scope,
      employeeId,
      employeeName,
      department,
      shift: input.shift,
      customStart,
      customEnd,
      customLunch,
      fromDate: from,
      toDate: to,
      reason: why,
      status: 'waiting',
      requestedBy: by,
      requestedByName: String(byName || '').slice(0, 60),
      createdAt: now,
      decidedBy: '',
      decidedByName: '',
      decidedAt: 0,
      decisionNote: '',
    },
  }
}
const normDept = (s: unknown): string => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase()

export const isDeptRequest = (r: Pick<ShiftReq, 'scope'>): boolean => r.scope === 'department'
/** A request (person or department) with no dates: it stays in force from the day it is decided, with no end. */
export const isStanding = (r: Pick<ShiftReq, 'fromDate' | 'toDate'>): boolean => !r.fromDate && !r.toDate
/** What the From and To cells say. Standing: "On approval" until decided, then the Karachi day it was decided; the To is "No end date". */
export function periodText(r: Pick<ShiftReq, 'scope' | 'fromDate' | 'toDate' | 'decidedAt'>, status: ReqStatus): { from: string; to: string } {
  if (!r.fromDate) return { from: status === 'approved' && r.decidedAt ? fmtDate(S.karachiDay(r.decidedAt)) : 'On approval', to: r.toDate ? fmtDate(r.toDate) : 'No end date' }
  return { from: fmtDate(r.fromDate), to: r.toDate ? fmtDate(r.toDate) : 'No end date' }
}
/** "Hamza Qureshi" or "All 26 people in Stitching". */
export const appliesText = (r: Pick<ShiftReq, 'scope' | 'employeeName' | 'department'>, count?: number): string =>
  isDeptRequest(r) ? (count != null ? `All ${count} ${count === 1 ? 'person' : 'people'} in ${r.department}` : `Everyone in ${r.department}`) : r.employeeName

/** The days of the past a request would change, for the payslip check: its first day to the earlier of its last day and `today` (a future day cannot be on a payslip yet). A standing department request starts the day it is decided, so it reaches back nowhere. At most a year of days. */
export function guardDays(r: Pick<ShiftReq, 'fromDate' | 'toDate'>, today: string): string[] {
  const from = r.fromDate || today
  const to = r.toDate && r.toDate < today ? r.toDate : today
  const out: string[] = []
  for (let d = from, n = 0; d <= to && n < 400; d = addDays(d, 1), n++) out.push(d)
  return out
}

export interface DecisionPatch {
  status: ReqStatus
  decidedBy: string
  decidedByName: string
  decidedAt: number
  decisionNote: string
}
/** The patch an approve or reject writes. Only a waiting request can be answered. Never touches any other field. */
export function decide(prev: Pick<ShiftReq, 'status'> | null | undefined, action: 'approve' | 'reject', by: string, byName: string, now: number, note: unknown, codes: readonly string[] = []): { patch: DecisionPatch } | { error: string } {
  if (!prev) return { error: 'That request could not be found. Refresh the page.' }
  if (!canAnswer(by, codes)) return { error: 'Only Afnan, Ammar and Mustafa can answer shift requests.' }
  if (prev.status !== 'waiting') return { error: 'That request was already answered. Refresh the page.' }
  const n = String(note ?? '').trim()
  if (n.length > NOTE_MAX) return { error: `The note can be at most ${NOTE_MAX} characters (now ${n.length}).` }
  return { patch: { status: action === 'approve' ? 'approved' : 'rejected', decidedBy: by, decidedByName: String(byName || '').slice(0, 60), decidedAt: now, decisionNote: n } }
}

export const STATUS_WORDS: Record<ReqStatus, string> = { waiting: 'Waiting', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled' }
export const STATUS_THEME: Record<ReqStatus, string> = { waiting: 'amber', approved: 'green', rejected: 'red', cancelled: 'gray' }
/** The status pill text: "Approved by Mustafa" once answered. */
export function pillText(r: Pick<ShiftReq, 'status' | 'decidedByName' | 'decidedBy'>): string {
  const w = STATUS_WORDS[r.status] || String(r.status)
  return r.status !== 'waiting' && (r.decidedByName || r.decidedBy) ? `${w} by ${r.decidedByName || r.decidedBy}` : w
}
/** "Approved by Mustafa, 18 Dec 2026, 4:30 pm. Note: ..." (empty while waiting). */
export function history(r: ShiftReq): string {
  if (r.status === 'waiting') return ''
  const who = r.decidedByName || r.decidedBy
  const head = `${STATUS_WORDS[r.status]}${who ? ' by ' + who : ''}${r.decidedAt ? ', ' + stamp(r.decidedAt) : ''}`
  return r.decisionNote ? `${head}. Note: ${r.decisionNote}` : head + '.'
}
/** Newest first (the inbox and the full list). */
export const byNewest = (a: ShiftReq, b: ShiftReq): number => (b.createdAt || 0) - (a.createdAt || 0)

/** The notice the person gets (hrm_notifications, like an advance decision). */
export function noticeFor(r: ShiftReq, status: 'approved' | 'rejected', policies: unknown): { type: string; title: string; message: string; priority: string } {
  const days = !r.fromDate ? 'from now on' : r.fromDate === r.toDate ? 'for ' + fmtDate(r.fromDate) : r.toDate ? `for ${fmtDate(r.fromDate)} to ${fmtDate(r.toDate)}` : `from ${fmtDate(r.fromDate)} onwards`
  if (status === 'approved') {
    const t = r.shift === CUSTOM ? { start: r.customStart || '', end: r.customEnd || '' } : S.shiftPolicy(policies).templates[r.shift as S.TemplateKey]
    const times = t && S.timeOk(t.start) && S.timeOk(t.end) ? ` (${S.time12(t.start)} to ${S.time12(t.end)})` : ''
    return { type: 'shift_request_approved', title: 'Shift change approved', message: `You are on the ${TEMPLATE_WORD(r.shift)} shift${times} ${days}.`, priority: 'normal' }
  }
  return { type: 'shift_request_rejected', title: 'Shift change not approved', message: `Your shift change request ${days} was not approved. You stay on your usual shift.${r.decisionNote ? ' Note: ' + r.decisionNote : ''}`, priority: 'high' }
}

/** "Stitching" from a template key. */
export const TEMPLATE_WORD = (key: string): string => (key === CUSTOM ? 'Custom' : S.TEMPLATE_LABELS[key as S.TemplateKey] || key)

/** What to say after an approval when other approved requests of the same person cover some of the same days (the one decided last is used). */
export function overlapNote(all: ShiftReq[], id: string): string {
  const hit = S.requestIssues(all as unknown as S.ShiftRequest[]).find((i) => i.kind === 'overlap' && (i.id === id || i.other === id))
  return hit ? ' It covers some of the same days as another approved request: for those days the request answered last is used.' : ''
}

/** The approved standing request now in force for each department (keyed by lower-case department name): the one decided last. A standing request only acts as an open-ended request; it never rewrites the department's default shift. */
export function standingByDept(rows: readonly ShiftReq[]): Record<string, ShiftReq> {
  const out: Record<string, ShiftReq> = {}
  for (const r of rows) {
    if (r.status !== 'approved' || !isDeptRequest(r) || !isStanding(r) || !(r.decidedAt > 0)) continue
    const k = normDept(r.department)
    const cur = out[k]
    if (k && (!cur || r.decidedAt > cur.decidedAt)) out[k] = r
  }
  return out
}
/** "Standing request: Custom: 8:00 am to 4:00 pm, 45 minutes lunch, from 21 Dec 2026" (the read-only note on the Departments page). */
export const standingText = (policies: unknown, r: ShiftReq): string => `Standing request: ${shiftLabel(policies, r.shift, r)}, from ${fmtDate(S.karachiDay(r.decidedAt))}`
