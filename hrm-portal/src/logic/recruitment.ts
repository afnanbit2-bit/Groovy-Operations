// Recruitment (Phase 5). Pure logic, no Firestore, no clock (callers pass `now` and `today`). Frappe recruitment is Desk-only, so the data model
// follows Frappe's Job Opening / Job Applicant / Interview names and the screens follow the approved mock (portal-mock/screens-a.js). No GPL code.
//
// Stored shapes (STORED field names, new collections job_openings, job_applicants, interviews, onboarding_tasks; proposed rules in
// rules/recruitment.rules.txt). Candidate personal data stays in these documents: the CNIC is kept as its LAST SIX digits only (as the mock shows
// "Ending 482913"), there is no file upload and no outside service.
import { fmtDate, fmtTime12 } from './format'
import { gradeRank } from './shifts'
import { USER_DEFS } from '@/auth/userDefs'

// ---------------------------------------------------------------------------------------------------------------------------
// Lists (the mock's)
// ---------------------------------------------------------------------------------------------------------------------------
export const STAGES = ['Applied', 'Screening', 'Interview', 'Offer', 'Hired', 'Rejected'] as const
export type Stage = (typeof STAGES)[number]
export const STAGE_THEME: Record<string, string> = { Applied: 'gray', Screening: 'blue', Interview: 'violet', Offer: 'amber', Hired: 'green', Rejected: 'red' }
export const OPENING_STATUSES = ['Open', 'Filled', 'On hold', 'Closed', 'Draft'] as const
export type OpeningStatus = (typeof OPENING_STATUSES)[number]
export const OP_THEME: Record<string, string> = { Open: 'green', Filled: 'blue', 'On hold': 'amber', Closed: 'gray', Draft: 'violet' }
export const SOURCES = ['Walk-in', 'Referral', 'Rozee', 'LinkedIn', 'Instagram'] as const
export const ROUNDS = ['Round 1', 'Round 2', 'Final'] as const
export const MODES = ['In person', 'Phone'] as const
export const INTERVIEWER_MIN_GRADE = 3

export const DEPT_SHIFT: Record<string, string> = {
  Cutting: 'General, 9:00 am to 6:00 pm',
  Stitching: 'Stitching, 9:00 am to 7:00 pm',
  'Quality Check': 'General, 9:00 am to 6:00 pm',
  Fulfilment: 'General, 9:00 am to 6:00 pm',
  'Store Room': 'General, 9:00 am to 6:00 pm',
  Cleaning: 'Morning, 7:00 am to 4:00 pm',
  'Customer Support': 'Evening, 12:00 pm to 9:00 pm',
  'E-Commerce': 'General, 10:00 am to 7:00 pm',
}
/** Hiring request levels. The form and the screens say 'Grade N'; the document stores the integer N (1..5) in `grade`. */
export const GRADES = ['Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5'] as const
export const DEFAULT_GRADE = 'Grade 3'
/** 'Grade 4' -> 4 (the stored integer); anything else falls back to the default level. */
export const gradeNum = (g: string): number => { const n = GRADES.indexOf(g as (typeof GRADES)[number]) + 1; return n || 3 }
/** Where a request is posted (the rules accept exactly these five). */
export const CHANNEL_KINDS = ['LinkedIn', 'Rozee', 'Facebook group', 'HR group', 'Other'] as const
export const CHANNEL_STATUSES = ['Live', 'Not posted yet', 'Closed'] as const
export type ChannelStatus = (typeof CHANNEL_STATUSES)[number]
export const CH_THEME: Record<string, string> = { Live: 'green', 'Not posted yet': 'amber', Closed: 'gray' }
export const CAND_DOCS = ['CNIC copy', 'Experience letter', 'Photo', 'Educational certificate', 'CV', 'Degree', 'Bank details', 'Portfolio link']

// Limits (the proposed rules enforce the same numbers).
export const LIMITS = { title: 120, name: 80, note: 500, notes: 200, feedback: 1000, requestNotes: 1000, tags: 20, skill: 40, template: 40, step: 80, channels: 10, chName: 60, chLink: 300, chNote: 200, chBy: 60, maxResponses: 10000000, reason: 200, hist: 20 }

