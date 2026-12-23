<script setup lang="ts">
// Overtime manager. Who is waiting for overtime approval, day by day, in rupees: To approve (one card per person, a time ruler per day, bulk bar), By person (month
// calendar) and History (decided days, Undo). The maths is the main app's (logic/shifts.ts computeOt, a tested port) and the rupee rate is the SAME function payroll's
// otSummary uses (S.otDayRate); logic/overtime.ts has the screen's own pure parts. Approve / Reject write overtime_approvals exactly as before (stores/overtime.ts decide,
// reduce-only, VITE_OVERTIME_WRITE); a day inside a PAID payslip's period is locked, in the store as well as here. See DECISIONS.md "Overtime manager".
import { computed, onMounted, reactive, ref, watch } from 'vue'
import GradeBadge from '@/components/GradeBadge.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import OtDayRow from '@/components/OtDayRow.vue'
import { useOvertimeStore } from '@/stores/overtime'
import { whyOff } from '@/data/offReasons'
import { useAttendanceStore } from '@/stores/attendance'
import { useToast } from '@/composables'
import * as S from '@/logic/shifts'
import * as O from '@/logic/overtime'
import { fmtDate, fmtTime12 } from '@/logic/format'
import { isActiveEmployee } from '@/logic/active'
import LoaderLogo from '@/components/LoaderLogo.vue'

const ot = useOvertimeStore()
const att = useAttendanceStore()
const toast = useToast()
type Tab = 'appr' | 'ppl' | 'hist'
const tab = ref<Tab>('appr')
const period = ref<O.Period>('month')
const anchor = ref('')
const dept = ref('')
const q = ref('')
const person = ref<string | null>(null)
const open = reactive<Record<string, boolean>>({})
const mins = reactive<Record<string, number>>({})
const sel = reactive<Record<string, boolean>>({})
const busy = ref(false)
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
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
const dayLabel = (d: string) => DOW[new Date(d + 'T00:00:00Z').getUTCDay()] + ' ' + fmtDate(d).replace(/ \d{4}$/, '')
const short = (d: string) => fmtDate(d).replace(/ \d{4}$/, '')
function resetAnchor() {
  const k = ot.monthKey
  anchor.value = att.today.slice(0, 7) === k ? att.today : O.monthLast(k)
}
onMounted(async () => {
  await ot.load()
  resetAnchor()
})
watch(() => ot.monthKey, resetAnchor)
async function pickMonth(k: string) {
  clearAll()
  person.value = null
  await ot.load(k)
}
function clearAll() {
  for (const k of Object.keys(sel)) delete sel[k]
}

const mult = computed(() => ot.policy.ot.multiplier)
const win = computed(() => O.windowOf(period.value, ot.monthKey, anchor.value || ot.monthKey + '-01'))
const winText = computed(() => (period.value === 'month' ? '' : short(win.value.from) + (win.value.from === win.value.to ? '' : ' to ' + short(win.value.to))))
const canStep = (dir: 1 | -1) => O.stepAnchor(period.value, ot.monthKey, anchor.value, dir) !== anchor.value
function step(dir: 1 | -1) {
  anchor.value = O.stepAnchor(period.value, ot.monthKey, anchor.value, dir)
}
const depts = computed(() => [...new Set(ot.items.map((i) => String(i.e.department || '').trim()).filter(Boolean))].sort())
const matches = (i: O.DayItem) => (!dept.value || String(i.e.department || '').trim() === dept.value) && (!q.value.trim() || String(i.e.name || '').toLowerCase().includes(q.value.trim().toLowerCase()))
const inView = computed(() => ot.items.filter((i) => matches(i) && O.inWin(i.x.d, win.value)))
const draft = (i: O.DayItem) => mins[i.key] ?? i.computed
const geoOf = (i: O.DayItem) => O.rulerGeo(i.x, ot.policy)
const tot = computed(() => O.totals(inView.value, mins, mult.value))
const splitTotal = computed(() => tot.value.waitingPkr + tot.value.approvedPkr + tot.value.rejectedPkr || 1)
const wpct = (n: number) => (n / splitTotal.value) * 100
const periodWord = computed(() => (period.value === 'month' ? 'this month' : period.value === 'week' ? 'this week' : 'in this half'))
const hmText = (m: number) => (m ? S.otHM(m) : '0 min')

