<script setup lang="ts">
// Onboarding checklists (mock screens-a: ONBOARDING): progress by person with a tickable joining checklist, and the joining checklist template (owners edit it).
// The last five steps are the sign-up onboarding tasks: sign-up approved, activation code handed over, account activated, profile photo added, policies read. Each step names who
// ticks it off; owners and managers can tick any step. The "Exit clearance" tab (Phase 6) is the mock's: the six clearance items and who checks each, plus a local example leaver. The real exit checklists are on the Exits screen.
import { computed, onMounted, ref } from 'vue'
import Dialog from '@/components/Dialog.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import PAvatar from '@/components/PAvatar.vue'
import PageActions from '@/components/PageActions.vue'
import { useRecruitmentStore } from '@/stores/recruitment'
import { useToast } from '@/composables'
import * as R from '@/logic/recruitment'
import { whyOff } from '@/data/offReasons'
import LoaderLogo from '@/components/LoaderLogo.vue'

const rs = useRecruitmentStore()
const toast = useToast()
const tab = ref<'people' | 'join' | 'exit'>('people')
// Exit clearance tab (mock EXIT_ITEMS): the template of what is checked when someone leaves. The example leaver's ticks are local to this page and never saved.
const EXIT_ITEMS: Array<[string, string, string]> = [['Loans cleared', 'Accounts', 'Blocks final payslip'], ['Advances cleared', 'Accounts', 'Blocks final payslip'], ['Store items returned', 'Store', 'Blocks final payslip'], ['ID card returned', 'HR', 'No'], ['Keys and locker returned', 'Store', 'No'], ['Other', 'HR', 'No']]
const exitTicks = ref<boolean[]>(EXIT_ITEMS.map(() => false))
const starting = ref(false)
const pick = ref('')
const step = ref('')
const busy = ref(false)
const err = ref('')
onMounted(() => void rs.load())

const lists = computed(() => [...rs.lists].sort((a, b) => b.startedAt - a.startedAt))
const canWrite = computed(() => rs.isStaff && rs.writeOn)
const canEditTemplate = computed(() => rs.isOwner && rs.writeOn)
const prog = (c: R.ChecklistDoc) => R.progressOf(c)

async function tick(c: R.ChecklistDoc, i: number, ev: Event) {
  const el = ev.target as HTMLInputElement
  const want = el.checked
  const r = await rs.toggle(c._id!, i, want)
  if (!r.ok) {
    el.checked = !want
    toast(r.message)
  }
}
function start() {
  pick.value = rs.peopleWithoutList[0]?.id || ''
  err.value = ''
  starting.value = true
}
async function begin() {
  busy.value = true
  const r = await rs.startOnboarding(pick.value)
  busy.value = false
  if (r.ok) {
    starting.value = false
    toast(r.message)
  } else err.value = r.message
}
async function addStep() {
  const r = await rs.addStep(step.value)
  toast(r.ok ? 'Step added.' : r.message)
  if (r.ok) step.value = ''
}
async function removeStep(i: number) {
  const r = await rs.removeStep(i)
  toast(r.ok ? 'Step removed.' : r.message)
}
</script>

