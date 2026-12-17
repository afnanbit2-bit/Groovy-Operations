<script setup lang="ts">
// Leave requests by workers (mock leave-self). A worker: balances, "Ask for leave" and "Your requests". An owner or manager: the queue of
// requests workers sent themselves, with a link to Approvals.
//  - Leave not switched on (or unreadable by a worker under today's rules): "not switched on yet", nothing is written.
//  - Sending needs the `selfService` flag AND rules that let a worker create leave_requests (today's rules do not): see DECISIONS.md.
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import LeaveForm from '@/components/LeaveForm.vue'
import LeaveCard from '@/components/LeaveCard.vue'
import NeedsRules from '@/components/NeedsRules.vue'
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
      <p class="sb-sub">Send a leave request from your phone. Mustafa, Afnan or Ammar will approve it.</p>
      <NeedsRules v-if="lv.state !== 'on'" title="Leave is not switched on yet" text="Leave requests open when an owner switches leave on in Policy Engine. Until then nothing can be sent here, and nothing is saved. Ask Mustafa, Afnan or Ammar if you need a day off." />
      <div v-else class="ag-two" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap: 24px; align-items: start">
        <div class="kcard">
          <div class="kch"><b>Ask for leave</b></div>
          <div class="kcb">
            <div class="sb-bal" data-testid="leave-balances">
              <div v-for="t in (['annual', 'casual', 'sick'] as const)" :key="t">
                <span>{{ LEAVE_TYPE_INFO[t].label.replace(' leave', '') }}</span>
                <b>{{ bal[t].remaining ?? '-' }} left</b>
                <span>{{ bal[t].used }} used, {{ bal[t].pending }} pending</span>
              </div>
              <div><span>Unpaid</span><b>{{ bal.unpaid.used }} used</b><span>no limit</span></div>
            </div>
            <div style="height: 12px" />
            <div v-if="!selfOn" class="bn blue" role="status" data-testid="self-off" style="margin-bottom: 12px"><span>Sending your own request needs new rules published first, so the button will say so. Ask Mustafa, Afnan or Ammar to enter it for you.</span></div>
            <LeaveForm :emp-id="empId" :emp-name="session.name.value" :submit="send" />
          </div>
        </div>
        <div style="display: flex; flex-direction: column; gap: 12px">
          <h3 style="margin: 4px 0 0; font-size: 14px">Your requests</h3>
          <div class="sb-list">
            <LeaveCard v-for="r in mine" :key="r._id" :row="r" />
            <div v-if="!mine.length" class="emp"><b>No requests yet</b><p>What you send shows here with its status.</p></div>
          </div>
        </div>
      </div>
    </template>

    <template v-else>
      <div class="bn blue" role="status"><span>Today workers cannot send leave requests themselves. They ask Mustafa, Afnan or Ammar, who enter it for them on the Leave screen. This screen lists what a worker has sent once the new rules are published and the self-service switch is on.</span></div>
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
