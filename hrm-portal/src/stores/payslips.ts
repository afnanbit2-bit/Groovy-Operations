// The signed-in person's OWN payslips: one query by employeeId per employee record that is this person (the empId claim, or the record(s) found by login name), never a
// collection scan. A worker session cannot build any other query (ScopedStore). Display only.
import { ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import { sortSlips, type SlipRecord } from '@/logic/payslip'

export const usePayslipsStore = defineStore('payslips', () => {
  const store = useStore()
  const rows = ref<SlipRecord[]>([])
  const status = ref<'idle' | 'loading' | 'ready' | 'denied' | 'unlinked' | 'error'>('idle')
  async function load(force = false) {
    if (!force && (status.value === 'ready' || status.value === 'loading')) return
    status.value = 'loading'
    try {
      const ids = await store.value.resolveEmpIds()
      if (!ids.length) {
        status.value = 'unlinked'
        return
      }
      // One query per record that is this person (normally one); the same slip is never listed twice.
      const lists = await Promise.all(ids.map((employee) => store.value.list<SlipRecord>('Salary Slip', { employee })))
      const seen = new Set<string>()
      rows.value = sortSlips(lists.flat().filter((r) => !seen.has(r.name) && !!seen.add(r.name)))
      status.value = 'ready'
    } catch (e) {
      status.value = isDenied(e) ? 'denied' : 'error'
    }
  }
  return { rows, status, load }
})
