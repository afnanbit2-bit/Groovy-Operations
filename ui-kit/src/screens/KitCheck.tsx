import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { StatusChip } from '@/components/StatusChip'

// The only screen in the foundations package. It exists to prove mount, unmount, tokens and the three status colours; it
// reads no data and writes nothing. Real screens are added one per PR, each behind its own flag (docs/claude/kit.md).
export default function KitCheck({ title }: { title?: string }) {
  const [n, setN] = useState(0)
  return (
    <section data-testid="kit-check" className="rounded-lg border border-border bg-card p-4 text-card-foreground">
      <h2 className="text-base font-medium">{title ?? 'Kit check'}</h2>
      <p className="mt-1 text-sm text-muted-foreground">Studio tokens, scoped to this block only.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <StatusChip tone="cleared" />
        <StatusChip tone="pending" />
        <StatusChip tone="uncleared" />
      </div>
      <Button className="mt-3" onClick={() => setN(n + 1)}>Pressed {n} times</Button>
    </section>
  )
}
