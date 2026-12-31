// Kiosk Requests (views/KioskRequests.vue), ported 1:1. For workers with no phone and no GRVY Ops login: a supervisor logs the ask, HR or Accounts moves it Open, In progress, Done.
// Owner, and managers from grade P4. Needs the `kiosk` flag and the kiosk_requests rules; until then it says so. Moving a status never messages the worker.
import { Fragment, useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { detailFields, KIOSK_DENY, KIOSK_NEXT, KIOSK_STATUSES, KIOSK_TYPES, defaultTo, kioskAllowed, kioskRef, mid4, type KioskRequest, type KioskType } from '@hrm/logic/kiosk'
import { time12 } from '@hrm/logic/requests'
import { stamp, whenText } from '@hrm/logic/dates'
import { useKioskStore } from '@hrm/stores/kiosk'
import { useMeStore } from '@hrm/stores/me'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@kit/components/ui/table'
import { ToggleButton } from '@kit/components/ui/toggle-button'
import { cn } from '@kit/lib/utils'
import { useVue } from '~/bridge'
import { session } from '~/shell/session'
import { Banner } from '~/ui/Banner'
import { Dialog } from '~/ui/Dialog'
import { Empty, NeedsRules } from '~/ui/Empty'
import { Field } from '~/ui/Field'
import { Loading } from '~/ui/Loading'
import { NativeSelect } from '~/ui/NativeSelect'
import { PageActions } from '~/ui/PageActions'
import { Pill } from '~/ui/Pill'
import { useFeature, useLive } from '~/ui/hooks'
import { PAvatar } from '~/ui/people'
import { toast } from '~/ui/toast'

const THEME: Record<string, string> = { Open: 'amber', 'In progress': 'blue', Done: 'green' }
const dateOf = (createdAt: number) => whenText(new Date(createdAt + 5 * 3600000).toISOString().slice(0, 10))

export function KioskRequests() {
  const k = useLive(useKioskStore, (s) => [s.rows, s.workers, s.status, s.shiftOptions])
  const me = useLive(useMeStore, (s) => [s.status, s.grade])
  const role = useVue(session.role)
  const isQa = useVue(session.isQa)
  const on = useFeature('kiosk')
  const navigate = useNavigate()
  const [chip, setChip] = useState('All')
  const [q, setQ] = useState('')
  const [typeF, setTypeF] = useState('')
  const [sel, setSel] = useState<KioskRequest | null>(null)
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState(false)
  const [wq, setWq] = useState('')
  const [pickId, setPickId] = useState('')
  const [type, setType] = useState<string>('Leave')
  const [sentTo, setSentTo] = useState('HR')
  const [values, setValues] = useState<Record<string, string>>({})
  const [confirmed, setConfirmed] = useState(false)
  const [err, setErr] = useState('')
  const allowed = kioskAllowed(role, me.grade)

  useEffect(() => { void me.load() }, [me])
  useEffect(() => {
    if (allowed && on && k.status === 'idle') { void k.load().then(() => k.loadWorkers()) }
  }, [allowed, on, k, k.status])

  const rows = k.rows.filter((r) => (chip === 'All' || r.status === chip) && (!typeF || r.type === typeF) && (!q || r.employeeName.toLowerCase().includes(q.toLowerCase())))
  const count = (s: string) => (s === 'All' ? k.rows.length : k.rows.filter((r) => r.status === s).length)
  const matches = k.workers.filter((w) => !wq || w.name.toLowerCase().includes(wq.toLowerCase()) || mid4(w.machineId).includes(wq)).slice(0, 40)
  const worker = k.workers.find((w) => w.id === pickId) ?? null
  const val = (label: string, v: string) => (/^(From|To|Date|From date)$/.test(label) && /^\d{4}-\d\d-\d\d$/.test(v) ? whenText(v) : label === 'Punch time' && /^\d\d:\d\d$/.test(v) ? time12(v) : v)

  async function move(to: string) {
    if (!sel) return
    setBusy(true)
    const r = await k.move(sel._id!, to)
    setBusy(false)
    toast(r.message)
    if (r.ok) setSel(k.rows.find((x) => x._id === sel._id) ?? null)
  }
  const start = () => { setAdding(true); setErr(''); setWq(''); setPickId(''); setType('Leave'); setSentTo('HR'); setValues({}); setConfirmed(false) }
  async function create() {
    setBusy(true)
    const r = await k.create({ worker, type, sentTo, values, confirmedInPerson: confirmed, via: 'supervisor' })
    setBusy(false)
    if (r.ok) { setAdding(false); toast(r.message) } else setErr(r.message)
  }
  const changeType = (t: string) => { setType(t); setSentTo(defaultTo(t)); setValues({}) }

  if (me.status === 'idle' || me.status === 'loading') return <div className="mx-auto max-w-5xl"><Loading label="Loading" /></div>
  if (!allowed) return <div className="mx-auto max-w-5xl" data-testid="kiosk-denied"><NeedsRules title="Not for your role" text={KIOSK_DENY} /></div>

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-3" data-testid="kiosk-requests">
      <PageActions>
        {on && k.status === 'ready' ? <Button size="sm" variant="outline" data-testid="open-station" onClick={() => navigate('/kiosk-station')}>Open kiosk station</Button> : null}
        {on && !isQa && k.status === 'ready' ? <Button size="sm" data-testid="new-kiosk" onClick={start}>New kiosk request</Button> : null}
      </PageActions>
      {!on ? <NeedsRules title="Kiosk requests are not switched on yet" text="This screen stores its requests in a new collection (kiosk_requests) whose rules still have to be published. Until then it reads and writes nothing." flag="VITE_KIOSK_REQUESTS" />
        : k.status === 'loading' || k.status === 'idle' ? <Loading label="Loading kiosk requests" />
        : k.status === 'denied' ? <NeedsRules title="This login cannot open kiosk requests" text={role === 'owner' ? 'The server refused the read. The kiosk_requests rules may not be published yet. Nothing was loaded or saved.' : 'The server only lets owners, and managers whose login is linked to an employee record at grade P4 or P5, read kiosk requests. This login is not on that list. Nothing was loaded or saved. Ask an owner.'} />
        : k.status === 'error' ? <Banner tone="red">Could not load kiosk requests. Check your connection and try again.</Banner>
        : (
          <>
            <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-1.5">
              {['All', ...KIOSK_STATUSES].map((s) => <ToggleButton key={s} size="sm" pressed={chip === s} data-chip={s} onClick={() => setChip(s)}>{s} <i className="not-italic opacity-70">{count(s)}</i></ToggleButton>)}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input type="text" className="max-w-60" aria-label="Search worker name" placeholder="Search worker name" value={q} onChange={(e) => setQ(e.target.value)} />
              <NativeSelect aria-label="Type" value={typeF} onChange={(e) => setTypeF(e.target.value)}><option value="">All types</option>{KIOSK_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</NativeSelect>
              <span className="ml-auto text-sm text-muted-foreground">{rows.length === k.rows.length ? k.rows.length : rows.length + ' of ' + k.rows.length} requests</span>
            </div>
            <Card className="gap-0 overflow-hidden py-0">
              <Table className="min-w-[760px]">
                <TableHeader><TableRow><TableHead>Worker</TableHead><TableHead>Machine ID</TableHead><TableHead>Request type</TableHead><TableHead>Logged by</TableHead><TableHead>Sent to</TableHead><TableHead>Date</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
                <TableBody>
                  {!rows.length ? <TableRow><TableCell colSpan={7}><Empty title="No kiosk requests match.">Try a different name, type or status.</Empty></TableCell></TableRow> : null}
                  {rows.map((r) => (
                    <TableRow key={r._id} tabIndex={0} data-row={r._id} className="cursor-pointer" onClick={() => setSel(r)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setSel(r) } }}>
                      <TableCell><span className="flex items-center gap-2"><PAvatar name={r.employeeName} size={28} /><b>{r.employeeName}</b></span></TableCell>
                      <TableCell>{mid4(r.machineId)}</TableCell><TableCell>{r.type}</TableCell><TableCell>{r.loggedByName || r.loggedBy}</TableCell><TableCell>{r.sentTo}</TableCell>
                      <TableCell>{dateOf(r.createdAt)}</TableCell>
                      <TableCell><Pill tone={THEME[r.status]}>{r.status}</Pill></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          </>
        )}

      {sel ? (
        <Dialog title={`Kiosk request ${kioskRef(sel._id!)}`} drawer onClose={() => setSel(null)}>
          <div className="flex flex-col gap-3">
            <Card><CardHeader><CardTitle>Details</CardTitle></CardHeader><CardContent data-testid="kiosk-details">
              <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
                <dt className="text-muted-foreground">Worker</dt><dd className="m-0">{sel.employeeName}</dd><dt className="text-muted-foreground">Machine ID</dt><dd className="m-0 font-mono">{mid4(sel.machineId)}</dd><dt className="text-muted-foreground">Department</dt><dd className="m-0">{sel.department}</dd><dt className="text-muted-foreground">Request type</dt><dd className="m-0">{sel.type}</dd>
                {sel.details.map((d) => <Fragment key={d.label}><dt className="text-muted-foreground">{d.label}</dt><dd className="m-0">{val(d.label, d.value)}</dd></Fragment>)}
                <dt className="text-muted-foreground">Sent to</dt><dd className="m-0">{sel.sentTo}</dd><dt className="text-muted-foreground">Status</dt><dd className="m-0"><Pill tone={THEME[sel.status]}>{sel.status}</Pill></dd>
              </dl>
            </CardContent></Card>
            <Card><CardHeader><CardTitle>Timeline</CardTitle></CardHeader><CardContent>
              <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm" data-testid="kiosk-timeline">
                <li className="font-medium">{sel.via === 'kiosk' ? 'Logged at the kiosk' : 'Logged by supervisor'}<small className="block font-normal text-muted-foreground">{sel.loggedByName || sel.loggedBy}, {stamp(sel.createdAt)}</small></li>
                <li className={cn(sel.seenAt ? 'font-medium' : 'text-muted-foreground')}>Seen by HR<small className="block font-normal text-muted-foreground">{sel.seenAt ? stamp(sel.seenAt) : 'Not yet'}</small></li>
                <li className={cn(sel.doneAt ? 'font-medium' : 'text-muted-foreground')}>Done<small className="block font-normal text-muted-foreground">{sel.doneAt ? stamp(sel.doneAt) : 'Not yet'}</small></li>
              </ul>
            </CardContent></Card>
            <Card><CardHeader><CardTitle>HR action</CardTitle></CardHeader><CardContent>
              <div className="flex flex-wrap gap-2">
                {KIOSK_NEXT[sel.status].map((to, i) => <Button key={to} variant={i === 0 ? 'default' : 'outline'} disabled={busy} data-move={to} onClick={() => void move(to)}>{to === 'Open' ? (sel.status === 'Done' ? 'Reopen' : 'Back to open') : to === 'In progress' ? 'Mark seen, in progress' : 'Mark done'}</Button>)}
              </div>
              <p className="mb-0 mt-2.5 text-xs text-muted-foreground">Moving the status does not message the worker. Their supervisor tells them.</p>
            </CardContent></Card>
          </div>
        </Dialog>
      ) : null}

      {adding ? (
        <Dialog title="New kiosk request" onClose={() => setAdding(false)}
          footer={<><Button variant="outline" onClick={() => setAdding(false)}>Cancel</Button><Button disabled={busy} data-testid="kiosk-create" onClick={() => void create()}>Send request</Button></>}>
          <div className="flex flex-col gap-3" data-testid="kiosk-new">
            <Field id="kn-w" label="Worker (name or machine ID)">
              <Input id="kn-w" type="text" autoComplete="off" value={wq} onChange={(e) => setWq(e.target.value)} />
              <div role="listbox" aria-label="Workers" className="mt-1 flex max-h-40 flex-col gap-1 overflow-y-auto rounded-lg border p-2">
                {matches.map((w) => <label key={w.id} className="flex min-h-8 items-center gap-2 text-sm"><input type="radio" name="kn-pick" value={w.id} checked={pickId === w.id} onChange={() => setPickId(w.id)} /> {w.name} <span className="text-muted-foreground">{mid4(w.machineId)} {w.department}</span></label>)}
                {!matches.length ? <span className="text-xs text-muted-foreground">No worker without a login matches.</span> : null}
              </div>
            </Field>
            <Field id="kn-t" label="Request type"><NativeSelect id="kn-t" className="h-9" value={type} onChange={(e) => changeType(e.target.value)}>{KIOSK_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</NativeSelect></Field>
            <Field id="kn-to" label="Send to"><NativeSelect id="kn-to" className="h-9" value={sentTo} onChange={(e) => setSentTo(e.target.value)}><option>HR</option><option>Accounts</option></NativeSelect></Field>
            {detailFields(k.shiftOptions)[type as KioskType].map((f) => (
              <Field key={f.label} id={'kd-' + f.label} label={f.label}>
                {f.kind === 'select'
                  ? <NativeSelect id={'kd-' + f.label} className="h-9" value={values[f.label] || ''} onChange={(e) => setValues({ ...values, [f.label]: e.target.value })}><option value="">Pick one</option>{f.options?.map((o) => <option key={o} value={o}>{o}</option>)}</NativeSelect>
                  : <Input id={'kd-' + f.label} type={f.kind === 'text' ? 'text' : f.kind} maxLength={300} value={values[f.label] || ''} onChange={(e) => setValues({ ...values, [f.label]: e.target.value })} />}
              </Field>
            ))}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> The worker asked for this in person and confirmed the details.</label>
            {err ? <div role="alert" data-testid="kiosk-error" className="text-sm text-destructive">{err}</div> : null}
          </div>
        </Dialog>
      ) : null}
    </div>
  )
}
