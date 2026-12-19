// The shared list of departments and their default shifts. ONE document, settings/hrm_departments { names, shifts?, custom? }, read by every owner and manager
// screen that offers a department (Post a job, Employees, Reports, Announcements, Departments). Only owners write it (live rules: settings write isOwner), behind the same
// switch as the rest of recruitment (VITE_RECRUITMENT_WRITE) and never in the QA read-only session. Nothing else in the settings collection is touched.
// Every write reads the document again first and keeps the parts it does not change (names, shifts, custom), so an older writer's data is never dropped.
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
  const shifts = ref<Record<string, D.ShiftChoice>>({})
  const custom = ref<Record<string, D.CustomShift>>({})
  const loaded = ref(false)
  const config = computed<D.DeptConfig>(() => ({ names: extras.value, shifts: shifts.value, custom: custom.value }))

  const canAdd = computed(() => session.role.value === 'owner' && featureOn('recruitmentWrite', { dev: session.isDev.value, readOnly: session.isQa.value }))

  const toCfg = (raw: Record<string, unknown> | null | undefined): D.DeptConfig => D.configOf(raw ? storedRow<Record<string, unknown>>('Department List', raw) : null)
  function apply(c: D.DeptConfig) {
    extras.value = c.names
    shifts.value = c.shifts
    custom.value = c.custom
  }
  /** The stored document now (a read that fails is an error when `strict`, an empty document otherwise). */
  async function readLive(strict = false): Promise<D.DeptConfig> {
    const raw = strict ? await store.value.get<Record<string, unknown>>('Department List', D.DEPT_DOC_ID) : await store.value.get<Record<string, unknown>>('Department List', D.DEPT_DOC_ID).catch(() => null)
    return toCfg(raw)
  }
  /** Write names + shifts + custom. The old names-only shape is kept while there are no shifts at all. */
  async function put(c: D.DeptConfig) {
    const extra = Object.keys(c.shifts).length || Object.keys(c.custom).length ? { shifts: c.shifts, custom: c.custom } : undefined
    const doc = D.buildDeptDoc(c.names, session.username.value || '', Date.now(), extra)
    await store.value.setStaff('Department List', D.DEPT_DOC_ID, doc as unknown as Record<string, unknown>)
    apply(D.configOf(doc))
    loaded.value = true
  }

  async function load(force = false) {
    if (session.role.value === 'worker' || (loaded.value && !force)) return
    loaded.value = true
    try {
      apply(await readLive(true))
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
      const cur = await readLive()
      const again = D.checkNewDept(v.name, [...known, ...cur.names])
      if (!again.ok) return fail(again.error)
      await put({ ...cur, names: [...cur.names, v.name] })
      return { ok: true, message: `${v.name} was added and selected.`, name: v.name }
    } catch (e) {
      return fail(isDenied(e) ? 'Not saved: this login is not allowed to save departments.' : `Not saved: ${(e as Error).message || 'try again'}`)
    }
  }

  // ---- the Departments page ----
  const msgOf = (e: unknown): Done => fail(isDenied(e) ? 'Not saved: this login is not allowed to save departments.' : `Not saved: ${(e as Error).message || 'try again'}`)
  const refuse = (): Done | null => (canAdd.value ? null : fail(session.role.value !== 'owner' ? 'Only owners can change departments.' : OFF))
  const keyOf = (n: string) => D.normaliseDept(n).toLowerCase()
  const dropKey = <T,>(m: Record<string, T>, name: string) => Object.fromEntries(Object.entries(m).filter(([k]) => keyOf(k) !== keyOf(name)))
  /** Put `choice` (and its custom times) on `name` in `c`, replacing any earlier entry for that name. '' clears it. */
  function withShift(c: D.DeptConfig, name: string, choice: D.ShiftChoice | '', cu?: D.CustomShift): D.DeptConfig {
    const sh = dropKey(c.shifts, name)
    const cs = dropKey(c.custom, name)
    if (choice) sh[name] = choice
    if (choice === 'custom' && cu) cs[name] = cu
    return { ...c, shifts: sh, custom: cs }
  }
  /** Check a shift choice; returns the custom times to store (only for 'custom'). */
  function checkShift(choice: D.ShiftChoice | '', cu?: { start: unknown; end: unknown; lunchMinutes: unknown }): { ok: true; custom?: D.CustomShift } | { ok: false; error: string } {
    if (choice === 'custom') { const r = D.checkCustom(cu ?? { start: '', end: '', lunchMinutes: '' }); return r.ok ? { ok: true, custom: r.custom } : r }
    return { ok: true }
  }

  /** Create a department with an optional default shift. `known` = every name the page shows now. */
  async function create(raw: string, choice: D.ShiftChoice | '', cu: { start: unknown; end: unknown; lunchMinutes: unknown } | undefined, known: string[]): Promise<Done & { name?: string }> {
    const no = refuse()
    if (no) return no
    const v = D.checkDeptName(raw, known)
    if (!v.ok) return fail(v.error)
    const sh = checkShift(choice, cu)
    if (!sh.ok) return fail(sh.error)
    try {
      const cur = await readLive()
      const again = D.checkDeptName(v.name, [...known, ...cur.names])
      if (!again.ok) return fail(again.error)
      await put(withShift({ ...cur, names: [...cur.names, v.name] }, v.name, choice, sh.custom))
      return { ok: true, message: `${v.name} was created.`, name: v.name }
    } catch (e) {
      return msgOf(e)
    }
  }

  /** Set or clear a department's default shift. Works for built-in departments too (the stored shift then wins over the built-in table). */
  async function setShift(name: string, choice: D.ShiftChoice | '', cu?: { start: unknown; end: unknown; lunchMinutes: unknown }): Promise<Done> {
    const no = refuse()
    if (no) return no
    const sh = checkShift(choice, cu)
    if (!sh.ok) return fail(sh.error)
    try {
      const cur = await readLive()
      await put(withShift(cur, name, choice, sh.custom))
      return { ok: true, message: choice ? `${name} now uses ${D.shiftText(choice, sh.custom).replace(/:.*/, '')}.` : `${name} has no stored shift now.` }
    } catch (e) {
      return msgOf(e)
    }
  }

  /** Rename a stored department. Blocked while it has people (their records hold the old name), and for the built-in table and names only found on people. */
  async function rename(oldName: string, raw: string, employees: ReadonlyArray<{ department?: unknown; status?: unknown }>, known: string[]): Promise<Done> {
    const no = refuse()
    if (no) return no
    const n = D.peopleIn(oldName, employees)
    if (n > 0) return fail(`Has ${n} ${n === 1 ? 'person' : 'people'}`)
    if (D.isBuiltIn(oldName)) return fail(`${oldName} is built in and cannot be renamed.`)
    const v = D.checkDeptName(raw, known.filter((x) => keyOf(x) !== keyOf(oldName)))
    if (!v.ok) return fail(v.error)
    try {
      const cur = await readLive()
      if (!cur.names.some((x) => keyOf(x) === keyOf(oldName))) return fail(`${oldName} is built in and cannot be renamed.`)
      const choice = cur.shifts[Object.keys(cur.shifts).find((k) => keyOf(k) === keyOf(oldName)) ?? ''] ?? ''
      const cu = cur.custom[Object.keys(cur.custom).find((k) => keyOf(k) === keyOf(oldName)) ?? '']
      const base = withShift({ ...cur, names: cur.names.filter((x) => keyOf(x) !== keyOf(oldName)) }, oldName, '')
      await put(withShift({ ...base, names: [...base.names, v.name] }, v.name, choice, cu))
      return { ok: true, message: `${oldName} is now ${v.name}.` }
    } catch (e) {
      return msgOf(e)
    }
  }

  /** Remove a stored department. Blocked while it has people, and for the built-in table. */
  async function remove(name: string, employees: ReadonlyArray<{ department?: unknown; status?: unknown }>): Promise<Done> {
    const no = refuse()
    if (no) return no
    const n = D.peopleIn(name, employees)
    if (n > 0) return fail(`Has ${n} ${n === 1 ? 'person' : 'people'}`)
    if (D.isBuiltIn(name)) return fail(`${name} is built in and cannot be removed.`)
    try {
      const cur = await readLive()
      if (!cur.names.some((x) => keyOf(x) === keyOf(name))) return fail(`${name} is built in and cannot be removed.`)
      await put(withShift({ ...cur, names: cur.names.filter((x) => keyOf(x) !== keyOf(name)) }, name, ''))
      return { ok: true, message: `${name} was removed.` }
    } catch (e) {
      return msgOf(e)
    }
  }

  return { extras, shifts, custom, config, loaded, canAdd, canWrite: canAdd, load, add, create, setShift, rename, remove }
})
