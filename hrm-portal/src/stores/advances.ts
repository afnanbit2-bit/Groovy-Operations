// Advances, the owner/manager side (Phase 6): approve, reject, mark paid, clear active advances, new request. Mirrors js/hrm.js 4431-4760 step for step; every write runs only with
// VITE_ADVANCES_WRITE (default ON, =off turns it off; the gate refuses it too). The worker's own request/list is stores/requests.ts (Phase 2, `selfService`).
//   approve   ONE transaction: re-read the request (must still be pending) and the employee, update the request, add the amount to the balance it just read
//   reject    ONE transaction: re-read the request (must still be pending), update it
//   paid      ONE transaction: re-read the request (must still be approved), status paid, paidOn today, paidBy
//   clear     owners only, reason + typing CLEAR, in chunks of 500, each chunk ONE transaction of updates; stops at the first refused chunk
//   edit      owners and Mustafa, ONE transaction: a pending request (amount, plan, reason, notes); after approval only plan, reason, notes; never a rejected or repaid one
//   new       owners are auto-approved and the balance moves in the same transaction; a manager's request is pending and the owners and Mustafa are told
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import { autoId } from '@/data/scope'
import { todayKarachi } from '@/logic/leave'
import * as A from '@/logic/advances'
import { fail, ok, refused, useActor, logActivity, notify, money, later, usePending, optimistic } from './p6'
import { useEmployeesStore } from './employees'
import type { Done } from './leave'

