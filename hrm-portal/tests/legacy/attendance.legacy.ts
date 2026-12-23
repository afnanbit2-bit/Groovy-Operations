// FROZEN COPY of hrm-portal/src/logic/attendance.ts as it was on origin/main BEFORE the performance change (isDay/dow/minOf/resolveShift/month-label memos). Used only by perf.equivalence.test.ts as the reference the new code must equal. Do not edit, do not import from src.
// Attendance computation: a pure TypeScript port of the main app's js/hrm.js `_computeAttendanceRange` / `_computeMonthlyAttendance` /
// `_renderAttendanceMonthly` row maths / `_attPunchesByUser`. NO I/O and no clock: the caller reads the RTDB days, the corrections, the excuses and the
// leave, and passes them in. Parity: tests/attendance.parity.test.ts runs the ORIGINAL `_computeAttendanceRange` (tests/harness.js + a fake RTDB)
// on the same inputs. Stored field names (k40UserId, joinDate, basicSalary ...) like the original.
//
// Data is shown AS STORED. The K40 sync files a punch made between midnight and 5 am Karachi under the previous (UTC) date (open bug, not fixed:
// DECISIONS.md P3-3), so a "midnight punch" here is whatever the day node holds.

/* eslint-disable @typescript-eslint/no-explicit-any */
import type { DayData, PunchRec } from '@/data/attendanceSource'
import { applyDay as corrApplyDay } from '@/logic/corrections'
import { addDays, autoOn, deriveAuto, dow, isDay, leaveActiveOn, leavePolicy, leaveTypeOk, type Absence, type AdjustmentLike, type LeaveRow } from '@/logic/leave'
export type { Absence } from '@/logic/leave'
import * as sh from './shifts.legacy'
import { countsOn } from './policyStart.legacy'
import { isActiveEmployee } from '@/logic/active'
type Rec = Record<string, any>

export interface UserPunches {
  punches: PunchRec[]
  firstIn: PunchRec | undefined
  lastPunch: PunchRec | undefined
}
/** _attPunchesByUser: punches keyed by k40 id, sorted by timestamp; firstIn = first punch typed 'in' else the first punch. */
export function punchesByUser(dayData: DayData | Rec | null | undefined): Record<string, UserPunches> {
  const out: Record<string, UserPunches> = {}
  if (!dayData) return out
  Object.entries(dayData).forEach(([uid, punchMap]) => {
    const punches = (Object.values(punchMap || {}) as PunchRec[]).sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''))
    const firstIn = punches.find((p) => p.type === 'in') || punches[0]
    out[String(uid)] = { punches, firstIn, lastPunch: punches[punches.length - 1] }
  })
  return out
}

export interface LeaveDay {
  id: string
  type: string
  /** always true: every leave type GRVY has is paid (there is no unpaid leave); kept because payslips store it */
  paid: boolean
  half: boolean
}
/** hleaveMap: rows -> {empId: {day: {id,type,paid,half}}}, approved only, limited to the range. A row of a type GRVY does not have (an old 'unpaid' one) covers nothing. */
export function leaveMap(rows: Rec[], startDay?: string, endDay?: string): Record<string, Record<string, LeaveDay>> {
  const m: Record<string, Record<string, LeaveDay>> = {}
  ;(Array.isArray(rows) ? rows : []).forEach((r) => {
    if (!r || r.status !== 'approved' || !r.employeeId || !Array.isArray(r.dates) || !leaveTypeOk(r.type)) return
    r.dates.forEach((d: unknown) => {
      if (typeof d !== 'string' || (startDay && d < startDay) || (endDay && d > endDay)) return
      const prev = m[r.employeeId] && m[r.employeeId][d]
      if (prev && !prev.half) return
      ;(m[r.employeeId] = m[r.employeeId] || {})[d] = { id: r._id || '', type: r.type, paid: true, half: r.halfDay === true }
    })
  })
  return m
}

