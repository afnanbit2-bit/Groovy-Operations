// Loans (Phase 6). The business rules are the main app's own (logic/loans.ts + logic/ppol.ts, parity-tested against js/loans-policy.js); the writes mirror js/loans-policy.js and js/hrm.js:
//   request          owners + Mustafa: ONE transaction re-reads the person and writes the pending loan (plnRequest)
//   approve          owners + Mustafa (a pending request; the override for a not-eligible person and approving on the spot stay owners only)
//   approve / direct ONE transaction re-reads the loan, the person, the policy and the person's other loans, judges, then writes loan + employees.loanBalance/loanMonthlyDeduction
//   reject           owners only, a reason, one transaction
//   set installment  owners only, a legacy loan's own monthlyDeduction (+ the person's figure while active)
//   pause / resume   owners + Mustafa: loan status + employees.loanMonthlyDeduction (0 / the loan's monthlyDeduction)
//   edit             owners + Mustafa, ONE transaction: a pending request's amount / months (plan worked out again, as a request) and its reason / note; an active or
//                    paused loan's reason and notes only (figures, balance and payment history are locked); never a completed, rejected or removed one
//   remove           owners only, a reason; keeps the record; puts the person's installment back (loanRemoveEffect)
// Every write runs only with VITE_LOANS_WRITE (default ON, =off turns it off; the gate refuses it too).
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import { autoId } from '@/data/scope'
import { todayKarachi } from '@/logic/leave'
import { karachiDay } from '@/logic/shifts'
import * as L from '@/logic/loans'
import * as LE from '@/logic/loanEdit'
import { ppolPolicy } from '@/logic/ppol'
import { isProvisionalJoinDate } from '@/logic/employees'
import { loanOffer, loanMonthlyCut, loanRequestDoc, reasonOk, type LoanLimitDoc, type LoanOffer, type LoanOfferInput } from '@/logic/loanOffer'
import { syncLoanLimits } from './loanLimits'
import { fail, ok, refused, useActor, logActivity, notify, money, later, usePending, optimistic } from './p6'
import { useEmployeesStore, type Emp } from './employees'
import type { Done } from './leave'

export interface LoanRow { _id: string; employeeId: string; employeeName?: string; status: string; reason?: string; remainingBalance?: number; totalAmount?: number; principal?: number; calcMonths?: number; calcInstallment?: number
  gradeAtApproval?: string; monthlyDeduction?: number; totalMonths?: number; startMonth?: string; endMonth?: string; approvedAt?: number | null; requestedBy?: string; requestedByName?: string; requestedAt?: number; requestNote?: string
  paymentHistory?: Array<{ month?: string; amount?: number; deducted?: number; remaining?: number; remainingBalance?: number; date?: string }>; eligibility?: { ok: boolean; reasons: Array<{ code: string; text: string }> }; override?: { reason: string; byName: string } | null
  rejectReason?: string; removeReason?: string; notes?: string; editedByName?: string; removedFromStatus?: string; createdVia?: string; completedAt?: number }
type ApproveInput = { loanId?: string; employeeId?: string; amount?: unknown; months?: unknown; reason?: string; expect?: Record<string, unknown> | null; override?: string }
export interface LoanRequestRow extends LoanRow { requestedAt?: number; rejectedBy?: string; rejectedAt?: number; rejectReason?: string; principal?: number }
/** The loan's total months as shown everywhere: the calculated months (an owner's terms edit changes these), else the old totalMonths. */
export const loanMonths = (l: { calcMonths?: unknown; totalMonths?: unknown }) => Number(l.calcMonths) || Number(l.totalMonths) || 0
export const isCalculated = (l: LoanRow) => !L.ppolIsLegacy(l)

/** Worker-facing refusal: a worker is told to ask HR, never a person's name. */
function workerRefused(e: unknown, what: string) {
  return isDenied(e) ? fail(`${what}: you do not have permission for this change. Tell HR.`) : refused(e, what)
}

