<script setup lang="ts">
// One payslip for payroll staff: how the pay was worked out (the stored figures), the draft bar (Save draft, Recalculate, Approve; components/DraftBar.vue), then Unapprove and Mark paid.
// Display of money is the stored slip; the actions are stores/payrollWriter.ts (ports of the main app's writers) and run only with VITE_PAYROLL_WRITE. Piece and overtime payslips are
// still made and approved in GRVY Ops (the writer says so when asked). Opened with no stored slip (`slipId` empty, `empId` + `periodStart` given) it shows the slip computed in memory, chip
// "Not saved yet": nothing is written on open; Save draft and Approve (owners) are the explicit writes, and Approve saves the draft first when there is none.
import DraftBar from '@/components/DraftBar.vue'
import { computed, ref, onMounted, watch } from 'vue'
import Dialog from './Dialog.vue'
import { usePayrollStore } from '@/stores/payroll'
import { useToast } from '@/composables'
import { useEmployeesStore } from '@/stores/employees'
import { payHoldText } from '@/logic/holidays'
import { fromStored } from '@/data/registry'
import { slipView, slipCapNote, pkr, simplePriceText, type SlipRecord } from '@/logic/payslip'
import { slipState, STATE_CHIP, fmtPKR, attendanceWarning, loanIsVariable, loanTypedText, loanTypedInput } from '@/logic/payroll'
import { whenText, stamp } from '@/logic/dates'
import { staffLabel } from '@/logic/staffLabel'
import { useSession } from '@/auth/session'
import { printPayslip } from '@/components/printPayslip'
import { whyOff } from '@/data/offReasons'
import { payNoCheckReason, payUnchecked } from '@/stores/payrollWriter'
import LoaderLogo from '@/components/LoaderLogo.vue'

const props = defineProps<{ slipId: string; empId?: string; periodStart?: string }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const ps = usePayrollStore()
const emps = useEmployeesStore()
const toast = useToast()
const session = useSession()
const isStaff = computed(() => session.role.value !== 'worker') // a worker sees HR, never the approver's name
/** The stored slip being shown; once a preview is saved, its id. */
const curId = ref(props.slipId)
/** No stored slip yet: the slip computed in memory (writer previewDraft), or the plain reason it cannot be computed. */
const preview = ref<Record<string, any> | null>(null)
const previewMsg = ref('')
const loading = ref(false)
async function loadPreview() {
  if (curId.value || !props.empId || !props.periodStart) return
  loading.value = true
  previewMsg.value = ''
  const r = await ps.previewDraft(props.empId, props.periodStart, slipInput.value)
  loading.value = false
  if (r.ok) preview.value = r.slip
  else { preview.value = null; previewMsg.value = r.message }
}
onMounted(() => void loadPreview())
const stored = computed(() => ps.byId(curId.value))
/** The slip worked out with a loan installment typed but not saved yet (in memory; nothing written). */
const typedSlip = ref<Record<string, any> | null>(null)
const s = computed(() => typedSlip.value || stored.value || preview.value)
const unsaved = computed(() => !stored.value && !!preview.value)
function savedAs(id: string) {
  curId.value = id
  preview.value = null
}

