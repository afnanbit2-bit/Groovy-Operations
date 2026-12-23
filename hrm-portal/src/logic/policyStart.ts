// The ONE place that says from which day the portal counts attendance things (late marks, early leaves, missing punch-outs, absences, the attendance
// rate, overtime, leave). It reads the start dates of hrm_policies/main exactly as the payroll engine and js/hrm-shifts.js do, by calling THEIR ports
// (pcorePolicy for attendanceCountsFrom, activeOn / otActiveOn for the shift templates and overtime, leaveActiveOn for leave), so no screen can disagree
// with payroll. Ammar, 18 Dec 2026: "late marks start only from today onwards" (the policy dates are all 2026-12-18).
//
// What a blank date means is the engine's answer, not a new one:
//   attendanceCountsFrom  blank = NEVER (pcoreAttendanceWindow 'ignored'): no day is counted as present, absent or late, and there is no rate.
//   shiftTemplatesFrom    blank, with shiftTemplatesActive on = from the very first day (hshiftActiveOn); templates off = never (early leaves are not judged).
//   earlyLeaveDeductFrom  only moves the DEDUCTION (S.deductsOn, tally earlyDed / missingOutDed): every earlier day is still judged, counted and listed (js/hrm-shifts.js: "every day is still counted and listed"); blank = report only.
//   overtimeFrom          blank = never (hshiftOtActiveOn).
//   leaveFrom             blank, with leaveActive on = from the first day (hleaveActiveOn); leave off = never.
import { pcorePolicy } from './payrollCore'
import { activeOn, otActiveOn, shiftPolicy, isDay } from './shifts'
import { leaveActiveOn, leavePolicy } from './leave'

export type CountKind = 'attendance' | 'late' | 'early' | 'overtime' | 'leave'

export interface PolicyStarts {
  attendanceCountsFrom: string
  earlyLeaveDeductFrom: string
  shiftTemplatesActive: boolean
  shiftTemplatesFrom: string
  overtimeFrom: string
  leaveActive: boolean
  leaveFrom: string
}

/** The start dates, each cleaned by the engine's own rule (a value that is not a real YYYY-MM-DD day becomes blank). */
export function policyStarts(policies: unknown): PolicyStarts {
  const sp = shiftPolicy(policies)
  const lp = leavePolicy(policies)
  return {
    attendanceCountsFrom: pcorePolicy(policies).attendanceCountsFrom,
    earlyLeaveDeductFrom: sp.earlyLeaveDeductFrom,
    shiftTemplatesActive: sp.active,
    shiftTemplatesFrom: sp.from,
    overtimeFrom: sp.ot.from,
    leaveActive: lp.active,
    leaveFrom: lp.from,
  }
}

/**
 * Does `day` count for `kind`?
 *   attendance  present, absent, no-punch days and the attendance rate: on or after attendanceCountsFrom (blank = never)
 *   late        same as attendance (the engine judges late from the default or own shift before the templates start, and from the template after it)
 *   early       early leaves and missing punch-outs: attendance and templates in force that day. earlyLeaveDeductFrom does NOT gate this: days before it are listed, only their deduction waits (S.deductsOn)
 *   overtime    hshiftOtActiveOn (templates on, overtime on, on or after overtimeFrom)
 *   leave       hleaveActiveOn (leave on, on or after leaveFrom)
 */
export function countsOn(policies: unknown, day: string, kind: CountKind): boolean {
  return countsOnFor(policies)(day, kind)
}
/**
 * countsOn for ONE policy asked about many days: the policy is cleaned once (shiftPolicy, leavePolicy and pcorePolicy each rebuild their whole table, holiday map included),
 * not once per question. A range walk asks four questions per day. Same answers as countsOn, which is this with one question.
 */
export function countsOnFor(policies: unknown): (day: string, kind: CountKind) => boolean {
  const sp = shiftPolicy(policies)
  let lp: ReturnType<typeof leavePolicy> | null = null
  let from: string | null = null
  return (day, kind) => {
    if (kind === 'overtime') return otActiveOn(sp, day)
    if (kind === 'leave') return leaveActiveOn(lp || (lp = leavePolicy(policies)), day)
    if (!isDay(day)) return false
    if (from === null) from = pcorePolicy(policies).attendanceCountsFrom
    if (!from || day < from) return false
    if (kind === 'attendance') return true
    if (kind === 'late') return true
    return activeOn(sp, day)
  }
}

