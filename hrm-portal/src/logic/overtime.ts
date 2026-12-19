// The overtime approval list: a port of js/hrm-overtime.js (hovtStatusText, hovtRows, hovtRowState) plus the manager-screen maths (day items with PKR, windows, ruler, lock). Parity: tests/overtime.parity.test.ts.
// What counts as overtime (30 min, from the shift end, 15 min rounding, never for piece pay or P4 and above) is logic/shifts.ts computeOt.
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as S from './shifts'
import { _payDocPeriod } from './payPeriods'
type Rec = Record<string, any>

export const KIND_TEXT: Record<string, string> = { weekday: '', sunday: 'Sunday work', holiday: 'Holiday work' }

/** hovtStatusText: what the screen says about overtime being on or off. */
export function statusText(pol: S.NormPolicy): string {
  const o = pol.ot
  if (!o.active) return 'Overtime is OFF. Nobody earns it and payslips are exactly as before.'
  if (!o.from) return 'Overtime is switched on but has no start date, so none is paid. Set "Overtime Starts On".'
  if (!pol.active) return 'Overtime is switched on, but department shift templates are off, so none is paid. Switch "Shift Templates Active" on.'
  return 'Overtime is ON for days from ' + o.from + '. No overtime is paid until it is approved: every day with overtime waits for approval.'
}
/** DECIDED (Ammar, 18 Dec 2026): overtime counts from minute 31 after the shift end; the first 30 minutes are unpaid. In the engine that is otCountFrom = 'afterThreshold'.
 *  The ported engine's own default (no stored value) is 'shiftEnd' and stays so, byte for byte with js/hrm-shifts.js: the decided value is a POLICY value an owner stores
 *  (hrm_policies/main.otCountFrom). Until it is stored this screen says so instead of hiding the difference. Nothing here changes how a minute is counted. */
export const OT_COUNT_FROM_DECIDED = 'afterThreshold' as const
export interface CountFromNote {
  matches: boolean
  /** what the engine uses now */
  effective: string
  /** 'not set' when the policy document has no usable value (the engine default applies) */
  stored: string
  text: string
}
export function countFromNote(pol: S.NormPolicy, raw: Rec | null | undefined): CountFromNote {
  const eff = pol.ot.countFrom
  const rv = raw ? raw.otCountFrom : undefined
  const stored = rv === undefined || rv === null || rv === '' ? 'not set' : String(rv)
  const t = pol.ot.thresholdMinutes
  if (eff === OT_COUNT_FROM_DECIDED)
    return { matches: true, effective: eff, stored, text: `Overtime is counted from minute ${t + 1} after the shift end (the first ${t} minutes are not paid), as Ammar decided on 18 Dec 2026. A 7:45 pm exit on a 7:00 pm shift counts 15 minutes.` }
  const why = stored === 'not set' ? `"Count Overtime From" is not set, so the built-in default "shiftEnd" applies` : `"Count Overtime From" is stored as "${stored}"`
  return {
    matches: false, effective: eff, stored,
    text: `Decided rule (Ammar, 18 Dec 2026): overtime counts from minute ${t + 1} after the shift end, and the first ${t} minutes are not paid. This payroll counts it from the shift end instead: ${why}, so once the threshold is passed the first ${t} minutes are counted too (a 7:45 pm exit on a 7:00 pm shift counts 45 minutes, not 15). An owner switches it in Policy Engine, Overtime, by setting "Count Overtime From" to "Only after the threshold". Until then the approver can lower the approved minutes.`,
  }
}
export interface OtRow {
  e: Rec
  x: S.OtTallyDay
  ap: Rec | null
}
/** hovtRows: one row per overtime day of each person, newest day first. */
export function rows(byEmp: Record<string, { otDays?: S.OtTallyDay[] }>, employees: Rec[], approvals: Record<string, Rec> | null): OtRow[] {
  const out: OtRow[] = []
  ;(employees || []).forEach((e) => {
    const t = byEmp && byEmp[e._id]
    if (!t || !Array.isArray(t.otDays)) return
    t.otDays.forEach((x) => out.push({ e, x, ap: (approvals && approvals[e._id + '|' + x.d]) || null }))
  })
  out.sort((a, b) => b.x.d.localeCompare(a.x.d) || String(a.e.name).localeCompare(String(b.e.name)))
  return out
}
/** hovtRowState */
export function rowState(r: OtRow): { key: 'rejected' | 'approved' | 'pending'; text: string } {
  const x = r.x,
    ap = r.ap
  if (ap && ap.status === 'rejected') return { key: 'rejected', text: 'Rejected by ' + (ap.byName || ap.by || '?') }
  if (ap && ap.status === 'approved') return { key: 'approved', text: 'Approved ' + S.otHM(Math.min(ap.approvedMinutes, x.m)) + ' by ' + (ap.byName || ap.by || '?') }
  return { key: 'pending', text: 'Waits for approval' }
}

