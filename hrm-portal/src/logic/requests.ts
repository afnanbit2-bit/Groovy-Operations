// Attendance requests (a worker asks HR to correct a day) and advance requests (a worker asks for an advance). Pure builders and state
// machines; nothing here touches data.
//
// ATTENDANCE REQUESTS are a NEW collection, `attendance_requests` (plan section 23.2, Frappe "Attendance Request"; mock: screens-b.js).
// The main app has no worker-side request: HR makes the correction directly (js/hrm-corrections.js, attendance_corrections, written by
// afnan/ammar/mustafa only). Approving a request here ONLY marks the request: the correction record itself is still made on the
// Attendance screen in GRVY Ops until Phase 3 ports it. Rejecting changes nothing.
//
// ADVANCE REQUESTS mirror js/hrm.js advSubmitRequest (:4562-4575): the same document. Approval (a transaction that moves
// employees.advanceBalance) is the main app's and is Phase 6; the portal's worker side only creates a pending request and reads its own.
import { isDay, clean } from './leave'

export const ATT_REASONS = ['Machine fault', 'Forgot to punch', 'On duty outside'] as const
export const ATT_FIXES = ['IN', 'OUT', 'Whole day'] as const
export type AttReason = (typeof ATT_REASONS)[number]
export type AttFix = (typeof ATT_FIXES)[number]
export const ATT_NOTE_MIN = 10
export const ATT_NOTE_MAX = 300
export type AttStatus = 'waiting' | 'approved' | 'rejected'

export interface AttRequest {
  _id?: string
  employeeId: string
  employeeName: string
  employeeUsername: string
  day: string
  reason: AttReason
  fix: AttFix
  time: string
  /** Whole day only: the Out time ('HH:MM'). Absent on IN/OUT requests and on older Whole day requests, which carry it as a prefix of the note. */
  outTime?: string
  note: string
  status: AttStatus
  createdAt: number
  decidedBy: string
  decidedByName: string
  decidedAt: number
  decisionNote: string
}

export interface AttInput {
  day?: unknown
  reason?: unknown
  fix?: unknown
  time?: unknown
  outTime?: unknown
  note?: unknown
}

const timeOk = (t: unknown) => typeof t === 'string' && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(t)

/** Mock atrSubmit: a day today or earlier, a note of 10 to 300 characters, a time (a whole day needs an In and an Out time: In is `time`, Out is the create-only `outTime`; the note holds only what the worker typed). */
export function buildAttRequest(emp: { id: string; name: string; username: string }, input: AttInput, today: string, at: number): { data: Omit<AttRequest, '_id'> } | { error: string } {
  const o = input || {}
  if (!isDay(o.day) || o.day > today) return { error: 'Pick a day that is today or earlier.' }
  if ((ATT_REASONS as readonly unknown[]).indexOf(o.reason) < 0) return { error: 'Pick the reason.' }
  if ((ATT_FIXES as readonly unknown[]).indexOf(o.fix) < 0) return { error: 'Pick what needs fixing.' }
  const note = clean(o.note)
  if (note.length < ATT_NOTE_MIN || note.length > ATT_NOTE_MAX) return { error: `The note must be ${ATT_NOTE_MIN} to ${ATT_NOTE_MAX} characters (now ${note.length}).` }
  const whole = o.fix === 'Whole day'
  if (!whole && !timeOk(o.time)) return { error: 'Pick the time.' }
  if (whole && (!timeOk(o.time) || !timeOk(o.outTime))) return { error: 'Pick the In time and the Out time.' }
  if (whole && o.time === o.outTime) return { error: 'The In time and the Out time cannot be the same.' }
  return {
    data: {
      employeeId: emp.id, employeeName: emp.name.slice(0, 80), employeeUsername: emp.username.slice(0, 64), day: o.day, reason: o.reason as AttReason, fix: o.fix as AttFix,
      time: o.time as string, ...(whole ? { outTime: o.outTime as string } : {}), note, status: 'waiting', createdAt: at, decidedBy: '', decidedByName: '', decidedAt: 0, decisionNote: '',
    },
  }
}

/** waiting -> approved | rejected, final. An approver may not decide their own request. */
export function decideAttRequest(prev: AttRequest, action: 'approve' | 'reject', by: string, byName: string, at: number, decisionNote = ''): { data: Omit<AttRequest, '_id'> } | { error: string } {
  if (prev.status !== 'waiting') return { error: `This request is already ${prev.status}.` }
  if (prev.employeeUsername && prev.employeeUsername === by) return { error: 'You cannot decide your own request. Another approver must.' }
  const n = clean(decisionNote)
  if (n.length > ATT_NOTE_MAX) return { error: `The note can be at most ${ATT_NOTE_MAX} characters.` }
  const data = { ...prev, status: (action === 'approve' ? 'approved' : 'rejected') as AttStatus, decidedBy: by, decidedByName: byName.slice(0, 60), decidedAt: at, decisionNote: n }
  delete (data as { _id?: string })._id
  return { data }
}

const LEGACY_OUT = /^In (\d{2}:\d{2}), Out (\d{2}:\d{2})\. /

