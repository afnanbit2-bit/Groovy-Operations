<script setup lang="ts">
// The kiosk station (mock kiosk-station): the touch screen a worker uses at the gate, on a supervisor's signed-in session. The worker types
// their 4 digit machine ID, confirms their name, and either checks a leave balance (read only) or logs one request. Same flag and rules as
// Kiosk Requests: the request is written to kiosk_requests with via = 'kiosk'.
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import NeedsRules from '@/components/NeedsRules.vue'
import PAvatar from '@/components/PAvatar.vue'
import { useKioskStore, type Worker } from '@/stores/kiosk'
import { useLeaveStore } from '@/stores/leave'
import { dayText, todayKarachi } from '@/logic/leave'
import { useMeStore } from '@/stores/me'
import { useSession } from '@/auth/session'
import { useFeature } from '@/composables'
import { findItem, itemAllowed } from '@/nav'
import { KIOSK_DENY, KIOSK_IDLE_MS, KIOSK_LEAVE_TYPES, kioskAllowed, kioskRef, kioskSlipMonths, lookupByMachineId, mid4, stationDetails } from '@/logic/kiosk'
import LoaderLogo from '@/components/LoaderLogo.vue'

const k = useKioskStore()
const lv = useLeaveStore()
const me = useMeStore()
const session = useSession()
const router = useRouter()
const on = useFeature('kiosk')
const allowed = computed(() => kioskAllowed(session.role.value, me.grade))
// The station is a shared touch screen: the way back to the list of everyone's requests shows only to a role that may open Kiosk Requests (the same gate as the nav and router).
const canOpenRequests = computed(() => { const it = findItem('kiosk-requests'); return !!it && itemAllowed(it, session.role.value, me.grade) })
type Act = 'bal' | 'leave' | 'adv' | 'fix' | 'slip'
const ACTS: Array<{ k: Act; label: string }> = [
  { k: 'bal', label: 'Check my leave balance' }, { k: 'leave', label: 'Ask for leave' }, { k: 'adv', label: 'Ask for an advance' },
  { k: 'fix', label: 'Fix my attendance' }, { k: 'slip', label: 'Salary slip copy' },
]
const s = reactive({ step: 'home' as 'home' | 'id' | 'who' | 'detail' | 'done', act: '' as Act | '', id: '', who: null as Worker | null, v: {} as Record<string, string>, ref: '', bad: '', err: '' })
const label = computed(() => ACTS.find((a) => a.k === s.act)?.label || '')
const busy = ref(false)
const slipMonths = computed(() => kioskSlipMonths(todayKarachi()))
const bal = computed(() => (s.who ? lv.balanceFor(s.who.id) : null))

onMounted(async () => {
  await me.load()
  if (on.value && allowed.value) {
    await k.loadWorkers()
    void lv.load(true)
  }
})
function reset() {
  Object.assign(s, { step: 'home', act: '', id: '', who: null, v: {}, ref: '', bad: '', err: '' })
}
// a worker who walks away must not leave their name, balance or half-typed request on the screen: 25 seconds without a touch goes back to the home step
let idle: ReturnType<typeof setTimeout> | null = null
function touched() {
  if (idle) clearTimeout(idle)
  idle = s.step === 'home' ? null : setTimeout(() => (reset(), (idle = null)), KIOSK_IDLE_MS)
}
watch(() => s.step, touched) // a step change (also the first touch on the home step) starts the clock
onBeforeUnmount(() => idle && clearTimeout(idle))
function key(c: string) {
  s.bad = ''
  if (c === 'clr') s.id = ''
  else if (c === 'del') s.id = s.id.slice(0, -1)
  else if (s.id.length < 4) s.id += c
}
function nextId() {
  const r = lookupByMachineId(k.workers, s.id)
  if (!r) return (s.bad = 'This ID is not on the list. Check the number or ask your supervisor.')
  if ('error' in r) return (s.bad = r.error)
  s.who = r.worker
  s.step = 'who'
}
function yes() {
  if (s.act === 'bal') s.step = 'done'
  else s.step = 'detail'
}
async function finish() {
  s.err = ''
  const d = stationDetails(s.act as Exclude<Act, 'bal'>, s.v)
  busy.value = true
  const r = await k.create({ worker: s.who, type: d.type, sentTo: d.sentTo, values: d.values, confirmedInPerson: true, via: 'kiosk' })
  busy.value = false
  if (r.ok && r.id) {
    s.ref = kioskRef(r.id)
    s.step = 'done'
  } else s.err = r.message
}
</script>

