import { AlertTriangle, CheckCircle2, Clock } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { BAND_WORD, rateBand } from '@/logic/courier.js'

// The RETURN-RATE scale: its own colours, NOT a status (plan N3 clash 7). High / Watch / Healthy, always with an icon and a word.
const META = {
  high: { Icon: AlertTriangle, cls: 'bg-destructive-soft text-destructive-soft-foreground' },
  watch: { Icon: Clock, cls: 'bg-warning-soft text-warning-soft-foreground' },
  healthy: { Icon: CheckCircle2, cls: 'bg-success-soft text-success-soft-foreground' },
} as const

export function RateChip({ pct, text, provisional }: { pct: number; text: string; provisional?: boolean }) {
  const b = rateBand(pct)
  const { Icon, cls } = META[b as keyof typeof META]
  return (
    <Badge variant="outline" data-metric={b} className={`h-auto gap-1 border-transparent py-1 whitespace-nowrap ${cls}`}>
      <Icon aria-hidden className="size-3.5" />
      {BAND_WORD[b as keyof typeof BAND_WORD]} {provisional ? '~' : ''}{text}
    </Badge>
  )
}
