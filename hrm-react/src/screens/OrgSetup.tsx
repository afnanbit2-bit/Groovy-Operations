// Set up the org chart: NEW owner screen (mockup set3/org-setup.html; nothing to compare in Vue). Three parts: department leads, one reports-to line per person, seats nobody fills
// (vacant, undecided, outside partner), a problem list that updates live, and a preview chart. Nothing is saved until "Save org chart"; Save and Discard ask first. Owner only.
// WIRED to the portal's own stores through the bridge, no copies: stores/employees.ts setReportsTo (writes reportsTo, rewrites the worker copy), stores/org.ts setLead / upsertSeat / removeSeat
// (hrm_public/org), and the problem list is logic/hierarchy.ts buildHierarchy (see orgsetup/model.ts). The stores decide who may write (owner or manager until the owner-only rule ships); this page is owner only.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Check, Plus, Users } from 'lucide-react'
import { useEmployeesStore } from '@hrm/stores/employees'
import { useOrgStore } from '@hrm/stores/org'
import { isActiveEmployee } from '@hrm/logic/active'
import { buildOrg } from '@hrm/logic/orgchart'
import type { Seat, SeatState } from '@hrm/logic/hierarchy'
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
import { applyStep, problems, steps, type Draft, type Person, type Step } from './orgsetup/model'
import { OrgChart } from './profile/OrgChart'

const STATES: Array<[SeatState, string]> = [['vacant', 'Vacant, we want to fill it'], ['undecided', 'Undecided, not sure yet'], ['partner', 'Outside partner, no login']]
const STL: Record<SeatState, string> = { vacant: 'Vacant', undecided: 'Undecided', partner: 'Partner' }
const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o))
const BLANK_SEAT: Seat = { id: '', title: '', state: '' as SeatState, department: '', reportsTo: '', office: '' }

