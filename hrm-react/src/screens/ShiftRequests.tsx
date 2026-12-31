// Shift Requests (views/ShiftRequests.vue), ported 1:1. Owners and managers only (a worker's shift change goes through the Kiosk; the route guard sends a worker Home).
// Inbox and All requests, a card per request, Approve / Reject with an optional note, and "New request" for a person or a whole department. An approved request changes
// the shift for those dates only (or, with no dates, from the day it is decided); the late, early leave and overtime maths use it (logic/shifts.ts requestFor).
import { useEffect, useState } from 'react'
import { todayKarachi } from '@hrm/logic/leave'
import * as R from '@hrm/logic/shiftRequests'
import * as D from '@hrm/logic/departments'
import * as S from '@hrm/logic/shifts'
import { useShiftRequestsStore } from '@hrm/stores/shiftRequests'
import { useAttendanceStore } from '@hrm/stores/attendance'
import { Button } from '@kit/components/ui/button'
import { Card } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Switch } from '@kit/components/ui/switch'
import { Textarea } from '@kit/components/ui/textarea'
import { cn } from '@kit/lib/utils'
import { Banner } from '~/ui/Banner'
import { Dialog } from '~/ui/Dialog'
import { Empty, NeedsRules } from '~/ui/Empty'
import { Field } from '~/ui/Field'
import { Loading } from '~/ui/Loading'
import { NativeSelect } from '~/ui/NativeSelect'
import { PageActions } from '~/ui/PageActions'
import { Pill } from '~/ui/Pill'
import { Segmented } from '~/ui/Segmented'
import { useLive } from '~/ui/hooks'
import { GradeBadge, PAvatar } from '~/ui/people'
import { toast } from '~/ui/toast'

const TIMES = Array.from({ length: 72 }, (_, i) => 300 + i * 15).map((m) => {
  const v = String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')
  return { value: v, label: S.time12(v) }
})
const blank = (st: { people: Array<{ _id?: unknown }>; departments: string[] }) => { const d = todayKarachi(); return { scope: 'person' as R.ReqScope, empId: String(st.people[0]?._id || ''), department: st.departments[0] || '', shift: R.REQUEST_SHIFTS[0] as string, customStart: '09:00', customEnd: '17:00', customLunch: 60, dates: true, from: d, to: d, why: '' } }

