import type { ReactNode } from 'react'
import { Label } from '@kit/components/ui/label'
import { cn } from '@kit/lib/utils'

/** The portal's `.kf`: label, control, then an error or a hint. */
export function Field({ id, label, hint, error, errorTestId, className, children }: { id: string; label: string; hint?: string; error?: string; errorTestId?: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? <span role="alert" data-testid={errorTestId} className="text-xs text-destructive">{error}</span> : hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </div>
  )
}