// ---------------------------------------------------------------------------------------------------------------------------
// The manager screen (Overtime.vue): everything below is pure, no clock, no I/O. The rupee rate is S.otDayRate, the SAME function payroll's otSummary uses.
// ---------------------------------------------------------------------------------------------------------------------------
export type OtState = 'pending' | 'approved' | 'rejected'
/** One overtime day of one person, with what the screen needs: rupees, the minutes that count, whether a closed pay run has it. */
export interface DayItem {
  key: string
  e: Rec
  x: S.OtTallyDay
  ap: Rec | null
  state: OtState
  /** minutes the day computed, never above the policy's daily cap (what payroll would count) */
  computed: number
  /** minutes decided (approved: the stored ones, never above computed) or, while waiting, the computed minutes (the starting value of the ruler) */
  minutes: number
  /** rupees an hour for that day's shift (S.otDayRate); 0 when the person has no basic salary or the shift has no paid minutes */
  rate: number
  locked: boolean
}
export const dayKey = (empId: string, date: string) => empId + '|' + date

/** Paid periods per person: payslips with status 'paid', period from the payslip itself. A day inside one is LOCKED (its pay run is closed). */
export type PaidSpans = Record<string, Array<{ start: string; end: string }>>
export function paidSpans(slips: Rec[]): PaidSpans {
  const out: PaidSpans = {}
  ;(slips || []).forEach((s) => {
    if (!s || s.status !== 'paid' || !s.employeeId) return
    const per = _payDocPeriod(s)
    if (!per) return
    ;(out[s.employeeId] = out[s.employeeId] || []).push({ start: per.periodStart, end: per.periodEnd })
  })
  return out
}
/** Is this person's day inside the period of a paid payslip? `spans` null = the payslips could not be read: nothing can be proved. */
export function isLockedDay(spans: PaidSpans | null, empId: string, date: string): boolean {
  if (!spans) return false
  return (spans[empId] || []).some((p) => p.start <= date && date <= p.end)
}

export function toItem(r: OtRow, pol: S.NormPolicy, workingDays: number, spans: PaidSpans | null, lockUnknown: boolean): DayItem {
  const st = rowState(r).key
  const computed = Math.max(0, Math.min(r.x.m, pol.ot.dailyCapMinutes))
  const minutes = st === 'approved' ? Math.max(0, Math.min(Math.floor(Number(r.ap!.approvedMinutes) || 0), computed)) : st === 'rejected' ? 0 : computed
  // When the payslips could not be read a decided day cannot be shown to be open, so it is treated as locked (fail closed); a waiting day is not paid by any closed run.
  const locked = isLockedDay(spans, r.e._id, r.x.d) || (lockUnknown && st !== 'pending')
  return { key: dayKey(r.e._id, r.x.d), e: r.e, x: r.x, ap: r.ap, state: st, computed, minutes, rate: S.otDayRate(r.e.basicSalary, r.x.p, workingDays), locked }
}
/** Rupees for `minutes` of this day (the policy multiplier included), unrounded. */
export const dayPkr = (it: DayItem, minutes: number, multiplier: number): number => S.otMinutesPay(minutes, it.rate, multiplier)
export const rs = (n: number): string => 'Rs ' + Math.round(n).toLocaleString('en-US')

