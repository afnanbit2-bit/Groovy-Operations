// Leave: the worker's own requests and balances, and the approvers' queue. Reads and writes go only through ScopedStore.
//  - the switch: hrm_policies/main.leaveActive (+ leaveFrom). OFF, unreadable or a day before leaveFrom = the "not switched on yet" state and NOTHING is written.
//    A worker cannot read hrm_policies (isOM() only), so a worker reads the owner-written copy of the six leave rules, hrm_policy_public/leave (logic/leaveMirror.ts). No copy
//    (not written yet, rules not published, unreadable) = the state is `unknown` and the worker is told to ask. The portal never guesses it is on.
//  - worker write: buildSelf -> createDoc, only when the `selfService` flag is on (today's rules refuse it).
//  - approver write: hleaveDecide's checks in the same order, then ONE whole-document write the rules judge (rev + 1, history appended).
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import { storedRow } from '@/data/registry'
import { useSession } from '@/auth/session'
import type { EmployeeRecord } from '@/data/types'
import * as L from '@/logic/leave'
import { LEAVE_MIRROR_DOC, leaveMirrorRead } from '@/logic/leaveMirror'
import { usePending, optimistic } from './p6'

export type SwitchState = 'loading' | 'on' | 'off' | 'unknown'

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

  const isStaff = computed(() => session.role.value !== 'worker')
  /** The login name an approval is made under. A simulated session has no real one: it acts as the matching approver. */
  const actingAs = computed(() => (session.isDev.value || session.isQa.value ? (session.role.value === 'owner' ? 'afnan' : 'mustafa') : session.username.value || ''))
  const canDecide = computed(() => isStaff.value && !session.isQa.value && L.leaveCan(actingAs.value))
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
        // a worker: the copy only (never hrm_policies, which the rules refuse). The holiday list is not in it, so rawPolicy stays empty (a worker's own request would not skip a public holiday: flagged in the PR, selfService is off today).
        const copy = leaveMirrorRead(await s.get<Record<string, unknown>>('Policy Public', LEAVE_MIRROR_DOC))
        rawPolicy.value = {}
        policy.value = L.leavePolicy(copy || {})
        state.value = !copy ? 'unknown' : L.leaveActiveOn(policy.value, today.value) ? 'on' : 'off'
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
      status.value = 'ready'
    } catch {
      status.value = 'error'
      error.value = 'Could not load the leave requests. Check your connection and try again.'
    }
  }

  const myEmpId = async () => store.value.resolveEmpId()
  const balanceFor = (empId: string, y: string = year.value) => L.balance(policy.value, rows.value, empId, y)

  function emp(id: string): L.EmpLike | null {
    const e = people.value.find((p) => p.name === id)
    return e ? { _id: e.name, name: e.employee_name, username: e.user_id } : null
  }

  /** The worker's OWN request (mock leave-self). Writes nothing unless leave is on and the caller has the selfService flag. */
  async function submitSelf(input: L.LeaveInput, flagOn: boolean): Promise<Done> {
    if (state.value !== 'on') return fail(readFault.value ? 'Could not read the leave settings or the people list (connection problem). Nothing was saved. Try again when the connection is back.' : 'Leave is not switched on yet. Nothing was sent.')
    if (!flagOn) return fail('Sending your own request needs new rules published first. Ask Mustafa, Afnan or Ammar to enter it for you.')
    const id = await myEmpId()
    const me = { _id: id || '', name: session.name.value, username: session.username.value || '' }
    if (!id || !me.username) return fail('Your employee record is not linked to this login yet, so a request cannot be sent as you.')
    const b = L.buildSelf(me, input, session.name.value, Date.now(), { policy: policy.value, holidayOf: holidayOf.value, today: today.value, requests: rows.value.filter((r) => r.employeeId === id) })
    if ('error' in b) return fail(b.error)
    try {
      const newId = await store.value.createDoc('Leave Application', b.data as unknown as Record<string, unknown>)
      rows.value = [{ ...b.data, _id: newId } as L.LeaveRow, ...rows.value]
      return { ok: true, message: 'Request sent. It now waits for approval.' }
    } catch (e) {
      return fail(isDenied(e) ? 'Not saved: the rules do not allow it yet (they need publishing in the Firebase Console).' : 'Not saved: ' + ((e as Error).message || 'try again'))
    }
  }

  /** An approver enters leave for a person (mock "New request" tab). The approver check is the original's (afnan, ammar, mustafa). */
  async function submitOnBehalf(empId: string, input: L.LeaveInput): Promise<Done> {
    if (!canDecide.value) return fail('Only Afnan, Ammar and Mustafa can enter leave.')
    const e = emp(empId)
    if (!e) return fail(readFault.value ? 'Could not read the leave settings or the people list (connection problem). Nothing was saved. Try again when the connection is back.' : 'Pick a person.')
    if (state.value !== 'on') return fail(readFault.value ? 'Could not read the leave settings or the people list (connection problem). Nothing was saved. Try again when the connection is back.' : 'Leave is not switched on yet. Nothing was saved.')
    let theirs: L.LeaveRow[]
    try {
      theirs = (await store.value.list<Record<string, unknown>>('Leave Application', { employee: empId }, { fresh: true })).map((r) => storedRow<L.LeaveRow>('Leave Application', r))
    } catch {
      return fail("Could not read this person's leave from the server, so overlap and balance cannot be checked. Nothing was saved. Try again when the connection is back.")
    }
    const b = L.buildLeave(e, input, actingAs.value, session.name.value, Date.now(), { policy: policy.value, holidayOf: holidayOf.value, today: today.value, requests: theirs })
    if ('error' in b) return fail(b.error)
    try {
      const newId = await store.value.createDoc('Leave Application', b.data as unknown as Record<string, unknown>)
      rows.value = [{ ...b.data, _id: newId } as L.LeaveRow, ...rows.value]
      return { ok: true, message: 'Leave request saved. It is pending until an approver decides.' }
    } catch (err) {
      return fail(isDenied(err) ? 'Not saved: the rules do not allow it yet (firestore.rules needs publishing in the Firebase Console).' : 'Not saved: ' + ((err as Error).message || 'try again'))
    }
  }

  /** hleaveDecide: fresh read of the person's requests, build, payslip guard, ONE write. */
  const pendingIds = usePending()
  async function decide(id: string, action: L.LeaveAction, note: string, opts: { confirmApproved?: boolean } = {}): Promise<Done> {
    if (!canDecide.value) return fail('Only Afnan, Ammar and Mustafa can decide leave.')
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
    const ctx = { emp: emp(prev.employeeId) ?? { username: prev.employeeUsername }, policy: policy.value, requests: theirs }
    const pre = L.decideLeave(prev, action, note, actingAs.value, session.name.value, Date.now(), ctx)
    if ('error' in pre) return fail(pre.error)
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

  return { policy, state, rows, pendingIds, people, status, error, readFault, today, year, isStaff, actingAs, canDecide, holidayOf, active, load, myEmpId, balanceFor, emp, submitSelf, submitOnBehalf, decide }
})
