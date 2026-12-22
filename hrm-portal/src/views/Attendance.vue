<script setup lang="ts">
// Attendance (mock attendance). Tabs Daily and Monthly, the K40 sync pill, and the "Correct a day" dialog. Staff read the whole day from the
// K40 feed (read-only); a worker reads ONLY their own punches. The numbers come from logic/attendance.ts (a tested port of the main app's maths).
// The portal never writes attendance: a correction is a separate overlay record, and saving one needs VITE_CORRECTIONS_WRITE.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Dialog from '@/components/Dialog.vue'
import GradeBadge from '@/components/GradeBadge.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import PAvatar from '@/components/PAvatar.vue'
import PersonLink from '@/components/PersonLink.vue'
import PageActions from '@/components/PageActions.vue'
import { useAttendanceStore, type DayBundle, type MonthBundle } from '@/stores/attendance'
import { useAttendanceSource } from '@/data/provider'
import { useSession } from '@/auth/session'
import { useToast } from '@/composables'
import * as A from '@/logic/attendance'
import * as C from '@/logic/corrections'
import * as S from '@/logic/shifts'
import { addDays } from '@/logic/leave'
import { fmtDate, fmtTime12 } from '@/logic/format'
import { isActiveEmployee } from '@/logic/active'
import { whyOff } from '@/data/offReasons'

const att = useAttendanceStore()
const session = useSession()
const toast = useToast()
const router = useRouter()
const staff = computed(() => session.role.value !== 'worker')
const tab = ref<'daily' | 'monthly'>('daily')
const off = ref(0)
const view = ref<'cards' | 'list'>('cards')
const month = ref('')
const day = ref<DayBundle | null>(null)
const mon = ref<MonthBundle | null>(null)
const monthForLates = ref<MonthBundle | null>(null)
const status = ref<'loading' | 'ready' | 'error'>('loading')
const own = ref<Awaited<ReturnType<typeof att.loadOwn>>>([])
const allEx = ref(false)
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | null = null

