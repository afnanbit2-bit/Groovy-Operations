// Payroll (Phase 7): what the Payroll screen shows and the four writes behind it. Reads: every payslip (owners and Mustafa), the legacy payroll_runs headers, the employees and the policy.
// The figures shown are the stored ones; what is due and who can be paid comes from the ported engine (logic/payroll.ts over payrollCore.ts, parity-tested). Writes are stores/payrollWriter.ts,
// each running only with VITE_PAYROLL_WRITE (default ON, =off turns it off; the gate refuses it too). See DECISIONS.md P7.
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore, useAttendanceSource } from '@/data/provider'
import { storedRow } from '@/data/registry'
import { freshSpanReader } from '@/logic/payrollDraft'
import { isDenied } from '@/data/types'
import { todayKarachi } from '@/logic/leave'
import * as P from '@/logic/payroll'
import { pc, pi, pp } from '@/logic/payAny'
import { isProvisionalJoinDate, provisionalJoinDateValue } from '@/logic/employees'
import { useActor, logActivity } from './p6'
import { useEmployeesStore } from './employees'
import { useExitsStore } from './exits'
import * as W from './payrollWriter'

type Row = Record<string, any>
export const useNowDay = () => todayKarachi()

export const usePayrollStore = defineStore('payroll', () => {
  const store = useStore()
  const who = useActor()
  const emps = useEmployeesStore()
  const status = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const slips = ref<Row[]>([])
  const legacyRuns = ref<Row[]>([])
  const busy = ref(false)
  /** `today` is re-read on every load; the writes run on todayKarachi() at the moment they run (a page left open across midnight never pays "yesterday") */
  const dayTick = ref(0)
  const today = computed(() => (dayTick.value, todayKarachi()))
  /** true when the old payroll runs could not be read: the Runs list is then missing legacy runs, and the screen says so */
  const legacyRunsFailed = ref(false)
  const writeOn = computed(() => who.on('payrollWrite'))
  /** The main app's _canViewPayroll / _canManagePayslips: afnan, ammar, mustafa. Arfat (a manager) has no payroll access there either. */
  const canView = computed(() => who.isOm.value || (who.isStaff.value && who.session.has('ppr', 'pck', 'pcl')))
  /** isPayPrep() in the rules. A checker (pck) sees payroll and does not prepare or pay it. */
  const canManage = computed(() => who.isOm.value || (who.isStaff.value && who.session.has('ppr', 'pcl')))
  const canProcess = computed(() => who.isOwner.value)
  const policy = computed(() => emps.policy as Row)

  async function load(force = false) {
    if (!canView.value) return
    if (!force && (status.value === 'ready' || status.value === 'loading')) return
    status.value = 'loading'
    dayTick.value++
    try {
      await emps.load(force)
      if (emps.status === 'denied') { status.value = 'denied'; return }
      if (emps.status !== 'ready') { status.value = 'error'; return }
      pp.setLoadedPolicies(emps.policy)
      slips.value = await store.value.listRaw<Row>('Payslip Record', {}, { fresh: true })
      legacyRunsFailed.value = false
      legacyRuns.value = await store.value.listRaw<Row>('Payroll Run', {}, { fresh: true }).catch(() => { legacyRunsFailed.value = true; return [] as Row[] })
      status.value = 'ready'
    } catch (e) {
      status.value = isDenied(e) ? 'denied' : 'error'
    }
  }
  const empRows = computed(() => emps.rows as Row[])
  const byId = (id: string) => slips.value.find((s) => s._id === id) || null
  const empOf = (id: string) => empRows.value.find((e) => e._id === id) || null
  const pol = computed(() => {
    pp.setLoadedPolicies(emps.policy)
    return pc.pcorePolicy(emps.policy)
  })
  /** js/payroll-individual.js _pindEmpFor: the employee plus whether the join date is a seeded placeholder. */
  // the placeholder join date is one value for the whole list: found once, not once per person (that was people x people)
  const forPlan = computed(() => {
    const seed = provisionalJoinDateValue(empRows.value as never)
    return empRows.value.map((e) => ({ ...e, provisional: isProvisionalJoinDate(e as never, seed, empRows.value as never) }))
  })
  const due = computed(() => P.dueRows(forPlan.value, slips.value, today.value, pol.value))
  const staff = computed(() => P.staffRows(forPlan.value, slips.value, today.value, pol.value, (r) => (pi.PIND_NOT_PAYABLE as Record<string, string>)[r] || r))
  const strip = computed(() => P.strip(forPlan.value, slips.value, today.value, pol.value))
  const runs = computed(() => P.groupRuns(slips.value, legacyRuns.value))
  const slipsOfRun = (key: string) => slips.value.filter((s) => {
    const r = P.groupRuns([s])[0]
    return r && r.key === key
  })

  const env = (): W.PayEnv => ({
    store: store.value, u: who.u.value, name: who.name.value, codes: who.codes.value, canManage: canManage.value, canProcess: who.isOwner.value, writeOn: writeOn.value,
    lists: () => ({ slips: slips.value, emps: empRows.value, policies: emps.policy as Row }),
    // js/payroll-individual.js:286 hexitPayrollGuard: a person with an exit is not paid after the last working day (Save and Recalculate; the main app checks nothing more on approve or pay)
    exitGuard: (empId, period) => useExitsStore().payrollGuard(empId, period as { periodStart: string; periodEnd: string }),
    log: (action, detail) => logActivity(action, detail, who.actor.value, who.session.title.value),
    // Save, recalculate and the stale check read the attendance fresh from the read-only feed (never a cached day).
    readSpan: freshSpanReader({
      source: () => useAttendanceSource(), listRange: (d, f, a, b) => store.value.listRange<Row>(d, f, a, b), people: () => empRows.value, rawPolicies: () => emps.policy as Row,
      today: () => todayKarachi(), stored: (d, r) => storedRow(d, r) as Row, listAll: (d) => store.value.list<Row>(d),
    }),
  })
  const putSlip = (id: string, row: Row) => { slips.value = slips.value.some((s) => s._id === id) ? slips.value.map((s) => (s._id === id ? row : s)) : [row, ...slips.value] }
  /** One read per slip, all at once (the ids of a bulk pay used to be read one after the other). */
  async function refreshSlips(ids: string[]) {
    const rows = await Promise.all(ids.map((id) => store.value.getRaw<Row>('Payslip Record', id).catch(() => null)))
    rows.forEach((fresh, i) => { if (fresh) putSlip(ids[i], fresh) })
  }
  /** The employees (balances moved by a pay), the policy and the logins: a full collection read. Never on the critical path: the answer of a write does not wait for it. */
  const reloadPeople = () => void emps.load(true).catch(() => {})
  async function wrap<T extends { ok: boolean }>(ids: string[], run: () => Promise<T>): Promise<T> {
    busy.value = true
    try {
      const r = await run()
      await refreshSlips(ids)
      reloadPeople()
      return r
    } finally {
      busy.value = false
    }
  }
  const approve = (id: string, expectedRev?: number) => wrap([id], () => W.approveSlip(env(), id, { expectedRev }))
  const unapprove = (id: string, expectedRev?: number) => wrap([id], () => W.unapproveSlip(env(), id, { expectedRev }))
  /** Afnan and Ammar only (W.canCheckPayslips); the writer also refuses the person who approved the slip. `seen` = the net pay on the screen. */
  const canCheck = computed(() => W.canCheckPayslips(who.u.value, who.codes.value))
  /** The login name the writers compare (the actor): in the dev simulation the owner is afnan, whatever the session's own username says. */
  const me = computed(() => who.u.value)
  const check = (id: string, expectedRev?: number, seenNet?: number) => wrap([id], () => W.checkSlip(env(), id, { expectedRev, seen: seenNet === undefined ? undefined : { netPayable: seenNet } }))
  /** The Due tab's "Check selected": one check per slip, each its own transaction; a slip that cannot be checked is named with its reason. */
  const checkSelected = (ids: string[]) => wrap(ids, async () => {
    const results: Array<{ id: string; r: W.StepOutcome }> = []
    for (const id of ids) results.push({ id, r: await W.checkSlip(env(), id, { seen: { netPayable: byId(id)?.netPayable } }) })
    return { ok: true, results }
  })
  type Paid = { ok: boolean; message: string; notes?: string[] }
  /**
   * Mark paid, instantly: the cheap checks run first (a plain refusal never flashes "Paid"), then the slip turns Paid in the list at once and the answer
   * returns with `settled`, the real write running in the background (stale-rev, overlap, loan and advance checks all still run inside it). If it is
   * refused or fails, the slip goes back exactly as it was and `settled` carries the reason.
   */
  function pay(id: string, d: { paidOn: string; handedOverBy: string; paidWithoutCheckReason?: string }): Promise<Paid & { settled?: Promise<Paid> }> {
    const v = W.paidPreflight(env(), id, d)
    if (!v.ok) return Promise.resolve({ ok: false, message: v.message })
    const before = byId(id)
    if (!before) return Promise.resolve({ ok: false, message: 'Payslip not found. Reload the page.' })
    putSlip(id, { ...before, status: 'paid', paidOn: v.paidOn || todayKarachi(), paidBy: who.name.value, paidAt: Date.now(), ...(v.handedOverBy !== null ? { handedOverBy: v.handedOverBy } : {}) })
    // The writer judges the slip as it was BEFORE the flip (it refuses a slip that already shows paid), so it is handed the list with this one slip put back.
    const e0 = env()
    const writerEnv: W.PayEnv = { ...e0, lists: () => { const l = e0.lists(); return { ...l, slips: l.slips.map((s) => (s._id === id ? before : s)) } } }
    const settled = W.markPaid(writerEnv, id, d).then(
      async (r): Promise<Paid> => {
        if (!r.ok) { putSlip(id, before); return { ok: false, message: r.message } }
        putSlip(id, { ...byId(id), ...r.slip, _id: id })
        void refreshSlips([id]).catch(() => {})
        reloadPeople()
        return { ok: true, message: r.message, notes: r.notes }
      },
      (e): Paid => { putSlip(id, before); return { ok: false, message: (e as Error)?.message || 'The payment could not be saved. Nothing was changed.' } },
    )
    return Promise.resolve({ ok: true, message: 'Marked paid.', settled })
  }
  /** Owners only (the writer refuses anyone else). A first save for a period, or a re-save of the existing draft. */
  async function saveDraft(empId: string, periodStart: string, expectedRev?: number, input: Row = {}) {
    busy.value = true
    try {
      const r = await W.saveDraft(env(), empId, periodStart, input, { expectedRev })
      if (r.ok) { await refreshSlips([r.id]); reloadPeople() }
      return r
    } finally {
      busy.value = false
    }
  }
  /** Reads only, any payroll viewer: the slip a first Save draft would store, computed in memory. Nothing is written. */
  const previewDraft = (empId: string, periodStart: string, input: Row = {}) => W.previewDraft(env(), empId, periodStart, input)
  /** `input` = what the owner typed on the slip (the installment of a variable loan, `loanDeduction`); a recalculation keeps the stored typed values unless it is given new ones. */
  const recalculate = (id: string, input: Row = {}) => wrap([id], () => W.recalculateDraft(env(), id, input))
  /** Reads only: have the inputs of this stored draft changed since it was calculated? */
  const draftStatus = (id: string) => W.draftStatus(env(), id)
  const paySelected = (ids: string[], d: { paidOn: string; handedOverBy: string; paidWithoutCheckReason?: string }) => wrap(ids, async () => ({ ok: true, results: await W.paySelected(env(), ids, d) }))

  return { status, slips, legacyRunsFailed, busy, today, writeOn, canView, canManage, canProcess, load, byId, empOf, empRows, due, staff, strip, runs, slipsOfRun, approve, unapprove, canCheck, me, check, checkSelected, pay, paySelected, saveDraft, previewDraft, recalculate, draftStatus }
})
