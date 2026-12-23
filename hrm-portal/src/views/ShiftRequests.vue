<script setup lang="ts">
// Shift Requests (mock screens-b 'shift-requests'). Owners and managers only: a worker's shift change goes through the Kiosk (the router sends a worker Home).
// Inbox and All requests, a card for each request, Approve / Reject with an optional note, and "New request" on a person's behalf. An approved request
// changes that person's shift for those dates only (or, with no dates, from the day it is decided), and the late, early leave and overtime maths then use it (logic/shifts.ts requestFor). Afnan, Ammar and
// Mustafa answer; Arfat and the read-only QA account only look. Writes need VITE_SHIFT_REQUESTS_WRITE (default on) and the proposed rules (rules/shift_requests.rules.txt).
import { computed, onMounted, ref } from 'vue'
import Dialog from '@/components/Dialog.vue'
import GradeBadge from '@/components/GradeBadge.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import PageActions from '@/components/PageActions.vue'
import PAvatar from '@/components/PAvatar.vue'
import { useShiftRequestsStore } from '@/stores/shiftRequests'
import { useAttendanceStore } from '@/stores/attendance'
import { useToast } from '@/composables'
import { todayKarachi } from '@/logic/leave'
import { fmtDate } from '@/logic/format'
import * as R from '@/logic/shiftRequests'
import * as D from '@/logic/departments'
import * as S from '@/logic/shifts'
import LoaderLogo from '@/components/LoaderLogo.vue'

const st = useShiftRequestsStore()
const att = useAttendanceStore()
const toast = useToast()
const tab = ref<'inbox' | 'all'>('inbox')
const notes = ref<Record<string, string>>({})
const busy = ref(false)
const waiting = computed(() => st.rows.filter((r) => r.status === 'waiting'))
const list = computed(() => (tab.value === 'inbox' ? waiting.value : st.rows))
const canAct = computed(() => st.canAnswer && st.writeOn)
const emp = (id: string) => att.people.find((p) => p._id === id)
/** Approved requests the engines cannot use (unknown shift, bad days) and overlaps: said in words, never silently dropped. */
const issues = computed(() => S.requestIssues(st.rows as unknown as S.ShiftRequest[]))
const unusable = computed(() => issues.value.filter((i) => i.kind !== 'overlap'))
const overlaps = computed(() => issues.value.filter((i) => i.kind === 'overlap'))
const nameOf = (id: string) => st.rows.find((r) => r._id === id)?.employeeName || 'a person'

onMounted(() => void st.load())

async function answer(id: string, action: 'approve' | 'reject') {
  busy.value = true
  const r = await st.answer(id, action, notes.value[id] || '')
  busy.value = false
  toast(r.message)
  if (r.ok) delete notes.value[id]
}

// ---- new request
const adding = ref(false)
const f = ref({ scope: 'person' as R.ReqScope, empId: '', department: '', shift: R.REQUEST_SHIFTS[0] as string, customStart: '09:00', customEnd: '17:00', customLunch: 60, dates: true, from: '', to: '', why: '' })
const err = ref('')
const shiftOptions = computed(() => R.REQUEST_SHIFTS.map((k) => ({ value: k, label: R.shiftLabel(att.rawPolicy, k) })))
const isCustom = computed(() => f.value.shift === R.CUSTOM)
const isDept = computed(() => f.value.scope === 'department')
const showDates = computed(() => f.value.dates)
const whoText = computed(() => (isDept.value ? 'the department' : 'this person'))
/** 15-minute steps from 5:00 am to 11:45 pm, stored as HH:MM and shown on the 12-hour clock. */
const TIMES = Array.from({ length: 72 }, (_, i) => 300 + i * 15).map((m) => {
  const v = String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')
  return { value: v, label: S.time12(v) }
})
const preview = computed(() => R.previewLine(f.value.customStart, f.value.customEnd, att.rawPolicy))
const badTimes = computed(() => isCustom.value && !preview.value)
const deptCount = computed(() => D.peopleIn(f.value.department, st.people))
function start() {
  const d = todayKarachi()
  f.value = { scope: 'person', empId: st.people[0]?._id || '', department: st.departments[0] || '', shift: R.REQUEST_SHIFTS[0], customStart: '09:00', customEnd: '17:00', customLunch: 60, dates: true, from: d, to: d, why: '' }
  err.value = ''
  adding.value = true
}
async function create() {
  busy.value = true
  const r = await st.create(f.value)
  busy.value = false
  if (r.ok) {
    adding.value = false
    toast(r.message)
  } else err.value = r.message
}
</script>