/** The Out time of a Whole day request: `outTime`, or (older requests, written before the field existed) the "In HH:MM, Out HH:MM. " prefix of the note. Stored data is never rewritten. */
export function attOutTime(r: Pick<AttRequest, 'fix' | 'note' | 'outTime'>): string {
  if (r.fix !== 'Whole day') return ''
  if (r.outTime) return r.outTime
  return LEGACY_OUT.exec(r.note || '')?.[2] ?? ''
}
/** What the worker typed: the note without the legacy "In HH:MM, Out HH:MM. " prefix. */
export function attNoteText(r: Pick<AttRequest, 'fix' | 'note' | 'outTime'>): string {
  return r.fix === 'Whole day' && !r.outTime ? (r.note || '').replace(LEGACY_OUT, '') : r.note
}
/** The card text of a request (mock atrCard). A Whole day shows both times in plain words: "In 9:00 am, Out 6:00 pm". */
export function attFixText(r: Pick<AttRequest, 'fix' | 'time' | 'note' | 'outTime'>): string {
  if (r.fix !== 'Whole day') return `Missing ${r.fix} at ${time12(r.time)}`
  const out = attOutTime(r)
  const inT = r.time || LEGACY_OUT.exec(r.note || '')?.[1] || ''
  if (!inT && !out) return 'Whole day present'
  return `Whole day present (${[inT ? 'In ' + time12(inT) : '', out ? 'Out ' + time12(out) : ''].filter(Boolean).join(', ')})`
}
export function time12(t: string): string {
  const m = /^(\d{2}):(\d{2})$/.exec(t || '')
  if (!m) return t || ''
  let h = +m[1]
  const ap = h >= 12 ? 'pm' : 'am'
  h = h % 12 || 12
  return `${h}:${m[2]} ${ap}`
}

// ---- advances -------------------------------------------------------------------------------------------------------
export const ADVANCE_PLANS = [1, 2, 3, 4, 6] as const // the select in js/hrm.js:4540 (1 = full next month, 2, 3, 4, 6 = split)
export const ADVANCE_REASON_MAX = 300
export type AdvanceStatus = 'pending' | 'approved' | 'paid' | 'cleared' | 'rejected'
export interface AdvanceRequest {
  _id?: string
  employeeId: string
  employeeName: string
  amount: number
  reason: string
  requestedBy: string
  requestedAt: number
  status: AdvanceStatus
  approvedBy: string
  approvedAt: number
  rejectionReason: string
  paidVia: string
  paidOn: string
  paidBy: string
  notes: string
  monthDeductionPlan: number
  remainingBalance: number
}

/** js/hrm.js advSubmitRequest, for a person asking for THEMSELVES: amount and reason (the plan is always 1, see below), status always pending (a worker is never auto-approved). */
export function buildAdvanceRequest(emp: { id: string; name: string; username: string }, input: { amount?: unknown; reason?: unknown; plan?: unknown; notes?: unknown }, at: number): { data: Omit<AdvanceRequest, '_id'> } | { error: string } {
  const amount = Number(input.amount)
  if (!isFinite(amount) || amount <= 0 || Math.floor(amount) !== amount) return { error: 'Enter the amount as a whole number of rupees.' }
  const reason = clean(input.reason)
  if (!reason) return { error: 'A reason is required.' }
  if (reason.length > ADVANCE_REASON_MAX) return { error: `The reason can be at most ${ADVANCE_REASON_MAX} characters.` }
  // owner decision, 20 Dec 2026: a worker's request is ALWAYS full deduction next month (plan 1); whatever `plan` was sent is ignored. Only an owner or manager sets a split, when approving or creating the request.
  const plan = 1
  const notes = clean(input.notes).slice(0, ADVANCE_REASON_MAX)
  return {
    data: {
      employeeId: emp.id, employeeName: emp.name.slice(0, 80), amount, reason, requestedBy: emp.username, requestedAt: at, status: 'pending', approvedBy: '', approvedAt: 0,
      rejectionReason: '', paidVia: '', paidOn: '', paidBy: '', notes, monthDeductionPlan: plan, remainingBalance: amount,
    },
  }
}
export function planText(n: number): string {
  return n === 1 ? 'Full deduction next month' : `Split over ${n} months`
}

/** What an approved request becomes in the main app's correction document: IN or OUT = one added punch; a whole day = the day counts as present.
 *  The reason is kept as the record of why the day changed (the correction needs at least 10 characters). */
export function requestToCorrection(r: Pick<AttRequest, 'reason' | 'fix' | 'time' | 'note' | 'outTime'>, decisionNote = ''): { type: 'add_punch' | 'day_present'; ops: Array<{ punchType: 'in' | 'out'; time: string }>; reason: string } {
  const why = ('Attendance request (' + r.reason + '): ' + clean(attNoteText(r)) + (clean(decisionNote) ? ' Approver: ' + clean(decisionNote) : '')).slice(0, 200)
  if (r.fix === 'Whole day') return { type: 'day_present', ops: [], reason: why }
  return { type: 'add_punch', ops: [{ punchType: r.fix === 'IN' ? 'in' : 'out', time: r.time }], reason: why }
}