/** _provisionalJoinDateValue: a join date shared by 5+ people is the batch-seed placeholder. */
export function provisionalJoinDate(emps: Rec[]): string | null {
  const counts: Record<string, number> = {}
  emps.forEach((e) => {
    if (e.joinDate) counts[e.joinDate] = (counts[e.joinDate] || 0) + 1
  })
  let best: string | null = null,
    n = 0
  Object.entries(counts).forEach(([d, c]) => {
    if (c > n) {
      best = d
      n = c
    }
  })
  return n >= 5 ? best : null
}
/** _isProvisionalJoinDate */
export function isProvisionalJoinDate(emp: Rec, seed: string | null): boolean {
  if (!emp.joinDate) return true
  return seed != null && emp.joinDate === seed
}

/** The join date to trust: a real day that is not the batch-seed placeholder; '' otherwise (leave treats '' as "unknown", which is eligible for Annual). */
export function usableJoinDate(emp: Rec, seed: string | null): string {
  return typeof emp.joinDate === 'string' && isDay(emp.joinDate) && !isProvisionalJoinDate(emp, seed) ? emp.joinDate : ''
}

export interface RangeInput {
  employees: Rec[]
  policies: unknown
  /** every day of the range -> the RTDB day node (null = nobody punched). Days listed in `failed` were unreadable. */
  data: Record<string, DayData | null>
  failed?: string[]
  corrMap?: Record<string, Rec>
  corrUnread?: boolean
  leave?: Record<string, Record<string, LeaveDay>>
  leaveUnread?: boolean
  /**
   * Auto-deduction (leave rules v2): an absence with no request comes off Annual, then Casual instead of being docked. Needs the person's WHOLE leave year (so `data`, `leave`
   * and `corrMap` must cover `from`..endDay, `from` = leave.autoFromDay) and every leave request (any status) and reversal. Absent = no auto-deduction, exactly as before.
   */
  auto?: { rows: Rec[]; adjustments: Rec[]; from: string }
  /** keep each person's absent days (with no request) in `absentDays`: what the leave balances are built from */
  collectAbsences?: boolean
  excuses?: Record<string, Rec>
  excusesUnread?: boolean
  /** the APPROVED shift requests that touch the range (an approved request changes a person's shift for its days) */
  shiftRequests?: sh.ShiftRequest[]
  /** the read of shift requests failed: no override is applied and every day is listed as unread (like corrections) */
  shiftRequestsUnread?: boolean
  startDay: string
  endDay: string
  /** Karachi today (YYYY-MM-DD) */
  today: string
}
export interface Tallied extends sh.Tally {
  present: number
  late: number
  absent: number
  otDays?: sh.OtTallyDay[]
  corrDays?: Array<{ d: string; t: string }>
  leaveDays?: Array<Rec>
  leavePaid?: number
  /** days of absence taken from leave automatically inside the range (also listed in leaveDays with auto: true) */
  leaveAuto?: number
  /** days an approver reversed (absences that turned out to be approved): not an absence, nothing taken */
  autoReversed?: Array<{ d: string; n: number }>
  /** the part of an absence that no leave covered (it stays absent and is docked) */
  autoCut?: Array<{ d: string; n: number }>
  /** this person's absences with no request, only when collectAbsences is set */
  absentDays?: Absence[]
  excusesUnread?: boolean
}
export interface RangeResult {
  byEmp: Record<string, Tallied>
  startDay: string
  endDay: string
  days: string[]
  noPunchDays: string[]
  failedDays: string[]
  trackedCount: number
  excusesUnread: boolean
  leaveUnread?: boolean
  correctionsUnread?: boolean
  shiftRequestsUnread?: boolean
}

/** The list of days from startDay to min(endDay, today), at most 400 (the original's loop). */
export function rangeDays(startDay: string, endDay: string, today?: string): string[] {
  let last = endDay
  if (today && last > today) last = today
  const out: string[] = []
  if (isDay(startDay) && isDay(last)) for (let d = startDay, n = 0; d <= last && n < 400; d = addDays(d, 1), n++) out.push(d)
  return out
}