<template>
  <div class="pgw" data-testid="shift-requests">
    <PageActions>
      <button v-if="canAct && st.status === 'ready'" class="btn pri" type="button" data-testid="new-shift-request" @click="start">New request</button>
    </PageActions>
    <LoaderLogo v-if="st.status === 'idle' || st.status === 'loading'" label="Loading shift requests" />
    <NeedsRules v-else-if="st.status === 'denied'" title="Shift requests are not switched on on the server yet" text="The server refused the read: the shift_requests rules are not published (or this login is not allowed). Nothing was loaded or saved." flag="VITE_SHIFT_REQUESTS_WRITE" />
    <div v-else-if="st.status === 'error'" class="bn red" role="alert"><span>Could not load shift requests. Check your connection and try again.</span></div>
    <template v-else>
      <div v-if="st.canAnswer && !st.writeOn" class="bn amber" role="status" data-testid="sr-off"><span>Answering and adding shift requests is switched off in this build. You can look at them here.</span></div>
      <div v-if="unusable.length" class="bn amber" role="alert" data-testid="sr-unusable"><span>{{ unusable.length }} approved request{{ unusable.length === 1 ? '' : 's' }} cannot be used because the shift or the days are not valid ({{ [...new Set(unusable.map((i) => nameOf(i.id)))].join(', ') }}). The usual shift applies for those days.</span></div>
      <div v-if="overlaps.length" class="bn amber" role="status" data-testid="sr-overlap"><span>{{ overlaps.length }} approved request{{ overlaps.length === 1 ? '' : 's' }} cover{{ overlaps.length === 1 ? 's' : '' }} the same days as a later one. For those days the request answered last is used.</span></div>
      <div class="tabs" role="tablist">
        <button class="tab" :class="{ on: tab === 'inbox' }" role="tab" :aria-selected="tab === 'inbox'" type="button" data-tab="inbox" @click="tab = 'inbox'">Inbox<span class="tc">{{ waiting.length }}</span></button>
        <button class="tab" :class="{ on: tab === 'all' }" role="tab" :aria-selected="tab === 'all'" type="button" data-tab="all" @click="tab = 'all'">All requests<span class="tc">{{ st.rows.length }}</span></button>
      </div>
      <div class="sb-list" data-testid="sr-list">
        <article v-for="r in list" :key="r._id" class="sb-req" :data-req="r._id" :data-status="r.status">
          <div class="hd">
            <PAvatar :name="r.employeeName" :size="28" /><b>{{ r.employeeName }}</b><GradeBadge v-if="emp(r.employeeId)" :grade="emp(r.employeeId)!.paygrade" :size="18" />
            <span style="flex: 1" />
            <span v-if="R.isDeptRequest(r)" class="pill blue" data-pill="dept">Whole department</span>
            <span v-if="r.shift === R.CUSTOM" class="pill amber" data-pill="custom">Custom shift</span>
            <span v-if="R.isStanding(r)" class="pill violet" data-pill="standing">Standing</span>
            <span class="pill" :class="R.STATUS_THEME[r.status]">{{ R.pillText(r) }}</span>
          </div>
          <div class="sb-kv">
            <span v-if="R.isDeptRequest(r)">Applies to: <b>{{ R.appliesText(r, D.peopleIn(r.department, st.people)) }}</b></span>
            <span v-else>Department: <b>{{ r.department || 'Not set' }}</b></span>
            <span v-if="!R.isDeptRequest(r)">Current shift: <b>{{ R.currentShiftLabel(att.rawPolicy, emp(r.employeeId) || { department: r.department }, r.fromDate || todayKarachi()) }}</b></span>
            <span>Asked for: <b>{{ R.shiftLabel(att.rawPolicy, r.shift, r) }}</b></span>
            <span>From: <b>{{ R.periodText(r, r.status).from }}</b></span>
            <span>To: <b>{{ R.periodText(r, r.status).to }}</b></span>
          </div>
          <p>{{ r.reason }}</p>
          <div v-if="r.status !== 'waiting'" class="hist" data-testid="sr-hist">{{ R.history(r) }}</div>
          <div v-if="canAct && r.status === 'waiting'" class="krow">
            <input v-model="notes[r._id!]" class="inp kin" type="text" maxlength="200" placeholder="Note (optional)" aria-label="Note (optional)" style="flex: 1 1 180px; min-width: 0" />
            <button class="btn pri sm" type="button" :disabled="busy" data-act="approve" @click="answer(r._id!, 'approve')">Approve</button>
            <button class="btn out sm" type="button" :disabled="busy" data-act="reject" @click="answer(r._id!, 'reject')">Reject</button>
          </div>
        </article>
        <div v-if="!list.length" class="emp" data-testid="sr-empty">
          <b>{{ tab === 'inbox' ? 'Nothing is waiting' : 'No shift requests yet' }}</b>
          <p>{{ tab === 'inbox' ? 'Every request has an answer.' : 'A request added with New request shows here.' }}</p>
        </div>
      </div>
    </template>

    <Dialog v-if="adding" title="New shift request" @close="adding = false">
      <div class="seg" style="margin-bottom: 10px"><span>For:</span>
        <div class="segb" role="group" aria-label="For">
          <button type="button" :class="{ on: !isDept }" data-scope="person" @click="f.scope = 'person'">One person</button>
          <button type="button" :class="{ on: isDept }" data-scope="department" @click="f.scope = 'department'">Whole department</button>
        </div>
      </div>
      <div class="kform" data-testid="sr-new">
        <div v-if="!isDept" class="kf" style="grid-column: 1 / -1"><label for="sr-p">Person</label><select id="sr-p" v-model="f.empId" class="inp"><option v-for="p in st.people" :key="p._id" :value="p._id">{{ p.name }}</option></select></div>
        <div v-else class="kf" style="grid-column: 1 / -1"><label for="sr-d">Department</label>
          <select id="sr-d" v-model="f.department" class="inp"><option v-for="d in st.departments" :key="d" :value="d">{{ d }}</option></select>
          <div class="note-box" style="margin-top: 6px" data-testid="sr-dept-note">Applies to everyone in this department{{ f.dates ? ' between From and To' : ', with no end date' }}. {{ f.department }} has {{ deptCount }} {{ deptCount === 1 ? 'person' : 'people' }}.</div>
        </div>
        <div class="kf" style="grid-column: 1 / -1"><label for="sr-s">Shift asked for</label>
          <select id="sr-s" v-model="f.shift" class="inp"><option v-for="o in shiftOptions" :key="o.value" :value="o.value">{{ o.label }}</option><option :value="R.CUSTOM">Custom shift</option></select>
        </div>
        <div v-if="isCustom" class="cust-box" style="grid-column: 1 / -1" data-testid="sr-custom">
          <div class="cust">
            <div class="kf"><label for="sr-cs">Start time</label><select id="sr-cs" v-model="f.customStart" class="inp"><option v-for="t in TIMES" :key="t.value" :value="t.value">{{ t.label }}</option></select></div>
            <div class="kf"><label for="sr-ce">End time</label><select id="sr-ce" v-model="f.customEnd" class="inp"><option v-for="t in TIMES" :key="t.value" :value="t.value">{{ t.label }}</option></select></div>
            <div class="kf"><label for="sr-cl">Lunch length</label><select id="sr-cl" v-model.number="f.customLunch" class="inp"><option :value="45">45 minutes</option><option :value="60">1 hour</option></select></div>
          </div>
          <div v-if="badTimes" class="live bad" role="alert" data-testid="sr-preview">End time must be after the start time.</div>
          <div v-else class="live" data-testid="sr-preview"><b>{{ preview }}</b><br /><span style="opacity: 0.85">{{ R.previewNote(att.rawPolicy) }}</span></div>
        </div>
        <div class="kf" style="grid-column: 1 / -1"><label>Dates</label>
          <div class="tg-row"><button type="button" class="tgl" :class="{ on: f.dates }" role="switch" :aria-checked="f.dates" aria-label="Set dates" data-testid="sr-dates" @click="f.dates = !f.dates; err = ''" /><span>Set dates</span><span v-if="!f.dates" class="muted" style="font-size: 12px">Optional</span></div>
        </div>
        <template v-if="showDates">
          <div class="kf"><label for="sr-f">From</label><input id="sr-f" v-model="f.from" class="inp" type="date" /></div>
          <div class="kf"><label for="sr-t">To</label><input id="sr-t" v-model="f.to" class="inp" type="date" /></div>
        </template>
        <div v-else class="kf" style="grid-column: 1 / -1"><div class="note-box" data-testid="sr-standing-note">No end date: once approved, this applies to {{ whoText }} from the day it is decided, until another request replaces it. It does not change {{ isDept ? "the department's default shift" : "this person's usual shift" }}.</div></div>
        <div class="kf" style="grid-column: 1 / -1"><label for="sr-n">Why (5 to 300 characters)</label><textarea id="sr-n" v-model="f.why" class="inp ta" rows="3" /></div>
      </div>
      <div v-if="err" class="se-err" role="alert" data-testid="sr-error">{{ err }}</div>
      <template #footer>
        <button class="btn out" type="button" data-close @click="adding = false">Cancel</button>
        <button class="btn pri" type="button" :disabled="busy" data-testid="sr-send" @click="create">Send request</button>
      </template>
    </Dialog>
  </div>
</template>
