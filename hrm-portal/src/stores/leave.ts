// Leave: the worker's own requests and balances, and the approvers' queue. Reads and writes go only through ScopedStore.
//  - the switch: hrm_policies/main.leaveActive (+ leaveFrom). OFF or unreadable = the "not switched on yet" state and NOTHING is written. A day before leaveFrom, with leave on, is
//    `upcoming` for a worker: the rules are shown ("Leave opens on 1 Jan 2027"), no days left and no form.
//    A worker cannot read hrm_policies (isOM() only), so a worker reads the owner-written copy of the leave rules, hrm_policy_public/leave (logic/leaveMirror.ts). No copy
//    (not written yet, rules not published, unreadable) = the state is `unknown` and the worker is told to ask. The portal never guesses it is on.
//  - leave rules v2: what an absence with no request comes off (Annual, then Casual) is DERIVED here from the person's absences (the attendance feed), their requests and the reversals
//    (leave_adjustments) by logic/leave.ts allocate: the same function payroll uses. Nothing about it is stored except a reversal.
//  - worker write: buildSelf -> createDoc, only when the `selfService` flag is on (rules: hleaveSelfOk, own record, pending only; no edit or withdraw).
//  - approver write: hleaveDecide's checks in the same order, then ONE whole-document write the rules judge (rev + 1, history appended).
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import { storedRow } from '@/data/registry'
import { useSession } from '@/auth/session'
import type { EmployeeRecord } from '@/data/types'
import * as L from '@/logic/leave'
import { hrWords } from '@/logic/staffLabel'
import { LEAVE_MIRROR_DOC, leaveMirrorHolidays, leaveMirrorRead } from '@/logic/leaveMirror'
import { provisionalJoinDate, usableJoinDate } from '@/logic/attendance'
import { useAttendanceStore } from './attendance'
import { usePersonNamesStore } from './personNames'
import { logActivity } from './p6'
import { usePending, optimistic } from './p6'
import type { Absence, AdjustmentLike, AutoEvent } from '@/logic/leave'
import { ensureServerClock, serverNow } from '@/lib/serverClock'

export type SwitchState = 'loading' | 'on' | 'off' | 'unknown' | 'upcoming'

export interface Done {
  ok: boolean
  message: string
  needsConfirm?: boolean
}
const fail = (message: string, extra: Partial<Done> = {}): Done => ({ ok: false, message, ...extra })

