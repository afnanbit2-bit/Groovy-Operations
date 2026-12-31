<script setup lang="ts">
// Home per role (mock screens-a). Greeting and live clock, KPI cards, important-notice banner, Announcements, Reports (3 tiles), Needs your decision,
// Quickies. Every number comes from a store that has loaded; where the data is not available to this person
// or cannot be read, the card shows a dash and says why, never an invented figure.
import HolidayReminder from '@/components/HolidayReminder.vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import Icon from '@/components/Icon.vue'
import GradeSprite from '@/components/GradeSprite.vue'
import PAvatar from '@/components/PAvatar.vue'
import ReportTile from '@/components/ReportTile.vue'
import WorkerHomeCards from '@/components/WorkerHomeCards.vue'
import { useBirthdaysStore } from '@/stores/birthdays'
import { useReportsStore, type Run } from '@/stores/reports'
import { useSession } from '@/auth/session'
import { useMeStore } from '@/stores/me'
import { useLeaveStore } from '@/stores/leave'
import { useEmployeesStore } from '@/stores/employees'
import { useRequestsStore } from '@/stores/requests'
import { usePayslipsStore } from '@/stores/payslips'
import { useKioskStore } from '@/stores/kiosk'
import { useAttendanceStore } from '@/stores/attendance'
import { useAnnouncementsStore } from '@/stores/announcements'
import { useNotificationsStore } from '@/stores/notifications'
import { useFeature, useToast } from '@/composables'
import { kioskAllowed } from '@/logic/kiosk'
import { audienceKind } from '@/logic/announcements'
import { LEAVE_TYPE_INFO, addDays } from '@/logic/leave'
import { dayShort, dayWords, homeRule } from '@/logic/leaveWords'
import { annualStartLine } from '@/logic/leave'
import { PAID_TYPES, TYPE_NAME, nf } from '@/logic/leaveBoard'
import { whenText, stamp, clock12 } from '@/logic/dates'
import { DEFAULT_FILTERS } from '@/logic/reports'
import { pkr, slipPeriod, slipStatus } from '@/logic/payslip'
import { isActiveEmployee } from '@/logic/active'
import { outCount } from '@/logic/attendance'

const session = useSession()
const router = useRouter()
const toast = useToast()
const me = useMeStore()
const lv = useLeaveStore()
const emps = useEmployeesStore()
const rq = useRequestsStore()
const ps = usePayslipsStore()
const k = useKioskStore()
const att = useAttendanceStore()
const a = useAnnouncementsStore()
const notes = useNotificationsStore()
const bday = useBirthdaysStore()
const annOn = useFeature('announcements')
const selfOn = useFeature('selfService')
const kioskOn = useFeature('kiosk')
const role = computed(() => session.role.value)
const staff = computed(() => role.value !== 'worker')
const kioskOk = computed(() => kioskOn.value && kioskAllowed(role.value, me.grade))

const clock = ref('')
let timer: ReturnType<typeof setInterval> | undefined
function tick() {
  clock.value = clock12(Date.now())
}
onMounted(() => {
  tick()
  timer = setInterval(tick, 20000)
  void notes.load()
  void lv.load()
  void ps.load()
  if (staff.value) void rq.loadAtt(selfOn.value)
  if (staff.value) void loadStaffIn()
  if (annOn.value) void a.load()
  // An owner opening Home brings the worker-readable birthdays copy up to date if it is missing or different (silent when the rules do not allow it).
  if (staff.value) void bday.load().then(() => bday.backfill())
  // me.load() is shared: this waits for the one load, then the grade is known and the kiosk count can be decided.
  void me.load().then(async () => {
    if (kioskOk.value) await k.load()
  })
})
onBeforeUnmount(() => timer && clearInterval(timer))

