// Shift requests. Reads and writes only through ScopedStore (`shift_requests`, a NEW collection: rules proposal rules/shift_requests.rules.txt).
// Afnan, Ammar and Mustafa create a request on a person's behalf and answer it; Arfat and the read-only QA account only look. A decision is a patch of
// the five decision keys, then the same two follow-ups every approval in the portal ends with: an activity row and a notice to the person.
// Writes need VITE_SHIFT_REQUESTS_WRITE (default ON, =off turns it off); the QA account never writes. An approved request is read by the attendance and
// payroll readers (stores/attendance.ts readShiftRequests), so it changes that person's shift for its days in every number.
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import { storedRow } from '@/data/registry'
import * as R from '@/logic/shiftRequests'
import { fail, logActivity, notify, ok, refused, later, usePending, optimistic, useActor } from './p6'
import { useAttendanceStore } from './attendance'
import type { Done } from './leave'
import { isActiveEmployee } from '@/logic/active'
import { fmtDate } from '@/logic/format'

export const useShiftRequestsStore = defineStore('shiftRequests', () => {
  const store = useStore()
  const who = useActor()
  const att = useAttendanceStore()
  const rows = ref<R.ShiftReq[]>([])
  const status = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const canAnswer = computed(() => who.isStaff.value && !who.readOnly.value && R.canAnswer(who.u.value))
  const writeOn = computed(() => who.on('shiftRequestsWrite'))
  const people = computed(() => att.people.filter(isActiveEmployee))

  async function load() {
    status.value = 'loading'
    try {
      await att.loadBase()
      const list = await store.value.list<Record<string, unknown>>('Shift Request', {}, { fresh: true })
      rows.value = list.map((r) => storedRow<R.ShiftReq>('Shift Request', r)).sort(R.byNewest)
      status.value = 'ready'
    } catch (e) {
      status.value = isDenied(e) ? 'denied' : 'error'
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
    const b = R.buildRequest(input, people.value, who.u.value, who.name.value, Date.now())
    if ('error' in b) return fail(b.error)
    try {
      const id = await store.value.addStaff('Shift Request', () => b.data as unknown as Record<string, unknown>)
      rows.value = [{ ...b.data, _id: id }, ...rows.value]
      return ok('Request added to the inbox.')
    } catch (e) {
      return refused(e)
    }
  }

  const pendingIds = usePending()
  /** Approve or reject a waiting request, with an optional note. Judged on the rows on screen; the row flips at once and rolls back if the write is refused. */
  async function answer(id: string, action: 'approve' | 'reject', note = ''): Promise<Done> {
    const g = gate()
    if (g) return g
    if (pendingIds.value.has(id)) return fail('Already saving.')
    const prev = rows.value.find((r) => r._id === id) || null
    const d = R.decide(prev, action, who.u.value, who.name.value, Date.now(), note)
    if ('error' in d) return fail(d.error)
    const done: R.ShiftReq = { ...(prev as R.ShiftReq), ...d.patch, _id: id }
    const snap = prev as R.ShiftReq
    const verb = action === 'approve' ? 'approved' : 'rejected'
    const name = done.employeeName
    const lab = R.TEMPLATE_WORD(done.shift)
    const r = optimistic({
      pending: pendingIds, key: id, failWhat: 'Not saved',
      ok: action === 'approve' ? `Approved. ${name} is on ${lab} for those dates.` : `Rejected. ${name} stays on the usual shift.`,
      apply: () => (rows.value = rows.value.map((x) => (x._id === id ? done : x))),
      rollback: () => (rows.value = rows.value.map((x) => (x._id === id ? snap : x))),
      // the server's copy is checked INSIDE the background write: a request someone else already answered cannot be answered twice (the row then goes back)
      write: async () => {
        const cur = await store.value.get<Record<string, unknown>>('Shift Request', id).catch(() => null)
        const sd = R.decide(cur ? storedRow<R.ShiftReq>('Shift Request', cur) : null, action, who.u.value, who.name.value, Date.now(), note)
        if ('error' in sd) throw new Error(sd.error)
        await store.value.updateStaff('Shift Request', id, sd.patch as unknown as Record<string, unknown>)
      },
      after: () => {
        const emp = att.people.find((p) => p._id === done.employeeId)
        later(logActivity(action === 'approve' ? 'Shift request approved' : 'Shift request rejected', `${done.employeeName}: ${R.shiftLabel(att.rawPolicy, done.shift)}, ${fmtDate(done.fromDate)} to ${fmtDate(done.toDate)}`, who.actor.value, who.session.role.value))
        if (emp?.username) later(notify({ ...R.noticeFor(done, verb, att.rawPolicy), forUser: String(emp.username), relatedTo: id }))
      },
    })
    if (r.ok && action === 'approve') r.message += R.overlapNote(rows.value, id)
    return r
  }

  return { rows, status, pendingIds, canAnswer, writeOn, people, load, create, answer }
})
