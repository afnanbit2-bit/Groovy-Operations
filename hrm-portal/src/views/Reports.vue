<script setup lang="ts">
// Reports (owner and manager; mock screens-c.js "reports"). The hub (categories, favourites, recent, search, tiles) and one report view (range,
// department / grade / person filters, group by, saved views, stat cards with change, a chart, a sortable table with totals, Export CSV), plus the
// Headcount dashboard. Everything is computed in the browser from data this login may read; nothing is written to Firestore. The charts are in-house
// SVG strings (logic/charts.ts, no chart library). The Payroll register opens the Payroll screen's Period sheet; Advances and loans outstanding opens the Loans screen.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Dialog from '@/components/Dialog.vue'
import Icon from '@/components/Icon.vue'
import GradeBadge from '@/components/GradeBadge.vue'
import PAvatar from '@/components/PAvatar.vue'
import PersonCombobox from '@/components/PersonCombobox.vue'
import PageActions from '@/components/PageActions.vue'
import NeedsRules from '@/components/NeedsRules.vue'
import LeaveDeptPanel from '@/components/LeaveDeptPanel.vue'
import ReportTile from '@/components/ReportTile.vue'
import DeltaLine from '@/components/DeltaLine.vue'
import { useReportsStore, type Run } from '@/stores/reports'
import { useIsPhone, useToast } from '@/composables'
import * as R from '@/logic/reports'
import * as CH from '@/logic/charts'
import { toCsv, csvFileName, type Cell } from '@/logic/csv'
import LoaderLogo from '@/components/LoaderLogo.vue'

const store = useReportsStore()
const route = useRoute()
const router = useRouter()
const phone = useIsPhone()
const toast = useToast()

const openId = computed(() => (typeof route.query.r === 'string' ? route.query.r : ''))
const def = computed(() => store.list.find((d) => d.id === openId.value) || null)
// A report that is a screen of its own (the payroll register) is opened there, also from a typed /reports?r=reg.
// A link followed while Reports is already open (another person from the same report) changes only the query, not the report.
watch(() => [route.query.range, route.query.q, route.query.pid, route.query.from, route.query.to], () => { if (def.value) { Object.assign(filters, startFilters()); resolvePid() } })
watch(def, (d) => { if (d?.link) void router.replace(d.link) }, { immediate: true })
const loadErr = ref(false)

// ---------------- hub ----------------
const runs = shallowRef<Record<string, Run>>({})
const cat = ref('all')
const hq = ref('')
const listAll = computed(() => store.list)
const catCount = (c: string) => listAll.value.filter((d) => d.cat === c).length
const favs = computed(() => listAll.value.filter((d) => store.prefs.fav[d.id]))
const recs = computed(() => store.prefs.rec.map((id) => listAll.value.find((d) => d.id === id)).filter(Boolean).slice(0, 4) as R.ReportDef[])
const groups = computed(() => {
  const q = hq.value.trim().toLowerCase()
  const vis = listAll.value.filter((d) => !q || (d.title + ' ' + d.desc + ' ' + (R.RP_CATS.find((c) => c[0] === d.cat)?.[1] || '')).toLowerCase().indexOf(q) >= 0)
  if (cat.value === 'fav') return [{ n: 'Favourites', rows: vis.filter((d) => store.prefs.fav[d.id]) }]
  if (cat.value === 'recent') return [{ n: 'Recently opened', rows: store.prefs.rec.map((id) => vis.find((d) => d.id === id)).filter(Boolean) as R.ReportDef[] }]
  return R.RP_CATS.filter((c) => cat.value === 'all' || cat.value === c[0]).map((c) => ({ n: c[1], rows: vis.filter((d) => d.cat === c[0]) })).filter((g) => g.rows.length)
})
async function loadTiles() {
  loadErr.value = false
  try {
    runs.value = await store.tiles()
  } catch {
    loadErr.value = true
  }
}
function openReport(id: string) {
  const link = store.list.find((d) => d.id === id)?.link
  if (link) return void router.push(link)
  store.opened(id)
  void router.push({ path: '/reports', query: { r: id } })
}
function fav(id: string) {
  toast(store.toggleFav(id) ? 'Added to favourites' : 'Removed from favourites')
}

