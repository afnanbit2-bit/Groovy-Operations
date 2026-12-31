// Shift requests. Reads and writes only through ScopedStore (`shift_requests`, a NEW collection: rules proposal rules/shift_requests.rules.txt).
// Afnan, Ammar and Mustafa create a request on a person's behalf and answer it; Arfat and the read-only QA account only look. A decision is a patch of
// the five decision keys, then the same two follow-ups every approval in the portal ends with: an activity row and a notice to the person.
// Writes need VITE_SHIFT_REQUESTS_WRITE (default ON, =off turns it off); the QA account never writes. An approved request is read by the attendance and
// payroll readers (stores/attendance.ts readShiftRequests), so it changes that person's shift for its days in every number.
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { slipGuard, todayKarachi } from '@/logic/leave'
import { isDenied } from '@/data/types'
import { hrWords } from '@/logic/staffLabel'
import { storedRow } from '@/data/registry'
import * as R from '@/logic/shiftRequests'
import { fail, logActivity, notify, ok, refused, later, usePending, optimistic, useActor } from './p6'
import { useAttendanceStore } from './attendance'
import type { Done } from './leave'
import { isActiveEmployee } from '@/logic/active'
import { rowsFor } from '@/logic/departments'
import { useDepartmentsStore } from './departments'
import { ensureServerClock, serverNow } from '@/lib/serverClock'

