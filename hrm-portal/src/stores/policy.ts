// Policy Engine (Phase 6): the typed policy cards (js/hrm.js POLICY_DEFS), the settlement gratuity table, and the change log. Owners only (afnan, ammar) change anything; the manager sees it read only.
// SAVE mirrors _persistPolicyChange: ONE key per save, as a single-key patch (never the whole document, so a field this screen does not know is never touched: PR #105),
//   1. update hrm_policies/main { [key], lastUpdatedBy, lastUpdatedAt }
//   2. add    policy_change_log { id, policyKey, oldValue, newValue, changedBy, changedAt, reason, affectedEmployees, notificationsSent }
//   3. add    hrm_notifications { type 'policy_change', title 'Policy updated', forRole 'all', relatedTo (the log id) }
//   4. add    activity 'Policy changed'
// Runs only with VITE_POLICY_WRITE (default ON, =off turns it off; the gate refuses it too).
// ENGINE EDITS (logic only, no screen yet; js/policy-engine-c.js): saveEngine (loan table, loan rules, deduction order, discount ladder: ONE transaction, a log row per key, the hrm_discounts/current copy for the ladder),
// regradePreview / bandsPreview (memory only) and regradeApply (the grade bands and every affected person in ONE transaction, max 400, refused when the preview is stale, then the staff directory copy).
// Owners only, a reason required; the re-grade needs VITE_EMPLOYEES_WRITE as well because it writes employees. The pure half is logic/ppolEdit.ts.
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import { POLICY_DEFS, policyParse } from '@/logic/policy'
import { hexitGratuityParse, hexitPolicy } from '@/logic/exits'
import { ppolPolicy } from '@/logic/ppol'
import { LEAVE_MIRROR_DOC, leaveMirrorOf, leaveMirrorSame, touchesLeaveMirror } from '@/logic/leaveMirror'
import { touchesShiftMirror } from '@/logic/shiftMirror'
import { useShiftMirror } from './shiftMirror'
import {
  ppeApplyCheck, ppeBandExtras, ppeBandsFromInputs, ppeFail, ppeLogRow, ppeRegradePreview, ppeRegradeReplan, ppeRegradeTxCheck, ppeRegradeWrites, ppeSaveCheck, ppeSaveDecide, ppeSaveMessage, ppeSdEntry, ppeSdProblem, ppeSdValidId,
  type PpeFail, type PpePreview,
} from '@/logic/ppolEdit'
import { fail, ok, refused, useActor, logActivity, notify } from './p6'
import { syncLoanLimits } from './loanLimits'
import { useEmployeesStore } from './employees'
import type { Done } from './leave'
import { isActiveEmployee } from '@/logic/active'

export interface LogRow { _id: string; policyKey: string; oldValue: unknown; newValue: unknown; changedBy: string; changedAt: number; reason: string; affectedEmployees: number }
export type PolicyDef = (typeof POLICY_DEFS)[number]
/** The engine edits' answer: `code` is the legacy code (forbidden, invalid, reason, offline, busy, missing, nochange, stale, too-many, permission, unread, failed). */
export interface EngineDone extends Done { code?: string; changed?: string[]; moved?: number; bandsChanged?: boolean; synced?: number; syncFailed?: number; trigger?: string }
const refusal = (f: PpeFail): EngineDone => ({ ok: false, message: f.error, code: f.code })
/** A failure thrown inside a transaction body so the whole thing rolls back (_ppeThrow). */
class EngineStop extends Error {
  constructor(readonly fail: PpeFail) {
    super(fail.error)
  }
}
const errText = (e: unknown): string => {
  const m = String((e as Error)?.message || e || 'failed')
  return m.length > 200 ? m.slice(0, 197) + '…' : m
}
/** _ppeMap */
function mapErr(e: unknown): EngineDone {
  if (e instanceof EngineStop) return refusal(e.fail)
  if (isDenied(e)) return refusal(ppeFail('permission', 'Refused by the database rules. Only an owner may change this.'))
  return refusal(ppeFail('failed', errText(e)))
}

