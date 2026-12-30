import { useMemo, useState } from 'react'
import { AlertTriangle, Download, FileText, Pencil, RefreshCw, Search } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleButton } from '@/components/ui/toggle-button'
import { RateChip } from '@/components/RateChip'
import { deltaText, filterLog, MODES, nextShown, num, PRESETS, ratePath, rs } from '@/logic/courier.js'
import { cn } from '@/lib/utils'

// Courier Performance, Daily reporting: Analytics, Record Day (VIEW ONLY) and Log. js/fulfillment.js computes every number with the old tabs' own
// helpers and owns `actions`; nothing in this file reads or writes the database. Saving a day is NOT here: "Record or edit this day" opens today's
// Record Day (the only place a day is saved). Settings is not in the new look. Return-rate colours are the RATE scale (RateChip), not a status.
type Delta = { pct?: number; good?: boolean | null; isNew?: boolean } | null
type Bucket = { label: string; chart: string; days: number; dShip: number; dAmt: number; rShip: number; rAmt: number; net: number; rate: number | null; delta: Delta }
type Rank = { name: string; dShip: number; dAmt: number; rShip: number; rate: number }
export type Analytics = {
  rangeKey: string; from: string | null; to: string | null; mode: string; empty: '' | 'none' | 'range'; label: string; cmp: string; unit?: string
  tiles?: { dShip: number; dAmt: number; rShip: number; rAmt: number; net: number; rate: number; naDays: number; rateDiff: number | null; avg: number; days: number; bestVal: number; bestDate: string; dDelta: Delta; rDelta: Delta; nDelta: Delta }
  buckets?: Bucket[]; brand?: Rank[]; courier?: Rank[]
}
export type LogRow = { date: string; dayName: string; dateText: string; ds: number; da: number; rs: number; ra: number; rr: number; rec: boolean; who: string; hay: string }
type Side = { rows: { brand: string; courier: string; ship: number | null; amt: number | null }[]; totShip: number; totAmt: number }
export type Entry = { date: string; today: string; dayName: string; dateText: string; saved: boolean; who: string; d: Side; r: Side; retNA: boolean; canEdit: boolean; warn: string }
export type CourierVm = { tab: string; error: string; canExport: boolean; canEdit: boolean; page: number; today?: string; analytics?: Analytics; log?: LogRow[]; entry?: Entry }
type Actions = {
  analytics: (p: { rangeKey: string; from?: string | null; to?: string | null; mode?: string }) => Analytics
  entry: (date: string) => Entry
  recordDay: (date: string) => void; editDay: (date: string) => void; moreCharts: () => void; openTab: (t: string) => void
  exportExcel: () => void; retry: () => void
}

function Tile({ label, value, sub, testid, children }: { label: string; value: string; sub?: string; testid: string; children?: React.ReactNode }) {
  return (
    <Card size="sm" data-testid={testid} className="gap-1 py-3">
      <CardContent className="flex flex-col gap-1 px-3">
        <span className="text-sm text-muted-foreground">{label}</span>
        <span className="text-2xl font-semibold tabular-nums" data-testid={testid + '-n'}>{value}</span>
        {sub ? <span className="text-xs text-muted-foreground">{sub}</span> : null}
        {children}
      </CardContent>
    </Card>
  )
}
function DeltaBit({ d }: { d: Delta }) {
  if (!d) return null
  const cls = d.isNew || d.good === null ? 'text-muted-foreground' : d.good ? 'text-success-soft-foreground' : 'text-destructive-soft-foreground'
  return <span className={cn('text-xs font-medium', cls)} data-testid="delta">{deltaText(d)}</span>
}
function Empty({ testid, title, children }: { testid: string; title: string; children?: React.ReactNode }) {
  return <div role="status" data-testid={testid} className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground"><span className="font-medium text-foreground">{title}</span>{children}</div>
}

