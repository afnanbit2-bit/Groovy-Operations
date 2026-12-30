// Advances (views/Advances.vue + components/AdvancesStaff.vue), same layout, wording, flows and role gating. A worker asks HR (a reason and an optional wish) and sees where each request stands; owners and the
// payroll approver get the approval queue (four tiles, tabs, a card per request with Decide / Mark Paid / Edit, New Advance Request, and for owners Clear active advances).
// Every write is the portal's own store action (stores/advances.ts, stores/requests.ts): this file only draws and passes the arguments through. No advance rule lives here.
import { useEffect, useState } from 'react'
import { whyOff } from '@hrm/data/offReasons'
import { isActiveEmployee } from '@hrm/logic/active'
import { ADV_REASON_MAX, advAsked, type AdvRow } from '@hrm/logic/advances'
import { fmtDate } from '@hrm/logic/format'
import { pkr } from '@hrm/logic/payslip'
import { ADVANCE_PLANS, planText } from '@hrm/logic/requests'
import { NOTE_MAX, REPLY_TIME, advanceCardView, rupees } from '@hrm/logic/workerRequests'
import { useAdvancesStore } from '@hrm/stores/advances'
import { useEmployeesStore } from '@hrm/stores/employees'
import { useRequestsStore } from '@hrm/stores/requests'
import { Button } from '@kit/components/ui/button'
import { Card } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Textarea } from '@kit/components/ui/textarea'
import { Banner } from '~/ui/Banner'
import { Dialog } from '~/ui/Dialog'
import { Empty, NeedsRules } from '~/ui/Empty'
import { Field } from '~/ui/Field'
import { Loading } from '~/ui/Loading'
import { NativeSelect } from '~/ui/NativeSelect'
import { PageActions } from '~/ui/PageActions'
import { Pill } from '~/ui/Pill'
import { PAvatar } from '~/ui/people'
import { useFeature, useLive } from '~/ui/hooks'
import { toast } from '~/ui/toast'
import { REFUSED_TEXT, useSendRefused } from '~/lib/sendRefused'
import { useVue } from '~/bridge'
import { session } from '~/shell/session'
import { NumberChips } from './money/DecideLoan'
import { AskForm, HowList, RequestCard, RsInput, type AskState } from './money/WorkerRequest'
import { ErrLine, Muted, Stat, StatGrid, TabStrip } from './money/parts'

type Done = { ok: boolean; message: string }
const NONE: AskState = { reason: '', wish: '' }
// Studio rule: yellow pending, green approved and paid, grey cleared, red rejected (the mockup; Vue draws approved blue).
const THEME: Record<string, string> = { pending: 'amber', approved: 'green', paid: 'green', cleared: 'gray', rejected: 'red' }
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

export function Advances() {
  const role = useVue(session.role)
  return role === 'worker' ? <AdvancesWorker /> : <AdvancesStaff />
}

