<script setup lang="ts">
// Policy Engine (mock `policy`): the typed policy cards (one per setting, the main app's POLICY_DEFS), then the pay rules read only, then the recent changes.
// Owners (Afnan, Ammar) change a setting; a manager reads. Each save is ONE key (a single-key patch), needs a reason, writes the change log and tells everyone.
// The grade bands and the loan table, loan rules and deduction order have their own editors (components/GradeBandsEditor.vue, LoanTableEditor.vue). The staff discount stays read only in GRVY Ops (DECISIONS.md P6-6). Writes run only with VITE_POLICY_WRITE.
import { computed, onMounted, ref } from 'vue'
import Dialog from '@/components/Dialog.vue'
import GradeBandsEditor from '@/components/GradeBandsEditor.vue'
import LoanTableEditor from '@/components/LoanTableEditor.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import LeaveRulesCard from '@/components/LeaveRulesCard.vue'
import Icon from '@/components/Icon.vue'
import LoginsSection from '@/components/LoginsSection.vue'
import { useSession } from '@/auth/session'
import { useDefsStore, type PolicyDef } from '@/stores/policy'
import { POLICY_DEFS, policyParse } from '@/logic/policy'
import { useToast } from '@/composables'
import { whyOff } from '@/data/offReasons'
import { fmtDate, fmtTime12, karachiWhen } from '@/logic/format'
import LoaderLogo from '@/components/LoaderLogo.vue'

const ps = useDefsStore()
// Logins is read only but owner only: managers read the rest of the Policy Engine, not who has a login (the server refuses them too).
const showLogins = computed(() => useSession().role.value === 'owner')
const toast = useToast()
function jumpLogins() {
  document.getElementById('logins')?.scrollIntoView?.({ block: 'start' })
}
const drafts = ref<Record<string, string>>({})
const asking = ref('')
const reason = ref('')
const err = ref('')
onMounted(() => void ps.load())

