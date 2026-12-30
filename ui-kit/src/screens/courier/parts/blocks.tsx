import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, CheckCircle2, ChevronDown, Info, Search } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { TableHead } from '@/components/ui/table'
import { StatusChip, type StatusTone } from '@/components/StatusChip'
import { barWidth, nextDir } from '@/logic/courier-more.js'

// Shared pieces of the PostEx, Courier Settings and Bridge screens. Drawing only: no numbers are worked out here.
export type Tone = StatusTone | null
export type Sort = { key: string; dir: string }
export type Todo = { key: string; tone: string; text: string; help: string }

/** Phone layout below 640px, like the other kit screens. */
export function usePhone() {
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

export function Help({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" size="icon" className="size-11 shrink-0 sm:size-10 text-muted-foreground" aria-label={label} />}><Info aria-hidden /></PopoverTrigger>
      <PopoverContent align="start" className="text-[15px] leading-relaxed">{children}</PopoverContent>
    </Popover>
  )
}

/** A stage or state: icon and word. No status colour (cancelled, unknown) = a plain badge. */
export function Chip({ tone, label }: { tone: Tone; label: string }) {
  return tone ? <StatusChip tone={tone} label={label} /> : <Badge variant="outline" className="h-auto py-1">{label}</Badge>
}

export function Tile({ label, value, sub, testid }: { label: string; value: string; sub?: string; testid: string }) {
  return (
    <Card size="sm" data-testid={testid} className="min-w-0 gap-1 py-3">
      <CardContent className="flex flex-col gap-1 px-3">
        <span className="text-sm text-muted-foreground">{label}</span>
        <span className="text-xl font-semibold tabular-nums [overflow-wrap:anywhere] sm:text-2xl" data-testid={testid + '-n'}>{value}</span>
        {sub ? <span className="text-sm text-muted-foreground">{sub}</span> : null}
      </CardContent>
    </Card>
  )
}

/** The one action banner of a screen. */
export function ActionCard({ items, onShow, showLabel, help }: { items: Todo[]; onShow?: (key: string) => void; showLabel?: (key: string) => string; help: string }) {
  return (
    <Card size="sm" data-testid="act-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">Needs action {items.length ? <Badge data-testid="act-count">{items.length}</Badge> : null}<Help label="What is on this list">{help}</Help></CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-[15px]">
        {items.length ? items.map(x => (
          <div key={x.key} data-testid="act-line" data-key={x.key} className="flex flex-col gap-2 border-t pt-3 first:border-t-0 first:pt-0 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="flex items-start gap-2 font-medium"><StatusDot tone={x.tone as StatusTone} /><span className="min-w-0 [overflow-wrap:anywhere]">{x.text}</span></span>
              {x.help ? <span className="text-sm text-muted-foreground">{x.help}</span> : null}
            </div>
            {onShow ? <Button variant="outline" className="h-11 sm:h-10 self-start sm:self-auto" data-testid="act-show" onClick={() => onShow(x.key)}>{showLabel ? showLabel(x.key) : 'Show'}</Button> : null}
          </div>
        )) : <p role="status" className="flex items-center gap-2 text-muted-foreground" data-testid="act-none"><CheckCircle2 aria-hidden className="size-4 text-success" />Nothing needs action.</p>}
      </CardContent>
    </Card>
  )
}
function StatusDot({ tone }: { tone: StatusTone }) { return <span className="mt-0.5 shrink-0"><StatusChip tone={tone} label={tone === 'uncleared' ? 'Problem' : 'Pending'} /></span> }

export function HowCounted({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Collapsible className="rounded-xl border">
      <CollapsibleTrigger className="group flex min-h-11 w-full items-center justify-between gap-2 px-4 text-left text-[15px] font-medium" data-testid="how">{title}<ChevronDown aria-hidden className="size-4 shrink-0 transition-transform group-data-panel-open:rotate-180" /></CollapsibleTrigger>
      <CollapsibleContent><div className="flex flex-col gap-2 px-4 pb-4 text-[15px] text-muted-foreground">{children}</div></CollapsibleContent>
    </Collapsible>
  )
}

const FILL: Record<string, string> = { cleared: 'bg-success', pending: 'bg-warning', uncleared: 'bg-destructive' }
const fillOf = (tone: Tone) => (tone ? FILL[tone] : 'bg-muted-foreground')

/** Horizontal bars, every one with its own words and number (so the colour is never the only sign). */
export function Bars({ rows, testid }: { rows: { key: string; label: string; value: number; text: string; note?: string; tone: Tone }[]; testid: string }) {
  const max = Math.max(0, ...rows.map(r => r.value))
  return (
    <div className="flex flex-col gap-3" data-testid={testid}>
      {rows.map(r => (
        <div key={r.key} data-testid={testid + '-row'} data-key={r.key} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 text-[15px] sm:grid-cols-[10rem_1fr_9rem]">
          <span>{r.label}</span>
          <span className="text-right tabular-nums sm:order-3"><b className="font-semibold">{r.text}</b>{r.note ? <span className="text-sm text-muted-foreground"> {r.note}</span> : null}</span>
          <span className="col-span-2 h-3 overflow-hidden rounded-full bg-muted sm:order-2 sm:col-span-1" aria-hidden="true"><span className={'block h-full rounded-full ' + fillOf(r.tone)} style={{ width: barWidth(r.value, max).toFixed(1) + '%' }} /></span>
        </div>
      ))}
    </div>
  )
}

/** Upright columns with the value on top and the group below. */
export function Columns({ rows, testid }: { rows: { key: string; label: string; value: number; text: string; note?: string }[]; testid: string }) {
  const max = Math.max(0, ...rows.map(r => r.value))
  return (
    <ol className="flex items-end gap-2" data-testid={testid}>
      {rows.map(r => (
        <li key={r.key} data-testid={testid + '-col'} className="flex min-w-0 flex-1 flex-col items-center gap-1 text-center">
          <span className="text-sm font-semibold tabular-nums">{r.text}</span>
          <span aria-hidden="true" className="w-full max-w-12 rounded-t bg-primary" style={{ height: r.value > 0 ? Math.max(3, (110 * r.value) / (max || 1)) : 0 }} />
          <span className="w-full border-t pt-1 text-xs text-muted-foreground sm:text-sm">{r.label}</span>
          {r.note ? <span className="text-xs text-muted-foreground">{r.note}</span> : null}
        </li>
      ))}
    </ol>
  )
}

export function SortHead({ k, label, sort, onSort, right }: { k: string; label: string; sort: Sort; onSort: (s: Sort) => void; right?: boolean }) {
  const on = sort.key === k, Icon = !on ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown
  return (
    <TableHead aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={right ? 'text-right' : ''}>
      <Button variant="ghost" className={'h-11 sm:h-10 px-2 ' + (right ? '-mr-2' : '-ml-2')} data-testid={'sort-' + k} onClick={() => onSort(nextDir(sort, k))}>{label}<Icon aria-hidden className={on ? '' : 'opacity-40'} /></Button>
    </TableHead>
  )
}

export function SearchBox({ value, onChange, label, id }: { value: string; onChange: (v: string) => void; label: string; id: string }) {
  return (
    <InputGroup className="h-11 sm:max-w-sm">
      <InputGroupAddon><Search aria-hidden /></InputGroupAddon>
      <InputGroupInput id={id} type="search" inputMode="search" autoComplete="off" className="h-full text-base" aria-label={label} placeholder={label} value={value} onChange={e => onChange(e.target.value)} />
    </InputGroup>
  )
}

/** "Showing 25 of 300" and Show more. */
export function More({ shown, total, size, onMore }: { shown: number; total: number; size: number; onMore: (n: number) => void }) {
  if (!total) return null
  return (
    <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
      <span data-testid="showing" role="status">Showing {Math.min(shown, total).toLocaleString('en-US')} of {total.toLocaleString('en-US')}</span>
      {total > shown ? <Button variant="outline" className="h-11 sm:h-10" data-testid="more" onClick={() => onMore(shown + size)}>Show more</Button> : null}
    </div>
  )
}

export function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[8.5rem_1fr] gap-x-3 gap-y-2.5 text-[15px]">
      {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 [overflow-wrap:anywhere]">{v}</dd></div>)}
    </dl>
  )
}
export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div role="status" data-testid="empty" className="flex flex-col items-center gap-2 py-8 text-center text-[15px] text-muted-foreground"><span className="font-medium text-foreground">{title}</span>{children}</div>
}
export function Section({ title, sub, extra, children, testid }: { title: string; sub?: string; extra?: React.ReactNode; children: React.ReactNode; testid?: string }) {
  return (
    <Card size="sm" data-testid={testid} className="min-w-0">
      <CardHeader><CardTitle className="text-lg">{title}</CardTitle>{sub ? <CardDescription className="text-[15px]">{sub}</CardDescription> : null}{extra}</CardHeader>
      <CardContent className="flex flex-col gap-4">{children}</CardContent>
    </Card>
  )
}
