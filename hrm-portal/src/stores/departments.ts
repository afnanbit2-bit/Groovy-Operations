// The shared list of departments added by hand ("Create new department" on Post a job). ONE document, settings/hrm_departments, read by every owner and manager
// screen that offers a department (Post a job, Employees, Reports, Announcements). Only owners write it (live rules: settings write isOwner), behind the same switch as
// the rest of recruitment (VITE_RECRUITMENT_WRITE) and never in the QA read-only session. Nothing else in the settings collection is touched.
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import { storedRow } from '@/data/registry'
import { useSession } from '@/auth/session'
import { featureOn } from '@/config/flags'
import * as D from '@/logic/departments'
import type { Done } from './leave'

const fail = (message: string): Done => ({ ok: false, message })
const OFF = 'Saving here is switched off until the switch is turned on (VITE_RECRUITMENT_WRITE). Nothing was changed.'

export const useDepartmentsStore = defineStore('departments', () => {
  const store = useStore()
  const session = useSession()
  const extras = ref<string[]>([])
  const loaded = ref(false)

  const canAdd = computed(() => session.role.value === 'owner' && featureOn('recruitmentWrite', { dev: session.isDev.value, readOnly: session.isQa.value }))

  async function load(force = false) {
    if (session.role.value === 'worker' || (loaded.value && !force)) return
    loaded.value = true
    try {
      const raw = await store.value.get<Record<string, unknown>>('Department List', D.DEPT_DOC_ID)
      extras.value = raw ? D.namesOf(storedRow<{ names?: unknown }>('Department List', raw)) : []
    } catch {
      // a refusal or a network problem leaves the pickers with the departments they already have
      loaded.value = false
    }
  }

  /** Add one name. `known` is every department the picker shows now (the duplicate check runs against it). Returns the saved spelling in `name`. */
  async function add(raw: string, known: string[]): Promise<Done & { name?: string }> {
    if (!canAdd.value) return fail(session.role.value !== 'owner' ? 'Only owners can create a department.' : OFF)
    const v = D.checkNewDept(raw, known)
    if (!v.ok) return fail(v.error)
    try {
      // read again first, so a department added on another screen a minute ago is kept, not overwritten
      const cur = await store.value.get<Record<string, unknown>>('Department List', D.DEPT_DOC_ID).catch(() => null)
      const now = D.namesOf(cur ? storedRow<{ names?: unknown }>('Department List', cur) : null)
      const again = D.checkNewDept(v.name, [...known, ...now])
      if (!again.ok) return fail(again.error)
      const doc = D.buildDeptDoc([...now, v.name], session.username.value || '', Date.now())
      await store.value.setStaff('Department List', D.DEPT_DOC_ID, doc as unknown as Record<string, unknown>)
      extras.value = doc.names
      loaded.value = true
      return { ok: true, message: `${v.name} was added and selected.`, name: v.name }
    } catch (e) {
      return fail(isDenied(e) ? 'Not saved: this login is not allowed to save departments.' : `Not saved: ${(e as Error).message || 'try again'}`)
    }
  }

  return { extras, loaded, canAdd, load, add }
})
