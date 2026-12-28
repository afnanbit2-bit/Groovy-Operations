// Set up the org chart: NEW owner screen (mockup set3/org-setup.html; nothing to compare in Vue). Three parts: department leads, one reports-to line per person, seats nobody fills
// (vacant, undecided, outside partner), a problem list that updates live, and a preview chart. Nothing is saved until "Save org chart"; Save and Discard ask first. Owner only.
// NOT WIRED: the hierarchy store is not on this branch, so Save calls the typed port in orgsetup/port.ts (default: a no-op) and says so. See BUILD-STATUS.md.
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Check, Plus, Users } from 'lucide-react'
import { useDirectoryStore } from '@hrm/stores/directory'
import { buildOrg } from '@hrm/logic/orgchart'
import type { PublicPerson } from '@hrm/data/types'
import { Button, buttonVariants } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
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
import { toast } from '~/ui/toast'
import { useAll } from '~/ui/live'
import { PAvatar } from '~/ui/people'
import { checkTree } from './orgsetup/check'
import { localPort, type Leads, type OrgSetupPort, type Seat, type SeatState } from './orgsetup/port'
import { OrgChart } from './profile/OrgChart'

const STATES: Array<[SeatState, string]> = [['vacant', 'Vacant, we want to fill it'], ['undecided', 'Undecided, not sure yet'], ['partner', 'Outside partner, no login']]
const STL: Record<SeatState, string> = { vacant: 'Vacant', undecided: 'Undecided', partner: 'Partner' }
const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o))
const BLANK_SEAT: Seat = { id: '', title: '', state: '' as SeatState, dept: '', reportsTo: '', office: '' }

