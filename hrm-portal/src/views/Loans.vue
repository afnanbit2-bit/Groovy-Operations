<script setup lang="ts">
// Loans (mock `loans`): four tiles, tabs, a card per loan (Approve / Reject / Pause / Resume / Edit / Remove / payment history), New Loan with the calculated plan and reasons, and the grade limits table.
// The limits are the main app's own (P1-P5 table, 30 day cool-off, staff discount ladder: logic/ppol.ts). Owners and Mustafa start a loan and approve a pending one (21 Dec 2026); only owners reject, remove, override eligibility and approve on the spot.
// Writes run only with VITE_LOANS_WRITE (default ON, =off turns it off). See stores/loans.ts.
import { computed, onMounted, ref } from 'vue'
import Dialog from '@/components/Dialog.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import PageActions from '@/components/PageActions.vue'
import { whyOff } from '@/data/offReasons'
import PAvatar from '@/components/PAvatar.vue'
import GradeBadge from '@/components/GradeBadge.vue'
import LoanMonthsSlider from '@/components/LoanMonthsSlider.vue'
import LoansSelf from '@/components/LoansSelf.vue'
import { useLoansStore, isCalculated, loanMonths, type LoanRow } from '@/stores/loans'
import { useEmployeesStore } from '@/stores/employees'
import { useActor } from '@/stores/p6'
import { useToast } from '@/composables'
import { pkr } from '@/logic/payslip'
import { isActiveEmployee } from '@/logic/active'
import LoaderLogo from '@/components/LoaderLogo.vue'
import { NOTE_MAX, rupees, type LoanWish } from '@/logic/workerRequests'

const ls = useLoansStore()
const es = useEmployeesStore()
const who = useActor()
const toast = useToast()
const tab = ref<'active' | 'pending' | 'completed' | 'paused' | 'removed' | 'all'>('active')
const dlg = ref<'' | 'new' | 'edit' | 'reject' | 'remove' | 'approve' | 'decide'>('')
const target = ref('')
const text = ref('')
const err = ref('')
const open = ref<Record<string, boolean>>({})
const nf = ref({ employeeId: '', amount: '', months: '', installment: '', balance: '', reason: '', note: '', override: '' })
onMounted(() => { if (who.isStaff.value) void ls.load().then(() => { if (ls.canDecide) void ls.loadWishes() }) })

// ---- Requests from workers: the strip above the tabs, and the Decide dialog ----
const WISH_MONTHS = [3, 4, 5, 6, 9]
const dc = ref({ amount: '', months: 6, note: '', override: '', declining: false })
const wishCur = computed<LoanWish | null>(() => ls.wishRows.find((r) => r._id === target.value) || null)
const dPlan = computed(() => (dlg.value === 'decide' && wishCur.value ? ls.preview(wishCur.value.employeeId, dc.value.amount.replace(/[\s,]/g, ''), dc.value.months) : null))
const dEach = computed(() => { const n = Number(dc.value.amount.replace(/[\s,]/g, '')); return Number.isInteger(n) && n > 0 ? Math.ceil(n / dc.value.months) : null })
const dGo = computed(() => ls.busy || !!dPlan.value?.plan.problems.length || (ls.isOwner && !!dPlan.value?.plan.reasons.length && !dc.value.override.trim()))
function decide(w: LoanWish) {
  target.value = w._id
  err.value = ''
  dc.value = { amount: w.wishAmount > 0 ? String(w.wishAmount) : '', months: 6, note: '', override: '', declining: false }
  dlg.value = 'decide'
}
async function decideGo() {
  err.value = ''
  await run(ls.decideWish(target.value, { amount: dc.value.amount, months: dc.value.months, note: dc.value.note, override: dc.value.override }))
}
async function declineGo() {
  err.value = ''
  if (!dc.value.declining) { dc.value.declining = true; return }
  await run(ls.declineWish(target.value, dc.value.note))
}