const date = computed(() => addDays(att.today, off.value))
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const dayLabel = (iso: string) => (iso === att.today ? 'Today' : iso === addDays(att.today, -1) ? 'Yesterday' : DOW[new Date(iso + 'T00:00:00Z').getUTCDay()])
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const ymLabel = (ym: string) => `${MON[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`
const months = computed(() => {
  const out: string[] = []
  let m = att.today.slice(0, 7)
  for (let i = 0; i < 12; i++) {
    out.push(m)
    const y = +m.slice(0, 4),
      mm = +m.slice(5, 7)
    m = mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, '0')}`
  }
  return out
})
/** The Reports range that matches the month on screen (this or last month); an older month has none, so its names stay plain. */
const monthRange = computed<'this' | 'last' | null>(() => (month.value === att.today.slice(0, 7) ? 'this' : month.value === months.value[1] ? 'last' : null))
const pill = computed(() => A.syncPill(att.metaStatus === 'unreadable' ? undefined : att.meta, now.value))
const pol = computed(() => att.policy)
const lateGrace = computed(() => pol.value.graceLate ?? 30)
const latesPerDay = computed(() => S.lateCount(att.rawPolicy, date.value))

async function load() {
  status.value = 'loading'
  try {
    await att.loadBase()
    if (att.baseStatus === 'denied') {
      status.value = 'error'
      return
    }
    if (!month.value) month.value = att.today.slice(0, 7)
    void att.loadMeta()
    if (!staff.value) {
      own.value = await att.loadOwn(10)
    } else if (tab.value === 'daily') {
      day.value = await att.loadDay(date.value)
      void att.loadMonth(date.value.slice(0, 7)).then((m) => (monthForLates.value = m)).catch(() => undefined)
    } else {
      mon.value = await att.loadMonth(month.value)
    }
    status.value = att.baseStatus === 'ready' ? 'ready' : 'error'
  } catch {
    status.value = 'error'
  }
}
onMounted(() => {
  void load()
  timer = setInterval(() => (now.value = Date.now()), 30000)
})
onBeforeUnmount(() => timer && clearInterval(timer))
watch([tab, off, month], () => void load())

// ---- daily presentation ----
const stDesc = (r: A.DailyRow) => {
  switch (r.status) {
    case 'holiday': return { t: r.holiday ? 'Public holiday: ' + r.holiday : 'Weekly off', th: 'gray', sub: '', pulse: false }
    case 'leave': return { t: 'On leave', th: 'blue', sub: r.leave ? r.leave.type.charAt(0).toUpperCase() + r.leave.type.slice(1) : '', pulse: false }
    case 'present': return { t: 'Present', th: 'green', sub: 'machine down', pulse: false }
    case 'unpaid': return { t: 'Unpaid day', th: 'amber', sub: '', pulse: false }
    case 'absent': return { t: 'Not punched', th: 'gray', sub: '', pulse: false }
    case 'untracked': return { t: 'Not counted', th: 'gray', sub: 'before the policy start', pulse: false }
    case 'in': return { t: 'IN', th: 'green', sub: 'since ' + fmtTime12(r.first), pulse: true }
    case 'late': return { t: 'LATE', th: 'amber', sub: 'since ' + fmtTime12(r.first), pulse: false }
    default: return { t: 'OUT', th: 'gray', sub: 'out at ' + fmtTime12(r.last), pulse: false }
  }
}
const hoursOf = (r: A.DailyRow) => (r.first && r.last && r.punches.length > 1 ? S.otHM(S.minutesBetween(r.first, r.last)) : '')
const monthLates = (id: string) => monthForLates.value?.range.byEmp[id]?.late ?? 0
const punched = computed(() => day.value?.rows.filter((r) => ['in', 'late', 'out', 'present'].includes(r.status)).length ?? 0)
const lates = computed(() => day.value?.rows.filter((r) => r.status === 'late') ?? [])
const noOut = computed(() => day.value?.rows.filter((r) => r.noOut) ?? [])
const allOff = computed(() => !!day.value?.rows.length && day.value.rows.every((r) => r.status === 'holiday'))
const firstLate = (r: A.DailyRow) => r.punches.find((p) => p.time === r.first)

// ---- monthly presentation ----
const showEm = computed(() => !!mon.value?.rows.some((r) => r.emq.has))
const outShown = computed(() => (allEx.value ? mon.value?.outList : mon.value?.outList.slice(0, 8)) ?? [])
const fmtN = (n: number) => n.toLocaleString('en-US')
async function excuse(o: MonthBundle['outList'][number], reason: string) {
  const r = await att.excuse(o.empId, o.date, o.kind, reason)
  toast(r.message)
  if (r.ok) mon.value = await att.loadMonth(month.value)
}

// ---- the "Correct a day" dialog ----
const dlg = ref(false)
const cs = ref({ pid: '', iso: '', what: 'add' as 'add' | 'fix' | 'present' | 'unpaid', punch: 'OUT' as 'IN' | 'OUT', time: '19:00', from: '', reason: '', ack: false })
const cerr = ref('')
const cbusy = ref(false)
const cpunches = ref('')
const cexisting = ref<Record<string, any> | null>(null) // eslint-disable-line @typescript-eslint/no-explicit-any
const cguard = ref<{ block: string; needsConfirm: boolean; text: string } | null>(null)
const people = computed(() => att.people.filter((p) => isActiveEmployee(p) && String(p.k40UserId || '').trim()).sort((a, b) => String(a.name).localeCompare(String(b.name))))
function openCorr(pid?: string, iso?: string) {
  cs.value = { pid: pid || people.value[0]?._id || '', iso: iso || addDays(att.today, -1), what: 'add', punch: 'OUT', time: '19:00', from: '', reason: '', ack: false }
  cerr.value = ''
  dlg.value = true
  void refreshCorr()
}
async function refreshCorr() {
  const { pid, iso } = cs.value
  const e = att.people.find((p) => p._id === pid)
  cpunches.value = ''
  cexisting.value = null
  cguard.value = null
  rawList.value = []
  if (!e || !iso) return
  try {
    const m = await useAttendanceSource().getPerson(iso, String(e.k40UserId).trim())
    const list = (Object.values(m || {}) as Array<{ time?: string; type?: string; timestamp?: string }>).sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''))
    rawList.value = list // the "Which punch is wrong" choices follow the person and the day picked
    cpunches.value = list.length ? list.map((p) => `${String(p.type || 'in').toUpperCase()} ${fmtTime12(p.time)}`).join(', ') : 'No punches from the K40 on this day.'
  } catch {
    cpunches.value = 'The K40 punches for this day could not be read.'
  }
  const ex = await att.correctionOf(pid, iso)
  cexisting.value = ex && ex.status === 'active' ? ex : null
  try {
    const g = await att.slipCheck(pid, [iso])
    cguard.value = g
  } catch {
    cguard.value = { block: '', needsConfirm: false, text: "Could not read this person's payslips, so it cannot be checked that this day is not already paid." }
  }
}
function input(): C.CorrInput {
  const t = { add: 'add_punch', fix: 'fix_time', present: 'day_present', unpaid: 'day_unpaid' }[cs.value.what] as C.CorrInput['type']
  const type = cs.value.punch === 'IN' ? 'in' : 'out'
  let ops: C.CorrOp[] = []
  if (cs.value.what === 'add') ops = [{ action: 'add', from: '', time: cs.value.time, punchType: type }]
  if (cs.value.what === 'fix') {
    const from = cs.value.from || fromTime(type)
    ops = [{ action: 'replace', from, time: cs.value.time, punchType: type }]
  }
  return { type: t, ops, reason: cs.value.reason }
}
/** The day's machine punches, earliest first: the "Which punch is wrong" list (the K40 types every punch as IN, so the person picks by time, not by type). */
const rawList = ref<Array<{ time?: string; type?: string }>>([])
const punchChoices = computed(() => rawList.value.map((p) => String(p.time || '').slice(0, 5)).filter((t) => /^\d{2}:\d{2}$/.test(t)).sort())
// a sensible default: fixing an OUT starts on the last punch of the day, fixing an IN on the first
watch([() => cs.value.what, () => cs.value.punch, punchChoices], () => {
  if (cs.value.what !== 'fix') return
  const list = punchChoices.value
  if (!list.length) cs.value.from = ''
  else if (!list.includes(cs.value.from)) cs.value.from = cs.value.punch === 'OUT' ? list[list.length - 1] : list[0]
})
/** Falls back to the first punch of that type when nothing is picked. */
function fromTime(type: string) {
  return rawList.value.find((p) => String(p.type || 'in').toLowerCase() === type)?.time || ''
}
watch(() => [cs.value.pid, cs.value.iso], () => void refreshCorr())
async function refreshWithRaw() {
  const e = att.people.find((p) => p._id === cs.value.pid)
  rawList.value = []
  if (!e) return
  try {
    const m = await useAttendanceSource().getPerson(cs.value.iso, String(e.k40UserId).trim())
    rawList.value = Object.values(m || {}) as Array<{ time?: string; type?: string }>
  } catch {
    rawList.value = []
  }
}
async function saveCorr(mode?: 'void') {
  cerr.value = ''
  if (cguard.value?.block) {
    cerr.value = cguard.value.block
    return
  }
  const L = cs.value.reason.trim().length
  if (mode !== 'void' && (L < 10 || L > 300)) {
    cerr.value = `The reason must be 10 to 300 characters (now ${L}).`
    return
  }
  if (mode === 'void' && L < 10) {
    cerr.value = 'Write why this correction is void (10 to 300 characters) in the reason box.'
    return
  }
  if (mode !== 'void' && (cs.value.what === 'add' || cs.value.what === 'fix') && !cs.value.time) {
    cerr.value = 'Pick the time.'
    return
  }
  if (cguard.value?.needsConfirm && !cs.value.ack) {
    cerr.value = 'Tick "I understand" to correct a day in an approved payslip.'
    return
  }
  await refreshWithRaw()
  cbusy.value = true
  const r = await att.saveCorrection(cs.value.pid, cs.value.iso, mode === 'void' ? null : input(), { mode, voidReason: cs.value.reason, confirmApproved: cs.value.ack })
  cbusy.value = false
  if (r.ok) {
    dlg.value = false
    toast(mode === 'void' ? 'Correction voided. The K40 punches were never changed.' : 'Correction saved. The K40 punches were not changed.')
    void load()
  } else cerr.value = r.message
}
const hist = (c: Record<string, any>) => (Array.isArray(c.edits) ? c.edits.length : 0) // eslint-disable-line @typescript-eslint/no-explicit-any
</script>

<template>
  <div class="pgw" data-testid="attendance">
    <PageActions><button v-if="staff" class="btn pri" type="button" data-testid="open-corr" @click="openCorr()">Corrections</button><button v-else class="btn pri" type="button" @click="router.push('/att-requests')">Ask for a correction</button></PageActions>

    <div v-if="status === 'loading'" class="muted">Loading attendance.</div>
    <NeedsRules v-else-if="att.baseStatus === 'denied'" title="This login cannot read attendance yet" text="The rules do not let this account read the people list the attendance screens need." />
    <div v-else-if="status === 'error'" class="bn red" role="alert"><span>Could not load attendance. Check your connection and try again.</span><button class="btn out sm" type="button" data-testid="att-retry" style="margin-left: auto" @click="load()">Try again</button></div>

    <!-- a worker: only their own punches -->
    <template v-else-if="!staff">
      <p class="sb-sub">Your own days. Late and absent are worked out by HR from your shift, which this login cannot see.</p>
      <div class="kgrid">
        <div class="kstat"><span class="l">Days punched</span><span class="v">{{ own.filter((d) => d.punches.length).length }}</span><span class="s">of the last 10 days</span></div>
        <div class="kstat"><span class="l">Days without a punch</span><span class="v">{{ own.filter((d) => !d.punches.length).length }}</span><span class="s">includes Sundays and holidays</span></div>
      </div>
      <section class="kcard"><div class="kch"><b>Last 10 days</b></div><div class="kcb" data-testid="own-days">
        <div v-for="d in own" :key="d.date" class="sb-row"><div class="g"><b>{{ fmtDate(d.date) }}</b><small>{{ d.first ? 'In ' + fmtTime12(d.first) + (d.last ? ', out ' + fmtTime12(d.last) : '') : 'No punches' }}{{ d.hours ? ' · ' + d.hours : '' }}</small></div><span class="pill" :class="d.punches.length ? 'green' : 'gray'">{{ d.punches.length ? 'Punched' : 'No punch' }}</span></div>
      </div></section>
    </template>

    <template v-else>
      <div class="sb-top">
        <div style="flex: 1; min-width: 0">
          <div class="tabs" role="tablist">
            <button class="tab" :class="{ on: tab === 'daily' }" role="tab" :aria-selected="tab === 'daily'" type="button" data-tab="daily" @click="tab = 'daily'">Daily</button>
            <button class="tab" :class="{ on: tab === 'monthly' }" role="tab" :aria-selected="tab === 'monthly'" type="button" data-tab="monthly" @click="tab = 'monthly'">Monthly</button>
          </div>
        </div>
        <span class="pill sb-sync" :class="pill.theme === 'orange' ? 'sb-orange' : pill.theme" :title="pill.tip" :aria-label="pill.text + '. ' + pill.tip" data-testid="sync-pill">{{ pill.text }}</span>
      </div>
      <p class="sb-sub">{{ att.people.filter((p) => isActiveEmployee(p) && String(p.k40UserId || '').trim()).length }} tracked staff</p>

      <!-- DAILY -->
      <template v-if="tab === 'daily' && day">
        <div class="sb-nav">
          <button class="btn out sm" type="button" data-testid="prev" :disabled="off <= -30" @click="off--">Previous</button>
          <span class="lab" data-testid="day-label">{{ dayLabel(date) }} · {{ fmtDate(date) }}</span>
          <button class="btn out sm" type="button" data-testid="next" :disabled="off >= 0" @click="off++">Next</button>
          <span style="flex: 1" />
          <span class="sb-vt" role="group" aria-label="View"><button type="button" data-view="cards" :class="{ on: view === 'cards' }" @click="view = 'cards'">Cards</button><button type="button" data-view="list" :class="{ on: view === 'list' }" @click="view = 'list'">List</button></span>
        </div>
        <div v-if="day.unread" class="bn red" role="alert"><span>This day could not be read from the K40 feed. It is NOT the same as nobody punching. Try again.</span></div>
        <div v-if="day.correctionsUnread" class="bn amber" role="alert"><span>The corrections for this day could not be read, so corrected days may show as the machine recorded them.</span></div>
        <div v-if="day.leaveUnread" class="bn gray" role="status" data-testid="day-leave-unread"><span>Approved leave could not be read for this day, so someone shown as not punched may be on leave. Try again before relying on the Not punched count.</span></div>
        <div v-if="day.shiftRequestsUnread" class="bn gray" role="status" data-testid="day-srq-unread"><span>Approved shift requests could not be read for this day, so late and early are judged on the usual shift only. Try again.</span></div>
        <p v-if="allOff" class="muted" data-testid="day-holiday" style="margin: 0; font-size: 12.5px">{{ day.rows[0].holiday ? 'Public holiday: ' + day.rows[0].holiday : 'Weekly off' }}. Nobody is marked absent or late today.</p>
        <div class="kgrid" data-testid="day-stats">
          <div class="kstat"><span class="l">Punched IN</span><span class="v">{{ punched }}</span><span class="s green">of {{ day.totals.tracked }} tracked</span></div>
          <div class="kstat"><span class="l">Absent</span><span class="v">{{ day.totals.absent }}</span><span class="s" :class="day.totals.absent ? 'red' : ''">{{ day.totals.absent ? 'not punched' : 'nobody' }}</span></div>
          <div class="kstat"><span class="l">Late Arrivals</span><span class="v">{{ day.totals.late }}</span><span class="s" :class="day.totals.late ? 'amber' : ''">after the {{ lateGrace }} min grace</span></div>
          <div class="kstat"><span class="l">Tracked Staff</span><span class="v">{{ day.totals.tracked }}</span><span class="s">on the K40</span></div>
        </div>

        <div v-if="view === 'list'" class="sb-lvw" data-testid="day-list">
          <div class="sb-lv h"><span>Employee</span><span>Status</span><span class="x">Hours</span><span class="x">Attendance Date</span><span class="x">Notes</span></div>
          <div v-for="r in day.rows" :key="r.e._id" class="sb-lv">
            <span><PersonLink :id="String(r.e._id)" :name="r.e.name" /> <GradeBadge :grade="r.e.paygrade" :size="18" /><small class="muted" style="display: block; font-size: 11.5px">{{ r.e.designation }}</small></span>
            <span><span class="pill" :class="stDesc(r).th">{{ stDesc(r).t }}</span></span>
            <span class="x">{{ hoursOf(r) }}</span>
            <span class="x">{{ fmtDate(date) }}</span>
            <span class="x muted">{{ [r.corrected ? 'corrected' : '', r.noOut ? 'no punch-out' : '', r.early ? 'left early' : ''].filter(Boolean).join(' · ') }}</span>
          </div>
          <div class="sb-lv h" style="border-bottom: 0"><span>{{ day.rows.length }} of {{ day.rows.length }}</span></div>
        </div>
        <section v-else class="kcard"><div class="kch"><b>Staff Presence</b></div><div class="kcb"><div class="sb-pgrid" data-testid="presence">
          <div v-for="r in day.rows" :key="r.e._id" class="sb-pc">
            <div class="nm"><PAvatar :name="r.e.name" :size="28" /><span style="min-width: 0; display: flex; flex-direction: column"><span style="display: flex; align-items: center; gap: 6px; min-width: 0"><PersonLink :id="String(r.e._id)" :name="r.e.name" /><GradeBadge :grade="r.e.paygrade" :size="18" /></span><small>{{ r.e.designation }}</small></span></div>
            <span class="sb-st"><i v-if="stDesc(r).pulse" class="sb-dot" /><span class="pill" :class="stDesc(r).th">{{ stDesc(r).t }}</span><small v-if="stDesc(r).sub" class="muted" style="font-weight: 400">{{ stDesc(r).sub }}</small></span>
            <small v-if="hoursOf(r)">Hours: {{ hoursOf(r) }}</small>
            <div v-if="r.corrected || r.noOut || r.early" class="sb-chips">
              <span v-if="r.corrected" class="sb-chip b">corrected</span>
              <span v-if="r.noOut" class="sb-chip a">No punch-out</span>
              <span v-if="r.early" class="sb-chip sb-orange">Left early {{ r.facts?.earlyMinutes }} min ({{ fmtTime12(r.facts?.last || r.last) }})</span>
              <span v-if="r.early && r.facts?.needsReview" class="sb-chip a">needs review</span>
            </div>
          </div>
        </div></div></section>

        <section v-if="session.role.value === 'owner'" class="kcard"><div class="kch"><b>Punch Log</b></div><div class="kcb">
          <div class="tw"><table class="kt" data-testid="punch-log"><thead><tr><th scope="col">Time</th><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Status</th></tr></thead><tbody>
            <tr v-if="!day.punchLog.length"><td colspan="4" style="height: auto; position: static"><div class="emp"><b>No punches</b><p>The K40 has no punches for this day.</p></div></td></tr>
            <tr v-for="(p, i) in day.punchLog" :key="i"><td>{{ fmtTime12(p.time) }}</td><td>{{ p.empName }}</td><td><span class="sb-chip" :class="String(p.type).toLowerCase() === 'in' ? 'g' : ''">{{ String(p.type || '').toUpperCase() }}</span></td><td><span v-if="lates.some((l) => l.k40 === p.k40 && firstLate(l) === p)" class="pill amber">LATE +{{ lates.find((l) => l.k40 === p.k40)?.lateMinutes }}m</span><span v-else class="muted">-</span></td></tr>
          </tbody></table></div>
          <p class="muted" style="font-size: 12px; margin: 8px 0 0">Raw K40 punches. Corrections never change them.</p>
        </div></section>

        <section class="kcard"><div class="kch"><b>Late Arrivals</b></div><div class="kcb" data-testid="late-card">
          <div v-if="!lates.length" class="emp"><b>No late arrivals</b><p>Everyone who punched in was inside the grace time.</p></div>
          <div v-for="r in lates" :key="r.e._id" class="sb-row"><div class="g"><PersonLink :id="String(r.e._id)" :name="r.e.name" /> <GradeBadge :grade="r.e.paygrade" :size="18" /><small>Arrived {{ fmtTime12(r.first) }}</small></div><div style="text-align: right"><div style="color: var(--a-fg); font-weight: 600; font-size: 13px">Late by {{ r.lateMinutes }} mins</div></div><span v-if="monthForLates" class="pill" :class="monthLates(r.e._id) >= latesPerDay ? 'red' : 'amber'">{{ monthLates(r.e._id) }} lates this month{{ monthLates(r.e._id) >= latesPerDay ? ' · Absent triggered' : '' }}</span></div>
        </div></section>
        <section class="kcard"><div class="kch"><b>No punch-out</b></div><div class="kcb" data-testid="noout-card">
          <div v-if="!noOut.length" class="emp"><b>Nobody is missing a punch-out</b><p>Everyone who punched in also punched out.</p></div>
          <div v-for="r in noOut" :key="r.e._id" class="sb-row"><div class="g"><PersonLink :id="String(r.e._id)" :name="r.e.name" /> <GradeBadge :grade="r.e.paygrade" :size="18" /><small>In at {{ fmtTime12(r.first) }}, no OUT punch on this day</small></div><span class="sb-chip a">counts toward {{ pol.missingOutCountBeforeAbsent }} = 1 absent</span></div>
        </div></section>
      </template>

      <!-- MONTHLY -->
      <template v-if="tab === 'monthly' && mon">
        <div class="kfb"><select v-model="month" class="inp" aria-label="Month" data-testid="month-select"><option v-for="m in months" :key="m" :value="m">{{ ymLabel(m) }}</option></select><span class="sp" /></div>
        <div v-if="mon.range.failedDays.length" class="bn red" role="alert"><span>{{ mon.range.failedDays.length }} day(s) could not be read ({{ mon.range.failedDays.slice(0, 4).join(', ') }}{{ mon.range.failedDays.length > 4 ? ', ...' : '' }}). Their numbers are missing, not zero.</span></div>
        <div v-else-if="mon.range.noPunchDays.length" class="bn amber" role="status"><span>Nobody punched on {{ mon.range.noPunchDays.slice(0, 5).map(fmtDate).join(', ') }}{{ mon.range.noPunchDays.length > 5 ? ', ...' : '' }}. If those were working days, check the K40 sync.</span></div>
        <p class="muted" data-testid="late-rule" style="margin: 0; font-size: 12.5px">Late to Absent rule: {{ S.lateCount(att.rawPolicy, mon.today > mon.range.endDay ? mon.range.endDay : mon.range.endDay) }} lates count as 1 absent. <template v-if="showEm">Early leaves and missing punch-outs follow their own counts ({{ pol.earlyLeaveCountBeforeAbsent }} and {{ pol.missingOutCountBeforeAbsent }} = 1 absent). </template>Red row: more than 3 absent. Amber row: close to the late limit.</p>
        <div class="tw"><table class="kt" :style="{ minWidth: showEm ? '1100px' : '860px' }" data-testid="month-table">
          <thead><tr><th scope="col">Employee</th><th scope="col">Grade</th><th class="r" scope="col">Present</th><th class="r" scope="col">Late</th><th class="r" scope="col">Late to Absent</th><th class="r" scope="col">Absent</th><template v-if="showEm"><th class="r" scope="col">Early leaves</th><th class="r" scope="col">No punch-out</th><th class="r" scope="col">Early + no punch-out to Absent</th></template><th class="r" scope="col">Deduction PKR</th><th class="r" scope="col">Net Est.</th></tr></thead>
          <tbody>
            <tr v-if="!mon.rows.length"><td colspan="11" style="height: auto; position: static"><div class="emp"><b>No tracked staff</b><p>Nobody has a K40 device id yet.</p></div></td></tr>
            <tr v-for="r in mon.rows" :key="r.e._id" :class="r.tone === 'red' ? 'sb-pen' : r.tone === 'amber' ? 'sb-amb' : ''">
              <td><span class="sc-who"><PAvatar :name="r.e.name" :size="24" /><span class="sc-wn"><PersonLink :id="String(r.e._id)" :name="r.e.name" :range="monthRange" /></span></span></td>
              <td><GradeBadge :grade="r.e.paygrade" :size="20" /></td>
              <td class="r">{{ r.s.present }}<span v-if="r.s.corrDays?.length" class="sb-chip b" style="margin-left: 4px">{{ r.s.corrDays.length }} corrected</span></td>
              <td class="r">{{ r.s.late }}</td><td class="r">{{ r.lateAbsentEquiv }}</td>
              <td class="r">{{ r.s.absent }}<span v-if="r.s.leavePaid" class="sb-chip" style="margin-left: 4px">{{ r.s.leavePaid }} leave</span><span v-if="r.s.leaveAuto" class="sb-chip" style="margin-left: 4px">{{ r.s.leaveAuto }} taken automatically</span></td>
              <template v-if="showEm"><td class="r">{{ r.s.early ?? 0 }}</td><td class="r">{{ r.s.missingOut ?? 0 }}</td><td class="r">{{ r.emq.earlyEq + r.emq.missingOutEq }}</td></template>
              <td class="r">{{ fmtN(r.deduction) }}</td><td class="r">{{ fmtN(r.netEst) }}</td>
            </tr>
          </tbody></table></div>
        <section class="kcard"><div class="kch"><b>Missing punch-outs and early leaves</b></div><div class="kcb" data-testid="out-card">
          <div v-if="!mon.outList.length" class="emp"><b>Nothing to excuse</b><p>No missing punch-outs or early leaves in {{ ymLabel(month) }}{{ S.activeOn(att.policy, mon.range.endDay) ? '' : '. Department shift templates are not switched on yet, so these are not tracked.' }}.</p></div>
          <div v-for="o in outShown" :key="o.empId + o.date + o.kind" class="sb-row">
            <div class="g"><PersonLink :id="String(o.empId)" :name="o.name" :range="monthRange" /><small>{{ fmtDate(o.date) }} · {{ o.kind === 'missingOut' ? 'No punch-out' : 'Left early' }}{{ o.excused ? ' (excused: ' + (o.reason === 'machine_fault' ? 'Machine fault' : 'Genuine mistake') + ')' : '' }}</small></div>
            <button v-if="o.excused" class="btn sm" type="button" disabled title="The portal never deletes a record. Take an excuse back in GRVY Ops (owners only).">Undo excuse</button>
            <template v-else><button class="btn sm out" type="button" data-testid="excuse-machine" :title="whyOff({ off: !att.correctionsWriteOn })" @click="excuse(o, 'machine_fault')">Machine fault</button><button class="btn sm out" type="button" :title="whyOff({ off: !att.correctionsWriteOn })" @click="excuse(o, 'genuine_mistake')">Genuine mistake</button></template>
          </div>
          <div v-if="mon.outList.length > 8" style="padding-top: 10px"><button class="btn out sm" type="button" @click="allEx = !allEx">{{ allEx ? 'Show fewer' : 'Show all ' + mon.outList.length }}</button></div>
          <p class="muted" style="font-size: 12px; margin: 10px 0 0">An excuse stops the day counting toward the absent rule. It does not touch the K40 punch.</p>
        </div></section>
      </template>
    </template>

    <Dialog v-if="dlg" title="Correct a day" @close="dlg = false">
      <div class="kform" data-testid="corr-form">
        <div class="kf" style="grid-column: 1 / -1"><label for="sbc-p">Employee</label><select id="sbc-p" v-model="cs.pid" class="inp"><option v-for="p in people" :key="p._id" :value="p._id">{{ p.name }}</option></select></div>
        <div class="kf"><label for="sbc-d">Day</label><input id="sbc-d" v-model="cs.iso" class="inp" type="date" :max="att.today" /></div>
        <div class="kf"><label>Machine punches (read only)</label><div class="inp" style="display: flex; align-items: center; height: auto; min-height: 32px; padding: 6px 10px; color: var(--text2)" data-testid="corr-punches">{{ cpunches }}</div></div>
        <div class="kf" style="grid-column: 1 / -1"><label for="sbc-w">What</label><select id="sbc-w" v-model="cs.what" class="inp"><option value="add">Add a missing punch (IN or OUT) at</option><option value="fix">Fix a wrong time</option><option value="present">Whole day present (machine down)</option><option value="unpaid">Unpaid day</option></select></div>
        <div v-if="cs.what === 'fix'" class="kf" style="grid-column: 1 / -1"><label for="sbc-f">Which punch is wrong</label><select id="sbc-f" v-model="cs.from" class="inp" data-testid="corr-from"><option v-if="!punchChoices.length" value="">No machine punches on this day</option><option v-for="t in punchChoices" :key="t" :value="t">{{ fmtTime12(t) }}</option></select></div>
        <template v-if="cs.what === 'add' || cs.what === 'fix'"><div class="kf"><label for="sbc-k">{{ cs.what === 'fix' ? 'Right punch type' : 'Which punch' }}</label><select id="sbc-k" v-model="cs.punch" class="inp"><option>IN</option><option>OUT</option></select></div><div class="kf"><label for="sbc-t">{{ cs.what === 'add' ? 'Add at' : 'Correct time' }}</label><input id="sbc-t" v-model="cs.time" class="inp" type="time" /></div></template>
        <div class="kf" style="grid-column: 1 / -1"><label for="sbc-r">Reason (10 to 300 characters)</label><textarea id="sbc-r" v-model="cs.reason" class="inp ta" rows="3" maxlength="300" placeholder="What happened and who confirmed it" /><div class="sb-cnt">{{ cs.reason.length }} / 300</div></div>
      </div>
      <div v-if="cguard?.block" class="bn red" role="alert" style="margin-top: 10px"><span>{{ cguard.block }}</span></div>
      <div v-else-if="cguard?.needsConfirm" style="margin-top: 10px"><div class="bn amber" role="status"><span>{{ cguard.text }}</span></div><label class="krow" style="margin-top: 8px; font-size: 13px"><input v-model="cs.ack" type="checkbox" /> I understand</label></div>
      <div v-if="cexisting" class="sb-box" style="margin-top: 12px"><b style="font-size: 13px">Existing correction</b><span class="t2" style="font-size: 13px">{{ C.TYPE_LABELS[cexisting.type as C.CorrType] }}</span><span class="muted" style="font-size: 12px">Reason: {{ cexisting.reason }}</span><div class="muted" style="font-size: 12px">History: {{ hist(cexisting) }} earlier change(s)</div></div>
      <p class="muted" style="font-size: 12px; margin: 10px 0 0">K40 data is never altered. A correction is a separate record that attendance reads on top of the machine punches.</p>
      <div class="sb-errs" role="alert" data-testid="corr-err">{{ cerr }}</div>
      <template #footer>
        <button class="btn out" type="button" data-close @click="dlg = false">Cancel</button>
        <button v-if="cexisting" class="btn dng" type="button" :disabled="cbusy" :title="whyOff({ off: !att.correctionsWriteOn })" @click="saveCorr('void')">Void correction</button>
        <button class="btn pri" type="button" :disabled="cbusy" data-testid="corr-save" :title="whyOff({ off: !att.correctionsWriteOn })" @click="saveCorr()">Save correction</button>
      </template>
    </Dialog>
  </div>
</template>
