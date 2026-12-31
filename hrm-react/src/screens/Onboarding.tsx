// Onboarding checklists (views/Onboarding.vue): progress by person with a tickable joining checklist, the joining checklist template (owners edit it), and the Exit clearance template.
// Each step names who ticks it off; owners and managers can tick any step. The Exit clearance tab is the mock's template plus a local, made-up example leaver whose ticks are never saved.
import { Fragment, useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { useRecruitmentStore } from '@hrm/stores/recruitment'
import * as R from '@hrm/logic/recruitment'
import { whyOff } from '@hrm/data/offReasons'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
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
import { recruitGate } from './hiring/parts'

const EXIT_ITEMS: Array<[string, string, string]> = [['Loans cleared', 'Accounts', 'Blocks final payslip'], ['Advances cleared', 'Accounts', 'Blocks final payslip'], ['Store items returned', 'Store', 'Blocks final payslip'], ['ID card returned', 'HR', 'No'], ['Keys and locker returned', 'Store', 'No'], ['Other', 'HR', 'No']]

type Tab = 'people' | 'join' | 'exit'
export function Onboarding() {
  const rs = useAll(useRecruitmentStore)
  const [tab, setTab] = useState<Tab>('people')
  const [exitTicks, setExitTicks] = useState<boolean[]>(EXIT_ITEMS.map(() => false))
  const [starting, setStarting] = useState(false)
  const [pick, setPick] = useState('')
  const [step, setStep] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { void rs.load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const lists = [...rs.lists].sort((a, b) => b.startedAt - a.startedAt)
  const canWrite = rs.isStaff && rs.writeOn
  const canEditTemplate = rs.isOwner && rs.writeOn
  async function tick(c: R.ChecklistDoc, i: number, el: HTMLInputElement) {
    const want = el.checked
    const r = await rs.toggle(c._id!, i, want)
    if (!r.ok) { el.checked = !want; toast(r.message) }
  }
  const start = () => { setPick(rs.peopleWithoutList[0]?.id || ''); setErr(''); setStarting(true) }
  async function begin() {
    setBusy(true)
    const r = await rs.startOnboarding(pick)
    setBusy(false)
    if (r.ok) { setStarting(false); toast(r.message) } else setErr(r.message)
  }
  async function addStep() { const r = await rs.addStep(step); toast(r.ok ? 'Step added.' : r.message); if (r.ok) setStep('') }
  async function removeStep(i: number) { const r = await rs.removeStep(i); toast(r.ok ? 'Step removed.' : r.message) }

  const gate = recruitGate(rs, 'checklists', 'onboarding')
  if (gate) return gate
  const row = (done: boolean, label: string, owner: string, ctl: React.ReactNode) => (
    <div className={cn('flex items-center justify-between gap-2 border-b py-1.5 text-sm last:border-b-0', done && 'text-muted-foreground')}><label className="flex min-w-0 items-center gap-2">{ctl}<span className={cn('min-w-0', done && 'line-through')}>{label}</span></label><span className="shrink-0 text-xs text-muted-foreground">{owner}</span></div>
  )
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-3" data-testid="onboarding">
      <PageActions>{canWrite ? <Button size="sm" data-testid="start-onboarding" onClick={start}>Start onboarding</Button> : null}</PageActions>
      <Segmented tabs label="Onboarding" value={tab} onChange={setTab} attr="data-tab" className="max-w-xl" options={[{ value: 'people', label: <>Progress by person <i className="not-italic opacity-70">{lists.length}</i></> }, { value: 'join', label: 'Joining checklist' }, { value: 'exit', label: 'Exit clearance' }]} />
      {tab === 'people' ? (
        !lists.length ? <Card><CardContent><Empty title="No checklists started yet">{canWrite ? 'Press Start onboarding and pick a new joiner. They get the joining checklist.' : 'A new joiner appears here once their checklist is started.'}</Empty></CardContent></Card>
        : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2" data-testid="people">
            {lists.map((c) => {
              const p = R.progressOf(c)
              return (
                <Card key={c._id} data-person={c._id}><CardContent>
                  <div className="flex items-center gap-2"><PAvatar name={c.employeeName} size={36} /><span className="flex min-w-0 flex-1 flex-col"><b>{c.employeeName}</b><small className="text-muted-foreground">{R.joinedText({ designation: c.designation, joined: c.joined })}</small></span>
                    {p.done === p.total ? <Pill tone="green" data-pct>Complete</Pill> : <Pill tone={p.done ? 'blue' : 'gray'} data-pct>{p.pct}%</Pill>}</div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={'Progress for ' + c.employeeName} aria-valuenow={p.pct} aria-valuemin={0} aria-valuemax={100}><i className="block h-full bg-success" style={{ width: p.pct + '%' }} /></div>
                  <div className="my-1.5 text-xs text-muted-foreground" data-count>{p.done} of {p.total} done</div>
                  {c.items.map((it, i) => <Fragment key={i}>{row(it.done, it.label, it.owner, <input type="checkbox" checked={it.done} disabled={!canWrite} title={whyOff({ role: !rs.isStaff, off: !rs.writeOn })} data-task={i} aria-label={it.label} onChange={(e) => void tick(c, i, e.target)} />)}</Fragment>)}
                </CardContent></Card>
              )
            })}
          </div>
        )
      ) : tab === 'exit' ? (
        <>
          <Card data-testid="exit-template">
            <CardHeader><CardTitle>Exit clearance template</CardTitle></CardHeader>
            <CardContent>
              <div className="overflow-x-auto"><Table className="min-w-[420px]"><TableHeader><TableRow><TableHead>Item</TableHead><TableHead>Checked by</TableHead><TableHead>Final payslip</TableHead></TableRow></TableHeader><TableBody>{EXIT_ITEMS.map((x) => <TableRow key={x[0]}><TableCell>{x[0]}</TableCell><TableCell>{x[1]}</TableCell><TableCell>{x[2]}</TableCell></TableRow>)}</TableBody></Table></div>
              <div className="mt-4 flex items-center gap-2 text-xs font-semibold uppercase text-muted-foreground">Example leaver <Pill tone="gray" data-testid="exit-preview">Preview only, not saved</Pill></div>
              <p className="mb-0 mt-1 text-sm text-muted-foreground">These ticks are not saved anywhere and this is not a real person. Use the Exits screen for a real leaver.</p>
              <div className="mt-2 flex items-center gap-2"><PAvatar name="Allah Ditta" size={32} /><span className="flex flex-col"><b>Allah Ditta</b><small className="text-muted-foreground">Cleaner, last day 31 Dec 2026</small></span></div>
              {EXIT_ITEMS.map((x, i) => <Fragment key={x[0]}>{row(exitTicks[i], x[0], x[1], <input type="checkbox" checked={exitTicks[i]} data-exit={i} aria-label={x[0]} onChange={(e) => setExitTicks(exitTicks.map((t, j) => (j === i ? e.target.checked : t)))} />)}</Fragment>)}
            </CardContent>
          </Card>
          <p className="m-0 text-sm text-muted-foreground">This is the template only. Real exits and their checklists are on the Exits screen.</p>
        </>
      ) : (
        <>
          <Card data-testid="template">
            <CardHeader className="flex flex-row items-center justify-between"><CardTitle>Joining checklist template</CardTitle><Pill tone="gray">{rs.templateItems.length} steps</Pill></CardHeader>
            <CardContent>
              {rs.templateItems.map((it, i) => (
                <div key={it.label} data-step={i} className="flex items-center gap-2 border-b py-1.5 text-sm"><span className="w-5 text-muted-foreground">{i + 1}</span><span className="min-w-0 flex-1">{it.label}</span><span className="shrink-0 text-xs text-muted-foreground">{it.owner}</span>
                  {canEditTemplate ? <Button size="icon-sm" variant="ghost" aria-label={'Remove ' + it.label} data-remove={i} onClick={() => void removeStep(i)}><X /></Button> : null}</div>
              ))}
              {canEditTemplate ? <div className="mt-2 flex gap-2"><Input type="text" maxLength={80} placeholder="Add a step" aria-label="Add a step" data-testid="step-input" value={step} onChange={(e) => setStep(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addStep() } }} /><Button variant="outline" data-testid="step-add" onClick={() => void addStep()}>Add step</Button></div> : null}
            </CardContent>
          </Card>
          <p className="m-0 text-sm text-muted-foreground">New hires get this list on their first day. Each step names who ticks it off. Changing the list does not change checklists already started.</p>
        </>
      )}
      {starting ? (
        <Dialog title="Start onboarding" onClose={() => setStarting(false)} footer={<><Button variant="outline" onClick={() => setStarting(false)}>Cancel</Button><Button disabled={busy || !pick} data-testid="start-ok" onClick={() => void begin()}>Start checklist</Button></>}>
          <div className="flex flex-col gap-3" data-testid="start-form">
            <Field id="ob-p" label="New joiner" hint={rs.peopleWithoutList.length ? undefined : 'Everyone on the employee list already has a checklist.'}><NativeSelect id="ob-p" className="h-9" value={pick} onChange={(e) => setPick(e.target.value)}>{rs.peopleWithoutList.map((p) => <option key={p.id} value={p.id}>{p.name}{p.designation ? ', ' + p.designation : ''}</option>)}</NativeSelect></Field>
            <p className="m-0 text-sm text-muted-foreground">They get the {rs.templateItems.length} steps of the joining checklist.</p>
            {err ? <div role="alert" data-testid="start-error" className="text-sm text-destructive">{err}</div> : null}
          </div>
        </Dialog>
      ) : null}
    </div>
  )
}
