import { useEffect, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Download, Eye, FileSpreadsheet, FileText, MessageCircle, RefreshCw, SlidersHorizontal, TriangleAlert } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleButton, segmentTabClass } from '@/components/ui/toggle-button'
import { StatusChip, type StatusTone } from '@/components/StatusChip'
import { useIsMobile } from '@/hooks/use-mobile'
import { cn } from '@/lib/utils'
import { ATT_PART, dayColumns, HEALTH_PART, healthHeadline, healthSplit, kindTone, nextShown, qcTone, REPORT_PART, ROWS_PART, stageBars, summaryTiles, tileTone } from '@/logic/prodops.js'

// Production Ops reads: Reports ("how did production do between these dates?") and Health ("is anything wrong today?", with today's Monitor figures under
// it). Look: the mock Ammar approved on 30 Dec 2026. A read-only VIEW: js/ph-mod-classic.js ("New look" block) reads everything with today's own models and
// hands this screen plain data; src/logic/prodops.js ranks the checks, decides tones and cuts long lists into parts. Nothing in this file writes. Every
// button calls the function today's button calls (actions.*). Status colours are the plan's N3 set: green cleared, yellow pending, red uncleared.
type Row = { id: string; fbKey: string; title: string; stage: string; stageKey: string; units: number | null; detail: string; kind: string; kindLabel: string; mark: string }
type Tile = { id: string; label: string; scope: string; state: string; value: string; sub: string; cap: string; count: number; over: boolean; warn: string; lines: { text: string; flag: string }[]; sum: number | null; sumLabel: string; rows: Row[]; links: { label: string; rows: Row[] }[] }
type Attention = { unavailable: string[] | null; rows: Row[]; held: Row[]; marked: Row[]; note: string; noStart: number; noStartText?: string; none: string; cap: string }
type QcLine = { key: string; label: string; count: number | null; lack: string; attention: boolean; rows: Row[] }
type Qc = { tol: number; lotsVoided: number; notes: { bad: boolean; text: string }[]; canRetry: boolean; lines: QcLine[] }
type Check = { id: string; label: string; hint: string; note: string; state: string; count: number | null; unavailable: string[]; read: string; items: { id: string; text: string; kind: string; fbKey: string }[] }
type Health = { loading: boolean; bad: string[]; notes: { bad: boolean; text: string }[]; checks: Check[]; total: number; anyUnavailable: boolean; read?: string }
type PosErr = { title: string; text: string; note: string }
type Cell = { t: string; bar: number | null; verdict: string; nodata: boolean }
type Section = { id: string; title: string; state: string; message: string; notes: string[]; columns: { k: string; l: string; n: boolean; bar: boolean }[]; rows: { key: string; flag: boolean; cells: Cell[]; pos: number; poRows: { fb: string; id: string; code: string; name: string; qty: string; stage: string; master: string; cutDay: string; cutUnits: string }[] | null }[]; foot: Cell[] | null; selected: string | null }
export type ProdVm = {
  view: 'reports' | 'health'
  tabs: { id: string; label: string }[]
  healthCount: number | null
  loading: boolean
  canOpenPO: boolean
  canOpenQc: boolean
  health?: Health
  posError?: PosErr | null
  hold?: Tile
  attention?: Attention
  qc?: Qc
  quality?: string
  range?: { preset: string; from: string; to: string; bad: boolean; label: string; error: string; presets: { key: string; label: string }[] }
  asOf?: string
  now?: Tile[]
  inRange?: Tile[]
  stages?: { key: string; label: string; n: number }[] | null
  stagesNote?: string
  settings?: { k: string; v: string }[]
  reports?: {
    mode: string; day: string; from: string; to: string; master: string; season: string; article: string; rangeText: string; filterText: string
    masters: { key: string; label: string }[]; seasons: { key: string; label: string }[]; sourceFailed: boolean; notices: { level: string; text: string }[]; sections: Section[]
  }
}
type Actions = {
  goTab: (id: string) => boolean
  openPO: (k: string) => boolean
  openQc: (k: string) => boolean
  openQcDept: () => boolean
  openPass: (id: string) => boolean
  refresh: () => void
  retryPos: () => void
  retryQc: () => void
  setRange: (p: string) => void
  applyRange: (f: string, t: string) => void
  healthReload: () => void
  rptMode: (m: string) => void
  rptStep: (d: number) => void
  rptFilter: (k: string, v: string) => void
  rptReload: () => void
  rptRetry: () => void
  rptSelect: (s: string, k: string) => void
  rptOpenPo: (fb: string) => void
  rptXlsx: () => unknown
  rptPdf: () => unknown
  rptWa: () => unknown
}

const fmt = (n: number | null) => (n === null || n === undefined ? '\u2014' : Math.round(n).toLocaleString('en-US'))

function Empty({ title, children, testid }: { title: string; children?: ReactNode; testid: string }) {
  return <div role="status" data-testid={testid} className="flex flex-col items-center gap-2 py-6 text-center text-sm text-muted-foreground"><span className="font-medium text-foreground">{title}</span>{children}</div>
}
function ErrorBox({ title, text, note, onRetry, testid }: { title: string; text: string; note?: string; onRetry?: () => void; testid: string }) {
  const [busy, setBusy] = useState(false)
  useEffect(() => { setBusy(false) }, [title, text])
  return (
    <Alert variant="destructive" data-testid={testid}>
      <TriangleAlert aria-hidden />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        <span>{text}</span>
        {note ? <span className="text-xs">{note}</span> : null}
        {onRetry ? <Button variant="outline" className="h-10" disabled={busy} data-testid={testid + '-retry'} onClick={() => { setBusy(true); onRetry() }}><RefreshCw aria-hidden className={busy ? 'animate-spin' : ''} />{busy ? 'Loading' : 'Retry'}</Button> : null}
      </AlertDescription>
    </Alert>
  )
}
function MoreBar({ shown, total, left, size, onMore, testid }: { shown: number; total: number; left: number; size: number; onMore: () => void; testid: string }) {
  if (total <= size && !left) return null
  return (
    <div className="flex items-center justify-between gap-2 pt-2 text-xs text-muted-foreground" data-testid={testid + '-more'}>
      <span>Showing {shown} of {total}</span>
      {left > 0 ? <Button variant="outline" className="h-10" onClick={onMore} data-testid={testid + '-more-btn'}>Show {Math.min(size, left)} more</Button> : null}
    </div>
  )
}
/** Rows in parts: the first `size`, then "Show N more" (long lists are never drawn all at once). */
function usePart<T>(list: T[], size: number) {
  const [shown, setShown] = useState(size)
  return { rows: list.slice(0, shown), shown: Math.min(shown, list.length), more: () => setShown(s => nextShown(s, list.length, size)), left: Math.max(0, list.length - shown) }
}