/** _computeAttendanceRange, minus the reads. */
export function computeRange(inp: RangeInput): RangeResult {
  const emps = inp.employees
  let lastDay = inp.endDay
  if (inp.today && lastDay > inp.today) lastDay = inp.today
  const byEmp: Record<string, Tallied> = {}
  emps.forEach((e) => {
    byEmp[e._id] = { present: 0, late: 0, absent: 0 } as Tallied
  })
  const spol = sh.shiftPolicy(inp.policies)
  const tallyOn = sh.activeOn(spol, lastDay)
  const otOn = !!(tallyOn && sh.otActiveOn(spol, lastDay))
  // Only days on or after the live policy start (attendanceCountsFrom, as payroll reads it) are counted: a day before it is neither late nor absent nor in any rate.
  const lpol = leavePolicy(inp.policies)
  // Auto-deduction only exists while leave is in force from leaveFrom with the switch on, and only when the caller loaded the whole leave year (inp.auto): otherwise nothing below differs from before.
  const auto = inp.auto && autoOn(lpol, lastDay) ? inp.auto : null
  const loopFrom = auto && auto.from < inp.startDay ? auto.from : inp.startDay
  // the days of the range count only from the policy start (as before); the days before the range (auto-deduction's leave year) are all walked: an absence there used leave whether or not pay was docked for it
  const allDays = rangeDays(loopFrom, inp.endDay, inp.today).filter((d) => d < inp.startDay || countsOn(inp.policies, d, 'attendance'))
  const days = allDays.filter((d) => d >= inp.startDay)
  const failed = (inp.failed || []).slice()
  // a day BEFORE the range that could not be read may have been an absence: the figures are then unknown, so every day of the range is recorded as unread (fails closed)
  if (auto && failed.some((d) => d < inp.startDay)) days.forEach((d) => failed.indexOf(d) < 0 && failed.push(d))
  const corrUnread = !!inp.corrUnread
  if (corrUnread) days.forEach((d) => failed.indexOf(d) < 0 && failed.push(d))
  const leaveUnread = !!inp.leaveUnread
  if (leaveUnread && leaveActiveOn(lpol, lastDay)) days.forEach((d) => failed.indexOf(d) < 0 && failed.push(d))
  // shift requests (js/hrm.js _computeAttendanceRange): a failed read FAILS CLOSED, only while templates are in force; the list is then empty
  const srqUnread = !!inp.shiftRequestsUnread && tallyOn
  if (srqUnread) days.forEach((d) => failed.indexOf(d) < 0 && failed.push(d))
  const srq = tallyOn && !srqUnread ? inp.shiftRequests || [] : []
  failed.sort()
  const corrMap = corrUnread ? {} : inp.corrMap || {}
  const hasCorr = Object.keys(corrMap).length > 0
  const lmap = leaveUnread || !leaveActiveOn(lpol, lastDay) ? {} : inp.leave || {}
  const hasLeave = Object.keys(lmap).length > 0
  const excuses = inp.excuses || {}
  const excusesUnread = !!inp.excusesUnread
  if (tallyOn)
    emps.forEach((e) => {
      Object.assign(byEmp[e._id], sh.tallyNew())
      if (excusesUnread) byEmp[e._id].excusesUnread = true
      if (otOn) byEmp[e._id].otDays = []
    })

  const noPunchBefore = inp.today
  const failedSet = new Set(failed)
  const trackedCount = emps.filter((e) => String(e.k40UserId == null ? '' : e.k40UserId).trim()).length
  const noPunchDays: string[] = []
  const seed = provisionalJoinDate(emps)
  const joinFrom: Record<string, string> = {}
  emps.forEach((e) => {
    joinFrom[e._id] = usableJoinDate(e, seed)
  })

  // the days before the range (auto-deduction only) are walked with the same rules into a scratch tally, so their absences are known and nothing else counts them
  const scratch: Record<string, Tallied> = {}
  const absAll: Record<string, Absence[]> = {}
  const keep = !!auto || !!inp.collectAbsences
  emps.forEach((e) => {
    scratch[e._id] = { present: 0, late: 0, absent: 0 } as Tallied
    if (tallyOn) Object.assign(scratch[e._id], sh.tallyNew())
    if (otOn) scratch[e._id].otDays = []
  })
  allDays.forEach((date) => {
    const inWin = date >= inp.startDay
    const T = inWin ? byEmp : scratch
    const isSunday = dow(date) === 0
    const isHoliday = !!(tallyOn && sh.holidayOf(spol, date))
    const lateOn = countsOn(inp.policies, date, 'late')
    const earlyOn = countsOn(inp.policies, date, 'early')
    const rawDay = inp.data[date] || null
    const cd = hasCorr ? corrApplyDay(rawDay, date, corrMap, emps) : { data: rawDay, flags: {} as Record<string, any> }
    const data = cd.data
    const dayFlags = cd.flags
    const pbu = punchesByUser(data)
    let anyPunch = false
    emps.forEach((e) => {
      const k40 = String(e.k40UserId == null ? '' : e.k40UserId).trim()
      if (!k40) return
      if (joinFrom[e._id] && date < joinFrom[e._id]) return
      const u = pbu[k40]
      const hasAnyPunch = !!(u && Array.isArray(u.punches) && u.punches.length > 0)
      const fl = dayFlags[k40] || null
      const lv = hasLeave && lmap[e._id] && lmap[e._id][date] && leaveActiveOn(lpol, date) ? lmap[e._id][date] : null
      const b = T[e._id]
      if (fl || (hasCorr && hasAnyPunch && u.punches.some((p) => p && p.corrected))) (b.corrDays = b.corrDays || []).push({ d: date, t: fl ? fl.type : 'punch' })
      if (fl && fl.unpaid) {
        if (hasAnyPunch) anyPunch = true
        if (!isSunday && !isHoliday) b.absent++
      } else if (hasAnyPunch || (fl && fl.present)) {
        anyPunch = true
        b.present++
        const judge = !(fl && fl.noJudge) && !lv
        if (lv && !(fl && fl.unpaid) && inWin) (b.leaveDays = b.leaveDays || []).push({ d: date, t: lv.type, paid: lv.paid, half: lv.half, worked: true })
        if (judge && u && u.firstIn && lateOn && sh.isLatePunch(u.firstIn, e, date, spol, srq)) b.late++
        if (tallyOn && judge && earlyOn) sh.tallyDay(b, sh.dayFacts(e, date, u ? u.punches : [], spol, sh.excusedOf(excuses, e._id, date), date < noPunchBefore, srq), date, spol)
        if (otOn && judge) sh.otTallyDay(b, sh.computeOt(e, date, u ? u.punches : [], spol, date < noPunchBefore, srq), date)
      } else if (!isSunday && !isHoliday) {
        if (lv) {
          if (inWin) (b.leaveDays = b.leaveDays || []).push({ d: date, t: lv.type, paid: lv.paid, half: lv.half })
          b.leavePaid = (b.leavePaid || 0) + (lv.half ? 0.5 : 1)
          if (lv.half) {
            b.absent += 0.5
            if (keep) (absAll[e._id] = absAll[e._id] || []).push({ d: date, n: 0.5 })
          }
        } else {
          b.absent++
          if (keep) (absAll[e._id] = absAll[e._id] || []).push({ d: date, n: 1 })
        }
      }
    })
    if (inWin && trackedCount && !anyPunch && !isSunday && !isHoliday && date < noPunchBefore && !failedSet.has(date)) noPunchDays.push(date)
  })
  if (auto) {
    const rowsBy: Record<string, LeaveRow[]> = {}
    for (const r of auto.rows as unknown as LeaveRow[]) if (r && r.employeeId) (rowsBy[r.employeeId] = rowsBy[r.employeeId] || []).push(r)
    emps.forEach((e) => {
      const abs = absAll[e._id]
      if (!abs || !abs.length) return
      const b = byEmp[e._id]
      for (const ev of deriveAuto(lpol, rowsBy[e._id] || [], e._id, abs, auto.adjustments as unknown as AdjustmentLike[], joinFrom[e._id])) {
        if (ev.d < inp.startDay || ev.d > lastDay) continue
        if (ev.reversed) {
          b.absent -= ev.n
          ;(b.autoReversed = b.autoReversed || []).push({ d: ev.d, n: ev.n })
          continue
        }
        const covered = ev.taken.reduce((n, x) => n + x.days, 0)
        b.absent -= covered
        if (covered) b.leaveAuto = (b.leaveAuto || 0) + covered
        for (const x of ev.taken) (b.leaveDays = b.leaveDays || []).push({ d: ev.d, t: x.type, paid: true, half: x.days === 0.5, auto: true })
        if (ev.cut > 0) (b.autoCut = b.autoCut || []).push({ d: ev.d, n: ev.cut })
      }
    })
  }
  if (inp.collectAbsences) emps.forEach((e) => (byEmp[e._id].absentDays = (absAll[e._id] || []).filter((a) => a.d >= inp.startDay)))
  const res: RangeResult = { byEmp, startDay: inp.startDay, endDay: lastDay, days, noPunchDays, failedDays: failed, trackedCount, excusesUnread }
  if (leaveUnread) res.leaveUnread = true
  if (corrUnread) res.correctionsUnread = true
  if (srqUnread) res.shiftRequestsUnread = true
  return res
}

