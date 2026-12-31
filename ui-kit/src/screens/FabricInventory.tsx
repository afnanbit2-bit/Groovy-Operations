import { useEffect, useMemo, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, Ban, Check, ChevronDown, ChevronRight, CircleX, Download, Pencil, Printer, RefreshCw, Search, Trash2, TriangleAlert, Undo2, Bookmark, Unlock } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleButton } from '@/components/ui/toggle-button'
import {
  actionMeta, amounts, cutGroups, FAB_PART, fabricVendors, levelKey, levelPct, LOG_ACTIONS, LOG_CAP, LOG_PART, logDays, logDetail, logView,
  nextShown, PERIODS, report, rowCount, series, stockGroups, stockTotals, unitNorm, vendorMap,
} from '@/logic/fabric.js'

// The Fabric Inventory reads (Stock, Reports, Log): a read-only VIEW. js/fabric.js reads everything (the same loads, the same stock-level rule
// _fabAlertLevel, the same used-per-PO table) and hands this screen plain data; src/logic/fabric.js filters, groups, counts and cuts the lists.
// Nothing in this file writes. Every button calls the function today's button calls (actions.*). The stock drill (rolls, alert levels, correct,
// delete) stays today's page: "Open" shows it, its Back button brings this screen back. The page head and the tab bar are today's.
export type Roll = { w: number; sup: string }
export type Stock = { id: string; fabType: string; gsm: number; color: string; unit: string; unitN: string; totalWeight: number; rollsCount: number; reservedWeight: number; reservedCount: number; level: string; t1: number; partialRolls: number; partial: boolean; rolls: Roll[] }
export type Mov = { id: string; ts: number; subtype: string; type: string; unit: string; qty: number; codes: string[]; by: string; note: string; fabType: string; gsm: number; color: string; partials: { rollCode: string; usedWeight: number; weightAfter: number; weightBefore: number }[]; po: string }
type LoadErr = { why: string; message: string } | null
export type FabVm = {
  view: 'stock' | 'reports' | 'log'
  loading: boolean
  readOnly: boolean
  stocks: Stock[]
  movs: Mov[]
  used: { po: string; unit: string; issued: number; used: number; returned: number; usedPct: number }[]
  relabel: { stockId: string; rollCode: string; fabric: string; weight: number; was: number; unit: string }[]
  invError: LoadErr
  movError: LoadErr
  rcptError: LoadErr
  initial: { view: string; filter: string; cat: string; q: string; period: string; date: string; action: string; lq: string; today: string }
  now: number
}
type Actions = {
  open: (id: string) => void
  issue: (id: string) => void
  reprint: (id: string, code: string) => void
  exportStock: () => void
  exportMovements: () => void
  exportUsed: () => void
  printReport: () => void
  remember: (st: Record<string, string>) => void
  openOld: () => void
  retry: () => Promise<void>
}

/* Stock level: today's five colours (green OK, amber Low, orange Very low, red Critical, grey Out of stock) with an icon and a word. NOT a status (cleared / pending / uncleared). */
const LV: Record<string, { Icon: typeof Check; cls: string; bar: string }> = {
  ok: { Icon: Check, cls: 'bg-success-soft text-success-soft-foreground', bar: 'bg-success' },
  low: { Icon: TriangleAlert, cls: 'bg-warning-soft text-warning-soft-foreground', bar: 'bg-warning' },
  verylow: { Icon: TriangleAlert, cls: 'bg-orange-100 text-orange-950 dark:bg-orange-950 dark:text-orange-100', bar: 'bg-orange-500' },
  critical: { Icon: CircleX, cls: 'bg-destructive-soft text-destructive-soft-foreground', bar: 'bg-destructive' },
  out: { Icon: Ban, cls: 'bg-muted text-foreground', bar: 'bg-muted-foreground' },
}
function StockLevel({ label }: { label: string }) {
  const k = levelKey(label), { Icon, cls } = LV[k]
  return <Badge variant="outline" data-level={k} aria-label={'Stock level: ' + label} className={'h-auto gap-1 border-transparent py-0.5 ' + cls}><Icon aria-hidden className="size-3" />{label}</Badge>
}
function LevelBar({ s }: { s: Stock }) {
  const pct = levelPct(s), k = levelKey(s.level)
  return <div aria-hidden className="mt-1 h-1.5 w-20 overflow-hidden rounded-full bg-muted"><div className={'h-full rounded-full ' + LV[k].bar} style={{ width: pct.toFixed(0) + '%' }} /></div>
}