export function OrgSetup() {
  const emp = useAll(useEmployeesStore)
  const org = useAll(useOrgStore)
  const role = useVue(session.role)
  const isQa = useVue(session.isQa)
  const owner = role === 'owner'
  const people = useMemo<Person[]>(() => emp.rows.filter(isActiveEmployee).map((e) => ({ id: e._id, name: e.name || e._id, title: e.designation || '', department: e.department || '', username: e.username || '', reportsTo: e.reportsTo || '' })), [emp.rows])
  const norm = (ref: string) => (ref ? (people.find((q) => q.id === ref || q.username.toLowerCase() === ref.toLowerCase())?.id ?? ref) : '')
  const [base, setBase] = useState<Draft>({ leads: {}, seats: [], rt: {} })
  const [leads, setLeads] = useState<Draft['leads']>({})
  const [seats, setSeats] = useState<Seat[]>([])
  const [rt, setRt] = useState<Record<string, string>>({})
  const [seatDlg, setSeatDlg] = useState<Seat | null>(null)
  const [seatErr, setSeatErr] = useState<Record<string, string>>({})
  const [confirm, setConfirm] = useState<'' | 'save' | 'discard' | { removeSeat: Seat }>('')
  const [saveErr, setSaveErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (owner) { void emp.load(); void org.load() } }, [owner]) // eslint-disable-line react-hooks/exhaustive-deps
  const ready = emp.status === 'ready' && org.status === 'ready'
  const loaded = useRef(false)
  // Take the stored tree once, when both reads are in. Later changes to the stores (our own saves) never reset what is being edited.
  useEffect(() => {
    if (!ready || loaded.current) return
    loaded.current = true
    const r: Record<string, string> = {}
    for (const p of people) r[p.id] = norm(p.reportsTo)
    const b: Draft = { leads: { ...org.doc.leads }, seats: org.doc.seats.map((x) => ({ ...x })), rt: r }
    setBase(b); setLeads(clone(b.leads)); setSeats(clone(b.seats)); setRt({ ...r })
  }, [ready]) // eslint-disable-line react-hooks/exhaustive-deps

  const draft: Draft = { leads, seats, rt }
  const dirty = JSON.stringify(draft) !== JSON.stringify(base)
  const depts = useMemo(() => { const d = [...new Set(people.map((p) => p.department).filter(Boolean))].sort(); for (const x of [...seats.map((s) => s.department), ...Object.keys(leads)]) if (x && !d.includes(x)) d.push(x); return d }, [people, seats, leads])
  const issues = useMemo(() => problems(people, draft), [people, leads, seats, rt]) // eslint-disable-line react-hooks/exhaustive-deps
  const pname = (id: string) => people.find((p) => p.id === id)?.name ?? 'Nobody'
  const plist = people.map((p) => ({ v: p.id, l: p.name + (p.title ? ', ' + p.title : '') }))
  const layout = useMemo(() => buildOrg(people.map((p) => ({ id: p.id, empId: p.id, username: p.username, name: p.name, title: p.title, department: p.department, grade: null, about: '', photoUrl: '', banner: null, askMe: [], reportsTo: rt[p.id] || '' }) as PublicPerson)), [people, rt])
  const issuesOf = (id: string) => issues.filter((i) => i.id === id && ['dangling-reports-to', 'cycle', 'too-deep'].includes(i.code))

  function openSeat(s?: Seat) { setSeatDlg(s ? clone(s) : { ...BLANK_SEAT }); setSeatErr({}) }
  function seatOk() {
    const d = seatDlg!, e: Record<string, string> = {}
    if (!d.title.trim()) e.title = 'Enter a title for the seat.'
    else if (seats.some((s) => s.id !== d.id && s.title.trim().toLowerCase() === d.title.trim().toLowerCase() && s.department === d.department)) e.title = 'There is already a seat with this title in that department.'
    if (!d.state) e.state = 'Choose vacant, undecided or partner.'
    if (!d.department) e.dept = 'Choose a department.'
    if (d.state !== 'partner' && !d.reportsTo) e.reportsTo = 'Choose who this seat reports to. Only outside partners can sit outside the tree.'
    if (!d.office) e.office = 'Choose office 1, 2 or 3.'
    setSeatErr(e)
    if (Object.keys(e).length) return
    const taken = new Set([...seats.map((s) => s.id), ...people.map((p) => p.id)])
    let id = d.id
    for (let n = 100 + seats.length; !id; n++) if (!taken.has('s' + n)) id = 's' + n
    const n: Seat = { ...d, title: d.title.trim(), id }
    setSeats(d.id ? seats.map((s) => (s.id === d.id ? n : s)) : [...seats, n])
    setSeatDlg(null)
    toast(d.id ? 'Seat saved. Use Save org chart to publish.' : 'Seat added. Use Save org chart to publish.')
  }
  function discard() { setRt({ ...base.rt }); setLeads(clone(base.leads)); setSeats(clone(base.seats)); setSaveErr(''); setConfirm(''); toast('Changes discarded.') }
  const run = (s: Step) => s.kind === 'reportsTo' ? emp.setReportsTo(s.id, s.to) : s.kind === 'lead' ? org.setLead(s.dept, s.id) : s.kind === 'seat' ? org.upsertSeat(s.seat) : org.removeSeat(s.id)
  async function save() {
    const bad = issues.filter((i) => i.blocks)
    if (bad.length) { setConfirm(''); setSaveErr(`Fix the ${bad.length === 1 ? 'loop or deep line' : 'loops or deep lines'} first: ${bad[0].text}`); return }
    setSaveErr(''); setBusy(true)
    // One call at a time (each rewrites the worker copy). A reporting line the store refuses only because of the order of the edits is retried after the others.
    let pending = steps(base, draft, people.map((p) => p.id)), b = base
    const why = new Map<Step, string>()
    for (let progress = true; pending.length && progress;) {
      progress = false
      for (const st of [...pending]) {
        const r = await run(st)
        if (r.ok) { b = applyStep(b, st); pending = pending.filter((x) => x !== st); progress = true } else why.set(st, r.message)
      }
    }
    setBusy(false); setConfirm(''); setBase(b)
    if (pending.length) { setSaveErr(`${pending.length === 1 ? '1 change was' : pending.length + ' changes were'} not saved: ${why.get(pending[0])}`); return }
    toast('Org chart saved.')
  }

  if (!owner) return <div className="mx-auto max-w-5xl" data-testid="orgsetup-denied"><NeedsRules title="Owner only" text="Setting up the org chart is for the owner. Ask the owner if something needs to change." /></div>
  const nameOpt = (id: string) => (id && !plist.some((o) => o.v === id) ? <option value={id}>Unknown person ({id})</option> : null)
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-3" data-testid="org-setup">
      <PageActions>
        <Button size="sm" variant="outline" data-testid="osu-discard" disabled={!dirty} onClick={() => setConfirm('discard')}>Discard changes</Button>
        <Button size="sm" data-testid="osu-save" disabled={!dirty || isQa} onClick={() => setConfirm('save')}>Save org chart</Button>
      </PageActions>
      {emp.status === 'idle' || emp.status === 'loading' || org.status === 'idle' || org.status === 'loading' ? <Loading label="Loading the people" />
        : emp.status !== 'ready' || org.status !== 'ready' ? <Banner tone="red" data-testid="osu-error">{emp.status === 'denied' || org.status === 'denied' ? 'You do not have permission to read the org chart. Tell HR.' : 'Could not load the org chart. Check your connection and try again.'}</Banner>
        : !people.length ? <Card><CardContent><div className="flex flex-col items-center gap-2 py-6 text-center"><Users className="size-5 text-muted-foreground" aria-hidden /><b className="text-sm">No people to arrange yet</b><p className="m-0 max-w-prose text-sm text-muted-foreground">The org chart is built from the employee list. Add employees first, then come back to say who reports to whom.</p><Link className={buttonVariants({ variant: 'outline' })} to="/employees">Open Employees</Link></div></CardContent></Card>
        : (
          <>
            <div className="flex flex-wrap items-center gap-2"><span className="flex-1 text-sm text-muted-foreground">Say who leads each department, who reports to whom, and which seats are open. The chart below redraws as you go. Nothing is live until you save.</span><Link className={buttonVariants({ variant: 'outline', size: 'sm' })} to="/my-team"><Users />Open My Team</Link></div>
            {saveErr ? <Banner tone="red" data-testid="osu-save-error">{saveErr}</Banner> : null}
            <Card id="org-issues"><CardHeader><CardTitle>Problems the chart found</CardTitle></CardHeader><CardContent>
              {!issues.length ? <div className="flex flex-wrap items-center gap-2" data-testid="no-problems"><Pill tone="green"><Check className="size-3" />No problems</Pill><span className="text-sm text-muted-foreground">Every person and seat has a clear place in the chart.</span></div>
                : <ul className="m-0 flex list-none flex-col gap-2 p-0" data-testid="issues">{issues.map((i, k) => <li key={k} data-code={i.code} className="flex items-start gap-2 text-sm"><Pill tone={i.blocks ? 'red' : 'amber'}>{i.code === 'cycle' ? 'Loop' : i.code === 'too-deep' ? 'Too deep' : i.code === 'lead-outside-department' ? 'Check' : 'Fix this'}</Pill><span>{i.text}</span></li>)}</ul>}
            </CardContent></Card>

            <Card><CardHeader><CardTitle>Department leads <small className="ml-1 text-xs font-normal text-muted-foreground">Each department has one lead. The chart tags them with "Lead".</small></CardTitle></CardHeader><CardContent className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-sm" data-testid="leads-table"><thead><tr className="border-b text-left"><th scope="col" className="p-2">Department</th><th scope="col" className="p-2">Lead</th><th scope="col" className="p-2">Check</th></tr></thead><tbody>
                {depts.map((d) => {
                  const id = leads[d] || '', fl = id ? issues.filter((i) => i.id === id && /^lead-/.test(i.code) && i.text.includes(d)) : []
                  return (
                    <tr key={d} className="border-b"><td className="p-2"><b>{d}</b></td>
                      <td className="p-2"><NativeSelect id={'lead-' + d.replace(/\W/g, '')} aria-label={'Lead of ' + d} className="h-9 w-full max-w-xs" value={id} onChange={(e) => setLeads({ ...leads, [d]: e.target.value })}><option value="">No lead</option>{nameOpt(id)}{plist.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}</NativeSelect></td>
                      <td className="p-2">{fl.length ? <Pill tone="amber">{fl[0].code === 'lead-unknown-person' ? 'Not active' : 'Other department'}</Pill> : <Pill tone="green">Fine</Pill>}</td></tr>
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
                      <td className="p-2">{fl.length ? <Pill tone={fl[0].code === 'dangling-reports-to' ? 'amber' : 'red'}>{fl[0].code === 'cycle' ? 'Loop' : fl[0].code === 'too-deep' ? 'Too deep' : 'Unknown person'}</Pill> : <Pill tone="green">Fine</Pill>}</td></tr>
                  )
                })}
              </tbody></table>
            </CardContent></Card>

            <Card><CardHeader className="flex flex-row items-center justify-between gap-2"><CardTitle>Seats nobody fills <small className="ml-1 text-xs font-normal text-muted-foreground">Vacant seats, undecided seats and outside partners.</small></CardTitle><Button size="sm" data-testid="seat-add" onClick={() => openSeat()}><Plus />Add a seat</Button></CardHeader><CardContent className="overflow-x-auto">
              {!seats.length ? <Empty title="No seats yet">Add a seat when a role is open, still undecided, or held by an outside partner.</Empty> : (
                <table className="w-full min-w-[560px] text-sm" data-testid="seats-table"><thead><tr className="border-b text-left"><th scope="col" className="p-2">Title</th><th scope="col" className="p-2">Kind</th><th scope="col" className="p-2">Department</th><th scope="col" className="p-2">Reports to</th><th scope="col" className="p-2">Office</th><th scope="col" className="p-2">Actions</th></tr></thead><tbody>
                  {seats.map((s) => <tr key={s.id} className="border-b" data-seat={s.id}><td className="p-2"><b>{s.title}</b></td><td className="p-2"><Pill tone={s.state === 'vacant' ? 'amber' : 'gray'}>{STL[s.state]}</Pill></td><td className="p-2">{s.department}</td><td className="p-2">{s.reportsTo ? pname(s.reportsTo) : 'Nobody'}</td><td className="p-2">{s.office || 'Not set'}</td>
                    <td className="p-2"><span className="flex gap-1.5"><Button size="sm" variant="outline" data-act="seat-edit" aria-label={'Edit seat ' + s.title} onClick={() => openSeat(s)}>Edit</Button><Button size="sm" variant="outline" data-act="seat-del" aria-label={'Remove seat ' + s.title} onClick={() => setConfirm({ removeSeat: s })}>Remove</Button></span></td></tr>)}
                </tbody></table>
              )}
            </CardContent></Card>

            <Card><CardHeader><CardTitle>Preview <small className="ml-1 text-xs font-normal text-muted-foreground">Click a person to jump to their reports-to line, or a seat to edit it.</small></CardTitle></CardHeader><CardContent className="flex flex-col gap-3">
              <div className="h-[360px]" data-testid="osu-preview">{layout.hasHierarchy ? <OrgChart layout={layout} meId={[]} onOpen={(id) => { const n = document.getElementById('rt-' + id); n?.scrollIntoView?.({ block: 'center' }); n?.focus() }} /> : <Empty title="No reporting lines yet">Pick who each person reports to and the chart appears here.</Empty>}</div>
              {seats.length ? <div className="flex flex-wrap gap-2" data-testid="osu-seats">{seats.map((s) => <button key={s.id} type="button" onClick={() => openSeat(s)} className={cn('rounded-lg border-2 px-3 py-1.5 text-left text-xs hover:border-ring', s.state === 'vacant' ? 'border-dashed' : s.state === 'undecided' ? 'border-dotted' : 'border-solid bg-muted')}><b>{s.title}</b><span className="block text-muted-foreground">{STL[s.state]}, {s.department}</span></button>)}</div> : null}
            </CardContent></Card>
          </>
        )}

      {seatDlg ? (
        <Dialog title={seatDlg.id ? 'Edit seat' : 'Add a seat'} onClose={() => setSeatDlg(null)} footer={<><Button variant="outline" data-close onClick={() => setSeatDlg(null)}>Cancel</Button><Button data-testid="seat-ok" onClick={seatOk}>{seatDlg.id ? 'Save seat' : 'Add seat'}</Button></>}>
          <form noValidate className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); seatOk() }}>
            <Field id="sd-t" label="Seat title" error={seatErr.title}><Input id="sd-t" maxLength={60} placeholder="For example Store keeper" aria-invalid={seatErr.title ? true : undefined} value={seatDlg.title} onChange={(e) => setSeatDlg({ ...seatDlg, title: e.target.value })} /></Field>
            <Field id="sd-s" label="Kind" error={seatErr.state} hint={seatDlg.state === 'partner' ? 'Partners work with us from outside and never get a login.' : undefined}><NativeSelect id="sd-s" className="h-9" value={seatDlg.state} onChange={(e) => setSeatDlg({ ...seatDlg, state: e.target.value as SeatState })}><option value="">Choose one</option>{STATES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</NativeSelect></Field>
            <Field id="sd-d" label="Department" error={seatErr.dept}><NativeSelect id="sd-d" className="h-9" value={seatDlg.department} onChange={(e) => setSeatDlg({ ...seatDlg, department: e.target.value })}><option value="">Choose a department</option>{depts.map((d) => <option key={d} value={d}>{d}</option>)}</NativeSelect></Field>
            <Field id="sd-r" label="Reports to" error={seatErr.reportsTo}><NativeSelect id="sd-r" className="h-9" value={seatDlg.reportsTo} onChange={(e) => setSeatDlg({ ...seatDlg, reportsTo: e.target.value })}><option value="">Nobody</option>{plist.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}</NativeSelect></Field>
            <Field id="sd-o" label="Office" error={seatErr.office}><NativeSelect id="sd-o" className="h-9" value={seatDlg.office} onChange={(e) => setSeatDlg({ ...seatDlg, office: e.target.value })}><option value="">Choose an office</option>{['1', '2', '3'].map((o) => <option key={o} value={o}>Office {o}</option>)}</NativeSelect></Field>
            <button type="submit" hidden />
          </form>
        </Dialog>
      ) : null}
      {confirm === 'discard' ? <Dialog title="Discard changes" onClose={() => setConfirm('')} footer={<><Button variant="outline" data-close onClick={() => setConfirm('')}>Cancel</Button><Button variant="destructive" data-testid="confirm-ok" onClick={discard}>Discard</Button></>}><p className="m-0 text-sm">This puts leads, reporting lines and seats back to how they were when you opened this page.</p></Dialog> : null}
      {confirm === 'save' ? <Dialog title="Save the org chart" onClose={() => setConfirm('')} footer={<><Button variant="outline" data-close onClick={() => setConfirm('')}>Cancel</Button><Button data-testid="confirm-ok" disabled={busy} onClick={() => void save()}>Save org chart</Button></>}><p className="m-0 text-sm">This changes what everyone sees on My Team. {issues.length ? `${issues.length} ${issues.length === 1 ? 'problem' : 'problems'} will still be flagged and ignored by the chart. ` : ''}Nothing else about pay or access changes.</p></Dialog> : null}
      {typeof confirm === 'object' ? <Dialog title="Remove this seat" onClose={() => setConfirm('')} footer={<><Button variant="outline" data-close onClick={() => setConfirm('')}>Cancel</Button><Button variant="destructive" data-testid="confirm-ok" onClick={() => { const s = confirm.removeSeat; setSeats(seats.filter((x) => x.id !== s.id)); setConfirm(''); toast('Seat removed. Use Save org chart to publish.') }}>Remove seat</Button></>}><p className="m-0 text-sm">Remove the seat "{confirm.removeSeat.title}" from the chart? Nobody is affected, because nobody sits in a seat.</p></Dialog> : null}
    </div>
  )
}