/** _attMonthEndDay */
export function monthEndDay(monthKey: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(String(monthKey || ''))
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return ''
  return `${m[1]}-${m[2]}-${String(new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate()).padStart(2, '0')}`
}
/** The last day _computeMonthlyAttendance reads: the current month runs to Karachi today. */
export function monthRange(monthKey: string, today: string): { start: string; end: string; isCurrent: boolean } {
  const end = monthEndDay(monthKey)
  const isCurrent = today.slice(0, 7) === monthKey
  return { start: `${monthKey}-01`, end: isCurrent ? today : end, isCurrent }
}

export interface MonthRow {
  e: Rec
  s: Tallied
  lateAbsentEquiv: number
  emq: { earlyEq: number; missingOutEq: number; has: boolean; unread: boolean }
  totalDeductDays: number
  deduction: number
  netEst: number
  tone: '' | 'red' | 'amber'
}
/** The row maths of _renderAttendanceMonthly. */
export function monthRows(employees: Rec[], byEmp: Record<string, Tallied>, policies: unknown, monthKey: string): MonthRow[] {
  const pol: Rec = (policies && typeof policies === 'object' ? policies : {}) as Rec
  const wd = pol.workingDaysPerMonth || 26
  const end = monthEndDay(monthKey)
  const latesPerDay = sh.lateCount(policies, end)
  return employees
    .filter((e) => isActiveEmployee(e) && String(e.k40UserId || '').trim())
    .map((e) => {
      const s = byEmp[e._id] || ({ present: 0, late: 0, absent: 0 } as Tallied)
      const exemptDed = sh.exemptFromDeductions(e, policies, end)
      const lateAbsentEquiv = exemptDed ? 0 : Math.floor((s.late || 0) / latesPerDay)
      const emq0 = sh.earlyMissingEq(s as Rec, policies, end)
      const emq = exemptDed ? { ...emq0, earlyEq: 0, missingOutEq: 0 } : emq0
      const totalDeductDays = (s.absent || 0) + lateAbsentEquiv + emq.earlyEq + emq.missingOutEq
      const dailyRate = (e.basicSalary || 0) / wd
      const deduction = Math.round(totalDeductDays * dailyRate)
      const netEst = Math.max(0, Math.round((e.basicSalary || 0) - deduction - (e.advanceBalance || 0) - (e.loanMonthlyDeduction || 0)))
      let tone: MonthRow['tone'] = ''
      if ((s.absent || 0) > 3) tone = 'red'
      else if ((s.late || 0) >= Math.max(1, latesPerDay - 1)) tone = 'amber'
      return { e, s, lateAbsentEquiv, emq, totalDeductDays, deduction, netEst, tone }
    })
    .sort((a, b) => String(a.e.name || '').localeCompare(String(b.e.name || '')))
}

