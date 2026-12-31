<script setup lang="ts">
// Advances for owners and managers (mock `advances`): four tiles, tabs, a card per request with Approve / Reject / Mark Paid / Edit (owners and Mustafa), New Advance Request, and (owners) Clear active advances.
// Writes run only with VITE_ADVANCES_WRITE (default ON, =off turns it off); see stores/advances.ts for exactly what each button writes.
import { computed, onMounted, ref } from 'vue'
import Dialog from '@/components/Dialog.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import PageActions from '@/components/PageActions.vue'
import { whyOff } from '@/data/offReasons'
import PAvatar from '@/components/PAvatar.vue'
import { useAdvancesStore } from '@/stores/advances'
import { useEmployeesStore } from '@/stores/employees'
import { useToast } from '@/composables'
import { ADVANCE_PLANS, planText } from '@/logic/requests'
import { pkr } from '@/logic/payslip'
import { fmtDate } from '@/logic/format'
import { ADV_REASON_MAX, advAsked } from '@/logic/advances'
import { NOTE_MAX, rupees } from '@/logic/workerRequests'
import { isActiveEmployee } from '@/logic/active'
import LoaderLogo from '@/components/LoaderLogo.vue'

const as = useAdvancesStore()
const es = useEmployeesStore()
/** The employee record's name for a request row (a worker's own request may carry the login name). */
const who = (a: { employeeId?: string; employeeName?: string }) => es.rows.find((e) => e._id === a.employeeId)?.name || a.employeeName || ''
const toast = useToast()
const tab = ref<'pending' | 'approved' | 'rejected' | 'paid' | 'all'>('pending')
const dlg = ref<'' | 'new' | 'edit' | 'clear'>('')
const target = ref('')
const text = ref('')
const word = ref('')
const nf = ref({ employeeId: '', amount: '', plan: 1, reason: '', notes: '' })
/** A pending card is decided in place (23 Dec 2026): the wish, the amount to approve, the months, a note. Several cards can be open at once, each with its own entries. */
interface Dec { open: boolean | null; amount: string; plan: number; via: string; note: string; declining: boolean; err: string }
const decs = ref<Record<string, Dec>>({})
const decOf = (a: { _id: string; amount: number; wishAmount?: number }): Dec => (decs.value[a._id] ||= { open: null, amount: String(advAsked(a) || a.amount || ''), plan: 2, via: 'cash', note: '', declining: false, err: '' })
const isOpen = (a: { _id: string; amount: number; wishAmount?: number }) => decOf(a).open ?? advAsked(a) > 0
const perMonth = (d: Dec) => { const n = Number(String(d.amount).replace(/[\s,]/g, '')); return Number.isInteger(n) && n > 0 ? { each: Math.ceil(n / d.plan), n } : null }
const shown = ref({ n: 0, total: 0 })
const err = ref('')
onMounted(() => void as.load())

const THEME: Record<string, string> = { pending: 'amber', approved: 'blue', paid: 'green', rejected: 'red' }
const list = computed(() => as.rows.filter((a) => tab.value === 'all' || a.status === tab.value))
const count = (s: string) => as.rows.filter((a) => a.status === s).length
const cur = computed(() => as.rows.find((a) => a._id === target.value) || null)
const ago = (ms: number) => (ms ? fmtDate(new Date(ms + 5 * 3600000).toISOString().slice(0, 10)) : '')

function open(d: typeof dlg.value, id = '') {
  target.value = id
  text.value = ''
  word.value = ''
  err.value = ''
  if (d === 'new') nf.value = { employeeId: es.rows.find(isActiveEmployee)?._id || '', amount: '', plan: 1, reason: '', notes: '' }
  // Edit reuses the New Advance Request form, filled from the request (the employee is fixed; the amount is locked once approved)
  if (d === 'edit') { const a = as.rows.find((x) => x._id === id); nf.value = { employeeId: a?.employeeId || '', amount: String(a?.amount ?? ''), plan: a?.monthDeductionPlan || 1, reason: a?.reason || '', notes: a?.notes || '' } }
  if (d === 'clear') shown.value = { n: as.activeRows.length, total: as.activeTotal }
  dlg.value = d
}
async function run(p: Promise<{ ok: boolean; message: string }>) {
  const r = await p
  if (r.ok) {
    toast(r.message)
    dlg.value = ''
  } else err.value = r.message
}
async function doApprove(id: string) {
  const d = decs.value[id]
  if (!d) return
  d.err = ''
  const r = await as.approve(id, d.via, d.plan, { amount: d.amount, note: d.note })
  if (r.ok) toast(r.message)
  else d.err = r.message
}
async function doDecline(id: string) {
  const d = decs.value[id]
  if (!d) return
  d.err = ''
  if (!d.declining) { d.declining = true; return }
  if (!d.note.trim()) { d.err = 'A note is needed when declining. The worker reads it as the note from HR.'; return }
  const r = await as.reject(id, d.note)
  if (r.ok) toast(r.message)
  else d.err = r.message
}
const doPaid = async (id: string) => {
  const r = await as.markPaid(id)
  toast(r.message)
}
const doNew = () => run(as.create({ employeeId: nf.value.employeeId, amount: nf.value.amount, reason: nf.value.reason, plan: nf.value.plan, notes: nf.value.notes }))
const doEdit = () => run(as.edit(target.value, { amount: nf.value.amount, reason: nf.value.reason, plan: nf.value.plan, notes: nf.value.notes }))
const doClear = () => run(as.clearActive(text.value, word.value, shown.value))
</script>

