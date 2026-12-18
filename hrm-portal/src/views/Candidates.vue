<script setup lang="ts">
// Candidate book (mock screens-a: CANDIDATES): search, filters, List and Kanban stage pipeline, a drawer with contact details, notes and documents, Add Candidate,
// Schedule interview. Owners and managers only. Candidate data stays in job_applicants: the CNIC is kept as its last six digits, there is no file upload and no outside service.
import { computed, onMounted, reactive, ref, watch } from 'vue'
import Dialog from '@/components/Dialog.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import PAvatar from '@/components/PAvatar.vue'
import PageActions from '@/components/PageActions.vue'
import ScheduleDialog from '@/components/ScheduleDialog.vue'
import { useRecruitmentStore, WRITE_OFF } from '@/stores/recruitment'
import { useToast } from '@/composables'
import * as R from '@/logic/recruitment'
import { fmtDate } from '@/logic/format'

const rs = useRecruitmentStore()
const toast = useToast()
const view = ref<'list' | 'kanban'>('list')
const f = reactive({ q: '', op: '', stage: '', src: '' })
const sel = ref<R.CandidateDoc | null>(null)
const menu = ref(false)
const note = ref('')
const adding = ref(false)
const scheduling = ref(false)
const busy = ref(false)

onMounted(() => void rs.load())
const rows = computed(() => R.filterCandidates(rs.cands, f))
const opName = (id: string) => rs.openingOf(id)?.title || 'Opening removed'
const dayOf = (ms: number) => fmtDate(new Date(ms + 5 * 3600000).toISOString().slice(0, 10))
watch(
  () => rs.cands,
  (cs) => {
    if (sel.value) sel.value = cs.find((c) => c._id === sel.value!._id) ?? null
  },
)
const canWrite = computed(() => rs.isStaff && rs.writeOn)
const byWho = (c: R.CandidateDoc) => (rs.openingOf(c.opening) ? rs.openingOf(c.opening)!.ref + ', ' + (rs.openingOf(c.opening)!.dept || 'Not set') : 'Opening removed')
const notes = computed(() => (sel.value ? [...sel.value.notes].reverse() : []))
function openCand(c: R.CandidateDoc) {
  sel.value = c
  menu.value = false
  note.value = ''
}
async function move(to: string) {
  if (!sel.value) return
  busy.value = true
  const r = await rs.moveStage(sel.value._id!, to)
  busy.value = false
  toast(r.message)
  if (r.ok) menu.value = false
}
async function addNote() {
  if (!sel.value) return
  busy.value = true
  const r = await rs.addNote(sel.value._id!, note.value)
  busy.value = false
  toast(r.message)
  if (r.ok) note.value = ''
}

// ---- Add Candidate
const nf = reactive({ name: '', opening: '', phone: '', source: 'Walk-in', expected: '', cnic: '' })
const nerr = ref('')
const openOnes = computed(() => rs.openings.filter((o) => o.status === 'Open'))
function startAdd() {
  Object.assign(nf, { name: '', opening: openOnes.value[0]?._id || '', phone: '', source: 'Walk-in', expected: '', cnic: '' })
  nerr.value = ''
  adding.value = true
}
async function saveNew() {
  busy.value = true
  const r = await rs.addCandidate({ name: nf.name, opening: nf.opening, phone: nf.phone, source: nf.source, expected: nf.expected, cnicLast6: nf.cnic })
  busy.value = false
  if (r.ok) {
    adding.value = false
    toast(r.message)
  } else nerr.value = r.message
}
</script>

