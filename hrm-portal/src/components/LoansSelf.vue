<script setup lang="ts">
// My loan (worker). Two tabs. "My loan": the person's own loan(s), read only: status, what is left, the monthly deduction and the months left. "Apply for loan": ONE figure ("You can ask for Rs X"),
// the months to pay it back over, what comes off the pay each month, a reason and Send. The figure and the months come from the person's own loan_limits document (logic/loanOffer.ts); nothing about how they
// are worked out is shown, and a person who cannot borrow right now sees "No loan available right now" with no reason. A request already waiting shows as pending, with Cancel request. The query is the store layer's own-records plan (employeeId == this person); the rules patch
// (worker-read-rules) is what lets a login read its own loans. Refused or not published yet = a calm card, never a broken page.
import { computed, onMounted, ref, watch } from 'vue'
import NeedsRules from '@/components/NeedsRules.vue'
import { useLoansStore, loanMonths, type LoanRow } from '@/stores/loans'
import { reasonOk, REASON_MIN } from '@/logic/loanOffer'
import { PLN_REASON_MAX } from '@/logic/loans'
import LoaderLogo from '@/components/LoaderLogo.vue'

const ls = useLoansStore()
/** Rs 12,000: the form the approved mockup uses on this screen. */
const pkr = (n: number) => 'Rs ' + Math.round(n).toLocaleString('en-US')
const tab = ref<'my' | 'apply'>('my')
const months = ref(0)
const reason = ref('')
const sending = ref(false)
const err = ref('')
const sent = ref(false)
const cancelling = ref(false)
onMounted(() => void Promise.all([ls.loadMine(), ls.loadOffer()]))
const THEME: Record<string, [string, string]> = { active: ['Active', 'green'], pending: ['Waiting for approval', 'amber'], completed: ['Completed', 'gray'], paused: ['Paused', 'violet'], rejected: ['Not approved', 'red'] }
const rows = computed(() => ls.myRows)
const left = (l: LoanRow) => ls.left(l)
const monthsLeft = (l: LoanRow) => ((l.monthlyDeduction || 0) > 0 && l.status !== 'completed' && l.status !== 'pending' && l.status !== 'rejected' ? Math.ceil(left(l) / (l.monthlyDeduction as number)) : null)
const done = (l: LoanRow) => (l.paymentHistory || []).length

const offer = computed(() => ls.offer)
const req = computed(() => ls.myRequest)
const waiting = computed(() => (req.value && req.value.status === 'pending' ? req.value : null))
const notApproved = computed(() => (req.value && req.value.status === 'rejected' ? req.value : null))
const cut = computed(() => (months.value ? ls.monthlyCut(months.value) : null))
const reasonReady = computed(() => reasonOk(reason.value))
const loadingOffer = computed(() => ls.offerStatus === 'idle' || ls.offerStatus === 'loading')
// the start: 6 months when it is on offer, else the nearest month that is
watch(offer, (o) => { if (o && !o.months.includes(months.value)) months.value = o.months.reduce((a, b) => (Math.abs(b - 6) < Math.abs(a - 6) ? b : a), o.months[0]) }, { immediate: true })
async function send() {
  if (sending.value || !offer.value || !reasonReady.value) return
  err.value = ''
  sending.value = true
  const r = await ls.requestMine({ months: months.value, reason: reason.value })
  sending.value = false
  if (r.ok) {
    sent.value = true
    reason.value = ''
  } else err.value = r.message
}
async function cancel() {
  if (cancelling.value) return
  err.value = ''
  cancelling.value = true
  const r = await ls.cancelMine()
  cancelling.value = false
  if (r.ok) sent.value = false
  else err.value = r.message
}
</script>