export const useLoansStore = defineStore('loans', () => {
  const store = useStore()
  const who = useActor()
  const emps = useEmployeesStore()
  const status = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const rows = ref<LoanRow[]>([])
  const policyDoc = ref<Record<string, unknown> | null>(null)
  const busy = ref(false)
  const pendingIds = usePending()
  const writeOn = computed(() => who.on('loansWrite'))
  const canRequest = computed(() => who.isOm.value && !who.readOnly.value)
  const isOwner = computed(() => who.isOwner.value && !who.readOnly.value)
  const pol = computed(() => ppolPolicy(policyDoc.value))
  /** `today` is re-read on every load (and the writes below call todayKarachi() at the moment they run), so a page left open across midnight never judges by yesterday */
  const dayTick = ref(0)
  const today = computed(() => (dayTick.value, todayKarachi()))

  async function load(force = false) {
    if (!force && status.value === 'ready') return
    status.value = 'loading'
    dayTick.value++
    try {
      await emps.load(force)
      rows.value = (await store.value.listRaw<LoanRow>('Loan', {}, { fresh: true })).sort((a, b) => (b.approvedAt || b.requestedAt || 0) - (a.approvedAt || a.requestedAt || 0))
      policyDoc.value = emps.policy
      status.value = emps.status === 'ready' ? 'ready' : emps.status === 'denied' ? 'denied' : 'error'
      if (status.value === 'ready' && canRequest.value && writeOn.value) void syncLoanLimits(store.value, emps.rows as never, emps.policyRead ? policyDoc.value : null, who.name.value) // what each worker may ask for (loan_limits): fills in what is missing or differs
    } catch (e) {
      status.value = isDenied(e) ? 'denied' : 'error'
    }
  }
  /** A worker's own loans (the query is planned by the store layer: employeeId == their employee id; the rules patch lets a login read only those). Staff never use it. */
  const myStatus = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const myRows = ref<LoanRow[]>([])
  async function loadMine() {
    myStatus.value = 'loading'
    try {
      myRows.value = (await store.value.listRaw<LoanRow>('Loan', {}, { fresh: true })).filter((l) => l.status !== 'removed').sort((a, b) => (b.approvedAt || b.requestedAt || 0) - (a.approvedAt || a.requestedAt || 0))
      myStatus.value = 'ready'
    } catch (e) {
      myStatus.value = isDenied(e) ? 'denied' : 'error'
    }
  }

  // ---- Apply for loan (worker) ----
  // The offer comes from the worker's OWN loan_limits/{employee id} (written by an owner or manager with the staff plan), their own employee record (loanBalance) and their own loans (logic/loanOffer.ts).
  // Anything missing, unreadable or ok:false = no offer. The request is ONE document, loan_requests/{employee id}: the worker creates it and may withdraw it; HR decides.
  const offerStatus = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const offerInput = ref<LoanOfferInput | null>(null)
  const myRequest = ref<LoanRequestRow | null>(null)
  const offer = computed<LoanOffer | null>(() => (offerInput.value ? loanOffer(offerInput.value) : null))
  const monthlyCut = (months: number): number | null => (offerInput.value && offer.value ? loanMonthlyCut(offerInput.value, offer.value, months) : null)
  interface OfferRead { input: LoanOfferInput; empId: string; empName: string; request: LoanRequestRow | null }
  async function readOffer(): Promise<OfferRead | null> {
    const empId = await store.value.resolveEmpId()
    if (!empId) return null
    const emp = await store.value.getRaw<Record<string, unknown>>('Employee Staff', empId)
    if (!emp) return null
    let limit: LoanLimitDoc | null = null
    try { limit = await store.value.getRaw<LoanLimitDoc>('Loan Limit', empId) } catch { limit = null } // unreadable = no loan, no reason
    let req: LoanRequestRow | null = null
    try { req = await store.value.getRaw<LoanRequestRow>('Loan Request', empId) } catch { req = null }
    const loans = (await store.value.listRaw<LoanRow>('Loan', {}, { fresh: true })) as unknown as Array<Record<string, unknown>>
    const inactive = String(emp.status || '').trim().toLowerCase() === 'inactive'
    return { input: { limit: inactive ? null : limit, balance: Number(emp.loanBalance) || 0, loans }, empId, empName: String(emp.name || ''), request: req }
  }
  async function loadOffer() {
    offerStatus.value = 'loading'
    try {
      const r = await readOffer()
      offerInput.value = r ? r.input : null
      myRequest.value = r ? r.request : null
      offerStatus.value = 'ready'
    } catch {
      offerInput.value = null
      myRequest.value = null
      offerStatus.value = 'error' // a refusal or no connection: the same calm "No loan available right now"
    }
  }
  /** The worker's own request: loan_requests/{own employee id} with the offered figure, the chosen months and a reason. Everything in it is what the rules compare with loan_limits. */
  async function requestMine(input: { months: number; reason: string }): Promise<Done> {
    if (who.isStaff.value) return fail('This is for workers.')
    if (!who.on('selfService')) return fail('Sending your own loan request needs new rules published first. Ask HR.')
    if (!reasonOk(input.reason)) return fail('Write a short reason (at least 5 characters).')
    const reason = L.plnClean(input.reason)
    if (reason.length > L.PLN_REASON_MAX) return fail(`The reason must be ${L.PLN_REASON_MAX} characters or fewer.`)
    busy.value = true
    try {
      const r = await readOffer() // fresh: a request sent from another tab, or a changed limit, must not slip through
      if (!r) return fail('No loan available right now.')
      if (r.request && r.request.status === 'pending') {
        myRequest.value = r.request
        return fail('You already have a request waiting for HR.')
      }
      const o = loanOffer(r.input)
      if (!o || !r.input.limit || !o.months.includes(input.months)) return fail('No loan available right now.')
      if (r.request) await store.value.deleteOwnDoc('Loan Request') // an answered (not approved) request must go before a new one can be made: the worker may not update it
      const data = loanRequestDoc({ empId: r.empId, empName: r.empName, limit: r.input.limit, offer: o, months: input.months, reason, user: who.u.value, userName: who.name.value, now: Date.now() })
      const id = await store.value.createOwnDoc('Loan Request', data)
      myRequest.value = { ...(data as unknown as LoanRequestRow), _id: id }
      offerInput.value = r.input
      const msg = { type: 'loan_request', title: 'Loan approval needed', message: `${who.name.value} asked for a loan of ${money(Number(data.totalAmount))}: ${money(Number(data.monthlyDeduction))}/month for ${input.months} months.`, relatedTo: id, createdAt: Date.now(), readBy: [] as string[], priority: 'high', actionRequired: true, actionUrl: 'hrm-loans' }
      for (const to of [{ forRole: 'owner', forUser: '' }, { forRole: '', forUser: 'mustafa' }]) later(store.value.createDoc('Notification', { ...msg, ...to }))
      return { ok: true, message: 'HR will review it.' }
    } catch (e) {
      return workerRefused(e, 'Not sent')
    } finally {
      busy.value = false
    }
  }
  /** The worker withdraws their own request (the rules let them delete it, never change it). */
  async function cancelMine(): Promise<Done> {
    if (who.isStaff.value) return fail('This is for workers.')
    busy.value = true
    try {
      await store.value.deleteOwnDoc('Loan Request')
      myRequest.value = null
      return { ok: true, message: 'Request cancelled.' }
    } catch (e) {
      return workerRefused(e, 'Not cancelled')
    } finally {
      busy.value = false
    }
  }
  const left = (l: LoanRow) => L.plnLeft(l)
  const active = computed(() => rows.value.filter((l) => l.status === 'active'))
  const outstanding = computed(() => rows.value.filter((l) => l.status === 'active' || l.status === 'paused').reduce((s, l) => s + left(l), 0))
  const clearedYtd = computed(() => rows.value.filter((l) => l.status === 'completed' && (l.completedAt ? karachiDay(l.completedAt).slice(0, 4) === today.value.slice(0, 4) : false)).reduce((s, l) => s + (Number(l.totalAmount) || 0), 0))
  const completingThisMonth = computed(() => active.value.filter((l) => (l.totalMonths || 0) > 0 && l.endMonth === today.value.slice(0, 7)).length)
  const mine = (empId: string) => rows.value.filter((l) => l.employeeId === empId && l.status !== 'removed' && l.status !== 'rejected')

  /** The plan for an employee + amount + months as the main app shows it (never writes). */
  function preview(empId: string, amount: unknown, months: unknown, selfId = '') {
    const emp = emps.byId(empId)
    if (!emp) return null
    return L.plnCompute({ emp, loans: rows.value.filter((l) => l.employeeId === empId), policy: policyDoc.value, principal: amount, months, today: todayKarachi(), selfId, provisional: isProvisionalJoinDate(emp, undefined, emps.rows) })
  }
  const guard = (owners: boolean): Done | null => {
    if (!who.isStaff.value || !(owners ? isOwner.value : canRequest.value)) return fail(owners ? 'Only HR can do this.' : 'Only HR can do this.')
    if (!writeOn.value) return fail('This needs the switch turned on first (VITE_LOANS_WRITE). Nothing was changed. Use GRVY Ops, HRM, Loans, for now.')
    return null
  }
  function setRow(l: LoanRow) {
    rows.value = rows.value.some((x) => x._id === l._id) ? rows.value.map((x) => (x._id === l._id ? l : x)) : [l, ...rows.value]
  }
  const setEmp = (id: string, p: Partial<Emp>) => (emps.rows = emps.rows.map((e) => (e._id === id ? { ...e, ...p } : e)))
  async function otherLoans(empId: string) {
    return store.value.listRaw<LoanRow>('Loan', { employeeId: empId }, { fresh: true })
  }

  async function request(input: { employeeId: string; amount: unknown; months: unknown; reason?: string; note?: string }): Promise<Done & { plan?: unknown }> {
    const g = guard(false)
    if (g) return g
    const empId = String(input.employeeId || '')
    if (!empId) return fail('Choose an employee.')
    const reason = L.plnClean(input.reason), note = L.plnClean(input.note)
    if (reason.length > L.PLN_REASON_MAX) return fail(`The reason must be ${L.PLN_REASON_MAX} characters or fewer.`)
    if (note.length > L.PLN_REASON_MAX) return fail(`The note must be ${L.PLN_REASON_MAX} characters or fewer.`)
    busy.value = true
    try {
      const live = await store.value.getRaw<Emp>('Employee Record', empId)
      if (!live) return fail('This employee no longer exists. Reload the page.')
      if (live.status === 'inactive') return fail('This person is not an active employee.')
      const loans = await otherLoans(empId)
      const polNow = (await store.value.getRaw<Record<string, unknown>>('Policy', 'main')) || null
      const prov = isProvisionalJoinDate(live, undefined, emps.rows)
      const c = L.plnCompute({ emp: live, loans, policy: polNow, principal: input.amount, months: input.months, today: todayKarachi(), selfId: '', provisional: prov })
      const plan = c.plan
      if (plan.problems.length) return fail(plan.problems.map((p: { text: string }) => p.text).join(' '))
      if (plan.reasons.length && !note) return fail('This person is not eligible: ' + plan.reasons.map((r: { text: string }) => r.text).join(' ') + ' Write a note for the owner who decides.')
      const id = autoId()
      const data = L.plnRequestDoc(id, live, plan, { reason, note }, who.actor.value, Date.now())
      await store.value.transactStaff(async (tx) => {
        const e = await tx.get('Employee Record', empId)
        if (!e) throw new Error('This employee no longer exists. Reload the page.')
        if (e.status === 'inactive') throw new Error('This person is not an active employee.')
        const c2 = L.plnCompute({ emp: { ...e, _id: empId }, loans, policy: polNow, principal: input.amount, months: input.months, today: todayKarachi(), selfId: '', provisional: prov })
        if (c2.plan.problems.length) throw new Error(c2.plan.problems.map((p: { text: string }) => p.text).join(' '))
        const mv = L.plnMoved(L.plnFigures(plan), c2.plan)
        if (mv) throw new Error(`The figures changed while the request was being sent: ${mv}. Reload the page and look at the figures again.`)
        tx.set('Loan', id, data)
      })
      setRow({ ...(data as unknown as LoanRow), _id: id })
      later(notify({ type: 'loan_request', title: 'Loan approval needed', message: `${who.name.value} asked for a loan of ${money(plan.total)} for ${live.name} (${plan.grade}): ${money(plan.installment)}/month for ${plan.months} months.`, forRole: 'owner', relatedTo: id, priority: 'high', actionRequired: true, actionUrl: 'hrm-loans' }))
      later(logActivity('Loan requested', `${live.name} · ${money(plan.total)} over ${plan.months} months · ${money(plan.installment)}/month${plan.reasons.length ? ' · not eligible: ' + plan.reasons.map((r: { code: string }) => r.code).join(', ') : ''}`, who.actor.value, who.session.title.value))
      return { ok: true, message: 'Sent to an owner for approval.', plan }
    } catch (e) {
      return refused(e, 'Not saved')
    } finally {
      busy.value = false
    }
  }

  /** plnApprove (loanId) and plnCreateApproved (direct: input). One transaction either way. */
  async function approve(o: ApproveInput): Promise<Done> {
    // 21 Dec 2026 (Ammar): Mustafa approves a PENDING loan too. Still owners only: approving on the spot (no request) and approving someone who is not eligible (override).
    // His own loan is refused by the rules (the approval writes his own employee record), as with advances.
    const g = guard(!o.loanId)
    if (g) return g
    if (!isOwner.value) {
      o = { loanId: o.loanId }
      // 22 Dec 2026: an approver who changed the request cannot also sign it off (the rules refuse it too: approve needs editedBy to be someone else)
      const row = rows.value.find((x) => x._id === o.loanId)
      if (row && (row as unknown as { editedBy?: string }).editedBy === who.u.value) return fail('You changed this request, so another approver must approve it.')
    }
    // busy goes up BEFORE the first await (the loan is read below), so a second tap cannot start a second approval
    busy.value = true
    try {
      return await approveOne(o)
    } finally {
      busy.value = false
    }
  }
  async function approveOne(o: ApproveInput): Promise<Done> {
    const direct = !o.loanId
    const loanId = o.loanId || autoId()
    let empId = o.employeeId || ''
    let loan: LoanRow | null = null
    if (!direct) {
      loan = await store.value.getRaw<LoanRow>('Loan', loanId)
      if (!loan) return fail('This loan no longer exists. Reload the page.')
      if (loan.status !== 'pending') return fail(`This loan is ${loan.status || 'no longer pending'}, not pending. Reload the page.`)
      if (L.ppolIsLegacy(loan) || typeof loan.principal !== 'number' || typeof loan.calcMonths !== 'number') return fail('This request has no calculated figures, so it cannot be approved. Reject it and make a new one.')
      empId = loan.employeeId
    }
    if (!empId) return fail('Choose an employee.')
    const principal = direct ? o.amount : loan!.principal
    const months = direct ? o.months : loan!.calcMonths
    const expect = direct ? o.expect || null : { installment: loan!.calcInstallment, total: loan!.totalAmount, months: loan!.calcMonths, grade: loan!.gradeAtApproval }
    const override = o.override ? { reason: o.override } : null
    try {
      const others0 = (await otherLoans(empId)).filter((l) => l._id !== loanId)
      const polNow = (await store.value.getRaw<Record<string, unknown>>('Policy', 'main')) || null
      const judge = (emp: Emp, loans: LoanRow[], policy: Record<string, unknown> | null) =>
        L.plnJudge({ emp, loans, policy, principal, months, today: todayKarachi(), selfId: loanId, expect, direct, override, actor: who.actor.value, provisional: isProvisionalJoinDate(emp, undefined, emps.rows) })
      const live0 = await store.value.getRaw<Emp>('Employee Record', empId)
      if (!live0) return fail('This employee no longer exists. Reload the page.')
      if (live0.status === 'inactive') return fail('This person is not an active employee.')
      const pre = judge(live0, others0, polNow)
      if (!pre.ok) return fail(pre.message)
      const res = await store.value.transactStaff(async (tx) => {
        let cur: Record<string, unknown> | null = null
        if (!direct) {
          const l = await tx.get('Loan', loanId)
          if (!l) throw new Error('This loan no longer exists. Reload the page.')
          cur = l
          if (l.status !== 'pending') throw new Error(`This loan is ${l.status || 'no longer pending'}, not pending. Reload the page.`)
          if (l.employeeId !== empId) throw new Error('This loan belongs to another employee now. Reload the page.')
          if (l.principal !== loan!.principal || l.calcMonths !== loan!.calcMonths || l.totalAmount !== loan!.totalAmount) throw new Error('This loan changed while it was being approved. Reload the page.')
        }
        const e = await tx.get('Employee Record', empId)
        if (!e) throw new Error('This employee no longer exists. Reload the page.')
        const p = await tx.get('Policy', 'main')
        const others: LoanRow[] = []
        for (const l of others0) {
          const x = await tx.get('Loan', l._id)
          if (x) others.push({ ...(x as unknown as LoanRow), _id: l._id })
        }
        const emp2 = { ...(e as unknown as Emp), _id: empId }
        if (emp2.status === 'inactive') throw new Error('This person is not an active employee.')
        const d = judge(emp2, others, p ? (p as Record<string, unknown>) : polNow)
        if (!d.ok) throw new Error(d.message)
        const now = Date.now()
        const { approval, empPatch } = L.plnApprovalPatch(d, emp2, todayKarachi(), who.actor.value, now)
        let loanDoc: Record<string, unknown>
        if (direct) {
          loanDoc = { id: loanId, employeeId: empId, employeeName: emp2.name || '', reason: L.plnClean(o.reason), paidVia: '', paidOn: '', remainingBalance: d.plan.total, paymentHistory: [], notes: '', requestedBy: who.u.value, requestedByName: who.name.value, requestedAt: now, createdVia: 'policy', ...approval }
          tx.set('Loan', loanId, loanDoc)
        } else {
          tx.update('Loan', loanId, approval)
          loanDoc = { ...(cur as unknown as Record<string, unknown>), ...approval }
        }
        tx.update('Employee Record', empId, empPatch)
        return { plan: d.plan, loanDoc, empPatch, emp: emp2, override: d.override }
      })
      setRow({ ...(res.loanDoc as unknown as LoanRow), _id: loanId })
      setEmp(empId, res.empPatch as Partial<Emp>)
      const plan = res.plan
      later(notify({ type: 'loan_added', title: 'New loan added', message: `A loan of ${money(plan.total)} has been recorded. ${money(plan.installment)}/month for ${plan.months} months starting ${(res.loanDoc as unknown as LoanRow).startMonth}.`, forUser: res.emp.username || '', relatedTo: loanId }))
      const rb = (res.loanDoc as unknown as LoanRow).requestedBy
      if (!direct && rb && rb !== who.u.value) later(notify({ type: 'loan_decision', title: 'Loan approved', message: `The loan of ${money(plan.total)} for ${res.emp.name} was approved by HR.`, forUser: rb, relatedTo: loanId }))
      later(logActivity('Loan approved', `${res.emp.name} · ${money(plan.total)} over ${plan.months} months · ${money(plan.installment)}/month (${plan.grade})${res.override ? ' · override: ' + res.override.reason : ''}`, who.actor.value, who.session.title.value))
      return ok('Loan approved.')
    } catch (e) {
      return refused(e, 'Not approved')
    }
  }
  async function reject(id: string, reason: string): Promise<Done> {
    const g = guard(true)
    if (g) return g
    const why = L.plnClean(reason)
    if (!why) return fail('A reason is required to reject a loan.')
    if (why.length > L.PLN_REASON_MAX) return fail(`The reason must be ${L.PLN_REASON_MAX} characters or fewer.`)
    const cur = rows.value.find((x) => x._id === id)
    if (!cur) return fail('This loan no longer exists. Reload the page.')
    if (cur.status !== 'pending') return fail(`This loan is ${cur.status || 'no longer pending'}, not pending. Reload the page.`)
    const patch = { status: 'rejected', rejectedBy: who.u.value, rejectedByName: who.name.value, rejectedAt: Date.now(), rejectReason: why }
    const snap = { ...cur }
    return optimistic({
      pending: pendingIds, key: id, ok: 'Loan rejected.', failWhat: 'Not rejected',
      apply: () => setRow({ ...cur, ...patch } as LoanRow),
      rollback: () => setRow(snap),
      // the loan is re-read inside the transaction: a request someone else already approved or rejected is never overwritten
      write: () => store.value.transactStaff(async (tx) => {
        const live = await tx.get('Loan', id)
        if (!live) throw new Error('This loan no longer exists. Reload the page.')
        if (live.status !== 'pending') throw new Error(`This loan is ${live.status || 'no longer pending'}, not pending. Nothing was changed. Reload the page.`)
        tx.update('Loan', id, patch)
      }),
      after: () => {
        if (cur.requestedBy && cur.requestedBy !== who.u.value) later(notify({ type: 'loan_decision', title: 'Loan request rejected', message: `The loan request for ${cur.employeeName || ''} was rejected by HR: ${why}`, forUser: cur.requestedBy, relatedTo: id, priority: 'normal' }))
        later(logActivity('Loan rejected', `${cur.employeeName || ''} · ${money(cur.totalAmount)} · ${why}`, who.actor.value, who.session.title.value))
      },
    })
  }
  /** Edit. What may change is decided by logic/loanEdit.ts and judged again on the LIVE loan inside the transaction. Figures change only while the request is pending. */
  const canTerms = computed(() => isOwner.value || (LE.LOAN_TERMS_FOR_MUSTAFA && !who.readOnly.value))
  const editKind = (l: LoanRow) => LE.loanEditKind(l, canTerms.value)
  async function edit(id: string, input: { amount?: unknown; months?: unknown; reason?: unknown; note?: unknown; installment?: unknown; balance?: unknown }): Promise<Done> {
    const g = guard(false)
    if (g) return g
    const l = rows.value.find((x) => x._id === id)
    if (!l) return fail('This loan no longer exists. Reload the page.')
    const kind = LE.loanEditKind(l, canTerms.value)
    if (!kind) return fail(`This loan is ${l.status || 'closed'}, so it can no longer be edited.`)
    // 22 Dec 2026: nobody edits their own loan (owners are exempt, as with their own employee record)
    if (!isOwner.value && String(emps.byId(l.employeeId)?.username || '').toLowerCase() === who.u.value) return fail('You cannot edit your own loan. Ask an owner.')
    const t0 = LE.loanTextPatch(l as unknown as Record<string, unknown>, input)
    if (!t0.ok) return fail(t0.error)
    const figures = kind === 'figures' && LE.loanFiguresChanged(l, input.amount, input.months)
    const terms0 = kind === 'terms' ? LE.loanTermsPatch(l as unknown as Record<string, unknown>, input) : null
    if (terms0 && !terms0.ok) return fail(terms0.error)
    if (!figures && !Object.keys(t0.patch).length && !(terms0 && Object.keys(terms0.patch).length)) return fail('Nothing was changed.')
    // 28 Dec 2026: the rules let Mustafa change the money OR the text of an approved loan in one write, never both together (owners may). So his save with both goes as two saves,
    // the money first, then the text. If the text save fails the money is already saved: say so, and a retry then sends only what is left (the loan is re-read, so the money no longer differs).
    if (kind === 'terms' && !isOwner.value && Object.keys(t0.patch).length && terms0 && Object.keys(terms0.patch).length) {
      const r1 = await edit(id, { ...input, reason: l.reason ?? '', note: (l as unknown as Record<string, unknown>)[LE.loanNoteKey(l)] ?? '' })
      if (!r1.ok) return r1
      const r2 = await edit(id, input)
      return r2.ok ? ok('Loan updated.') : fail(`The installment and what is still owed were saved. The reason and notes were not: ${r2.message} Press Save again to send only those.`)
    }
    busy.value = true
    try {
      const empId = l.employeeId
      let loans: LoanRow[] = [], polNow: Record<string, unknown> | null = null, prov = false, plan0: any = null
      if (figures) {
        const live = await store.value.getRaw<Emp>('Employee Record', empId)
        if (!live) return fail('This employee no longer exists. Reload the page.')
        if (live.status === 'inactive') return fail('This person is not an active employee.')
        loans = (await otherLoans(empId)).filter((x) => x._id !== id)
        polNow = (await store.value.getRaw<Record<string, unknown>>('Policy', 'main')) || null
        prov = isProvisionalJoinDate(live, undefined, emps.rows)
        plan0 = L.plnCompute({ emp: live, loans, policy: polNow, principal: input.amount, months: input.months, today: todayKarachi(), selfId: id, provisional: prov }).plan
        if (plan0.problems.length) return fail(plan0.problems.map((p: { text: string }) => p.text).join(' '))
        // as a new request: someone who cannot approve must leave a note for the owner when the person is not eligible
        if (plan0.reasons.length && !isOwner.value && !L.plnClean(input.note)) return fail('This person is not eligible: ' + plan0.reasons.map((r: { text: string }) => r.text).join(' ') + ' Write a note for the owner who decides.')
      }
      const now = Date.now()
      const patch = await store.value.transactStaff(async (tx) => {
        const cur = await tx.get('Loan', id)
        if (!cur) throw new Error('This loan no longer exists. Reload the page.')
        if (cur.status !== l.status) throw new Error(`This loan is now ${cur.status || 'changed'}. Nothing was changed. Reload the page.`)
        const t = LE.loanTextPatch(cur, input)
        if (!t.ok) throw new Error(t.error)
        const p: Record<string, unknown> = { ...t.patch }
        if (figures) {
          if (LE.loanEditKind(cur as unknown as LoanRow) !== 'figures') throw new Error('This request can no longer have its amount changed. Reload the page.')
          const e = await tx.get('Employee Record', empId)
          if (!e) throw new Error('This employee no longer exists. Reload the page.')
          if (e.status === 'inactive') throw new Error('This person is not an active employee.')
          const c2 = L.plnCompute({ emp: { ...e, _id: empId }, loans, policy: polNow, principal: input.amount, months: input.months, today: todayKarachi(), selfId: id, provisional: prov })
          if (c2.plan.problems.length) throw new Error(c2.plan.problems.map((x: { text: string }) => x.text).join(' '))
          const mv = L.plnMoved(L.plnFigures(plan0), c2.plan)
          if (mv) throw new Error(`The figures changed while this was being saved: ${mv}. Reload the page and look at the figures again.`)
          Object.assign(p, L.plnCalcFields(c2.plan), { remainingBalance: c2.plan.total, eligibility: L.plnEligibility(c2.plan) })
        }
        let empPatch: Record<string, unknown> | null = null
        if (kind === 'terms') {
          const tt = LE.loanTermsPatch(cur, input)
          if (!tt.ok) throw new Error(tt.error)
          Object.assign(p, tt.patch)
          if (Object.keys(tt.patch).length) {
            const e = await tx.get('Employee Record', empId)
            if (!e) throw new Error('This employee no longer exists. Reload the page.')
            const ep: Record<string, unknown> = {}
            // the person's loan balance moves by exactly what this loan's balance moved (payslips take from both, so they stay equal)
            const oldLeft = cur.remainingBalance === undefined || cur.remainingBalance === null ? Number(cur.totalAmount) || 0 : Number(cur.remainingBalance) || 0
            if ('remainingBalance' in tt.patch) ep.loanBalance = Math.max(0, Math.round(Number(e.loanBalance) || 0) + (Number(tt.patch.remainingBalance) - oldLeft))
            // the person's monthly figure while the loan is active: this installment plus the installments of their other active loans
            if (cur.status === 'active' && 'monthlyDeduction' in tt.patch) {
              const others = rows.value.filter((x) => x.employeeId === empId && x._id !== id && x.status === 'active').reduce((a, x) => a + (isCalculated(x) ? Number(x.calcInstallment) || 0 : Number(x.monthlyDeduction) || 0), 0)
              ep.loanMonthlyDeduction = Number(tt.patch.monthlyDeduction) + others
            }
            if (Object.keys(ep).length) empPatch = { ...ep, updatedAt: now }
            p.termsHistory = [...(Array.isArray(cur.termsHistory) ? (cur.termsHistory as unknown[]) : []), { at: now, by: who.u.value, byName: who.name.value, was: { installment: cur.monthlyDeduction ?? 0, months: cur.calcMonths ?? null, balance: oldLeft }, now: { installment: tt.patch.monthlyDeduction ?? cur.monthlyDeduction ?? 0, months: tt.patch.calcMonths ?? cur.calcMonths ?? null, balance: tt.patch.remainingBalance ?? oldLeft } }]
          }
        }
        if (!Object.keys(p).length) throw new Error('Nothing was changed.')
        Object.assign(p, { editedAt: now, editedBy: who.u.value, editedByName: who.name.value })
        tx.update('Loan', id, p)
        if (empPatch) tx.update('Employee Record', empId, empPatch)
        return empPatch ? { ...p, __emp: empPatch } : p
      })
      const { __emp, ...loanPatch } = patch as Record<string, unknown>
      setRow({ ...l, ...(loanPatch as Partial<LoanRow>) })
      if (kind === 'terms' && __emp) setEmp(empId, __emp as Partial<Emp>)
      const what = kind === 'terms' ? `terms: ${money(l.monthlyDeduction)}/month, ${l.calcMonths} months, ${money(l.remainingBalance)} owed → ${money(patch.monthlyDeduction ?? l.monthlyDeduction)}/month, ${patch.calcMonths ?? l.calcMonths} months, ${money(patch.remainingBalance ?? l.remainingBalance)} owed` : figures ? `${money(l.totalAmount)} over ${l.calcMonths} months → ${money(patch.totalAmount)} over ${patch.calcMonths} months · ${money(patch.monthlyDeduction)}/month` : Object.keys(t0.patch).join(', ')
      later(logActivity('Loan edited', `${l.employeeName || ''} · ${l.status} · ${what}`, who.actor.value, who.session.title.value))
      return ok('Loan updated.')
    } catch (e) {
      return refused(e, 'Not saved')
    } finally {
      busy.value = false
    }
  }
  /** loanPause / loanResume: loan status, then the person's installment (0 on pause, the loan's own figure on resume). */
  async function pauseResume(id: string, pause: boolean): Promise<Done> {
    const g = guard(false)
    if (g) return g
    const l = rows.value.find((x) => x._id === id)
    if (!l) return fail('Loan not found.')
    if (l.status === 'removed') return fail('This loan was removed.')
    const from = pause ? 'active' : 'paused'
    if (l.status !== from) return fail(`This loan is ${l.status || 'not ' + from}, so it cannot be ${pause ? 'paused' : 'resumed'}. Reload the page.`)
    busy.value = true
    try {
      // the loan and the person are re-read inside the transaction and the move is judged against the LIVE copies
      const res = await store.value.transactStaff(async (tx) => {
        const live = await tx.get('Loan', id)
        if (!live) throw new Error('This loan no longer exists. Reload the page.')
        if (live.status !== from) throw new Error(`This loan is ${live.status || 'no longer ' + from}, so it cannot be ${pause ? 'paused' : 'resumed'}. Nothing was changed. Reload the page.`)
        const emp = await tx.get('Employee Record', l.employeeId)
        const ded = pause ? 0 : Number(live.monthlyDeduction) || 0
        tx.update('Loan', id, { status: pause ? 'paused' : 'active' })
        if (emp) tx.update('Employee Record', l.employeeId, { loanMonthlyDeduction: ded, updatedAt: Date.now() })
        return { ded, hasEmp: !!emp }
      })
      setRow({ ...l, status: pause ? 'paused' : 'active' })
      if (res.hasEmp) setEmp(l.employeeId, { loanMonthlyDeduction: res.ded })
      later(logActivity(pause ? 'Loan paused' : 'Loan resumed', pause ? `${l.employeeName} · ${money(l.remainingBalance)} remaining` : `${l.employeeName} · ${money(l.monthlyDeduction)}/month`, who.actor.value, who.session.title.value))
      return ok(pause ? 'Loan paused.' : 'Loan resumed.')
    } catch (e) {
      return refused(e, pause ? 'Pause failed' : 'Resume failed')
    } finally {
      busy.value = false
    }
  }
  async function remove(id: string, reasonRaw: string): Promise<Done> {
    const g = guard(true)
    if (g) return g
    const l = rows.value.find((x) => x._id === id)
    if (!l) return fail('Loan not found.')
    if (l.status === 'removed') return fail('This loan is already removed.')
    const reason = L.plnClean(reasonRaw)
    if (!reason) return fail('A reason is required to remove a loan.')
    if (reason.length > 300) return fail('The reason must be 300 characters or fewer.')
    busy.value = true
    try {
      const now = Date.now()
      // the loan, the person and the person's other loans are re-read inside the transaction: the status being removed is the LIVE one
      const res = await store.value.transactStaff(async (tx) => {
        const live = await tx.get('Loan', id)
        if (!live) throw new Error('This loan no longer exists. Reload the page.')
        if (live.status === 'removed') throw new Error('This loan is already removed. Nothing was changed. Reload the page.')
        const liveLoan = { ...(live as unknown as LoanRow), _id: id }
        const emp = await tx.get('Employee Record', liveLoan.employeeId)
        const others: LoanRow[] = []
        for (const x of rows.value) {
          if (x._id === id || x.employeeId !== liveLoan.employeeId) continue
          const o = await tx.get('Loan', x._id)
          if (o) others.push({ ...(o as unknown as LoanRow), _id: x._id })
        }
        const empLive = emp ? ({ ...(emp as unknown as Emp), _id: liveLoan.employeeId }) : null
        const effect = L.loanRemoveEffect(liveLoan, empLive, [liveLoan, ...others])
        const patch: Record<string, unknown> = { status: 'removed', removedAt: now, removedBy: who.u.value, removedByName: who.name.value, removeReason: reason, removedFromStatus: liveLoan.status }
        if (effect) patch.removedEmployeeEffect = effect
        tx.update('Loan', id, patch)
        if (effect && empLive) tx.update('Employee Record', empLive._id, { loanMonthlyDeduction: effect.monthlyAfter, updatedAt: now })
        return { patch, effect, empId: empLive?._id || '', was: liveLoan.status }
      })
      setRow({ ...l, ...(res.patch as Partial<LoanRow>) })
      if (res.effect && res.empId) setEmp(res.empId, { loanMonthlyDeduction: res.effect.monthlyAfter })
      later(logActivity('Loan removed', `${l.employeeName} · ${money(l.remainingBalance)} remaining · was ${res.was} · ${reason}`, who.actor.value, who.session.title.value))
      return ok('Loan removed. It is kept under All.')
    } catch (e) {
      return refused(e, 'Remove failed')
    } finally {
      busy.value = false
    }
  }
  return { status, rows, busy, pendingIds, writeOn, canRequest, isOwner, pol, today, active, outstanding, clearedYtd, completingThisMonth, myStatus, myRows, loadMine, offerStatus, offer, offerInput, myRequest, monthlyCut, loadOffer, requestMine, cancelMine, load, left, mine, preview, request, approve, reject, pauseResume, remove, edit, editKind }
})
