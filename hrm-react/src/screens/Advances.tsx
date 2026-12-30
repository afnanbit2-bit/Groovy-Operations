// Advances (views/Advances.vue + components/AdvancesStaff.vue), same layout, wording, flows and role gating. A worker asks for an advance and sees their own requests; owners and the
// payroll approver get the approval queue (four tiles, tabs, a card per request with Approve / Reject / Mark Paid / Edit, New Advance Request, and for owners Clear active advances).
// Every write is the portal's own store action (stores/advances.ts, stores/requests.ts): this file only draws and passes the arguments through. No advance rule lives here.
import { useEffect, useState } from 'react'
import { whyOff } from '@hrm/data/offReasons'
import { isActiveEmployee } from '@hrm/logic/active'
import { ADV_REASON_MAX } from '@hrm/logic/advances'
import { fmtDate } from '@hrm/logic/format'
import { pkr } from '@hrm/logic/payslip'
import { ADVANCE_PLANS, ADVANCE_REASON_MAX, planText } from '@hrm/logic/requests'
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
import { ErrLine, Muted, Stat, StatGrid, TabStrip } from './money/parts'

type Done = { ok: boolean; message: string }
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
  const [f, setF] = useState({ amount: '', reason: '' })
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [refused, noteRefusal] = useSendRefused('advance')
  useEffect(() => { void rq.loadAdv(selfOn) }, [rq, selfOn])
  async function send(e: React.FormEvent) {
    e.preventDefault()
    setMsg('')
    setBusy(true)
    const r = await rq.sendAdvance({ amount: f.amount === '' ? NaN : Number(f.amount), reason: f.reason }, selfOn)
    setBusy(false)
    noteRefusal(r)
    if (r.ok) { toast(r.message); setF({ amount: '', reason: '' }) } else setMsg(r.message)
  }
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4" data-testid="advances">
      {!selfOn ? <Banner tone="amber" data-testid="self-off"><span>Asking here needs new rules published first. Until then ask HR to enter it for you.</span></Banner> : null}
      <div className="grid items-start gap-6 [grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr))]">
        <Card className="gap-3 p-4">
          <b className="text-sm">Ask for an advance</b>
          {refused ? <Banner tone="amber" data-testid="send-refused"><span>{REFUSED_TEXT.advance}</span></Banner> : null}
          <form className="flex flex-col gap-3" onSubmit={send}>
            <Field id="adv-amt" label="Amount (PKR)"><Input id="adv-amt" type="number" min={1} inputMode="numeric" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
            <Field id="adv-why" label="Reason"><Textarea id="adv-why" rows={3} maxLength={ADVANCE_REASON_MAX} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
            <ErrLine tid="adv-msg">{refused ? '' : msg}</ErrLine>
            <div><Button type="submit" disabled={busy || refused} data-testid="adv-send">Send request</Button></div>
          </form>
        </Card>
        <div className="flex flex-col gap-3">
          <h3 className="mt-1 text-sm font-semibold">My requests</h3>
          {rq.advStatus === 'loading' || rq.advStatus === 'idle' ? <Loading label="Loading" /> : rq.advStatus === 'denied' ? (
            <div data-testid="adv-denied"><Empty title="Your advances cannot be shown here yet">This needs a rules update first. Ask HR where yours stands.</Empty></div>
          ) : (
            <>
              {rq.adv.map((a) => (
                <Card key={a._id} className="gap-2 p-4" data-adv={a._id}>
                  <div className="flex items-center justify-between gap-2"><b>{pkr(a.amount)}</b><Pill tone={THEME[a.status]}>{cap(a.status)}</Pill></div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground"><span>{planText(a.monthDeductionPlan)}</span>{a.remainingBalance ? <span>Left to repay {pkr(a.remainingBalance)}</span> : null}</div>
                  <p className="m-0 text-sm">{a.reason}</p>
                  {a.rejectionReason ? <div className="text-sm text-muted-foreground">Rejected: {a.rejectionReason}</div> : null}
                </Card>
              ))}
              {!rq.adv.length ? <Empty title="No requests yet">Your requests will show here.</Empty> : null}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

type Dlg = '' | 'approve' | 'reject' | 'new' | 'edit' | 'clear'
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
  const [apPlan, setApPlan] = useState(1)
  const [shown, setShown] = useState({ n: 0, total: 0 })
  const [err, setErr] = useState('')
  useEffect(() => { void as.load() }, [as])

  const who = (a: { employeeId?: string; employeeName?: string }) => es.rows.find((e) => e._id === a.employeeId)?.name || a.employeeName || ''
  const list = as.rows.filter((a) => tab === 'all' || a.status === tab)
  const count = (s: string) => as.rows.filter((a) => a.status === s).length
  const cur = as.rows.find((a) => a._id === target) || null
  const offTip = whyOff({ off: !as.writeOn })

  function open(d: Dlg, id = '') {
    setTarget(id); setText(d === 'approve' ? 'cash' : ''); setWord(''); setErr('')
    setApPlan(d === 'approve' ? as.rows.find((a) => a._id === id)?.monthDeductionPlan || 1 : 1)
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
                <div><span className="text-xs text-muted-foreground">Requesting: </span><span className="text-lg font-semibold tabular-nums">{pkr(a.amount)}</span>{a.status === 'approved' || a.status === 'paid' ? <span className="text-xs text-muted-foreground"> ({pkr(a.remainingBalance ?? a.amount)} still to repay)</span> : null}</div>
                <p className="m-0 text-sm">{a.reason}{a.rejectionReason ? <b> Rejected: {a.rejectionReason}</b> : null}</p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <Muted>Requested by {a.requestedBy || "someone not recorded"}, {ago(a.requestedAt)}</Muted>
                  {Number.isFinite(a.monthDeductionPlan) && a.monthDeductionPlan > 0 ? <Muted>Repayment: {planText(a.monthDeductionPlan)}</Muted> : null}
                  {a.editedByName ? <Muted data-testid="adv-edited">Edited by {a.editedByName}</Muted> : null}
                  <span className="flex-1" />
                  {as.canApprove ? (
                    <span className="flex flex-wrap gap-2">
                      {as.editKind(a) ? <Button size="sm" variant="outline" data-act="edit" disabled={as.busy || as.pendingIds.has(a._id)} title={offTip} onClick={() => open('edit', a._id)}>Edit</Button> : null}
                      {a.status === 'pending' ? (
                        <>
                          <Button size="sm" data-act="approve" disabled={as.busy || as.pendingIds.has(a._id)} title={offTip} onClick={() => open('approve', a._id)}>Approve</Button>
                          <Button size="sm" variant="outline" className="text-destructive" data-act="reject" disabled={as.busy || as.pendingIds.has(a._id)} title={offTip} onClick={() => open('reject', a._id)}>Reject</Button>
                        </>
                      ) : a.status === 'approved' ? (
                        <Button size="sm" data-act="paid" disabled={as.pendingIds.has(a._id)} title={offTip} onClick={() => void doPaid(a._id)}>{as.pendingIds.has(a._id) ? 'Saving…' : 'Mark Paid'}</Button>
                      ) : null}
                    </span>
                  ) : a.status === 'pending' ? <Muted>Waiting for an owner or the payroll approver</Muted> : null}
                </div>
              </Card>
            ))}
            {!list.length ? <Card><Empty title="Nothing here">No advances in this tab.</Empty></Card> : null}
          </div>
        </>
      )}

      {dlg === 'approve' ? (
        <Dialog title="Approve advance" onClose={() => setDlg('')} footer={<><Button variant="outline" data-close onClick={() => setDlg('')}>Cancel</Button><Button data-testid="approve-go" disabled={as.busy} onClick={() => void run(as.approve(target, text, apPlan))}>Approve</Button></>}>
          <p className="mb-2.5 text-sm text-muted-foreground">{cur?.employeeName}, {pkr(cur?.amount || 0)}. The amount is added to their advance balance and taken from payroll.</p>
          <div className="flex flex-col gap-3">
            <Field id="adv-via" label="Payment method"><NativeSelect id="adv-via" className="h-9" value={text} onChange={(e) => setText(e.target.value)}><option value="cash">Cash</option><option value="bank">Bank</option><option value="easypaisa">Easypaisa</option></NativeSelect></Field>
            <Field id="adv-ap-plan" label="Repayment plan"><NativeSelect id="adv-ap-plan" className="h-9" data-testid="approve-plan" value={apPlan} onChange={(e) => setApPlan(Number(e.target.value))}>{ADVANCE_PLANS.map((p) => <option key={p} value={p}>{planText(p)}</option>)}</NativeSelect></Field>
          </div>
          <ErrLine tid="dlg-error">{err}</ErrLine>
        </Dialog>
      ) : null}
      {dlg === 'reject' ? (
        <Dialog title="Reject advance" onClose={() => setDlg('')} footer={<><Button variant="outline" data-close onClick={() => setDlg('')}>Cancel</Button><Button variant="destructive" data-testid="reject-go" disabled={as.busy} onClick={() => void run(as.reject(target, text))}>Reject</Button></>}>
          <p className="mb-2.5 text-sm text-muted-foreground">{cur?.employeeName}, {pkr(cur?.amount || 0)}</p>
          <Field id="adv-rj" label="Reason*"><Textarea id="adv-rj" rows={2} maxLength={ADV_REASON_MAX} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <ErrLine tid="dlg-error">{err}</ErrLine>
        </Dialog>
      ) : null}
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
