import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Download, Eye, Lock, RefreshCw, Search, TriangleAlert } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleButton, segmentTabClass } from '@/components/ui/toggle-button'
import { StatusChip, type StatusTone } from '@/components/StatusChip'
import { ATT_PART, chipMatches, HEALTH_PART, healthTone, kindTone, loadPct, nextShown, qcTone, REPORT_PART, ROWS_PART, stageBars, tileTone, weeks } from '@/logic/prodops.js'

// Production Ops reads: Overview, Monitor, Calendar, Reports, Data health. A read-only VIEW: js/ph-mod-classic.js ("New look" block) reads everything with
// today's own models and hands this screen plain data; src/logic/prodops.js decides tones, cuts long lists into parts and filters the calendar with
// today's rule. Nothing in this file writes. Every button calls the function today's button calls (actions.*). Moving or planning a job (a write)
// stays today's Calendar ("Move or plan jobs"). Status colours are the plan's N3 set: green cleared, yellow pending, red uncleared.
type Row = { id: string; fbKey: string; title: string; stage: string; stageKey: string; units: number | null; detail: string; kind: string; kindLabel: string; mark: string }
type Tile = { id: string; label: string; scope: string; state: string; value: string; sub: string; cap: string; count: number; over: boolean; warn: string; lines: { text: string; flag: string }[]; sum: number | null; sumLabel: string; rows: Row[]; links: { label: string; rows: Row[] }[] }
type Attention = { unavailable: string[] | null; rows: Row[]; held: Row[]; marked: Row[]; note: string; noStart: number; noStartText?: string; none: string; cap: string }
type QcLine = { key: string; label: string; count: number | null; lack: string; attention: boolean; rows: Row[] }
type Qc = { tol: number; lotsVoided: number; notes: { bad: boolean; text: string }[]; canRetry: boolean; lines: QcLine[] }
type Check = { id: string; label: string; hint: string; note: string; state: string; count: number | null; unavailable: string[]; items: { id: string; text: string; kind: string; fbKey: string }[] }
type Health = { loading: boolean; bad: string[]; notes: { bad: boolean; text: string }[]; checks: Check[]; total: number; anyUnavailable: boolean }
type Source = { failed: boolean; title: string; lines: { label: string; name: string; state: string; text: string }[] }
type PosErr = { title: string; text: string; note: string }
type Chip = { poId: string; article: string; code: string; units: number | null; master: string; status: string; lock: string; spill: string; workday: boolean; finished: boolean; poCode: string; poName: string; jobMaster: string; requested: string; mark: string }
type Day = { day: string; label: string; full: string; out: boolean; work: boolean; why: string; planned: number; cap: number | null; over: boolean; overBy: number; unknown: number; chips: Chip[] }
type Cell = { t: string; bar: number | null; verdict: string; nodata: boolean }
type Section = { id: string; title: string; state: string; message: string; notes: string[]; columns: { k: string; l: string; n: boolean; bar: boolean }[]; rows: { key: string; flag: boolean; cells: Cell[]; pos: number; poRows: { fb: string; id: string; code: string; name: string; qty: string; stage: string; master: string; cutDay: string; cutUnits: string }[] | null }[]; foot: Cell[] | null; selected: string | null }
export type ProdVm = {
  view: 'overview' | 'monitor' | 'calendar' | 'reports' | 'health'
  title: string
  blurb: string
  viewChip: boolean
  tabs: { id: string; label: string }[]
  healthCount: number | null
  loading: boolean
  error: { title: string; text: string; note: string } | null
  canOpenPO: boolean
  canOpenQc: boolean
  posError?: PosErr | null
  legacy?: { n: number; text: string; btn: string } | null
  tiles?: Tile[]
  attention?: Attention
  qc?: Qc
  health?: Health
  quality?: string
  sources?: Source
  range?: { preset: string; from: string; to: string; bad: boolean; label: string; error: string; presets: { key: string; label: string }[] }
  asOf?: string
  now?: Tile[]
  inRange?: Tile[]
  stages?: { key: string; label: string; n: number }[] | null
  stagesNote?: string
  settings?: { k: string; v: string }[]
  calendar?: {
    view: string; phone: boolean; label: string; month: string | null; today: string; todayLabel: string; capKnown: boolean; capNote: string; truncated: boolean; cancelled: number; posLoaded: boolean
    days: Day[]; todayChips: Chip[]; tray: Chip[]; trayTotal: number; weekdays: string[]
  }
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
  openLegacy: () => void
  refresh: () => void
  retryPos: () => void
  retryQc: () => void
  setRange: (p: string) => void
  applyRange: (f: string, t: string) => void
  healthReload: () => void
  calNav: (d: string) => void
  calView: (v: string) => void
  calWeek: (day: string) => void
  calReload: () => unknown
  calRetry: () => void
  openOld: () => void
  rptMode: (m: string) => void
  rptStep: (d: number) => void
  rptFilter: (k: string, v: string) => void
  rptReset: () => void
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
        {onRetry ? <Button size="sm" variant="outline" className="h-9" disabled={busy} data-testid={testid + '-retry'} onClick={() => { setBusy(true); onRetry() }}><RefreshCw aria-hidden className={busy ? 'animate-spin' : ''} />{busy ? 'Loading' : 'Retry'}</Button> : null}
      </AlertDescription>
    </Alert>
  )
}
function MoreBar({ shown, total, left, size, onMore, testid }: { shown: number; total: number; left: number; size: number; onMore: () => void; testid: string }) {
  if (total <= size && !left) return null
  return (
    <div className="flex items-center justify-between gap-2 pt-2 text-xs text-muted-foreground" data-testid={testid + '-more'}>
      <span>Showing {shown} of {total}</span>
      {left > 0 ? <Button size="sm" variant="outline" className="h-9" onClick={onMore} data-testid={testid + '-more-btn'}>Show {Math.min(size, left)} more</Button> : null}
    </div>
  )
}
/** Rows in parts: the first `size`, then "Show N more" (long lists are never drawn all at once). */
function usePart<T>(list: T[], size: number) {
  const [shown, setShown] = useState(size)
  return { rows: list.slice(0, shown), shown: Math.min(shown, list.length), more: () => setShown(s => nextShown(s, list.length, size)), left: Math.max(0, list.length - shown) }
}

