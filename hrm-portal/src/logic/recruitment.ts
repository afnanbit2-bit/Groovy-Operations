// Recruitment (Phase 5). Pure logic, no Firestore, no clock (callers pass `now` and `today`). Frappe recruitment is Desk-only, so the data model
// follows Frappe's Job Opening / Job Applicant / Interview names and the screens follow the approved mock (portal-mock/screens-a.js). No GPL code.
//
// Stored shapes (STORED field names, new collections job_openings, job_applicants, interviews, onboarding_tasks; proposed rules in
// rules/recruitment.rules.txt). Candidate personal data stays in these documents: the CNIC is kept as its LAST SIX digits only (as the mock shows
// "Ending 482913"), there is no file upload and no outside service.
import { fmtDate, fmtTime12 } from './format'
import { gradeRank } from './shifts'

// ---------------------------------------------------------------------------------------------------------------------------
// Lists (the mock's)
// ---------------------------------------------------------------------------------------------------------------------------
export const STAGES = ['Applied', 'Screening', 'Interview', 'Offer', 'Hired', 'Rejected'] as const
export type Stage = (typeof STAGES)[number]
export const STAGE_THEME: Record<string, string> = { Applied: 'gray', Screening: 'blue', Interview: 'violet', Offer: 'amber', Hired: 'green', Rejected: 'red' }
export const OPENING_STATUSES = ['Open', 'On hold', 'Closed', 'Draft'] as const
export type OpeningStatus = (typeof OPENING_STATUSES)[number]
export const OP_THEME: Record<string, string> = { Open: 'green', 'On hold': 'amber', Closed: 'gray', Draft: 'blue' }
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
export const SHIFT_LIST = ['General, 9:00 am to 6:00 pm', 'Stitching, 9:00 am to 7:00 pm', 'General, 10:00 am to 7:00 pm', 'Morning, 7:00 am to 4:00 pm', 'Evening, 12:00 pm to 9:00 pm']
export const PJ_STEPS = ['Job details', 'Requirements', 'Pay and benefits', 'Hiring process', 'Review'] as const
export const PJ_LOCS = ['Karachi factory', 'Office', 'Remote']
export const PJ_EMP = ['Full time', 'Part time', 'Contract', 'Piece rate']
export const PJ_EDU = ['No formal education', 'Primary', 'Matric', 'Intermediate', 'Bachelor', 'Master']
export const PJ_LANGS = ['Urdu', 'English', 'Sindhi', 'Pashto', 'Punjabi', 'Balochi']
export const PJ_MACH = ['Single needle', 'Overlock', 'Flatlock', 'Cutting', 'Embroidery handling', 'QC']
export const PJ_DOCS = ['CNIC copy', 'Experience letter', 'Photo', 'Educational certificate']
export const PJ_BEN = ['Staff discount', 'Lunch', 'Chai', 'Transport', 'Medical', 'Annual increment']
export const PJ_SRC = ['Walk-in', 'Referral', 'Rozee', 'LinkedIn', 'Instagram', 'WhatsApp']
export const PJ_ROUNDS = ['HR screen', 'Trade test', 'Manager interview', 'Final interview']
export const PJ_PAY = ['Fixed salary', 'Piece rate']
export const PJ_PROBATION = [0, 1, 2, 3, 6]
export const CAND_DOCS = ['CNIC copy', 'Experience letter', 'Photo', 'Educational certificate', 'CV', 'Degree', 'Bank details', 'Portfolio link']

// Limits (the proposed rules enforce the same numbers).
export const LIMITS = { title: 120, name: 80, note: 500, notes: 200, feedback: 1000, desc: 4000, resp: 8, questions: 5, rounds: 5, tags: 20, template: 40, step: 80 }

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
// Job opening: the form (strings, as typed) and the stored document
// ---------------------------------------------------------------------------------------------------------------------------
export interface Question {
  t: string
  type: 'yn' | 'txt'
  must: boolean
}
export interface JobForm {
  title: string
  dept: string
  desig: string
  reports: string
  loc: string
  emp: string
  wp: string
  vac: string
  shift: string
  issue: string
  close: string
  urgent: boolean
  desc: string
  resp: string[]
  edu: string
  expMin: string
  expMax: string
  must: string[]
  nice: string[]
  langs: string[]
  machines: string[]
  phys: string
  docs: string[]
  qs: Question[]
  salMin: string
  salMax: string
  payType: string
  ot: boolean
  benefits: string[]
  probation: string
  sources: string[]
  reviewer: string
  rounds: string[]
  auto: boolean
}

