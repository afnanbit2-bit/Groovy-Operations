// Attendance Requests (views/AttRequests.vue), ported 1:1. A worker: ask for a missed punch to be fixed, and see their requests. Owner or manager: the queue, approve or reject.
// Approving makes the main app's correction for that day when VITE_CORRECTIONS_WRITE is on and only marks the request when it is off; it is refused when the day is inside a paid
// payslip. Sending needs the `selfService` flag and rules. Every write is the requests store's own action (sendAtt, decideAtt).
import { useEffect, useMemo, useState } from 'react'
import { ATT_FIXES, ATT_NOTE_MAX, ATT_REASONS, attFixText, attNoteText, type AttRequest } from '@hrm/logic/requests'
import { whenText } from '@hrm/logic/dates'
import { todayKarachi } from '@hrm/logic/leave'
import { staffLabel } from '@hrm/logic/staffLabel'
import { whyOff } from '@hrm/data/offReasons'
import { useRequestsStore } from '@hrm/stores/requests'
import { useActor } from '@hrm/stores/p6'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Textarea } from '@kit/components/ui/textarea'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@kit/components/ui/table'
import { useVue } from '~/bridge'
import { session } from '~/shell/session'
import { Banner } from '~/ui/Banner'
import { Dialog } from '~/ui/Dialog'
import { Empty, NeedsRules } from '~/ui/Empty'
import { Field } from '~/ui/Field'
import { Loading } from '~/ui/Loading'
import { NativeSelect } from '~/ui/NativeSelect'
import { Pill } from '~/ui/Pill'
import { useFeature, useLive } from '~/ui/hooks'
import { toast } from '~/ui/toast'

const THEME: Record<string, string> = { waiting: 'amber', approved: 'green', rejected: 'red' }
const LABEL: Record<string, string> = { waiting: 'Waiting', approved: 'Approved', rejected: 'Rejected' }
const BLANK = { day: '', reason: '', fix: '', time: '', outTime: '', note: '' }

