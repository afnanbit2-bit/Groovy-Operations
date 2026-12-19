<script setup lang="ts">
// Departments (mock 4 and 5, shift-custom-plan PR A). One table: every department (the built-in eight, the ones added by hand, and any name only found on people), its default
// shift, and how many active people it has. Owners create, rename, remove and pick the default shift; managers read. Writes run only with the recruitment switch
// (VITE_RECRUITMENT_WRITE, the same one Post a job uses for departments) and only for owners. Remove and Rename are blocked while a department has people (their records hold the
// department name), and for the built-in table. Post a job sends owners here with ?create=1&return=/openings: the Create dialog opens on its own, and creating goes back to
// the job form with ?dept=<new name>; people who cannot create see a notice and a Back button instead. The shift picked here is what logic/shifts.ts resolves for people with no shift of their own.
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Dialog from '@/components/Dialog.vue'
import Icon from '@/components/Icon.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import PageActions from '@/components/PageActions.vue'
import WriteOff from '@/components/WriteOff.vue'
import { useDepartmentsStore } from '@/stores/departments'
import { useEmployeesStore } from '@/stores/employees'
import { useShiftRequestsStore } from '@/stores/shiftRequests'
import { useAttendanceStore } from '@/stores/attendance'
import { useSession } from '@/auth/session'
import { useToast } from '@/composables'
import * as D from '@/logic/departments'
import { TEMPLATE_ORDER } from '@/logic/shifts'
import * as SR from '@/logic/shiftRequests'

const ds = useDepartmentsStore()
const emp = useEmployeesStore()
const sr = useShiftRequestsStore()
const att = useAttendanceStore()
const session = useSession()
const toast = useToast()
const route = useRoute()
const router = useRouter()
const ret = computed(() => D.safeReturn(route.query.return))
const wantCreate = computed(() => route.query.create === '1')

onMounted(async () => {
  // opened from Post a job: decided before the loads, so a reload lands on the dialog too
  if (wantCreate.value && isOwner.value && canWrite.value) openCreate()
  await Promise.all([ds.load(true), emp.load(), sr.loadApproved(), att.loadBase().catch(() => undefined)])
})
/** Back to where the owner came from (the job form keeps its answers). */
function goBack() {
  void router.push({ path: ret.value, query: { resume: '1' } })
}

const peopleReady = computed(() => emp.status === 'ready')
const rows = computed(() => D.rowsFor(ds.config, peopleReady.value ? emp.rows : []))
const known = computed(() => rows.value.map((r) => r.name))
const isOwner = computed(() => session.role.value === 'owner')
const canWrite = computed(() => ds.canWrite)
const switchOff = computed(() => isOwner.value && !canWrite.value)
const standingOf = (name: string): string => { const x = sr.standing[name.trim().replace(/\s+/g, ' ').toLowerCase()]; return x ? SR.standingText(att.rawPolicy, x) : '' }
const peopleText = (n: number) => `Has ${n} ${n === 1 ? 'person' : 'people'}`

/** Full text of the selected shift, for the select's tooltip (the box itself truncates on narrow screens). */
function shiftTitle(r: D.DeptRow): string {
  if (!r.shift) return 'Pick a shift'
  return r.shift === 'custom' && r.custom ? D.shiftText('custom', r.custom) : (SHIFT_OPTIONS.find((o) => o.value === r.shift)?.text ?? String(r.shift))
}
const SHIFT_OPTIONS = TEMPLATE_ORDER.map((k) => ({ value: k as D.ShiftChoice, text: D.shiftText(k, undefined) }))

/** Why Rename / Remove is off for a row, or '' when it is on. */
function lockWhy(r: D.DeptRow, what: 'rename' | 'remove'): string {
  if (!peopleReady.value) return 'Loading people'
  if (r.people > 0) return peopleText(r.people)
  if (r.builtIn) return 'Built in'
  if (!r.stored) return 'Not in the saved list'
  return ''
}

// ---- default shift, in the table ----
const refresh = ref(0) // bumped to put a select back when a choice is cancelled or refused
async function pick(r: D.DeptRow, v: string) {
  if (v === 'custom') {
    openCustom(r)
    return
  }
  const res = await ds.setShift(r.name, v as D.ShiftChoice | '')
  toast(res.message)
  refresh.value++
}

