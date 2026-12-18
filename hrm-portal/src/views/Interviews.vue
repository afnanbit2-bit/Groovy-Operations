<script setup lang="ts">
// Interviews (mock screens-a: INTERVIEWS): Upcoming, Week calendar and Done tabs, "Schedule interview", and a feedback dialog (rating 1 to 5, hire or no hire, a few words).
// Times are shown in plain 12-hour words ("3:00 pm"). Owners and managers only.
import { computed, onMounted, ref } from 'vue'
import Dialog from '@/components/Dialog.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import PAvatar from '@/components/PAvatar.vue'
import PageActions from '@/components/PageActions.vue'
import ScheduleDialog from '@/components/ScheduleDialog.vue'
import { useRecruitmentStore, WRITE_OFF } from '@/stores/recruitment'
import { useToast } from '@/composables'
import * as R from '@/logic/recruitment'
import { fmtDate, fmtTime12 } from '@/logic/format'

const rs = useRecruitmentStore()
const toast = useToast()
const tab = ref<'upcoming' | 'week' | 'past'>('upcoming')
const wk = ref(0)
const scheduling = ref(false)
const sel = ref<R.InterviewDoc | null>(null)
const rating = ref(0)
const rec = ref('')
const fb = ref('')
const err = ref('')
const busy = ref(false)
onMounted(() => void rs.load())

const upcoming = computed(() => rs.ivs.filter((i) => i.status === 'Scheduled').sort(R.byWhen))
const past = computed(() => rs.ivs.filter((i) => i.status === 'Done').sort((a, b) => R.byWhen(b, a)))
const candOf = (i: R.InterviewDoc) => rs.candOf(i.applicant)
const nameOf = (i: R.InterviewDoc) => candOf(i)?.fullName || 'Candidate removed'
const roleOf = (i: R.InterviewDoc) => rs.openingOf(i.opening)?.title || 'Opening removed'
const when = (i: R.InterviewDoc) => R.whenOf(i, rs.today)
const canWrite = computed(() => rs.isStaff && rs.writeOn)
const monday = computed(() => R.addDays(R.mondayOf(rs.today), wk.value * 7))
const days = computed(() =>
  R.WEEKDAYS.map((label, d) => {
    const iso = R.addDays(monday.value, d)
    return { label, iso, n: +iso.slice(8), today: iso === rs.today, evs: rs.ivs.filter((i) => i.date === iso).sort((a, b) => (a.time < b.time ? -1 : 1)) }
  }),
)

function openFb(i: R.InterviewDoc) {
  sel.value = i
  rating.value = i.rating || 0
  rec.value = i.recommendation || ''
  fb.value = i.feedback || ''
  err.value = ''
}
async function submit() {
  if (!sel.value) return
  if (!rating.value || !rec.value) {
    err.value = 'Pick a rating and a hire or no hire recommendation.'
    return
  }
  busy.value = true
  const r = await rs.submitFeedback(sel.value._id!, rating.value, rec.value, fb.value)
  busy.value = false
  if (r.ok) {
    toast(r.message)
    sel.value = null
  } else err.value = r.message
}
</script>