// ---- the installment of a VARIABLE loan (a loan with no fixed installment): the owner types what is taken from this slip, like the main app's payslip screen ----
// Only on a slip that can still change (not saved yet, or a draft), only for owners; an approved or paid slip is locked and only shows what was entered.
const base = computed(() => stored.value || preview.value)
const loanVar = computed(() => loanIsVariable(base.value))
const draftOpen = computed(() => !!base.value && (unsaved.value || slipState(base.value) === 'draft'))
const loanEditable = computed(() => loanVar.value && draftOpen.value && ps.canProcess && ps.writeOn)
const loanText = ref<string | number>('')
/** A number input hands v-model a number: the text is always read as a string. */
const loanStr = computed(() => String(loanText.value ?? ''))
/** What the box held when the slip was loaded or last saved. */
const loanBase = ref('')
const loanDirty = computed(() => loanEditable.value && loanStr.value.trim() !== loanBase.value.trim())
/** The input every Save draft, Recalculate, Approve and preview carries; {} when there is no variable loan to type for. */
const loanInput = computed<Record<string, unknown>>(() => (loanEditable.value ? loanTypedInput(loanStr.value) : {}))
const loanBal = computed(() => Number(base.value?.deductionDetail?.loan?.balanceBefore) || 0)
const loanTaken = computed(() => Number(s.value?.loanDeduction) || 0)
const loanTypedNum = computed(() => (loanStr.value.trim() === '' ? NaN : Number(loanStr.value)))
const loanCapped = computed(() => loanDirty.value && Number.isFinite(loanTypedNum.value) && Math.round(loanTypedNum.value) > loanTaken.value)
const loanMsg = ref('')
// ---- the owner's override of the deduction cap: only for owners, only on a slip that can still change, only where the cap applies (or an override is already on it) ----
const capD = computed(() => (base.value?.deductionDetail || {}) as Record<string, any>)
const capSaved = computed(() => String(capD.value.capOverride?.reason || '').trim())
const capPct = computed(() => Number(capD.value.cap?.pct) || 50)
const capShown = computed(() => ps.canProcess && draftOpen.value && !!capD.value.cap && (capD.value.cap.applied === true || !!capSaved.value || capOn.value))
const capEditable = computed(() => capShown.value && ps.writeOn)
const capOn = ref(false)
const capWhy = ref('')
const capTouched = ref(false)
const capDirty = computed(() => capShown.value && (capOn.value !== !!capSaved.value || capWhy.value.trim() !== capSaved.value))
/** A ticked box with no reason blocks Save draft, Recalculate and Approve (and the figures keep the cap until a reason is typed). */
const capBlocked = computed(() => (capShown.value && capOn.value && !capWhy.value.trim() ? 'Type the reason for lifting the cap first.' : ''))
/** What the writer is told about the override: the ticked box with its reason, or an explicit "off" when a stored override is being taken away. */
const capInput = computed<Record<string, unknown>>(() => {
  if (!capShown.value) return {}
  if (capOn.value && capWhy.value.trim()) return { capOverride: { on: true, reason: capWhy.value.trim() } }
  if (!capOn.value && capSaved.value) return { capOverride: { on: false } }
  return {}
})
/** Everything typed on the slip that Save draft, Recalculate, Approve and the preview carry. */
const slipInput = computed<Record<string, unknown>>(() => ({ ...loanInput.value, ...capInput.value }))
const inputDirty = computed(() => loanDirty.value || capDirty.value)
function resetLoanText() {
  loanText.value = loanTypedText(base.value)
  loanBase.value = loanStr.value
  capOn.value = !!capSaved.value
  capWhy.value = capSaved.value
  capTouched.value = false
  typedSlip.value = null
  loanMsg.value = ''
}
let loanTimer: ReturnType<typeof setTimeout> | undefined
let loanSeq = 0
watch([loanText, capOn, capWhy], () => {
  if (!loanEditable.value && !capEditable.value) return
  clearTimeout(loanTimer)
  const seq = ++loanSeq
  loanTimer = setTimeout(async () => {
    if (!inputDirty.value || capBlocked.value) { typedSlip.value = null; loanMsg.value = ''; return }
    const b = base.value
    const r = await ps.previewDraft(String(b!.employeeId), String(b!.periodStart), slipInput.value)
    if (seq !== loanSeq) return
    if (r.ok) { typedSlip.value = r.slip; loanMsg.value = '' } else { typedSlip.value = null; loanMsg.value = r.message }
  }, 300)
})
// a slip that arrives (opened, saved, recalculated, approved) sets the box to what it holds
watch(() => [base.value?._id, base.value?.updatedAt, base.value?.status] as const, resetLoanText, { immediate: true })
const rec = computed(() => (s.value ? fromStored<SlipRecord>('Salary Slip', { id: s.value._id, ...s.value }) : null))
const view = computed(() => (rec.value ? slipView(rec.value) : null))
const printing = ref(false)
async function downloadPdf() {
  if (!rec.value || printing.value) return
  printing.value = true
  try { await printPayslip(rec.value) } catch { err.value = 'The PDF could not be opened. Allow pop-ups and printing for this site, then try again.' } finally { printing.value = false }
}
const chip = computed(() => (unsaved.value ? { label: 'Not saved yet', theme: 'gray' } : s.value ? STATE_CHIP[slipState(s.value)] : STATE_CHIP.draft))
const attWarn = computed(() => attendanceWarning(s.value))
const state = computed(() => (s.value ? slipState(s.value) : 'draft'))
const err = ref('')
const notes = ref<string[]>([])
const paying = ref(false)
const form = ref({ paidOn: ps.today, by: '', why: '' })
const piece = computed(() => s.value?.payType === 'piece')
/** Simple piece pay: the variant lines typed on the payslip (pieces cut x price each). Read only here; they are made in the main app. */
const simple = computed(() => s.value?.payType === 'piecesimple')
const simpleLines = computed<Array<Record<string, any>>>(() => (Array.isArray(s.value?.pieceSimpleLines) ? (s.value!.pieceSimpleLines as Array<Record<string, any>>) : []))
const lines = computed<Array<Record<string, any>>>(() => (Array.isArray(s.value?.pieceLines) ? (s.value!.pieceLines as Array<Record<string, any>>) : []))
const applied = computed(() => {
  const a = s.value?.applied
  return a && (a.advance > 0 || a.loan > 0) ? `Taken from balances: ${[a.advance > 0 ? 'advance ' + fmtPKR(a.advance) : '', a.loan > 0 ? 'loan ' + fmtPKR(a.loan) : ''].filter(Boolean).join(' and ')}.` : ''
})
/** What the person still owes, read from the employee record: shown on a payslip that is not paid yet, so whoever opens a due pay sees the loan and the advance that are pending (read only). */
const owing = computed(() => {
  if (!s.value || state.value === 'paid' || state.value === 'paidout') return null
  const e = ps.empRows.find((x) => x._id === s.value!.employeeId)
  const n = (v: unknown) => Math.max(0, Math.round(Number(v) || 0))
  const loan = n(e ? e.loanBalance : s.value.deductionDetail?.loan?.balanceBefore)
  const adv = n(e ? e.advanceBalance : s.value.deductionDetail?.advance?.balanceBefore)
  const monthly = n(e ? e.loanMonthlyDeduction : 0)
  return loan > 0 || adv > 0 ? { loan, adv, monthly } : null
})
const capNote = computed(() => (rec.value ? slipCapNote(rec.value) : null))
const purchases = computed(() => (s.value?.deductionDetail?.purchases?.items as Array<{ id: string; finalPrice: number }> | undefined) || [])
const off = computed(() => !ps.writeOn)
const offTip = computed(() => whyOff({ off: off.value }))