// ---- custom times dialog (row) ----
const cu = reactive({ name: '', start: '09:00', end: '17:00', lunch: '60', err: '', busy: false })
const cuOpen = ref(false)
function openCustom(r: D.DeptRow) {
  cu.name = r.name
  cu.start = r.custom?.start ?? '09:00'
  cu.end = r.custom?.end ?? '17:00'
  cu.lunch = String(r.custom?.lunchMinutes ?? 60)
  cu.err = ''
  cuOpen.value = true
}
function closeCustom() {
  cuOpen.value = false
  refresh.value++
}
async function saveCustom() {
  cu.busy = true
  const res = await ds.setShift(cu.name, 'custom', { start: cu.start, end: cu.end, lunchMinutes: cu.lunch })
  cu.busy = false
  if (!res.ok) { cu.err = res.message; return }
  cuOpen.value = false
  toast(res.message)
  refresh.value++
}

// ---- create ----
const cr = reactive({ name: '', shift: '' as D.ShiftChoice | '', start: '09:00', end: '17:00', lunch: '60', err: '', busy: false })
const crOpen = ref(false)
function openCreate() {
  Object.assign(cr, { name: '', shift: '', start: '09:00', end: '17:00', lunch: '60', err: '', busy: false })
  crOpen.value = true
}
async function saveCreate() {
  cr.busy = true
  const res = await ds.create(cr.name, cr.shift, { start: cr.start, end: cr.end, lunchMinutes: cr.lunch }, known.value)
  cr.busy = false
  if (!res.ok) { cr.err = res.message; return }
  crOpen.value = false
  toast(res.message)
  if (ret.value) void router.push({ path: ret.value, query: { dept: res.name } })
}

// ---- rename and remove ----
const rn = reactive({ name: '', to: '', err: '', busy: false })
const rnOpen = ref(false)
function openRename(r: D.DeptRow) {
  Object.assign(rn, { name: r.name, to: r.name, err: '', busy: false })
  rnOpen.value = true
}
async function saveRename() {
  rn.busy = true
  const res = await ds.rename(rn.name, rn.to, emp.rows, known.value)
  rn.busy = false
  if (!res.ok) { rn.err = res.message; return }
  rnOpen.value = false
  toast(res.message)
}
const rm = reactive({ name: '', err: '', busy: false })
const rmOpen = ref(false)
function openRemove(r: D.DeptRow) {
  Object.assign(rm, { name: r.name, err: '', busy: false })
  rmOpen.value = true
}
async function confirmRemove() {
  rm.busy = true
  const res = await ds.remove(rm.name, emp.rows)
  rm.busy = false
  if (!res.ok) { rm.err = res.message; return }
  rmOpen.value = false
  toast(res.message)
}
</script>

