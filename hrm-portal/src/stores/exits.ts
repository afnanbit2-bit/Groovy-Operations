// Employee exits (Phase 6). Behind the Policy switch `exitActive` (read exactly as the main app reads it: hrm_policies/main.exitActive, via hexitPolicy) and behind
// VITE_EXITS_WRITE for writes (default ON, =off turns it off; the gate refuses it too). Only afnan, ammar and mustafa may change an exit (firestore.rules isHrmExcuser; hexitCan).
// The builders are the main app's own (logic/exits.ts, parity-tested against js/hrm-exit.js). The writes mirror js/hrm-exit.js:
//   start   read this person's exit; refuse if a live one exists or a void one (reopen it instead); ONE set of employee_exits/{employeeId}
//   change  (edit, move, tick, close) read the exit, then ONE transaction that re-reads it and refuses when rev or status moved, then writes the built document;
//           Close also updates the employee (inactive, exitDate, reason) in the SAME transaction
//   after   an activity row and a bell notice to the other two approvers (best effort)
// Phase 7 (logic only, no screen yet): preparing / previewing / approving the final settlement (a `settlement` map on the same document, the main app's hexitPrepare / hexitApprove),
// and the payroll guard. Slips are read fresh from the server first and a failed read refuses (fail closed). NOT here: the printed statement.
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import { todayKarachi } from '@/logic/leave'
import * as X from '@/logic/exits'
import { exitHolidays, exitWorkingDays } from '@/logic/exitSettle'
import { fail, ok, refused, useActor, logActivity, notify } from './p6'
import { useEmployeesStore, type Emp } from './employees'
import type { Done } from './leave'
import { isActiveEmployee } from '@/logic/active'
import { useOrgStore } from './org'
import { ensureServerClock, serverNow } from '@/lib/serverClock'
import { rolesAfterClose } from '@/lib/kit'

export interface ExitRow { _id: string; employeeId: string; employeeName: string; type: string; status: string; noticeGivenDate: string; lastWorkingDay: string; reason: string; noticeNote?: string
  checklist: Array<{ key: string; label: string; done: boolean; by: string; byName: string; at: number; note: string }>; settlement?: { state?: string; figures?: Record<string, any> }; voidReason?: string
  audit?: Array<{ action: string; note?: string; by: string; byName?: string; at: number }>; rev: number; createdAt?: number }

