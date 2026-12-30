// Exits (views/Exits.vue, behind the Policy switch `exitActive`): cases In progress / Closed / Void, Start an exit, and the Settlement policy (gratuity table, owners only).
// Afnan, Ammar and Mustafa change an exit (the rules say the same). Everything the checks say comes from the main app's own builders (logic/exits.ts). Writes run only with VITE_EXITS_WRITE.
import { useEffect, useState } from 'react'
import { useExitsStore, type ExitRow } from '@hrm/stores/exits'
import { useDefsStore } from '@hrm/stores/policy'
import * as X from '@hrm/logic/exits'
import { fmtDate } from '@hrm/logic/format'
import { pkr } from '@hrm/logic/payslip'
import { whyOff } from '@hrm/data/offReasons'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Textarea } from '@kit/components/ui/textarea'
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
import { Segmented } from '~/ui/Segmented'
import { toast } from '~/ui/toast'
import { useAll } from '~/ui/live'
import { PAvatar } from '~/ui/people'
import { ExitSettlement } from './exits/ExitSettlement'

type Tab = 'open' | 'closed' | 'void' | 'start' | 'policy'
type Dlg = '' | 'start' | 'edit' | 'move' | 'tick' | 'close'
const PILL: Record<string, string> = { draft: 'gray', notice: 'amber', clearance: 'blue', settled: 'green', closed: 'gray', void: 'red' }
const dt = (d?: string) => (d ? fmtDate(d) : '-')
const next = (r: ExitRow) => ((X.HEXIT_NEXT as Record<string, string[]>)[r.status] || [])
/** A row saved with its key as the label ("loans", "idcard") shows the portal's own wording for that key. */
const checkLabel = (c: { key: string; label: string }) => (!c.label || c.label === c.key ? X.HEXIT_CHECK.find((h) => h.key === c.key)?.label || c.key : c.label)
const doneCount = (r: ExitRow) => (r.checklist || []).filter((c) => c.done).length
const showPanel = (r: ExitRow) => r.status === 'clearance' || typeof (r.settlement?.figures as { pendingSalary?: unknown } | undefined)?.pendingSalary === 'number'
const settle = (r: ExitRow) => r.settlement?.state || 'not prepared'
const typeOpts = X.HEXIT_TYPES.map((t: string) => [t, X.hexitTypeLabel(t)] as const)
const BLANK = { employeeId: '', type: 'resignation', noticeGivenDate: '', lastWorkingDay: '', reason: '', noticeNote: '' }