// ---------------- report view ----------------
/** The filters a report opens with: the defaults, plus the link's period (`range`, and `from` + `to` for Custom, validated; an invalid Custom period is ignored), `q` (Search person text) and `pid` (one employee id; checked against the people list by resolvePid). */
function startFilters(): R.Filters {
  const rl = R.rangeLinkFromQuery(route.query)
  return { ...R.DEFAULT_FILTERS, range: rl.range, from: rl.from ?? '', to: rl.to ?? '', q: R.searchFromQuery(route.query.q), pid: R.pidFromQuery(route.query.pid) }
}
/** A `pid` from a link or a saved view is only kept when it is someone in the loaded people list: their name fills the field; an unknown id is dropped (the text, if any, stays as a name search). */
function resolvePid() {
  if (store.status === 'ready') R.resolvePid(filters, store.people)
}
const filters = reactive<R.Filters>(startFilters())
const run = shallowRef<Run | null>(null)
const busy = ref(false)
const showData = ref(false)
const cvw = reactive<Record<string, number>>({})
const body = ref<HTMLElement | null>(null)
let seq = 0
async function refresh() {
  const d = def.value
  if (!d) return
  const my = ++seq
  busy.value = true
  loadErr.value = false
  try {
    const r = await store.run(d, { ...filters })
    if (my !== seq) return
    run.value = r
  } catch {
    if (my === seq) loadErr.value = true
  } finally {
    if (my === seq) busy.value = false
  }
  await nextTick()
  measure()
}
let timer: ReturnType<typeof setTimeout> | null = null
watch(filters, () => {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => void refresh(), 120)
}, { deep: true })
watch(def, (d) => {
  run.value = null
  Object.assign(filters, startFilters())
  resolvePid()
  showData.value = false
  if (d) void refresh()
  else void loadTiles()
})
function measure() {
  const el = body.value
  if (!el) return
  el.querySelectorAll<HTMLElement>('[data-ch]').forEach((n) => {
    const w = Math.max(260, Math.floor((n.parentElement?.clientWidth || n.clientWidth || 320)))
    if (cvw[n.getAttribute('data-ch') || ''] !== w) cvw[n.getAttribute('data-ch') || ''] = w
  })
}
const refreshing = ref(false)
/** Read everything again (people, policy, attendance, approvals) and redraw what is on screen. */
async function reload() {
  if (refreshing.value) return
  refreshing.value = true
  loadErr.value = false
  try {
    await store.refresh()
  } catch {
    loadErr.value = true
    refreshing.value = false
    return
  }
  refreshing.value = false
  if (def.value) await refresh()
  else await loadTiles()
}
onMounted(async () => {
  // coming back to the screen: the figures cached since the last visit may be old, so read them again
  if (store.status === 'ready') {
    try {
      await store.refresh()
    } catch {
      loadErr.value = true
    }
  } else await store.init()
  resolvePid()
  if (def.value) void refresh()
  else void loadTiles()
  window.addEventListener('resize', measure)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', measure)
  if (timer) clearTimeout(timer)
})
const W = (id: string) => cvw[id] || 640

const cur = computed(() => run.value?.cur || [])
const range = computed(() => run.value?.range)
const stats = computed(() => (run.value && def.value ? R.statsOf(def.value, run.value.cur, run.value.prev) : []))
const nActive = computed(() => (def.value ? R.activeCount(def.value, filters) : 0))
const views = computed(() => (def.value ? store.viewsOf(def.value) : []))
const note = computed(() => (def.value?.note && run.value ? def.value.note(run.value.env) : ''))
function resetFilters() {
  R.applyView(filters, { f: {} })
}
function applyView(v: { f: Partial<R.Filters> }) {
  R.applyView(filters, v)
  resolvePid() // a saved person view: the field shows that person's current name; an unknown id is dropped
}

// table
const sortKey = computed(() => filters.sort || def.value?.sort || { k: 'name', dir: 1 as 1 | -1 })
const tableCols = computed(() => (def.value ? (def.value.roll ? def.value.rcols! : def.value.cols) : []))
const tableData = computed(() => (def.value && def.value.roll ? def.value.roll(cur.value) : cur.value))
const sortCol = computed(() => tableCols.value.find((c) => c.k === sortKey.value.k) || tableCols.value[0])
const sortDir = computed(() => (tableCols.value.find((c) => c.k === sortKey.value.k) ? sortKey.value.dir : 1))
const sorted = computed(() => tableData.value.slice().sort(R.cmpFor(sortCol.value, sortDir.value)))
const grouped = computed(() => {
  if (!def.value || def.value.roll || filters.group === 'none') return null
  const by = filters.group === 'grade' ? [1, 2, 3, 4, 5].map((g) => ({ n: 'Grade P' + g, rows: sorted.value.filter((x) => x.grade === g) })) : R.deptList(sorted.value).map((d) => ({ n: d, rows: sorted.value.filter((x) => x.dept === d) }))
  return by.filter((g) => g.rows.length)
})
function sortBy(c: R.Col) {
  const k = c.k
  const curS = sortKey.value
  filters.sort = { k, dir: curS.k === k ? ((-curS.dir) as 1 | -1) : k === 'name' || k === 'dept' || k === 'st' ? 1 : -1 }
}
const alignOf = (c: R.Col) => (c.align === 'right' || (c.t !== 'person' && c.t !== 'text' && c.t !== 'pill' && c.t !== 'grade') ? 'r' : c.align === 'center' || c.t === 'grade' ? 'c' : '')
function cellText(c: R.Col, v: any): string {
  if (c.t === 'text') return v == null ? '' : String(v)
  if (v === null) return '–' // not applicable (Annual leave has not started for this person)
  return CH.FMT[c.t as CH.FmtKey]((+v || 0) as number)
}
const totalText = (c: R.Col, rows: R.Row[]) => {
  const t = R.totalOf(c, rows)
  return t != null && c.t !== 'pill' ? CH.FMT[c.t as CH.FmtKey](t) : ''
}

