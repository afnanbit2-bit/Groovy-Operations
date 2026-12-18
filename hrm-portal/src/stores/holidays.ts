// Holidays (Phase 4). ONE list: hrm_policies/main.holidays, the same field the leave maths (stores/leave.ts holidayOf) and the attendance maths (stores/attendance.ts,
// logic/attendance.ts via shiftPolicy) read. For an owner/manager the policy comes from the attendance store's `rawPolicy` (so there is no second in-memory copy);
// a worker reads the document directly, which today's rules refuse (hrm_policies is isOM read), so a worker sees the honest "needs rules" state live and the
// list in the dev simulation.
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
      return
    }
    try {
      const p = await store.value.get<Record<string, unknown>>('Policy', 'main')
      const flat: Record<string, unknown> = {}
      if (p) for (const [k, v] of Object.entries(p)) if (k !== 'name') flat[k] = v
      workerRaw.value = flat
      status.value = 'ready'
    } catch (e) {
      status.value = isDenied(e) ? 'denied' : 'error'
    }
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
    return { ok: true, message: 'Holidays saved. Everyone is told.' }
  }
  return { status, isStaff, isOwner, writeOn, list, templatesOn, today, next, load, suggest, save }
})
