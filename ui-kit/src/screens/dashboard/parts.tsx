import { createContext, useContext, type ComponentType, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, CircleDashed, Clock, DatabaseZap, Inbox, Hourglass } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'
import { rollRows } from '@/logic/dashboard.js'
import type { DashAction, Person, Tone } from './types'

// Shared across the screen: whether Review notes is on, and where a button's request goes (view-only in this phase).
export type LoanApproveCtx = { enabled: boolean; send?: (body: unknown) => Promise<{ status: number | null; body: unknown }>; refresh?: () => void }
export const DashCtx = createContext<{ notes: boolean; onAction: (a: DashAction) => void; loan: LoanApproveCtx }>({ notes: false, onAction: () => {}, loan: { enabled: false } })
export const useDash = () => useContext(DashCtx)

const TONE: Record<Tone, string> = {
  ok: 'bg-success-soft text-success-soft-foreground', bad: 'bg-destructive-soft text-destructive-soft-foreground',
  wait: 'bg-warning-soft text-warning-soft-foreground', none: 'bg-muted text-muted-foreground',
}
const STATUS: Record<Tone, string> = { ok: 'cleared', bad: 'uncleared', wait: 'pending', none: 'none' }
const ICON: Record<Tone, ComponentType<{ className?: string }>> = { ok: CheckCircle2, bad: AlertTriangle, wait: Clock, none: CircleDashed }

export function Pill({ tone, children, icon = true, className }: { tone: Tone; children: ReactNode; icon?: boolean; className?: string }) {
  const I = ICON[tone]
  return <Badge variant="outline" data-status={STATUS[tone]} className={cn('border-transparent', TONE[tone], className)}>{icon ? <I aria-hidden className="size-3" /> : null}{children}</Badge>
}
export const Dot = ({ tone }: { tone: Tone }) => <span aria-hidden className={cn('inline-block size-2 shrink-0 rounded-full', tone === 'ok' && 'bg-success', tone === 'bad' && 'bg-destructive', tone === 'wait' && 'bg-warning', tone === 'none' && 'bg-muted-foreground/50')} />

export function Prov({ text }: { text: string }) {
  return <span className="inline-flex max-w-full items-start gap-1.5 text-start text-xs text-muted-foreground"><DatabaseZap aria-hidden className="mt-0.5 size-3 shrink-0" /><span>{text}</span></span>
}

/** A card with a title, an optional description and action, and (Review notes on) the line saying where its numbers come from. */
export function Block({ title, desc, action, prov, children, className, bodyClass, id }: { title: string; desc?: string; action?: ReactNode; prov?: string; children: ReactNode; className?: string; bodyClass?: string; id?: string }) {
  const { notes } = useDash()
  return (
    <Card className={cn('min-w-0', className)} data-block={id || title}>
      <CardHeader>
        <CardTitle className={cn(action && 'max-sm:col-span-2')}>{title}</CardTitle>
        {desc ? <CardDescription className={cn(action && 'max-sm:col-span-2')}>{desc}</CardDescription> : null}
        {action ? <CardAction className="max-sm:col-span-2 max-sm:col-start-1 max-sm:row-start-3 max-sm:mt-2 max-sm:justify-self-start">{action}</CardAction> : null}
      </CardHeader>
      <CardContent className={cn('min-w-0', bodyClass)}>{children}</CardContent>
      {prov && notes ? <div className="border-t px-4 py-2" data-testid="prov"><Prov text={prov} /></div> : null}
    </Card>
  )
}

/** The honest empty state: no number, and the reason when the function gave one. */
export function NotAvailable({ why, className }: { why?: string; className?: string }) {
  return (
    <div data-testid="not-available" className={cn('flex items-start gap-2.5 rounded-lg border border-dashed p-4 text-sm text-muted-foreground', className)}>
      <Hourglass aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0"><div className="font-medium text-foreground">Not available yet</div>{why ? <div className="mt-0.5 text-xs">{why}</div> : null}</div>
    </div>
  )
}
export const Empty = ({ text }: { text: string }) => <div className="flex items-center gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground"><Inbox aria-hidden className="size-4" />{text}</div>

export function Tile({ label, value, sub, tone = 'none', className }: { label: string; value: ReactNode; sub?: string; tone?: Tone; className?: string }) {
  return (
    <div className={cn('min-w-0 rounded-lg border bg-card p-3', className)}>
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Dot tone={tone} /><span className="truncate">{label}</span></div>
      <div className="mt-1 text-2xl font-semibold tabular-nums leading-none">{value}</div>
      {sub ? <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">{sub}</div> : null}
    </div>
  )
}

export function Meter({ value, max = 100, tone = 'none', className, label }: { value: number; max?: number; tone?: Tone; className?: string; label?: string }) {
  const bg = tone === 'ok' ? 'bg-success' : tone === 'bad' ? 'bg-destructive' : tone === 'wait' ? 'bg-warning' : 'bg-foreground/70'
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0
  return <div role="meter" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} className={cn('h-1.5 w-full overflow-hidden rounded-full bg-muted', className)}><div className={cn('h-full rounded-full', bg)} style={{ width: `${pct}%` }} /></div>
}

export const Initial = ({ name, className }: { name: string; className?: string }) => <Avatar className={cn('size-8', className)}><AvatarFallback className="text-xs">{(name || '?')[0]}</AvatarFallback></Avatar>

/** The people of the caller's scope, one row each, from the response's own attendance block. */
export function Roll({ people, title }: { people: Person[]; title: string }) {
  const rows = rollRows(people)
  if (!rows.length) return <Empty text="Nobody to show." />
  return (
    <ul className="flex flex-col divide-y" aria-label={title}>
      {rows.map((p: { id: string; name: string; role: string; tone: string; word: string }) => (
        <li key={p.id} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
          <Initial name={p.name} />
          <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{p.name}</div><div className="truncate text-xs text-muted-foreground">{p.role}</div></div>
          <Pill tone={p.tone as Tone}>{p.word}</Pill>
        </li>
      ))}
    </ul>
  )
}

export { axis, CH } from './chart-consts'
export const grid12 = 'grid min-w-0 items-start gap-4 @3xl:grid-cols-12'
