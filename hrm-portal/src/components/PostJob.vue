<script setup lang="ts">
// Post a job: the approved mock's 5 steps (Job details, Requirements, Pay and benefits, Hiring process, Review) with a live preview "as candidates see it".
// Pay is a SALARY RANGE (min and max PKR a month), not a grade band. Owners only; the store checks the role and the VITE_RECRUITMENT_WRITE switch again.
// Nothing leaves the browser until Save draft or Publish; the preview is drawn here from the form, no outside service.
import { computed, nextTick, reactive, ref } from 'vue'
import Icon from './Icon.vue'
import PostJobPreview from './PostJobPreview.vue'
import { useRecruitmentStore } from '@/stores/recruitment'
import { useDepartmentsStore } from '@/stores/departments'
import { useIsPhone, useToast } from '@/composables'
import * as R from '@/logic/recruitment'
import { fmtDate } from '@/logic/format'

const props = defineProps<{ initial: R.JobForm; editId: string }>()
const emit = defineEmits<{ (e: 'exit'): void; (e: 'saved'): void }>()
const rs = useRecruitmentStore()
const ds = useDepartmentsStore()
const toast = useToast()
const phone = useIsPhone()
const d = reactive<R.JobForm>(JSON.parse(JSON.stringify(props.initial)))
const step = ref(1)
const max = ref(1)
const err = ref<R.Errors>({})
const ptab = ref<'edit' | 'preview'>('edit')
const busy = ref(false)
const root = ref<HTMLElement | null>(null)
const desc = ref<HTMLTextAreaElement | null>(null)
const tagIn = reactive<Record<string, string>>({ must: '', nice: '' })

const managers = computed(() => rs.seniors)
const deptOptions = computed(() => rs.departments)

// ---- "Create new department": the last item of the Department dropdown, for the people who can post (owners)
const NEW_DEPT = '__new__'
const nd = reactive({ open: false, name: '', err: '', done: '' })
const ndInput = ref<HTMLInputElement | null>(null)
function onDept(e: Event) {
  const sel = e.target as HTMLSelectElement
  if (sel.value === NEW_DEPT) {
    sel.value = d.dept // the choice stays as it was until Add
    nd.open = true
    nd.err = ''
    nd.done = ''
    void nextTick(() => ndInput.value?.focus())
    return
  }
  d.dept = sel.value
  nd.open = false
  nd.done = ''
  onField('dept')
}
function cancelNew() {
  nd.open = false
  nd.name = ''
  nd.err = ''
}
async function addNew() {
  const r = await ds.add(nd.name, deptOptions.value)
  if (!r.ok || !r.name) {
    nd.err = r.message
    return
  }
  d.dept = r.name
  clear('dept')
  nd.open = false
  nd.name = ''
  nd.err = ''
  nd.done = r.message
}
const mustN = computed(() => d.qs.filter((q) => q.type === 'yn' && q.must).length)
const salBad = computed(() => R.num(d.salMin) && R.num(d.salMax) && R.num(d.salMax) < R.num(d.salMin))
const all = computed(() => R.validateAll(d))
const nErr = computed(() => Object.keys(all.value.err).length)
const shiftNow = computed(() => R.shiftOf(d))

function clear(...keys: string[]) {
  for (const k of keys) delete err.value[k]
}
async function scrollTo(what: 'top' | 'err') {
  await nextTick()
  if (what === 'top') document.getElementById('content')?.scrollTo?.({ top: 0 })
  else root.value?.querySelector('.rc-err')?.scrollIntoView?.({ block: 'center' })
}
function go(n: number) {
  step.value = n
  max.value = Math.max(max.value, n)
  void scrollTo('top')
}
function tryNext(target: number) {
  for (let i = step.value; i < target; i++) {
    const e = R.validateStep(i, d)
    if (Object.keys(e).length) {
      err.value = e
      step.value = i
      toast('Fix the highlighted field to continue.')
      void scrollTo('err')
      return
    }
  }
  err.value = {}
  go(target)
}
const next = () => tryNext(step.value + 1)
const back = () => {
  err.value = {}
  go(step.value - 1)
}
function goto(n: number) {
  if (n <= step.value) {
    err.value = {}
    go(n)
  } else tryNext(n)
}

