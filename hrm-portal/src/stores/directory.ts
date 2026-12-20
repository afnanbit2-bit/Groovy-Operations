// The public directory (user_profiles, readable by every signed-in user) joined, for owner and manager sessions only, to employees
// for the stored grade and any `reportsTo`. A worker session never lists employees (ScopedStore refuses), so a worker's directory
// has the grade of nobody but themselves and shows no hierarchy until the hierarchy lives in the directory.
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import type { EmployeeRecord, ProfileRecord } from '@/data/types'
import { buildDirectory } from '@/logic/directory'
import { buildOrg } from '@/logic/orgchart'
import { useMeStore } from './me'

export const useDirectoryStore = defineStore('directory', () => {
  const store = useStore()
  const me = useMeStore()
  const profiles = ref<ProfileRecord[]>([])
  const employees = ref<EmployeeRecord[] | null>(null)
  const status = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const error = ref('')
  let forKey = ''
  let inflight: Promise<void> | null = null

  const people = computed(() => buildDirectory(profiles.value, employees.value))
  const org = computed(() => buildOrg(people.value))

  /** One load at a time (a second caller waits for it); a load that ended in 'error' is retried by the next call. */
  async function load(force = false): Promise<void> {
    const key = `${store.value.actor.uid}|${store.value.actor.role}`
    if (!force && forKey === key) {
      if (inflight) return inflight
      if (status.value === 'ready') return
    }
    forKey = key
    const run = doLoad()
    inflight = run
    try {
      await run
    } finally {
      if (inflight === run) inflight = null
    }
  }
  async function doLoad() {
    const s = store.value
    status.value = 'loading'
    error.value = ''
    try {
      profiles.value = await s.list<ProfileRecord>('User Profile')
    } catch {
      status.value = 'error'
      error.value = 'Could not load the team directory. Check your connection and try again.'
      return
    }
    try {
      if (s.actor.role !== 'worker') employees.value = await s.list<EmployeeRecord>('Employee')
      else {
        await me.load()
        employees.value = me.employee ? [me.employee] : []
      }
    } catch {
      // Employees can be refused by the rules (restricted reads). The public directory still works without them.
      employees.value = null
    }
    status.value = 'ready'
  }

  return { profiles, employees, people, org, status, error, load }
})
