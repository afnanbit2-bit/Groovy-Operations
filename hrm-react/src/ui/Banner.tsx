// The portal's `.bn` banner (red / amber / gray) on the kit's Alert.
import type { ReactNode } from 'react'
import { Alert } from '@kit/components/ui/alert'
import { cn } from '@kit/lib/utils'

const TONE = { red: 'border-destructive/30 bg-destructive-soft text-destructive-soft-foreground', amber: 'border-warning/40 bg-warning-soft text-warning-soft-foreground', gray: 'bg-muted text-muted-foreground' }
export function Banner({ tone = 'gray', role, className, children, ...rest }: { tone?: 'red' | 'amber' | 'gray'; role?: 'alert' | 'status'; className?: string; children: ReactNode } & Omit<React.HTMLAttributes<HTMLDivElement>, 'role'>) {
  return <Alert {...rest} role={role ?? (tone === 'red' ? 'alert' : 'status')} className={cn('flex flex-wrap items-center gap-2', TONE[tone], className)}>{children}</Alert>
}
