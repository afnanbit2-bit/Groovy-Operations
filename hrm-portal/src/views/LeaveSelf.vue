<script setup lang="ts">
// Leave requests by workers (mock leave-self). A worker: balances, "Ask for leave" and "Your requests". An owner or manager: the queue of
// requests workers sent themselves, with a link to Approvals.
//  - Leave not switched on: "not switched on yet", nothing is written. A worker reads the owner-written copy of the leave rules (hrm_policy_public/leave); without it the days left are not shown ("ask Mustafa").
//  - Sending needs the `selfService` flag AND rules that let a worker create leave_requests (today's rules do not): see DECISIONS.md.
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import LeaveForm from '@/components/LeaveForm.vue'
import LeaveCard from '@/components/LeaveCard.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import Icon from '@/components/Icon.vue'
import LeaveAv from '@/components/LeaveAv.vue'
import LeaveRing from '@/components/LeaveRing.vue'
import { PAID_TYPES, TYPE_NAME, halfDaysFromDays, halfDaysOf, nf, plural, ruleLine } from '@/logic/leaveBoard'
import { useLeaveStore } from '@/stores/leave'
import { useSession } from '@/auth/session'
import { useFeature } from '@/composables'
import { LEAVE_TYPE_INFO, type LeaveInput } from '@/logic/leave'
import { whenText } from '@/logic/dates'

const lv = useLeaveStore()
const session = useSession()
const router = useRouter()
const selfOn = useFeature('selfService')
const empId = ref('')
const worker = computed(() => session.role.value === 'worker')
const mine = computed(() => lv.rows.filter((r) => r.employeeId === empId.value))
const bal = computed(() => lv.balanceFor(empId.value))
const known = computed(() => lv.state === 'on')
const halvesBy = computed(() => ({ annual: halfDaysOf(mine.value, empId.value, 'annual', lv.year, lv.policy.yearStart), casual: halfDaysOf(mine.value, empId.value, 'casual', lv.year, lv.policy.yearStart), sick: halfDaysOf(mine.value, empId.value, 'sick', lv.year, lv.policy.yearStart) }))
const waiting = computed(() => mine.value.filter((r) => r.status === 'pending'))
const history = computed(() => mine.value.filter((r) => r.status !== 'pending'))
const cardClass = (t: (typeof PAID_TYPES)[number]) => (known.value && bal.value[t].allowance != null ? ((bal.value[t].remaining ?? 0) <= 0 ? 'zero' : (bal.value[t].remaining ?? 0) <= 1 ? 'low' : '') : '')
const spanText = (r: { from: string; to: string }) => (r.to !== r.from ? `${whenText(r.from)} to ${whenText(r.to)}` : whenText(r.from))
const formCard = ref<HTMLElement | null>(null)
const toForm = () => formCard.value?.scrollIntoView({ block: 'start' }) ?? undefined
const queue = computed(() => lv.rows.filter((r) => !r.onBehalf && r.status === 'pending'))

onMounted(async () => {
  await lv.load(true)
  empId.value = (await lv.myEmpId()) || ''
})
const send = (i: LeaveInput) => lv.submitSelf(i, selfOn.value)
</script>