type Done = { ok: boolean; message: string; notes?: string[]; settled?: Promise<Done> }
async function act(p: Promise<Done>) {
  err.value = ''
  notes.value = []
  const r = await p
  if (r.ok) {
    toast(r.message)
    notes.value = r.notes || []
    paying.value = false
    // An instant action (Mark paid) answers before its write has landed: if the write is refused, the store has already put the slip back, so say why.
    void r.settled?.then((d) => {
      if (d.ok) notes.value = d.notes || []
      else { err.value = d.message; toast('Not saved: ' + d.message) }
    })
  } else err.value = r.message
}
/** With no stored draft, Approve saves the previewed slip as a draft (owners only; the writer refuses anyone else) and approves that draft in one action. */
async function approve() {
  if (capBlocked.value) { err.value = capBlocked.value; return }
  if (unsaved.value) {
    err.value = ''
    const r = await ps.saveDraft(String(s.value!.employeeId), String(s.value!.periodStart), undefined, slipInput.value)
    if (!r.ok) { err.value = r.message; return }
    toast('Draft saved')
    savedAs(r.id)
    return act(ps.approve(r.id, Number(ps.byId(r.id)?.rev ?? r.rev) || 0))
  }
  // a typed installment that is not saved yet: the draft is made again with it first, so the amount approved is the amount shown
  if (inputDirty.value) {
    err.value = ''
    const r = await ps.saveDraft(String(s.value!.employeeId), String(s.value!.periodStart), Number(stored.value?.rev) || 0, slipInput.value)
    if (!r.ok) { err.value = r.message; return }
    toast('Draft saved')
    return act(ps.approve(curId.value, Number(ps.byId(curId.value)?.rev ?? r.rev) || 0))
  }
  return act(ps.approve(curId.value, Number(s.value?.rev) || 0))
}
/** Why Approve is off: a holiday of this period is still expected. The writer checks it again when Approve is pressed. */
const holidayHold = computed(() => (ps.canView && s.value && (state.value === 'draft' || unsaved.value) ? payHoldText(emps.policy?.holidays, String(s.value.periodStart), String(s.value.periodEnd)) : ''))
// ---- the second check (Afnan or Ammar look at an approved slip before it can be paid) ----
/** An approved slip with no valid check (not checked, or the net moved since): Mustafa may still pay it, but only with a typed reason, which is kept on the slip. */
const unchecked = computed(() => state.value === 'approved' && payUnchecked(s.value))
const whyOk = computed(() => !!payNoCheckReason(form.value.why))
const paidNoCheck = computed(() => state.value === 'paid' && s.value?.paidWithoutCheck === true && isStaff.value && ps.canView)
const checked = computed(() => state.value === 'approved' && !!s.value?.checkedBy)
/** Why the Check slip button is off: only Afnan or Ammar, and never the person who approved the slip. */
const checkWhy = computed(() => (!ps.canCheck || (s.value?.approvedBy && s.value.approvedBy === ps.me) ? 'Someone else must check this.' : ''))
/** A draft whose last history entry says the check was cleared (the slip was changed or unapproved after a check). */
const clearedCheck = computed(() => {
  const h = s.value?.manualAdjustments
  return state.value === 'draft' && Array.isArray(h) && h.length > 0 && h.some((x: Record<string, any>) => x && x.reason === 'check cleared')
})
const check = () => act(ps.check(curId.value, Number(s.value?.rev) || 0, Number(s.value?.netPayable)))
const unapprove = () => act(ps.unapprove(curId.value, Number(s.value?.rev) || 0))
const pay = () => act(ps.pay(curId.value, { paidOn: form.value.paidOn, handedOverBy: form.value.by, ...(unchecked.value ? { paidWithoutCheckReason: form.value.why } : {}) }))
function startPay() {
  err.value = ''
  form.value = { paidOn: ps.today, by: '', why: '' }
  paying.value = true
}
</script>

