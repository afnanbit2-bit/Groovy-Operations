// The worker copy of the shift rules (hrm_public/shifts, logic/shiftMirror.ts): written by every policy save that touches a shift rule, and backfilled when an owner or manager opens the
// staff Attendance or the Policy screen and the copy is missing or says something other than the policy. Best effort and never throws: the policy save has already stood, and a worker
// whose copy is missing just sees hours without late or early tags (see stores/attendance.ts loadOwnMonth).
import { useStore } from '@/data/provider'
import { useSession } from '@/auth/session'
import { featureOn } from '@/config/flags'
import { SHIFT_MIRROR_DOC, shiftMirrorOf, shiftMirrorSame } from '@/logic/shiftMirror'

export function useShiftMirror() {
  const store = useStore()
  const session = useSession()
  const canWrite = () => session.role.value !== 'worker' && !session.isQa.value && featureOn('holidaysWrite', { dev: session.isDev.value, readOnly: session.isQa.value })
  /** Write the copy from `policy` as it is now. True when written; false when this login may not, or the rules refuse it (not published yet). */
  async function write(policy: Record<string, unknown> | null | undefined): Promise<boolean> {
    if (!canWrite()) return false
    try {
      await store.value.setStaff('Public Shifts', SHIFT_MIRROR_DOC, shiftMirrorOf(policy, Date.now(), session.name.value))
      return true
    } catch {
      return false
    }
  }
  /** Rewrite the copy only when it is missing or differs from the policy. Returns true when it wrote. */
  async function backfill(policy: Record<string, unknown> | null | undefined): Promise<boolean> {
    if (!canWrite() || !policy || !Object.keys(policy).length) return false
    try {
      const have = await store.value.get<Record<string, unknown>>('Public Shifts', SHIFT_MIRROR_DOC)
      if (have && shiftMirrorSame(have, policy)) return false
    } catch {
      return false // no connection, or the rules are not published yet: nothing to do
    }
    return write(policy)
  }
  return { write, backfill }
}
