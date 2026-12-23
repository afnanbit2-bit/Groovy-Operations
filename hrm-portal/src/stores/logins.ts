// State for the read-only Logins section of the Policy Engine. Owner only; the data comes from the server (`logins` action of
// signup-admin), because the rules give clients only own-read on user_accounts. Nothing here writes anything.
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { currentSignup } from '@/api/useSignupApi'
import { SignupApiError, type LoginRow, type NoLoginRow } from '@/api/signup'

export type LoginTab = 'all' | 'signup' | 'builtin' | 'none'

export const useLoginsStore = defineStore('logins', () => {
  const logins = ref<LoginRow[]>([])
  const noLogin = ref<NoLoginRow[]>([])
  const status = ref<'idle' | 'loading' | 'ready' | 'error' | 'off'>('idle')
  const error = ref('')
  const tab = ref<LoginTab>('all')
  const f = ref({ name: '', username: '', source: '' as '' | 'signup' | 'builtin', machineId: '' })

  const rows = computed(() => (tab.value === 'signup' ? logins.value.filter((r) => r.source === 'signup') : tab.value === 'builtin' ? logins.value.filter((r) => r.source === 'builtin') : logins.value))
  const shown = computed(() => {
    const n = f.value.name.trim().toLowerCase()
    const u = f.value.username.trim().toLowerCase()
    return rows.value.filter((r) => (!n || r.name.toLowerCase().includes(n)) && (!u || r.username.toLowerCase().includes(u)) && (!f.value.source || r.source === f.value.source))
  })
  const shownNone = computed(() => {
    const n = f.value.name.trim().toLowerCase()
    const m = f.value.machineId.trim()
    return noLogin.value.filter((r) => (!n || r.name.toLowerCase().includes(n)) && (!m || r.machineId.includes(m)))
  })
  const counts = computed(() => ({
    all: logins.value.length,
    signup: logins.value.filter((r) => r.source === 'signup').length,
    builtin: logins.value.filter((r) => r.source === 'builtin').length,
    none: noLogin.value.length,
  }))
  const filtered = computed(() => !!(f.value.name.trim() || f.value.username.trim() || f.value.source || f.value.machineId.trim()))
  function clear() {
    f.value = { name: '', username: '', source: '', machineId: '' }
  }
  function setTab(t: LoginTab) {
    tab.value = t
    clear()
  }
  const find = (username: string, source?: string) => logins.value.find((r) => r.username.toLowerCase() === username.toLowerCase() && (!source || r.source === source)) || null

  async function load(force = false) {
    if (!force && (status.value === 'ready' || status.value === 'loading')) return
    const c = currentSignup()
    if (!c.api) {
      status.value = 'off'
      return
    }
    status.value = 'loading'
    error.value = ''
    try {
      const d = await c.api.logins()
      logins.value = d.logins
      noLogin.value = d.noLogin
      status.value = 'ready'
    } catch (e) {
      error.value = e instanceof SignupApiError ? (e.kind === 'not-deployed' ? 'The sign-up service is not deployed yet.' : e.message) : 'Something went wrong. Try again.'
      status.value = 'error'
    }
  }
  return { logins, noLogin, status, error, tab, f, shown, shownNone, counts, filtered, clear, setTab, find, load }
})
