// The worker's own Attendance screen: what each of their days says, and the three "This month" counters. Pure: no store, no clock, no network.
// NOTHING is re-implemented here. Every judgement is the staff engine's own, called the way the staff Daily and Monthly views call it, so the worker never sees a number payroll disagrees with:
//   a day (late, no punch-out, early leave, day off, leave)  -> logic/attendance.ts dailyRows  (-> shifts.ts resolveShift, isLatePunch, dayFacts, exitOf)
//   the month counters                                        -> logic/attendance.ts computeRange (the tally payroll and the staff Late/Early report read), and shifts.ts deductsOn for when early leave / no punch-out start costing pay
// The portal's rules are used where the main app differs (early leave and missing punch-out counts: shifts.ts exitOf). HR's excuses (shifts.ts excuseMap / excusedOf) and HR's own corrections
// (corrections.ts map) are passed in exactly as the staff screens pass them, so an excused day never counts and a corrected day is judged on the corrected punches. What the worker's login cannot read
// (a department-wide shift request, and those two until the rules let a worker read their own) is listed in the store (stores/attendance.ts loadOwnMonth). With no readable shift rules (hrm_public/shifts missing) nothing is judged: every day shows its hours only.
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as A from './attendance'
import * as C from './corrections'
import * as S from './shifts'
import { addDays, isDay } from './leave'
import { fmtDate, fmtTime12 } from './format'
import { countsOn } from './policyStart'
import { requestToCorrection, type AttRequest } from './requests'
import type { DayData, PunchRec } from '@/data/attendanceSource'
type Rec = Record<string, any>

export type DayKind = 'normal' | 'late' | 'early' | 'noout' | 'nopunch' | 'off' | 'leave' | 'pending' | 'excused'
export interface DayTag {
  text: string
  /** red = the day needs HR; amber = it counts, but is a softer thing; muted = HR already dealt with it (excused / corrected), no bar */
  tone: 'red' | 'amber' | 'muted'
}
export interface WorkerDay {
  date: string
  kind: DayKind
  /** red bar: nothing punched, or In with no Out. amber bar: late or left early. '' = no bar */
  bar: 'red' | 'amber' | ''
  /** "In 9:01 am to 6:05 pm" / "In 9:01 am, Out --" / "In --, Out --" / "Day off" / "Holiday" / "On leave" */
  line: string
  hours: string
  tags: DayTag[]
  /** the quiet second line under a tagged day ('' = none) */
  cost: string
  /** true for a day the worker may be asked about (a red or amber day) */
  problem: boolean
}
export interface Counter {
  key: 'late' | 'early' | 'noOut'
  label: string
  n: number
  limit: number
  /** false = this one does not cost pay yet (dashed pips) */
  live: boolean
  sub: string
}
export interface WorkerMonth {
  /** false = the shift rules could not be read: days show hours only, there are no counters and no tags */
  judged: boolean
  monthKey: string
  monthLabel: string
  counters: Counter[]
  rule: string
  /** "One more late day and 1 day's pay is cut." ('' = none) */
  hint: string
  /** the days of the window, newest first (the first 10 are shown, the rest are behind "Show earlier days") */
  days: WorkerDay[]
  /** the days of the window with no punch-out, newest first (today never counts: it is not over) */
  missingOutDays: string[]
  /** at least one day with a punch in the whole window: false = "No days yet" */
  hasAnyPunch: boolean
  /** this month has punched days and not one problem day */
  clean: boolean
  /** the Attendance Request path banner text, '' = none */
  banner: string
}

const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** 17 Dec (no year: the screen shows the current month and the one before it). */
export const dayShort = (iso: string): string => `${+iso.slice(8, 10)} ${MON[+iso.slice(5, 7) - 1].slice(0, 3)}`
export const dowShort = (iso: string): string => DOW[new Date(iso + 'T00:00:00Z').getUTCDay()]
/** How many days back the screen reads (today and 30 before it): the month so far, and the days of the month before when this one is young. */
export const WINDOW_DAYS = 31

