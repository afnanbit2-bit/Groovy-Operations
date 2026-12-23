// Reports (owner / manager): the report catalogue, the date ranges, the filters and the aggregation. PURE: the numbers are computed from data the
// portal may read (the employee list, the attendance feed through computeRange, approved leave, overtime approvals); nothing here reads or writes
// anything. The attendance maths is the tested port in logic/attendance.ts and logic/shifts.ts (parity with the main app), this file only
// AGGREGATES its per-person tallies. Report ids, titles, columns and stats follow the approved mock (portal-mock/screens-c.js REPORTS); where the
// real data cannot give a mock figure the report says so (see DECISIONS.md "Phase 3: Reports").
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as S from './shifts'
import * as A from './attendance'
import { gradeNumber } from './grade'
import { fmtDate } from './format'
import type { FmtKey } from './charts'
import { isActiveEmployee } from './active'
import { addDays } from './holidays'
import { annualStart, balance, leavePolicy, leaveYearOf, type Absence, type AdjustmentLike, type LeaveRow } from './leave'
type Rec = Record<string, any>

export const r1 = (v: number) => Math.round(v * 10) / 10
export const RP_CATS: Array<[string, string]> = [['att', 'Attendance'], ['time', 'Time and overtime'], ['leave', 'Leave'], ['money', 'Payroll and money'], ['people', 'People']]
export type RangeKey = 'today' | 'yesterday' | 'days7' | 'days15' | 'this' | 'last' | 'last3' | 'custom'
export const RANGE_LABEL: Record<RangeKey, string> = { today: 'Today', yesterday: 'Yesterday', days7: 'Last 7 days', days15: 'Last 15 days', this: 'This month', last: 'Last month', last3: 'Last 3 months', custom: 'Custom' }
/** The longest Custom range (days). The feed is read a month at a time, so an open-ended range would be an open-ended read. */
export const CUSTOM_MAX_DAYS = 100

/** `from` and `to` are the Custom range's days (YYYY-MM-DD); they are read only when range is 'custom'. */
export interface Filters { range: RangeKey; dept: string; grade: string; q: string; /** the employee id picked from the person type-ahead ('' = none): filters rows by id, exactly */ pid: string; group: 'none' | 'dept' | 'grade'; chart: 'bar' | 'line'; sort: { k: string; dir: 1 | -1 } | null; data?: boolean; from: string; to: string }
export const RANGE_KEYS = Object.keys(RANGE_LABEL) as RangeKey[]
/** The `range` query value of a report link (/reports?r=att&range=today) as a range key; anything else is ignored. */
export function rangeFromQuery(v: unknown): RangeKey | null {
  return typeof v === 'string' && (RANGE_KEYS as string[]).includes(v) ? (v as RangeKey) : null
}
/** The `q` query value of a report link (/reports?r=att&q=Name) as the Search person text; anything but a string is ignored. */
export function searchFromQuery(v: unknown): string {
  return typeof v === 'string' ? v.trim().slice(0, 80) : ''
}
/** The `pid` query value of a report link (/reports?r=att&pid=<employee id>) as an employee id; anything but a string is ignored. */
export function pidFromQuery(v: unknown): string {
  return typeof v === 'string' ? v.trim().slice(0, 80) : ''
}
/** A report period a link can open: a named range, or Custom with its first and last day (YYYY-MM-DD). */
export interface RangeLink { range: RangeKey; from?: string; to?: string }
/** The Reports range of a whole calendar month (YYYY-MM), by the Karachi `today`: this month = This month, the month before = Last month, ANY other month = Custom from its 1st to its last day. A bad month falls back to This month. */
export function monthRangeLink(ym: string, today: string): RangeLink {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) return { range: 'this' }
  const mk = today.slice(0, 7)
  if (ym === mk) return { range: 'this' }
  if (ym === shiftMonth(mk, -1)) return { range: 'last' }
  return { range: 'custom', from: ym + '-01', to: lastDayOf(ym) }
}
/** Where a person's name in Attendance goes: the attendance report for a period, filtered to that employee id (never to a name, so two people called Ali stay apart). `from` and `to` are in the link only for Custom. */
export function personReportLocation(id: string, r: RangeKey | RangeLink = 'this'): { path: string; query: { r: string; range: RangeKey; pid: string; from?: string; to?: string } } {
  const l: RangeLink = typeof r === 'string' ? { range: r } : r
  const query: { r: string; range: RangeKey; pid: string; from?: string; to?: string } = { r: 'att', range: l.range, pid: id }
  if (l.range === 'custom' && l.from && l.to) { query.from = l.from; query.to = l.to }
  return { path: '/reports', query }
}
/** The period a report link asks for (`range`, and `from` + `to` for Custom). Custom needs two real days, the first not after the last, within CUSTOM_MAX_DAYS; otherwise the whole period is ignored and the default (This month) is used. Dates are plain YYYY-MM-DD strings, no time zones involved. */
export function rangeLinkFromQuery(q: { range?: unknown; from?: unknown; to?: unknown }): RangeLink {
  const range = rangeFromQuery(q.range) ?? DEFAULT_FILTERS.range
  if (range !== 'custom') return { range }
  const f = typeof q.from === 'string' ? q.from.trim() : ''
  const t = typeof q.to === 'string' ? q.to.trim() : ''
  if (!isDayStr(f) || !isDayStr(t) || t < f || A.rangeDays(f, t).length > CUSTOM_MAX_DAYS) return { range: DEFAULT_FILTERS.range }
  return { range, from: f, to: t }
}
export const DEFAULT_FILTERS: Filters = { range: 'this', dept: '', grade: '', q: '', pid: '', group: 'none', chart: 'bar', sort: null, from: '', to: '' }

