<script setup lang="ts">
// Leave, approver view (mock "leave"). Tabs: Approvals, All requests, Balances, New request. Owners and managers only.
// Decide = hleaveDecide: fresh read, status checks, payslip guard, ONE write (stores/leave.ts). Only afnan, ammar and mustafa may decide
// (firestore.rules isHrmExcuser): anyone else sees the queue read-only. The Calendar tab is not built (it is a Phase 3 view over attendance).
import { computed, onMounted, ref } from 'vue'
import Dialog from '@/components/Dialog.vue'
import LeaveCard from '@/components/LeaveCard.vue'
import LeaveForm from '@/components/LeaveForm.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import { useLeaveStore } from '@/stores/leave'
import { useSession } from '@/auth/session'
import { useToast } from '@/composables'
import { LEAVE_STATUSES, NOTE_MAX, NOTE_MIN, type LeaveAction, type LeaveInput, type LeaveRow } from '@/logic/leave'
import { isActiveEmployee } from '@/logic/active'

const lv = useLeaveStore()
const session = useSession()
const toast = useToast()
const tab = ref<'pending' | 'all' | 'balances' | 'new'>('pending')
const blocked = computed(() => session.role.value === 'worker')
const pending = computed(() => lv.rows.filter((r) => r.status === 'pending'))
const statusF = ref('')
const q = ref('')
const all = computed(() => lv.rows.filter((r) => (!statusF.value || r.status === statusF.value) && (!q.value || r.employeeName.toLowerCase().includes(q.value.toLowerCase()))))
const people = computed(() => lv.people.filter(isActiveEmployee).sort((a, b) => a.employee_name.localeCompare(b.employee_name)))
const pick = ref('')

const dec = ref<{ row: LeaveRow; action: LeaveAction } | null>(null)
const note = ref('')
const err = ref('')
const confirmText = ref('')
const busy = ref(false)
const VERB: Record<LeaveAction, string> = { approve: 'Approve', reject: 'Reject', cancel: 'Cancel' }

onMounted(() => {
  if (!blocked.value) void lv.load(true)
})
function open(row: LeaveRow, action: LeaveAction) {
  dec.value = { row, action }
  note.value = ''
  err.value = ''
  confirmText.value = ''
}
async function go(confirm = false) {
  if (!dec.value) return
  busy.value = true
  const r = await lv.decide(dec.value.row._id!, dec.value.action, note.value, { confirmApproved: confirm })
  busy.value = false
  if (r.ok) {
    dec.value = null
    toast(r.message)
  } else if (r.needsConfirm) confirmText.value = r.message
  else err.value = r.message
}
const submitFor = (i: LeaveInput) => lv.submitOnBehalf(pick.value, i)
const rowsFor = (id: string) => lv.rows.filter((r) => r.employeeId === id)
</script>

