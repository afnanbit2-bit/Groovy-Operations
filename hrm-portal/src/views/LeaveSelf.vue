<script setup lang="ts">
// Leave requests by workers (mock leave-self). A worker: balances, "Ask for leave" and "Your requests". An owner or manager: the queue of
// requests workers sent themselves, with a link to Approvals.
//  - Leave not switched on: "not switched on yet", nothing is written. A worker reads the owner-written copy of the leave rules (hrm_policy_public/leave); without it the days left are not shown ("ask Mustafa").
//  - Sending needs the `selfService` flag and the rule hleaveSelfOk (firestore.rules): own record, pending only. A worker cannot change or withdraw a sent request, so no such button is offered.
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import LeaveForm from '@/components/LeaveForm.vue'
import LeaveCard from '@/components/LeaveCard.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import Icon from '@/components/Icon.vue'
import LeaveAv from '@/components/LeaveAv.vue'
import LeaveCells from '@/components/LeaveCells.vue'
import LeaveWords from '@/components/LeaveWords.vue'
import { PAID_TYPES, TYPE_NAME, halfDaysOf, nf, plural } from '@/logic/leaveBoard'
import { autoReason, dayWords } from '@/logic/leaveWords'
import { useLeaveStore } from '@/stores/leave'
import { useSession } from '@/auth/session'
import { useFeature } from '@/composables'
import { LEAVE_TYPE_INFO, type LeaveInput } from '@/logic/leave'
import { whenText } from '@/logic/dates'
import { whyOff } from '@/data/offReasons'
import LoaderLogo from '@/components/LoaderLogo.vue'
import { usePersonNamesStore } from '@/stores/personNames'

const lv = useLeaveStore()
const session = useSession()
const router = useRouter()
const selfOn = useFeature('selfService')
const empId = ref('')
const ownName = ref('')
const worker = computed(() => session.role.value === 'worker')
const mine = computed(() => lv.rows.filter((r) => r.employeeId === empId.value))
const bal = computed(() => lv.balanceFor(empId.value))
/** Annual leave has not started for this person: no Annual tile, balance or request. */
const held = computed(() => lv.annualHeld(empId.value))
const tiles = computed(() => PAID_TYPES.filter((t) => t !== 'annual' || !held.value))
const known = computed(() => lv.state === 'on')
const halvesBy = computed(() => ({ annual: halfDaysOf(mine.value, empId.value, 'annual', lv.year, lv.policy.yearStart), casual: halfDaysOf(mine.value, empId.value, 'casual', lv.year, lv.policy.yearStart), sick: halfDaysOf(mine.value, empId.value, 'sick', lv.year, lv.policy.yearStart) }))
const waiting = computed(() => mine.value.filter((r) => r.status === 'pending'))
const history = computed(() => mine.value.filter((r) => r.status !== 'pending'))
const cardClass = (t: (typeof PAID_TYPES)[number]) => (known.value && bal.value[t].allowance != null ? ((bal.value[t].remaining ?? 0) <= 0 ? 'zero' : (bal.value[t].remaining ?? 0) <= 1 ? 'low' : '') : '')
const events = computed(() => lv.autoEvents(empId.value))
const autoLive = computed(() => lv.autoWanted)
const left = (t: 'annual' | 'casual' | 'sick') => (bal.value[t].allowance == null ? 0 : Math.max(0, bal.value[t].remaining ?? 0))
const finished = computed(() => autoLive.value && lv.policy.allowance.casual != null && left('casual') <= 0 && (held.value || (lv.policy.allowance.annual != null && left('annual') <= 0)))
const annualDone = computed(() => autoLive.value && !finished.value && !held.value && lv.policy.allowance.annual != null && left('annual') <= 0)
const reversedN = computed(() => events.value.filter((e) => e.reversed).length)
const upcoming = computed(() => lv.state === 'upcoming')
const spanText = (r: { from: string; to: string }) => (r.to !== r.from ? `${whenText(r.from)} to ${whenText(r.to)}` : whenText(r.from))
const formCard = ref<HTMLElement | null>(null)
const toForm = () => formCard.value?.scrollIntoView({ block: 'start' }) ?? undefined
const queue = computed(() => lv.rows.filter((r) => !r.onBehalf && r.status === 'pending'))

onMounted(async () => {
  await lv.load(true)
  empId.value = (await lv.myEmpId()) || ''
  ownName.value = await usePersonNamesStore().ownName()
})
const send = (i: LeaveInput) => lv.submitSelf(i, selfOn.value)
</script>

