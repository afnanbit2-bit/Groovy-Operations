<script setup lang="ts">
// Overtime (mock overtime). The month's overtime days that wait for Mustafa, Ammar or Afnan, with Approve / Reject, and the people who cannot earn
// overtime. The maths is the main app's (logic/shifts.ts computeOt, a tested port): THE CODE is what is live, see DECISIONS.md "Phase 3" for where
// it differs from the decided rule. Approve / Reject write overtime_approvals as hovtDecideDay does, only with VITE_OVERTIME_WRITE (default ON, =off turns it off).
import { computed, onMounted, ref } from 'vue'
import GradeBadge from '@/components/GradeBadge.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import { useOvertimeStore } from '@/stores/overtime'
import { useAttendanceStore } from '@/stores/attendance'
import { useToast } from '@/composables'
import * as S from '@/logic/shifts'
import * as O from '@/logic/overtime'
import { fmtDate, fmtTime12 } from '@/logic/format'
import { isActiveEmployee } from '@/logic/active'

const ot = useOvertimeStore()
const att = useAttendanceStore()
const toast = useToast()
const waiting = ref(true)
const mins = ref<Record<string, number>>({})
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const months = computed(() => {
  const out: Array<{ v: string; l: string }> = []
  let m = att.today.slice(0, 7)
  for (let i = 0; i < 6; i++) {
    out.push({ v: m, l: `${MON[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}` })
    const y = +m.slice(0, 4),
      mm = +m.slice(5, 7)
    m = mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, '0')}`
  }
  return out
})
const rows = computed(() => (waiting.value ? ot.list.filter((r) => O.rowState(r).key === 'pending') : ot.list))
const key = (r: O.OtRow) => r.e._id + '|' + r.x.d
const startVal = (r: O.OtRow) => (r.ap && r.ap.status === 'approved' ? Math.min(r.ap.approvedMinutes, r.x.m) : r.x.m)
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const label = (d: string) => DOW[new Date(d + 'T00:00:00Z').getUTCDay()] + ' ' + fmtDate(d).replace(/ \d{4}$/, '')
onMounted(() => void ot.load())
async function decide(r: O.OtRow, st: 'approved' | 'rejected') {
  const raw = mins.value[key(r)]
  const v = raw === undefined ? r.x.m : Number(raw)
  if (st === 'approved') {
    if (!(v > 0)) return toast('Enter minutes above 0, or reject it.')
    if (v > r.x.m) return toast(`Minutes can only be reduced, not raised (most ${r.x.m}).`)
  }
  const res = await ot.decide(r.e._id, r.x.d, st, st === 'approved' ? v : null)
  toast(res.message)
}
const notEligible = computed(() => {
  const emps = att.people.filter(isActiveEmployee)
  return { top: emps.filter((p) => S.otEligible(p, att.rawPolicy).reason === 'grade').length, piece: emps.filter((p) => S.otEligible(p, att.rawPolicy).reason === 'piece').length }
})
</script>

<template>
  <div class="pgw" data-testid="overtime">
    <div v-if="ot.status === 'loading' || ot.status === 'idle'" class="muted">Loading overtime.</div>
    <NeedsRules v-else-if="att.baseStatus === 'denied'" title="This login cannot read overtime" text="The rules let owners and managers read the people list and overtime approvals." />
    <div v-else-if="ot.status === 'error'" class="bn red" role="alert"><span>Could not load overtime. Check your connection and try again.</span></div>
    <template v-else>
      <section class="kcard"><div class="kch"><b>Overtime to approve</b></div><div class="kcb">
        <div class="bn" :class="ot.policy.ot.active && ot.policy.ot.from && ot.policy.active ? 'blue' : 'amber'" role="status" data-testid="ot-status" style="margin-bottom: 10px"><span>{{ ot.statusText }} Afnan, Ammar or Mustafa can approve a day for the minutes it computed or fewer, or reject it.</span></div>
        <div class="bn" :class="ot.countFrom.matches ? 'green' : 'amber'" role="status" data-testid="ot-countfrom" style="margin-bottom: 10px"><span>{{ ot.countFrom.text }}</span></div>
        <div v-if="!ot.writeOn && ot.canApprove" class="bn blue" role="status" data-testid="write-off" style="margin-bottom: 10px"><span>Approving from here is switched off until the switch is turned on (VITE_OVERTIME_WRITE). Approve in GRVY Ops, Policy Engine, for now.</span></div>
        <div v-if="ot.unread" class="bn red" role="alert" style="margin-bottom: 10px"><span>Overtime approvals could not be read, so no overtime is paid until they can be.</span></div>
        <div class="kfb" style="margin-bottom: 8px">
          <select class="inp" aria-label="Month" data-testid="ot-month" :value="ot.monthKey" @change="ot.load(($event.target as HTMLSelectElement).value)"><option v-for="m in months" :key="m.v" :value="m.v">{{ m.l }}</option></select>
          <button class="btn out sm" type="button" @click="ot.load(att.today.slice(0, 7))">Show this month</button>
          <label class="chk" style="margin-left: 4px"><input v-model="waiting" type="checkbox" data-testid="ot-waiting" /> Waiting for approval only</label>
          <span class="sp" /><span class="cnt2">{{ rows.length }} {{ rows.length === 1 ? 'row' : 'rows' }}</span>
        </div>
        <div data-testid="ot-rows">
          <div v-for="r in rows.slice(0, 100)" :key="key(r)" class="sb-row">
            <div class="g"><b>{{ r.e.name }}</b> <GradeBadge :grade="r.e.paygrade" :size="18" /><small>{{ label(r.x.d) }}<template v-if="O.KIND_TEXT[r.x.k]"> · <span class="sb-chip v">{{ O.KIND_TEXT[r.x.k] }}</span></template> · out at {{ fmtTime12(r.x.last) }} · {{ S.otHM(r.x.m) }} computed</small></div>
            <template v-if="O.rowState(r).key === 'approved'"><span class="pill green">{{ O.rowState(r).text }}</span></template>
            <template v-else-if="O.rowState(r).key === 'rejected'"><span class="pill red">{{ O.rowState(r).text }}</span></template>
            <span v-else class="pill amber">Waits</span>
            <template v-if="ot.canApprove">
              <label class="muted" style="font-size: 12px; display: flex; align-items: center; gap: 6px">Minutes<input class="inp" style="width: 72px" type="number" min="0" :max="r.x.m" step="1" :value="mins[key(r)] ?? startVal(r)" :aria-label="'Minutes to approve for ' + r.e.name" :data-m="key(r)" @input="mins[key(r)] = Number(($event.target as HTMLInputElement).value)" /></label>
              <button class="btn pri sm" type="button" :data-ap="key(r)" @click="decide(r, 'approved')">Approve</button>
              <button class="btn out sm" type="button" :data-rj="key(r)" @click="decide(r, 'rejected')">Reject</button>
            </template>
          </div>
          <div v-if="!rows.length" class="emp"><b>Nothing is waiting for approval.</b><p>{{ waiting ? 'Untick "Waiting for approval only" to see the decided ones.' : 'No overtime in this month.' }}</p></div>
          <div v-if="rows.length > 100" class="muted" style="padding-top: 6px; font-size: 13px">and {{ rows.length - 100 }} more</div>
        </div>
        <p class="muted" style="font-size: 12px; margin: 10px 0 0">Overtime counts only when the last punch-out is more than {{ ot.policy.ot.thresholdMinutes }} minutes after the shift end, {{ ot.policy.ot.countFrom === 'afterThreshold' ? 'after those minutes' : 'from the shift end' }}, rounded down to {{ ot.policy.ot.roundMinutes }} minutes. Approved minutes can only be reduced, never raised. Paid at the person's own hourly rate.</p>
      </div></section>
      <section class="kcard"><div class="kch"><b>No grade set: cannot earn overtime ({{ ot.noGrade.length }})</b></div><div class="kcb" data-testid="no-grade">
        <div v-for="p in ot.noGrade.slice(0, 60)" :key="p.id" class="sb-row"><div class="g"><b>{{ p.name }}</b><small>{{ p.department || 'No department' }}{{ p.grade ? ': grade "' + p.grade + '" is not a grade' : '' }}. Set a grade on the employee record first.</small></div></div>
        <div v-if="!ot.noGrade.length" class="emp"><b>Everyone has a grade</b></div>
        <p class="muted" style="font-size: 12px; margin: 8px 0 0">Not eligible by rule: {{ notEligible.top }} {{ notEligible.top === 1 ? 'person' : 'people' }} at {{ ot.policy.ot.minGrade }} and above, and {{ notEligible.piece }} piece-rate {{ notEligible.piece === 1 ? 'worker' : 'workers' }}.</p>
      </div></section>
    </template>
  </div>
</template>
