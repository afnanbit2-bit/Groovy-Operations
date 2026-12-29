<script setup lang="ts">
// Hiring requests (approved mock hrm/hiring-request-mock, frames 1 to 5). The list shows each request with the places it is posted and the responses logged there; a row opens the detail
// (?id= in the address, so Back and reload both work); New hiring request opens the compact form (owners and managers). The route (/openings) and the nav id stay `openings`.
// Recruitment is for owners and managers: a worker never gets here (nav, router) and this screen refuses them too. Writes need VITE_RECRUITMENT_WRITE and the live rules.
// Owners and managers both file requests; a new request is Pending until both owners say yes (the list shows 'Pending' and '1 of 2', or 'Declined', and 'Locked' under Posted on).
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import HiringDetail from '@/components/HiringDetail.vue'
import HiringRequestForm from '@/components/HiringRequestForm.vue'
import Icon from '@/components/Icon.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import PageActions from '@/components/PageActions.vue'
import { useRecruitmentStore } from '@/stores/recruitment'
import { useJobDraftStore } from '@/stores/jobDraft'
import * as R from '@/logic/recruitment'
import LoaderLogo from '@/components/LoaderLogo.vue'

const rs = useRecruitmentStore()
const status = ref('')
const q = ref('')
const posting = ref(false)
const editId = ref('')
const initial = ref<R.JobForm>(R.newForm())
const canPost = computed(() => rs.isStaff && rs.writeOn)

// Back from the Departments page (?dept=<new name> after creating, ?resume=1 without): the half-filled form comes back once. A draft with no such query is stale and dropped.
const route = useRoute()
const router = useRouter()
const drafts = useJobDraftStore()
{
  const back = typeof route.query.dept === 'string' || route.query.resume === '1'
  const dr = back ? drafts.take() : null
  if (!back) drafts.clear()
  if (dr && rs.isStaff && rs.writeOn) {
    initial.value = { ...R.newForm(), ...dr.form }
    if (typeof route.query.dept === 'string' && route.query.dept) initial.value.dept = route.query.dept
    editId.value = dr.editId
    posting.value = true
  }
  if (back) void router.replace({ path: route.path, query: {} })
}

onMounted(() => void rs.load())
const openId = computed(() => (typeof route.query.id === 'string' ? route.query.id : ''))
const list = computed(() => {
  const t = q.value.trim().toLowerCase()
  return rs.openings.filter((o) => (!status.value || o.status === status.value) && (!t || (o.title + ' ' + o.dept).toLowerCase().includes(t)))
})
const candidates = (id: string | undefined) => rs.cands.filter((c) => c.opening === id).length
const updated = (o: R.OpeningDoc) => R.stampText(o.updatedAt)
const show = (id: string) => void router.push({ path: route.path, query: { id } })
const toList = () => void router.push({ path: route.path, query: {} })

function start() {
  editId.value = ''
  initial.value = R.newForm()
  posting.value = true
}
function edit(o: R.OpeningDoc) {
  editId.value = o._id!
  initial.value = R.formFromOpening(o)
  posting.value = true
}
/** After a decline: the New form again, filled from the declined request (a new request, not an edit). */
function refile(o: R.OpeningDoc) {
  editId.value = ''
  initial.value = R.formFromOpening(o)
  posting.value = true
}
function saved(id: string) {
  posting.value = false
  editId.value = ''
  show(id)
}
</script>

