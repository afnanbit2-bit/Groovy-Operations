// Reports (views/Reports.vue), owner and manager. The hub (categories, favourites, recent, search, tiles) and one report view (range, department / grade / person filters, group by,
// saved views, stat cards with change, a chart, a sortable table with totals, Export CSV), plus the Headcount dashboard. Everything is computed in the browser from data this
// login may read; nothing is written to Firestore. All figures come from logic/reports.ts via stores/reports.ts; lib/chartModels.ts only arranges them for the charts.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Filter, Plus, Search, Star } from 'lucide-react'
import * as R from '@hrm/logic/reports'
import * as CH from '@hrm/logic/charts'
import { toCsv, csvFileName, type Cell } from '@hrm/logic/csv'
import { useReportsStore, type Run } from '@hrm/stores/reports'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@kit/components/ui/table'
import { cn } from '@kit/lib/utils'
import { useStore, useStoreState } from '~/bridge'
import { headColsModel, headDonutModel, headStackModel, headStatsOf, heatModel, mainChart, mixModel, top5Model } from '~/lib/chartModels'
import { Banner } from '~/ui/Banner'
import { LegendRow } from '~/ui/chart'
import { Cols, CategoryBars, Donut, FlowChart, HeatMap, SeriesLines, StackBars } from '~/ui/charts'
import { Dialog } from '~/ui/Dialog'
import { Empty, NeedsRules } from '~/ui/Empty'
import { Field } from '~/ui/Field'
import { useIsPhone } from '~/ui/hooks'
import { Icon } from '~/ui/Icon'
import { LeaveDeptPanel } from '~/ui/LeaveDeptPanel'
import { Loading } from '~/ui/Loading'
import { NativeSelect } from '~/ui/NativeSelect'
import { PageActions } from '~/ui/PageActions'
import { PersonCombobox } from '~/ui/PersonCombobox'
import { DeltaLine, GradeBadge, PAvatar } from '~/ui/people'
import { Pill } from '~/ui/Pill'
import { ReportTile } from '~/ui/ReportTile'
import { Segmented } from '~/ui/Segmented'
import { toast } from '~/ui/toast'

const GRADES: Array<[string, string]> = [['', 'All grades'], ['1', 'P1'], ['2', 'P2'], ['3', 'P3'], ['4', 'P4'], ['5', 'P5'], ['1-2', 'P1 and P2'], ['3-5', 'P3 to P5']]
const RANGES = Object.entries(R.RANGE_LABEL) as Array<[R.RangeKey, string]>

function cellText(c: R.Col, v: any): string {
  if (c.t === 'text') return v == null ? '' : String(v)
  if (v === null) return '–' // not applicable (Annual leave has not started for this person)
  return CH.FMT[c.t as CH.FmtKey]((+v || 0) as number)
}
const totalText = (c: R.Col, rows: R.Row[]) => { const t = R.totalOf(c, rows); return t != null && c.t !== 'pill' ? CH.FMT[c.t as CH.FmtKey](t) : '' }
const alignOf = (c: R.Col) => (c.align === 'right' || (c.t !== 'person' && c.t !== 'text' && c.t !== 'pill' && c.t !== 'grade') ? 'text-right' : c.align === 'center' || c.t === 'grade' ? 'text-center' : '')