// charts
const byLabel = computed(() => (filters.group === 'grade' ? 'grade' : 'department'))
const chart = computed(() => {
  const d = def.value,
    r = run.value
  if (!d || !r || d.id === 'head' || d.id === 'leave' || !r.cur.length) return null // Leave has its own department panels (LeaveDeptPanel), in the leave screens' two colours
  const rl = d.kind === 'snap' ? 'Now' : filters.range === 'custom' ? run.value!.range.text : R.RANGE_LABEL[filters.range]
  if (filters.chart === 'line' && d.kind === 'period') {
    const skip = R.noPunchDaysOf(r.env, r.range.cur)
    const bk = R.buckets(r.range.cur, skip)
    const val = (b: { d1: string; d2: string }) => d.cm.f(R.rowsFor(d, r.env, { start: b.d1, end: b.d2 }, filters))
    const pb = r.range.prev ? R.buckets(r.range.prev, R.noPunchDaysOf(r.env, r.range.prev)) : []
    const spec: CH.LineSpec = {
      title: d.cm.name + ' over time', fmt: d.cm.fmt, labels: bk.map((b) => b.label), full: bk.map((b) => b.full), pfull: bk.map((_, i) => (pb[i] ? pb[i].full : '')),
      series: [{ name: rl, color: CH.COL[0], vals: bk.map(val) }, ...(pb.length ? [{ name: 'Previous period', color: 'var(--faint)', vals: bk.map((_, i) => (pb[i] ? val(pb[i]) : null)) }] : [])],
    }
    return { mode: 'line' as const, title: spec.title, legend: spec.series.map((s, i) => ({ name: s.name, color: i ? 'var(--muted)' : s.color, dash: !!i })), html: CH.rpLine(spec, W('main')) }
  }
  const cats = (filters.group === 'grade' ? [1, 2, 3, 4, 5].filter((g) => r.cur.some((x) => x.grade === g)).map((g) => ({ label: 'P' + g, t: (x: R.Row) => x.grade === g })) : R.deptList(r.cur).map((n) => ({ label: n, t: (x: R.Row) => x.dept === n })))
  const stacked = !!d.cs
  const series = stacked
    ? d.cs!.map((s, i) => ({ name: s.name, color: CH.COL[i], vals: cats.map((c) => s.f(r.cur.filter(c.t))) }))
    : [{ name: rl, color: CH.COL[0], vals: cats.map((c) => d.cm.f(r.cur.filter(c.t))) }, ...(r.prev ? [{ name: d.kind === 'snap' ? 'A year ago' : 'Previous period', color: 'var(--faint)', vals: cats.map((c) => d.cm.f((r.prev as R.Row[]).filter(c.t))) }] : [])]
  const title = d.cm.name + ' by ' + byLabel.value
  return { mode: 'bar' as const, title, legend: series.map((s) => ({ name: s.name, color: s.color })), html: CH.rpBars({ title, fmt: d.cm.fmt, cats, series, stacked }, W('main')) }
})
const top5 = computed(() => {
  const d = def.value
  if (!d || d.id === 'head' || d.id === 'leave' || !cur.value.length) return null
  const col = d.cols.find((c) => c.k === sortKey.value.k)
  if (!col || col.t === 'person' || col.t === 'text' || col.t === 'pill' || col.t === 'grade') return null
  const data = cur.value.slice().sort(R.cmpFor(col, sortKey.value.dir)).slice(0, 5)
  return { low: sortKey.value.dir > 0, label: col.label.toLowerCase(), html: CH.rpBars({ title: 'Top 5', fmt: col.t as CH.FmtKey, cats: data.map((x) => ({ label: x.name })), series: [{ name: col.label, color: CH.COL[0], vals: data.map((x) => +x[col.k] || 0) }], stacked: false }, W('top5')) }
})
const mix = computed(() => (def.value && def.value.id !== 'head' && def.value.id !== 'leave' && cur.value.length ? CH.hdDonut([1, 2, 3, 4, 5].map((g) => ({ label: 'P' + g, v: cur.value.filter((x) => x.grade === g).length, color: CH.COL[g - 1] })), cur.value.length, cur.value.length === 1 ? 'row' : 'rows') : ''))

// headcount dashboard
const head = computed(() => (def.value?.id === 'head' && run.value && cur.value.length ? R.headModel(cur.value, run.value.env.people, run.value.env.today, filters) : null))
const headPrev = computed(() => (run.value?.prev || []) as R.Row[])
const headStats = computed(() => {
  const m = head.value
  if (!m || !run.value) return []
  const pv = headPrev.value
  const prevAvg = pv.length ? Math.round(pv.reduce((a, r) => a + r.basic, 0) / pv.length) : 0
  return [
    { l: 'Total headcount', v: m.total, pv: pv.length, fmt: 'int' as const, good: 'none' as const },
    { l: 'Departments', v: m.depts.length, pv: R.deptList(pv).length, fmt: 'int' as const, good: 'none' as const },
    { l: 'Average basic', v: m.avg, pv: prevAvg, fmt: 'pkr' as const, good: 'none' as const },
    { l: 'People in P' + (m.top || 1) + ', the top grade here', v: m.gtot[(m.top || 1) - 1], pv: pv.filter((r) => r.grade === m.top).length, fmt: 'int' as const, good: 'none' as const },
  ]
})
const hdStack = computed(() => {
  const m = head.value
  if (!m) return ''
  const cats = m.depts.map((d) => ({ label: d, vals: m.grid[d], tot: m.dtot[d], avg: Math.round(m.dsum[d] / m.dcount[d]) })).sort((a, b) => b.tot - a.tot || (a.label < b.label ? -1 : 1))
  return CH.hdStack(cats, W('stack'), CH.COL)
})
const hdDonut = computed(() => (head.value ? CH.hdDonut([1, 2, 3, 4, 5].map((g) => ({ label: 'P' + g, v: head.value!.gtot[g - 1], color: CH.COL[g - 1] })), head.value.total, 'people') : ''))
const hdCols = computed(() => (head.value ? CH.hdCols(head.value.depts.map((d) => ({ label: d, v: Math.round(head.value!.dsum[d] / head.value!.dcount[d]), n: head.value!.dcount[d] })), W('cols'), head.value.avg) : ''))
const hdFlow = computed(() => (head.value ? CH.hdFlow(head.value.joiners, head.value.monLabels, W('flow')) : ''))
const hdHeat = computed(() => (head.value ? CH.hdHeat(head.value.depts, head.value.grid, head.value.gtot, head.value.total) : ''))
watch([head, chart], async () => {
  await nextTick()
  measure()
})

