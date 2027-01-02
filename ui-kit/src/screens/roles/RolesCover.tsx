import { useState } from 'react'
import { CircleAlert, Info } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { StatusChip } from '@/components/StatusChip'
import { Frame, Refused } from '@/screens/roles/parts/Frame'
import { PersonPick } from '@/screens/roles/parts/PersonPick'
import { RemoveRole, type RemoveActions } from '@/screens/roles/parts/RemoveRole'
import { warn, type Answer, type FrameActions, type Option, type Vm } from '@/screens/roles/parts/types'

type Body = { seats: Option[]; seat: string; label: string; holder: string; isOwner: boolean; running: { id: string; name: string; forName: string; until: string; canEnd: boolean } | null; people: Option[] }
type Ask = { ok: boolean; ends: string; over: boolean; extended: boolean; no: string }
type Actions = FrameActions & RemoveActions & { seat: (role: string) => void; askCover: (seat: string, who: string, days: string, reason: string) => Ask; cover: (seat: string, who: string, days: string, reason: string) => Promise<Answer> }

// Cover: somebody holds a one-holder seat for a few days beside its own holder. It switches itself off.
export default function RolesCover({ vm, actions: a }: { vm: Vm<Body>; actions: Actions }) {
  return <Frame vm={vm} actions={a}>{b => b.seat ? <Cover vm={vm} b={b} a={a} /> : <Card><CardContent className="py-6 text-center text-muted-foreground" data-testid="empty">There is no seat you may give cover for.</CardContent></Card>}</Frame>
}

function Cover({ vm, b, a }: { vm: Vm<Body>; b: Body; a: Actions }) {
  const [ending, setEnding] = useState(false)
  const run = b.running
  return (
    <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
      <Card>
        <CardHeader><CardTitle>Cover a seat</CardTitle><CardDescription>Cover is dated, up to 14 days, and switches itself off.</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5"><Label id="rpg-seat-l">Seat</Label>
            <Select value={b.seat} items={b.seats} onValueChange={v => { if (v) a.seat(v as string) }}>
              <SelectTrigger className="w-full" aria-labelledby="rpg-seat-l" data-testid="seat"><SelectValue /></SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>{b.seats.map(s => <SelectItem key={s.value} value={s.value} className="min-h-9">{s.label}</SelectItem>)}</SelectContent>
            </Select></div>
          <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm" data-testid="holder"><span><span className="text-muted-foreground">Held by </span><b>{b.holder || 'nobody'}</b></span>{!b.holder ? <StatusChip tone="uncleared" label="Vacant" /> : null}</div>
          {run ? (
            <Alert className={warn} data-testid="running"><Info aria-hidden /><AlertTitle>{run.name} is covering until {run.until}</AlertTitle><AlertDescription className="flex flex-col items-start gap-2">The covered person's own role is untouched. The cover switches itself off after that day.
              {run.canEnd ? <Button size="sm" variant="outline" className="text-foreground" disabled={vm.look} data-testid="end-cover" onClick={() => setEnding(true)}>End cover now</Button> : 'It is being ended.'}</AlertDescription></Alert>
          ) : <Start key={b.seat} vm={vm} b={b} a={a} />}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>What the cover person sees</CardTitle><CardDescription>A banner on every page from that seat.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          <div className="overflow-hidden rounded-lg border">
            <div className="border-b bg-muted px-3 py-2 text-sm font-medium">{b.label}</div>
            {run ? <div className={'border-b px-3 py-2 text-sm ' + warn} data-testid="banner-sample">Covering for {run.forName} until {run.until}</div> : <div className="px-3 py-2 text-sm text-muted-foreground">No cover running, no banner.</div>}
            <div className="space-y-2 p-3" aria-hidden><div className="h-3 w-2/3 rounded bg-muted" /><div className="h-3 w-1/2 rounded bg-muted" /><div className="h-3 w-3/4 rounded bg-muted" /></div>
          </div>
          <p className="text-sm text-muted-foreground">A bell goes to both people when a cover starts. Start and end are written in the log.</p>
        </CardContent>
      </Card>
      {ending && run ? <RemoveRole of={{ id: run.id, role: b.label, cover: true, one: true, person: run.name }} others={[]} look={vm.look} busy={!!vm.busy} actions={a} onClose={() => setEnding(false)} /> : null}
    </div>
  )
}

function Start({ vm, b, a }: { vm: Vm<Body>; b: Body; a: Actions }) {
  const [who, setWho] = useState('')
  const [days, setDays] = useState('5')
  const [ext, setExt] = useState('')
  const [error, setError] = useState('')
  const c = a.askCover(b.seat, who, days, ext), busy = !!vm.busy
  const go = async () => { setError(''); const r = await a.cover(b.seat, who, days, ext); if (!r.ok) setError(r.error) }
  return (
    <>
      <div className="space-y-1.5"><Label id="rpg-cover-l">Cover person</Label><PersonPick id="rpg-cover" value={who} items={b.people} onChange={v => { setWho(v); setError('') }} /></div>
      <div className="grid grid-cols-2 gap-3"><div className="space-y-1.5"><Label id="rpg-days-l">Days</Label><Input id="rpg-days" aria-labelledby="rpg-days-l" inputMode="numeric" maxLength={3} value={days} onChange={e => setDays(e.target.value.replace(/\D/g, ''))} /></div>
        <div className="space-y-1.5"><span className="text-sm leading-none font-medium">Ends</span><div className="flex items-center text-sm" style={{ minHeight: 'var(--touch)' }} role="status" data-testid="ends">{c.ends || '-'}</div></div></div>
      {c.over ? <Alert variant={c.extended ? 'default' : 'destructive'} data-testid="over"><CircleAlert aria-hidden /><AlertTitle>Cover is up to 14 days</AlertTitle><AlertDescription>{b.isOwner ? <div className="mt-1 space-y-1.5 text-foreground"><Label id="rpg-ext-l">Owner extension: write the reason</Label><Input id="rpg-ext" aria-labelledby="rpg-ext-l" maxLength={300} value={ext} onChange={e => setExt(e.target.value)} placeholder="Reason for the longer cover" /></div> : 'Only an owner can extend it, with a written reason.'}</AlertDescription></Alert> : null}
      {c.no ? <Alert variant="destructive" data-testid="cover-no"><CircleAlert aria-hidden /><AlertTitle>Cannot cover</AlertTitle><AlertDescription>{c.no}</AlertDescription></Alert> : null}
      <Refused text={error} />
      <Button disabled={vm.look || busy || !c.ok} data-testid="start-cover" onClick={go}>{busy ? 'Saving...' : 'Start cover'}</Button>
      {!vm.look && !busy && !c.ok && !c.no && !c.over ? <p className="text-sm text-muted-foreground" data-testid="cover-missing">{!who ? 'Choose who covers to start.' : 'Write the number of days (1 or more) to start.'}</p> : null}
    </>
  )
}