function usePhone() {
  const q = '(max-width: 639px)'
  const [p, setP] = useState(() => (typeof matchMedia === 'function' ? matchMedia(q).matches : false))
  useEffect(() => {
    if (typeof matchMedia !== 'function') return
    const m = matchMedia(q)
    const f = () => setP(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return p
}
const num = (n: number, d = 2) => (n || 0).toFixed(d)
const fmtDT = (ts: number) => new Date(ts).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' })
const fmtTime = (ts: number) => new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
const fabName = (s: { fabType: string; gsm: number; color: string }) => `${s.fabType || '\u2014'} ${s.gsm || 0}g ${s.color || ''}`.trim()

function Empty({ title, children, testid }: { title: string; children?: React.ReactNode; testid: string }) {
  return <div role="status" data-testid={testid} className="flex flex-col items-center gap-2 py-6 text-center text-sm text-muted-foreground"><span className="font-medium text-foreground">{title}</span>{children}</div>
}
function ErrorBox({ title, err, onRetry, busy, testid }: { title: string; err: NonNullable<LoadErr>; onRetry: () => void; busy: boolean; testid: string }) {
  return (
    <Alert variant="destructive" data-testid={testid}>
      <TriangleAlert aria-hidden />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        <span>{err.why}</span>
        <span className="text-xs">{err.message}</span>
        <Button size="sm" variant="outline" disabled={busy} onClick={onRetry} data-testid={testid + '-retry'}><RefreshCw aria-hidden className={busy ? 'animate-spin' : ''} />{busy ? 'Loading' : 'Retry'}</Button>
      </AlertDescription>
    </Alert>
  )
}
function Tile({ label, value, sub, testid }: { label: string; value: React.ReactNode; sub?: React.ReactNode; testid: string }) {
  return (
    <Card size="sm"><CardHeader><CardDescription>{label}</CardDescription><CardTitle className="text-2xl font-semibold tabular-nums" data-testid={testid}>{value}</CardTitle>{sub ? <div className="text-xs text-muted-foreground">{sub}</div> : null}</CardHeader></Card>
  )
}
/** Rows in parts: the first `size`, then "Show N more" (long lists are never drawn all at once). */
function usePart<T>(list: T[], size: number) {
  const [shown, setShown] = useState(size)
  return { rows: list.slice(0, shown), shown: Math.min(shown, list.length), more: () => setShown(s => nextShown(s, list.length, size)), left: Math.max(0, list.length - shown), reset: () => setShown(size) }
}
function MoreBar({ shown, total, left, size, onMore, testid }: { shown: number; total: number; left: number; size: number; onMore: () => void; testid: string }) {
  if (total <= size) return null
  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
      <span data-testid={testid + '-count'}>Showing {shown} of {total}</span>
      {left > 0 ? <Button size="sm" variant="outline" className="h-9" data-testid={testid + '-more'} onClick={onMore}>Show {Math.min(size, left)} more</Button> : null}
    </div>
  )
}

// ───────────────────────── Stock ─────────────────────────
function Chart({ movs, now }: { movs: Mov[]; now: number }) {
  const hasKg = useMemo(() => movs.some(m => unitNorm(m.unit) === 'kg' && (m.subtype === 'issue' || m.subtype === 'return_in')), [movs])
  const hasM = useMemo(() => movs.some(m => unitNorm(m.unit) === 'm' && (m.subtype === 'issue' || m.subtype === 'return_in')), [movs])
  const [days, setDays] = useState(30)
  const [unit, setUnit] = useState<string>(hasKg || !hasM ? 'kg' : 'm')
  const ser = useMemo(() => series(movs, days, unit, now), [movs, days, unit, now])
  const max = Math.max(1, ...ser.buckets.map(b => Math.max(b.issued, b.returned)))
  const per = ser.weekly ? 'week' : 'day'
  return (
    <Card size="sm" data-testid="fab-chart">
      <CardHeader>
        <CardTitle className="text-sm">Issued vs returned</CardTitle>
        <CardDescription>{unit === 'm' ? 'Metres' : 'Kilos'} per {per}, fabric issued to the factory and fabric that came back into stock</CardDescription>
        <div className="mt-1 flex flex-wrap gap-2">
          <div role="group" aria-label="Period" className="flex gap-2">{[7, 30, 90].map(d => <ToggleButton key={d} size="sm" className="h-9" pressed={days === d} data-days={d} onClick={() => setDays(d)}>{d} days</ToggleButton>)}</div>
          {hasKg && hasM ? <div role="group" aria-label="Unit" className="flex gap-2">{[['kg', 'Kilos'], ['m', 'Metres']].map(([u, l]) => <ToggleButton key={u} size="sm" className="h-9" pressed={unit === u} data-unit={u} onClick={() => setUnit(u)}>{l}</ToggleButton>)}</div> : null}
        </div>
      </CardHeader>
      <CardContent>
        {ser.issued === 0 && ser.returned === 0 ? <Empty testid="fab-chart-empty" title="Nothing issued or returned in this period" /> : (
          <>
            <div role="img" aria-label={`Issued ${num(ser.issued, 1)} ${unit} and returned ${num(ser.returned, 1)} ${unit} in the last ${days} days`} className="flex h-36 items-end gap-px sm:gap-1" data-testid="fab-chart-bars">
              {ser.buckets.map((b, i) => (
                <div key={i} className="flex h-full min-w-0 flex-1 items-end justify-center gap-px">
                  <div className="w-full max-w-3 rounded-t-sm bg-primary" style={{ height: (b.issued / max * 100) + '%' }} />
                  <div className="w-full max-w-3 rounded-t-sm bg-muted-foreground" style={{ height: (b.returned / max * 100) + '%' }} />
                </div>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" data-testid="fab-chart-legend">
              <span className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm bg-primary" />Issued <b className="text-foreground tabular-nums">{num(ser.issued, 1)} {unit}</b></span>
              <span className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm bg-muted-foreground" />Returned to stock <b className="text-foreground tabular-nums">{num(ser.returned, 1)} {unit}</b></span>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}

function StockRow({ s, vendors, actions, readOnly, showVendor }: { s: Stock; vendors?: string[]; actions: Actions; readOnly: boolean; showVendor: boolean }) {
  const empty = !(s.totalWeight > 0)
  return (
    <TableRow data-testid="fab-row" data-id={s.id} data-level={levelKey(s.level)} className={empty ? 'opacity-80' : ''}>
      <TableCell className="font-medium whitespace-normal">{s.fabType || '\u2014'}</TableCell>
      <TableCell className="tabular-nums">{s.gsm || '\u2014'}</TableCell>
      <TableCell className="whitespace-normal">{s.color || '\u2014'}</TableCell>
      {showVendor ? <TableCell className="whitespace-normal"><div className="flex flex-wrap items-center gap-1">{(vendors || []).slice(0, 2).map(v => <Badge key={v} variant="secondary" className="max-w-40 truncate">{v}</Badge>)}{(vendors || []).length > 2 ? <span className="text-xs text-muted-foreground">+{(vendors || []).length - 2}</span> : null}</div></TableCell> : null}
      <TableCell className="text-end"><span className="font-semibold tabular-nums">{num(s.totalWeight)} {s.unit}</span>{s.reservedCount ? <div className="text-xs font-normal text-muted-foreground">+{num(s.reservedWeight)} reserved</div> : null}</TableCell>
      <TableCell className="text-end tabular-nums">{s.rollsCount}{s.reservedCount ? <div className="text-xs text-muted-foreground">+{s.reservedCount}</div> : null}</TableCell>
      <TableCell><StockLevel label={s.level} /><LevelBar s={s} /></TableCell>
      <TableCell className="text-end"><div className="flex justify-end gap-2"><Button size="sm" variant="outline" className="h-9" aria-label={'Open ' + fabName(s)} onClick={() => actions.open(s.id)}>Open</Button>{!readOnly ? <Button size="sm" className="h-9" aria-label={'Issue ' + fabName(s)} onClick={() => actions.issue(s.id)}>Issue<ChevronRight aria-hidden /></Button> : null}</div></TableCell>
    </TableRow>
  )
}
function StockCard({ s, vendors, actions, readOnly }: { s: Stock; vendors?: string[]; actions: Actions; readOnly: boolean }) {
  return (
    <Card size="sm" data-testid="fab-row" data-id={s.id} data-level={levelKey(s.level)}>
      <CardContent className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="text-sm font-medium">{s.fabType || '\u2014'} {s.gsm ? s.gsm + ' gsm' : ''}</div><div className="text-xs text-muted-foreground">{s.color || '\u2014'}</div></div><StockLevel label={s.level} /></div>
        <div className="flex items-end justify-between gap-2"><div><div className="text-2xl font-semibold tabular-nums">{num(s.totalWeight)} <span className="text-sm font-normal">{s.unit}</span></div>{s.reservedCount ? <div className="text-xs text-muted-foreground">+{num(s.reservedWeight)} reserved ({s.reservedCount})</div> : null}</div><div className="text-end text-sm tabular-nums">{s.rollsCount} rolls<LevelBar s={s} /></div></div>
        {vendors && vendors.length ? <div className="flex flex-wrap items-center gap-1">{vendors.slice(0, 2).map(v => <Badge key={v} variant="secondary" className="max-w-40 truncate">{v}</Badge>)}{vendors.length > 2 ? <span className="text-xs text-muted-foreground">+{vendors.length - 2}</span> : null}</div> : null}
        <div className="flex gap-2"><Button size="sm" variant="outline" className="h-9" aria-label={'Open ' + fabName(s)} onClick={() => actions.open(s.id)}>Open</Button>{!readOnly ? <Button size="sm" className="h-9" aria-label={'Issue ' + fabName(s)} onClick={() => actions.issue(s.id)}>Issue<ChevronRight aria-hidden /></Button> : null}</div>
      </CardContent>
    </Card>
  )
}

function Stock({ vm, actions }: { vm: FabVm; actions: Actions }) {
  const ini = vm.initial
  const [view, setView] = useState(ini.view === 'fabric' ? 'fabric' : 'vendor')
  const [filter, setFilter] = useState(ini.filter || 'in_stock')
  const [cat, setCat] = useState(ini.cat || 'all')
  const [q, setQ] = useState(ini.q || '')
  const [shown, setShown] = useState(FAB_PART)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState(false)
  const phone = usePhone()
  const tot = useMemo(() => stockTotals(vm.stocks), [vm.stocks])
  const cats = tot.cats
  const catNow = cat !== 'all' && !cats.includes(cat) ? 'all' : cat
  const groups = useMemo(() => stockGroups(vm.stocks, { view, filter, cat: catNow, q }), [vm.stocks, view, filter, catNow, q])
  const total = rowCount(groups)
  const part = useMemo(() => cutGroups(groups, shown), [groups, shown])
  const vendors = useMemo(() => fabricVendors(vm.stocks), [vm.stocks])
  const vendorCount = useMemo(() => vendorMap(vm.stocks).names.length, [vm.stocks])
  const flat = view === 'fabric' || filter === 'partial'
  const set = (patch: Record<string, string>, f: () => void) => { f(); setShown(FAB_PART); actions.remember(patch) }
  const retry = async () => { setBusy(true); try { await actions.retry() } finally { setBusy(false) } }
  if (vm.loading) return <Empty testid="fab-loading" title="Loading the fabric stock" />
  return (
    <div className="flex flex-col gap-4">
      {vm.invError ? <ErrorBox testid="fab-inv-error" title="Could not load the fabric stock" err={vm.invError} onRetry={retry} busy={busy} /> : null}
      {vm.rcptError ? <Alert data-testid="fab-rcpt-error"><TriangleAlert aria-hidden /><AlertTitle>Fabric receipts could not be loaded</AlertTitle><AlertDescription>Vendor names may read "Unknown" until this loads. {vm.rcptError.message}</AlertDescription></Alert> : null}
      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <Tile testid="fab-tile-stock" label="Total stock" value={<>{num(tot.totalKg, 1)} kg</>} sub={tot.totalM ? '+ ' + num(tot.totalM, 1) + ' m' : 'All fabrics'} />
        <Tile testid="fab-tile-rolls" label="Rolls" value={tot.rolls} sub={vendorCount + ' vendors \u00b7 ' + cats.length + ' categories'} />
        <Tile testid="fab-tile-alerts" label="Low or worse" value={tot.alerts} sub={tot.out ? tot.out + ' empty' : 'Below their level'} />
        <Tile testid="fab-tile-partial" label="Partly used rolls" value={tot.partialRolls || '\u2014'} sub={tot.reservedKg > 0 ? num(tot.reservedKg, 1) + ' kg reserved' : 'Nothing reserved'} />
      </div>
      {vm.relabel.length ? (
        <Card size="sm" data-testid="fab-relabel" className="bg-warning-soft text-warning-soft-foreground">
          <CardHeader><CardTitle className="flex items-center gap-2 text-sm"><TriangleAlert aria-hidden className="size-4" />{vm.relabel.length} roll{vm.relabel.length === 1 ? ' has' : 's have'} a new weight: reprint the label</CardTitle><CardDescription className="text-warning-soft-foreground">These rolls were cut for a PO, or weighed again at the count, so the weight on the label is wrong. The barcode is unchanged.</CardDescription></CardHeader>
          <CardContent>
            {vm.relabel.slice(0, 8).map(r => (
              <div key={r.stockId + r.rollCode} data-testid="fab-relabel-row" className="flex flex-wrap items-center justify-between gap-2 border-t border-border/40 py-2 text-sm">
                <span className="min-w-0"><b>{r.rollCode}</b> <span className="text-xs">{r.fabric}</span><br /><span className="text-xs"><b>{r.weight}</b> {r.unit} now, was {r.was}</span></span>
                {!vm.readOnly ? <Button size="sm" variant="outline" className="h-9 bg-card text-card-foreground" onClick={() => actions.reprint(r.stockId, r.rollCode)}><Printer aria-hidden />Reprint label</Button> : null}
              </div>
            ))}
            {vm.relabel.length > 8 ? <div className="pt-1 text-xs">+{vm.relabel.length - 8} more. Open the fabric to see every roll.</div> : null}
          </CardContent>
        </Card>
      ) : null}
      {vm.movError ? <ErrorBox testid="fab-mov-error" title="Could not load the fabric movements" err={vm.movError} onRetry={retry} busy={busy} /> : <Chart movs={vm.movs} now={vm.now} />}

      <Card size="sm"><CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          <div role="group" aria-label="Group by" className="flex gap-2">{[['vendor', 'By vendor'], ['fabric', 'By fabric']].map(([v, l]) => <ToggleButton key={v} size="sm" className="h-9" pressed={view === v} data-view={v} onClick={() => set({ view: v }, () => setView(v))}>{l}</ToggleButton>)}</div>
          <div role="group" aria-label="Filter" className="flex flex-wrap gap-2">{[['in_stock', 'In stock'], ['empty', 'Out of stock'], ['partial', 'Partial' + (tot.partialRolls ? ' (' + tot.partialRolls + ')' : '')], ['all', 'All']].map(([v, l]) => <ToggleButton key={v} size="sm" className="h-9" pressed={filter === v} data-filter={v} onClick={() => set({ filter: v }, () => setFilter(v))}>{l}</ToggleButton>)}</div>
        </div>
        <div className="relative"><Search aria-hidden className="pointer-events-none absolute start-2.5 top-2.5 size-4 text-muted-foreground" /><Input aria-label="Search fabric" placeholder="Search fabric, colour or gsm" className="h-9 ps-8" value={q} onChange={e => set({ q: e.target.value }, () => setQ(e.target.value))} data-testid="fab-search" /></div>
        {cats.length ? <div role="group" aria-label="Category" className="flex flex-wrap items-center gap-2"><span className="text-xs text-muted-foreground uppercase">Category</span>{['all', ...cats].map(c => <ToggleButton key={c} size="sm" className="h-9" pressed={catNow === c} data-cat={c} onClick={() => set({ cat: c }, () => setCat(c))}>{c === 'all' ? 'All' : c}</ToggleButton>)}</div> : null}
      </CardContent></Card>

      {!vm.stocks.length && !vm.invError ? <Card size="sm"><CardContent><Empty testid="fab-empty-all" title="No fabric in stock yet">Record arrivals in the Fabric In tab and they appear here.</Empty></CardContent></Card>
        : !total ? (
          <Card size="sm"><CardContent><Empty testid="fab-empty" title={view === 'vendor' && !flat && !Object.keys(vendors).length ? 'No vendor data yet' : 'No fabric matches this filter'}>
            <Button size="sm" variant="outline" className="h-9" onClick={() => set({ filter: 'all', cat: 'all', q: '' }, () => { setFilter('all'); setCat('all'); setQ('') })}>Clear filters</Button>
          </Empty></CardContent></Card>
        ) : (
          <>
            {part.map(g => (
              <section key={g.key || 'all'} className="flex flex-col gap-2" data-testid="fab-group" data-vendor={g.key}>
                {!flat ? (
                  <button type="button" aria-expanded={open[g.key] !== false} data-testid="fab-group-head" onClick={() => setOpen(o => ({ ...o, [g.key]: o[g.key] === false }))} className="flex min-h-10 items-center gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2 text-start">
                    {open[g.key] !== false ? <ChevronDown aria-hidden className="size-4 shrink-0" /> : <ChevronRight aria-hidden className="size-4 shrink-0" />}
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{g.label}</span><span className="block text-xs text-muted-foreground">{num(g.totalWeight, 1)} kg {'\u00b7'} {g.rollsCount} rolls {'\u00b7'} {g.items.length} fabric{g.items.length === 1 ? '' : 's'}</span></span>
                    {g.alerts ? <Badge variant="outline" className="h-auto shrink-0 gap-1 border-transparent bg-destructive-soft py-0.5 text-destructive-soft-foreground"><TriangleAlert aria-hidden className="size-3" />{g.alerts} alert{g.alerts > 1 ? 's' : ''}</Badge> : null}
                  </button>
                ) : null}
                {open[g.key] !== false ? (phone ? (
                  <div className="grid gap-2">{g.items.map(s => <StockCard key={s.id} s={s} vendors={flat ? vendors[s.id] : undefined} actions={actions} readOnly={vm.readOnly} />)}</div>
                ) : (
                  <Card size="sm"><CardContent>
                    <Table>
                      <TableHeader><TableRow><TableHead>Fabric</TableHead><TableHead>GSM</TableHead><TableHead>Colour</TableHead>{flat ? <TableHead>Vendor</TableHead> : null}<TableHead className="text-end">Stock</TableHead><TableHead className="text-end">Rolls</TableHead><TableHead>Stock level</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
                      <TableBody>{g.items.map(s => <StockRow key={s.id} s={s} vendors={vendors[s.id]} actions={actions} readOnly={vm.readOnly} showVendor={flat} />)}</TableBody>
                    </Table>
                  </CardContent></Card>
                )) : null}
              </section>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span data-testid="fab-count">Showing {Math.min(shown, total)} of {total}</span>
              {shown < total ? <Button size="sm" variant="outline" className="h-9" data-testid="fab-more" onClick={() => setShown((s: number) => nextShown(s, total, FAB_PART))}>Show {Math.min(FAB_PART, total - shown)} more</Button> : null}
            </div>
          </>
        )}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">Rolls, alert levels, correcting and deleting a fabric stay on today's page.<Button size="sm" variant="outline" className="h-9" data-testid="fab-open-old" onClick={actions.openOld}>Open today's Stock tab</Button></div>
    </div>
  )
}

// ───────────────────────── Reports ─────────────────────────
function Qty({ q }: { q: Record<string, number> }) {
  const a = amounts(q)
  return <>{(a.length ? a : [['kg', 0]] as [string, number][]).map(([u, n]) => <span key={u} className="me-2 whitespace-nowrap">{num(n, 1)} <span className="text-xs font-normal text-muted-foreground">{u}</span></span>)}</>
}
function Reports({ vm, actions }: { vm: FabVm; actions: Actions }) {
  const ini = vm.initial
  const [period, setPeriod] = useState(ini.period || 'today')
  const [date, setDate] = useState(ini.date || '')
  const r = useMemo(() => report(vm.movs, vm.stocks, vm.used, period, date, new Date(vm.now)), [vm.movs, vm.stocks, vm.used, period, date, vm.now])
  const [busy, setBusy] = useState(false)
  const po = usePart(r.poRows, FAB_PART), rets = usePart(r.rets, FAB_PART), used = usePart(r.used, FAB_PART), usr = usePart(r.userRows, FAB_PART)
  const retry = async () => { setBusy(true); try { await actions.retry() } finally { setBusy(false) } }
  const pick = (p: string) => { setPeriod(p); actions.remember({ period: p }); po.reset(); rets.reset(); usr.reset() }
  if (vm.loading) return <Empty testid="fab-loading" title="Loading the fabric reports" />
  const ev = (a: { count: number; rolls: number }) => a.count + ' event' + (a.count === 1 ? '' : 's') + ' \u00b7 ' + a.rolls + ' rolls'
  return (
    <div className="flex flex-col gap-4">
      {vm.invError ? <ErrorBox testid="fab-inv-error" title="Could not load the fabric stock" err={vm.invError} onRetry={retry} busy={busy} /> : null}
      {vm.movError ? <ErrorBox testid="fab-mov-error" title="Could not load the fabric movements" err={vm.movError} onRetry={retry} busy={busy} /> : null}
      <Card size="sm"><CardContent className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-2"><span className="text-sm font-medium">Fabric report</span><span className="text-xs text-muted-foreground" data-testid="fab-rpt-label">{r.label}</span></div>
        <div role="group" aria-label="Period" className="flex flex-wrap gap-2">{PERIODS.map(([k, l]) => <ToggleButton key={k} size="sm" className="h-9" pressed={period === k} data-period={k} onClick={() => pick(k)}>{l}</ToggleButton>)}</div>
        {period === 'custom' ? <Input type="date" aria-label="Report date" className="h-9 w-44" value={date || ini.today} onChange={e => { setDate(e.target.value); actions.remember({ date: e.target.value }) }} data-testid="fab-rpt-date" /> : null}
      </CardContent></Card>

      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <Tile testid="fab-rpt-received" label="Received" value={<Qty q={r.received.qty} />} sub={ev(r.received)} />
        <Tile testid="fab-rpt-issued" label="Issued" value={<Qty q={r.issued.qty} />} sub={ev(r.issued)} />
        <Tile testid="fab-rpt-returned" label="Returned to supplier" value={<Qty q={r.returned.qty} />} sub={ev(r.returned)} />
        <Tile testid="fab-rpt-now" label="Stock now" value={<>{num(r.now.kg, 1)} <span className="text-sm font-normal">kg</span></>} sub={r.now.fabrics + ' fabrics \u00b7 ' + r.now.rolls + ' rolls' + (r.now.crit ? ' \u00b7 ' + r.now.crit + ' critical' : '') + (r.now.low ? ' \u00b7 ' + r.now.low + ' low' : '')} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card size="sm" data-testid="fab-rpt-po" className="self-start"><CardHeader><CardTitle className="text-sm">Issued against PO</CardTitle><CardDescription>{r.label}</CardDescription></CardHeader><CardContent>
          {!r.poRows.length ? <Empty testid="fab-rpt-po-empty" title="No fabric issued in this period" /> : (
            <>
              <Table><TableHeader><TableRow><TableHead>PO</TableHead><TableHead className="text-end">Issues</TableHead><TableHead className="text-end">Rolls</TableHead><TableHead className="text-end">Qty</TableHead></TableRow></TableHeader>
                <TableBody>{po.rows.map(p => <TableRow key={p.po} data-testid="fab-rpt-po-row"><TableCell className="font-semibold">{p.po}</TableCell><TableCell className="text-end tabular-nums">{p.count}</TableCell><TableCell className="text-end tabular-nums">{p.rolls}</TableCell><TableCell className="text-end font-medium tabular-nums">{amounts(p.qty).map(([u, n]) => num(n) + ' ' + u).join(' \u00b7 ') || '0'}</TableCell></TableRow>)}</TableBody></Table>
              <MoreBar shown={po.shown} total={r.poRows.length} left={po.left} size={FAB_PART} onMore={po.more} testid="fab-rpt-po" />
            </>
          )}
        </CardContent></Card>
        <Card size="sm" data-testid="fab-rpt-users" className="self-start"><CardHeader><CardTitle className="text-sm">Activity by person</CardTitle><CardDescription>{r.label} {'\u00b7'} {r.events} events</CardDescription></CardHeader><CardContent>
          {!r.userRows.length ? <Empty testid="fab-rpt-users-empty" title="No activity in this period" /> : (
            <>
              <Table><TableHeader><TableRow><TableHead>Person</TableHead><TableHead className="text-end">Actions</TableHead></TableRow></TableHeader>
                <TableBody>{usr.rows.map(u => <TableRow key={u.u} data-testid="fab-rpt-user-row"><TableCell className="font-semibold">{u.u}</TableCell><TableCell className="text-end tabular-nums">{u.n}</TableCell></TableRow>)}</TableBody></Table>
              <MoreBar shown={usr.shown} total={r.userRows.length} left={usr.left} size={FAB_PART} onMore={usr.more} testid="fab-rpt-users" />
              <div className="mt-2 text-xs text-muted-foreground">Received {r.received.count} {'\u00b7'} Issued {r.issued.count} {'\u00b7'} Returned {r.returned.count} {'\u00b7'} Edited {r.edited.count} {'\u00b7'} Deleted {r.deleted.count}. Every event is in the Log tab with name, date and time.</div>
            </>
          )}
        </CardContent></Card>
      </div>

      <Card size="sm" data-testid="fab-rpt-rets"><CardHeader><CardTitle className="text-sm">Returned to supplier</CardTitle><CardDescription>{r.label}</CardDescription></CardHeader><CardContent>
        {!r.rets.length ? <Empty testid="fab-rpt-rets-empty" title="No supplier returns in this period" /> : (
          <>
            <Table><TableHeader><TableRow><TableHead>When</TableHead><TableHead>Fabric</TableHead><TableHead className="text-end">Rolls</TableHead><TableHead className="text-end">Qty</TableHead><TableHead>Detail</TableHead></TableRow></TableHeader>
              <TableBody>{rets.rows.map(m => <TableRow key={m.id} data-testid="fab-rpt-ret-row"><TableCell className="whitespace-nowrap">{fmtDT(m.ts)}</TableCell><TableCell className="whitespace-normal">{fabName(m)}</TableCell><TableCell className="text-end tabular-nums">{m.codes.length}</TableCell><TableCell className="text-end font-medium tabular-nums">{num(m.qty)}</TableCell><TableCell className="text-xs whitespace-normal">{m.note}</TableCell></TableRow>)}</TableBody></Table>
            <MoreBar shown={rets.shown} total={r.rets.length} left={rets.left} size={FAB_PART} onMore={rets.more} testid="fab-rpt-rets" />
          </>
        )}
      </CardContent></Card>

      <Card size="sm" data-testid="fab-rpt-used"><CardHeader><CardTitle className="text-sm">Fabric used per PO</CardTitle><CardDescription>All time. Used is what was issued, less what came back into stock. The waste of a cut is not recorded.</CardDescription></CardHeader><CardContent>
        {!r.used.length ? <Empty testid="fab-rpt-used-empty" title="No issued fabric yet" /> : (
          <>
            <Table><TableHeader><TableRow><TableHead>PO</TableHead><TableHead className="text-end">Issued</TableHead><TableHead className="text-end">Used</TableHead><TableHead className="text-end">Came back</TableHead><TableHead className="text-end">Used %</TableHead></TableRow></TableHeader>
              <TableBody>{used.rows.map(w => <TableRow key={w.po + w.unit} data-testid="fab-rpt-used-row"><TableCell className="font-semibold">{w.po}</TableCell><TableCell className="text-end tabular-nums whitespace-nowrap">{num(w.issued)} {w.unit}</TableCell><TableCell className="text-end tabular-nums">{num(w.used)}</TableCell><TableCell className="text-end tabular-nums">{num(w.returned)}</TableCell><TableCell className="text-end font-medium tabular-nums">{num(w.usedPct, 1)}%</TableCell></TableRow>)}</TableBody></Table>
            <MoreBar shown={used.shown} total={r.used.length} left={used.left} size={FAB_PART} onMore={used.more} testid="fab-rpt-used" />
          </>
        )}
      </CardContent></Card>

      <Card size="sm" data-testid="fab-rpt-exports"><CardHeader><CardTitle className="text-sm">Exports</CardTitle></CardHeader><CardContent className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" className="h-9" onClick={actions.exportStock}><Download aria-hidden />Stock on hand (Excel)</Button>
        <Button size="sm" variant="outline" className="h-9" onClick={actions.exportMovements}><Download aria-hidden />Full audit log (Excel)</Button>
        <Button size="sm" variant="outline" className="h-9" onClick={actions.exportUsed}><Download aria-hidden />Fabric used per PO (Excel)</Button>
        <Button size="sm" variant="outline" className="h-9" onClick={actions.printReport}><Printer aria-hidden />Print report (PDF)</Button>
      </CardContent></Card>
    </div>
  )
}

// ───────────────────────── Log ─────────────────────────
const ICONS: Record<string, typeof Check> = { in: ArrowDownLeft, out: ArrowUpRight, back: Undo2, reserve: Bookmark, release: Unlock, delete: Trash2, edit: Pencil, print: Printer, other: Check }
function Log({ vm, actions }: { vm: FabVm; actions: Actions }) {
  const ini = vm.initial
  const [action, setAction] = useState(ini.action || 'all')
  const [q, setQ] = useState(ini.lq || '')
  const [shown, setShown] = useState(LOG_PART)
  const [busy, setBusy] = useState(false)
  const v = useMemo(() => logView(vm.movs, { action, q }), [vm.movs, action, q])
  const part = useMemo(() => v.rows.slice(0, shown), [v.rows, shown])
  const days = useMemo(() => logDays(part, vm.now), [part, vm.now])
  const retry = async () => { setBusy(true); try { await actions.retry() } finally { setBusy(false) } }
  const set = (patch: Record<string, string>, f: () => void) => { f(); setShown(LOG_PART); actions.remember(patch) }
  if (vm.loading) return <Empty testid="fab-loading" title="Loading the fabric log" />
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">Append-only: every fabric event, with who and when. Entries cannot be edited or deleted.</p>
      <Card size="sm"><CardContent className="flex flex-col gap-3">
        <div className="relative"><Search aria-hidden className="pointer-events-none absolute start-2.5 top-2.5 size-4 text-muted-foreground" /><Input aria-label="Search the log" placeholder="Search fabric, roll, PO, person or note" className="h-9 ps-8" value={q} onChange={e => set({ lq: e.target.value }, () => setQ(e.target.value))} data-testid="fab-log-q" /></div>
        <div role="group" aria-label="Action" className="flex flex-wrap gap-2">{LOG_ACTIONS.map(([k, l]) => <ToggleButton key={k} size="sm" className="h-9" pressed={action === k} data-action={k} onClick={() => set({ action: k }, () => setAction(k))}>{l} <span className="font-normal opacity-80" data-testid={'fab-log-n-' + k}>{v.counts[k] || 0}</span></ToggleButton>)}</div>
      </CardContent></Card>
      {vm.movError ? <ErrorBox testid="fab-mov-error" title="Could not load the fabric log" err={vm.movError} onRetry={retry} busy={busy} /> : (
        <Card size="sm"><CardContent>
          {!part.length ? <Empty testid="fab-log-empty" title={vm.movs.length ? 'No matching events' : 'No fabric events yet'}>{vm.movs.length ? <Button size="sm" variant="outline" className="h-9" onClick={() => set({ action: 'all', lq: '' }, () => { setAction('all'); setQ('') })}>Clear filters</Button> : null}</Empty> : (
            <>
              <div className="pb-1 text-xs text-muted-foreground" data-testid="fab-log-total">{v.total} event{v.total === 1 ? '' : 's'}{v.total > LOG_CAP ? ' \u00b7 showing the latest ' + LOG_CAP + ' (refine with search)' : ''}</div>
              {days.map(d => (
                <section key={d.day} data-testid="fab-log-day">
                  <h3 className="border-b border-border pt-3 pb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{d.day}</h3>
                  {d.rows.map(m => {
                    const a = actionMeta(m), det = logDetail(m), Icon = ICONS[a.icon] || Check
                    return (
                      <div key={m.id} data-testid="fab-log-row" data-action={m.subtype} className="flex items-start gap-3 border-b border-border py-3 last:border-b-0">
                        <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground"><Icon className="size-4" /></span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-sm font-medium">{m.fabType || '\u2014'} {m.gsm || 0}g {m.color}</span><Badge variant="secondary">{a.label}</Badge></div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground"><span>{fmtTime(m.ts)}</span>{det.po ? <Badge variant="outline">PO {det.po}</Badge> : null}{det.supplier ? <span>from <b className="text-foreground">{det.supplier}</b></span> : null}<span>by {m.by || '\u2014'}</span></div>
                          {m.codes.length ? <div className="mt-1 font-mono text-[11px] break-all text-muted-foreground">{m.codes.slice(0, 6).join(' \u00b7 ')}{m.codes.length > 6 ? ' +' + (m.codes.length - 6) + ' more' : ''}</div> : null}
                          {m.partials.length ? <div className="mt-1 text-xs text-muted-foreground">{m.partials.map(pr => <div key={pr.rollCode}>{pr.rollCode}: {pr.usedWeight} {m.unit || 'kg'} cut {'\u00b7'} {pr.weightAfter} {m.unit || 'kg'} left in stock (was {pr.weightBefore})</div>)}</div> : null}
                          {det.extra ? <div className="mt-1 text-xs text-muted-foreground">{det.extra}</div> : null}
                        </div>
                        <div className="shrink-0 text-end"><div className="text-base font-semibold tabular-nums">{a.sign === '+' || a.sign === '\u2212' ? a.sign : ''}{num(m.qty)}</div><div className="text-xs text-muted-foreground">{m.unit || 'kg'}</div></div>
                      </div>
                    )
                  })}
                </section>
              ))}
              <MoreBar shown={Math.min(shown, v.rows.length)} total={v.rows.length} left={Math.max(0, v.rows.length - shown)} size={LOG_PART} onMore={() => setShown((s: number) => nextShown(s, v.rows.length, LOG_PART))} testid="fab-log" />
            </>
          )}
        </CardContent></Card>
      )}
    </div>
  )
}

export default function FabricInventory({ vm, actions }: { vm: FabVm; actions: Actions }) {
  return (
    <div data-testid="kit-fabric" data-view={vm.view} className="mx-auto flex max-w-6xl flex-col gap-4 p-1 pb-32 text-foreground sm:pb-24">
      {vm.view === 'stock' ? <Stock vm={vm} actions={actions} /> : vm.view === 'reports' ? <Reports vm={vm} actions={actions} /> : <Log vm={vm} actions={actions} />}
    </div>
  )
}
