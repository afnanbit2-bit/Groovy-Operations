<script setup lang="ts">
// Employees (mock `employees`): the list with a Login column, the detail drawer (Overview, Pay, Increments, Notes), and the Add/Edit form with the owner-only
// "Allow fingerprint sign-in" switch (user_accounts.fingerprintAllowed, default off). Owners and managers only. SAVE runs only with VITE_EMPLOYEES_WRITE (default ON, =off turns it off).
// Not built here, on purpose (DECISIONS.md P6-4): delete, duplicate cleanup, rebuilding the staff directory, adding an increment. Archived (inactive) people and
// duplicate usernames are SHOWN, never changed.
import { computed, onMounted, reactive, ref } from 'vue'
import Dialog from '@/components/Dialog.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import PageActions from '@/components/PageActions.vue'
import { whyOff } from '@/data/offReasons'
import PAvatar from '@/components/PAvatar.vue'
import GradeBadge from '@/components/GradeBadge.vue'
import { useEmployeesStore, PAY_CYCLES, type Emp, type FormInput } from '@/stores/employees'
import { useDepartmentsStore } from '@/stores/departments'
import { mergeDepts } from '@/logic/departments'
import { useToast } from '@/composables'
import { fmtDate, fmtTime12 } from '@/logic/format'
import { pkr } from '@/logic/payslip'
import { useSession } from '@/auth/session'
import { isActiveEmployee } from '@/logic/active'
import LoaderLogo from '@/components/LoaderLogo.vue'

const session = useSession()

const es = useEmployeesStore()
const deptStore = useDepartmentsStore()
const toast = useToast()
const q = ref('')
const dept = ref('')
const grade = ref('')
const stat = ref('active')
const openId = ref('')
const tab = ref<'overview' | 'pay' | 'inc' | 'notes'>('overview')
const form = ref<null | { id: string; f: FormInput }>(null)
const err = ref('')
const note = ref('')
const busy = ref(false)
const confirmGrade = ref(false)
onMounted(() => {
  void es.load()
  void deptStore.load()
})

const depts = computed(() => mergeDepts(es.rows.map((e) => e.department || ''), deptStore.extras))
const maskCnic = (c?: string) => String(c || '').replace(/^(\d{5})-(\d{7})-(\d)$/, '$1-*******-$3') || 'Not set'
const shiftTxt = (e: Emp) => (e.shiftStart && e.shiftEnd ? fmtTime12(e.shiftStart) + ' to ' + fmtTime12(e.shiftEnd) : 'Not set')
const rows = computed(() =>
  es.rows
    .filter((e) => (stat.value === 'all' ? true : stat.value === 'inactive' ? !isActiveEmployee(e) : isActiveEmployee(e)))
    .filter((e) => !dept.value || e.department === dept.value)
    .filter((e) => !grade.value || e.paygrade === grade.value)
    .filter((e) => !q.value.trim() || [e.name, e.username, e.designation, e.department, e.k40UserId].join(' ').toLowerCase().includes(q.value.trim().toLowerCase()))
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))),
)
const sel = computed(() => (openId.value ? es.byId(openId.value) : null))
const loginTone = (v: string) => (v === 'Active' ? 'green' : v === 'Disabled' ? 'red' : v === 'None' ? 'gray' : 'amber')
const dupText = computed(() => (es.duplicates as Array<{ username: string; list: Emp[] }>).map((g) => g.list.map((e: Emp) => e.name).join(' and ') + ' share the username "' + g.username + '"').join('; '))