export interface Person { id: string; name: string; dept: string; grade: number | null; basic: number; joined: string; tracked: boolean; emp: Rec }
export function peopleOf(emps: Rec[]): Person[] {
  const seed = A.provisionalJoinDate(emps)
  return emps
    .filter(isActiveEmployee)
    .map((e) => ({
      id: String(e._id),
      name: String(e.name || e._id),
      dept: String(e.department || '') || 'No department',
      grade: gradeNumber(e.paygrade),
      basic: Number(e.basicSalary) || 0,
      joined: typeof e.joinDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.joinDate) && !A.isProvisionalJoinDate(e, seed) ? e.joinDate : '',
      tracked: !!String(e.k40UserId == null ? '' : e.k40UserId).trim(),
      emp: e,
    }))
}
/** What the row filters read. `pid` is optional so older callers (and tests) that only know the text search keep working. */
export type PersonFilter = Pick<Filters, 'dept' | 'grade' | 'q'> & Partial<Pick<Filters, 'pid'>>
/** rpPred: department, grade ('1-2', '3-5' or one number) and either one picked employee id (exact) or a name / id text search. */
export function pass(p: Person, f: PersonFilter): boolean {
  if (f.dept && p.dept !== f.dept) return false
  if (f.grade) {
    const g = p.grade || 0
    if (f.grade === '1-2') { if (g > 2 || g < 1) return false } else if (f.grade === '3-5') { if (g < 3) return false } else if (g !== +f.grade) return false
  }
  if (f.pid) {
    if (p.id !== f.pid) return false
  } else if (f.q) {
    const q = f.q.toLowerCase()
    if (p.name.toLowerCase().indexOf(q) < 0 && p.id.toLowerCase().indexOf(q) < 0) return false
  }
  return true
}

/** One line of the person type-ahead: the person and the matched letters of the name (start, len; len 0 = matched by employee id, nothing to bold). */
export interface Suggestion { person: Person; start: number; len: number; rank: 0 | 1 | 2 }
/** Names starting with the text first, then names with a WORD starting with it, then employee ids starting with it; each group A to Z. At most `limit`. */
export function suggestPeople(people: Person[], text: string, limit = 40): Suggestion[] {
  const q = text.trim().toLowerCase()
  if (!q) return []
  const out: Suggestion[] = []
  for (const person of people) {
    const n = person.name.toLowerCase()
    if (n.startsWith(q)) { out.push({ person, start: 0, len: q.length, rank: 0 }); continue }
    let at = -1
    for (let i = n.indexOf(q); i >= 0; i = n.indexOf(q, i + 1)) if (/\s/.test(n[i - 1] || '')) { at = i; break }
    if (at >= 0) out.push({ person, start: at, len: q.length, rank: 1 })
    else if (person.id.toLowerCase().startsWith(q)) out.push({ person, start: 0, len: 0, rank: 2 })
  }
  return out.sort((a, b) => a.rank - b.rank || a.person.name.localeCompare(b.person.name)).slice(0, limit)
}

// ---------------- ranges ----------------
const pad = (n: number) => String(n).padStart(2, '0')
const monthKeyOf = (y: number, m: number) => `${y}-${pad(m)}`
function shiftMonth(key: string, d: number): string {
  const t = +key.slice(0, 4) * 12 + (+key.slice(5, 7) - 1) + d
  return monthKeyOf(Math.floor(t / 12), (t % 12) + 1)
}
const lastDayOf = (key: string) => A.monthEndDay(key)
export interface Span { start: string; end: string }
export interface RangeSpec { cur: Span; prev: Span | null; text: string; vs: string; sub: string; /** a Custom range that cannot be run: say why instead of showing numbers */ error?: string }
const short = (iso: string) => fmtDate(iso).replace(/ \d{4}$/, '')
const isDayStr = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s
export function rangeFor(key: RangeKey, today: string, custom?: { from?: string; to?: string }): RangeSpec {
  const mk = today.slice(0, 7)
  let cur: Span, prev: Span | null
  if (key === 'custom') {
    const f = custom?.from
    const t = custom?.to
    const empty = { cur: { start: today, end: today }, prev: null, text: '', vs: '', sub: 'Pick a first and a last day' }
    if (!isDayStr(f) || !isDayStr(t)) return { ...empty, error: 'Pick a first and a last day for the custom range.' }
    if (t < f) return { ...empty, error: 'The first day is after the last day.' }
    if (A.rangeDays(f, t).length > CUSTOM_MAX_DAYS) return { ...empty, error: 'A custom range can be at most ' + CUSTOM_MAX_DAYS + ' days. Pick a shorter one.' }
    const rt0 = f === t ? fmtDate(f) : fmtDate(f) + ' to ' + fmtDate(t)
    return { cur: { start: f, end: t }, prev: null, text: rt0, vs: '', sub: rt0 + ', with no earlier period to compare with' }
  }
  if (key === 'today' || key === 'yesterday' || key === 'days7' || key === 'days15') {
    // day windows: `today` is the Karachi day; the comparison is the same-length window immediately before
    const n = key === 'days7' ? 7 : key === 'days15' ? 15 : 1
    const end = key === 'yesterday' ? addDays(today, -1) : today
    cur = { start: addDays(end, 1 - n), end }
    prev = { start: addDays(end, 1 - 2 * n), end: addDays(end, -n) }
  } else if (key === 'this') {
    cur = { start: mk + '-01', end: today }
    const pk = shiftMonth(mk, -1),
      dd = Math.min(+today.slice(8, 10), +lastDayOf(pk).slice(8, 10))
    prev = { start: pk + '-01', end: pk + '-' + pad(dd) }
  } else if (key === 'last') {
    const pk = shiftMonth(mk, -1)
    cur = { start: pk + '-01', end: lastDayOf(pk) }
    const qk = shiftMonth(mk, -2)
    prev = { start: qk + '-01', end: lastDayOf(qk) }
  } else {
    cur = { start: shiftMonth(mk, -3) + '-01', end: lastDayOf(shiftMonth(mk, -1)) }
    prev = null // six months of feed reads for a comparison nobody asked for; the mock also has none for this range
  }
  const rt = (s: Span) => (s.start === s.end ? fmtDate(s.start) : fmtDate(s.start) + ' to ' + fmtDate(s.end))
  return { cur, prev, text: rt(cur), vs: prev ? 'vs ' + (prev.start === prev.end ? fmtDate(prev.end) : short(prev.start) + ' to ' + fmtDate(prev.end)) : '', sub: rt(cur) + (prev ? ', compared with ' + rt(prev) : ', with no earlier period to compare with') }
}
/** The calendar months a span touches (what the feed loader needs). */
export function monthsOf(s: Span): string[] {
  const o: string[] = []
  for (let k = s.start.slice(0, 7); k <= s.end.slice(0, 7); k = shiftMonth(k, 1)) o.push(k)
  return o
}