const greet = computed(() => {
  const h = +new Date(Date.now() + 5 * 3600000).toISOString().slice(11, 13)
  return `Good ${h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'}, ${(session.name.value || '').split(' ')[0] || 'there'}`
})
const sub = computed(() => me.employee?.designation || (role.value === 'owner' ? 'Owner' : role.value === 'manager' ? 'Manager' : 'Team member'))
const dash = '-'
// Staff IN today and Out today (people who have punched out) come from the one loadDay fetch. Staff IN is the same count the Attendance screen shows for today. A day that cannot be read stays a dash, never "nobody".
const staffIn = ref<{ in: number; tracked: number; out: number } | null>(null)
async function loadStaffIn() {
  try {
    await att.loadBase()
    if (att.baseStatus !== 'ready') return
    const d = await att.loadDay(att.today)
    if (!d.unread) staffIn.value = { in: d.totals.in, tracked: d.totals.tracked, out: outCount(d.rows) }
  } catch {
    staffIn.value = null
  }
}
const leaveWaiting = computed(() => (lv.status === 'ready' && lv.state === 'on' ? lv.rows.filter((r) => r.status === 'pending').length : null))
const attWaiting = computed(() => (rq.attStatus === 'ready' ? rq.att.filter((r) => r.status === 'waiting').length : null))
const kioskOpen = computed(() => (k.status === 'ready' ? k.rows.filter((r) => r.status === 'Open').length : null))
// People comes from the employees store, not the leave store: the leave store skips its people read while the leave switch is off.
const people = computed(() => (emps.status === 'ready' ? emps.rows.filter(isActiveEmployee).length : null))
// Reports card (owner / manager): three reports with their figure, worked out from the data this login may read. A report that cannot be worked
// out (feed unreadable) still shows its tile, without a figure. Worker sessions never create the store's data.
const reportsStore = useReportsStore()
const homeRuns = ref<Record<string, Run>>({})
const homeReports = computed(() => (staff.value && reportsStore.status === 'ready' ? reportsStore.homePick() : []))
onMounted(() => {
  if (staff.value) void emps.load()
})
onMounted(async () => {
  if (!staff.value) return
  await reportsStore.init()
  for (const d of reportsStore.homePick()) {
    try {
      homeRuns.value = { ...homeRuns.value, [d.id]: await reportsStore.run(d, { ...DEFAULT_FILTERS }) }
    } catch {
      /* the tile stays without a figure */
    }
  }
})
/** Staff IN today and Out today open the Attendance summary report on its Today range. */
function openAttToday() {
  reportsStore.opened('att')
  void router.push({ path: '/reports', query: { r: 'att', range: 'today' } })
}
function openHomeReport(id: string) {
  reportsStore.opened(id)
  void router.push({ path: '/reports', query: { r: id } })
}
const myEmp = ref('')
onMounted(async () => (myEmp.value = (await lv.myEmpId()) || ''))
const myBal = computed(() => (lv.status === 'ready' && lv.state === 'on' && myEmp.value ? lv.balanceFor(myEmp.value) : null))
const leftOf = (t: 'annual' | 'casual' | 'sick') => (myBal.value && myBal.value[t].allowance != null ? Math.max(0, myBal.value[t].remaining ?? 0) : 0)
const myHeld = computed(() => !!myEmp.value && lv.annualHeld(myEmp.value))
const myTiles = computed(() => PAID_TYPES.filter((t) => t !== 'annual' || !myHeld.value))
const leaveDone = computed(() => lv.autoWanted && !!myBal.value && myBal.value.casual.allowance != null && leftOf('casual') <= 0 && (myHeld.value || (myBal.value.annual.allowance != null && leftOf('annual') <= 0)))
/** the newest day taken automatically (not reversed), shown for two weeks as the alert row */
const lastAuto = computed(() => (lv.status === 'ready' && lv.state === 'on' && myEmp.value ? lv.autoEvents(myEmp.value).filter((e) => !e.reversed).find((e) => e.d >= addDays(lv.today, -14)) || null : null))
const myPending = computed(() => (lv.status === 'ready' && lv.state === 'on' && myEmp.value ? lv.rows.filter((r) => r.employeeId === myEmp.value && r.status === 'pending').length : null))
const last = computed(() => (ps.status === 'ready' ? ps.rows[0] : undefined))
const show = (v: number | null | undefined) => (v == null ? dash : String(v))
const decisions = computed(() => {
  const out: Array<{ id: string; ico: string; title: string; sub: string; to: string }> = []
  for (const r of lv.rows.filter((x) => x.status === 'pending' && lv.state === 'on')) out.push({ id: 'l' + r._id, ico: 'calx', title: lv.nameOf(r), sub: `${LEAVE_TYPE_INFO[r.type].label}, ${whenText(r.from)}${r.to !== r.from ? ' to ' + whenText(r.to) : ''}`, to: '/leave' })
  for (const r of rq.att.filter((x) => x.status === 'waiting')) out.push({ id: 'a' + r._id, ico: 'uchk', title: rq.nameOf(r.employeeId, r.employeeName), sub: `Attendance, ${whenText(r.day)}: ${r.reason}`, to: '/att-requests' })
  return out.slice(0, 6)
})
/** Only today's occasions go on Home (the full list is on the Announcements screen). */
const todays = computed(() => a.anniversaries.filter((b) => b.iso === a.today))
const feed = computed(() => a.active.slice(0, 3))
const quick = computed(() =>
  staff.value
    ? [{ to: '/att-requests', ico: 'uchk', t: 'Attendance requests' }, { to: '/leave', ico: 'calx', t: 'Leave approvals' }, { to: '/announcements', ico: 'bell', t: 'Post an announcement' }, { to: '/payslips', ico: 'file', t: 'My payslips' }, ...(role.value === 'owner' ? [{ to: '/holidays', ico: 'cal', t: 'Open holidays' }] : [])]
    : [{ to: '/leave-self', ico: 'calx', t: 'Ask for leave' }, { to: '/att-requests', ico: 'uchk', t: 'Attendance request' }, { to: '/advances', ico: 'coins', t: 'Ask for an advance' }, { to: '/payslips', ico: 'file', t: 'My payslips' }],
)
async function gotIt(id?: string) {
  if (id) toast((await a.markRead(id)).message)
}
</script>