// tooltips (data-tip="title|line|line")
const tip = reactive({ on: false, x: 0, y: 0, lines: [] as string[], id: '' })
function showTip(e: PointerEvent, id: string) {
  const t = (e.target as HTMLElement).closest?.('[data-tip]')
  const host = e.currentTarget as HTMLElement
  if (!t) {
    tip.on = false
    return
  }
  const b = host.getBoundingClientRect()
  tip.lines = String(t.getAttribute('data-tip')).split('|')
  tip.id = id
  tip.x = Math.max(4, e.clientX - b.left + 12)
  tip.y = Math.max(0, e.clientY - b.top + 12)
  if (tip.x > b.width - 150) tip.x = Math.max(4, e.clientX - b.left - 150 - 12)
  tip.on = true
}
const hideTip = () => (tip.on = false)

// export
function exportCsv() {
  const d = def.value
  if (!d || !run.value) return
  const cols = tableCols.value
  const rows = sorted.value
  const cell = (c: R.Col, r: R.Row): Cell => (c.t === 'person' ? r.name : c.t === 'grade' ? (r.grade ? 'P' + r.grade : '') : c.t === 'pill' ? (r[c.k] ? r[c.k].t : '') : c.t === 'text' ? r[c.k] : r[c.k] === null ? '' : (r[c.k] ?? 0))
  const total: Cell[] = cols.map((c, i) => (i === 0 ? 'Total (' + rows.length + ')' : R.totalOf(c, rows)))
  const text = toCsv(cols.map((c) => c.label), [...rows.map((r) => cols.map((c) => cell(c, r))), total])
  const name = csvFileName(d.title, run.value.env.today)
  try {
    const url = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    toast('Exported ' + name)
  } catch {
    toast('This browser could not make the file.')
  }
}

// save a view / phone filters
const saving = ref(false)
const viewName = ref('')
function saveView() {
  const n = viewName.value.trim()
  if (!n) return toast('Give the view a name.')
  store.saveView(def.value!.id, n, filters)
  saving.value = false
  viewName.value = ''
  toast('View saved')
}
const drawer = ref(false)
const GRADES: Array<[string, string]> = [['', 'All grades'], ['1', 'P1'], ['2', 'P2'], ['3', 'P3'], ['4', 'P4'], ['5', 'P5'], ['1-2', 'P1 and P2'], ['3-5', 'P3 to P5']]
</script>

