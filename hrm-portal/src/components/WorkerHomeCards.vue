<script setup lang="ts">
// The worker Home cards (mock worker-home-cards): My loan, My advances, My leave, Upcoming birthdays. Each card has its OWN load and its own states (data, empty, a muted
// "cannot read yet" line, a muted "could not load" line), so one refused or failed read never blanks the others. They load after Home has painted. Data comes from the stores
// the pages behind them already use: loans.loadMine (employeeId == this person), requests.loadAdv (own advance requests), leave.load (the leave-rules copy + own requests),
// birthdays.load (the hrm_public/birthdays copy: day and month only). The default slot is the rest of the worker Home (leave tiles, last payslip), set beside the birthdays card.
import { computed, nextTick, onMounted, ref } from 'vue'
import Icon from '@/components/Icon.vue'
import { useLoansStore } from '@/stores/loans'
import { useRequestsStore } from '@/stores/requests'
import { useLeaveStore } from '@/stores/leave'
import { useBirthdaysStore } from '@/stores/birthdays'
import { useFeature } from '@/composables'
import { advanceCard, leaveCard, loanCard, rs } from '@/logic/homeCards'
import { leaveYearWords } from '@/logic/leave'
import { upcoming } from '@/logic/birthdays'
import { todayKarachi } from '@/logic/leave'
import LoaderLogo from '@/components/LoaderLogo.vue'

const ls = useLoansStore()
const rq = useRequestsStore()
const lv = useLeaveStore()
const bs = useBirthdaysStore()
const selfOn = useFeature('selfService')
const myEmp = ref('')

onMounted(async () => {
  await nextTick()
  // after the first paint, each load on its own (a store never throws; it records denied or error)
  setTimeout(() => {
    void ls.loadMine()
    void rq.loadAdv(selfOn.value)
    void (lv.status === 'idle' ? lv.load() : Promise.resolve()).then(async () => (myEmp.value = (await lv.myEmpId()) || ''))
    void bs.load()
  }, 0)
})

const waiting = (s: string) => s === 'idle' || s === 'loading'
const loan = computed(() => (ls.myStatus === 'ready' ? loanCard(ls.myRows) : null))
const adv = computed(() => (rq.advStatus === 'ready' ? advanceCard(rq.adv) : null))
const leave = computed(() => (lv.state === 'on' && lv.status === 'ready' && myEmp.value ? leaveCard(lv.policy, lv.rows, myEmp.value, lv.year, todayKarachi(), lv.balanceFor(myEmp.value), lv.annualHeld(myEmp.value)) : null))
const leaveWaiting = computed(() => lv.status === 'idle' || lv.status === 'loading' || (lv.state === 'on' && !myEmp.value))
const bdays = computed(() => upcoming(bs.items, todayKarachi()))
const todayN = computed(() => bdays.value.filter((b) => b.today).length)
</script>