// The Leave settings have their own card (components/LeaveRulesCard.vue); the generic cards skip them.
const LEAVE_KEYS = ['leaveActive', 'leaveFrom', 'leaveYearStart', 'leaveDaysAnnual', 'leaveDaysCasual', 'leaveDaysSick', 'leaveHalfDayValue', 'leaveHalfDayMonthlyCap', 'leaveAutoDeduct', 'leaveAnnualAfterMonths', 'leaveApprovers']
const GROUPS: Array<[string, string[]]> = [
  ['Attendance and shifts', ['workingDaysPerMonth', 'defaultShiftStart', 'defaultShiftEnd', 'lateGraceMinutes', 'lateCutoffActive', 'lateCountBeforeAbsent', 'shiftTemplatesActive', 'shiftTemplatesFrom', 'earlyLeaveCountBeforeAbsent', 'missingOutCountBeforeAbsent', 'earlyLeaveDeductFrom', 'earlyLeaveMaxMinutes', 'absentDeductionFormula', 'managerialExemptFromDeductions', 'attendanceCountsFrom']],
  ['Overtime', ['overtimeActive', 'overtimeFrom', 'otThresholdMinutes', 'otCountFrom', 'otRoundMinutes', 'otDailyCapMinutes', 'otOffDayCapMinutes', 'otMultiplier', 'otMinGrade', 'lunchMinutes']],
  ['Leave', LEAVE_KEYS],
  ['Exit', ['exitActive', 'exitNoticeDays']],
  ['Payslip deductions', ['deductionCapOn', 'deductionCapPct']],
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
/** A typed number that the save check would refuse (same policyParse as the save), shown under the box while it is typed. */
const fieldErr = (d: PolicyDef) => {
  if (d.type !== 'number' || !changed(d)) return ''
  const r = policyParse(d, val(d))
  return r.ok ? '' : r.error || 'Not a valid value.'
}
const shown = (d: PolicyDef) => {
  const v = saved(d)
  if (d.type === 'toggle') return v === 'true' ? 'On' : 'Off'
  if (d.type === 'time') return v ? fmtTime12(v) : 'Not set'
  if (d.type === 'date') return v ? fmtDate(v) : 'Not set'
  return v === '' ? 'Not set' : v
}
/** A number that only matters while another switch is ON (the deduction cap percent follows its on/off switch): disabled while that switch reads Off, saved or typed. */
const gated = (d: PolicyDef) => !!(d as { disabledWhen?: string }).disabledWhen && val(byKey((d as { disabledWhen?: string }).disabledWhen as string)) !== 'true'
const set = (d: PolicyDef, v: string) => (drafts.value = { ...drafts.value, [d.key]: v })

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
    <span class="muted" style="font-size: 12.5px">Configurable HR rules. Changes are logged and everyone is told.<template v-if="showLogins"> <a href="#logins" data-testid="jump-logins" @click.prevent="jumpLogins">Jump to Logins</a></template></span>
    <LoaderLogo v-if="ps.status === 'idle' || ps.status === 'loading'" label="Loading policy" />
    <NeedsRules v-else-if="ps.status === 'denied'" title="This login cannot read the policy" text="The rules let owners and managers read it. Nothing was loaded." />
    <div v-else-if="ps.status === 'error'" class="bn red" role="alert"><span>Could not load the policy. Check your connection and try again.</span></div>
    <template v-else>
      <template v-for="g in groups" :key="g.title">
        <LeaveRulesCard v-if="g.title === 'Leave'" style="margin-top: 8px" />
        <template v-else>
        <h3 class="rc-sec" style="margin: 8px 0 0">{{ g.title }}</h3>
        <div class="sc-pol">
          <section v-for="d in g.defs" :key="d.key" class="kcard" :data-pcard="d.key">
            <div class="kch"><b>{{ clean(d.label) }}</b><span class="pill gray">{{ shown(d) }}</span></div>
            <div class="kcb">
              <p class="muted" style="margin: 0 0 8px; font-size: 12.5px">{{ clean(d.desc) }}</p>
              <div v-if="ps.isOwner" class="kf">
                <select v-if="d.type === 'toggle'" :id="'p-' + d.key" class="inp" :aria-label="clean(d.label)" :value="val(d)" @change="set(d, ($event.target as HTMLSelectElement).value)"><option value="true">On</option><option value="false">Off</option></select>
                <select v-else-if="d.type === 'select'" :id="'p-' + d.key" class="inp" :aria-label="clean(d.label)" :value="val(d)" @change="set(d, ($event.target as HTMLSelectElement).value)"><option v-for="o in d.options" :key="o" :value="o">{{ o }}</option></select>
                <input v-else :id="'p-' + d.key" class="inp" :aria-label="clean(d.label)" :type="d.type === 'time' ? 'time' : d.type === 'date' ? 'date' : 'text'" :inputmode="d.type === 'number' ? 'decimal' : undefined" :disabled="gated(d)" :value="val(d)" @input="set(d, ($event.target as HTMLInputElement).value)" :aria-invalid="fieldErr(d) ? 'true' : undefined" :aria-describedby="fieldErr(d) ? 'perr-' + d.key : undefined" />
              </div>
              <div v-if="ps.isOwner && fieldErr(d)" :id="'perr-' + d.key" class="se-err" role="alert" :data-err="d.key">{{ fieldErr(d) }}</div>
              <div v-if="ps.isOwner && changed(d)" class="sc-save on"><button class="btn pri sm" type="button" :data-save="d.key" :title="whyOff({ off: !ps.writeOn })" :disabled="!!fieldErr(d)" @click="ask(d)">Save</button><button class="btn out sm" type="button" @click="set(d, saved(d))">Undo</button></div>
            </div>
          </section>
        </div>
        </template>
      </template>

      <h3 class="rc-sec" style="margin: 16px 0 0">Pay rules</h3>
      <GradeBandsEditor />
      <LoanTableEditor />
      <div class="sc-pol">
        <section class="kcard" data-testid="discount"><div class="kch"><b>Staff discount</b></div><div class="kcb"><div v-for="(v, g) in (ps.norm.discountLadder as Record<string, number>)" :key="g" class="rc-kv"><span>{{ g }}</span><b>{{ v }}%</b></div></div></section>
      </div>

      <h3 class="rc-sec" style="margin: 16px 0 0">Recent Policy Changes</h3>
      <section class="kcard"><div class="kcb">
        <div class="tw"><table class="kt" style="min-width: 520px" data-testid="log-table"><thead><tr><th scope="col">When</th><th scope="col">Policy</th><th scope="col">Change</th><th scope="col">By</th></tr></thead><tbody>
          <tr v-for="l in ps.log.slice(0, 5)" :key="l._id"><td>{{ karachiWhen(l.changedAt) }}</td><td>{{ l.policyKey }}</td><td>{{ JSON.stringify(l.oldValue) }} to {{ JSON.stringify(l.newValue) }}</td><td>{{ l.changedBy }}</td></tr>
          <tr v-if="!ps.log.length"><td colspan="4" class="muted">No changes yet.</td></tr>
        </tbody></table></div>
        <p style="margin: 8px 0 0"><RouterLink to="/policy-log">See the full change log</RouterLink></p>
      </div></section>

      <template v-if="showLogins">
        <h3 id="logins" class="rc-sec" style="margin: 16px 0 0; scroll-margin-top: 12px">Logins</h3>
        <LoginsSection />
      </template>
    </template>

    <Dialog v-if="asking" :title="'Save ' + clean(byKey(asking).label)" @close="asking = ''">
      <p class="muted" style="margin: 0 0 8px; font-size: 13px">{{ shown(byKey(asking)) }} to {{ val(byKey(asking)) }}. This is logged and everyone is told.</p>
      <div class="kform" style="grid-template-columns: 1fr"><div class="kf"><label for="pol-why">Reason for the change*</label><input id="pol-why" v-model="reason" class="inp" maxlength="300" data-testid="policy-reason" /></div></div>
      <div v-if="err" class="se-err" role="alert" data-testid="dlg-error">{{ err }}</div>
      <template #footer><button class="btn out" type="button" data-close @click="asking = ''">Cancel</button><button class="btn pri" type="button" data-testid="policy-go" :disabled="ps.busy" :title="whyOff({ off: !ps.writeOn })" @click="go">Save and log</button></template>
    </Dialog>
  </div>
</template>
