<script setup lang="ts">
// One sign-up request (mock: portal-mock/screens-e.js formRender). Approve / Reject / Regenerate are SERVER calls; the owner check is
// made by the server. The buttons are disabled for non-owners only so the screen is honest about who can act.
import { fmtDmy } from '@/logic/format'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import Icon from '@/components/Icon.vue'
import PAvatar from '@/components/PAvatar.vue'
import ApproveDialog from '@/components/ApproveDialog.vue'
import CodeDialog from '@/components/CodeDialog.vue'
import ConfirmReasonDialogs from '@/components/ConfirmReasonDialogs.vue'
import { useSession } from '@/auth/session'
import { useSignupStore } from '@/stores/signup'
import { DEFAULT_SIGNUP_ROLE, MAX_WRONG_TRIES, SIGNUP_ROLE_LABELS, SignupApiError, type ApprovalResult, type SignupRole } from '@/api/signup'
import { useToast } from '@/composables'
import LoaderLogo from '@/components/LoaderLogo.vue'
import RolesArea from '@/components/RolesArea.vue'
import { useKitPart, type TickedRole } from '@/lib/kit'

const route = useRoute()
const s = useSignupStore()
const session = useSession()
const toast = useToast()
const blocked = computed(() => session.role.value === 'worker')
const owner = computed(() => session.role.value === 'owner')
const r = computed(() => s.byId(String(route.params.rid)))
const pick = ref(-1)
const dlg = ref<'' | 'approve' | 'reject' | 'regen'>('')
const issued = ref<ApprovalResult | null>(null)
const busy = ref(false)
const err = ref('')
const THEME: Record<string, string> = { Pending: 'amber', Approved: 'green', Rejected: 'red', Activated: 'blue', Expired: 'gray' }
const FTHEME: Record<string, string> = { 'Ambiguous match': 'amber', 'Already has a login': 'lg-acc', 'Name differs': 'violet' }

// The roles area (flag 'Roles:signup', off): off, or nothing ticked, and the approval sends exactly what it always did.
const rolesOn = useKitPart('Roles:signup', !blocked.value)
const ticked = ref<TickedRole[]>([])
const area = ref<InstanceType<typeof RolesArea> | null>(null)
const doneAs = ref('')

onMounted(async () => {
  if (!blocked.value) await s.load()
})
watch(r, (x) => {
  if (x && pick.value === -1 && x.pick >= 0) pick.value = x.pick
}, { immediate: true })

