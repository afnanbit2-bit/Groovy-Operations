import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Failed, Frame } from '@/screens/roles/parts/Frame'
import type { FrameActions, Vm } from '@/screens/roles/parts/types'

type Row = { key: string; when: string; what: string; role: string; person: string; by: string; why: string }
type Body = { rows: Row[]; more: boolean; loading: boolean; error: string; first: boolean }
type Actions = FrameActions & { logMore: () => void; logRetry: () => void }

// The role log: newest first, a part at a time.
export default function RolesLog({ vm, actions: a }: { vm: Vm<Body>; actions: Actions }) {
  return <Frame vm={vm} actions={a}>{b => (
    <Card data-testid="log"><CardHeader><CardTitle>Role log</CardTitle><CardDescription>Every give, remove, cover and end is written here: who, to whom, which role, when, why.</CardDescription></CardHeader>
      <CardContent className="space-y-3">
        {b.first && b.loading ? <div role="status" aria-label="Loading" className="space-y-3">{[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-9 w-full" />)}</div> : null}
        {!b.first && !b.rows.length ? <p className="py-4 text-center text-sm text-muted-foreground" data-testid="log-empty">Nothing is written yet.</p> : null}
        {b.rows.length ? <>
          <Table className="hidden sm:table"><TableHeader><TableRow><TableHead>When</TableHead><TableHead>What</TableHead><TableHead>Role</TableHead><TableHead>Person</TableHead><TableHead>By</TableHead><TableHead>Why</TableHead></TableRow></TableHeader>
            <TableBody>{b.rows.map(r => <TableRow key={r.key}><TableCell>{r.when}</TableCell><TableCell className="whitespace-normal">{r.what}</TableCell><TableCell className="whitespace-normal">{r.role}</TableCell><TableCell className="whitespace-normal">{r.person}</TableCell><TableCell className="whitespace-normal">{r.by}</TableCell><TableCell className="min-w-40 whitespace-normal [overflow-wrap:anywhere]">{r.why}</TableCell></TableRow>)}</TableBody></Table>
          <ul className="space-y-2 sm:hidden">{b.rows.map(r => <li key={r.key} className="space-y-1 rounded-lg border p-3 text-sm"><p className="flex justify-between gap-2"><span className="font-medium">{r.what}</span><span className="shrink-0 text-muted-foreground">{r.when}</span></p><p>{r.role === '-' ? '' : r.role + ': '}{r.person}</p><p className="text-muted-foreground [overflow-wrap:anywhere]">By {r.by}. {r.why}</p></li>)}</ul>
        </> : null}
        {b.error ? <Failed text={b.error} busy={b.loading} retry={a.logRetry} /> : null}
        {b.more && !b.error ? <Button variant="outline" disabled={b.loading} onClick={a.logMore} data-testid="log-more">{b.loading ? 'Loading...' : 'Load more'}</Button> : null}
      </CardContent></Card>
  )}</Frame>
}