/** The approved requests of this person turned into the corrections HR's approval made (the same maths the staff screens apply: logic/requests.ts requestToCorrection, logic/corrections.ts validate). */
export function correctionsFromRequests(me: Rec, requests: AttRequest[]): Record<string, Rec> {
  const rows: Rec[] = []
  for (const r of requests || []) {
    if (!r || r.status !== 'approved' || !isDay(r.day)) continue
    const c = requestToCorrection(r, r.decisionNote || '')
    const v = C.validate({ type: c.type, ops: c.ops.map((o) => ({ action: 'add', from: '', time: o.time, punchType: o.punchType })), reason: c.reason })
    if (!v.ok) continue
    rows.push({ employeeId: me._id, employeeName: me.name, date: r.day, type: v.value.type, ops: v.value.ops, dayStatus: v.value.dayStatus, reason: v.value.reason, status: 'active', edits: [] })
  }
  return C.map(rows)
}

export interface WorkerInput {
  me: Rec
  /** hrm_public/shifts + hrm_public/holidays + hrm_policy_public/leave + the department shifts, merged into the one shape shiftPolicy reads. null = the shift rules could not be read */
  policy: Rec | null
  /** day -> that person's punches, any order */
  punches: Record<string, PunchRec[]>
  shiftRequests?: S.ShiftRequest[]
  leave?: Record<string, Record<string, A.LeaveDay>>
  /** HR's corrections of this person, corrections.ts map(rows); absent = none */
  corrMap?: Record<string, Rec>
  /** HR's excuses of this person, shifts.ts excuseMap(rows); absent = none */
  excuses?: Record<string, Rec>
  today: string
}

export const EXCUSED_NOTE = 'HR excused this day'
export const CORRECTED_NOTE = 'HR corrected this day'

/** The person's day as the shape every staff function takes: attendance/{date}/{k40}/{pushId}. */
function dayData(k40: string, list: PunchRec[] | undefined): DayData | null {
  if (!list || !list.length) return null
  const m: Record<string, PunchRec> = {}
  list.forEach((p, i) => (m['p' + i] = p))
  return { [k40]: m }
}