const pend = computed(() => r.value?.status === 'Pending')
const rec = computed(() => (r.value && pick.value >= 0 ? r.value.candidates[pick.value] : null))
const shown = computed(() => (r.value && !pend.value && r.value.pick >= 0 ? r.value.candidates[r.value.pick] : rec.value))
const amb = computed(() => (r.value?.candidates.length || 0) > 1)
const sugRole = computed<SignupRole>(() => DEFAULT_SIGNUP_ROLE) // the server offers no grade-based roles; Worker is the default
const hasLogin = computed(() => !!shown.value?.hasLogin)
// Why the flag is on: the record that has the login (the chosen one, else the first that has one), in plain words, with a link to it in
// Logins (the Policy Engine, owners only). A username that is only pre-filled is NOT a login and gets its own note.
const reasonRec = computed(() => (shown.value ? (shown.value.hasLogin ? shown.value : null) : r.value?.candidates.find((c) => c.hasLogin) || null))
const login = computed(() => reasonRec.value?.login || null)
const KARACHI_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const madeShort = computed(() => {
  const ms = login.value?.createdAt
  if (typeof ms !== 'number') return ''
  const d = new Date(ms + 5 * 3600000)
  return `${d.getUTCDate()} ${KARACHI_MONTHS[d.getUTCMonth()]}`
})
const loginLink = computed(() => ({ path: '/policy', query: login.value ? { login: login.value.username, src: login.value.source } : {}, hash: '#logins' }))
const loginOnFile = computed(() => (!shown.value ? '' : login.value && shown.value.hasLogin ? (login.value.source === 'signup' ? 'Sign-up account' : 'Built-in login') : shown.value.hasLogin ? 'Yes' : 'None'))
const prefilledOnly = computed(() => !!shown.value && !shown.value.hasLogin && shown.value.usernamePrefilled === true)
const canApprove = computed(() => owner.value && pend.value && !!rec.value && !hasLogin.value)
const locked = computed(() => !!r.value && r.value.status === 'Approved' && r.value.wrongTries >= MAX_WRONG_TRIES)
const hint = computed(() => {
  if (!pend.value) return ''
  if (!owner.value) return 'Only the owner approves sign-ups.'
  if (hasLogin.value) return 'Approve is off because this employee already has a login. Reject this request, or ask an owner to reset the login in Security.'
  if (!rec.value) return amb.value ? 'Pick one record in Match detail to enable Approve.' : 'No active employee record has this machine ID and CNIC. Reject this request, or fix the employee record and ask the worker to send it again.'
  return 'Approve asks for the role and a username. Approval is done by the owner.'
})
const norm = (x: string) => x.replace(/\s+/g, '').toLowerCase()
function cls(c: { name: string; machineId: string; cnicLast6: string; mobileOnFile: string; department: string } | undefined, k: 'name' | 'machineId' | 'cnicLast6' | 'mobileOnFile', i: number) {
  if (!c || !r.value) return ''
  const typed = { name: r.value.name, machineId: r.value.machineId, cnicLast6: r.value.cnicLast6, mobileOnFile: r.value.mobile }[k]
  const same = norm(c[k]) === norm(typed)
  return same ? 'ok' : k === 'machineId' || k === 'cnicLast6' ? 'bad' : 'warn'
}
const deptCls = (i: number) => (i > 0 && r.value && r.value.candidates[i] && r.value.candidates[i].department !== r.value.candidates[0].department ? 'warn' : '')

function close() {
  dlg.value = ''
  err.value = ''
}
function message(e: unknown) {
  return e instanceof SignupApiError ? e.message : 'Something went wrong. Try again.'
}
async function doApprove(v: { role: SignupRole; username: string }) {
  if (!r.value || !rec.value) return
  busy.value = true
  err.value = ''
  try {
    issued.value = await s.approve({ id: r.value.id, employeeId: rec.value.employeeId, role: v.role, username: v.username, ...(ticked.value.length ? { roles: ticked.value.map((x) => x.id) } : {}) })
    doneAs.value = issued.value.username
    dlg.value = ''
  } catch (e) {
    err.value = message(e)
    area.value?.again() // a seat may have been taken meanwhile
  } finally {
    busy.value = false
  }
}
async function doReject(reason: string) {
  if (!r.value) return
  busy.value = true
  err.value = ''
  try {
    await s.reject({ id: r.value.id, reason })
    dlg.value = ''
    toast('Request rejected.')
  } catch (e) {
    err.value = message(e)
  } finally {
    busy.value = false
  }
}
async function doRegen() {
  if (!r.value) return
  busy.value = true
  err.value = ''
  try {
    issued.value = await s.regenerate(r.value.id)
    dlg.value = ''
  } catch (e) {
    err.value = message(e)
  } finally {
    busy.value = false
  }
}
function codeClosed() {
  const x = issued.value
  issued.value = null
  if (x) toast(`${x.request.name} approved. Username ${x.username} and code handed over.`)
}
</script>