// ---------------- the data a report works on ----------------
/** Everything computeRange needs EXCEPT the days, so any sub-range (a day, a week) can be re-tallied from the same loaded feed. */
export type SpanInput = Omit<A.RangeInput, 'startDay' | 'endDay'>
export interface Env {
  /** every leave request (the Leave report's balances), when leave is on and it could be read */
  leave?: { rows: LeaveRow[]; unread: boolean; auto?: { absences: Record<string, Absence[]>; adjustments: AdjustmentLike[] }; autoUnread?: boolean }
  people: Person[]
  policies: unknown
  input: SpanInput
  approvals: Record<string, Rec>
  approvalsUnread: boolean
  today: string
}
/**
 * The cleaned shift and leave policy of an env, built once per raw policy object (a new policy object, like a reloaded one, is cleaned again). A report row asked for it per PERSON (lateCount, otSummary, leavePolicy each rebuild the whole table from the raw
 * policy), which at 2000 people cost seconds. The env's policy is a loaded snapshot, never edited in place.
 */
const polMemo = new WeakMap<object, { shift: S.NormPolicy; leave: ReturnType<typeof leavePolicy> }>()
function polsOf(env: Env) {
  const raw = env.policies
  if (!raw || typeof raw !== 'object') return { shift: S.shiftPolicy(raw), leave: leavePolicy(raw) }
  let m = polMemo.get(raw)
  if (!m) polMemo.set(raw, (m = { shift: S.shiftPolicy(raw), leave: leavePolicy(raw) }))
  return m
}
export interface Pill { t: string; th: 'green' | 'amber' | 'red' | 'blue' | 'gray' | 'violet' }
export type Row = { id: string; name: string; dept: string; grade: number | null; basic: number } & Record<string, any>
const base = (p: Person): Row => ({ id: p.id, name: p.name, dept: p.dept, grade: p.grade, basic: p.basic })
const sumOf = (rows: Row[], k: string) => rows.reduce((a, r) => a + (+r[k] || 0), 0)
const ratio = (a: string, b: string) => (rs: Row[]) => { const d = sumOf(rs, b); return d ? r1((sumOf(rs, a) / d) * 100) : 0 }
const sumF = (k: string) => (rs: Row[]) => sumOf(rs, k)
const count = (rs: Row[]) => rs.length

export type ColType = 'person' | 'text' | 'grade' | 'pill' | FmtKey
export interface Col { k: string; label: string; t: ColType; align?: 'right' | 'center'; sum?: 'sum' | ((rs: Row[]) => number) }
export interface Stat { l: string; f: (rs: Row[]) => number; fmt: FmtKey; good: 'up' | 'down' | 'none'; pts?: boolean }
export interface View { label: string; f: Partial<Filters> }
export interface ReportDef {
  id: string; cat: string; title: string; desc: string; icon: string
  kind: 'period' | 'snap' | 'link'
  owner?: boolean
  /** kind 'link': the report is a screen of its own (Payroll register is the Payroll screen's Period sheet); opening the tile goes there. */
  link?: string
  /** kind 'link': the two lines the tile shows (where it opens, and what is there). */
  linkNote?: [string, string]
  nogroup?: boolean
  cols: Col[]
  rcols?: Col[]
  roll?: (rows: Row[]) => Row[]
  stats: Stat[]
  cm: { name: string; f: (rs: Row[]) => number; fmt: FmtKey }
  cs?: Array<{ name: string; f: (rs: Row[]) => number }>
  sort: { k: string; dir: 1 | -1 }
  views: View[]
  /** the row of one person for a tallied span, or null to leave them out */
  row?: (p: Person, t: A.Tallied | undefined, env: Env, span: Span) => Row | null
  /** a note shown above the numbers when what the mock shows is not available from the real data */
  note?: (env: Env) => string
}
const P = (t: string, th: Pill['th']): Pill => ({ t, th })
const C_PERSON: Col = { k: 'name', label: 'Person', t: 'person' }
const C_DEPT: Col = { k: 'dept', label: 'Department', t: 'text' }
const C_GRADE: Col = { k: 'grade', label: 'Grade', t: 'grade', align: 'center' }

function leaveBits(t: A.Tallied | undefined) {
  let cas = 0, sick = 0, ann = 0, au = 0, paidHalfAbs = 0, lv = 0, halfPaid = 0
  const todayHit: string[] = []
  for (const d of t?.leaveDays || []) {
    if (d.worked) continue
    const n = d.half ? 0.5 : 1
    lv += n
    if (d.t === 'casual') cas += n
    else if (d.t === 'sick') sick += n
    else if (d.t === 'annual') ann += n
    if (d.auto) au += n
    else if (d.half) { halfPaid += 1; paidHalfAbs += 0.5 }
    todayHit.push(d.d)
  }
  return { cas, sick, ann, au, lv, paidHalfAbs, halfPaid, days: todayHit }
}