const pad2 = (n: number) => String(n).padStart(2, '0')
const trim = (s: unknown) => String(s == null ? '' : s).trim()
const ISO = /^\d{4}-\d{2}-\d{2}$/
export const addDays = (iso: string, n: number) => {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
export const dowMon0 = (iso: string) => (new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7
export const mondayOf = (iso: string) => addDays(iso, -dowMon0(iso))
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export const pkr = (n: unknown) => 'PKR ' + Math.round(Number(n) || 0).toLocaleString('en-US')
export const num = (v: unknown): number => {
  const n = parseFloat(String(v == null ? '' : v).replace(/,/g, ''))
  return isNaN(n) ? 0 : n
}

// ---------------------------------------------------------------------------------------------------------------------------
// Hiring request: the form (strings, as typed) and the stored document (collection job_openings, LIVE rules 20 Dec 2026)
// ---------------------------------------------------------------------------------------------------------------------------
// Three fields of the approved form have their own keys on the document (rules: optional, so old documents without them still pass):
//   Grade / level  -> `grade`, integer 1..5 (the form shows 'Grade 1' to 'Grade 5')
//   Notes          -> `notes`, internal, max 1000 chars, never put in the ad text
//   Needed by      -> `neededBy`, 'YYYY-MM-DD' or ''
//   `physical`, `description` and `closeDate` keep their normal meaning; a new request writes them empty.
//   Skills wanted  -> `mustSkills` (`niceSkills` is written empty; an old document's nice skills are listed after the must-have ones)
export interface Channel {
  channel: string
  /** The place's own name, only for 'Other' ('' for the rest). */
  name: string
  /** 'YYYY-MM-DD'. The rules require a date on every row; a row that is 'Not posted yet' stores the day it was added and shows 'Not yet'. */
  postedOn: string
  link: string
  responses: number
  postedBy: string
  status: ChannelStatus
  note: string
}
export interface JobForm {
  title: string
  dept: string
  vac: string
  grade: string
  expMin: string
  expMax: string
  skills: string[]
  salMin: string
  salMax: string
  needed: string
  notes: string
}

export function newForm(): JobForm {
  return { title: '', dept: '', vac: '1', grade: DEFAULT_GRADE, expMin: '0', expMax: '2', skills: [], salMin: '', salMax: '', needed: '', notes: '' }
}

export type ApprState = 'pending' | 'approved' | 'declined'
export interface Answer {
  v: 'yes' | 'no'
  /** ISO time of the answer */
  at: string
  reason?: string
}
/** One answer per owner login (the key is the login: the rules take it from the signed-in user). */
export type Appr = Record<string, Answer | undefined>
export interface HistLine {
  at: number
  t: string
}

export interface OpeningDoc {
  ref: string
  title: string
  dept: string
  desig: string
  reportsTo: string
  location: string
  employmentType: string
  workplaceType: string
  vacancies: number
  shift: string
  issueDate: string
  closeDate: string
  urgent: boolean
  description: string
  responsibilities: string[]
  education: string
  expMin: number
  expMax: number
  mustSkills: string[]
  niceSkills: string[]
  languages: string[]
  machines: string[]
  physical: string
  /** Optional: an old document has none of the next three. */
  grade?: number
  notes?: string
  neededBy?: string
  docsNeeded: string[]
  salaryMin: number
  salaryMax: number
  payType: string
  overtime: boolean
  benefits: string[]
  probationMonths: number
  status: OpeningStatus
  posted: string
  createdBy: string
  createdByName: string
  createdAt: number
  updatedAt: number
  rev: number
  /** Absent on a request that has not been posted anywhere. At most 10. */
  channels?: Channel[]
  // Left over from the old Post a job wizard. Optional in the rules; new requests never write them, an old document keeps them (and a status or channel save must send them back unchanged).
  sources?: string[]
  rounds?: string[]
  questions?: Array<{ t: string; type: string; must: boolean }>
  autoReject?: boolean
  reviewer?: string
  /** Both-owner approval. A document WITHOUT `apprState` is an old one: it counts as approved and is never rewritten. */
  apprState?: ApprState
  appr?: Appr
  apprHist?: HistLine[]
  /** The Firestore document id (added by the store, never stored). */
  _id?: string
}

export type Errors = Record<string, string>

const isoDay = (s: string) => {
  if (!ISO.test(s)) return false
  const d = new Date(s + 'T00:00:00Z')
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}
export const isDay = isoDay

/** Every rule of the form, keyed by field. Salary is optional, but a half-filled range is not. */
export function validateAll(d: JobForm): Errors {
  const e: Errors = {}
  if (!trim(d.title)) e.title = 'Role title is required.'
  else if (trim(d.title).length > LIMITS.title) e.title = `Keep the role title under ${LIMITS.title} characters.`
  if (!d.dept) e.dept = 'Pick a department.'
  if (!(parseInt(d.vac, 10) >= 1)) e.vac = 'Enter at least 1 opening.'
  else if (parseInt(d.vac, 10) > 999) e.vac = 'Enter 999 openings or fewer.'
  if (d.grade && !(GRADES as readonly string[]).includes(d.grade)) e.grade = 'Pick Grade 1 to Grade 5.'
  const a = num(d.expMin)
  const b = num(d.expMax)
  if (a < 0 || b < 0) e.expMax = 'Years cannot be negative.'
  else if (b < a) e.expMax = 'Maximum years must be at least the minimum.'
  if (d.skills.length > LIMITS.tags) e.skills = `Up to ${LIMITS.tags} skills.`
  const lo = num(d.salMin)
  const hi = num(d.salMax)
  if (lo || hi) {
    if (!lo) e.salMin = 'Enter the minimum too, or clear the range.'
    else if (!hi) e.salMax = 'Enter the maximum too, or clear the range.'
    else if (hi < lo) e.salMax = 'Maximum must be at least the minimum.'
    else if (hi > 10000000) e.salMax = 'Enter a salary under PKR 10,000,000.'
  }
  if (d.needed && !isoDay(d.needed)) e.needed = 'Pick a real date.'
  if (d.notes.length > LIMITS.requestNotes) e.notes = `Keep the notes under ${LIMITS.requestNotes} characters.`
  return e
}
export const salaryText = (min: unknown, max: unknown) => {
  const a = num(min)
  const b = num(max)
  return !a && !b ? 'Not set' : `${pkr(a)} to ${pkr(b)} a month`
}
export const salaryShort = (min: unknown, max: unknown) => {
  const a = num(min)
  const b = num(max)
  return !a && !b ? 'Not set' : `${pkr(a)} to ${pkr(b)}`
}
export function expText(min: unknown, max: unknown): string {
  const a = num(min)
  const b = num(max)
  if (!b) return 'No experience needed'
  if (a === b) return a + (a === 1 ? ' year' : ' years')
  return `${a} to ${b} years`
}

/** The next reference number, 'OP-001' style, from the references already on file. */
export function nextRef(prefix: string, existing: string[]): string {
  let max = 0
  for (const r of existing) {
    const m = new RegExp('^' + prefix + '-(\\d+)$').exec(String(r || ''))
    if (m) max = Math.max(max, +m[1])
  }
  return `${prefix}-${String(max + 1).padStart(3, '0')}`
}

const list = (a: string[], max = 50, len = 200) => a.map(trim).filter(Boolean).map((x) => x.slice(0, len)).slice(0, max)
/** The level of a request: 'Grade 3', or '' for an old document or one with none. */
export const gradeOf = (o: Pick<OpeningDoc, 'grade'>): string => (Number.isInteger(o.grade) && o.grade! >= 1 && o.grade! <= 5 ? `Grade ${o.grade}` : '')
/** Skills wanted, one list: must-have first, then an old document's nice-to-have. */
export const skillsOf = (o: Pick<OpeningDoc, 'mustSkills' | 'niceSkills'>): string[] => [...new Set([...(o.mustSkills || []), ...(o.niceSkills || [])])]
/** Notes (internal); '' for an old document. */
export const notesOf = (o: Pick<OpeningDoc, 'notes'>): string => (typeof o.notes === 'string' ? o.notes : '')
/** 'Needed by' date; '' for an old document. */
export const neededOf = (o: Pick<OpeningDoc, 'neededBy'>): string => (typeof o.neededBy === 'string' ? o.neededBy : '')

export interface Ctx {
  now: number
  today: string
  by: string
  byName: string
}

/** The stored document for a request. `prev` is set when an existing draft is saved again (its old-wizard keys are not carried: they are optional; its description, physical and closeDate text is kept as it was). */
export function buildOpening(d: JobForm, status: OpeningStatus, ctx: Ctx, ref: string, prev?: OpeningDoc | null): OpeningDoc {
  const title = trim(d.title)
  const posted = status === 'Draft' ? prev?.posted || '' : prev?.posted || ctx.today
  return {
    ref: prev?.ref || ref,
    title,
    dept: d.dept || '',
    desig: title,
    reportsTo: '',
    location: 'Karachi factory',
    employmentType: 'Full time',
    workplaceType: 'On site',
    vacancies: Math.min(999, Math.max(1, parseInt(d.vac, 10) || 1)),
    shift: '',
    issueDate: '',
    closeDate: prev?.closeDate || '',
    urgent: false,
    description: prev?.description || '',
    responsibilities: [],
    education: 'Matric',
    expMin: Math.max(0, Math.round(num(d.expMin))),
    expMax: Math.max(0, Math.round(num(d.expMax))),
    mustSkills: list(d.skills, LIMITS.tags, LIMITS.skill),
    niceSkills: [],
    languages: [],
    machines: [],
    physical: prev?.physical || '',
    grade: gradeNum(d.grade),
    notes: d.notes.trim(),
    neededBy: d.needed || '',
    docsNeeded: [],
    salaryMin: Math.max(0, Math.round(num(d.salMin))),
    salaryMax: Math.max(0, Math.round(num(d.salMax))),
    payType: 'Fixed salary',
    overtime: false,
    benefits: [],
    probationMonths: 0,
    status,
    posted,
    createdBy: prev?.createdBy || ctx.by,
    createdByName: prev?.createdByName || ctx.byName,
    createdAt: prev?.createdAt || ctx.now,
    updatedAt: ctx.now,
    rev: (prev?.rev || 0) + 1,
  }
}

/** A stored request back into the form (editing a draft). An old-wizard draft loads too. */
export function formFromOpening(o: OpeningDoc): JobForm {
  return {
    title: o.title, dept: o.dept, vac: String(o.vacancies), grade: gradeOf(o) || DEFAULT_GRADE, expMin: String(o.expMin), expMax: String(o.expMax), skills: skillsOf(o),
    salMin: o.salaryMin ? String(o.salaryMin) : '', salMax: o.salaryMax ? String(o.salaryMax) : '', needed: neededOf(o), notes: notesOf(o),
  }
}

/** Why a draft cannot be opened yet ('' when it can). */
export function openBlocker(o: OpeningDoc): string {
  if (Object.keys(validateAll(formFromOpening(o))).length) return 'This draft is not complete. Press Edit draft, fix the highlighted fields, then mark it open.'
  return ''
}

/** Status moves, exactly the ones the live rules accept (joMoveOk): a request that is filled can only be reopened. */
export const STATUS_MOVES: Record<string, OpeningStatus[]> = {
  Draft: ['Open'],
  Open: ['Filled', 'On hold', 'Closed'],
  'On hold': ['Open', 'Filled', 'Closed'],
  Closed: ['Open', 'Filled'],
  Filled: ['Open'],
}
export function moveOpening(o: OpeningDoc, to: OpeningStatus, ctx: Ctx): { ok: true; data: OpeningDoc } | { ok: false; message: string } {
  if (!isApproved(o)) return { ok: false, message: lockedWhy(o) }
  if (!(STATUS_MOVES[o.status] || []).includes(to)) return { ok: false, message: `A request that is ${o.status.toLowerCase()} cannot be set to ${to.toLowerCase()}.` }
  if (o.status === 'Draft' && to === 'Open') {
    const why = openBlocker(o)
    if (why) return { ok: false, message: why }
  }
  return { ok: true, data: { ...o, status: to, posted: o.posted || (to === 'Open' ? ctx.today : ''), updatedAt: ctx.now, rev: o.rev + 1 } }
}

type Change = { ok: true; data: OpeningDoc } | { ok: false; message: string }

// ---------------------------------------------------------------------------------------------------------------------------
// Approval: a new request needs a yes from BOTH owners before it is Open (apprState / appr / apprHist; rules: rules/recruitment.rules.txt)
// ---------------------------------------------------------------------------------------------------------------------------
/** The owners who answer, by login (from the user definitions, never typed here). The login is also the key of their answer on the document. */
export const APPR_LOGINS: string[] = USER_DEFS.filter((u) => u.role === 'owner').map((u) => u.u)
export const ownerNameOf = (login: string): string => USER_DEFS.find((u) => u.u === login)?.name || login
/** Whose answer the signed-in person gives: their own login if they are one of the two owners; in the localhost simulation the simulated owner stands in for the first one; anyone else ''. */
export const approverSlot = (username: string, simulated: boolean, ownerRole: boolean): string => (APPR_LOGINS.includes(username) ? username : simulated && ownerRole ? APPR_LOGINS[0] : '')

export const apprStateOf = (o: Pick<OpeningDoc, 'apprState'>): ApprState => o.apprState ?? 'approved'
/** An old document (no approval step): it counts as approved and is left exactly as it is. */
export const isLegacy = (o: Pick<OpeningDoc, 'apprState'>): boolean => o.apprState === undefined
export const isApproved = (o: Pick<OpeningDoc, 'apprState'>): boolean => apprStateOf(o) === 'approved'
export const isPending = (o: Pick<OpeningDoc, 'apprState'>): boolean => o.apprState === 'pending'
export const isDeclined = (o: Pick<OpeningDoc, 'apprState'>): boolean => o.apprState === 'declined'
/** Counted as an open vacancy (candidates can be added): Open AND approved. A pending or declined request is a Draft and never counts. */
export const isOpenVacancy = (o: Pick<OpeningDoc, 'status' | 'apprState'>): boolean => o.status === 'Open' && isApproved(o)
export const apprOf = (o: Pick<OpeningDoc, 'appr'>): Appr => o.appr || {}
export const yesCount = (o: Pick<OpeningDoc, 'appr'>): number => APPR_LOGINS.filter((l) => apprOf(o)[l]?.v === 'yes').length
/** What the answers on file say: both yes is approved, any no is declined, otherwise still pending. */
export const stateOfAppr = (a: Appr): ApprState => {
  const v = APPR_LOGINS.map((l) => a[l]?.v)
  return v.every((x) => x === 'yes') ? 'approved' : v.includes('no') ? 'declined' : 'pending'
}
const WITHDRAWN = 'Withdrawn by requester'
/** Why a declined request was declined: the owner's reason, or the withdrawal. */
export const declineReason = (o: OpeningDoc): string => {
  const a = APPR_LOGINS.map((l) => apprOf(o)[l]).find((x) => x?.v === 'no')
  return a ? a.reason || '' : WITHDRAWN
}
export const lockedWhy = (o: Pick<OpeningDoc, 'apprState'>): string => (isDeclined(o) ? 'This request was declined. It is closed: file a new request instead.' : 'This request is waiting for both owners to say yes.')

export type Pill = { t: string; c: string }
/** The status pill in the list: a pending or declined request is not open yet, whatever its stored status. */
export const listPill = (o: OpeningDoc): Pill => (isPending(o) ? { t: 'Pending', c: 'gray' } : isDeclined(o) ? { t: 'Not open', c: 'gray' } : { t: o.status, c: OP_THEME[o.status] })
/** The second pill in the list ('1 of 2', 'Declined'); none for an approved or old request. */
export const apprPill = (o: OpeningDoc): Pill | null => (isPending(o) ? { t: `${yesCount(o)} of ${APPR_LOGINS.length}`, c: 'amber' } : isDeclined(o) ? { t: 'Declined', c: 'red' } : null)
/** The pill beside the title on the detail page. */
export const headPill = (o: OpeningDoc): Pill => (isPending(o) ? { t: 'Pending approval', c: 'gray' } : isDeclined(o) ? { t: 'Declined', c: 'red' } : { t: o.status, c: OP_THEME[o.status] })

/** '27 Dec 2026, 3:10 pm' in Karachi time (UTC+5, no daylight saving); `year` false gives '27 Dec, 3:10 pm'. */
export function stampText(ms: number, year = true): string {
  const iso = new Date(ms + 5 * 3600000).toISOString()
  const h = +iso.slice(11, 13)
  const day = fmtDate(iso.slice(0, 10))
  return `${year ? day : day.replace(/ \d{4}$/, '')}, ${h % 12 || 12}:${iso.slice(14, 16)} ${h >= 12 ? 'pm' : 'am'}`
}
const hist = (o: Pick<OpeningDoc, 'apprHist'>, t: string, ctx: Ctx): HistLine[] => [...(o.apprHist || []), { at: ctx.now, t }].slice(-LIMITS.hist)
const yes = (ctx: Ctx): Answer => ({ v: 'yes', at: new Date(ctx.now).toISOString() })

/** A new request: a Draft that waits for approval. An owner who files has said yes by filing (`slot` is their login); a manager's starts with no answers. */
export function fileRequest(d: JobForm, ctx: Ctx, ref: string, slot: string): OpeningDoc {
  const base = buildOpening(d, 'Draft', ctx, ref)
  const lines: HistLine[] = [{ at: ctx.now, t: `${ctx.byName || ctx.by} sent it for approval.` }]
  if (slot) lines.push({ at: ctx.now, t: `${ownerNameOf(slot)} said yes.` })
  // `posted` is the filing day: the rules do not let an answer change it, and an Open request must have one
  return { ...base, posted: ctx.today, apprState: 'pending', appr: slot ? { [slot]: yes(ctx) } : {}, apprHist: lines }
}

/** An owner's yes or no (`slot` is their login). The last yes opens the request in the same write; any no closes it for good. */
export function answerRequest(o: OpeningDoc, slot: string, v: 'yes' | 'no', reason: string, ctx: Ctx): Change {
  if (!APPR_LOGINS.includes(slot)) return { ok: false, message: 'Only the two owners can say yes or no to a hiring request.' }
  if (!isPending(o)) return { ok: false, message: isLegacy(o) ? 'This request does not need approval.' : isDeclined(o) ? lockedWhy(o) : 'This request is already approved.' }
  const why = trim(reason)
  if (v === 'no' && !why) return { ok: false, message: 'Write the reason for declining.' }
  if (why.length > LIMITS.reason) return { ok: false, message: `Keep the reason under ${LIMITS.reason} characters.` }
  const cur = apprOf(o)
  if (cur[slot]?.v === v) return { ok: false, message: `You have already said ${v}.` }
  const appr: Appr = { ...cur, [slot]: v === 'yes' ? yes(ctx) : { v, at: new Date(ctx.now).toISOString(), reason: why } }
  const st = stateOfAppr(appr)
  const line = v === 'yes' ? `${ownerNameOf(slot)} said yes.${st === 'approved' ? ' The request is open.' : ''}` : `${ownerNameOf(slot)} said no: ${why}`
  return { ok: true, data: { ...o, appr, apprState: st, status: st === 'approved' ? 'Open' : 'Draft', apprHist: hist(o, line, ctx), updatedAt: ctx.now, rev: o.rev + 1 } }
}

/** The person who filed it takes it back: closed like a decline, with no owner's no on it. */
export function withdrawRequest(o: OpeningDoc, ctx: Ctx): Change {
  if (!isPending(o)) return { ok: false, message: 'Only a request that is waiting for approval can be withdrawn.' }
  return { ok: true, data: { ...o, apprState: 'declined', apprHist: hist(o, `${ctx.byName || ctx.by} withdrew the request.`, ctx), updatedAt: ctx.now, rev: o.rev + 1 } }
}

// The details whose change asks both owners again (the rules clear the answers on exactly these keys). Experience, skills, notes and channels do not.
const ASKED_AGAIN: Array<[string, (o: OpeningDoc) => string]> = [
  ['Role', (o) => o.title],
  ['Department', (o) => o.dept || 'none'],
  ['Openings', (o) => String(o.vacancies)],
  ['Grade', (o) => gradeOf(o) || 'none'],
  ['Salary range', (o) => salaryShort(o.salaryMin, o.salaryMax)],
  ['Needed by', (o) => (neededOf(o) ? fmtDate(neededOf(o)) : 'none')],
]
/** The requester or an owner edits a request that is still waiting. Changing the role, department, openings, grade, salary or needed-by date clears both yeses (an owner editor is asked again too). */
export function editRequest(o: OpeningDoc, d: JobForm, ctx: Ctx): Change {
  if (!isPending(o)) return { ok: false, message: 'Only a request that is waiting for approval can be edited.' }
  const built = buildOpening(d, 'Draft', ctx, o.ref, o)
  const same = (Object.keys(built) as Array<keyof OpeningDoc>).every((k) => k === 'updatedAt' || k === 'rev' || JSON.stringify(built[k]) === JSON.stringify(o[k]))
  if (same) return { ok: false, message: 'Nothing was changed.' }
  const parts = ASKED_AGAIN.filter(([, f]) => f(built) !== f(o)).map(([l, f]) => `${l} from ${f(o)} to ${f(built)}`)
  const clear = parts.length > 0
  const line = clear ? `${ctx.byName || ctx.by} changed ${parts.join(', ')}.${yesCount(o) ? ' Both yeses cleared.' : ''}` : ''
  return { ok: true, data: { ...built, apprState: 'pending', appr: clear ? {} : apprOf(o), apprHist: line ? hist(o, line, ctx) : o.apprHist || [] } }
}

// ---------------------------------------------------------------------------------------------------------------------------
// Where it is posted: channels
// ---------------------------------------------------------------------------------------------------------------------------
export interface ChannelInput {
  channel: string
  name: string
  postedOn: string
  link: string
  responses: string
  status: string
  note: string
}
export function newChannelInput(today: string): ChannelInput {
  return { channel: 'LinkedIn', name: '', postedOn: today, link: '', responses: '0', status: 'Live', note: '' }
}
export function channelInputOf(c: Channel): ChannelInput {
  return { channel: c.channel, name: c.name || '', postedOn: c.postedOn, link: c.link, responses: String(c.responses), status: c.status, note: c.note || '' }
}
export const channelLabel = (c: Pick<Channel, 'channel' | 'name'>) => (c.channel === 'Other' && c.name ? c.name : c.channel)
export function validateChannel(i: ChannelInput): Errors {
  const e: Errors = {}
  if (!(CHANNEL_KINDS as readonly string[]).includes(i.channel)) e.channel = 'Pick where it is posted.'
  if (i.channel === 'Other') {
    if (!trim(i.name)) e.name = 'Name the place, for example WhatsApp broadcast.'
    else if (trim(i.name).length > LIMITS.chName) e.name = `Keep the name under ${LIMITS.chName} characters.`
  }
  if (!(CHANNEL_STATUSES as readonly string[]).includes(i.status)) e.status = 'Pick a status.'
  if (i.status === 'Not posted yet') {
    if (i.postedOn && !isoDay(i.postedOn)) e.postedOn = 'Pick a real date or clear it.'
  } else if (!isoDay(i.postedOn)) e.postedOn = 'Pick the date it was posted.'
  const l = trim(i.link)
  if (l && !/^https?:\/\/\S+$/i.test(l)) e.link = 'The link must start with http:// or https://.'
  else if (l.length > LIMITS.chLink) e.link = `Keep the link under ${LIMITS.chLink} characters.`
  const r = trim(i.responses)
  if (!/^\d+$/.test(r)) e.responses = 'Enter the responses as a whole number, 0 or more.'
  else if (+r > LIMITS.maxResponses) e.responses = 'That number is too large.'
  if (i.note.length > LIMITS.chNote) e.note = `Keep the note under ${LIMITS.chNote} characters.`
  return e
}
export function buildChannel(i: ChannelInput, by: string, today: string): Channel {
  const other = i.channel === 'Other'
  return {
    channel: i.channel,
    name: other ? trim(i.name) : '',
    postedOn: isoDay(i.postedOn) ? i.postedOn : today,
    link: trim(i.link),
    responses: Math.max(0, parseInt(trim(i.responses), 10) || 0),
    postedBy: i.status === 'Not posted yet' ? '' : by.trim().slice(0, LIMITS.chBy),
    status: i.status as ChannelStatus,
    note: i.note.trim(),
  }
}
export const channelsOf = (o: Pick<OpeningDoc, 'channels'>): Channel[] => (Array.isArray(o.channels) ? o.channels : [])
/** Chips in the list: every row that was posted (live or closed). */
export const postedChips = (o: Pick<OpeningDoc, 'channels'>): Channel[] => channelsOf(o).filter((c) => c.status !== 'Not posted yet')
export const totalResponses = (o: Pick<OpeningDoc, 'channels'>): number => channelsOf(o).reduce((a, c) => a + (c.responses || 0), 0)
export const channelsInUse = (o: Pick<OpeningDoc, 'channels'>): number => postedChips(o).length

function stamp(o: OpeningDoc, channels: Channel[], ctx: Ctx): OpeningDoc {
  return { ...o, channels, updatedAt: ctx.now, rev: o.rev + 1 }
}
const channelGate = (o: OpeningDoc): string => (!isApproved(o) ? 'Posting channels unlock when both owners have said yes.' : o.status === 'Draft' ? 'A draft cannot be posted anywhere yet. Mark it open first.' : '')
export function addChannel(o: OpeningDoc, i: ChannelInput, ctx: Ctx): Change {
  const g = channelGate(o)
  if (g) return { ok: false, message: g }
  if (channelsOf(o).length >= LIMITS.channels) return { ok: false, message: `A request can list up to ${LIMITS.channels} channels. Remove one first.` }
  if (Object.keys(validateChannel(i)).length) return { ok: false, message: 'Fix the highlighted fields.' }
  return { ok: true, data: stamp(o, [...channelsOf(o), buildChannel(i, ctx.byName || ctx.by, ctx.today)], ctx) }
}
export function editChannel(o: OpeningDoc, index: number, i: ChannelInput, ctx: Ctx): Change {
  const g = channelGate(o)
  if (g) return { ok: false, message: g }
  const cur = channelsOf(o)
  if (!cur[index]) return { ok: false, message: 'That channel is not on this request any more. It has been reloaded.' }
  if (Object.keys(validateChannel(i)).length) return { ok: false, message: 'Fix the highlighted fields.' }
  const built = buildChannel(i, cur[index].postedBy || ctx.byName || ctx.by, ctx.today)
  if (i.status === 'Not posted yet') built.postedBy = ''
  return { ok: true, data: stamp(o, cur.map((c, k) => (k === index ? built : c)), ctx) }
}
export function removeChannel(o: OpeningDoc, index: number, ctx: Ctx): Change {
  const g = channelGate(o)
  if (g) return { ok: false, message: g }
  const cur = channelsOf(o)
  if (!cur[index]) return { ok: false, message: 'That channel is not on this request any more. It has been reloaded.' }
  return { ok: true, data: stamp(o, cur.filter((_, k) => k !== index), ctx) }
}

/** The plain text ad. Salary only when asked; Notes never. Lines with nothing to say are left out. */
export function adText(o: OpeningDoc, withSalary: boolean): string {
  const t = [`Hiring: ${o.title}`]
  if (o.dept) t.push(`Department: ${o.dept}`)
  t.push(`Openings: ${o.vacancies}`)
  const g = gradeOf(o)
  if (g) t.push(`Level: ${g}`)
  t.push(`Experience: ${expText(o.expMin, o.expMax)}`)
  const sk = skillsOf(o)
  if (sk.length) t.push(`Skills: ${sk.join(', ')}`)
  if (withSalary && (o.salaryMin || o.salaryMax)) t.push(`Salary: ${pkr(o.salaryMin)} to ${pkr(o.salaryMax).replace('PKR ', '')} a month`)
  const n = neededOf(o)
  if (n) t.push(`Needed by: ${fmtDate(n)}`)
  return t.join('\n')
}

export const openingLabel = (o: Pick<OpeningDoc, 'ref' | 'title'>) => o.title || o.ref

// ---------------------------------------------------------------------------------------------------------------------------
// Candidates (Job Applicant)
// ---------------------------------------------------------------------------------------------------------------------------
export interface Note {
  at: number
  by: string
  text: string
}
export interface CandidateDoc {
  ref: string
  /** Stored as `fullName`: `name` is the doc id in the registry's portal view. */
  fullName: string
  opening: string
  stage: Stage
  stageAt: number
  source: string
  phone: string
  cnicLast6: string
  expectedSalary: number
  applied: string
  docs: string[]
  notes: Note[]
  createdBy: string
  createdAt: number
  updatedAt: number
  rev: number
  _id?: string
}
export interface CandidateInput {
  name: string
  opening: string
  phone: string
  source: string
  expected: string
  cnicLast6: string
  docs?: string[]
}

export const phoneOk = (p: string) => {
  const t = trim(p)
  if (!t) return true
  return /^[0-9+\-\s()]{7,20}$/.test(t) && t.replace(/\D/g, '').length >= 7 && t.replace(/\D/g, '').length <= 15
}

export function validateCandidate(i: CandidateInput, openOpenings: string[]): string {
  const name = trim(i.name)
  if (!name) return 'Full name is required.'
  if (name.length > LIMITS.name) return `Keep the name under ${LIMITS.name} characters.`
  if (!i.opening || !openOpenings.includes(i.opening)) return 'Pick one of the open hiring requests.'
  if (!phoneOk(i.phone)) return 'Enter the phone number with digits only, for example 0300-1234567.'
  if (trim(i.cnicLast6) && !/^\d{6}$/.test(trim(i.cnicLast6))) return 'Enter only the last 6 digits of the CNIC. The full number is not kept here.'
  if (trim(i.expected) && !(num(i.expected) >= 0 && num(i.expected) <= 10000000)) return 'Expected salary must be a number in PKR.'
  if (!(SOURCES as readonly string[]).includes(i.source)) return 'Pick where the candidate came from.'
  return ''
}
export function buildCandidate(i: CandidateInput, ctx: Ctx, ref: string): CandidateDoc {
  return {
    ref,
    fullName: trim(i.name),
    opening: i.opening,
    stage: 'Applied',
    stageAt: ctx.now,
    source: i.source,
    phone: trim(i.phone),
    cnicLast6: trim(i.cnicLast6),
    expectedSalary: Math.round(num(i.expected)),
    applied: ctx.today,
    docs: (i.docs || []).filter((d) => CAND_DOCS.includes(d)),
    notes: [{ at: ctx.now, by: ctx.by, text: 'Added to the candidate book.' }],
    createdBy: ctx.by,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    rev: 1,
  }
}
export function moveStage(c: CandidateDoc, to: string, ctx: Ctx): { ok: true; data: CandidateDoc } | { ok: false; message: string } {
  if (!(STAGES as readonly string[]).includes(to)) return { ok: false, message: 'That is not a stage.' }
  if (c.stage === to) return { ok: false, message: `${c.fullName} is already ${to}.` }
  return { ok: true, data: { ...c, stage: to as Stage, stageAt: ctx.now, notes: [...c.notes, { at: ctx.now, by: ctx.by, text: `Moved from ${c.stage} to ${to}.` }], updatedAt: ctx.now, rev: c.rev + 1 } }
}
export function addNote(c: CandidateDoc, text: string, ctx: Ctx): { ok: true; data: CandidateDoc } | { ok: false; message: string } {
  const t = trim(text)
  if (!t) return { ok: false, message: 'Write a note first.' }
  if (t.length > LIMITS.note) return { ok: false, message: `Keep a note under ${LIMITS.note} characters.` }
  if (c.notes.length >= LIMITS.notes) return { ok: false, message: 'This candidate has the most notes the book keeps.' }
  return { ok: true, data: { ...c, notes: [...c.notes, { at: ctx.now, by: ctx.by, text: t }], updatedAt: ctx.now, rev: c.rev + 1 } }
}
export const isActive = (c: Pick<CandidateDoc, 'stage'>) => c.stage !== 'Hired' && c.stage !== 'Rejected'
export const whatsapp = (phone: string) => {
  let d = String(phone || '').replace(/\D+/g, '')
  if (d.startsWith('0092')) d = d.slice(2)
  else if (d.startsWith('0')) d = '92' + d.slice(1)
  return d.length >= 11 ? 'wa.me/' + d : ''
}
export function filterCandidates(all: CandidateDoc[], f: { q: string; op: string; stage: string; src: string }): CandidateDoc[] {
  const q = trim(f.q).toLowerCase()
  const qd = q.replace(/\D/g, '')
  return all.filter((c) => (!f.op || c.opening === f.op) && (!f.stage || c.stage === f.stage) && (!f.src || c.source === f.src) && (!q || (c.fullName + ' ' + c.phone).toLowerCase().includes(q) || (qd.length >= 3 && c.phone.replace(/\D/g, '').includes(qd))))
}
export const monthOf = (iso: string) => iso.slice(0, 7)
export function hiredThisMonth(cands: CandidateDoc[], today: string): number {
  const start = Date.parse(monthOf(today) + '-01T00:00:00+05:00')
  return cands.filter((c) => c.stage === 'Hired' && c.stageAt >= start).length
}

// ---------------------------------------------------------------------------------------------------------------------------
// Interviews
// ---------------------------------------------------------------------------------------------------------------------------
export interface InterviewDoc {
  ref: string
  applicant: string
  opening: string
  round: string
  interviewer: string
  mode: string
  date: string
  time: string
  status: 'Scheduled' | 'Done'
  rating: number
  recommendation: '' | 'Hire' | 'No hire'
  feedback: string
  createdBy: string
  createdAt: number
  doneAt: number
  rev: number
  _id?: string
}
export interface ScheduleInput {
  applicant: string
  round: string
  mode: string
  interviewer: string
  date: string
  time: string
}
export function validateSchedule(i: ScheduleInput, cand: CandidateDoc | undefined, today: string): string {
  if (!cand) return 'Pick a candidate.'
  if (!isActive(cand)) return `${cand.fullName} is already ${cand.stage.toLowerCase()}, so there is nothing to schedule.`
  if (!(ROUNDS as readonly string[]).includes(i.round)) return 'Pick a round.'
  if (!(MODES as readonly string[]).includes(i.mode)) return 'Pick in person or phone.'
  if (!trim(i.interviewer)) return 'Pick who will interview.'
  if (trim(i.interviewer).length > LIMITS.name) return 'That interviewer name is too long.'
  if (!ISO.test(i.date || '')) return 'Pick the date.'
  if (i.date < today) return 'Pick today or a later day.'
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(i.time || '')) return 'Pick the time.'
  return ''
}
export function buildInterview(i: ScheduleInput, cand: CandidateDoc, ctx: Ctx, ref: string): InterviewDoc {
  return {
    ref, applicant: i.applicant, opening: cand.opening, round: i.round, interviewer: trim(i.interviewer), mode: i.mode, date: i.date, time: i.time, status: 'Scheduled',
    rating: 0, recommendation: '', feedback: '', createdBy: ctx.by, createdAt: ctx.now, doneAt: 0, rev: 1,
  }
}
export function validateFeedback(rating: number, rec: string): string {
  if (!(rating >= 1 && rating <= 5) || !['Hire', 'No hire'].includes(rec)) return 'Pick a rating and a hire or no hire recommendation.'
  return ''
}
export function buildFeedback(iv: InterviewDoc, rating: number, rec: 'Hire' | 'No hire', text: string, ctx: Ctx): { ok: true; data: InterviewDoc } | { ok: false; message: string } {
  const bad = validateFeedback(rating, rec)
  if (bad) return { ok: false, message: bad }
  const t = trim(text) || 'No comment.'
  if (t.length > LIMITS.feedback) return { ok: false, message: `Keep the feedback under ${LIMITS.feedback} characters.` }
  return { ok: true, data: { ...iv, status: 'Done', rating, recommendation: rec, feedback: t, doneAt: iv.doneAt || ctx.now, rev: iv.rev + 1 } }
}
export const feedbackNote = (iv: Pick<InterviewDoc, 'interviewer'>, rating: number, rec: string) => `Interview feedback from ${iv.interviewer}: ${rating} of 5, ${rec.toLowerCase()}.`
export const whenOf = (iv: Pick<InterviewDoc, 'date' | 'time'>, today: string) => (iv.date === today ? 'Today' : fmtDate(iv.date)) + ', ' + fmtTime12(iv.time)
export const byWhen = (a: InterviewDoc, b: InterviewDoc) => ((a.date + a.time) < (b.date + b.time) ? -1 : (a.date + a.time) > (b.date + b.time) ? 1 : 0)
/** Interviewers: people of grade P3 and above, by name (the mock's rule), from the employee list the login may read. */
export function interviewerNames(emps: Array<{ name: string; grade: string; status?: string }>): string[] {
  return [...new Set(emps.filter((e) => gradeRank(e.grade) >= INTERVIEWER_MIN_GRADE && String(e.status || 'active').toLowerCase() !== 'inactive').map((e) => e.name).filter(Boolean))].sort((a, b) => a.localeCompare(b))
}

// ---------------------------------------------------------------------------------------------------------------------------
// Onboarding checklists
// ---------------------------------------------------------------------------------------------------------------------------
export interface TemplateItem {
  label: string
  owner: string
}
export interface ChecklistItem extends TemplateItem {
  done: boolean
  doneAt: number
  doneBy: string
}
export interface ChecklistDoc {
  kind: 'hire'
  employee: string
  employeeName: string
  designation: string
  joined: string
  items: ChecklistItem[]
  startedBy: string
  startedAt: number
  updatedAt: number
  rev: number
  _id?: string
}
export interface TemplateDoc {
  kind: 'template'
  items: TemplateItem[]
  updatedBy: string
  updatedAt: number
  rev: number
}
export const TEMPLATE_ID = 'template'
export const TASK_OWNERS = ['HR', 'Store', 'Supervisor', 'Accounts', 'Owner', 'Worker']
/** The mock's joining checklist. The last five are the sign-up onboarding tasks (approval, activation code, activation, photo, policies). */
export const DEFAULT_TEMPLATE: TemplateItem[] = [
  { label: 'ID card issued', owner: 'HR' },
  { label: 'Locker allotted', owner: 'Store' },
  { label: 'Machine ID registered on the attendance device', owner: 'HR' },
  { label: 'Uniform given', owner: 'Store' },
  { label: 'Safety briefing done', owner: 'Supervisor' },
  { label: 'Bank account details collected', owner: 'Accounts' },
  { label: 'Bilingual policy sign-off', owner: 'HR' },
  { label: 'Shift explained', owner: 'Supervisor' },
  { label: 'Sign-up approved', owner: 'Owner' },
  { label: 'Activation code handed over', owner: 'HR' },
  { label: 'Account activated', owner: 'Worker' },
  { label: 'Profile photo added', owner: 'Worker' },
  { label: 'Policies read', owner: 'Worker' },
]
export const SIGNUP_TASKS = DEFAULT_TEMPLATE.slice(-5).map((t) => t.label)

export function buildChecklist(emp: { id: string; name: string; designation: string; joined: string }, template: TemplateItem[], ctx: Ctx): ChecklistDoc {
  return {
    kind: 'hire', employee: emp.id, employeeName: emp.name, designation: emp.designation || '', joined: emp.joined || '',
    items: template.map((t) => ({ label: t.label, owner: t.owner, done: false, doneAt: 0, doneBy: '' })),
    startedBy: ctx.by, startedAt: ctx.now, updatedAt: ctx.now, rev: 1,
  }
}
export function progressOf(c: Pick<ChecklistDoc, 'items'>): { done: number; total: number; pct: number } {
  const total = c.items.length
  const done = c.items.filter((i) => i.done).length
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0 }
}
export function toggleItem(c: ChecklistDoc, index: number, done: boolean, ctx: Ctx): { ok: true; data: ChecklistDoc } | { ok: false; message: string } {
  const it = c.items[index]
  if (!it) return { ok: false, message: 'That step is not on this checklist any more. Refresh the page.' }
  if (it.done === done) return { ok: true, data: c }
  const items = c.items.map((x, i) => (i === index ? { ...x, done, doneAt: done ? ctx.now : 0, doneBy: done ? ctx.by : '' } : x))
  return { ok: true, data: { ...c, items, updatedAt: ctx.now, rev: c.rev + 1 } }
}
export function validateTemplateItem(label: string, existing: TemplateItem[]): string {
  const t = trim(label)
  if (!t) return 'Type the step first.'
  if (t.length > LIMITS.step) return `Keep a step under ${LIMITS.step} characters.`
  if (existing.length >= LIMITS.template) return `A checklist holds up to ${LIMITS.template} steps.`
  if (existing.some((x) => x.label.toLowerCase() === t.toLowerCase())) return 'That step is already on the list.'
  return ''
}
export function buildTemplate(items: TemplateItem[], ctx: Ctx, prev?: TemplateDoc | null): TemplateDoc {
  return { kind: 'template', items: items.map((i) => ({ label: trim(i.label), owner: i.owner })), updatedBy: ctx.by, updatedAt: ctx.now, rev: (prev?.rev || 0) + 1 }
}
export const joinedText = (e: { designation?: string; joined?: string }) => `${e.designation || 'New hire'}${e.joined ? ', joined ' + fmtDate(e.joined) : ''}`