/* ---------------- Analytics ---------------- */
function RateChart({ buckets }: { buckets: Bucket[] }) {
  const pts = [...buckets].reverse()
  const { line, area, ymax } = useMemo(() => ratePath(pts.map(b => b.rate), 600, 160), [pts])
  const mid = pts[Math.floor((pts.length - 1) / 2)]
  return (
    <div data-testid="rate-chart" role="img" aria-label={'Return rate over time, ' + pts.length + ' points, highest axis ' + ymax + ' percent'}>
      <div className="flex gap-2">
        <div className="flex h-40 flex-col justify-between text-xs text-muted-foreground tabular-nums" aria-hidden="true"><span>{ymax}%</span><span>{ymax / 2}%</span><span>0%</span></div>
        <svg viewBox="0 0 600 160" preserveAspectRatio="none" className="h-40 min-w-0 flex-1 overflow-visible" aria-hidden="true">
          <line x1="0" y1="0" x2="600" y2="0" stroke="var(--border)" vectorEffect="non-scaling-stroke" />
          <line x1="0" y1="80" x2="600" y2="80" stroke="var(--border)" vectorEffect="non-scaling-stroke" />
          <line x1="0" y1="160" x2="600" y2="160" stroke="var(--border)" vectorEffect="non-scaling-stroke" />
          <path d={area} fill="var(--brand)" opacity="0.18" />
          <path d={line} fill="none" stroke="var(--brand)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
      <div className="mt-1 flex justify-between ps-8 text-xs text-muted-foreground" aria-hidden="true"><span>{pts[0].chart}</span><span>{mid.chart}</span><span>{pts[pts.length - 1].chart}</span></div>
    </div>
  )
}

