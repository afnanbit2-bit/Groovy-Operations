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
import { isProvisionalJoinDate } from '@/logic/employees'
import { useActor, logActivity } from './p6'
import { useEmployeesStore } from './employees'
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
  const today = computed(() => todayKarachi())
  const writeOn = computed(() => who.on('payrollWrite'))
  /** The main app's _canViewPayroll / _canManagePayslips: afnan, ammar, mustafa. Arfat (a manager) has no payroll access there either. */
  const canView = computed(() => who.isOm.value)
  const canProcess = computed(() => who.isOwner.value)
  const policy = computed(() => emps.policy as Row)

  async function load(force = false) {
    if (!canView.value) return
    if (!force && (status.value === 'ready' || status.value === 'loading')) return
    status.value = 'loading'
    try {
      await emps.load(force)
      if (emps.status === 'denied') { status.value = 'denied'; return }
      if (emps.status !== 'ready') { status.value = 'error'; return }
      pp.setLoadedPolicies(emps.policy)
      slips.value = await store.value.listRaw<Row>('Payslip Record', {}, { fresh: true })
      legacyRuns.value = await store.value.listRaw<Row>('Payroll Run', {}, { fresh: true }).catch(() => [])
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
  const forPlan = computed(() => empRows.value.map((e) => ({ ...e, provisional: isProvisionalJoinDate(e as never, undefined, empRows.value as never) })))
  const due = computed(() => P.dueRows(forPlan.value, slips.value, today.value, pol.value))
  const staff = computed(() => P.staffRows(forPlan.value, slips.value, today.value, pol.value, (r) => (pi.PIND_NOT_PAYABLE as Record<string, string>)[r] || r))
  const strip = computed(() => P.strip(forPlan.value, slips.value, today.value, pol.value))
  const runs = computed(() => P.groupRuns(slips.value, legacyRuns.value))
  const slipsOfRun = (key: string) => slips.value.filter((s) => {
    const r = P.groupRuns([s])[0]
    return r && r.key === key
  })

  const env = (): W.PayEnv => ({
    store: store.value, u: who.u.value, name: who.name.value, canManage: who.isOm.value, canProcess: who.isOwner.value, writeOn: writeOn.value,
    lists: () => ({ slips: slips.value, emps: empRows.value, policies: emps.policy as Row }),
    log: (action, detail) => logActivity(action, detail, who.actor.value, who.session.title.value),
    // Save, recalculate and the stale check read the attendance fresh from the read-only feed (never a cached day).
    readSpan: freshSpanReader({
      source: () => useAttendanceSource(), listRange: (d, f, a, b) => store.value.listRange<Row>(d, f, a, b), people: () => empRows.value, rawPolicies: () => emps.policy as Row,
      today: () => todayKarachi(), stored: (d, r) => storedRow(d, r) as Row,
    }),
  })
  async function refresh(ids: string[]) {
    for (const id of ids) {
      const fresh = await store.value.getRaw<Row>('Payslip Record', id).catch(() => null)
      if (fresh) slips.value = slips.value.some((s) => s._id === id) ? slips.value.map((s) => (s._id === id ? fresh : s)) : [fresh, ...slips.value]
    }
    await emps.load(true)
  }
  async function wrap<T extends { ok: boolean }>(ids: string[], run: () => Promise<T>): Promise<T> {
    busy.value = true
    try {
      const r = await run()
      await refresh(ids)
      return r
    } finally {
      busy.value = false
    }
  }
  const approve = (id: string, expectedRev?: number) => wrap([id], () => W.approveSlip(env(), id, { expectedRev }))
  const unapprove = (id: string, expectedRev?: number) => wrap([id], () => W.unapproveSlip(env(), id, { expectedRev }))
  const pay = (id: string, d: { paidOn: string; handedOverBy: string }) => wrap([id], () => W.markPaid(env(), id, d))
  /** Owners only (the writer refuses anyone else). A first save for a period, or a re-save of the existing draft. */
  async function saveDraft(empId: string, periodStart: string, expectedRev?: number) {
    busy.value = true
    try {
      const r = await W.saveDraft(env(), empId, periodStart, {}, { expectedRev })
      if (r.ok) await refresh([r.id])
      return r
    } finally {
      busy.value = false
    }
  }
  /** Reads only, any payroll viewer: the slip a first Save draft would store, computed in memory. Nothing is written. */
  const previewDraft = (empId: string, periodStart: string) => W.previewDraft(env(), empId, periodStart)
  const recalculate = (id: string) => wrap([id], () => W.recalculateDraft(env(), id))
  /** Reads only: have the inputs of this stored draft changed since it was calculated? */
  const draftStatus = (id: string) => W.draftStatus(env(), id)
  const paySelected = (ids: string[], d: { paidOn: string; handedOverBy: string }) => wrap(ids, async () => ({ ok: true, results: await W.paySelected(env(), ids, d) }))

  return { status, slips, busy, today, writeOn, canView, canProcess, load, byId, empOf, empRows, due, staff, strip, runs, slipsOfRun, approve, unapprove, pay, paySelected, saveDraft, previewDraft, recalculate, draftStatus }
})
