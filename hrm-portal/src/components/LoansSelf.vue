<script setup lang="ts">
// Loans (worker). Two tabs. "My loan": the person's own loan(s), read only (status, what is left, the monthly deduction, the months left), or, until a loan exists, the latest answer from HR.
// "Ask for a loan": the worker gives a reason and an optional wish; HR decides the amount and the months (23 Dec 2026, mockup hrm/worker-request-only/index.html). One request waits at a time: while one is with
// HR the form is replaced by a plain card. A running loan does not block asking. No limit, grade or offer is ever shown. Refused or not published yet = a calm card, never a broken page.
import { computed, onMounted, ref } from 'vue'
import { useLoansStore, type LoanRow } from '@/stores/loans'
import LoaderLogo from '@/components/LoaderLogo.vue'
import { REASON_MAX, REPLY_TIME, loanCardView, rupees } from '@/logic/workerRequests'

const ls = useLoansStore()
const pkr = rupees
const tab = ref<'my' | 'ask'>('my')
const f = ref({ wish: '', reason: '' })
const bad = ref<{ reason: string; wish: string }>({ reason: '', wish: '' })
const sending = ref(false)
const err = ref('')
const sentNote = ref(false)
const justSent = ref('')
onMounted(() => void Promise.all([ls.loadMine(), ls.loadMyRequests()]))
const THEME: Record<string, [string, string]> = { active: ['Active', 'yes'], pending: ['With HR', 'hr'], completed: ['Completed', 'done'], paused: ['Paused', 'hr'], rejected: ['Not approved', 'no'] }
const rows = computed(() => ls.myRows.filter((l) => l.status !== 'pending' && l.status !== 'rejected'))
const left = (l: LoanRow) => ls.left(l)
const monthsLeft = (l: LoanRow) => ((l.monthlyDeduction || 0) > 0 && l.status !== 'completed' ? Math.ceil(left(l) / (l.monthlyDeduction as number)) : null)
const running = computed(() => rows.value.some((l) => l.status === 'active' || l.status === 'paused'))
const waiting = computed(() => ls.waitingMine)
const cards = computed(() => ls.myReqs.map((r) => ({ r, v: loanCardView(r, r._id === justSent.value) })))
const latest = computed(() => cards.value[0] || null)
const loading = computed(() => ls.myStatus === 'idle' || ls.myStatus === 'loading' || ls.reqStatus === 'idle' || ls.reqStatus === 'loading')

async function send() {
  if (sending.value) return
  err.value = ''
  bad.value = { reason: '', wish: '' }
  sending.value = true
  const r = await ls.sendRequest({ reason: f.value.reason, wish: f.value.wish })
  sending.value = false
  if (r.ok) {
    sentNote.value = true
    justSent.value = r.id || ''
    f.value = { wish: '', reason: '' }
  } else if (r.field) bad.value[r.field] = r.message
  else err.value = r.message
}
</script>

