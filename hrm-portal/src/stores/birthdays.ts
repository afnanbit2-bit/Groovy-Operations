// Birthdays copy (hrm_public/birthdays). Everyone signed in READS it (a worker has no other way to see colleagues' birthdays: employee records are owner/manager only);
// owners WRITE it: right after an Employee save that changes the name, date of birth, department or status (stores/employees.ts), and as a backfill when an owner opens Home or
// Announcements and the copy is missing or different. The copy holds {name, day, month, department} of ACTIVE people with a date of birth, never the year or the full date.
// A copy that cannot be written never undoes the employee save (the caller only gets a boolean).
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import { todayKarachi } from '@/logic/leave'
import * as B from '@/logic/birthdays'
import { useActor } from './p6'
import { useEmployeesStore, type Emp } from './employees'

const DOC = 'birthdays'
export const useBirthdaysStore = defineStore('birthdays', () => {
  const store = useStore()
  const who = useActor()
  const emps = useEmployeesStore()
  const status = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const items = ref<B.BirthdayItem[]>([])
  /** false = the copy does not exist yet (no owner has saved a date of birth or opened Home since it was introduced) */
  const shared = ref(true)
  const canWrite = computed(() => who.isOwner.value && !who.readOnly.value && who.on('employeesWrite'))
  const today = computed(() => todayKarachi())
  const next = computed(() => B.upcoming(items.value, today.value))

  async function load(force = false) {
    if (!force && (status.value === 'ready' || status.value === 'loading')) return
    status.value = 'loading'
    try {
      const d = await store.value.get<Record<string, unknown>>('Public Birthdays', DOC)
      shared.value = !!d
      items.value = B.cleanItems(d?.items)
      status.value = 'ready'
    } catch (e) {
      status.value = isDenied(e) ? 'denied' : 'error'
    }
  }

  /** Write the copy from these employee rows. Owners only. Never throws: false when it was not written. */
  async function write(rows: Emp[]): Promise<boolean> {
    if (!canWrite.value) return false
    const list = B.buildItems(rows)
    try {
      await store.value.setStaff('Public Birthdays', DOC, { items: list, updatedAt: Date.now(), updatedBy: who.name.value })
      items.value = list
      shared.value = true
      if (status.value !== 'ready') status.value = 'ready'
      return true
    } catch {
      return false
    }
  }
  /** An owner opened Home or Announcements: make the copy match the employee list (missing, or different). Reads the employee list itself. Silent on any refusal. */
  let running: Promise<void> | null = null
  function backfill(): Promise<void> {
    // Home and Announcements may both ask at once: one run serves both
    return (running ||= backfillOnce().finally(() => (running = null)))
  }
  async function backfillOnce() {
    if (!canWrite.value) return
    try {
      await emps.load()
      if (emps.status !== 'ready') return
      const want = B.buildItems(emps.rows)
      const have = await store.value.get<Record<string, unknown>>('Public Birthdays', DOC)
      if (have ? B.itemsKey(have.items) === B.itemsKey(want) : !want.length) {
        items.value = B.cleanItems(have?.items)
        shared.value = !!have
        status.value = 'ready'
        return
      }
      await write(emps.rows)
    } catch {
      /* the rules for the copy are not published yet: nothing to do */
    }
  }
  return { status, items, shared, canWrite, next, load, write, backfill }
})