<template>
  <div data-testid="reports">
    <div v-if="store.status === 'loading' || store.status === 'idle'" class="pgw"><LoaderLogo label="Loading reports" /></div>
    <NeedsRules v-else-if="store.status === 'denied'" title="This login cannot read the people list" text="Reports are worked out from the employee list, which the rules let owners and managers read." />
    <div v-else-if="store.status === 'error'" class="pgw"><div class="bn red" role="alert"><span>Could not load the people for reports. Check your connection and try again.</span></div></div>

    <!-- ============ the hub ============ -->
    <div v-else-if="!def" class="pgw" data-testid="reports-hub">
      <PageActions><button class="btn out" type="button" data-testid="reports-refresh" :disabled="refreshing" @click="reload">{{ refreshing ? 'Refreshing' : 'Refresh' }}</button></PageActions>
      <div class="sc-rp">
        <div v-if="phone" id="sc-left" class="sc-chs" role="group" aria-label="Report categories">
          <button class="chp" :class="{ on: cat === 'all' }" type="button" data-cat="all" @click="cat = 'all'">All reports ({{ listAll.length }})</button>
          <button class="chp" :class="{ on: cat === 'fav' }" type="button" data-cat="fav" @click="cat = 'fav'">Favourites ({{ favs.length }})</button>
          <button class="chp" :class="{ on: cat === 'recent' }" type="button" data-cat="recent" @click="cat = 'recent'">Recent</button>
          <template v-for="c in R.RP_CATS" :key="c[0]"><button v-if="catCount(c[0])" class="chp" :class="{ on: cat === c[0] }" type="button" :data-cat="c[0]" @click="cat = c[0]">{{ c[1] }} ({{ catCount(c[0]) }})</button></template>
        </div>
        <aside v-else id="sc-left" class="sc-lc" aria-label="Report categories">
          <button class="sc-ci" :class="{ on: cat === 'all' }" type="button" data-cat="all" @click="cat = 'all'"><span>All reports</span><span class="n">{{ listAll.length }}</span></button>
          <template v-for="c in R.RP_CATS" :key="c[0]"><button v-if="catCount(c[0])" class="sc-ci" :class="{ on: cat === c[0] }" type="button" :data-cat="c[0]" @click="cat = c[0]"><span>{{ c[1] }}</span><span class="n">{{ catCount(c[0]) }}</span></button></template>
          <h5>Favourites</h5>
          <button v-for="d in favs" :key="d.id" class="sc-ci lk" type="button" :data-open="d.id" @click="openReport(d.id)"><span>{{ d.title }}</span></button>
          <p v-if="!favs.length" class="sc-sm sc-pad">Star a report to pin it here.</p>
          <h5>Recently opened</h5>
          <button v-for="d in recs" :key="d.id" class="sc-ci lk" type="button" :data-open="d.id" @click="openReport(d.id)"><span>{{ d.title }}<small>{{ store.prefs.last[d.id] ? new Date(store.prefs.last[d.id] + 5 * 3600000).toISOString().slice(0, 10) : '' }}</small></span></button>
          <p v-if="!recs.length" class="sc-sm sc-pad">Nothing opened yet.</p>
        </aside>
        <div class="sc-rm">
          <div class="sc-srch"><Icon name="search" :size="15" /><input id="sc-hq" v-model="hq" class="inp" type="search" placeholder="Search reports" aria-label="Search reports" autocomplete="off" /></div>
          <div v-if="loadErr" class="bn red" role="alert"><span>Could not work out the report figures. Check your connection and try again.</span></div>
          <div id="sc-tiles">
            <template v-for="g in groups" :key="g.n">
              <template v-if="g.rows.length">
                <div class="sc-gh"><b>{{ g.n }}</b><span>{{ g.rows.length }}{{ g.rows.length === 1 ? ' report' : ' reports' }}</span></div>
                <div class="sc-tg"><ReportTile v-for="d in g.rows" :key="d.id" :def="d" :run="runs[d.id]" :fav="!!store.prefs.fav[d.id]" :last="store.prefs.last[d.id]" @open="openReport(d.id)" @fav="fav(d.id)" /></div>
              </template>
            </template>
            <div v-if="!groups.some((g) => g.rows.length)" class="kcard"><div class="kcb"><div class="emp"><b>{{ cat === 'fav' ? 'No favourites yet.' : hq ? 'No reports match "' + hq + '".' : 'No reports here.' }}</b><p>{{ cat === 'fav' ? 'Tap the star on a report to add it.' : 'Try another word or pick All reports.' }}</p></div></div></div>
          </div>
        </div>
      </div>
    </div>

    <!-- ============ one report ============ -->
    <div v-else class="pgw sc-rv" :data-testid="'report-' + def.id">
      <PageActions><button class="btn out" type="button" data-testid="reports-refresh" :disabled="refreshing" @click="reload">{{ refreshing ? 'Refreshing' : 'Refresh' }}</button><button class="btn out" type="button" data-testid="export-csv" :disabled="!run || !cur.length" @click="exportCsv">Export CSV</button></PageActions>
      <nav class="sc-bc" aria-label="Breadcrumb"><button id="sc-rback" type="button" class="sc-bl" @click="router.push('/reports')">Reports</button><span aria-hidden="true">/</span><b aria-current="page">{{ def.title }}</b></nav>
      <div class="sc-tr">
        <div class="sc-tt"><h2>{{ def.title }}</h2>
          <button id="sc-rfav" class="sc-star" :class="{ on: !!store.prefs.fav[def.id] }" type="button" :aria-pressed="!!store.prefs.fav[def.id]" aria-label="Favourite" @click="fav(def.id)"><svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" :fill="store.prefs.fav[def.id] ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" /></svg></button>
        </div>
        <div class="sc-ta"><button id="sc-save" class="btn pri" type="button" @click="saving = true"><Icon name="plus" :size="14" />Save view</button></div>
      </div>
      <p id="sc-sub" class="sc-sm sc-ds">{{ def.desc }} {{ range ? range.sub + '.' : '' }}</p>

        <div id="sc-views" class="sc-views" aria-label="Saved views">
          <span class="sc-sm">Saved views</span>
          <div class="sc-chs" :class="{ wrap: !phone }"><button v-for="(v, i) in views" :key="i" class="chp" :class="{ on: R.viewOn(filters, v) }" type="button" :data-view="i" @click="applyView(v)">{{ v.label }}</button></div>
          <button v-if="nActive || filters.sort" id="sc-reset" class="sc-lnk" type="button" @click="resetFilters">Reset filters</button>
        </div>

        <div id="sc-fb" class="sc-fb">
          <template v-if="phone"><button id="sc-fopen" class="btn out sm" type="button" @click="drawer = true"><Icon name="filter" :size="14" />Filters ({{ nActive }})</button><span class="sc-sm sc-fr">{{ range?.text }}</span></template>
          <template v-else>
            <span v-if="def.kind === 'snap'" class="sc-snap"><Icon name="cal" :size="14" />{{ range?.text }}</span>
            <div v-else class="sc-seg" role="group" aria-label="Date range"><button v-for="(l, k) in R.RANGE_LABEL" :key="k" type="button" :data-rpre="k" :class="{ on: filters.range === k }" @click="filters.range = k">{{ l }}</button></div>
            <template v-if="filters.range === 'custom' && def.kind !== 'snap'"><input v-model="filters.from" class="inp" type="date" aria-label="From" data-rf="from" :max="filters.to || undefined" /><span class="sc-sm">to</span><input v-model="filters.to" class="inp" type="date" aria-label="To" data-rf="to" :min="filters.from || undefined" /></template>
            <select v-model="filters.dept" class="inp" aria-label="Department" data-rf="dept"><option value="">All departments</option><option v-for="d in store.departments" :key="d" :value="d">{{ d }}</option></select>
            <select v-model="filters.grade" class="inp" aria-label="Grade" data-rf="grade"><option v-for="g in GRADES" :key="g[0]" :value="g[0]">{{ g[1] }}</option></select>
            <PersonCombobox v-model:q="filters.q" v-model:pid="filters.pid" :people="store.people" uid="sc-pc" testid="q" />
            <select v-if="!def.nogroup" v-model="filters.group" class="inp" aria-label="Group by" data-rf="group"><option value="none">No grouping</option><option value="dept">Group by department</option><option value="grade">Group by grade</option></select>
          </template>
        </div>

        <div id="sc-rb" ref="body" class="sc-rbd">
          <div v-if="loadErr" class="bn red" role="alert"><span>Could not work out this report. Check your connection and try again.</span></div>
          <LoaderLogo v-else-if="!run" label="Loading the report" />
          <div v-else-if="run.range.error" class="la-note warn" role="status" data-testid="range-error"><Icon name="alert" :size="16" /><span>{{ run.range.error }}</span></div>
          <div v-else-if="!cur.length" class="kcard"><div class="kcb"><div class="emp"><b>No one matches these filters.</b><p>Change the filters or reset them to see the report again.</p><button id="sc-clr" class="btn out" type="button" @click="resetFilters">Reset filters</button></div></div></div>

          <!-- headcount dashboard -->
          <template v-else-if="head">
            <div class="sc-sg"><div v-for="s in headStats" :key="s.l" class="sc-sc"><span class="l">{{ s.l }}</span><span class="v">{{ CH.FMT[s.fmt](s.v) }}</span><div class="d"><DeltaLine :stat="s" :vs="range?.vs" /></div></div></div>
            <div class="sc-hg">
              <section class="kcard"><div class="kch"><b>People by department and grade</b></div><div class="kcb"><div class="sc-lg"><span v-for="g in [1, 2, 3, 4, 5].filter((x) => head!.gtot[x - 1])" :key="g"><i :style="{ background: CH.COL[g - 1] }"></i>P{{ g }}</span></div>
                <div class="sc-cw" @pointermove="showTip($event, 'stack')" @pointerdown="showTip($event, 'stack')" @pointerleave="hideTip"><div class="sc-cv" data-ch="stack" role="img" aria-label="Stacked bar chart of people in each department by grade" v-html="hdStack" /><div v-if="tip.on && tip.id === 'stack'" class="sc-tip" :style="{ display: 'block', left: tip.x + 'px', top: tip.y + 'px' }"><b>{{ tip.lines[0] }}</b><span v-for="(l, i) in tip.lines.slice(1)" :key="i">{{ l }}</span></div></div></div></section>
              <section class="kcard"><div class="kch"><b>Grade mix</b></div><div class="kcb"><div class="sc-cw" @pointermove="showTip($event, 'donut')" @pointerdown="showTip($event, 'donut')" @pointerleave="hideTip"><div class="sc-cv" data-ch="donut" role="img" aria-label="Donut chart of the grade mix" v-html="hdDonut" /><div v-if="tip.on && tip.id === 'donut'" class="sc-tip" :style="{ display: 'block', left: tip.x + 'px', top: tip.y + 'px' }"><b>{{ tip.lines[0] }}</b><span v-for="(l, i) in tip.lines.slice(1)" :key="i">{{ l }}</span></div></div></div></section>
            </div>
            <div class="sc-hg e">
              <section class="kcard"><div class="kch"><b>Average basic salary by department</b></div><div class="kcb"><div class="sc-lg"><span><i style="background: var(--b-fg)"></i>Average basic</span><span><i style="background: var(--a-fg)"></i>Company average {{ CH.FMT.pkr(head.avg) }}</span></div>
                <div class="sc-cw" @pointermove="showTip($event, 'cols')" @pointerdown="showTip($event, 'cols')" @pointerleave="hideTip"><div class="sc-cv" data-ch="cols" role="img" aria-label="Column chart of average basic salary by department" v-html="hdCols" /><div v-if="tip.on && tip.id === 'cols'" class="sc-tip" :style="{ display: 'block', left: tip.x + 'px', top: tip.y + 'px' }"><b>{{ tip.lines[0] }}</b><span v-for="(l, i) in tip.lines.slice(1)" :key="i">{{ l }}</span></div></div></div></section>
              <section class="kcard"><div class="kch"><b>Joiners, last 12 months</b><span class="sc-sm">{{ head.joinTotal }} joined</span></div><div class="kcb"><div class="sc-lg"><span><i style="background: var(--g-fg)"></i>Joiners</span></div>
                <div class="sc-cw" @pointermove="showTip($event, 'flow')" @pointerdown="showTip($event, 'flow')" @pointerleave="hideTip"><div class="sc-cv" data-ch="flow" role="img" aria-label="Column chart of joiners by month" v-html="hdFlow" /><div v-if="tip.on && tip.id === 'flow'" class="sc-tip" :style="{ display: 'block', left: tip.x + 'px', top: tip.y + 'px' }"><b>{{ tip.lines[0] }}</b><span v-for="(l, i) in tip.lines.slice(1)" :key="i">{{ l }}</span></div></div>
                <p class="sc-sm sc-fn" data-testid="leavers-note">Leavers are not shown: the employee record keeps no leaving date, so a leaver count would be a guess. It arrives with the Exits screen.</p></div></section>
            </div>
            <section class="kcard"><div class="kch"><b>Department by grade heatmap</b><span class="sc-sm">Darker means more people</span></div><div class="kcb"><div class="sc-cw sc-hmw" @pointermove="showTip($event, 'heat')" @pointerleave="hideTip"><span v-html="hdHeat" /><div v-if="tip.on && tip.id === 'heat'" class="sc-tip" :style="{ display: 'block', left: tip.x + 'px', top: tip.y + 'px' }"><b>{{ tip.lines[0] }}</b><span v-for="(l, i) in tip.lines.slice(1)" :key="i">{{ l }}</span></div></div></div></section>
            <section class="kcard"><div class="kch"><b>Data</b><span class="krow"><button id="sc-datatog" class="btn out sm" type="button" :aria-expanded="showData" aria-controls="sc-tw" @click="showData = !showData">{{ showData ? 'Hide data' : 'Show data' }}</button></span></div></section>
          </template>

          <!-- every other report -->
          <template v-else>
            <div class="sc-sg"><div v-for="s in stats" :key="s.l" class="sc-sc" data-testid="report-stat"><span class="l">{{ s.l }}</span><span class="v">{{ CH.FMT[s.fmt](s.v) }}</span><div class="d"><DeltaLine :stat="s" :vs="range?.vs" /></div></div></div>
            <div v-if="note" :class="def.id === 'leave' ? 'la-note' : 'bn amber'" role="status" data-testid="report-note"><span>{{ note }}</span></div>
            <LeaveDeptPanel v-if="def.id === 'leave'" :rows="cur" />
            <div v-for="(w, i) in run?.warnings" :key="i" class="bn amber" role="status" data-testid="report-warning"><span>{{ w }}</span></div>
            <section v-if="chart" class="kcard sc-cc"><div class="kch"><b id="sc-ct">{{ chart.title }}</b>
              <div v-if="def.kind === 'period'" class="sc-seg" role="group" aria-label="Chart type"><button type="button" data-ct="bar" :class="{ on: filters.chart !== 'line' }" @click="filters.chart = 'bar'">Bars</button><button type="button" data-ct="line" :class="{ on: filters.chart === 'line' }" @click="filters.chart = 'line'">Lines</button></div></div>
              <div class="kcb"><div id="sc-lgd" v-html="CH.legendHtml(chart.legend)" /><div id="sc-cw" class="sc-cw" @pointermove="showTip($event, 'main')" @pointerdown="showTip($event, 'main')" @pointerleave="hideTip"><div id="sc-cv" class="sc-cv" data-ch="main" v-html="chart.html" /><div v-if="tip.on && tip.id === 'main'" class="sc-tip" :style="{ display: 'block', left: tip.x + 'px', top: tip.y + 'px' }"><b>{{ tip.lines[0] }}</b><span v-for="(l, i) in tip.lines.slice(1)" :key="i">{{ l }}</span></div></div></div></section>
            <div v-if="top5" class="sc-hg e">
              <section class="kcard"><div class="kch"><b>{{ (top5.low ? 'Lowest 5 by ' : 'Top 5 by ') + top5.label }}</b></div><div class="kcb"><div class="sc-cw" @pointermove="showTip($event, 'top5')" @pointerdown="showTip($event, 'top5')" @pointerleave="hideTip"><div class="sc-cv" data-ch="top5" role="img" aria-label="Bar chart of five people" v-html="top5.html" /><div v-if="tip.on && tip.id === 'top5'" class="sc-tip" :style="{ display: 'block', left: tip.x + 'px', top: tip.y + 'px' }"><b>{{ tip.lines[0] }}</b><span v-for="(l, i) in tip.lines.slice(1)" :key="i">{{ l }}</span></div></div></div></section>
              <section class="kcard"><div class="kch"><b>People in this report, by grade</b></div><div class="kcb"><div class="sc-cw" @pointermove="showTip($event, 'mix')" @pointerdown="showTip($event, 'mix')" @pointerleave="hideTip"><div class="sc-cv" data-ch="mix" role="img" aria-label="Donut chart of grades" v-html="mix" /><div v-if="tip.on && tip.id === 'mix'" class="sc-tip" :style="{ display: 'block', left: tip.x + 'px', top: tip.y + 'px' }"><b>{{ tip.lines[0] }}</b><span v-for="(l, i) in tip.lines.slice(1)" :key="i">{{ l }}</span></div></div></div></section>
            </div>
          </template>

          <!-- the table (also the headcount "Data" table) -->
          <template v-if="run && cur.length && (!head || showData)">
            <div v-if="!head" class="sc-tbh"><b>Details</b><span class="sc-sm">{{ cur.length }}{{ cur.length === 1 ? ' row' : ' rows' }}{{ grouped ? ', grouped by ' + (filters.group === 'grade' ? 'grade' : 'department') : '' }}. Click a column heading to sort.</span></div>
            <div id="sc-tw" class="sc-tw" data-testid="report-table">
              <table class="sc-t" :style="{ minWidth: Math.max(tableCols.length * 80, 520) + 'px' }">
                <thead><tr><th v-for="c in tableCols" :key="c.k" scope="col" :class="[alignOf(c), { on: c.k === sortCol.k }]" :data-sort="c.k" :aria-sort="c.k === sortCol.k ? (sortDir > 0 ? 'ascending' : 'descending') : 'none'" tabindex="0" @click="sortBy(c)" @keydown.enter.prevent="sortBy(c)" @keydown.space.prevent="sortBy(c)"><span>{{ c.label }}</span></th></tr></thead>
                <tbody>
                  <template v-if="grouped">
                    <template v-for="g in grouped" :key="g.n">
                      <tr class="sc-grp"><td v-for="(c, ci) in tableCols" :key="c.k" :class="alignOf(c)"><template v-if="ci === 0"><span class="sc-gt">{{ g.n }}</span><span class="sc-gn">{{ g.rows.length }}{{ g.rows.length === 1 ? ' person' : ' people' }}</span></template><template v-else>{{ totalText(c, g.rows) }}</template></td></tr>
                      <tr v-for="r in g.rows" :key="r.id"><td v-for="c in tableCols" :key="c.k" :class="alignOf(c)"><span v-if="c.t === 'person'" class="sc-who"><PAvatar :name="r.name" :size="24" /><span class="sc-wn"><b>{{ r.name }}</b></span></span><span v-else-if="c.t === 'grade'" class="sc-gc"><GradeBadge :grade="r.grade" :size="20" /></span><span v-else-if="c.t === 'pill'" class="pill" :class="r[c.k]?.th">{{ r[c.k]?.t }}</span><template v-else>{{ cellText(c, r[c.k]) }}</template></td></tr>
                    </template>
                  </template>
                  <template v-else>
                    <tr v-for="r in sorted" :key="r.id"><td v-for="c in tableCols" :key="c.k" :class="alignOf(c)"><span v-if="c.t === 'person'" class="sc-who"><PAvatar :name="r.name" :size="24" /><span class="sc-wn"><b>{{ r.name }}</b></span></span><span v-else-if="c.t === 'grade'" class="sc-gc"><GradeBadge :grade="r.grade" :size="20" /></span><span v-else-if="c.t === 'pill'" class="pill" :class="r[c.k]?.th">{{ r[c.k]?.t }}</span><template v-else>{{ cellText(c, r[c.k]) }}</template></td></tr>
                  </template>
                </tbody>
                <tfoot><tr><td v-for="(c, ci) in tableCols" :key="c.k" :class="alignOf(c)">{{ ci === 0 ? 'Total (' + (def.roll ? cur.length + ' people' : sorted.length + (sorted.length === 1 ? ' person' : ' people')) + ')' : totalText(c, sorted) }}</td></tr></tfoot>
              </table>
            </div>
          </template>
        </div>
    </div>

    <!-- save a view -->
    <Dialog v-if="saving" title="Save this view" @close="saving = false">
      <p class="sc-sm" style="margin: 0 0 10px">Saves the date range, filters, grouping and sort as a chip under the title. It is kept in this browser only.</p>
      <div class="kf"><label for="sc-vn">Name</label><input id="sc-vn" v-model="viewName" class="inp" placeholder="For example, Late this month in Cutting" @keydown.enter.prevent="saveView" /></div>
      <div class="krow" style="justify-content: flex-end; margin-top: 12px"><button class="btn out" type="button" @click="saving = false">Cancel</button><button id="sc-vgo" class="btn pri" type="button" @click="saveView">Save view</button></div>
    </Dialog>
    <!-- phone filters -->
    <Dialog v-if="drawer && def" title="Filters" drawer @close="drawer = false">
      <div class="sc-dr">
        <div v-if="def.kind !== 'snap'" class="kf"><label>Date range</label><select v-model="filters.range" class="inp" aria-label="Date range"><option v-for="(l, k) in R.RANGE_LABEL" :key="k" :value="k">{{ l }}</option></select></div>
        <template v-if="filters.range === 'custom' && def.kind !== 'snap'"><div class="kf"><label>From</label><input v-model="filters.from" class="inp" type="date" aria-label="From" data-rf="from" /></div><div class="kf"><label>To</label><input v-model="filters.to" class="inp" type="date" aria-label="To" data-rf="to" /></div></template>
        <div class="kf"><label>Department</label><select v-model="filters.dept" class="inp" aria-label="Department"><option value="">All departments</option><option v-for="d in store.departments" :key="d" :value="d">{{ d }}</option></select></div>
        <div class="kf"><label>Grade</label><select v-model="filters.grade" class="inp" aria-label="Grade"><option v-for="g in GRADES" :key="g[0]" :value="g[0]">{{ g[1] }}</option></select></div>
        <div class="kf"><label>Person</label><PersonCombobox v-model:q="filters.q" v-model:pid="filters.pid" :people="store.people" uid="sc-dpc" inline /></div>
        <div v-if="!def.nogroup" class="kf"><label>Group by</label><select v-model="filters.group" class="inp" aria-label="Group by"><option value="none">No grouping</option><option value="dept">Group by department</option><option value="grade">Group by grade</option></select></div>
        <div class="sc-drf"><button id="sc-dreset" class="btn out" type="button" @click="resetFilters">Reset</button><button id="sc-ddone" class="btn pri" type="button" @click="drawer = false">Show results</button></div>
      </div>
    </Dialog>
  </div>
</template>
