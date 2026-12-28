// Candidate book (views/Candidates.vue): search, filters, List and Kanban stage pipeline, a drawer with contact details, notes and documents, Add Candidate, Schedule interview.
// Owners and managers only. The CNIC is kept as its last six digits; there is no file upload and no outside service.
import { useEffect, useState } from 'react'
import { useRecruitmentStore } from '@hrm/stores/recruitment'
import * as R from '@hrm/logic/recruitment'
import { fmtDate } from '@hrm/logic/format'
import { Button } from '@kit/components/ui/button'
import { Card } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@kit/components/ui/table'
import { cn } from '@kit/lib/utils'
import { Dialog } from '~/ui/Dialog'
import { Empty } from '~/ui/Empty'
import { Field } from '~/ui/Field'
import { NativeSelect } from '~/ui/NativeSelect'
import { PageActions } from '~/ui/PageActions'
import { Pill } from '~/ui/Pill'
import { Segmented } from '~/ui/Segmented'
import { toast } from '~/ui/toast'
import { useAll } from '~/ui/live'
import { PAvatar } from '~/ui/people'
import { ScheduleDialog } from './ScheduleDialog'
import { StagePill, recruitGate } from './hiring/parts'

const dayOf = (ms: number) => fmtDate(new Date(ms + 5 * 3600000).toISOString().slice(0, 10))
const BLANK = { name: '', opening: '', phone: '', source: 'Walk-in', expected: '', cnic: '' }