function AnalyticsView({ vm, a }: { vm: CourierVm; a: Actions }) {
  const [model, setModel] = useState<Analytics>(vm.analytics as Analytics)
  const [from, setFrom] = useState(model.from || '')
  const [to, setTo] = useState(model.to || '')
  const [bad, setBad] = useState('')
  const [shown, setShown] = useState(vm.page)
  const run = (p: { rangeKey: string; from?: string | null; to?: string | null; mode?: string }) => { setModel(a.analytics(p)); setShown(vm.page) }
  const t = model.tiles
  const applyCustom = () => {
    if (!from || !to) { setBad('Pick both a From and To date.'); return }
    setBad(''); const [f, tt] = from > to ? [to, from] : [from, to]; setFrom(f); setTo(tt); run({ rangeKey: 'custom', from: f, to: tt, mode: model.mode })
  }
  return (
    <div className="flex flex-col gap-4" data-testid="cr-analytics">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground" data-testid="cr-range-label">{model.label}{model.cmp ? ' · ' + model.cmp : ''}. Return rate counts recorded days only.</p>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={model.rangeKey} onValueChange={v => run({ rangeKey: String(v), mode: model.mode, from, to })} items={PRESETS.map(([k, l]) => ({ value: k, label: l }))}>
            <SelectTrigger className="h-9 sm:w-44" aria-label="Date range" data-testid="cr-range"><SelectValue /></SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>{PRESETS.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
          </Select>
          {vm.canExport ? <Button size="sm" variant="outline" className="h-9" data-testid="cr-export" onClick={a.exportExcel}><Download aria-hidden />Excel</Button> : null}
        </div>
      </div>
      {model.rangeKey === 'custom' ? (
        <div className="flex flex-wrap items-end gap-2" data-testid="cr-custom">
          <label className="flex flex-col gap-1 text-sm">From<Input type="date" className="h-9 w-40" max={vm.today} value={from} onChange={e => setFrom(e.target.value)} aria-label="From date" /></label>
          <label className="flex flex-col gap-1 text-sm">To<Input type="date" className="h-9 w-40" max={vm.today} value={to} onChange={e => setTo(e.target.value)} aria-label="To date" /></label>
          <Button size="sm" variant="outline" className="h-9" onClick={applyCustom}>Apply range</Button>
          {bad ? <span role="alert" className="text-sm text-destructive-soft-foreground">{bad}</span> : null}
        </div>
      ) : null}
      {model.empty === 'none' ? (
        <Empty testid="cr-none" title="No daily reports yet."><Button size="sm" variant="outline" onClick={() => a.openTab('entry')}>Record the first day</Button></Empty>
      ) : model.empty === 'range' ? (
        <Empty testid="cr-norange" title="No reports in this date range."><Button size="sm" variant="outline" onClick={() => run({ rangeKey: '30d' })}>Show the last 30 days</Button></Empty>
      ) : t ? (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-6" data-testid="cr-tiles">
            <Tile testid="cr-t-dispatched" label="Dispatched" value={num(t.dShip)} sub={rs(t.dAmt) + ' value'}><DeltaBit d={t.dDelta} /></Tile>
            <Tile testid="cr-t-returned" label="Returned" value={num(t.rShip)} sub={rs(t.rAmt) + ' value'}><DeltaBit d={t.rDelta} /></Tile>
            <Tile testid="cr-t-net" label="Net value" value={rs(t.net)} sub="after returns"><DeltaBit d={t.nDelta} /></Tile>
            <Tile testid="cr-t-rate" label="Return rate" value={t.rate.toFixed(1) + '%'} sub={t.naDays ? t.naDays + (t.naDays === 1 ? ' day' : ' days') + ' not recorded' : t.rateDiff != null ? (t.rateDiff >= 0 ? '+' : '') + t.rateDiff.toFixed(1) + 'pp vs prev' : 'returns ÷ dispatched'}><span><RateChip pct={t.rate} text={t.rate.toFixed(1) + '%'} /></span></Tile>
            <Tile testid="cr-t-avg" label="Avg per day" value={num(t.avg)} sub={t.days + (t.days === 1 ? ' day' : ' days') + ' recorded'} />
            <Tile testid="cr-t-best" label="Best day" value={num(t.bestVal)} sub={t.bestDate || '-'} />
          </div>
          <Card size="sm">
            <CardHeader><CardTitle className="text-lg">Return rate over time</CardTitle><CardDescription>Percent of dispatched shipments, recorded days only</CardDescription></CardHeader>
            <CardContent>{(model.buckets as Bucket[]).length > 1 ? <RateChart buckets={model.buckets as Bucket[]} /> : <p className="text-sm text-muted-foreground" data-testid="cr-chart-few">Need at least 2 points to draw the chart.</p>}</CardContent>
          </Card>
          <Card size="sm" data-testid="cr-breakdown">
            <CardHeader>
              <CardTitle className="text-lg">{MODES.find(m => m[0] === model.mode)?.[1]} breakdown</CardTitle>
              <CardDescription>{model.unit}, newest first</CardDescription>
              <div className="flex flex-wrap gap-2 pt-1" role="group" aria-label="Breakdown by">
                {MODES.map(([k, l]) => <ToggleButton key={k} size="sm" className="h-9" pressed={model.mode === k} data-mode={k} onClick={() => run({ rangeKey: model.rangeKey, from, to, mode: k })}>{l}</ToggleButton>)}
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <Table>
                <TableHeader><TableRow><TableHead>{model.mode === 'daily' ? 'Date' : model.mode === 'weekly' ? 'Week of' : 'Month'}</TableHead><TableHead className="text-right">Days</TableHead><TableHead className="text-right">Dispatched</TableHead><TableHead className="text-right">Returned</TableHead><TableHead className="text-right">Net</TableHead><TableHead>Return rate</TableHead><TableHead className="text-right">vs prev</TableHead></TableRow></TableHeader>
                <TableBody>
                  {(model.buckets as Bucket[]).slice(0, shown).map((b, i) => (
                    <TableRow key={i} data-testid="cr-bucket">
                      <TableCell className="font-medium whitespace-nowrap">{b.label}</TableCell><TableCell className="text-right">{b.days}</TableCell>
                      <TableCell className="text-right">{num(b.dShip)}</TableCell><TableCell className="text-right">{b.rate == null ? 'n/a' : num(b.rShip)}</TableCell>
                      <TableCell className="text-right whitespace-nowrap">{rs(b.net)}</TableCell>
                      <TableCell>{b.rate == null ? <span className="text-muted-foreground">Not recorded</span> : <RateChip pct={b.rate} text={b.rate + '%'} />}</TableCell>
                      <TableCell className="text-right"><DeltaBit d={b.delta} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {(model.buckets as Bucket[]).length > shown ? <div className="flex items-center justify-between text-sm"><span data-testid="cr-bshowing">Showing {shown} of {(model.buckets as Bucket[]).length}</span><Button size="sm" variant="outline" className="h-9" data-testid="cr-bmore" onClick={() => setShown(s => nextShown(s, (model.buckets as Bucket[]).length, vm.page))}>Show more</Button></div> : null}
            </CardContent>
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <RankCard title="By brand" rows={model.brand as Rank[]} testid="cr-brand" />
            <RankCard title="By courier" rows={model.courier as Rank[]} testid="cr-courier" />
          </div>
          <p className="text-sm text-muted-foreground">Weekday pattern, the dispatch calendar, the net revenue build-up and the courier trend are on today's screen. <Button variant="link" className="h-auto p-0" data-testid="cr-more-charts" onClick={a.moreCharts}>Open today's Analytics</Button></p>
        </>
      ) : null}
    </div>
  )
}
function RankCard({ title, rows, testid }: { title: string; rows: Rank[]; testid: string }) {
  return (
    <Card size="sm" data-testid={testid}>
      <CardHeader><CardTitle className="text-lg">{title}</CardTitle><CardDescription>Dispatched, returned and return rate</CardDescription></CardHeader>
      <CardContent>
        <Table>
          <TableHeader><TableRow><TableHead>{title.replace('By ', '')}</TableHead><TableHead className="text-right">Dispatched</TableHead><TableHead className="text-right">Value</TableHead><TableHead className="text-right">Returned</TableHead><TableHead>Rate</TableHead></TableRow></TableHeader>
          <TableBody>
            {rows.map(r => <TableRow key={r.name} data-testid={testid + '-row'}><TableCell className="font-medium">{r.name}</TableCell><TableCell className="text-right">{num(r.dShip)}</TableCell><TableCell className="text-right whitespace-nowrap">{rs(r.dAmt)}</TableCell><TableCell className="text-right">{num(r.rShip)}</TableCell><TableCell><RateChip pct={r.rate} text={r.rate + '%'} /></TableCell></TableRow>)}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

/* ---------------- Record Day (view only) ---------------- */
function SideTable({ title, side, testid }: { title: string; side: Side; testid: string }) {
  return (
    <Card size="sm" data-testid={testid}>
      <CardHeader><CardTitle className="text-lg">{title}</CardTitle></CardHeader>
      <CardContent>
        <Table>
          <TableHeader><TableRow><TableHead>Brand</TableHead><TableHead>Courier</TableHead><TableHead className="text-right">Ships</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
          <TableBody>
            {side.rows.map((r, i) => <TableRow key={i} data-testid={testid + '-row'}><TableCell className="font-medium whitespace-normal">{r.brand}</TableCell><TableCell className="whitespace-normal">{r.courier}</TableCell><TableCell className="text-right tabular-nums">{r.ship == null ? '-' : num(r.ship)}</TableCell><TableCell className="text-right tabular-nums whitespace-nowrap">{r.amt == null ? '-' : num(r.amt)}</TableCell></TableRow>)}
            <TableRow className="bg-muted/50 font-semibold"><TableCell colSpan={2}>Grand total</TableCell><TableCell className="text-right tabular-nums" data-testid={testid + '-ship'}>{num(side.totShip)}</TableCell><TableCell className="text-right tabular-nums whitespace-nowrap" data-testid={testid + '-amt'}>{rs(side.totAmt)}</TableCell></TableRow>
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
function EntryView({ vm, a }: { vm: CourierVm; a: Actions }) {
  const [e, setE] = useState<Entry>(vm.entry as Entry)
  return (
    <div className="flex flex-col gap-4" data-testid="cr-entry">
      <Alert data-testid="cr-viewonly"><FileText aria-hidden /><AlertTitle>View only</AlertTitle><AlertDescription>Saving a day stays on today's Record Day, so nothing here can change a saved day.</AlertDescription></Alert>
      {e.warn ? <p className="text-sm text-warning-soft-foreground" role="status">Row settings: {e.warn}. Open Settings to check.</p> : null}
      <Card size="sm">
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <label className="flex flex-col gap-1 text-sm font-medium">Report date<Input type="date" className="h-9 w-44" value={e.date} max={e.today} onChange={ev => { if (ev.target.value) setE(a.entry(ev.target.value)) }} data-testid="cr-date" /></label>
          <div className="text-sm" data-testid="cr-daystate"><b>{e.dayName}, {e.dateText}</b> · {e.saved ? 'recorded' + (e.who ? ' by ' + e.who : '') : 'not recorded yet'}{e.retNA ? ' · returns not recorded for this day' : ''}</div>
          {e.canEdit ? <Button className="sm:ms-auto" data-testid="cr-record" onClick={() => a.recordDay(e.date)}><Pencil aria-hidden />{e.saved ? 'Edit this day' : 'Record this day'}</Button> : null}
        </CardContent>
      </Card>
      <SideTable title="Dispatched" side={e.d} testid="cr-disp" />
      <SideTable title="Returns" side={e.r} testid="cr-ret" />
    </div>
  )
}

/* ---------------- Log ---------------- */
function LogView({ vm, a }: { vm: CourierVm; a: Actions }) {
  const rows = vm.log as LogRow[]
  const [q, setQ] = useState('')
  const [shown, setShown] = useState(vm.page)
  const list = filterLog(rows, q)
  const part = list.slice(0, shown)
  if (!rows.length) return <Empty testid="cr-log-none" title="No days recorded yet."><Button size="sm" variant="outline" onClick={() => a.openTab('entry')}>Record the first day</Button></Empty>
  return (
    <Card data-testid="cr-log">
      <CardHeader><CardTitle className="text-lg">Log</CardTitle><CardDescription data-testid="cr-log-sub">{rows.length} recorded days, newest first</CardDescription></CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative max-w-xs flex-1"><Search aria-hidden="true" className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input type="search" className="h-9 ps-8" aria-label="Search date, day or person" placeholder="Search date, day or person" value={q} onChange={ev => { setQ(ev.target.value); setShown(vm.page) }} data-testid="cr-log-search" /></div>
          {vm.canExport ? <Button size="sm" variant="outline" className="h-9 sm:ms-auto" onClick={a.exportExcel}><Download aria-hidden />Export Excel</Button> : null}
        </div>
        {list.length === 0 ? <Empty testid="cr-log-nomatch" title="No days match your search."><Button size="sm" variant="outline" onClick={() => setQ('')}>Clear search</Button></Empty> : (
          <>
            <Table>
              <TableHeader><TableRow><TableHead>Date</TableHead><TableHead className="text-right">Dispatched</TableHead><TableHead className="text-right">Returned</TableHead><TableHead>Return rate</TableHead><TableHead>Entered by</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
              <TableBody>
                {part.map((r: LogRow) => (
                  <TableRow key={r.date} data-testid="cr-log-row" data-date={r.date}>
                    <TableCell className="font-medium whitespace-nowrap">{r.dayName}, {r.dateText}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(r.ds)}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.rec ? num(r.rs) : 'n/a'}</TableCell>
                    <TableCell>{r.rec ? <RateChip pct={r.rr} text={r.rr + '%'} /> : <span className="text-muted-foreground">Not recorded</span>}</TableCell>
                    <TableCell>{r.who}</TableCell>
                    <TableCell>{vm.canEdit ? <Button size="sm" variant="outline" className="h-9" aria-label={'Edit ' + r.dateText} data-testid="cr-log-edit" onClick={() => a.editDay(r.date)}><Pencil aria-hidden />Edit</Button> : null}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm" data-testid="cr-log-pager">
              <span data-testid="cr-log-showing">Showing {part.length} of {list.length}{q ? ' matching' : ' days'}</span>
              {part.length < list.length ? <Button size="sm" variant="outline" className="h-9" data-testid="cr-log-more" onClick={() => setShown(s => nextShown(s, list.length, vm.page))}>Show {Math.min(vm.page, list.length - part.length)} more</Button> : null}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}

export default function CourierReports({ vm, actions }: { vm: CourierVm; actions: Actions }) {
  return (
    <div data-testid="kit-courier" className="flex flex-col gap-4 pb-32 text-foreground sm:pb-24">
      {vm.error ? (
        <Alert variant="destructive" data-testid="cr-error"><AlertTriangle aria-hidden /><AlertTitle>The daily reports could not be read</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-2">({vm.error}). This is not an empty list. Try again in a moment.<Button size="sm" variant="outline" className="text-foreground" onClick={actions.retry}><RefreshCw aria-hidden />Try again</Button></AlertDescription></Alert>
      ) : vm.tab === 'analytics' ? <AnalyticsView vm={vm} a={actions} /> : vm.tab === 'log' ? <LogView vm={vm} a={actions} /> : <EntryView vm={vm} a={actions} />}
    </div>
  )
}