const waitingGroups = computed(() => O.byPerson(inView.value.filter((i) => i.state === 'pending')))
const everyone = computed(() => O.byPerson(inView.value))
const history = computed(() => inView.value.filter((i) => i.state !== 'pending').sort((a, b) => b.x.d.localeCompare(a.x.d) || String(a.e.name).localeCompare(String(b.e.name))))
const personItems = computed(() => (person.value ? ot.items.filter((i) => i.e._id === person.value).sort((a, b) => b.x.d.localeCompare(a.x.d)) : []))
const personEmp = computed(() => personItems.value[0]?.e || (person.value ? att.people.find((e) => e._id === person.value) : null) || null)
const personTot = computed(() => O.totals(personItems.value, mins, mult.value))
const personRate = computed(() => personItems.value.find((i) => i.rate > 0)?.rate || 0)
const cal = computed(() => O.calendar(ot.monthKey, personItems.value))
const spark = (g: O.PersonGroup) => [...g.items].reverse().slice(-8)
const sumPkr = (items: O.DayItem[]) => items.reduce((s, i) => s + O.dayPkr(i, i.state === 'pending' ? draft(i) : i.minutes, mult.value), 0)
const sumMin = (items: O.DayItem[]) => items.reduce((s, i) => s + (i.state === 'pending' ? draft(i) : i.minutes), 0)
const waitingOf = (g: O.PersonGroup) => g.items.filter((i) => i.state === 'pending')
const selectable = (i: O.DayItem) => i.state === 'pending' && !i.locked && ot.canApprove

const selected = computed(() => ot.items.filter((i) => sel[i.key] && selectable(i)))
const selPkr = computed(() => sumPkr(selected.value))
const allSel = (g: O.PersonGroup) => {
  const w = waitingOf(g).filter(selectable)
  return w.length > 0 && w.every((i) => sel[i.key])
}
function togglePerson(g: O.PersonGroup, on: boolean) {
  waitingOf(g).filter(selectable).forEach((i) => (sel[i.key] = on))
  if (on) open[g.e._id] = true
}
function goPerson(id: string) {
  person.value = id
  tab.value = 'ppl'
}
function setTab(t: Tab) {
  tab.value = t
  if (t !== 'ppl') person.value = null
}

async function decideOne(i: O.DayItem, st: 'approved' | 'rejected') {
  const v = draft(i)
  if (st === 'approved') {
    if (!(v > 0)) return toast('Set minutes above 0, or reject the day.')
    if (v > i.computed) return toast(`Minutes can only be reduced, not raised (most ${i.computed}).`)
  }
  const res = await ot.decide(i.e._id, i.x.d, st, st === 'approved' ? v : null)
  if (res.ok) {
    delete mins[i.key]
    delete sel[i.key]
  }
  toast(res.message)
}
async function decideSet(items: O.DayItem[], st: 'approved' | 'rejected') {
  if (busy.value) return
  const todo = items.filter(selectable)
  const skip = st === 'approved' ? todo.filter((i) => !(draft(i) > 0)).length : 0
  const go = todo.filter((i) => st === 'rejected' || draft(i) > 0)
  if (!go.length) return toast('Nothing to ' + (st === 'approved' ? 'approve' : 'reject') + '.')
  busy.value = true
  try {
    const r = await ot.decideMany(go.map((i) => ({ empId: i.e._id, date: i.x.d, minutes: draft(i) })), st)
    go.forEach((i) => {
      if (ot.items.find((x) => x.key === i.key)?.state !== 'pending') {
        delete mins[i.key]
        delete sel[i.key]
      }
    })
    const w = st === 'approved' ? 'approved' : 'rejected'
    toast(r.failed ? `${r.done} ${w}, ${r.failed} not saved. ${r.message}` : `${r.done} day${r.done === 1 ? '' : 's'} ${w}.` + (skip ? ` ${skip} left, no minutes set.` : ''))
  } finally {
    busy.value = false
  }
}
async function histDo(i: O.DayItem) {
  const a = O.historyAct(i)
  if (!a) return
  const res = await ot.decide(i.e._id, i.x.d, a.status, a.status === 'approved' ? a.minutes : null)
  toast(res.message)
}
function jump(date: string) {
  const el = document.querySelector(`[data-day$="|${date}"]`) as HTMLElement | null
  el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
}
const notEligible = computed(() => {
  const emps = att.people.filter(isActiveEmployee)
  // the cleaned policy (ot.policy is shiftPolicy of the same raw one): otEligible would otherwise rebuild it for every person, twice
  const reasons = emps.map((p) => S.otEligible(p, ot.policy).reason)
  return { top: reasons.filter((r) => r === 'grade').length, piece: reasons.filter((r) => r === 'piece').length }
})
const rule = computed(() => {
  const o = ot.policy.ot
  const from = o.countFrom === 'afterThreshold' ? `from minute ${o.thresholdMinutes + 1} after the shift end` : `from the shift end, once the last punch-out is more than ${o.thresholdMinutes} minutes after it`
  const hrs = (m: number) => (m % 60 ? m + ' minutes' : m / 60 + (m === 60 ? ' hour' : ' hours'))
  const cap = o.offDayCapMinutes === o.dailyCapMinutes ? hrs(o.dailyCapMinutes) + ' a day' : `${hrs(o.dailyCapMinutes)} on weekdays and ${hrs(o.offDayCapMinutes)} on Sundays and holidays`
  return `Overtime counts ${from}, rounded down to ${o.roundMinutes} minutes, up to ${cap}, at the person's own hourly rate (basic salary divided by ${ot.policy.workingDays} working days and by the paid shift hours). Grade ${o.minGrade} and above, and piece-rate workers, do not earn overtime. Approved minutes can only be lowered. Once a pay run is paid, its days are locked.`
})
</script>