<template>
  <div v-if="!rs.isStaff" class="pgw" data-testid="recruit-denied"><NeedsRules title="Owners and managers only." text="This screen is for owners and managers. Ask one of them if you need something here." /></div>
  <div v-else class="pgw" data-testid="onboarding">
    <PageActions><button v-if="canWrite && rs.status === 'ready'" class="btn pri" type="button" data-testid="start-onboarding" @click="start">Start onboarding</button></PageActions>
    <LoaderLogo v-if="rs.status === 'idle' || rs.status === 'loading'" label="Loading checklists" />
    <NeedsRules v-else-if="rs.status === 'denied'" title="Recruitment is not switched on on the server yet" text="The server refused the read: the recruitment collections have no published rules yet, or this login is not allowed. Nothing was loaded or saved." flag="VITE_RECRUITMENT_WRITE" />
    <div v-else-if="rs.status === 'error'" class="bn red" role="alert"><span>Could not load the checklists. Check your connection and try again.</span></div>
    <template v-else>
      <div class="tabs" role="tablist">
        <button class="tab" :class="{ on: tab === 'people' }" role="tab" :aria-selected="tab === 'people'" type="button" data-tab="people" @click="tab = 'people'">Progress by person<span class="tc">{{ lists.length }}</span></button>
        <button class="tab" :class="{ on: tab === 'join' }" role="tab" :aria-selected="tab === 'join'" type="button" data-tab="join" @click="tab = 'join'">Joining checklist</button>
        <button class="tab" :class="{ on: tab === 'exit' }" role="tab" :aria-selected="tab === 'exit'" type="button" data-tab="exit" @click="tab = 'exit'">Exit clearance</button>
      </div>
      <template v-if="tab === 'people'">
        <section v-if="!lists.length" class="kcard"><div class="kcb"><div class="emp"><b>No checklists started yet</b><p>{{ canWrite ? 'Press Start onboarding and pick a new joiner. They get the joining checklist.' : 'A new joiner appears here once their checklist is started.' }}</p></div></div></section>
        <div v-else class="kcols2" data-testid="people">
          <section v-for="c in lists" :key="c._id" class="kcard" :data-person="c._id">
            <div class="kcb">
              <div class="rc-pr"><PAvatar :name="c.employeeName" :size="36" /><span class="n"><b>{{ c.employeeName }}</b><small>{{ R.joinedText({ designation: c.designation, joined: c.joined }) }}</small></span>
                <span v-if="prog(c).done === prog(c).total" class="pill green" data-pct>Complete</span><span v-else class="pill" :class="prog(c).done ? 'blue' : 'gray'" data-pct>{{ prog(c).pct }}%</span></div>
              <div class="prog" role="progressbar" :aria-valuenow="prog(c).pct" aria-valuemin="0" aria-valuemax="100"><i :style="{ width: prog(c).pct + '%' }" /></div>
              <div class="rc-bd" style="margin: 6px 0 8px" data-count>{{ prog(c).done }} of {{ prog(c).total }} done</div>
              <div v-for="(it, i) in c.items" :key="i" class="rc-ck" :class="{ done: it.done }"><label class="chk"><input type="checkbox" :checked="it.done" :disabled="!canWrite" :title="whyOff({ role: !rs.isStaff, off: !rs.writeOn })" :data-task="i" :aria-label="it.label" @change="tick(c, i, $event)" /> {{ it.label }}</label><span class="own">{{ it.owner }}</span></div>
            </div>
          </section>
        </div>
      </template>
      <template v-else-if="tab === 'exit'">
        <section class="kcard" data-testid="exit-template">
          <div class="kch"><b>Exit clearance template</b></div>
          <div class="kcb">
            <div class="tw"><table class="kt" style="min-width: 420px"><thead><tr><th scope="col">Item</th><th scope="col">Checked by</th><th scope="col">Final payslip</th></tr></thead><tbody><tr v-for="x in EXIT_ITEMS" :key="x[0]"><td>{{ x[0] }}</td><td>{{ x[1] }}</td><td>{{ x[2] }}</td></tr></tbody></table></div>
            <div class="rc-sec" style="margin-top: 16px">Example leaver <span class="pill gray" data-testid="exit-preview">Preview only, not saved</span></div>
            <p class="muted" style="font-size: 12.5px; margin: 4px 0 0">These ticks are not saved anywhere and this is not a real person. Use the Exits screen for a real leaver.</p>
            <div class="rc-pr" style="margin-top: 8px"><PAvatar name="Allah Ditta" :size="32" /><span class="n"><b>Allah Ditta</b><small>Cleaner, last day 31 Dec 2026</small></span></div>
            <div v-for="(x, i) in EXIT_ITEMS" :key="x[0]" class="rc-ck" :class="{ done: exitTicks[i] }"><label class="chk"><input v-model="exitTicks[i]" type="checkbox" :data-exit="i" :aria-label="x[0]" /> {{ x[0] }}</label><span class="own">{{ x[1] }}</span></div>
          </div>
        </section>
        <p class="muted" style="font-size: 12.5px; margin: 0">This is the template only. Real exits and their checklists are on the Exits screen.</p>
      </template>
      <template v-else>
        <section class="kcard" data-testid="template">
          <div class="kch"><b>Joining checklist template</b><span class="pill gray">{{ rs.templateItems.length }} steps</span></div>
          <div class="kcb">
            <div v-for="(it, i) in rs.templateItems" :key="it.label" class="rc-ck" :data-step="i"><span class="muted" style="width: 20px">{{ i + 1 }}</span><span class="chk" style="flex: 1">{{ it.label }}</span><span class="own">{{ it.owner }}</span>
              <button v-if="canEditTemplate" type="button" class="ib" style="width: 28px; height: 28px" :aria-label="'Remove ' + it.label" :data-remove="i" @click="removeStep(i)"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true" style="width: 14px; height: 14px"><path d="M6 6l12 12M18 6 6 18" /></svg></button></div>
            <div v-if="canEditTemplate" class="rc-add"><input v-model="step" class="inp" type="text" maxlength="80" placeholder="Add a step" aria-label="Add a step" data-testid="step-input" @keydown.enter.prevent="addStep" /><button class="btn out" type="button" data-testid="step-add" @click="addStep">Add step</button></div>
          </div>
        </section>
        <p class="muted" style="font-size: 12.5px; margin: 0">New hires get this list on their first day. Each step names who ticks it off. Changing the list does not change checklists already started.</p>
      </template>
    </template>

    <Dialog v-if="starting" title="Start onboarding" @close="starting = false">
      <div class="kform" style="grid-template-columns: 1fr" data-testid="start-form">
        <div class="kf"><label for="ob-p">New joiner</label><select id="ob-p" v-model="pick" class="inp"><option v-for="p in rs.peopleWithoutList" :key="p.id" :value="p.id">{{ p.name }}{{ p.designation ? ', ' + p.designation : '' }}</option></select>
          <span v-if="!rs.peopleWithoutList.length" class="hnt">Everyone on the employee list already has a checklist.</span></div>
        <p class="muted" style="font-size: 12.5px; margin: 0">They get the {{ rs.templateItems.length }} steps of the joining checklist.</p>
      </div>
      <div v-if="err" class="se-err" role="alert" data-testid="start-error">{{ err }}</div>
      <template #footer><button class="btn out" type="button" data-close @click="starting = false">Cancel</button><button class="btn pri" type="button" :disabled="busy || !pick" data-testid="start-ok" @click="begin">Start checklist</button></template>
    </Dialog>
  </div>
</template>
