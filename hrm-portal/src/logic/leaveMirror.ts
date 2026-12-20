// The worker-readable copy of the six leave rules: hrm_policy_public/leave. hrm_policies is owners/managers only, so without this a worker cannot see their yearly days or what is left.
// Pure: no store, no clock. The Policy save path writes it (stores/policy.ts) and the worker's My leave reads it (stores/leave.ts). Same shape and checks as the firestore.rules block hppLeaveOk.
import { isDay, leaveYearStartOf } from './leave'

export const LEAVE_MIRROR_COLLECTION = 'hrm_policy_public'
export const LEAVE_MIRROR_DOC = 'leave'
/** The six policy keys the copy carries (stored names). Saving any other policy key never touches the copy. */
export const LEAVE_MIRROR_KEYS = ['leaveActive', 'leaveFrom', 'leaveYearStart', 'leaveDaysAnnual', 'leaveDaysCasual', 'leaveDaysSick'] as const
export interface LeaveMirror {
  leaveActive: boolean
  leaveFrom: string
  leaveYearStart: string
  leaveDaysAnnual: number
  leaveDaysCasual: number
  leaveDaysSick: number
  updatedAt: number
}

export const touchesLeaveMirror = (key: string): boolean => (LEAVE_MIRROR_KEYS as readonly string[]).includes(key)
const days = (v: unknown): number => {
  const n = Number(v)
  return v !== '' && v != null && isFinite(n) && Math.floor(n) === n && n >= 0 && n <= 366 ? n : 0
}
const day = (v: unknown): string => (isDay(v) ? v : '')

/** The copy of a policy document (stored names). A missing, blank or bad value becomes what the leave maths already reads it as: off, no start date, 01-01, 0 days (= not set). */
export function leaveMirrorOf(policy: Record<string, unknown> | null | undefined, now: number): LeaveMirror {
  const p = policy || {}
  return {
    leaveActive: p.leaveActive === true,
    leaveFrom: day(p.leaveFrom),
    leaveYearStart: leaveYearStartOf(p.leaveYearStart),
    leaveDaysAnnual: days(p.leaveDaysAnnual),
    leaveDaysCasual: days(p.leaveDaysCasual),
    leaveDaysSick: days(p.leaveDaysSick),
    updatedAt: now,
  }
}

/** What a worker's store hands to leavePolicy(): the stored copy, only when it has the right shape (anything else = no copy = the "ask Mustafa" message). */
export function leaveMirrorRead(raw: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null
  if (typeof raw.leaveActive !== 'boolean') return null
  for (const k of ['leaveDaysAnnual', 'leaveDaysCasual', 'leaveDaysSick']) if (typeof raw[k] !== 'number') return null
  return { leaveActive: raw.leaveActive, leaveFrom: raw.leaveFrom, leaveYearStart: raw.leaveYearStart, leaveDaysAnnual: raw.leaveDaysAnnual, leaveDaysCasual: raw.leaveDaysCasual, leaveDaysSick: raw.leaveDaysSick }
}

/** True when the stored copy already says what the policy says (the six keys; updatedAt is ignored). A missing copy is never the same. */
export function leaveMirrorSame(copy: Record<string, unknown> | null | undefined, policy: Record<string, unknown> | null | undefined): boolean {
  if (!copy) return false
  const want = leaveMirrorOf(policy, 0) as unknown as Record<string, unknown>
  return LEAVE_MIRROR_KEYS.every((k) => copy[k] === want[k])
}