<template>
  <div class="pgw" data-testid="departments">
    <PageActions v-if="canWrite">
      <button class="btn pri sm" type="button" data-testid="dept-create" @click="openCreate"><Icon name="plus" :size="13" />Create department</button>
    </PageActions>

    <div v-if="wantCreate && !isOwner" class="bn gray dp-no" role="status" data-testid="dept-owners-only-box"><span data-testid="dept-owners-only">Only owners can create departments</span><button v-if="ret" class="btn out sm" type="button" data-testid="dept-back" @click="goBack">Back</button></div>
    <div v-if="!isOwner" class="owner-note" role="status">Only owners can create, rename or remove departments. Managers can see this page.</div>
    <div v-else-if="ret" class="dp-back"><button class="btn out sm" type="button" data-testid="dept-back" @click="goBack"><Icon name="back" :size="13" />Back to the job form</button></div>
    <WriteOff v-if="switchOff" text="Saving departments is switched off until the switch is turned on (VITE_RECRUITMENT_WRITE). Nothing here can be changed yet." />

    <div v-if="emp.status === 'loading' || emp.status === 'idle'" class="muted">Loading departments.</div>
    <NeedsRules v-else-if="emp.status === 'denied'" title="This login cannot read the employee list" text="People counts come from the employee list, which the rules let owners and managers read." />
    <div v-else-if="emp.status === 'error'" class="bn red" role="alert"><span>Could not load the people. Check your connection and try again.</span></div>
    <template v-else>
      <div class="kcard dp-card">
        <div class="dp-h" data-testid="dept-head"><span>Department</span><span>Default shift</span><span class="dp-num">People</span><span></span></div>
        <div v-for="r in rows" :key="r.name + refresh" class="dp-r" :data-dept="r.name">
          <div class="dp-n"><b>{{ r.name }}</b></div>
          <div class="dp-s">
            <span class="dp-lbl">Default shift</span>
            <select class="inp" aria-label="Default shift" :title="shiftTitle(r)" data-shift :value="r.shift" :disabled="!canWrite" @change="pick(r, ($event.target as HTMLSelectElement).value)">
              <option v-if="!r.shift" value="">Pick a shift</option>
              <option v-for="o in SHIFT_OPTIONS" :key="o.value" :value="o.value">{{ o.text }}</option>
              <option value="custom">{{ r.shift === 'custom' && r.custom ? D.shiftText('custom', r.custom) : 'Custom' }}</option>
            </select>
            <button v-if="canWrite && r.shift === 'custom'" class="btn sm out" type="button" data-edit-custom @click="openCustom(r)">Edit times</button>
            <span v-if="!r.shift" class="pill amber" data-no-shift>{{ D.NO_SHIFT }}</span>
            <span v-if="standingOf(r.name)" class="pill violet" data-standing :title="'An approved request with no end date. It acts as an open-ended request; the default shift above is not changed.'">{{ standingOf(r.name) }}</span>
          </div>
          <div class="dp-c dp-num"><span class="dp-lbl">People</span><span data-people>{{ r.people }}</span></div>
          <div v-if="canWrite" class="dp-a">
            <button class="btn sm out" type="button" data-rename :disabled="!!lockWhy(r, 'rename')" :title="lockWhy(r, 'rename') || undefined" @click="openRename(r)">Rename</button>
            <button class="btn sm out" type="button" data-remove :disabled="!!lockWhy(r, 'remove')" :title="lockWhy(r, 'remove') || undefined" @click="openRemove(r)">Remove</button>
            <span v-if="lockWhy(r, 'remove')" class="dp-why">{{ lockWhy(r, 'remove') }}</span>
          </div>
        </div>
      </div>
      <div class="hnt">The default shift is used for people in the department who have no shift of their own. A department with no shift set follows the default shift from Policy. A department with people cannot be renamed or removed, because their records hold the department name.</div>
    </template>

    <Dialog v-if="crOpen" title="Create department" @close="crOpen = false">
      <div class="kf"><label for="dc-name">Name*</label><input id="dc-name" v-model="cr.name" class="inp" :class="{ bad: cr.err }" type="text" maxlength="40" placeholder="For example, Embroidery" :aria-invalid="!!cr.err" @input="cr.err = ''" /><span v-if="cr.err" class="err" role="alert" data-testid="dc-err">{{ cr.err }}</span><span v-else class="hnt">Up to 40 characters.</span></div>
      <div class="kf" style="margin-top: 12px"><label for="dc-shift">Default shift</label>
        <select id="dc-shift" v-model="cr.shift" class="inp"><option value="">Pick a shift</option><option v-for="o in SHIFT_OPTIONS" :key="o.value" :value="o.value">{{ o.text }}</option><option value="custom">Custom</option></select>
        <span class="hnt">You can change this later on the Departments page.</span></div>
      <div v-if="cr.shift === 'custom'" class="dp-cu" style="margin-top: 12px">
        <div class="kf"><label for="dc-start">Start</label><input id="dc-start" v-model="cr.start" class="inp" type="time" /></div>
        <div class="kf"><label for="dc-end">End</label><input id="dc-end" v-model="cr.end" class="inp" type="time" /></div>
        <div class="kf"><label for="dc-lunch">Lunch (minutes)</label><input id="dc-lunch" v-model="cr.lunch" class="inp" type="number" min="0" max="240" /></div>
      </div>
      <div class="mf" style="margin: 16px -14px -12px"><button class="btn out" type="button" @click="crOpen = false">Cancel</button><button class="btn pri" type="button" data-testid="dc-save" :disabled="cr.busy" @click="saveCreate">Create</button></div>
    </Dialog>

    <Dialog v-if="cuOpen" :title="`Custom shift: ${cu.name}`" @close="closeCustom">
      <div class="dp-cu">
        <div class="kf"><label for="cu-start">Start</label><input id="cu-start" v-model="cu.start" class="inp" type="time" /></div>
        <div class="kf"><label for="cu-end">End</label><input id="cu-end" v-model="cu.end" class="inp" type="time" /></div>
        <div class="kf"><label for="cu-lunch">Lunch (minutes)</label><input id="cu-lunch" v-model="cu.lunch" class="inp" type="number" min="0" max="240" /></div>
      </div>
      <span v-if="cu.err" class="err" role="alert" data-testid="cu-err">{{ cu.err }}</span>
      <div class="mf" style="margin: 16px -14px -12px"><button class="btn out" type="button" @click="closeCustom">Cancel</button><button class="btn pri" type="button" data-testid="cu-save" :disabled="cu.busy" @click="saveCustom">Save</button></div>
    </Dialog>

    <Dialog v-if="rnOpen" :title="`Rename ${rn.name}`" @close="rnOpen = false">
      <div class="kf"><label for="dr-name">New name*</label><input id="dr-name" v-model="rn.to" class="inp" :class="{ bad: rn.err }" type="text" maxlength="40" :aria-invalid="!!rn.err" @input="rn.err = ''" /><span v-if="rn.err" class="err" role="alert" data-testid="dr-err">{{ rn.err }}</span></div>
      <div class="mf" style="margin: 16px -14px -12px"><button class="btn out" type="button" @click="rnOpen = false">Cancel</button><button class="btn pri" type="button" data-testid="dr-save" :disabled="rn.busy" @click="saveRename">Rename</button></div>
    </Dialog>

    <Dialog v-if="rmOpen" :title="`Remove ${rm.name}`" @close="rmOpen = false">
      <p style="margin: 0">Remove {{ rm.name }} from the department list? It has no people. Its default shift is removed with it.</p>
      <span v-if="rm.err" class="err" role="alert" data-testid="rm-err">{{ rm.err }}</span>
      <div class="mf" style="margin: 16px -14px -12px"><button class="btn out" type="button" @click="rmOpen = false">Cancel</button><button class="btn pri" type="button" data-testid="dr-confirm" :disabled="rm.busy" @click="confirmRemove">Remove</button></div>
    </Dialog>
  </div>
