// Real names for the people on request rows. A request sent by a worker stores the name the page had at that moment, which was the login
// name ("saad.rana") when no better one was known. Staff screens look the real name up from the employee record and show that; a worker
// screen never calls this for others. Nothing is written. A person who cannot be read keeps the stored name.
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { useStore } from '@/data/provider'
import { useSession } from '@/auth/session'
import { idsToResolve, shownName } from '@/logic/personName'

export const usePersonNamesStore = defineStore('personNames', () => {
  const store = useStore()
  const session = useSession()
  const real = ref<Record<string, string>>({})
  const asked = new Set<string>()
  let mine = ''

  /** The signed-in person's own name from their employee record; falls back to the session name (the login name) when it cannot be read. */
  async function ownName(): Promise<string> {
    if (mine) return mine
    try {
      const e = await store.value.getOwn<{ employee_name?: string }>('Employee')
      if (e?.employee_name && e.employee_name.trim()) mine = e.employee_name.trim()
    } catch {
      /* the session name is used */
    }
    return mine || session.name.value
  }

  /** Staff only: look up the real name of every row whose stored name is a login name. A failed read leaves the stored name in place. */
  async function resolve(rows: ReadonlyArray<{ employeeId?: string; employeeName?: string }>): Promise<void> {
    if (session.role.value === 'worker') return
    const ids = idsToResolve(rows, real.value).filter((id) => !asked.has(id))
    ids.forEach((id) => asked.add(id))
    await Promise.all(
      ids.map(async (id) => {
        try {
          const e = await store.value.get<{ employee_name?: string }>('Employee', id)
          if (e?.employee_name && e.employee_name.trim()) real.value = { ...real.value, [id]: e.employee_name.trim() }
        } catch {
          /* keep the stored name */
        }
      }),
    )
  }

  const nameOf = (id: string | undefined, stored: unknown) => shownName(stored, id ? real.value[id] : '')
  return { real, ownName, resolve, nameOf }
})