export const useExitsStore = defineStore('exits', () => {
  const store = useStore()
  const who = useActor()
  const emps = useEmployeesStore()
  const status = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const rows = ref<ExitRow[]>([])
  const busy = ref(false)
  const writeOn = computed(() => who.on('exitsWrite'))
  /** hexitCanManage: afnan, ammar, mustafa. */
  const canManage = computed(() => who.isStaff.value && X.hexitCan(who.u.value, who.codes.value))
  const pol = computed(() => X.hexitPolicy(emps.policy))
  /** `today` is re-read on every load, and the writes below call todayKarachi() at the moment they run, so a page left open across midnight never judges by yesterday */
  const dayTick = ref(0)
  const today = computed(() => (dayTick.value, todayKarachi()))

  async function load(force = false) {
    if (!force && status.value === 'ready') return
    status.value = 'loading'
    dayTick.value++
    try {
      await emps.load(force)
      rows.value = await store.value.listRaw<ExitRow>('Employee Exit', {}, { fresh: true })
      status.value = emps.status === 'ready' ? 'ready' : emps.status === 'denied' ? 'denied' : 'error'
    } catch (e) {
      status.value = isDenied(e) ? 'denied' : 'error'
    }
  }
  const groups = computed(() => ({
    open: rows.value.filter((r) => ['draft', 'notice', 'clearance', 'settled'].includes(r.status)),
    closed: rows.value.filter((r) => r.status === 'closed'),
    void: rows.value.filter((r) => r.status === 'void'),
  }))
  /** People who can start an exit: active, and with no live exit. */
  const startable = computed(() => emps.rows.filter((e) => isActiveEmployee(e) && !rows.value.some((r) => r.employeeId === e._id && r.status !== 'void')))
  const setRow = (r: ExitRow) => (rows.value = rows.value.some((x) => x._id === r._id) ? rows.value.map((x) => (x._id === r._id ? r : x)) : [...rows.value, r])
  const guard = (): Done | null => {
    if (!canManage.value) return fail('Only Afnan, Ammar and Mustafa can change an exit.')
    if (!writeOn.value) return fail('This needs the switch turned on first (VITE_EXITS_WRITE). Nothing was changed. Use GRVY Ops, HRM, Exits, for now.')
    return null
  }
  const after = async (title: string, words: string, notifyTitle: string, id: string, priority?: string) => {
    await logActivity(title, words, who.actor.value, who.session.title.value)
    for (const u of X.HEXIT_USERS.filter((x) => x !== who.u.value)) await notify({ type: 'exit', title: notifyTitle, message: `${who.name.value}: ${words}.`, forUser: u, relatedTo: 'exit:' + id, priority: priority || 'normal', actionUrl: 'hrm-exits' })
  }

  async function start(empId: string, input: Record<string, unknown>): Promise<Done> {
    const g = guard()
    if (g) return g
    const emp = emps.byId(empId)
    if (!emp) return fail('Pick a person.')
    await ensureServerClock()
    busy.value = true
    try {
      const cur = await store.value.getRaw<ExitRow>('Employee Exit', empId)
      if (cur && cur.status === 'void') return fail('This person has a void exit. Open it and use "Reopen" instead of starting another.')
      const b: { data?: Record<string, any>; error?: string } = X.hexitBuild(emp, input, who.u.value, who.name.value, serverNow(), { policy: pol.value, today: todayKarachi(), existing: cur, codes: who.codes.value })
      if (b.error || !b.data) return fail(b.error || 'Not saved.')
      await store.value.setStaff('Employee Exit', empId, b.data)
      setRow({ ...(b.data as unknown as ExitRow), _id: empId })
      void after('Exit started', `${emp.name} (${X.hexitTypeLabel(b.data.type)}, last working day ${b.data.lastWorkingDay}) (${String(b.data.reason).slice(0, 100)})`, 'Employee exit started', empId)
      return ok('Exit saved as a draft.')
    } catch (e) {
      return refused(e)
    } finally {
      busy.value = false
    }
  }
  /** _hexitMutate. `build(prev, ctx)` returns {data}|{error}; `alsoEmployee` (close) returns the employee patch to write in the same transaction. */
  async function mutate(id: string, build: (p: ExitRow, ctx: Record<string, unknown>) => { data?: Record<string, any>; error?: string; empPatch?: Record<string, unknown> }, what: { title: string; words: (p: ExitRow, d: Record<string, any>) => string; notifyTitle?: string; priority?: string; done: string }, expectedRev?: number, enrich?: (p: ExitRow, ctx: Record<string, any>) => Promise<Done | null>): Promise<Done> {
    const g = guard()
    if (g) return g
    await ensureServerClock()
    busy.value = true
    try {
      const prev = await store.value.getRaw<ExitRow>('Employee Exit', id)
      if (!prev) return fail('That exit no longer exists.')
      if (expectedRev !== undefined && prev.rev !== expectedRev) return fail('This exit was changed by someone else. The list has been refreshed: look again.')
      const emp = emps.byId(prev.employeeId) as Emp | null
      const ctx = { emp, policy: pol.value, today: todayKarachi(), store: rows.value, codes: who.codes.value }
      if (enrich) {
        const e = await enrich(prev, ctx)
        if (e) return e
      }
      const pre = build(prev, ctx)
      if (pre.error) return fail(pre.error)
      let built: { data: Record<string, any>; empPatch?: Record<string, unknown> } | null = null
      await store.value.transactStaff(async (tx) => {
        const sn = await tx.get('Employee Exit', id)
        if (!sn) throw new Error('That exit no longer exists.')
        const p = { ...(sn as unknown as ExitRow), _id: id }
        if (p.rev !== prev.rev || p.status !== prev.status) throw new Error('This exit was changed by someone else while you were saving. Look again.')
        const b = build(p, ctx)
        if (b.error) throw new Error(b.error)
        // the adapter's own `id` (and our `_id`) ride along on a read document; neither is a stored field
        const { id: _a, _id: _b, ...data } = b.data as Record<string, any>
        tx.set('Employee Exit', id, data)
        if (b.empPatch) tx.update('Employee Record', p.employeeId, b.empPatch)
        built = { data, empPatch: b.empPatch }
      })
      const bt = built as unknown as { data: Record<string, any>; empPatch?: Record<string, unknown> }
      setRow({ ...(bt.data as ExitRow), _id: id })
      if (bt.empPatch) emps.rows = emps.rows.map((e) => (e._id === prev.employeeId ? { ...e, ...(bt.empPatch as Partial<Emp>) } : e))
      if (bt.empPatch && 'status' in bt.empPatch) void useOrgStore().sync() // a person who leaves drops out of the tree workers see
      void after(what.title, what.words(prev, bt.data), what.notifyTitle || what.title, id, what.priority)
      return ok(what.done)
    } catch (e) {
      return refused(e)
    } finally {
      busy.value = false
    }
  }
  const edit = (id: string, input: Record<string, unknown>, rev?: number) =>
    mutate(id, (p, c) => X.hexitEditBuild(p, input, who.u.value, who.name.value, serverNow(), c), { title: 'Exit edited', words: (p, d) => `${p.employeeName}, last working day ${d.lastWorkingDay}`, done: 'Details saved.' }, rev)
  const move = (id: string, to: string, note: string, rev?: number) =>
    mutate(id, (p, c) => X.hexitStatusBuild(p, to, note, who.u.value, who.name.value, serverNow(), c), { title: 'Exit ' + to, words: (p) => `${p.employeeName} moved to ${X.hexitStatusLabel(to)}`, notifyTitle: 'Exit ' + X.hexitStatusLabel(to).toLowerCase(), priority: to === 'void' ? 'high' : 'normal', done: 'Exit moved to ' + X.hexitStatusLabel(to) + '.' }, rev)
  const tick = (id: string, key: string, done: boolean, note: string, rev?: number) =>
    mutate(id, (p, c) => X.hexitTickBuild(p, key, done, note, who.u.value, who.name.value, serverNow(), c), { title: 'Exit checklist', words: (p) => `${p.employeeName}: ${key}${done ? ' cleared' : ' un-ticked'}`, done: done ? 'Ticked.' : 'Un-ticked.' }, rev)
  const closeOnly = (id: string, note: string, rev?: number) =>
    mutate(id, (p, c) => X.hexitCloseBuild(p, note, who.u.value, who.name.value, serverNow(), c), { title: 'Exit closed', words: (p) => `${p.employeeName} closed and made inactive (last working day ${p.lastWorkingDay})`, notifyTitle: 'Exit closed', priority: 'high', done: 'Exit closed. The person is now inactive.' }, rev)
  /** Close, and then (flag 'Roles:leaver', off) ask the server to end the person's roles. `roles` is asked only after the close is saved and nothing waits for it: null = not asked. */
  const close = async (id: string, note: string, rev?: number): Promise<Done & { roles?: Promise<string | null> }> => {
    const r = await closeOnly(id, note, rev)
    return r.ok ? { ...r, roles: rolesAfterClose(rows.value.find((x) => x._id === id)?.employeeId || id) } : r
  }

  // ---- Phase 7: the final settlement ------------------------------------------------------------------------------------
  /** _hexitSettleEnrich: the person's payslips (any status; read from the server) and the public holidays. null = fine; a Done = refused (nothing was changed). */
  async function settleEnrich(prev: ExitRow, ctx: Record<string, any>): Promise<Done | null> {
    let slips: unknown[]
    try {
      slips = await store.value.listRaw<Record<string, any>>('Payslip Record', { employeeId: prev.employeeId }, { fresh: true })
    } catch {
      return fail("Could not read this person's payslips, so it cannot be checked that no day is paid twice. Nothing was changed. Try again when the connection is back.")
    }
    ctx.slips = slips
    ctx.workingDays = exitWorkingDays(emps.policy)
    ctx.holidays = exitHolidays(emps.policy)
    return null
  }
  /** hexitSuggestPayFrom: the day after the latest PAID payslip ('' on a read failure). */
  async function suggestPayFrom(id: string): Promise<string> {
    try {
      const row = await store.value.getRaw<ExitRow>('Employee Exit', id)
      if (!row) return ''
      const slips = await store.value.listRaw<Record<string, any>>('Payslip Record', { employeeId: row.employeeId }, { fresh: true })
      return X.hexitDefaultPayFrom(slips, '', row.lastWorkingDay)
    } catch {
      return ''
    }
  }
  /** hexitPreview: the same checks and reads as a save, and NO write. Needs no write switch (it changes nothing). */
  async function preview(id: string, input: Record<string, unknown>): Promise<Done & { settlement?: Record<string, any>; warnings?: string[] }> {
    if (!canManage.value) return fail('Only Afnan, Ammar and Mustafa can prepare a settlement.')
    await ensureServerClock()
    try {
      const prev = await store.value.getRaw<ExitRow>('Employee Exit', id)
      if (!prev) return fail('Could not read the exit from the server.')
      const ctx: Record<string, any> = { emp: emps.byId(prev.employeeId), policy: pol.value, today: todayKarachi(), codes: who.codes.value }
      const e = await settleEnrich(prev, ctx)
      if (e) return e
      const b: any = X.hexitPrepareBuild(prev, input, who.u.value, who.name.value, serverNow(), ctx)
      if (b.error) return fail(b.error)
      return { ...ok('Preview ready.'), settlement: b.settlement, warnings: b.warnings }
    } catch (e) {
      return refused(e)
    }
  }
  const prepare = (id: string, input: Record<string, unknown>, rev?: number) =>
    mutate(id, (p, c) => X.hexitPrepareBuild(p, input, who.u.value, who.name.value, serverNow(), c), { title: 'Exit settlement prepared', words: (p, d) => `${p.employeeName}, net ${d.settlement.net}`, notifyTitle: 'Settlement needs approval', priority: 'high', done: 'Settlement saved. A second person must approve it.' }, rev, settleEnrich)
  /** _hexitApproveEnrich: approving needs the salary, the balances and the pay type to still be the ones the settlement was worked out from (a payslip is approved under the same rule). The
   *  person is read from the server now, never from this page's copy. null = fine; a Done = refused, nothing written. */
  async function approveEnrich(prev: ExitRow, ctx: Record<string, any>): Promise<Done | null> {
    const f = prev.settlement && prev.settlement.state === 'prepared' ? prev.settlement.figures : null
    if (!f) return null
    let e: Record<string, any> | null = null
    try {
      e = await store.value.transactStaff(async (tx) => (await tx.get('Employee Record', prev.employeeId)) as Record<string, any> | null)      // a transaction read is always the server's answer, never an offline copy
    } catch {
      e = null
    }
    if (!e) return fail('Could not read the employee record from the server. Nothing was changed. Try again when the connection is back.')
    ctx.emp = { ...((ctx.emp as Record<string, any>) || {}), ...e, _id: prev.employeeId }
    const n = (v: unknown) => Math.max(0, Math.round(Number(v) || 0))
    if (!!f.pieceSimple !== (e.payType === 'piecesimple')) return fail('The pay type of this person changed since the settlement was prepared. Nothing was approved. Press "Re-prepare the settlement" first.')
    if ((!f.pieceSimple && n(e.basicSalary) !== n(f.basic)) || n(e.advanceBalance) !== n(f.advance && f.advance.balance) || n(e.loanBalance) !== n(f.loan && f.loan.balance))
      return fail('The salary, loan or advance of this person changed since the settlement was prepared. Nothing was approved. Press "Re-prepare the settlement" first.')
    return null
  }
  const approve = (id: string, note: string, rev?: number) =>
    mutate(id, (p, c) => X.hexitApproveBuild(p, note, who.u.value, who.name.value, serverNow(), c), { title: 'Exit settlement approved', words: (p, d) => `${p.employeeName}, net ${d.settlement.net}`, done: 'Settlement approved.' }, rev, approveEnrich)
  /** hexitPayrollGuard: null when the person may be paid for the period; {code,message} when not. Switch off = null. The exit unreadable = refused (fail closed). */
  async function payrollGuard(empId: string, period: { periodStart: string; periodEnd: string }): Promise<{ code: string; message: string } | null> {
    if (!pol.value.active) return null
    try {
      const row = await store.value.getRaw<ExitRow>('Employee Exit', empId)
      return X.hexitPayrollBlock(row, period, pol.value)
    } catch {
      return { code: 'exit-unread', message: 'The employee exit record could not be read, so this payslip was not saved.' }
    }
  }
  return { status, rows, busy, writeOn, canManage, pol, today, groups, startable, load, start, edit, move, tick, close, suggestPayFrom, preview, prepare, approve, payrollGuard }
})
