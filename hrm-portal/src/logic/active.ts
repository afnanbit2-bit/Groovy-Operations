// The ONE rule for "is this person an active employee". The main app (js/hrm.js) counts everyone whose `status` is not 'inactive': a blank or missing status is
// active, and the duplicate cleanup (hrmDeactivateDuplicates) archives a record by writing status:'inactive' (+ deactivatedReason / deactivatedAt) and never deletes it.
// So the archived duplicates stay in `employees` and must never be counted or listed by default. `active: false` is the staff_directory mirror's field for the same
// thing. Every count, list and widget in the portal calls this, so no screen can show a different headcount (Ammar, 18 Dec 2026: Home said 596, it is about 39).
export function isActiveEmployee(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false
  const r = e as Record<string, unknown>
  if (String(r.status == null ? '' : r.status).trim().toLowerCase() === 'inactive') return false
  if (r.active === false) return false
  return true
}
export const activeEmployees = <T>(list: readonly T[] | null | undefined): T[] => (list || []).filter(isActiveEmployee)
