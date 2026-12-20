// Holidays (Phase 4). ONE list: hrm_policies/main.holidays, the same field the leave maths (stores/leave.ts holidayOf) and the attendance maths (stores/attendance.ts,
// logic/attendance.ts via shiftPolicy) read. For an owner/manager the policy comes from the attendance store's `rawPolicy` (so there is no second in-memory copy);
// a worker cannot read it (hrm_policies is isOM read), so a worker reads a small copy, hrm_public/holidays {holidays, updatedAt, updatedBy}, which every signed-in login may read once the
// worker-read rules patch is published; until then the worker sees the honest "needs rules" state. Owners write the copy right after the policy save and backfill it when they open the
// screen and it is missing or different (the main app's Policy Engine does not write it). A copy that fails to write never undoes the policy save.
// SAVE mirrors the main app's hshiftSaveHolidays -> _persistPolicyChange('holidays', ...) step for step and runs only with VITE_HOLIDAYS_WRITE (default ON, =off turns it off; the gate
// refuses it too). Owners only (afnan/ammar: firestore.rules hrm_policies update isOwner, js/hrm-shifts.js _canEditPolicy):
//   1. update hrm_policies/main  { holidays: [{date,name}], lastUpdatedBy, lastUpdatedAt }
//   2. add   policy_change_log   { id, policyKey 'holidays', oldValue, newValue, changedBy, changedAt, reason, affectedEmployees, notificationsSent }
//   3. add   hrm_notifications   { type 'policy_change', title 'Policy updated', message, forRole 'all', relatedTo (the log id), priority 'normal', ... }
// The main app's activity-log row is NOT written (the portal has no activity writer): same gap as Shift Timings, listed in DECISIONS.md.
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import { useSession } from '@/auth/session'
import { featureOn } from '@/config/flags'
import { POLICY_EDITORS } from '@/logic/shifts'
import { todayKarachi } from '@/logic/leave'
import * as H from '@/logic/holidays'
import { useAttendanceStore } from './attendance'
import { useLeaveStore, type Done } from './leave'
import { isActiveEmployee } from '@/logic/active'
const fail = (message: string): Done => ({ ok: false, message })