// ----- the period toggle: Week, 15 days, Month -----
export type Period = 'week' | 'half' | 'month'
export interface Win { from: string; to: string }
const pad = (n: number) => String(n).padStart(2, '0')
export const monthLast = (key: string) => key + '-' + pad(new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7), 0)).getUTCDate())
const dow = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay()
export function addDay(d: string, n: number): string {
  return new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
}
/** The window of the period that contains `anchor` inside the month `key`. Week = Monday to Sunday, 15 days = 1 to 15 or 16 to the month's end; both are cut to the month. */
export function windowOf(period: Period, key: string, anchor: string): Win {
  const first = key + '-01',
    last = monthLast(key)
  const a = anchor < first ? first : anchor > last ? last : anchor
  if (period === 'month') return { from: first, to: last }
  if (period === 'half') return +a.slice(8) <= 15 ? { from: first, to: key + '-15' } : { from: key + '-16', to: last }
  const mon = addDay(a, -((dow(a) + 6) % 7))
  const sun = addDay(mon, 6)
  return { from: mon < first ? first : mon, to: sun > last ? last : sun }
}
/** The anchor the period steps to: the next / previous window of the same period inside the month, or the same one at the edge. */
export function stepAnchor(period: Period, key: string, anchor: string, dir: 1 | -1): string {
  if (period === 'month') return anchor
  const w = windowOf(period, key, anchor)
  const next = dir === 1 ? addDay(w.to, 1) : addDay(w.from, -1)
  return next < key + '-01' || next > monthLast(key) ? anchor : next
}
export const inWin = (d: string, w: Win) => d >= w.from && d <= w.to

// ----- the time ruler -----
const hm2min = (t: string) => (/^\d{2}:\d{2}$/.test(t || '') ? +t.slice(0, 2) * 60 + +t.slice(3) : NaN)
export interface RulerGeo {
  /** minutes of the bar that are not paid (the first threshold minutes when the policy counts from minute 31) */
  hatch: number
  /** minutes the bar spans: the hatched part plus the daily cap */
  span: number
  /** where the punch-out sits, percent of the bar (clamped) */
  outPct: number
  step: number
}
export function rulerGeo(x: S.OtTallyDay, pol: S.NormPolicy): RulerGeo {
  const o = pol.ot
  const weekday = x.k === 'weekday'
  const hatch = weekday && o.countFrom === 'afterThreshold' ? o.thresholdMinutes : 0
  const span = Math.max(1, hatch + o.dailyCapMinutes)
  const origin = hm2min(weekday ? x.end : x.first)
  const out = hm2min(x.last)
  const outPct = isFinite(origin) && isFinite(out) ? Math.max(0, Math.min(100, ((out - origin) / span) * 100)) : 100
  return { hatch, span, outPct, step: o.roundMinutes > 0 ? o.roundMinutes : 15 }
}
/** A click or drag at `frac` (0..1 along the bar) becomes approved minutes: snapped to the step, never below 0 and never above what the day computed. */
export function snapMinutes(frac: number, geo: RulerGeo, computed: number): number {
  const f = Math.max(0, Math.min(1, Number.isFinite(frac) ? frac : 0))
  const raw = Math.round((f * geo.span - geo.hatch) / geo.step) * geo.step
  return Math.max(0, Math.min(computed, raw))
}
/** + / - and the arrow keys: one step, kept in 0..computed. */
export const nudgeMinutes = (cur: number, dir: 1 | -1, geo: RulerGeo, computed: number): number => Math.max(0, Math.min(computed, cur + dir * geo.step))
export const pct = (min: number, geo: RulerGeo) => Math.max(0, Math.min(100, ((geo.hatch + min) / geo.span) * 100))