// ---- the daily view -----------------------------------------------------------------------------------------------------------
export type DayStatus = 'in' | 'out' | 'late' | 'absent' | 'holiday' | 'leave' | 'unpaid' | 'present' | 'untracked'
export interface DailyRow {
  e: Rec
  k40: string
  status: DayStatus
  first: string
  last: string
  lateMinutes: number
  punches: PunchRec[]
  holiday: string
  /** the resolved shift says this is not a work day (Sunday by default) and it is not a named holiday: shown as a weekly off */
  weeklyOff: boolean
  noOut: boolean
  early: boolean
  facts: sh.DayFacts | null
  leave: LeaveDay | null
  corrected: boolean
}
export interface DailyInput {
  employees: Rec[]
  policies: unknown
  date: string
  day: DayData | null
  live?: Record<string, { status?: string }> | null
  corrMap?: Record<string, Rec>
  leave?: Record<string, Record<string, LeaveDay>>
  excuses?: Record<string, Rec>
  shiftRequests?: sh.ShiftRequest[]
  today: string
}
/**
 * One day, one row per tracked, active person: the status logic of _renderAttendanceDailyContent, ported as the code has it.
 *  - 'out' only when the day is TODAY and the live feed says out (a past day never shows OUT; the mock shows OUT for past days: flagged, DECISIONS.md P3-2).
 *  - a no-punch day on a public holiday (templates in force) or a weekly off (the resolved shift says it is not a work day: Sunday by default) is 'holiday' (the row's `weeklyOff` says which), never absent and never late.
 *  - approved leave on a no-punch day = 'leave'.
 */