export function Reports() {
  const store = useStore(useReportsStore)
  const status = useStoreState(useReportsStore, (s) => s.status)
  const list = useStoreState(useReportsStore, (s) => s.list)
  const people = useStoreState(useReportsStore, (s) => s.people)
  const departments = useStoreState(useReportsStore, (s) => s.departments)
  const prefs = useStoreState(useReportsStore, (s) => s.prefs, { deep: true })
  const [q, setQ] = useSearchParams()
  const navigate = useNavigate()
  const openId = q.get('r') ?? ''
  const def = list.find((d) => d.id === openId) ?? null
  const [loadErr, setLoadErr] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [runs, setRuns] = useState<Record<string, Run>>({})

  // A report that is a screen of its own (the payroll register) is opened there, also from a typed /reports?r=reg.
  useEffect(() => { if (def?.link) navigate(def.link, { replace: true }) }, [def, navigate])

  const loadTiles = useCallback(async () => {
    setLoadErr(false)
    try { setRuns(await store.tiles()) } catch { setLoadErr(true) }
  }, [store])

  useEffect(() => {
    let live = true
    void (async () => {
      if (store.status === 'ready') { try { await store.refresh() } catch { if (live) setLoadErr(true) } } else await store.init()
      if (live && !openId) void loadTiles() // the report view runs its own load
    })()
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => { if (!def && status === 'ready') void loadTiles() }, [def, status, loadTiles])

  async function reload() {
    if (refreshing) return
    setRefreshing(true); setLoadErr(false)
    try { await store.refresh() } catch { setLoadErr(true); setRefreshing(false); return }
    setRefreshing(false)
    if (!def) await loadTiles()
    else setReloadKey((k) => k + 1)
  }
  const [reloadKey, setReloadKey] = useState(0)

  if (status === 'loading' || status === 'idle') return <div data-testid="reports" className="mx-auto max-w-5xl"><Loading label="Loading reports" /></div>
  if (status === 'denied') return <div data-testid="reports"><NeedsRules title="This login cannot read the people list" text="Reports are worked out from the employee list, which the rules let owners and managers read." /></div>
  if (status === 'error') return <div data-testid="reports" className="mx-auto max-w-5xl"><Banner tone="red">Could not load the people for reports. Check your connection and try again. <Button size="sm" variant="outline" className="ml-auto" data-testid="reports-retry" onClick={() => void store.init()}>Try again</Button></Banner></div>

  return (
    <div data-testid="reports">
      {!def ? <Hub list={list} prefs={prefs} runs={runs} loadErr={loadErr} refreshing={refreshing} reload={reload} store={store} navigate={navigate} />
        : <ReportView key={def.id} def={def} q={q} setQ={setQ} store={store} prefs={prefs} people={people} departments={departments} refreshing={refreshing} reload={reload} reloadKey={reloadKey} navigate={navigate} />}
    </div>
  )
}

// ============ the hub ============
function Hub({ list, prefs, runs, loadErr, refreshing, reload, store, navigate }: { list: R.ReportDef[]; prefs: any; runs: Record<string, Run>; loadErr: boolean; refreshing: boolean; reload: () => void; store: ReturnType<typeof useReportsStore>; navigate: ReturnType<typeof useNavigate> }) {
  const phone = useIsPhone()
  const [cat, setCat] = useState('all')
  const [hq, setHq] = useState('')
  const catCount = (c: string) => list.filter((d) => d.cat === c).length
  const favs = list.filter((d) => prefs.fav[d.id])
  const recs = (prefs.rec as string[]).map((id) => list.find((d) => d.id === id)).filter(Boolean).slice(0, 4) as R.ReportDef[]
  const groups = (() => {
    const t = hq.trim().toLowerCase()
    const vis = list.filter((d) => !t || (d.title + ' ' + d.desc + ' ' + (R.RP_CATS.find((c) => c[0] === d.cat)?.[1] || '')).toLowerCase().indexOf(t) >= 0)
    if (cat === 'fav') return [{ n: 'Favourites', rows: vis.filter((d) => prefs.fav[d.id]) }]
    if (cat === 'recent') return [{ n: 'Recently opened', rows: (prefs.rec as string[]).map((id) => vis.find((d) => d.id === id)).filter(Boolean) as R.ReportDef[] }]
    return R.RP_CATS.filter((c) => cat === 'all' || cat === c[0]).map((c) => ({ n: c[1], rows: vis.filter((d) => d.cat === c[0]) })).filter((g) => g.rows.length)
  })()
  function openReport(id: string) {
    const link = list.find((d) => d.id === id)?.link
    if (link) return void navigate(link)
    store.opened(id)
    navigate({ pathname: '/reports', search: '?r=' + id })
  }
  const fav = (id: string) => toast(store.toggleFav(id) ? 'Added to favourites' : 'Removed from favourites')
  const last = (id: string) => prefs.last[id] ? new Date(prefs.last[id] + 5 * 3600000).toISOString().slice(0, 10) : ''

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4" data-testid="reports-hub">
      <PageActions><Button variant="outline" data-testid="reports-refresh" disabled={refreshing} onClick={() => void reload()}>{refreshing ? 'Refreshing' : 'Refresh'}</Button></PageActions>
      <div className={cn('grid gap-4', !phone && 'grid-cols-[14rem_minmax(0,1fr)]')}>
        {phone ? (
          <div role="group" aria-label="Report categories" className="flex gap-1.5 overflow-x-auto pb-1">
            {[['all', `All reports (${list.length})`], ['fav', `Favourites (${favs.length})`], ['recent', 'Recent'], ...R.RP_CATS.filter((c) => catCount(c[0])).map((c) => [c[0], `${c[1]} (${catCount(c[0])})`])].map(([id, label]) => (
              <Button key={id} size="sm" variant={cat === id ? 'default' : 'outline'} aria-pressed={cat === id} data-cat={id} className="shrink-0" onClick={() => setCat(id)}>{label}</Button>))}
          </div>
        ) : (
          <aside aria-label="Report categories" className="flex flex-col gap-0.5">
            {[['all', 'All reports', list.length], ...R.RP_CATS.filter((c) => catCount(c[0])).map((c) => [c[0], c[1], catCount(c[0])])].map(([id, label, n]) => (
              <button key={id as string} type="button" data-cat={id} aria-pressed={cat === id} onClick={() => setCat(id as string)} className={cn('flex min-h-9 items-center justify-between rounded-lg px-2.5 text-sm hover:bg-muted', cat === id && 'bg-muted font-semibold')}><span>{label}</span><span className="text-xs text-muted-foreground">{n}</span></button>))}
            <h5 className="m-0 mt-3 px-2.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Favourites</h5>
            {favs.map((d) => <button key={d.id} type="button" data-open={d.id} className="min-h-9 truncate rounded-lg px-2.5 text-left text-sm hover:bg-muted" onClick={() => openReport(d.id)}>{d.title}</button>)}
            {!favs.length ? <p className="m-0 px-2.5 text-xs text-muted-foreground">Star a report to pin it here.</p> : null}
            <h5 className="m-0 mt-3 px-2.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Recently opened</h5>
            {recs.map((d) => <button key={d.id} type="button" data-open={d.id} className="min-h-9 rounded-lg px-2.5 text-left text-sm hover:bg-muted" onClick={() => openReport(d.id)}><span className="block truncate">{d.title}</span><small className="text-xs text-muted-foreground">{last(d.id)}</small></button>)}
            {!recs.length ? <p className="m-0 px-2.5 text-xs text-muted-foreground">Nothing opened yet.</p> : null}
          </aside>
        )}
        <div className="flex min-w-0 flex-col gap-3">
          <div className="relative max-w-sm"><Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden /><Input type="search" className="pl-7" placeholder="Search reports" aria-label="Search reports" autoComplete="off" value={hq} onChange={(e) => setHq(e.target.value)} /></div>
          {loadErr ? <Banner tone="red">Could not work out the report figures. Check your connection and try again.</Banner> : null}
          {groups.map((g) => g.rows.length ? (
            <section key={g.n} className="flex flex-col gap-2">
              <div className="flex items-baseline gap-2"><b className="text-sm">{g.n}</b><span className="text-xs text-muted-foreground">{g.rows.length}{g.rows.length === 1 ? ' report' : ' reports'}</span></div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{g.rows.map((d) => <ReportTile key={d.id} def={d} run={runs[d.id]} fav={!!prefs.fav[d.id]} last={prefs.last[d.id]} onOpen={() => openReport(d.id)} onFav={() => fav(d.id)} />)}</div>
            </section>
          ) : null)}
          {!groups.some((g) => g.rows.length) ? <Card><CardContent><Empty title={cat === 'fav' ? 'No favourites yet.' : hq ? `No reports match "${hq}".` : 'No reports here.'}>{cat === 'fav' ? 'Tap the star on a report to add it.' : 'Try another word or pick All reports.'}</Empty></CardContent></Card> : null}
        </div>
      </div>
    </div>
  )
}

