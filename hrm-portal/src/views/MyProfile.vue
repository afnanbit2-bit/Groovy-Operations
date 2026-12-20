<script setup lang="ts">
// My Profile v2 (mock: portal-mock/views-core.js my-profile). Hero + tabs. Overview, Requests and Security are built here;
// Attendance, Leave and Payslips show the "arrives in phase N" state until their phase. Reads only the person's own documents.
import { computed, onMounted, ref } from 'vue'
import ProfileHero from '@/components/ProfileHero.vue'
import EditProfileDrawer from '@/components/EditProfileDrawer.vue'
import SecurityTab from '@/components/SecurityTab.vue'
import { useSession } from '@/auth/session'
import { useMeStore } from '@/stores/me'
import { useDirectoryStore } from '@/stores/directory'
import { fmtDate, fmtTime12 } from '@/logic/format'

const session = useSession()
const me = useMeStore()
const dir = useDirectoryStore()
const tab = ref<string>('Overview')
const editing = ref(false)
const saveErr = ref('')

// Attendance, Leave and Payslips each have their own screen; the tab points there instead of repeating it.
const TABS: Array<{ id: string }> = [{ id: 'Overview' }, { id: 'Attendance' }, { id: 'Leave' }, { id: 'Payslips' }, { id: 'Requests' }, { id: 'Security' }]
const leavePath = computed(() => (session.role.value === 'worker' ? '/leave-self' : '/leave'))
const TAB_TARGET = computed<Record<string, { to: string; what: string }>>(() => ({
  Attendance: { to: '/attendance', what: 'your punches, lates and corrections' },
  Leave: { to: leavePath.value, what: 'your leave balance and requests' },
  Payslips: { to: '/payslips', what: 'your payslips' },
}))
const target = computed(() => TAB_TARGET.value[tab.value])

onMounted(() => {
  void me.load()
  void dir.load()
})

const emp = computed(() => me.employee)
const prof = computed(() => me.profile)
const name = computed(() => prof.value?.display_name || emp.value?.employee_name || session.name.value)
const title = computed(() => prof.value?.job_title || emp.value?.designation || session.title.value)
const dept = computed(() => prof.value?.department || emp.value?.department || '')
const role = computed(() => [title.value, dept.value].filter(Boolean).join(' · '))
const status = computed(() => (emp.value ? (String(emp.value.status || '').toLowerCase() === 'inactive' ? 'Inactive' : 'Active') : ''))
const dash = (v: unknown) => (v ? String(v) : '—')
const reportsTo = computed(() => {
  const r = emp.value?.reports_to || prof.value?.reports_to
  if (!r) return '—'
  return dir.people.find((p) => p.id === r || p.empId === r || p.username.toLowerCase() === r.toLowerCase())?.name || '—'
})
const shift = computed(() => (emp.value?.shift_start && emp.value?.shift_end ? `${fmtTime12(emp.value.shift_start)} to ${fmtTime12(emp.value.shift_end)}` : '—'))
const facts = computed<Array<[string, string]>>(() => [
  ['Employee ID', dash(emp.value?.name)],
  ['Joined', emp.value?.date_of_joining ? fmtDate(emp.value.date_of_joining) : '—'],
  ['Reports to', reportsTo.value],
  ['Shift', shift.value],
  ['Machine ID', dash(emp.value?.attendance_device_id)],
  ['Grade', me.grade ? 'P' + me.grade : '—'],
])
const initial = computed(() => ({
  about: prof.value?.about || '',
  photoUrl: prof.value?.photo_url || '',
  banner: prof.value?.banner || null,
  askMe: prof.value?.ask_me || [],
}))

async function onSave(v: Parameters<typeof me.saveProfile>[0]) {
  saveErr.value = ''
  try {
    await me.saveProfile(v)
    editing.value = false
  } catch (e) {
    saveErr.value = 'Could not save your profile: ' + ((e as Error).message || 'try again')
  }
}
</script>

<template>
  <div class="pg" data-testid="my-profile">
    <div v-if="me.status === 'error'" class="bn red" role="alert"><span>{{ me.error }}</span><button class="btn out sm" type="button" data-testid="profile-retry" style="margin-left: auto" @click="me.load()">Try again</button></div>
    <ProfileHero
      :name="name"
      :role="role"
      :grade="me.grade"
      :status="status"
      :about="prof?.about || ''"
      empty-bio="Add a short line about yourself. Choose Edit profile."
      :ask-me="prof?.ask_me || []"
      :banner="prof?.banner || null"
      :photo="prof?.photo_url || ''"
      :facts="facts"
      self
    >
      <template #acts>
        <button v-if="!session.isQa.value" class="btn out" type="button" data-testid="edit-profile" @click="editing = true">Edit profile</button>
      </template>
    </ProfileHero>
    <p v-if="saveErr" class="se-err" role="alert">{{ saveErr }}</p>

    <div class="tabs" role="tablist">
      <button v-for="t in TABS" :key="t.id" class="tab" :class="{ on: tab === t.id }" role="tab" :aria-selected="tab === t.id" type="button" :data-tab="t.id" @click="tab = t.id">{{ t.id }}</button>
    </div>

    <div v-if="tab === 'Overview'" class="grid2" data-testid="tab-overview">
      <div class="card stat"><small>Present this month</small><div>—</div><RouterLink class="tag" to="/attendance">See Attendance</RouterLink></div>
      <div class="card stat"><small>Leave balance</small><div>—</div><RouterLink class="tag" :to="leavePath">See Leave</RouterLink></div>
      <div class="card stat"><small>Open requests</small><div>—</div><button class="tag" type="button" style="border: 0; cursor: pointer" @click="tab = 'Requests'">See Requests</button></div>
    </div>

    <div v-else-if="tab === 'Requests'" data-testid="tab-requests">
      <div class="rq-top"><span class="tag">Everything you asked HR or Accounts for.</span></div>
      <div class="tw" style="margin-top: 8px">
        <table class="kt" style="min-width: 560px">
          <thead><tr><th scope="col" style="width: 100px">Request</th><th scope="col">What you asked for</th><th scope="col" style="width: 110px">Sent to</th><th scope="col" style="width: 120px">Date</th><th scope="col" style="width: 120px">Status</th></tr></thead>
          <tbody><tr><td colspan="5" style="height: auto; position: static">
            <div class="emp"><span class="ei"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true" style="width: 20px; height: 20px"><path d="M3 13h5l1 3h6l1-3h5M3 13l3-8h12l3 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" /></svg></span><b>No requests yet</b><p>Sending a request to HR or Accounts from here is not available yet. Until it is, ask HR directly.</p></div>
          </td></tr></tbody>
        </table>
      </div>
    </div>

    <SecurityTab v-else-if="tab === 'Security'" />

    <div v-else class="card about" data-testid="tab-later">
      <h3 class="sech" style="margin: 0">{{ tab }}</h3>
      <p>See {{ target?.what }} on its own screen.</p>
      <RouterLink v-if="target" class="btn out" :to="target.to" data-testid="tab-later-link">Open {{ tab }}</RouterLink>
    </div>

    <EditProfileDrawer v-if="editing" :initial="initial" :name="name" @close="editing = false" @save="onSave" />
  </div>
</template>
