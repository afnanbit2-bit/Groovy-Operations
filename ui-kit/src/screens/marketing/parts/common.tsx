import type React from 'react'
import { RefreshCw, TriangleAlert } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'

// Pieces the four marketing screens share. View only: js/marketing.js builds every vm and runs every action.
export type Gate = { state: 'denied' | 'error' | 'ready'; loadErrors: string[] }
export function Tile({ label, value, sub, bad }: { label: string; value: string; sub?: string; bad?: boolean }) {
  return (
    <Card>
      <CardContent className="space-y-1">
        <div className="text-muted-foreground text-xs">{label}</div>
        <div className={`text-xl font-semibold tabular-nums ${bad ? 'text-destructive' : ''}`}>{value}</div>
        {sub ? <div className="text-muted-foreground text-xs">{sub}</div> : null}
      </CardContent>
    </Card>
  )
}
export function Tiles({ children, cols = 5 }: { children: React.ReactNode; cols?: number }) {
  return <div className={`grid grid-cols-2 gap-3 ${cols === 4 ? 'md:grid-cols-4' : cols === 6 ? 'md:grid-cols-6' : 'md:grid-cols-5'}`}>{children}</div>
}
export function Gated({ vm, actions, title, children }: { vm: Gate; actions: { retry: () => void }; title: string; children: React.ReactNode }) {
  if (vm.state === 'denied') return <Alert><TriangleAlert /><AlertTitle>{title}</AlertTitle><AlertDescription>Marketing is for the owners and the creator and content lead. This page is not in your menu.</AlertDescription></Alert>
  if (vm.state === 'error') {
    return (
      <Alert variant="destructive">
        <TriangleAlert />
        <AlertTitle>{title} could not be read</AlertTitle>
        <AlertDescription>
          {vm.loadErrors.length ? `Failed: ${vm.loadErrors.join(', ')}. ` : ''}Nothing is shown because nothing was read, not because there is nothing here.
          <div className="mt-2"><Button size="sm" variant="outline" onClick={actions.retry}><RefreshCw /> Retry</Button></div>
        </AlertDescription>
      </Alert>
    )
  }
  return <>{children}</>
}
export function Pager({ page, pages, onPage, shown, matched }: { page: number; pages: number; onPage: (n: number) => void; shown: number; matched: number }) {
  if (pages <= 1) return <p className="text-muted-foreground text-sm">{matched} shown</p>
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>← Previous</Button>
      <span>Page {page} / {pages} · {shown} of {matched}</span>
      <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next →</Button>
    </div>
  )
}
export const dash = (v: any) => (v == null || v === '' ? '—' : String(v))