export const useShiftRequestsStore = defineStore('shiftRequests', () => {
  const store = useStore()
  const who = useActor()
  const att = useAttendanceStore()
  const deptStore = useDepartmentsStore()
  const rows = ref<R.ShiftReq[]>([])
  const status = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const canAnswer = computed(() => who.isStaff.value && !who.readOnly.value && R.canAnswer(who.u.value, who.codes.value))
  const writeOn = computed(() => who.on('shiftRequestsWrite'))
  const people = computed(() => att.people.filter(isActiveEmployee))
  /** Every department the dialog offers (the Departments page's list: built-in, added by hand, and names found on people). */
  const departments = computed(() => rowsFor(deptStore.config, people.value).map((r) => r.name))
  /** The standing request in force for each department (read-only note on the Departments page). */
  const standing = computed(() => R.standingByDept(rows.value))

  async function load() {
    status.value = 'loading'
    try {
      await Promise.all([att.loadBase(), deptStore.load()])
      const list = await store.value.list<Record<string, unknown>>('Shift Request', {}, { fresh: true })
      rows.value = list.map((r) => storedRow<R.ShiftReq>('Shift Request', r)).sort(R.byNewest)
      status.value = 'ready'
    } catch (e) {
      status.value = isDenied(e) ? 'denied' : 'error'
    }
  }

  /** Only the approved requests, for the Departments page's standing note. A refusal or a network problem leaves it empty; nothing is shown that was not read. */
  async function loadApproved() {
    try {
      const list = await store.value.list<Record<string, unknown>>('Shift Request', { status: 'approved' }, { fresh: true })
      rows.value = list.map((r) => storedRow<R.ShiftReq>('Shift Request', r)).sort(R.byNewest)
    } catch {
      rows.value = []
    }
  }

  const gate = (): Done | null => {
    if (who.readOnly.value) return fail('This is the read-only test account. Nothing can be saved or changed.')
    if (!canAnswer.value) return fail(R.VIEW_ONLY_TEXT)
    if (!writeOn.value) return fail('Shift requests are switched off in this build (VITE_SHIFT_REQUESTS_WRITE). Nothing was changed.')
    return null
  }

  /** "New request": records a request on a person's behalf. It starts as waiting. */
  async function create(input: R.ReqInput): Promise<Done> {
    const g = gate()
    if (g) return g
    await ensureServerClock()
    const b = R.buildRequest(input, people.value, who.u.value, who.name.value, serverNow(), departments.value)
    if ('error' in b) return fail(b.error)
    try {
      const id = await store.value.addStaff('Shift Request', () => b.data as unknown as Record<string, unknown>)
      rows.value = [{ ...b.data, _id: id }, ...rows.value]
      return ok('Request added to the inbox.')
    } catch (e) {
      return refused(e)
    }
  }

  /** '' when no day this request touches is inside a PAID payslip of anyone it applies to; else the refusal. Fails closed when the payslips cannot be read. */
  async function paidGuard(req: R.ShiftReq): Promise<string> {
    const days = R.guardDays(req, todayKarachi())
    if (!days.length) return ''
    const dept = String(req.department ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
    const ids = R.isDeptRequest(req) ? att.people.filter((p) => isActiveEmployee(p) && dept && String(p.department ?? '').trim().replace(/\s+/g, ' ').toLowerCase() === dept).map((p) => p._id as string) : [req.employeeId]
    try {
      const lists = await Promise.all(ids.map((eid) => store.value.list<Record<string, unknown>>('Salary Slip', { employee: eid }, { fresh: true })))
      for (let i = 0; i < ids.length; i++) {
        const g = slipGuard(ids[i], days, lists[i].map((s) => ({ employeeId: s.employee as string, status: s.status as string, periodStart: s.start_date as string, periodEnd: s.end_date as string, month: s.month as string })))
        if (g.block) return g.block.replace('so leave on it cannot be changed', 'so the shift on it cannot be changed')
      }
      return ''
    } catch {
      return 'Could not read the payslips, so it cannot be checked that these days are not already paid. Nothing was changed. Try again when the connection is back.'
    }
  }

  const pendingIds = usePending()
  /** Approve or reject a waiting request, with an optional note. Judged on the rows on screen; the row flips at once and rolls back if the write is refused. */
  async function answer(id: string, action: 'approve' | 'reject', note = ''): Promise<Done> {
    const g = gate()
    if (g) return g
    if (pendingIds.value.has(id)) return fail('Already saving.')
    const prev = rows.value.find((r) => r._id === id) || null
    await ensureServerClock()
    const d = R.decide(prev, action, who.u.value, who.name.value, serverNow(), note, who.codes.value)
    if ('error' in d) return fail(hrWords(d.error))
    // a paid payslip is final: an approval that changes the shift of a day inside one is refused (the same check corrections, leave and overtime make, from a fresh read of the payslips)
    if (action === 'approve') {
      const g = await paidGuard(prev as R.ShiftReq)
      if (g) return fail(g)
    }
    const done: R.ShiftReq = { ...(prev as R.ShiftReq), ...d.patch, _id: id }
    const snap = prev as R.ShiftReq
    const verb = action === 'approve' ? 'approved' : 'rejected'
    const name = done.employeeName
    const lab = R.TEMPLATE_WORD(done.shift)
    const r = optimistic({
      pending: pendingIds, key: id, failWhat: 'Not saved',
      ok: action === 'approve' ? `Approved. ${name} is on ${lab} ${R.isStanding(done) ? 'from now on' : 'for those dates'}.` : `Rejected. ${name} stays on the usual shift.`,
      apply: () => (rows.value = rows.value.map((x) => (x._id === id ? done : x))),
      rollback: () => (rows.value = rows.value.map((x) => (x._id === id ? snap : x))),
      // the server's copy is checked INSIDE the background write: a request someone else already answered cannot be answered twice (the row then goes back)
      write: async () => {
        const cur = await store.value.get<Record<string, unknown>>('Shift Request', id).catch(() => null)
        const sd = R.decide(cur ? storedRow<R.ShiftReq>('Shift Request', cur) : null, action, who.u.value, who.name.value, serverNow(), note, who.codes.value)
        if ('error' in sd) throw new Error(hrWords(sd.error))
        await store.value.updateStaff('Shift Request', id, sd.patch as unknown as Record<string, unknown>)
      },
      after: () => {
        const emp = att.people.find((p) => p._id === done.employeeId)
        later(logActivity(action === 'approve' ? 'Shift request approved' : 'Shift request rejected', `${done.employeeName}: ${R.shiftLabel(att.rawPolicy, done.shift, done)}, ${R.periodText(done, 'approved').from} to ${R.periodText(done, 'approved').to}`, who.actor.value, who.session.role.value))
        if (emp?.username) later(notify({ ...R.noticeFor(done, verb, att.rawPolicy), forUser: String(emp.username), relatedTo: id }))
      },
    })
    if (r.ok && action === 'approve') r.message += R.overlapNote(rows.value, id)
    return r
  }

  return { rows, status, pendingIds, canAnswer, writeOn, people, departments, standing, load, loadApproved, create, answer }
})
