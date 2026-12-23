<script setup lang="ts">
// Sign-up Requests, HR side, list (mock: portal-mock/screens-e.js). Every action is a call to a server function (api/signup.ts);
// with the backend flag OFF the screen says plainly that the backend is not deployed.
import { fmtDmy } from '@/logic/format'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import PageActions from '@/components/PageActions.vue'
import PAvatar from '@/components/PAvatar.vue'
import ConfirmReasonDialogs from '@/components/ConfirmReasonDialogs.vue'
import { useSession } from '@/auth/session'
import { useSignupStore } from '@/stores/signup'
import { SIGNUP_FLAGS, SIGNUP_STATUSES, SignupApiError, type AddRequestInput, type SignupFlag } from '@/api/signup'
import { useToast } from '@/composables'
import LoaderLogo from '@/components/LoaderLogo.vue'

const s = useSignupStore()
const session = useSession()
const router = useRouter()
const adding = ref(false)
const addErr = ref('')
const busy = ref(false)
const toast = useToast()
const blocked = computed(() => session.role.value === 'worker')
const THEME: Record<string, string> = { Pending: 'amber', Approved: 'green', Rejected: 'red', Activated: 'blue', Expired: 'gray' }
const FTHEME: Record<string, string> = { 'Ambiguous match': 'amber', 'Already has a login': 'lg-acc', 'Name differs': 'violet' }
const count = (k: string) => (k === 'All' ? s.requests.length : s.requests.filter((r) => r.status === k).length)

onMounted(() => {
  if (!blocked.value) void s.load(true) // every visit reads the list again (a new request may have come in)
})
async function add(v: AddRequestInput) {
  busy.value = true
  addErr.value = ''
  try {
    const r = await s.add(v)
    adding.value = false
    toast(`Sign-up request added for ${r.name}.`)
  } catch (e) {
    addErr.value = e instanceof SignupApiError ? e.message : 'Could not add the request.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div v-if="blocked" class="pgw" data-testid="signup-blocked">
    <div class="kcard"><div class="kcb"><div class="emp"><span class="ei"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true" style="width: 20px; height: 20px"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg></span><b>Owners and managers only.</b><p>This screen is for owners and managers. Ask one of them if you need something here.</p></div></div></div>
  </div>

  <div v-else class="pgw" data-testid="signup-requests">
    <PageActions><button v-if="s.status === 'ready'" class="btn out" type="button" data-testid="signup-refresh" :disabled="s.refreshing" @click="s.load(true)">{{ s.refreshing ? 'Refreshing' : 'Refresh' }}</button><button v-if="s.status === 'ready'" class="btn pri" type="button" data-testid="add-request" @click="adding = true">Add Sign-up Request</button></PageActions>
    <div v-if="s.refreshError && s.status === 'ready'" class="bn red" role="alert" data-testid="signup-refresh-error"><span>{{ s.refreshError }}</span></div>

    <div v-if="s.status === 'off'" class="kcard" data-testid="backend-off">
      <div class="kcb">
        <div class="emp">
          <span class="ei"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true" style="width: 20px; height: 20px"><path d="M3 13h5l1 3h6l1-3h5M3 13l3-8h12l3 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" /></svg></span>
          <b>Sign-up backend not deployed</b>
          <p>Self sign-up is built on the server (the sign-up requests collection and the approve function). That part is not live yet, so this screen has nothing to show. It switches on when the backend is deployed.</p>
        </div>
      </div>
    </div>
    <div v-else-if="s.status === 'error'" data-testid="signup-error">
      <div class="bn red" role="alert"><span>{{ s.notDeployed ? 'The sign-up service is not deployed yet.' : s.error }}</span></div>
      <button v-if="!s.notDeployed" class="btn out" type="button" style="margin-top: 10px" @click="s.load(true)">Try again</button>
    </div>
    <LoaderLogo v-else-if="s.status !== 'ready'" label="Loading sign-up requests" />
    <template v-else>
      <div class="krow" role="group" aria-label="Filter by status">
        <button v-for="k in ['All', ...SIGNUP_STATUSES]" :key="k" class="chp" :class="{ on: s.chip === k }" type="button" :aria-pressed="s.chip === k" :data-chip="k" @click="s.chip = k as never">{{ k }} <i style="font-style: normal; opacity: 0.7">{{ count(k) }}</i></button>
      </div>
      <div class="kfb">
        <input v-model="s.filter.q" class="inp" type="text" aria-label="Name" placeholder="Name" data-testid="f-name" />
        <input v-model="s.filter.mid" class="inp" type="text" aria-label="Machine ID" placeholder="Machine ID" />
        <select v-model="s.filter.flag" class="inp" aria-label="Flag"><option value="">Flag</option><option v-for="f in SIGNUP_FLAGS" :key="f" :value="f">{{ f }}</option></select>
        <span class="sp" /><span class="cnt2">{{ s.filtered.length === s.requests.length ? s.requests.length : s.filtered.length + ' of ' + s.requests.length }} requests</span>
      </div>
      <div class="tw">
        <table class="kt" style="min-width: 672px">
          <thead><tr><th scope="col">Name</th><th scope="col">Username</th><th scope="col">Status</th><th scope="col">Flags</th><th scope="col">Machine ID</th><th scope="col">Requested</th></tr></thead>
          <tbody>
            <tr v-if="!s.filtered.length"><td colspan="6" style="height: auto; position: static"><div class="emp"><b>No sign-up requests match.</b><p>Try a different name, machine ID or status.</p></div></td></tr>
            <tr v-for="r in s.filtered" :key="r.id" class="row" tabindex="0" :data-row="r.id" @click="router.push('/signup-request/' + r.id)" @keydown.enter.prevent="router.push('/signup-request/' + r.id)">
              <td><span class="se-who"><PAvatar :name="r.name" :size="28" /><b>{{ r.name }}</b></span></td>
              <td><span v-if="r.username" class="se-mono">{{ r.username }}</span><span v-else class="muted">{{ r.status === 'Rejected' ? 'None' : 'Set at approval' }}</span></td>
              <td><span class="pill se-dot" :class="THEME[r.status]">{{ r.status }}</span></td>
              <td><span v-if="r.flags.length" class="se-fl"><span v-for="f in r.flags" :key="f" class="pill" :class="FTHEME[f as SignupFlag]">{{ f }}</span></span><span v-else class="muted">None</span></td>
              <td>{{ r.machineId }}</td>
              <td>{{ fmtDmy(r.requested) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
    <ConfirmReasonDialogs v-if="adding" kind="add" :busy="busy" :error="addErr" @close="adding = false" @add="add" />
  </div>
</template>
