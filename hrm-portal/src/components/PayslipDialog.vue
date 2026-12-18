<script setup lang="ts">
// One payslip for payroll staff: how the pay was worked out (the stored figures), then Approve, Unapprove and Mark paid. Display of money is the stored slip; the three actions are
// stores/payrollWriter.ts (ports of the main app's writers) and run only with VITE_PAYROLL_WRITE. Editing, recalculating and piece approval stay in GRVY Ops (DECISIONS.md P7-3).
import WriteOff from '@/components/WriteOff.vue'
import { computed, ref } from 'vue'
import Dialog from './Dialog.vue'
import { usePayrollStore } from '@/stores/payroll'
import { useToast } from '@/composables'
import { fromStored } from '@/data/registry'
import { slipView, pkr, type SlipRecord } from '@/logic/payslip'
import { slipState, STATE_CHIP, fmtPKR } from '@/logic/payroll'
import { whenText, stamp } from '@/logic/dates'
import { SWITCH_OFF_TEXT } from '@/stores/payrollWriter'
import { printPayslip } from '@/components/printPayslip'

const props = defineProps<{ slipId: string }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const ps = usePayrollStore()
const toast = useToast()
const s = computed(() => ps.byId(props.slipId))
const rec = computed(() => (s.value ? fromStored<SlipRecord>('Salary Slip', { id: s.value._id, ...s.value }) : null))
const view = computed(() => (rec.value ? slipView(rec.value) : null))
const printing = ref(false)
async function downloadPdf() {
  if (!rec.value || printing.value) return
  printing.value = true
  try { await printPayslip(rec.value) } catch { err.value = 'The PDF could not be opened. Allow pop-ups and printing for this site, then try again.' } finally { printing.value = false }
}
const chip = computed(() => (s.value ? STATE_CHIP[slipState(s.value)] : STATE_CHIP.draft))
const state = computed(() => (s.value ? slipState(s.value) : 'draft'))
const err = ref('')
const notes = ref<string[]>([])
const paying = ref(false)
const form = ref({ paidOn: ps.today, by: '' })
const piece = computed(() => s.value?.payType === 'piece')
const lines = computed<Array<Record<string, any>>>(() => (Array.isArray(s.value?.pieceLines) ? (s.value!.pieceLines as Array<Record<string, any>>) : []))
const applied = computed(() => {
  const a = s.value?.applied
  return a && (a.advance > 0 || a.loan > 0) ? `Taken from balances: ${[a.advance > 0 ? 'advance ' + fmtPKR(a.advance) : '', a.loan > 0 ? 'loan ' + fmtPKR(a.loan) : ''].filter(Boolean).join(' and ')}.` : ''
})
const purchases = computed(() => (s.value?.deductionDetail?.purchases?.items as Array<{ id: string; finalPrice: number }> | undefined) || [])
const off = computed(() => !ps.writeOn)

async function act(p: Promise<{ ok: boolean; message: string; notes?: string[] }>) {
  err.value = ''
  notes.value = []
  const r = await p
  if (r.ok) {
    toast(r.message)
    notes.value = r.notes || []
    paying.value = false
  } else err.value = r.message
}
const approve = () => act(ps.approve(props.slipId, Number(s.value?.rev) || 0))
const unapprove = () => act(ps.unapprove(props.slipId, Number(s.value?.rev) || 0))
const pay = () => act(ps.pay(props.slipId, { paidOn: form.value.paidOn, handedOverBy: form.value.by }))
function startPay() {
  err.value = ''
  form.value = { paidOn: ps.today, by: '' }
  paying.value = true
}
</script>