<template>
  <div class="otm pgw" data-testid="overtime">
    <LoaderLogo v-if="ot.status === 'loading' || ot.status === 'idle'" label="Loading overtime" />
    <NeedsRules v-else-if="att.baseStatus === 'denied'" title="This login cannot read overtime" text="The rules let owners and managers read the people list and overtime approvals." />
    <div v-else-if="ot.status === 'error'" class="bn red" role="alert"><span>Could not load overtime. Check your connection and try again.</span></div>
    <template v-else>
      <div v-if="ot.unread" class="bn red" role="alert"><span>Overtime approvals could not be read, so no overtime is paid until they can be.</span></div>

      <section class="otm-sum" data-testid="ot-summary" aria-label="Overtime in rupees">
        <div class="otm-fig wt">
          <small>Waiting for approval</small>
          <b data-testid="ot-waiting-pkr"><i>Rs</i>{{ Math.round(tot.waitingPkr).toLocaleString('en-US') }}</b>
          <em>{{ tot.waitingDays }} day{{ tot.waitingDays === 1 ? '' : 's' }}, {{ hmText(tot.waitingMin) }} of overtime</em>
        </div>
        <div class="otm-fig">
          <small>Approved, goes to payroll</small>
          <b data-testid="ot-approved-pkr"><i>Rs</i>{{ Math.round(tot.approvedPkr).toLocaleString('en-US') }}</b>
          <em>{{ tot.approvedDays }} day{{ tot.approvedDays === 1 ? '' : 's' }}, {{ hmText(tot.approvedMin) }} of overtime</em>
        </div>
        <div class="otm-fig">
          <small>Everything computed {{ periodWord }}</small>
          <div class="otm-split" role="img" :aria-label="`Approved ${O.rs(tot.approvedPkr)}, waiting ${O.rs(tot.waitingPkr)}, rejected ${O.rs(tot.rejectedPkr)}`">
            <span :style="{ width: wpct(tot.approvedPkr) + '%', background: 'var(--text)' }" /><span :style="{ width: wpct(tot.waitingPkr) + '%', background: 'var(--otm-or)' }" /><span :style="{ width: wpct(tot.rejectedPkr) + '%', background: 'var(--border2)' }" />
          </div>
          <div class="otm-key"><span><u style="background: var(--text)" />Approved</span><span><u style="background: var(--otm-or)" />Waiting</span><span><u style="background: var(--border2)" />Rejected</span></div>
        </div>
      </section>

      <div class="otm-ctl">
        <div class="otm-seg" role="tablist" aria-label="View">
          <button v-for="t in [['appr', 'To approve'], ['ppl', 'By person'], ['hist', 'History']] as const" :key="t[0]" type="button" role="tab" :aria-selected="tab === t[0]" :class="{ on: tab === t[0] }" :data-tab="t[0]" @click="setTab(t[0])">{{ t[1] }}</button>
        </div>
        <div class="otm-seg" role="group" aria-label="Period">
          <button v-for="p in [['week', 'Week'], ['half', '15 days'], ['month', 'Month']] as const" :key="p[0]" type="button" :aria-pressed="period === p[0]" :class="{ on: period === p[0] }" :data-period="p[0]" @click="period = p[0]">{{ p[1] }}</button>
        </div>
        <span v-if="period !== 'month'" class="otm-win">
          <button class="btn out sm" type="button" aria-label="Earlier" :disabled="!canStep(-1)" @click="step(-1)">&lsaquo;</button>
          <span data-testid="ot-window">{{ winText }}</span>
          <button class="btn out sm" type="button" aria-label="Later" :disabled="!canStep(1)" @click="step(1)">&rsaquo;</button>
        </span>
        <select class="inp" aria-label="Month" data-testid="ot-month" :value="ot.monthKey" @change="pickMonth(($event.target as HTMLSelectElement).value)"><option v-for="m in months" :key="m.v" :value="m.v">{{ m.l }}</option></select>
        <span class="sp" />
        <select v-model="dept" class="inp" aria-label="Department" data-testid="ot-dept"><option value="">All departments</option><option v-for="d in depts" :key="d" :value="d">{{ d }}</option></select>
        <input v-model="q" class="inp" type="search" placeholder="Search name" aria-label="Search name" data-testid="ot-search" />
      </div>

      <!-- TO APPROVE -->
      <div v-if="tab === 'appr'" data-testid="ot-rows">
        <div v-if="waitingGroups.length" class="otm-list">
          <div v-for="g in waitingGroups" :key="g.e._id" class="otm-pc" :class="{ 'otm-open': open[g.e._id] }" :data-person="g.e._id">
            <div class="otm-ph">
              <input v-if="ot.canApprove" class="otm-ck" type="checkbox" :aria-label="'Select all waiting days for ' + g.e.name" :checked="allSel(g)" @change="togglePerson(g, ($event.target as HTMLInputElement).checked)" />
              <button class="otm-hbtn" type="button" :aria-expanded="!!open[g.e._id]" @click="open[g.e._id] = !open[g.e._id]">
                <i class="otm-chev" />
                <span class="otm-av" aria-hidden="true">{{ O.initials(g.e.name) }}</span>
                <span class="otm-who"><b>{{ g.e.name }}</b><GradeBadge :grade="g.e.paygrade" :size="18" /><span class="otm-sub">{{ g.e.department || 'No department' }}, {{ waitingOf(g).length }} day{{ waitingOf(g).length === 1 ? '' : 's' }} waiting</span></span>
                <span class="otm-spark" aria-hidden="true"><i v-for="i in spark(g)" :key="i.key" :class="i.state" :style="{ height: Math.max(12, (i.computed / (S.otCapFor(ot.policy.ot, i.x.k) || 1)) * 100) + '%' }" /></span>
                <span class="otm-amt wt"><b>{{ O.rs(sumPkr(waitingOf(g))) }}</b><small>{{ S.otHM(sumMin(waitingOf(g))) }}</small></span>
              </button>
              <button v-if="ot.canApprove && waitingOf(g).some(selectable)" class="btn pri sm" type="button" :data-pa="g.e._id" :disabled="busy" :title="whyOff({ off: !ot.writeOn })" @click="decideSet(waitingOf(g), 'approved')">Approve all</button>
            </div>
            <div v-if="open[g.e._id]" class="otm-dd">
              <div class="otm-cap">
                <span v-if="ot.policy.ot.countFrom === 'afterThreshold'"><s style="background: repeating-linear-gradient(135deg, var(--otm-hatch) 0 4px, transparent 4px 8px)" />First {{ ot.policy.ot.thresholdMinutes }} min, unpaid</span>
                <span><s style="background: var(--otm-orbg)" />Computed</span>
                <span><s style="background: var(--otm-or); border-color: var(--otm-or)" />Approved. Click or drag the bar, or use the arrow keys.</span>
              </div>
              <OtDayRow
                v-for="i in waitingOf(g)" :key="i.key" :item="i" :geo="geoOf(i)" :minutes="draft(i)" :selected="!!sel[i.key]" :can-approve="ot.canApprove" :write-off="!ot.writeOn" :mult="mult" :day-label="dayLabel(i.x.d)"
                @update:minutes="mins[i.key] = $event" @select="sel[i.key] = $event" @approve="decideOne(i, 'approved')" @reject="decideOne(i, 'rejected')"
              />
              <div class="otm-more"><button type="button" @click="goPerson(g.e._id)">See {{ String(g.e.name).split(' ')[0] }}'s whole month</button></div>
            </div>
          </div>
        </div>
        <div v-else class="otm-empty"><b>{{ ot.running ? 'All overtime is decided.' : 'Overtime is not being counted.' }}</b>{{ ot.running ? 'New days appear here the morning after.' : O.statusText(ot.policy) }}</div>
      </div>

      <!-- BY PERSON -->
      <div v-else-if="tab === 'ppl'">
        <template v-if="person && personEmp">
          <div class="otm-pc">
            <div class="otm-mh">
              <button class="btn out sm" type="button" data-back @click="person = null">Everyone</button>
              <span class="otm-av" aria-hidden="true">{{ O.initials(personEmp.name) }}</span>
              <span class="otm-who"><b style="font-size: 17px">{{ personEmp.name }}</b><GradeBadge :grade="personEmp.paygrade" :size="18" /><span class="otm-sub">{{ personEmp.department || 'No department' }}<template v-if="personRate">, {{ O.rs(personRate) }} an hour</template></span></span>
            </div>
            <div class="otm-cal" role="grid" :aria-label="'Overtime calendar, ' + ot.monthKey">
              <div v-for="d in ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']" :key="d" class="hd">{{ d }}</div>
              <template v-for="(c, n) in cal" :key="n">
                <div v-if="!c" class="bl" />
                <button v-else-if="c.item" type="button" class="c" :class="c.item.state" :data-cal="c.date" :aria-label="dayLabel(c.date) + ', ' + S.otHM(c.item.state === 'approved' ? c.item.minutes : c.item.computed) + ', ' + (c.item.state === 'pending' ? 'waiting' : c.item.state)" @click="jump(c.date)">
                  <b>{{ c.day }}</b><br />{{ S.otHM(c.item.state === 'approved' ? c.item.minutes : c.item.computed) }}
                  <i><u :style="{ width: ((c.item.state === 'approved' ? c.item.minutes : c.item.computed) / (S.otCapFor(ot.policy.ot, c.item.x.k) || 1)) * 100 + '%' }" /></i>
                </button>
                <div v-else><b>{{ c.day }}</b></div>
              </template>
            </div>
            <div class="otm-tot">
              <div><small>Approved this month</small><b data-testid="ot-person-approved">{{ O.rs(personTot.approvedPkr) }}</b></div>
              <div class="wt"><small>Waiting</small><b>{{ O.rs(personTot.waitingPkr) }}</b></div>
              <div><small>Overtime days</small><b>{{ personItems.length }}</b></div>
            </div>
            <div class="otm-dd">
              <OtDayRow
                v-for="i in personItems" :key="i.key" :item="i" :geo="geoOf(i)" :minutes="draft(i)" :selected="!!sel[i.key]" :can-approve="ot.canApprove" :write-off="!ot.writeOn" :mult="mult" :day-label="dayLabel(i.x.d)"
                @update:minutes="mins[i.key] = $event" @select="sel[i.key] = $event" @approve="decideOne(i, 'approved')" @reject="decideOne(i, 'rejected')" @hist="histDo(i)"
              />
              <div v-if="!personItems.length" class="otm-empty" style="border: 0">No overtime this month.</div>
            </div>
          </div>
        </template>
        <div v-else-if="everyone.length" class="otm-list">
          <div v-for="g in everyone" :key="g.e._id" class="otm-pc">
            <div class="otm-ph">
              <button class="otm-hbtn" type="button" :data-pp="g.e._id" @click="goPerson(g.e._id)">
                <span class="otm-av" aria-hidden="true">{{ O.initials(g.e.name) }}</span>
                <span class="otm-who"><b>{{ g.e.name }}</b><GradeBadge :grade="g.e.paygrade" :size="18" /><span class="otm-sub">{{ g.e.department || 'No department' }}, {{ g.items.length }} overtime day{{ g.items.length === 1 ? '' : 's' }}</span></span>
                <span class="otm-spark" aria-hidden="true"><i v-for="i in spark(g)" :key="i.key" :class="i.state" :style="{ height: Math.max(12, (i.computed / (S.otCapFor(ot.policy.ot, i.x.k) || 1)) * 100) + '%' }" /></span>
                <span class="otm-amt"><b>{{ O.rs(O.totals(g.items, mins, mult).approvedPkr) }}</b><small>approved</small></span>
                <span class="otm-amt wt"><b>{{ O.rs(O.totals(g.items, mins, mult).waitingPkr) }}</b><small>waiting</small></span>
              </button>
            </div>
          </div>
        </div>
        <div v-else class="otm-empty"><b>No overtime in this period.</b>Try the whole month, or another month.</div>
      </div>

      <!-- HISTORY -->
      <div v-else data-testid="ot-history">
        <div v-if="history.length" class="otm-pc">
          <div v-for="i in history" :key="i.key" class="otm-hr" :data-hist="i.key">
            <div><b>{{ i.e.name }}</b><small>{{ dayLabel(i.x.d) }}, out {{ fmtTime12(i.x.last) }}, {{ O.KIND_TEXT[i.x.k] ? O.KIND_TEXT[i.x.k] + ', ' : '' }}computed {{ S.otHM(i.computed) }}</small></div>
            <div><span class="otm-st" :class="i.state">{{ i.state === 'approved' ? 'Approved ' + S.otHM(i.minutes) : 'Rejected' }}</span></div>
            <div><b v-if="i.state === 'approved'">{{ O.rs(O.dayPkr(i, i.minutes, mult)) }}</b><span v-else class="muted">Not paid</span><small>by {{ i.ap?.byName || i.ap?.by || '?' }}</small></div>
            <div class="otm-act">
              <span v-if="i.locked" class="otm-lk" data-testid="ot-locked">Locked</span>
              <button v-else-if="ot.canApprove && O.historyAct(i)" class="btn out sm" type="button" :data-undo="i.key" @click="histDo(i)">{{ O.historyAct(i)!.label }}</button>
            </div>
          </div>
        </div>
        <div v-else class="otm-empty"><b>No decisions in this period.</b>Approved and rejected days show here.</div>
      </div>

      <div v-if="selected.length && ot.canApprove" class="otm-bulk" role="region" aria-label="Selected days" data-testid="ot-bulk">
        <span><b>{{ selected.length }} day{{ selected.length === 1 ? '' : 's' }}</b> selected, {{ O.rs(selPkr) }}</span>
        <button class="btn sm" type="button" data-ba :disabled="busy" :title="whyOff({ off: !ot.writeOn })" @click="decideSet(selected, 'approved')">Approve</button>
        <button class="btn sm gh" type="button" data-br :disabled="busy" :title="whyOff({ off: !ot.writeOn })" @click="decideSet(selected, 'rejected')">Reject</button>
        <button class="btn sm gh" type="button" data-bc @click="clearAll()">Clear</button>
      </div>

      <div class="otm-foot" data-testid="ot-rule">
        <p style="margin: 0">{{ rule }}</p>
        <details data-testid="no-grade" style="margin-top: 8px">
          <summary>No grade set: cannot earn overtime ({{ ot.noGrade.length }})</summary>
          <ul>
            <li v-for="p in ot.noGrade" :key="p.id"><b>{{ p.name }}</b>, {{ p.department || 'No department' }}{{ p.grade ? ': grade "' + p.grade + '" is not a grade' : '' }}. Set a grade on the employee record first.</li>
            <li v-if="!ot.noGrade.length">Everyone has a grade.</li>
          </ul>
          <p style="margin: 6px 0 0">Not eligible by rule: {{ notEligible.top }} {{ notEligible.top === 1 ? 'person' : 'people' }} at {{ ot.policy.ot.minGrade }} and above, and {{ notEligible.piece }} piece-rate {{ notEligible.piece === 1 ? 'worker' : 'workers' }}.</p>
        </details>
      </div>
    </template>
  </div>
</template>
