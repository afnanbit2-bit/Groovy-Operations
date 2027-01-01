<script setup lang="ts">
// Payroll (Phase 7, mock `payroll`): the "paid through" strip, then Due, All staff, Runs, History and the Period sheet (the payroll register, also opened from Reports). Owners and Mustafa only
// (the main app's _canViewPayroll). Every figure is a stored payslip figure; what is due comes from the ported engine (logic/payroll.ts). Approve, Unapprove, Mark paid and Pay selected
// run only with VITE_PAYROLL_WRITE (default ON, =off turns it off). Saving and recalculating a draft is the bar in components/DraftBar.vue (owners only): a person with no payslip yet opens the slip computed in memory ("Not saved yet"); Save draft and Approve (owners) are the writes.
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Dialog from '@/components/Dialog.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import PageActions from '@/components/PageActions.vue'
import PayslipDialog from '@/components/PayslipDialog.vue'
import PAvatar from '@/components/PAvatar.vue'
import { usePayrollStore } from '@/stores/payroll'
import { useFeature, useToast } from '@/composables'
import { pkr } from '@/logic/payslip'
import { payNoCheckReason, payUnchecked } from '@/stores/payrollWriter'
import { whenText } from '@/logic/dates'
import { CYCLES, CYCLE_LABEL, RUN_CHIP, STATE_CHIP, registerCsv, registerRows, registerTotals, slipState } from '@/logic/payroll'
import LoaderLogo from '@/components/LoaderLogo.vue'

type Tab = 'due' | 'staff' | 'runs' | 'history' | 'sheet'
const TABS: Array<[Tab, string]> = [['due', 'Due'], ['staff', 'All staff'], ['runs', 'Runs'], ['history', 'History'], ['sheet', 'Period sheet']]
const ps = usePayrollStore()
const route = useRoute()
const router = useRouter()
const toast = useToast()
const pieceOn = useFeature('pieceRates')
const tab = ref<Tab>(TABS.some((t) => t[0] === route.query.tab) ? (route.query.tab as Tab) : 'due')
const openId = ref('')
const selected = ref<Record<string, boolean>>({})
const bulk = ref(false)
const bulkForm = ref({ paidOn: ps.today, by: '' })
const bulkMsg = ref<{ ok: boolean; text: string } | null>(null)
/** The confirm step of a bulk pay that holds unchecked slips: one shared reason for all of them. */
const bulkAsk = ref(false)
const bulkWhy = ref('')
const hf = ref({ person: '', cycle: '', status: '', nocheck: false })
const limit = ref(20)
const sheetCycle = ref('')
const sheetRun = ref(typeof route.query.run === 'string' ? route.query.run : '')
/** A due person with no stored payslip: the dialog computes it in memory. */
const openNew = ref<{ empId: string; periodStart: string } | null>(null)

onMounted(() => void ps.load())
watch(tab, (t) => void router.replace({ query: { ...route.query, tab: t } }))

