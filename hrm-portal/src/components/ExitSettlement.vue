<script setup lang="ts">
// The exit Settlement panel (Phase 7 screen, approved mock screen 3). Every figure comes from the store's preview (hexitSettle through hexitPrepareBuild): nothing is
// worked out here. Save draft = store.prepare, Approve = store.approve (a second person when the net is above 0), Print statement = the A4 page in logic/exitStatementHtml.ts.
import { computed, onMounted, ref, watch } from 'vue'
import { useStore } from '@/data/provider'
import { useExitsStore, type ExitRow } from '@/stores/exits'
import { useEmployeesStore } from '@/stores/employees'
import { useActor } from '@/stores/p6'
import { useToast } from '@/composables'
import * as X from '@/logic/exits'
import { pkr } from '@/logic/payslip'
import { fmtDate } from '@/logic/format'
import { buildExitStatementHtml } from '@/logic/exitStatementHtml'
import { printHtmlInFrame } from '@/components/printPayslip'
import { whyOff } from '@/data/offReasons'

const props = defineProps<{ row: ExitRow }>()
const xs = useExitsStore()
const emps = useEmployeesStore()
const store = useStore()
const who = useActor()
const toast = useToast()

const st = computed(() => props.row.settlement)
const saved = computed(() => (st.value && st.value.figures && typeof st.value.figures.pendingSalary === 'number' ? (st.value as Record<string, any>) : null))
const approved = computed(() => saved.value?.state === 'approved')
const editable = computed(() => props.row.status === 'clearance' && !approved.value && xs.pol.active)
const can = computed(() => editable.value && xs.writeOn && !who.readOnly.value && xs.canManage)
/** why Save and Approve cannot act on an open settlement: the role first, then the switch (a locked settlement needs no reason) */
const offTip = computed(() => (editable.value ? whyOff({ role: !xs.canManage || who.readOnly.value, off: !xs.writeOn }) : undefined))

const payFrom = ref('')
const other = ref('')
const otherNote = ref('')
/** simple piece pay: this person has no basic, so the pay for the unpaid days is typed (whole rupees) with what it covers */
const byPiece = computed(() => (emps.byId(props.row.employeeId) as Record<string, any> | null)?.payType === 'piecesimple')
const piecePay = ref('')
const pieceNote = ref('')
const msg = ref('')
const err = ref('')
const pv = ref<{ ok: boolean; message: string; settlement?: Record<string, any> } | null>(null)
const slips = ref<Array<Record<string, any>>>([])
let seq = 0

function fromSaved() {
  const i = saved.value?.input
  if (!i) return false
  payFrom.value = i.payFrom || ''
  other.value = i.otherDeduction ? String(i.otherDeduction) : ''
  otherNote.value = i.otherNote || ''
  piecePay.value = i.piecePay === undefined ? '' : String(i.piecePay)
  pieceNote.value = i.pieceNote || ''
  return true
}
const input = () => ({ payFrom: payFrom.value, otherDeduction: other.value, otherNote: otherNote.value, ...(byPiece.value ? { piecePay: piecePay.value, pieceNote: pieceNote.value } : {}) })
async function refresh() {
  const n = ++seq
  const r = await xs.preview(props.row._id, input())
  if (n === seq) pv.value = r
}
async function loadSlips() {
  try {
    slips.value = await store.value.listRaw<Record<string, any>>('Payslip Record', { employeeId: props.row.employeeId }, { fresh: true })
  } catch {
    slips.value = []
  }
}
onMounted(async () => {
  if (!fromSaved()) payFrom.value = await xs.suggestPayFrom(props.row._id)
  await loadSlips()
  await refresh()
})
watch([payFrom, other, otherNote, piecePay, pieceNote], () => void refresh())

