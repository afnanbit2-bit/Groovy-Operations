<script setup lang="ts">
// Kiosk Requests (mock screens-f). For workers with no phone and no GRVY Ops login: a supervisor logs the ask, HR or Accounts moves it
// Open, In progress, Done. Owner, and managers from grade P4. Reads and writes need the `kiosk` flag AND the proposed kiosk_requests rules
// (rules/kiosk_requests.rules.txt); until then this says so. Moving a status never messages the worker: their supervisor tells them.
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Dialog from '@/components/Dialog.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import PAvatar from '@/components/PAvatar.vue'
import PageActions from '@/components/PageActions.vue'
import { useKioskStore } from '@/stores/kiosk'
import { useMeStore } from '@/stores/me'
import { useSession } from '@/auth/session'
import { useFeature, useToast } from '@/composables'
import { DETAIL_FIELDS, KIOSK_DENY, KIOSK_NEXT, KIOSK_STATUSES, KIOSK_TYPES, defaultTo, kioskAllowed, kioskRef, mid4, type KioskRequest, type KioskType } from '@/logic/kiosk'
import { time12 } from '@/logic/requests'
import { stamp, whenText } from '@/logic/dates'

const k = useKioskStore()
const me = useMeStore()
const session = useSession()
const toast = useToast()
const router = useRouter()
const on = useFeature('kiosk')
const chip = ref('All')
const q = ref('')
const typeF = ref('')
const THEME: Record<string, string> = { Open: 'amber', 'In progress': 'blue', Done: 'green' }
const allowed = computed(() => kioskAllowed(session.role.value, me.grade))
const rows = computed(() => k.rows.filter((r) => (chip.value === 'All' || r.status === chip.value) && (!typeF.value || r.type === typeF.value) && (!q.value || r.employeeName.toLowerCase().includes(q.value.toLowerCase()))))
const count = (s: string) => (s === 'All' ? k.rows.length : k.rows.filter((r) => r.status === s).length)
const open = computed(() => k.rows.filter((r) => r.status === 'Open').length)
const sel = ref<KioskRequest | null>(null)
const busy = ref(false)

onMounted(async () => {
  await me.load()
  if (on.value && allowed.value) {
    await k.load()
    void k.loadWorkers()
  }
})
watch(allowed, (a) => {
  if (a && on.value && k.status === 'idle') {
    void k.load()
    void k.loadWorkers()
  }
})
const val = (label: string, v: string) => (/^(From|To|Date|From date)$/.test(label) && /^\d{4}-\d\d-\d\d$/.test(v) ? whenText(v) : label === 'Punch time' && /^\d\d:\d\d$/.test(v) ? time12(v) : v)
async function move(to: string) {
  if (!sel.value) return
  busy.value = true
  const r = await k.move(sel.value._id!, to)
  busy.value = false
  toast(r.message)
  if (r.ok) sel.value = k.rows.find((x) => x._id === sel.value!._id) ?? null
}

// ---- new request
const adding = ref(false)
const wq = ref('')
const pickId = ref('')
const type = ref<string>('Leave')
const sentTo = ref('HR')
const values = ref<Record<string, string>>({})
const confirmed = ref(false)
const err = ref('')
const matches = computed(() => k.workers.filter((w) => !wq.value || w.name.toLowerCase().includes(wq.value.toLowerCase()) || mid4(w.machineId).includes(wq.value)).slice(0, 40))
const worker = computed(() => k.workers.find((w) => w.id === pickId.value) ?? null)
watch(type, (t) => {
  sentTo.value = defaultTo(t)
  values.value = {}
})
function start() {
  adding.value = true
  err.value = ''
  wq.value = ''
  pickId.value = ''
  type.value = 'Leave'
  sentTo.value = 'HR'
  values.value = {}
  confirmed.value = false
}
async function create() {
  busy.value = true
  const r = await k.create({ worker: worker.value, type: type.value, sentTo: sentTo.value, values: values.value, confirmedInPerson: confirmed.value, via: 'supervisor' })
  busy.value = false
  if (r.ok) {
    adding.value = false
    toast(r.message)
  } else err.value = r.message
}
</script>