// ---- field helpers
function toggle(key: 'langs' | 'machines' | 'docs' | 'benefits' | 'sources', v: string, on: boolean) {
  const a = d[key]
  const i = a.indexOf(v)
  if (on && i < 0) a.push(v)
  if (!on && i >= 0) a.splice(i, 1)
}
function addTag(key: 'must' | 'nice') {
  const v = tagIn[key].trim()
  if (v && !d[key].includes(v) && d[key].length < R.LIMITS.tags) d[key].push(v)
  tagIn[key] = ''
}
function addResp() {
  if (d.resp.length < R.LIMITS.resp) d.resp.push('')
}
function removeResp(i: number) {
  d.resp.splice(i, 1)
  if (!d.resp.length) d.resp = ['']
}
function addRound() {
  if (d.rounds.length < R.LIMITS.rounds) d.rounds.push(R.PJ_ROUNDS[Math.min(d.rounds.length, R.PJ_ROUNDS.length - 1)])
}
function addQ() {
  if (d.qs.length < R.LIMITS.questions) d.qs.push({ t: '', type: 'yn', must: false })
}
function bold() {
  const t = desc.value
  if (!t) return
  const a = t.selectionStart
  const b = t.selectionEnd
  d.desc = d.desc.slice(0, a) + '**' + (d.desc.slice(a, b) || 'text') + '**' + d.desc.slice(b)
}
function bullet() {
  const t = desc.value
  if (!t) return
  const a = t.selectionStart
  const b = t.selectionEnd
  const v = d.desc
  const ls = v.lastIndexOf('\n', a - 1) + 1
  const seg = v.slice(ls, b) || ''
  const out = (seg || 'Point').split('\n').map((l) => (/^\s*-\s/.test(l) ? l : '- ' + l)).join('\n')
  d.desc = v.slice(0, ls) + out + v.slice(b)
}
function onField(k: string) {
  clear(k)
  if (k === 'expMin' || k === 'expMax') clear('expMax')
  if (k === 'salMin' || k === 'salMax') clear('salMin', 'salMax')
  if (k === 'issue') clear('close')
}

// ---- save
async function save(as: 'Draft' | 'Open') {
  if (as === 'Draft' && !d.title.trim()) {
    err.value = { title: 'Add a job title before saving a draft.' }
    step.value = 1
    void scrollTo('err')
    return
  }
  if (as === 'Open') {
    const a = R.validateAll(d)
    if (a.first) {
      err.value = a.err
      step.value = a.first
      toast('Fix the highlighted fields before publishing.')
      void scrollTo('err')
      return
    }
  }
  busy.value = true
  const r = await rs.saveOpening(d, as, props.editId)
  busy.value = false
  toast(r.message)
  if (r.ok) emit('saved')
  else err.value = { _form: r.message }
}
const stepTitle = computed(() => R.PJ_STEPS[step.value - 1])
const rows = (a: Array<[string, string]>) => a
const reviewJob = computed(() =>
  rows([['Job title', d.title || 'Not set'], ['Department', d.dept || 'Not set'], ['Designation', d.desig || 'Not set'], ['Reports to', d.reports || 'Not set'], ['Location', d.loc], ['Employment type', d.emp], ['Workplace type', d.wp], ['Vacancies', d.vac || 'Not set'], ['Shift', shiftNow.value], ['Issue date', d.issue ? fmtDate(d.issue) : 'Not set'], ['Closing date', d.close ? fmtDate(d.close) : 'Not set'], ['Urgent hiring', d.urgent ? 'Yes' : 'No']]),
)
const reviewReq = computed(() =>
  rows([['Education', d.edu], ['Experience', R.expText(d.expMin, d.expMax)], ['Must-have skills', d.must.join(', ') || 'None'], ['Nice-to-have', d.nice.join(', ') || 'None'], ['Languages', d.langs.join(', ') || 'None'], ['Machines', d.machines.join(', ') || 'None'], ['Documents', d.docs.join(', ') || 'None'], ['Screening questions', d.qs.length + (d.qs.length === 1 ? ' question' : ' questions')]]),
)
const reviewPay = computed(() => rows([['Salary range', R.salaryText(d.salMin, d.salMax)], ['Pay type', d.payType], ['Overtime', d.ot ? 'Eligible' : 'Not eligible'], ['Benefits', d.benefits.join(', ') || 'None'], ['Probation', R.probationText(d.probation)]]))
const reviewHire = computed(() => rows([['Channels', d.sources.join(', ') || 'None'], ['Reviewer', d.reviewer || 'Not set'], ['Rounds', d.rounds.join(', then ') || 'None'], ['Auto-reject', d.auto ? 'On' : 'Off']]))
</script>

