// State for the Sign-up Requests list and form. All writes go through the SignupApi (a server function); nothing is decided here.
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { currentSignup } from '@/api/useSignupApi'
import { SignupApiError, type AddRequestInput, type ApprovalResult, type SignupFlag, type SignupRequest, type SignupRole, type SignupStatus } from '@/api/signup'
import type { SignupMode } from '@/config/flags'

export const useSignupStore = defineStore('signup', () => {
  const requests = ref<SignupRequest[]>([])
  const status = ref<'idle' | 'loading' | 'ready' | 'error' | 'off'>('idle')
  const error = ref('')
  const notDeployed = ref(false)
  const refreshing = ref(false)
  const refreshError = ref('')
  const mode = ref<SignupMode>('off')
  const chip = ref<'All' | SignupStatus>('All')
  const filter = ref({ q: '', mid: '', flag: '' as '' | SignupFlag })

  const pending = computed(() => requests.value.filter((r) => r.status === 'Pending').length)
  const filtered = computed(() => {
    const q = filter.value.q.trim().toLowerCase()
    const mq = filter.value.mid.trim()
    return requests.value.filter((r) => {
      if (chip.value !== 'All' && r.status !== chip.value) return false
      if (q && !r.name.toLowerCase().includes(q)) return false
      if (mq && !r.machineId.includes(mq)) return false
      if (filter.value.flag && !r.flags.includes(filter.value.flag)) return false
      return true
    })
  })
  const byId = (id: string) => requests.value.find((r) => r.id === id) || null

  function api() {
    const c = currentSignup()
    mode.value = c.mode
    return c.api
  }
  function fail(e: unknown) {
    if (e instanceof SignupApiError) {
      if (e.kind === 'not-deployed') notDeployed.value = true
      error.value = e.message
    } else error.value = 'Something went wrong. Try again.'
    status.value = 'error'
  }

  async function load(force = false) {
    if (!force && (status.value === 'ready' || status.value === 'loading')) return
    const a = api()
    if (!a) {
      status.value = 'off'
      return
    }
    if (status.value === 'ready') {
      // a refresh of a list already on screen: keep it, swap the rows when the new ones arrive, and say so if they cannot be read
      if (refreshing.value) return
      refreshing.value = true
      refreshError.value = ''
      try {
        requests.value = await a.list()
      } catch {
        refreshError.value = 'Could not refresh the list. Showing what was loaded before.'
      } finally {
        refreshing.value = false
      }
      return
    }
    status.value = 'loading'
    error.value = ''
    notDeployed.value = false
    try {
      requests.value = await a.list()
      status.value = 'ready'
    } catch (e) {
      fail(e)
    }
  }
  function replace(r: SignupRequest) {
    const i = requests.value.findIndex((x) => x.id === r.id)
    if (i >= 0) requests.value[i] = r
    else requests.value.unshift(r)
  }
  async function add(input: AddRequestInput) {
    const r = await api()!.add(input)
    replace(r)
    chip.value = 'All'
    filter.value = { q: '', mid: '', flag: '' }
    return r
  }
  async function approve(input: { id: string; employeeId: string; role: SignupRole; username: string }): Promise<ApprovalResult> {
    const res = await api()!.approve(input)
    replace(res.request)
    void load(true) // other requests may have changed meanwhile
    return res
  }
  async function reject(input: { id: string; reason: string }) {
    replace(await api()!.reject(input))
    void load(true)
  }
  async function regenerate(id: string): Promise<ApprovalResult> {
    const res = await api()!.regenerate({ id })
    replace(res.request)
    return res
  }
  const usernameAvailable = (u: string, id?: string) => api()!.usernameAvailable(u, id)

  return { requests, status, error, notDeployed, refreshing, refreshError, mode, chip, filter, pending, filtered, byId, load, add, approve, reject, regenerate, usernameAvailable }
})