/** A list behind a number: from the side on a desk, from the bottom on a phone. */
function ListSheet({ open, onClose, title, sub, testid, children }: { open: boolean; onClose: () => void; title: string; sub: ReactNode; testid: string; children: ReactNode }) {
  const phone = useIsMobile()
  return (
    <Sheet open={open} onOpenChange={o => { if (!o) onClose() }}>
      <SheetContent side={phone ? 'bottom' : 'right'} data-testid={testid} className={cn('gap-0', phone ? 'max-h-[85%] rounded-t-xl' : 'w-[min(40rem,100%)] sm:max-w-none')}>
        <SheetHeader className="pe-14"><SheetTitle>{title}</SheetTitle><SheetDescription>{sub}</SheetDescription></SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6">{children}</div>
      </SheetContent>
    </Sheet>
  )
}

/* ───────────── the frame: view chip and the two views ───────────── */
function Frame({ vm, actions, children }: { vm: ProdVm; actions: Actions; children: ReactNode }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <nav aria-label="Production Ops views" data-testid="po-strip" className="flex w-full gap-1 rounded-lg bg-muted p-1 sm:w-fit">
          {vm.tabs.map(t => {
            const sel = t.id === vm.view
            return (
              <button key={t.id} type="button" data-view={t.id} aria-current={sel ? 'page' : undefined} className={segmentTabClass(sel) + ' px-4 sm:px-5'} onClick={() => { if (!sel) actions.goTab(t.id) }}>
                {t.label}{t.id === 'health' && vm.healthCount ? <Badge className="ms-1.5 border-border bg-background text-foreground" data-testid="po-health-count"><span className="sr-only">checks to look at: </span>{vm.healthCount}</Badge> : null}
              </button>
            )
          })}
        </nav>
        <Badge variant="outline" className="h-auto gap-1 py-1"><Eye aria-hidden className="size-3.5" />View only</Badge>
      </div>
      {children}
    </>
  )
}

/* ───────────── PO rows behind a number ───────────── */
function RowChip({ r }: { r: Row }) {
  if (!r.kind) return null
  return <StatusChip tone={kindTone(r.kind) as StatusTone} label={r.kindLabel.replace(/^[^A-Za-z0-9]+\s*/, '')} />
}
function PoRows({ rows, actions, vm, qc, testid }: { rows: Row[]; actions: Actions; vm: ProdVm; qc?: boolean; testid: string }) {
  const part = usePart(rows, ROWS_PART)
  if (!rows.length) return <Empty testid={testid + '-empty'} title="No POs behind this number" />
  return (
    <div>
      <ul className="flex flex-col" data-testid={testid}>
        {part.rows.map(r => (
          <li key={r.fbKey + r.id + r.detail} data-testid="po-row" data-po={r.id} className="flex flex-col gap-1 border-b border-border py-2.5 last:border-b-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-semibold">{r.id}</span><RowChip r={r} /><Badge variant="secondary">{r.stage}</Badge><span className="text-xs text-muted-foreground tabular-nums">{r.units === null ? 'no quantity' : fmt(r.units) + ' pcs'}</span></div>
            {r.title ? <div className="text-sm">{r.title}</div> : null}
            {r.detail ? <div className="text-xs text-muted-foreground">{r.detail}</div> : null}
            {r.mark ? <div className="text-xs text-muted-foreground" data-testid="po-mark">{r.mark}</div> : null}
            {qc ? (vm.canOpenQc ? <Button variant="outline" className="h-10 self-start" data-act="open-qc" onClick={() => actions.openQc(r.fbKey)}>Open {r.id} in QC Department</Button> : null)
              : (vm.canOpenPO ? <Button variant="outline" className="h-10 self-start" data-act="open-po" onClick={() => actions.openPO(r.fbKey)}>Open {r.id}</Button> : null)}
          </li>
        ))}
      </ul>
      <MoreBar shown={part.shown} total={rows.length} left={part.left} size={ROWS_PART} onMore={part.more} testid={testid} />
    </div>
  )
}

/* ───────────── tiles: a number, and the POs behind it ───────────── */
const TILE_BOX = 'flex min-h-24 w-full min-w-0 flex-col items-start gap-0.5 rounded-lg border border-border bg-card p-3 text-start'
function Tiles({ tiles, vm, actions, scope, three }: { tiles: Tile[]; vm: ProdVm; actions: Actions; scope: string; three?: boolean }) {
  const [sel, setSel] = useState<string | null>(null)
  const [link, setLink] = useState<number | null>(null)
  const cur = tiles.find(t => t.id === sel) || null
  const rows = cur ? (link !== null && cur.links[link] ? cur.links[link].rows : cur.rows) : []
  return (
    <>
      <div className={cn('grid gap-2 sm:gap-3', three ? 'grid-cols-3' : 'grid-cols-2 lg:grid-cols-3')} data-testid={'po-tiles-' + scope}>
        {tiles.map(t => {
          const tone = tileTone(t) as StatusTone | null
          const body = <><TileBody t={t} tone={tone} />{t.warn ? <span role="alert" className="text-xs font-medium text-destructive-soft-foreground">{t.warn}</span> : null}</>
          const data = { 'data-testid': 'po-tile', 'data-tile': t.id, 'data-state': t.state, 'data-status': tone || undefined }
          return t.state === 'unavailable' ? <div key={t.id} {...data} className={TILE_BOX}>{body}</div> : (
            <button key={t.id} type="button" {...data} aria-label={t.label + ': ' + t.value + '. Show the ' + t.rows.length + ' PO' + (t.rows.length === 1 ? '' : 's')} className={cn(TILE_BOX, 'hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring')} onClick={() => { setSel(t.id); setLink(null) }}>{body}</button>
          )
        })}
      </div>
      <ListSheet open={!!cur} onClose={() => setSel(null)} testid="po-tile-list" title={cur ? 'POs behind ' + cur.label + (link !== null && cur.links[link] ? ': ' + cur.links[link].label : '') : ''}
        sub={cur ? <><span data-testid="po-tile-list-count">{rows.length} PO{rows.length === 1 ? '' : 's'}</span>. {cur.cap}{cur.sum !== null && link === null ? ' Sum of this list: ' + fmt(cur.sum) + ' ' + (cur.sumLabel || 'pieces') + '.' : ''}</> : ''}>
        {cur ? <>
          {cur.links.length ? <div className="flex flex-wrap gap-2 pb-2">{cur.links.map((l, i) => <ToggleButton key={l.label} className="h-10" pressed={link === i} onClick={() => setLink(link === i ? null : i)}>{l.label} ({l.rows.length})</ToggleButton>)}</div> : null}
          <PoRows key={cur.id + ':' + link} rows={rows} actions={actions} vm={vm} testid="po-tile-rows" />
        </> : null}
      </ListSheet>
    </>
  )
}
function TileBody({ t, tone }: { t: Tile; tone: StatusTone | null }) {
  return (
    <>
      <span className="text-xs text-muted-foreground">{t.label}{t.scope === 'range' ? ' \u00b7 in range' : ''}</span>
      <span className={'text-2xl font-semibold tabular-nums ' + (t.state === 'ok' ? '' : 'text-base text-muted-foreground')} data-testid="po-tile-value">{t.value}</span>
      {t.sub ? <span className={'text-xs ' + (tone === 'uncleared' ? 'text-destructive-soft-foreground' : 'text-muted-foreground')}>{t.sub}</span> : null}
      {t.lines.length ? <ul className="text-xs text-muted-foreground">{t.lines.map(l => <li key={l.text}>{l.text}{l.flag ? ' ' + l.flag : ''}</li>)}</ul> : null}
      {t.cap && t.state !== 'ok' ? <span className="text-xs text-muted-foreground">{t.cap}</span> : null}
    </>
  )
}

