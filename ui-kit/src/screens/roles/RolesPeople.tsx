import { useState } from 'react'
import { CircleAlert, Info, ShieldCheck, UserMinus, UserPlus } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { StatusChip } from '@/components/StatusChip'
import { Frame, Refused } from '@/screens/roles/parts/Frame'
import { PersonPick } from '@/screens/roles/parts/PersonPick'
import { RemoveRole, type Leaving, type RemoveActions } from '@/screens/roles/parts/RemoveRole'
import { warn, type Answer, type FrameActions, type Option, type Vm } from '@/screens/roles/parts/types'

type Row = { id: string; role: string; since: string; until: string; cover: boolean; coverFor: string; state: string; note: string; label: boolean; one: boolean; canRemove: boolean; why: string }
type Seat = { role: string; label: string; holders: string; held: boolean; covers: string[]; next: string[] }
type RoleOption = Option & { group: string; hint: string }
type Body = { list: Option[]; person: { id: string; name: string; title: string; login: boolean } | null; rows: Row[]; seats: Seat[]; roles: RoleOption[]; today: string }
type Ask = { ok: boolean; kind: string; text: string; hint?: string; useCover?: boolean }
type Actions = FrameActions & RemoveActions & { pick: (id: string) => void; goCover: (role: string) => void; canCover: () => boolean; ask: (person: string, role: string, from: string, to: string) => Ask; give: (person: string, role: string, from: string, to: string, reason: string) => Promise<Answer> }

// Give or remove: one person's roles, and the seats that only one person may hold.
export default function RolesPeople({ vm, actions: a }: { vm: Vm<Body>; actions: Actions }) {
  return <Frame vm={vm} actions={a}>{b => <People vm={vm} b={b} a={a} />}</Frame>
}

function People({ vm, b, a }: { vm: Vm<Body>; b: Body; a: Actions }) {
  const [adding, setAdding] = useState(false)
  const [leaving, setLeaving] = useState<Leaving | null>(null)
  const p = b.person
  if (!p) return <Card><CardContent className="py-6 text-center text-muted-foreground" data-testid="empty">No active employees to show.</CardContent></Card>
  const remove = (r: Row) => r.canRemove ? <Button variant="outline" size="sm" disabled={vm.look} aria-label={'Remove ' + r.role} data-testid={'remove-' + r.id} onClick={() => setLeaving({ id: r.id, role: r.role, cover: r.cover, one: r.one, person: p.name })}><UserMinus aria-hidden />Remove</Button> : <span className="text-xs text-muted-foreground">{r.why}</span>
  const name = (r: Row) => <span className="flex flex-wrap items-center gap-2 font-medium">{r.role}
    {r.cover ? <Badge variant="outline" className={warn}>Cover for {r.coverFor}</Badge> : null}{r.note ? <Badge variant="outline">{r.note}</Badge> : null}{r.label ? <Badge variant="outline">Label only</Badge> : null}</span>
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle id="rpg-person-l">Person</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <PersonPick id="rpg-person" className="w-full sm:w-64" value={p.id} items={b.list} onChange={a.pick} />
            <span className="text-sm text-muted-foreground">{p.title}</span>
            <StatusChip tone={p.login ? 'cleared' : 'pending'} label={p.login ? 'Has a login' : 'No login yet'} />
            <Button className="ms-auto" disabled={vm.look} data-testid="add" onClick={() => setAdding(true)}><UserPlus aria-hidden />Add role</Button>
          </div>
          {!b.rows.length ? <p className="rounded-lg border p-3 text-sm text-muted-foreground" data-testid="no-roles">No roles. A plain account with no department pages.</p> : <>
            <Table className="hidden sm:table" data-testid="roles-table">
              <TableHeader><TableRow><TableHead>Role</TableHead><TableHead>Since</TableHead><TableHead>Until</TableHead><TableHead className="w-28"><span className="sr-only">Remove</span></TableHead></TableRow></TableHeader>
              <TableBody>{b.rows.map(r => <TableRow key={r.id}><TableCell className="whitespace-normal">{name(r)}</TableCell><TableCell>{r.since}</TableCell><TableCell>{r.until || 'No end date'}</TableCell><TableCell>{remove(r)}</TableCell></TableRow>)}</TableBody>
            </Table>
            <ul className="space-y-2 sm:hidden">{b.rows.map(r => <li key={r.id} className="space-y-2 rounded-lg border p-3 text-sm">{name(r)}<p className="text-muted-foreground">Since {r.since}. {r.until ? 'Until ' + r.until : 'No end date'}.</p>{remove(r)}</li>)}</ul>
          </>}
        </CardContent>
      </Card>
      <Seats seats={b.seats} />
      {adding ? <AddRole key={p.id} vm={vm} b={b} a={a} onClose={() => setAdding(false)} /> : null}
      {leaving ? <RemoveRole of={leaving} others={b.list.filter(x => x.value !== p.id)} look={vm.look} busy={!!vm.busy} actions={a} onClose={() => setLeaving(null)} /> : null}
    </div>
  )
}

