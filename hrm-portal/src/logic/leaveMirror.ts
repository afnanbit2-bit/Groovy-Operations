// The worker-readable copy of the leave rules: hrm_policy_public/leave. hrm_policies is owners/managers only, so without this a worker cannot see their yearly days or what is left.
// Pure: no store, no clock. The Policy save path writes it (stores/policy.ts) and the worker's My leave reads it (stores/leave.ts). Same shape and checks as the firestore.rules block hppOk.
import { ANNUAL_AFTER_DEFAULT, ANNUAL_AFTER_MAX, holidayDates, isDay, leaveYearStartOf } from './leave'

export const LEAVE_MIRROR_COLLECTION = 'hrm_policy_public'
export const LEAVE_MIRROR_DOC = 'leave'
/** The policy keys the copy carries (stored names). Saving any other policy key never touches the copy (except the three that decide which days are holidays, see LEAVE_MIRROR_TRIGGERS). */
export const LEAVE_MIRROR_KEYS = ['leaveActive', 'leaveFrom', 'leaveYearStart', 'leaveDaysAnnual', 'leaveDaysCasual', 'leaveDaysSick', 'leaveHalfDayValue', 'leaveHalfDayMonthlyCap', 'leaveAutoDeduct', 'leaveAnnualAfterMonths', 'leaveHolidays'] as const
/** Saving one of these rebuilds the copy: the leave keys, and the holiday list with the switch that decides when it counts (leaveHolidays is derived from them). */
export const LEAVE_MIRROR_TRIGGERS: readonly string[] = [...LEAVE_MIRROR_KEYS.filter((k) => k !== 'leaveHolidays'), 'holidays', 'shiftTemplatesActive', 'shiftTemplatesFrom']
export interface LeaveMirror {
  leaveActive: boolean
  leaveFrom: string
  leaveYearStart: string
  leaveDaysAnnual: number
  leaveDaysCasual: number
  leaveDaysSick: number
  /** what a half-day counts as: 0.5 or 1 */
  leaveHalfDayValue: number
  /** half-days one person may take in a month (0 = none) */
  leaveHalfDayMonthlyCap: number
  /** absences with no request come off Annual, then Casual */
  leaveAutoDeduct: boolean
  /** months of continuous service before Annual leave starts (0 = from day one; a copy without it means 12) */
  leaveAnnualAfterMonths: number
  /** the public-holiday dates in force (sorted, at most 60): so a worker's own list of automatic days never counts a holiday */
  leaveHolidays: string[]
  updatedAt: number
}

export const touchesLeaveMirror = (key: string): boolean => LEAVE_MIRROR_TRIGGERS.includes(key)
const days = (v: unknown): number => {
  const n = Number(v)
  return v !== '' && v != null && isFinite(n) && Math.floor(n) === n && n >= 0 && n <= 366 ? n : 0
}
const day = (v: unknown): string => (isDay(v) ? v : '')
const annualAfter = (v: unknown): number => {
  const n = Number(v)
  return v !== '' && v != null && isFinite(n) && Math.floor(n) === n && n >= 0 && n <= ANNUAL_AFTER_MAX ? n : ANNUAL_AFTER_DEFAULT
}
const cap = (v: unknown): number => {
  const n = Number(v)
  return v !== '' && v != null && isFinite(n) && Math.floor(n) === n && n >= 0 && n <= 31 ? n : 1
}

/** The copy of a policy document (stored names). A missing, blank or bad value becomes what the leave maths already reads it as: off, no start date, 01-01, 0 days (= not set), half-day 0.5, 1 a month, auto-deduct on. */
export function leaveMirrorOf(policy: Record<string, unknown> | null | undefined, now: number): LeaveMirror {
  const p = policy || {}
  return {
    leaveActive: p.leaveActive === true,
    leaveFrom: day(p.leaveFrom),
    leaveYearStart: leaveYearStartOf(p.leaveYearStart),
    leaveDaysAnnual: days(p.leaveDaysAnnual),
    leaveDaysCasual: days(p.leaveDaysCasual),
    leaveDaysSick: days(p.leaveDaysSick),
    leaveHalfDayValue: Number(p.leaveHalfDayValue) === 1 ? 1 : 0.5,
    leaveHalfDayMonthlyCap: cap(p.leaveHalfDayMonthlyCap),
    leaveAutoDeduct: p.leaveAutoDeduct !== false,
    leaveAnnualAfterMonths: annualAfter(p.leaveAnnualAfterMonths),
    leaveHolidays: holidayDates(p).slice(0, 60),
    updatedAt: now,
  }
}

/** What a worker's store hands to leavePolicy(): the stored copy, only when it has the right shape (anything else = no copy = the "ask Mustafa" message). A copy written before leave rules v2 has no new keys: the defaults apply. */
export function leaveMirrorRead(raw: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null
  if (typeof raw.leaveActive !== 'boolean') return null
  for (const k of ['leaveDaysAnnual', 'leaveDaysCasual', 'leaveDaysSick']) if (typeof raw[k] !== 'number') return null
  const out: Record<string, unknown> = { leaveActive: raw.leaveActive, leaveFrom: raw.leaveFrom, leaveYearStart: raw.leaveYearStart, leaveDaysAnnual: raw.leaveDaysAnnual, leaveDaysCasual: raw.leaveDaysCasual, leaveDaysSick: raw.leaveDaysSick }
  if (typeof raw.leaveHalfDayValue === 'number') out.leaveHalfDayValue = raw.leaveHalfDayValue
  if (typeof raw.leaveHalfDayMonthlyCap === 'number') out.leaveHalfDayMonthlyCap = raw.leaveHalfDayMonthlyCap
  if (typeof raw.leaveAutoDeduct === 'boolean') out.leaveAutoDeduct = raw.leaveAutoDeduct
  // a copy written before the 12-month rule has no such key: the rule's default (12) applies
  if (typeof raw.leaveAnnualAfterMonths === 'number') out.leaveAnnualAfterMonths = raw.leaveAnnualAfterMonths
  return out
}
/** The holiday dates a worker's copy carries ([] for a copy without them). */
export const leaveMirrorHolidays = (raw: Record<string, unknown> | null | undefined): string[] => (raw && Array.isArray(raw.leaveHolidays) ? (raw.leaveHolidays as unknown[]).filter((d): d is string => isDay(d)) : [])

/** True when the stored copy already says what the policy says (every key but updatedAt). A missing copy is never the same; one written before leave rules v2 is stale. */
export function leaveMirrorSame(copy: Record<string, unknown> | null | undefined, policy: Record<string, unknown> | null | undefined): boolean {
  if (!copy) return false
  const want = leaveMirrorOf(policy, 0) as unknown as Record<string, unknown>
  return LEAVE_MIRROR_KEYS.every((k) => JSON.stringify(copy[k]) === JSON.stringify(want[k]))
}