<template>
  <div v-if="me.status === 'idle' || me.status === 'loading'" class="pgw"><LoaderLogo label="Loading" /></div>
  <div v-else-if="!allowed" class="pgw"><NeedsRules title="Not for your role" :text="KIOSK_DENY" /></div>
  <div v-else-if="!on" class="pgw"><NeedsRules title="Kiosk requests are not switched on yet" text="The station saves into kiosk_requests, whose rules still have to be published." flag="VITE_KIOSK_REQUESTS" /></div>
  <div v-else class="pgw" style="padding: 0" data-testid="kiosk-station" @pointerdown="touched" @keydown="touched" @input="touched">
    <div class="kr-st">
      <template v-if="s.step === 'home'">
        <div><h2>What do you need today?</h2><p class="kr-sub">Touch one button.</p></div>
        <div class="kr-big"><button v-for="a in ACTS" :key="a.k" class="kr-bb" type="button" :data-act="a.k" @click="((s.act = a.k), (s.step = 'id'))"><span>{{ a.label }}</span></button></div>
        <div v-if="canOpenRequests" class="kr-row" style="justify-content: flex-start"><button class="kr-go alt" type="button" data-testid="station-back" style="flex: 0 0 auto" @click="router.push('/kiosk-requests')">Back to Kiosk Requests</button></div>
      </template>
      <template v-else-if="s.step === 'id'">
        <div><h2>{{ label }}</h2><p class="kr-sub">Type your 4 digit machine ID.</p></div>
        <div class="kr-card">
          <label class="kr-lab" for="kr-sid">Machine ID</label>
          <input id="kr-sid" class="kr-in kr-mono" inputmode="numeric" autocomplete="off" maxlength="4" :value="s.id" placeholder="0000" readonly style="font-size: 36px; text-align: center; letter-spacing: 0.3em" />
          <div class="kr-pad">
            <button v-for="d in ['1', '2', '3', '4', '5', '6', '7', '8', '9']" :key="d" class="kr-key" type="button" @click="key(d)">{{ d }}</button>
            <button class="kr-key fn" type="button" @click="key('clr')">Clear</button><button class="kr-key" type="button" @click="key('0')">0</button><button class="kr-key fn" type="button" @click="key('del')">Back</button>
          </div>
          <div class="kr-err" role="alert" style="font-size: 16px" data-testid="station-bad">{{ s.bad }}</div>
          <div class="kr-row"><button class="kr-go" type="button" :disabled="s.id.length !== 4" data-testid="station-next" @click="nextId">Next</button></div>
        </div>
      </template>
      <template v-else-if="s.step === 'who' && s.who">
        <div><h2>Is this you?</h2></div>
        <div class="kr-card">
          <div class="kr-who" style="gap: 16px"><PAvatar :name="s.who.name" :size="64" /><div><div style="font-size: 26px; font-weight: 700">{{ s.who.name }}</div><div class="kr-sub" style="font-size: 18px; margin: 2px 0 0">{{ s.who.department }}, ID {{ mid4(s.who.machineId) }}</div></div></div>
          <div class="kr-row"><button class="kr-go" type="button" data-testid="station-yes" @click="yes">Yes, this is me</button><button class="kr-go alt" type="button" @click="((s.step = 'id'), (s.id = ''))">No, go back</button></div>
        </div>
      </template>
      <template v-else-if="s.step === 'detail' && s.who">
        <div><h2>{{ label }}</h2><p class="kr-sub">{{ s.who.name }}, ID {{ mid4(s.who.machineId) }}</p></div>
        <div class="kr-card">
          <template v-if="s.act === 'leave'">
            <label class="kr-lab" for="sk-from">First day</label><input id="sk-from" v-model="s.v.from" class="kr-in" type="date" />
            <label class="kr-lab" for="sk-to">Last day</label><input id="sk-to" v-model="s.v.to" class="kr-in" type="date" />
            <label class="kr-lab" for="sk-lt">Kind of leave</label><select id="sk-lt" v-model="s.v.ltype" class="kr-in" data-testid="station-ltype"><option value="">Pick one</option><option v-for="t in KIOSK_LEAVE_TYPES" :key="t" :value="t">{{ t }}</option></select>
            <label class="kr-lab" for="sk-why">Why</label><input id="sk-why" v-model="s.v.why" class="kr-in" type="text" maxlength="300" />
          </template>
          <template v-else-if="s.act === 'adv'"><label class="kr-lab" for="sk-amt">How much (PKR)</label><input id="sk-amt" v-model="s.v.amt" class="kr-in" inputmode="numeric" /></template>
          <template v-else-if="s.act === 'fix'">
            <label class="kr-lab" for="sk-day">Which day</label><input id="sk-day" v-model="s.v.day" class="kr-in" type="date" />
            <label class="kr-lab" for="sk-what">What went wrong</label><input id="sk-what" v-model="s.v.what" class="kr-in" type="text" maxlength="300" />
          </template>
          <template v-else><label class="kr-lab" for="sk-mon">Which month</label><select id="sk-mon" v-model="s.v.mon" class="kr-in"><option value="">Pick one</option><option v-for="m in slipMonths" :key="m">{{ m }}</option></select></template>
          <div class="kr-err" role="alert" data-testid="station-err">{{ s.err }}</div>
          <div class="kr-row"><button class="kr-go" type="button" :disabled="busy" data-testid="station-send" @click="finish">Send</button></div>
        </div>
      </template>
      <template v-else-if="s.step === 'done' && s.who">
        <template v-if="s.act === 'bal'">
          <div><h2>Your leave balance</h2><p class="kr-sub">{{ s.who.name }}, ID {{ mid4(s.who.machineId) }}.</p></div>
          <div class="kr-card">
            <div v-if="lv.state === 'on' && bal" class="kr-bal"><div v-if="s.who && lv.annualHeld(s.who.id)"><b>-</b>Annual from {{ dayText(lv.annualFrom(s.who.id)) }}</div><div v-else><b>{{ bal.annual.remaining ?? '-' }}</b>Annual days</div><div><b>{{ bal.casual.remaining ?? '-' }}</b>Casual days</div><div><b>{{ bal.sick.remaining ?? '-' }}</b>Sick days</div></div>
            <p v-else class="kr-sub">Leave is not switched on yet, so there is no balance to show.</p>
            <div class="kr-row"><button class="kr-go" type="button" @click="reset">Done</button></div>
          </div>
        </template>
        <div v-else class="kr-ok"><h2>Request sent</h2><div class="kr-ref kr-mono" data-testid="station-ref">{{ s.ref }}</div><p class="kr-sub">Your supervisor will confirm this.</p><p class="kr-hint">Ask your supervisor about it. The screen will not tell you when it is done.</p><div class="kr-row" style="width: 100%"><button class="kr-go" type="button" @click="reset">Done</button></div></div>
      </template>
      <div v-if="s.step !== 'home' && s.step !== 'done'" class="kr-row" style="justify-content: flex-start"><button class="kr-go alt" type="button" style="flex: 0 0 auto" @click="reset">Start over</button></div>
    </div>
  </div>
</template>
