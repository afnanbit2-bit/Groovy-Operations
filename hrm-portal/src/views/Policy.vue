<script setup lang="ts">
// Policy Engine (mock `policy`): the typed policy cards (one per setting, the main app's POLICY_DEFS), then the pay rules read only, then the recent changes.
// Owners (Afnan, Ammar) change a setting; a manager reads. Each save is ONE key (a single-key patch), needs a reason, writes the change log and tells everyone.
// The pay rules (grade bands, loan limits, deduction order, staff discount) stay in GRVY Ops (DECISIONS.md P6-6). Writes run only with VITE_POLICY_WRITE=live.
import { computed, onMounted, ref } from 'vue'
import Dialog from '@/components/Dialog.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import { useDefsStore, type PolicyDef } from '@/stores/policy'
import { POLICY_DEFS } from '@/logic/policy'
import { useToast } from '@/composables'
import { fmtDate, fmtTime12 } from '@/logic/format'

const ps = useDefsStore()
const toast = useToast()
const drafts = ref<Record<string, string>>({})
const asking = ref('')
const reason = ref('')
const err = ref('')
onMounted(() => void ps.load())

const GROUPS: Array<[string, string[]]> = [
  ['Attendance and shifts', ['workingDaysPerMonth', 'defaultShiftStart', 'defaultShiftEnd', 'lateGraceMinutes', 'lateCutoffActive', 'lateCountBeforeAbsent', 'shiftTemplatesActive', 'shiftTemplatesFrom', 'earlyLeaveCountBeforeAbsent', 'missingOutCountBeforeAbsent', 'earlyLeaveDeductFrom', 'halfDayCountsAs', 'absentDeductionFormula', 'managerialExemptFromDeductions', 'attendanceCountsFrom']],
  ['Overtime', ['overtimeActive', 'overtimeFrom', 'otThresholdMinutes', 'otCountFrom', 'otRoundMinutes', 'otDailyCapMinutes', 'otMultiplier', 'otMinGrade', 'lunchMinutes']],
  ['Leave', ['leaveActive', 'leaveFrom', 'leaveDaysAnnual', 'leaveDaysCasual', 'leaveDaysSick']],
  ['Exit', ['exitActive', 'exitNoticeDays', 'leaveEncashOnExit']],
  ['Pay days', ['payrollStartDate', 'payDayMonthly', 'payDayFortnightlyFirst', 'payDayFortnightlySecond', 'payDayWeeklyWeekday', 'autoIncrementActive']],
]
const byKey = (k: string) => POLICY_DEFS.find((d: PolicyDef) => d.key === k) as PolicyDef
const groups = computed(() => {
  const used = new Set(GROUPS.flatMap((g) => g[1]))
  const rest = POLICY_DEFS.filter((d: PolicyDef) => !used.has(d.key)).map((d: PolicyDef) => d.key)
  return [...GROUPS, ...(rest.length ? ([['Other', rest]] as Array<[string, string[]]>) : [])].map(([title, keys]) => ({ title, defs: keys.map(byKey).filter(Boolean) }))
})
/** The original labels use a long dash; the portal copy does not. */
const clean = (s: string) => String(s || '').replace(/\s—\s/g, ': ').replace(/—/g, '-').replace(/–/g, '-')
const saved = (d: PolicyDef) => {
  const v = ps.valueOf(d.key)
  return d.type === 'toggle' ? String(v === true) : String(v ?? '')
}
const val = (d: PolicyDef) => (drafts.value[d.key] !== undefined ? drafts.value[d.key] : saved(d))
const changed = (d: PolicyDef) => val(d) !== saved(d)
const shown = (d: PolicyDef) => {
  const v = saved(d)
  if (d.type === 'toggle') return v === 'true' ? 'On' : 'Off'
  if (d.type === 'time') return v ? fmtTime12(v) : 'Not set'
  if (d.type === 'date') return v ? fmtDate(v) : 'Not set'
  return v === '' ? 'Not set' : v
}
const set = (d: PolicyDef, v: string) => (drafts.value = { ...drafts.value, [d.key]: v })
const bands = computed(() => ps.norm.bands as Array<{ grade: string; min: number; max: number }>)
const loanRows = computed(() => Object.entries(ps.norm.loanTable as Record<string, any>))
const ORDER: Record<string, string> = { advance: 'Advance', loan: 'Loan installment', purchases: 'Purchases' }
const pk = (n: number) => 'Rs ' + Math.round(n).toLocaleString('en-US')

