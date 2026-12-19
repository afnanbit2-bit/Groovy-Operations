// The two inputs of the final settlement that the main app reads from other modules (js/hrm-exit.js _hexitLeaveAvailable and _hexitWorkingDays), as pure functions so the
// store only has to fetch rows. The settlement figures themselves are in logic/exits.ts (hexitSettle, hexitPrepareBuild, hexitApproveBuild), parity-tested against the original.
import { balance, leavePolicy, leaveYearOf } from './leave'
import { pcorePolicy } from './payrollCore'

/** _hexitLeaveAvailable: unused PAID ANNUAL days for the year of the last working day (allowance - approved - pending). 0 when leave is off or no annual allowance is set. */
export function exitLeaveAvailable(policies: unknown, leaveRows: unknown[], empId: string, lastWorkingDay: string): number {
  const lp = leavePolicy(policies)
  if (!lp.active || lp.allowance.annual == null) return 0
  const b = balance(lp, (Array.isArray(leaveRows) ? leaveRows : []) as any[], empId, leaveYearOf(lastWorkingDay, lp.yearStart))
  return Math.max(0, b.annual.remaining == null ? 0 : b.annual.remaining)
}
/** _hexitWorkingDays: the payroll policy's workingDaysPerMonth (a positive number, else 30). */
export function exitWorkingDays(policies: unknown): number {
  return pcorePolicy(policies).workingDaysPerMonth
}
