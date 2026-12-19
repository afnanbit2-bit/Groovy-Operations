<script setup lang="ts">
// Openings (mock screens-a: OPENINGS). List with three stat tiles, a status filter and a detail drawer; "+ New Opening" starts the 5-step Post a job page (owners only).
// Recruitment is for owners and managers: a worker never gets here (nav, router) and this screen refuses them too. Writes need VITE_RECRUITMENT_WRITE and the proposed rules.
import WriteOff from '@/components/WriteOff.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Dialog from '@/components/Dialog.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import PageActions from '@/components/PageActions.vue'
import PostJob from '@/components/PostJob.vue'
import RichText from '@/components/RichText.vue'
import { useRecruitmentStore, WRITE_OFF } from '@/stores/recruitment'
import { useJobDraftStore } from '@/stores/jobDraft'
import { useToast } from '@/composables'
import * as R from '@/logic/recruitment'
import { fmtDate } from '@/logic/format'

const rs = useRecruitmentStore()
const toast = useToast()
const status = ref('')
const posting = ref(false)
const editId = ref('')
const initial = ref<R.JobForm>(R.newForm())
const sel = ref<R.OpeningDoc | null>(null)
const busy = ref(false)
const initialStep = ref(1)

// Back from the Departments page (?dept=<new name> after creating, ?resume=1 without): the half-filled Post a job form comes back once. A draft with no such query is stale and dropped.
const route = useRoute()
const router = useRouter()
const drafts = useJobDraftStore()
{
  const back = typeof route.query.dept === 'string' || route.query.resume === '1'
  const dr = back ? drafts.take() : null
  if (!back) drafts.clear()
  if (dr && rs.isOwner && rs.writeOn) {
    initial.value = dr.form
    if (typeof route.query.dept === 'string' && route.query.dept) initial.value.dept = route.query.dept
    editId.value = dr.editId
    initialStep.value = dr.step
    posting.value = true
  }
  if (back) void router.replace({ path: route.path, query: {} })
}

onMounted(() => void rs.load())
const list = computed(() => rs.openings.filter((o) => !status.value || o.status === status.value))
const open = computed(() => rs.openings.filter((o) => o.status === 'Open'))
const vacancies = computed(() => open.value.reduce((a, o) => a + o.vacancies, 0))
const applicants = (id: string | undefined) => rs.cands.filter((c) => c.opening === id).length
const hired = computed(() => R.hiredThisMonth(rs.cands, rs.today))
const monthName = computed(() => new Date(rs.today + 'T00:00:00Z').toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }))
const canPost = computed(() => rs.isOwner && rs.writeOn)
const canChange = computed(() => rs.isOwner && rs.writeOn)
watch(
  () => rs.openings,
  (os) => {
    if (sel.value) sel.value = os.find((o) => o._id === sel.value!._id) ?? null
  },
)

function start() {
  initialStep.value = 1
  editId.value = ''
  initial.value = R.newForm()
  posting.value = true
}
function edit(o: R.OpeningDoc) {
  initialStep.value = 1
  editId.value = o._id!
  initial.value = R.formFromOpening(o)
  sel.value = null
  posting.value = true
}
function saved() {
  posting.value = false
  editId.value = ''
}
async function move(o: R.OpeningDoc, to: R.OpeningStatus) {
  busy.value = true
  const r = await rs.moveOpening(o._id!, to)
  busy.value = false
  toast(r.message)
}
const chips = (a: string[]) => a
</script>

