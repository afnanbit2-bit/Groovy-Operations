// The inputs of the final settlement that the main app reads from other modules (js/hrm-exit.js _hexitHolidays and _hexitWorkingDays), as pure functions so the
// store only has to fetch rows. The settlement figures themselves are in logic/exits.ts (hexitSettle, hexitPrepareBuild, hexitApproveBuild), parity-tested against the original.
import { shiftPolicy, holidayOf } from './shifts'
import { pcorePolicy } from './payrollCore'

/** _hexitHolidays: the public-holiday days (YYYY-MM-DD) a settlement never pays for: the shift/attendance engine's own holiday list and rule. */
export function exitHolidays(policies: unknown): string[] {
  const pol = shiftPolicy(policies)
  return pol.holidays.map((h) => h.date).filter((d) => !!holidayOf(pol, d))
}
/** _hexitWorkingDays: the payroll policy's workingDaysPerMonth (a positive number, else 26). */
export function exitWorkingDays(policies: unknown): number {
  return pcorePolicy(policies).workingDaysPerMonth
}