<template>
  <div v-if="blocked" class="pgw" data-testid="leave-blocked"><NeedsRules title="Owners and managers only" text="Workers use Leave requests for their own days." /></div>
  <div v-else class="pgw" data-testid="leave">
    <div v-if="lv.status === 'loading' || lv.status === 'idle'" class="muted">Loading leave.</div>
    <div v-else-if="lv.status === 'error'" class="bn red" role="alert"><span>{{ lv.error }}</span></div>
    <template v-else>
      <NeedsRules v-if="lv.state !== 'on'" title="Leave is not switched on yet" :text="lv.state === 'unknown' ? 'The leave switch could not be read, so nothing is shown or saved.' : 'Leave is off in Policy Engine (Leave Active, or before its start date). Nothing is listed and nothing is saved until an owner turns it on.'" />
      <template v-else>
        <div v-if="!lv.canDecide" class="bn blue" role="status"><span>You can see leave here. Only Afnan, Ammar and Mustafa approve, reject or enter it.</span></div>
        <div class="krow" role="tablist" aria-label="Leave views">
          <button v-for="t in ([['pending', 'Approvals'], ['all', 'All requests'], ['balances', 'Balances'], ['new', 'New request']] as const).filter((x) => x[0] !== 'new' || !session.isQa.value)" :key="t[0]" class="chp" :class="{ on: tab === t[0] }" type="button" role="tab" :aria-selected="tab === t[0]" :data-tab="t[0]" @click="tab = t[0]">
            {{ t[1] }}<i v-if="t[0] === 'pending'" style="font-style: normal; opacity: 0.7"> {{ pending.length }}</i>
          </button>
        </div>

        <div v-if="tab === 'pending'" class="sb-list" data-testid="leave-approvals">
          <LeaveCard v-for="r in pending" :key="r._id" :row="r" show-who>
            <div v-if="lv.canDecide" class="krow">
              <button class="btn pri sm" type="button" data-act="approve" @click="open(r, 'approve')">Approve</button>
              <button class="btn out sm" type="button" data-act="reject" @click="open(r, 'reject')">Reject</button>
            </div>
          </LeaveCard>
          <div v-if="!pending.length" class="emp"><b>Nothing waiting</b><p>New requests show here until someone decides them.</p></div>
        </div>

        <template v-else-if="tab === 'all'">
          <div class="kfb">
            <input v-model="q" class="inp" type="text" aria-label="Search by name" placeholder="Name" />
            <select v-model="statusF" class="inp" aria-label="Status"><option value="">Status</option><option v-for="s in LEAVE_STATUSES" :key="s" :value="s">{{ s }}</option></select>
            <span class="sp" /><span class="cnt2">{{ all.length }} requests</span>
          </div>
          <div class="sb-list" data-testid="leave-all">
            <LeaveCard v-for="r in all" :key="r._id" :row="r" show-who>
              <div v-if="lv.canDecide && r.status === 'approved'" class="krow"><button class="btn out sm" type="button" data-act="cancel" @click="open(r, 'cancel')">Cancel leave</button></div>
            </LeaveCard>
            <div v-if="!all.length" class="emp"><b>No requests match</b><p>Try a different name or status.</p></div>
          </div>
        </template>

        <div v-else-if="tab === 'balances'" class="tw" data-testid="leave-balances">
          <table class="kt" style="min-width: 560px">
            <thead><tr><th scope="col">Person</th><th scope="col">Annual left</th><th scope="col">Casual left</th><th scope="col">Sick left</th><th scope="col">Unpaid used</th></tr></thead>
            <tbody>
              <tr v-for="p in people" :key="p.name">
                <td><b>{{ p.employee_name }}</b></td>
                <td>{{ lv.balanceFor(p.name).annual.remaining ?? '-' }}</td>
                <td>{{ lv.balanceFor(p.name).casual.remaining ?? '-' }}</td>
                <td>{{ lv.balanceFor(p.name).sick.remaining ?? '-' }}</td>
                <td>{{ lv.balanceFor(p.name).unpaid.used }}</td>
              </tr>
            </tbody>
          </table>
          <p class="muted" style="font-size: 12px">Year {{ lv.year }}. Remaining = allowance, minus approved, minus pending.</p>
        </div>

        <div v-else class="kcard" data-testid="leave-new" style="max-width: 680px">
          <div class="kch"><b>New request</b></div>
          <div class="kcb">
            <p v-if="!lv.canDecide" class="muted">Only Afnan, Ammar and Mustafa can enter leave for a person.</p>
            <template v-else>
              <div class="kf" style="margin-bottom: 12px"><label for="lv-who">Person</label>
                <select id="lv-who" v-model="pick" class="inp"><option value="">Pick a person</option><option v-for="p in people" :key="p.name" :value="p.name">{{ p.employee_name }}</option></select>
              </div>
              <LeaveForm v-if="pick" :key="pick" :emp-id="pick" :emp-name="lv.emp(pick)?.name || ''" :submit="submitFor" />
              <p v-if="pick && rowsFor(pick).length" class="muted" style="font-size: 12px">This person has {{ rowsFor(pick).length }} request(s) on file.</p>
            </template>
          </div>
        </div>
      </template>
    </template>

    <Dialog v-if="dec" :title="`${VERB[dec.action]} leave for ${dec.row.employeeName}?`" @close="dec = null">
      <div class="kform" style="grid-template-columns: 1fr">
        <div class="kf"><label for="lv-note">Note ({{ NOTE_MIN }} to {{ NOTE_MAX }} characters)</label><textarea id="lv-note" v-model="note" class="inp ta" rows="3" :maxlength="NOTE_MAX" placeholder="Why" data-testid="decision-note" /></div>
      </div>
      <div v-if="confirmText" class="bn amber" role="alert" data-testid="slip-confirm"><span>{{ confirmText }}</span></div>
      <div v-if="err" class="se-err" role="alert" data-testid="decision-error">{{ err }}</div>
      <template #footer>
        <button class="btn out" type="button" data-close @click="dec = null">Back</button>
        <button v-if="!confirmText" class="btn pri" type="button" :disabled="busy" data-testid="decision-ok" @click="go(false)">{{ VERB[dec.action] }}</button>
        <button v-else class="btn pri" type="button" :disabled="busy" data-testid="decision-confirm" @click="go(true)">Yes, continue</button>
      </template>
    </Dialog>
  </div>
</template>
