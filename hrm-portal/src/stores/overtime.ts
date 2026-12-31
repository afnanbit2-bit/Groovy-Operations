// Overtime: the month's overtime days waiting for approval, and Approve / Reject (hovtDecideDay). Reads go through ScopedStore (staff only) and
// the attendance feed; the decision is ONE whole-document write built by otApprovalBuild from a FRESH read of the stored decision
// (the original runs it in a transaction; the rules refuse a stale edit, see DECISIONS.md). Writes need VITE_OVERTIME_WRITE (default ON, =off turns it off).
// LOCK: a day inside the period of a PAID payslip of that person is part of a closed pay run: it cannot be decided or changed. The check is made in decide()
// from a fresh read of the person's payslips (the screen's copy only decides what the buttons look like), and it fails closed when the payslips cannot be read.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { usePending, optimistic } from './p6'
import { isDenied } from '@/data/types'
import { storedRow } from '@/data/registry'
import { useSession } from '@/auth/session'
import { featureOn } from '@/config/flags'
import * as S from '@/logic/shifts'
import * as O from '@/logic/overtime'
import { useAttendanceStore, type MonthBundle } from './attendance'
import type { Done } from './leave'
import { isActiveEmployee } from '@/logic/active'
import { ensureServerClock, serverNow } from '@/lib/serverClock'
type Rec = Record<string, any>
const fail = (message: string): Done => ({ ok: false, message })

export const useOvertimeStore = defineStore('overtime', () => {
  const store = useStore()
  const session = useSession()
  const att = useAttendanceStore()
  const month = ref<MonthBundle | null>(null)
  const approvals = ref<Record<string, Rec>>({})
  const unread = ref(false)
  const status = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const monthKey = ref(att.today.slice(0, 7))
  const canApprove = computed(() => att.isStaff && !session.isQa.value && (S.OT_USERS.includes(att.actingAs as any) || session.has('own', 'opm', 'hra')))
  const writeOn = computed(() => featureOn('overtimeWrite', { dev: session.isDev.value, readOnly: session.isQa.value }))
  const policy = computed(() => S.shiftPolicy(att.rawPolicy))
  /** overtime is counted at all: switched on, has a start date and the shift templates are in force (else the screen says why nothing is here) */
  const running = computed(() => !!(policy.value.ot.active && policy.value.ot.from && policy.value.active))
  const spans = ref<O.PaidSpans | null>(null)
  const noGrade = computed(() => S.otNoGrade(att.people))
  const list = computed(() => {
    if (!month.value) return []
    const emps = att.people.filter((e) => isActiveEmployee(e) && String(e.k40UserId || '').trim())
    return O.rows(month.value.range.byEmp as any, emps, approvals.value)
  })

  const items = computed(() => list.value.map((r) => O.toItem(r, policy.value, policy.value.workingDays, spans.value, spans.value === null)))

  async function load(key = monthKey.value) {
    status.value = 'loading'
    monthKey.value = key
    try {
      await att.loadBase()
      const first = key + '-01'
      const last = key + '-' + String(new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7), 0)).getUTCDate()).padStart(2, '0')
      // the month's attendance, the approvals and the paid periods are three independent reads: started together, each keeps its own failure handling
      const readApprovals = async () => {
        try {
          const rows = await store.value.listRange<Rec>('Overtime Approval', 'date', first, last)
          return { map: S.otApprovalMap(rows.map((r) => storedRow<any>('Overtime Approval', r))), unread: false }
        } catch {
          return { map: {} as Record<string, Rec>, unread: true }
        }
      }
      const readSpans = async () => {
        try {
          return O.paidSpans(await store.value.listRaw<Rec>('Payslip Record', { status: 'paid' }, { fresh: true }))
        } catch {
          return null
        }
      }
      const [m, ap, sp] = await Promise.all([att.loadMonth(key, { leaveYear: false }), readApprovals(), readSpans()])
      month.value = m
      approvals.value = ap.map
      unread.value = ap.unread
      spans.value = sp
      status.value = 'ready'
    } catch {
      status.value = 'error'
    }
  }
  /** The person's paid periods, read fresh just before a write. null = could not be read. */
  async function freshSpans(empId: string): Promise<O.PaidSpans | null> {
    try {
      return O.paidSpans(await store.value.listRaw<Rec>('Payslip Record', { employeeId: empId }, { fresh: true }))
    } catch {
      return null
    }
  }

  const pendingIds = usePending()
  /** hovtDecideDay */
  async function decide(empId: string, date: string, st: 'approved' | 'rejected', minutes: number | null): Promise<Done> {
    if (!canApprove.value) return fail('Only Afnan, Ammar and Mustafa can approve overtime.')
    if (!writeOn.value) return fail('Approving overtime here needs the switch turned on first (VITE_OVERTIME_WRITE). Nothing was changed. Approve it in GRVY Ops for now.')
    const emp = att.people.find((e) => e._id === empId)
    if (!emp) return fail('This person was not found. Reload the page.')
    const x = month.value?.range.byEmp[empId]?.otDays?.find((d) => d.d === date)
    if (!x) return fail('There is no overtime on that day.')
    if (date >= att.today) return fail('That day is not over yet.')
    const id = S.otApprovalId(empId, date)
    if (pendingIds.value.has(id)) return fail('Already saving.')
    const sp = await freshSpans(empId)
    if (!sp) return fail('Could not check whether this day belongs to a closed pay run, so nothing was changed. Try again.')
    if (O.isLockedDay(sp, empId, date)) return fail('This day is in a pay run that has been paid, so it is locked. Nothing was changed.')
    const key = empId + '|' + date
    const was = approvals.value[key]
    // the decision is built from the STORED approval (fresh read), not the screen's copy: someone may have decided this day since the page loaded
    let prev: Rec | null
    try {
      const sn = await store.value.get<Rec>('Overtime Approval', id)
      prev = sn ? ({ ...storedRow<any>('Overtime Approval', sn) } as Rec) : null
    } catch {
      return fail('Could not read the saved approval for this day, so nothing was changed. Try again when the connection is back.')
    }
    if (prev) delete prev._id
    await ensureServerClock()
    const b = S.otApprovalBuild(emp, date, x.k, x.m, st, minutes == null ? x.m : minutes, att.actingAs, session.name.value, serverNow(), prev)
    if ('error' in b) return fail(b.error)
    return optimistic({
      pending: pendingIds, key: id, ok: st === 'approved' ? 'Overtime approved' : 'Overtime rejected', failWhat: 'Not saved',
      apply: () => (approvals.value = { ...approvals.value, [key]: { _id: id, ...b.data } }),
      rollback: () => {
        const next = { ...approvals.value }
        if (was) next[key] = was
        else delete next[key]
        approvals.value = next
      },
      write: () => store.value.setStaff('Overtime Approval', id, b.data as Rec),
    })
  }
  /** Decide several days one after the other (each is its own whole-document write). Returns how many were saved and the first refusal. */
  async function decideMany(days: Array<{ empId: string; date: string; minutes: number | null }>, st: 'approved' | 'rejected'): Promise<{ done: number; failed: number; message: string }> {
    let done = 0,
      failed = 0,
      message = ''
    for (const d of days) {
      const r = await decide(d.empId, d.date, st, st === 'approved' ? d.minutes : null)
      if (r.ok) done++
      else {
        failed++
        message = message || r.message
      }
    }
    return { done, failed, message }
  }
  return { month, approvals, pendingIds, unread, status, monthKey, canApprove, writeOn, policy, running, spans, noGrade, list, items, load, decide, decideMany }
})
