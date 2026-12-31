// Attendance requests (worker asks, approver answers) and the worker's advance requests. All writes sit behind the `selfService`
// flag. A worker's advance request is a reason and a wish; HR decides the amount (stores/advances.ts). See DECISIONS.md "Phase 2 write paths".
import { usePending, optimistic, later, money } from './p6'
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import { storedRow } from '@/data/registry'
import { useSession } from '@/auth/session'
import * as A from '@/logic/requests'
import { slipGuard, todayKarachi } from '@/logic/leave'
import { useAttendanceStore } from './attendance'
import type { Done } from './leave'
import { ensureServerClock, serverNow } from '@/lib/serverClock'
import { usePersonNamesStore } from './personNames'

const fail = (message: string): Done => ({ ok: false, message })
const refused = (e: unknown, _what: string) => (isDenied(e) ? fail('Could not save. You do not have permission for this change. Tell HR.') : fail('Not saved: ' + ((e as Error).message || 'try again')))

export const useRequestsStore = defineStore('requests', () => {
  const store = useStore()
  const session = useSession()
  const names = usePersonNamesStore()
  const att = ref<A.AttRequest[]>([])
  const adv = ref<A.AdvanceRequest[]>([])
  const attStatus = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const advStatus = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const isStaff = computed(() => session.role.value !== 'worker')
  const actingAs = computed(() => (session.isDev.value || session.isQa.value ? (session.role.value === 'owner' ? 'afnan' : 'mustafa') : session.username.value || ''))

  /** `flagOn` false = the rules for this collection are not published: no query is made, the screen shows the honest state. */
  async function loadAtt(flagOn = true) {
    if (!flagOn) {
      attStatus.value = 'denied'
      return
    }
    attStatus.value = 'loading'
    try {
      const rows = await store.value.list<Record<string, unknown>>('Attendance Request')
      att.value = rows.map((r) => storedRow<A.AttRequest>('Attendance Request', r)).sort((a, b) => b.createdAt - a.createdAt)
      attStatus.value = 'ready'
      if (isStaff.value) void names.resolve(att.value)
    } catch (e) {
      attStatus.value = isDenied(e) ? 'denied' : 'error'
    }
  }
  async function loadAdv(flagOn = true) {
    if (!flagOn) {
      advStatus.value = 'denied'
      return
    }
    advStatus.value = 'loading'
    try {
      const rows = await store.value.list<Record<string, unknown>>('Advance Request')
      adv.value = rows.map((r) => storedRow<A.AdvanceRequest>('Advance Request', r)).sort((a, b) => b.requestedAt - a.requestedAt)
      advStatus.value = 'ready'
    } catch (e) {
      advStatus.value = isDenied(e) ? 'denied' : 'error'
    }
  }

  async function me() {
    const id = await store.value.resolveEmpId()
    const username = session.username.value || ''
    return id && username ? { id, name: await names.ownName(), username } : null
  }

  async function sendAtt(input: A.AttInput, flagOn: boolean): Promise<Done> {
    if (!flagOn) return fail('Sending a request needs new rules published first. Ask HR to correct the day for you.')
    const who = await me()
    if (!who) return fail('Your employee record is not linked to this login yet, so a request cannot be sent as you.')
    await ensureServerClock()
    const b = A.buildAttRequest(who, input, todayKarachi(), serverNow())
    if ('error' in b) return fail(b.error)
    try {
      const id = await store.value.createDoc('Attendance Request', b.data as unknown as Record<string, unknown>)
      att.value = [{ ...b.data, _id: id }, ...att.value]
      return { ok: true, message: 'Request sent. HR will answer it.' }
    } catch (e) {
      return refused(e, 'it')
    }
  }

  /** Approve or reject. Approving is blocked when the day is inside a PAID payslip (the mock's rule); it only marks the request. */
  const pendingIds = usePending()
  async function decideAtt(id: string, action: 'approve' | 'reject', note = ''): Promise<Done> {
    if (!isStaff.value || !(['afnan', 'ammar', 'mustafa'].includes(actingAs.value) || session.has('own', 'opm', 'hra'))) return fail('Only HR decides requests.')
    const prev = att.value.find((r) => r._id === id)
    if (!prev) return fail('That request could not be found. Refresh the page.')
    if (action === 'approve') {
      try {
        const slips = await store.value.list<Record<string, unknown>>('Salary Slip', { employee: prev.employeeId }, { fresh: true })
        const g = slipGuard(prev.employeeId, [prev.day], slips.map((s) => ({ employeeId: s.employee as string, status: s.status as string, periodStart: s.start_date as string, periodEnd: s.end_date as string, month: s.month as string })))
        if (g.block) return fail(g.block)
      } catch {
        return fail("Could not read this person's payslips, so it cannot be checked that the day is not already paid. Nothing was changed.")
      }
    }
    await ensureServerClock()
    const d = A.decideAttRequest(prev, action, actingAs.value, session.name.value, serverNow(), note)
    if ('error' in d) return fail(d.error)
    // Approving MAKES the correction when the corrections switch is on (the main app has no request flow: a correction is made directly by Afnan,
    // Ammar or Mustafa, so the approval is exactly that correction, with the request as its reason). With the switch off it only marks the request.
    let corrected = false
    if (action === 'approve') {
      const ca = useAttendanceStore()
      if (ca.correctionsWriteOn) {
        await ca.loadBase()
        // saving would REPLACE a correction already standing on this day (another person's fix, maybe a different punch): refuse and let them change it on the Attendance screen
        const standing = await ca.correctionOf(prev.employeeId, prev.day)
        if (standing && standing.status === 'active') return fail('This day already has a correction. Approving this request would replace it. Change it on the Attendance screen (Corrections) instead. The request was not changed.')
        const input = A.requestToCorrection(prev, note)
        const res = await ca.saveCorrection(prev.employeeId, prev.day, input)
        if (!res.ok) {
          return fail(res.needsConfirm ? 'A payslip that covers this day is approved but not paid. Make this correction on the Attendance screen, where you can confirm it. The request was not changed.' : res.message + ' The request was not changed.')
        }
        corrected = true
      }
    }
    if (action === 'reject') {
      const data = d.data as unknown as Record<string, unknown>
      return optimistic({
        pending: pendingIds, key: id, ok: 'Rejected. Nothing was changed.', failWhat: 'it',
        apply: () => (att.value = att.value.map((r) => (r._id === id ? { ...d.data, _id: id } : r))),
        rollback: () => (att.value = att.value.map((r) => (r._id === id ? prev : r))),
        write: () => store.value.setStaff('Attendance Request', id, data),
      })
    }
    try {
      await store.value.setStaff('Attendance Request', id, d.data as unknown as Record<string, unknown>)
      att.value = att.value.map((r) => (r._id === id ? { ...d.data, _id: id } : r))
      return { ok: true, message: action !== 'approve' ? 'Rejected. Nothing was changed.' : corrected ? 'Approved and the day was corrected.' : 'Approved. The request is marked only: make the correction on the Attendance screen.' }
    } catch (e) {
      if (corrected) return fail('The day was corrected, but the request could not be marked approved. Open it again and approve it once more, or leave it: the correction is saved.')
      return refused(e, 'it')
    }
  }

  /** A worker's advance request: a reason and an optional wish; HR decides the amount and the months. `field` says which input the message belongs to. */
  async function sendAdvance(input: { reason: unknown; wish?: unknown }, flagOn: boolean): Promise<Done & { field?: 'reason' | 'wish'; id?: string }> {
    if (!flagOn) return fail('HR has not switched requests on for your login yet. Tell HR.')
    const who = await me()
    if (!who) return fail('Your employee record is not linked to this login yet, so a request cannot be sent as you.')
    await ensureServerClock()
    const b = A.buildAdvanceRequest(who, input, serverNow())
    if ('error' in b) return { ok: false, message: b.error, field: b.field }
    try {
      const id = await store.value.createDoc('Advance Request', b.data as unknown as Record<string, unknown>)
      adv.value = [{ ...b.data, _id: id }, ...adv.value]
      // the owners and Mustafa are told (best effort, silent when refused: staff queues carry the request anyway)
      const asked = b.data.wishAmount ? ` and has ${money(b.data.wishAmount)} in mind` : ''
      const msg = { type: 'advance_request', title: `Advance request: ${who.name}`, message: `${who.name} asked for an advance${asked}: ${b.data.reason}.`, relatedTo: id, createdAt: Date.now(), readBy: [] as string[], priority: 'high', actionRequired: true, actionUrl: 'hrm-advances' }
      for (const to of [{ forRole: 'owner', forUser: '' }, { forRole: '', forUser: 'mustafa' }]) later(store.value.createDoc('Notification', { ...msg, ...to }))
      return { ok: true, message: 'Request sent to HR. You will see the answer here.', id }
    } catch (e) {
      return isDenied(e) ? fail('HR has not switched requests on for your login yet. Tell HR.') : fail('Not sent. Your connection may have dropped. Your text is still here. Try again in a moment.')
    }
  }

  return { att, adv, nameOf: names.nameOf, pendingIds, attStatus, advStatus, isStaff, loadAtt, loadAdv, sendAtt, decideAtt, sendAdvance }
})
