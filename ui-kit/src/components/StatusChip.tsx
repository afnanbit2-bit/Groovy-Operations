import { AlertTriangle, CheckCircle2, Clock } from 'lucide-react'
import { Badge } from '@/components/ui/badge'

// Plan N3: green = cleared, yellow = pending or due, red = uncleared (late, short, overdue, failed).
// Always an icon and a word: colour never carries the meaning alone.
export type StatusTone = 'cleared' | 'pending' | 'uncleared'

const META = {
  cleared: { word: 'Cleared', Icon: CheckCircle2, cls: 'bg-success-soft text-success-soft-foreground' },
  pending: { word: 'Pending', Icon: Clock, cls: 'bg-warning-soft text-warning-soft-foreground' },
  uncleared: { word: 'Uncleared', Icon: AlertTriangle, cls: 'bg-destructive-soft text-destructive-soft-foreground' },
} as const

export function StatusChip({ tone, label }: { tone: StatusTone; label?: string }) {
  const { word, Icon, cls } = META[tone]
  return (
    <Badge variant="outline" data-status={tone} className={`h-auto gap-1 border-transparent py-1 ${cls}`}>
      <Icon aria-hidden className="size-3.5" />
      {label ?? word}
    </Badge>
  )
}