<template>
  <div v-if="me.status === 'idle' || me.status === 'loading'" class="pgw muted">Loading.</div>
  <div v-else-if="!allowed" class="pgw" data-testid="kiosk-denied"><NeedsRules title="Not for your role" :text="KIOSK_DENY" /></div>
  <div v-else class="pgw" data-testid="kiosk-requests">
    <PageActions>
      <button v-if="on && k.status === 'ready'" class="btn out" type="button" data-testid="open-station" @click="router.push('/kiosk-station')">Open kiosk station</button>
      <button v-if="on && !session.isQa.value && k.status === 'ready'" class="btn pri" type="button" data-testid="new-kiosk" @click="start">New kiosk request</button>
    </PageActions>
    <NeedsRules v-if="!on" title="Kiosk requests are not switched on yet" text="This screen stores its requests in a new collection (kiosk_requests) whose rules still have to be published. Until then it reads and writes nothing." flag="VITE_KIOSK_REQUESTS" />
    <template v-else>
      <div v-if="k.status === 'loading' || k.status === 'idle'" class="muted">Loading kiosk requests.</div>
      <NeedsRules v-else-if="k.status === 'denied'" title="Kiosk requests are not switched on on the server yet" text="The server refused the read: the kiosk_requests rules are not published (or this login is not allowed). Nothing was loaded or saved." flag="VITE_KIOSK_REQUESTS" />
      <div v-else-if="k.status === 'error'" class="bn red" role="alert"><span>Could not load kiosk requests. Check your connection and try again.</span></div>
      <template v-else>
        <div class="bn blue" role="status"><span>{{ open }} kiosk request{{ open === 1 ? '' : 's' }} still open. These are for workers with no phone and no GRVY Ops login. The worker is told by their supervisor, not by the app.</span></div>
        <div class="krow" role="group" aria-label="Filter by status">
          <button v-for="s in ['All', ...KIOSK_STATUSES]" :key="s" class="chp" :class="{ on: chip === s }" type="button" :aria-pressed="chip === s" :data-chip="s" @click="chip = s">{{ s }} <i style="font-style: normal; opacity: 0.7">{{ count(s) }}</i></button>
        </div>
        <div class="kfb">
          <input v-model="q" class="inp" type="text" aria-label="Search worker name" placeholder="Search worker name" />
          <select v-model="typeF" class="inp" aria-label="Type"><option value="">All types</option><option v-for="t in KIOSK_TYPES" :key="t" :value="t">{{ t }}</option></select>
          <span class="sp" /><span class="cnt2">{{ rows.length === k.rows.length ? k.rows.length : rows.length + ' of ' + k.rows.length }} requests</span>
        </div>
        <div class="tw">
          <table class="kt" style="min-width: 760px">
            <thead><tr><th scope="col">Worker</th><th scope="col">Machine ID</th><th scope="col">Request type</th><th scope="col">Logged by</th><th scope="col">Sent to</th><th scope="col">Date</th><th scope="col">Status</th></tr></thead>
            <tbody>
              <tr v-if="!rows.length"><td colspan="7" style="height: auto; position: static"><div class="emp"><b>No kiosk requests match.</b><p>Try a different name, type or status.</p></div></td></tr>
              <tr v-for="r in rows" :key="r._id" class="row" tabindex="0" :data-row="r._id" @click="sel = r" @keydown.enter.prevent="sel = r">
                <td><span class="kr-who"><PAvatar :name="r.employeeName" :size="28" /><b>{{ r.employeeName }}</b></span></td>
                <td>{{ mid4(r.machineId) }}</td><td>{{ r.type }}</td><td>{{ r.loggedByName || r.loggedBy }}</td><td>{{ r.sentTo }}</td>
                <td>{{ whenText(new Date(r.createdAt + 5 * 3600000).toISOString().slice(0, 10)) }}</td>
                <td><span class="pill kr-dot" :class="THEME[r.status]">{{ r.status }}</span></td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </template>

    <Dialog v-if="sel" :title="`Kiosk request ${kioskRef(sel._id!)}`" drawer @close="sel = null">
      <div class="kcard"><div class="kch"><b>Details</b></div><div class="kcb" data-testid="kiosk-details">
        <dl class="kr-dl">
          <dt>Worker</dt><dd>{{ sel.employeeName }}</dd><dt>Machine ID</dt><dd class="kr-mono">{{ mid4(sel.machineId) }}</dd><dt>Department</dt><dd>{{ sel.department }}</dd><dt>Request type</dt><dd>{{ sel.type }}</dd>
          <template v-for="d in sel.details" :key="d.label"><dt>{{ d.label }}</dt><dd>{{ val(d.label, d.value) }}</dd></template>
          <dt>Sent to</dt><dd>{{ sel.sentTo }}</dd><dt>Status</dt><dd><span class="pill kr-dot" :class="THEME[sel.status]">{{ sel.status }}</span></dd>
        </dl>
      </div></div>
      <div style="height: 12px" />
      <div class="kcard"><div class="kch"><b>Timeline</b></div><div class="kcb">
        <ul class="kr-tl" data-testid="kiosk-timeline">
          <li class="on">{{ sel.via === 'kiosk' ? 'Logged at the kiosk' : 'Logged by supervisor' }}<small>{{ sel.loggedByName || sel.loggedBy }}, {{ stamp(sel.createdAt) }}</small></li>
          <li :class="sel.seenAt ? 'on' : 'off'">Seen by HR<small>{{ sel.seenAt ? stamp(sel.seenAt) : 'Not yet' }}</small></li>
          <li :class="sel.doneAt ? 'on' : 'off'">Done<small>{{ sel.doneAt ? stamp(sel.doneAt) : 'Not yet' }}</small></li>
        </ul>
      </div></div>
      <div style="height: 12px" />
      <div class="kcard"><div class="kch"><b>HR action</b></div><div class="kcb">
        <div class="kr-btns">
          <button v-for="(to, i) in KIOSK_NEXT[sel.status]" :key="to" class="btn" :class="i === 0 ? 'pri' : 'out'" type="button" :disabled="busy" :data-move="to" @click="move(to)">{{ to === 'Open' ? (sel.status === 'Done' ? 'Reopen' : 'Back to open') : to === 'In progress' ? 'Mark seen, in progress' : 'Mark done' }}</button>
        </div>
        <p class="kr-note" style="margin-top: 10px">Moving the status does not message the worker. Their supervisor tells them.</p>
      </div></div>
    </Dialog>

    <Dialog v-if="adding" title="New kiosk request" @close="adding = false">
      <div class="kform" style="grid-template-columns: 1fr" data-testid="kiosk-new">
        <div class="kf"><label for="kn-w">Worker (name or machine ID)</label><input id="kn-w" v-model="wq" class="inp" type="text" autocomplete="off" />
          <div class="sb-pick" role="listbox" aria-label="Workers"><label v-for="w in matches" :key="w.id" class="krow" style="gap: 8px; font-size: 13px"><input v-model="pickId" type="radio" name="kn-pick" :value="w.id" /> {{ w.name }} <span class="muted">{{ mid4(w.machineId) }} {{ w.department }}</span></label><span v-if="!matches.length" class="muted" style="font-size: 12px">No worker without a login matches.</span></div>
        </div>
        <div class="kf"><label for="kn-t">Request type</label><select id="kn-t" v-model="type" class="inp"><option v-for="t in KIOSK_TYPES" :key="t" :value="t">{{ t }}</option></select></div>
        <div class="kf"><label for="kn-to">Send to</label><select id="kn-to" v-model="sentTo" class="inp"><option>HR</option><option>Accounts</option></select></div>
        <div v-for="f in DETAIL_FIELDS[type as KioskType]" :key="f.label" class="kf">
          <label :for="'kd-' + f.label">{{ f.label }}</label>
          <select v-if="f.kind === 'select'" :id="'kd-' + f.label" v-model="values[f.label]" class="inp"><option value="">Pick one</option><option v-for="o in f.options" :key="o" :value="o">{{ o }}</option></select>
          <input v-else :id="'kd-' + f.label" v-model="values[f.label]" class="inp" :type="f.kind === 'text' ? 'text' : f.kind" maxlength="300" />
        </div>
        <label class="krow" style="gap: 8px; font-size: 13px"><input v-model="confirmed" type="checkbox" /> The worker asked for this in person and confirmed the details.</label>
      </div>
      <div v-if="err" class="se-err" role="alert" data-testid="kiosk-error">{{ err }}</div>
      <template #footer>
        <button class="btn out" type="button" data-close @click="adding = false">Cancel</button>
        <button class="btn pri" type="button" :disabled="busy" data-testid="kiosk-create" @click="create">Send request</button>
      </template>
    </Dialog>
  </div>
</template>
