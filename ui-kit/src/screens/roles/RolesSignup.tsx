import { CircleAlert, Info } from 'lucide-react'
import { StatusChip } from '@/components/StatusChip'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'

type Row = { id: string; label: string; on: boolean; can: boolean; text: string; one: boolean; suggested: boolean }
type Vm = { state: 'loading' | 'off' | 'refused' | 'error' | 'pick' | 'ready' | 'done'; error?: string; look?: boolean; as: string; can: string; groups: { name: string; rows: Row[] }[]; count: number; approve: boolean; why: string; name: string; username?: string; roles?: string[] }
type Actions = { toggle: (id: string, on: boolean) => void; retry: () => void; approve: () => void }

const NOTE = {
  off: ['Roles are not switched on yet', 'Approve works as it does today. No role is given with it.'],
  refused: ['This login cannot give roles', 'Approve works as it does today. No role is given with it.'],
  pick: ['No record is chosen yet', 'Pick the employee record in Match detail first. Then the roles are shown here.'],
} as const

// The roles area of the HR portal's sign-up approval. js/roles-join-leave.js decides every row; the portal's own Approve question stays the one confirm.
export default function RolesSignup({ vm, actions: a }: { vm: Vm; actions: Actions }) {
  if (vm.state === 'done') return (
    <Card data-testid="roles-done" className="text-foreground">
      <CardHeader><CardTitle className="flex flex-wrap items-center gap-2">Sign-up approved <StatusChip tone="cleared" label="Approved" /></CardTitle><CardDescription>{vm.name}, login "{vm.username}"</CardDescription></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p>The activation code is handed over in person or to the phone on file, as today. Roles saved: {vm.roles?.length ? vm.roles.join(', ') : 'none (plain account, no department pages)'}.</p>
        {vm.roles?.length ? <p className="text-muted-foreground">They start at the first sign-in. One row per role is written to the role log.</p> : null}
      </CardContent>
    </Card>
  )
  return (
    <Card data-testid="roles-area" data-state={vm.state} className="@container text-foreground">
      <CardHeader><CardTitle>Roles</CardTitle><CardDescription>Nothing is ticked for you. The job title only gives a suggestion.</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        {vm.state === 'loading' ? <div role="status" aria-label="Loading roles" className="space-y-3">{[1, 2, 3].map(i => <Skeleton key={i} className="h-12 w-full" />)}</div>
          : vm.state === 'error' ? <Alert variant="destructive"><CircleAlert aria-hidden /><AlertTitle>The roles could not be read</AlertTitle><AlertDescription className="flex flex-col items-start gap-2">{vm.error} Without them, Approve works as it does today and gives no role.<Button variant="outline" className="text-foreground" onClick={a.retry} data-testid="roles-retry">Try again</Button></AlertDescription></Alert>
          : vm.state !== 'ready' ? <Alert><Info aria-hidden /><AlertTitle>{NOTE[vm.state][0]}</AlertTitle><AlertDescription>{NOTE[vm.state][1]}</AlertDescription></Alert>
          : <>
            <Alert><Info aria-hidden /><AlertTitle>{vm.look ? 'Look only' : vm.as}</AlertTitle><AlertDescription>{vm.look ? 'This login can read this screen. It cannot tick a role or approve.' : vm.can}</AlertDescription></Alert>
            {vm.groups.map(g => (
              <fieldset key={g.name}>
                <legend className="mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{g.name}</legend>
                <div className="grid gap-1 @2xl:grid-cols-2 @2xl:gap-2">
                  {g.rows.map(r => (
                    <label key={r.id} data-role={r.id} className={`flex items-start gap-3 rounded-lg border p-2.5 ${r.can || r.on ? '' : 'bg-muted/50'}`}>
                      <Checkbox checked={r.on} disabled={vm.look || (!r.can && !r.on)} onCheckedChange={v => a.toggle(r.id, !!v)} className="mt-0.5" />
                      <span className="min-w-0 flex-1 text-sm">
                        <span className={`flex flex-wrap items-center gap-2 font-medium ${r.can || r.on ? '' : 'text-muted-foreground'}`}>{r.label}{r.suggested ? <Badge variant="outline" className="border-transparent bg-warning-soft text-warning-soft-foreground">Suggested from job title</Badge> : null}{r.one ? <Badge variant="outline">One holder</Badge> : null}</span>
                        <span className="block text-muted-foreground">{r.text}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground" aria-live="polite" data-testid="roles-count">{vm.count} role{vm.count === 1 ? '' : 's'} ticked</p>
              <Button disabled={vm.look || !vm.approve} onClick={a.approve} data-testid="roles-approve">Approve sign-up</Button>
            </div>
            {!vm.approve && vm.why ? <p className="text-sm text-muted-foreground">{vm.why}</p> : null}
          </>}
      </CardContent>
    </Card>
  )
}