function ask(d: PolicyDef) {
  asking.value = d.key
  reason.value = ''
  err.value = ''
}
async function go() {
  const d = byKey(asking.value)
  const r = await ps.saveCard(d.key, val(d), reason.value)
  if (r.ok) {
    toast(r.message)
    const { [d.key]: _gone, ...rest } = drafts.value
    drafts.value = rest
    asking.value = ''
  } else err.value = r.message
}
</script>

<template>
  <div v-if="!ps.isStaff" class="pgw" data-testid="policy-denied"><NeedsRules title="Owners and managers only." text="Policy is for owners and managers. Ask one of them if you need something here." /></div>
  <div v-else class="pgw" data-testid="policy">
    <span class="muted" style="font-size: 12.5px">Configurable HR rules. Changes are logged and everyone is told.</span>
    <div v-if="ps.status === 'idle' || ps.status === 'loading'" class="muted">Loading policy.</div>
    <NeedsRules v-else-if="ps.status === 'denied'" title="This login cannot read the policy" text="The rules let owners and managers read it. Nothing was loaded." />
    <div v-else-if="ps.status === 'error'" class="bn red" role="alert"><span>Could not load the policy. Check your connection and try again.</span></div>
    <template v-else>
      <div v-if="!ps.isOwner" class="bn blue" role="status" data-testid="policy-ro"><span>Policy is read only for you. Afnan and Ammar make the changes.</span></div>
      <div v-else-if="!ps.writeOn" class="bn blue" role="status" data-testid="write-off"><span>Saving from here is switched off until the switch is turned on (VITE_POLICY_WRITE). You can read everything. Use GRVY Ops, Policy Engine, for now.</span></div>
      <template v-for="g in groups" :key="g.title">
        <h3 class="rc-sec" style="margin: 8px 0 0">{{ g.title }}</h3>
        <div class="sc-pol">
          <section v-for="d in g.defs" :key="d.key" class="kcard" :data-pcard="d.key">
            <div class="kch"><b>{{ clean(d.label) }}</b><span class="pill gray">{{ shown(d) }}</span></div>
            <div class="kcb">
              <p class="muted" style="margin: 0 0 8px; font-size: 12.5px">{{ clean(d.desc) }}</p>
              <div v-if="ps.isOwner" class="kf">
                <select v-if="d.type === 'toggle'" :id="'p-' + d.key" class="inp" :aria-label="clean(d.label)" :value="val(d)" @change="set(d, ($event.target as HTMLSelectElement).value)"><option value="true">On</option><option value="false">Off</option></select>
                <select v-else-if="d.type === 'select'" :id="'p-' + d.key" class="inp" :aria-label="clean(d.label)" :value="val(d)" @change="set(d, ($event.target as HTMLSelectElement).value)"><option v-for="o in d.options" :key="o" :value="o">{{ o }}</option></select>
                <input v-else :id="'p-' + d.key" class="inp" :aria-label="clean(d.label)" :type="d.type === 'time' ? 'time' : d.type === 'date' ? 'date' : 'text'" :inputmode="d.type === 'number' ? 'decimal' : undefined" :value="val(d)" @input="set(d, ($event.target as HTMLInputElement).value)" />
              </div>
              <div v-if="ps.isOwner && changed(d)" class="sc-save on"><button class="btn pri sm" type="button" :data-save="d.key" @click="ask(d)">Save</button><button class="btn out sm" type="button" @click="set(d, saved(d))">Undo</button></div>
            </div>
          </section>
        </div>
      </template>

      <h3 class="rc-sec" style="margin: 16px 0 0">Pay rules</h3>
      <p class="muted" style="margin: 0; font-size: 12.5px" data-testid="payrules-note">These are shown for reading. They are changed in GRVY Ops, Policy Engine, for now.</p>
      <section class="kcard" data-testid="bands">
        <div class="kch"><b>Grade bands</b></div>
        <div class="kcb"><div class="tw"><table class="kt" style="min-width: 360px"><thead><tr><th scope="col">Grade</th><th scope="col" style="text-align: right">From</th><th scope="col" style="text-align: right">To</th></tr></thead><tbody><tr v-for="b in bands" :key="b.grade"><td>{{ b.grade }}</td><td style="text-align: right">{{ pk(b.min) }}</td><td style="text-align: right">{{ Number.isFinite(b.max) ? pk(b.max) : 'No limit' }}</td></tr></tbody></table></div></div>
      </section>
      <section class="kcard" data-testid="loan-limits">
        <div class="kch"><b>Loan limits</b></div>
        <div class="kcb"><div class="tw"><table class="kt" style="min-width: 520px"><thead><tr><th scope="col">Grade</th><th scope="col" style="text-align: right">Most it can borrow</th><th scope="col" style="text-align: right">Longest term</th><th scope="col" style="text-align: right">Installment cap</th><th scope="col" style="text-align: right">Service needed</th></tr></thead><tbody><tr v-for="[g, r] in loanRows" :key="g"><td>{{ g }}</td><td style="text-align: right">{{ r.maxMultiple }} x basic</td><td style="text-align: right">{{ r.maxMonths }} months</td><td style="text-align: right">{{ r.maxInstallmentPct }}%</td><td style="text-align: right">{{ r.minServiceMonths }} months</td></tr></tbody></table></div>
          <p class="muted" style="margin: 8px 0 0; font-size: 12.5px">One active loan at a time, {{ (ps.norm.loanRules as any).coolOffDays }} day cool-off, {{ (ps.norm.loanRules as any).interestPct }}% interest.</p></div>
      </section>
      <div class="sc-pol">
        <section class="kcard" data-testid="order"><div class="kch"><b>Deductions order</b></div><div class="kcb"><ol style="margin: 0; padding-left: 18px"><li v-for="k in (ps.norm.deductionOrder as string[])" :key="k">{{ ORDER[k] || k }}</li></ol></div></section>
        <section class="kcard" data-testid="discount"><div class="kch"><b>Staff discount</b></div><div class="kcb"><div v-for="(v, g) in (ps.norm.discountLadder as Record<string, number>)" :key="g" class="rc-kv"><span>{{ g }}</span><b>{{ v }}%</b></div></div></section>
      </div>

      <h3 class="rc-sec" style="margin: 16px 0 0">Recent Policy Changes</h3>
      <section class="kcard"><div class="kcb">
        <div class="tw"><table class="kt" style="min-width: 520px" data-testid="log-table"><thead><tr><th scope="col">When</th><th scope="col">Policy</th><th scope="col">Change</th><th scope="col">By</th></tr></thead><tbody>
          <tr v-for="l in ps.log.slice(0, 5)" :key="l._id"><td>{{ fmtDate(new Date(l.changedAt).toISOString().slice(0, 10)) }}</td><td>{{ l.policyKey }}</td><td>{{ JSON.stringify(l.oldValue) }} to {{ JSON.stringify(l.newValue) }}</td><td>{{ l.changedBy }}</td></tr>
          <tr v-if="!ps.log.length"><td colspan="4" class="muted">No changes yet.</td></tr>
        </tbody></table></div>
        <p style="margin: 8px 0 0"><RouterLink to="/policy-log">See the full change log</RouterLink></p>
      </div></section>
    </template>

    <Dialog v-if="asking" :title="'Save ' + clean(byKey(asking).label)" @close="asking = ''">
      <p class="muted" style="margin: 0 0 8px; font-size: 13px">{{ shown(byKey(asking)) }} to {{ val(byKey(asking)) }}. This is logged and everyone is told.</p>
      <div class="kform" style="grid-template-columns: 1fr"><div class="kf"><label for="pol-why">Reason for the change*</label><input id="pol-why" v-model="reason" class="inp" maxlength="300" data-testid="policy-reason" /></div></div>
      <div v-if="err" class="se-err" role="alert" data-testid="dlg-error">{{ err }}</div>
      <template #footer><button class="btn out" type="button" data-close @click="asking = ''">Cancel</button><button class="btn pri" type="button" data-testid="policy-go" :disabled="ps.busy" @click="go">Save and log</button></template>
    </Dialog>
  </div>
</template>