export function workerMonth(inp: WorkerInput): WorkerMonth {
  const { me, today } = inp
  const k40 = String(me.k40UserId == null ? '' : me.k40UserId).trim()
  const monthKey = today.slice(0, 7)
  const monthStart = monthKey + '-01'
  const first = addDays(today, 1 - WINDOW_DAYS)
  const join = typeof me.joinDate === 'string' && isDay(me.joinDate) ? me.joinDate : ''
  const dates = A.rangeDays(first, today, today).filter((d) => !join || d >= join).reverse()
  const hasAnyPunch = dates.some((d) => (inp.punches[d] || []).length > 0)
  const base: WorkerMonth = { judged: !!inp.policy, monthKey, monthLabel: `${MON[+monthKey.slice(5, 7) - 1]} ${monthKey.slice(0, 4)}`, counters: [], rule: '', hint: '', days: [], missingOutDays: [], hasAnyPunch, clean: false, banner: '' }
  const hoursOnly = (d: string): WorkerDay => {
    const list = (inp.punches[d] || []).slice().sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''))
    const f = list[0]?.time || ''
    const l = list.length > 1 ? list[list.length - 1].time || '' : ''
    return { date: d, kind: 'normal', bar: '', line: f ? `In ${fmtTime12(f)}${l ? ` to ${fmtTime12(l)}` : ''}` : 'No punches', hours: f && l ? S.otHM(S.minutesBetween(f, l)) : '', tags: [], cost: '', problem: false }
  }
  if (!inp.policy || !k40) {
    base.days = dates.map(hoursOnly)
    return base
  }
  const pol = S.shiftPolicy(inp.policy)
  const srq = inp.shiftRequests || []
  const corrMap = inp.corrMap || {}
  const excuses = inp.excuses || {}
  const data: Record<string, DayData | null> = {}
  dates.forEach((d) => (data[d] = dayData(k40, inp.punches[d])))
  // the month tally: the engine payroll and the staff Monthly view read
  const range = A.computeRange({ employees: [me], policies: inp.policy, data, corrMap, excuses, leave: inp.leave, shiftRequests: srq, startDay: monthStart, endDay: today, today })
  const t = range.byEmp[me._id]
  const lateLimit = S.lateCount(inp.policy, today)
  const earlyLimit = pol.earlyLeaveCountBeforeAbsent
  const noOutLimit = pol.missingOutCountBeforeAbsent
  const from = pol.earlyLeaveDeductFrom
  const earlyLive = S.deductsOn(inp.policy, today)
  const lateLive = countsOn(inp.policy, today, 'late')
  const dateSub = from ? `From ${fmtDate(from)}` : 'Not counted for pay yet'
  const counted = (n: number, ded: number | undefined) => (earlyLive ? ded ?? 0 : n)
  const lateN = t?.late ?? 0
  base.counters = [
    { key: 'late', label: 'Late', n: lateN, limit: lateLimit, live: lateLive, sub: lateLive ? 'Counts now' : 'Not counted yet' },
    { key: 'early', label: 'Early leave', n: counted(t?.early ?? 0, t?.earlyDed), limit: earlyLimit, live: earlyLive, sub: earlyLive ? 'Counts now' : dateSub },
    { key: 'noOut', label: 'No punch-out', n: counted(t?.missingOut ?? 0, t?.missingOutDed), limit: noOutLimit, live: earlyLive, sub: earlyLive ? 'Counts now' : dateSub },
  ]
  const lateRule = `Late: every ${lateLimit} cost 1 day's pay.`
  const same = lateLimit === earlyLimit && earlyLimit === noOutLimit
  base.rule = earlyLive ? (same ? `Every ${lateLimit} of these cost 1 day's pay.` : `Late: every ${lateLimit}. Early leave: every ${earlyLimit}. No punch-out: every ${noOutLimit}. Each cost 1 day's pay.`) : from ? `${lateRule} Early leave and no punch-out: from ${fmtDate(from)}, ${earlyLimit} of these cost a day.` : `${lateRule} Early leave and no punch-out are not counted for pay yet.`
  if (lateLive && lateN >= lateLimit) base.hint = `${lateN} late days: 1 day's pay is cut.`
  else if (lateLive && lateN === lateLimit - 1 && lateLimit > 1) base.hint = "One more late day and 1 day's pay is cut."

  const cost = (kind: 'late' | 'early' | 'noout', d: string): string => {
    if (kind === 'late') return countsOn(inp.policy, d, 'late') ? `Counts as late. ${lateLimit} late days cost a day.` : 'Late, but not counted yet.'
    const lim = kind === 'early' ? earlyLimit : noOutLimit
    const what = kind === 'early' ? 'early leave' : 'no punch-out'
    if (S.deductsOn(inp.policy, d)) return `Counts as ${what}. ${lim} cost a day.`
    return from ? `Counts toward ${lim} from ${fmtDate(from)}.` : 'Noted, not counted for pay yet.'
  }
  const rowsOf = (d: string) => A.dailyRows({ employees: [me], policies: inp.policy, date: d, day: data[d], corrMap, excuses, leave: inp.leave, shiftRequests: srq, today })[0]
  for (const d of dates) {
    const r = rowsOf(d)
    if (!r) {
      base.days.push(hoursOnly(d))
      continue
    }
    const isToday = d === today
    const label = r.status === 'holiday' ? (r.holiday ? 'Holiday' : 'Day off') : r.status === 'leave' ? 'On leave' : ''
    if (label) {
      base.days.push({ date: d, kind: r.status === 'leave' ? 'leave' : 'off', bar: '', line: label, hours: '', tags: [], cost: '', problem: false })
      continue
    }
    const hasPunch = r.punches.length > 0
    if (!hasPunch) {
      if (r.status === 'present') base.days.push({ date: d, kind: 'normal', bar: '', line: 'Marked present by HR', hours: '', tags: [], cost: '', problem: false })
      else if (r.status === 'unpaid') base.days.push({ date: d, kind: 'normal', bar: '', line: 'Marked unpaid by HR', hours: '', tags: [{ text: CORRECTED_NOTE, tone: 'muted' }], cost: '', problem: false })
      else if (r.status === 'untracked') base.days.push({ date: d, kind: 'normal', bar: '', line: 'Not counted', hours: '', tags: [], cost: '', problem: false })
      else if (isToday) base.days.push({ date: d, kind: 'pending', bar: '', line: 'Not punched in yet', hours: 'Today', tags: [], cost: '', problem: false })
      else base.days.push({ date: d, kind: 'nopunch', bar: 'red', line: 'In --, Out --', hours: 'No hours', tags: [{ text: 'No punch', tone: 'red' }], cost: 'Nothing was punched this day.', problem: true })
      continue
    }
    const shape = S.punchShape(r.punches)
    const judged = !!r.facts?.judged
    const exit = judged ? (r.facts!.hasOut ? r.facts!.last : '') : shape.hasOut ? shape.last : ''
    const f = r.first
    const note: DayTag[] = []
    if (r.facts?.missingOutExcused || r.facts?.earlyExcused) note.push({ text: EXCUSED_NOTE, tone: 'muted' })
    if (r.corrected) note.push({ text: CORRECTED_NOTE, tone: 'muted' })
    if (!exit) {
      if (r.facts?.missingOutExcused) {
        // HR excused the missing punch-out: it is not counted, so no red bar and no banner
        const tags: DayTag[] = r.status === 'late' ? [{ text: `Late by ${r.lateMinutes} min`, tone: 'amber' }] : []
        base.days.push({ date: d, kind: 'excused', bar: tags.length ? 'amber' : '', line: `In ${fmtTime12(f)}, Out --`, hours: '', tags: [...tags, ...note], cost: tags.length ? cost('late', d) : '', problem: tags.length > 0 })
        continue
      }
      if (isToday) {
        base.days.push({ date: d, kind: r.status === 'late' ? 'late' : 'pending', bar: '', line: `In ${fmtTime12(f)}, still at work`, hours: 'Today', tags: [...(r.status === 'late' ? [{ text: `Late by ${r.lateMinutes} min`, tone: 'amber' as const }] : []), ...note], cost: '', problem: false })
        continue
      }
      const tags: DayTag[] = [{ text: 'No punch-out', tone: 'red' }]
      if (r.status === 'late') tags.push({ text: `Late by ${r.lateMinutes} min`, tone: 'amber' })
      tags.push(...note)
      base.days.push({ date: d, kind: 'noout', bar: 'red', line: `In ${fmtTime12(f)}, Out --`, hours: 'No hours', tags, cost: cost('noout', d), problem: true })
      continue
    }
    const tags: DayTag[] = []
    const costs: string[] = []
    if (r.status === 'late') {
      tags.push({ text: `Late by ${r.lateMinutes} min`, tone: 'amber' })
      costs.push(cost('late', d))
    }
    if (r.early) {
      tags.push({ text: `Left ${r.facts?.earlyMinutes ?? 0} min early`, tone: 'amber' })
      costs.push(cost('early', d))
    }
    const counts = tags.length > 0
    base.days.push({ date: d, kind: r.status === 'late' ? 'late' : r.early ? 'early' : r.facts?.earlyExcused ? 'excused' : 'normal', bar: counts ? 'amber' : '', line: `${fmtTime12(f)} to ${fmtTime12(exit)}`, hours: S.otHM(S.minutesBetween(f, exit)), tags: [...tags, ...note], cost: costs.join(' '), problem: counts })
  }
  base.missingOutDays = base.days.filter((x) => x.kind === 'noout' && x.date < today).map((x) => x.date)
  const monthRows = base.days.filter((x) => x.date >= monthStart)
  base.clean = monthRows.some((x) => !['off', 'leave'].includes(x.kind) && x.line !== 'Not counted') && !monthRows.some((x) => x.problem)
  base.banner = ''
  if (base.missingOutDays.length) {
    const n = base.missingOutDays.length
    base.banner = `You didn't punch out on ${dayShort(base.missingOutDays[0])}${n > 1 ? ` and ${n - 1} other day${n > 2 ? 's' : ''}` : ''}.`
  }
  return base
}