export const REPORTS: ReportDef[] = [
  {
    id: 'att', cat: 'att', title: 'Attendance summary', desc: 'Present, absent, leave and late days for each person and department.', icon: 'uchk', kind: 'period',
    row: (p, t) => {
      if (!p.tracked || !t) return null
      const l = leaveBits(t)
      const o = base(p)
      // the other half of an approved half-day is counted in the tally's `absent` as well as in leave: show it once, as leave (days taken automatically are already out of `absent`)
      o.ab = Math.max(0, (t.absent || 0) - l.paidHalfAbs)
      o.lv = l.lv
      o.lt = t.late || 0
      o.pr = t.present || 0
      o.den = o.pr + o.ab
      o.days = o.den + o.lv
      if (!o.days) return null
      o.pct = o.den ? r1((o.pr / o.den) * 100) : 0
      o.st = o.pct >= 95 ? P('Good', 'green') : o.pct >= 88 ? P('Watch', 'amber') : P('Low', 'red')
      return o
    },
    cols: [C_PERSON, C_DEPT, C_GRADE, { k: 'days', label: 'Working days', t: 'int', sum: 'sum' }, { k: 'pr', label: 'Present', t: 'int', sum: 'sum' }, { k: 'ab', label: 'Absent', t: 'int', sum: 'sum' }, { k: 'lv', label: 'Leave', t: 'int', sum: 'sum' }, { k: 'lt', label: 'Late marks', t: 'int', sum: 'sum' }, { k: 'pct', label: 'Attendance', t: 'pct', sum: ratio('pr', 'den') }, { k: 'st', label: 'Status', t: 'pill' }],
    stats: [{ l: 'Attendance rate', f: ratio('pr', 'den'), fmt: 'pct', good: 'up', pts: true }, { l: 'Absent days', f: sumF('ab'), fmt: 'int', good: 'down' }, { l: 'Late marks', f: sumF('lt'), fmt: 'int', good: 'down' }, { l: 'Leave days taken', f: sumF('lv'), fmt: 'int', good: 'none' }],
    cm: { name: 'Attendance rate', f: ratio('pr', 'den'), fmt: 'pct' }, sort: { k: 'pct', dir: 1 },
    views: [{ label: 'Low attendance this month', f: { range: 'this', sort: { k: 'pct', dir: 1 } } }, { label: 'Last 3 months', f: { range: 'last3' } }, { label: 'P1 and P2 by department', f: { grade: '1-2', group: 'dept' } }],
  },
  {
    id: 'late', cat: 'time', title: 'Late and early leave', desc: 'Who arrives late or leaves early, and the time it adds up to.', icon: 'clock', kind: 'period',
    note: (env) => (S.activeOn(S.shiftPolicy(env.policies), env.today) ? '' : 'Department shift templates are off in the policy, so early leaves are not judged and only late marks show. The time column counts early-leave minutes: late minutes are not kept by the attendance count.'),
    row: (p, t, env, span) => {
      if (!p.tracked || !t) return null
      const early = t.early || 0,
        late = t.late || 0,
        mo = t.missingOut || 0 // non-excused days with a punch in and no exit
      if (!(late + early + mo)) return null
      const o = base(p)
      o.lt = late
      o.el = early
      o.mo = mo
      o.mi = (t.earlyDays || []).filter((x) => !x.ex).reduce((a, x) => a + (x.m || 0), 0)
      o.n = late + early
      const lpd = S.lateCount(polsOf(env).shift, span.end)
      o.st = late >= lpd ? P('High', 'red') : late >= Math.max(1, lpd - 1) ? P('Watch', 'amber') : P('Low', 'green')
      return o
    },
    cols: [C_PERSON, C_DEPT, C_GRADE, { k: 'lt', label: 'Late marks', t: 'int', sum: 'sum' }, { k: 'el', label: 'Early leaves', t: 'int', sum: 'sum' }, { k: 'mi', label: 'Early-leave time', t: 'min', sum: 'sum' }, { k: 'mo', label: 'Missing punch-outs', t: 'int', sum: 'sum' }, { k: 'st', label: 'Level', t: 'pill' }],
    stats: [{ l: 'Late marks', f: sumF('lt'), fmt: 'int', good: 'down' }, { l: 'Early leaves', f: sumF('el'), fmt: 'int', good: 'down' }, { l: 'Early-leave time', f: sumF('mi'), fmt: 'min', good: 'down' }, { l: 'Missing punch-outs', f: sumF('mo'), fmt: 'int', good: 'down' }, { l: 'People affected', f: count, fmt: 'int', good: 'down' }],
    cm: { name: 'Late marks and early leaves', f: sumF('n'), fmt: 'int' }, sort: { k: 'lt', dir: -1 },
    views: [{ label: 'Worst this month', f: { range: 'this', sort: { k: 'lt', dir: -1 } } }, { label: 'Worst last month', f: { range: 'last', sort: { k: 'lt', dir: -1 } } }, { label: 'P1 and P2, last 3 months', f: { range: 'last3', grade: '1-2' } }],
  },
  {
    id: 'ot', cat: 'time', title: 'Overtime', desc: 'Overtime hours and the pay for them, by person and department.', icon: 'timer', kind: 'period',
    note: (env) => {
      const pol = S.shiftPolicy(env.policies)
      const msg = !pol.ot.active || !pol.active || !pol.ot.from ? 'Overtime is off in the policy, so no overtime is counted. ' : ''
      return msg + (env.approvalsUnread ? 'Overtime approvals could not be read, so every day shows as waiting and nothing is counted as paid.' : '')
    },
    row: (p, t, env) => {
      if (!p.tracked || !t || !t.otDays || !t.otDays.length) return null
      const sm = S.otSummary(p.emp, t.otDays, env.approvals as any, polsOf(env).shift, { unread: env.approvalsUnread })
      if (!sm.eligible) return null
      const o = base(p)
      o.od = t.otDays.length
      o.counted = Math.round((t.otDays.reduce((a, x) => a + x.m, 0) / 60) * 10) / 10
      o.h = r1(sm.minutes / 60)
      o.pay = sm.pay
      o.st = sm.pendingDays ? P('Waiting', 'amber') : sm.minutes > 0 ? P('Approved', 'green') : P('Rejected', 'gray')
      return o
    },
    cols: [C_PERSON, C_DEPT, C_GRADE, { k: 'od', label: 'Days with overtime', t: 'int', sum: 'sum' }, { k: 'counted', label: 'Hours counted', t: 'h', sum: 'sum' }, { k: 'h', label: 'Hours approved', t: 'h', sum: 'sum' }, { k: 'pay', label: 'Pay', t: 'pkr', sum: 'sum' }, { k: 'st', label: 'Status', t: 'pill' }],
    stats: [{ l: 'Hours approved', f: sumF('h'), fmt: 'h', good: 'none' }, { l: 'Overtime pay', f: sumF('pay'), fmt: 'pkr', good: 'down' }, { l: 'People with overtime', f: count, fmt: 'int', good: 'none' }, { l: 'Hours waiting', f: (rs) => r1(sumOf(rs, 'counted') - sumOf(rs, 'h')), fmt: 'h', good: 'none' }],
    cm: { name: 'Overtime hours counted', f: sumF('counted'), fmt: 'h' }, sort: { k: 'counted', dir: -1 },
    views: [{ label: 'This month', f: { range: 'this' } }, { label: 'By department, last month', f: { range: 'last', group: 'dept' } }, { label: 'Waiting for approval first', f: { range: 'this', sort: { k: 'st', dir: -1 } } }],
  },
  {
    id: 'leave', cat: 'leave', title: 'Leave balance', desc: 'Leave days taken in the range, half-days, and what each person has left this leave year.', icon: 'calx', kind: 'period',
    note: (env) => {
      const lp = leavePolicy(env.policies)
      if (!lp.active) return 'Leave is not switched on in the policy, so only the days taken are shown.'
      if (!env.leave || env.leave.unread) return 'The leave requests could not be read, so what is left is not shown. The days taken are still right.'
      if (env.leave.autoUnread) return 'The attendance days could not be read, so the days taken automatically are not taken off what is left. Treat Left as too high.'
      const unset = (['annual', 'casual', 'sick'] as const).filter((t) => lp.allowance[t] == null)
      return unset.length ? 'Left shows 0 for ' + unset.join(', ') + ' leave: no yearly allowance is set for it in the policy.' : ''
    },
    row: (p, t, env) => {
      const lp = polsOf(env).leave
      const rowsOk = lp.active && !!env.leave && !env.leave.unread
      if (!rowsOk && (!p.tracked || !t)) return null
      const l = leaveBits(t)
      if (!rowsOk && !l.lv) return null
      const o = base(p)
      o.cas = l.cas; o.sick = l.sick; o.ann = l.ann; o.au = l.au; o.t = l.lv; o.hd = l.halfPaid
      o.st = l.days.indexOf(env.today) >= 0 ? P('On leave today', 'gray') : P('At work', 'gray')
      if (rowsOk) {
        const b = balance(lp, env.leave!.rows, p.id, leaveYearOf(env.today, lp.yearStart), env.leave!.auto && !env.leave!.autoUnread ? { absences: env.leave!.auto.absences[p.id] || [], adjustments: env.leave!.auto.adjustments } : undefined, p.joined)
        const left = (x: { allowance: number | null; remaining: number | null }) => (x.allowance == null || x.remaining == null ? 0 : Math.max(0, x.remaining))
        o.la = left(b.annual); o.lc = left(b.casual); o.ls = left(b.sick)
        o.none = (['annual', 'casual', 'sick'] as const).filter((k) => b[k].allowance != null && (b[k].remaining ?? 1) <= 0).length ? 1 : 0
        o.pend = env.leave!.rows.filter((r) => r.employeeId === p.id && r.status === 'pending').length
        // Annual has not started for this person: no Annual figure at all (null shows as a dash), and it is not counted as "none left"
        const aFrom = annualStart(lp, p.joined)
        if (aFrom && env.today < aFrom) {
          o.ann = null; o.la = null
          o.none = (['casual', 'sick'] as const).filter((k) => b[k].allowance != null && (b[k].remaining ?? 1) <= 0).length ? 1 : 0
        }
      } else {
        o.la = 0; o.lc = 0; o.ls = 0; o.none = 0; o.pend = 0
      }
      return o
    },
    cols: [C_PERSON, C_DEPT, C_GRADE, { k: 'ann', label: 'Annual', t: 'dec', sum: 'sum' }, { k: 'cas', label: 'Casual', t: 'dec', sum: 'sum' }, { k: 'sick', label: 'Sick', t: 'dec', sum: 'sum' }, { k: 'hd', label: 'Half-days', t: 'cnt', sum: 'sum' }, { k: 'au', label: 'Taken automatically', t: 'dec', sum: 'sum' }, { k: 't', label: 'Days taken', t: 'dec', sum: 'sum' }, { k: 'la', label: 'Annual left', t: 'dec', sum: 'sum' }, { k: 'lc', label: 'Casual left', t: 'dec', sum: 'sum' }, { k: 'ls', label: 'Sick left', t: 'dec', sum: 'sum' }, { k: 'st', label: 'Today', t: 'pill' }],
    stats: [{ l: 'Days taken', f: sumF('t'), fmt: 'dec', good: 'none' }, { l: 'Half-days', f: sumF('hd'), fmt: 'int', good: 'none' }, { l: 'None left now', f: sumF('none'), fmt: 'int', good: 'down' }, { l: 'Pending', f: sumF('pend'), fmt: 'int', good: 'none' }],
    cm: { name: 'Leave days taken', f: sumF('t'), fmt: 'dec' },
    cs: [{ name: 'Annual', f: sumF('ann') }, { name: 'Casual', f: sumF('cas') }, { name: 'Sick', f: sumF('sick') }, { name: 'Taken automatically', f: sumF('au') }],
    sort: { k: 't', dir: -1 },
    views: [{ label: 'Sick leave, last 3 months', f: { range: 'last3', sort: { k: 'sick', dir: -1 } } }, { label: 'Last 15 days', f: { range: 'days15' } }, { label: 'By department, last month', f: { range: 'last', group: 'dept' } }],
  },
  {
    id: 'reg', cat: 'money', title: 'Payroll register', desc: 'Gross, deductions and net pay for every person in a pay period.', icon: 'wallet', kind: 'link', owner: true, link: '/payroll?tab=sheet',
    cols: [C_PERSON, C_DEPT, C_GRADE, { k: 'per', label: 'Period', t: 'text' }, { k: 'g', label: 'Gross', t: 'pkr', sum: 'sum' }, { k: 'x', label: 'Deductions', t: 'pkr', sum: 'sum' }, { k: 't', label: 'Net pay', t: 'pkr', sum: 'sum' }, { k: 'st', label: 'Status', t: 'pill' }],
    stats: [], cm: { name: 'Net pay', f: sumF('t'), fmt: 'pkr' }, sort: { k: 't', dir: -1 }, views: [],
  },
  {
    id: 'out', cat: 'money', title: 'Advances and loans outstanding', desc: 'What each person still owes on a loan and what is taken each month. Advances are on the Advances screen.', icon: 'coins', kind: 'link', owner: true, link: '/loans', linkNote: ['Opens in Loans', 'Outstanding by person'],
    cols: [C_PERSON, C_DEPT, C_GRADE, { k: 'a', label: 'Advance', t: 'pkr', sum: 'sum' }, { k: 'l', label: 'Loan', t: 'pkr', sum: 'sum' }, { k: 't', label: 'Total owed', t: 'pkr', sum: 'sum' }, { k: 'm', label: 'Taken each month', t: 'pkr', sum: 'sum' }, { k: 'st', label: 'Status', t: 'pill' }],
    stats: [], cm: { name: 'Total outstanding', f: sumF('t'), fmt: 'pkr' }, sort: { k: 't', dir: -1 }, views: [],
  },
  {
    id: 'head', cat: 'people', title: 'Headcount by department and grade', desc: 'How many people sit in each department and grade, and their average basic pay.', icon: 'users', kind: 'snap', nogroup: true,
    row: (p, _t, _env, span) => (p.joined && p.joined > span.end ? null : base(p)),
    cols: [C_PERSON, C_DEPT, C_GRADE, { k: 'basic', label: 'Basic', t: 'pkr', sum: 'sum' }],
    rcols: [{ k: 'name', label: 'Department', t: 'text' }, { k: 'p1', label: 'P1', t: 'cnt', sum: 'sum', align: 'right' }, { k: 'p2', label: 'P2', t: 'cnt', sum: 'sum' }, { k: 'p3', label: 'P3', t: 'cnt', sum: 'sum' }, { k: 'p4', label: 'P4', t: 'cnt', sum: 'sum' }, { k: 'p5', label: 'P5', t: 'cnt', sum: 'sum' }, { k: 't', label: 'Headcount', t: 'int', sum: 'sum' }, { k: 'avg', label: 'Average basic', t: 'pkr', sum: (rs) => { const n = sumOf(rs, 't'); return n ? Math.round(sumOf(rs, 'bs') / n) : 0 } }],
    roll: (rows) => {
      const o: Row[] = []
      for (const d of deptList(rows)) {
        const L = rows.filter((r) => r.dept === d)
        const x: Row = { id: d, name: d, dept: d, grade: null, basic: 0, t: L.length, bs: sumOf(L, 'basic'), avg: Math.round(sumOf(L, 'basic') / L.length) }
        for (let g = 1; g <= 5; g++) x['p' + g] = L.filter((r) => r.grade === g).length
        o.push(x)
      }
      return o
    },
    stats: [{ l: 'Headcount', f: count, fmt: 'int', good: 'none' }, { l: 'Departments', f: (rs) => deptList(rs).length, fmt: 'int', good: 'none' }, { l: 'Average basic pay', f: (rs) => (rs.length ? Math.round(sumOf(rs, 'basic') / rs.length) : 0), fmt: 'pkr', good: 'none' }, { l: 'People in P4 and P5', f: (rs) => rs.filter((r) => (r.grade || 0) >= 4).length, fmt: 'int', good: 'none' }],
    cm: { name: 'Headcount', f: count, fmt: 'int' },
    cs: [1, 2, 3, 4, 5].map((g) => ({ name: 'P' + g, f: (rs: Row[]) => rs.filter((r) => r.grade === g).length })),
    sort: { k: 't', dir: -1 },
    views: [{ label: 'P3 to P5', f: { grade: '3-5' } }, { label: 'P1 and P2', f: { grade: '1-2' } }],
  },
]
export function deptList(rows: Row[]): string[] {
  return [...new Set(rows.map((r) => r.dept))].sort((a, b) => a.localeCompare(b))
}
export const findReport = (id: string) => REPORTS.find((r) => r.id === id) || null
export const reportsFor = (role: 'owner' | 'manager' | 'worker') => (role === 'worker' ? [] : REPORTS.filter((r) => role === 'owner' || !r.owner))