const conflicts = computed(() => (payFrom.value ? X.hexitSlipConflicts(slips.value, payFrom.value, props.row.lastWorkingDay) : []))
/** the figures on screen: the live preview while it is valid, else what was saved */
const f = computed<Record<string, any> | null>(() => (pv.value?.ok && pv.value.settlement ? pv.value.settlement.figures : saved.value ? saved.value.figures : null))
const bad = computed(() => (pv.value && !pv.value.ok && !conflicts.value.length ? pv.value.message : ''))
const needReason = computed(() => Number(other.value) > 0 && otherNote.value.trim().length < X.HEXIT_REASON_MIN)
const dirty = computed(() => {
  const i = saved.value?.input
  if (!i) return true
  return i.payFrom !== payFrom.value || Number(i.otherDeduction || 0) !== Math.round(Number(other.value) || 0) || (i.otherNote || '') !== otherNote.value.trim() || (byPiece.value && (String(i.piecePay ?? '') !== String(piecePay.value).trim() || (i.pieceNote || '') !== pieceNote.value.trim()))
})
const valid = computed(() => !!pv.value?.ok && !conflicts.value.length && !needReason.value)
const net = computed(() => Number(f.value?.net || 0))
const second = computed(() => saved.value?.state === 'prepared' && net.value > 0 && String(saved.value.preparedBy) === who.u.value)
const canApprove = computed(() => can.value && saved.value?.state === 'prepared' && !dirty.value && valid.value && !second.value)
const outstanding = computed(() => Number(f.value?.advance?.outstanding || 0) + Number(f.value?.loan?.outstanding || 0))
const label = computed(() => (approved.value ? 'approved' : saved.value?.state === 'prepared' ? 'draft saved' : 'not started'))
const hint = computed(() => {
  if (approved.value) return 'Approved and locked. Print the statement for the employee to sign.'
  if (needReason.value) return 'Approve is off: add a reason for the other deduction.'
  if (conflicts.value.length) return 'Save and Approve are off until the payslip overlap is dealt with.'
  if (second.value) return 'A second person must approve this settlement: you prepared it. Ask another approver.'
  if (saved.value?.state === 'prepared' && dirty.value) return 'Approve is off: save the draft again first.'
  if (!saved.value) return 'Approve is off: save the draft first.'
  return ''
})

async function save() {
  err.value = msg.value = ''
  const r = await xs.prepare(props.row._id, input(), props.row.rev)
  if (r.ok) toast(r.message)
  else err.value = r.message
}
async function approve() {
  err.value = msg.value = ''
  const r = await xs.approve(props.row._id, '', props.row.rev)
  if (r.ok) toast(r.message)
  else err.value = r.message
}
async function print() {
  const fig = f.value
  if (!fig) return
  const html = buildExitStatementHtml({ employeeName: props.row.employeeName, employeeId: props.row.employeeId, typeLabel: X.hexitTypeLabel(props.row.type), lastWorkingDay: props.row.lastWorkingDay, figures: fig,
    state: dirty.value || !saved.value ? 'draft' : String(saved.value.state), preparedByName: saved.value?.preparedByName || who.name.value, approvedByName: saved.value?.approvedByName || '', issuedDate: xs.today })
  try {
    await printHtmlInFrame(html, 'Final settlement ' + props.row.employeeName)
  } catch {
    err.value = 'The print window could not be opened.'
  }
}
const d = (v?: string) => (v ? fmtDate(v) : '-')
</script>