</template>

<style scoped>
.dp-no { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.dp-back { margin-bottom: 8px; }
.owner-note { font-size: 12.5px; color: var(--muted); }
.dp-card { overflow: visible; }
.dp-h, .dp-r { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) 70px minmax(0, 1.1fr); gap: 10px; align-items: center; padding: 0 14px; }
.dp-h { height: 34px; font-size: 12px; color: var(--muted); background: var(--side); border-bottom: 1px solid var(--border); border-radius: 12px 12px 0 0; }
.dp-r { min-height: 48px; border-bottom: 1px solid var(--border); font-size: 13px; padding-top: 6px; padding-bottom: 6px; }
.dp-r:last-child { border-bottom: 0; }
.dp-num { text-align: right; }
.dp-s { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.dp-s .inp { height: 28px; max-width: 300px; min-width: 0; font-size: 12.5px; padding: 0 6px; text-overflow: ellipsis; }
.dp-a { display: flex; gap: 6px; justify-content: flex-end; flex-wrap: wrap; }
.dp-lbl, .dp-why { display: none; color: var(--muted); font-size: 11.5px; }
.dp-cu { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.err { color: var(--r-fg); font-size: 12px; }
.inp.bad { border-color: var(--r-fg); }
@media (max-width: 760px) {
  .dp-h { display: none; }
  .dp-r { grid-template-columns: 1fr auto; grid-template-areas: 'n c' 's s' 'a a'; gap: 6px 10px; padding: 10px 12px; }
  .dp-n { grid-area: n; }
  .dp-s { grid-area: s; }
  .dp-c { grid-area: c; }
  .dp-a { grid-area: a; justify-content: flex-start; align-items: center; }
  .dp-lbl, .dp-why { display: inline; }
  .dp-s .inp { flex: 1 1 100%; width: 100%; max-width: none; }
  .dp-c { display: flex; gap: 6px; align-items: baseline; }
  .dp-cu { grid-template-columns: 1fr; }
}
</style>