// ---------------- computing ----------------
/** The rows of one report for one span (a sub-range of the loaded feed is re-tallied by the same maths as the Attendance screen). */
export function tallySpan(env: Env, span: Span): Record<string, A.Tallied> {
  if (span.end < span.start) return {}
  return rangeOf(env, span.start, span.end).byEmp
}
/**
 * computeRange for one span of the loaded feed, remembered per loaded feed. A report asked for its rows, its "nobody punched" days and its warnings,
 * for this period and the one before, and each of those walked every person x every day again for the SAME span. The feed (env.input) is replaced, never
 * edited, when it reloads, so a result stays right for as long as that object lives. Callers only read the result. Few entries, oldest dropped first.
 */
const RANGE_KEEP = 12
const rangeMemo = new WeakMap<object, Map<string, A.RangeResult>>()
function rangeOf(env: Env, start: string, end: string): A.RangeResult {
  let m = rangeMemo.get(env.input)
  if (!m) rangeMemo.set(env.input, (m = new Map()))
  const k = start + '|' + end
  let r = m.get(k)
  if (!r) {
    r = A.computeRange({ ...env.input, startDay: start, endDay: end })
    if (m.size >= RANGE_KEEP) m.delete(m.keys().next().value as string)
    m.set(k, r)
  }
  return r
}
export function rowsFor(def: ReportDef, env: Env, span: Span, f: PersonFilter): Row[] {
  if (def.kind === 'link' || !def.row) return []
  const by = def.kind === 'period' ? tallySpan(env, span) : {}
  const out: Row[] = []
  for (const p of env.people) {
    if (!pass(p, f)) continue
    const r = def.row(p, by[p.id], env, span)
    if (r) out.push(r)
  }
  return out
}
export interface Stat2 { l: string; v: number; pv: number | null; fmt: FmtKey; good: Stat['good']; pts?: boolean }
export const statsOf = (def: ReportDef, cur: Row[], prev: Row[] | null): Stat2[] => def.stats.map((s) => ({ l: s.l, v: s.f(cur), pv: prev ? s.f(prev) : null, fmt: s.fmt, good: s.good, pts: s.pts }))
export interface DeltaOut { kind: 'none' | 'flat' | 'good' | 'bad'; text: string }
/** rpDelta */
export function deltaOf(s: Stat2, fmtFn: (f: FmtKey, v: number) => string): DeltaOut {
  if (s.pv == null) return { kind: 'none', text: '' }
  const d = s.v - s.pv,
    ad = Math.abs(d)
  const txt = s.pts ? r1(ad) + ' pts' : s.pv ? Math.round((ad / Math.abs(s.pv)) * 100) + '%' : fmtFn(s.fmt, ad)
  if (txt === '0%' || txt === '0 pts' || ad < 1e-9) return { kind: 'flat', text: 'No change' }
  const up = d > 0
  return { kind: s.good === 'none' ? 'flat' : up === (s.good === 'up') ? 'good' : 'bad', text: (up ? 'Up ' : 'Down ') + txt }
}
export function sortVal(c: Col, row: Row): string | number {
  const v = row[c.k]
  if (c.t === 'person' || c.t === 'text') return String(v == null ? '' : v).toLowerCase()
  if (c.t === 'pill') return v ? (v as Pill).t : ''
  return v == null ? 0 : v
}
export const cmpFor = (c: Col, dir: number) => (a: Row, b: Row) => { const x = sortVal(c, a), y = sortVal(c, b); return (x < y ? -1 : x > y ? 1 : 0) * dir }
export function totalOf(c: Col, rows: Row[]): number | null {
  if (!c.sum) return null
  return typeof c.sum === 'function' ? c.sum(rows) : sumOf(rows, c.k)
}
export function activeCount(def: ReportDef, f: Filters): number {
  let n = 0
  if (f.dept) n++
  if (f.grade) n++
  if (f.q || f.pid) n++
  if (f.group !== 'none' && !def.nogroup) n++
  if (f.range !== 'this' && def.kind !== 'snap') n++
  return n
}
export function viewOn(f: Filters, v: View): boolean {
  const o: Record<string, unknown> = { range: 'this', dept: '', grade: '', q: '', pid: '', group: 'none', from: '', to: '' }
  for (const k of Object.keys(v.f)) if (k !== 'sort') o[k] = (v.f as any)[k]
  if (v.f.pid) delete o.q // a person view is the id; the name text beside it may differ if the person was renamed
  for (const k of Object.keys(o)) if ((f as any)[k] !== o[k]) return false
  if (v.f.sort && (!f.sort || f.sort.k !== v.f.sort.k || f.sort.dir !== v.f.sort.dir)) return false
  return true
}
export function applyView(f: Filters, v: { f: Partial<Filters> }): void {
  const keep = f.chart
  Object.assign(f, DEFAULT_FILTERS, { chart: keep }, v.f)
  if (typeof f.pid !== 'string') f.pid = '' // a saved view is untrusted text from storage
}