<template>
  <div v-if="!rs.isStaff" class="pgw" data-testid="recruit-denied"><NeedsRules title="Owners and managers only." text="This screen is for owners and managers. Ask one of them if you need something here." /></div>
  <div v-else class="pgw" data-testid="candidates">
    <PageActions>
      <button v-if="canWrite && rs.status === 'ready'" class="btn out" type="button" data-testid="schedule-open" @click="scheduling = true">Schedule interview</button>
      <button v-if="canWrite && rs.status === 'ready'" class="btn pri" type="button" data-testid="add-candidate" @click="startAdd">+ Add Candidate</button>
    </PageActions>
    <div v-if="rs.status === 'idle' || rs.status === 'loading'" class="muted">Loading candidates.</div>
    <NeedsRules v-else-if="rs.status === 'denied'" title="Recruitment is not switched on on the server yet" text="The server refused the read: the recruitment collections have no published rules yet, or this login is not allowed. Nothing was loaded or saved." flag="VITE_RECRUITMENT_WRITE" />
    <div v-else-if="rs.status === 'error'" class="bn red" role="alert"><span>Could not load the candidates. Check your connection and try again.</span></div>
    <template v-else>
      <div v-if="!rs.writeOn" class="bn blue" role="status" data-testid="write-off"><span>{{ WRITE_OFF }}</span></div>
      <div class="tabs" role="tablist"><button v-for="v in (['list', 'kanban'] as const)" :key="v" class="tab" :class="{ on: view === v }" role="tab" :aria-selected="view === v" type="button" :data-view="v" @click="view = v">{{ v === 'list' ? 'List' : 'Kanban' }}</button></div>
      <div class="kfb">
        <input v-model="f.q" class="inp" type="text" aria-label="Search candidate" placeholder="Search candidate" data-testid="cand-search" />
        <select v-model="f.op" class="inp" aria-label="Opening" data-testid="f-opening"><option value="">Opening</option><option v-for="o in rs.openings" :key="o._id" :value="o._id">{{ o.title }}</option></select>
        <select v-model="f.stage" class="inp" aria-label="Stage" data-testid="f-stage"><option value="">Stage</option><option v-for="s in R.STAGES" :key="s" :value="s">{{ s }}</option></select>
        <select v-model="f.src" class="inp" aria-label="Source" data-testid="f-source"><option value="">Source</option><option v-for="s in R.SOURCES" :key="s" :value="s">{{ s }}</option></select>
        <span class="sp" /><span class="cnt2" data-testid="cand-count">{{ rows.length }} of {{ rs.cands.length }} candidates</span>
      </div>
      <div v-if="view === 'kanban'" class="kb rc-kb" data-testid="kanban">
        <div v-for="sg in R.STAGES" :key="sg" class="kcol" :data-stage="sg">
          <h4>{{ sg }} <span class="n">{{ rows.filter((c) => c.stage === sg).length }}</span></h4>
          <div v-for="c in rows.filter((x) => x.stage === sg)" :key="c._id" class="kc rc-kc" tabindex="0" role="button" :data-cand="c._id" @click="openCand(c)" @keydown.enter.prevent="openCand(c)" @keydown.space.prevent="openCand(c)">
            <b>{{ c.fullName }}</b><small>{{ opName(c.opening) }}</small><span class="m"><span class="pill gray">{{ c.source }}</span><small>{{ R.pkr(c.expectedSalary) }}</small></span>
          </div>
        </div>
      </div>
      <div v-else class="tw">
        <table class="kt" style="min-width: 760px" data-testid="cand-table">
          <thead><tr><th scope="col">Candidate</th><th scope="col">Opening</th><th scope="col">Stage</th><th scope="col">Source</th><th scope="col" class="r">Expected</th><th scope="col">Applied</th></tr></thead>
          <tbody>
            <tr v-if="!rows.length"><td colspan="6" style="height: auto; position: static"><div class="emp"><b>No candidates match.</b><p>Try a different search or clear a filter.</p></div></td></tr>
            <tr v-for="c in rows" :key="c._id" class="row" tabindex="0" :data-row="c._id" @click="openCand(c)" @keydown.enter.prevent="openCand(c)">
              <td><span class="rc-who"><PAvatar :name="c.fullName" :size="28" /><span class="n"><b>{{ c.fullName }}</b><small>{{ c.phone || 'No phone' }}</small></span></span></td>
              <td>{{ opName(c.opening) }}</td><td><span class="pill" :class="R.STAGE_THEME[c.stage]">{{ c.stage }}</span></td><td>{{ c.source }}</td><td class="r">{{ R.pkr(c.expectedSalary) }}</td><td>{{ fmtDate(c.applied) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <Dialog v-if="sel" :title="sel.fullName" drawer @close="sel = null">
      <div data-testid="cand-drawer">
        <div class="rc-dh"><PAvatar :name="sel.fullName" :size="48" /><div class="n"><div class="nl"><b>{{ sel.fullName }}</b><span class="pill" :class="R.STAGE_THEME[sel.stage]" data-testid="cand-stage">{{ sel.stage }}</span></div><span class="t2 muted">{{ opName(sel.opening) }}</span></div></div>
        <div v-if="canWrite" class="krow">
          <button class="btn out sm" type="button" data-testid="move-stage" @click="menu = !menu">Move stage</button>
          <button v-if="R.isActive(sel)" class="btn out sm" type="button" data-testid="cand-schedule" @click="scheduling = true">Schedule interview</button>
        </div>
        <div v-if="menu && canWrite" class="rc-menu" role="menu" aria-label="Move stage to"><button v-for="sg in R.STAGES" :key="sg" type="button" class="rc-chip" :class="{ on: sg === sel.stage }" :data-stage-to="sg" :disabled="busy" @click="move(sg)">{{ sg }}</button></div>
        <p v-if="sel.stage === 'Hired'" class="rc-hint" data-testid="hired-note">Hired. Add them as an employee in GRVY Ops, then start their checklist under Onboarding.</p>
        <div class="rc-sec">Contact</div>
        <div class="rc-kv"><span>Phone</span><span>{{ sel.phone || 'Not given' }}</span></div>
        <div class="rc-kv"><span>WhatsApp</span><span>{{ R.whatsapp(sel.phone) || 'Not available' }}</span></div>
        <div class="rc-kv"><span>CNIC</span><span>{{ sel.cnicLast6 ? 'Ending ' + sel.cnicLast6 : 'Not given' }}</span></div>
        <div class="rc-sec">Application</div>
        <div class="rc-kv"><span>Source</span><span>{{ sel.source }}</span></div><div class="rc-kv"><span>Expected salary</span><span>{{ R.pkr(sel.expectedSalary) }}</span></div>
        <div class="rc-kv"><span>Applied</span><span>{{ fmtDate(sel.applied) }}</span></div><div class="rc-kv"><span>Opening</span><span>{{ byWho(sel) }}</span></div>
        <div class="rc-sec">Notes</div>
        <ul class="rc-tl" data-testid="cand-notes"><li v-for="(n, i) in notes" :key="i">{{ n.text }}<small>{{ dayOf(n.at) }}</small></li></ul>
        <div v-if="canWrite" class="rc-add"><input v-model="note" class="inp" type="text" maxlength="500" placeholder="Add a note" aria-label="Add a note" data-testid="note-input" @keydown.enter.prevent="addNote" /><button class="btn out" type="button" data-testid="note-add" :disabled="busy" @click="addNote">Add</button></div>
        <div class="rc-sec">Documents</div>
        <div v-for="d in sel.docs" :key="d" class="rc-doc"><span>{{ d }}</span><small>received</small></div>
        <p v-if="!sel.docs.length" class="muted" style="font-size: 13px; margin: 4px 0 0">None received yet.</p>
      </div>
    </Dialog>

    <Dialog v-if="adding" title="Add Candidate" @close="adding = false">
      <div class="kform" data-testid="cand-form">
        <div class="kf rc-full"><label for="sa-an">Full name*</label><input id="sa-an" v-model="nf.name" class="inp" type="text" maxlength="80" /></div>
        <div class="kf rc-full"><label for="sa-ao">Opening</label><select id="sa-ao" v-model="nf.opening" class="inp"><option v-for="o in openOnes" :key="o._id" :value="o._id">{{ o.title }}</option></select><span v-if="!openOnes.length" class="rc-err">No opening is open. Publish one first.</span></div>
        <div class="kf"><label for="sa-ap">Phone</label><input id="sa-ap" v-model="nf.phone" class="inp" type="tel" maxlength="20" placeholder="0300-1234567" /></div>
        <div class="kf"><label for="sa-as">Source</label><select id="sa-as" v-model="nf.source" class="inp"><option v-for="s in R.SOURCES" :key="s">{{ s }}</option></select></div>
        <div class="kf"><label for="sa-ae">Expected salary (PKR)</label><input id="sa-ae" v-model="nf.expected" class="inp" type="number" min="0" /></div>
        <div class="kf"><label for="sa-ac">CNIC, last 6 digits</label><input id="sa-ac" v-model="nf.cnic" class="inp" type="text" inputmode="numeric" maxlength="6" /><span class="hnt">Only the last 6 digits are kept.</span></div>
        <div v-if="nerr" class="rc-full rc-err" role="alert" data-testid="cand-error">{{ nerr }}</div>
      </div>
      <template #footer><button class="btn out" type="button" data-close @click="adding = false">Cancel</button><button class="btn pri" type="button" :disabled="busy" data-testid="cand-save" @click="saveNew">Save candidate</button></template>
    </Dialog>
    <ScheduleDialog v-if="scheduling" :cand-id="sel?._id" @close="scheduling = false" @done="scheduling = false" />
  </div>
</template>
