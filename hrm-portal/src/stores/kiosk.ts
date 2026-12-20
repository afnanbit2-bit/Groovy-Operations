// Kiosk requests (owner, and managers P4+). Reads and writes only through ScopedStore, and only when the `kiosk` flag is on (the rules
// for kiosk_requests are a PROPOSAL: rules/kiosk_requests.rules.txt). The kiosk station runs under the supervisor's own session.
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { isDenied, type EmployeeRecord } from '@/data/types'
import { storedRow } from '@/data/registry'
import { useSession } from '@/auth/session'
import * as K from '@/logic/kiosk'
import type { Done } from './leave'
import { isActiveEmployee } from '@/logic/active'
import * as S from '@/logic/shifts'
import { useAttendanceStore } from './attendance'

const fail = (message: string): Done => ({ ok: false, message })

export interface Worker {
  id: string
  name: string
  machineId: string
  department: string
}

export const useKioskStore = defineStore('kiosk', () => {
  const store = useStore()
  const session = useSession()
  const att = useAttendanceStore()
  const rows = ref<K.KioskRequest[]>([])
  const workers = ref<Worker[]>([])
  const status = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const actingAs = computed(() => session.username.value || '')
  /** the shifts a "Shift change" can ask for, from the policy's templates as loaded (the attendance base) */
  const shiftOptions = computed(() => K.kioskShiftOptions(S.shiftPolicy(att.rawPolicy).templates))

  async function load() {
    status.value = 'loading'
    try {
      const list = await store.value.list<Record<string, unknown>>('Kiosk Request')
      rows.value = list.map((r) => storedRow<K.KioskRequest>('Kiosk Request', r)).sort((a, b) => b.createdAt - a.createdAt)
      status.value = 'ready'
    } catch (e) {
      status.value = isDenied(e) ? 'denied' : 'error'
    }
  }
  /** Workers who have no phone and no GRVY Ops login: active employees with no login name and a machine (K40) id. */
  async function loadWorkers() {
    await att.loadBase().catch(() => undefined) // the shift templates the "Shift change" options are built from
    try {
      const emps = await store.value.list<EmployeeRecord>('Employee')
      workers.value = emps
        .filter((e) => !e.user_id && e.attendance_device_id && isActiveEmployee(e))
        .map((e) => ({ id: e.name, name: e.employee_name, machineId: String(e.attendance_device_id), department: e.department || '' }))
        .sort((a, b) => a.name.localeCompare(b.name))
    } catch {
      workers.value = []
    }
  }

  async function create(input: K.KioskInput): Promise<Done & { id?: string }> {
    if (input.type === 'Shift change' && att.baseStatus !== 'ready') return fail('Could not read the shift timings, so the shifts to choose from are not known. Nothing was sent. Try again when the connection is back.')
    const b = K.buildKioskRequest(input, actingAs.value, session.name.value, Date.now(), shiftOptions.value)
    if ('error' in b) return fail(b.error)
    try {
      const id = await store.value.createDoc('Kiosk Request', b.data as unknown as Record<string, unknown>)
      rows.value = [{ ...b.data, _id: id }, ...rows.value]
      return { ok: true, message: `Request ${K.kioskRef(id)} sent to ${b.data.sentTo} for ${b.data.employeeName}.`, id }
    } catch (e) {
      return fail(isDenied(e) ? 'Not saved: the kiosk rules are not published yet.' : 'Not saved: ' + ((e as Error).message || 'try again'))
    }
  }

  async function move(id: string, to: string): Promise<Done> {
    const cur = await store.value.get<Record<string, unknown>>('Kiosk Request', id).catch(() => null)
    if (!cur) return fail('That request could not be found. Refresh the page.')
    const prev = storedRow<K.KioskRequest>('Kiosk Request', cur)
    const m = K.moveKiosk(prev, to, actingAs.value, session.name.value, Date.now())
    if ('error' in m) return fail(m.error)
    try {
      await store.value.setStaff('Kiosk Request', id, m.data as unknown as Record<string, unknown>)
      rows.value = rows.value.map((r) => (r._id === id ? { ...m.data, _id: id } : r))
      return { ok: true, message: `${K.kioskRef(id)} moved to ${to}.` }
    } catch (e) {
      return fail(isDenied(e) ? 'Not saved: the rules do not allow it.' : 'Not saved: ' + ((e as Error).message || 'try again'))
    }
  }

  return { rows, workers, status, actingAs, shiftOptions, load, loadWorkers, create, move }
})