/** Buckets for the over-time chart: a bar per working day up to 31 days, else per week. Sundays and days with no punch at all are left out. */
export function buckets(span: Span, skip: Set<string>): Array<{ d1: string; d2: string; label: string; full: string }> {
  const days = A.rangeDays(span.start, span.end).filter((d) => new Date(d + 'T00:00:00Z').getUTCDay() !== 0 && !skip.has(d))
  if (days.length <= 31) return days.map((d) => ({ d1: d, d2: d, label: short(d), full: fmtDate(d) }))
  const o: Array<{ d1: string; d2: string; label: string; full: string }> = []
  let cur: { d1: string; d2: string; label: string; full: string } | null = null
  for (const d of days) {
    const dow = (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7
    if (!cur || dow === 0) { cur = { d1: d, d2: d, label: '', full: '' }; o.push(cur) }
    cur.d2 = d
  }
  o.forEach((b) => { b.label = short(b.d1); b.full = short(b.d1) + ' to ' + fmtDate(b.d2) })
  return o
}

// ---------------- headcount dashboard ----------------
export interface HeadModel {
  rows: Row[]; depts: string[]; grid: Record<string, number[]>; gtot: number[]; dcount: Record<string, number>; dsum: Record<string, number>; dtot: Record<string, number>
  total: number; avg: number; top: number
  joiners: number[]; monLabels: string[]; joinTotal: number
}
const MONS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function headModel(rows: Row[], people: Person[], today: string, f: PersonFilter): HeadModel {
  const depts = deptList(rows)
  const grid: Record<string, number[]> = {}, dsum: Record<string, number> = {}, dcount: Record<string, number> = {}, dtot: Record<string, number> = {}
  const gtot = [0, 0, 0, 0, 0]
  for (const d of depts) {
    const L = rows.filter((r) => r.dept === d)
    grid[d] = [1, 2, 3, 4, 5].map((g) => L.filter((r) => r.grade === g).length)
    grid[d].forEach((n, i) => (gtot[i] += n))
    dsum[d] = sumOf(L, 'basic'); dcount[d] = L.length; dtot[d] = L.length
  }
  const avg = rows.length ? Math.round(sumOf(rows, 'basic') / rows.length) : 0
  let top = 0
  for (let g = 5; g >= 1; g--) if (gtot[g - 1]) { top = g; break }
  // joiners per month for the last 12 months, from the stored join date (a batch-seed placeholder date is ignored)
  const mk = today.slice(0, 7),
    months: string[] = []
  for (let i = 11; i >= 0; i--) months.push(shiftMonth(mk, -i))
  const joiners = months.map((m) => people.filter((p) => pass(p, f) && p.joined && p.joined.slice(0, 7) === m).length)
  return { rows, depts, grid, gtot, dcount, dsum, dtot, total: rows.length, avg, top, joiners, monLabels: months.map((m) => MONS[+m.slice(5, 7) - 1]), joinTotal: joiners.reduce((a, b) => a + b, 0) }
}
export function snapPrevDay(today: string): string {
  const y = +today.slice(0, 4) - 1
  return `${y}${today.slice(4)}`
}
export const fmtDay = fmtDate

/** Days of the span nobody punched (a holiday, a closure, or a feed gap): left out of the over-time chart, never drawn as a zero. */
export function noPunchDaysOf(env: Env, span: Span): Set<string> {
  if (span.end < span.start) return new Set()
  const r = rangeOf(env, span.start, span.end)
  // days before the policy start are not counted at all (computeRange leaves them out of r.days), so the charts leave them out too, never as a zero
  const counted = new Set(r.days)
  const before = A.rangeDays(span.start, span.end).filter((d) => !counted.has(d))
  return new Set([...r.noPunchDays, ...r.failedDays, ...before])
}

export interface SpanFacts { noPunchDays: string[]; failedDays: string[]; correctionsUnread: boolean; leaveUnread: boolean; excusesUnread: boolean }
/** What could make a period report misleading: days nobody punched (the main app counts them as absent for everyone), unreadable days or lists. */
export function spanFacts(env: Env, span: Span): SpanFacts {
  const r = rangeOf(env, span.start, span.end)
  return { noPunchDays: r.noPunchDays, failedDays: r.failedDays, correctionsUnread: !!r.correctionsUnread, leaveUnread: !!r.leaveUnread, excusesUnread: !!r.excusesUnread }
}
export function factsText(f: SpanFacts): string[] {
  const out: string[] = []
  const list = (d: string[]) => d.slice(0, 4).map((x) => fmtDate(x).replace(/ \d{4}$/, '')).join(', ') + (d.length > 4 ? ' and ' + (d.length - 4) + ' more' : '')
  if (f.failedDays.length) out.push(`${f.failedDays.length} ${f.failedDays.length === 1 ? 'day' : 'days'} could not be read from the K40 feed (${list(f.failedDays)}). They are NOT counted as days nobody punched, but the figures for them may be incomplete.`)
  if (f.noPunchDays.length) out.push(`Nobody punched on ${f.noPunchDays.length} ${f.noPunchDays.length === 1 ? 'day' : 'days'} (${list(f.noPunchDays)}). As in GRVY Ops, those days count as absent for everyone: check them before trusting the absent figures.`)
  if (f.correctionsUnread) out.push('The attendance corrections could not be read, so corrected days may show as the machine recorded them.')
  if (f.leaveUnread) out.push('Approved leave could not be read, so leave days may show as absent.')
  return out
}

/** Settles a picked person against the loaded people: a known `pid` fills `q` with that person's current name; an unknown one (left, archived, or a stale link / saved view) is dropped and `q` is left as it was (text search). Returns true when it changed anything. */
export function resolvePid(f: Pick<Filters, 'q' | 'pid'>, people: Person[]): boolean {
  if (!f.pid) return false
  const p = people.find((x) => x.id === f.pid)
  if (p) { if (f.q === p.name) return false; f.q = p.name; return true }
  f.pid = ''
  return true
}