<template>
  <div v-if="!rs.isStaff" class="pgw" data-testid="recruit-denied"><NeedsRules title="Owners and managers only." text="This screen is for owners and managers. Ask one of them if you need something here." /></div>
  <div v-else class="pgw" data-testid="interviews">
    <PageActions><button v-if="canWrite && rs.status === 'ready'" class="btn pri" type="button" data-testid="schedule-open" @click="scheduling = true">Schedule interview</button></PageActions>
    <div v-if="rs.status === 'idle' || rs.status === 'loading'" class="muted">Loading interviews.</div>
    <NeedsRules v-else-if="rs.status === 'denied'" title="Recruitment is not switched on on the server yet" text="The server refused the read: the recruitment collections have no published rules yet, or this login is not allowed. Nothing was loaded or saved." flag="VITE_RECRUITMENT_WRITE" />
    <div v-else-if="rs.status === 'error'" class="bn red" role="alert"><span>Could not load the interviews. Check your connection and try again.</span></div>
    <template v-else>
      <div v-if="!rs.writeOn" class="bn blue" role="status" data-testid="write-off"><span>{{ WRITE_OFF }}</span></div>
      <div class="tabs" role="tablist">
        <button class="tab" :class="{ on: tab === 'upcoming' }" role="tab" :aria-selected="tab === 'upcoming'" type="button" data-tab="upcoming" @click="tab = 'upcoming'">Upcoming<span class="tc">{{ upcoming.length }}</span></button>
        <button class="tab" :class="{ on: tab === 'week' }" role="tab" :aria-selected="tab === 'week'" type="button" data-tab="week" @click="tab = 'week'">Week calendar</button>
        <button class="tab" :class="{ on: tab === 'past' }" role="tab" :aria-selected="tab === 'past'" type="button" data-tab="past" @click="tab = 'past'">Done<span class="tc">{{ past.length }}</span></button>
      </div>
      <template v-if="tab === 'week'">
        <div class="rc-row2"><b data-testid="week-range">{{ fmtDate(monday) }} to {{ fmtDate(R.addDays(monday, 6)) }}</b>
          <span class="krow"><button class="btn out sm" type="button" data-wk="-1" @click="wk--">Previous week</button><button class="btn out sm" type="button" data-wk="0" @click="wk = 0">This week</button><button class="btn out sm" type="button" data-wk="1" @click="wk++">Next week</button></span></div>
        <div class="rc-week" data-testid="week">
          <div v-for="d in days" :key="d.iso" class="rc-wd" :class="{ today: d.today }" :data-day="d.iso">
            <h5>{{ d.label }} <i>{{ d.n }}</i></h5>
            <button v-for="i in d.evs" :key="i._id" type="button" class="rc-ev" :class="{ done: i.status === 'Done' }" :data-iv="i._id" @click="openFb(i)"><b>{{ fmtTime12(i.time) }}</b><span>{{ nameOf(i) }}</span><small>{{ i.round }}, {{ i.mode }}</small></button>
            <small v-if="!d.evs.length" class="muted">Free</small>
          </div>
        </div>
      </template>
      <div v-else class="tw">
        <table class="kt" style="min-width: 780px" :data-testid="tab === 'past' ? 'iv-past' : 'iv-upcoming'">
          <thead><tr><th scope="col">Candidate</th><th scope="col">Round</th><th scope="col">Interviewer</th><th scope="col">Mode</th><th scope="col">When</th><th scope="col">{{ tab === 'past' ? 'Result' : 'Status' }}</th></tr></thead>
          <tbody>
            <tr v-if="!(tab === 'past' ? past : upcoming).length"><td colspan="6" style="height: auto; position: static"><div class="emp"><b>{{ tab === 'past' ? 'No finished interviews yet.' : 'No interviews booked.' }}</b><p>{{ tab === 'past' ? 'Feedback appears here once an interview is marked done.' : 'Use Schedule interview to book one.' }}</p></div></td></tr>
            <tr v-for="i in tab === 'past' ? past : upcoming" :key="i._id" class="row" tabindex="0" :data-row="i._id" @click="openFb(i)" @keydown.enter.prevent="openFb(i)">
              <td><span class="rc-who"><PAvatar :name="nameOf(i)" :size="28" /><span class="n"><b>{{ nameOf(i) }}</b><small>{{ roleOf(i) }}</small></span></span></td>
              <td>{{ i.round }}</td><td>{{ i.interviewer }}</td><td><span class="pill" :class="i.mode === 'Phone' ? 'blue' : 'violet'">{{ i.mode }}</span></td><td>{{ when(i) }}</td>
              <td v-if="tab === 'past'"><span class="pill" :class="i.recommendation === 'Hire' ? 'green' : 'red'">{{ i.recommendation }}</span> <span class="muted">{{ i.rating }} of 5</span></td>
              <td v-else><span class="pill" :class="i.date === rs.today ? 'amber' : 'gray'">{{ i.date === rs.today ? 'Today' : 'Scheduled' }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <Dialog v-if="sel" :title="sel.status === 'Done' ? 'Interview feedback' : 'Interview for ' + nameOf(sel)" @close="sel = null">
      <div data-testid="feedback-form">
        <div class="rc-kv"><span>Candidate</span><span>{{ nameOf(sel) }}</span></div><div class="rc-kv"><span>Opening</span><span>{{ roleOf(sel) }}</span></div><div class="rc-kv"><span>Round</span><span>{{ sel.round }}</span></div>
        <div class="rc-kv"><span>Interviewer</span><span>{{ sel.interviewer }}</span></div><div class="rc-kv"><span>Mode</span><span>{{ sel.mode }}</span></div><div class="rc-kv"><span>When</span><span>{{ fmtDate(sel.date) }}, {{ fmtTime12(sel.time) }}</span></div>
        <template v-if="canWrite">
          <div class="rc-sec">Rating, 1 is weak and 5 is excellent</div>
          <div class="rc-chips" role="group" aria-label="Rating"><button v-for="n in 5" :key="n" type="button" class="rc-chip" :class="{ on: n === rating }" :aria-pressed="n === rating" :data-rate="n" @click="rating = n">{{ n }}</button></div>
          <div class="rc-sec">Recommendation</div>
          <div class="rc-chips" role="group" aria-label="Recommendation"><button v-for="t in ['Hire', 'No hire']" :key="t" type="button" class="rc-chip" :class="{ on: t === rec }" :aria-pressed="t === rec" :data-rec="t" @click="rec = t">{{ t }}</button></div>
          <div class="rc-sec">Feedback</div>
          <textarea v-model="fb" class="inp ta" rows="4" maxlength="1000" placeholder="What did you see? Keep it short and specific." aria-label="Feedback" data-testid="fb-text" />
        </template>
        <template v-else>
          <div class="rc-sec">Feedback</div>
          <p style="font-size: 13px; margin: 4px 0 0">{{ sel.status === 'Done' ? sel.rating + ' of 5, ' + sel.recommendation.toLowerCase() + '. ' + sel.feedback : 'No feedback yet.' }}</p>
        </template>
        <div v-if="err" class="rc-err" role="alert" style="margin-top: 6px" data-testid="fb-error">{{ err }}</div>
      </div>
      <template #footer><button class="btn out" type="button" data-close @click="sel = null">Close</button><button v-if="canWrite" class="btn pri" type="button" :disabled="busy" data-testid="fb-save" @click="submit">{{ sel.status === 'Done' ? 'Update feedback' : 'Submit feedback' }}</button></template>
    </Dialog>
    <ScheduleDialog v-if="scheduling" @close="scheduling = false" @done="scheduling = false" />
  </div>
</template>