<template>
  <Dialog v-if="s && view" :title="`Payslip, ${s.periodLabel || s.month || s._id}`" @close="emit('close')">
    <div class="sc-slip" data-testid="slip-detail">
      <div class="sc-sh">
        <span class="sc-kick">{{ s.employeeName }}</span>
        <h2>{{ s.periodLabel }} <span class="pill" :class="chip.theme" data-testid="slip-state">{{ chip.label }}</span><template v-if="isStaff && ps.canView"><span v-if="checked" class="ck-tag" data-testid="check-tag">Checked by {{ s.checkedByName || s.checkedBy }}</span><span v-else-if="state === 'approved'" class="ck-tag wait" data-testid="check-tag">Waiting for check</span><span v-else-if="clearedCheck" class="ck-tag wait" data-testid="check-tag">Earlier check cleared</span></template><span v-if="paidNoCheck" class="ck-tag wait" data-testid="nocheck-tag">Paid without check</span></h2>
        <div class="sc-meta">
          <span><small>Pay day</small>{{ s.payDay ? whenText(s.payDay) : '-' }}</span>
          <span><small>Pay type</small>{{ piece ? 'Piece rate' : simple ? 'Piece rate (pieces × price)' : 'Fixed salary' }}</span>
          <span><small>Grade</small>{{ s.paygrade || '-' }}</span>
          <span><small>Department</small>{{ s.department || '-' }}</span>
          <span v-if="s.approvedByName"><small>Approved by</small>{{ staffLabel(s.approvedByName, isStaff) }}<template v-if="s.approvedAt">, {{ stamp(s.approvedAt) }}</template></span>
          <span v-if="isStaff && ps.canView && checked"><small>Checked by</small>{{ staffLabel(s.checkedByName || s.checkedBy, isStaff) }}<template v-if="s.checkedAt">, {{ stamp(s.checkedAt) }}</template></span>
          <span v-if="state === 'paid' || state === 'paidout'"><small>Paid</small>{{ s.paidOn ? whenText(s.paidOn) : '-' }}<template v-if="s.paidBy">, by {{ staffLabel(s.paidBy, isStaff) }}</template></span>
          <span v-if="paidNoCheck" data-testid="nocheck-meta"><small>Paid without check</small>{{ s.paidWithoutCheckReason }}<template v-if="s.paidWithoutCheckByName">, by {{ staffLabel(s.paidWithoutCheckByName, isStaff) }}</template><template v-if="s.paidWithoutCheckAt">, {{ stamp(s.paidWithoutCheckAt) }}</template></span>
          <span v-if="s.handedOverBy"><small>Handed over by</small>{{ staffLabel(s.handedOverBy, isStaff) }}</span>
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
      <div v-if="!piece && !simple" class="sb-bal"><div v-for="t in view.time" :key="t.label"><span>{{ t.label }}</span><b>{{ t.value }}</b></div></div>
      <div v-if="owing" class="sb-bal" data-testid="owing">
        <div v-if="owing.loan > 0"><span>Loan balance pending</span><b data-testid="owing-loan">{{ fmtPKR(owing.loan) }}</b></div>
        <div v-if="owing.loan > 0"><span>Monthly installment</span><b data-testid="owing-monthly">{{ owing.monthly > 0 ? fmtPKR(owing.monthly) : 'Not fixed' }}</b></div>
        <div v-if="owing.adv > 0"><span>Advance balance pending</span><b data-testid="owing-adv">{{ fmtPKR(owing.adv) }}</b></div>
      </div>
      <section v-if="piece && lines.length" class="sc-sec" data-testid="piece-lines">
        <div class="sc-st">PIECE LINES</div>
        <div v-for="(l, i) in lines" :key="i" class="sc-ln"><span><b>{{ l.articleCode || 'Any article' }}</b><small>{{ l.qty }} pieces at {{ (Number(l.ratePaisa) / 100).toFixed(2) }} each, {{ (l.passes || []).length }} gate pass{{ (l.passes || []).length === 1 ? '' : 'es' }}</small></span><span class="a">{{ pkr(l.amount) }}</span></div>
      </section>
      <section v-if="simple" class="sc-sec" data-testid="simple-piece-lines">
        <div class="sc-st">PIECE PAY</div>
        <div v-for="(l, i) in simpleLines" :key="i" class="sc-ln"><span><b>{{ l.variant || '-' }}</b><small>{{ l.qty }} {{ Number(l.qty) === 1 ? 'piece' : 'pieces' }} at {{ simplePriceText(l) }} each</small></span><span class="a">{{ pkr(l.amount) }}</span></div>
        <div v-if="!simpleLines.length" class="muted" style="font-size: 12.5px">No pieces are entered on this payslip.</div>
        <div class="sc-ln"><span><b>Piece pay (gross)</b></span><span class="a">{{ pkr(Number(s.pieceSimpleGross ?? s.grossSalary ?? 0)) }}</span></div>
        <p v-if="s.zeroPayReason" class="muted" style="margin: 6px 0 0; font-size: 12.5px" data-testid="zero-pay-reason">Reason for PKR 0: {{ s.zeroPayReason }}</p>
      </section>
      <section v-if="purchases.length" class="sc-sec" data-testid="purchase-lines">
        <div class="sc-st">PURCHASES ON THIS PAYSLIP</div>
        <div v-for="p in purchases" :key="p.id" class="sc-ln"><span>{{ p.id }}</span><span class="a neg">- {{ pkr(p.finalPrice) }}</span></div>
      </section>
      <p v-if="capNote && !capShown" class="muted" style="margin: 0; font-size: 12.5px" data-testid="slip-capped">{{ capNote.en }}</p>
      <div v-if="capShown" class="bn amber cap-flag" role="status" data-testid="cap-flag">
        <b>{{ capOn && capWhy.trim() && !capBlocked ? 'Overridden' : 'Capped' }}</b>
        <span data-testid="slip-capped">{{ capNote ? capNote.en : `Capped at ${capPct}% of pay, rest carried to next payslip` }}</span>
        <label class="cap-ovr"><input v-model="capOn" type="checkbox" :disabled="!capEditable" data-testid="cap-override" /> Override {{ capPct }}% cap (owner only)</label>
      </div>
      <div v-if="capShown && capOn" class="kf" :class="{ 'cap-bad': capTouched && !!capBlocked }" data-testid="cap-reason-box">
        <label for="cap-why">Reason for the override (required, saved with the payslip)</label>
        <textarea id="cap-why" v-model="capWhy" class="inp" maxlength="200" rows="2" placeholder="Why is the cap being lifted for this payslip?" :disabled="!capEditable" data-testid="cap-reason" @blur="capTouched = true" @input="capTouched = true"></textarea>
        <small v-if="capTouched && capBlocked" class="cap-err" role="alert" data-testid="cap-reason-error">A reason is needed before the cap can be lifted.</small>
      </div>
      <p v-if="s.otherNote" class="muted" style="margin: 0; font-size: 12.5px">Other deduction: {{ s.otherNote }}</p>
      <p v-if="applied" class="muted" style="margin: 0; font-size: 12.5px" data-testid="applied">{{ applied }}</p>
      <section v-if="loanVar" class="sc-sec" data-testid="loan-variable">
        <div class="sc-st">LOAN INSTALLMENT (NO FIXED AMOUNT)</div>
        <div v-if="loanEditable" class="kf">
          <label for="ls-loan">Deduct this month</label>
          <input id="ls-loan" v-model="loanText" class="inp kin" type="number" inputmode="numeric" step="1" min="0" :max="loanBal || undefined" placeholder="0" data-testid="loan-typed" />
          <small class="muted">This loan has no fixed installment: type what is taken now. Blank means none entered; 0 means none this month. Loan balance {{ fmtPKR(loanBal) }}.</small>
        </div>
        <p v-else class="muted" style="margin: 0; font-size: 12.5px" data-testid="loan-variable-note">Loan installment is variable: {{ loanTaken > 0 ? `${fmtPKR(loanTaken)} entered on this payslip` : 'none was entered' }}.{{ draftOpen && !ps.canProcess ? ' An owner types it.' : '' }}</p>
        <p v-if="loanCapped" class="muted" style="margin: 0; font-size: 12.5px" data-testid="loan-capped">Only {{ fmtPKR(loanTaken) }} can be taken: no more than the loan balance or the pay that is left after the advance.</p>
        <p v-if="loanDirty && !loanMsg" class="muted" style="margin: 0; font-size: 12.5px" data-testid="loan-unsaved">Not saved yet: Save draft, Recalculate or Approve keeps {{ loanStr.trim() === '' ? 'none entered' : fmtPKR(loanTaken) }}.</p>
        <div v-if="loanMsg" class="bn red" role="alert" data-testid="loan-error"><span>{{ loanMsg }}</span></div>
      </section>
      <p v-if="isStaff && ps.canView && state === 'approved'" class="muted" style="margin: 0; font-size: 12.5px" role="status" data-testid="check-note"><span v-if="checked">Checked against net pay {{ pkr(Number(s.checkedNet)) }}. If any figure changes, the check is cleared.</span><span v-else>Waiting for a check. Afnan or Ammar should check these figures before this slip is paid.<template v-if="s.approvedByName"> Prepared by {{ staffLabel(s.approvedByName, isStaff) }}.</template></span></p>
      <div v-if="attWarn" class="bn amber" role="status" data-testid="att-warning"><span>{{ attWarn }}</span></div>
      <div v-if="notes.length" class="bn amber" role="status" data-testid="pay-notes"><span>{{ notes.join(' ') }}</span></div>
      <div v-if="holidayHold" class="bn red" role="alert" data-testid="holiday-hold"><span>{{ holidayHold }} <RouterLink to="/holidays">Open Holidays</RouterLink></span></div>
      <div v-if="err" class="bn red" role="alert" data-testid="slip-error"><span>{{ err }}</span></div>
      <div v-if="paying" class="sc-pf" data-testid="pay-form">
        <div v-if="loanVar && !(loanTaken > 0)" class="bn amber" style="grid-column: 1 / -1" role="status" data-testid="pay-loan-none"><span>No loan installment was entered: nothing will be taken from the loan.</span></div>
        <div class="kf"><label for="pf-on">Paid on</label><input id="pf-on" v-model="form.paidOn" class="inp kin" type="date" :max="ps.today" /></div>
        <div class="kf"><label for="pf-by">Handed over by</label><input id="pf-by" v-model="form.by" class="inp kin" type="text" maxlength="60" placeholder="Name" /></div>
        <div v-if="unchecked" class="bn amber" style="grid-column: 1 / -1" role="status" data-testid="nocheck-note"><span>This slip has not been checked by Afnan or Ammar.</span></div>
        <div v-if="unchecked" class="kf" style="grid-column: 1 / -1"><label for="pf-why">Reason for paying without a check</label><textarea id="pf-why" v-model="form.why" class="inp" maxlength="200" rows="2" placeholder="Why is it paid now?" data-testid="nocheck-reason"></textarea></div>
        <div class="krow" style="grid-column: 1 / -1"><button class="btn pri" type="button" data-act="paynow" :disabled="ps.busy || off || (unchecked && !whyOk)" :title="offTip" @click="pay">Pay now</button><button class="btn" type="button" data-act="paycancel" @click="paying = false">Cancel</button></div>
      </div>
      <DraftBar v-if="ps.canManage && (state === 'draft' || state === 'approved')" :slip-id="curId" :emp-id="String(s.employeeId)" :period-start="String(s.periodStart)" :input="slipInput" :blocked-why="capBlocked" :approve-why="holidayHold" @approve="approve" @saved="savedAs" @refresh="loadPreview" />
    </div>
    <template #footer>
      <div class="pf-grp">
        <template v-if="ps.canManage">
          <template v-if="state === 'approved'">
            <button class="btn" type="button" data-act="unapprove" :disabled="ps.busy || off" :title="offTip" @click="unapprove">Unapprove</button>
            <button class="btn pri" type="button" data-act="markpaid" :disabled="ps.busy || off || paying" :title="offTip" @click="startPay">Mark paid</button>
          </template>
        </template>
      </div>
      <div class="pf-grp pf-end">
        <button class="btn out" type="button" :disabled="printing" title="Opens the print dialog; choose Save as PDF" data-testid="slip-pdf" @click="downloadPdf">Download PDF</button>
        <button v-if="ps.canView && state === 'approved' && !checked" class="btn out" type="button" data-act="check" :disabled="ps.busy || off || !!checkWhy" :title="checkWhy || offTip" @click="check">Check slip</button>
        <button class="btn pri" type="button" data-close @click="emit('close')">Close</button>
      </div>
    </template>
  </Dialog>
  <Dialog v-else title="Payslip" @close="emit('close')">
    <div v-if="loading" data-testid="slip-loading"><LoaderLogo label="Working out the payslip" /></div>
    <div v-else-if="previewMsg" class="bn amber" role="status" data-testid="slip-unavailable"><span>{{ previewMsg }}</span></div>
    <template #footer><button class="btn pri" type="button" data-close @click="emit('close')">Close</button></template>
  </Dialog>
</template>

<style scoped>
.cap-flag { align-items: center; flex-wrap: wrap; gap: 8px 10px; }
.cap-flag span { min-width: 0; overflow-wrap: anywhere; }
.cap-ovr { margin-left: auto; display: flex; align-items: center; gap: 8px; min-height: 44px; color: var(--text, inherit); font-size: 12.5px; cursor: pointer; }
.cap-ovr input { width: 20px; height: 20px; flex-shrink: 0; accent-color: currentColor; }
.cap-bad textarea { border-color: var(--a-fg, #9a5a06); }
.cap-err { color: var(--a-fg, #9a5a06); }
textarea.inp { min-height: 56px; resize: vertical; font: inherit; }
</style>