function openEmp(e: Emp, t: typeof tab.value = 'overview') {
  openId.value = e._id
  tab.value = t
  note.value = ''
  if (t === 'inc') void es.loadIncrements(e._id)
}
function setTab(t: typeof tab.value) {
  tab.value = t
  if (t === 'inc' && sel.value) void es.loadIncrements(sel.value._id)
}
function blank(): FormInput {
  return { name: '', username: '', designation: '', department: '', salary: '', joinDate: es.today, k40UserId: '', shiftStart: '09:00', shiftEnd: '18:00', phone: '', cnic: '', bankAccount: '', status: 'active', address: '', notes: '', payCycle: 'monthly', payType: 'fixed', onPayroll: true, cutMasterAlias: '', dateOfBirth: '' }
}
function openForm(e?: Emp) {
  err.value = ''
  confirmGrade.value = false
  es.gradeAck = ''
  form.value = e
    ? { id: e._id, f: { name: e.name || '', username: e.username || '', designation: e.designation || '', department: e.department || '', salary: String(e.basicSalary ?? ''), joinDate: e.joinDate || '', k40UserId: String(e.k40UserId ?? ''), shiftStart: e.shiftStart || '', shiftEnd: e.shiftEnd || '', phone: e.phone || '', cnic: e.cnic || '', bankAccount: e.bankAccount || '', status: e.status || 'active', address: e.address || '', notes: e.notes || '', payCycle: e.payCycle || 'monthly', payType: e.payType || 'fixed', onPayroll: e.onPayroll !== false, cutMasterAlias: e.cutMasterAlias || '', dateOfBirth: e.dateOfBirth || '' } }
    : { id: '', f: blank() }
}
const fe = computed(() => (form.value && form.value.id ? es.byId(form.value.id) : null))
const gradeNote = computed(() => {
  if (!form.value || !form.value.id || !fe.value) return ''
  const g = es.gradeTarget(fe.value, { basicSalary: Number(form.value.f.salary || 0), payType: ['piece', 'piecesimple'].includes(form.value.f.payType) ? form.value.f.payType : 'fixed', status: form.value.f.status })
  return g && g.change ? (g.from ? `Grade will change ${g.from} to ${g.to}` : `Grade will be set to ${g.to}`) + '. This changes the loan limit and the staff discount.' : ''
})
const fpNow = computed(() => (fe.value ? !!es.accountOf(fe.value)?.fingerprintAllowed : false))
async function save() {
  if (!form.value) return
  err.value = ''
  busy.value = true
  const r = await es.save(form.value.id, form.value.f)
  busy.value = false
  if (r.needsConfirm) {
    confirmGrade.value = true
    err.value = r.message
    return
  }
  if (r.ok) {
    toast(r.message)
    form.value = null
  } else err.value = r.message
}
async function toggleFp(ev: Event) {
  const el = ev.target as HTMLInputElement
  if (!fe.value) return
  const r = await es.setFingerprint(fe.value, el.checked)
  if (!r.ok) {
    el.checked = !el.checked
    err.value = r.message
  } else toast(r.message)
}
</script>

