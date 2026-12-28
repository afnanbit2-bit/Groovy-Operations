import type { ReactNode } from 'react'
import { Lock } from 'lucide-react'
import { Card, CardContent } from '@kit/components/ui/card'

/** The portal's `.emp`: a bold line and a hint. */
export function Empty({ title, children, className }: { title: string; children?: ReactNode; className?: string }) {
  return <div className={'flex flex-col items-center gap-1 px-4 py-8 text-center ' + (className ?? '')}><b className="text-sm">{title}</b>{children ? <p className="max-w-prose text-sm text-muted-foreground">{children}</p> : null}</div>
}

/** NeedsRules.vue: the honest state when the server side is not switched on. */
export function NeedsRules({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <Card data-testid="needs-rules"><CardContent><div className="flex flex-col items-center gap-1 px-4 py-6 text-center"><Lock className="size-5 text-muted-foreground" aria-hidden /><b className="text-sm">{title}</b><p className="max-w-prose text-sm text-muted-foreground">{text}</p>{children}</div></CardContent></Card>
  )
}