// ============ one report ============
function ReportView({ def, q, setQ, store, prefs, people, departments, refreshing, reload, reloadKey, navigate }: { def: R.ReportDef; q: URLSearchParams; setQ: ReturnType<typeof useSearchParams>[1]; store: ReturnType<typeof useReportsStore>; prefs: any; people: R.Person[]; departments: string[]; refreshing: boolean; reload: () => void; reloadKey: number; navigate: ReturnType<typeof useNavigate> }) {
  const phone = useIsPhone()
  const startFilters = (): R.Filters => {
    const obj = Object.fromEntries(q.entries())
    const rl = R.rangeLinkFromQuery(obj)
    return { ...R.DEFAULT_FILTERS, range: rl.range, from: rl.from ?? '', to: rl.to ?? '', q: R.searchFromQuery(obj.q), pid: R.pidFromQuery(obj.pid) }
  }
  const withPid = (f: R.Filters): R.Filters => { const c = { ...f }; R.resolvePid(c, people); return c }
  const [filters, setFilters] = useState<R.Filters>(() => withPid(startFilters()))
  const [run, setRun] = useState<Run | null>(null)
  const [loadErr, setLoadErr] = useState(false)
  const [showData, setShowData] = useState(false)
  const [saving, setSaving] = useState(false)
  const [viewName, setViewName] = useState('')
  const [drawer, setDrawer] = useState(false)
  const seq = useRef(0)
  const patch = (p: Partial<R.Filters>) => setFilters((f) => ({ ...f, ...p }))

  // A link followed while Reports is already open (another person from the same report) changes only the query, not the report.
  const qKey = ['range', 'q', 'pid', 'from', 'to'].map((k) => q.get(k) ?? '').join('|')
  const firstKey = useRef(qKey)
  useEffect(() => { if (firstKey.current !== qKey) { firstKey.current = qKey; setFilters(withPid(startFilters())) } }, [qKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // refresh 120 ms after the filters settle (and at once on a reload)
  useEffect(() => {
    const t = setTimeout(async () => {
      const my = ++seq.current
      setLoadErr(false)
      try { const r = await store.run(def, { ...filters }); if (my === seq.current) setRun(r) } catch { if (my === seq.current) setLoadErr(true) }
    }, 120)
    return () => clearTimeout(t)
  }, [store, def, filters, reloadKey])

  const cur = run?.cur ?? []
  const range = run?.range
  const stats = run ? R.statsOf(def, run.cur, run.prev) : []
  const nActive = R.activeCount(def, filters)
  const views = store.viewsOf(def)
  const note = def.note && run ? def.note(run.env) : ''
  const resetFilters = () => { const f = { ...filters }; R.applyView(f, { f: {} }); setFilters(f) }
  const applyView = (v: { f: Partial<R.Filters> }) => { const f = { ...filters }; R.applyView(f, v); setFilters(withPid(f)) }

  const sortKey = filters.sort || def.sort || { k: 'name', dir: 1 as 1 | -1 }
  const tableCols = def.roll ? def.rcols! : def.cols
  const tableData = def.roll ? def.roll(cur) : cur
  const sortCol = tableCols.find((c) => c.k === sortKey.k) || tableCols[0]
  const sortDir = tableCols.find((c) => c.k === sortKey.k) ? sortKey.dir : 1
  const sorted = useMemo(() => tableData.slice().sort(R.cmpFor(sortCol, sortDir)), [tableData, sortCol, sortDir])
  const grouped = !def.roll && filters.group !== 'none'
    ? (filters.group === 'grade' ? [1, 2, 3, 4, 5].map((g) => ({ n: 'Grade P' + g, rows: sorted.filter((x) => x.grade === g) })) : R.deptList(sorted).map((d) => ({ n: d, rows: sorted.filter((x) => x.dept === d) }))).filter((g) => g.rows.length)
    : null
  function sortBy(c: R.Col) { patch({ sort: { k: c.k, dir: sortKey.k === c.k ? ((-sortKey.dir) as 1 | -1) : c.k === 'name' || c.k === 'dept' || c.k === 'st' ? 1 : -1 } }) }

  const chart = mainChart(def, run, filters)
  const top5 = top5Model(def, cur, sortKey)
  const mix = mixModel(def, cur)
  const head = def.id === 'head' && run && cur.length ? R.headModel(cur, run.env.people, run.env.today, filters) : null

  function exportCsv() {
    if (!run) return
    const cell = (c: R.Col, r: R.Row): Cell => (c.t === 'person' ? r.name : c.t === 'grade' ? (r.grade ? 'P' + r.grade : '') : c.t === 'pill' ? (r[c.k] ? r[c.k].t : '') : c.t === 'text' ? r[c.k] : r[c.k] === null ? '' : (r[c.k] ?? 0))
    const total: Cell[] = tableCols.map((c, i) => (i === 0 ? 'Total (' + sorted.length + ')' : R.totalOf(c, sorted)))
    const text = toCsv(tableCols.map((c) => c.label), [...sorted.map((r) => tableCols.map((c) => cell(c, r))), total])
    const name = csvFileName(def.title, run.env.today)
    try {
      const url = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' }))
      const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      toast('Exported ' + name)
    } catch { toast('This browser could not make the file.') }
  }
  function saveView() {
    const n = viewName.trim()
    if (!n) return void toast('Give the view a name.')
    store.saveView(def.id, n, filters)
    setSaving(false); setViewName('')
    toast('View saved')
  }
  const isFav = !!prefs.fav[def.id]
  const filterControls = (inDrawer: boolean) => (
    <>
      {def.kind !== 'snap' && inDrawer ? <Field id="rf-range" label="Date range"><NativeSelect id="rf-range" aria-label="Date range" value={filters.range} onChange={(e) => patch({ range: e.target.value as R.RangeKey })}>{RANGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect></Field> : null}
      {filters.range === 'custom' && def.kind !== 'snap' ? (
        inDrawer ? <><Field id="rf-from" label="From"><Input id="rf-from" type="date" aria-label="From" data-rf="from" value={filters.from} onChange={(e) => patch({ from: e.target.value })} /></Field><Field id="rf-to" label="To"><Input id="rf-to" type="date" aria-label="To" data-rf="to" value={filters.to} onChange={(e) => patch({ to: e.target.value })} /></Field></>
          : <><Input type="date" className="w-auto" aria-label="From" data-rf="from" max={filters.to || undefined} value={filters.from} onChange={(e) => patch({ from: e.target.value })} /><span className="text-sm text-muted-foreground">to</span><Input type="date" className="w-auto" aria-label="To" data-rf="to" min={filters.from || undefined} value={filters.to} onChange={(e) => patch({ to: e.target.value })} /></>
      ) : null}
      {(() => {
        const dept = <NativeSelect aria-label="Department" data-rf="dept" value={filters.dept} onChange={(e) => patch({ dept: e.target.value })}><option value="">All departments</option>{departments.map((d) => <option key={d} value={d}>{d}</option>)}</NativeSelect>
        const grade = <NativeSelect aria-label="Grade" data-rf="grade" value={filters.grade} onChange={(e) => patch({ grade: e.target.value })}>{GRADES.map((g) => <option key={g[0]} value={g[0]}>{g[1]}</option>)}</NativeSelect>
        const person = <PersonCombobox people={people} q={filters.q} pid={filters.pid} onQ={(v) => patch({ q: v })} onPid={(v) => patch({ pid: v })} testid={inDrawer ? undefined : 'q'} />
        const group = !def.nogroup ? <NativeSelect aria-label="Group by" data-rf="group" value={filters.group} onChange={(e) => patch({ group: e.target.value as R.Filters['group'] })}><option value="none">No grouping</option><option value="dept">Group by department</option><option value="grade">Group by grade</option></NativeSelect> : null
        return inDrawer ? <><Field id="rf-d" label="Department">{dept}</Field><Field id="rf-g" label="Grade">{grade}</Field><Field id="rf-p" label="Person">{person}</Field>{group ? <Field id="rf-gb" label="Group by">{group}</Field> : null}</> : <>{dept}{grade}{person}{group}</>
      })()}
    </>
  )

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-3" data-testid={'report-' + def.id}>
      <PageActions>
        <Button variant="outline" data-testid="reports-refresh" disabled={refreshing} onClick={() => void reload()}>{refreshing ? 'Refreshing' : 'Refresh'}</Button>
        <Button variant="outline" data-testid="export-csv" disabled={!run || !cur.length} onClick={exportCsv}>Export CSV</Button>
      </PageActions>
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm"><button type="button" className="min-h-8 text-muted-foreground underline-offset-2 hover:underline" onClick={() => navigate('/reports')}>Reports</button><span aria-hidden>/</span><b aria-current="page">{def.title}</b></nav>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5"><h2 className="m-0 text-xl font-semibold">{def.title}</h2>
          <button type="button" aria-pressed={isFav} aria-label="Favourite" className={cn('inline-flex size-9 items-center justify-center rounded-md hover:bg-muted', isFav ? 'text-warning' : 'text-muted-foreground')} onClick={() => toast(store.toggleFav(def.id) ? 'Added to favourites' : 'Removed from favourites')}><Star className="size-4" fill={isFav ? 'currentColor' : 'none'} /></button></div>
        <Button onClick={() => setSaving(true)}><Plus />Save view</Button>
      </div>
      <p className="m-0 text-sm text-muted-foreground">{def.desc} {range ? range.sub + '.' : ''}</p>

      <div aria-label="Saved views" className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Saved views</span>
        {views.map((v, i) => <Button key={i} size="sm" variant={R.viewOn(filters, v) ? 'default' : 'outline'} aria-pressed={R.viewOn(filters, v)} data-view={i} onClick={() => applyView(v)}>{v.label}</Button>)}
        {nActive || filters.sort ? <button type="button" className="min-h-8 text-sm text-primary underline-offset-2 hover:underline" onClick={resetFilters}>Reset filters</button> : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {phone ? (
          <><Button size="sm" variant="outline" data-testid="filters-open" onClick={() => setDrawer(true)}><Filter />Filters ({nActive})</Button><span className="text-xs text-muted-foreground">{range?.text}</span></>
        ) : (
          <>
            {def.kind === 'snap' ? <span className="inline-flex items-center gap-1.5 text-sm"><Icon name="cal" size={14} />{range?.text}</span>
              : <Segmented label="Date range" attr="data-rpre" value={filters.range} onChange={(v) => patch({ range: v })} options={RANGES.map(([k, l]) => ({ value: k, label: l }))} />}
            {filterControls(false)}
          </>
        )}
      </div>

      <div className="flex flex-col gap-3" data-testid="report-body">
        {loadErr ? <Banner tone="red">Could not work out this report. Check your connection and try again.</Banner>
          : !run ? <Loading label="Loading the report" />
          : run.range.error ? <Banner tone="amber" role="status" data-testid="range-error"><Icon name="alert" size={16} /><span>{run.range.error}</span></Banner>
          : !cur.length ? <Card><CardContent><Empty title="No one matches these filters.">Change the filters or reset them to see the report again.<br /><Button className="mt-2" variant="outline" onClick={resetFilters}>Reset filters</Button></Empty></CardContent></Card>
          : head ? (
            <>
              <StatCards stats={headStatsOf(head, (run.prev || []) as R.Row[])} vs={range?.vs} />
              <div className="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <Card><CardHeader><CardTitle>People by department and grade</CardTitle></CardHeader><CardContent><LegendRow items={[1, 2, 3, 4, 5].filter((g) => head.gtot[g - 1]).map((g) => ({ name: 'P' + g, color: `var(--chart-${g})` }))} /><StackBars cats={headStackModel(head)} label="Stacked bar chart of people in each department by grade" /></CardContent></Card>
                <Card><CardHeader><CardTitle>Grade mix</CardTitle></CardHeader><CardContent><Donut {...headDonutModel(head)} label="Donut chart of the grade mix" /></CardContent></Card>
              </div>
              <div className="grid gap-3 lg:grid-cols-2">
                <Card><CardHeader><CardTitle>Average basic salary by department</CardTitle></CardHeader><CardContent><LegendRow items={[{ name: 'Average basic', color: 'var(--chart-1)' }, { name: 'Company average ' + CH.FMT.pkr(head.avg), color: 'var(--warning)', dash: true }]} /><Cols items={headColsModel(head)} avg={head.avg} label="Column chart of average basic salary by department" /></CardContent></Card>
                <Card><CardHeader><CardTitle>Joiners, last 12 months</CardTitle><span className="text-xs text-muted-foreground">{head.joinTotal} joined</span></CardHeader><CardContent><LegendRow items={[{ name: 'Joiners', color: 'var(--success)' }]} /><FlowChart joiners={head.joiners} labels={head.monLabels} /><p className="mb-0 mt-2 text-xs text-muted-foreground" data-testid="leavers-note">Leavers are not shown: the employee record keeps no leaving date, so a leaver count would be a guess. It arrives with the Exits screen.</p></CardContent></Card>
              </div>
              <Card><CardHeader><CardTitle>Department by grade heatmap</CardTitle><span className="text-xs text-muted-foreground">Darker means more people</span></CardHeader><CardContent><HeatMap model={heatModel(head)} /></CardContent></Card>
              <Card><CardHeader><CardTitle>Data</CardTitle><Button size="sm" variant="outline" aria-expanded={showData} aria-controls="rp-table" onClick={() => setShowData(!showData)}>{showData ? 'Hide data' : 'Show data'}</Button></CardHeader></Card>
            </>
          ) : (
            <>
              <StatCards stats={stats} vs={range?.vs} testid="report-stat" />
              {note ? <Banner tone={def.id === 'leave' ? 'gray' : 'amber'} role="status" data-testid="report-note">{note}</Banner> : null}
              {def.id === 'leave' ? <LeaveDeptPanel rows={cur} /> : null}
              {run.warnings.map((w, i) => <Banner key={i} tone="amber" role="status" data-testid="report-warning">{w}</Banner>)}
              {chart ? (
                <Card>
                  <CardHeader><CardTitle id="rp-chart-title">{chart.title}</CardTitle>{def.kind === 'period' ? <Segmented label="Chart type" attr="data-ct" value={filters.chart === 'line' ? 'line' : 'bar'} onChange={(v) => patch({ chart: v })} options={[{ value: 'bar', label: 'Bars' }, { value: 'line', label: 'Lines' }]} /> : null}</CardHeader>
                  <CardContent><LegendRow items={chart.legend} />{chart.mode === 'line' ? <SeriesLines model={chart} label={chart.title} /> : <CategoryBars model={chart} label={chart.title} />}</CardContent>
                </Card>
              ) : null}
              {top5 ? (
                <div className="grid gap-3 lg:grid-cols-2">
                  <Card><CardHeader><CardTitle>{(top5.low ? 'Lowest 5 by ' : 'Top 5 by ') + top5.label}</CardTitle></CardHeader><CardContent><CategoryBars label="Bar chart of five people" model={{ mode: 'bar', title: 'Top 5', fmt: top5.fmt, cats: top5.items.map((x) => x.label), stacked: false, series: [{ name: top5.colLabel, color: 'var(--chart-1)', vals: top5.items.map((x) => x.v) }], legend: [] }} /></CardContent></Card>
                  {mix ? <Card><CardHeader><CardTitle>People in this report, by grade</CardTitle></CardHeader><CardContent><Donut {...mix} label="Donut chart of grades" /></CardContent></Card> : null}
                </div>
              ) : null}
            </>
          )}

        {run && cur.length && (!head || showData) ? (
          <>
            {!head ? <div className="flex flex-wrap items-baseline gap-2"><b className="text-sm">Details</b><span className="text-xs text-muted-foreground">{cur.length}{cur.length === 1 ? ' row' : ' rows'}{grouped ? ', grouped by ' + (filters.group === 'grade' ? 'grade' : 'department') : ''}. Click a column heading to sort.</span></div> : null}
            <Card className="py-0" id="rp-table" data-testid="report-table">
              <Table style={{ minWidth: Math.max(tableCols.length * 80, 520) }}>
                <TableHeader><TableRow>{tableCols.map((c) => (
                  <TableHead key={c.k} data-sort={c.k} tabIndex={0} aria-sort={c.k === sortCol.k ? (sortDir > 0 ? 'ascending' : 'descending') : 'none'} className={cn('cursor-pointer select-none', alignOf(c), c.k === sortCol.k && 'text-foreground')} onClick={() => sortBy(c)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sortBy(c) } }}>{c.label}{c.k === sortCol.k ? (sortDir > 0 ? ' ▲' : ' ▼') : ''}</TableHead>))}</TableRow></TableHeader>
                <TableBody>
                  {(grouped ?? [{ n: '', rows: sorted }]).map((g) => (
                    <GroupRows key={g.n} g={g} cols={tableCols} showHead={!!grouped} />
                  ))}
                </TableBody>
                <TableFooter><TableRow>{tableCols.map((c, ci) => <TableCell key={c.k} className={alignOf(c)}>{ci === 0 ? 'Total (' + (def.roll ? cur.length + ' people' : sorted.length + (sorted.length === 1 ? ' person' : ' people')) + ')' : totalText(c, sorted)}</TableCell>)}</TableRow></TableFooter>
              </Table>
            </Card>
          </>
        ) : null}
      </div>

      {saving ? (
        <Dialog title="Save this view" onClose={() => setSaving(false)} footer={<><Button variant="outline" onClick={() => setSaving(false)}>Cancel</Button><Button data-testid="save-view-go" onClick={saveView}>Save view</Button></>}>
          <p className="mb-2.5 mt-0 text-xs text-muted-foreground">Saves the date range, filters, grouping and sort as a chip under the title. It is kept in this browser only.</p>
          <Field id="rp-vn" label="Name"><Input id="rp-vn" placeholder="For example, Late this month in Cutting" value={viewName} onChange={(e) => setViewName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveView() } }} /></Field>
        </Dialog>
      ) : null}
      {drawer ? (
        <Dialog title="Filters" drawer onClose={() => setDrawer(false)}>
          <div className="flex flex-col gap-3">{filterControls(true)}<div className="flex gap-2 pt-1"><Button variant="outline" data-testid="filters-reset" onClick={resetFilters}>Reset</Button><Button data-testid="filters-done" onClick={() => setDrawer(false)}>Show results</Button></div></div>
        </Dialog>
      ) : null}
    </div>
  )
}