export function AttRequests() {
  const rq = useLive(useRequestsStore, (s) => [s.att, s.attStatus])
  const role = useVue(session.role)
  const isQa = useVue(session.isQa)
  const actor = useMemo(() => useActor(), [])
  const selfOn = useFeature('selfService')
  const worker = role === 'worker'
  const [f, setF] = useState(BLANK)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [dec, setDec] = useState<{ row: AttRequest; action: 'approve' | 'reject' } | null>(null)
  const [note, setNote] = useState('')
  const [derr, setDerr] = useState('')
  const today = todayKarachi()
  const waiting = rq.att.filter((r) => r.status === 'waiting')
  // useActor returns Vue computeds; read through the bridge so a role switch re-renders
  const isOm = useVue(actor.isOm)
  const me = useVue(actor.u)

  useEffect(() => { void rq.loadAtt(selfOn) }, [rq, selfOn])
  async function send(e: React.FormEvent) {
    e.preventDefault()
    setMsg(''); setBusy(true)
    const r = await rq.sendAtt(f, selfOn)
    setBusy(false)
    if (r.ok) { toast(r.message); setF(BLANK) } else setMsg(r.message)
  }
  async function decide() {
    if (!dec) return
    setBusy(true)
    const r = await rq.decideAtt(dec.row._id!, dec.action, note)
    setBusy(false)
    if (r.ok) { setDec(null); toast(r.message) } else setDerr(r.message)
  }
  const open = (row: AttRequest, action: 'approve' | 'reject') => { setDec({ row, action }); setNote(''); setDerr('') }
  const set = (p: Partial<typeof BLANK>) => setF((x) => ({ ...x, ...p }))

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-3" data-testid="att-requests">
      {rq.attStatus === 'loading' || rq.attStatus === 'idle' ? <Loading label="Loading requests" />
        : rq.attStatus === 'denied' ? <NeedsRules title="Attendance requests are not switched on yet" text="There is no rule for this collection yet, so the server refuses the read. Until the new rules are published, ask HR to correct a day for you." flag="VITE_SELF_SERVICE" />
        : rq.attStatus === 'error' ? <Banner tone="red">Could not load requests. Check your connection and try again.</Banner>
        : worker ? (
          <>
            <p className="m-0 text-sm text-muted-foreground">Missed a punch or the machine failed? Ask for the day to be fixed. HR will answer. For a shift change, ask at the Kiosk.</p>
            <div className="grid items-start gap-6 md:grid-cols-[repeat(auto-fit,minmax(min(100%,22rem),1fr))]">
              <Card>
                <CardHeader><CardTitle>New attendance request</CardTitle></CardHeader>
                <CardContent>
                  <form className="flex flex-col gap-3" onSubmit={(e) => void send(e)}>
                    <Field id="ar-day" label="Day"><Input id="ar-day" type="date" max={today} value={f.day} onChange={(e) => set({ day: e.target.value })} /></Field>
                    <Field id="ar-why" label="What happened"><NativeSelect id="ar-why" className="h-9" value={f.reason} onChange={(e) => set({ reason: e.target.value })}><option value="">Pick one</option>{ATT_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}</NativeSelect></Field>
                    <Field id="ar-fix" label="What to fix"><NativeSelect id="ar-fix" className="h-9" value={f.fix} onChange={(e) => set({ fix: e.target.value })}><option value="">Pick one</option>{ATT_FIXES.map((r) => <option key={r} value={r}>{r}</option>)}</NativeSelect></Field>
                    {f.fix === 'Whole day' ? (
                      <>
                        <Field id="ar-in" label="In time"><Input id="ar-in" type="time" value={f.time} onChange={(e) => set({ time: e.target.value })} /></Field>
                        <Field id="ar-out" label="Out time"><Input id="ar-out" type="time" value={f.outTime} onChange={(e) => set({ outTime: e.target.value })} /></Field>
                      </>
                    ) : f.fix ? <Field id="ar-time" label="Time"><Input id="ar-time" type="time" value={f.time} onChange={(e) => set({ time: e.target.value })} /></Field> : null}
                    <Field id="ar-note" label="Note"><Textarea id="ar-note" rows={3} maxLength={ATT_NOTE_MAX} placeholder="At least 10 characters" value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field>
                    {msg ? <div role="alert" data-testid="att-msg" className="rounded-lg border border-destructive/30 bg-destructive-soft px-3 py-2 text-sm text-destructive-soft-foreground">{msg}</div> : null}
                    <div><Button type="submit" disabled={busy} title={whyOff({ off: !selfOn })} data-testid="att-send">Send request</Button></div>
                  </form>
                </CardContent>
              </Card>
              <div className="flex flex-col gap-2.5">
                <h3 className="m-0 mt-1 text-sm font-semibold">Your requests</h3>
                {rq.att.map((r) => (
                  <Card key={r._id} className="gap-1.5 p-3.5" role="article" data-req={r._id}>
                    <div className="flex flex-wrap items-center justify-between gap-2"><b>{whenText(r.day)}</b><Pill tone={THEME[r.status]}>{LABEL[r.status]}</Pill></div>
                    <div className="flex flex-wrap gap-x-3 text-sm text-muted-foreground"><span>{r.reason}</span><span>{attFixText(r)}</span></div>
                    <p className="m-0 text-sm">{attNoteText(r)}</p>
                    {r.decisionNote ? <div className="text-xs text-muted-foreground">{staffLabel(r.decidedByName, !worker)}: {r.decisionNote}</div> : null}
                  </Card>
                ))}
                {!rq.att.length ? <Empty title="No requests yet">What you send shows here with its status.</Empty> : null}
              </div>
            </div>
          </>
        ) : (
          <>
            <Card className="gap-0 overflow-hidden py-0" data-testid="att-queue">
              <Table>
                <TableHeader><TableRow><TableHead>Person</TableHead><TableHead>Day</TableHead><TableHead>What happened</TableHead><TableHead>Fix</TableHead><TableHead>Status</TableHead><TableHead>Actions</TableHead></TableRow></TableHeader>
                <TableBody>
                  {!rq.att.length ? <TableRow><TableCell colSpan={6}><Empty title="No requests">When a worker sends one it appears here.</Empty></TableCell></TableRow> : null}
                  {rq.att.map((r) => (
                    <TableRow key={r._id} data-req={r._id}>
                      <TableCell className="whitespace-normal"><b>{rq.nameOf(r.employeeId, r.employeeName)}</b><br /><small className="text-muted-foreground">{attNoteText(r)}</small></TableCell>
                      <TableCell>{whenText(r.day)}</TableCell><TableCell className="whitespace-normal">{r.reason}</TableCell><TableCell className="whitespace-normal">{attFixText(r)}</TableCell>
                      <TableCell><Pill tone={THEME[r.status]}>{LABEL[r.status]}</Pill></TableCell>
                      <TableCell>
                        {r.status === 'waiting' && !isQa && isOm && r.employeeUsername !== me ? (
                          <span className="flex flex-wrap gap-1.5"><Button size="sm" data-act="approve" onClick={() => open(r, 'approve')}>Approve</Button><Button size="sm" variant="outline" data-act="reject" onClick={() => open(r, 'reject')}>Reject</Button></span>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
            <p className="m-0 text-xs text-muted-foreground">{waiting.length} waiting.</p>
          </>
        )}

      {dec ? (
        <Dialog title={`${dec.action === 'approve' ? 'Approve' : 'Reject'} request from ${rq.nameOf(dec.row.employeeId, dec.row.employeeName)}?`} onClose={() => setDec(null)}
          footer={<><Button variant="outline" onClick={() => setDec(null)}>Back</Button><Button disabled={busy} data-testid="decision-ok" onClick={() => void decide()}>{dec.action === 'approve' ? 'Approve' : 'Reject'}</Button></>}>
          <div className="flex flex-col gap-3">
            <Field id="ar-dn" label="Note (optional)"><Textarea id="ar-dn" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            {derr ? <div role="alert" data-testid="decision-error" className="text-sm text-destructive">{derr}</div> : null}
          </div>
        </Dialog>
      ) : null}
    </div>
  )
}
