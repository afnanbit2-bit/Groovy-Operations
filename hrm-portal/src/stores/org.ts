// The company tree document, hrm_public/org (logic/orgSync.ts): leads and seats are edited here, `nodes` is recomputed from the employees and written with them. Owner or manager sessions only (a worker
// session never reaches a write: canWrite is false and the scoped store refuses it too). Every write reads the live document first and carries BOTH edited parts (leads, seats), so one edit
// never drops the other; if the read fails nothing is written, and a failed write leaves the old document as it was (a single set). Nothing is written when what a reader sees would not change.
// Until the rules for the owner-only write ship (rules-for-org-tree.md) the existing hrm_public rule (owner or manager write) applies.
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import * as O from '@/logic/orgSync'
import type { Seat } from '@/logic/hierarchy'
import { fail, ok, refused, useActor } from './p6'
import type { Done } from './leave'

/** `skipped`: this login does not write the document (a worker, the read-only QA login, or the switch is off): not a failure. `wrote`: a write happened. */
export type OrgResult = Done & { wrote: boolean; skipped?: boolean }

export const useOrgStore = defineStore('org', () => {
  const store = useStore()
  const who = useActor()
  const doc = ref<O.OrgDoc>({ leads: {}, seats: [], nodes: [] })
  const status = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const canWrite = computed(() => who.session.role.value !== 'worker' && who.isStaff.value && !who.readOnly.value && who.on('employeesWrite'))

  /** Anyone signed in may read it (the worker view of the tree). */
  async function load(force = false) {
    if (!force && (status.value === 'ready' || status.value === 'loading')) return
    status.value = 'loading'
    try {
      doc.value = O.orgDocOf(await store.value.get<Record<string, unknown>>('Public Org', O.ORG_DOC_ID))
      status.value = 'ready'
    } catch (e) {
      status.value = isDenied(e) ? 'denied' : 'error'
    }
  }

  // One write at a time in this session: two quick edits would otherwise read the same live document and the later one would drop the earlier.
  let chain: Promise<unknown> = Promise.resolve()
  const serial = <T,>(f: () => Promise<T>): Promise<T> => {
    const run = chain.then(f)
    chain = run.catch(() => undefined)
    return run
  }

  async function commit(change: ((live: O.OrgDoc, emps: ReturnType<typeof O.toHierRows>) => O.Change) | null, rows?: ReadonlyArray<Record<string, unknown>>, done = 'Saved.'): Promise<OrgResult> {
    if (!canWrite.value) return { ...fail('This login does not change the company tree.'), wrote: false, skipped: true }
    return serial(async (): Promise<OrgResult> => {
      try {
        const live = O.orgDocOf(await store.value.get<Record<string, unknown>>('Public Org', O.ORG_DOC_ID)) // a failed read throws: nothing is written from a guess
        const emps = O.toHierRows(rows ?? (await store.value.listRaw<Record<string, unknown>>('Employee Record', {}, { fresh: true })))
        const c = change ? change(live, emps) : { next: { leads: live.leads, seats: live.seats } }
        if ('error' in c) return { ...fail(c.error), wrote: false }
        const plan = O.planOrgWrite(emps, live, c.next, who.name.value, Date.now())
        if (!plan) {
          doc.value = live
          return { ...ok(done), wrote: false }
        }
        await store.value.setStaff('Public Org', O.ORG_DOC_ID, plan as unknown as Record<string, unknown>)
        doc.value = plan
        status.value = 'ready'
        return { ...ok(done), wrote: true }
      } catch (e) {
        return { ...refused(e, 'The company tree was not updated'), wrote: false }
      }
    })
  }

  /** Recompute `nodes` from the people now (after an employee changed). `rows` = the employee rows the caller already holds; without them the list is read fresh. */
  const sync = (rows?: ReadonlyArray<Record<string, unknown>>) => commit(null, rows)
  const setLead = (department: string, employeeId: string | null) => commit((live, emps) => O.withLead(live, department, employeeId, emps), undefined, employeeId ? 'Lead set.' : 'Lead cleared.')
  const upsertSeat = (seat: Seat) => commit((live, emps) => O.withSeat(live, seat, emps), undefined, 'Seat saved.')
  const removeSeat = (id: string) => commit((live) => O.withoutSeat(live, id), undefined, 'Seat removed.')

  return { doc, status, canWrite, load, sync, setLead, upsertSeat, removeSeat }
})
