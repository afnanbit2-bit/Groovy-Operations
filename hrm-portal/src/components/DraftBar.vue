<script setup lang="ts">
// The payroll draft bar (mock screen 2, "Payroll draft"): Save draft, Recalculate and Approve for one person's slip, with the state in plain words. The logic is stores/payroll.ts over
// stores/payrollWriter.ts (saveDraft, recalculateDraft, draftStatus and the stale check inside approve); this file only shows it. Owners save and recalculate; Mustafa approves; every
// write follows VITE_PAYROLL_WRITE (SWITCH_OFF_TEXT) and the read-only QA account writes nothing. With no slip yet (`slipId` empty) the dialog shows an unsaved preview: Save draft stores it, Recalculate re-reads it, and Approve (owners) saves and approves in one step.
import { computed, ref, watch } from 'vue'
import { usePayrollStore } from '@/stores/payroll'
import { OWNERS_ONLY_TEXT } from '@/stores/payrollWriter'
import { whyOff } from '@/data/offReasons'
import { stampOf, DRAFT_PART_WORDS, type DraftPart } from '@/logic/payrollDraft'
import { clock12, stamp } from '@/logic/dates'
import { useToast } from '@/composables'

/** `input`: what the owner typed on the slip (the installment of a variable loan, the cap override); Save draft and Recalculate carry it into the figures. `blockedWhy`: a plain reason that stops Save draft, Recalculate and Approve (a ticked override with no reason). */
const props = defineProps<{ slipId: string; empId: string; periodStart: string; input?: Record<string, unknown>; blockedWhy?: string; approveWhy?: string }>()
const emit = defineEmits<{ (e: 'saved', id: string): void; (e: 'approve'): void; (e: 'refresh'): void }>()
const ps = usePayrollStore()
const toast = useToast()
const slip = computed(() => (props.slipId ? ps.byId(props.slipId) : null))
const st = computed<'none' | 'draft' | 'approved' | 'paid'>(() => (!slip.value ? 'none' : slip.value.status === 'approved' ? 'approved' : slip.value.status === 'paid' || slip.value.paidOn ? 'paid' : 'draft'))
const locked = computed(() => st.value === 'approved' || st.value === 'paid')
const sp = computed(() => stampOf(slip.value))
const off = computed(() => !ps.writeOn)
/** the tooltip on a disabled draft button: owners only first, then the switch */
const offTip = computed(() => props.blockedWhy || (ps.canProcess ? whyOff({ off: off.value }) : OWNERS_ONLY_TEXT))
const err = ref('')
const check = ref<{ stamped: boolean; stale: boolean; changed: DraftPart[] } | null>(null)
const checking = ref(false)
const checkErr = ref('')

const SHORT: Record<DraftPart, string> = { attendance: 'attendance', policy: 'the pay policy', balances: 'balances', loans: 'loan records', carry: 'a carried shortfall', purchases: 'purchases' }
const changedShort = computed(() => (check.value?.changed || []).map((k) => SHORT[k]).join(', '))
const changedLong = computed(() => (check.value?.changed || []).map((k) => DRAFT_PART_WORDS[k]).join('; '))
const upper = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
const stale = computed(() => !!check.value?.stale)
/** A draft the portal stamped must be known to be current before Approve is offered; a draft made in GRVY Ops carries no stamp and is not judged here. */
const mustVerify = computed(() => st.value === 'draft' && !!sp.value)
const approveOff = computed(() => ps.busy || !!props.blockedWhy || !!props.approveWhy || off.value || (st.value === 'none' ? !ps.canProcess : st.value !== 'draft') || (mustVerify.value && (checking.value || !check.value || stale.value)))

async function refreshStatus() {
  check.value = null
  checkErr.value = ''
  if (st.value !== 'draft' || !props.slipId) return
  checking.value = true
  const id = props.slipId
  const r = await ps.draftStatus(id)
  if (id !== props.slipId) return
  checking.value = false
  if (r.ok) check.value = { stamped: r.stamped, stale: r.stale, changed: r.changed }
  else checkErr.value = r.message
}
watch(() => [props.slipId, st.value, slip.value?.rev, slip.value?.updatedAt], () => void refreshStatus(), { immediate: true })