<template>
  <div data-testid="worker-new-cards">
    <div class="wh-grid3">
      <!-- My loan -->
      <section v-if="waiting(ls.myStatus)" class="kcard wh-card wh-wait" data-testid="card-loan-loading"><div class="kch"><Icon name="loan" :size="16" /><b>My loan</b></div><div class="kcb"><LoaderLogo label="Loading" :size="48" /></div></section>
      <section v-else-if="ls.myStatus === 'denied'" class="kcard wh-card wh-deny" data-testid="card-loan-denied"><div class="kch"><Icon name="loan" :size="16" /><b>My loan</b></div><div class="kcb"><Icon name="lock" :size="16" /><span>Your login cannot read loans yet. Rules need publishing.</span></div></section>
      <section v-else-if="ls.myStatus === 'error' || !loan" class="kcard wh-card wh-deny" data-testid="card-loan-error"><div class="kch"><Icon name="loan" :size="16" /><b>My loan</b></div><div class="kcb"><span>Could not load your loan right now. Try again later.</span></div></section>
      <RouterLink v-else to="/loans" class="kcard wh-card wh-link" :data-testid="loan.kind === 'none' ? 'card-loan-empty' : 'card-loan'">
        <div class="kch"><Icon name="loan" :size="16" /><b>My loan</b><span v-if="loan.kind === 'loan'" class="pill" :class="loan.paused ? 'gray' : 'wh-pill-a'">{{ loan.paused ? 'Paused' : 'Active' }}</span><span v-else-if="loan.kind === 'pending'" class="pill wh-pill-a">Waiting</span><span v-else class="pill gray">None</span></div>
        <div class="kcb">
          <template v-if="loan.kind === 'loan'">
            <div><div class="sa-big wh-num" data-testid="loan-left">{{ rs(loan.left) }}</div><div class="sa-bd">Balance remaining, of {{ rs(loan.total) }}</div></div>
            <div><div class="wh-bar" role="img" :aria-label="loan.pct + ' percent repaid'"><i :style="{ width: loan.pct + '%' }" /></div><div class="wh-cap"><span>{{ loan.paid }}<template v-if="loan.months"> of {{ loan.months }}</template> months paid</span><span>{{ loan.pct }}%</span></div></div>
            <div><div class="wh-kv"><span>Monthly deduction</span><b class="wh-num">{{ loan.monthly > 0 ? rs(loan.monthly) : 'Not fixed' }}</b></div><div class="wh-kv"><span>Months left</span><b class="wh-num">{{ loan.monthsLeft ?? '-' }}</b></div></div>
          </template>
          <template v-else-if="loan.kind === 'pending'">
            <div><div class="sa-big wh-num">{{ rs(loan.amount) }}</div><div class="sa-bd">Requested. It is waiting for approval.</div></div>
          </template>
          <div v-else class="wh-emp"><span class="ico"><Icon name="loan" :size="16" /></span><b>No active loan</b><p>If you take a loan, its balance and deductions will show here.</p></div>
          <span class="wh-go">Open My loan<Icon name="arrow" :size="14" /></span>
        </div>
      </RouterLink>

      <!-- My advances -->
      <section v-if="waiting(rq.advStatus)" class="kcard wh-card wh-wait" data-testid="card-advances-loading"><div class="kch"><Icon name="coins" :size="16" /><b>My advances</b></div><div class="kcb"><LoaderLogo label="Loading" :size="48" /></div></section>
      <section v-else-if="rq.advStatus === 'denied'" class="kcard wh-card wh-deny" data-testid="card-advances-denied"><div class="kch"><Icon name="coins" :size="16" /><b>My advances</b></div><div class="kcb"><Icon name="lock" :size="16" /><span>Your login cannot read advances yet. Rules need publishing.</span></div></section>
      <section v-else-if="rq.advStatus === 'error' || !adv" class="kcard wh-card wh-deny" data-testid="card-advances-error"><div class="kch"><Icon name="coins" :size="16" /><b>My advances</b></div><div class="kcb"><span>Could not load your advances right now. Try again later.</span></div></section>
      <RouterLink v-else to="/advances" class="kcard wh-card wh-link" :data-testid="adv.none ? 'card-advances-empty' : 'card-advances'">
        <div class="kch"><Icon name="coins" :size="16" /><b>My advances</b><span v-if="adv.pendingCount" class="pill wh-pill-a">{{ adv.pendingCount }} waiting</span><span v-else-if="adv.none" class="pill gray">None</span></div>
        <div class="kcb">
          <template v-if="!adv.none">
            <div><div class="sa-big wh-num" data-testid="adv-to-deduct">{{ rs(adv.toDeduct) }}</div><div class="sa-bd">Approved, still to be deducted</div></div>
            <div>
              <div class="wh-kv"><span>Next deduction</span><b class="wh-num">{{ adv.nextDeduction > 0 ? rs(adv.nextDeduction) + ', next payroll' : 'None due' }}</b></div>
              <div class="wh-kv"><span>Pending requests</span><b class="wh-num">{{ adv.pendingCount }}<template v-if="adv.pendingCount"> ({{ rs(adv.pendingAmount) }})</template></b></div>
            </div>
            <div v-if="adv.latest" class="wh-next">Latest request<b>{{ rs(adv.latest.amount) }}, {{ adv.latest.day }}: {{ adv.latest.text }}</b></div>
          </template>
          <div v-else class="wh-emp"><span class="ico"><Icon name="coins" :size="16" /></span><b>No advances yet</b><p>Ask for an advance and its status will show here. Approved advances are taken in full from your next pay.</p></div>
          <span class="wh-go">Open My advances<Icon name="arrow" :size="14" /></span>
        </div>
      </RouterLink>

      <!-- My leave -->
      <section v-if="leaveWaiting" class="kcard wh-card wh-wait" data-testid="card-leave-loading"><div class="kch"><Icon name="cal" :size="16" /><b>My leave</b></div><div class="kcb"><LoaderLogo label="Loading" :size="48" /></div></section>
      <section v-else-if="lv.status === 'error'" class="kcard wh-card wh-deny" data-testid="card-leave-error"><div class="kch"><Icon name="cal" :size="16" /><b>My leave</b></div><div class="kcb"><span>Could not load your leave right now. Try again later.</span></div></section>
      <section v-else-if="lv.state === 'unknown'" class="kcard wh-card wh-deny" data-testid="card-leave-denied"><div class="kch"><Icon name="cal" :size="16" /><b>My leave</b></div><div class="kcb"><Icon name="lock" :size="16" /><span>Your login cannot read leave yet. Rules need publishing.</span></div></section>
      <RouterLink v-else to="/leave-self" class="kcard wh-card wh-link" :data-testid="leave && leave.lines.length ? 'card-leave' : 'card-leave-empty'">
        <div class="kch"><Icon name="cal" :size="16" /><b>My leave</b><span v-if="leave && leave.lines.length" class="pill wh-pill-o">{{ leaveYearWords(lv.year, lv.policy.yearStart) }}</span></div>
        <div class="kcb">
          <template v-if="leave && leave.lines.length">
            <div class="wh-lvs"><div v-for="l in leave.lines" :key="l.type" class="wh-lv" :data-leave="l.type"><span>{{ l.name }}</span><div class="wh-bar"><i :style="{ width: l.pct + '%' }" /></div><b class="wh-num">{{ l.remaining }} of {{ l.allowance }} days</b></div></div>
            <div v-if="leave.next" class="wh-next" data-testid="leave-next">Next approved leave<b>{{ leave.next.text }}</b></div>
          </template>
          <div v-else class="wh-emp"><span class="ico"><Icon name="cal" :size="16" /></span><b>No leave balance yet</b><p>{{ lv.state === 'off' ? 'Leave is not switched on yet.' : 'Your leave balances show here once your allowance is set.' }}</p></div>
          <span class="wh-go">Open Leave<Icon name="arrow" :size="14" /></span>
        </div>
      </RouterLink>
    </div>

    <div class="wh-pair">
      <!-- Upcoming birthdays: the day and month only, from the shared copy -->
      <section v-if="waiting(bs.status)" class="kcard wh-card wh-wait" data-testid="card-birthdays-loading"><div class="kch"><Icon name="cake" :size="16" /><b>Upcoming birthdays</b></div><div class="kcb"><LoaderLogo label="Loading" :size="48" /></div></section>
      <section v-else-if="bs.status === 'denied'" class="kcard wh-card wh-deny" data-testid="card-birthdays-denied"><div class="kch"><Icon name="cake" :size="16" /><b>Upcoming birthdays</b></div><div class="kcb"><Icon name="lock" :size="16" /><span>Your login cannot read birthdays yet. Rules need publishing.</span></div></section>
      <section v-else-if="bs.status === 'error'" class="kcard wh-card wh-deny" data-testid="card-birthdays-error"><div class="kch"><Icon name="cake" :size="16" /><b>Upcoming birthdays</b></div><div class="kcb"><span>Could not load birthdays right now. Try again later.</span></div></section>
      <section v-else class="kcard wh-card" :data-testid="bdays.length ? 'card-birthdays' : 'card-birthdays-empty'">
        <div class="kch"><Icon name="cake" :size="16" /><b>Upcoming birthdays</b><span v-if="todayN" class="pill wh-pill-a">{{ todayN }} today</span></div>
        <div class="kcb">
          <div v-if="bdays.length" class="wh-bd"><div v-for="b in bdays" :key="b.name + b.iso" class="wh-bdr" :class="{ t: b.today }" data-testid="birthday-row"><span class="wh-av">{{ b.initials }}</span><span class="nm">{{ b.name }}</span><span class="dt wh-num">{{ b.label }}</span></div></div>
          <div v-else class="wh-emp"><span class="ico"><Icon name="cake" :size="16" /></span><b>No birthdays in the next 30 days</b><p>Birthdays of your team will show here as they come up.</p></div>
        </div>
      </section>
      <div class="wh-side"><slot /></div>
    </div>
  </div>
</template>