<template>
  <div ref="root" class="pgw rc-pjw" data-testid="post-job">
    <div class="rc-pjh">
      <button type="button" class="rc-bk" data-testid="pj-exit" @click="emit('exit')"><Icon name="back" :size="14" /> Back to openings</button>
      <h2>Post a job</h2>
      <span class="t2 muted">{{ editId ? 'Editing a draft' : 'New opening' }}</span>
    </div>
    <ol class="rc-st" aria-label="Steps">
      <li v-for="(t, i) in R.PJ_STEPS" :key="t">
        <button type="button" :class="i + 1 === step ? 'on' : i + 1 < step ? 'done' : ''" :aria-current="i + 1 === step ? 'step' : undefined" :data-step="i + 1" @click="goto(i + 1)"><i><Icon v-if="i + 1 < step" name="check" :size="12" /><template v-else>{{ i + 1 }}</template></i><span>{{ t }}</span></button>
      </li>
    </ol>
    <div v-if="phone" class="tabs" role="tablist"><button v-for="t in (['edit', 'preview'] as const)" :key="t" class="tab" :class="{ on: ptab === t }" role="tab" :aria-selected="ptab === t" type="button" :data-ptab="t" @click="ptab = t">{{ t === 'edit' ? 'Edit' : 'Preview' }}</button></div>

    <div class="rc-pj" :class="{ ph: phone }">
      <div v-if="!phone || ptab === 'edit'" class="rc-pjf">
        <div class="kcard"><div class="kch"><b>Step {{ step }} of 5, {{ stepTitle }}</b></div><div class="kcb" data-testid="pj-form">
          <!-- 1 Job details -->
          <div v-if="step === 1" class="kform">
            <div class="kf rc-full"><label for="pf-title">Job title*</label><input id="pf-title" v-model="d.title" class="inp" type="text" maxlength="120" placeholder="For example, Machine Operator, Stitching" @input="onField('title')" /><span v-if="err.title" class="rc-err" role="alert">{{ err.title }}</span></div>
            <div class="kf"><label for="pf-dept">Department*</label><select id="pf-dept" :value="d.dept" class="inp" @change="onDept"><option value="">Select department</option><option v-for="x in deptOptions" :key="x" :value="x">{{ x }}</option><option v-if="ds.canAdd" :value="NEW_DEPT" data-testid="pj-dept-new">+ Create new department</option></select><span v-if="err.dept" class="rc-err" role="alert">{{ err.dept }}</span><span v-else-if="nd.done" class="hnt" role="status">{{ nd.done }}</span>
              <div v-if="nd.open" class="nd" role="group" aria-label="New department" data-testid="pj-dept-box">
                <div class="kf"><label for="pf-newdept">New department name</label><input id="pf-newdept" ref="ndInput" v-model="nd.name" class="inp" :class="{ bad: nd.err }" type="text" maxlength="40" placeholder="For example, Embroidery" :aria-invalid="nd.err ? 'true' : undefined" @input="nd.err = ''" @keydown.enter.prevent="addNew" @keydown.esc.prevent="cancelNew" /><span v-if="nd.err" class="rc-err" role="alert">{{ nd.err }}</span><span v-else class="hnt">Your choice stays as it is until you add this.</span></div>
                <div class="nd-row"><button class="btn pri sm" type="button" data-testid="pj-dept-add" @click="addNew">Add</button><button class="btn out sm" type="button" data-testid="pj-dept-cancel" @click="cancelNew">Cancel</button></div>
              </div></div>
            <div class="kf"><label for="pf-desig">Designation</label><input id="pf-desig" v-model="d.desig" class="inp" type="text" maxlength="80" placeholder="For example, Machine Operator" /></div>
            <div class="kf"><label for="pf-reports">Reports to</label><select id="pf-reports" v-model="d.reports" class="inp"><option value="">Select a manager</option><option v-for="m in managers" :key="m" :value="m">{{ m }}</option></select></div>
            <div class="kf"><label for="pf-loc">Location</label><select id="pf-loc" v-model="d.loc" class="inp"><option v-for="x in R.PJ_LOCS" :key="x">{{ x }}</option></select></div>
            <div class="kf"><label for="pf-emp">Employment type</label><select id="pf-emp" v-model="d.emp" class="inp"><option v-for="x in R.PJ_EMP" :key="x">{{ x }}</option></select></div>
            <div class="kf"><label for="pf-wp">Workplace type</label><select id="pf-wp" class="inp" disabled><option>On site</option></select><span class="hnt">Only on site work is offered right now.</span></div>
            <div class="kf"><label for="pf-vac">Number of vacancies*</label><input id="pf-vac" v-model="d.vac" class="inp" type="number" min="1" max="999" @input="onField('vac')" /><span v-if="err.vac" class="rc-err" role="alert">{{ err.vac }}</span></div>
            <div class="kf"><label for="pf-shift">Shift</label><select id="pf-shift" v-model="d.shift" class="inp"><option value="">Department default</option><option v-for="x in R.SHIFT_LIST" :key="x">{{ x }}</option></select><span class="hnt">Defaults to the department shift.</span></div>
            <div class="kf"><label for="pf-issue">Issue date</label><input id="pf-issue" v-model="d.issue" class="inp" type="date" @change="onField('issue')" /></div>
            <div class="kf"><label for="pf-close">Closing date</label><input id="pf-close" v-model="d.close" class="inp" type="date" @change="onField('close')" /><span v-if="err.close" class="rc-err" role="alert">{{ err.close }}</span></div>
            <div class="kf rc-full"><label class="chk rc-urg"><input id="pf-urgent" v-model="d.urgent" type="checkbox" /> <span>Urgent hiring <small>Shows a red badge on the posting</small></span></label></div>
            <div class="rc-fsec">Description</div>
            <div class="kf rc-full"><label for="pf-desc">About the job</label>
              <div class="rc-tb" role="toolbar" aria-label="Formatting"><button class="btn out sm" type="button" data-testid="pj-bold" @click="bold">Bold</button><button class="btn out sm" type="button" data-testid="pj-bullet" @click="bullet">Bullets</button><small>Use ** around words for bold and a dash at the start of a line for a bullet.</small></div>
              <textarea id="pf-desc" ref="desc" v-model="d.desc" class="inp ta" rows="6" placeholder="What will this person do, and what is it like to work here?" /><span v-if="err.desc" class="rc-err" role="alert">{{ err.desc }}</span></div>
            <div class="kf rc-full"><label>Key responsibilities</label>
              <div v-for="(r, i) in d.resp" :key="i" class="rc-lrow"><span class="rc-n">{{ i + 1 }}</span><div class="rc-grow"><input v-model="d.resp[i]" class="inp" type="text" maxlength="160" placeholder="Responsibility" :aria-label="'Responsibility ' + (i + 1)" /></div><button class="btn out sm" type="button" @click="removeResp(i)">Remove</button></div>
              <div v-if="d.resp.length < R.LIMITS.resp" style="margin-top: 8px"><button class="btn out sm" type="button" data-testid="pj-add-resp" @click="addResp"><Icon name="plus" :size="13" />Add responsibility</button></div><p v-else class="hnt">Up to {{ R.LIMITS.resp }} allowed.</p></div>
          </div>
          <!-- 2 Requirements -->
          <div v-else-if="step === 2" class="kform">
            <div class="kf"><label for="pf-edu">Minimum education</label><select id="pf-edu" v-model="d.edu" class="inp"><option v-for="x in R.PJ_EDU" :key="x">{{ x }}</option></select></div>
            <div class="kf"><label for="pf-expMin">Years of experience</label><div class="rc-two"><input id="pf-expMin" v-model="d.expMin" class="inp" type="number" min="0" aria-label="Minimum years" @input="onField('expMin')" /><span>to</span><input id="pf-expMax" v-model="d.expMax" class="inp" type="number" min="0" aria-label="Maximum years" @input="onField('expMax')" /></div><span v-if="err.expMax" class="rc-err" role="alert">{{ err.expMax }}</span><span v-else class="hnt">Minimum and maximum, in years.</span></div>
            <div v-for="k in (['must', 'nice'] as const)" :key="k" class="kf rc-full"><label :for="'pf-tag-' + k">{{ k === 'must' ? 'Must-have skills' : 'Nice-to-have skills' }}</label>
              <div class="rc-tags"><span v-for="(t, i) in d[k]" :key="t" class="rc-tag">{{ t }}<button type="button" :aria-label="'Remove ' + t" @click="d[k].splice(i, 1)"><Icon name="x" :size="12" /></button></span>
                <input :id="'pf-tag-' + k" v-model="tagIn[k]" class="rc-tagin" :data-tag="k" :placeholder="k === 'must' ? 'For example, Overlock' : 'For example, Flatlock'" autocomplete="off" maxlength="40" @keydown.enter.prevent="addTag(k)" @keydown.188.prevent="addTag(k)" /></div><span class="hnt">Type a skill and press Enter.</span></div>
            <div class="kf rc-full"><label>Languages</label><div class="rc-cbs"><label v-for="x in R.PJ_LANGS" :key="x" class="chk"><input type="checkbox" :checked="d.langs.includes(x)" @change="toggle('langs', x, ($event.target as HTMLInputElement).checked)" /> {{ x }}</label></div></div>
            <div class="kf rc-full"><label>Can use a machine type</label><div class="rc-cbs"><label v-for="x in R.PJ_MACH" :key="x" class="chk"><input type="checkbox" :checked="d.machines.includes(x)" @change="toggle('machines', x, ($event.target as HTMLInputElement).checked)" /> {{ x }}</label></div></div>
            <div class="kf rc-full"><label for="pf-phys">Physical requirements</label><input id="pf-phys" v-model="d.phys" class="inp" type="text" maxlength="200" placeholder="For example, can stand for long periods" /></div>
            <div class="kf rc-full"><label>Documents needed</label><div class="rc-cbs"><label v-for="x in R.PJ_DOCS" :key="x" class="chk"><input type="checkbox" :checked="d.docs.includes(x)" @change="toggle('docs', x, ($event.target as HTMLInputElement).checked)" /> {{ x }}</label></div></div>
            <div class="rc-fsec">Screening questions</div>
            <div class="rc-full">
              <p v-if="!d.qs.length" class="hnt" style="margin: 0 0 8px">No questions yet. Candidates apply without extra questions.</p>
              <div v-for="(q, i) in d.qs" :key="i" class="rc-q">
                <div class="rc-qh"><b>Question {{ i + 1 }}</b><button class="btn out sm" type="button" @click="d.qs.splice(i, 1)">Remove</button></div>
                <div class="kf"><input :id="'pf-q' + i" v-model="q.t" class="inp" type="text" maxlength="200" placeholder="Write a question" :aria-label="'Question ' + (i + 1)" @input="clear('q' + i)" /><span v-if="err['q' + i]" class="rc-err" role="alert">{{ err['q' + i] }}</span></div>
                <div class="rc-qo"><select v-model="q.type" class="inp" aria-label="Answer type"><option value="yn">Yes or no</option><option value="txt">Short text</option></select>
                  <label v-if="q.type === 'yn'" class="chk"><input v-model="q.must" type="checkbox" /> Must answer yes</label><span v-else class="hnt">Free text answer</span></div>
              </div>
              <button v-if="d.qs.length < R.LIMITS.questions" class="btn out sm" type="button" data-testid="pj-add-q" @click="addQ"><Icon name="plus" :size="13" />Add question</button><p v-else class="hnt">Up to {{ R.LIMITS.questions }} questions.</p>
            </div>
          </div>
          <!-- 3 Pay and benefits: a salary RANGE, not a grade band -->
          <div v-else-if="step === 3" class="kform">
            <div class="rc-full"><div class="kf"><label for="pf-salMin">Salary range (monthly)*</label>
              <div class="rc-two"><div class="rc-pk"><span>PKR</span><input id="pf-salMin" v-model="d.salMin" class="inp" type="number" min="0" placeholder="Minimum" aria-label="Minimum monthly salary in PKR" @input="onField('salMin')" /></div><span>to</span><div class="rc-pk"><span>PKR</span><input id="pf-salMax" v-model="d.salMax" class="inp" type="number" min="0" placeholder="Maximum" aria-label="Maximum monthly salary in PKR" @input="onField('salMax')" /></div></div>
              <div><span v-if="err.salMin" class="rc-err" role="alert">{{ err.salMin }}</span> <span v-if="err.salMax" class="rc-err" role="alert">{{ err.salMax }}</span><span v-if="salBad && !err.salMax" class="rc-err" role="alert">Maximum must be at least the minimum.</span></div>
              <div class="rc-sal" :class="{ bad: salBad }" aria-live="polite" data-testid="pj-sal">{{ R.salaryText(d.salMin, d.salMax) }}</div></div></div>
            <div class="kf"><label for="pf-pay">Pay type</label><select id="pf-pay" v-model="d.payType" class="inp"><option v-for="x in R.PJ_PAY" :key="x">{{ x }}</option></select></div>
            <div class="kf"><label for="pf-prob">Probation</label><select id="pf-prob" v-model="d.probation" class="inp"><option value="0">No probation</option><option value="1">1 month</option><option value="2">2 months</option><option value="3">3 months</option><option value="6">6 months</option></select></div>
            <div class="kf rc-full"><label class="chk rc-urg"><input id="pf-ot" v-model="d.ot" type="checkbox" /> <span>Overtime eligible <small>Extra hours are paid by the overtime policy</small></span></label></div>
            <div class="kf rc-full"><label>Benefits</label><div class="rc-cbs"><label v-for="x in R.PJ_BEN" :key="x" class="chk"><input type="checkbox" :checked="d.benefits.includes(x)" @change="toggle('benefits', x, ($event.target as HTMLInputElement).checked)" /> {{ x }}</label></div></div>
          </div>
          <!-- 4 Hiring process -->
          <div v-else-if="step === 4" class="kform">
            <div class="kf rc-full"><label>Source channels</label><div class="rc-cbs"><label v-for="x in R.PJ_SRC" :key="x" class="chk"><input type="checkbox" :checked="d.sources.includes(x)" @change="toggle('sources', x, ($event.target as HTMLInputElement).checked)" /> {{ x }}</label></div></div>
            <div class="kf"><label for="pf-reviewer">Who reviews applications</label><select id="pf-reviewer" v-model="d.reviewer" class="inp"><option value="">Select hiring manager</option><option v-for="m in managers" :key="m" :value="m">{{ m }}</option></select></div>
            <div class="kf rc-full"><label>Interview rounds</label>
              <div v-for="(r, i) in d.rounds" :key="i" class="rc-lrow"><span class="rc-n">{{ i + 1 }}</span><div class="rc-grow"><select v-model="d.rounds[i]" class="inp" :aria-label="'Round ' + (i + 1)"><option v-for="x in R.PJ_ROUNDS" :key="x">{{ x }}</option></select></div><button class="btn out sm" type="button" @click="d.rounds.splice(i, 1)">Remove</button></div>
              <div v-if="d.rounds.length < R.LIMITS.rounds" style="margin-top: 8px"><button class="btn out sm" type="button" data-testid="pj-add-round" @click="addRound"><Icon name="plus" :size="13" />Add round</button></div><p v-else class="hnt">Up to {{ R.LIMITS.rounds }} allowed.</p></div>
            <div class="kf rc-full"><label class="chk rc-urg"><input id="pf-auto" v-model="d.auto" type="checkbox" /> <span>Auto-reject if a must-have screening answer is no <small>{{ mustN ? mustN + (mustN === 1 ? ' question is' : ' questions are') + ' marked must answer yes' : 'No question is marked must answer yes yet' }}</small></span></label></div>
          </div>
          <!-- 5 Review -->
          <div v-else>
            <div v-if="nErr" class="bn red" role="status" data-testid="pj-fix"><Icon name="info" :size="16" /><span><b>{{ nErr }}{{ nErr === 1 ? ' thing needs' : ' things need' }} fixing</b> before you can publish. Use Edit on the section that has the problem.</span></div>
            <div v-else class="bn green" role="status" data-testid="pj-ok"><Icon name="info" :size="16" /><span>Everything required is filled in. Check the preview, then publish.</span></div>
            <div style="height: 12px" />
            <template v-for="(sec, i) in [{ n: 1, t: 'Job details', r: reviewJob }, { n: 2, t: 'Requirements', r: reviewReq }, { n: 3, t: 'Pay and benefits', r: reviewPay }, { n: 4, t: 'Hiring process', r: reviewHire }]" :key="i">
              <section class="kcard rc-rv" :data-review="sec.n" style="margin-bottom: 12px"><div class="kch"><b>{{ sec.t }}</b><span class="krow"><button class="btn out sm" type="button" :data-edit="sec.n" @click="goto(sec.n)">Edit</button></span></div>
                <div class="kcb"><div v-for="r in sec.r" :key="r[0]" class="rc-kv"><span>{{ r[0] }}</span><span>{{ r[1] }}</span></div></div></section>
            </template>
          </div>
          <div v-if="err._form" class="se-err" role="alert" data-testid="pj-error">{{ err._form }}</div>
        </div></div>
        <div class="rc-nav">
          <button class="btn out" type="button" data-testid="pj-back" @click="step === 1 ? emit('exit') : back()">{{ step === 1 ? 'Cancel' : 'Back' }}</button>
          <span class="rc-sp" />
          <button class="btn out" type="button" data-testid="pj-draft" :disabled="busy" @click="save('Draft')">Save draft</button>
          <button v-if="step < 5" class="btn pri" type="button" data-testid="pj-next" @click="next">Next</button>
          <button v-else class="btn pri" type="button" data-testid="pj-publish" :disabled="busy" @click="save('Open')"><Icon name="check" :size="14" /> Publish opening</button>
        </div>
      </div>
      <div v-if="!phone || ptab === 'preview'" class="rc-pjp"><div class="kcard"><div class="kch"><b>Live preview</b><span class="pill gray">As candidates see it</span></div><div class="kcb" data-testid="pj-prev"><PostJobPreview :d="d" /></div></div>
        <div v-if="phone" class="rc-nav" style="margin-top: 12px"><button class="btn out" type="button" @click="ptab = 'edit'">Back to editing</button></div></div>
    </div>
  </div>
</template>
