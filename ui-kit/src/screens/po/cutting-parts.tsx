import type { ReactNode } from 'react'
import { ArrowLeft, CircleAlert, CircleDashed, TriangleAlert } from 'lucide-react'
import { StatusChip } from '@/components/StatusChip'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

// Shared by the cutting screens (CuttingSheet, CuttingEntry): the bar over the PO, the strips under it and the words of today's read-only notes.
// js/po-entry.js makes the model; a press goes to one of its actions, which calls today's own function.
export type Btn = { act: string; label: string; key?: boolean }
export type Notice = { id: string; tone: 'bad' | 'warn' | 'plain'; text: string; extra: string; btns: Btn[] }
export type Bar = {
  back: string; id: string; name: string; st: string; stText: string; overdue: string; hold: string; due: string; save: string; dirty: boolean; seeSheet: string; print: string
  start: { label: string; key: boolean } | null
}
export type Notes = { title: string; text: string; added: { by: string; text: string }[] } | null
export type Ro = { canEnter: boolean; manager: boolean } | ''
export type Base = { key: string; name: string; edit: boolean; bar: Bar; notices: Notice[]; ro: Ro; notes: Notes; busy: boolean }
export type Common = { say: (key: string, params?: Record<string, unknown>) => string; back: () => void; go: (view: string) => void; print: () => void; showNewest: () => void; keepUse: () => void; keepDrop: () => void }

export const TALL = 'h-10 pointer-coarse:h-12'

export function Note({ tone, children, id, live }: { tone: 'warn' | 'bad' | 'plain'; children: ReactNode; id?: string; live?: 'status' | 'alert' }) {
  const Icon = tone === 'plain' ? CircleDashed : tone === 'warn' ? TriangleAlert : CircleAlert
  return (
    <Alert id={id} role={live} className={cn('scroll-mt-20 border-transparent', tone === 'warn' ? 'bg-warning-soft text-warning-soft-foreground' : tone === 'bad' ? 'bg-destructive-soft text-destructive-soft-foreground' : 'bg-muted text-foreground')}>
      <Icon aria-hidden /><AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 text-current">{children}</AlertDescription>
    </Alert>
  )
}

export function TopBar({ b, a, children }: { b: Bar; a: Common; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="cutting-bar">
      <Button id="poe-back" variant="outline" className={TALL} onClick={a.back}><ArrowLeft aria-hidden />{b.back}</Button>
      <h1 className="min-w-0 text-xl leading-tight font-semibold [overflow-wrap:anywhere]">{b.id}{b.name ? ' · ' + b.name : ''}</h1>
      {b.st === 'live' ? <StatusChip tone="cleared" label={b.stText} /> : <Badge variant="secondary" className="h-auto py-1">{b.stText}</Badge>}
      {b.overdue ? <StatusChip tone="uncleared" label={b.overdue} /> : null}
      {b.hold ? <StatusChip tone="pending" label={b.hold} /> : null}
      {b.due ? <span className="text-sm text-muted-foreground">{b.due}</span> : null}
      {b.save ? <span id="poe-save-state" data-dirty={b.dirty}><StatusChip tone={b.dirty ? 'pending' : 'cleared'} label={b.save} /></span> : null}
      <span className="flex-1" />
      <div className="flex flex-wrap items-center gap-2">
        {b.seeSheet ? <Button variant="outline" className={TALL} onClick={() => a.go('sheet')}>{b.seeSheet}</Button> : null}
        {b.print ? <Button variant="outline" className={TALL} onClick={a.print}>{b.print}</Button> : null}
        {b.start ? <Button id="poe-start" variant={b.start.key ? 'default' : 'outline'} className={TALL} onClick={() => a.go('entry')}>{b.start.label}</Button> : null}
        {children}
      </div>
    </div>
  )
}

export function Notices({ list, a }: { list: Notice[]; a: Common }) {
  const run = a as unknown as Record<string, () => void>
  if (!list.length) return null
  return (
    <div className="flex flex-col gap-2">
      {list.map((n, i) => (
        <Note key={n.id + i} tone={n.tone} live={n.tone === 'bad' ? 'alert' : 'status'}>
          <span>{n.text}{n.extra ? <small className="block">{n.extra}</small> : null}</span>
          {n.btns.map(b => <Button key={b.act} variant={b.key ? 'default' : 'outline'} className={TALL} onClick={() => run[b.act]()}>{b.label}</Button>)}
        </Note>
      ))}
    </div>
  )
}

export function ReadOnly({ s, a }: { s: Base; a: Common }) {
  if (!s.ro) return null
  const k = s.ro.canEnter ? 'poe.ro_phone' : s.ro.manager ? 'poe.ro_manager' : 'poe.ro_viewer'
  return <Note tone="plain" live="status"><span data-testid="cutting-ro">{a.say(k)}</span></Note>
}

export function NotesCard({ n }: { n: Notes }) {
  if (!n) return null
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border p-3 text-sm">
      <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{n.title}</span>
      {n.text ? <p className="whitespace-pre-line [overflow-wrap:anywhere]">{n.text}</p> : null}
      {n.added.map((x, i) => <p key={i} className="[overflow-wrap:anywhere]"><b>{x.by}</b>{x.text}</p>)}
    </div>
  )
}