<template>
  <section class="sc-panel" data-testid="settle-panel">
    <div class="r"><b>Settlement</b><span class="pill amber" data-testid="settle-state">Settlement {{ label }}</span></div>
    <div v-if="conflicts.length" class="bn red" role="alert" data-testid="settle-conflict"><span><b>A payslip overlaps the last pay period.</b> The {{ conflicts[0].status }} payslip covers {{ d(conflicts[0].start) }} to {{ d(conflicts[0].end) }}, and this settlement pays from {{ d(payFrom) }} to {{ d(row.lastWorkingDay) }}. Those days would be paid twice. Start the settlement the day after the payslip, or deal with the payslip first.</span></div>
    <div class="kform" style="grid-template-columns: 1fr 1fr">
      <div class="kf"><label :for="'sp-' + row._id">First day not yet paid</label><input :id="'sp-' + row._id" v-model="payFrom" class="inp" type="date" :disabled="!editable" data-testid="settle-payfrom" /></div>
    </div>
    <div v-if="byPiece" class="kform" style="grid-template-columns: 1fr 1fr" data-testid="settle-piece">
      <div class="kf"><label :for="'pp-' + row._id">Piece pay for the unpaid days (PKR, 0 if none)</label><input :id="'pp-' + row._id" v-model="piecePay" class="inp" type="number" min="0" step="1" :disabled="!editable" data-testid="settle-piecepay" /></div>
      <div class="kf"><label :for="'pn-' + row._id">What the piece pay is for (pieces cut and the price)</label><input :id="'pn-' + row._id" v-model="pieceNote" class="inp" maxlength="300" :disabled="!editable" data-testid="settle-piecenote" /></div>
    </div>
    <div v-if="bad" class="bn amber" role="status" data-testid="settle-error"><span>{{ bad }}</span></div>
    <template v-if="f">
      <div class="r" data-testid="settle-pending"><span v-if="f.pieceSimple">Piece pay<small class="muted" style="display: block">Pieces cut up to {{ d(f.payTo) }}, typed by the preparer<template v-if="f.pieceSimple.note">: {{ f.pieceSimple.note }}</template></small></span><span v-else>Pending salary<small class="muted" style="display: block">Days counted {{ d(f.payFrom) }} to {{ d(f.payTo) }}: <b data-testid="settle-days">{{ f.payableDays }}</b> days at {{ pkr(f.dailyRate) }} a day</small></span><span>{{ pkr(f.pendingSalary) }}</span></div>
      <div class="r" data-testid="settle-gratuity"><span>Gratuity<small class="muted" style="display: block"><template v-if="f.gratuity?.amount > 0">{{ f.gratuity.years }} completed years, row for {{ f.gratuity.minYears }} years in the gratuity table: {{ f.gratuity.daysPerYear }} days of pay per year</template><template v-else>{{ f.gratuity?.note }}</template></small></span><span>{{ pkr(f.gratuity?.amount || 0) }}</span></div>
      <div class="r"><b>Total due to employee</b><b data-testid="settle-gross">{{ pkr(f.gross) }}</b></div>
      <p style="margin: 10px 0 4px"><b>Deductions, taken in this order</b></p>
      <div class="r" data-testid="settle-adv"><span>1. Advance owed<small class="muted" style="display: block">Balance {{ pkr(f.advance.balance) }}, taken from the record</small></span><span>{{ pkr(f.advance.recovered) }}</span></div>
      <div class="r" data-testid="settle-loan"><span>2. Loan balance<small class="muted" style="display: block">Balance {{ pkr(f.loan.balance) }}, taken from the record</small></span><span>{{ pkr(f.loan.recovered) }}</span></div>
    </template>
    <div class="kform" style="grid-template-columns: 1fr 1fr">
      <div class="kf"><label :for="'so-' + row._id">3. Other deduction</label><input :id="'so-' + row._id" v-model="other" class="inp" type="number" min="0" :disabled="!editable" data-testid="settle-other" /></div>
      <div class="kf"><label :for="'sr-' + row._id">Reason for other deduction <span v-if="needReason" style="color: var(--r-fg)" data-testid="settle-req">(required)</span></label><input :id="'sr-' + row._id" v-model="otherNote" class="inp" maxlength="300" placeholder="Required when other is not zero" :disabled="!editable" data-testid="settle-reason" /></div>
    </div>
    <template v-if="f">
      <div class="r"><span>Total deductions</span><span data-testid="settle-ded">{{ pkr(f.deductions) }}</span></div>
      <div class="r" data-testid="settle-out"><span>Outstanding, not recoverable<small class="muted" style="display: block">What is still owed after everything due is used up. Written off, not carried.</small></span><span>{{ pkr(outstanding) }}</span></div>
      <div class="r"><b>Net payable</b><b data-testid="settle-net">{{ pkr(f.net) }}</b></div>
    </template>
    <div v-if="err" class="se-err" role="alert" data-testid="settle-err">{{ err }}</div>
    <p v-if="hint" class="muted" style="font-size: 12.5px; margin: 8px 0 0" data-testid="settle-msg">{{ hint }}</p>
    <div class="f">
      <button class="btn out sm" type="button" data-testid="settle-save" :disabled="xs.busy || !can || !valid" :title="offTip" @click="save">Save draft</button>
      <button class="btn pri sm" type="button" data-testid="settle-approve" :disabled="xs.busy || !canApprove" :title="offTip" @click="approve">Approve</button>
      <button class="btn out sm" type="button" data-testid="settle-print" :disabled="!f" @click="print">Print statement</button>
    </div>
  </section>
</template>