export function dailyRows(inp: DailyInput): DailyRow[] {
  const spol = sh.shiftPolicy(inp.policies)
  const lpol = leavePolicy(inp.policies)
  const holName = sh.activeOn(spol, inp.date) ? sh.holidayOf(spol, inp.date) : ''
  const corrMap = inp.corrMap || {}
  const hasCorr = Object.keys(corrMap).length > 0
  const cd = hasCorr ? corrApplyDay(inp.day, inp.date, corrMap, inp.employees) : { data: inp.day, flags: {} as Record<string, any> }
  const pbu = punchesByUser(cd.data)
  const isToday = inp.date === inp.today
  const counted = countsOn(inp.policies, inp.date, 'attendance')
  const lateOn = countsOn(inp.policies, inp.date, 'late')
  const earlyOn = countsOn(inp.policies, inp.date, 'early')
  const srq = inp.shiftRequests || []
  const rows: DailyRow[] = []
  for (const e of inp.employees) {
    if (!isActiveEmployee(e)) continue
    const k40 = String(e.k40UserId == null ? '' : e.k40UserId).trim()
    if (!k40) continue
    const u = pbu[k40]
    const weeklyOff = !holName && sh.resolveShift(e, inp.date, inp.policies, srq).workDay === false
    const offDay = !!holName || weeklyOff
    const cf = cd.flags[k40] || null
    let status: DayStatus = 'absent'
    if (u && u.firstIn) {
      status = 'in'
      if (lateOn && !offDay && sh.isLatePunch(u.firstIn, e, inp.date, spol, srq)) status = 'late'
      if (isToday && inp.live && inp.live[k40] && inp.live[k40].status === 'out') status = 'out'
    }
    if (cf && cf.unpaid) status = 'unpaid'
    else if (cf && cf.present) {
      if (status === 'absent') status = 'present'
      else if (cf.noJudge && status === 'late') status = 'in'
    }
    if (status === 'absent' && offDay) status = 'holiday'
    const lv = status === 'absent' && leaveActiveOn(lpol, inp.date) ? inp.leave?.[e._id]?.[inp.date] || null : null
    if (lv) status = 'leave'
    // before the policy start nothing is absent, on leave or a holiday for the counts: the day is shown, never judged
    if (!counted && (status === 'absent' || status === 'unpaid' || status === 'holiday' || status === 'leave')) status = 'untracked'
    const facts = !earlyOn || (cf && (cf.unpaid || cf.noJudge)) ? null : u && u.punches.length ? sh.dayFacts(e, inp.date, u.punches, spol, sh.excusedOf(inp.excuses || null, e._id, inp.date), inp.date < inp.today, srq) : null
    rows.push({
      e,
      k40,
      status,
      first: u?.firstIn?.time || '',
      last: u?.lastPunch?.time || '',
      lateMinutes: status === 'late' && u?.firstIn?.time ? sh.lateMinutes(u.firstIn.time, e, inp.date, spol, srq) : 0,
      punches: u?.punches || [],
      holiday: holName,
      weeklyOff,
      noOut: !!facts?.missingOut,
      early: !!facts?.early,
      facts,
      leave: lv,
      corrected: !!cf || !!u?.punches.some((p) => p && p.corrected),
    })
  }
  const order: Record<DayStatus, number> = { in: 0, present: 0, late: 1, out: 2, holiday: 3, leave: 3, untracked: 3, unpaid: 4, absent: 4 }
  return rows.sort((a, b) => order[a.status] - order[b.status] || String(a.e.name || '').localeCompare(String(b.e.name || '')))
}

