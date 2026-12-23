<script setup lang="ts">
// The worker's own Attendance (mock: hrm/worker-attendance-mock, screen A). Read-only: a worker cannot fix a day from here. A missing punch-out says so and points to Attendance Requests.
// Every judgement comes from the staff engine through stores/attendance.ts loadOwnMonth -> logic/workerAttendance.ts, so a number here is the number payroll uses.
import { computed, onMounted, ref } from 'vue'
import NeedsRules from '@/components/NeedsRules.vue'
import { useAttendanceStore } from '@/stores/attendance'
import { useMissedOutStore } from '@/stores/missedOut'
import { dayShort, dowShort, type WorkerDay, type WorkerMonth } from '@/logic/workerAttendance'
import LoaderLogo from '@/components/LoaderLogo.vue'

const att = useAttendanceStore()
const missedOut = useMissedOutStore()
const status = ref<'loading' | 'ready' | 'empty' | 'unset' | 'denied' | 'error'>('loading')
const m = ref<WorkerMonth | null>(null)
const showAll = ref(false)
const SHOWN = 10

async function load() {
  status.value = 'loading'
  try {
    await att.loadBase()
    if (att.baseStatus === 'denied') return void (status.value = 'denied')
    if (att.baseStatus !== 'ready') return void (status.value = 'error')
    const r = await att.loadOwnMonth()
    if (!r) return void (status.value = 'unset')
    m.value = r
    status.value = r.hasAnyPunch ? 'ready' : 'empty'
    void missedOut.check(r) // one bell notice per missed punch-out day, best effort and silent
  } catch {
    status.value = 'error'
  }
}
onMounted(() => void load())

const shown = computed<WorkerDay[]>(() => (m.value ? (showAll.value ? m.value.days : m.value.days.slice(0, SHOWN)) : []))
const hidden = computed(() => (m.value ? Math.max(0, m.value.days.length - SHOWN) : 0))
const pips = (n: number, limit: number) => Array.from({ length: limit }, (_, i) => i < n)
</script>

<template>
  <div class="pgw wa" data-testid="attendance">
    <LoaderLogo v-if="status === 'loading'" label="Loading your attendance" />
    <NeedsRules v-else-if="status === 'denied'" title="This login cannot read attendance yet" text="The rules do not let this account read its own record." />
    <div v-else-if="status === 'error'" class="bn red" role="alert"><span>Could not load your attendance. Check your connection and try again.</span><button class="btn out sm" type="button" data-testid="att-retry" style="margin-left: auto" @click="load()">Try again</button></div>
    <section v-else-if="status === 'unset'" class="wa-card wa-empty" data-testid="wa-unset"><b>No days yet</b><span class="muted">Your attendance is not set up yet. Ask HR.</span></section>

    <template v-else-if="m">
      <div v-if="m.banner" class="wa-ban" role="alert" data-testid="wa-banner">
        <strong>{{ m.banner }}</strong>
        <span>Ask HR to correct it from <router-link class="wa-lnk" to="/att-requests" data-testid="wa-link">Attendance Requests</router-link>.</span>
      </div>

      <section v-if="m.judged" class="wa-card wa-strip" aria-label="This month" data-testid="wa-strip">
        <div class="wa-hd"><h2>This month</h2><span class="muted">{{ m.monthLabel }}</span></div>
        <div class="wa-cnts">
          <div v-for="c in m.counters" :key="c.key" class="wa-cnt" :class="{ later: !c.live, hot: c.live && c.n >= c.limit - 1 && c.n > 0 }" role="group" :aria-label="`${c.label}, ${c.n} of ${c.limit}`" :data-counter="c.key">
            <span class="l">{{ c.label }}</span>
            <span class="n">{{ c.n }} <small>of {{ c.limit }}</small></span>
            <div class="pips" aria-hidden="true"><i v-for="(on, i) in pips(c.n, c.limit)" :key="i" :class="{ on }" /></div>
            <span class="s">{{ c.sub }}</span>
          </div>
        </div>
        <p class="wa-rule" data-testid="wa-rule">{{ m.hint ? m.hint + ' ' : '' }}{{ m.rule }}</p>
      </section>
      <p v-else class="wa-note" role="status" data-testid="wa-unjudged">Your hours are shown below. Late and early marks are not available right now.</p>

      <div v-if="m.clean" class="wa-ok" data-testid="wa-clean"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M8 12.5l3 3 5-6" /></svg><div><b>No problems this month.</b> <span class="muted">Every day is punched in and out.</span></div></div>

      <section v-if="status === 'empty'" class="wa-card wa-empty" data-testid="wa-empty"><b>No days yet</b><span class="muted">Your days show up here after your first punch.</span></section>
      <section v-else class="wa-card wa-list" aria-label="Days" data-testid="own-days">
        <div class="wa-hd wa-lh"><h2>Days</h2><span class="muted">Newest first</span></div>
        <div v-for="d in shown" :key="d.date" class="wa-row" :class="[d.bar === 'red' ? 'red' : d.bar === 'amber' ? 'amber' : '', d.kind === 'off' || d.kind === 'leave' ? 'off' : '']" :data-day="d.date" :data-kind="d.kind">
          <div class="d"><b>{{ dowShort(d.date) }}</b> {{ dayShort(d.date) }}</div>
          <div class="t">{{ d.line }}</div>
          <div class="h">{{ d.hours }}</div>
          <div v-if="d.tags.length" class="why">
            <span v-for="t in d.tags" :key="t.text" class="wa-tag" :class="t.tone">{{ t.text }}</span>
            <span v-if="d.cost" class="cost">{{ d.cost }}</span>
          </div>
        </div>
        <button v-if="hidden && !showAll" class="wa-more" type="button" data-testid="wa-more" @click="showAll = true">Show earlier days ({{ hidden }})</button>
      </section>
    </template>
  </div>