export const useLeaveStore = defineStore('leave', () => {
  const store = useStore()
  const session = useSession()
  const policy = ref<L.LeavePolicy>(L.leavePolicy({}))
  const rawPolicy = ref<Record<string, unknown>>({})
  const state = ref<SwitchState>('loading')
  const rows = ref<L.LeaveRow[]>([])
  const people = ref<EmployeeRecord[]>([])
  const status = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const error = ref('')
  /** a read failed for a reason other than the rules (a connection fault): the screens say so instead of "not switched on" / "Pick a person" */
  const readFault = ref(false)
  const today = ref(L.todayKarachi())
  const adjustments = ref<AdjustmentLike[]>([])
  /** each person's absences with no request this leave year (staff: everyone; a worker: themselves) */
  const absences = ref<Record<string, Absence[]>>({})
  const autoStatus = ref<'idle' | 'loading' | 'ready' | 'unread'>('idle')
  /** a worker's copy of the public-holiday dates (hrm_policy_public/leave.leaveHolidays) */
  const copyHolidays = ref<string[]>([])
  /** each person's usable join date (a real day that is not the batch-seed placeholder); a missing one means eligible for Annual. A worker: only themselves. */
  const joins = ref<Record<string, string>>({})

  const isStaff = computed(() => session.role.value !== 'worker')
  /** The login name an approval is made under. A simulated session has no real one: it acts as the matching approver. */
  const actingAs = computed(() => (session.isDev.value || session.isQa.value ? (session.role.value === 'owner' ? 'afnan' : 'mustafa') : session.username.value || ''))
  const canDecide = computed(() => isStaff.value && !session.isQa.value && L.leaveApprover(policy.value, actingAs.value, session.codes.value))
  /** the login is rules-allowed to save a decision but an owner took them off the approvers list: said plainly on the screens */
  const notListed = computed(() => isStaff.value && !session.isQa.value && L.leaveCan(actingAs.value, session.codes.value) && !L.approverListed(policy.value, actingAs.value, session.codes.value))
  /** listed as an approver but not one of the three logins the rules accept: sees no Reverse button, only a note */
  const askAnother = computed(() => isStaff.value && !session.isQa.value && L.approverListed(policy.value, actingAs.value, session.codes.value) && !L.leaveCan(actingAs.value, session.codes.value))
  const holidayOf = computed(() => L.holidayFn(rawPolicy.value))
  const active = computed(() => state.value === 'on')
  const year = computed(() => L.leaveYearOf(today.value, policy.value.yearStart))

  async function load(force = false) {
    if (!force && status.value === 'ready') return
    const s = store.value
    status.value = 'loading'
    error.value = ''
    readFault.value = false
    today.value = L.todayKarachi()
    // 1. the switch
    try {
      if (!isStaff.value) {
        // a worker: the copy only (never hrm_policies, which the rules refuse). The public holidays come from the copy too (copyHolidays), so rawPolicy stays empty.
        const copy = leaveMirrorRead(await s.get<Record<string, unknown>>('Policy Public', LEAVE_MIRROR_DOC))
        rawPolicy.value = {}
        policy.value = L.leavePolicy(copy || {})
        copyHolidays.value = leaveMirrorHolidays(copy)
        state.value = !copy ? 'unknown' : L.leaveActiveOn(policy.value, today.value) ? 'on' : policy.value.active && policy.value.from && today.value < policy.value.from ? 'upcoming' : 'off'
      } else {
        const p = await s.get<Record<string, unknown>>('Policy', 'main')
        const flat: Record<string, unknown> = {}
        if (p) {
          flat.leaveActive = p.leave_active
          flat.leaveFrom = p.leave_from
          flat.leaveYearStart = p.leave_year_start
          flat.leaveDaysAnnual = p.leave_days_annual
          flat.leaveDaysCasual = p.leave_days_casual
          flat.leaveDaysSick = p.leave_days_sick
          flat.leaveHalfDayValue = p.leave_half_day_value
          flat.leaveHalfDayMonthlyCap = p.leave_half_day_monthly_cap
          flat.leaveAutoDeduct = p.leave_auto_deduct
          flat.leaveAnnualAfterMonths = p.leave_annual_after_months
          flat.leaveApprovers = p.leave_approvers
          flat.shiftTemplatesActive = p.shift_templates_active
          flat.shiftTemplatesFrom = p.shift_templates_from
          flat.holidays = p.holidays
        }
        rawPolicy.value = flat
        policy.value = L.leavePolicy(flat)
        state.value = L.leaveActiveOn(policy.value, today.value) ? 'on' : 'off'
      }
    } catch (e) {
      policy.value = L.leavePolicy({})
      readFault.value = !isDenied(e)
      state.value = 'unknown' // refused by the rules (a worker) or unreadable: never assumed on
    }
    // A worker whose copy of the leave rules is missing has the switch `unknown`. Their OWN requests are still readable (the rules let them), so they are loaded:
    // what they used and what waits is true without the policy. What is LEFT needs the yearly days, so it is shown only when the copy exists (LeaveSelf.vue).
    if (state.value !== 'on' && !(state.value === 'unknown' && !isStaff.value)) {
      rows.value = []
      status.value = 'ready'
      return
    }
    autoStatus.value = 'idle'
    // 2. the requests (a worker: own, by login name; an approver: all) and, for an approver, the people
    try {
      const list = await s.list<Record<string, unknown>>('Leave Application')
      let mapped = list.map((r) => storedRow<L.LeaveRow>('Leave Application', r))
      // The query is by login name (what the rule can prove); like hleaveMine, keep only the rows of THIS employee record (a twin record may share the name).
      if (!isStaff.value) {
        const mine = await myEmpId()
        if (mine) mapped = mapped.filter((r) => r.employeeId === mine)
      }
      rows.value = mapped.sort((a, b) => String(b.from).localeCompare(String(a.from)))
      if (isStaff.value) {
        try {
          people.value = await s.list<EmployeeRecord>('Employee')
        } catch (e) {
          people.value = []
          if (!isDenied(e)) {
            readFault.value = true
            throw e // a connection fault: the whole screen says so, not "Pick a person."
          }
        }
      }
      await loadJoins()
      status.value = 'ready'
      void loadAuto(true)
    } catch {
      status.value = 'error'
      error.value = 'Could not load the leave requests. Check your connection and try again.'
    }
  }

  const myEmpId = async () => store.value.resolveEmpId()
  /** Join dates for the Annual-after-N-months rule. A read that fails leaves nobody held back (unknown = eligible). */
  async function loadJoins() {
    joins.value = {}
    if (policy.value.annualAfter <= 0) return
    try {
      const att = useAttendanceStore()
      await att.loadBase()
      const seed = isStaff.value ? provisionalJoinDate(att.people) : null
      const m: Record<string, string> = {}
      for (const e of att.people) m[e._id] = usableJoinDate(e, seed)
      joins.value = m
    } catch {
      joins.value = {}
    }
  }
  const joinOf = (empId: string) => joins.value[empId] || ''
  /** The day this person's Annual leave starts ('' = no wait). */
  const annualFrom = (empId: string) => L.annualStart(policy.value, joinOf(empId))
  /** True when Annual leave has not started for this person today: no Annual balance, tile or request. */
  const annualHeld = (empId: string) => !!annualFrom(empId) && today.value < annualFrom(empId)
  const autoWanted = computed(() => state.value === 'on' && L.autoOn(policy.value, today.value))
  /**
   * What each absence this leave year came off, worked out from the attendance feed (staff: everyone; a worker: their own punches). Runs in the background after the requests load; the
   * screens show the figures without it until it is `ready`, and say so when it is `unread`. Never writes anything.
   */
  async function loadAuto(force = false) {
    if (!autoWanted.value) {
      absences.value = {}
      adjustments.value = []
      autoStatus.value = 'ready'
      return
    }
    if (!force && (autoStatus.value === 'ready' || autoStatus.value === 'loading')) return
    const run = loadAutoNow()
    const tracked = run.finally(() => {
      if (autoRead === tracked) autoRead = null
    })
    autoRead = tracked
    return tracked
  }
  /** the read of the whole leave year that is running now, if any (the screen starts one when it opens) */
  let autoRead: Promise<void> | null = null
  async function loadAutoNow() {
    autoStatus.value = 'loading'
    try {
      adjustments.value = (await store.value.list<Record<string, unknown>>('Leave Adjustment')).map((r) => storedRow<AdjustmentLike>('Leave Adjustment', r))
      const from = L.autoFromDay(policy.value, today.value)
      const end = L.addDays(today.value, -1)
      const att = useAttendanceStore()
      if (end < from) {
        absences.value = {}
        autoStatus.value = 'ready'
      } else if (isStaff.value) {
        const r = await att.loadAbsences(from, end)
        absences.value = r.byEmp
        autoStatus.value = r.unread ? 'unread' : 'ready'
      } else {
        const id = await myEmpId()
        const approved: Record<string, { half: boolean }> = {}
        for (const r of rows.value) if (r.status === 'approved' && L.leaveTypeOk(r.type)) for (const d of r.dates || []) approved[d] = { half: r.halfDay === true }
        const r = id ? await att.loadOwnAbsences(from, end, copyHolidays.value, approved) : null
        absences.value = id && r ? { [id]: r.list } : {}
        autoStatus.value = r && r.unread ? 'unread' : 'ready'
      }
    } catch {
      autoStatus.value = 'unread'
    }
  }
  const autoFor = (empId: string) => (autoStatus.value === 'ready' && autoWanted.value ? { absences: absences.value[empId] || [], adjustments: adjustments.value } : undefined)
  const balanceFor = (empId: string, y: string = year.value) => L.balance(policy.value, rows.value, empId, y, autoFor(empId), joinOf(empId))
  /** The days taken automatically this leave year for one person (newest first), with their reversals. */
  const autoEvents = (empId: string, y: string = year.value): AutoEvent[] => (autoFor(empId) ? L.allocate(policy.value, rows.value, empId, y, absences.value[empId] || [], adjustments.value, joinOf(empId)).events.slice().reverse() : [])

  /** The auto context a check needs, or a refusal text when auto-deduct is in force but the absences could not be read (the check would be a guess). */
  async function autoCtx(empId: string): Promise<{ absences: Absence[]; adjustments: AdjustmentLike[] } | { refuse: string } | undefined> {
    if (!autoWanted.value) return undefined
    // the screen already started the whole-year read when it opened: wait for that one instead of starting a second, from scratch
    if (autoStatus.value === 'loading' && autoRead) await autoRead
    if (autoStatus.value !== 'ready') await loadAuto(true)
    const a = autoFor(empId)
    return a || { refuse: 'Could not read the attendance days, so the days that come off automatically cannot be checked. Nothing was saved. Try again when the connection is back.' }
  }

  function emp(id: string): L.EmpLike | null {
    const e = people.value.find((p) => p.name === id)
    return e ? { _id: e.name, name: e.employee_name, username: e.user_id } : null
  }

  /** The worker's OWN request (mock leave-self). Writes nothing unless leave is on and the caller has the selfService flag. */
  async function submitSelf(input: L.LeaveInput, flagOn: boolean): Promise<Done> {
    if (state.value !== 'on') return fail(readFault.value ? 'Could not read the leave settings or the people list (connection problem). Nothing was saved. Try again when the connection is back.' : 'Leave is not switched on yet. Nothing was sent.')
    if (!flagOn) return fail('Sending your own request needs new rules published first. Ask HR to enter it for you.')
    const id = await myEmpId()
    const me = { _id: id || '', name: await usePersonNamesStore().ownName(), username: session.username.value || '' }
    if (!id || !me.username) return fail('Your employee record is not linked to this login yet, so a request cannot be sent as you.')
    const au = await autoCtx(id)
    if (au && 'refuse' in au) return fail(au.refuse)
    await ensureServerClock()
    const b = L.buildSelf(me, input, me.name, serverNow(), { policy: policy.value, holidayOf: holidayOf.value, today: today.value, requests: rows.value.filter((r) => r.employeeId === id), join: joinOf(id), noPast: !isStaff.value, afterAbsences: !isStaff.value, ...(au || {}) })
    if ('error' in b) return fail(hrWords(b.error))
    try {
      const newId = await store.value.createDoc('Leave Application', b.data as unknown as Record<string, unknown>)
      rows.value = [{ ...b.data, _id: newId } as L.LeaveRow, ...rows.value]
      return { ok: true, message: 'Sent to HR. It is pending until HR decides.' }
    } catch (e) {
      return fail(isDenied(e) ? 'Could not save. You do not have permission for this change. Tell HR.' : 'Not saved: ' + ((e as Error).message || 'try again'))
    }
  }

  /** An approver enters leave for a person (mock "New request" tab). The approver check is the original's (afnan, ammar, mustafa). */
  async function submitOnBehalf(empId: string, input: L.LeaveInput): Promise<Done> {
    if (!canDecide.value) return fail('Only HR can enter leave.')
    const e = emp(empId)
    if (!e) return fail(readFault.value ? 'Could not read the leave settings or the people list (connection problem). Nothing was saved. Try again when the connection is back.' : 'Pick a person.')
    if (state.value !== 'on') return fail(readFault.value ? 'Could not read the leave settings or the people list (connection problem). Nothing was saved. Try again when the connection is back.' : 'Leave is not switched on yet. Nothing was saved.')
    let theirs: L.LeaveRow[]
    try {
      theirs = (await store.value.list<Record<string, unknown>>('Leave Application', { employee: empId }, { fresh: true })).map((r) => storedRow<L.LeaveRow>('Leave Application', r))
    } catch {
      return fail("Could not read this person's leave from the server, so overlap and balance cannot be checked. Nothing was saved. Try again when the connection is back.")
    }
    const au = await autoCtx(empId)
    if (au && 'refuse' in au) return fail(au.refuse)
    await ensureServerClock()
    const b = L.buildLeave(e, input, actingAs.value, session.name.value, serverNow(), { policy: policy.value, holidayOf: holidayOf.value, today: today.value, requests: theirs, join: joinOf(empId), codes: session.codes.value, ...(au || {}) })
    if ('error' in b) return fail(hrWords(b.error))
    try {
      const newId = await store.value.createDoc('Leave Application', b.data as unknown as Record<string, unknown>)
      rows.value = [{ ...b.data, _id: newId } as L.LeaveRow, ...rows.value]
      return { ok: true, message: 'Leave request saved. It is pending until an approver decides.' }
    } catch (err) {
      return fail(isDenied(err) ? 'Could not save. You do not have permission for this change. Tell HR.' : 'Not saved: ' + ((err as Error).message || 'try again'))
    }
  }

  /** hleaveDecide: fresh read of the person's requests, build, payslip guard, ONE write. */
  const pendingIds = usePending()
  async function decide(id: string, action: L.LeaveAction, note: string, opts: { confirmApproved?: boolean } = {}): Promise<Done> {
    if (!canDecide.value) return fail('Only HR can decide leave.')
    if (state.value !== 'on' && action === 'approve') return fail('Leave is switched off. An owner turns it on in Policy Engine (Leave Active).')
    const known = rows.value.find((r) => r._id === id)
    if (!known) return fail('That request could not be found. Refresh the page.')
    // every decision (reject included) re-reads the person's leave records from the server first and refuses a request that moved since the screen loaded
    let theirs: L.LeaveRow[]
    let prev: L.LeaveRow
    {
      try {
        theirs = (await store.value.list<Record<string, unknown>>('Leave Application', { employee: known.employeeId }, { fresh: true })).map((r) => storedRow<L.LeaveRow>('Leave Application', r))
      } catch {
        return fail('Could not read the leave records from the server. Nothing was changed. Try again when the connection is back.')
      }
      const found = theirs.find((r) => r._id === id)
      if (!found) return fail('That request no longer exists.')
      prev = found
      if (prev.rev !== known.rev || prev.status !== known.status) {
        rows.value = rows.value.map((r) => (r._id === id ? found : r))
        return fail('This request was changed by someone else. The list has been refreshed: look again.')
      }
    }
    const au = action === 'approve' ? await autoCtx(prev.employeeId) : undefined
    if (au && 'refuse' in au) return fail(au.refuse)
    const ctx = { emp: emp(prev.employeeId) ?? { username: prev.employeeUsername }, policy: policy.value, requests: theirs, join: joinOf(prev.employeeId), codes: session.codes.value, ...(au || {}) }
    await ensureServerClock()
    const pre = L.decideLeave(prev, action, note, actingAs.value, session.name.value, serverNow(), ctx)
    if ('error' in pre) return fail(hrWords(pre.error))
    if (action === 'approve' || (action === 'cancel' && prev.status === 'approved')) {
      let slips: Array<Record<string, unknown>>
      try {
        slips = await store.value.list<Record<string, unknown>>('Salary Slip', { employee: prev.employeeId }, { fresh: true })
      } catch {
        return fail("Could not read this person's payslips, so it cannot be checked that these days are not already paid. Nothing was changed. Try again when the connection is back.")
      }
      const g = L.slipGuard(prev.employeeId, prev.dates, slips.map((s) => ({ employeeId: s.employee as string, status: s.status as string, periodStart: s.start_date as string, periodEnd: s.end_date as string, month: s.month as string })))
      if (g.block) return fail(g.block)
      if (g.needsConfirm && !opts.confirmApproved) return fail(g.text, { needsConfirm: true })
    }
    if (action === 'reject') {
      const snap = prev
      const data = pre.data as unknown as Record<string, unknown>
      return optimistic({
        pending: pendingIds, key: id, ok: 'Leave rejected.', failWhat: 'Not saved',
        apply: () => (rows.value = rows.value.map((r) => (r._id === id ? ({ ...pre.data, _id: id } as L.LeaveRow) : r))),
        rollback: () => (rows.value = rows.value.map((r) => (r._id === id ? snap : r))),
        write: () => store.value.setStaff('Leave Application', id, data),
      })
    }
    try {
      await store.value.setStaff('Leave Application', id, pre.data as unknown as Record<string, unknown>)
    } catch (e) {
      return fail(isDenied(e) ? 'Not saved: the rules do not allow it.' : 'Not saved: ' + ((e as Error).message || 'try again'))
    }
    rows.value = rows.value.map((r) => (r._id === id ? ({ ...pre.data, _id: id } as L.LeaveRow) : r))
    return { ok: true, message: 'Leave ' + { approve: 'approved', reject: 'rejected', cancel: 'cancelled' }[action] + '.' }
  }

  /** each person's payslips (read when their row is opened), so a day inside a closed pay run shows as locked before anyone tries to reverse it */
  const slipsBy = ref<Record<string, L.SlipLike[]>>({})
  async function loadSlips(empId: string) {
    try {
      const slips = await store.value.list<Record<string, unknown>>('Salary Slip', { employee: empId }, { fresh: true })
      slipsBy.value = { ...slipsBy.value, [empId]: slips.map((x) => ({ employeeId: x.employee as string, status: x.status as string, periodStart: x.start_date as string, periodEnd: x.end_date as string, month: x.month as string })) }
    } catch {
      /* unread: lockOf says nothing, and reverse() reads them again and refuses if it cannot */
    }
  }
  /** '' = free, 'paid' = inside a paid pay run (locked), 'approved' = inside an approved, not yet paid one (asks first) */
  const lockOf = (empId: string, date: string): '' | 'paid' | 'approved' => {
    const g = L.slipGuard(empId, [date], slipsBy.value[empId] || [])
    return g.block ? 'paid' : g.needsConfirm ? 'approved' : ''
  }
  /**
   * Reverse a day taken automatically: an approver found the absence was approved. A reason of 5+ characters is required. The day goes back on the type it came off (stored on the
   * reversal). One stored record (leave_adjustments, id = person + date, create-only) and an activity line. A day inside a PAID payslip is locked; inside an approved one it asks first.
   */
  async function reverse(empId: string, date: string, reason: string, opts: { confirmApproved?: boolean } = {}): Promise<Done> {
    if (!canDecide.value) return fail(notListed.value ? 'You are not on the list of people who approve leave. An owner can add you in Policy.' : askAnother.value ? L.ASK_REVERSE : 'Only an approver can reverse a day.')
    const why = String(reason || '').trim()
    if (why.length < 5) return fail('Write why (at least 5 characters). It is kept with the reversal.')
    if (why.length > 300) return fail('Keep the reason under 300 characters.')
    if (state.value !== 'on' || !autoWanted.value) return fail('Nothing is taken automatically right now.')
    await loadAuto(true)
    if (autoStatus.value !== 'ready') return fail('Could not read the attendance days. Nothing was changed. Try again when the connection is back.')
    const ev = autoEvents(empId).find((x) => x.d === date)
    if (!ev) return fail('That day is not one that was taken automatically.')
    if (ev.reversed) return fail('That day was already reversed.')
    const type = ev.taken[0]?.type
    if (!type) return fail('Nothing came off that day (both kinds of leave were finished), so there is nothing to put back.')
    const e = emp(empId)
    if (!e) return fail('Pick a person.')
    let slips: Array<Record<string, unknown>>
    try {
      slips = await store.value.list<Record<string, unknown>>('Salary Slip', { employee: empId }, { fresh: true })
    } catch {
      return fail("Could not read this person's payslips, so it cannot be checked that this day is not already paid. Nothing was changed. Try again when the connection is back.")
    }
    const g = L.slipGuard(empId, [date], slips.map((s) => ({ employeeId: s.employee as string, status: s.status as string, periodStart: s.start_date as string, periodEnd: s.end_date as string, month: s.month as string })))
    if (g.block) return fail('This day is inside a closed pay run (a paid payslip), so it is locked and cannot be reversed. Nothing was changed.')
    if (g.needsConfirm && !opts.confirmApproved) return fail('This day is inside an approved payslip that is not paid yet. The payslip keeps its old figures until it is recalculated and approved again. Reverse anyway?', { needsConfirm: true })
    await ensureServerClock()
    const doc: AdjustmentLike = { employeeId: empId, employeeName: e.name, employeeUsername: e.username, date, type, days: ev.taken.reduce((a, t) => a + t.days, 0), reason: why, by: actingAs.value, byName: session.name.value, createdAt: serverNow() }
    try {
      await store.value.setStaff('Leave Adjustment', empId + '_' + date, doc as unknown as Record<string, unknown>)
    } catch (err) {
      return fail(isDenied(err) ? 'Could not save. You do not have permission for this change. Tell HR.' : 'Not saved: ' + ((err as Error).message || 'try again'))
    }
    adjustments.value = [...adjustments.value.filter((a) => !(a.employeeId === empId && a.date === date)), doc]
    void logActivity('Leave reversed', (e.name || empId) + ' · ' + date + ' · back on ' + type + ' · ' + why, { u: actingAs.value, name: session.name.value }, session.role.value)
    return { ok: true, message: 'Reversed. The day is back on ' + L.LEAVE_TYPE_INFO[type as L.LeaveType].label + '.' }
  }

  /** Staff screens: the employee record's name for a request row (a worker's own request may carry the login name). Workers get the stored name. */
  const nameOf = (r: { employeeId: string; employeeName: string }) => (isStaff.value ? emp(r.employeeId)?.name : '') || r.employeeName
  return { autoFor, nameOf, policy, joins, joinOf, annualFrom, annualHeld, state, rows, pendingIds, people, status, error, readFault, today, year, isStaff, actingAs, canDecide, notListed, askAnother, holidayOf, active, load, myEmpId, balanceFor, emp, submitSelf, submitOnBehalf, decide, adjustments, absences, autoStatus, autoWanted, autoEvents, loadAuto, copyHolidays, reverse, loadSlips, lockOf }
})
