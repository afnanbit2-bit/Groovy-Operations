// The worker-readable copy of the shift rules: hrm_public/shifts. hrm_policies is owners/managers only, so without this a worker's own Attendance screen cannot tell whether
// they were late or left early. Pure: no store, no clock. Written by the policy saves (stores/shiftMirror.ts, and js/hrm.js _persistPolicyChange in the main app, which must
// carry the same key list: tests/shiftMirror.test.ts reads js/hrm-shifts.js hshiftMirror and compares), read by the worker's Attendance (stores/attendance.ts).
// Only the keys logic/shifts.ts `shiftPolicy` and logic/policyStart.ts `countsOn` need to judge ONE person's day. The public-holiday list is NOT repeated here: workers read
// hrm_public/holidays (logic/holidays.ts) and the leave rules from hrm_policy_public/leave.
export const SHIFT_MIRROR_COLLECTION = 'hrm_public'
export const SHIFT_MIRROR_DOC = 'shifts'
/** The policy keys the copy carries (stored names). `attendanceCountsFrom` is here because no day before it is judged late or early (countsOn). */
export const SHIFT_MIRROR_KEYS = [
  'shiftTemplates',
  'shiftTemplatesActive',
  'shiftTemplatesFrom',
  'defaultShiftStart',
  'defaultShiftEnd',
  'lateGraceMinutes',
  'lateCountBeforeAbsent',
  'earlyLeaveCountBeforeAbsent',
  'missingOutCountBeforeAbsent',
  'earlyLeaveDeductFrom',
  'earlyLeaveMaxMinutes',
  'lateCutoffActive',
  'attendanceCountsFrom',
] as const

/** Saving one of these keys rewrites the copy. */
export const touchesShiftMirror = (key: string): boolean => (SHIFT_MIRROR_KEYS as readonly string[]).includes(key)

/** The copy of a policy document: every mirrored key the policy has (a key the policy does not have is left out, so a worker reads the same default the engine would), plus when and by whom. */
export function shiftMirrorOf(policy: Record<string, unknown> | null | undefined, now: number, by: string): Record<string, unknown> {
  const p = policy || {}
  const out: Record<string, unknown> = {}
  for (const k of SHIFT_MIRROR_KEYS) if (p[k] !== undefined) out[k] = p[k]
  out.updatedAt = now
  out.updatedBy = String(by || '').slice(0, 60)
  return out
}

/** What a worker's store hands to shiftPolicy(): the mirrored keys of a stored copy, or null when there is no copy (or it is not a document). */
export function shiftMirrorRead(raw: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null
  const out: Record<string, unknown> = {}
  for (const k of SHIFT_MIRROR_KEYS) if (raw[k] !== undefined) out[k] = raw[k]
  return out
}

/** True when the stored copy says what the policy says (every mirrored key; the times are ignored). A missing copy is never the same. */
export function shiftMirrorSame(copy: Record<string, unknown> | null | undefined, policy: Record<string, unknown> | null | undefined): boolean {
  if (!copy) return false
  const want = shiftMirrorOf(policy, 0, '')
  return SHIFT_MIRROR_KEYS.every((k) => JSON.stringify(copy[k]) === JSON.stringify(want[k]))
}