<template>
  <div class="pgw ls" data-testid="loans-self">
    <div class="ls-tabs" role="tablist" aria-label="Loan">
      <button role="tab" type="button" :aria-selected="tab === 'my'" data-testid="tab-my" @click="tab = 'my'">My loan</button>
      <button role="tab" type="button" :aria-selected="tab === 'apply'" data-testid="tab-apply" @click="tab = 'apply'">Apply for loan</button>
    </div>

    <template v-if="tab === 'my'">
      <LoaderLogo v-if="ls.myStatus === 'idle' || ls.myStatus === 'loading'" label="Loading your loan" />
      <NeedsRules v-else-if="ls.myStatus === 'denied'" title="Your loan cannot be shown here yet" text="Loans for your own login need a rules update first. Ask HR where your loan stands." />
      <div v-else-if="ls.myStatus === 'error'" class="bn red" role="alert"><span>Could not load your loan. Check your connection and try again.</span></div>
      <template v-else>
        <div v-if="sent && waiting" class="bn green" role="status" data-testid="loan-sent-note"><span><b>Your loan request is with HR.</b> HR will review it.</span></div>
        <div class="sc-list" data-testid="my-loans">
          <article v-if="waiting" class="sc-ac" data-testid="my-loan-request">
            <div class="h"><b>Loan request</b><span class="sp" /><span class="pill amber" data-testid="my-loan-status">Waiting for approval</span></div>
            <div><span class="muted" style="font-size: 11px; letter-spacing: 0.1em; font-weight: 700">REQUESTED</span><div class="sc-big">{{ pkr(waiting.totalAmount || 0) }}</div></div>
            <div class="sc-g2">
              <span><small>Monthly deduction</small><span>{{ pkr(waiting.monthlyDeduction || 0) }}</span></span>
              <span><small>Months</small><span>{{ waiting.totalMonths || '-' }}</span></span>
            </div>
          </article>
          <article v-for="l in rows" :key="l._id" class="sc-ac" :data-loan="l._id">
            <div class="h"><b>Loan</b><span class="sp" /><span class="pill" :class="(THEME[l.status] || ['', 'gray'])[1]" data-testid="my-loan-status">{{ (THEME[l.status] || [l.status])[0] }}</span></div>
            <div><span class="muted" style="font-size: 11px; letter-spacing: 0.1em; font-weight: 700">{{ l.status === 'pending' ? 'REQUESTED' : 'REMAINING' }}</span><div class="sc-big" data-testid="my-loan-left">{{ pkr(l.status === 'pending' ? l.totalAmount || 0 : left(l)) }}</div></div>
            <div class="sc-g2">
              <span><small>Monthly deduction</small><span data-testid="my-loan-monthly">{{ (l.monthlyDeduction || 0) > 0 ? pkr(l.monthlyDeduction || 0) : 'Not fixed' }}</span></span>
              <span><small>Months left</small><span data-testid="my-loan-months">{{ monthsLeft(l) ?? '-' }}</span></span>
              <span><small>Paid so far</small>{{ done(l) }}<template v-if="loanMonths(l)"> of {{ loanMonths(l) }}</template> months</span>
              <span><small>Ends</small>{{ l.endMonth || '-' }}</span>
            </div>
          </article>
          <section v-if="!rows.length && !waiting" class="kcard"><div class="kcb"><div class="emp"><b>No loan</b><p>You have no loan right now.</p><button class="btn pri" type="button" data-testid="empty-apply" @click="tab = 'apply'">Apply for loan</button></div></div></section>
        </div>
      </template>
    </template>

    <template v-else>
      <LoaderLogo v-if="loadingOffer" label="Loading" />
      <section v-else-if="waiting" class="kcard" role="status" data-testid="loan-pending">
        <div class="kcb ls-sent">
          <b style="font-size: 15px">{{ sent ? 'Request sent.' : 'Your request is waiting.' }}</b>
          <span class="muted">HR will review it.</span>
          <div class="ls-prev" data-testid="loan-pending-summary">{{ pkr(waiting.principal || 0) }} over {{ waiting.totalMonths }} {{ waiting.totalMonths === 1 ? 'month' : 'months' }}, {{ pkr(waiting.monthlyDeduction || 0) }} a month.</div>
          <div v-if="err" class="sb-errs" role="alert" data-testid="loan-err">{{ err }}</div>
          <div class="ls-acts"><button class="btn" type="button" data-testid="back-my" @click="tab = 'my'">Back to My loan</button><button class="btn" type="button" :disabled="cancelling" data-testid="loan-cancel" @click="cancel">Cancel request</button></div>
        </div>
      </section>
      <section v-else-if="!offer" class="kcard" role="status" data-testid="loan-none"><div class="kcb"><div class="emp"><b>No loan available right now</b></div></div></section>
      <section v-else class="kcard" aria-label="Apply for loan" data-testid="loan-apply">
        <form class="kcb ls-form" @submit.prevent="send">
          <div v-if="notApproved" class="bn amber" role="status" data-testid="loan-not-approved"><span><b>Your last request was not approved.</b><template v-if="notApproved.rejectReason"> {{ notApproved.rejectReason }}</template></span></div>
          <div><span class="ls-lbl">You can ask for</span><div class="ls-big" data-testid="loan-offer">{{ pkr(offer.amount) }}</div></div>
          <div class="kf">
            <span id="ls-ml" class="ls-lbl">Pay it back over</span>
            <div class="ls-chips" role="group" aria-labelledby="ls-ml" data-testid="loan-months">
              <button v-for="m in offer.months" :key="m" type="button" class="ls-chip" :aria-pressed="months === m" :data-m="m" @click="months = m">{{ m }} {{ m === 1 ? 'month' : 'months' }}<small>{{ ls.monthlyCut(m) != null ? pkr(ls.monthlyCut(m) as number) : '' }}</small></button>
            </div>
          </div>
          <div v-if="cut != null" class="ls-prev" aria-live="polite" data-testid="loan-preview"><b>{{ pkr(cut) }}</b> comes off your pay each month for {{ months }} {{ months === 1 ? 'month' : 'months' }}.</div>
          <div class="kf"><label for="ls-why">Reason</label><textarea id="ls-why" v-model="reason" class="inp ta" rows="3" :maxlength="PLN_REASON_MAX" :placeholder="`A short reason (at least ${REASON_MIN} characters)`" data-testid="loan-reason" /></div>
          <div v-if="err" class="sb-errs" role="alert" data-testid="loan-err">{{ err }}</div>
          <div class="ls-send"><span class="muted ls-need" data-testid="loan-need">{{ reasonReady ? '' : `Write a short reason (at least ${REASON_MIN} characters).` }}</span><button class="btn pri" type="submit" :disabled="!reasonReady || sending" data-testid="loan-send">Send request</button></div>
        </form>
      </section>
    </template>
  </div>