<template>
  <div v-if="!es.canEdit" class="pgw" data-testid="emp-denied"><NeedsRules title="Owners and managers only." text="This screen is for owners and managers. Ask one of them if you need something changed on your record." /></div>
  <div v-else class="pgw" data-testid="employees">
    <PageActions><button v-if="es.status === 'ready' && !session.isQa.value" class="btn pri" type="button" data-testid="add-employee" :title="whyOff({ off: !es.writeOn })" @click="openForm()">Add Employee</button></PageActions>
    <LoaderLogo v-if="es.status === 'idle' || es.status === 'loading'" label="Loading employees" />
    <NeedsRules v-else-if="es.status === 'denied'" title="This login cannot read the employee list" text="The rules let owners and managers read employee records. Ask an owner to check your access." />
    <div v-else-if="es.status === 'error'" class="bn red" role="alert"><span>Could not load the employees. Check your connection and try again.</span></div>
    <template v-else>
      <div v-if="es.duplicates.length" class="bn amber" role="status" data-testid="dup-banner"><span>{{ es.duplicates.length }} username{{ es.duplicates.length === 1 ? ' is' : 's are' }} on more than one active record: {{ dupText }}. Shown here only. Cleaning them up stays in GRVY Ops, Employees.</span></div>
      <div class="sb-top" style="flex-wrap: wrap; gap: 8px">
        <input v-model="q" class="inp" type="search" placeholder="Search name, username, K40 ID" aria-label="Search employees" style="max-width: 260px" data-testid="emp-q" />
        <select v-model="dept" class="inp" aria-label="Department" style="max-width: 180px"><option value="">All departments</option><option v-for="d in depts" :key="d" :value="d">{{ d }}</option></select>
        <select v-model="grade" class="inp" aria-label="Grade" style="max-width: 130px"><option value="">All grades</option><option v-for="g in ['P1', 'P2', 'P3', 'P4', 'P5']" :key="g" :value="g">{{ g }}</option></select>
        <select v-model="stat" class="inp" aria-label="Status" style="max-width: 150px" data-testid="emp-status"><option value="active">Active</option><option value="inactive">Archived</option><option value="all">Everyone</option></select>
        <span class="muted" style="font-size: 12.5px" data-testid="emp-count">{{ rows.length }} {{ rows.length === 1 ? 'person' : 'people' }}</span>
      </div>
      <div v-if="rows.length" class="tw">
        <table class="kt" data-testid="emp-table" style="min-width: 920px">
          <thead><tr><th scope="col">Employee</th><th scope="col">Grade</th><th scope="col">Department</th><th scope="col">Designation</th><th scope="col" style="text-align: right">Basic (PKR)</th><th scope="col">Joined</th><th scope="col">K40 ID</th><th scope="col">Shift</th><th v-if="es.canSeeLogin" scope="col">Login</th></tr></thead>
          <tbody>
            <tr v-for="e in rows" :key="e._id" :data-emp="e._id" style="cursor: pointer" tabindex="0" @click="openEmp(e)" @keydown.enter="openEmp(e)">
              <td><span class="rc-who"><PAvatar :name="e.name || '?'" :size="28" /><span class="n"><b>{{ e.name }}</b><small v-if="!isActiveEmployee(e)"><span class="pill gray">Archived</span></small></span></span></td>
              <td><GradeBadge :grade="e.paygrade" :size="22" /></td>
              <td>{{ e.department }}</td>
              <td>{{ e.designation }}</td>
              <td style="text-align: right">{{ Number(e.basicSalary || 0).toLocaleString('en-PK') }}</td>
              <td><span v-if="!e.joinDate || es.isProvisional(e)" class="pill amber" data-testid="join-notset">Not set</span><span v-else>{{ fmtDate(e.joinDate) }}</span></td>
              <td><span v-if="!String(e.k40UserId || '').trim()" class="pill gray">Not tracked</span><span v-else>{{ e.k40UserId }}</span></td>
              <td>{{ shiftTxt(e) }}</td>
              <td v-if="es.canSeeLogin"><span class="pill" :class="loginTone(es.loginOf(e))" data-login>{{ es.loginOf(e) }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
      <section v-else class="kcard"><div class="kcb"><div class="emp"><b>No one matches</b><p>Change the filters, or pick Everyone in the status filter.</p></div></div></section>
    </template>

    <Dialog v-if="sel" :title="sel.name || 'Employee'" drawer @close="openId = ''">
      <div class="rc-dh" data-testid="emp-drawer">
        <PAvatar :name="sel.name || '?'" :size="48" />
        <div class="n"><div class="nl"><b>{{ sel.name }}</b><GradeBadge :grade="sel.paygrade" :size="26" /><span class="pill" :class="!isActiveEmployee(sel) ? 'gray' : 'green'">{{ !isActiveEmployee(sel) ? 'Archived' : 'Active' }}</span></div><span class="muted">{{ sel.designation }}, {{ sel.department }}</span></div>
        <button class="btn out sm" type="button" data-testid="edit-employee" :title="whyOff({ off: !es.writeOn })" @click="openForm(sel)">Edit</button>
      </div>
      <div class="tabs" role="tablist">
        <button v-for="t in [['overview', 'Overview'], ['pay', 'Pay'], ['inc', 'Increments'], ['notes', 'Notes']] as const" :key="t[0]" class="tab" :class="{ on: tab === t[0] }" role="tab" type="button" :data-tab="t[0]" :aria-selected="tab === t[0]" @click="setTab(t[0])">{{ t[1] }}<span v-if="t[0] === 'inc' && es.increments[sel._id]" class="tc">{{ es.increments[sel._id].length }}</span></button>
      </div>
      <div style="padding-top: 12px">
        <template v-if="tab === 'overview'">
          <div class="rc-sec">Personal</div>
          <div class="rc-kv"><span>Username</span><span>{{ sel.username }}</span></div>
          <div class="rc-kv"><span>Status</span><span>{{ sel.status || 'active' }}</span></div>
          <div class="rc-kv"><span>Phone</span><span>{{ sel.phone || 'Not set' }}</span></div>
          <div class="rc-kv"><span>CNIC</span><span>{{ maskCnic(sel.cnic) }}</span></div>
          <div class="rc-kv"><span>Address</span><span>{{ sel.address || 'Not set' }}</span></div>
          <div class="rc-kv"><span>Bank account</span><span>{{ sel.bankAccount || 'Not set' }}</span></div>
          <div class="rc-kv"><span>K40 ID</span><span>{{ sel.k40UserId || 'Not tracked' }}</span></div>
          <div v-if="es.canSeeLogin" class="rc-kv"><span>Fingerprint sign-in</span><span data-testid="fp-view">{{ es.accountsState !== 'ready' ? 'Not known' : es.accountOf(sel) ? (es.accountOf(sel)?.fingerprintAllowed ? 'On' : 'Off') : 'No login' }}</span></div>
          <div class="rc-kv"><span>Join date</span><span>{{ !sel.joinDate || es.isProvisional(sel) ? 'Not set' : fmtDate(sel.joinDate) }}</span></div>
          <div class="rc-kv"><span>Shift</span><span>{{ shiftTxt(sel) }}</span></div>
        </template>
        <template v-else-if="tab === 'pay'">
          <div class="rc-sec">Salary</div>
          <div class="rc-kv"><span>Basic salary (monthly)</span><span>{{ pkr(Number(sel.basicSalary || 0)) }}</span></div>
          <div class="rc-kv"><span>Grade</span><span><GradeBadge :grade="sel.paygrade" :size="22" /></span></div>
          <div class="rc-kv"><span>Pay type</span><span>{{ sel.payType === 'piece' ? 'Piece rate' : sel.payType === 'piecesimple' ? 'Piece rate (pieces × price)' : 'Fixed salary' }}</span></div>
          <div class="rc-kv"><span>Pay cycle</span><span>{{ PAY_CYCLES[sel.payCycle || 'monthly'] || 'Monthly' }}</span></div>
          <div class="rc-kv"><span>On payroll</span><span>{{ sel.onPayroll === false ? 'No' : 'Yes' }}</span></div>
          <div class="rc-sec">Balances</div>
          <div class="rc-kv"><span>Advance balance</span><span>{{ pkr(Number(sel.advanceBalance || 0)) }}</span></div>
          <div class="rc-kv"><span>Loan balance</span><span>{{ pkr(Number(sel.loanBalance || 0)) }}</span></div>
          <div class="rc-kv"><span>Loan monthly deduction</span><span>{{ pkr(Number(sel.loanMonthlyDeduction || 0)) }}</span></div>
          <template v-if="sel.payType === 'piece'"><div class="rc-sec">Piece work</div><div class="rc-kv"><span>Reference income</span><span>{{ pkr(Number(sel.referenceIncome || 0)) }}</span></div><div class="rc-kv"><span>Cutting master</span><span>{{ sel.cutMasterAlias || 'None' }}</span></div></template>
        </template>
        <template v-else-if="tab === 'inc'">
          <div v-if="!(es.increments[sel._id] || []).length" class="emp"><b>No increments yet</b><p>Pay changes for this person will be listed here. Adding one stays in GRVY Ops for now.</p></div>
          <div v-for="i in es.increments[sel._id] || []" :key="i._id" class="sc-ac" style="margin-bottom: 8px" data-inc><div class="h"><b>{{ fmtDate(i.effectiveFrom) }}</b><span class="pill blue">{{ i.type }}</span><span v-if="i.wasOverridden" class="pill amber">overridden</span></div><p>{{ pkr(i.oldSalary) }} to {{ pkr(i.newSalary) }}, +{{ pkr(i.incrementAmount) }}, +{{ Number(i.incrementPercent || 0).toFixed(1) }}%</p><p class="muted">Approved by {{ i.approvedBy }}. {{ i.reason }}</p></div>
        </template>
        <template v-else>
          <div class="rc-sec">Notes</div>
          <p v-if="sel.notes" style="margin: 0; font-size: 13px; white-space: pre-wrap" data-testid="emp-notes">{{ sel.notes }}</p>
          <div v-else class="emp"><b>No notes</b><p>Notes are kept in the Notes field of the Edit form.</p></div>
          <p v-if="!sel.joinDate || es.isProvisional(sel)" class="bn amber" style="margin-top: 8px"><span>Joining date was never entered. Please set it.</span></p>
        </template>
      </div>
    </Dialog>

    <Dialog v-if="form" :title="form.id ? 'Edit ' + (fe?.name || '') : 'Add Employee'" @close="form = null">
      <div class="kform" data-testid="emp-form">
        <div class="kf"><label for="ef-name">Full name*</label><input id="ef-name" v-model="form.f.name" class="inp" /></div>
        <div class="kf"><label for="ef-un">Username*</label><input id="ef-un" v-model="form.f.username" class="inp" placeholder="first.last" :disabled="!!(form.id && form.f.username)" /><span class="hnt">{{ form.id && form.f.username ? 'Used to sign in, cannot be changed' : 'Used to sign in. 3 to 30 characters: lowercase letters, digits, dot, underscore' }}</span></div>
        <div class="kf"><label for="ef-ds">Designation</label><input id="ef-ds" v-model="form.f.designation" class="inp" /></div>
        <div class="kf"><label for="ef-dp">Department</label><input id="ef-dp" v-model="form.f.department" class="inp" list="ef-depts" /><datalist id="ef-depts"><option v-for="d in depts" :key="d" :value="d" /></datalist></div>
        <div class="kf"><label for="ef-bs">Basic salary (monthly)</label><input id="ef-bs" v-model="form.f.salary" class="inp" inputmode="numeric" /><span class="hnt">In PKR</span></div>
        <div class="kf"><label for="ef-jd">Join date</label><input id="ef-jd" v-model="form.f.joinDate" class="inp" type="date" /></div>
        <div v-if="gradeNote" class="rc-full bn amber" role="status" data-testid="grade-note"><span>{{ gradeNote }}</span></div>
        <div class="kf"><label for="ef-dob">Date of birth</label><input id="ef-dob" v-model="form.f.dateOfBirth" class="inp" type="date" data-testid="ef-dob" /><span class="hnt">Optional. Only owners and managers see it. Workers see just the day and month of a birthday.</span></div>
        <div class="kf"><label for="ef-k4">K40 user ID</label><input id="ef-k4" v-model="form.f.k40UserId" class="inp" placeholder="Leave empty if not tracked" /><span class="hnt">Machine ID on the attendance device</span></div>
        <div class="kf"><label for="ef-ph">Phone</label><input id="ef-ph" v-model="form.f.phone" class="inp" placeholder="0300-1234567" /></div>
        <div class="kf"><label for="ef-ss">Shift start</label><input id="ef-ss" v-model="form.f.shiftStart" class="inp" type="time" /></div>
        <div class="kf"><label for="ef-se">Shift end</label><input id="ef-se" v-model="form.f.shiftEnd" class="inp" type="time" /></div>
        <div class="kf"><label for="ef-cn">CNIC</label><input id="ef-cn" v-model="form.f.cnic" class="inp" placeholder="12345-1234567-1" /></div>
        <div class="kf"><label for="ef-bk">Bank account</label><input id="ef-bk" v-model="form.f.bankAccount" class="inp" placeholder="Bank and account number" /></div>
        <div class="kf"><label for="ef-st">Status</label><select id="ef-st" v-model="form.f.status" class="inp"><option value="active">Active</option><option value="inactive">Inactive</option></select></div>
        <div class="kf"><label for="ef-ad">Address</label><input id="ef-ad" v-model="form.f.address" class="inp" /></div>
        <div class="rc-fsec">Balances</div>
        <div class="kf"><label>Advance balance</label><input class="inp" :value="pkr(Number(fe?.advanceBalance || 0))" disabled /><span class="hnt">Set by the Advances page</span></div>
        <div class="kf"><label>Loan balance</label><input class="inp" :value="pkr(Number(fe?.loanBalance || 0))" disabled /><span class="hnt">Set by the Loans page</span></div>
        <div class="rc-fsec">Pay structure</div>
        <div class="kf"><label for="ef-pt">Pay type</label><select id="ef-pt" v-model="form.f.payType" class="inp"><option value="fixed">Fixed salary</option><option value="piece">Piece rate</option><option value="piecesimple">Piece rate (pieces × price)</option></select></div>
        <div class="kf"><label for="ef-pc">Pay cycle</label><select id="ef-pc" v-model="form.f.payCycle" class="inp"><option v-for="(l, k) in PAY_CYCLES" :key="k" :value="k">{{ l }}</option></select></div>
        <div class="kf"><label>Grade</label><input class="inp" :value="fe?.paygrade || 'Set from the salary bands'" disabled /><span class="hnt">Set automatically from salary bands</span></div>
        <div class="kf"><label for="ef-op">On payroll</label><label class="chk"><input id="ef-op" v-model="form.f.onPayroll" type="checkbox" /> Pay this person through payroll</label></div>
        <div v-if="es.isOwner" class="kf"><label for="ef-cm">Cutting master name</label><input id="ef-cm" v-model="form.f.cutMasterAlias" class="inp" /><span class="hnt">Piece workers only. Owners only.</span></div>
        <div v-if="es.isOwner" class="rc-fsec">Sign-in</div>
        <div v-if="es.isOwner" class="rc-full" data-testid="fp-box">
          <label class="chk"><input id="ef-fp" type="checkbox" :checked="fpNow" :disabled="!form.id || !es.isOwner || session.isQa.value || !es.writeOn || !fe || !es.accountOf(fe)" data-testid="fp-toggle" :title="whyOff({ ownerOnly: !es.isOwner, off: !es.writeOn })" @change="toggleFp" /> Allow fingerprint sign-in</label>
          <div class="muted" style="font-size: 12.5px; margin-top: 4px">Only on this person's own phone or laptop. Not on shared PCs.</div>
          <div v-if="!form.id" class="muted" style="font-size: 12.5px; margin-top: 4px">Off for a new employee. It can be switched on after the record is saved and the person has a login.</div>
          <div v-else-if="fe && es.accountsState === 'ready' && !es.accountOf(fe)" class="muted" style="font-size: 12.5px; margin-top: 4px">This person has no login yet, so there is nothing to switch.</div>
          <div class="muted" style="font-size: 11.5px; margin-top: 4px">Stored as user_accounts.fingerprintAllowed</div>
        </div>
        <div v-if="err" class="rc-full se-err" role="alert" data-testid="emp-error">{{ err }}</div>
        <div v-if="busy" class="rc-full bn" role="status" data-testid="emp-saving"><span>Saving. Please wait, this can take a few seconds.</span></div>
      </div>
      <template #footer>
        <button class="btn out" type="button" data-close @click="form = null">Cancel</button>
        <button class="btn pri" type="button" :disabled="busy" data-testid="emp-save" :title="whyOff({ off: !es.writeOn })" @click="save">{{ busy ? 'Saving…' : confirmGrade ? 'Confirm and save' : form.id ? 'Save changes' : 'Save employee' }}</button>
      </template>
    </Dialog>
  </div>
</template>