// ----- groups, totals, calendar -----
export interface Totals { waitingPkr: number; approvedPkr: number; rejectedPkr: number; waitingDays: number; approvedDays: number; rejectedDays: number; waitingMin: number; approvedMin: number }
export function totals(items: DayItem[], mins: Record<string, number>, mult: number): Totals {
  const t: Totals = { waitingPkr: 0, approvedPkr: 0, rejectedPkr: 0, waitingDays: 0, approvedDays: 0, rejectedDays: 0, waitingMin: 0, approvedMin: 0 }
  items.forEach((it) => {
    if (it.state === 'pending') {
      const m = mins[it.key] ?? it.computed
      t.waitingPkr += dayPkr(it, m, mult)
      t.waitingDays++
      t.waitingMin += m
    } else if (it.state === 'approved') {
      t.approvedPkr += dayPkr(it, it.minutes, mult)
      t.approvedDays++
      t.approvedMin += it.minutes
    } else {
      t.rejectedPkr += dayPkr(it, it.computed, mult)
      t.rejectedDays++
    }
  })
  return t
}
export interface PersonGroup { e: Rec; items: DayItem[] }
export function byPerson(items: DayItem[]): PersonGroup[] {
  const m = new Map<string, PersonGroup>()
  items.forEach((it) => {
    const g = m.get(it.e._id) || { e: it.e, items: [] }
    g.items.push(it)
    m.set(it.e._id, g)
  })
  const out = [...m.values()]
  out.forEach((g) => g.items.sort((a, b) => b.x.d.localeCompare(a.x.d)))
  return out.sort((a, b) => String(a.e.name).localeCompare(String(b.e.name)))
}
export interface CalCell { date: string; day: number; item: DayItem | null; inMonth: boolean }
/** A Monday-first month grid for one person: leading blanks, then every day of the month (a cell holds that day's overtime, if any). */
export function calendar(key: string, items: DayItem[]): Array<CalCell | null> {
  const first = key + '-01'
  const lead = (dow(first) + 6) % 7
  const by = new Map(items.map((i) => [i.x.d, i]))
  const out: Array<CalCell | null> = Array.from({ length: lead }, () => null)
  const n = +monthLast(key).slice(8)
  for (let d = 1; d <= n; d++) {
    const date = key + '-' + pad(d)
    out.push({ date, day: d, item: by.get(date) || null, inMonth: true })
  }
  return out
}
/** Initials for the avatar: first letters of the first two words. */
export const initials = (name: unknown): string => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '?'

/** What the History button does for a decided day. Documents cannot go back to "waiting" (the rules know only approved and rejected, and only an owner may delete),
 *  so Undo puts back the PREVIOUS decision from the edits trail; a day decided once has none, and gets the other decision instead. */
export type HistAct = { kind: 'undo' | 'reject' | 'approve'; label: string; status: 'approved' | 'rejected'; minutes: number }
export function historyAct(it: DayItem): HistAct | null {
  if (it.state === 'pending' || it.locked || !it.ap) return null
  const ed = Array.isArray(it.ap.edits) && it.ap.edits.length ? it.ap.edits[it.ap.edits.length - 1] : null
  if (ed && (ed.status === 'approved' || ed.status === 'rejected')) {
    const m = ed.status === 'approved' ? Math.max(0, Math.min(Math.floor(Number(ed.approvedMinutes) || 0), it.computed)) : 0
    return { kind: 'undo', label: 'Undo', status: ed.status, minutes: m }
  }
  return it.state === 'approved' ? { kind: 'reject', label: 'Reject', status: 'rejected', minutes: 0 } : { kind: 'approve', label: 'Approve', status: 'approved', minutes: it.computed }
}