/* ───────────── the frame: head, view chip, the five views ───────────── */
function Frame({ vm, actions, children }: { vm: ProdVm; actions: Actions; children: ReactNode }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {vm.viewChip ? <Badge variant="outline" className="h-auto gap-1 py-1"><Eye aria-hidden className="size-3.5" />View only</Badge> : null}
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">Where production stands. Planning, Today&rsquo;s Cutting, PO Queue and settings stay in the current app for now.</p>
      </div>
      <nav aria-label="Production Ops views" data-testid="po-strip" className="flex gap-1 overflow-x-auto rounded-lg bg-muted p-1">
        {vm.tabs.map(t => {
          const sel = t.id === vm.view
          return (
            <button key={t.id} type="button" data-view={t.id} aria-current={sel ? 'page' : undefined} className={segmentTabClass(sel) + ' shrink-0 px-3'} onClick={() => { if (!sel) actions.goTab(t.id) }}>
              {t.label}{t.id === 'health' && vm.healthCount ? <Badge variant="secondary" className="ms-1.5" data-testid="po-health-count">{vm.healthCount}</Badge> : null}
            </button>
          )
        })}
      </nav>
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
            {qc ? (vm.canOpenQc ? <Button size="sm" variant="outline" className="h-9 self-start" data-act="open-qc" onClick={() => actions.openQc(r.fbKey)}>Open {r.id} in QC Department</Button> : null)
              : (vm.canOpenPO ? <Button size="sm" variant="outline" className="h-9 self-start" data-act="open-po" onClick={() => actions.openPO(r.fbKey)}>Open {r.id}</Button> : null)}
          </li>
        ))}
      </ul>
      <MoreBar shown={part.shown} total={rows.length} left={part.left} size={ROWS_PART} onMore={part.more} testid={testid} />
    </div>
  )
}

/* ───────────── tiles ───────────── */
function Tiles({ tiles, vm, actions, scope }: { tiles: Tile[]; vm: ProdVm; actions: Actions; scope: string }) {
  const [sel, setSel] = useState<string | null>(null)
  const [link, setLink] = useState<number | null>(null)
  const cur = tiles.find(t => t.id === sel) || null
  const rows = cur ? (link !== null && cur.links[link] ? cur.links[link].rows : cur.rows) : []
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3" data-testid={'po-tiles-' + scope}>
        {tiles.map(t => {
          const tone = tileTone(t)
          const clickable = t.state !== 'unavailable'
          const on = sel === t.id
          return (
            <Card key={t.id} size="sm" data-testid="po-tile" data-tile={t.id} data-state={t.state} data-status={tone || undefined} className={(tone === 'uncleared' ? 'bg-destructive-soft ' : '') + (on ? 'ring-2 ring-primary' : '')}>
              {clickable ? (
                <button type="button" aria-pressed={on} aria-label={t.label + ': ' + t.value + '. Show the ' + t.rows.length + ' PO' + (t.rows.length === 1 ? '' : 's')} className="flex min-h-11 w-full flex-col gap-0.5 px-3 text-start" onClick={() => { setSel(on ? null : t.id); setLink(null) }}>
                  <TileBody t={t} tone={tone} />
                </button>
              ) : <div className="flex flex-col gap-0.5 px-3"><TileBody t={t} tone={tone} /></div>}
              {t.links.length && on ? <div className="flex flex-wrap gap-2 px-3 pt-1">{t.links.map((l, i) => <Button key={l.label} size="sm" variant={link === i ? 'default' : 'outline'} className="h-9" aria-pressed={link === i} onClick={() => setLink(link === i ? null : i)}>{l.label} ({l.rows.length})</Button>)}</div> : null}
              {t.warn ? <div role="alert" className="px-3 pt-1 text-xs font-medium text-destructive-soft-foreground">{t.warn}</div> : null}
            </Card>
          )
        })}
      </div>
      {cur ? (
        <Card size="sm" data-testid="po-tile-list" data-tile={cur.id}>
          <CardHeader>
            <CardTitle className="text-sm">{cur.label}{link !== null && cur.links[link] ? ': ' + cur.links[link].label : ''} <Badge variant="secondary" className="ms-1" data-testid="po-tile-list-count">{rows.length} PO{rows.length === 1 ? '' : 's'}</Badge></CardTitle>
            {cur.cap ? <CardDescription>{cur.cap}</CardDescription> : null}
            {cur.sum !== null && link === null ? <CardDescription>Sum of this list: {fmt(cur.sum)} {cur.sumLabel || 'pieces'}</CardDescription> : null}
          </CardHeader>
          <CardContent>
            <PoRows rows={rows} actions={actions} vm={vm} testid="po-tile-rows" />
            <div className="pt-2"><Button size="sm" variant="outline" className="h-9" onClick={() => setSel(null)}>Close list</Button></div>
          </CardContent>
        </Card>
      ) : null}
    </div>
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
                  {vm.canOpenPO ? <Button size="sm" variant="outline" className="h-9 self-start" data-act="open-po" onClick={() => actions.openPO(r.fbKey)}>Open {r.id}</Button> : null}
                </li>
              ))}
            </ul>
            {rows.length > shown ? <Button size="sm" variant="outline" className="h-9 self-start" data-testid="po-attention-all" onClick={() => setShown(s => nextShown(s, rows.length, limit))}>Show {Math.min(limit, rows.length - shown)} more (of {rows.length})</Button> : null}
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
                  {n ? <Button size="sm" variant="outline" className="h-9" data-act="qc-list" aria-expanded={open === l.key} onClick={() => setOpen(open === l.key ? null : l.key)}>{open === l.key ? 'Hide' : 'Show the POs'}</Button> : null}
                </span>
              </li>
            )
          })}
        </ul>
        {cur ? <div data-testid="po-qc-list" data-list={cur.key}><PoRows rows={cur.rows} actions={actions} vm={vm} qc testid="po-qc-rows" /></div> : null}
        {q.notes.map(n => <p key={n.text} role={n.bad ? 'alert' : undefined} className={'text-xs ' + (n.bad ? 'font-medium text-destructive-soft-foreground' : 'text-muted-foreground')}>{n.text}</p>)}
        <div className="flex flex-wrap gap-2">
          {q.canRetry ? <Button size="sm" variant="outline" className="h-9" data-act="qc-retry" onClick={actions.retryQc}>Retry the QC reads</Button> : null}
          {vm.canOpenQc ? <Button size="sm" variant="outline" className="h-9" data-act="open-qcd" onClick={actions.openQcDept}>Open QC Department</Button> : null}
        </div>
      </CardContent>
    </Card>
  )
}