<template>
  <div class="pgw" data-testid="leave-self">
    <div v-if="lv.status === 'loading' || lv.status === 'idle'" class="muted">Loading your leave.</div>
    <div v-else-if="lv.status === 'error'" class="bn red" role="alert"><span>{{ lv.error }}</span></div>

    <template v-else-if="worker">
      <div class="la-stack" data-testid="my-leave">
        <div class="la-hero">
          <div style="display: flex; gap: 12px; align-items: center; margin-bottom: 12px"><LeaveAv :name="session.name.value" :size="44" /><div><div class="la-eyebrow">My leave</div><h2>{{ session.name.value }}</h2></div></div>
          <div style="display: flex; gap: 14px; align-items: center; justify-content: space-between; flex-wrap: wrap">
            <div class="la-note" style="flex: 1 1 320px"><Icon name="info" :size="16" /><span data-testid="rule-line">{{ known ? ruleLine(lv.policy) : 'Your yearly days are not shown here yet. Ask Mustafa, Afnan or Ammar how many you have left.' }}</span></div>
            <a v-if="lv.state === 'on'" class="btn pri" href="#ask-leave" style="height: 42px; padding: 0 20px; font-size: 14px" data-testid="request-leave" @click.prevent="toForm"><Icon name="plus" :size="14" />Request leave</a>
          </div>
        </div>
        <NeedsRules v-if="lv.state === 'off'" title="Leave is not switched on yet" text="Leave requests open when an owner switches leave on in Policy Engine. Until then nothing can be sent here, and nothing is saved. Ask Mustafa, Afnan or Ammar if you need time off." />
        <NeedsRules v-else-if="lv.state === 'unknown'" title="Your leave days are not shown here yet" text="The yearly days have not been made visible to workers yet, so what is left cannot be worked out. What you have used and what is waiting is below. Nothing can be sent from here yet." />

        <div v-if="lv.state === 'on' || lv.state === 'unknown'" class="la-g3" data-testid="leave-balances">
          <div v-for="t in PAID_TYPES" :key="t" class="la-mcard" :class="cardClass(t)" :data-card="t" :style="{ '--c': `var(--la-t-${t})`, '--hz': `var(--la-hz-${t})` }">
            <LeaveRing v-if="known" :line="bal[t]" />
            <div class="tx">
              <span class="nm la-tag"><i />{{ TYPE_NAME[t] }} leave</span>
              <span v-if="known" class="hl la-num">{{ nf(halfDaysFromDays(bal[t].remaining ?? 0)) }} half-day{{ halfDaysFromDays(bal[t].remaining ?? 0) === 1 ? '' : 's' }} left</span>
              <span v-if="known" class="sm la-num">{{ bal[t].remaining ?? 0 }} left · Used {{ nf(bal[t].used) }} · Waiting {{ nf(bal[t].pending) }} · Of {{ nf(bal[t].allowance ?? 0) }} days</span>
              <span v-else class="sm la-num">Used {{ nf(bal[t].used) }} · Waiting {{ nf(bal[t].pending) }}</span>
              <span v-if="halvesBy[t]" class="sm la-num">{{ halvesBy[t] }} half-day{{ halvesBy[t] === 1 ? '' : 's' }} taken so far</span>
              <span v-if="known && bal[t].allowance != null && (bal[t].remaining ?? 0) <= 0" class="la-pill r" style="height: auto; padding: 5px 9px; white-space: normal"><Icon name="alert" :size="13" /> None left this year</span>
              <span v-else-if="known && bal[t].allowance != null && (bal[t].remaining ?? 0) <= 1" class="la-pill a" style="height: auto; padding: 5px 9px; white-space: normal"><Icon name="alert" :size="13" /> Running low</span>
            </div>
          </div>
        </div>
        <div v-if="(lv.state === 'on' || lv.state === 'unknown') && bal.unpaid.used" class="la-note"><Icon name="coins" :size="16" /><span>Unpaid leave this leave year: {{ plural(bal.unpaid.used, 'day') }}. Pay is docked for each unpaid day, 0.5 for a half-day.</span></div>

        <div v-if="lv.state === 'on'" id="ask-leave" ref="formCard" class="la-card" tabindex="-1">
          <h3>Ask for leave</h3>
          <p class="la-hint">Mustafa, Afnan or Ammar will approve it.</p>
          <div v-if="!selfOn" class="la-note" role="status" data-testid="self-off" style="margin-bottom: 12px"><Icon name="info" :size="16" /><span>Sending your own request needs new rules published first, so the button will say so. Ask Mustafa, Afnan or Ammar to enter it for you.</span></div>
          <LeaveForm :emp-id="empId" :emp-name="session.name.value" :submit="send" />
        </div>

        <div v-if="lv.state === 'on' || lv.state === 'unknown'" class="la-card">
          <h3>Waiting for approval</h3><p class="la-hint">These count against your balance until someone decides.</p>
          <div v-for="r in waiting" :key="r._id" class="la-reqrow" :data-leave="r._id">
            <div class="m"><b class="la-tag" :style="{ '--c': `var(--la-t-${r.type})`, '--hz': `var(--la-hz-${r.type})` }"><i />{{ LEAVE_TYPE_INFO[r.type].label }} · {{ spanText(r) }}</b><small>{{ r.halfDay ? 'Half day (0.5)' : plural(r.days, 'day') }}</small></div>
            <span class="la-pill a">Pending</span>
          </div>
          <div v-if="!waiting.length" class="la-empty" style="padding: 22px 0 8px"><b>Nothing waiting</b>New requests show here until they are approved.</div>
        </div>
        <div v-if="lv.state === 'on' || lv.state === 'unknown'" class="la-card">
          <h3>History</h3><p class="la-hint">Newest first.</p>
          <div v-for="r in history" :key="r._id" class="la-reqrow" :data-leave="r._id">
            <div class="m"><b class="la-tag" :style="{ '--c': `var(--la-t-${r.type})`, '--hz': `var(--la-hz-${r.type})` }"><i />{{ LEAVE_TYPE_INFO[r.type].label }} · {{ spanText(r) }}</b><small>{{ r.halfDay ? 'Half day (0.5)' : plural(r.days, 'day') }}</small></div>
            <span class="la-pill" :class="r.status === 'approved' ? 'o' : 'n'">{{ r.status === 'approved' ? 'Approved' : r.status === 'rejected' ? 'Declined' : 'Cancelled' }}</span>
          </div>
          <div v-if="!history.length" class="la-empty" style="padding: 22px 0 8px"><b>No leave taken yet</b>Approved days will show here.</div>
        </div>
      </div>
    </template>

    <template v-else>
      <div class="la-note" role="status"><Icon name="info" :size="16" /><span>Today workers cannot send leave requests themselves. They ask Mustafa, Afnan or Ammar, who enter it for them on the Leave screen. This screen lists what a worker has sent once the new rules are published.</span></div>
      <NeedsRules v-if="lv.state !== 'on'" title="Leave is not switched on yet" text="Leave is off in Policy Engine, so there is no queue and nothing is saved." />
      <div v-else class="kcard">
        <div class="kch"><b>Queue entry: requests sent by workers</b></div>
        <div class="kcb">
          <div v-for="r in queue" :key="r._id" class="sb-row">
            <div class="g"><b>{{ r.employeeName }}</b><small>{{ LEAVE_TYPE_INFO[r.type].label }}, {{ whenText(r.from) }}{{ r.to !== r.from ? ' to ' + whenText(r.to) : '' }}, {{ r.halfDay ? 'half day' : r.days + ' day' + (r.days === 1 ? '' : 's') }}. Sent by the worker.</small></div>
            <span class="pill amber">Pending</span>
            <button class="btn out sm" type="button" @click="router.push('/leave')">Open in Approvals</button>
          </div>
          <div v-if="!queue.length" class="emp"><b>No worker requests</b><p>When a worker sends one, it waits here and in Leave, Approvals.</p></div>
        </div>
      </div>
    </template>
  </div>
</template>