<template>
  <Dialog v-if="s && view" :title="`Payslip, ${s.periodLabel || s.month || s._id}`" @close="emit('close')">
    <div class="sc-slip" data-testid="slip-detail">
      <div class="sc-sh">
        <span class="sc-kick">{{ s.employeeName }}</span>
        <h2>{{ s.periodLabel }} <span class="pill" :class="chip.theme" data-testid="slip-state">{{ chip.label }}</span></h2>
        <div class="sc-meta">
          <span><small>Pay day</small>{{ s.payDay ? whenText(s.payDay) : '-' }}</span>
          <span><small>Pay type</small>{{ piece ? 'Piece rate' : 'Fixed salary' }}</span>
          <span><small>Grade</small>{{ s.paygrade || '-' }}</span>
          <span><small>Department</small>{{ s.department || '-' }}</span>
          <span v-if="s.approvedByName"><small>Approved by</small>{{ s.approvedByName }}<template v-if="s.approvedAt">, {{ stamp(s.approvedAt) }}</template></span>
          <span v-if="state === 'paid' || state === 'paidout'"><small>Paid</small>{{ s.paidOn ? whenText(s.paidOn) : '-' }}<template v-if="s.paidBy">, by {{ s.paidBy }}</template></span>
          <span v-if="s.handedOverBy"><small>Handed over by</small>{{ s.handedOverBy }}</span>
        </div>
      </div>
      <table class="sb-tt" style="width: 100%">
        <tbody>
          <tr v-for="l in view.lines" :key="l.label"><td>{{ l.label }}<template v-if="l.sub"><br /><small class="muted">{{ l.sub }}</small></template></td><td style="text-align: right">{{ l.neg ? '-' : '' }}{{ pkr(l.amount) }}</td></tr>
          <tr><td><b>Gross pay</b></td><td style="text-align: right"><b>{{ pkr(view.gross) }}</b></td></tr>
          <tr><td><b>Total deductions</b></td><td style="text-align: right"><b>{{ view.deductions ? "-" : "" }}{{ pkr(view.deductions) }}</b></td></tr>
        </tbody>
      </table>
      <div class="sc-net"><span><small>NET PAYABLE</small></span><b>{{ pkr(view.net) }}</b></div>
      <div v-if="!piece" class="sb-bal"><div v-for="t in view.time" :key="t.label"><span>{{ t.label }}</span><b>{{ t.value }}</b></div></div>
      <section v-if="piece && lines.length" class="sc-sec" data-testid="piece-lines">
        <div class="sc-st">PIECE LINES</div>
        <div v-for="(l, i) in lines" :key="i" class="sc-ln"><span><b>{{ l.articleCode || 'Any article' }}</b><small>{{ l.qty }} pieces at {{ (Number(l.ratePaisa) / 100).toFixed(2) }} each, {{ (l.passes || []).length }} gate pass{{ (l.passes || []).length === 1 ? '' : 'es' }}</small></span><span class="a">{{ pkr(l.amount) }}</span></div>
      </section>
      <section v-if="purchases.length" class="sc-sec" data-testid="purchase-lines">
        <div class="sc-st">PURCHASES ON THIS PAYSLIP</div>
        <div v-for="p in purchases" :key="p.id" class="sc-ln"><span>{{ p.id }}</span><span class="a neg">- {{ pkr(p.finalPrice) }}</span></div>
      </section>
      <p v-if="s.otherNote" class="muted" style="margin: 0; font-size: 12.5px">Other deduction: {{ s.otherNote }}</p>
      <p v-if="applied" class="muted" style="margin: 0; font-size: 12.5px" data-testid="applied">{{ applied }}</p>
      <div v-if="notes.length" class="bn amber" role="status" data-testid="pay-notes"><span>{{ notes.join(' ') }}</span></div>
      <div v-if="err" class="bn red" role="alert" data-testid="slip-error"><span>{{ err }}</span></div>
      <div v-if="paying" class="sc-pf" data-testid="pay-form">
        <div class="kf"><label for="pf-on">Paid on</label><input id="pf-on" v-model="form.paidOn" class="inp kin" type="date" :max="ps.today" /></div>
        <div class="kf"><label for="pf-by">Handed over by</label><input id="pf-by" v-model="form.by" class="inp kin" type="text" maxlength="60" placeholder="Name" /></div>
        <div class="krow" style="grid-column: 1 / -1"><button class="btn pri" type="button" data-act="paynow" :disabled="ps.busy || off" @click="pay">Pay now</button><button class="btn" type="button" data-act="paycancel" @click="paying = false">Cancel</button></div>
      </div>
      <WriteOff v-if="ps.canView && off && (state === 'draft' || state === 'approved')" :text="SWITCH_OFF_TEXT" testid="switch-off" />
      <p v-else-if="ps.canView && state === 'draft'" class="muted" style="margin: 0; font-size: 12.5px">Editing and recalculating a draft is done in GRVY Ops, HRM, Payroll.</p>
    </div>
    <template #footer>
      <template v-if="ps.canView">
        <template v-if="state === 'draft'"><button class="btn pri" type="button" data-act="approve" :disabled="ps.busy || off" @click="approve">Approve</button></template>
        <template v-else-if="state === 'approved'">
          <button class="btn" type="button" data-act="unapprove" :disabled="ps.busy || off" @click="unapprove">Unapprove</button>
          <button class="btn pri" type="button" data-act="markpaid" :disabled="ps.busy || off || paying" @click="startPay">Mark paid</button>
        </template>
      </template>
      <button class="btn out" type="button" :disabled="printing" title="Opens the print dialog; choose Save as PDF" data-testid="slip-pdf" @click="downloadPdf">Download PDF</button>
      <span style="flex: 1"></span>
      <button class="btn pri" type="button" data-close @click="emit('close')">Close</button>
    </template>
  </Dialog>
</template>