</template>

<style scoped>
.wa { display: flex; flex-direction: column; gap: 16px; max-width: 760px; margin: 0 auto; }
.wa h2 { margin: 0; font-size: 14px; font-weight: 650; }
.wa-card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; }
.wa-hd { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
.wa-ban { display: flex; flex-direction: column; gap: 2px; padding: 12px 14px; border-radius: 12px; background: var(--r-bg); color: var(--text); border: 1px solid color-mix(in srgb, var(--r-fg) 45%, transparent); border-left: 4px solid var(--r-fg); }
.wa-ban strong { font-weight: 650; }
.wa-ban span { color: var(--text2); font-size: 13px; }
.wa-lnk { color: var(--text); font-weight: 600; text-decoration: underline; text-underline-offset: 3px; display: inline-flex; align-items: center; min-height: 24px; }
.wa-strip { padding: 14px; }
.wa-strip .wa-hd { margin-bottom: 10px; }
.wa-cnts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.wa-cnt { border: 1px solid var(--border); border-radius: 10px; padding: 10px; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.wa-cnt .l { font-size: 12.5px; color: var(--muted); }
.wa-cnt .n { font-size: 22px; font-weight: 650; letter-spacing: -0.01em; line-height: 1; }
.wa-cnt .n small { font-size: 12.5px; font-weight: 500; color: var(--muted); letter-spacing: 0.02em; }
.wa-cnt .s { font-size: 11.5px; color: var(--muted); line-height: 1.3; }
.wa-cnt.hot { border-color: color-mix(in srgb, var(--a-fg) 55%, transparent); }
.pips { display: flex; gap: 4px; }
.pips i { flex: 1; height: 6px; border-radius: 3px; background: var(--surface2); border: 1px solid var(--border2); }
.pips i.on { background: var(--a-fg); border-color: var(--a-fg); }
.wa-cnt.later .pips i.on { background: transparent; border: 1.5px dashed var(--a-fg); }
.wa-rule { margin: 12px 0 0; font-size: 13px; color: var(--text2); }
.wa-note { margin: 0; font-size: 13px; color: var(--text2); }
.wa-ok { display: flex; gap: 10px; align-items: center; padding: 12px 14px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface2); }
.wa-ok svg { width: 20px; height: 20px; color: var(--g-fg); flex: none; }
.wa-empty { padding: 36px 18px; text-align: center; display: flex; flex-direction: column; gap: 6px; align-items: center; }
.wa-empty b { font-size: 15px; }
.wa-list { overflow: hidden; }
.wa-lh { padding: 12px 14px; border-bottom: 1px solid var(--border); align-items: center; }
.wa-row { display: grid; grid-template-columns: 92px minmax(0, 1fr) auto; gap: 2px 10px; align-items: center; padding: 10px 14px; border-bottom: 1px solid var(--border); font-size: 13.5px; }
.wa-row:last-of-type { border-bottom: 0; }
.wa-row .d { color: var(--text2); white-space: nowrap; font-size: 13px; }
.wa-row .d b { color: var(--text); font-weight: 600; }
.wa-row .t { color: var(--text); }
.wa-row .h { color: var(--muted); text-align: right; font-variant-numeric: tabular-nums; }
.wa-row.off { background: var(--side); }
.wa-row.off .d, .wa-row.off .d b, .wa-row.off .t { color: var(--faint); font-weight: 400; }
.wa-row.amber { background: color-mix(in srgb, var(--a-bg) 55%, transparent); border-left: 3px solid var(--a-fg); padding-left: 11px; }
.wa-row.red { background: var(--r-bg); border-left: 5px solid var(--r-fg); padding-left: 9px; }
.wa-row.red .d b, .wa-row.red .t { color: var(--r-fg); font-weight: 600; }
.wa-row .why { grid-column: 2 / 4; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-top: 4px; }
.wa-row .cost { font-size: 12.5px; color: var(--text2); flex: 1; min-width: 140px; }
.wa-tag { display: inline-flex; align-items: center; height: 22px; padding: 0 8px; border-radius: 999px; font-size: 12px; font-weight: 500; white-space: nowrap; }
.wa-tag.amber { background: var(--a-bg); color: var(--a-fg); }
.wa-tag.muted { background: var(--surface2); color: var(--text2); border: 1px solid var(--border2); }
.wa-tag.red { background: var(--r-bg); color: var(--r-fg); border: 1px solid color-mix(in srgb, var(--r-fg) 55%, transparent); font-weight: 600; }
.wa-more { width: 100%; border: 0; border-top: 1px solid var(--border); background: transparent; min-height: 44px; color: var(--text2); font-size: 13px; cursor: pointer; }
.wa-more:hover { background: var(--surface2); }
@media (max-width: 700px) {
  .wa-row { grid-template-columns: 78px minmax(0, 1fr) auto; gap: 2px 8px; padding: 10px 12px; }
  .wa-row .t { font-size: 13px; }
  .wa-row.amber { padding-left: 9px; }
  .wa-row.red { padding-left: 7px; }
  .wa-lnk { min-height: 40px; }
}
</style>