<template>
  <div class="pgw" data-testid="loans-self">
    <div class="wq-tabs" role="tablist" aria-label="Loan">
      <button role="tab" type="button" :aria-selected="tab === 'my'" data-testid="tab-my" @click="tab = 'my'">My loan</button>
      <button role="tab" type="button" :aria-selected="tab === 'ask'" data-testid="tab-ask" @click="tab = 'ask'">Ask for a loan</button>
    </div>

    <LoaderLogo v-if="loading" label="Loading" data-testid="loans-loading" />
    <div v-else-if="ls.myStatus === 'denied' || ls.myStatus === 'error' || ls.reqStatus === 'denied' || ls.reqStatus === 'error'" class="wq-empty" style="margin-top: 14px" data-testid="loans-denied"><b>Your loan cannot be shown right now</b>Try again in a moment. If it keeps happening, tell HR.</div>

    <template v-else-if="tab === 'my'">
      <div class="wq-list" style="margin-top: 14px" data-testid="my-loans">
        <article v-for="l in rows" :key="l._id" class="wq-card" :data-loan="l._id">
          <div class="hd"><span class="big">{{ l.status === 'completed' ? 'Loan cleared' : 'Loan running' }}</span><span class="sp" /><span class="wq-pill" :class="(THEME[l.status] || ['', 'hr'])[1]" data-testid="my-loan-status">{{ (THEME[l.status] || [l.status])[0] }}</span></div>
          <div class="kv"><span>Left to repay</span><b data-testid="my-loan-left">{{ pkr(left(l)) }}</b></div>
          <div class="kv nb"><span>Taken from your pay</span><b data-testid="my-loan-monthly">{{ (l.monthlyDeduction || 0) > 0 ? pkr(l.monthlyDeduction || 0) + ' a month' : 'Not fixed yet' }}<template v-if="monthsLeft(l)">, {{ monthsLeft(l) }} {{ monthsLeft(l) === 1 ? 'month' : 'months' }} left</template></b></div>
        </article>
        <article v-if="!rows.length && latest" class="wq-card" data-testid="my-loan-request">
          <div class="hd"><span class="big">{{ latest.v.big }}</span><span class="sp" /><span class="wq-pill" :class="latest.v.tone" data-testid="my-loan-status">{{ latest.v.pill }}</span></div>
          <p>{{ latest.r.reason }}</p>
          <div v-for="(r, i) in latest.v.rows" :key="i" class="kv"><span>{{ r[0] }}</span><span>{{ r[1] }}</span></div>
          <div v-if="latest.v.takenText" class="kv nb"><span>Taken from your pay</span><b>{{ latest.v.takenText }}</b></div>
          <div v-if="latest.v.note" class="note"><small>Note from HR</small>{{ latest.v.note }}</div>
        </article>
        <div v-if="!rows.length && !latest" class="wq-empty" data-testid="my-loan-none"><b>No loan</b>You have no loan right now.<div style="margin-top: 10px"><button class="btn pri" type="button" data-testid="empty-ask" @click="tab = 'ask'">Ask HR for a loan</button></div></div>
        <div v-else class="wq-card"><b style="font-size: 14px">Ask for another loan</b><p>Open the Ask for a loan tab when you need one. HR decides every time.</p></div>
      </div>
    </template>

    <template v-else>
      <div class="wq-two" style="margin-top: 14px">
        <div class="wq-form">
          <div v-if="sentNote" class="wq-toast" role="status" data-testid="loan-sent-note">Request sent to HR. You will see the answer here.</div>
          <section v-if="waiting" class="kcard" role="status" data-testid="loan-pending">
            <div class="kch"><b>Your request is with HR</b></div>
            <div class="kcb"><p class="wq-hint" style="margin: 0">{{ sentNote ? 'HR decides the amount and the months. You cannot send a second loan request while this one is waiting.' : 'You already have a loan request waiting, so the form is closed. HR decides the amount and the months. You will see the answer here.' }}</p></div>
          </section>
          <section v-else class="kcard" aria-label="Ask for a loan" data-testid="loan-apply">
            <div class="kch"><b>Ask HR for a loan</b></div>
            <div class="kcb">
              <ol class="wq-how">
                <li><i>1</i><span>Tell HR why you need the loan.</span></li>
                <li><i>2</i><span><b>HR decides the amount and the number of months.</b> A fixed amount is then taken from your pay each month.</span></li>
                <li><i>3</i><span>You will see the answer here. A loan usually takes {{ REPLY_TIME }}.</span></li>
              </ol>
              <div v-if="running" class="wq-rule" style="margin-top: 12px" data-testid="loan-running-note">You have a loan running. You can still ask. HR will tell you if a second one is possible.</div>
              <form class="wq-form" style="margin-top: 14px" novalidate @submit.prevent="send">
                <div class="kf">
                  <label for="ls-why">Why do you need it?</label>
                  <textarea id="ls-why" v-model="f.reason" class="inp ta" :class="{ bad: !!bad.reason }" rows="3" :maxlength="REASON_MAX" placeholder="A short reason, at least 5 characters" data-testid="loan-reason" :aria-invalid="!!bad.reason" />
                  <span v-if="bad.reason" class="wq-hint bad" data-testid="loan-reason-err">{{ bad.reason }}</span>
                </div>
                <div class="kf">
                  <label for="ls-amt">Amount you have in mind<span class="opt">optional</span></label>
                  <div class="wq-pre"><span>Rs</span><input id="ls-amt" v-model="f.wish" class="inp" :class="{ bad: !!bad.wish }" inputmode="numeric" autocomplete="off" placeholder="For example 40,000" data-testid="loan-wish" :aria-invalid="!!bad.wish" /></div>
                  <span v-if="bad.wish" class="wq-hint bad" data-testid="loan-wish-err">{{ bad.wish }}</span>
                  <span v-else class="wq-hint">This is only a wish. HR decides the amount and the months, and may decide differently.</span>
                </div>
                <div v-if="err" class="wq-warn" role="alert" data-testid="loan-err"><b>Not sent.</b> {{ err }}</div>
                <button class="btn pri wq-full" type="submit" :disabled="sending" data-testid="loan-send">Send request to HR</button>
                <span class="wq-hint">Sending a request does not approve it.</span>
              </form>
            </div>
          </section>
        </div>
        <div class="wq-list">
          <h3>My loan requests</h3>
          <article v-for="c in cards" :key="c.r._id" class="wq-card" :data-req="c.r._id">
            <div class="hd"><span class="big">{{ c.v.big }}</span><span class="sp" /><span class="wq-pill" :class="c.v.tone" data-testid="req-status">{{ c.v.pill }}</span></div>
            <p>{{ c.r.reason }}</p>
            <div v-for="(r, i) in c.v.rows" :key="i" class="kv"><span>{{ r[0] }}</span><span>{{ r[1] }}</span></div>
            <div v-if="c.v.takenText" class="kv nb"><span>Taken from your pay</span><b>{{ c.v.takenText }}</b></div>
            <div v-if="c.v.note" class="note"><small>Note from HR</small>{{ c.v.note }}</div>
          </article>
          <div v-if="!cards.length" class="wq-empty" data-testid="req-empty"><b>Nothing sent yet</b>When you send a request, you will see where it stands here.</div>
        </div>
      </div>
    </template>
  </div>
</template>