export function Candidates() {
  const rs = useAll(useRecruitmentStore)
  const [view, setView] = useState<'list' | 'kanban'>('list')
  const [f, setF] = useState({ q: '', op: '', stage: '', src: '' })
  const [selId, setSelId] = useState<string | null>(null)
  const [menu, setMenu] = useState(false)
  const [note, setNote] = useState('')
  const [adding, setAdding] = useState(false)
  const [scheduling, setScheduling] = useState(false)
  const [busy, setBusy] = useState(false)
  const [nf, setNf] = useState(BLANK)
  const [nerr, setNerr] = useState('')
  useEffect(() => { void rs.load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const rows = R.filterCandidates(rs.cands, f)
  const sel = selId ? rs.cands.find((c) => c._id === selId) ?? null : null
  const opName = (id: string) => rs.openingOf(id)?.title || 'Opening removed'
  const canWrite = rs.isStaff && rs.writeOn
  const byWho = (c: R.CandidateDoc) => { const o = rs.openingOf(c.opening); return o ? o.ref + ', ' + (o.dept || 'Not set') : 'Opening removed' }
  const openOnes = rs.openings.filter((o) => o.status === 'Open')
  const open = (c: R.CandidateDoc) => { setSelId(c._id!); setMenu(false); setNote('') }

  async function move(to: string) {
    if (!sel) return
    setBusy(true)
    const r = await rs.moveStage(sel._id!, to)
    setBusy(false)
    toast(r.message)
    if (r.ok) setMenu(false)
  }
  async function addNote() {
    if (!sel) return
    setBusy(true)
    const r = await rs.addNote(sel._id!, note)
    setBusy(false)
    toast(r.message)
    if (r.ok) setNote('')
  }
  const startAdd = () => { setNf({ ...BLANK, opening: openOnes[0]?._id || '' }); setNerr(''); setAdding(true) }
  async function saveNew() {
    setBusy(true)
    const r = await rs.addCandidate({ name: nf.name, opening: nf.opening, phone: nf.phone, source: nf.source, expected: nf.expected, cnicLast6: nf.cnic })
    setBusy(false)
    if (r.ok) { setAdding(false); toast(r.message) } else setNerr(r.message)
  }

  const gate = recruitGate(rs, 'candidates', 'candidates')
  if (gate) return gate
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-3" data-testid="candidates">
      <PageActions>
        {canWrite ? <Button size="sm" variant="outline" data-testid="schedule-open" onClick={() => setScheduling(true)}>Schedule interview</Button> : null}
        {canWrite ? <Button size="sm" data-testid="add-candidate" onClick={startAdd}>+ Add Candidate</Button> : null}
      </PageActions>
      <Segmented tabs label="View" value={view} onChange={setView} attr="data-view" className="max-w-xs" options={[{ value: 'list', label: 'List' }, { value: 'kanban', label: 'Kanban' }]} />
      <div className="flex flex-wrap items-center gap-2">
        <Input type="text" className="max-w-56" aria-label="Search candidate" placeholder="Search candidate" data-testid="cand-search" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <NativeSelect aria-label="Opening" data-testid="f-opening" value={f.op} onChange={(e) => setF({ ...f, op: e.target.value })}><option value="">Opening</option>{rs.openings.map((o) => <option key={o._id} value={o._id}>{o.title}</option>)}</NativeSelect>
        <NativeSelect aria-label="Stage" data-testid="f-stage" value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })}><option value="">Stage</option>{R.STAGES.map((s) => <option key={s} value={s}>{s}</option>)}</NativeSelect>
        <NativeSelect aria-label="Source" data-testid="f-source" value={f.src} onChange={(e) => setF({ ...f, src: e.target.value })}><option value="">Source</option>{R.SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}</NativeSelect>
        <span className="ml-auto text-sm text-muted-foreground" data-testid="cand-count">{rows.length} of {rs.cands.length} candidates</span>
      </div>
      {view === 'kanban' ? (
        <div className="flex gap-3 overflow-x-auto pb-2" data-testid="kanban">
          {R.STAGES.map((sg) => {
            const col = rows.filter((c) => c.stage === sg)
            return (
              <div key={sg} data-stage={sg} className="flex w-60 shrink-0 flex-col gap-2 rounded-lg bg-muted/50 p-2">
                <h4 className="m-0 flex items-center justify-between text-sm font-semibold">{sg} <span className="rounded-full bg-background px-2 text-xs">{col.length}</span></h4>
                {col.map((c) => (
                  <div key={c._id} tabIndex={0} role="button" data-cand={c._id} className="flex cursor-pointer flex-col gap-1 rounded-lg border bg-card p-2.5 text-sm shadow-xs hover:border-ring" onClick={() => open(c)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(c) } }}>
                    <b>{c.fullName}</b><small className="text-muted-foreground">{opName(c.opening)}</small>
                    <span className="flex items-center justify-between gap-2"><Pill tone="gray">{c.source}</Pill><small className="text-muted-foreground">{R.pkr(c.expectedSalary)}</small></span>
                  </div>
                ))}
              </div>
            )
          })}
        </div>
      ) : (
        <Card className="gap-0 overflow-hidden py-0">
          <Table className="min-w-[760px]" data-testid="cand-table">
            <TableHeader><TableRow><TableHead>Candidate</TableHead><TableHead>Opening</TableHead><TableHead>Stage</TableHead><TableHead>Source</TableHead><TableHead className="text-right">Expected</TableHead><TableHead>Applied</TableHead></TableRow></TableHeader>
            <TableBody>
              {!rows.length ? <TableRow><TableCell colSpan={6}><Empty title="No candidates match.">Try a different search or clear a filter.</Empty></TableCell></TableRow> : null}
              {rows.map((c) => (
                <TableRow key={c._id} tabIndex={0} data-row={c._id} className="cursor-pointer" onClick={() => open(c)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); open(c) } }}>
                  <TableCell><span className="flex items-center gap-2"><PAvatar name={c.fullName} size={28} /><span className="flex flex-col"><b>{c.fullName}</b><small className="text-muted-foreground">{c.phone || 'No phone'}</small></span></span></TableCell>
                  <TableCell>{opName(c.opening)}</TableCell><TableCell><StagePill s={c.stage} /></TableCell><TableCell>{c.source}</TableCell><TableCell className="text-right">{R.pkr(c.expectedSalary)}</TableCell><TableCell>{fmtDate(c.applied)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {sel ? (
        <Dialog title={sel.fullName} drawer onClose={() => setSelId(null)}>
          <div data-testid="cand-drawer" className="flex flex-col gap-2 text-sm">
            <div className="flex items-center gap-3"><PAvatar name={sel.fullName} size={48} /><div className="flex flex-col"><span className="flex items-center gap-2"><b>{sel.fullName}</b><StagePill s={sel.stage} data-testid="cand-stage" /></span><span className="text-muted-foreground">{opName(sel.opening)}</span></div></div>
            {canWrite ? <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" data-testid="move-stage" onClick={() => setMenu(!menu)}>Move stage</Button>{R.isActive(sel) ? <Button size="sm" variant="outline" data-testid="cand-schedule" onClick={() => setScheduling(true)}>Schedule interview</Button> : null}</div> : null}
            {menu && canWrite ? <div role="menu" aria-label="Move stage to" className="flex flex-wrap gap-1.5">{R.STAGES.map((sg) => <Button key={sg} size="sm" variant={sg === sel.stage ? 'default' : 'outline'} data-stage-to={sg} disabled={busy} onClick={() => void move(sg)}>{sg}</Button>)}</div> : null}
            {sel.stage === 'Hired' ? <p className="m-0 text-xs text-muted-foreground" data-testid="hired-note">Hired. Add them as an employee in GRVY Ops, then start their checklist under Onboarding.</p> : null}
            <Sec>Contact</Sec>
            <KV k="Phone" v={sel.phone || 'Not given'} /><KV k="WhatsApp" v={R.whatsapp(sel.phone) || 'Not available'} /><KV k="CNIC" v={sel.cnicLast6 ? 'Ending ' + sel.cnicLast6 : 'Not given'} />
            <Sec>Application</Sec>
            <KV k="Source" v={sel.source} /><KV k="Expected salary" v={R.pkr(sel.expectedSalary)} /><KV k="Applied" v={fmtDate(sel.applied)} /><KV k="Opening" v={byWho(sel)} />
            <Sec>Notes</Sec>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0" data-testid="cand-notes">{[...sel.notes].reverse().map((n, i) => <li key={i}>{n.text}<small className="block text-xs text-muted-foreground">{dayOf(n.at)}</small></li>)}</ul>
            {canWrite ? <div className="flex gap-2"><Input type="text" maxLength={500} placeholder="Add a note" aria-label="Add a note" data-testid="note-input" value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addNote() } }} /><Button variant="outline" data-testid="note-add" disabled={busy} onClick={() => void addNote()}>Add</Button></div> : null}
            <Sec>Documents</Sec>
            {sel.docs.map((d) => <div key={d} className="flex justify-between"><span>{d}</span><small className="text-muted-foreground">received</small></div>)}
            {!sel.docs.length ? <p className="m-0 text-muted-foreground">None received yet.</p> : null}
          </div>
        </Dialog>
      ) : null}

      {adding ? (
        <Dialog title="Add Candidate" onClose={() => setAdding(false)} footer={<><Button variant="outline" onClick={() => setAdding(false)}>Cancel</Button><Button disabled={busy} data-testid="cand-save" onClick={() => void saveNew()}>Save candidate</Button></>}>
          <div className="grid grid-cols-2 gap-3" data-testid="cand-form">
            <Field id="sa-an" label="Full name*" className="col-span-2"><Input id="sa-an" maxLength={80} value={nf.name} onChange={(e) => setNf({ ...nf, name: e.target.value })} /></Field>
            <Field id="sa-ao" label="Opening" className="col-span-2" error={openOnes.length ? undefined : 'No hiring request is open. Mark one open first.'}><NativeSelect id="sa-ao" className="h-9" value={nf.opening} onChange={(e) => setNf({ ...nf, opening: e.target.value })}>{openOnes.map((o) => <option key={o._id} value={o._id}>{o.title}</option>)}</NativeSelect></Field>
            <Field id="sa-ap" label="Phone"><Input id="sa-ap" type="tel" maxLength={20} placeholder="0300-1234567" value={nf.phone} onChange={(e) => setNf({ ...nf, phone: e.target.value })} /></Field>
            <Field id="sa-as" label="Source"><NativeSelect id="sa-as" className="h-9" value={nf.source} onChange={(e) => setNf({ ...nf, source: e.target.value })}>{R.SOURCES.map((s) => <option key={s}>{s}</option>)}</NativeSelect></Field>
            <Field id="sa-ae" label="Expected salary (PKR)"><Input id="sa-ae" type="number" min={0} value={nf.expected} onChange={(e) => setNf({ ...nf, expected: e.target.value })} /></Field>
            <Field id="sa-ac" label="CNIC, last 6 digits" hint="Only the last 6 digits are kept."><Input id="sa-ac" type="text" inputMode="numeric" maxLength={6} value={nf.cnic} onChange={(e) => setNf({ ...nf, cnic: e.target.value })} /></Field>
            {nerr ? <div role="alert" data-testid="cand-error" className="col-span-2 text-sm text-destructive">{nerr}</div> : null}
          </div>
        </Dialog>
      ) : null}
      {scheduling ? <ScheduleDialog candId={sel?._id} onClose={() => setScheduling(false)} onDone={() => setScheduling(false)} /> : null}
    </div>
  )
}

const Sec = ({ children }: { children: React.ReactNode }) => <div className={cn('mt-2 border-b pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground')}>{children}</div>
const KV = ({ k, v }: { k: string; v: string }) => <div className="flex justify-between gap-3"><span className="text-muted-foreground">{k}</span><span className="text-right">{v}</span></div>