export const useDefsStore = defineStore('policy', () => {
  const store = useStore()
  const who = useActor()
  const emps = useEmployeesStore()
  const shiftMirror = useShiftMirror()
  const status = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const doc = ref<Record<string, unknown>>({})
  const log = ref<LogRow[]>([])
  const busy = ref(false)
  /** The worker copy of the leave rules (hrm_policy_public/leave) as stored; null = none, or this login could not read it (then `mirrorKnown` is false and nothing is claimed). */
  const mirror = ref<Record<string, unknown> | null>(null)
  const mirrorKnown = ref(false)
  /** A plain notice (not an error: the policy save stood) when the last write of the worker copy failed. */
  const mirrorNotice = ref('')
  /** The copy workers read is missing or says something else than the policy. Owners get a one-click fix on the Leave card. */
  const mirrorStale = computed(() => status.value === 'ready' && mirrorKnown.value && !leaveMirrorSame(mirror.value, doc.value))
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
      void shiftMirror.backfill(doc.value) // an owner or manager opening Policy: the worker copy of the shift rules is made or brought up to date
      log.value = (await store.value.listRaw<LogRow>('Policy Change Log', {}, { fresh: true })).sort((a, b) => (b.changedAt || 0) - (a.changedAt || 0))
      try {
        mirror.value = await store.value.getRaw<Record<string, unknown>>('Policy Public', LEAVE_MIRROR_DOC)
        mirrorKnown.value = true
      } catch {
        mirror.value = null
        mirrorKnown.value = false // rules not published yet, or no connection: nothing is claimed about the copy
      }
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
    if (touchesLeaveMirror(key)) mirrorNotice.value = ''
    const now = Date.now()
    const by = who.name.value
    const affected = emps.rows.filter(isActiveEmployee).length
    try {
      await store.value.updateStaff('Policy', 'main', { [key]: newValue, lastUpdatedBy: by, lastUpdatedAt: now })
    } catch (e) {
      return refused(e, 'Save failed')
    }
    doc.value = { ...doc.value, [key]: newValue, lastUpdatedBy: by, lastUpdatedAt: now }
    if (touchesLeaveMirror(key)) mirrorNotice.value = await writeLeaveMirror() // before the log rows: a failed log must not leave workers on the old days
    if (touchesShiftMirror(key)) await shiftMirror.write(doc.value) // the worker copy of the shift rules (hrm_public/shifts); best effort, the save has stood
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
  /** The worker-readable copy of the six leave rules (hrm_policy_public/leave), rebuilt from the policy as it is now. Best effort after a save: the real save has already stood, so a failure here is only a notice. Returns '' or the notice. */
  async function writeLeaveMirror(): Promise<string> {
    const data = leaveMirrorOf(doc.value, Date.now())
    try {
      await store.value.setStaff('Policy Public', LEAVE_MIRROR_DOC, data as unknown as Record<string, unknown>)
      mirror.value = { ...data }
      mirrorKnown.value = true
      return ''
    } catch (e) {
      return 'The policy was saved, but the copy workers read for their leave days could not be updated' + (isDenied(e) ? ' (the new rules are not published yet)' : '') + '. Workers will not see their days left until an owner updates it.'
    }
  }
  /** The one-click version for an owner: write the worker copy from the stored policy without changing any rule (the first time, and after a failed write). */
  async function syncLeaveMirror(): Promise<Done> {
    if (!isOwner.value) return fail('Owners only.')
    if (!writeOn.value) return fail('Saving here needs the switch turned on first (VITE_POLICY_WRITE). Nothing was changed.')
    mirrorNotice.value = await writeLeaveMirror()
    return mirrorNotice.value ? fail(mirrorNotice.value) : ok('Workers can now see their leave days.')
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

  // ── ENGINE EDITS ───────────────────────────────────────────────────────────────────────────────────────────────────────
  const regradeOn = computed(() => writeOn.value && who.on('employeesWrite'))
  const activeCount = () => emps.rows.filter((e) => e && e.status !== 'inactive').length
  const offline = () => typeof navigator !== 'undefined' && !!navigator && navigator.onLine === false
  const OFFLINE = 'You are offline. Nothing was saved — try again when you are connected.'
  /** The owner gate (_ppeCanEdit) and the write switch, in the legacy words. A manager, a worker and the read-only QA account all stop here, before anything is read. */
  function engineGuard(needEmployees: boolean): EngineDone | null {
    if (!isOwner.value) return refusal(ppeFail('forbidden', 'Owners only.'))
    if (!writeOn.value) return refusal(ppeFail('forbidden', 'Saving here needs the switch turned on first (VITE_POLICY_WRITE). Nothing was changed.'))
    if (needEmployees && !regradeOn.value) return refusal(ppeFail('forbidden', 'Re-grading moves people, so it also needs the employees switch turned on first (VITE_EMPLOYEES_WRITE). Nothing was changed.'))
    return null
  }
  /** ppeSavePolicy / _ppeSaveKeys: loanTable | loanRules | deductionOrder | discountLadder. `expectOld` = JSON of the normalised value the person saw; a moved policy is refused as stale. */
  async function saveEngine(entries: Array<{ key: string; value: unknown; expectOld?: string | null }>, reason: string, opts: { force?: boolean } = {}): Promise<EngineDone> {
    if (!isOwner.value) return refusal(ppeFail('forbidden', 'Owners only.'))
    const chk = ppeSaveCheck(entries, reason)
    if (!chk.ok) return refusal(chk)
    const g = engineGuard(false)
    if (g) return g
    if (offline()) return refusal(ppeFail('offline', OFFLINE))
    if (busy.value) return refusal(ppeFail('busy', 'A save is already in progress.'))
    busy.value = true
    try {
      const now = Date.now()
      const by = who.name.value
      const u = who.u.value
      const affected = activeCount()
      const res = await store.value.transactStaff(async (tx) => {
        const live = await tx.get('Policy', 'main')
        if (!live) throw new EngineStop(ppeFail('missing', 'The policy document was not found. Open the HR pages once so it is created, then try again.'))
        const d = ppeSaveDecide(chk.clean, live, !!opts.force)
        if (!d.ok) throw new EngineStop(d)
        const patch = { ...d.patch, lastUpdatedBy: by, lastUpdatedAt: now }
        tx.update('Policy', 'main', patch)
        const logs = d.written.map((w) => {
          const id = tx.newId()
          const data = ppeLogRow(id, w.key, w.old, w.value, chk.why, now, by, affected)
          tx.set('Policy Change Log', id, data)
          return { id, data }
        })
        if (d.mirrorLadder) tx.set('Discount Ladder', 'current', { ladder: d.mirrorLadder, updatedAt: now, updatedBy: u })
        return { written: d.written, patch, logs }
      })
      // committed: memory, then the bell and the activity row (each best effort; none can undo the save)
      doc.value = { ...doc.value, ...res.patch }
      if (res.written.some((w) => touchesShiftMirror(w.key))) await shiftMirror.write(doc.value)
      if (who.isOm.value && res.written.some((w) => w.key === 'loanTable' || w.key === 'loanRules')) await syncLoanLimits(store.value, emps.rows as never, doc.value, who.name.value) // what each worker may ask for (loan_limits)
      log.value = [...res.logs.map((l) => ({ ...(l.data as unknown as LogRow), _id: l.id })), ...log.value]
      for (const w of res.written) {
        await notify({ type: 'policy_change', title: 'Policy updated', message: ppeSaveMessage(w.key, w.old, w.value, chk.why), forRole: 'all', relatedTo: res.logs.find((l) => l.data.policyKey === w.key)?.id || '', priority: 'normal' })
        await logActivity('Policy changed', `${w.key}: ${JSON.stringify(w.old)} → ${JSON.stringify(w.value)}`, who.actor.value, who.session.title.value)
      }
      return { ok: true, message: 'Policy saved.', changed: res.written.map((w) => w.key) }
    } catch (e) {
      return mapErr(e)
    } finally {
      busy.value = false
    }
  }
  /** ppeSavePolicy(key, value, reason, opts). */
  const saveEngineKey = (key: string, value: unknown, reason: string, opts: { expectOld?: string | null; force?: boolean } = {}) =>
    saveEngine([{ key, value, expectOld: typeof opts.expectOld === 'string' ? opts.expectOld : null }], reason, opts)

  /** ppeRegradePreview: from memory (the policy and people this store loaded; the loans read once for the "effects" lines). Writes nothing. polNew null = judge against the stored bands (first run / manual). */
  async function regradePreview(polNew: unknown, trigger: string): Promise<(EngineDone & { preview?: PpePreview }) | { ok: true; message: ''; preview: PpePreview }> {
    if (!isOwner.value) return refusal(ppeFail('forbidden', 'Owners only.'))
    if (status.value !== 'ready') await load()
    let loans: unknown[] = []
    try { loans = await store.value.listRaw('Loan', {}) } catch { loans = [] }
    const pv = ppeRegradePreview({ emps: status.value === 'ready' ? (emps.rows as unknown[] as Record<string, unknown>[]) : null, doc: status.value === 'ready' ? doc.value : null, loans: loans as Record<string, unknown>[], loaded: status.value === 'ready' }, polNew, trigger)
    return pv.ok ? { ok: true, message: '', preview: pv } : refusal(pv)
  }
  /** window.ppeBandsPreview: the four "up to" boxes and each grade's annual % / active switch -> a preview of who moves. */
  async function bandsPreview(maxes: Record<string, unknown>, extras: Record<string, { incrementPercent: unknown; active: unknown }>) {
    if (!isOwner.value) return refusal(ppeFail('forbidden', 'Owners only.'))
    if (status.value !== 'ready') await load()
    if (status.value !== 'ready') return refusal(ppeFail('unread', 'The HR data has not loaded yet. Reload the page and try again.'))
    const ex = ppeBandExtras(extras)
    if (!ex.ok) return refusal(ex)
    const b = ppeBandsFromInputs(doc.value, { maxes, extra: ex.extra })
    if (!b.ok) return refusal(b)
    return regradePreview({ paygrades: b.paygrades }, 'bands')
  }

  /** ppeRegradeApply({plan, polNew, reason, trigger}): re-read the people (server only) and the policy, refuse a stale preview, then ONE transaction for every mover, the policy and the log rows (max 400). The staff directory follows. */
  async function regradeApply(args: { plan: unknown; polNew: unknown; reason: string; trigger: string }): Promise<EngineDone> {
    if (!isOwner.value) return refusal(ppeFail('forbidden', 'Owners only.'))
    const a = ppeApplyCheck(args)
    if (!a.ok) return refusal(a)
    const g = engineGuard(true)
    if (g) return g
    if (offline()) return refusal(ppeFail('offline', OFFLINE))
    if (busy.value) return refusal(ppeFail('busy', 'A save is already in progress.'))
    busy.value = true
    try {
      // 1. the live data from the SERVER (a list answered from this device's copy is refused by `fresh`; a transaction read is always the server's)
      let liveEmps: Array<Record<string, unknown> & { _id: string }>
      try {
        liveEmps = await store.value.listRaw('Employee Record', {}, { fresh: true })
      } catch (e) {
        if (isDenied(e)) throw e
        return refusal(ppeFail('unread', 'The people or the policy could not be read from the server (no connection, or only this device\'s copy answered). Nothing was changed.'))
      }
      const livePol = await store.value.transactStaff((tx) => tx.get('Policy', 'main'))
      if (!livePol) return refusal(ppeFail('missing', 'The policy document was not found.'))
      // 2-3. the bands must still be the ones previewed, and the re-plan on the live people must carry the previewed signature
      const rp = ppeRegradeReplan(livePol, liveEmps, a.plan, a.nu, a.trigger)
      if (!rp.ok) return refusal(rp)
      const byId: Record<string, Record<string, unknown>> = {}
      liveEmps.forEach((e) => { byId[e._id] = e })
      const now = Date.now()
      const u = who.u.value
      const by = who.name.value
      // 4. ONE transaction: re-check the policy and every person, then every write
      const w = await store.value.transactStaff(async (tx) => {
        const ps = await tx.get('Policy', 'main')
        const es = await Promise.all(rp.re.rows.map((r) => tx.get('Employee Record', r.employeeId)))
        const bad = ppeRegradeTxCheck(ps, es, rp.re, byId, a.plan)
        if (bad) throw new EngineStop(bad)
        const wr = ppeRegradeWrites(rp.re, a.nu, rp.oldPg, rp.merged, a.why, a.trigger, now, u, by, () => tx.newId())
        for (const p of wr.empPatches) tx.update('Employee Record', p.id, p.patch)
        tx.update('Policy', 'main', wr.policyPatch)
        for (const l of wr.logs) tx.set('Policy Change Log', l.id, l.data)
        return wr
      })
      // 5. committed. Memory, the staff directory, the bell and the activity row follow; none of them can undo the grades.
      doc.value = { ...doc.value, ...w.policyPatch }
      log.value = [...w.logs.map((l) => ({ ...(l.data as unknown as LogRow), _id: l.id })), ...log.value]
      for (const p of w.empPatches) {
        const row = emps.rows.find((x) => x && x._id === p.id)
        if (row) Object.assign(row, p.patch)
      }
      if (who.isOm.value && 'paygrades' in w.policyPatch) await syncLoanLimits(store.value, emps.rows as never, doc.value, who.name.value) // the grades moved: what each worker may ask for (loan_limits)
      let synced = 0
      let syncFailed = 0
      for (const p of w.empPatches) {
        try {
          const rec = { ...byId[p.id], ...p.patch }
          if (!ppeSdValidId(p.id) || ppeSdProblem(rec)) { syncFailed++; continue }
          await store.value.setStaff('Staff Directory', p.id, ppeSdEntry(p.id, rec, u, Date.now()))
          synced++
        } catch {
          syncFailed++
        }
      }
      if (a.nu) await notify({ type: 'policy_change', title: 'Policy updated', message: `paygrades changed from ${JSON.stringify(rp.oldPg)} to ${JSON.stringify(a.nu)}. ${a.why}`.trim(), forRole: 'all', relatedTo: w.logs[0].id, priority: 'normal' })
      await logActivity('Grades re-checked', `${rp.re.rows.length} moved (${a.trigger})`, who.actor.value, who.session.title.value)
      return { ok: true, message: (a.trigger === 'bands' ? 'Grade bands saved. ' : 'Grades checked. ') + (rp.re.rows.length === 1 ? '1 person moved.' : rp.re.rows.length + ' people moved.'), moved: rp.re.rows.length, bandsChanged: !!a.nu, synced, syncFailed, trigger: a.trigger }
    } catch (e) {
      return mapErr(e)
    } finally {
      busy.value = false
    }
  }
  return { status, doc, log, busy, mirror, mirrorKnown, mirrorNotice, mirrorStale, syncLeaveMirror, writeOn, regradeOn, isOwner, isStaff, norm, gratuityRows, gratuityBad, load, valueOf, saveCard, saveGratuity, persist, saveEngine, saveEngineKey, regradePreview, bandsPreview, regradeApply }
})
