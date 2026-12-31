// Holidays (Phase 4). ONE list: hrm_policies/main.holidays, the same field the leave maths (stores/leave.ts holidayOf) and the attendance maths (stores/attendance.ts,
// logic/attendance.ts via shiftPolicy) read. For an owner/manager the policy comes from the attendance store's `rawPolicy` (so there is no second in-memory copy);
// a worker cannot read it (hrm_policies is isOM read), so a worker reads a small copy, hrm_public/holidays {holidays, updatedAt, updatedBy}, which every signed-in login may read once the
// worker-read rules patch is published; until then the worker sees the honest "needs rules" state. Owners write the copy right after the policy save and backfill it when they open the
// screen and it is missing or different (the main app's Policy Engine does not write it). A copy that fails to write never undoes the policy save.
// SAVE mirrors the main app's hshiftSaveHolidays -> _persistPolicyChange('holidays', ...) step for step and runs only with VITE_HOLIDAYS_WRITE (default ON, =off turns it off; the gate
// refuses it too). Owners only (afnan/ammar: firestore.rules hrm_policies update isOwner, js/hrm-shifts.js _canEditPolicy):
//   1. update hrm_policies/main  { holidays: [{date,name,status?}], lastUpdatedBy, lastUpdatedAt }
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
import { useEmployeesStore } from './employees'
import { LEAVE_MIRROR_DOC, leaveMirrorOf, leaveMirrorSame } from '@/logic/leaveMirror'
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
  const isOwner = computed(() => isStaff.value && !session.isQa.value && ((POLICY_EDITORS as readonly string[]).includes(att.actingAs) || session.has('own')))
  const writeOn = computed(() => featureOn('holidaysWrite', { dev: session.isDev.value, readOnly: session.isQa.value }))
  const rawPolicy = computed(() => (isStaff.value ? att.rawPolicy : workerRaw.value))
  /** The list as the main app reads it. */
  const list = computed(() => H.storedList(rawPolicy.value))
  /** Holidays only count while department shift templates are in force (hshiftActiveOn): say so on the screen when they are not. */
  const templatesOn = computed(() => !!(rawPolicy.value as any).shiftTemplatesActive)
  const today = computed(() => (isStaff.value ? att.today : todayKarachi()))
  const next = computed(() => H.nextHoliday(list.value, today.value))
  /** The expected dates HR and the owners are asked to confirm now, until somebody does. A worker is never asked. */
  const due = computed(() => (isStaff.value ? H.holidaysDue(rawPolicy.value.holidays, today.value) : []))
  interface LogRow { _id?: string; policyKey?: string; oldValue?: unknown; newValue?: unknown; changedBy?: string; changedAt?: number; reason?: string }
  /** The holiday rows of the policy log, newest first. null = not read, or this login may not. */
  const log = ref<LogRow[] | null>(null)
  async function loadLog() {
    if (!isStaff.value) return
    try {
      log.value = (await store.value.listRaw<LogRow>('Policy Change Log', {}, { fresh: true })).filter((r) => r.policyKey === 'holidays').sort((a, b) => (b.changedAt || 0) - (a.changedAt || 0))
    } catch {
      log.value = null
    }
  }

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
  /** The workers' copy of the leave rules carries the holiday dates too (hrm_policy_public/leave). Brought up to date only where it already exists. Never throws. */
  async function refreshLeaveCopy(policy: Record<string, unknown>, now: number) {
    try {
      const have = await store.value.getRaw<Record<string, unknown>>('Policy Public', LEAVE_MIRROR_DOC)
      if (have && !leaveMirrorSame(have, policy)) await store.value.setStaff('Policy Public', LEAVE_MIRROR_DOC, leaveMirrorOf(policy, now) as unknown as Record<string, unknown>)
    } catch {
      /* the save has stood; Policy offers to bring the copy up to date */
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
    return write(plan.newList, plan.notice, plan.summary, reason.trim())
  }

  /** Confirm a saved holiday, or move it by a day. The same holiday moves; everybody is told. */
  async function mark(g: H.HolidayGroup, by: -1 | 0 | 1, status: H.HolidayStatus): Promise<Done> {
    if (!isOwner.value) return fail('Owners only.')
    if (!writeOn.value) return fail('Saving holidays is switched off here. Nothing was changed.')
    const m = H.markHoliday(list.value, g, by, status)
    if (!m.ok) return fail(m.error)
    const notice = H.holidayNotice(list.value, m.newList)
    if (!notice) return { ok: true, message: 'No change.' }
    const ur = (H.URDU_NAMES[g.name] || g.name) + ': ' + (status === 'expected' ? H.EXPECTED_UR : H.CONFIRMED_LONG_UR)
    return write(m.newList, notice, notice, 'Moon sighting', ur)
  }

  async function write(newList: H.Holiday[], notice: string | null, summary: string, reason: string, extra = ''): Promise<Done> {
    const now = Date.now()
    const by = session.name.value
    const oldList = list.value
    try {
      // Somebody else may have saved since this page read the list: writing over it would undo their change.
      const have = await store.value.getRaw<Record<string, unknown>>('Policy', 'main')
      if (JSON.stringify(H.storedList(have)) !== JSON.stringify(oldList)) {
        att.rawPolicy = { ...att.rawPolicy, holidays: have?.holidays }
        return fail('Not saved: the holidays were changed by someone else just now. Look at the list and try again.')
      }
      await store.value.updateStaff('Policy', 'main', { holidays: newList, lastUpdatedBy: by, lastUpdatedAt: now })
    } catch (e) {
      return fail(isDenied(e) ? 'Not saved: the rules do not allow it (only Afnan and Ammar can change policy).' : 'Not saved: ' + ((e as Error).message || 'try again'))
    }
    const mirrored = await writeShared(newList, by, now)
    await refreshLeaveCopy({ ...(att.rawPolicy as Record<string, unknown>), holidays: newList }, now)
    const affected = att.people.filter(isActiveEmployee).length
    // The one shared in-memory policy now holds the new list; the leave store re-reads on its next load.
    att.rawPolicy = { ...att.rawPolicy, holidays: newList, lastUpdatedBy: by, lastUpdatedAt: now }
    const emps = useEmployeesStore()
    if (emps.policy) emps.policy = { ...emps.policy, holidays: newList }
    att.cache.clear()
    useLeaveStore().status = 'idle'
    try {
      const logId = await store.value.addStaff('Policy Change Log', (id) => ({ id, policyKey: 'holidays', oldValue: oldList, newValue: newList, changedBy: by, changedAt: now, reason, affectedEmployees: affected, notificationsSent: [] }))
      // notice '': only expected dates were added, and workers are told when a date is confirmed or moved
      if (notice !== '') await store.value.addStaff('Notification', (id) => ({ id, type: 'policy_change', title: notice ? 'Holidays' : 'Policy updated', message: `${notice || summary}. ${extra || reason}`.trim(), forUser: '', forRole: 'all', relatedTo: logId, createdAt: now, readBy: [], priority: 'normal', actionRequired: false, actionUrl: '' }))
    } catch (e) {
      return { ok: true, message: 'Holidays saved, but the policy log or the notification could not be written (' + ((e as Error).message || 'refused') + '). Tell Afnan.' }
    }
    if (!mirrored) return { ok: true, message: 'Holidays saved. Workers cannot see the list until the worker-read rules are published; open Holidays again after that.' }
    if (log.value) void loadLog()
    return { ok: true, message: notice === '' ? 'Holidays saved. Workers are told once a date is confirmed or moved.' : extra ? summary + '. Everyone is told.' : 'Holidays saved. Everyone is told.' }
  }
  return { status, shared, isStaff, isOwner, writeOn, list, templatesOn, today, next, due, log, loadLog, load, suggest, save, mark }
})