/* ───────────── Data health ───────────── */
function HealthSummary({ h, actions, monitor }: { h: Health; actions: Actions; monitor?: boolean }) {
  const withCount = h.checks.filter(c => c.state === 'ok' && (c.count || 0) > 0)
  const failedN = h.checks.filter(c => c.state === 'unavailable').length
  return (
    <Card size="sm" data-testid="po-health-card">
      <CardContent className="flex flex-col gap-2">
        <div className="flex items-center gap-2 font-medium"><TriangleAlert aria-hidden className="size-4" />Data health</div>
        {h.loading ? <p className="text-sm text-muted-foreground" data-testid="po-health-loading">Reading purchase orders and fabric issues{'\u2026'}</p> : h.bad.length ? (
          <p role="alert" className="text-sm font-medium text-destructive-soft-foreground" data-testid="po-health-na">unavailable - {h.bad.join(', ')}</p>
        ) : (
          <>
            {monitor ? <p className="text-sm" data-testid="po-health-line">{withCount.length} of {h.checks.length} checks have something to look at.{failedN ? ' ' + failedN + ' could not run.' : ''}</p> : (
              <>
                <div className="text-2xl font-semibold tabular-nums" data-testid="po-health-total">{h.total}</div>
                <p className="text-sm text-muted-foreground">{h.total ? h.total + ' records need a look across ' + withCount.length + (withCount.length === 1 ? ' check' : ' checks') + (h.anyUnavailable ? ' (some checks could not run)' : '') + '.' : 'No problems found by the checks that could run' + (h.anyUnavailable ? ' (some checks could not run)' : '') + '.'}</p>
                <ul className="text-xs text-muted-foreground">{withCount.slice(0, 4).map(c => <li key={c.id}>{c.count} {'\u00b7'} {c.label}</li>)}</ul>
              </>
            )}
          </>
        )}
        <Button size="sm" variant="outline" className="h-9 self-start" data-act="open-health" onClick={() => actions.goTab('health')}>Open Data health</Button>
      </CardContent>
    </Card>
  )
}
function HealthView({ vm, actions }: { vm: ProdVm; actions: Actions }) {
  const h = vm.health as Health
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [all, setAll] = useState<Record<string, boolean>>({})
  if (h.loading) return <Empty testid="po-loading" title="Reading purchase orders and fabric issues">{<Skeleton className="h-20 w-full" />}</Empty>
  return (
    <div className="flex flex-col gap-3" data-testid="po-health">
      <p className="text-sm text-muted-foreground">Nine checks over what the books hold today. A check whose data could not load says so. It never shows zero.</p>
      {h.notes.map(n => <p key={n.text} role={n.bad ? 'alert' : undefined} className={'text-xs ' + (n.bad ? 'font-medium text-destructive-soft-foreground' : 'text-muted-foreground')}>{n.text}</p>)}
      {h.bad.length ? <ErrorBox testid="po-health-error" title="Data health cannot be shown" text={'unavailable - ' + h.bad.join(', ')} note="A check whose data could not be read never shows zero." onRetry={actions.healthReload} /> : (
        <ul className="flex flex-col gap-2" data-testid="po-health-checks">
          {h.checks.map(c => {
            const tone = healthTone(c) as StatusTone
            const o = !!open[c.id] && c.state === 'ok' && (c.count || 0) > 0
            const items = o ? (all[c.id] ? c.items : c.items.slice(0, HEALTH_PART)) : []
            return (
              <li key={c.id} data-testid="po-check" data-check={c.id} data-state={c.state} data-count={c.count === null ? '' : c.count}>
                <Card size="sm">
                  <CardContent className="flex flex-col gap-1">
                    <div className="flex items-start justify-between gap-2"><span className="text-sm font-medium">{c.label}</span>
                      <StatusChip tone={tone} label={c.state !== 'ok' ? 'Unavailable' : c.count ? c.count + ' to check' : 'Clear'} /></div>
                    {c.state === 'unavailable' ? <p className="text-xs text-destructive-soft-foreground">unavailable - {c.unavailable.join(', ')}</p> : null}
                    <p className="text-xs text-muted-foreground">{c.hint}</p>
                    {c.note ? <p className="text-xs text-muted-foreground">{c.note}</p> : null}
                    {c.state === 'ok' && (c.count || 0) > 0 ? <Button size="sm" variant="ghost" className="h-9 self-start" aria-expanded={o} data-act="check-toggle" onClick={() => setOpen(s => ({ ...s, [c.id]: !s[c.id] }))}>{o ? 'Hide the list' : 'Show the list'}{o ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}</Button> : null}
                    {o ? (
                      <div>
                        <ul>{items.map(it => (
                          <li key={it.id + it.text} data-testid="po-check-item" className="flex flex-col gap-1 border-b border-border py-2 text-sm last:border-b-0">
                            <span><b>{it.id}</b> {it.text}</span>
                            {it.kind === 'po' && vm.canOpenPO ? <Button size="sm" variant="outline" className="h-9 self-start" onClick={() => actions.openPO(it.fbKey)}>Open PO {it.id}</Button> : null}
                            {it.kind === 'pass' ? <Button size="sm" variant="outline" className="h-9 self-start" onClick={() => actions.openPass(it.id)}>Open registry</Button> : null}
                          </li>))}</ul>
                        {c.items.length > items.length ? <Button size="sm" variant="outline" className="mt-2 h-9" onClick={() => setAll(s => ({ ...s, [c.id]: true }))}>Show all {c.items.length}</Button> : null}
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              </li>
            )
          })}
        </ul>
      )}
      <div><Button size="sm" variant="outline" className="h-9" data-act="health-reload" onClick={actions.healthReload}><RefreshCw aria-hidden />Read again</Button></div>
    </div>
  )
}

/* ───────────── Overview ───────────── */
function SourcesCard({ s }: { s: Source }) {
  const [open, setOpen] = useState(s.failed)
  useEffect(() => { if (s.failed) setOpen(true) }, [s.failed])
  return (
    <Card size="sm" data-testid="po-sources" data-sources={s.failed ? 'failed' : 'ok'} className={s.failed ? 'bg-destructive-soft' : ''}>
      <CardContent>
        <button type="button" aria-expanded={open} className="flex min-h-10 w-full items-center justify-between gap-2 text-start text-sm font-medium" onClick={() => setOpen(o => !o)}>{s.title}{open ? <ChevronUp aria-hidden className="size-4" /> : <ChevronDown aria-hidden className="size-4" />}</button>
        {open ? <ul className="flex flex-col gap-1 pt-2 text-xs">{s.lines.map(l => <li key={l.name} data-testid="po-source-line" data-state={l.state}><b>{l.label}</b> <code>{l.name}</code> {l.state === 'ok' ? 'loaded' : l.state === 'error' ? 'failed' : 'loading'}: {l.text}</li>)}</ul> : null}
      </CardContent>
    </Card>
  )
}
function Loading({ testid }: { testid: string }) {
  return <div role="status" aria-busy="true" data-testid={testid} className="flex flex-col gap-3"><Skeleton className="h-6 w-2/3" /><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /></div>
}
function Refresh({ actions }: { actions: Actions }) {
  const [busy, setBusy] = useState(false)
  useEffect(() => { const t = setTimeout(() => setBusy(false), 1500); return () => clearTimeout(t) }, [busy])
  return <Button size="sm" variant="outline" className="h-9" data-act="refresh" disabled={busy} onClick={() => { setBusy(true); actions.refresh() }}><RefreshCw aria-hidden className={busy ? 'animate-spin' : ''} />Refresh</Button>
}
function OverviewView({ vm, actions }: { vm: ProdVm; actions: Actions }) {
  if (vm.loading) return <><Loading testid="po-loading" />{vm.sources ? <SourcesCard s={vm.sources} /> : null}</>
  return (
    <div className="flex flex-col gap-4" data-testid="po-overview">
      <p className="text-sm text-muted-foreground">Where production stands right now. Every number opens the list of POs behind it.</p>
      {vm.posError ? <ErrorBox testid="po-pos-error" title={vm.posError.title} text={vm.posError.text} note={vm.posError.note} onRetry={actions.retryPos} /> : null}
      {vm.legacy ? <Alert data-testid="po-legacy"><AlertDescription className="flex flex-col items-start gap-2"><span>{vm.legacy.text}</span><Button size="sm" variant="outline" className="h-9" onClick={actions.openLegacy}>{vm.legacy.btn}</Button></AlertDescription></Alert> : null}
      <Tiles tiles={vm.tiles || []} vm={vm} actions={actions} scope="overview" />
      <AttentionCard a={vm.attention as Attention} vm={vm} actions={actions} limit={5} />
      <QcCard q={vm.qc as Qc} vm={vm} actions={actions} />
      <HealthSummary h={vm.health as Health} actions={actions} />
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" className="h-9" data-act="open-monitor" onClick={() => actions.goTab('monitor')}>Open Monitor</Button><Refresh actions={actions} /></div>
      {vm.quality ? <p className="text-xs text-muted-foreground" data-testid="po-quality">{vm.quality}</p> : null}
      {vm.sources ? <SourcesCard s={vm.sources} /> : null}
    </div>
  )
}

/* ───────────── Monitor ───────────── */
function MonitorView({ vm, actions }: { vm: ProdVm; actions: Actions }) {
  const rg = vm.range
  const [f, setF] = useState(rg ? rg.from : '')
  const [t, setT] = useState(rg ? rg.to : '')
  if (vm.loading || !rg) return <Loading testid="po-loading" />
  const bars = vm.stages ? stageBars(vm.stages) : null
  return (
    <div className="flex flex-col gap-4" data-testid="po-monitor">
      <div className="flex items-start justify-between gap-2"><p className="text-sm text-muted-foreground">Pipeline, units afloat, delays and what needs attention. Every number opens the list of POs behind it.</p><Refresh actions={actions} /></div>
      <Card size="sm" data-testid="po-range"><CardContent className="flex flex-col gap-2">
        <div role="group" aria-label="Date range" className="flex flex-wrap gap-2">{rg.presets.map(p => <ToggleButton key={p.key} size="sm" className="h-9" pressed={rg.preset === p.key} data-range={p.key} onClick={() => actions.setRange(p.key)}>{p.label}</ToggleButton>)}</div>
        {rg.preset === 'custom' ? (
          <div className="flex flex-wrap items-center gap-2"><Input type="date" aria-label="From" className="h-9 w-40" value={f} onChange={e => setF(e.target.value)} /><span aria-hidden>{'\u2013'}</span><Input type="date" aria-label="To" className="h-9 w-40" value={t} onChange={e => setT(e.target.value)} /><Button size="sm" className="h-9" onClick={() => actions.applyRange(f, t)}>Apply</Button></div>
        ) : null}
        <p className={'text-xs ' + (rg.bad ? 'font-medium text-destructive-soft-foreground' : 'text-muted-foreground')} data-testid="po-range-cap">{rg.bad ? rg.error : 'Showing: ' + rg.label + '.'} The &ldquo;In range&rdquo; tiles follow this; the &ldquo;Now&rdquo; tiles are snapshots and do not.</p>
      </CardContent></Card>
      {vm.posError ? <ErrorBox testid="po-pos-error" title={vm.posError.title} text={vm.posError.text} note={vm.posError.note} onRetry={actions.retryPos} /> : vm.asOf ? <p className="text-xs text-muted-foreground" data-testid="po-asof">{vm.asOf}</p> : null}
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Right now</h3>
      <Tiles tiles={vm.now || []} vm={vm} actions={actions} scope="now" />
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">In range</h3>
      <Tiles tiles={vm.inRange || []} vm={vm} actions={actions} scope="range" />
      <Card size="sm" data-testid="po-stages"><CardHeader><CardTitle className="text-base">Pipeline by stage</CardTitle><CardDescription>Open POs at each stage, right now</CardDescription></CardHeader><CardContent>
        {bars ? <ul className="flex flex-col gap-2">{bars.map((b: { key: string; label: string; n: number; pct: number }) => (
          <li key={b.key} data-testid="po-stage" data-stage={b.key} data-n={b.n} className="grid grid-cols-[5.5rem_1fr_2rem] items-center gap-3 text-sm"><span>{b.label}</span>
            <span aria-hidden className="h-2 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: b.pct + '%' }} /></span><span className="text-end tabular-nums">{b.n}</span></li>))}</ul>
          : <p className="text-sm text-muted-foreground">{vm.stagesNote}</p>}
      </CardContent></Card>
      <AttentionCard a={vm.attention as Attention} vm={vm} actions={actions} limit={ATT_PART} />
      <QcCard q={vm.qc as Qc} vm={vm} actions={actions} only />
      <HealthSummary h={vm.health as Health} actions={actions} monitor />
      <Card size="sm" data-testid="po-settings"><CardHeader><CardTitle className="text-base">Settings in use</CardTitle></CardHeader><CardContent><dl className="flex flex-col gap-1 text-sm">{(vm.settings || []).map(s => <div key={s.k} className="flex justify-between gap-3"><dt className="text-muted-foreground">{s.k}</dt><dd className="text-end">{s.v}</dd></div>)}</dl></CardContent></Card>
      {vm.quality ? <p className="text-xs text-muted-foreground" data-testid="po-quality">{vm.quality}</p> : null}
    </div>
  )
}

/* ───────────── Calendar (read-only) ───────────── */
function ChipCard({ c, tray }: { c: Chip; tray?: boolean }) {
  return (
    <div data-testid="po-chip" data-po={c.poId} className="flex flex-col gap-0.5 rounded-md bg-muted px-2 py-1 text-xs">
      <span className="flex justify-between gap-2"><b>{c.poId}</b><span className="tabular-nums">{c.units !== null ? c.units + ' pcs' : 'qty ?'}</span></span>
      <span className="truncate">{c.article}</span>
      {!tray ? <span className="truncate text-muted-foreground">{c.master || 'No master'}</span> : null}
      <span className="flex flex-wrap gap-1">
        {c.lock ? <Badge variant="outline" className="h-auto gap-1 py-0"><Lock aria-hidden className="size-3" />Locked</Badge> : null}
        {c.spill ? <StatusChip tone="pending" label="Spills" /> : null}
        {!tray && !c.workday ? <StatusChip tone="pending" label="Non-working day" /> : null}
        {tray && c.requested ? <Badge variant="outline" className="h-auto py-0">Wanted {c.requested}</Badge> : null}
      </span>
      {c.mark ? <span className="text-muted-foreground">{c.mark}</span> : null}
    </div>
  )
}
function CalendarView({ vm, actions }: { vm: ProdVm; actions: Actions }) {
  const cal = vm.calendar
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  if (vm.error || !cal) return <ErrorBox testid="po-cal-error" title={vm.error ? vm.error.title : 'The calendar cannot be drawn'} text={vm.error ? vm.error.text : ''} note={vm.error ? vm.error.note : ''} onRetry={actions.calRetry} />
  const match = (c: Chip) => chipMatches(c, q)
  const total = cal.days.reduce((a, d) => a + d.chips.length, 0) + cal.tray.length
  const hit = cal.days.reduce((a, d) => a + d.chips.filter(match).length, 0) + cal.tray.filter(match).length
  const todayList = cal.todayChips.filter(match)
  const tray = cal.tray.filter(match)
  const limit = cal.view === 'month' ? 3 : 99
  return (
    <div className="flex flex-col gap-4" data-testid="po-calendar" data-cal-view={cal.view}>
      <Alert data-testid="po-cal-viewonly"><Eye aria-hidden /><AlertTitle>View only here</AlertTitle><AlertDescription className="flex flex-col items-start gap-2"><span>Moving or planning a job (drag, or Move to) is a write and stays in today&rsquo;s Calendar.</span><Button size="sm" variant="outline" className="h-9" data-act="open-old" onClick={actions.openOld}>Move or plan jobs</Button></AlertDescription></Alert>
      {!cal.capKnown ? <ErrorBox testid="po-cal-cap" title="Capacity and skip days unknown" text={cal.capNote} onRetry={actions.calRetry} /> : null}
      {cal.truncated ? <p className="text-xs text-muted-foreground">The list of cutting jobs was cut at its limit, so the oldest jobs may be missing.</p> : null}
      {cal.cancelled ? <p className="text-xs text-muted-foreground">{cal.cancelled} planned job{cal.cancelled === 1 ? ' belongs' : 's belong'} to cancelled POs and {cal.cancelled === 1 ? 'is' : 'are'} not shown.</p> : null}
      <div className="grid gap-3 md:grid-cols-2">
        <Card size="sm" data-testid="po-cal-today"><CardHeader><CardTitle className="text-sm">Today in cutting {'\u00b7'} {cal.todayLabel}</CardTitle></CardHeader><CardContent className="flex flex-col gap-2">
          {!cal.todayChips.length ? <p className="text-sm text-muted-foreground">Nothing is planned for today.</p> : !todayList.length ? <p className="text-sm text-muted-foreground">No job planned for today matches the search.</p> : todayList.map(c => <ChipCard key={c.poId} c={c} />)}
          <Button size="sm" variant="outline" className="h-9 self-start" onClick={() => actions.goTab('cutting')}>Open Today&rsquo;s Cutting</Button>
        </CardContent></Card>
        <Card size="sm" data-testid="po-cal-tray"><CardHeader><CardTitle className="text-sm">Not planned yet ({cal.posLoaded ? cal.trayTotal : '?'})</CardTitle><CardDescription>Released POs still waiting to be cut, with no planned date. Reserved POs are not listed.</CardDescription></CardHeader><CardContent className="flex flex-col gap-2">
          {!cal.posLoaded ? <><p className="text-sm text-muted-foreground">No POs are loaded on this device, so this list cannot be built. It is not &ldquo;nothing to plan&rdquo;.</p><Button size="sm" variant="outline" className="h-9 self-start" onClick={() => actions.calReload()}>Reload POs</Button></>
            : !cal.trayTotal ? <p className="text-sm text-muted-foreground">Every released PO waiting to be cut has a planned date.</p> : !tray.length ? <p className="text-sm text-muted-foreground">No unplanned PO matches the search.</p>
              : <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{tray.slice(0, 40).map(c => <ChipCard key={c.poId} c={c} tray />)}</div>}
          {tray.length > 40 ? <p className="text-xs text-muted-foreground">and {tray.length - 40} more (the first 40 are shown).</p> : null}
        </CardContent></Card>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="icon" variant="outline" className="size-9" aria-label={cal.view === 'week' ? 'Previous week' : 'Previous month'} onClick={() => actions.calNav('prev')}><ChevronLeft aria-hidden /></Button>
        <Button size="sm" variant="outline" className="h-9" onClick={() => actions.calNav('today')}>Today</Button>
        <Button size="icon" variant="outline" className="size-9" aria-label={cal.view === 'week' ? 'Next week' : 'Next month'} onClick={() => actions.calNav('next')}><ChevronRight aria-hidden /></Button>
        <h3 className="text-base font-semibold" data-testid="po-cal-label">{cal.label}</h3>
        {!cal.phone ? <div role="group" aria-label="Calendar view" className="ms-auto flex gap-2">{['month', 'week'].map(v => <ToggleButton key={v} size="sm" className="h-9" pressed={cal.view === v} data-cal={v} onClick={() => actions.calView(v)}>{v === 'month' ? 'Month' : 'Week'}</ToggleButton>)}</div> : null}
      </div>
      <div className="relative" role="search"><Search aria-hidden className="pointer-events-none absolute start-2.5 top-2.5 size-4 text-muted-foreground" /><Input aria-label="Search the calendar by PO number, article or master" placeholder="Search PO, article or master" className="h-9 ps-8" value={q} onChange={e => setQ(e.target.value)} />
        {q ? <span role="status" className="absolute end-2.5 top-2 text-xs text-muted-foreground" data-testid="po-cal-count">{hit} of {total} match</span> : null}</div>
      <div data-testid="po-cal-grid" className="flex flex-col gap-1.5">
        <div aria-hidden className="hidden grid-cols-7 gap-1.5 text-xs font-medium text-muted-foreground sm:grid">{cal.weekdays.map(w => <span key={w} className="px-1">{w}</span>)}</div>
        {(weeks(cal.days) as Day[][]).map(wk => (
          <div key={wk[0].day} className="grid grid-cols-1 gap-1.5 sm:grid-cols-7">
            {wk.map((d: Day) => {
              const shown = d.chips.filter(match)
              const isToday = d.day === cal.today
              const pct = loadPct(d.planned, d.cap)
              return (
                <div key={d.day} data-testid="po-cal-day" data-day={d.day} data-over={d.over ? '1' : undefined} aria-label={d.full + (isToday ? ', today' : '') + (d.why ? ', ' + d.why : '') + ', ' + d.planned + ' pieces planned' + (d.cap !== null ? ' of ' + d.cap : '') + (d.over ? ', over capacity by ' + d.overBy : '')}
                  className={'flex min-h-16 flex-col gap-1 rounded-lg border p-1.5 ' + (d.out ? 'opacity-60 ' : '') + (d.work ? 'bg-card ' : 'bg-muted ') + (isToday ? 'ring-2 ring-primary ' : '') + (d.over ? 'border-destructive' : 'border-border')}>
                  <div className="flex items-center justify-between gap-1 text-xs"><span className="font-semibold">{d.label}{isToday ? ' \u00b7 Today' : ''}{d.why ? ' \u2014 ' + d.why : ''}</span></div>
                  {d.chips.length || d.planned ? (
                    <div className="flex flex-col gap-0.5 text-[11px]">
                      <span className={d.over ? 'font-medium text-destructive-soft-foreground' : 'text-muted-foreground'}>{d.cap === null ? d.planned + ' pcs planned (capacity unknown)' : d.planned + ' / ' + d.cap + ' pcs'}</span>
                      {d.cap !== null ? <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted"><span className={'block h-full rounded-full ' + (d.over ? 'bg-destructive' : 'bg-primary')} style={{ width: pct + '%' }} /></span> : null}
                      {d.over ? <StatusChip tone="uncleared" label={'Over capacity by ' + d.overBy} /> : null}
                      {d.unknown ? <span className="text-muted-foreground">{d.unknown} job{d.unknown === 1 ? '' : 's'} with quantity not known</span> : null}
                    </div>
                  ) : null}
                  {shown.slice(0, open === d.day ? 99 : limit).map(c => <ChipCard key={c.poId} c={c} />)}
                  {shown.length > limit && open !== d.day ? <Button size="sm" variant="ghost" className="h-9" aria-label={(shown.length - limit) + ' more jobs on ' + d.full + ': open the week'} onClick={() => { setOpen(d.day); actions.calWeek(d.day) }}>+{shown.length - limit} more</Button> : null}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

/* ───────────── Reports ───────────── */
/** A text field that applies its value when the person pauses, presses Enter or leaves it, and keeps the cursor when the page repaints. */
function DraftInput({ value, onCommit, label, placeholder, className }: { value: string; onCommit: (v: string) => void; label: string; placeholder?: string; className?: string }) {
  const [d, setD] = useState(value)
  const ref = useRef<HTMLInputElement>(null)
  const typing = useRef(0)
  useEffect(() => { setD(value) }, [value])
  useLayoutEffect(() => {
    const el = ref.current
    if (el && Date.now() - typing.current < 1500 && document.activeElement !== el && el.isConnected) { el.focus(); const n = el.value.length; try { el.setSelectionRange(n, n) } catch (e) { /* not a text input */ } }
  })
  useEffect(() => {
    if (d === value) return
    const t = setTimeout(() => onCommit(d), 600)
    return () => clearTimeout(t)
  }, [d]) // eslint-disable-line react-hooks/exhaustive-deps
  return <Input ref={ref} aria-label={label} placeholder={placeholder} className={className} value={d} onChange={e => { typing.current = Date.now(); setD(e.target.value) }} onBlur={() => { if (d !== value) onCommit(d) }} onKeyDown={e => { if (e.key === 'Enter' && d !== value) onCommit(d) }} />
}
function CellView({ c }: { c: Cell }) {
  if (c.bar !== null) return <span aria-hidden className="block h-2 w-24 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: c.bar + '%' }} /></span>
  if (c.verdict === 'within') return <StatusChip tone="cleared" label={c.t.replace(/^\S+\s/, '')} />
  if (c.verdict === 'over' || c.verdict === 'under') return <StatusChip tone="pending" label={c.t.replace(/^\S+\s/, '')} />
  return <span className={c.nodata ? 'text-muted-foreground' : ''}>{c.t}</span>
}
function ReportSection({ s, actions }: { s: Section; actions: Actions }) {
  const part = usePart(s.rows, REPORT_PART)
  return (
    <Card size="sm" data-testid="po-report-sec" data-sec={s.id} data-state={s.state}>
      <CardHeader><CardTitle className="text-base">{s.title}</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-2">
        {s.state !== 'ok' ? <p role={s.state === 'unavailable' ? 'alert' : undefined} className={'text-sm ' + (s.state === 'unavailable' ? 'font-medium text-destructive-soft-foreground' : 'text-muted-foreground')}>{s.message || 'no data yet'}</p> : (
          <>
            <Table>
              <TableHeader><TableRow>{s.columns.map(c => <TableHead key={c.k} className={c.n ? 'text-end' : ''}>{c.l}</TableHead>)}<TableHead>POs</TableHead></TableRow></TableHeader>
              <TableBody>
                {part.rows.map(r => (
                  <TableRow key={r.key} data-testid="po-report-row" data-key={r.key} data-selected={s.selected === r.key ? '1' : undefined} className={r.flag ? 'bg-destructive-soft' : ''}>
                    {r.cells.map((c, i) => <TableCell key={i} className={'whitespace-normal ' + (s.columns[i].n ? 'text-end tabular-nums' : '')}><CellView c={c} /></TableCell>)}
                    <TableCell>{r.pos ? <Button size="sm" variant="outline" className="h-9" aria-expanded={s.selected === r.key} aria-label={'Show the ' + r.pos + ' PO(s) behind ' + (r.cells[0] ? r.cells[0].t : '')} onClick={() => actions.rptSelect(s.id, r.key)}>POs ({r.pos})</Button> : <span className="text-muted-foreground">{'\u2014'}</span>}</TableCell>
                  </TableRow>
                ))}
                {s.foot ? <TableRow data-testid="po-report-foot" className="font-semibold">{s.foot.map((c, i) => <TableCell key={i} className={s.columns[i].n ? 'text-end tabular-nums' : ''}><CellView c={c} /></TableCell>)}<TableCell /></TableRow> : null}
              </TableBody>
            </Table>
            <MoreBar shown={part.shown} total={s.rows.length} left={part.left} size={REPORT_PART} onMore={part.more} testid={'po-report-' + s.id} />
            {s.notes.map(n => <p key={n} className="text-xs text-muted-foreground">{n}</p>)}
            {s.selected ? (() => {
              const row = s.rows.find(r => r.key === s.selected)
              if (!row || !row.poRows) return null
              return (
                <div data-testid="po-report-pos" className="rounded-lg border border-border p-2">
                  <div className="flex items-center justify-between gap-2"><h4 className="text-sm font-semibold">POs behind: {row.cells[0] ? row.cells[0].t : ''} ({row.poRows.length})</h4><Button size="sm" variant="outline" className="h-9" data-act="close-pos" onClick={() => actions.rptSelect(s.id, row.key)}>Close</Button></div>
                  <Table>
                    <TableHeader><TableRow>{['PO', 'Article', 'Name', 'Ordered', 'Stage', 'Master', 'Cut day', 'Cut pieces', ''].map(h => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader>
                    <TableBody>{row.poRows.map(p => <TableRow key={p.fb}><TableCell className="font-semibold">{p.id}</TableCell><TableCell>{p.code}</TableCell><TableCell className="whitespace-normal">{p.name}</TableCell><TableCell className="text-end tabular-nums">{p.qty}</TableCell><TableCell>{p.stage}</TableCell><TableCell>{p.master}</TableCell><TableCell>{p.cutDay}</TableCell><TableCell className="text-end tabular-nums">{p.cutUnits}</TableCell><TableCell><Button size="sm" variant="outline" className="h-9" aria-label={'Open ' + p.id} onClick={() => actions.rptOpenPo(p.fb)}>Open PO</Button></TableCell></TableRow>)}</TableBody>
                  </Table>
                </div>
              )
            })() : null}
          </>
        )}
      </CardContent>
    </Card>
  )
}
function ReportsView({ vm, actions }: { vm: ProdVm; actions: Actions }) {
  const r = vm.reports
  if (vm.loading || !r) return <Loading testid="po-loading" />
  const NONE = '__all'
  const modes: [string, string][] = [['day', 'Day'], ['week', 'Week'], ['custom', 'Custom'], ['all', 'All dates']]
  const bad = r.notices.some(n => n.level === 'bad')
  return (
    <div className="flex flex-col gap-4" data-testid="po-reports">
      <p className="text-sm text-muted-foreground">Cutting by day, week and master; consumption against the standard; season, lead time and delay. Read-only {'\u2013'} nothing here changes a PO.</p>
      <Card size="sm" data-testid="po-report-filters"><CardContent className="flex flex-col gap-3">
        <div role="group" aria-label="Range" className="flex flex-wrap gap-2">{modes.map(([k, l]) => <ToggleButton key={k} size="sm" className="h-9" pressed={r.mode === k} data-mode={k} onClick={() => actions.rptMode(k)}>{l}</ToggleButton>)}</div>
        <div className="flex flex-wrap items-end gap-2">
          {r.mode === 'day' || r.mode === 'week' ? (
            <>
              <Button size="icon" variant="outline" className="size-9" aria-label={'Previous ' + r.mode} data-step="-1" onClick={() => actions.rptStep(-1)}><ChevronLeft aria-hidden /></Button>
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">{r.mode === 'day' ? 'Day' : 'Week containing'}<Input type="date" className="h-9 w-40" aria-label={r.mode === 'day' ? 'Day' : 'A day in the week'} value={r.day} onChange={e => actions.rptFilter('day', e.target.value)} /></label>
              <Button size="icon" variant="outline" className="size-9" aria-label={'Next ' + r.mode} data-step="1" onClick={() => actions.rptStep(1)}><ChevronRight aria-hidden /></Button>
            </>
          ) : null}
          {r.mode === 'custom' ? (
            <>
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">From<Input type="date" className="h-9 w-40" aria-label="From" value={r.from} onChange={e => actions.rptFilter('from', e.target.value)} /></label>
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">To<Input type="date" className="h-9 w-40" aria-label="To" value={r.to} onChange={e => actions.rptFilter('to', e.target.value)} /></label>
            </>
          ) : null}
          <Select value={r.master || NONE} onValueChange={v => actions.rptFilter('master', !v || v === NONE ? '' : String(v))} items={r.masters.map(m => ({ value: m.key || NONE, label: m.label }))}>
            <SelectTrigger className="h-9 w-44" aria-label="Master"><SelectValue /></SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>{r.masters.map(m => <SelectItem key={m.key || NONE} value={m.key || NONE}>{m.label}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={r.season || NONE} onValueChange={v => actions.rptFilter('season', !v || v === NONE ? '' : String(v))} items={r.seasons.map(m => ({ value: m.key || NONE, label: m.label }))}>
            <SelectTrigger className="h-9 w-40" aria-label="Season"><SelectValue /></SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>{r.seasons.map(m => <SelectItem key={m.key || NONE} value={m.key || NONE}>{m.label}</SelectItem>)}</SelectContent>
          </Select>
          <DraftInput label="Article code (starts with)" placeholder="Article code" className="h-9 w-40" value={r.article} onCommit={v => actions.rptFilter('article', v)} />
        </div>
        <p className="text-xs text-muted-foreground" data-testid="po-report-range">Showing: {r.rangeText} {'\u00b7'} {r.filterText}</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" className="h-9" data-act="reset" onClick={actions.rptReset}>Reset filters</Button>
          <Button size="sm" variant="outline" className="h-9" data-act="reload" onClick={actions.rptReload}><RefreshCw aria-hidden />Reload from server</Button>
          <Button size="sm" className="h-9" data-act="xlsx" onClick={() => actions.rptXlsx()}><Download aria-hidden />Export Excel</Button>
          <Button size="sm" className="h-9" data-act="pdf" onClick={() => actions.rptPdf()}><Download aria-hidden />Export PDF</Button>
          <Button size="sm" variant="outline" className="h-9" data-act="wa" onClick={() => actions.rptWa()}>Share to WhatsApp</Button>
        </div>
      </CardContent></Card>
      {r.notices.length ? (
        <Alert variant={bad ? 'destructive' : 'default'} data-testid="po-report-notices"><TriangleAlert aria-hidden /><AlertTitle>{bad ? 'Some data could not be read' : 'Notes on these figures'}</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-1"><ul>{r.notices.map(n => <li key={n.text}>{n.level === 'bad' ? 'Unavailable: ' : ''}{n.text}</li>)}</ul>
            {r.sourceFailed ? <Button size="sm" variant="outline" className="h-9" data-act="retry" onClick={actions.rptRetry}>Retry</Button> : null}</AlertDescription></Alert>
      ) : null}
      {r.sections.map(s => <ReportSection key={s.id} s={s} actions={actions} />)}
    </div>
  )
}

export default function ProdOps({ vm, actions }: { vm: ProdVm; actions: Actions }) {
  const body = useMemo(() => vm.view, [vm.view])
  return (
    <div data-testid="kit-prodops" data-view={body} className="mx-auto flex max-w-6xl flex-col gap-4 p-1 pb-32 text-foreground sm:pb-24">
      <Frame vm={vm} actions={actions}>
        {vm.view === 'overview' ? <OverviewView vm={vm} actions={actions} /> : vm.view === 'monitor' ? <MonitorView vm={vm} actions={actions} /> : vm.view === 'calendar' ? <CalendarView vm={vm} actions={actions} /> : vm.view === 'reports' ? <ReportsView vm={vm} actions={actions} /> : <HealthView vm={vm} actions={actions} />}
      </Frame>
    </div>
  )
}