export function OrgSetup({ port = localPort }: { port?: OrgSetupPort }) {
  const dir = useAll(useDirectoryStore)
  const role = useVue(session.role)
  const isQa = useVue(session.isQa)
  const owner = role === 'owner'
  const people = dir.people
  const initial = useMemo(() => {
    const rt: Record<string, string> = {}
    for (const p of people) rt[p.id] = p.reportsTo ? (people.find((q) => q.id === p.reportsTo || q.empId === p.reportsTo || q.username.toLowerCase() === p.reportsTo.toLowerCase())?.id ?? p.reportsTo) : ''
    return rt
  }, [people])
  const [leads, setLeads] = useState<Leads>({})
  const [seats, setSeats] = useState<Seat[]>([])
  const [rt, setRt] = useState<Record<string, string>>({})
  const [snap, setSnap] = useState('')
  const [seatDlg, setSeatDlg] = useState<Seat | null>(null)
  const [seatErr, setSeatErr] = useState<Record<string, string>>({})
  const [confirm, setConfirm] = useState<'' | 'save' | 'discard' | { removeSeat: Seat }>('')
  const [saveErr, setSaveErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (owner) void dir.load() }, [owner]) // eslint-disable-line react-hooks/exhaustive-deps
  const ready = dir.status === 'ready'
  useEffect(() => { if (ready) { setRt(initial); setLeads({}); setSeats([]); setSnap(JSON.stringify([{}, [], initial])) } }, [ready, initial])

  const dirty = JSON.stringify([leads, seats, rt]) !== snap
  const depts = useMemo(() => { const d = [...new Set(people.map((p) => p.department).filter(Boolean))].sort(); seats.forEach((s) => { if (s.dept && !d.includes(s.dept)) d.push(s.dept) }); return d }, [people, seats])
  const issues = checkTree(people.map((p) => ({ id: p.id, name: p.name, department: p.department })), rt, leads)
  const pname = (id: string) => people.find((p) => p.id === id)?.name ?? 'Nobody'
  const plist = people.map((p) => ({ v: p.id, l: p.name + (p.title ? ', ' + p.title : '') }))
  const layout = useMemo(() => buildOrg(people.map((p) => ({ ...p, reportsTo: rt[p.id] || '' }) as PublicPerson)), [people, rt])
  const issuesOf = (id: string) => issues.filter((i) => i.id === id && ['dangling', 'cycle', 'too-deep'].includes(i.code))

  function openSeat(s?: Seat) { setSeatDlg(s ? clone(s) : { ...BLANK_SEAT }); setSeatErr({}) }
  function seatOk() {
    const d = seatDlg!, e: Record<string, string> = {}
    if (!d.title.trim()) e.title = 'Enter a title for the seat.'
    else if (seats.some((s) => s.id !== d.id && s.title.trim().toLowerCase() === d.title.trim().toLowerCase() && s.dept === d.dept)) e.title = 'There is already a seat with this title in that department.'
    if (!d.state) e.state = 'Choose vacant, undecided or partner.'
    if (!d.dept) e.dept = 'Choose a department.'
    if (d.state !== 'partner' && !d.reportsTo) e.reportsTo = 'Choose who this seat reports to. Only outside partners can sit outside the tree.'
    if (!d.office) e.office = 'Choose office 1, 2 or 3.'
    setSeatErr(e)
    if (Object.keys(e).length) return
    const n: Seat = { ...d, title: d.title.trim(), id: d.id || 's' + (100 + seats.length + Math.floor(Math.random() * 50)) }
    setSeats(d.id ? seats.map((s) => (s.id === d.id ? n : s)) : [...seats, n])
    setSeatDlg(null)
    toast(d.id ? 'Seat saved. Use Save org chart to publish.' : 'Seat added. Use Save org chart to publish.')
  }
  function discard() { setRt(initial); setLeads({}); setSeats([]); setSaveErr(''); setConfirm(''); toast('Changes discarded.') }
  async function save() {
    const bad = issues.filter((i) => i.code === 'cycle' || i.code === 'too-deep')
    if (bad.length) { setConfirm(''); setSaveErr(`Fix the ${bad.length === 1 ? 'loop or deep line' : 'loops or deep lines'} first: ${bad[0].text}`); return }
    setSaveErr(''); setBusy(true)
    const base: [Leads, Seat[], Record<string, string>] = JSON.parse(snap)
    const calls: Array<Promise<{ ok: boolean; message: string }>> = []
    for (const d of new Set([...Object.keys(base[0]), ...Object.keys(leads)])) if ((base[0][d] || '') !== (leads[d] || '')) calls.push(port.setLead(d, leads[d] || null))
    for (const s of seats) if (JSON.stringify(base[1].find((b) => b.id === s.id)) !== JSON.stringify(s)) calls.push(port.upsertSeat(s))
    for (const b of base[1]) if (!seats.some((s) => s.id === b.id)) calls.push(port.removeSeat(b.id))
    for (const p of people) if ((base[2][p.id] || '') !== (rt[p.id] || '')) calls.push(port.setReportsTo(p.id, rt[p.id] || ''))
    const res = await Promise.all(calls)
    setBusy(false); setConfirm('')
    const failed = res.find((r) => !r.ok)
    if (failed) { setSaveErr(failed.message); return }
    setSnap(JSON.stringify([leads, seats, rt]))
    toast(port.wired ? 'Org chart saved.' : 'Org chart saved in this page only: not wired to the company tree yet.')
  }

  if (!owner) return <div className="mx-auto max-w-5xl" data-testid="orgsetup-denied"><NeedsRules title="Owner only" text="Setting up the org chart is for the owner. Ask the owner if something needs to change." /></div>
  const nameOpt = (id: string) => (id && !plist.some((o) => o.v === id) ? <option value={id}>Unknown person ({id})</option> : null)
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-3" data-testid="org-setup">
      <PageActions>
        <Button size="sm" variant="outline" data-testid="osu-discard" disabled={!dirty} onClick={() => setConfirm('discard')}>Discard changes</Button>
        <Button size="sm" data-testid="osu-save" disabled={!dirty || isQa} onClick={() => setConfirm('save')}>Save org chart</Button>
      </PageActions>
      {!port.wired ? <Banner tone="amber" data-testid="not-wired"><span><b>Not wired yet.</b> The company-tree store is not on this branch, so Save keeps your changes in this page only. Nothing is written to Firestore.</span></Banner> : null}
      {dir.status === 'idle' || dir.status === 'loading' ? <Loading label="Loading the people" />
        : dir.status === 'error' ? <Banner tone="red" data-testid="osu-error">Could not load the org chart. Check your connection and try again.</Banner>
        : !people.length ? <Card><CardContent><div className="flex flex-col items-center gap-2 py-6 text-center"><Users className="size-5 text-muted-foreground" aria-hidden /><b className="text-sm">No people to arrange yet</b><p className="m-0 max-w-prose text-sm text-muted-foreground">The org chart is built from the employee list. Add employees first, then come back to say who reports to whom.</p><Link className={buttonVariants({ variant: 'outline' })} to="/employees">Open Employees</Link></div></CardContent></Card>
        : (
          <>
            <div className="flex flex-wrap items-center gap-2"><span className="flex-1 text-sm text-muted-foreground">Say who leads each department, who reports to whom, and which seats are open. The chart below redraws as you go. Nothing is live until you save.</span><Link className={buttonVariants({ variant: 'outline', size: 'sm' })} to="/my-team"><Users />Open My Team</Link></div>
            {saveErr ? <Banner tone="red" data-testid="osu-save-error">{saveErr}</Banner> : null}
            <Card id="org-issues"><CardHeader><CardTitle>Problems the chart found</CardTitle></CardHeader><CardContent>
              {!issues.length ? <div className="flex flex-wrap items-center gap-2" data-testid="no-problems"><Pill tone="green"><Check className="size-3" />No problems</Pill><span className="text-sm text-muted-foreground">Every person and seat has a clear place in the chart.</span></div>
                : <ul className="m-0 flex list-none flex-col gap-2 p-0" data-testid="issues">{issues.map((i, k) => <li key={k} className="flex items-start gap-2 text-sm"><Pill tone={i.code === 'cycle' || i.code === 'too-deep' ? 'red' : 'amber'}>{i.code === 'cycle' ? 'Loop' : i.code === 'too-deep' ? 'Too deep' : i.code === 'lead-outside-department' ? 'Check' : 'Fix this'}</Pill><span>{i.text}</span></li>)}</ul>}
            </CardContent></Card>

            <Card><CardHeader><CardTitle>Department leads <small className="ml-1 text-xs font-normal text-muted-foreground">Each department has one lead. The chart tags them with "Lead".</small></CardTitle></CardHeader><CardContent className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-sm" data-testid="leads-table"><thead><tr className="border-b text-left"><th scope="col" className="p-2">Department</th><th scope="col" className="p-2">Lead</th><th scope="col" className="p-2">Check</th></tr></thead><tbody>
                {depts.map((d) => {
                  const id = leads[d] || '', fl = id ? issues.filter((i) => i.id === id && /^lead-/.test(i.code) && i.text.includes(d)) : []
                  return (
                    <tr key={d} className="border-b"><td className="p-2"><b>{d}</b></td>
                      <td className="p-2"><NativeSelect id={'lead-' + d.replace(/\W/g, '')} aria-label={'Lead of ' + d} className="h-9 w-full max-w-xs" value={id} onChange={(e) => setLeads({ ...leads, [d]: e.target.value })}><option value="">No lead</option>{nameOpt(id)}{plist.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}</NativeSelect></td>
                      <td className="p-2">{fl.length ? <Pill tone="amber">{fl[0].code === 'lead-missing' ? 'Not active' : 'Other department'}</Pill> : <Pill tone="green">Fine</Pill>}</td></tr>
                  )
                })}
              </tbody></table>
            </CardContent></Card>

            <Card><CardHeader><CardTitle>Who reports to whom <small className="ml-1 text-xs font-normal text-muted-foreground">One line per active person. Leave it empty for the top of the chart.</small></CardTitle></CardHeader><CardContent className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm" data-testid="reports-table"><thead><tr className="border-b text-left"><th scope="col" className="p-2">Person</th><th scope="col" className="p-2">Department</th><th scope="col" className="p-2">Reports to</th><th scope="col" className="p-2">Check</th></tr></thead><tbody>
                {people.map((p) => {
                  const fl = issuesOf(p.id), cur = rt[p.id] || ''
                  return (
                    <tr key={p.id} className="border-b"><td className="p-2"><span className="flex items-center gap-2"><PAvatar name={p.name} size={28} /><span className="flex flex-col"><b>{p.name}</b><small className="text-muted-foreground">{p.title}</small></span></span></td>
                      <td className="p-2">{p.department}</td>
                      <td className="p-2"><NativeSelect id={'rt-' + p.id} aria-label={'Reports to, ' + p.name} className="h-9 w-full max-w-xs" value={cur} onChange={(e) => setRt({ ...rt, [p.id]: e.target.value })}><option value="">Nobody, top of the chart</option>{nameOpt(cur)}{plist.filter((o) => o.v !== p.id).map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}</NativeSelect></td>
                      <td className="p-2">{fl.length ? <Pill tone={fl[0].code === 'dangling' ? 'amber' : 'red'}>{fl[0].code === 'cycle' ? 'Loop' : fl[0].code === 'too-deep' ? 'Too deep' : 'Unknown person'}</Pill> : <Pill tone="green">Fine</Pill>}</td></tr>
                  )
                })}
              </tbody></table>
            </CardContent></Card>

            <Card><CardHeader className="flex flex-row items-center justify-between gap-2"><CardTitle>Seats nobody fills <small className="ml-1 text-xs font-normal text-muted-foreground">Vacant seats, undecided seats and outside partners.</small></CardTitle><Button size="sm" data-testid="seat-add" onClick={() => openSeat()}><Plus />Add a seat</Button></CardHeader><CardContent className="overflow-x-auto">
              {!seats.length ? <Empty title="No seats yet">Add a seat when a role is open, still undecided, or held by an outside partner.</Empty> : (
                <table className="w-full min-w-[560px] text-sm" data-testid="seats-table"><thead><tr className="border-b text-left"><th scope="col" className="p-2">Title</th><th scope="col" className="p-2">Kind</th><th scope="col" className="p-2">Department</th><th scope="col" className="p-2">Reports to</th><th scope="col" className="p-2">Office</th><th scope="col" className="p-2"><span className="sr-only">Actions</span></th></tr></thead><tbody>
                  {seats.map((s) => <tr key={s.id} className="border-b" data-seat={s.id}><td className="p-2"><b>{s.title}</b></td><td className="p-2"><Pill tone={s.state === 'vacant' ? 'amber' : 'gray'}>{STL[s.state]}</Pill></td><td className="p-2">{s.dept}</td><td className="p-2">{s.reportsTo ? pname(s.reportsTo) : 'Nobody'}</td><td className="p-2">{s.office || 'Not set'}</td>
                    <td className="p-2"><span className="flex gap-1.5"><Button size="sm" variant="outline" data-act="seat-edit" aria-label={'Edit seat ' + s.title} onClick={() => openSeat(s)}>Edit</Button><Button size="sm" variant="outline" data-act="seat-del" aria-label={'Remove seat ' + s.title} onClick={() => setConfirm({ removeSeat: s })}>Remove</Button></span></td></tr>)}
                </tbody></table>
              )}
            </CardContent></Card>

            <Card><CardHeader><CardTitle>Preview <small className="ml-1 text-xs font-normal text-muted-foreground">Click a person to jump to their reports-to line, or a seat to edit it.</small></CardTitle></CardHeader><CardContent className="flex flex-col gap-3">
              <div className="h-[360px]" data-testid="osu-preview">{layout.hasHierarchy ? <OrgChart layout={layout} meId={[]} onOpen={(id) => { const n = document.getElementById('rt-' + id); n?.scrollIntoView?.({ block: 'center' }); n?.focus() }} /> : <Empty title="No reporting lines yet">Pick who each person reports to and the chart appears here.</Empty>}</div>
              {seats.length ? <div className="flex flex-wrap gap-2" data-testid="osu-seats">{seats.map((s) => <button key={s.id} type="button" onClick={() => openSeat(s)} className={cn('rounded-lg border-2 px-3 py-1.5 text-left text-xs hover:border-ring', s.state === 'vacant' ? 'border-dashed' : s.state === 'undecided' ? 'border-dotted' : 'border-solid bg-muted')}><b>{s.title}</b><span className="block text-muted-foreground">{STL[s.state]}, {s.dept}</span></button>)}</div> : null}
            </CardContent></Card>
          </>
        )}

      {seatDlg ? (
        <Dialog title={seatDlg.id ? 'Edit seat' : 'Add a seat'} onClose={() => setSeatDlg(null)} footer={<><Button variant="outline" data-close onClick={() => setSeatDlg(null)}>Cancel</Button><Button data-testid="seat-ok" onClick={seatOk}>{seatDlg.id ? 'Save seat' : 'Add seat'}</Button></>}>
          <form noValidate className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); seatOk() }}>
            <Field id="sd-t" label="Seat title" error={seatErr.title}><Input id="sd-t" maxLength={60} placeholder="For example Store keeper" aria-invalid={seatErr.title ? true : undefined} value={seatDlg.title} onChange={(e) => setSeatDlg({ ...seatDlg, title: e.target.value })} /></Field>
            <Field id="sd-s" label="Kind" error={seatErr.state} hint={seatDlg.state === 'partner' ? 'Partners work with us from outside and never get a login.' : undefined}><NativeSelect id="sd-s" className="h-9" value={seatDlg.state} onChange={(e) => setSeatDlg({ ...seatDlg, state: e.target.value as SeatState })}><option value="">Choose one</option>{STATES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</NativeSelect></Field>
            <Field id="sd-d" label="Department" error={seatErr.dept}><NativeSelect id="sd-d" className="h-9" value={seatDlg.dept} onChange={(e) => setSeatDlg({ ...seatDlg, dept: e.target.value })}><option value="">Choose a department</option>{depts.map((d) => <option key={d} value={d}>{d}</option>)}</NativeSelect></Field>
            <Field id="sd-r" label="Reports to" error={seatErr.reportsTo}><NativeSelect id="sd-r" className="h-9" value={seatDlg.reportsTo} onChange={(e) => setSeatDlg({ ...seatDlg, reportsTo: e.target.value })}><option value="">Nobody</option>{plist.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}</NativeSelect></Field>
            <Field id="sd-o" label="Office" error={seatErr.office}><NativeSelect id="sd-o" className="h-9" value={seatDlg.office} onChange={(e) => setSeatDlg({ ...seatDlg, office: e.target.value })}><option value="">Choose an office</option>{['1', '2', '3'].map((o) => <option key={o} value={o}>Office {o}</option>)}</NativeSelect></Field>
            <button type="submit" hidden />
          </form>
        </Dialog>
      ) : null}
      {confirm === 'discard' ? <Dialog title="Discard changes" onClose={() => setConfirm('')} footer={<><Button variant="outline" data-close onClick={() => setConfirm('')}>Cancel</Button><Button variant="destructive" data-testid="confirm-ok" onClick={discard}>Discard</Button></>}><p className="m-0 text-sm">This puts leads, reporting lines and seats back to how they were when you opened this page.</p></Dialog> : null}
      {confirm === 'save' ? <Dialog title="Save the org chart" onClose={() => setConfirm('')} footer={<><Button variant="outline" data-close onClick={() => setConfirm('')}>Cancel</Button><Button data-testid="confirm-ok" disabled={busy} onClick={() => void save()}>Save org chart</Button></>}><p className="m-0 text-sm">This changes what everyone sees on My Team. {issues.length ? `${issues.length} ${issues.length === 1 ? 'problem' : 'problems'} will still be flagged and ignored by the chart. ` : ''}Nothing else about pay or access changes.{!port.wired ? ' Not wired yet: the change stays in this page only.' : ''}</p></Dialog> : null}
      {typeof confirm === 'object' ? <Dialog title="Remove this seat" onClose={() => setConfirm('')} footer={<><Button variant="outline" data-close onClick={() => setConfirm('')}>Cancel</Button><Button variant="destructive" data-testid="confirm-ok" onClick={() => { const s = confirm.removeSeat; setSeats(seats.filter((x) => x.id !== s.id)); setConfirm(''); toast('Seat removed. Use Save org chart to publish.') }}>Remove seat</Button></>}><p className="m-0 text-sm">Remove the seat "{confirm.removeSeat.title}" from the chart? Nobody is affected, because nobody sits in a seat.</p></Dialog> : null}
    </div>
  )
}
