// The portal's LoaderLogo (a status with a hidden label) as skeleton lines: it never spins forever by itself, the screen decides when loading ends.
import { Skeleton } from '@kit/components/ui/skeleton'

export function Loading({ label = 'Loading', lines = 3 }: { label?: string; lines?: number }) {
  return (
    <div role="status" aria-busy="true" data-testid="loader-logo" className="flex flex-col gap-2 py-2">
      <span className="sr-only" data-testid="loader-label">{label}</span>
      {Array.from({ length: lines }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}
    </div>
  )
}