<template>
  <div v-if="!rs.isStaff" class="pgw" data-testid="recruit-denied"><NeedsRules title="Owners and managers only." text="This screen is for owners and managers. Ask one of them if you need something here." /></div>
  <PostJob v-else-if="posting && canPost" :key="editId || 'new'" :initial="initial" :edit-id="editId" :initial-step="initialStep" @exit="posting = false" @saved="saved" />
  <div v-else class="pgw" data-testid="openings">
    <PageActions><button v-if="canPost && rs.status === 'ready'" class="btn pri" type="button" data-testid="new-opening" @click="start">+ New Opening</button></PageActions>
    <div v-if="rs.status === 'idle' || rs.status === 'loading'" class="muted">Loading openings.</div>
    <NeedsRules v-else-if="rs.status === 'denied'" title="Recruitment is not switched on on the server yet" text="The server refused the read: the recruitment collections (job_openings, job_applicants, interviews, onboarding_tasks) have no published rules yet, or this login is not allowed. Nothing was loaded or saved." flag="VITE_RECRUITMENT_WRITE" />
    <div v-else-if="rs.status === 'error'" class="bn red" role="alert"><span>Could not load the openings. Check your connection and try again.</span></div>
    <template v-else>
      <WriteOff v-if="!rs.writeOn" :text="WRITE_OFF" />
      <div v-else-if="!rs.isOwner" class="bn gray" role="status"><span>Only owners post and change openings. You can read them here.</span></div>
      <div class="kgrid">
        <div class="kstat"><span class="l">Open openings</span><span class="v" data-stat="open">{{ open.length }}</span><span class="s green">for {{ vacancies }} vacancies</span></div>
        <div class="kstat"><span class="l">Applicants</span><span class="v" data-stat="applicants">{{ rs.cands.length }}</span><span class="s">across all openings</span></div>
        <div class="kstat"><span class="l">Hired this month</span><span class="v" data-stat="hired">{{ hired }}</span><span class="s blue">in {{ monthName }}</span></div>
      </div>
      <div class="kfb">
        <select v-model="status" class="inp" aria-label="Status" data-testid="status-filter"><option value="">Status</option><option v-for="s in R.OPENING_STATUSES" :key="s" :value="s">{{ s }}</option></select>
        <span class="sp" /><span class="cnt2">{{ list.length }} openings</span>
      </div>
      <div class="tw">
        <table class="kt" style="min-width: 860px" data-testid="openings-table">
          <thead><tr><th scope="col">Title</th><th scope="col">Department</th><th scope="col">Designation</th><th scope="col" class="r">Vacancies</th><th scope="col">Salary range</th><th scope="col">Status</th><th scope="col" class="r">Applicants</th><th scope="col">Posted</th></tr></thead>
          <tbody>
            <tr v-if="!list.length"><td colspan="8" style="height: auto; position: static"><div class="emp"><b>No openings with this status.</b><p>{{ rs.openings.length ? 'Try a different status.' : 'Nothing is posted yet.' }}</p></div></td></tr>
            <tr v-for="o in list" :key="o._id" class="row" tabindex="0" :data-row="o._id" @click="sel = o" @keydown.enter.prevent="sel = o">
              <td><b>{{ o.title }}</b></td><td>{{ o.dept || 'Not set' }}</td><td>{{ o.desig }}</td><td class="r">{{ o.vacancies }}</td><td>{{ R.salaryShort(o.salaryMin, o.salaryMax) }}</td>
              <td><span class="pill" :class="R.OP_THEME[o.status]">{{ o.status }}</span></td><td class="r">{{ applicants(o._id) }}</td><td>{{ fmtDate(o.posted) || 'Not posted' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <Dialog v-if="sel" :title="sel.ref" drawer @close="sel = null">
      <div data-testid="opening-drawer">
        <div class="rc-dh"><div class="n"><div class="nl"><b>{{ sel.title }}</b><span class="pill" :class="R.OP_THEME[sel.status]">{{ sel.status }}</span><span v-if="sel.urgent" class="pill red">Urgent hiring</span></div><span class="t2 muted">{{ sel.dept || 'Not set' }}, {{ sel.posted ? 'posted ' + fmtDate(sel.posted) : 'not posted yet' }}</span></div></div>
        <div class="rc-kv"><span>Designation</span><span>{{ sel.desig }}</span></div><div class="rc-kv"><span>Vacancies</span><span>{{ sel.vacancies }}</span></div>
        <div class="rc-kv"><span>Salary range</span><span>{{ R.salaryText(sel.salaryMin, sel.salaryMax) }}</span></div><div class="rc-kv"><span>Shift</span><span>{{ R.shiftOf({ shift: sel.shift, dept: sel.dept }) }}</span></div>
        <div class="rc-kv"><span>Applicants</span><span>{{ applicants(sel._id) }}</span></div>
        <div class="rc-sec">Description</div>
        <RichText v-if="sel.description" :text="sel.description" /><p v-else class="muted" style="font-size: 13px; margin: 4px 0 0">No description yet.</p>
        <div class="rc-sec">Key responsibilities</div>
        <ul v-if="sel.responsibilities.length" class="rc-ul"><li v-for="x in sel.responsibilities" :key="x">{{ x }}</li></ul><p v-else class="muted" style="font-size: 13px; margin: 4px 0 0">None</p>
        <div class="rc-sec">Requirements</div>
        <div class="rc-kv"><span>Education</span><span>{{ sel.education }}</span></div><div class="rc-kv"><span>Experience</span><span>{{ R.expText(sel.expMin, sel.expMax) }}</span></div>
        <div class="rc-kv"><span>Languages</span><span>{{ sel.languages.join(', ') || 'None' }}</span></div><div class="rc-kv"><span>Machines</span><span>{{ sel.machines.join(', ') || 'None' }}</span></div><div class="rc-kv"><span>Documents</span><span>{{ sel.docsNeeded.join(', ') || 'None' }}</span></div>
        <div class="rc-sec">Must-have skills</div>
        <div v-if="sel.mustSkills.length" class="rc-pc"><span v-for="x in chips(sel.mustSkills)" :key="x">{{ x }}</span></div><p v-else class="muted" style="font-size: 13px; margin: 4px 0 0">None</p>
        <div class="rc-sec">Nice to have</div>
        <div v-if="sel.niceSkills.length" class="rc-pc"><span v-for="x in chips(sel.niceSkills)" :key="x">{{ x }}</span></div><p v-else class="muted" style="font-size: 13px; margin: 4px 0 0">None</p>
        <div class="rc-sec">Screening questions</div>
        <ul v-if="sel.questions.length" class="rc-ul"><li v-for="(q, i) in sel.questions" :key="i">{{ q.t }} <small class="muted">{{ q.type === 'yn' ? (q.must ? 'Yes or no, must be yes' : 'Yes or no') : 'Short text' }}</small></li></ul><p v-else class="muted" style="font-size: 13px; margin: 4px 0 0">None</p>
        <div class="rc-sec">Pay and benefits</div>
        <div class="rc-kv"><span>Pay type</span><span>{{ sel.payType }}</span></div><div class="rc-kv"><span>Overtime</span><span>{{ sel.overtime ? 'Eligible' : 'Not eligible' }}</span></div><div class="rc-kv"><span>Probation</span><span>{{ R.probationText(sel.probationMonths) }}</span></div>
        <div v-if="sel.benefits.length" class="rc-pc" style="margin-top: 6px"><span v-for="x in chips(sel.benefits)" :key="x">{{ x }}</span></div>
        <div class="rc-sec">Hiring process</div>
        <div class="rc-kv"><span>Reviewer</span><span>{{ sel.reviewer || 'Not set' }}</span></div><div class="rc-kv"><span>Channels</span><span>{{ sel.sources.join(', ') || 'None' }}</span></div>
        <div class="rc-kv"><span>Rounds</span><span>{{ sel.rounds.join(', then ') || 'None' }}</span></div><div class="rc-kv"><span>Auto-reject</span><span>{{ sel.autoReject ? 'On' : 'Off' }}</span></div>
        <div class="rc-sec">Applicants</div>
        <template v-if="applicants(sel._id)"><div v-for="c in rs.cands.filter((x) => x.opening === sel!._id)" :key="c._id" class="rc-doc"><span>{{ c.fullName }}</span><small><span class="pill" :class="R.STAGE_THEME[c.stage]">{{ c.stage }}</span></small></div></template>
        <p v-else class="muted" style="font-size: 13px">No applicants yet.</p>
        <div v-if="canChange" class="rc-menu" style="margin-top: 14px">
          <button v-if="sel.status === 'Draft'" class="btn out sm" type="button" data-testid="edit-draft" @click="edit(sel)">Edit draft</button>
          <button v-if="sel.status !== 'Open'" class="btn out sm" type="button" :disabled="busy" data-move="Open" @click="move(sel, 'Open')">{{ sel.status === 'Draft' ? 'Publish' : 'Reopen' }}</button>
          <button v-if="sel.status === 'Open'" class="btn out sm" type="button" :disabled="busy" data-move="On hold" @click="move(sel, 'On hold')">Put on hold</button>
          <button v-if="sel.status !== 'Closed' && sel.status !== 'Draft'" class="btn out sm" type="button" :disabled="busy" data-move="Closed" @click="move(sel, 'Closed')">Close opening</button>
        </div>
      </div>
    </Dialog>
  </div>
</template>
