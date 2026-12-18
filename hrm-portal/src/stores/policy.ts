// Policy Engine (Phase 6): the typed policy cards (js/hrm.js POLICY_DEFS), the settlement gratuity table, and the change log. Owners only (afnan, ammar) change anything; the manager sees it read only.
// SAVE mirrors _persistPolicyChange: ONE key per save, as a single-key patch (never the whole document, so a field this screen does not know is never touched: PR #105),
//   1. update hrm_policies/main { [key], lastUpdatedBy, lastUpdatedAt }
//   2. add    policy_change_log { id, policyKey, oldValue, newValue, changedBy, changedAt, reason, affectedEmployees, notificationsSent }
//   3. add    hrm_notifications { type 'policy_change', title 'Policy updated', forRole 'all', relatedTo (the log id) }
//   4. add    activity 'Policy changed'
// Runs only with VITE_POLICY_WRITE (default ON, =off turns it off; the gate refuses it too). NOT here (they stay in GRVY Ops, DECISIONS.md P6-6): the grade bands, the loan table and rules, the deduction order,
// the staff discount ladder and the re-grade apply (one 400-row transaction). They are shown read only below the cards.
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import { POLICY_DEFS, policyParse } from '@/logic/policy'
import { hexitGratuityParse, hexitPolicy } from '@/logic/exits'
import { ppolPolicy } from '@/logic/ppol'
import { fail, ok, refused, useActor, logActivity, notify } from './p6'
import { useEmployeesStore } from './employees'
import type { Done } from './leave'
import { isActiveEmployee } from '@/logic/active'

export interface LogRow { _id: string; policyKey: string; oldValue: unknown; newValue: unknown; changedBy: string; changedAt: number; reason: string; affectedEmployees: number }
export type PolicyDef = (typeof POLICY_DEFS)[number]

export const useDefsStore = defineStore('policy', () => {
  const store = useStore()
  const who = useActor()
  const emps = useEmployeesStore()
  const status = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const doc = ref<Record<string, unknown>>({})
  const log = ref<LogRow[]>([])
  const busy = ref(false)
  const writeOn = computed(() => who.on('policyWrite'))
  const isOwner = computed(() => who.isOwner.value && !who.readOnly.value)
  const isStaff = computed(() => who.isStaff.value)
  const norm = computed(() => ppolPolicy(doc.value))

  async function load(force = false) {
    if (!force && status.value === 'ready') return
    status.value = 'loading'
    try {
      await emps.load(force)
      doc.value = (await store.value.getRaw<Record<string, unknown>>('Policy', 'main')) || {}
      log.value = (await store.value.listRaw<LogRow>('Policy Change Log', {}, { fresh: true })).sort((a, b) => (b.changedAt || 0) - (a.changedAt || 0))
      status.value = 'ready'
    } catch (e) {
      status.value = isDenied(e) ? 'denied' : 'error'
    }
  }
  /** _policyValue: the stored value, else the definition's default. */
  const valueOf = (key: string): unknown => {
    if (doc.value[key] !== undefined) return doc.value[key]
    const d = POLICY_DEFS.find((x: PolicyDef) => x.key === key)
    return d ? d.def : ''
  }
  /** The stored gratuity table as the exit module reads it ([] = no gratuity, also when a row is bad: see `gratuityBad`). */
  const gratuityRows = computed(() => hexitPolicy(doc.value).gratuity as Array<{ minYears: number; daysPerYear: number }>)
  const gratuityBad = computed(() => hexitPolicy(doc.value).invalid.includes('gratuityRule'))

  /** _persistPolicyChange. Returns the first failure that matters; a failed log or notice after the save is reported but the save stands. */
  async function persist(key: string, oldValue: unknown, newValue: unknown, reason: string, summary = ''): Promise<Done> {
    const now = Date.now()
    const by = who.name.value
    const affected = emps.rows.filter(isActiveEmployee).length
    try {
      await store.value.updateStaff('Policy', 'main', { [key]: newValue, lastUpdatedBy: by, lastUpdatedAt: now })
    } catch (e) {
      return refused(e, 'Save failed')
    }
    doc.value = { ...doc.value, [key]: newValue, lastUpdatedBy: by, lastUpdatedAt: now }
    try {
      const logId = await store.value.addStaff('Policy Change Log', (id) => ({ id, policyKey: key, oldValue, newValue, changedBy: by, changedAt: now, reason: reason || '', affectedEmployees: affected, notificationsSent: [] }))
      log.value = [{ _id: logId, policyKey: key, oldValue, newValue, changedBy: by, changedAt: now, reason, affectedEmployees: affected }, ...log.value]
      await notify({ type: 'policy_change', title: 'Policy updated', message: (summary ? `${summary}. ${reason || ''}` : `${key} changed from ${JSON.stringify(oldValue)} to ${JSON.stringify(newValue)}. ${reason || ''}`).trim(), forRole: 'all', relatedTo: logId })
      await logActivity('Policy changed', summary ? `${key}: ${summary}` : `${key}: ${JSON.stringify(oldValue)} to ${JSON.stringify(newValue)}`, who.actor.value, who.session.title.value)
    } catch (e) {
      return { ok: true, message: 'Saved, but the policy log or the notice could not be written (' + ((e as Error).message || 'refused') + '). Tell Afnan.' }
    }
    return ok('Policy saved.')
  }
  const guard = (): Done | null => {
    if (!isOwner.value) return fail('Owners only.')
    if (!writeOn.value) return fail('Saving here needs the switch turned on first (VITE_POLICY_WRITE). Nothing was changed. Change it in GRVY Ops, Policy Engine, for now.')
    return null
  }
  /** window.policySave(key): parse, compare, reason, persist. */
  async function saveCard(key: string, raw: unknown, reason: string): Promise<Done> {
    const g = guard()
    if (g) return g
    const def = POLICY_DEFS.find((d: PolicyDef) => d.key === key)
    if (!def) return fail('Unknown policy.')
    const parsed = policyParse(def, raw)
    if (!parsed.ok) return fail(parsed.error || 'Not a valid value.')
    const oldVal = valueOf(key)
    if (JSON.stringify(oldVal) === JSON.stringify(parsed.value)) return ok('No change.')
    if (!reason || !reason.trim()) return fail('Reason needed. Nothing was saved.')
    busy.value = true
    try {
      return await persist(key, oldVal, parsed.value, reason.trim())
    } finally {
      busy.value = false
    }
  }
  /** The settlement gratuity table (js/hrm-exit.js 996): 'minYears,daysPerYear' rows, empty = no gratuity. */
  async function saveGratuity(text: string, reason: string): Promise<Done> {
    const g = guard()
    if (g) return g
    const pr = hexitGratuityParse(text)
    if (!pr.ok || !pr.rows) return fail(pr.error || 'The table has a bad row.')
    const newRows = pr.rows
    if (!reason || !reason.trim()) return fail('Reason needed. Nothing was saved.')
    busy.value = true
    try {
      return await persist('gratuityRule', gratuityRows.value, newRows, reason.trim(), newRows.length ? newRows.length + ' gratuity row(s)' : 'no gratuity')
    } finally {
      busy.value = false
    }
  }
  return { status, doc, log, busy, writeOn, isOwner, isStaff, norm, gratuityRows, gratuityBad, load, valueOf, saveCard, saveGratuity, persist }
})
