import { CircleAlert, Info } from 'lucide-react'
import { StatusChip } from '@/components/StatusChip'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Failed, Frame } from '@/screens/roles/parts/Frame'
import { PersonPick } from '@/screens/roles/parts/PersonPick'
import { warn, type FrameActions, type Option, type Vm } from '@/screens/roles/parts/types'

type Role = { role: string; state: 'active' | 'ended' | 'waiting' | 'kept' }
type Task = { id: string; username: string; ticks: boolean[]; done: boolean; when: string; by: string; back: boolean }
type Body = {
  state: 'loading' | 'off' | 'error' | 'ready'; error: string; busy: string; loading: boolean; look: boolean
  people: Option[]; pid: string; name: string; closed: boolean; canClose: boolean; exitNow: string; roles: Role[]; retry: boolean; vacant: string; hadSeat: boolean
  steps: string[]; task: Task | null; tasksNo: string; canTick: boolean; open: { id: string; pid: string; name: string; ticked: number; of: number; back: boolean }[]
}
type Actions = FrameActions & { pickLeaver: (id: string) => void; closeExit: () => void; reload: () => void; endRoles: (id: string) => void; tick: (id: string, step: number | 'done', on: boolean) => void }

const CHIP = { active: ['cleared', 'Active'], ended: ['uncleared', 'Ended'], waiting: ['pending', 'Not ended yet'], kept: ['pending', 'Kept: last Owner'] } as const

// A tab of the Roles page (vm.tabs is there: the page's frame goes around it) and, on its own, a tab of the HR portal's Exits.
export default function Leaver({ vm, actions: a }: { vm: Vm<Body> | Body; actions: Actions }) {
  return 'tabs' in vm ? <Frame vm={vm} actions={a}>{b => <Steps b={b} a={a} />}</Frame> : <div className="p-1 pb-24 text-foreground"><Steps b={vm} a={a} /></div>
}

