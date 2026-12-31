<script setup lang="ts">
// New hiring request (approved mock, frame 2): one compact page, no wizard and no preview. Internal only: nothing here is shown to candidates, the ad is posted on other sites and
// tracked on the request. Owners and managers; saving sends it for approval (it opens when both owners say yes) and the store checks the role and the VITE_RECRUITMENT_WRITE switch again. "+ Create new department" keeps the answers (sessionStorage)
// and opens the Departments page with its Create dialog ready, then comes back here with the new department selected.
import { computed, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import Icon from './Icon.vue'
import { useRecruitmentStore } from '@/stores/recruitment'
import { useDepartmentsStore } from '@/stores/departments'
import { useJobDraftStore } from '@/stores/jobDraft'
import { useToast } from '@/composables'
import * as R from '@/logic/recruitment'

const props = defineProps<{ initial: R.JobForm; editId: string }>()
const emit = defineEmits<{ (e: 'exit'): void; (e: 'saved', id: string): void }>()
const rs = useRecruitmentStore()
const ds = useDepartmentsStore()
const draft = useJobDraftStore()
const router = useRouter()
const toast = useToast()
const d = reactive<R.JobForm>(JSON.parse(JSON.stringify(props.initial)))
const err = ref<R.Errors>({})
const busy = ref(false)
const skillIn = ref('')

const deptOptions = computed(() => (d.dept && !rs.departments.includes(d.dept) ? [...rs.departments, d.dept] : rs.departments))
const editing = computed(() => (props.editId ? rs.openingOf(props.editId) : undefined))
/** A draft left over from before approval existed saves open, as it always did; every other save goes to the owners. */
const legacyDraft = computed(() => !!editing.value && R.isLegacy(editing.value))
const salLine = computed(() => (R.num(d.salMin) && R.num(d.salMax) ? R.salaryText(d.salMin, d.salMax) : ''))

const NEW_DEPT = '__new__'
function onDept(e: Event) {
  const sel = e.target as HTMLSelectElement
  if (sel.value === NEW_DEPT) {
    sel.value = d.dept // the choice stays as it was if the owner comes back without creating
    draft.save({ form: JSON.parse(JSON.stringify(d)) as R.JobForm, editId: props.editId })
    void router.push({ path: '/departments', query: { create: '1', return: '/openings' } })
    return
  }
  d.dept = sel.value
  clear('dept')
}
function clear(...keys: string[]) {
  for (const k of keys) delete err.value[k]
}
function addSkill() {
  const v = skillIn.value.trim().slice(0, R.LIMITS.skill)
  if (v && !d.skills.includes(v) && d.skills.length < R.LIMITS.tags) d.skills.push(v)
  skillIn.value = ''
}
function onSkillKey(e: KeyboardEvent) {
  if (e.key === 'Enter' || e.key === ',') {
    e.preventDefault()
    addSkill()
  } else if (e.key === 'Backspace' && !skillIn.value && d.skills.length) d.skills.pop()
}
async function save() {
  addSkill()
  const e = R.validateAll(d)
  if (Object.keys(e).length) {
    err.value = e
    toast('Fix the highlighted fields.')
    return
  }
  busy.value = true
  const r = await rs.saveRequest(d, props.editId)
  busy.value = false
  toast(r.message)
  if (r.ok && r.id) emit('saved', r.id)
  else if (!r.ok) err.value = { _form: r.message }
}
</script>

<template>
  <div class="pgw rc-pjw" data-testid="hr-form">
    <div class="rc-pjh">
      <button type="button" class="rc-bk" data-testid="hr-exit" @click="emit('exit')"><Icon name="back" :size="14" /> Back to hiring requests</button>
    </div>
    <form class="kcard" novalidate @submit.prevent="save">
      <div class="kch"><b>{{ legacyDraft ? 'Edit draft' : editId ? 'Edit request' : 'New hiring request' }}</b><span class="pill gray">Internal only</span></div>
      <div class="kcb">
        <div class="kform">
          <div class="kf rc-full"><label for="hr-title">Role title*</label><input id="hr-title" v-model="d.title" class="inp" type="text" maxlength="120" placeholder="For example, Machine Operator, Stitching" :class="{ bad: err.title }" @input="clear('title')" /><span v-if="err.title" class="rc-err" role="alert">{{ err.title }}</span></div>
          <div class="kf"><label for="hr-dept">Department*</label>
            <select id="hr-dept" :value="d.dept" class="inp" :class="{ bad: err.dept }" @change="onDept"><option value="">Select department</option><option v-for="x in deptOptions" :key="x" :value="x">{{ x }}</option><option v-if="ds.canAdd" :value="NEW_DEPT" data-testid="hr-dept-new">+ Create new department</option></select>
            <span v-if="err.dept" class="rc-err" role="alert">{{ err.dept }}</span></div>
          <div class="kf"><label for="hr-vac">Openings*</label><input id="hr-vac" v-model="d.vac" class="inp" type="number" min="1" max="999" inputmode="numeric" :class="{ bad: err.vac }" @input="clear('vac')" /><span v-if="err.vac" class="rc-err" role="alert">{{ err.vac }}</span></div>
          <div v-if="ds.canAdd" class="rc-full hr-callout" role="note"><b>Create new department opens the Departments page</b>The Create department dialog is ready there. After creating, you come back here with your answers kept and the new department selected.</div>
          <div class="kf"><label for="hr-grade">Grade / level</label><select id="hr-grade" v-model="d.grade" class="inp"><option v-for="g in R.GRADES" :key="g" :value="g">{{ g }}</option></select><span v-if="err.grade" class="rc-err" role="alert">{{ err.grade }}</span><span v-else class="hnt">Grade 1 is the most junior.</span></div>
          <div class="kf"><label for="hr-exp-min">Experience</label>
            <div class="rc-two"><input id="hr-exp-min" v-model="d.expMin" class="inp" type="number" min="0" inputmode="numeric" aria-label="Minimum years" @input="clear('expMax')" /><span>to</span><input id="hr-exp-max" v-model="d.expMax" class="inp" type="number" min="0" inputmode="numeric" aria-label="Maximum years" :class="{ bad: err.expMax }" @input="clear('expMax')" /></div>
            <span v-if="err.expMax" class="rc-err" role="alert">{{ err.expMax }}</span><span v-else class="hnt">Minimum and maximum, in years.</span></div>
          <div class="kf rc-full"><label for="hr-skill">Skills wanted</label>
            <div class="rc-tags"><span v-for="(t, i) in d.skills" :key="t" class="rc-tag">{{ t }}<button type="button" :aria-label="'Remove ' + t" @click="d.skills.splice(i, 1)"><Icon name="x" :size="12" /></button></span>
              <input id="hr-skill" v-model="skillIn" class="rc-tagin" placeholder="Type a skill and press Enter" autocomplete="off" maxlength="40" enterkeyhint="done" @keydown="onSkillKey" @blur="addSkill" /></div>
            <span v-if="err.skills" class="rc-err" role="alert">{{ err.skills }}</span><span v-else class="hnt">One list, used in the ad text.</span></div>
          <div class="kf rc-full"><label for="hr-sal-min">Salary range, monthly (optional) <span class="hr-int"><Icon name="lock" :size="12" />Internal only</span></label>
            <div class="rc-two"><div class="rc-pk"><span>PKR</span><input id="hr-sal-min" v-model="d.salMin" class="inp" type="number" min="0" inputmode="numeric" placeholder="Minimum" aria-label="Minimum monthly salary in PKR" :class="{ bad: err.salMin }" @input="clear('salMin', 'salMax')" /></div><span>to</span><div class="rc-pk"><span>PKR</span><input id="hr-sal-max" v-model="d.salMax" class="inp" type="number" min="0" inputmode="numeric" placeholder="Maximum" aria-label="Maximum monthly salary in PKR" :class="{ bad: err.salMax }" @input="clear('salMin', 'salMax')" /></div></div>
            <div><span v-if="err.salMin" class="rc-err" role="alert">{{ err.salMin }}</span> <span v-if="err.salMax" class="rc-err" role="alert">{{ err.salMax }}</span></div>
            <span class="hnt">Not shown to candidates. {{ salLine ? salLine + '.' : 'Optional. Leave it blank if the range is not decided; it can be left out of the ad.' }}</span></div>
          <div class="kf"><label for="hr-needed">Needed by</label><input id="hr-needed" v-model="d.needed" class="inp" type="date" :class="{ bad: err.needed }" @input="clear('needed')" /><span v-if="err.needed" class="rc-err" role="alert">{{ err.needed }}</span><span v-else class="hnt">Optional.</span></div>
          <div class="kf" />
          <div class="kf rc-full"><label for="hr-notes">Notes</label><textarea id="hr-notes" v-model="d.notes" class="inp ta" rows="3" maxlength="1000" placeholder="Anything the team should know, for example, replacing someone, or needs to start on a night shift." @input="clear('notes')" /><span v-if="err.notes" class="rc-err" role="alert">{{ err.notes }}</span><span v-else class="hnt">Internal. Never put in the ad text.</span></div>
        </div>
        <div v-if="err._form" class="se-err" role="alert" data-testid="hr-error" style="margin-top: 12px">{{ err._form }}</div>
      </div>
    </form>
    <div v-if="!legacyDraft" class="hnt" data-testid="hr-approval-hint">{{ editId ? 'Changing the role, department, openings, grade, salary or needed-by date asks both owners again.' : 'It opens only after both owners say yes. If you are an owner, your own yes is recorded when you send it.' }}</div>
    <div class="rc-nav">
      <button class="btn out" type="button" data-testid="hr-cancel" @click="emit('exit')">Cancel</button>
      <span class="rc-sp" />
      <button class="btn pri" type="button" data-testid="hr-save" :disabled="busy" @click="save">{{ legacyDraft ? 'Save hiring request' : editId ? 'Save changes' : 'Send for approval' }}</button>
    </div>
  </div>
</template>