const THEME: Record<string, [string, string]> = { active: ['Active', 'green'], pending: ['Pending', 'amber'], completed: ['Completed', 'gray'], paused: ['Paused', 'violet'], rejected: ['Rejected', 'red'], removed: ['Removed', 'gray'] }
const count = (s: string) => ls.rows.filter((l) => l.status === s).length
const list = computed(() => ls.rows.filter((l) => (tab.value === 'all' ? l.status !== 'removed' : l.status === tab.value)))
const cur = computed(() => ls.rows.find((l) => l._id === target.value) || null)
const people = computed(() => es.rows.filter(isActiveEmployee).sort((a, b) => String(a.name).localeCompare(String(b.name))))
/** Edit reuses the New Loan form. `figures` = a pending calculated request, whose amount and months may still change (the loan itself is left out of the person's other loans). */
const editTerms = computed(() => dlg.value === 'edit' && !!cur.value && ls.editKind(cur.value) === 'terms')
const editFigures = computed(() => dlg.value === 'edit' && !!cur.value && ls.editKind(cur.value) === 'figures')
const plan = computed(() => ((dlg.value === 'new' || editFigures.value) && nf.value.employeeId ? ls.preview(nf.value.employeeId, nf.value.amount, nf.value.months || null, dlg.value === 'edit' ? target.value : '') : null))
// Owners: a soft block (not eligible) keeps Approve loan disabled until an override reason is typed; a hard block always disables it.
const goDisabled = computed(() => {
  const p = plan.value?.plan
  if (ls.busy || p?.problems.length) return true
  if (dlg.value === 'edit') return false
  return ls.isOwner && !!p?.reasons.length && !nf.value.override.trim()
})
const pct = (l: LoanRow) => (loanMonths(l) ? Math.min(100, Math.round(((l.paymentHistory || []).length / loanMonths(l)) * 100)) : 0)
const limits = computed(() => ['P1', 'P2', 'P3', 'P4', 'P5'].map((g) => ({ g, row: (ls.pol.loanTable as Record<string, any>)[g] || {}, disc: (ls.pol.discountLadder as Record<string, number>)?.[g] })))
const kind = (l: LoanRow) => (isCalculated(l) ? 'calculated loan' : 'legacy loan')
const hist = (l: LoanRow) => (l.paymentHistory || []).map((h) => ({ period: h.month || h.date || '', ded: pkr(h.amount ?? h.deducted ?? 0), rem: pkr(h.remaining ?? h.remainingBalance ?? 0) }))

function show(d: typeof dlg.value, id = '') {
  target.value = id
  text.value = ''
  err.value = ''
  if (d === 'new') nf.value = { employeeId: people.value[0]?._id || '', amount: '', months: '', installment: '', balance: '', reason: '', note: '', override: '' }
  if (d === 'edit') { const l = ls.rows.find((x) => x._id === id); nf.value = { employeeId: l?.employeeId || '', amount: String(l?.principal ?? ''), months: String(l?.calcMonths ?? ''), installment: String(l?.monthlyDeduction ?? ''), balance: String(l?.remainingBalance ?? ''), reason: l?.reason || '', note: (l?.status === 'pending' ? l?.requestNote : l?.notes) || '', override: '' } }
  dlg.value = d
}
/** the refusals an override reason cannot fix (the loan itself changed or cannot be approved): no override box, only Close */
const approveFinal = computed(() => !ls.isOwner || /legacy|moved|not pending|no longer|changed/i.test(err.value))
async function run(p: Promise<{ ok: boolean; message: string }>) {
  const r = await p
  if (r.ok) {
    toast(r.message)
    dlg.value = ''
  } else err.value = r.message
}
async function submitNew() {
  err.value = ''
  if (dlg.value === 'edit') return run(ls.edit(target.value, { amount: nf.value.amount, months: nf.value.months || null, installment: nf.value.installment, balance: nf.value.balance, reason: nf.value.reason, note: nf.value.note }))
  const p = plan.value?.plan
  const base = { employeeId: nf.value.employeeId, amount: nf.value.amount, months: nf.value.months || null, reason: nf.value.reason }
  if (ls.isOwner) {
    await run(ls.approve({ ...base, expect: p ? { installment: p.installment, total: p.total, months: p.months, grade: p.grade } : null, override: nf.value.override }))
  } else {
    await run(ls.request({ ...base, note: nf.value.note }))
  }
}
async function pause(l: LoanRow, p: boolean) {
  toast((await ls.pauseResume(l._id, p)).message)
}
async function approve(l: LoanRow) {
  const r = await ls.approve({ loanId: l._id, override: '' })
  if (r.ok) toast(r.message)
  else {
    target.value = l._id
    text.value = ''
    err.value = r.message
    dlg.value = 'approve'
  }
}
</script>