/** The stat cards of the daily view, counted as the original does (note: an on-leave person counts in `in`, as in the code: flagged). */
export function dailyTotals(rows: DailyRow[]): { in: number; late: number; absent: number; tracked: number } {
  let tin = 0,
    late = 0,
    absent = 0
  for (const r of rows) {
    if (r.status === 'absent' || (r.status === 'unpaid' && !r.holiday && !r.weeklyOff)) absent++
    else if (r.status !== 'holiday' && r.status !== 'unpaid' && r.status !== 'untracked') {
      tin++
      if (r.status === 'late') late++
    }
  }
  return { in: tin, late, absent, tracked: rows.length }
}

/** People who have punched out today: rows whose status is 'out' (set only for today, from the live feed). */
export function outCount(rows: Array<{ status: string }>): number {
  return rows.filter((r) => r.status === 'out').length
}

// ---- the sync pill (js/hrm.js _renderAttSyncPill) ------------------------------------------------------------------------------
export interface SyncPill {
  state: 'never' | 'error' | 'stale' | 'ok' | 'unreadable'
  text: string
  tip: string
  theme: 'amber' | 'red' | 'orange' | 'green' | 'gray'
}
/** The original's thresholds: no heartbeat = never ran; lastSyncOk false = error; older than 5 minutes = stale; else OK. `meta` undefined = the read failed. */
export function syncPill(meta: Rec | null | undefined, now: number): SyncPill {
  if (meta === undefined) return { state: 'unreadable', text: 'K40 status unreadable', tip: 'The sync heartbeat could not be read. The punches below may still be right.', theme: 'gray' }
  if (!meta || !meta.lastSyncAt) return { state: 'never', text: 'K40 has never synced', tip: 'No heartbeat from the K40 sync script. Check the factory PC.', theme: 'amber' }
  const ageMin = (now - new Date(meta.lastSyncAt).getTime()) / 60000
  const ago = ageMin < 1 ? 'just now' : ageMin < 60 ? `${Math.round(ageMin)}m ago` : ageMin < 1440 ? `${Math.round(ageMin / 60)}h ago` : `${Math.round(ageMin / 1440)}d ago`
  const detail = `Records ${meta.recordsPushed || 0}. Cursor ${meta.cursor || '-'}. Host ${meta.host || '?'}.`
  if (meta.lastSyncOk === false) return { state: 'error', text: `K40 sync failed ${ago}`, tip: `Last error: ${meta.lastError || '(unknown)'}. Host ${meta.host || '?'}.`, theme: 'red' }
  if (ageMin > 5) return { state: 'stale', text: `K40 last synced ${ago}`, tip: `The sync has not run for ${ago}. Check the factory PC. ${detail}`, theme: 'orange' }
  return { state: 'ok', text: `K40 synced ${ago}`, tip: detail, theme: 'green' }
}
