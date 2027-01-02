// Shift Timings: department defaults, per-employee overrides and the settings write. READS are always allowed (hrm_policies/main is staff-readable);
// the SAVE mirrors the main app's `_persistPolicyChange('shiftTemplates', ...)` step for step and runs only with VITE_SHIFT_SETTINGS_WRITE
// (default ON, =off turns it off; the gate refuses it too). Owners only (afnan/ammar, firestore.rules isOwner).
//   1. update hrm_policies/main  { shiftTemplates (label stripped), lastUpdatedBy, lastUpdatedAt }
//   2. add   policy_change_log   { id, policyKey, oldValue, newValue, changedBy, changedAt, reason, affectedEmployees, notificationsSent }
//   3. add   hrm_notifications   { type 'policy_change', title 'Policy updated', message, forRole 'all', relatedTo (the log id), priority 'normal', ... }
// The activity-log row the main app also writes is NOT written here (the portal has no activity writer): listed in DECISIONS.md.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import { useSession } from '@/auth/session'
import { featureOn } from '@/config/flags'
import * as S from '@/logic/shifts'
import { countFromNote } from '@/logic/overtime'
import { useAttendanceStore } from './attendance'
import { useShiftMirror } from './shiftMirror'
import type { Done } from './leave'
import { isActiveEmployee } from '@/logic/active'
const fail = (message: string): Done => ({ ok: false, message })

export const useShiftsStore = defineStore('shifts', () => {
  const store = useStore()
  const session = useSession()
  const att = useAttendanceStore()
  const shiftMirror = useShiftMirror()
  const status = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const policy = computed(() => S.shiftPolicy(att.rawPolicy))
  const countFrom = computed(() => countFromNote(policy.value, att.rawPolicy))
  const isOwner = computed(() => att.isStaff && !session.isQa.value && (S.POLICY_EDITORS.includes(att.actingAs as any) || session.has('own')))
  const writeOn = computed(() => featureOn('shiftSettingsWrite', { dev: session.isDev.value, readOnly: session.isQa.value }))
  const noShift = computed(() => S.unassigned(att.people.filter(isActiveEmployee) as any, policy.value))
  const overrides = computed(() => att.people.filter((p) => isActiveEmployee(p) && (p.shiftStart || p.shiftEnd)).map((p) => ({ id: p._id, name: p.name, department: p.department, start: p.shiftStart || '', end: p.shiftEnd || '' })))
  async function load(force = false) {
    status.value = 'loading'
    await att.loadBase(force)
    status.value = att.baseStatus === 'ready' ? 'ready' : 'error'
  }
  /** Validate the form (hshiftValidateTemplates) and say what would change, without writing. */
  function plan(input: Record<string, S.TemplateInput>) {
    const parsed = S.validateTemplates(input)
    if (!parsed.ok) return { ok: false as const, errors: parsed.errors }
    const strip = (o: Record<string, S.Template>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, (({ label: _l, ...t }) => t)(v as any)]))
    const oldStore = strip(policy.value.templates as any)
    const newStore = strip(parsed.value)
    const changed = S.TEMPLATE_ORDER.filter((k) => JSON.stringify((oldStore as any)[k]) !== JSON.stringify((newStore as any)[k]))
    return { ok: true as const, oldStore, newStore, changed, summary: changed.length ? 'Shift timings changed: ' + changed.map((k) => `${S.TEMPLATE_LABELS[k]} ${S.time12((newStore as any)[k].start)} to ${S.time12((newStore as any)[k].end)}`).join('; ') : '' }
  }
  /** hshiftSaveTemplates + _persistPolicyChange. */
  async function save(input: Record<string, S.TemplateInput>, reason: string): Promise<Done> {
    if (!isOwner.value) return fail('Owners only.')
    if (!writeOn.value) return fail('Saving shift timings here needs the switch turned on first (VITE_SHIFT_SETTINGS_WRITE). Nothing was changed. Change them in GRVY Ops, Policy Engine, for now.')
    const p = plan(input)
    if (!p.ok) return fail(p.errors[0])
    if (!p.changed.length) return { ok: true, message: 'No change.' }
    if (!reason || !reason.trim()) return fail('Write the reason. It is kept in the policy log.')
    const now = Date.now()
    const by = session.name.value
    // confirm the stored value is still the one this screen showed: a save from a stale page must not overwrite someone else's change
    try {
      const cur = await store.value.get<Record<string, unknown>>('Policy', 'main')
      if (JSON.stringify((cur && cur.shiftTemplates) ?? null) !== JSON.stringify(att.rawPolicy.shiftTemplates ?? null)) {
        await att.loadBase(true)
        return fail('The shift timings were changed by someone else while this page was open. The page now shows the saved ones: look again and redo your change. Nothing was saved.')
      }
    } catch {
      return fail('Could not re-read the saved shift timings, so it cannot be checked that nobody changed them meanwhile. Nothing was saved. Try again when the connection is back.')
    }
    try {
      await store.value.updateStaff('Policy', 'main', { shiftTemplates: p.newStore, lastUpdatedBy: by, lastUpdatedAt: now })
    } catch (e) {
      return fail(isDenied(e) ? 'Not saved: the rules do not allow it (only Afnan and Ammar can change policy).' : 'Not saved: ' + ((e as Error).message || 'try again'))
    }
    await shiftMirror.write({ ...att.rawPolicy, shiftTemplates: p.newStore }) // the worker copy of the shift rules (hrm_public/shifts); best effort, the save has stood
    const affected = att.people.filter(isActiveEmployee).length
    let logId = ''
    try {
      logId = await store.value.addStaff('Policy Change Log', (id) => ({ id, policyKey: 'shiftTemplates', oldValue: p.oldStore, newValue: p.newStore, changedBy: by, changedAt: now, reason: reason.trim(), affectedEmployees: affected, notificationsSent: [] }))
      await store.value.addStaff('Notification', (id) => ({ id, type: 'policy_change', title: 'Policy updated', message: `${p.summary}. ${reason.trim()}`.trim(), forUser: '', forRole: 'all', relatedTo: logId, createdAt: now, readBy: [], priority: 'normal', actionRequired: false, actionUrl: '' }))
    } catch (e) {
      att.rawPolicy = { ...att.rawPolicy, shiftTemplates: p.newStore }
      return { ok: true, message: 'Shift timings saved, but the policy log or the notification could not be written (' + ((e as Error).message || 'refused') + '). Tell Afnan.' }
    }
    att.rawPolicy = { ...att.rawPolicy, shiftTemplates: p.newStore, lastUpdatedBy: by, lastUpdatedAt: now }
    return { ok: true, message: 'Shift timings saved. Everyone is told.' }
  }
  return { status, policy, countFrom, isOwner, writeOn, noShift, overrides, load, plan, save }
})
