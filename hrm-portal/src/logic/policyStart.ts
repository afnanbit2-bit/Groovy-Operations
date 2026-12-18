// The ONE place that says from which day the portal counts attendance things (late marks, early leaves, missing punch-outs, absences, the attendance
// rate, overtime, leave). It reads the start dates of hrm_policies/main exactly as the payroll engine and js/hrm-shifts.js do, by calling THEIR ports
// (pcorePolicy for attendanceCountsFrom, activeOn / otActiveOn for the shift templates and overtime, leaveActiveOn for leave), so no screen can disagree
// with payroll. Ammar, 18 Dec 2026: "late marks start only from today onwards" (the policy dates are all 2026-12-18).
//
// What a blank date means is the engine's answer, not a new one:
//   attendanceCountsFrom  blank = NEVER (pcoreAttendanceWindow 'ignored'): no day is counted as present, absent or late, and there is no rate.
//   shiftTemplatesFrom    blank, with shiftTemplatesActive on = from the very first day (hshiftActiveOn); templates off = never (early leaves are not judged).
//   earlyLeaveDeductFrom  blank = early leaves and missing punch-outs are only REPORTED, not deducted: they still count here (as the engine reports them).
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
 *   early       early leaves and missing punch-outs: attendance, templates in force that day, and on or after earlyLeaveDeductFrom when it is set
 *   overtime    hshiftOtActiveOn (templates on, overtime on, on or after overtimeFrom)
 *   leave       hleaveActiveOn (leave on, on or after leaveFrom)
 */
export function countsOn(policies: unknown, day: string, kind: CountKind): boolean {
  const sp = shiftPolicy(policies)
  if (kind === 'overtime') return otActiveOn(sp, day)
  if (kind === 'leave') return leaveActiveOn(leavePolicy(policies), day)
  if (!isDay(day)) return false
  const from = pcorePolicy(policies).attendanceCountsFrom
  if (!from || day < from) return false
  if (kind === 'attendance') return true
  if (kind === 'late') return true
  return activeOn(sp, day) && (!sp.earlyLeaveDeductFrom || day >= sp.earlyLeaveDeductFrom)
}

/** The first day anything is counted (the latest of the dates that apply), or '' when attendance is never counted. For a note on screen, not for maths. */
export function countingFrom(policies: unknown): string {
  return pcorePolicy(policies).attendanceCountsFrom
}