export const useHolidaysStore = defineStore('holidays', () => {
  const store = useStore()
  const session = useSession()
  const att = useAttendanceStore()
  const status = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const workerRaw = ref<Record<string, unknown>>({})
  /** a worker: false = the shared copy does not exist yet (nobody has opened or saved the holidays as an owner since it was introduced) */
  const shared = ref(true)
  const isStaff = computed(() => session.role.value !== 'worker')
  const isOwner = computed(() => isStaff.value && !session.isQa.value && (POLICY_EDITORS as readonly string[]).includes(att.actingAs))
  const writeOn = computed(() => featureOn('holidaysWrite', { dev: session.isDev.value, readOnly: session.isQa.value }))
  const rawPolicy = computed(() => (isStaff.value ? att.rawPolicy : workerRaw.value))
  /** The list as the main app reads it. */
  const list = computed(() => H.storedList(rawPolicy.value))
  /** Holidays only count while department shift templates are in force (hshiftActiveOn): say so on the screen when they are not. */
  const templatesOn = computed(() => !!(rawPolicy.value as any).shiftTemplatesActive)
  const today = computed(() => (isStaff.value ? att.today : todayKarachi()))
  const next = computed(() => H.nextHoliday(list.value, today.value))

  async function load(force = false) {
    if (!force && status.value === 'ready') return
    status.value = 'loading'
    if (isStaff.value) {
      await att.loadBase(force)
      status.value = att.baseStatus === 'ready' ? 'ready' : att.baseStatus === 'denied' ? 'denied' : 'error'
      if (status.value === 'ready' && isOwner.value && writeOn.value) await backfill()
      return
    }
    try {
      const p = await store.value.get<Record<string, unknown>>('Public Holidays', 'holidays')
      shared.value = !!p
      workerRaw.value = { holidays: p && Array.isArray(p.holidays) ? p.holidays : [] }
      status.value = 'ready'
    } catch (e) {
      status.value = isDenied(e) ? 'denied' : 'error'
    }
  }

  /** Write the shared copy from the list. Owners only. Never throws: false when the rules do not allow it (yet). */
  async function writeShared(list: H.Holiday[], by: string, now: number): Promise<boolean> {
    try {
      await store.value.setStaff('Public Holidays', 'holidays', { holidays: list, updatedAt: now, updatedBy: by })
      return true
    } catch {
      return false
    }
  }
  /** An owner opened the screen: make the shared copy match the policy list (missing, or different because the main app saved the list). */
  async function backfill() {
    try {
      const have = await store.value.get<Record<string, unknown>>('Public Holidays', 'holidays')
      if (have ? JSON.stringify(have.holidays) === JSON.stringify(list.value) : !list.value.length) return // equal already, or nothing to share yet
    } catch {
      return // the rules for the copy are not published yet: nothing to do
    }
    await writeShared(list.value, session.name.value, Date.now())
  }

  /** Ask the package for a year and build a draft with the saved rows of that year kept. Never writes. */
  async function suggest(year: string): Promise<H.Draft> {
    return H.startDraft(year, list.value, await H.suggestHolidays(year, today.value))
  }

  /** hshiftSaveHolidays + _persistPolicyChange. */
  async function save(draft: H.Draft, reason: string): Promise<Done> {
    if (!isOwner.value) return fail('Owners only.')
    if (!writeOn.value) return fail('Saving holidays here needs the switch turned on first (VITE_HOLIDAYS_WRITE). Nothing was changed. Change them in GRVY Ops, Policy Engine, for now.')
    const plan = H.planSave(list.value, draft, today.value)
    if (!plan.ok) return fail(plan.errors[0])
    if (!plan.changed) return { ok: true, message: 'No change.' }
    if (!reason || !reason.trim()) return fail('Write the reason. It is kept in the policy log.')
    const now = Date.now()
    const by = session.name.value
    try {
      await store.value.updateStaff('Policy', 'main', { holidays: plan.newList, lastUpdatedBy: by, lastUpdatedAt: now })
    } catch (e) {
      return fail(isDenied(e) ? 'Not saved: the rules do not allow it (only Afnan and Ammar can change policy).' : 'Not saved: ' + ((e as Error).message || 'try again'))
    }
    const mirrored = await writeShared(plan.newList, by, now)
    const affected = att.people.filter(isActiveEmployee).length
    // The one shared in-memory policy now holds the new list; the leave store re-reads on its next load.
    att.rawPolicy = { ...att.rawPolicy, holidays: plan.newList, lastUpdatedBy: by, lastUpdatedAt: now }
    att.cache.clear()
    useLeaveStore().status = 'idle'
    try {
      const logId = await store.value.addStaff('Policy Change Log', (id) => ({ id, policyKey: 'holidays', oldValue: plan.oldList, newValue: plan.newList, changedBy: by, changedAt: now, reason: reason.trim(), affectedEmployees: affected, notificationsSent: [] }))
      await store.value.addStaff('Notification', (id) => ({ id, type: 'policy_change', title: 'Policy updated', message: `${plan.summary}. ${reason.trim()}`.trim(), forUser: '', forRole: 'all', relatedTo: logId, createdAt: now, readBy: [], priority: 'normal', actionRequired: false, actionUrl: '' }))
    } catch (e) {
      return { ok: true, message: 'Holidays saved, but the policy log or the notification could not be written (' + ((e as Error).message || 'refused') + '). Tell Afnan.' }
    }
    if (!mirrored) return { ok: true, message: 'Holidays saved. Workers cannot see the list until the worker-read rules are published; open Holidays again after that.' }
    return { ok: true, message: 'Holidays saved. Everyone is told.' }
  }
  return { status, shared, isStaff, isOwner, writeOn, list, templatesOn, today, next, load, suggest, save }
})