<template>
  <LoansSelf v-if="!who.isStaff.value" />
  <div v-else class="pgw" data-testid="loans">
    <PageActions><button v-if="ls.status === 'ready' && ls.canRequest" class="btn pri" type="button" data-testid="new-loan" :title="whyOff({ off: !ls.writeOn })" @click="show('new')">New Loan</button></PageActions>
    <LoaderLogo v-if="ls.status === 'idle' || ls.status === 'loading'" label="Loading loans" />
    <NeedsRules v-else-if="ls.status === 'denied'" title="This login cannot read loans" text="The rules let owners and managers read loans. Ask an owner to check your access." />
    <div v-else-if="ls.status === 'error'" class="bn red" role="alert"><span>Could not load the loans. Check your connection and try again.</span></div>
    <template v-else>
      <div class="kgrid" data-testid="stats">
        <div class="kstat"><span class="l">Active Loans</span><span class="v">{{ ls.active.length }}</span><span class="s">Being deducted now</span></div>
        <div class="kstat"><span class="l">Total Outstanding</span><span class="v" data-testid="outstanding">{{ pkr(ls.outstanding) }}</span><span class="s">Active and paused</span></div>
        <div class="kstat"><span class="l">Cleared YTD</span><span class="v">{{ pkr(ls.clearedYtd) }}</span><span class="s">Paid in full this year</span></div>
        <div class="kstat"><span class="l">Completing This Month</span><span class="v">{{ ls.completingThisMonth }}</span><span class="s">Last installment this month</span></div>
      </div>
      <section v-if="ls.canDecide && ls.wishStatus === 'ready' && ls.wishes.length" class="wq-strip" data-testid="wish-strip">
        <div class="hd"><b>Requests from workers</b><span class="sp" /><span class="pill gray" data-testid="wish-count">{{ ls.wishes.length }} waiting</span></div>
        <div v-for="w in ls.wishes" :key="w._id" class="wq-qrow" :data-wish="w._id">
          <span class="who">{{ w.employeeName }}</span><span class="why">{{ w.reason }}</span>
          <span class="wish"><template v-if="w.wishAmount > 0">Wish <b>{{ rupees(w.wishAmount) }}</b></template><template v-else>No amount given</template></span>
          <button class="btn pri sm" type="button" data-act="decide" :disabled="ls.busy" @click="decide(w)">Decide</button>
        </div>
      </section>
      <div class="tabs" role="tablist">
        <button v-for="t in ([['active', 'Active'], ['pending', 'Pending'], ['completed', 'Completed'], ['paused', 'Paused'], ['removed', 'Removed'], ['all', 'All']] as const)" :key="t[0]" class="tab" :class="{ on: tab === t[0] }" role="tab" type="button" :data-tab="t[0]" :aria-selected="tab === t[0]" @click="tab = t[0]">{{ t[1] }}<span class="tc">{{ t[0] === 'all' ? ls.rows.filter((l) => l.status !== 'removed').length : count(t[0]) }}</span></button>
      </div>
      <div class="sc-list" data-testid="loan-list">
        <article v-for="l in list" :key="l._id" class="sc-ac" :data-loan="l._id">
          <div class="h"><PAvatar :name="l.employeeName || '?'" :size="28" /><b>{{ l.employeeName }}</b><span class="pill" :class="isCalculated(l) ? 'blue' : 'gray'">{{ kind(l) }}</span><span class="sp" /><span class="pill" :class="(THEME[l.status] || ['', 'gray'])[1]">{{ (THEME[l.status] || [l.status])[0] }}</span></div>
          <div><span class="muted" style="font-size: 11px; letter-spacing: 0.1em; font-weight: 700">{{ l.status === 'pending' ? 'TO REPAY' : 'REMAINING' }}</span><div class="sc-big">{{ pkr(l.status === 'pending' ? l.totalAmount || 0 : ls.left(l)) }}</div></div>
          <div v-if="loanMonths(l)" class="prog" role="progressbar" :aria-valuenow="pct(l)" aria-valuemin="0" aria-valuemax="100"><i :style="{ width: pct(l) + '%' }" /></div>
          <div class="sc-g2">
            <span><small>Progress</small>{{ (l.paymentHistory || []).length }} of {{ loanMonths(l) || '-' }} months</span>
            <span><small>Monthly deduction</small>{{ pkr(l.monthlyDeduction || 0) }}</span>
            <span><small>Start</small>{{ l.startMonth || 'On approval' }}</span>
            <span><small>End</small>{{ l.endMonth || 'On approval' }}</span>
          </div>
          <p v-if="l.reason" data-testid="loan-reason">Reason: {{ l.reason }}</p>
          <p v-if="l.notes" data-testid="loan-notes">Notes: {{ l.notes }}</p>
          <p v-if="l.editedByName" class="muted" style="font-size: 12.5px" data-testid="loan-edited">Edited by {{ l.editedByName }}</p>
          <p v-if="l.rejectReason">Rejected: {{ l.rejectReason }}</p>
          <p v-if="l.removeReason">Removed ({{ l.removedFromStatus }}): {{ l.removeReason }}</p>
          <p v-if="l.override" data-testid="override-note">Approved with an override by {{ l.override.byName }}: {{ l.override.reason }}</p>
          <p v-if="l.status === 'pending' && l.eligibility && !l.eligibility.ok" class="bn amber" style="margin: 0"><span>Not eligible: {{ l.eligibility.reasons.map((r) => r.text).join(' ') }}<template v-if="l.requestNote"> Note: {{ l.requestNote }}</template></span></p>
          <p v-if="l.requestedByName && l.status === 'pending'" class="muted" style="font-size: 12.5px">Sent by {{ l.requestedByName }} for approval.</p>
          <div class="f">
            <button class="btn out sm" type="button" data-act="history" @click="open[l._id] = !open[l._id]">View Payment History</button>
            <template v-if="l.status === 'pending'">
              <template v-if="ls.canRequest"><button class="btn pri sm" type="button" data-act="approve" :disabled="ls.busy" :title="whyOff({ off: !ls.writeOn })" @click="approve(l)">Approve loan</button><button v-if="ls.isOwner" class="btn out sm" type="button" data-act="reject" :title="whyOff({ off: !ls.writeOn })" style="color: var(--r-fg)" @click="show('reject', l._id)">Reject</button></template>
              <span v-else class="muted" style="font-size: 12.5px">Waiting for an owner or Mustafa</span>
            </template>
            <button v-if="ls.canRequest && l.status === 'active'" class="btn out sm" type="button" data-act="pause" :disabled="ls.busy" :title="whyOff({ off: !ls.writeOn })" @click="pause(l, true)">Pause</button>
            <button v-if="ls.canRequest && l.status === 'paused'" class="btn out sm" type="button" data-act="resume" :disabled="ls.busy" :title="whyOff({ off: !ls.writeOn })" @click="pause(l, false)">Resume</button>
            <button v-if="ls.canRequest && ls.editKind(l)" class="btn out sm" type="button" data-act="edit" :disabled="ls.busy" :title="whyOff({ off: !ls.writeOn })" @click="show('edit', l._id)">Edit</button>
            <button v-if="ls.isOwner && l.status !== 'pending' && l.status !== 'removed' && l.status !== 'rejected'" class="btn out sm" type="button" data-act="remove" :title="whyOff({ off: !ls.writeOn })" style="color: var(--r-fg)" @click="show('remove', l._id)">Remove Loan</button>
          </div>
          <div v-if="open[l._id]" class="tw"><table class="kt" style="min-width: 360px"><thead><tr><th scope="col">Period</th><th scope="col" style="text-align: right">Deducted</th><th scope="col" style="text-align: right">Remaining</th></tr></thead><tbody><tr v-for="(h, i) in hist(l)" :key="i"><td>{{ h.period }}</td><td style="text-align: right">{{ h.ded }}</td><td style="text-align: right">{{ h.rem }}</td></tr><tr v-if="!hist(l).length"><td colspan="3" class="muted">No deductions yet.</td></tr></tbody></table></div>
        </article>
        <section v-if="!list.length" class="kcard"><div class="kcb"><div class="emp"><b>No loans here</b><p>Nothing in this tab.</p></div></div></section>
      </div>
      <section class="kcard" data-testid="limits">
        <div class="kch"><b>Grade limits</b></div>
        <div class="kcb">
          <p class="muted" style="margin: 0 0 8px; font-size: 12.5px">One active loan at a time. {{ ls.pol.loanRules.coolOffDays }} day cool-off after a loan is cleared. {{ ls.pol.loanRules.interestPct }}% interest. These are the policy figures; they are changed in GRVY Ops, Policy Engine.</p>
          <div class="tw"><table class="kt" style="min-width: 560px"><thead><tr><th scope="col">Grade</th><th scope="col" style="text-align: right">Most it can borrow</th><th scope="col" style="text-align: right">Longest term</th><th scope="col" style="text-align: right">Installment cap</th><th scope="col" style="text-align: right">Service needed</th><th scope="col" style="text-align: right">Staff discount</th></tr></thead><tbody>
            <tr v-for="r in limits" :key="r.g"><td><GradeBadge :grade="r.g" :size="20" /> {{ r.g }}</td><td style="text-align: right">{{ r.row.maxMultiple }} x basic</td><td style="text-align: right">{{ r.row.maxMonths }} months</td><td style="text-align: right">{{ r.row.maxInstallmentPct }}% of basic</td><td style="text-align: right">{{ r.row.minServiceMonths }} months</td><td style="text-align: right">{{ r.disc == null ? '-' : r.disc + '%' }}</td></tr>
          </tbody></table></div>
        </div>
      </section>
    </template>

    <Dialog v-if="dlg === 'new' || dlg === 'edit'" :title="dlg === 'edit' ? 'Edit loan' : 'New Loan'" @close="dlg = ''">
      <p v-if="dlg === 'edit'" class="muted" style="margin: 0 0 10px; font-size: 13px" data-testid="edit-hint">{{ editFigures ? 'Not approved yet: the amount and months can change, and the plan is worked out again. An owner still approves it.' : editTerms ? 'Past payments and the original amount stay as they are. You can change the installment, the total months and what is still owed, going forward. Each change is logged.' : 'The amount, installment, months and payment history are locked. Only the reason and the notes can change.' }}</p>
      <div class="kform" data-testid="loan-form">
        <div class="kf"><label for="nl-emp">Employee*</label><select v-if="dlg === 'new'" id="nl-emp" v-model="nf.employeeId" class="inp"><option v-for="e in people" :key="e._id" :value="e._id">{{ e.name }}</option></select><input v-else id="nl-emp" class="inp" :value="cur?.employeeName" disabled /></div>
        <template v-if="dlg === 'new' || editFigures">
          <div class="kf"><label for="nl-amt">Amount*</label><input id="nl-amt" v-model="nf.amount" class="inp" inputmode="numeric" placeholder="PKR" /></div>
          <LoanMonthsSlider v-model:months="nf.months" :plan="plan ? plan.plan : null" />
        </template>
        <template v-if="editTerms">
          <div class="kf"><label for="nl-inst">Installment per month*</label><input id="nl-inst" v-model="nf.installment" class="inp" inputmode="numeric" placeholder="PKR" data-testid="edit-installment" /></div>
          <div v-if="cur && isCalculated(cur)" class="kf"><label for="nl-mon">Total months*</label><input id="nl-mon" v-model="nf.months" class="inp" inputmode="numeric" data-testid="edit-months" /></div>
          <div class="kf"><label for="nl-bal">Still owed* (loan total {{ pkr(cur?.totalAmount ?? 0) }})</label><input id="nl-bal" v-model="nf.balance" class="inp" inputmode="numeric" placeholder="PKR" data-testid="edit-balance" /></div>
        </template>
        <div class="kf rc-full"><label for="nl-why">Reason</label><input id="nl-why" v-model="nf.reason" class="inp" maxlength="300" /></div>
      </div>
      <div v-if="plan" class="sc-panel" style="margin-top: 12px" data-testid="loan-plan">
        <div class="r"><span>Grade</span><span>{{ plan.plan.grade || 'Not set' }}</span></div>
        <div class="r"><span>Most this grade can borrow</span><span>{{ plan.plan.limits?.ok ? pkr(plan.plan.limits.maxAmount) : '-' }}</span></div>
        <div class="r"><span>Installment</span><span>{{ plan.plan.installment == null ? '-' : pkr(plan.plan.installment) }} for {{ plan.plan.months ?? '-' }} months</span></div>
        <div class="r"><span>Total to repay</span><span>{{ plan.plan.total == null ? '-' : pkr(plan.plan.total) }}</span></div>
        <div v-if="plan.plan.problems.length" class="bn red" role="alert" data-testid="loan-problems"><span>{{ plan.plan.problems.map((p: any) => p.text).join(' ') }}</span></div>
        <div v-else-if="plan.plan.reasons.length" class="bn amber" role="status" data-testid="loan-reasons"><span><b>Not eligible:</b> {{ plan.plan.reasons.map((r: any) => r.text).join(' ') }}</span></div>
        <div v-else class="bn green" role="status"><span>Eligible.</span></div>
      </div>
      <div class="kform" style="grid-template-columns: 1fr; margin-top: 12px">
        <div v-if="ls.isOwner && dlg === 'new'" class="kf"><label for="nl-ov">Override reason (owners only, needed when not eligible)</label><input id="nl-ov" v-model="nf.override" class="inp" maxlength="300" data-testid="override" /></div>
        <div v-else class="kf"><label for="nl-note">{{ dlg === 'edit' && cur?.status !== 'pending' ? 'Notes' : 'Note for the owner (needed when not eligible)' }}</label><input id="nl-note" v-model="nf.note" class="inp" maxlength="300" data-testid="req-note" /></div>
      </div>
      <div v-if="err" class="se-err" role="alert" data-testid="dlg-error">{{ err }}</div>
      <template #footer><button class="btn out" type="button" data-close @click="dlg = ''">Cancel</button><button class="btn pri" type="button" data-testid="loan-go" :disabled="goDisabled" :title="whyOff({ off: !ls.writeOn })" @click="submitNew">{{ dlg === 'edit' ? 'Save changes' : ls.isOwner ? 'Approve loan' : 'Send to an owner for approval' }}</button></template>
    </Dialog>
    <Dialog v-if="dlg === 'decide' && wishCur" :title="'Loan request, ' + wishCur.employeeName" @close="dlg = ''">
      <div class="wq-form" data-testid="decide-form">
        <div class="kf"><span class="lbl">Their reason</span><div class="wq-read" data-testid="decide-reason">{{ wishCur.reason }}<br /><span class="muted">{{ wishCur.wishAmount > 0 ? 'They asked for ' + rupees(wishCur.wishAmount) + ' (a wish)' : 'No amount given' }}</span></div></div>
        <div class="kf"><label for="dc-amt">Amount to lend</label><div class="wq-pre"><span>Rs</span><input id="dc-amt" v-model="dc.amount" class="inp" inputmode="numeric" data-testid="decide-amount" /></div></div>
        <div class="kf"><span id="dc-mo" class="lbl">Months</span><div class="wq-chips" role="group" aria-labelledby="dc-mo"><button v-for="m in WISH_MONTHS" :key="m" type="button" class="wq-chip" :aria-pressed="dc.months === m" :data-m="m" @click="dc.months = m">{{ m }}</button></div></div>
        <div v-if="dEach" class="sc-panel" data-testid="decide-preview">
          <div class="r"><span>Each month</span><b>{{ rupees(dEach) }} for {{ dc.months }} months</b></div>
          <div v-if="dPlan" class="r"><span>Total to repay</span><b>{{ dPlan.plan.total == null ? '-' : rupees(dPlan.plan.total) }}</b></div>
          <p v-if="dPlan" class="muted" style="margin: 6px 0 0; font-size: 12.5px" data-testid="decide-staffinfo">Staff only: grade {{ dPlan.plan.grade || 'not set' }}<template v-if="dPlan.plan.limits?.ok">, most this grade can borrow {{ rupees(dPlan.plan.limits.maxAmount) }}</template>.
            <template v-if="dPlan.plan.problems.length"><b style="color: var(--r-fg)"> {{ dPlan.plan.problems.map((p: any) => p.text).join(' ') }}</b></template>
            <template v-else-if="dPlan.plan.reasons.length"><b> Not eligible: {{ dPlan.plan.reasons.map((r: any) => r.text).join(' ') }}</b></template>
            <template v-else> Eligible.</template></p>
        </div>
        <div v-if="ls.isOwner && dPlan && !dPlan.plan.problems.length && dPlan.plan.reasons.length" class="kf"><label for="dc-ov">Override reason (owners only, needed when not eligible)</label><input id="dc-ov" v-model="dc.override" class="inp" maxlength="300" data-testid="decide-override" /></div>
        <div class="kf"><label for="dc-note">{{ dc.declining ? 'Why is it not approved?' : 'Note for the worker' }} <span class="muted">{{ dc.declining ? 'needed' : 'optional when approving' }}</span></label>
          <textarea v-if="dc.declining" id="dc-note" v-model="dc.note" class="inp ta" :class="{ bad: !!err }" rows="3" :maxlength="NOTE_MAX" placeholder="The worker will read this" data-testid="decide-note" />
          <input v-else id="dc-note" v-model="dc.note" class="inp" :maxlength="NOTE_MAX" placeholder="Shown to the worker on their Loans screen" data-testid="decide-note" /></div>
      </div>
      <div v-if="err" class="se-err" role="alert" data-testid="dlg-error">{{ err }}</div>
      <template #footer><button class="btn out" type="button" data-testid="decide-decline" :disabled="ls.busy" @click="declineGo">{{ dc.declining ? 'Confirm decline' : 'Decline' }}</button><button class="btn pri" type="button" data-testid="decide-go" :disabled="dGo" @click="decideGo">Approve loan</button></template>
    </Dialog>
    <Dialog v-if="dlg === 'approve'" title="Approve loan" @close="dlg = ''">
      <p class="muted" style="margin: 0 0 8px; font-size: 13px">{{ cur?.employeeName }}</p>
      <div class="bn amber" role="alert"><span>{{ err }}</span></div>
      <div v-if="!approveFinal" class="kform" style="grid-template-columns: 1fr; margin-top: 10px"><div class="kf"><label for="ap-ov">Override reason (owners only)</label><input id="ap-ov" v-model="text" class="inp" maxlength="300" data-testid="approve-override" /></div></div>
      <template #footer><button class="btn out" type="button" data-close @click="dlg = ''">Close</button><button v-if="!approveFinal" class="btn pri" type="button" data-testid="approve-override-go" :disabled="ls.busy || !text.trim()" @click="run(ls.approve({ loanId: target, override: text }))">Approve with this reason</button></template>
    </Dialog>
    <Dialog v-if="dlg === 'reject' || dlg === 'remove'" :title="dlg === 'reject' ? 'Reject loan' : 'Remove loan'" @close="dlg = ''">
      <p class="muted" style="margin: 0 0 8px; font-size: 13px">{{ cur?.employeeName }}, {{ pkr(cur?.remainingBalance || cur?.totalAmount || 0) }}. {{ dlg === 'remove' ? 'The record is kept, not deleted. It stays visible under Removed with your reason.' : '' }}</p>
      <div class="kform" style="grid-template-columns: 1fr"><div class="kf"><label for="ln-why">Reason*</label><textarea id="ln-why" v-model="text" class="inp ta" rows="2" maxlength="300" /></div></div>
      <div v-if="err" class="se-err" role="alert" data-testid="dlg-error">{{ err }}</div>
      <template #footer><button class="btn out" type="button" data-close @click="dlg = ''">Cancel</button><button class="btn pri" type="button" data-testid="reason-go" :disabled="ls.busy" :title="whyOff({ off: !ls.writeOn })" style="background: var(--r-fg)" @click="run(dlg === 'reject' ? ls.reject(target, text) : ls.remove(target, text))">{{ dlg === 'reject' ? 'Reject' : 'Remove loan' }}</button></template>
    </Dialog>
  </div>
</template>