async function save() {
  err.value = ''
  const r = await ps.saveDraft(props.empId, props.periodStart, slip.value ? Number(slip.value.rev) || 0 : undefined, props.input || {})
  if (!r.ok) { err.value = r.message; return }
  toast(`Draft saved ${clock12(r.slip.updatedAt || Date.now())}`)
  emit('saved', r.id)
}
async function recalc() {
  err.value = ''
  if (st.value === 'none') { emit('refresh'); return }
  const r = await ps.recalculate(props.slipId, props.input || {})
  if (!r.ok) { err.value = r.message; return }
  toast(`Recalculated ${clock12(r.slip.updatedAt || Date.now())}`)
}
</script>

<template>
  <div class="sc-draft" data-testid="draft-bar" :data-state="st">
    <div class="sc-top" style="margin: 0">
      <span v-if="st === 'none'" class="pill gray" data-testid="draft-chip">Not saved yet</span>
      <template v-else-if="st === 'draft'">
        <span class="pill blue" data-testid="draft-chip"><template v-if="sp">Draft saved {{ clock12(sp.calculatedAt) }}</template><template v-else>Draft made in GRVY Ops</template></span>
        <span v-if="stale && sp" class="pill amber" data-testid="draft-stale-chip">{{ sp.recalculatedAt ? 'Recalculated' : 'Calculated' }} {{ clock12(sp.recalculatedAt || sp.calculatedAt) }}, {{ changedShort }} changed since</span>
        <span v-else-if="sp && sp.recalculatedAt && check" class="pill green" data-testid="draft-fresh-chip">Recalculated {{ clock12(sp.recalculatedAt) }}</span>
      </template>
      <span v-else class="pill green" data-testid="draft-chip">{{ st === 'paid' ? 'Paid and locked' : 'Approved and locked' }}</span>
      <span class="sp" />
      <button class="btn out sm" type="button" data-act="d-save" :disabled="ps.busy || off || !ps.canProcess || locked || !!blockedWhy" :title="offTip" @click="save">Save draft</button>
      <button class="btn out sm" type="button" data-act="d-recalc" :disabled="ps.busy || off || !ps.canProcess || (st !== 'draft' && st !== 'none') || !!blockedWhy" :title="offTip" @click="recalc">Recalculate</button>
      <button class="btn pri sm" type="button" data-act="approve" :disabled="approveOff" :title="blockedWhy || approveWhy || (st === 'none' ? offTip : whyOff({ off }))" @click="emit('approve')">Approve</button>
    </div>
    <div v-if="stale" class="bn amber" role="status" data-testid="draft-stale"><span>{{ upper(changedLong) }} changed after the draft was calculated. {{ ps.canProcess ? 'Press Recalculate before you approve.' : 'An owner needs to recalculate it before it can be approved.' }}</span></div>
    <div v-if="checkErr" class="bn red" role="alert" data-testid="draft-check-error"><span>{{ checkErr }}</span></div>
    <div v-if="err" class="bn red" role="alert" data-testid="draft-error"><span>{{ err }}</span></div>
    <p v-if="st === 'none'" class="muted" style="margin: 0; font-size: 12.5px" data-testid="draft-note">Calculated just now and not saved. {{ ps.canProcess ? 'Approve saves it as a draft and approves it in one step.' : 'An owner saves and approves it.' }}</p>
    <p v-else-if="st === 'draft' && check && !check.stamped" class="muted" style="margin: 0; font-size: 12.5px" data-testid="draft-unstamped">This draft was made in GRVY Ops, so the portal cannot tell whether anything changed since. Recalculate it here if you are unsure.</p>
    <p v-else-if="locked" class="muted" style="margin: 0; font-size: 12.5px" data-testid="draft-locked">{{ st === 'paid' ? 'Paid. It cannot be changed.' : `Locked${slip?.approvedAt ? ' on ' + stamp(slip.approvedAt) : ''}${slip?.approvedByName ? ' by ' + slip.approvedByName : ''}. To change it, Unapprove it first; only a draft is recalculated.` }}</p>
    <p v-if="!ps.canProcess && !locked" class="muted" style="margin: 0; font-size: 12.5px" data-testid="draft-owners-only">{{ OWNERS_ONLY_TEXT }}</p>
  </div>
</template>

<style scoped>
.sc-draft { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid var(--border, #e5e5e5); border-radius: 10px; background: var(--surface2, transparent); }
</style>