<template>
  <div class="pgw" data-testid="home">
    <div class="sa-greet">
      <div>
        <h2 data-testid="home-greeting">{{ greet }}</h2>
        <div class="sub"><span>{{ sub }}</span><GradeSprite v-if="me.grade" :grade="me.grade" :size="26" /></div>
      </div>
      <div class="sa-clk"><b>{{ clock || '-:-- --' }}</b>Live time</div>
    </div>

    <HolidayReminder v-if="staff" />
    <div v-for="n in a.banners" :key="n._id" class="bn red ag-hb" role="alert" data-testid="important-banner">
      <Icon name="bell" :size="16" /><span><b>{{ n.title }}.</b> {{ n.body }}</span>
      <button v-if="!session.isQa.value" class="btn out sm" type="button" data-testid="banner-got-it" @click="gotIt(n._id)">Got it</button>
    </div>

    <div v-if="staff" class="sa-kpis" data-testid="kpis">
      <div class="sa-kpi go" tabindex="0" role="link" data-testid="kpi-people" @click="router.push('/employees')" @keydown.enter="router.push('/employees')"><span class="l"><Icon name="users" :size="14" />People</span><span class="v">{{ show(people) }}</span><span class="s">Employees on file</span></div>
      <div class="sa-kpi" style="cursor: pointer" @click="router.push('/leave')"><span class="l"><Icon name="calx" :size="14" />Leave waiting</span><span class="v">{{ show(leaveWaiting) }}</span><span class="s" :class="leaveWaiting ? 'amber' : ''">{{ lv.state === 'on' ? 'Needs a decision' : 'Leave is not switched on' }}</span></div>
      <div class="sa-kpi" style="cursor: pointer" @click="router.push('/att-requests')"><span class="l"><Icon name="uchk" :size="14" />Attendance requests</span><span class="v">{{ show(attWaiting) }}</span><span class="s">Waiting for an answer</span></div>
      <div class="sa-kpi" :style="kioskOk ? 'cursor: pointer' : ''" @click="kioskOk && router.push('/kiosk-requests')"><span class="l"><Icon name="inbox" :size="14" />Kiosk open</span><span class="v">{{ show(kioskOpen) }}</span><span class="s">{{ kioskOk ? 'Still open' : 'Not switched on' }}</span></div>
      <div class="sa-kpi go" tabindex="0" role="link" data-testid="kpi-staff-in" @click="openAttToday" @keydown.enter="openAttToday"><span class="l"><Icon name="clock" :size="14" />Staff IN today</span><span class="v">{{ staffIn ? staffIn.in : dash }}</span><span class="s">{{ staffIn ? `of ${staffIn.tracked} tracked` : 'Open Attendance' }}</span></div>
      <div class="sa-kpi go" tabindex="0" role="link" data-testid="kpi-out-today" @click="openAttToday" @keydown.enter="openAttToday"><span class="l"><Icon name="out" :size="14" />Out today</span><span class="v">{{ staffIn ? staffIn.out : dash }}</span><span class="s">{{ staffIn ? 'punched out' : 'Open Attendance' }}</span></div>
    </div>

    <WorkerHomeCards v-else>
      <div v-if="lastAuto" class="la-note warn" role="status" data-testid="home-auto-alert" style="align-items: center; flex-wrap: wrap">
        <Icon name="alert" :size="16" />
        <span style="flex: 1 1 220px"><b>{{ lastAuto.taken[0] ? '1 ' + TYPE_NAME[lastAuto.taken[0].type] + ' day was used for your absence on ' + dayShort(lastAuto.d) : 'Your absence on ' + dayShort(lastAuto.d) + ' was cut from pay' }}</b><br />{{ lastAuto.taken[0] ? 'You were absent and no request was sent.' : 'Both leave types are finished.' }}</span>
        <button class="btn out sm" type="button" @click="router.push('/leave-self')">See details</button>
      </div>
      <div class="sa-wgrid" data-testid="worker-cards">
        <section class="kcard" data-testid="home-leave">
          <div class="kch"><b>Leave</b><span v-if="lv.state === 'upcoming'" class="la-pill a">Not open yet</span><span v-else-if="lv.state === 'on'" class="la-pill n">{{ lv.year }}</span></div>
          <div class="kcb" style="display: flex; flex-direction: column; gap: 10px">
            <template v-if="lv.state === 'on' && myBal">
              <div v-if="myHeld" class="la-note" role="status" data-testid="home-annual-starts"><Icon name="cal" :size="16" /><span>{{ annualStartLine(lv.policy, lv.annualFrom(myEmp)) }}</span></div>
              <div class="la-g3">
                <div v-for="t in myTiles" :key="t" class="la-tile" :class="{ zero: myBal[t].allowance != null && leftOf(t) <= 0 }" :style="{ '--c': `var(--la-t-${t})`, '--hz': `var(--la-hz-${t})` }" :data-mini="t"><div class="tn"><span class="la-sw" /> {{ TYPE_NAME[t] }}</div><div class="big la-num">{{ nf(leftOf(t)) }}<small>left</small></div></div>
              </div>
              <div v-if="leaveDone" class="la-note warn" role="alert" data-testid="home-finished"><Icon name="alert" :size="16" /><span>Both leave types are finished. The next absence is cut from pay.</span></div>
            </template>
            <div v-else-if="lv.state === 'upcoming'" class="la-opens" role="status" data-testid="home-opens"><Icon name="cal" :size="18" /><div><b>Leave opens on {{ dayWords(lv.policy.from) }}</b><div class="la-sub" style="margin: 2px 0 0">Your days left show here from that day.</div></div></div>
            <div v-else class="sa-bd">{{ lv.status === 'ready' ? 'Shown once leave is switched on for you.' : dash }}</div>
            <div v-if="lv.state === 'on' || lv.state === 'upcoming'" class="sa-bd" data-testid="home-rule">{{ homeRule(lv.policy, myHeld) }}</div>
            <div v-if="lv.state === 'on' || lv.state === 'upcoming'"><button class="btn out sm" type="button" @click="router.push('/leave-self')">{{ lv.state === 'on' ? 'Open My leave' : 'Read how leave works' }}</button></div>
          </div>
        </section>
        <section class="kcard"><div class="kch"><b>My requests</b></div><div class="kcb"><div class="sa-big">{{ show(myPending) }}</div><div class="sa-bd">{{ myPending == null ? 'Shown once leave is switched on for you.' : 'Leave requests waiting.' }}</div></div></section>
      </div>
      <section class="kcard">
        <div class="kch"><b>Last Payslip</b><button class="btn out sm" type="button" @click="router.push('/payslips')">Open</button></div>
        <div class="kcb">
          <div v-if="last" class="sa-row2"><div><b>{{ slipPeriod(last) }}</b><div class="sa-bd">Net pay {{ pkr(last.net_pay || 0) }}</div></div><span class="pill" :class="slipStatus(last.status).theme">{{ slipStatus(last.status).label }}</span></div>
          <div v-else class="sa-bd">{{ ps.status === 'ready' ? 'No payslips yet.' : ps.status === 'unlinked' ? 'Your login is not linked to an employee record yet.' : dash }}</div>
        </div>
      </section>
    </WorkerHomeCards>

    <section class="kcard" data-testid="home-announcements">
      <div class="kch"><b>Announcements</b><button class="btn out sm" type="button" @click="router.push('/announcements')">View all</button></div>
      <div class="kcb">
        <div v-if="!annOn" class="sa-bd">Announcements are not switched on yet.</div>
        <div v-else-if="a.status === 'denied'" class="sa-bd">Announcements are not switched on on the server yet.</div>
        <template v-else>
          <div v-for="n in feed" :key="n._id" class="ag-hl"><span class="ico"><Icon name="bell" :size="16" /></span><div class="tx"><b>{{ n.title }}</b><span>{{ n.body }}</span><small>{{ n.postedByName }}, {{ stamp(n.createdAt) }}. {{ audienceKind(n.audience, a.departments) }}</small></div></div>
          <div v-if="!feed.length && a.status === 'ready'" class="sa-bd">No notices right now.</div>
          <div v-for="b in todays" :key="b.name" class="ag-bday" data-testid="home-occasion"><PAvatar :name="b.name" :size="24" /><span>{{ b.name }}: {{ b.years }} {{ b.years === 1 ? 'year' : 'years' }} with us today.</span></div>
        </template>
      </div>
    </section>

    <section v-if="staff" class="kcard" data-testid="home-reports">
      <div class="kch"><b>Reports</b><button class="btn out sm" type="button" @click="router.push('/reports')">View all reports</button></div>
      <div class="kcb"><div class="sc-hr"><ReportTile v-for="d in homeReports" :key="d.id" :def="d" :run="homeRuns[d.id]" :last="reportsStore.prefs.last[d.id]" home @open="openHomeReport(d.id)" /></div></div>
    </section>

    <div :class="staff ? 'kcols2' : ''">
      <section v-if="staff" class="kcard" data-testid="home-decisions">
        <div class="kch"><b>Needs your decision</b><span v-if="decisions.length" class="pill amber">{{ decisions.length }} waiting</span></div>
        <div class="kcb" style="padding: 0">
          <div v-for="d in decisions" :key="d.id" class="sa-dec"><span class="ty"><Icon :name="d.ico" :size="16" /></span><div class="t"><b>{{ d.title }}</b><small>{{ d.sub }}</small></div><div class="ac"><button class="btn out sm" type="button" @click="router.push(d.to)">Review</button></div></div>
          <div v-if="!decisions.length" class="emp"><b>Nothing waiting</b><p>Requests that need an answer show here.</p></div>
        </div>
      </section>
      <section class="kcard"><div class="kch"><b>Quickies</b></div><div class="kcb"><div class="sa-sc"><button v-for="q in quick" :key="q.to" type="button" @click="router.push(q.to)"><span class="ico"><Icon :name="q.ico" :size="16" /></span>{{ q.t }}</button></div></div></section>
    </div>
  </div>
</template>