<template>
  <div v-if="blocked" class="pgw" data-testid="signup-blocked">
    <div class="kcard"><div class="kcb"><div class="emp"><b>Owners and managers only.</b><p>This screen is for owners and managers. Ask one of them if you need something here.</p></div></div></div>
  </div>
  <div v-else class="pgw" data-testid="signup-request">
    <div class="se-bar"><router-link class="btn out sm" to="/signup-requests"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true" style="width: 14px; height: 14px"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>Back to Sign-up Requests</router-link></div>

    <div v-if="s.status === 'off'" class="kcard" data-testid="backend-off"><div class="kcb"><div class="emp"><b>Sign-up backend not deployed</b><p>This screen switches on when the sign-up server functions are deployed.</p></div></div></div>
    <div v-else-if="s.status === 'error'" class="bn red" role="alert"><span>{{ s.notDeployed ? 'The sign-up service is not deployed yet.' : s.error }}</span></div>
    <LoaderLogo v-else-if="s.status !== 'ready'" label="Loading" />
    <div v-else-if="!r" class="kcard"><div class="kcb"><div class="emp"><b>Request not found</b><p>It may have been removed. Go back to the list.</p></div></div></div>
    <template v-else>
      <div class="se-head">
        <PAvatar :name="r.name" :size="36" /><h2>{{ r.name }}</h2>
        <span class="pill se-dot" :class="THEME[r.status]">{{ r.status }}</span>
        <span v-for="f in r.flags" :key="f" class="pill" :class="FTHEME[f]">{{ f }}</span>
        <span class="muted" style="font-size: 12.5px">{{ r.id }}</span>
      </div>
      <div v-if="reasonRec" class="lg-why" role="status" data-testid="flag-reason">
        <Icon name="info" :size="16" />
        <span>
          <b>Already has a login:</b>
          <template v-if="login && login.source === 'signup'"> username <span class="lg-mono">'{{ login.username }}'</span> (Sign-up account<template v-if="madeShort">, created {{ madeShort }}</template>).</template>
          <template v-else-if="login"> built-in login <span class="lg-mono">'{{ login.username }}'</span>.</template>
          <template v-else> this employee already has a login.</template>
          {{ ' ' }}<RouterLink v-if="owner" class="lg-lnk" :to="loginLink" data-testid="view-in-logins">View in Logins</RouterLink>
        </span>
      </div>
      <div class="se-doc">
        <div class="se-col">
          <section class="kcard"><div class="kch"><b>Request details</b></div><div class="kcb">
            <div class="kform">
              <div class="kf"><label for="se-f1">Full name</label><input id="se-f1" class="inp kin" :value="r.name" disabled /></div>
              <div class="kf"><label for="se-f2">Machine ID</label><input id="se-f2" class="inp kin" :value="r.machineId" disabled /></div>
              <div class="kf"><label for="se-f3">CNIC last 6 digits</label><input id="se-f3" class="inp kin" :value="r.cnicLast6" disabled /></div>
              <div class="kf"><label for="se-f4">Mobile</label><input id="se-f4" class="inp kin" :value="r.mobile" disabled /></div>
              <div class="kf"><label for="se-f5">Username</label><input id="se-f5" class="inp kin" :value="r.username" placeholder="Set at approval" disabled /><span class="hnt">{{ r.username ? 'Cannot be changed after approval.' : 'HR types it when approving.' }}</span></div>
            </div>
            <p class="se-note" style="margin-top: 10px">Name, machine ID, CNIC and mobile were typed by the worker on the sign-in screen. The username is typed by HR. The mobile only helps the match; the code is never sent to it.</p>
          </div></section>
          <section class="kcard"><div class="kch"><b>Match</b></div><div class="kcb">
            <div class="kform">
              <div class="kf"><label>Matched employee</label><span v-if="shown" data-testid="matched">{{ shown.employeeId }} {{ shown.name }}</span><span v-else class="muted">{{ amb && pend ? 'Pick a record in Match detail' : 'No active record has this machine ID and CNIC' }}</span></div>
              <div class="kf"><label for="m-d">Department</label><input id="m-d" class="inp kin" :value="shown?.department || ''" placeholder="None" disabled /></div>
              <div class="kf"><label for="m-g">Grade</label><input id="m-g" class="inp kin" :value="shown ? 'P' + shown.grade : ''" placeholder="None" disabled /></div>
              <div class="kf"><label for="m-s">Suggested role</label><input id="m-s" class="inp kin" :value="shown ? SIGNUP_ROLE_LABELS[sugRole] : ''" placeholder="None" disabled /><span class="hnt">The default role.</span></div>
              <div class="kf"><label for="m-r">Role</label><select id="m-r" class="inp kin" disabled><option>{{ SIGNUP_ROLE_LABELS[r.role || sugRole] }}</option></select><span v-if="owner && pend" class="hnt">The owner chooses the role and username in the Approve dialog.</span></div>
              <div class="kf"><label>Status</label><div style="min-height: 32px; display: flex; align-items: center"><span class="pill se-dot" :class="THEME[r.status]">{{ r.status }}</span></div></div>
              <div class="kf"><span class="lab" style="font-size: 12px; color: var(--muted)">Login on file</span><span data-testid="login-on-file">{{ loginOnFile || 'None' }}</span></div>
            </div>
            <div v-if="prefilledOnly" class="lg-fyi" style="margin-top: 12px" data-testid="prefilled-note"><Icon name="info" :size="16" /><span>A username is pre-filled on the employee record. It is not a login.</span></div>
          </div></section>
          <section class="kcard"><div class="kch"><b>Decision</b></div><div class="kcb">
            <div class="kform">
              <div class="kf"><label for="d1">Requested</label><input id="d1" class="inp kin" :value="fmtDmy(r.requested)" disabled /></div>
              <div class="kf"><label for="d2">Decided by</label><input id="d2" class="inp kin" :value="r.decidedBy" placeholder="Not decided" disabled /></div>
              <div class="kf"><label for="d3">Decided on</label><input id="d3" class="inp kin" :value="fmtDmy(r.decidedOn)" placeholder="Not decided" disabled /></div>
              <div class="kf"><label for="d4">Reject reason</label><input id="d4" class="inp kin" :value="r.rejectReason" placeholder="None" disabled /></div>
            </div>
          </div></section>
        </div>
        <div class="se-col">
          <div v-if="amb && pend" class="bn amber" role="status"><span>Ambiguous match: {{ r.candidates.length }} active employee records fit. Pick the right one in the table before approving.</span></div>
          <section class="kcard"><div class="kch"><b>Match detail</b><span class="krow"><span class="pill" :class="amb ? 'amber' : 'gray'">{{ r.candidates.length }} record{{ r.candidates.length === 1 ? '' : 's' }}</span></span></div><div class="kcb" style="padding: 0">
            <div class="tw"><table class="se-mt" data-testid="match-table">
              <thead><tr><th scope="col" /><th scope="col">Typed</th>
                <th v-for="i in [0, 1]" :key="i" scope="col">
                  <label v-if="r.candidates[i]" class="se-rad"><input type="radio" name="se-pick" :checked="(pend ? pick : r.pick) === i" :disabled="!pend" :aria-label="`Use record ${i + 1}, ${r.candidates[i].employeeId}`" :data-pick="i" @change="pick = i" /> Record {{ i + 1 }}</label>
                  <template v-else>Record {{ i + 1 }}</template>
                </th></tr></thead>
              <tbody>
                <tr><td class="k">Employee</td><td class="muted">Not typed</td><td v-for="i in [0, 1]" :key="i">{{ r.candidates[i]?.employeeId || '' }}<span v-if="!r.candidates[i]" class="muted">None</span></td></tr>
                <tr><td class="k">Name</td><td>{{ r.name }}</td><td v-for="i in [0, 1]" :key="i" :class="cls(r.candidates[i], 'name', i)"><template v-if="r.candidates[i]">{{ r.candidates[i].name }}</template><span v-else class="muted">{{ i === 1 && r.candidates.length === 1 ? 'No second record' : 'No record' }}</span></td></tr>
                <tr><td class="k">Machine ID</td><td>{{ r.machineId }}</td><td v-for="i in [0, 1]" :key="i" :class="cls(r.candidates[i], 'machineId', i)"><template v-if="r.candidates[i]">{{ r.candidates[i].machineId }}</template><span v-else class="muted">No record</span></td></tr>
                <tr><td class="k">CNIC last 6</td><td>{{ r.cnicLast6 }}</td><td v-for="i in [0, 1]" :key="i" :class="cls(r.candidates[i], 'cnicLast6', i)"><template v-if="r.candidates[i]">{{ r.candidates[i].cnicLast6 }}</template><span v-else class="muted">No record</span></td></tr>
                <tr><td class="k">Mobile</td><td>{{ r.mobile }}</td><td v-for="i in [0, 1]" :key="i" :class="cls(r.candidates[i], 'mobileOnFile', i)"><template v-if="r.candidates[i]">{{ r.candidates[i].mobileOnFile || 'None on file' }}</template><span v-else class="muted">No record</span></td></tr>
                <tr><td class="k">Department</td><td class="muted">Not typed</td><td v-for="i in [0, 1]" :key="i" :class="deptCls(i)"><template v-if="r.candidates[i]">{{ r.candidates[i].department }}</template><span v-else class="muted">None</span></td></tr>
              </tbody>
            </table></div>
            <p class="se-note" style="padding: 8px 10px 10px">! means machine ID or CNIC does not match. ~ means name, mobile or department differs. Only active employee records are searched, on machine ID and CNIC last 6; mobile supports the match.<template v-if="amb"> Pick the right record with the radio button.</template></p>
          </div></section>
          <section class="kcard"><div class="kch"><b>Approve or reject</b></div><div class="kcb">
            <template v-if="pend">
              <div class="se-btns">
                <button class="btn dng" type="button" :disabled="!owner" data-testid="reject" @click="dlg = 'reject'">Reject</button>
                <button class="btn pri" type="button" :disabled="!canApprove" data-testid="approve" @click="dlg = 'approve'">Approve</button>
              </div>
              <p class="se-note" style="margin-top: 10px" data-testid="hint">{{ hint }}</p>
            </template>
            <template v-else-if="r.status === 'Approved' || r.status === 'Expired'">
              <div class="se-btns"><button class="btn" :class="locked ? 'pri' : 'out'" type="button" :disabled="!owner" data-testid="regenerate" @click="dlg = 'regen'">Regenerate code</button></div>
              <p v-if="r.status === 'Approved'" class="se-note se-tr" :class="{ lk: locked }" style="margin-top: 10px">{{ locked ? 'Wrong tries: 5 of 5, locked. Regenerate to issue a new code.' : `Wrong tries: ${r.wrongTries} of 5` }}</p>
              <p class="se-note" style="margin-top: 10px">{{ !owner ? 'Only the owner approves sign-ups.' : r.status === 'Expired' ? 'The code expired after 48 hours without being used. Regenerate to issue a new one.' : 'The code is not stored and cannot be shown again. Regenerate issues a new code and stops the old one working.' }}</p>
            </template>
            <p v-else-if="r.status === 'Activated'" class="se-note">The worker used the code and chose a password. Nothing more to do here.</p>
            <p v-else class="se-note">Rejected on {{ fmtDmy(r.decidedOn) }} by {{ r.decidedBy }}. Reason: {{ r.rejectReason || 'none given' }}</p>
            <p class="se-note" style="margin-top: 10px">The reply to the worker is always generic, whatever the match result. It never says whether a record was found.</p>
            <p v-if="r.status !== 'Activated' && r.status !== 'Rejected'" class="se-note" style="margin-top: 6px">Until the code is used, this person has no access to anything.</p>
            <p class="se-note" style="margin-top: 6px">On activation the worker sees the username read-only, then chooses a password. The password needs 12 or more characters, with at least 3 of: capital letter, small letter, number, symbol.</p>
          </div></section>
        </div>
      </div>

      <RolesArea v-if="rolesOn && (pend || dlg === 'approve' || doneAs)" ref="area" style="margin-top: 14px" :employee-id="shown?.employeeId || ''" :name="shown?.name || r.name" :can-approve="canApprove" :hint="hint" :done-as="doneAs" @change="ticked = $event" @approve="dlg = 'approve'" />

      <ApproveDialog v-if="dlg === 'approve'" :name="r.name" :request-id="r.id" :suggested="sugRole" :availability="s.usernameAvailable" :busy="busy" :error="err" :roles="rolesOn ? ticked.map((x) => x.label) : null" @close="close" @approve="doApprove" />
      <ConfirmReasonDialogs v-if="dlg === 'reject'" kind="reject" :name="r.name" :busy="busy" :error="err" @close="close" @reject="doReject" />
      <ConfirmReasonDialogs v-if="dlg === 'regen'" kind="regenerate" :name="r.name" :username="r.username" :busy="busy" :error="err" @close="close" @regenerate="doRegen" />
      <CodeDialog v-if="issued" :name="issued.request.name" :username="issued.username" :code="issued.code" :number-on-file="issued.numberOnFile" :typed-mobile="issued.request.mobile" @close="codeClosed" />
    </template>
  </div>
</template>