<template>
  <div v-if="!rs.isStaff" class="pgw" data-testid="recruit-denied"><NeedsRules title="Owners and managers only." text="This screen is for owners and managers. Ask one of them if you need something here." /></div>
  <HiringRequestForm v-else-if="posting && canPost" :key="editId || 'new'" :initial="initial" :edit-id="editId" @exit="posting = false" @saved="saved" />
  <div v-else-if="rs.status === 'idle' || rs.status === 'loading'" class="pgw" data-testid="openings"><LoaderLogo label="Loading hiring requests" /></div>
  <div v-else-if="rs.status === 'denied'" class="pgw" data-testid="openings"><NeedsRules title="Recruitment is not switched on on the server yet" text="The server refused the read: the recruitment collections (job_openings, job_applicants, interviews, onboarding_tasks) have no published rules yet, or this login is not allowed. Nothing was loaded or saved." flag="VITE_RECRUITMENT_WRITE" /></div>
  <div v-else-if="rs.status === 'error'" class="pgw" data-testid="openings"><div class="bn red" role="alert"><span>Could not load the hiring requests. Check your connection and try again.</span></div></div>
  <HiringDetail v-else-if="openId" :id="openId" @back="toList" @edit="edit" @refile="refile" />
  <div v-else class="pgw" data-testid="openings">
    <PageActions><button v-if="canPost" class="btn pri" type="button" data-testid="new-opening" @click="start"><Icon name="plus" :size="14" />New hiring request</button></PageActions>
    <div class="note-box">A hiring request is internal. It records exactly who we are looking for. Nothing here is shown to candidates; the ad is posted on other sites and tracked on the request.</div>
    <div class="hr-bar">
      <input v-model="q" class="inp" type="search" placeholder="Search role or department" aria-label="Search" data-testid="hr-search" />
      <select v-model="status" class="inp" aria-label="Status" data-testid="status-filter"><option value="">All statuses</option><option v-for="s in R.OPENING_STATUSES" :key="s" :value="s">{{ s }}</option></select>
      <span class="sp" /><span class="cnt2" data-testid="hr-count">{{ list.length }} {{ list.length === 1 ? 'request' : 'requests' }}</span>
    </div>
    <div class="kcard hr-list" data-testid="openings-table">
      <div class="hr-lh"><span>Role</span><span>Department</span><span style="text-align: right">Openings</span><span>Status</span><span>Posted on</span><span style="text-align: right">Candidates</span><span>Updated</span></div>
      <div v-if="!list.length" class="hr-empty" data-testid="hr-none"><b>{{ rs.openings.length ? 'No hiring requests match.' : 'No hiring requests yet.' }}</b> {{ rs.openings.length ? 'Try a different search or status.' : canPost ? 'Press New hiring request to add the first one.' : '' }}</div>
      <div v-for="o in list" :key="o._id" class="hr-lr" role="button" tabindex="0" :data-row="o._id" @click="show(o._id!)" @keydown.enter.prevent="show(o._id!)">
        <div class="c-r"><b>{{ o.title }}</b></div>
        <div class="c-d"><span class="hr-lbl">Department</span>{{ o.dept || 'Not set' }}</div>
        <div class="c-o hr-num"><span class="hr-lbl">Openings</span>{{ o.vacancies }}</div>
        <div class="c-s"><span class="pill" :class="R.listPill(o).c" data-testid="row-status">{{ R.listPill(o).t }}</span><div v-if="R.apprPill(o)" style="margin-top: 4px"><span class="pill" :class="R.apprPill(o)!.c" data-testid="row-appr">{{ R.apprPill(o)!.t }}</span></div></div>
        <div class="c-p"><span class="hr-lbl">Posted on</span>
          <span v-if="!R.isApproved(o)" class="pill gray" data-testid="row-locked">Locked</span>
          <div v-else-if="R.postedChips(o).length" class="hr-chips" data-testid="row-chips"><span v-for="(c, i) in R.postedChips(o)" :key="i" class="hr-chip" :title="R.channelLabel(c)">{{ c.channel }}<i>{{ c.responses }}</i></span></div>
          <span v-else class="pill amber" data-testid="row-notposted">Not posted yet</span></div>
        <div class="c-c hr-num"><span class="hr-lbl">Candidates</span><span data-testid="row-cands">{{ candidates(o._id) }}</span></div>
        <div class="c-u"><span class="hr-lbl">Updated</span>{{ updated(o) }}</div>
      </div>
    </div>
    <div class="hnt">The number on each chip is the responses logged for that channel. Candidates counts each person once, even if they came from two sites.</div>
  </div>
</template>