/* ───────────── Needs attention ───────────── */
function AttentionCard({ a, vm, actions, limit }: { a: Attention; vm: ProdVm; actions: Actions; limit: number }) {
  const [shown, setShown] = useState(limit)
  const rows = a.rows
  return (
    <Card size="sm" data-testid="po-attention">
      <CardHeader>
        <CardTitle className="text-base">Needs attention</CardTitle>
        <CardDescription>Delayed, stuck, and cuts outside the gate with no owner override. Worst first.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {a.unavailable ? <p className="text-sm text-muted-foreground" data-testid="po-attention-na">unavailable {'\u2014'} {a.unavailable.join(', ')}</p> : (
          <>
            {!rows.length ? <p className="text-sm text-muted-foreground" data-testid="po-attention-none">{a.none}</p> : null}
            <ul data-testid="po-attention-rows">
              {rows.slice(0, shown).map(r => (
                <li key={r.id + r.kind} data-testid="po-att-row" data-po={r.id} data-kind={r.kind} className="flex flex-col gap-1 border-b border-border py-2.5 last:border-b-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-semibold">{r.id}</span><RowChip r={r} /><Badge variant="secondary">{r.stage}</Badge></div>
                  <div className="text-sm">{r.title}</div>
                  <div className="text-xs text-muted-foreground">{r.detail}</div>
                  {r.mark ? <div className="text-xs text-muted-foreground">{r.mark}</div> : null}
                  {vm.canOpenPO ? <Button variant="outline" className="h-10 self-start" data-act="open-po" onClick={() => actions.openPO(r.fbKey)}>Open {r.id}</Button> : null}
                </li>
              ))}
            </ul>
            {rows.length > shown ? <Button variant="outline" className="h-10 self-start" data-testid="po-attention-all" onClick={() => setShown(s => nextShown(s, rows.length, limit))}>Show {Math.min(limit, rows.length - shown)} more (of {rows.length})</Button> : null}
            {([['held', 'On hold', a.held], ['marked', 'Marked', a.marked]] as const).map(([k, h, list]) => list.length ? (
              <section key={k} data-testid="po-att-group" data-group={k}>
                <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{h} ({list.length})</h4>
                <PoRows rows={list} actions={actions} vm={vm} testid={'po-att-' + k} />
              </section>
            ) : null)}
            {a.note ? <p className="text-xs text-muted-foreground">{a.note}</p> : null}
            {a.noStart ? <p className="text-xs text-muted-foreground">{a.noStartText}</p> : null}
          </>
        )}
      </CardContent>
    </Card>
  )
}

/* ───────────── QC reconciliation ───────────── */
function QcCard({ q, vm, actions, only }: { q: Qc; vm: ProdVm; actions: Actions; only?: boolean }) {
  const [open, setOpen] = useState<string | null>(null)
  const lines = only ? q.lines.filter(l => l.attention) : q.lines
  const cur = lines.find(l => l.key === open) || null
  return (
    <Card size="sm" data-testid="po-qc">
      <CardHeader>
        <CardTitle className="text-base">QC reconciliation</CardTitle>
        <CardDescription>Units QC has received against each PO&rsquo;s final cut, within {q.tol} %. A PO can appear on more than one line.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <ul>
          {lines.map(l => {
            const tone = qcTone(l.key, l.count) as StatusTone | null
            const n = l.count
            return (
              <li key={l.key} data-testid="po-qc-line" data-qc-line={l.key} className="flex min-h-11 items-center justify-between gap-2 border-b border-border py-1.5 last:border-b-0">
                <span className="text-sm">{l.label}</span>
                <span className="flex items-center gap-2">
                  {n === null ? <StatusChip tone="uncleared" label={l.lack} /> : tone ? <StatusChip tone={tone} label={l.key === 'voided' && n > 0 ? n + (n === 1 ? ' PO \u00b7 ' : ' POs \u00b7 ') + q.lotsVoided + (q.lotsVoided === 1 ? ' lot' : ' lots') : String(n)} /> : <Badge variant="secondary" className="tabular-nums">{n}</Badge>}
                  {n ? <Button variant="outline" className="h-10" data-act="qc-list" aria-expanded={open === l.key} onClick={() => setOpen(open === l.key ? null : l.key)}>{open === l.key ? 'Hide' : 'Show the POs'}</Button> : null}
                </span>
              </li>
            )
          })}
        </ul>
        {cur ? <div data-testid="po-qc-list" data-list={cur.key}><PoRows rows={cur.rows} actions={actions} vm={vm} qc testid="po-qc-rows" /></div> : null}
        {q.notes.map(n => <p key={n.text} role={n.bad ? 'alert' : undefined} className={'text-xs ' + (n.bad ? 'font-medium text-destructive-soft-foreground' : 'text-muted-foreground')}>{n.text}</p>)}
        <div className="flex flex-wrap gap-2">
          {q.canRetry ? <Button variant="outline" className="h-10" data-act="qc-retry" onClick={actions.retryQc}>Retry the QC reads</Button> : null}
          {vm.canOpenQc ? <Button variant="outline" className="h-10" data-act="open-qcd" onClick={actions.openQcDept}>Open QC Department</Button> : null}
        </div>
      </CardContent>
    </Card>
  )
}