</template>

<style scoped>
.ls { display: flex; flex-direction: column; gap: 14px; max-width: 760px }
.ls-tabs { display: flex; gap: 4px; padding: 3px; background: var(--surface2); border-radius: 10px; align-self: flex-start; max-width: 100% }
.ls-tabs button { min-height: 38px; padding: 0 14px; border-radius: 8px; border: 0; background: transparent; color: var(--text2); font-size: 13px; font-weight: 500; cursor: pointer }
.ls-tabs button[aria-selected='true'] { background: var(--surface); color: var(--text); box-shadow: var(--shadow) }
.ls-tabs button:focus-visible, .ls-chip:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px }
.ls-form { display: flex; flex-direction: column; gap: 14px }
.ls-lbl { font-size: 11px; letter-spacing: 0.1em; font-weight: 700; color: var(--muted); text-transform: uppercase }
.ls-big { font-size: 26px; font-weight: 650; letter-spacing: -0.01em; line-height: 1.1 }
.ls-chips { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin-top: 6px }
.ls-chip { min-height: 52px; border-radius: 10px; border: 1px solid var(--border2); background: var(--surface); color: var(--text); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; font-weight: 600; font-size: 13px; padding: 4px; cursor: pointer }
.ls-chip small { font-weight: 400; font-size: 11.5px; color: var(--muted) }
.ls-chip[aria-pressed='true'] { background: var(--btn-bg); color: var(--btn-fg); border-color: var(--btn-bg) }
.ls-chip[aria-pressed='true'] small { color: inherit; opacity: 0.75 }
.ls-prev { padding: 12px; border-radius: 10px; background: var(--surface2); font-size: 13.5px }
.ls-send { display: flex; justify-content: space-between; gap: 10px; align-items: center; flex-wrap: wrap }
.ls-need { font-size: 12.5px; flex: 1; min-width: 0 }
.ls-sent { display: flex; flex-direction: column; gap: 8px; align-items: flex-start }
.ls-sent .ls-prev { width: 100% }
.ls-acts { display: flex; gap: 8px; flex-wrap: wrap }
@media (max-width: 520px) { .ls-tabs { align-self: stretch } .ls-tabs button { flex: 1; padding: 0 6px } .ls-chips { grid-template-columns: repeat(3, minmax(0, 1fr)) } }
</style>