export function Exits() {
  const xs = useAll(useExitsStore)
  const ps = useAll(useDefsStore)
  const isQa = useVue(session.isQa)
  const [tab, setTab] = useState<Tab>('open')
  const [dlg, setDlg] = useState<Dlg>('')
  const [target, setTarget] = useState('')
  const [toStatus, setToStatus] = useState('')
  const [tickKey, setTickKey] = useState('')
  const [tickDone, setTickDone] = useState(true)
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const [form, setForm] = useState(BLANK)
  const [grat, setGrat] = useState('')
  const [gratWhy, setGratWhy] = useState('')
  useEffect(() => { void Promise.all([xs.load(), ps.load()]).then(() => setGrat(X.hexitGratuityText(ps.gratuityRows))) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const cur = xs.rows.find((r) => r._id === target) || null
  const shown = tab === 'closed' ? xs.groups.closed : tab === 'void' ? xs.groups.void : xs.groups.open
  function show(d: Dlg, id = '') {
    setTarget(id); setText(''); setErr(''); setTickKey('')
    const r = xs.rows.find((x) => x._id === id)
    if (d === 'start') setForm({ employeeId: xs.startable[0]?._id || '', type: 'resignation', noticeGivenDate: xs.today, lastWorkingDay: '', reason: '', noticeNote: '' })
    if (d === 'edit' && r) setForm({ employeeId: r.employeeId, type: r.type, noticeGivenDate: r.noticeGivenDate, lastWorkingDay: r.lastWorkingDay, reason: r.reason, noticeNote: r.noticeNote || '' })
    setDlg(d)
  }
  async function run(p: Promise<{ ok: boolean; message: string }>) {
    const r = await p
    if (r.ok) { toast(r.message); setDlg(''); if (tab === 'start') setTab('open') } else setErr(r.message)
  }
  const body = () => ({ type: form.type, noticeGivenDate: form.noticeGivenDate, lastWorkingDay: form.lastWorkingDay, reason: form.reason, noticeNote: form.noticeNote })
  const startGo = () => run(xs.start(form.employeeId, body()))
  const editGo = () => run(xs.edit(target, body(), cur?.rev))
  const ask = (r: ExitRow, to: string) => { setToStatus(to); show('move', r._id) }
  const askTick = (r: ExitRow, key: string, done: boolean) => { setTickKey(key); setTickDone(done); setTarget(r._id); setText(''); setErr(''); setDlg('tick') }
  async function saveGrat() {
    const r = await ps.saveGratuity(grat, gratWhy)
    toast(r.message)
    if (r.ok) setGratWhy('')
  }
  const setF = (p: Partial<typeof BLANK>) => setForm((x) => ({ ...x, ...p }))

  if (!xs.canManage) return <div className="mx-auto max-w-5xl" data-testid="exits-denied"><NeedsRules title="HR only." text="Exits are handled by HR. Ask HR if you need something here." /></div>
  const tabs = ([['open', 'In progress', xs.groups.open.length], ['closed', 'Closed', xs.groups.closed.length], ['void', 'Void', xs.groups.void.length], ['start', 'Start an exit', -1], ['policy', 'Settlement policy', -1]] as const).filter((x) => x[0] !== 'start' || !isQa)
  const KV = ({ k, v }: { k: string; v: React.ReactNode }) => <div className="flex justify-between gap-3 py-1 text-sm"><span className="text-muted-foreground">{k}</span><b>{v}</b></div>
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-3" data-testid="exits">
      <PageActions>{xs.status === 'ready' && xs.pol.active && !isQa ? <Button size="sm" data-testid="start-exit" title={whyOff({ off: !xs.writeOn })} onClick={() => show('start')}>Start an exit</Button> : null}</PageActions>
      {xs.status === 'idle' || xs.status === 'loading' ? <Loading label="Loading exits" />
        : xs.status === 'denied' ? <NeedsRules title="This login cannot read exits" text="The rules let HR read exits. Nothing was loaded." />
        : xs.status === 'error' ? <Banner tone="red">Could not load the exits. Check your connection and try again.</Banner>
        : (
          <>
            {!xs.pol.active ? <Banner tone="amber" data-testid="exit-off">Employee exit is switched off. No exit can be started or changed. An owner turns it on in Policy Engine (Employee Exit Active). Cases already saved are shown below.</Banner> : null}
            {xs.pol.invalid.length ? <Banner tone="red">These exit policy values are not usable and are treated as not set: {xs.pol.invalid.join(', ')}.</Banner> : null}
            <Segmented tabs label="Exits" value={tab} onChange={setTab} attr="data-tab" options={tabs.map((t) => ({ value: t[0] as Tab, label: <>{t[1]}{t[2] >= 0 ? <i className="not-italic opacity-70"> {t[2]}</i> : null}</> }))} />
            {tab === 'open' || tab === 'closed' || tab === 'void' ? (
              <div className="flex flex-col gap-3" data-testid="exit-list">
                {shown.map((r) => (
                  <Card key={r._id} data-exit={r._id}><CardContent className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2"><PAvatar name={r.employeeName || '?'} size={28} /><b>{r.employeeName}</b><Pill tone="gray">{X.hexitTypeLabel(r.type)}</Pill><span className="flex-1" /><Pill tone={PILL[r.status] || 'gray'}>{X.hexitStatusLabel(r.status)}</Pill></div>
                    <div className="grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
                      <span><small className="block text-xs text-muted-foreground">Notice given</small>{dt(r.noticeGivenDate)}</span>
                      <span><small className="block text-xs text-muted-foreground">Last working day</small>{dt(r.lastWorkingDay)}</span>
                      <span><small className="block text-xs text-muted-foreground">Checklist</small>{doneCount(r)} of {(r.checklist || []).length} cleared</span>
                      <span><small className="block text-xs text-muted-foreground">Settlement</small>{settle(r)}</span>
                    </div>
                    <p className="m-0 text-sm">{r.reason}</p>
                    {r.noticeNote ? <p className="m-0 text-xs text-muted-foreground">Notice note: {r.noticeNote}</p> : null}
                    {r.voidReason ? <p className="m-0 text-xs text-muted-foreground">Void: {r.voidReason}</p> : null}
                    {showPanel(r) ? <ExitSettlement row={r} />
                      : r.settlement?.state === 'approved' && r.settlement.figures ? <div className="rounded-lg border bg-muted/30 p-3 text-sm" data-testid="settlement"><div className="flex justify-between gap-3"><span>Settlement (approved in GRVY Ops)</span><span>{pkr(Number((r.settlement.figures as Record<string, number>).net ?? (r.settlement.figures as Record<string, number>).netPayable ?? 0))}</span></div></div> : null}
                    {r.status === 'notice' || r.status === 'clearance' ? (
                      <div data-testid="checklist">
                        {r.checklist.map((c) => (
                          <div key={c.key} data-item={c.key} className={cn('flex items-center justify-between gap-2 border-b py-1.5 text-sm', c.done && 'text-muted-foreground')}>
                            <label className="flex items-center gap-2"><input type="checkbox" checked={c.done} disabled={xs.busy || !xs.pol.active} title={whyOff({ off: !xs.writeOn })} aria-label={checkLabel(c)} onChange={(e) => askTick(r, c.key, e.target.checked)} /> {checkLabel(c)}</label>
                            <span className="text-xs text-muted-foreground">{c.done ? 'Cleared by ' + c.byName : 'Open'}</span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    <div className="flex flex-wrap gap-2">
                      {r.status === 'draft' || r.status === 'notice' ? <Button size="sm" variant="outline" data-act="edit" title={whyOff({ off: !xs.writeOn })} onClick={() => show('edit', r._id)}>Edit details</Button> : null}
                      {next(r).map((s) => s === 'closed'
                        ? <Button key={s} size="sm" data-act="close" disabled={xs.busy} title={whyOff({ off: !xs.writeOn })} onClick={() => show('close', r._id)}>Close exit</Button>
                        : <Button key={s} size="sm" variant={s === 'void' ? 'outline' : 'default'} className={s === 'void' ? 'text-destructive' : ''} data-act={'to-' + s} disabled={xs.busy} title={whyOff({ off: !xs.writeOn })} onClick={() => ask(r, s)}>{s === 'void' ? 'Void' : s === 'draft' ? 'Reopen as draft' : 'Move to ' + X.hexitStatusLabel(s)}</Button>)}
                    </div>
                  </CardContent></Card>
                ))}
                {!shown.length ? <Card><CardContent><Empty title="No exits here">Nothing in this tab.</Empty></CardContent></Card> : null}
              </div>
            ) : tab === 'start' ? (
              <Card data-testid="start-tab"><CardHeader><CardTitle>Start an exit</CardTitle></CardHeader><CardContent>
                <p className="mb-2 mt-0 text-sm text-muted-foreground">Records a resignation, termination or end of contract as a draft. {xs.startable.length} people can have an exit started.</p>
                <Button disabled={!xs.pol.active || !xs.startable.length || isQa} onClick={() => show('start')}>Start an exit</Button>
              </CardContent></Card>
            ) : (
              <Card data-testid="policy-tab"><CardHeader><CardTitle>Settlement policy</CardTitle></CardHeader><CardContent>
                <KV k="Employee Exit Active" v={xs.pol.active ? 'On' : 'Off'} /><KV k="Notice days on exit" v={xs.pol.noticeDays || 'Not set'} />
                <p className="text-xs text-muted-foreground">The first two are policy cards on the Policy Engine screen. The gratuity table is below. No figure is built in: with an empty table no gratuity is paid.</p>
                {ps.gratuityBad ? <Banner tone="red">The saved gratuity table has a bad row, so none of it is used.</Banner> : null}
                <div className="mt-2 flex flex-col gap-3">
                  <Field id="gr-t" label="Gratuity table (one row per line: years of service, days of pay per year)"><Textarea id="gr-t" rows={4} disabled={!ps.isOwner} data-testid="gratuity" placeholder="5,15" value={grat} onChange={(e) => setGrat(e.target.value)} /></Field>
                  {ps.isOwner ? <Field id="gr-w" label="Reason for the change*"><Input id="gr-w" maxLength={300} data-testid="gratuity-why" value={gratWhy} onChange={(e) => setGratWhy(e.target.value)} /></Field> : null}
                </div>
                {!ps.isOwner ? <p className="text-xs text-muted-foreground">Only an owner changes the table.</p> : <Button className="mt-3" data-testid="gratuity-save" disabled={ps.busy} title={whyOff({ off: !ps.writeOn })} onClick={() => void saveGrat()}>Save gratuity table</Button>}
              </CardContent></Card>
            )}
          </>
        )}

      {dlg === 'start' || dlg === 'edit' ? (
        <Dialog title={dlg === 'start' ? 'Start an exit' : 'Edit exit details'} onClose={() => setDlg('')} footer={<><Button variant="outline" data-close onClick={() => setDlg('')}>Cancel</Button><Button data-testid="exit-go" disabled={xs.busy} title={whyOff({ off: !xs.writeOn })} onClick={() => void (dlg === 'start' ? startGo() : editGo())}>{dlg === 'start' ? 'Save as draft' : 'Save details'}</Button></>}>
          <div className="flex flex-col gap-3" data-testid="exit-form">
            {dlg === 'start' ? <Field id="ex-emp" label="Person*"><NativeSelect id="ex-emp" className="h-9" value={form.employeeId} onChange={(e) => setF({ employeeId: e.target.value })}>{xs.startable.map((e) => <option key={e._id} value={e._id}>{e.name}</option>)}</NativeSelect></Field> : null}
            <Field id="ex-type" label="Type*"><NativeSelect id="ex-type" className="h-9" value={form.type} onChange={(e) => setF({ type: e.target.value })}>{typeOpts.map((t) => <option key={t[0]} value={t[0]}>{t[1]}</option>)}</NativeSelect></Field>
            <Field id="ex-n" label="Notice given*"><Input id="ex-n" type="date" value={form.noticeGivenDate} onChange={(e) => setF({ noticeGivenDate: e.target.value })} /></Field>
            <Field id="ex-l" label="Last working day*"><Input id="ex-l" type="date" value={form.lastWorkingDay} onChange={(e) => setF({ lastWorkingDay: e.target.value })} /></Field>
            <Field id="ex-r" label="Reason*"><Textarea id="ex-r" rows={2} maxLength={300} value={form.reason} onChange={(e) => setF({ reason: e.target.value })} /></Field>
            <Field id="ex-nn" label={`Notice note (needed when the notice is shorter than ${xs.pol.noticeDays || 'the policy'} days)`}><Input id="ex-nn" maxLength={300} value={form.noticeNote} onChange={(e) => setF({ noticeNote: e.target.value })} /></Field>
            {err ? <div role="alert" data-testid="dlg-error" className="text-sm text-destructive">{err}</div> : null}
          </div>
        </Dialog>
      ) : null}
      {dlg === 'move' || dlg === 'close' || dlg === 'tick' ? (
        <Dialog title={dlg === 'close' ? 'Close exit' : dlg === 'tick' ? (tickDone ? 'Clear this item' : 'Un-tick this item') : toStatus === 'void' ? 'Void exit' : 'Move exit'} onClose={() => setDlg('')}
          footer={<><Button variant="outline" data-close onClick={() => setDlg('')}>Cancel</Button><Button data-testid="note-go" disabled={xs.busy} title={whyOff({ off: !xs.writeOn })} onClick={() => void run(dlg === 'close' ? xs.close(target, text, cur?.rev) : dlg === 'tick' ? xs.tick(target, tickKey, tickDone, text, cur?.rev) : xs.move(target, toStatus, text, cur?.rev))}>Confirm</Button></>}>
          <p className="mb-2 mt-0 text-sm text-muted-foreground">{cur?.employeeName}{dlg === 'move' ? ': to ' + X.hexitStatusLabel(toStatus) + '.' : ''}{dlg === 'close' ? '. The person becomes inactive. The record is kept.' : ''}</p>
          <Field id="ex-note" label={'Note' + (toStatus === 'void' && dlg === 'move' ? '*' : '')}><Textarea id="ex-note" rows={2} maxLength={300} data-testid="exit-note" value={text} onChange={(e) => setText(e.target.value)} /></Field>
          {err ? <div role="alert" data-testid="dlg-error" className="mt-2 text-sm text-destructive">{err}</div> : null}
        </Dialog>
      ) : null}
    </div>
  )
}