/* ───────────── Health ───────────── */
function ChecksBlock({ vm, actions }: { vm: ProdVm; actions: Actions }) {
  const h = vm.health as Health
  const [open, setOpen] = useState<string | null>(null)
  const [fine, setFine] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (h.loading) setBusy(false) }, [h.loading])
  if (h.loading) return (
    <div role="status" aria-busy="true" data-testid="po-health-loading" className="flex flex-col gap-2">
      <p className="text-sm font-medium">Reading purchase orders, fabric issues, cut jobs and bundles</p>{[0, 1, 2].map(i => <Skeleton key={i} className="h-16 w-full" />)}
    </div>
  )
  const sp = healthSplit(h.checks) as { notRun: Check[]; look: Check[]; fine: Check[]; total: number }
  const head = healthHeadline(sp, h.read)
  const cur = h.checks.find(c => c.id === open) || null
  const again = () => { setBusy(true); setTimeout(() => setBusy(false), 1500); actions.healthReload() }
  const Again = <Button variant="outline" className="h-10 bg-background text-foreground" data-act="health-reload" disabled={busy} onClick={again}><RefreshCw aria-hidden className={busy ? 'animate-spin' : ''} />Read again</Button>
  const count = (c: Check) => c.count + (c.count === 1 ? ' record' : ' records')
  return (
    <div className="flex flex-col gap-3" data-testid="po-health">
      {head.tone === 'clear' ? (
        <div data-testid="po-health-clear" className="flex flex-col items-center gap-1 rounded-lg border border-border bg-success-soft px-4 py-6 text-center text-success-soft-foreground">
          <CircleCheck aria-hidden className="size-8" /><h3 className="text-lg font-semibold" data-testid="po-health-head">{head.title}</h3><p className="pb-2 text-sm">{head.sub}</p>{Again}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-3">
          <div className="flex min-w-0 items-center gap-3"><TriangleAlert aria-hidden className="size-7 shrink-0 text-warning-soft-foreground" />
            <div className="min-w-0"><h3 className="text-lg leading-snug font-semibold" data-testid="po-health-head">{head.title}</h3>{head.sub ? <p className="text-sm text-muted-foreground" data-testid="po-health-sub">{head.sub}</p> : null}</div></div>
          {Again}
        </div>
      )}
      {h.notes.map(n => <p key={n.text} role={n.bad ? 'alert' : undefined} data-testid="po-health-note" className={'text-sm ' + (n.bad ? 'font-medium text-destructive-soft-foreground' : 'text-muted-foreground')}>{n.text}</p>)}
      {sp.notRun.length + sp.look.length ? (
        <ul className="flex flex-col gap-2" data-testid="po-health-checks">
          {[...sp.notRun, ...sp.look].map(c => {
            const ok = c.state === 'ok'
            return (
              <li key={c.id} data-testid="po-check" data-check={c.id} data-state={c.state} data-count={c.count === null ? '' : c.count} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-card p-3 sm:grid-cols-[9rem_minmax(0,1fr)_auto] sm:gap-x-4">
                <div className="col-span-2 flex items-center justify-between gap-2 sm:col-span-1">
                  <StatusChip tone={ok ? 'pending' : 'uncleared'} label={ok ? 'Needs a look' : 'Could not read'} />
                  {ok ? <span className="text-sm text-muted-foreground tabular-nums sm:hidden">{count(c)}{c.read ? ', read ' + c.read : ''}</span> : null}
                </div>
                <div className="min-w-0">
                  <p className="font-medium">{c.label}</p>
                  {ok ? <p className="hidden text-sm text-muted-foreground tabular-nums sm:block">{count(c)}{c.read ? ', read ' + c.read : ''}</p>
                    : <p className="text-sm font-medium [overflow-wrap:anywhere] text-destructive-soft-foreground">Not checked. The list that failed: {c.unavailable.join(', ')}</p>}
                </div>
                {ok ? <Button className="h-10 min-w-24 sm:min-w-32" data-act="check-open" aria-label={'View the ' + count(c) + ': ' + c.label} onClick={() => setOpen(c.id)}>View {c.count}</Button>
                  : <Button variant="outline" className="h-10 min-w-24 sm:min-w-32" data-act="check-retry" disabled={busy} onClick={again}><RefreshCw aria-hidden />Retry</Button>}
              </li>
            )
          })}
        </ul>
      ) : null}
      {sp.fine.length ? (
        <Collapsible open={fine} onOpenChange={setFine}>
          <CollapsibleTrigger render={<Button variant="outline" className="h-10 w-full justify-between px-3" data-act="fine" />}>
            <span className="flex items-center gap-2"><CircleCheck aria-hidden className="text-success-soft-foreground" />{sp.fine.length} of {sp.total} checks {sp.fine.length === 1 ? 'is' : 'are'} fine</span><ChevronDown aria-hidden className={cn('transition-transform', fine && 'rotate-180')} />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="mt-2 rounded-lg border border-border bg-card" data-testid="po-health-fine">{sp.fine.map(c => (
              <li key={c.id} data-testid="po-check" data-check={c.id} data-state={c.state} data-count={c.count === null ? '' : c.count} className="flex flex-col gap-0.5 border-b border-border px-3 py-2 text-sm last:border-b-0 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                <span className="flex items-start gap-2"><CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success-soft-foreground" /><span>{c.label}{c.note ? <span className="block text-muted-foreground">{c.note}</span> : null}</span></span>
                <span className="ps-6 text-muted-foreground sm:ps-0 sm:whitespace-nowrap">Clear{c.read ? ', read ' + c.read : ''}</span></li>))}</ul>
          </CollapsibleContent>
        </Collapsible>
      ) : null}
      <ListSheet open={!!cur && !!cur.count} onClose={() => setOpen(null)} testid="po-check-list" title={cur ? cur.label : ''} sub={cur ? <>{count(cur)}. {cur.hint}{cur.note ? ' ' + cur.note : ''}</> : ''}>
        {cur ? <CheckItems key={cur.id} c={cur} vm={vm} actions={actions} /> : null}
      </ListSheet>
    </div>
  )
}
function CheckItems({ c, vm, actions }: { c: Check; vm: ProdVm; actions: Actions }) {
  const part = usePart(c.items, HEALTH_PART)
  return (
    <>
      <ul>{part.rows.map(it => (
        <li key={it.id + it.text} data-testid="po-check-item" className="flex flex-col gap-1 border-b border-border py-2.5 text-sm last:border-b-0">
          <span className="[overflow-wrap:anywhere]"><b>{it.id}</b> {it.text}</span>
          {it.kind === 'po' && vm.canOpenPO ? <Button variant="outline" className="h-10 self-start" data-act="open-po" onClick={() => actions.openPO(it.fbKey)}>Open PO {it.id}</Button> : null}
          {it.kind === 'pass' ? <Button variant="outline" className="h-10 self-start" data-act="open-pass" onClick={() => actions.openPass(it.id)}>Open registry</Button> : null}
        </li>))}</ul>
      <MoreBar shown={part.shown} total={c.items.length} left={part.left} size={HEALTH_PART} onMore={part.more} testid="po-check-items" />
    </>
  )
}
function Loading({ testid }: { testid: string }) {
  return <div role="status" aria-busy="true" data-testid={testid} className="flex flex-col gap-3"><Skeleton className="h-6 w-2/3" /><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /></div>
}
const H4 = 'text-xs font-semibold tracking-wide text-muted-foreground uppercase'
const TOP_NOW = ['stuck', 'inProduction']   // on top of Health with On hold; the other tiles are under Details
function MonitorBlock({ vm, actions }: { vm: ProdVm; actions: Actions }) {
  const rg = vm.range
  const [det, setDet] = useState(false)
  const [f, setF] = useState(rg ? rg.from : '')
  const [t, setT] = useState(rg ? rg.to : '')
  const [busy, setBusy] = useState(false)
  if (vm.loading || !rg) return <Loading testid="po-loading" />
  const now = vm.now || [], top = [now.find(x => x.id === 'stuck'), vm.hold, now.find(x => x.id === 'inProduction')].filter(Boolean) as Tile[]
  const bars = vm.stages ? stageBars(vm.stages) : null
  return (
    <section className="flex flex-col gap-3" aria-label="Production right now" data-testid="po-monitor">
      <h3 className={H4}>Production right now</h3>
      {vm.posError ? <ErrorBox testid="po-pos-error" title={vm.posError.title} text={vm.posError.text} note={vm.posError.note} onRetry={actions.retryPos} /> : null}
      <Tiles tiles={top} vm={vm} actions={actions} scope="top" three />
      <Collapsible open={det} onOpenChange={setDet}>
        <CollapsibleTrigger render={<Button variant="outline" className="h-10 px-4" data-act="details" />}>Details<ChevronDown aria-hidden className={cn('transition-transform', det && 'rotate-180')} /></CollapsibleTrigger>
        <CollapsibleContent>
          <div className="mt-3 flex flex-col gap-4" data-testid="po-details">
            <div className="flex flex-wrap items-center justify-between gap-2">{vm.asOf ? <p className="text-sm text-muted-foreground" data-testid="po-asof">{vm.asOf}</p> : <span />}
              <Button variant="outline" className="h-10" data-act="refresh" disabled={busy} onClick={() => { setBusy(true); setTimeout(() => setBusy(false), 1500); actions.refresh() }}><RefreshCw aria-hidden className={busy ? 'animate-spin' : ''} />Refresh</Button></div>
            <h4 className={H4}>Right now</h4>
            <Tiles tiles={now.filter(x => TOP_NOW.indexOf(x.id) < 0)} vm={vm} actions={actions} scope="now" />
            <h4 className={H4}>Between dates</h4>
            <div className="flex flex-col gap-2" data-testid="po-range">
              <div role="group" aria-label="Date range" className="flex flex-wrap gap-2">{rg.presets.map(p => <ToggleButton key={p.key} className="h-10" pressed={rg.preset === p.key} data-range={p.key} onClick={() => actions.setRange(p.key)}>{p.label}</ToggleButton>)}</div>
              {rg.preset === 'custom' ? (
                <div className="flex flex-wrap items-center gap-2"><Input type="date" aria-label="From" className="h-10 w-40" value={f} onChange={e => setF(e.target.value)} /><span className="text-sm text-muted-foreground">to</span><Input type="date" aria-label="To" className="h-10 w-40" value={t} onChange={e => setT(e.target.value)} /><Button className="h-10" onClick={() => actions.applyRange(f, t)}>Apply</Button></div>
              ) : null}
              <p className={'text-sm ' + (rg.bad ? 'font-medium text-destructive-soft-foreground' : 'text-muted-foreground')} data-testid="po-range-cap">{rg.bad ? rg.error : 'Showing: ' + rg.label + '.'} Only the numbers below this line follow the dates.</p>
            </div>
            <Tiles tiles={vm.inRange || []} vm={vm} actions={actions} scope="range" />
            <Card size="sm" data-testid="po-stages"><CardHeader><CardTitle className="text-base">Pipeline by stage</CardTitle><CardDescription>Open POs at each stage, right now</CardDescription></CardHeader><CardContent>
              {bars ? <ul className="flex flex-col gap-2">{bars.map((b: { key: string; label: string; n: number; pct: number }) => (
                <li key={b.key} data-testid="po-stage" data-stage={b.key} data-n={b.n} className="grid grid-cols-[5.5rem_1fr_2rem] items-center gap-3 text-sm"><span>{b.label}</span>
                  <span aria-hidden className="h-2 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: b.pct + '%' }} /></span><span className="text-end tabular-nums">{b.n}</span></li>))}</ul>
                : <p className="text-sm text-muted-foreground">{vm.stagesNote}</p>}
            </CardContent></Card>
            <AttentionCard a={vm.attention as Attention} vm={vm} actions={actions} limit={ATT_PART} />
            <QcCard q={vm.qc as Qc} vm={vm} actions={actions} only />
            <Card size="sm" data-testid="po-settings"><CardHeader><CardTitle className="text-base">Settings in use</CardTitle></CardHeader><CardContent><dl className="flex flex-col gap-1 text-sm">{(vm.settings || []).map(s => <div key={s.k} className="flex justify-between gap-3"><dt className="text-muted-foreground">{s.k}</dt><dd className="text-end">{s.v}</dd></div>)}</dl></CardContent></Card>
            {vm.quality ? <p className="text-sm text-muted-foreground" data-testid="po-quality">{vm.quality}</p> : null}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}

/* ───────────── Reports ───────────── */
type Rpt = NonNullable<ProdVm['reports']>
function CellView({ c }: { c: Cell }) {
  if (c.bar !== null) return <span aria-hidden className="block h-2 w-24 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: c.bar + '%' }} /></span>
  if (c.verdict === 'within') return <StatusChip tone="cleared" label={c.t.replace(/^\S+\s/, '')} />
  if (c.verdict === 'over' || c.verdict === 'under') return <StatusChip tone="pending" label={c.t.replace(/^\S+\s/, '')} />
  return <span className={c.nodata ? 'text-muted-foreground' : ''}>{c.t}</span>
}
function PosButton({ s, r, actions }: { s: Section; r: Section['rows'][number]; actions: Actions }) {
  if (!r.pos) return <span className="text-muted-foreground">{'\u2014'}</span>
  return <Button variant="outline" className="h-10" data-act="pos" aria-label={'Show the ' + r.pos + ' PO' + (r.pos === 1 ? '' : 's') + ' behind ' + (r.cells[0] ? r.cells[0].t.trim() : '')} onClick={() => actions.rptSelect(s.id, r.key)}>POs ({r.pos})</Button>
}
function SectionBody({ s, actions, empty }: { s: Section; actions: Actions; empty: ReactNode }) {
  const phone = useIsMobile()
  const part = usePart(s.rows, REPORT_PART)
  if (s.state !== 'ok') {
    const bad = s.state === 'unavailable'
    return <div className="flex flex-col items-start gap-3 py-2"><p role={bad ? 'alert' : 'status'} data-testid="po-report-msg" className={'flex items-start gap-2 text-sm ' + (bad ? 'font-medium text-destructive-soft-foreground' : 'text-muted-foreground')}>{bad ? <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" /> : null}<span>{s.message || 'no data yet'}</span></p>{bad ? <Button variant="outline" className="h-10" data-act="sec-retry" onClick={actions.rptRetry}><RefreshCw aria-hidden />Retry</Button> : empty}</div>
  }
  const bars = s.id === 'cutDay' ? dayColumns(s, phone ? 10 : 21) as { key: string; n: number; pct: number }[] : []
  return (
    <>
      {bars.length ? (
        <figure data-testid="po-day-chart" role="img" aria-label={'Units cut a day, the last ' + bars.length + ' days with a cut. The table below has every figure.'} className="flex flex-col gap-1">
          <figcaption aria-hidden className="text-sm text-muted-foreground">Units cut a day, last {bars.length} days with a cut</figcaption>
          <div aria-hidden className="flex h-36 items-end gap-0.5 border-b border-border">{bars.map(b => (
            <div key={b.key} title={b.key + ': ' + b.n.toLocaleString('en-US') + ' units'} className="group flex h-full max-w-12 min-w-0 flex-1 flex-col items-center justify-end gap-0.5">
              <span className="text-[11px] text-muted-foreground tabular-nums">{b.n.toLocaleString('en-US')}</span><span className="w-full max-w-6 rounded-t-[4px] bg-primary group-hover:opacity-80" style={{ height: Math.max(1, b.pct * 0.8) + '%' }} /></div>))}</div>
          <div aria-hidden className="flex gap-0.5">{bars.map(b => <span key={b.key} className="max-w-12 min-w-0 flex-1 text-center text-[11px] text-muted-foreground tabular-nums">{b.key.slice(8)}</span>)}</div>
        </figure>
      ) : null}
      {phone ? (
        <ul className="flex flex-col gap-2">
          {part.rows.map(r => (
            <li key={r.key} data-testid="po-report-row" data-key={r.key} className={cn('rounded-lg border border-border p-3', r.flag && 'bg-destructive-soft')}>
              <div className="flex items-start justify-between gap-2"><span className="min-w-0 pt-2 font-semibold"><CellView c={r.cells[0]} /></span><PosButton s={s} r={r} actions={actions} /></div>
              <dl className="mt-1 flex flex-col gap-1 text-sm">{s.columns.map((c, i) => i === 0 || c.bar || !r.cells[i].t ? null : <div key={c.k} className="flex items-start justify-between gap-3"><dt className="shrink-0 text-muted-foreground">{c.l}</dt><dd className="min-w-0 text-end tabular-nums"><CellView c={r.cells[i]} /></dd></div>)}</dl>
            </li>))}
          {s.foot ? <li data-testid="po-report-foot" className="rounded-lg border border-border bg-muted p-3 text-sm"><p className="font-semibold">{s.foot[0].t}</p><dl className="mt-1 flex flex-col gap-1">{s.columns.map((c, i) => i === 0 || c.bar || !s.foot || !s.foot[i].t ? null : <div key={c.k} className="flex justify-between gap-3"><dt className="text-muted-foreground">{c.l}</dt><dd className="text-end font-semibold tabular-nums">{s.foot[i].t}</dd></div>)}</dl></li> : null}
        </ul>
      ) : (
        <Table>
          <TableHeader><TableRow>{s.columns.map(c => <TableHead key={c.k} className={cn('whitespace-normal', c.n && 'text-end')}>{c.l}</TableHead>)}<TableHead>POs</TableHead></TableRow></TableHeader>
          <TableBody>
            {part.rows.map(r => (
              <TableRow key={r.key} data-testid="po-report-row" data-key={r.key} className={r.flag ? 'bg-destructive-soft hover:bg-destructive-soft' : ''}>
                {r.cells.map((c, i) => <TableCell key={i} className={cn('whitespace-normal', s.columns[i].n && 'text-end tabular-nums')}><CellView c={c} /></TableCell>)}
                <TableCell><PosButton s={s} r={r} actions={actions} /></TableCell>
              </TableRow>
            ))}
            {s.foot ? <TableRow data-testid="po-report-foot" className="font-semibold">{s.foot.map((c, i) => <TableCell key={i} className={s.columns[i].n ? 'text-end tabular-nums' : ''}><CellView c={c} /></TableCell>)}<TableCell /></TableRow> : null}
          </TableBody>
        </Table>
      )}
      <MoreBar shown={part.shown} total={s.rows.length} left={part.left} size={REPORT_PART} onMore={part.more} testid={'po-report-' + s.id} />
      {s.notes.map(n => <p key={n} className="text-sm text-muted-foreground">{n}</p>)}
    </>
  )
}
/** Master, season and article behind one button. Nothing is applied until "Show results". */
function Filters({ r, actions }: { r: Rpt; actions: Actions }) {
  const phone = useIsMobile()
  const NONE = '__all'
  const now = { master: r.master, season: r.season, article: r.article }
  const [open, setOpen] = useState(false)
  const [d, setD] = useState(now)
  const n = [r.master, r.season, r.article].filter(Boolean).length
  const toggle = (o: boolean) => { if (o) setD(now); setOpen(o) }
  const apply = (v: typeof now) => { (['master', 'season', 'article'] as const).forEach(k => { if (v[k] !== now[k]) actions.rptFilter(k, v[k]) }); setD(v); setOpen(false) }
  const pick = (label: string, k: 'master' | 'season', items: { key: string; label: string }[]) => (
    <label className="flex min-w-0 flex-col gap-1 text-sm text-muted-foreground">{label}
      <Select value={d[k] || NONE} onValueChange={v => setD(x => ({ ...x, [k]: !v || v === NONE ? '' : String(v) }))} items={items.map(m => ({ value: m.key || NONE, label: m.label }))}>
        <SelectTrigger className="w-full data-[size=default]:h-10" aria-label={label}><SelectValue /></SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>{items.map(m => <SelectItem key={m.key || NONE} value={m.key || NONE} className="min-h-10">{m.label}</SelectItem>)}</SelectContent>
      </Select></label>
  )
  const form = (
    <form className="flex flex-col gap-3" data-testid="po-filter-form" onSubmit={e => { e.preventDefault(); apply(d) }}>
      {pick('Master', 'master', r.masters)}{pick('Season', 'season', r.seasons)}
      <label className="flex flex-col gap-1 text-sm text-muted-foreground">Article code (starts with)<Input className="h-10" autoCapitalize="characters" value={d.article} onChange={e => setD(x => ({ ...x, article: e.target.value }))} /></label>
      <div className="flex gap-2 pt-1"><Button type="submit" className="h-10 flex-1" data-act="apply">Show results</Button><Button type="button" variant="outline" className="h-10" data-act="reset" disabled={!n && !d.master && !d.season && !d.article} onClick={() => apply({ master: '', season: '', article: '' })}>Reset</Button></div>
    </form>
  )
  const btn = (onClick?: () => void): ReactElement => <Button variant="outline" className="h-10" data-act="filters" onClick={onClick}><SlidersHorizontal aria-hidden />Filters{n ? <Badge className="ms-1" data-testid="po-filter-count"><span className="sr-only">in use: </span>{n}</Badge> : null}</Button>
  return phone ? <>{btn(() => toggle(true))}<ListSheet open={open} onClose={() => setOpen(false)} testid="po-filter-sheet" title="Filters" sub="Master, season and article code.">{form}</ListSheet></>
    : <Popover open={open} onOpenChange={toggle}><PopoverTrigger render={btn()} /><PopoverContent align="end" className="w-80">{form}</PopoverContent></Popover>
}
function Dates({ r, actions }: { r: Rpt; actions: Actions }) {
  const modes: [string, string][] = [['day', 'Day'], ['week', 'Week'], ['custom', 'Custom'], ['all', 'All']]
  const step = r.mode === 'day' || r.mode === 'week'
  return (
    <div className="flex w-full flex-wrap items-center gap-3 lg:w-auto">
      <div role="group" aria-label="Dates" className="flex w-full overflow-hidden rounded-lg border border-input sm:w-fit">
        {modes.map(([k, l]) => <button key={k} type="button" data-mode={k} aria-pressed={r.mode === k} onClick={() => actions.rptMode(k)} className={cn('h-10 flex-1 border-e border-input px-4 text-sm last:border-e-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring', r.mode === k ? 'bg-primary font-semibold text-primary-foreground' : 'bg-card hover:bg-muted')}>{l}</button>)}
      </div>
      {step ? (
        <div className="flex min-w-0 items-center gap-1">
          <Button size="icon" variant="outline" className="size-10" aria-label={'Previous ' + r.mode} data-step="-1" onClick={() => actions.rptStep(-1)}><ChevronLeft aria-hidden /></Button>
          <Input type="date" className="h-10 w-40" aria-label={r.mode === 'day' ? 'Day' : 'A day in the week'} value={r.day} onChange={e => actions.rptFilter('day', e.target.value)} />
          <Button size="icon" variant="outline" className="size-10" aria-label={'Next ' + r.mode} data-step="1" onClick={() => actions.rptStep(1)}><ChevronRight aria-hidden /></Button>
        </div>
      ) : r.mode === 'custom' ? (
        <div className="flex flex-wrap items-center gap-2">
          <Input type="date" className="h-10 w-36 sm:w-40" aria-label="From" value={r.from} onChange={e => actions.rptFilter('from', e.target.value)} /><span className="text-sm text-muted-foreground">to</span>
          <Input type="date" className="h-10 w-36 sm:w-40" aria-label="To" value={r.to} onChange={e => actions.rptFilter('to', e.target.value)} />
        </div>
      ) : null}
    </div>
  )
}
function ReportsView({ vm, actions }: { vm: ProdVm; actions: Actions }) {
  const phone = useIsMobile()
  const r = vm.reports
  const [sec, setSec] = useState('cutMaster')
  if (vm.loading || !r) return <Loading testid="po-loading" />
  const s = r.sections.find(x => x.id === sec) || r.sections[0]
  const bad = r.notices.filter(n => n.level === 'bad'), info = r.notices.filter(n => n.level !== 'bad')
  const nF = [r.master, r.season, r.article].filter(Boolean).length
  const tiles = summaryTiles(r.sections) as { key: string; label: string; sub: string; value: string | null; nodata: boolean; pos: number; why: string }[]
  const selSec = r.sections.find(x => x.selected), selRow = selSec ? selSec.rows.find(x => x.key === selSec.selected) : undefined
  const pos = selRow && selRow.poRows ? selRow.poRows : null
  const close = () => { if (selSec && selSec.selected) actions.rptSelect(selSec.id, selSec.selected) }
  const empty = (
    <div className="flex flex-wrap gap-2">
      {nF ? <Button variant="outline" className="h-10" onClick={() => { (['master', 'season', 'article'] as const).forEach(k => { if (r[k]) actions.rptFilter(k, '') }) }}>Reset filters</Button> : null}
      {r.mode !== 'all' ? <Button variant="outline" className="h-10" data-act="all-dates" onClick={() => actions.rptMode('all')}>Show all dates</Button> : null}
    </div>
  )
  return (
    <div className="flex flex-col gap-4" data-testid="po-reports">
      <h3 className="text-lg leading-snug font-semibold">How did production do between these dates?</h3>
      <div className="flex flex-wrap items-center justify-between gap-3" data-testid="po-report-filters">
        <Dates r={r} actions={actions} />
        <div className="flex flex-wrap items-center gap-2">
          <Filters r={r} actions={actions} />
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" className="h-10" data-act="export" />}><Download aria-hidden />Export</DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuItem className="min-h-10" data-act="xlsx" onClick={() => { actions.rptXlsx() }}><FileSpreadsheet aria-hidden />Excel</DropdownMenuItem>
              <DropdownMenuItem className="min-h-10" data-act="pdf" onClick={() => { actions.rptPdf() }}><FileText aria-hidden />PDF</DropdownMenuItem>
              <DropdownMenuItem className="min-h-10" data-act="wa" onClick={() => { actions.rptWa() }}><MessageCircle aria-hidden />Share PDF to WhatsApp</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button size="icon" variant="outline" className="size-10" aria-label="Reload from server" title="Reload from server" data-act="reload" onClick={actions.rptReload}><RefreshCw aria-hidden /></Button>
        </div>
      </div>
      <p className="text-sm text-muted-foreground" data-testid="po-report-range">Showing: {r.rangeText}{nF ? '. ' + r.filterText : ''}</p>
      {bad.length ? (
        <Alert variant="destructive" data-testid="po-report-notices"><TriangleAlert aria-hidden /><AlertTitle>Some data could not be read</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-2"><ul>{bad.map(n => <li key={n.text}>{n.text}</li>)}</ul><span>What needs it says so below. It is never shown as zero.</span>
            {r.sourceFailed ? <Button variant="outline" className="h-10" data-act="retry" onClick={actions.rptRetry}><RefreshCw aria-hidden />Retry</Button> : null}</AlertDescription></Alert>
      ) : null}
      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4" data-testid="po-headline">
        {tiles.map(t => {
          const body = <><span className="text-sm text-muted-foreground">{t.label}</span>{t.value === null ? <span className="text-sm font-medium [overflow-wrap:anywhere] text-destructive-soft-foreground">{t.why}</span> : <span data-testid="po-headline-value" className={t.nodata ? 'text-base text-muted-foreground' : 'text-2xl font-semibold tabular-nums sm:text-3xl'}>{t.value}</span>}{t.sub ? <span className="text-sm text-muted-foreground">{t.sub}</span> : null}</>
          return t.pos ? <button key={t.key} type="button" data-testid="po-headline-tile" data-key={t.key} aria-label={t.label + ': ' + t.value + '. Show the ' + t.pos + ' PO' + (t.pos === 1 ? '' : 's')} onClick={() => actions.rptSelect('summary', t.key)} className={cn(TILE_BOX, 'hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring')}>{body}</button>
            : <div key={t.key} data-testid="po-headline-tile" data-key={t.key} className={TILE_BOX}>{body}</div>
        })}
      </div>
      <Card size="sm" data-testid="po-report-sec" data-sec={s.id} data-state={s.state}>
        <CardContent className="flex flex-col gap-3">
          {phone ? (
            <label className="flex flex-col gap-1 text-sm text-muted-foreground">Section
              <Select value={s.id} onValueChange={v => { if (v) setSec(String(v)) }} items={r.sections.map(x => ({ value: x.id, label: x.title }))}>
                <SelectTrigger className="w-full data-[size=default]:h-10" aria-label="Section" data-testid="po-sec-pick"><SelectValue /></SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>{r.sections.map(x => <SelectItem key={x.id} value={x.id} className="min-h-10">{x.title}</SelectItem>)}</SelectContent>
              </Select></label>
          ) : (
            <div role="group" aria-label="Section" className="grid grid-cols-3 gap-2 lg:grid-cols-5">{r.sections.map(x => <Button key={x.id} variant={x.id === s.id ? 'default' : 'outline'} aria-pressed={x.id === s.id} data-sec-btn={x.id} className={cn('h-10', x.id === s.id && 'font-semibold hover:bg-primary')} onClick={() => setSec(x.id)}>{x.title}</Button>)}</div>
          )}
          <SectionBody key={s.id} s={s} actions={actions} empty={empty} />
        </CardContent>
      </Card>
      {info.map(n => <p key={n.text} className="text-sm text-muted-foreground" data-testid="po-report-info">{n.text}</p>)}
      <p className="text-sm text-muted-foreground">A figure looks off? <button type="button" data-act="to-health" className="inline-flex min-h-10 items-center font-medium text-foreground underline underline-offset-2" onClick={() => actions.goTab('health')}>Check Health</button> for the records that skew these numbers.</p>
      <ListSheet open={!!pos} onClose={close} testid="po-report-pos" title={selRow ? 'POs behind ' + (selRow.cells[0] ? selRow.cells[0].t.trim() : '') : ''} sub={pos ? pos.length + (pos.length === 1 ? ' PO' : ' POs') + '. Nothing here changes a PO.' : ''}>
        {pos ? <ReportPos key={(selSec ? selSec.id : '') + ':' + (selRow ? selRow.key : '')} rows={pos} onOpen={fb => { close(); actions.rptOpenPo(fb) }} /> : null}
      </ListSheet>
    </div>
  )
}
function ReportPos({ rows, onOpen }: { rows: NonNullable<Section['rows'][number]['poRows']>; onOpen: (fb: string) => void }) {
  const part = usePart(rows, ROWS_PART)
  return (
    <>
      <ul className="flex flex-col gap-2">{part.rows.map(p => (
        <li key={p.fb} data-testid="po-report-po" data-po={p.id} className="flex flex-col gap-0.5 rounded-lg border border-border p-3 text-sm">
          <div className="flex items-center justify-between gap-2"><b>{p.id}</b><Badge variant="secondary">{p.stage}</Badge></div>
          <div>{p.code}{p.name ? ', ' + p.name : ''}</div>
          <div className="text-muted-foreground">Ordered {p.qty}, master {p.master}</div>
          <div className="text-muted-foreground">{p.cutUnits === '\u2014' && p.cutDay === '\u2014' ? 'Cut not recorded' : 'Cut ' + p.cutUnits + ' on ' + p.cutDay}</div>
          <Button variant="outline" className="mt-1 h-10 self-start" data-act="open-po" onClick={() => onOpen(p.fb)}>Open {p.id}</Button>
        </li>))}</ul>
      <MoreBar shown={part.shown} total={rows.length} left={part.left} size={ROWS_PART} onMore={part.more} testid="po-report-pos" />
    </>
  )
}

export default function ProdOps({ vm, actions }: { vm: ProdVm; actions: Actions }) {
  return (
    <div data-testid="kit-prodops" data-view={vm.view} className="mx-auto flex max-w-6xl flex-col gap-4 p-1 pb-32 text-foreground sm:pb-24">
      <Frame vm={vm} actions={actions}>
        {vm.view === 'reports' ? <ReportsView vm={vm} actions={actions} /> : <><ChecksBlock vm={vm} actions={actions} /><MonitorBlock vm={vm} actions={actions} /></>}
      </Frame>
    </div>
  )
}