export function newForm(): JobForm {
  return {
    title: '', dept: '', desig: '', reports: '', loc: 'Karachi factory', emp: 'Full time', wp: 'On site', vac: '1', shift: '', issue: '', close: '', urgent: false,
    desc: '', resp: [''], edu: 'Matric', expMin: '0', expMax: '2', must: [], nice: [], langs: ['Urdu'], machines: [], phys: '', docs: ['CNIC copy'], qs: [],
    salMin: '', salMax: '', payType: 'Fixed salary', ot: false, benefits: [], probation: '3', sources: ['Walk-in'], reviewer: '', rounds: ['HR screen'], auto: false,
  }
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
  docsNeeded: string[]
  questions: Question[]
  salaryMin: number
  salaryMax: number
  payType: string
  overtime: boolean
  benefits: string[]
  probationMonths: number
  sources: string[]
  reviewer: string
  rounds: string[]
  autoReject: boolean
  status: OpeningStatus
  posted: string
  createdBy: string
  createdByName: string
  createdAt: number
  updatedAt: number
  rev: number
  /** The Firestore document id (added by the store, never stored). */
  _id?: string
}

export type Errors = Record<string, string>

export function validateStep(step: number, d: JobForm): Errors {
  const e: Errors = {}
  if (step === 1) {
    if (!trim(d.title)) e.title = 'Job title is required.'
    else if (trim(d.title).length > LIMITS.title) e.title = `Keep the job title under ${LIMITS.title} characters.`
    if (!d.dept) e.dept = 'Pick a department.'
    if (!(parseInt(d.vac, 10) >= 1)) e.vac = 'Enter at least 1 vacancy.'
    else if (parseInt(d.vac, 10) > 999) e.vac = 'Enter 999 vacancies or fewer.'
    if (d.issue && d.close && d.close < d.issue) e.close = 'Closing date must be on or after the issue date.'
    if (d.desc.length > LIMITS.desc) e.desc = `Keep the description under ${LIMITS.desc} characters.`
  }
  if (step === 2) {
    const a = num(d.expMin)
    const b = num(d.expMax)
    if (b < a) e.expMax = 'Maximum years must be at least the minimum.'
    d.qs.forEach((q, i) => {
      if (!trim(q.t)) e['q' + i] = 'Write the question or remove it.'
    })
  }
  if (step === 3) {
    const a = num(d.salMin)
    const b = num(d.salMax)
    if (!a) e.salMin = 'Enter the minimum monthly salary.'
    if (!b) e.salMax = 'Enter the maximum monthly salary.'
    else if (a && b < a) e.salMax = 'Maximum must be at least the minimum.'
  }
  return e
}
export function validateAll(d: JobForm): { err: Errors; first: number } {
  const all: Errors = {}
  let first = 0
  for (let i = 1; i <= 4; i++) {
    const e = validateStep(i, d)
    for (const k of Object.keys(e)) {
      all[k] = e[k]
      if (!first) first = i
    }
  }
  return { err: all, first }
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
export const probationText = (m: unknown) => (+(m as number) ? `${m} months`.replace('1 months', '1 month') : 'None')
export const shiftOf = (d: { shift: string; dept: string }) => d.shift || (d.dept ? DEPT_SHIFT[d.dept] || 'Not set' : 'Not set')

/** The description box: `**bold**` and `- bullet` lines, as the mock. Returned as data so a screen never needs v-html. */
export interface RichPart {
  t: string
  b: boolean
}
export type RichBlock = { kind: 'p'; parts: RichPart[] } | { kind: 'ul'; items: RichPart[][] }
function inline(x: string): RichPart[] {
  const out: RichPart[] = []
  const re = /\*\*(.+?)\*\*/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(x))) {
    if (m.index > last) out.push({ t: x.slice(last, m.index), b: false })
    out.push({ t: m[1], b: true })
    last = m.index + m[0].length
  }
  if (last < x.length) out.push({ t: x.slice(last), b: false })
  return out
}
export function richBlocks(text: string): RichBlock[] {
  const out: RichBlock[] = []
  let list: RichPart[][] | null = null
  for (const line of String(text || '').split('\n')) {
    const m = /^\s*[-*]\s+(.*)$/.exec(line)
    if (m) {
      if (!list) {
        list = []
        out.push({ kind: 'ul', items: list })
      }
      list.push(inline(m[1]))
    } else {
      list = null
      if (line.trim()) out.push({ kind: 'p', parts: inline(line) })
    }
  }
  return out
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

const list = (a: string[], max = 50) => a.map(trim).filter(Boolean).slice(0, max)

export interface Ctx {
  now: number
  today: string
  by: string
  byName: string
}

/** The stored document for an opening. `prev` is set when an existing draft is saved again. */
export function buildOpening(d: JobForm, status: OpeningStatus, ctx: Ctx, ref: string, prev?: OpeningDoc | null): OpeningDoc {
  const title = trim(d.title)
  const posted = status === 'Draft' ? prev?.posted || '' : prev?.posted || ctx.today
  return {
    ref: prev?.ref || ref,
    title,
    dept: d.dept || '',
    desig: trim(d.desig) || title,
    reportsTo: d.reports || '',
    location: d.loc,
    employmentType: d.emp,
    workplaceType: 'On site',
    vacancies: Math.min(999, Math.max(1, parseInt(d.vac, 10) || 1)),
    shift: d.shift || '',
    issueDate: d.issue || '',
    closeDate: d.close || '',
    urgent: !!d.urgent,
    description: d.desc,
    responsibilities: list(d.resp, LIMITS.resp),
    education: d.edu,
    expMin: Math.max(0, Math.round(num(d.expMin))),
    expMax: Math.max(0, Math.round(num(d.expMax))),
    mustSkills: list(d.must, LIMITS.tags),
    niceSkills: list(d.nice, LIMITS.tags),
    languages: list(d.langs, 8),
    machines: list(d.machines, 8),
    physical: trim(d.phys).slice(0, 200),
    docsNeeded: list(d.docs, 8),
    questions: d.qs.slice(0, LIMITS.questions).map((q) => ({ t: trim(q.t), type: q.type === 'txt' ? 'txt' : 'yn', must: q.type === 'yn' && !!q.must })),
    salaryMin: Math.max(0, Math.round(num(d.salMin))),
    salaryMax: Math.max(0, Math.round(num(d.salMax))),
    payType: d.payType,
    overtime: !!d.ot,
    benefits: list(d.benefits, 10),
    probationMonths: PJ_PROBATION.includes(+d.probation) ? +d.probation : 0,
    sources: list(d.sources, 8),
    reviewer: d.reviewer || '',
    rounds: list(d.rounds, LIMITS.rounds),
    autoReject: !!d.auto,
    status,
    posted,
    createdBy: prev?.createdBy || ctx.by,
    createdByName: prev?.createdByName || ctx.byName,
    createdAt: prev?.createdAt || ctx.now,
    updatedAt: ctx.now,
    rev: (prev?.rev || 0) + 1,
  }
}

/** A stored opening back into the form (editing a draft). */
export function formFromOpening(o: OpeningDoc): JobForm {
  return {
    title: o.title, dept: o.dept, desig: o.desig === o.title ? '' : o.desig, reports: o.reportsTo, loc: o.location, emp: o.employmentType, wp: 'On site', vac: String(o.vacancies),
    shift: o.shift, issue: o.issueDate, close: o.closeDate, urgent: o.urgent, desc: o.description, resp: o.responsibilities.length ? [...o.responsibilities] : [''],
    edu: o.education, expMin: String(o.expMin), expMax: String(o.expMax), must: [...o.mustSkills], nice: [...o.niceSkills], langs: [...o.languages], machines: [...o.machines],
    phys: o.physical, docs: [...o.docsNeeded], qs: o.questions.map((q) => ({ ...q })), salMin: o.salaryMin ? String(o.salaryMin) : '', salMax: o.salaryMax ? String(o.salaryMax) : '',
    payType: o.payType, ot: o.overtime, benefits: [...o.benefits], probation: String(o.probationMonths), sources: [...o.sources], reviewer: o.reviewer, rounds: [...o.rounds], auto: o.autoReject,
  }
}

/** The form fields of a stored opening, for the validators (a published opening must pass them all). */
export const openingComplete = (o: OpeningDoc) => validateAll(formFromOpening(o))

/** Status buttons in the detail drawer: which moves exist from which status (the mock's Publish / Reopen, Put on hold, Close). */
export const STATUS_MOVES: Record<string, OpeningStatus[]> = { Draft: ['Open'], Open: ['On hold', 'Closed'], 'On hold': ['Open', 'Closed'], Closed: ['Open'] }
export function moveOpening(o: OpeningDoc, to: OpeningStatus, ctx: Ctx): { ok: true; data: OpeningDoc } | { ok: false; message: string } {
  if (!(STATUS_MOVES[o.status] || []).includes(to)) return { ok: false, message: `An opening that is ${o.status.toLowerCase()} cannot be set to ${to.toLowerCase()}.` }
  if (to === 'Open' && o.status === 'Draft') {
    const a = openingComplete(o)
    if (a.first) return { ok: false, message: 'This draft is not complete. Press Edit draft, fix the highlighted fields, then publish.' }
  }
  return { ok: true, data: { ...o, status: to, posted: o.posted || (to === 'Open' ? ctx.today : ''), updatedAt: ctx.now, rev: o.rev + 1 } }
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
  if (!i.opening || !openOpenings.includes(i.opening)) return 'Pick one of the open openings.'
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
