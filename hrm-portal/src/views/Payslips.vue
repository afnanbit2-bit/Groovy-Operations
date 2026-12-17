<script setup lang="ts">
// Payslip History: the signed-in person's OWN payslips (every role), one query by employeeId. Tap a row for the slip: earnings, time,
// deductions, net, as stored. Display only. "Download PDF" is not here: the PDF is made by the main app's print engine, so the slip's
// button is disabled with that note rather than a second PDF writer being built in the portal.
import { computed, onMounted, ref } from 'vue'
import Dialog from '@/components/Dialog.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import { usePayslipsStore } from '@/stores/payslips'
import { pkr, slipPeriod, slipStatus, slipView, type SlipRecord } from '@/logic/payslip'
import { whenText } from '@/logic/dates'

const ps = usePayslipsStore()
const open = ref<SlipRecord | null>(null)
const v = computed(() => (open.value ? slipView(open.value) : null))
onMounted(() => void ps.load())
</script>

<template>
  <div class="pgw" data-testid="payslips">
    <div v-if="ps.status === 'loading' || ps.status === 'idle'" class="muted">Loading your payslips.</div>
    <NeedsRules v-else-if="ps.status === 'unlinked'" title="No payslips linked to this login" text="Your login is not linked to an employee record yet, so there is nothing to look up. Ask HR." />
    <NeedsRules v-else-if="ps.status === 'denied'" title="Payslips could not be read" text="The server refused the request. Sign out and in again, then ask HR if it stays this way." />
    <div v-else-if="ps.status === 'error'" class="bn red" role="alert"><span>Could not load your payslips. Check your connection and try again.</span></div>
    <template v-else>
      <div class="bn blue" role="status"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg><span>These are your own payslips. Tap one to see how the pay was worked out.</span></div>
      <div class="tw">
        <table class="kt" style="min-width: 640px">
          <thead><tr><th scope="col">Period</th><th scope="col">Pay day</th><th scope="col">Status</th><th scope="col" style="text-align: right">Gross</th><th scope="col" style="text-align: right">Deductions</th><th scope="col" style="text-align: right">Net</th></tr></thead>
          <tbody>
            <tr v-if="!ps.rows.length"><td colspan="6" style="height: auto; position: static"><div class="emp"><b>No payslips yet</b><p>Your payslips show here once payroll has run.</p></div></td></tr>
            <tr v-for="r in ps.rows" :key="r.name" class="row" tabindex="0" :data-slip="r.name" @click="open = r" @keydown.enter.prevent="open = r">
              <td><b>{{ slipPeriod(r) }}</b></td>
              <td>{{ r.pay_day ? whenText(r.pay_day) : '-' }}</td>
              <td><span class="pill" :class="slipStatus(r.status).theme">{{ slipStatus(r.status).label }}</span></td>
              <td style="text-align: right">{{ pkr(r.gross_pay || 0) }}</td>
              <td style="text-align: right">{{ pkr(r.total_deduction || 0) }}</td>
              <td style="text-align: right"><b>{{ pkr(r.net_pay || 0) }}</b></td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <Dialog v-if="open && v" :title="`Payslip, ${slipPeriod(open)}`" @close="open = null">
      <div data-testid="slip-detail" class="sc-slip">
        <div class="sc-g2"><span><small>Status</small>{{ slipStatus(open.status).label }}</span><span><small>Pay day</small>{{ open.pay_day ? whenText(open.pay_day) : '-' }}</span></div>
        <table class="sb-tt" style="width: 100%; margin-top: 10px">
          <tbody>
            <tr v-for="l in v.lines" :key="l.label"><td>{{ l.label }}<template v-if="l.sub"><br /><small class="muted">{{ l.sub }}</small></template></td><td style="text-align: right">{{ l.neg ? '-' : '' }}{{ pkr(l.amount) }}</td></tr>
            <tr><td><b>Gross pay</b></td><td style="text-align: right"><b>{{ pkr(v.gross) }}</b></td></tr>
            <tr><td><b>Total deductions</b></td><td style="text-align: right"><b>-{{ pkr(v.deductions) }}</b></td></tr>
            <tr class="tot"><td><b>Net payable</b></td><td style="text-align: right"><b>{{ pkr(v.net) }}</b></td></tr>
          </tbody>
        </table>
        <div class="sb-bal" style="margin-top: 10px"><div v-for="t in v.time" :key="t.label"><span>{{ t.label }}</span><b>{{ t.value }}</b></div></div>
      </div>
      <template #footer>
        <button class="btn out" type="button" disabled title="The PDF is made in GRVY Ops" data-testid="slip-pdf">Download PDF</button>
        <span class="muted" style="font-size: 12px; flex: 1">The PDF copy is made in GRVY Ops (Payslip History).</span>
        <button class="btn pri" type="button" data-close @click="open = null">Close</button>
      </template>
    </Dialog>
  </div>
</template>
