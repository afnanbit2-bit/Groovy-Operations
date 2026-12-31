// Small pieces the money screens share (Advances, Loans, PieceRates, Payroll, Payslips): the stat tile, the status tab strip, an inline error and the status pill tones.
// Status colours are the Studio rule: green = paid / approved / in force, yellow = pending / due / draft, red = rejected / uncleared / late, grey = done or off.
import { useEffect, useRef, type ReactNode } from 'react'
import { Card } from '@kit/components/ui/card'
import { cn } from '@kit/lib/utils'
import { Pill } from '~/ui/Pill'
import { segmentTabClass } from '@kit/components/ui/toggle-button'

/** The portal's `.kstat`: label, big value, one line of small text. */
export function Stat({ label, value, sub, subTone, tid, className }: { label: string; value: ReactNode; sub?: ReactNode; subTone?: 'amber'; tid?: string; className?: string }) {
  return (
    <Card className={cn('gap-1 px-4 py-3', className)}>
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-2xl font-semibold tabular-nums" data-testid={tid}>{value}</span>
      {sub ? <span className={cn('text-sm text-muted-foreground', subTone === 'amber' && 'text-warning-soft-foreground')}>{sub}</span> : null}
    </Card>
  )
}
export const StatGrid = ({ children, tid }: { children: ReactNode; tid?: string }) => <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid={tid}>{children}</div>

export interface TabDef<T extends string> { id: T; label: string; count?: number | string }
/**
 * Status tabs (the portal's `.tabs`). The strip scrolls sideways when the tabs do not fit and NEVER centres or shrinks them, so the first tab starts at the left edge
 * at 360px (the Vue strip clipped the first tab on the left there). The chosen tab is scrolled into view.
 */
export function TabStrip<T extends string>({ tabs, value, onChange, label }: { tabs: TabDef<T>[]; value: T; onChange: (v: T) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [value])
  return (
    <div ref={ref} role="tablist" aria-label={label} data-testid="tabstrip" className="flex justify-start gap-1 overflow-x-auto rounded-lg bg-muted p-1 [scrollbar-width:thin]">
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" data-tab={t.id} aria-selected={t.id === value} className={cn(segmentTabClass(t.id === value), 'flex-none shrink-0 px-3')} onClick={() => onChange(t.id)}>
          {t.label}{t.count !== undefined ? <span className="ml-1 text-xs opacity-70 tabular-nums">{t.count}</span> : null}
        </button>
      ))}
    </div>
  )
}

export const ErrLine = ({ children, tid }: { children?: ReactNode; tid?: string }) => (children ? <div role="alert" data-testid={tid} className="text-sm text-destructive">{children}</div> : null)
export const Muted = ({ children, className, ...r }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLElement>) => <p {...r} className={cn('m-0 text-xs text-muted-foreground', className)}>{children}</p>
/** The small label above a figure (SMALL CAPS in Vue: REMAINING, TO REPAY). */
export const Kick = ({ children }: { children: ReactNode }) => <span className="text-[11px] font-bold tracking-widest text-muted-foreground uppercase">{children}</span>
/** A label over a value (the portal's `.sc-g2 small`). */
export const KV = ({ k, children }: { k: string; children: ReactNode }) => <span className="flex min-w-0 flex-col text-sm"><small className="text-xs text-muted-foreground">{k}</small>{children}</span>
/** The second check on a payslip: green once checked, yellow while it waits or when a slip was paid without one. */
export const CheckTag = ({ ok, tid, children }: { ok?: boolean; tid?: string; children: ReactNode }) => <Pill tone={ok ? 'green' : 'amber'} data-testid={tid}>{children}</Pill>
export const THEME_DANGER = 'text-destructive'
/** The portal's own chip themes mapped to the Studio rule: Approved (blue in Vue) and Processed read green, "Paid outside the app" (violet) and old/off read grey. */
export const studioTone = (t: string) => (t === 'blue' ? 'green' : t === 'violet' ? 'gray' : t)