function AdvancesWorker() {
  const rq = useLive(useRequestsStore, (s) => [s.adv, s.advStatus])
  const selfOn = useFeature('selfService')
  const [form, setForm] = useState(NONE)
  const [bad, setBad] = useState(NONE)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [refused, noteRefusal] = useSendRefused('advance')
  const [sentId, setSentId] = useState<string | null>(null)
  useEffect(() => { void rq.loadAdv(selfOn) }, [rq, selfOn])
  async function send() {
    if (busy) return
    setErr(''); setBad(NONE); setSentId(null); setBusy(true)
    const r = await rq.sendAdvance({ reason: form.reason, wish: form.wish }, selfOn)
    setBusy(false)
    noteRefusal(r)
    if (r.ok) { setSentId(r.id || ''); setForm(NONE) } else if (r.field) setBad({ ...NONE, [r.field]: r.message }); else setErr(r.message)
  }
  const waiting = rq.adv.some((a) => a.status === 'pending')
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4" data-testid="advances">
      <div className="grid items-start gap-6 [grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr))]">
        <div className="flex flex-col gap-3">
          {sentId !== null ? <Banner tone="gray" role="status" data-testid="adv-sent"><span>Request sent to HR. You will see the answer here.</span></Banner> : null}
          <Card className="gap-3.5 p-4">
            <b className="text-sm">Ask HR for an advance</b>
            <HowList steps={['Tell HR why you need it.', <><b>HR decides the amount</b> and how it is taken back from your pay.</>, `You will see the answer here. HR usually replies within ${REPLY_TIME}.`]} />
            <AskForm ids={{ reason: 'adv-why', wish: 'adv-amt', test: 'adv' }} form={form} setForm={setForm} bad={bad} err={err} busy={busy} refused={refused ? REFUSED_TEXT.advance : ''} wishExample="For example 5,000" wishHint="This is only a wish. HR may approve a different amount."
              foot="Sending a request does not approve it. The amount and the repayment are set by HR." onSend={() => void send()}
              extra={waiting ? <Banner tone="amber" data-testid="adv-already"><span>You already have a request with HR. You can send another one, but HR will see both.</span></Banner> : null} />
          </Card>
        </div>
        <div className="flex flex-col gap-3">
          <h3 className="mt-1 text-sm font-semibold">My requests</h3>
          {rq.advStatus === 'loading' || rq.advStatus === 'idle' ? <Loading label="Loading" /> : rq.advStatus === 'denied' || rq.advStatus === 'error' ? (
            <div data-testid="adv-denied"><Empty title="Your requests cannot be shown right now">Try again in a moment. If it keeps happening, tell HR.</Empty></div>
          ) : (
            <>
              {rq.adv.map((a) => <RequestCard key={a._id} view={advanceCardView(a, a._id === sentId)} reason={a.reason} statusId="adv-status" data-adv={a._id} />)}
              {!rq.adv.length ? <div data-testid="adv-empty"><Empty title="Nothing sent yet">When you send a request, you will see where it stands here.</Empty></div> : null}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/** A pending request is decided in place: the amount to approve, the pay periods it is taken back over, how it is paid and a note. Several can be open at once, each with its own entries. */
function DecideAdvance({ a }: { a: AdvRow }) {
  const as = useLive(useAdvancesStore, (s) => [s.busy, s.pendingIds, s.writeOn])
  const [amount, setAmount] = useState(String(advAsked(a) || a.amount || ''))
  const [plan, setPlan] = useState(2)
  const [via, setVia] = useState('cash')
  const [note, setNote] = useState('')
  const [declining, setDeclining] = useState(false)
  const [err, setErr] = useState('')
  const n = Number(amount.replace(/[\s,]/g, ''))
  const good = Number.isInteger(n) && n > 0
  const off = as.busy || as.pendingIds.has(a._id)
  const tip = whyOff({ off: !as.writeOn })
  async function run(p: Promise<Done>) { const r = await p; if (r.ok) toast(r.message); else setErr(r.message) }
  function decline() {
    setErr('')
    if (!declining) return setDeclining(true)
    if (!note.trim()) return setErr('A note is needed when declining. The worker reads it as the note from HR.')
    void run(as.reject(a._id, note))
  }
  const id = (x: string) => `dec-${x}-${a._id}`
  return (
    <div className="mt-1 flex flex-col gap-3.5 border-t pt-3" data-decide={a._id}>
      <Field id={id('amt')} label="Amount to approve"><RsInput id={id('amt')} data-testid={`dec-amount-${a._id}`} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      <div className="flex flex-col gap-1.5"><span id={id('pl')} className="text-sm font-medium">Taken back over</span><NumberChips id={id('pl')} values={ADVANCE_PLANS} value={plan} onChange={setPlan} /></div>
      {good ? <div className="flex flex-col gap-1.5 rounded-lg border p-3 text-sm" data-testid="dec-preview"><div className="flex justify-between gap-2"><span>Each month</span><b>{rupees(Math.ceil(n / plan))} for {plan} {plan === 1 ? 'month' : 'months'}</b></div><Muted>Together with loans and shop items, deductions stop at 50% of the slip. Anything over moves to the next slip.</Muted></div> : null}
      <Field id={id('via')} label="Paid by"><NativeSelect id={id('via')} className="h-9" value={via} onChange={(e) => setVia(e.target.value)}><option value="cash">Cash</option><option value="bank">Bank</option><option value="easypaisa">Easypaisa</option></NativeSelect></Field>
      <Field id={id('note')} label={declining ? 'Why is it not approved? (needed)' : 'Note for the worker (optional when approving)'}>
        {declining ? <Textarea id={id('note')} rows={3} maxLength={NOTE_MAX} placeholder="The worker will read this" aria-invalid={!!err} data-testid={`dec-note-${a._id}`} value={note} onChange={(e) => setNote(e.target.value)} />
          : <Input id={id('note')} maxLength={NOTE_MAX} placeholder="Shown to the worker on the Advances screen" data-testid={`dec-note-${a._id}`} value={note} onChange={(e) => setNote(e.target.value)} />}
      </Field>
      <ErrLine tid="dec-error">{err}</ErrLine>
      <div className="flex flex-wrap gap-2">
        <Button data-act="approve" disabled={off} title={tip} onClick={() => { setErr(''); void run(as.approve(a._id, via, plan, { amount, note })) }}>{as.busy ? 'Saving…' : `Approve${good ? ' ' + rupees(n) : ''}`}</Button>
        <Button variant="outline" className="text-destructive" data-act="reject" disabled={off} title={tip} onClick={decline}>{declining ? 'Confirm decline' : 'Decline'}</Button>
      </div>
    </div>
  )
}

type Dlg = '' | 'new' | 'edit' | 'clear'
type Tab = 'pending' | 'approved' | 'rejected' | 'paid' | 'all'
const TAB_LABEL: Array<[Tab, string]> = [['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['paid', 'Paid'], ['all', 'All History']]
const ago = (ms: number) => (ms ? fmtDate(new Date(ms + 5 * 3600000).toISOString().slice(0, 10)) : '')

function AdvancesStaff() {
  const as = useLive(useAdvancesStore, (s) => [s.status, s.rows, s.busy, s.pendingIds, s.writeOn, s.canApprove, s.canClear, s.today, s.activeTotal, s.activeRows, s.pending, s.approvedThisMonth, s.clearedYtd])
  const es = useLive(useEmployeesStore, (s) => [s.rows])
  const [tab, setTab] = useState<Tab>('pending')
  const [dlg, setDlg] = useState<Dlg>('')
  const [target, setTarget] = useState('')
  const [text, setText] = useState('')
  const [word, setWord] = useState('')
  const [nf, setNf] = useState({ employeeId: '', amount: '', plan: 1, reason: '', notes: '' })
  /** Which decide panels the person opened or closed; until then a request with a wish starts open. */
  const [opened, setOpened] = useState<Record<string, boolean>>({})
  const [shown, setShown] = useState({ n: 0, total: 0 })
  const [err, setErr] = useState('')
  useEffect(() => { void as.load() }, [as])

  const who = (a: { employeeId?: string; employeeName?: string }) => es.rows.find((e) => e._id === a.employeeId)?.name || a.employeeName || ''
  const list = as.rows.filter((a) => tab === 'all' || a.status === tab)
  const count = (s: string) => as.rows.filter((a) => a.status === s).length
  const cur = as.rows.find((a) => a._id === target) || null
  const offTip = whyOff({ off: !as.writeOn })
  const isOpen = (a: AdvRow) => opened[a._id] ?? advAsked(a) > 0

  function open(d: Dlg, id = '') {
    setTarget(id); setText(''); setWord(''); setErr('')
    if (d === 'new') setNf({ employeeId: es.rows.find(isActiveEmployee)?._id || '', amount: '', plan: 1, reason: '', notes: '' })
    if (d === 'edit') { const a = as.rows.find((x) => x._id === id); setNf({ employeeId: a?.employeeId || '', amount: String(a?.amount ?? ''), plan: a?.monthDeductionPlan || 1, reason: a?.reason || '', notes: a?.notes || '' }) }
    if (d === 'clear') setShown({ n: as.activeRows.length, total: as.activeTotal })
    setDlg(d)
  }
  async function run(p: Promise<Done>) {
    const r = await p
    if (r.ok) { toast(r.message); setDlg('') } else setErr(r.message)
  }
  async function doPaid(id: string) { toast((await as.markPaid(id)).message) }
  const editKind = cur ? as.editKind(cur) : null

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4" data-testid="advances-staff">
      <PageActions>
        {as.canClear && as.activeTotal > 0 ? <Button variant="outline" className="text-destructive" data-testid="clear-open" title={offTip} onClick={() => open('clear')}>Clear active advances</Button> : null}
        {as.status === 'ready' && as.canApprove ? <Button data-testid="new-advance" title={offTip} onClick={() => open('new')}>+ New Advance Request</Button> : null}
      </PageActions>
      {as.status === 'idle' || as.status === 'loading' ? <Loading label="Loading advances" /> : as.status === 'denied' ? (
        <NeedsRules title="This login cannot read advances" text="The rules let owners and managers read advance requests. Ask an owner to check your access." />
      ) : as.status === 'error' ? (
        <Banner tone="red"><span>Could not load the advances. Check your connection and try again.</span></Banner>
      ) : (
        <>
          <StatGrid tid="stats">
            <Stat label="Pending Requests" value={as.pending.length} sub="Waiting for a decision" subTone={as.pending.length ? 'amber' : undefined} />
            <Stat label="Approved This Month" value={as.approvedThisMonth} sub={as.today.slice(0, 7)} />
            <Stat label="Active Advances" value={pkr(as.activeTotal)} tid="active-total" sub="Still to be repaid" />
            <Stat label="Cleared YTD" value={pkr(as.clearedYtd)} sub="Repaid this year" />
          </StatGrid>
          <TabStrip label="Advance status" value={tab} onChange={setTab} tabs={TAB_LABEL.map(([id, label]) => ({ id, label, count: id === 'all' ? undefined : count(id) }))} />
          <div className="flex flex-col gap-3" data-testid="adv-list">
            {list.map((a) => (
              <Card key={a._id} className="gap-2 p-4" data-adv={a._id}>
                <div className="flex items-center gap-2"><PAvatar name={who(a) || '?'} size={28} /><b className="min-w-0 truncate">{who(a)}</b><span className="flex-1" /><Pill tone={THEME[a.status]}>{cap(a.status)}</Pill></div>
                {a.status === 'pending'
                  ? <div data-testid="adv-asked"><span className="text-xs text-muted-foreground">Asked for (a wish): </span><span className="text-lg font-semibold tabular-nums">{advAsked(a) > 0 ? rupees(advAsked(a)) : 'No amount given'}</span></div>
                  : <div><span className="text-xs text-muted-foreground">{a.status === 'rejected' ? 'Asked for: ' : 'Approved: '}</span><span className="text-lg font-semibold tabular-nums">{pkr(a.status === 'rejected' ? advAsked(a) : a.amount)}</span>{a.status === 'approved' || a.status === 'paid' ? <span className="text-xs text-muted-foreground"> ({pkr(a.remainingBalance ?? a.amount)} still to repay)</span> : null}</div>}
                <p className="m-0 text-sm">{a.reason}{a.rejectionReason ? <b> Rejected: {a.rejectionReason}</b> : null}</p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <Muted>Requested{a.requestedBy ? ` by ${a.requestedBy}` : ''}{a.requestedAt ? `, ${ago(a.requestedAt)}` : ''}</Muted>
                  {Number.isFinite(a.monthDeductionPlan) && a.monthDeductionPlan > 0 ? <Muted>Repayment: {planText(a.monthDeductionPlan)}</Muted> : null}
                  {a.editedByName ? <Muted data-testid="adv-edited">Edited by {a.editedByName}</Muted> : null}
                  <span className="flex-1" />
                  {as.canApprove ? (
                    <span className="flex flex-wrap gap-2">
                      {as.editKind(a) ? <Button size="sm" variant="outline" data-act="edit" disabled={as.busy || as.pendingIds.has(a._id)} title={offTip} onClick={() => open('edit', a._id)}>Edit</Button> : null}
                      {a.status === 'pending' ? (
                        <Button size="sm" variant="outline" data-act="decide" aria-expanded={isOpen(a)} onClick={() => setOpened({ ...opened, [a._id]: !isOpen(a) })}>{isOpen(a) ? 'Hide' : 'Decide'}</Button>
                      ) : a.status === 'approved' ? (
                        <Button size="sm" data-act="paid" disabled={as.pendingIds.has(a._id)} title={offTip} onClick={() => void doPaid(a._id)}>{as.pendingIds.has(a._id) ? 'Saving…' : 'Mark Paid'}</Button>
                      ) : null}
                    </span>
                  ) : a.status === 'pending' ? <Muted>Waiting for an owner or the payroll approver</Muted> : null}
                </div>
                {a.status === 'pending' && as.canApprove && isOpen(a) ? <DecideAdvance a={a} /> : null}
              </Card>
            ))}
            {!list.length ? <Card><Empty title="Nothing here">No advances in this tab.</Empty></Card> : null}
          </div>
        </>
      )}

      {dlg === 'new' || dlg === 'edit' ? (
        <Dialog title={dlg === 'edit' ? 'Edit advance' : 'New Advance Request'} onClose={() => setDlg('')} footer={<><Button variant="outline" data-close onClick={() => setDlg('')}>Cancel</Button>{dlg === 'new' ? <Button data-testid="new-go" disabled={as.busy} onClick={() => void run(as.create({ employeeId: nf.employeeId, amount: nf.amount, reason: nf.reason, plan: nf.plan, notes: nf.notes }))}>Submit request</Button> : <Button data-testid="edit-go" disabled={as.busy} onClick={() => void run(as.edit(target, { amount: nf.amount, reason: nf.reason, plan: nf.plan, notes: nf.notes }))}>Save changes</Button>}</>}>
          {dlg === 'new' ? <p className="mb-2.5 text-sm text-muted-foreground">{as.canClear ? 'Will be approved on the spot (you are an owner).' : 'An owner will be asked to approve this request.'}</p>
            : <p className="mb-2.5 text-sm text-muted-foreground" data-testid="edit-hint">{cur?.employeeName}. {editKind === 'terms' ? 'The amount is locked: it is already in the advance balance. A new plan applies to the next pay periods only.' : 'Not approved yet, so nothing has been added to the balance.'}</p>}
          <div className="grid gap-3 sm:grid-cols-2" data-testid="new-form">
            <Field id="na-emp" label="Employee*">{dlg === 'new' ? <NativeSelect id="na-emp" className="h-9" value={nf.employeeId} onChange={(e) => setNf({ ...nf, employeeId: e.target.value })}>{es.rows.filter(isActiveEmployee).map((e) => <option key={e._id} value={e._id}>{e.name}</option>)}</NativeSelect> : <Input id="na-emp" value={cur?.employeeName || ''} disabled readOnly />}</Field>
            <Field id="na-amt" label="Amount*"><Input id="na-amt" inputMode="numeric" placeholder="PKR" value={nf.amount} disabled={dlg === 'edit' && editKind === 'terms'} onChange={(e) => setNf({ ...nf, amount: e.target.value })} /></Field>
            <Field id="na-plan" label="Repayment plan"><NativeSelect id="na-plan" className="h-9" value={nf.plan} onChange={(e) => setNf({ ...nf, plan: Number(e.target.value) })}>{ADVANCE_PLANS.map((p) => <option key={p} value={p}>{planText(p)}</option>)}</NativeSelect></Field>
            <Field id="na-why" label="Reason*" className="sm:col-span-2"><Textarea id="na-why" rows={2} maxLength={ADV_REASON_MAX} value={nf.reason} onChange={(e) => setNf({ ...nf, reason: e.target.value })} /></Field>
            <Field id="na-note" label="Notes" className="sm:col-span-2"><Textarea id="na-note" rows={2} value={nf.notes} onChange={(e) => setNf({ ...nf, notes: e.target.value })} /></Field>
          </div>
          <ErrLine tid="dlg-error">{err}</ErrLine>
        </Dialog>
      ) : null}
      {dlg === 'clear' ? (
        <Dialog title="Clear active advances" onClose={() => setDlg('')} footer={<><Button variant="outline" data-close onClick={() => setDlg('')}>Cancel</Button><Button variant="destructive" data-testid="clear-go" disabled={as.busy || word.trim() !== 'CLEAR'} onClick={() => void run(as.clearActive(text, word, shown))}>Clear active advances</Button></>}>
          <Banner tone="red"><span>This writes off {pkr(shown.total)} across {shown.n} {shown.n === 1 ? 'person' : 'people'} with an advance balance. Nobody will have it deducted any more. It cannot be undone.</span></Banner>
          <div className="mt-3 flex flex-col gap-3">
            <Field id="cl-why" label="Reason*"><Textarea id="cl-why" rows={2} maxLength={ADV_REASON_MAX} value={text} onChange={(e) => setText(e.target.value)} /></Field>
            <Field id="cl-t" label="Type CLEAR to confirm"><Input id="cl-t" placeholder="CLEAR" value={word} onChange={(e) => setWord(e.target.value)} /></Field>
          </div>
          <ErrLine tid="dlg-error">{err}</ErrLine>
        </Dialog>
      ) : null}
    </div>
  )
}
