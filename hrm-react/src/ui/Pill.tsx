// The portal's `.pill` (green / amber / red / blue / gray / violet) drawn with the kit's status tokens: green = cleared, amber = pending or due, red = uncleared or late.
import type { ReactNode } from 'react'
import { cn } from '@kit/lib/utils'

export type Tone = 'green' | 'amber' | 'red' | 'blue' | 'gray' | 'violet' | 'orange'
const TONES: Record<Tone, string> = {
  green: 'bg-success-soft text-success-soft-foreground',
  amber: 'bg-warning-soft text-warning-soft-foreground',
  red: 'bg-destructive-soft text-destructive-soft-foreground',
  blue: 'bg-secondary text-secondary-foreground',
  gray: 'bg-muted text-muted-foreground',
  violet: 'bg-accent text-accent-foreground',
  orange: 'bg-warning-soft text-warning-soft-foreground',
}
export const toneOf = (t: string | undefined): Tone => (t && t in TONES ? (t as Tone) : 'gray')

export function Pill({ tone = 'gray', className, children, ...rest }: { tone?: Tone | string; className?: string; children: ReactNode } & React.HTMLAttributes<HTMLSpanElement>) {
  return <span {...rest} className={cn('inline-flex min-h-5 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium', TONES[toneOf(tone)], className)}>{children}</span>
}
