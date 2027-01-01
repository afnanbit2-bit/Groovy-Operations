import { ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'

/** A link to the Bridge website, in a new tab. */
export function Portal({ href, children, button }: { href: string; children: React.ReactNode; button?: boolean }) {
  return button ? <Button variant="outline" className="h-11 sm:h-10 text-foreground" nativeButton={false} render={<a href={href} target="_blank" rel="noopener noreferrer" />}><ExternalLink aria-hidden />{children}</Button>
    : <a className="inline-flex min-h-11 items-center gap-1 text-foreground underline underline-offset-4" href={href} target="_blank" rel="noopener noreferrer">{children}<ExternalLink aria-hidden className="size-3.5" /></a>
}