<template>
  <div class="pgw" data-testid="advances-staff">
    <PageActions>
      <button v-if="as.canClear && as.activeTotal > 0" class="btn out" type="button" data-testid="clear-open" :title="whyOff({ off: !as.writeOn })" style="color: var(--r-fg)" @click="open('clear')">Clear active advances</button>
      <button v-if="as.status === 'ready' && as.canApprove" class="btn pri" type="button" data-testid="new-advance" :title="whyOff({ off: !as.writeOn })" @click="open('new')">+ New Advance Request</button>
    </PageActions>
    <LoaderLogo v-if="as.status === 'idle' || as.status === 'loading'" label="Loading advances" />
    <NeedsRules v-else-if="as.status === 'denied'" title="This login cannot read advances" text="The rules let owners and managers read advance requests. Ask an owner to check your access." />
    <div v-else-if="as.status === 'error'" class="bn red" role="alert"><span>Could not load the advances. Check your connection and try again.</span></div>
    <template v-else>
      <div class="kgrid" data-testid="stats">
        <div class="kstat"><span class="l">Pending Requests</span><span class="v">{{ as.pending.length }}</span><span class="s" :class="as.pending.length ? 'amber' : ''">Waiting for a decision</span></div>
        <div class="kstat"><span class="l">Approved This Month</span><span class="v">{{ as.approvedThisMonth }}</span><span class="s">{{ as.today.slice(0, 7) }}</span></div>
        <div class="kstat"><span class="l">Active Advances</span><span class="v" data-testid="active-total">{{ pkr(as.activeTotal) }}</span><span class="s">Still to be repaid</span></div>
        <div class="kstat"><span class="l">Cleared YTD</span><span class="v">{{ pkr(as.clearedYtd) }}</span><span class="s">Repaid this year</span></div>
      </div>
      <div class="tabs" role="tablist">
        <button v-for="t in ([['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['paid', 'Paid'], ['all', 'All History']] as const)" :key="t[0]" class="tab" :class="{ on: tab === t[0] }" role="tab" type="button" :data-tab="t[0]" :aria-selected="tab === t[0]" @click="tab = t[0]">{{ t[1] }}<span v-if="t[0] !== 'all'" class="tc">{{ count(t[0]) }}</span></button>
      </div>
      <div class="sc-list" data-testid="adv-list">
        <article v-for="a in list" :key="a._id" class="sc-ac" :data-adv="a._id">
          <div class="h"><PAvatar :name="who(a) || '?'" :size="28" /><b>{{ who(a) }}</b><span class="sp" /><span class="pill" :class="THEME[a.status]">{{ a.status[0].toUpperCase() + a.status.slice(1) }}</span></div>
          <div v-if="a.status === 'pending'" data-testid="adv-asked"><span class="muted" style="font-size: 12.5px">Asked for (a wish): </span><span v-if="advAsked(a) > 0" class="amt">{{ rupees(advAsked(a)) }}</span><span v-else class="amt">No amount given</span></div>
          <div v-else><span class="muted" style="font-size: 12.5px">{{ a.status === 'rejected' ? 'Asked for: ' : 'Approved: ' }}</span><span class="amt">{{ pkr(a.status === 'rejected' ? advAsked(a) : a.amount) }}</span><span v-if="a.status === 'approved' || a.status === 'paid'" class="muted" style="font-size: 12.5px"> ({{ pkr(a.remainingBalance ?? a.amount) }} still to repay)</span></div>
          <p>{{ a.reason }}<b v-if="a.rejectionReason"> Rejected: {{ a.rejectionReason }}</b></p>
          <div class="f">
            <span class="muted" style="font-size: 12.5px">Requested{{ a.requestedBy ? ' by ' + a.requestedBy : '' }}{{ a.requestedAt ? ', ' + ago(a.requestedAt) : '' }}</span>
            <span class="muted" style="font-size: 12.5px">Repayment: {{ planText(a.monthDeductionPlan) }}</span>
            <span v-if="a.editedByName" class="muted" style="font-size: 12.5px" data-testid="adv-edited">Edited by {{ a.editedByName }}</span>
            <span style="flex: 1" />
            <template v-if="as.canApprove">
              <button v-if="as.editKind(a)" class="btn out sm" type="button" data-act="edit" :disabled="as.busy || as.pendingIds.has(a._id)" :title="whyOff({ off: !as.writeOn })" @click="open('edit', a._id)">Edit</button>
              <button v-if="a.status === 'pending'" class="btn out sm" type="button" data-act="decide" :aria-expanded="isOpen(a)" @click="decOf(a).open = !isOpen(a)">{{ isOpen(a) ? 'Hide' : 'Decide' }}</button>
              <button v-else-if="a.status === 'approved'" class="btn pri sm" type="button" data-act="paid" :disabled="as.pendingIds.has(a._id)" :title="whyOff({ off: !as.writeOn })" @click="doPaid(a._id)">{{ as.pendingIds.has(a._id) ? 'Saving…' : 'Mark Paid' }}</button>
            </template>
            <span v-else-if="a.status === 'pending'" class="muted" style="font-size: 12.5px">Waiting for an owner or Mustafa</span>
          </div>
                  <div v-if="a.status === 'pending' && as.canApprove && isOpen(a)" class="adv-dec wq-form" :data-decide="a._id">
            <div class="kf"><label :for="'dec-amt-' + a._id">Amount to approve</label><div class="wq-pre"><span>Rs</span><input :id="'dec-amt-' + a._id" v-model="decOf(a).amount" class="inp" inputmode="numeric" :data-testid="'dec-amount-' + a._id" /></div></div>
            <div class="kf"><span :id="'dec-pl-' + a._id" class="lbl">Taken back over</span>
              <div class="wq-chips" role="group" :aria-labelledby="'dec-pl-' + a._id"><button v-for="p in ADVANCE_PLANS" :key="p" type="button" class="wq-chip" :aria-pressed="decOf(a).plan === p" :data-plan="p" @click="decOf(a).plan = p">{{ p }}</button></div>
            </div>
            <div v-if="perMonth(decOf(a))" class="sc-panel" data-testid="dec-preview"><div class="r"><span>Each month</span><b>{{ rupees(perMonth(decOf(a))!.each) }} for {{ decOf(a).plan }} {{ decOf(a).plan === 1 ? 'month' : 'months' }}</b></div><p class="muted" style="margin: 6px 0 0; font-size: 12.5px">Together with loans and shop items, deductions stop at 50% of the slip. Anything over moves to the next slip.</p></div>
            <div class="kf"><label :for="'dec-via-' + a._id">Paid by</label><select :id="'dec-via-' + a._id" v-model="decOf(a).via" class="inp"><option value="cash">Cash</option><option value="bank">Bank</option><option value="easypaisa">Easypaisa</option></select></div>
            <div class="kf"><label :for="'dec-note-' + a._id">{{ decOf(a).declining ? 'Why is it not approved?' : 'Note for the worker' }} <span class="muted">{{ decOf(a).declining ? 'needed' : 'optional when approving' }}</span></label>
              <textarea v-if="decOf(a).declining" :id="'dec-note-' + a._id" v-model="decOf(a).note" class="inp ta" :class="{ bad: !!decOf(a).err }" rows="3" :maxlength="NOTE_MAX" placeholder="The worker will read this" :data-testid="'dec-note-' + a._id" />
              <input v-else :id="'dec-note-' + a._id" v-model="decOf(a).note" class="inp" :maxlength="NOTE_MAX" placeholder="Shown to the worker on the Advances screen" :data-testid="'dec-note-' + a._id" /></div>
            <div v-if="decOf(a).err" class="se-err" role="alert" data-testid="dec-error">{{ decOf(a).err }}</div>
            <div class="f"><button class="btn pri" type="button" data-act="approve" :disabled="as.busy || as.pendingIds.has(a._id)" :title="whyOff({ off: !as.writeOn })" @click="doApprove(a._id)">{{ as.busy ? 'Saving…' : 'Approve' }}{{ !as.busy && perMonth(decOf(a)) ? ' ' + rupees(perMonth(decOf(a))!.n) : '' }}</button><button class="btn out" type="button" data-act="reject" :disabled="as.busy || as.pendingIds.has(a._id)" :title="whyOff({ off: !as.writeOn })" style="color: var(--r-fg)" @click="doDecline(a._id)">{{ decOf(a).declining ? 'Confirm decline' : 'Decline' }}</button></div>
          </div>
        </article>
        <section v-if="!list.length" class="kcard"><div class="kcb"><div class="emp"><b>Nothing here</b><p>No advances in this tab.</p></div></div></section>
      </div>
    </template>

    <Dialog v-if="dlg === 'new' || dlg === 'edit'" :title="dlg === 'edit' ? 'Edit advance' : 'New Advance Request'" @close="dlg = ''">
      <p v-if="dlg === 'new'" class="muted" style="margin: 0 0 10px; font-size: 13px">{{ as.canClear ? 'Will be approved on the spot (you are an owner).' : 'An owner will be asked to approve this request.' }}</p>
      <p v-else class="muted" style="margin: 0 0 10px; font-size: 13px" data-testid="edit-hint">{{ cur?.employeeName }}. {{ cur && as.editKind(cur) === 'terms' ? 'The amount is locked: it is already in the advance balance. A new plan applies to the next pay periods only.' : 'Not approved yet, so nothing has been added to the balance.' }}</p>
      <div class="kform" data-testid="new-form">
        <div class="kf"><label for="na-emp">Employee*</label><select v-if="dlg === 'new'" id="na-emp" v-model="nf.employeeId" class="inp"><option v-for="e in es.rows.filter(isActiveEmployee)" :key="e._id" :value="e._id">{{ e.name }}</option></select><input v-else id="na-emp" class="inp" :value="cur?.employeeName" disabled /></div>
        <div class="kf"><label for="na-amt">Amount*</label><input id="na-amt" v-model="nf.amount" class="inp" inputmode="numeric" placeholder="PKR" :disabled="dlg === 'edit' && !!cur && as.editKind(cur) === 'terms'" /></div>
        <div class="kf"><label for="na-plan">Repayment plan</label><select id="na-plan" v-model.number="nf.plan" class="inp"><option v-for="p in ADVANCE_PLANS" :key="p" :value="p">{{ planText(p) }}</option></select></div>
        <div class="kf rc-full"><label for="na-why">Reason*</label><textarea id="na-why" v-model="nf.reason" class="inp ta" rows="2" :maxlength="ADV_REASON_MAX" /></div>
        <div class="kf rc-full"><label for="na-note">Notes</label><textarea id="na-note" v-model="nf.notes" class="inp ta" rows="2" /></div>
      </div>
      <div v-if="err" class="se-err" role="alert" data-testid="dlg-error">{{ err }}</div>
      <template #footer><button class="btn out" type="button" data-close @click="dlg = ''">Cancel</button><button v-if="dlg === 'new'" class="btn pri" type="button" data-testid="new-go" :disabled="as.busy" @click="doNew">Submit request</button><button v-else class="btn pri" type="button" data-testid="edit-go" :disabled="as.busy" @click="doEdit">Save changes</button></template>
    </Dialog>
    <Dialog v-if="dlg === 'clear'" title="Clear active advances" @close="dlg = ''">
      <div class="bn red"><span>This writes off {{ pkr(shown.total) }} across {{ shown.n }} {{ shown.n === 1 ? 'person' : 'people' }} with an advance balance. Nobody will have it deducted any more. It cannot be undone.</span></div>
      <div class="kform" style="grid-template-columns: 1fr; margin-top: 12px">
        <div class="kf"><label for="cl-why">Reason*</label><textarea id="cl-why" v-model="text" class="inp ta" rows="2" :maxlength="ADV_REASON_MAX" /></div>
        <div class="kf"><label for="cl-t">Type CLEAR to confirm</label><input id="cl-t" v-model="word" class="inp" placeholder="CLEAR" /></div>
      </div>
      <div v-if="err" class="se-err" role="alert" data-testid="dlg-error">{{ err }}</div>
      <template #footer><button class="btn out" type="button" data-close @click="dlg = ''">Cancel</button><button class="btn pri" type="button" data-testid="clear-go" :disabled="as.busy || word.trim() !== 'CLEAR'" style="background: var(--r-fg)" @click="doClear">Clear active advances</button></template>
    </Dialog>
  </div>
</template>
<style scoped>
.adv-dec { margin-top: 4px; padding-top: 12px; border-top: 1px solid var(--border) }
.adv-dec .lbl { font-size: 13px; color: var(--text2) }
</style>
