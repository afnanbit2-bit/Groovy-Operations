// Shift requests (the mock's Shift Requests screen). A manager or owner records, on a person's behalf, that they work a different shift for some days;
// Afnan, Ammar or Mustafa approves or rejects it. An APPROVED request changes that person's shift for those days only, and the late, early leave,
// missing punch-out and overtime maths then use the new shift (js/hrm-shifts.js hshiftRequestFor, ported in logic/shifts.ts requestFor).
// This file is the pure half: validation, the stored shape, the decision patch and the words. No I/O, no clock (the caller passes `now`).
import * as S from './shifts'
import { fmtDate } from './format'
import { stamp } from './dates'

export const REQ_STATUSES = ['waiting', 'approved', 'rejected', 'cancelled'] as const
export type ReqStatus = (typeof REQ_STATUSES)[number]
/** Who answers a request: afnan, ammar and mustafa (= S.OT_USERS = _canViewHRMOps in the main app). Arfat can look and nothing else. */
export const REQUEST_APPROVERS: readonly string[] = S.OT_USERS
/** The shifts a request can ask for: every template except Cleaning (the mock: "Cleaning is not offered here"). */
export const REQUEST_SHIFTS: readonly S.TemplateKey[] = S.TEMPLATE_ORDER.filter((k) => k !== 'cleaning')
export const WHY_MIN = 5
export const WHY_MAX = 300
export const NOTE_MAX = 200
export const BANNER = 'Approving a request changes this person\u2019s shift for those dates only. Late, early leave and overtime then use the new shift.'
export const VIEW_ONLY_TEXT = 'Only Afnan, Ammar and Mustafa answer shift requests. You can look at them here.'

/** What is stored in shift_requests/{id} (stored field names). */
export interface ShiftReq {
  _id?: string
  employeeId: string
  employeeName: string
  department: string
  /** a template key (S.TEMPLATE_ORDER) */
  shift: string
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
  empId: unknown
  shift: unknown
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

export const canAnswer = (login: string): boolean => REQUEST_APPROVERS.includes(login)

/** "Stitching: 8:00 am to 6:00 pm" from the policy's template (what the screen shows for a shift). */
export function shiftLabel(policies: unknown, key: string): string {
  const pol = S.shiftPolicy(policies)
  const t = pol.templates[key as S.TemplateKey]
  if (!t) return key
  return `${S.TEMPLATE_LABELS[key as S.TemplateKey]}: ${S.time12(t.start)} to ${S.time12(t.end)}`
}
/** The shift the person has now (no request applied), as a label: the department's template, else the company default. */
export function currentShiftLabel(policies: unknown, emp: ReqPerson | null | undefined, day: string): string {
  const pol = S.shiftPolicy(policies)
  const sh = S.resolveShift(emp || {}, day, pol)
  if (sh.template) return shiftLabel(pol, sh.template)
  return `Company default: ${S.time12(sh.start)} to ${S.time12(sh.end)}`
}

/** Validate and build a new request (stored shape). Text of the errors is the mock's. */
export function buildRequest(input: ReqInput, people: ReqPerson[], by: string, byName: string, now: number): { data: ShiftReq } | { error: string } {
  const emp = people.find((p) => (p._id || p.id) === input.empId)
  if (!emp) return { error: 'Pick a person.' }
  if (typeof input.shift !== 'string' || !REQUEST_SHIFTS.includes(input.shift as S.TemplateKey)) return { error: 'Pick a shift.' }
  const from = String(input.from ?? ''),
    to = String(input.to ?? '')
  if (!S.isDay(from) || !S.isDay(to) || to < from) return { error: 'Pick a From day, and a To day that is the same or later.' }
  const why = String(input.why ?? '').trim()
  if (why.length < WHY_MIN || why.length > WHY_MAX) return { error: `The reason must be ${WHY_MIN} to ${WHY_MAX} characters (now ${why.length}).` }
  return {
    data: {
      employeeId: String(emp._id || emp.id),
      employeeName: String(emp.name || '').slice(0, 80),
      department: String(emp.department || '').slice(0, 60),
      shift: input.shift,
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

export interface DecisionPatch {
  status: ReqStatus
  decidedBy: string
  decidedByName: string
  decidedAt: number
  decisionNote: string
}
/** The patch an approve or reject writes. Only a waiting request can be answered. Never touches any other field. */
export function decide(prev: Pick<ShiftReq, 'status'> | null | undefined, action: 'approve' | 'reject', by: string, byName: string, now: number, note: unknown): { patch: DecisionPatch } | { error: string } {
  if (!prev) return { error: 'That request could not be found. Refresh the page.' }
  if (!canAnswer(by)) return { error: 'Only Afnan, Ammar and Mustafa can answer shift requests.' }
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
  const days = r.fromDate === r.toDate ? fmtDate(r.fromDate) : `${fmtDate(r.fromDate)} to ${fmtDate(r.toDate)}`
  if (status === 'approved') {
    const t = S.shiftPolicy(policies).templates[r.shift as S.TemplateKey]
    const times = t ? ` (${S.time12(t.start)} to ${S.time12(t.end)})` : ''
    return { type: 'shift_request_approved', title: 'Shift change approved', message: `You are on the ${S.TEMPLATE_LABELS[r.shift as S.TemplateKey] || r.shift} shift${times} for ${days}.`, priority: 'normal' }
  }
  return { type: 'shift_request_rejected', title: 'Shift change not approved', message: `Your shift change request for ${days} was not approved. You stay on your usual shift.${r.decisionNote ? ' Note: ' + r.decisionNote : ''}`, priority: 'high' }
}

/** "Stitching" from a template key. */
export const TEMPLATE_WORD = (key: string): string => S.TEMPLATE_LABELS[key as S.TemplateKey] || key

/** What to say after an approval when other approved requests of the same person cover some of the same days (the one decided last is used). */
export function overlapNote(all: ShiftReq[], id: string): string {
  const hit = S.requestIssues(all as unknown as S.ShiftRequest[]).find((i) => i.kind === 'overlap' && (i.id === id || i.other === id))
  return hit ? ' It covers some of the same days as another approved request: for those days the request answered last is used.' : ''
}
