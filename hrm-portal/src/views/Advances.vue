<script setup lang="ts">
// Advances (own). A worker asks for an advance and sees their requests. Owners and managers: the approval queue, paying and clearing an
// advance are Phase 6 (main-app transaction), so this says so and lists the person's own advance history only.
// Sending needs the `selfService` flag AND a rules change (advance_requests is read and write for owners and managers only today).
import { computed, onMounted, ref } from 'vue'
import NeedsRules from '@/components/NeedsRules.vue'
import { useRequestsStore } from '@/stores/requests'
import { useSession } from '@/auth/session'
import { useFeature, useToast } from '@/composables'
import { ADVANCE_PLANS, ADVANCE_REASON_MAX, planText } from '@/logic/requests'
import { pkr } from '@/logic/payslip'

const rq = useRequestsStore()
const session = useSession()
const toast = useToast()
const selfOn = useFeature('selfService')
const worker = computed(() => session.role.value === 'worker')
const f = ref({ amount: '', plan: 1, reason: '' })
const msg = ref('')
const busy = ref(false)
const THEME: Record<string, string> = { pending: 'amber', approved: 'blue', paid: 'green', cleared: 'gray', rejected: 'red' }

onMounted(() => {
  if (worker.value) void rq.loadAdv(selfOn.value) // owners and managers see the Phase 6 note: nothing to load
})
async function send() {
  msg.value = ''
  busy.value = true
  const r = await rq.sendAdvance({ amount: f.value.amount === '' ? NaN : Number(f.value.amount), reason: f.value.reason, plan: f.value.plan }, selfOn.value)
  busy.value = false
  if (r.ok) {
    toast(r.message)
    f.value = { amount: '', plan: 1, reason: '' }
  } else msg.value = r.message
}
</script>

<template>
  <div class="pgw" data-testid="advances">
    <template v-if="worker">
      <div class="bn blue" role="status"><span>Ask for an advance and follow where it stands. An owner approves and pays it.</span></div>
      <div v-if="!selfOn" class="bn amber" role="status" data-testid="self-off"><span>Asking here needs new rules published first. Until then ask Mustafa, Afnan or Ammar to enter it for you.</span></div>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr)); gap: 24px; align-items: start">
        <div class="kcard">
          <div class="kch"><b>Ask for an advance</b></div>
          <div class="kcb">
            <form class="kform" style="grid-template-columns: 1fr" @submit.prevent="send">
              <div class="kf"><label for="adv-amt">Amount (PKR)</label><input id="adv-amt" v-model="f.amount" class="inp" type="number" min="1" inputmode="numeric" /></div>
              <div class="kf"><label for="adv-plan">Repayment plan</label><select id="adv-plan" v-model.number="f.plan" class="inp"><option v-for="p in ADVANCE_PLANS" :key="p" :value="p">{{ planText(p) }}</option></select></div>
              <div class="kf"><label for="adv-why">Reason</label><textarea id="adv-why" v-model="f.reason" class="inp ta" rows="3" :maxlength="ADVANCE_REASON_MAX" /></div>
              <div v-if="msg" class="sb-errs" role="alert" data-testid="adv-msg">{{ msg }}</div>
              <div class="krow"><button class="btn pri" type="submit" :disabled="busy" data-testid="adv-send">Send request</button></div>
            </form>
          </div>
        </div>
        <div class="sb-list">
          <h3 style="margin: 4px 0 0; font-size: 14px">My requests</h3>
          <div v-if="rq.advStatus === 'loading' || rq.advStatus === 'idle'" class="muted">Loading.</div>
          <div v-else-if="rq.advStatus === 'denied'" class="emp" data-testid="adv-denied"><b>Your advances cannot be listed here yet</b><p>The server only lets owners and managers read advances today. Ask HR where yours stands.</p></div>
          <template v-else>
            <article v-for="a in rq.adv" :key="a._id" class="sb-req">
              <div class="hd"><b>{{ pkr(a.amount) }}</b><span class="pill" :class="THEME[a.status]">{{ a.status[0].toUpperCase() + a.status.slice(1) }}</span></div>
              <div class="sb-kv"><span>{{ planText(a.monthDeductionPlan) }}</span><span v-if="a.remainingBalance">Left to repay {{ pkr(a.remainingBalance) }}</span></div>
              <p>{{ a.reason }}</p>
              <div v-if="a.rejectionReason" class="hist">Rejected: {{ a.rejectionReason }}</div>
            </article>
            <div v-if="!rq.adv.length" class="emp"><b>No requests yet</b><p>Your requests will show here.</p></div>
          </template>
        </div>
      </div>
    </template>
    <template v-else>
      <NeedsRules title="Approvals are built in Phase 6" text="Approving, paying and clearing an advance change money, so they stay in GRVY Ops (Advances) until the portal's payroll phase. Nothing is read or written here." />
    </template>
  </div>
</template>