export function ShiftRequests() {
  const st = useLive(useShiftRequestsStore, (s) => [s.rows, s.status, s.people, s.departments, s.canAnswer, s.writeOn])
  const att = useLive(useAttendanceStore, (s) => [s.people, s.rawPolicy])
  const [tab, setTab] = useState<'inbox' | 'all'>('inbox')
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState(false)
  const [f, setF] = useState(() => blank(st))
  const [err, setErr] = useState('')

  useEffect(() => { void st.load() }, [st])

  const waiting = st.rows.filter((r) => r.status === 'waiting')
  const list = tab === 'inbox' ? waiting : st.rows
  const canAct = st.canAnswer && st.writeOn
  const emp = (id: string) => att.people.find((p) => p._id === id)
  const issues = S.requestIssues(st.rows as unknown as S.ShiftRequest[])
  const unusable = issues.filter((i) => i.kind !== 'overlap')
  const overlaps = issues.filter((i) => i.kind === 'overlap')
  const nameOf = (id: string) => st.rows.find((r) => r._id === id)?.employeeName || 'a person'

  async function answer(id: string, action: 'approve' | 'reject') {
    setBusy(true)
    const r = await st.answer(id, action, notes[id] || '')
    setBusy(false)
    toast(r.message)
    if (r.ok) setNotes((n) => { const x = { ...n }; delete x[id]; return x })
  }

  const isCustom = f.shift === R.CUSTOM
  const isDept = f.scope === 'department'
  const shiftOptions = R.REQUEST_SHIFTS.map((k) => ({ value: k as string, label: R.shiftLabel(att.rawPolicy, k) }))
  const preview = R.previewLine(f.customStart, f.customEnd, att.rawPolicy)
  const badTimes = isCustom && !preview
  const deptCount = D.peopleIn(f.department, st.people)
  const whoText = isDept ? 'the department' : 'this person'
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }))
  async function create() {
    setBusy(true)
    const r = await st.create(f)
    setBusy(false)
    if (r.ok) { setAdding(false); toast(r.message) } else setErr(r.message)
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-3" data-testid="shift-requests">
      <PageActions>{canAct && st.status === 'ready' ? <Button size="sm" data-testid="new-shift-request" onClick={() => { setF(blank(st)); setErr(''); setAdding(true) }}>New request</Button> : null}</PageActions>
      {st.status === 'idle' || st.status === 'loading' ? <Loading label="Loading shift requests" />
        : st.status === 'denied' ? <NeedsRules title="Shift requests are not switched on on the server yet" text="The server refused the read: the shift_requests rules are not published (or this login is not allowed). Nothing was loaded or saved." flag="VITE_SHIFT_REQUESTS_WRITE" />
        : st.status === 'error' ? <Banner tone="red">Could not load shift requests. Check your connection and try again.</Banner>
        : (
          <>
            {st.canAnswer && !st.writeOn ? <Banner tone="amber" data-testid="sr-off">Answering and adding shift requests is switched off in this build. You can look at them here.</Banner> : null}
            {unusable.length ? <Banner tone="amber" role="alert" data-testid="sr-unusable">{unusable.length} approved request{unusable.length === 1 ? '' : 's'} cannot be used because the shift or the days are not valid ({[...new Set(unusable.map((i) => nameOf(i.id)))].join(', ')}). The usual shift applies for those days.</Banner> : null}
            {overlaps.length ? <Banner tone="amber" data-testid="sr-overlap">{overlaps.length} approved request{overlaps.length === 1 ? '' : 's'} cover{overlaps.length === 1 ? 's' : ''} the same days as a later one. For those days the request answered last is used.</Banner> : null}
            <Segmented tabs label="Shift request views" attr="data-tab" value={tab} onChange={setTab} options={[{ value: 'inbox', label: <>Inbox<span className="ml-1 rounded-full bg-background/30 px-1.5 text-xs">{waiting.length}</span></> }, { value: 'all', label: <>All requests<span className="ml-1 rounded-full bg-background/30 px-1.5 text-xs">{st.rows.length}</span></> }]} />
            <div className="flex flex-col gap-2.5" data-testid="sr-list">
              {list.map((r) => {
                const e = emp(r.employeeId)
                return (
                  <Card key={r._id} className="gap-2 p-3.5" role="article" data-req={r._id} data-status={r.status}>
                    <div className="flex flex-wrap items-center gap-2">
                      <PAvatar name={r.employeeName} size={28} /><b>{r.employeeName}</b>{e ? <GradeBadge grade={e.paygrade} size={18} /> : null}
                      <span className="flex-1" />
                      {R.isDeptRequest(r) ? <Pill tone="blue" data-pill="dept">Whole department</Pill> : null}
                      {r.shift === R.CUSTOM ? <Pill tone="amber" data-pill="custom">Custom shift</Pill> : null}
                      {R.isStanding(r) ? <Pill tone="violet" data-pill="standing">Standing</Pill> : null}
                      <Pill tone={R.STATUS_THEME[r.status]}>{R.pillText(r)}</Pill>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                      {R.isDeptRequest(r) ? <span>Applies to: <b className="text-foreground">{R.appliesText(r, D.peopleIn(r.department, st.people))}</b></span> : <span>Department: <b className="text-foreground">{r.department || 'Not set'}</b></span>}
                      {!R.isDeptRequest(r) ? <span>Current shift: <b className="text-foreground">{R.currentShiftLabel(att.rawPolicy, e || { department: r.department }, r.fromDate || todayKarachi())}</b></span> : null}
                      <span>Asked for: <b className="text-foreground">{R.shiftLabel(att.rawPolicy, r.shift, r)}</b></span>
                      <span>From: <b className="text-foreground">{R.periodText(r, r.status).from}</b></span>
                      <span>To: <b className="text-foreground">{R.periodText(r, r.status).to}</b></span>
                    </div>
                    <p className="m-0 text-sm">{r.reason}</p>
                    {r.status !== 'waiting' ? <div className="text-xs text-muted-foreground" data-testid="sr-hist">{R.history(r)}</div> : null}
                    {canAct && r.status === 'waiting' ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <Input type="text" className="min-w-0 flex-1 basis-44" maxLength={200} placeholder="Note (optional)" aria-label="Note (optional)" value={notes[r._id!] || ''} onChange={(ev) => setNotes({ ...notes, [r._id!]: ev.target.value })} />
                        <Button size="sm" disabled={busy} data-act="approve" onClick={() => void answer(r._id!, 'approve')}>Approve</Button>
                        <Button size="sm" variant="outline" disabled={busy} data-act="reject" onClick={() => void answer(r._id!, 'reject')}>Reject</Button>
                      </div>
                    ) : null}
                  </Card>
                )
              })}
              {!list.length ? <div data-testid="sr-empty"><Empty title={tab === 'inbox' ? 'Nothing is waiting' : 'No shift requests yet'}>{tab === 'inbox' ? 'Every request has an answer.' : 'A request added with New request shows here.'}</Empty></div> : null}
            </div>
          </>
        )}

      {adding ? (
        <Dialog title="New shift request" onClose={() => setAdding(false)}
          footer={<><Button variant="outline" onClick={() => setAdding(false)}>Cancel</Button><Button disabled={busy} data-testid="sr-send" onClick={() => void create()}>Send request</Button></>}>
          <div className="flex flex-col gap-3" data-testid="sr-new">
            <div className="flex flex-wrap items-center gap-2 text-sm"><span>For:</span>
              <div role="group" aria-label="For" className="flex gap-1">
                <Button size="sm" variant={!isDept ? 'default' : 'outline'} aria-pressed={!isDept} data-scope="person" onClick={() => set({ scope: 'person' })}>One person</Button>
                <Button size="sm" variant={isDept ? 'default' : 'outline'} aria-pressed={isDept} data-scope="department" onClick={() => set({ scope: 'department' })}>Whole department</Button>
              </div>
            </div>
            {!isDept ? <Field id="sr-p" label="Person"><NativeSelect id="sr-p" className="h-9" value={f.empId} onChange={(e) => set({ empId: e.target.value })}>{st.people.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</NativeSelect></Field>
              : (
                <Field id="sr-d" label="Department">
                  <NativeSelect id="sr-d" className="h-9" value={f.department} onChange={(e) => set({ department: e.target.value })}>{st.departments.map((d) => <option key={d} value={d}>{d}</option>)}</NativeSelect>
                  <div className="mt-1.5 rounded-lg border bg-muted/50 px-3 py-2 text-sm" data-testid="sr-dept-note">Applies to everyone in this department{f.dates ? ' between From and To' : ', with no end date'}. {f.department} has {deptCount} {deptCount === 1 ? 'person' : 'people'}.</div>
                </Field>
              )}
            <Field id="sr-s" label="Shift asked for"><NativeSelect id="sr-s" className="h-9" value={f.shift} onChange={(e) => set({ shift: e.target.value })}>{shiftOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}<option value={R.CUSTOM}>Custom shift</option></NativeSelect></Field>
            {isCustom ? (
              <div className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-3" data-testid="sr-custom">
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <Field id="sr-cs" label="Start time"><NativeSelect id="sr-cs" className="h-9" value={f.customStart} onChange={(e) => set({ customStart: e.target.value })}>{TIMES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</NativeSelect></Field>
                  <Field id="sr-ce" label="End time"><NativeSelect id="sr-ce" className="h-9" value={f.customEnd} onChange={(e) => set({ customEnd: e.target.value })}>{TIMES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</NativeSelect></Field>
                  <Field id="sr-cl" label="Lunch length"><NativeSelect id="sr-cl" className="h-9" value={f.customLunch} onChange={(e) => set({ customLunch: +e.target.value })}><option value={45}>45 minutes</option><option value={60}>1 hour</option></NativeSelect></Field>
                </div>
                {badTimes ? <div role="alert" data-testid="sr-preview" className="text-sm text-destructive">End time must be after the start time.</div>
                  : <div data-testid="sr-preview" className="text-sm"><b>{preview}</b><br /><span className="text-muted-foreground">{R.previewNote(att.rawPolicy)}</span></div>}
              </div>
            ) : null}
            <div className="flex flex-col gap-1"><span className="text-sm font-medium">Dates</span>
              <div className="flex items-center gap-2 text-sm"><Switch aria-label="Set dates" data-testid="sr-dates" checked={f.dates} onCheckedChange={(v) => { set({ dates: v }); setErr('') }} /><span>Set dates</span>{!f.dates ? <span className="text-xs text-muted-foreground">Optional</span> : null}</div>
            </div>
            {f.dates ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field id="sr-f" label="From"><Input id="sr-f" type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} /></Field>
                <Field id="sr-t" label="To"><Input id="sr-t" type="date" value={f.to} onChange={(e) => set({ to: e.target.value })} /></Field>
              </div>
            ) : <div className="rounded-lg border bg-muted/50 px-3 py-2 text-sm" data-testid="sr-standing-note">No end date: once approved, this applies to {whoText} from the day it is decided, until another request replaces it. It does not change {isDept ? "the department's default shift" : "this person's usual shift"}.</div>}
            <Field id="sr-n" label="Why (5 to 300 characters)"><Textarea id="sr-n" rows={3} value={f.why} onChange={(e) => set({ why: e.target.value })} /></Field>
            {err ? <div role="alert" data-testid="sr-error" className={cn('text-sm text-destructive')}>{err}</div> : null}
          </div>
        </Dialog>
      ) : null}
    </div>
  )
}