function Seats({ seats }: { seats: Seat[] }) {
  const holder = (s: Seat) => s.holders || <span className="text-muted-foreground">Nobody</span>
  const status = (s: Seat) => <span className="flex flex-wrap items-center gap-2">{s.held ? <StatusChip tone="cleared" label="Held" /> : <StatusChip tone="uncleared" label="Vacant" />}{s.covers.map(c => <Badge key={c} variant="outline" className={'h-auto whitespace-normal ' + warn}>{c}</Badge>)}{s.next.map(n => <Badge key={n} variant="outline" className="h-auto whitespace-normal">{n}</Badge>)}</span>
  return (
    <Card data-testid="seats"><CardHeader><CardTitle>One-holder seats</CardTitle><CardDescription>A second person cannot be added until the first is removed, unless it is cover.</CardDescription></CardHeader>
      <CardContent>
        <Table className="hidden sm:table"><TableHeader><TableRow><TableHead>Seat</TableHead><TableHead>Holder</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
          <TableBody>{seats.map(s => <TableRow key={s.role} data-seat={s.role}><TableCell className="font-medium whitespace-normal">{s.label}</TableCell><TableCell className="whitespace-normal">{holder(s)}</TableCell><TableCell className="whitespace-normal">{status(s)}</TableCell></TableRow>)}</TableBody></Table>
        <ul className="space-y-2 sm:hidden">{seats.map(s => <li key={s.role} className="space-y-1.5 rounded-lg border p-3 text-sm"><p className="font-medium">{s.label}</p><p>{holder(s)}</p>{status(s)}</li>)}</ul>
      </CardContent></Card>
  )
}

function AddRole({ vm, b, a, onClose }: { vm: Vm<Body>; b: Body; a: Actions; onClose: () => void }) {
  const [role, setRole] = useState('')
  const [from, setFrom] = useState(b.today)
  const [to, setTo] = useState('')
  const [why, setWhy] = useState('')
  const [error, setError] = useState('')
  const p = b.person!, c = a.ask(p.id, role, from, to), busy = !!vm.busy
  const groups = [...new Set(b.roles.map(r => r.group))]
  const go = async () => { setError(''); const r = await a.give(p.id, role, from, to, why); if (r.ok) onClose(); else setError(r.error) }
  return (
    <Dialog open onOpenChange={o => { if (!o && !busy) onClose() }}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md" data-testid="add-dialog">
        <DialogHeader><DialogTitle className="pe-8 leading-snug">Add a role to {p.name}</DialogTitle><DialogDescription>Checks run before anything is saved.</DialogDescription></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5"><Label id="rpg-role-l">Role</Label>
            <Select value={role || null} items={b.roles} onValueChange={v => { if (v) { setRole(v as string); setError('') } }}>
              <SelectTrigger className="w-full" aria-labelledby="rpg-role-l" data-testid="role"><SelectValue placeholder="Choose a role" /></SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>{groups.map(g => <SelectGroup key={g}><SelectLabel>{g}</SelectLabel>{b.roles.filter(r => r.group === g).map(r => <SelectItem key={r.value} value={r.value} className="min-h-9">{r.label}</SelectItem>)}</SelectGroup>)}</SelectContent>
            </Select></div>
          {c.kind === 'no' && !error ? <Alert variant="destructive" data-testid="check-no"><CircleAlert aria-hidden /><AlertTitle>Cannot give this role</AlertTitle><AlertDescription className="flex flex-col items-start gap-2">{c.text}{c.useCover && a.canCover() ? <Button variant="outline" size="sm" className="text-foreground" data-testid="use-cover" onClick={() => a.goCover(role)}>Use Cover instead</Button> : null}</AlertDescription></Alert> : null}
          {c.kind === 'has' && !error ? <Alert data-testid="check-has"><Info aria-hidden /><AlertTitle>{c.text}</AlertTitle></Alert> : null}
          {c.kind === 'dates' ? <Alert variant="destructive" data-testid="check-dates"><CircleAlert aria-hidden /><AlertTitle>{c.text}</AlertTitle></Alert> : null}
          {c.ok ? <Alert data-testid="check-ok"><ShieldCheck aria-hidden /><AlertTitle>Checks passed</AlertTitle><AlertDescription>{c.hint ? c.hint + '. ' : ''}{c.text}</AlertDescription></Alert> : null}
          <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2"><div className="min-w-0 space-y-1.5"><Label htmlFor="rpg-from">Starts</Label><Input id="rpg-from" type="date" value={from} min={b.today} onChange={e => setFrom(e.target.value)} /></div>
            <div className="min-w-0 space-y-1.5"><Label htmlFor="rpg-to">Ends (optional)</Label><Input id="rpg-to" type="date" value={to} min={from} onChange={e => setTo(e.target.value)} /></div></div>
          <div className="space-y-1.5"><Label htmlFor="rpg-why">Reason</Label><Textarea id="rpg-why" value={why} maxLength={300} onChange={e => setWhy(e.target.value)} placeholder="Why is this role being given?" /></div>
          <Refused text={error} />
        </div>
        <DialogFooter><Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button data-testid="give" disabled={vm.look || busy || !c.ok || why.trim().length < 3} onClick={go}>{busy ? 'Saving...' : 'Give role'}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