export const useAdvancesStore = defineStore('advances', () => {
  const store = useStore()
  const who = useActor()
  const emps = useEmployeesStore()
  const status = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const rows = ref<A.AdvRow[]>([])
  const busy = ref(false)
  /** rows with a write in flight (reject / mark paid): that row only is disabled, never the whole list */
  const pendingIds = usePending()
  const writeOn = computed(() => who.on('advancesWrite'))
  const canApprove = computed(() => who.isStaff.value && !who.readOnly.value && A.canApproveAdvance(who.u.value, who.codes.value))
  const canClear = computed(() => who.isStaff.value && !who.readOnly.value && A.canAutoApprove(who.u.value, who.codes.value))
  /** `today` is re-read on every load (and the writes below call todayKarachi() at the moment they run), so a page left open across midnight never judges by yesterday */
  const dayTick = ref(0)
  const today = computed(() => (dayTick.value, todayKarachi()))

  async function load(force = false) {
    if (!force && status.value === 'ready') return
    status.value = 'loading'
    dayTick.value++
    try {
      await emps.load(force)
      rows.value = (await store.value.listRaw<A.AdvRow>('Advance Request', {}, { fresh: true })).sort((a, b) => (b.requestedAt || 0) - (a.requestedAt || 0))
      status.value = emps.status === 'ready' ? 'ready' : emps.status === 'denied' ? 'denied' : 'error'
    } catch (e) {
      status.value = isDenied(e) ? 'denied' : 'error'
    }
  }
  const pending = computed(() => rows.value.filter((a) => a.status === 'pending'))
  const activeTotal = computed(() => A.activeAdvancesTotal(emps.rows))
  const activeRows = computed(() => A.advanceRows(emps.rows))
  const approvedThisMonth = computed(() => rows.value.filter((a) => a.status === 'approved' && A.advanceMonthBucket(a.approvedAt) === today.value.slice(0, 7)).length)
  const clearedYtd = computed(() =>
    rows.value.filter((a) => a.status === 'paid' && A.advanceMonthBucket(a.paidOn ? new Date(a.paidOn).getTime() : a.approvedAt).startsWith(today.value.slice(0, 4))).reduce((s, a) => s + (a.amount || 0), 0),
  )
  const guard = (needs: boolean, owners = false): Done | null => {
    if (!who.isStaff.value || (owners ? !canClear.value : !canApprove.value)) return fail(owners ? 'Owners only.' : 'Not allowed: advance approvals are for HR.')
    if (!writeOn.value) return fail('This needs the switch turned on first (VITE_ADVANCES_WRITE). Nothing was changed. Use GRVY Ops, HRM, Advances, for now.')
    void needs
    return null
  }
  function patchLocal(id: string, p: Partial<A.AdvRow>) {
    rows.value = rows.value.map((a) => (a._id === id ? { ...a, ...p } : a))
  }

  /** `decided` = what HR decided for a worker's request: the amount (the worker only gave a wish) and an optional note the worker reads. A request that already carries an amount (older ones, staff entries) keeps it when none is given. */
  async function approve(id: string, via: string, planIn?: unknown, decided?: { amount?: unknown; note?: string }): Promise<Done> {
    const g = guard(true)
    if (g) return g
    const a = rows.value.find((x) => x._id === id)
    if (!a || a.status !== 'pending') return fail('That request is not pending.')
    if (!via.trim()) return fail('Write how it is paid (cash, bank or easypaisa).')
    // the split is chosen here, by an owner or manager (a worker's request always arrives as plan 1); not chosen = the request keeps the plan it has
    const plan = planIn === undefined ? undefined : A.planChoice(planIn)
    if (plan === null) return fail('Pick a repayment plan.')
    const dec = A.decisionExtras(a.amount, decided)
    if (!dec.ok) return fail(dec.error)
    busy.value = true
    try {
      const update = { ...A.approvePatch(via, who.actor.value, Date.now(), plan), ...dec.patch }
      const res = await store.value.transactStaff(async (tx) => {
        const r = await tx.get('Advance Request', id)
        if (!r) throw new Error('This advance request no longer exists. Reload the page.')
        if (r.status !== 'pending') throw new Error(`This request was already ${r.status || 'handled'}${r.approvedBy ? ' by ' + r.approvedBy : ''}. Nothing was changed. Reload the page.`)
        let newBal: number | null = null
        if (a.employeeId) {
          const e = await tx.get('Employee Record', a.employeeId)
          if (!e) throw new Error('The employee record for this request no longer exists. Nothing was changed.')
          newBal = A.approveBalance(e.advanceBalance, update.amount ?? r.amount)
          tx.update('Advance Request', id, update)
          tx.update('Employee Record', a.employeeId, { advanceBalance: newBal, updatedAt: Date.now() })
        } else tx.update('Advance Request', id, update)
        return { newBal }
      })
      patchLocal(id, update as Partial<A.AdvRow>)
      if (res.newBal != null) emps.rows = emps.rows.map((e) => (e._id === a.employeeId ? { ...e, advanceBalance: res.newBal as number } : e))
      const emp = emps.byId(a.employeeId)
      later(notify({ type: 'advance_approved', title: 'Advance approved', message: `${money(update.amount ?? a.amount)} approved. Will be deducted from your next payroll.`, forUser: emp?.username, relatedTo: id }), logActivity('Advance approved', `${a.employeeName} · ${money(update.amount ?? a.amount)} via ${via}`, who.actor.value, who.session.title.value))
      return ok('Advance approved.')
    } catch (e) {
      return refused(e, 'Approve failed')
    } finally {
      busy.value = false
    }
  }
  async function reject(id: string, reason: string): Promise<Done> {
    const g = guard(true)
    if (g) return g
    const a = rows.value.find((x) => x._id === id)
    if (!a || a.status !== 'pending') return fail('That request is not pending.')
    if (!reason.trim()) return fail('A reason is required.')
    const update = A.rejectPatch(reason, who.actor.value, Date.now())
    const snap = { ...a }
    return optimistic({
      pending: pendingIds, key: id, ok: 'Advance rejected.', failWhat: 'Reject failed',
      apply: () => patchLocal(id, update),
      rollback: () => rows.value = rows.value.map((x) => (x._id === id ? snap : x)),
      write: () => store.value.transactStaff(async (tx) => {
        const r = await tx.get('Advance Request', id)
        if (!r) throw new Error('This advance request no longer exists. Reload the page.')
        if (r.status !== 'pending') throw new Error(`Already decided (${r.status || 'handled'}${r.approvedBy ? ' by ' + r.approvedBy : ''}), nothing was changed. Reload the page.`)
        tx.update('Advance Request', id, update)
      }),
      after: () => {
        const emp = emps.byId(a.employeeId)
        later(notify({ type: 'advance_rejected', title: 'Advance rejected', message: `Your advance request${A.advAsked(a) ? ' for ' + money(A.advAsked(a)) : ''} was not approved. Reason: ${reason.trim()}`, forUser: emp?.username, relatedTo: id, priority: 'high' }),
          logActivity('Advance rejected', `${a.employeeName} · ${money(A.advAsked(a))} · ${reason.trim()}`, who.actor.value, who.session.title.value))
      },
    })
  }
  async function markPaid(id: string): Promise<Done> {
    const g = guard(true)
    if (g) return g
    const a = rows.value.find((x) => x._id === id)
    if (!a || a.status !== 'approved') return fail('Only an approved advance can be marked paid.')
    const update = A.paidPatch(todayKarachi(), who.actor.value)
    const snap = { ...a }
    return optimistic({
      pending: pendingIds, key: id, ok: 'Marked paid.', failWhat: 'Mark paid failed',
      apply: () => patchLocal(id, update),
      rollback: () => rows.value = rows.value.map((x) => (x._id === id ? snap : x)),
      write: () => store.value.transactStaff(async (tx) => {
        const r = await tx.get('Advance Request', id)
        if (!r) throw new Error('This advance request no longer exists. Reload the page.')
        if (r.status !== 'approved') throw new Error(`Already decided (${r.status || 'handled'}), only an approved advance can be marked paid. Nothing was changed. Reload the page.`)
        tx.update('Advance Request', id, update)
      }),
      after: () => later(logActivity('Advance paid', `${a.employeeName} · ${money(a.amount)}`, who.actor.value, who.session.title.value)),
    })
  }
  /** Edit (owners and Mustafa). ONE transaction: the request is re-read and judged again there, so what may change is decided on the LIVE record (a request approved or repaid
   *  meanwhile is not rewritten). A pending request has moved no money, so no balance is touched; after approval the amount is locked (logic/advances.ts advEditKind). */
  const editKind = (a: A.AdvRow) => A.advEditKind(a)
  async function edit(id: string, input: A.AdvEditInput): Promise<Done> {
    const g = guard(true)
    if (g) return g
    const a = rows.value.find((x) => x._id === id)
    if (!a) return fail('That request no longer exists. Reload the page.')
    const pre = A.editPatch(a, input, who.actor.value, Date.now())
    if (!pre.ok) return fail(pre.error)
    busy.value = true
    try {
      const patch = await store.value.transactStaff(async (tx) => {
        const r = await tx.get('Advance Request', id)
        if (!r) throw new Error('This advance request no longer exists. Reload the page.')
        const live = A.editPatch(r as unknown as A.AdvRow, input, who.actor.value, Date.now())
        if (!live.ok) throw new Error(live.error + ' Reload the page.')
        if (live.kind !== pre.kind) throw new Error(`This request is now ${r.status}. Nothing was changed. Reload the page.`)
        tx.update('Advance Request', id, live.patch)
        return live.patch
      })
      patchLocal(id, patch as Partial<A.AdvRow>)
      const was = [patch.amount !== undefined ? `${money(a.amount)} → ${money(patch.amount)}` : '', patch.monthDeductionPlan !== undefined ? `plan ${a.monthDeductionPlan || 1} → ${patch.monthDeductionPlan}` : '', patch.reason !== undefined ? 'reason' : '', patch.notes !== undefined ? 'notes' : ''].filter(Boolean).join(' · ')
      later(logActivity('Advance edited', `${a.employeeName} · ${a.status} · ${was}`, who.actor.value, who.session.title.value))
      return ok('Advance updated.')
    } catch (e) {
      return refused(e, 'Not saved')
    } finally {
      busy.value = false
    }
  }
  /** `shown` = {n,total} the dialog showed when it opened: the figure the owner agreed to must be the figure cleared. */
  async function clearActive(reasonRaw: string, word: string, shown: { n: number; total: number }): Promise<Done> {
    const g = guard(true, true)
    if (g) return g
    const c = A.clearCheck(reasonRaw, word)
    if (!c.ok) return fail(c.error)
    const list = activeRows.value
    if (!list.length) return fail('There are no active advances to clear.')
    if (shown.n !== list.length || shown.total !== activeTotal.value) return fail('The advances changed since that window opened. Open it again to see the current figures.')
    busy.value = true
    const now = Date.now()
    let done = 0
    let doneTotal = 0
    let skipped = 0
    let failure: Error | null = null
    try {
      for (let i = 0; i < list.length; i += A.CLEAR_BATCH) {
        const chunk = list.slice(i, i + A.CLEAR_BATCH)
        let staged: Array<{ id: string; amount: number }> = []
        try {
          // each employee is re-read INSIDE the transaction: the patch and the logged amount come from the live balance, never from the list on screen
          staged = await store.value.transactStaff(async (tx) => {
            const out: Array<{ id: string; amount: number }> = []
            const writes: Array<{ id: string; patch: Record<string, unknown> }> = []
            for (const e of chunk) {
              const live = await tx.get('Employee Record', e._id)
              if (!live) continue
              const cp = A.clearPatch({ ...(live as unknown as A.AdvEmp), _id: e._id }, who.actor.value, c.reason, now)
              if (!(cp.amount > 0)) continue
              out.push({ id: e._id, amount: cp.amount })
              writes.push({ id: e._id, patch: cp.patch })
            }
            for (const w of writes) tx.update('Employee Record', w.id, w.patch)
            return out
          })
        } catch (err) {
          failure = err as Error
          break
        }
        const ids = new Set(staged.map((s) => s.id))
        emps.rows = emps.rows.map((e) => (ids.has(e._id) ? { ...e, advanceBalance: 0, updatedAt: now } : e))
        done += staged.length
        doneTotal += staged.reduce((s, x) => s + x.amount, 0)
        skipped += chunk.length - staged.length
      }
      if (done > 0) later(logActivity('Advances cleared', `${done} employee record${done === 1 ? '' : 's'} · ${money(doneTotal)}${failure ? ` · PARTIAL, ${list.length - done - skipped} not cleared` : ''} · ${c.reason}`, who.actor.value, who.session.title.value))
      if (failure) return fail(done ? `Stopped: cleared ${done} of ${list.length} records (${money(doneTotal)} of ${money(shown.total)}); a batch was refused (${failure.message}). Open it again to clear the rest.` : `Nothing was cleared: ${failure.message}`)
      return ok(`Cleared ${done} employee record${done === 1 ? '' : 's'} · ${money(doneTotal)}.`)
    } finally {
      busy.value = false
    }
  }
  /** advSubmitRequest. The owners' own entry is approved on the spot and the balance moves in the SAME transaction. */
  async function create(input: A.NewAdvanceInput): Promise<Done> {
    if (!who.isStaff.value) return fail('Owners and managers only.')
    if (!writeOn.value) return fail('This needs the switch turned on first (VITE_ADVANCES_WRITE). Nothing was changed. Use GRVY Ops, HRM, Advances, for now.')
    const emp = emps.byId(input.employeeId)
    const id = autoId()
    const b = A.buildRequest(emp, input, { ...who.actor.value, codes: who.codes.value }, Date.now(), id)
    if (!b.ok) return fail(b.error)
    busy.value = true
    try {
      const newBal = await store.value.transactStaff(async (tx) => {
        // the document id is the doc key, not a stored field (`id` is not registered for Advance Request)
        const { id: _id, ...data } = b.data as unknown as Record<string, unknown>
        // Firestore refuses a read once a write is staged ("all reads before all writes"), so the person is read FIRST. With the set first, an owner's
        // on-the-spot approval failed on every try in the live app (21 Dec 2026); the in-memory adapter now refuses that order too.
        const e = b.autoApprove ? await tx.get('Employee Record', input.employeeId) : null
        if (b.autoApprove && !e) throw new Error('The employee record no longer exists.')
        tx.set('Advance Request', id, data)
        if (!e) return null
        const bal = A.approveBalance(e.advanceBalance, b.data.amount)
        tx.update('Employee Record', input.employeeId, { advanceBalance: bal, updatedAt: Date.now() })
        return bal
      })
      rows.value = [{ ...(b.data as A.AdvRow), _id: id }, ...rows.value]
      if (newBal != null) emps.rows = emps.rows.map((e) => (e._id === input.employeeId ? { ...e, advanceBalance: newBal } : e))
      later(logActivity(b.autoApprove ? 'Advance auto-approved' : 'Advance requested', `${emp?.name} · ${money(b.data.amount)}`, who.actor.value, who.session.title.value))
      if (!b.autoApprove) {
        const msg = { type: 'advance_request', title: `Advance request: ${emp?.name}`, message: `${who.name.value} requested ${money(b.data.amount)} for ${b.data.reason}.`, relatedTo: id, priority: 'high', actionRequired: true, actionUrl: 'hrm-advances' }
        later(notify({ ...msg, forRole: 'owner' }))
        if (who.u.value !== 'mustafa') later(notify({ ...msg, forUser: 'mustafa' }))
      } else later(notify({ type: 'advance_approved', title: 'Advance approved', message: `${money(b.data.amount)} approved. Will be deducted from your next payroll.`, forUser: emp?.username, relatedTo: id }))
      return ok(b.autoApprove ? 'Advance approved.' : 'Request sent to owners.')
    } catch (e) {
      return refused(e, 'Submit failed')
    } finally {
      busy.value = false
    }
  }
  return { status, rows, busy, pendingIds, writeOn, canApprove, canClear, today, pending, activeTotal, activeRows, approvedThisMonth, clearedYtd, load, approve, reject, markPaid, clearActive, create, edit, editKind }
})