function StatCards({ stats, vs, testid }: { stats: R.Stat2[]; vs?: string; testid?: string }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {stats.map((s) => <div key={s.l} data-testid={testid} className="flex flex-col gap-1 rounded-xl border bg-card p-3"><span className="text-xs text-muted-foreground">{s.l}</span><span className="text-2xl font-semibold leading-none">{CH.FMT[s.fmt](s.v)}</span><div className="text-xs"><DeltaLine stat={s} vs={vs} /></div></div>)}
    </div>
  )
}

function GroupRows({ g, cols, showHead }: { g: { n: string; rows: R.Row[] }; cols: R.Col[]; showHead: boolean }) {
  return (
    <>
      {showHead ? <TableRow className="bg-muted/60 font-semibold">{cols.map((c, ci) => <TableCell key={c.k} className={alignOf(c)}>{ci === 0 ? <><span>{g.n}</span><span className="ml-2 text-xs font-normal text-muted-foreground">{g.rows.length}{g.rows.length === 1 ? ' person' : ' people'}</span></> : totalText(c, g.rows)}</TableCell>)}</TableRow> : null}
      {g.rows.map((r) => (
        <TableRow key={r.id}>{cols.map((c) => (
          <TableCell key={c.k} className={alignOf(c)}>
            {c.t === 'person' ? <span className="flex items-center gap-2"><PAvatar name={r.name} size={24} /><b>{r.name}</b></span>
              : c.t === 'grade' ? <GradeBadge grade={r.grade} size={20} />
              : c.t === 'pill' ? <Pill tone={r[c.k]?.th}>{r[c.k]?.t}</Pill>
              : cellText(c, r[c.k])}
          </TableCell>))}</TableRow>
      ))}
    </>
  )
}