<template>
  <div class="pgw" data-testid="leave-self">
    <LoaderLogo v-if="lv.status === 'loading' || lv.status === 'idle'" label="Loading your leave" />
    <div v-else-if="lv.status === 'error'" class="bn red" role="alert"><span>{{ lv.error }}</span></div>

    <template v-else-if="worker">
      <div class="la-stack" data-testid="my-leave">
        <div class="la-hero">
          <div style="display: flex; gap: 12px; align-items: center; margin-bottom: 12px"><LeaveAv :name="ownName || session.name.value" :size="44" /><div><div class="la-eyebrow">Leave</div><h2>My leave</h2></div></div>
          <div style="display: flex; gap: 14px; align-items: center; justify-content: space-between; flex-wrap: wrap">
            <span v-if="upcoming || known" class="la-hint" style="flex: 1 1 320px; margin: 0" data-testid="rule-line">{{ upcoming ? 'How leave works at GRVY. Your days left show here when leave opens.' : 'Your days left for ' + lv.year + ', and how leave works at GRVY.' }}</span><span v-else style="flex: 1 1 320px" />
            <a v-if="lv.state === 'on'" class="btn pri" href="#ask-leave" style="height: 42px; padding: 0 20px; font-size: 14px" data-testid="request-leave" @click.prevent="toForm"><Icon name="plus" :size="14" />Request leave</a>
          </div>
        </div>
        <NeedsRules v-if="lv.state === 'off'" title="Leave is not switched on yet" text="Leave requests open when an owner switches leave on in Policy Engine. Until then nothing can be sent here, and nothing is saved. Ask HR if you need time off." />
        <NeedsRules v-else-if="lv.state === 'unknown'" title="Your leave days are not shown here yet" text="The yearly days have not been made visible to workers yet, so what is left cannot be worked out. What you have used and what is waiting is below. Nothing can be sent from here yet." />
        <div v-else-if="upcoming" class="la-opens" role="status" data-testid="leave-opens"><Icon name="cal" :size="18" /><div><b>Leave opens on {{ dayWords(lv.policy.from) }}</b><div class="la-sub" style="margin: 2px 0 0">You can read the rules below. Your days left will show here from that day.</div></div></div>

        <LeaveWords v-if="lv.state === 'on' || upcoming" :pol="lv.policy" :today="lv.today" :join="lv.joinOf(empId)" />

        <div v-if="lv.state === 'on' || lv.state === 'unknown'" class="la-card" data-testid="leave-balances">
          <h3>Your days left</h3>
          <p class="la-hint">Leave year {{ lv.year }}. Each square is a half-day. Solid: requested. Striped: taken automatically.</p>
          <div v-if="finished" class="la-note warn" role="alert" data-testid="leave-finished" style="margin-bottom: 12px"><Icon name="alert" :size="16" /><span>Both leave types are finished. The next absence is cut from pay.</span></div>
          <div v-else-if="annualDone" class="la-note" role="status" style="margin-bottom: 12px"><Icon name="info" :size="16" /><span>Annual is finished. The next absence comes off Casual.</span></div>
          <div v-else-if="known && !lv.policy.autoDeduct" class="la-note" role="status" style="margin-bottom: 12px"><Icon name="info" :size="16" /><span>Leave is used only when you send a request. An absence without one is cut from pay.</span></div>
          <div v-if="known && lv.autoWanted && lv.autoStatus === 'unread'" class="la-note warn" role="status" data-testid="auto-unread" style="margin-bottom: 12px"><Icon name="alert" :size="16" /><span>Your attendance days could not be read just now, so days taken automatically are not counted below. Try again in a moment.</span></div>
          <div class="la-g3">
            <div v-for="t in tiles" :key="t" class="la-tile" :class="cardClass(t)" :data-card="t" :style="{ '--c': `var(--la-t-${t})`, '--hz': `var(--la-hz-${t})` }">
              <div class="tn"><span class="la-sw" /> {{ TYPE_NAME[t] }}</div>
              <template v-if="known">
                <div class="big la-num">{{ nf(left(t)) }}<small>{{ bal[t].allowance == null ? 'not available' : 'left of ' + nf(bal[t].allowance ?? 0) }}</small></div>
                <LeaveCells v-if="bal[t].allowance != null" :line="bal[t]" :type="t" />
                <div class="eq">{{ nf(bal[t].used) }} requested, {{ nf(bal[t].auto) }} taken automatically{{ bal[t].pending ? ', ' + nf(bal[t].pending) + ' waiting' : '' }}<template v-if="bal[t].allowance != null && left(t) <= 0">. <b>All used.</b></template></div>
                <div v-if="halvesBy[t]" class="eq">{{ halvesBy[t] }} half-day{{ halvesBy[t] === 1 ? '' : 's' }} taken so far</div>
              </template>
              <div v-else class="eq">Used {{ nf(bal[t].used) }} · Waiting {{ nf(bal[t].pending) }}</div>
            </div>
          </div>
        </div>

        <div v-if="lv.state === 'on'" id="ask-leave" ref="formCard" class="la-card" tabindex="-1">
          <h3>Ask for leave</h3>
          <p class="la-hint">Your request goes to HR, who approve or decline it. Once sent, only HR can change it.</p>
          <LeaveForm :emp-id="empId" :emp-name="ownName || session.name.value" :submit="send" :tip="whyOff({ off: !selfOn })" />
        </div>

        <div v-if="known && lv.autoWanted" class="la-card" data-testid="auto-days">
          <div style="display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; align-items: flex-start">
            <div><h3>Days taken automatically</h3><p class="la-hint">You were absent and no request was sent. Newest first. HR can reverse a day taken by mistake.</p></div>
            <span class="la-pill n">{{ events.length - reversedN }} {{ events.length - reversedN === 1 ? 'absence' : 'absences' }}{{ reversedN ? ', ' + reversedN + ' reversed' : '' }}</span>
          </div>
          <div class="la-takes">
            <div v-for="e in events" :key="e.d" class="la-hr" :data-auto="e.d" :class="{ rev: e.reversed }">
              <span class="la-tag" :style="e.taken[0] ? { '--c': `var(--la-t-${e.taken[0].type})`, '--hz': `var(--la-hz-${e.taken[0].type})` } : {}"><i v-if="e.taken[0]" /><b>{{ dayWords(e.d) }}</b></span>
              <span v-if="e.reversed" class="la-pill n">Reversed</span>
              <span v-else-if="e.taken[0]" class="la-pill auto">Came off {{ TYPE_NAME[e.taken[0].type] }}</span>
              <span v-else class="la-pill r">Cut from pay</span>
              <small style="grid-column: 1 / -1">{{ autoReason(e, lv.policy) }}</small>
            </div>
            <div v-if="!events.length" class="la-empty" style="padding: 22px 0 8px"><b>Nothing taken automatically</b>Days appear here if you are absent and no request was sent.</div>
          </div>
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
            <div class="m"><b class="la-tag" :style="{ '--c': `var(--la-t-${r.type})`, '--hz': `var(--la-hz-${r.type})` }"><i />{{ LEAVE_TYPE_INFO[r.type]?.label || r.type }} · {{ spanText(r) }}</b><small>{{ r.halfDay ? 'Half day (0.5)' : plural(r.days, 'day') }}</small></div>
            <span class="la-pill" :class="r.status === 'approved' ? 'o' : 'n'">{{ r.status === 'approved' ? 'Approved' : r.status === 'rejected' ? 'Declined' : 'Cancelled' }}</span>
          </div>
          <div v-if="!history.length" class="la-empty" style="padding: 22px 0 8px"><b>No leave taken yet</b>Approved days will show here.</div>
        </div>
      </div>
    </template>

    <template v-else>
      <NeedsRules v-if="lv.state !== 'on'" title="Leave is not switched on yet" text="Leave is off in Policy Engine, so there is no queue and nothing is saved." />
      <div v-else class="kcard">
        <div class="kch"><b>Queue entry: requests sent by workers</b></div>
        <div class="kcb">
          <div v-for="r in queue" :key="r._id" class="sb-row">
            <div class="g"><b>{{ lv.nameOf(r) }}</b><small>{{ LEAVE_TYPE_INFO[r.type].label }}, {{ whenText(r.from) }}{{ r.to !== r.from ? ' to ' + whenText(r.to) : '' }}, {{ r.halfDay ? 'half day' : r.days + ' day' + (r.days === 1 ? '' : 's') }}. Sent by the worker.</small></div>
            <span class="pill amber">Pending</span>
            <button class="btn out sm" type="button" @click="router.push('/leave')">Open in Approvals</button>
          </div>
          <div v-if="!queue.length" class="emp"><b>No worker requests</b><p>When a worker sends one, it waits here and in Leave, Approvals.</p></div>
        </div>
      </div>
    </template>
  </div>
</template>