const none = STATE_CHIP.none
const chipOf = (st: string) => (st === 'none' ? none : STATE_CHIP[st as keyof typeof STATE_CHIP])
const dueSel = computed(() => ps.due.filter((r) => r.slip && selected.value[r.slip._id]))
const history = computed(() => {
  const f = hf.value
  return ps.slips.filter((s) => (!f.person || String(s.employeeName || '').toLowerCase().includes(f.person.toLowerCase())) && (!f.cycle || s.cycle === f.cycle) && (!f.status || slipState(s) === f.status) && (!f.nocheck || (s.paidWithoutCheck === true && s.status === 'paid')))
    .sort((a, b) => (String(a.periodEnd) < String(b.periodEnd) ? 1 : String(a.periodEnd) > String(b.periodEnd) ? -1 : String(a.employeeName).localeCompare(String(b.employeeName))))
})
/** Approved ticked slips, and how many of them have no valid check. */
const bulkAppr = computed(() => dueSel.value.filter((r) => r.state === 'approved'))
const bulkUn = computed(() => bulkAppr.value.filter((r) => payUnchecked(r.slip)).length)
const noCheckCount = computed(() => ps.slips.filter((x) => x.paidWithoutCheck === true && x.status === 'paid').length)
const cycleRuns = computed(() => ps.runs.filter((r) => r.cycle === sheetCycle.value))
const run = computed(() => cycleRuns.value.find((r) => r.key === sheetRun.value) || cycleRuns.value[0] || null)
const regRows = computed(() => (run.value ? registerRows(ps.slipsOfRun(run.value.key)) : []))
const tot = computed(() => registerTotals(regRows.value))
watch(() => ps.status, (s) => { if (s === 'ready' && !sheetCycle.value) sheetCycle.value = ps.runs.find((r) => r.key === sheetRun.value)?.cycle || ps.runs[0]?.cycle || CYCLES[0] }, { immediate: true })
function openRun(key: string) {
  const r = ps.runs.find((x) => x.key === key)
  if (!r) return
  sheetCycle.value = r.cycle
  sheetRun.value = key
  tab.value = 'sheet'
}
function pickCycle() {
  sheetRun.value = cycleRuns.value[0]?.key || ''
}
function openDue(r: (typeof ps.due)[number]) {
  if (r.slip) openId.value = r.slip._id
  else openNew.value = { empId: r.empId, periodStart: r.periodStart }
}
function closeSlip() {
  openId.value = ''
  openNew.value = null
}
function selectApproved() {
  const m: Record<string, boolean> = {}
  for (const r of ps.due) if (r.slip && r.state === 'approved') m[r.slip._id] = true
  selected.value = m
}
/** After a bulk run: untick the rows that were processed; rows that were skipped stay ticked so the person sees what is left. */
function untickDone(results: Array<{ id: string; r: { ok: boolean } }>) {
  const m = { ...selected.value }
  for (const x of results) if (x.r.ok) delete m[x.id]
  selected.value = m
}
/** Approved payslips in the ticked rows that still need the second check. */
const checkSel = computed(() => dueSel.value.filter((r) => r.state === 'approved' && !r.slip!.checkedBy))
async function checkBulk() {
  const ids = checkSel.value.map((r) => r.slip!._id)
  const res = (await ps.checkSelected(ids)) as unknown as { results: Array<{ id: string; r: { ok: boolean; message: string } }> }
  const okN = res.results.filter((x) => x.r.ok).length
  const bad = res.results.filter((x) => !x.r.ok)
  toast(`${okN} checked.${bad.length ? ` ${bad.length} skipped: ${bad.map((b) => `${ps.byId(b.id)?.employeeName || b.id} (${b.r.message})`).join('; ')}` : ''}`)
  untickDone(res.results)
}
/** Pay now: with unchecked slips in the ticked rows, ask first (one confirm step); otherwise pay straight away. */
function payNow() {
  if (bulkUn.value > 0) { bulkWhy.value = ''; bulkAsk.value = true; return }
  void payBulk()
}
/** `reason` = pay the unchecked ones too and flag them; `onlyChecked` = leave the unchecked ones out (they stay ticked). */
async function payBulk(reason?: string, onlyChecked = false) {
  bulkAsk.value = false
  const rows = bulkAppr.value.filter((r) => !onlyChecked || !payUnchecked(r.slip))
  const ids = rows.map((r) => r.slip!._id)
  const res = (await ps.paySelected(ids, { paidOn: bulkForm.value.paidOn, handedOverBy: bulkForm.value.by, ...(reason ? { paidWithoutCheckReason: reason } : {}) })) as unknown as { results: Array<{ id: string; r: { ok: boolean; message: string } }> }
  const okN = res.results.filter((x) => x.r.ok).length
  const bad = res.results.filter((x) => !x.r.ok)
  const unchecked = bad.filter((b) => (b.r as { code?: string }).code === 'not-checked').length
  if (unchecked) toast(`${unchecked} skipped: not checked yet`)
  const left = onlyChecked ? bulkUn.value : 0
  bulkMsg.value = { ok: !bad.length, text: `${okN} paid.${left ? ` ${left} not checked, left ticked.` : ''}${bad.length ? ' ' + bad.map((b) => `${ps.byId(b.id)?.employeeName || b.id}: ${b.r.message}`).join(' ') : ''}` }
  if (!bad.length && !left) { bulk.value = false; toast(`${okN} payslip${okN === 1 ? '' : 's'} marked paid`) }
  untickDone(res.results)
}
function exportCsv() {
  const blob = new Blob([registerCsv(regRows.value)], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `payroll-register-${run.value?.cycle}-${run.value?.periodStart}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}
const stripPct = computed(() => (ps.strip.m ? Math.round((ps.strip.n / ps.strip.m) * 100) : 0))
</script>

<template>
  <div v-if="!ps.canView" class="pgw" data-testid="payroll-denied"><NeedsRules title="Payroll is restricted." text="Payroll is for Afnan, Ammar and Mustafa. Ask an owner if you need access." /></div>
  <div v-else class="pgw" data-testid="payroll">
    <LoaderLogo v-if="ps.status === 'loading' || ps.status === 'idle'" label="Loading payroll" />
    <NeedsRules v-else-if="ps.status === 'denied'" title="This login cannot read payroll" text="The rules let Afnan, Ammar and Mustafa read payslips. Ask an owner to check your access." />
    <div v-else-if="ps.status === 'error'" class="bn red" role="alert"><span>Could not load payroll. Check your connection and try again.</span></div>
    <template v-else>
      <PageActions><button v-if="tab === 'sheet'" class="btn out" type="button" data-testid="export-csv" :disabled="!regRows.length" @click="exportCsv">Export CSV</button></PageActions>
      <div class="sc-strip" data-testid="strip">
        <div class="sc-sl"><b>{{ ps.strip.n }} of {{ ps.strip.m }} paid through {{ ps.strip.refDay ? whenText(ps.strip.refDay) : '-' }}</b><small>Judged at {{ whenText(ps.today) }}</small></div>
        <div class="prog" role="progressbar" :aria-valuenow="stripPct" aria-valuemin="0" aria-valuemax="100"><i :style="{ width: stripPct + '%' }" /></div>
      </div>
      <div class="tabs" role="tablist">
        <button v-for="t in TABS" :key="t[0]" class="tab" :class="{ on: tab === t[0] }" role="tab" type="button" :data-tab="t[0]" :aria-selected="tab === t[0]" @click="tab = t[0]">{{ t[1] }}<template v-if="t[0] === 'due'"> ({{ ps.due.length }})</template></button>
      </div>

      <template v-if="tab === 'due'">
        <div class="sc-top"><b>{{ ps.due.length }} {{ ps.due.length === 1 ? 'person has' : 'people have' }} pay due.</b><span class="sp" />
          <template v-if="ps.writeOn"><button class="btn out sm" type="button" data-testid="select-approved" @click="selectApproved">Select approved</button>
            <button v-if="ps.canCheck" class="btn out sm" type="button" data-testid="check-selected" :disabled="!checkSel.length || ps.busy" @click="checkBulk">Check selected ({{ checkSel.length }})</button>
            <button class="btn pri sm" type="button" data-testid="pay-selected" :disabled="!dueSel.length" @click="bulkMsg = null; bulkAsk = false; bulk = true">Pay selected ({{ dueSel.length }})</button></template></div>
        <div class="tw"><table class="kt" style="min-width: 760px">
          <thead><tr><th v-if="ps.writeOn" scope="col" style="width: 40px" /><th scope="col">Person</th><th scope="col">Cycle</th><th scope="col">Period</th><th scope="col">Pay day</th><th scope="col">Payslip</th><th scope="col" /></tr></thead>
          <tbody>
            <tr v-if="!ps.due.length"><td :colspan="ps.writeOn ? 7 : 6" style="height: auto; position: static"><div class="emp"><b>Nobody has pay due.</b><p>Every payslip up to today is paid.</p></div></td></tr>
            <tr v-for="r in ps.due" :key="r.empId + r.periodStart" :data-due="r.empId">
              <td v-if="ps.writeOn"><input v-if="r.slip" type="checkbox" :aria-label="`Select ${r.name}`" :checked="!!selected[r.slip._id]" @change="selected[r.slip._id] = ($event.target as HTMLInputElement).checked" /></td>
              <td><span class="sc-who"><PAvatar :name="r.name" :size="26" /><span class="sc-wn"><b>{{ r.name }}</b><small class="muted">{{ r.department }}</small></span></span></td>
              <td>{{ CYCLE_LABEL(r.cycle) }}</td>
              <td>{{ r.label }}</td>
              <td>{{ r.payDay ? whenText(r.payDay) : '-' }}<span v-if="r.days > 0" class="sc-over">overdue {{ r.days }} {{ r.days === 1 ? 'day' : 'days' }}</span></td>
              <td><span class="pill" :class="chipOf(r.state).theme">{{ chipOf(r.state).label }}</span><template v-if="r.slip && r.state === 'approved'"><span v-if="r.slip.checkedBy" class="ck-tag" data-testid="ck-tag">Checked by {{ r.slip.checkedByName || r.slip.checkedBy }}</span><span v-else class="ck-tag wait" data-testid="ck-tag">Waiting for check</span></template></td>
              <td style="text-align: right"><button class="btn out sm" type="button" data-act="open" @click="openDue(r)">Open</button></td>
            </tr>
          </tbody></table></div>
      </template>

      <template v-else-if="tab === 'staff'">
        <p class="sc-sm" style="margin: 0">Reasons the app can give: not on payroll, basic is 0, piece pay is weekly only, no cutting master name on the profile.</p>
        <div class="tw"><table class="kt" style="min-width: 760px">
          <thead><tr><th scope="col">Person</th><th scope="col">Cycle</th><th scope="col">Pay type</th><th scope="col">Can be paid</th><th scope="col">Paid through</th><th scope="col" style="text-align: center">Gaps</th><th scope="col">Next unpaid</th></tr></thead>
          <tbody>
            <tr v-for="r in ps.staff" :key="r.empId" :data-staff="r.empId">
              <td><span class="sc-who"><PAvatar :name="r.name" :size="26" /><span class="sc-wn"><b>{{ r.name }}</b><small class="muted">{{ r.department }}</small></span></span></td>
              <td>{{ CYCLE_LABEL(r.cycle) }}</td>
              <td>{{ r.payType === 'piece' ? 'Piece rate' : r.payType === 'piecesimple' ? 'Piece rate (pieces × price)' : 'Fixed salary' }}<span v-if="r.payType === 'piece' && !pieceOn" class="pill red" data-testid="piece-off" title="The piece rate engine is switched off: no piece pay is calculated and no piece payslip is made.">Piece rate off</span></td>
              <td><span v-if="r.reason" class="sc-no">{{ r.reason }}</span><span v-else class="pill green">Yes</span></td>
              <td>{{ r.paidThrough ? whenText(r.paidThrough) : 'Not paid yet' }}</td>
              <td style="text-align: center">{{ r.reason ? '-' : r.gaps }}</td>
              <td><template v-if="r.reason">-</template><span v-else-if="r.next" class="pill" :class="r.next.overdue ? 'red' : 'amber'">{{ r.next.label }}<template v-if="r.next.overdue">, overdue</template></span><span v-else class="pill green">Up to date</span></td>
            </tr>
          </tbody></table></div>
      </template>

      <template v-else-if="tab === 'runs'">
        <div v-if="ps.legacyRunsFailed" class="bn amber" role="alert" data-testid="legacy-runs-failed"><span>The older payroll runs could not be read, so this list may be missing some runs. Reload to try again.</span></div>
        <div class="tw"><table class="kt" style="min-width: 760px">
          <thead><tr><th scope="col">Period</th><th scope="col">Cycle</th><th scope="col" style="text-align: right">People</th><th scope="col" style="text-align: right">Gross</th><th scope="col" style="text-align: right">Deductions</th><th scope="col" style="text-align: right">Net</th><th scope="col">Status</th><th scope="col" /></tr></thead>
          <tbody>
            <tr v-if="!ps.runs.length"><td colspan="8" style="height: auto; position: static"><div class="emp"><b>No payroll runs yet</b><p>Payslips are grouped into a run by pay period.</p></div></td></tr>
            <tr v-for="r in ps.runs" :key="r.key" :data-run="r.key">
              <td><b>{{ r.label }}</b></td><td>{{ CYCLE_LABEL(r.cycle) }}</td><td style="text-align: right">{{ r.count }}</td>
              <td style="text-align: right">{{ pkr(r.gross) }}</td><td style="text-align: right">{{ pkr(r.ded) }}</td><td style="text-align: right"><b>{{ pkr(r.net) }}</b></td>
              <td><span class="pill" :class="RUN_CHIP[r.status].theme">{{ RUN_CHIP[r.status].label }}</span> <small class="muted">{{ r.paid }} paid, {{ r.approved }} approved, {{ r.draft }} draft</small></td>
              <td style="text-align: right"><button class="btn out sm" type="button" data-act="open-run" @click="openRun(r.key)">Open</button></td>
            </tr>
          </tbody></table></div>
      </template>

      <template v-else-if="tab === 'history'">
        <div class="sc-top">
          <div class="kf" style="min-width: 160px"><label for="hf-p">Person</label><input id="hf-p" v-model="hf.person" class="inp kin" type="text" placeholder="Name" @input="limit = 20" /></div>
          <div class="kf" style="min-width: 130px"><label for="hf-c">Cycle</label><select id="hf-c" v-model="hf.cycle" class="inp kin" @change="limit = 20"><option value="">All</option><option v-for="c in CYCLES" :key="c" :value="c">{{ CYCLE_LABEL(c) }}</option></select></div>
          <div class="kf" style="min-width: 130px"><label for="hf-s">Status</label><select id="hf-s" v-model="hf.status" class="inp kin" @change="limit = 20"><option value="">All</option><option value="draft">Draft</option><option value="approved">Approved</option><option value="paid">Paid</option><option value="paidout">Paid outside the app</option></select></div>
          <div class="kf" style="min-width: 160px"><label for="hf-n">Checks</label><button id="hf-n" class="chip-f" :class="{ on: hf.nocheck }" type="button" :aria-pressed="hf.nocheck" data-testid="nocheck-filter" @click="hf.nocheck = !hf.nocheck; limit = 20">Paid without a check ({{ noCheckCount }})</button></div>
        </div>
        <div class="tw"><table class="kt" style="min-width: 800px">
          <thead><tr><th scope="col">Person</th><th scope="col">Period</th><th scope="col">Cycle</th><th scope="col">Status</th><th scope="col">Paid on</th><th scope="col">Marked paid by</th><th scope="col" style="text-align: right">Gross</th><th scope="col" style="text-align: right">Deductions</th><th scope="col" style="text-align: right">Net</th></tr></thead>
          <tbody>
            <tr v-if="!history.length"><td colspan="9" style="height: auto; position: static"><div class="emp"><b>No payslips match.</b><p>Try clearing a filter.</p></div></td></tr>
            <tr v-for="s in history.slice(0, limit)" :key="s._id" class="row" tabindex="0" :data-slip="s._id" @click="openId = s._id" @keydown.enter.prevent="openId = s._id">
              <td><b>{{ s.employeeName }}</b><div v-if="s.paidWithoutCheck === true && s.status === 'paid'" class="nc-row"><span class="ck-tag wait nc-t" data-testid="nocheck-row-tag">Paid without check</span><small class="muted nc-why" data-testid="nocheck-row-why">{{ s.paidWithoutCheckReason }}, by {{ s.paidWithoutCheckByName || s.paidWithoutCheckBy }}<template v-if="s.paidWithoutCheckAt">, {{ whenText(new Date(Number(s.paidWithoutCheckAt)).toISOString().slice(0, 10)) }}</template></small></div></td><td>{{ s.periodLabel }}</td><td>{{ CYCLE_LABEL(s.cycle) }}</td>
              <td><span class="pill" :class="STATE_CHIP[slipState(s)].theme">{{ STATE_CHIP[slipState(s)].label }}</span></td>
              <td>{{ s.paidOn ? whenText(s.paidOn) : '-' }}</td><td>{{ s.paidBy || '-' }}</td>
              <td style="text-align: right">{{ pkr(s.grossSalary || 0) }}</td><td style="text-align: right">{{ pkr(s.totalDeductions || 0) }}</td><td style="text-align: right"><b>{{ pkr(s.netPayable || 0) }}</b></td>
            </tr>
          </tbody></table></div>
        <div class="sc-top"><span class="sc-sm">Showing {{ Math.min(limit, history.length) }} of {{ history.length }} payslips</span><span class="sp" /><button v-if="history.length > limit" class="btn out sm" type="button" data-testid="show-more" @click="limit += 20">Show more</button></div>
      </template>

      <template v-else>
        <div class="sc-top">
          <div class="kf" style="min-width: 140px"><label for="sh-c">Pay cycle</label><select id="sh-c" v-model="sheetCycle" class="inp kin" @change="pickCycle"><option v-for="c in CYCLES" :key="c" :value="c">{{ CYCLE_LABEL(c) }}</option></select></div>
          <div class="kf" style="min-width: 200px"><label for="sh-p">Period</label><select id="sh-p" v-model="sheetRun" class="inp kin"><option v-for="r in cycleRuns" :key="r.key" :value="r.key">{{ r.label }}</option></select></div>
          <span v-if="run" class="pill" :class="RUN_CHIP[run.status].theme" style="align-self: flex-end; height: 26px">{{ RUN_CHIP[run.status].label }}</span>
        </div>
        <div v-if="!run" class="kcard"><div class="kcb"><div class="emp"><b>No payslips for this cycle yet</b><p>Pick another cycle, or create the payslips in GRVY Ops first.</p></div></div></div>
        <template v-else>
          <div class="kgrid sc-sheet" data-testid="sheet-totals">
            <div class="kstat"><span class="l">Employees</span><span class="v">{{ tot.count }}</span><span class="s">{{ CYCLE_LABEL(run.cycle) }} cycle</span></div>
            <div class="kstat"><span class="l">Gross Salary</span><span class="v">{{ pkr(tot.gross) }}</span><span class="s">Before deductions</span></div>
            <div class="kstat sc-red-stat"><span class="l">Total Deductions</span><span class="v">{{ pkr(tot.ded) }}</span><span class="s">Absent, advance, loan, other</span></div>
            <div class="kstat sc-grn-stat"><span class="l">Net Payable</span><span class="v">{{ pkr(tot.net) }}</span><span class="s">To be paid out</span></div>
            <div class="kstat"><span class="l">Pay day</span><span class="v" style="font-size: 16px; padding-top: 4px">{{ run.payDay ? whenText(run.payDay) : '-' }}</span><span class="s">{{ run.paid }} paid of {{ run.count }}</span></div>
          </div>
          <div class="tw"><table class="kt" style="min-width: 1000px" data-testid="register">
            <thead><tr><th scope="col" style="width: 44px">#</th><th scope="col">Employee</th><th scope="col">Department</th><th scope="col" style="text-align: center">Grade</th><th scope="col" style="text-align: right">Basic</th><th scope="col" style="text-align: right">Days</th><th scope="col" style="text-align: right">Present</th><th scope="col" style="text-align: right">Absent</th><th scope="col" style="text-align: right">Gross</th><th scope="col" style="text-align: right">Advance</th><th scope="col" style="text-align: right">Loan</th><th scope="col" style="text-align: right">Other</th><th scope="col" style="text-align: right">Net Salary</th><th scope="col">Status</th></tr></thead>
            <tbody>
              <tr v-for="r in regRows" :key="r.id" class="row" tabindex="0" :data-reg="r.id" @click="openId = r.id" @keydown.enter.prevent="openId = r.id">
                <td>{{ r.n }}</td><td><span class="sc-t-b" v-if="r.state === 'approved'" /><span class="sc-t-g" v-else-if="r.state === 'paid'" /><span class="sc-t-v" v-else-if="r.state === 'paidout'" /><span class="sc-t-a" v-else /><b>{{ r.name }}</b></td><td>{{ r.department }}</td>
                <td style="text-align: center">{{ r.grade || '-' }}</td><td style="text-align: right">{{ r.piece ? 'Piece' : pkr(r.basic) }}</td><td style="text-align: right">{{ r.days }}</td><td style="text-align: right">{{ r.present }}</td><td style="text-align: right">{{ r.absent }}</td>
                <td style="text-align: right">{{ pkr(r.gross) }}</td><td style="text-align: right">{{ r.advance ? pkr(r.advance) : '-' }}</td><td style="text-align: right">{{ r.loan ? pkr(r.loan) : '-' }}</td><td style="text-align: right">{{ r.other + r.purchases ? pkr(r.other + r.purchases) : '-' }}</td>
                <td style="text-align: right"><b>{{ pkr(r.net) }}</b></td><td><span class="pill" :class="STATE_CHIP[r.state].theme">{{ STATE_CHIP[r.state].label }}</span></td>
              </tr>
              <tr><td /><td><b>TOTAL</b></td><td colspan="6" /><td style="text-align: right"><b>{{ pkr(tot.gross) }}</b></td><td style="text-align: right">{{ tot.advance ? pkr(tot.advance) : '' }}</td><td style="text-align: right">{{ tot.loan ? pkr(tot.loan) : '' }}</td><td style="text-align: right">{{ tot.other + tot.purchases ? pkr(tot.other + tot.purchases) : '' }}</td><td style="text-align: right"><b>{{ pkr(tot.net) }}</b></td><td /></tr>
            </tbody></table></div>
        </template>
      </template>
    </template>

    <PayslipDialog v-if="openId || openNew" :slip-id="openId" :emp-id="openNew?.empId" :period-start="openNew?.periodStart" @close="closeSlip" />
    <Dialog v-if="bulk" title="Pay selected" @close="bulk = false">
      <p style="margin: 0 0 10px; font-size: 13px">{{ bulkAppr.length }} approved payslip{{ bulkAppr.length === 1 ? '' : 's' }} will be paid.<template v-if="dueSel.some((r) => r.state !== 'approved')"> {{ dueSel.filter((r) => r.state !== 'approved').length }} not approved yet and will be skipped.</template></p>
      <div class="kform"><div class="kf"><label for="bp-on">Paid on</label><input id="bp-on" v-model="bulkForm.paidOn" class="inp kin" type="date" :max="ps.today" /></div><div class="kf"><label for="bp-by">Handed over by</label><input id="bp-by" v-model="bulkForm.by" class="inp kin" type="text" maxlength="60" placeholder="Name" /></div></div>
      <div v-if="bulkAsk" class="bn amber nc-ask" role="alertdialog" data-testid="bulk-ask"><div class="nc-ask-b"><b data-testid="bulk-ask-text">{{ bulkUn }} of {{ bulkAppr.length }} are not checked. Pay them anyway?</b>
        <div class="kf"><label for="bp-why">Reason for paying without a check</label><textarea id="bp-why" v-model="bulkWhy" class="inp" maxlength="200" rows="2" placeholder="Why are these paid now?" data-testid="bulk-ask-reason"></textarea></div></div></div>
      <div v-if="bulkMsg" class="bn" :class="bulkMsg.ok ? 'blue' : 'red'" role="status" data-testid="bulk-msg"><span>{{ bulkMsg.text }}</span></div>
      <template #footer>
        <template v-if="bulkAsk">
          <button class="btn" type="button" data-testid="bulk-ask-back" @click="bulkAsk = false">Back</button>
          <button v-if="bulkAppr.length - bulkUn > 0" class="btn out" type="button" data-testid="bulk-ask-only" :disabled="ps.busy" @click="payBulk(undefined, true)">Pay only the checked ones</button>
          <button class="btn pri" type="button" data-testid="bulk-ask-yes" :disabled="ps.busy || !payNoCheckReason(bulkWhy)" @click="payBulk(payNoCheckReason(bulkWhy) || undefined)">Pay them anyway</button>
        </template>
        <template v-else>
          <button class="btn" type="button" @click="bulk = false">Cancel</button><button class="btn pri" type="button" data-testid="bulk-go" :disabled="ps.busy || !bulkAppr.length" @click="payNow">Pay now</button>
        </template>
      </template>
    </Dialog>
  </div>
</template>