function Steps({ b, a }: { b: Body; a: Actions }) {
  if (b.state === 'loading') return <Card data-testid="leaver-loading"><CardContent className="space-y-3" role="status" aria-label="Loading">{[1, 2, 3].map(i => <Skeleton key={i} className="h-9 w-full" />)}</CardContent></Card>
  if (b.state === 'off') return <Alert data-testid="leaver-off"><Info aria-hidden /><AlertTitle>Roles are not switched on yet</AlertTitle><AlertDescription>Closing an exit works as before. No role is ended and no task is made.</AlertDescription></Alert>
  if (b.state === 'error') return <Failed text={b.error} busy={b.loading} retry={a.reload} />
  const t = b.task
  return (
    <div className="space-y-4" data-testid="leaver" data-busy={b.busy || undefined}>
      {b.error ? <Alert variant="destructive" data-testid="leaver-error"><CircleAlert aria-hidden /><AlertTitle>That did not work</AlertTitle><AlertDescription>{b.error}</AlertDescription></Alert> : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>1. HRM exit</CardTitle><CardDescription>Closing the exit ends every role the same day.</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            {!b.people.length ? <p className="text-sm text-muted-foreground" data-testid="leaver-none">No exit is recorded. Start one in HRM, Exits.</p> : <>
              <div className="space-y-1.5"><Label id="rjl-person-l">Person leaving</Label><PersonPick id="rjl-person" value={b.pid} items={b.people} onChange={a.pickLeaver} /></div>
              <div className="rounded-lg border p-3 text-sm" data-testid="leaver-roles"><p className="font-medium">{b.closed ? 'Roles' : 'Roles now'}</p>
                {b.roles.length ? <ul className="mt-1 space-y-1">{b.roles.map(r => <li key={r.role} className="flex flex-wrap items-center gap-2">{r.role}<StatusChip tone={CHIP[r.state][0]} label={CHIP[r.state][1]} /></li>)}</ul> : <p className="text-muted-foreground">None</p>}</div>
              {b.closed && b.vacant ? <Alert className={warn} data-testid="vacant"><CircleAlert aria-hidden /><AlertTitle>Seat vacant</AlertTitle><AlertDescription>{b.vacant}. Owners have a bell. Someone must be given the seat.</AlertDescription></Alert>
                : b.closed && !b.retry ? <Alert><Info aria-hidden /><AlertTitle>{b.hadSeat ? 'The seat is filled again' : 'No one-holder seat left empty'}</AlertTitle></Alert> : null}
              {b.retry ? <Alert className={warn} data-testid="not-ended"><CircleAlert aria-hidden /><AlertTitle>Some roles are still open</AlertTitle><AlertDescription className="flex flex-col items-start gap-2">The server ends them by itself, within about 15 minutes.<Button variant="outline" className="text-foreground" disabled={!!b.busy} onClick={() => a.endRoles(b.pid)} data-testid="end-now">{b.busy === 'end' ? 'Ending...' : 'End them now'}</Button></AlertDescription></Alert> : null}
              {b.closed ? <StatusChip tone="cleared" label="Exit closed" /> : <div className="flex flex-wrap items-center gap-3"><Button disabled={!b.canClose} onClick={a.closeExit} data-testid="close-exit">Close exit</Button>{b.canClose ? null : <span className="text-sm text-muted-foreground">{b.look ? 'Look only.' : 'The exit is at: ' + b.exitNow + '. It can be closed once it is settled.'}</span>}</div>}
            </>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="flex flex-wrap items-center gap-2">2. Owner task: disable the login {t ? <StatusChip tone={t.done ? 'cleared' : 'pending'} label={t.done ? 'Done' : 'Waiting'} /> : <Badge variant="outline">{b.closed ? 'No task' : 'Not created yet'}</Badge>}</CardTitle><CardDescription>The app never disables a login by itself. An owner does it by hand.</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            {t ? <>
              {t.username ? <p className="text-sm">Login: <b>{t.username}</b></p> : null}
              {t.back ? <Alert data-testid="back"><Info aria-hidden /><AlertTitle>This person is active again</AlertTitle><AlertDescription>Ask first, before anything in the list is done.</AlertDescription></Alert> : null}
              {b.steps.map((s, i) => <label key={s} className="flex items-start gap-3 rounded-lg border p-2.5 text-sm"><Checkbox className="mt-0.5" data-step={i} checked={t.ticks[i]} disabled={t.done || !b.canTick || !!b.busy} onCheckedChange={v => a.tick(t.id, i, !!v)} />{s}</label>)}
              <p className="text-sm text-muted-foreground">Disabled, not deleted: old records stay readable and the username is never reused.</p>
              <p className="text-sm font-medium" role="status" data-testid="task-state">{t.done ? 'Done' + (t.when ? ' on ' + t.when : '') + (t.by ? ' by ' + t.by : '') + '.' : b.canTick ? 'Tick all four, then mark it done.' : 'Only an owner ticks these.'}</p>
              {b.canTick && !t.done ? <Button disabled={!!b.busy || !t.ticks.every(Boolean)} onClick={() => a.tick(t.id, 'done', true)} data-testid="mark-done">{b.busy === 'tickdone' ? 'Saving...' : 'Mark done'}</Button> : null}
            </> : <p className="text-sm text-muted-foreground" data-testid="no-task">{!b.closed ? 'The task appears when the exit is closed.' : b.tasksNo || 'No task is open for this person: they had no login, or the server has not made it yet.'}</p>}
          </CardContent>
        </Card>
      </div>
      <Card data-testid="open-tasks">
        <CardHeader><CardTitle>Logins still to disable</CardTitle><CardDescription>One task for each person who left.</CardDescription></CardHeader>
        <CardContent>
          {b.tasksNo ? <p className="text-sm text-muted-foreground">{b.tasksNo}</p> : !b.open.length ? <p className="text-sm text-muted-foreground">None.</p>
            : <ul className="space-y-2">{b.open.map(o => <li key={o.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5 text-sm"><span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{o.name}</span>{o.back ? <Badge variant="outline">Active again</Badge> : null}<span className="text-muted-foreground">{o.ticked} of {o.of} steps</span><Button variant="outline" size="sm" aria-label={'Open the task for ' + o.name} disabled={o.pid === b.pid} onClick={() => a.pickLeaver(o.pid)}>Open</Button></li>)}</ul>}
        </CardContent>
      </Card>
    </div>
  )
}
