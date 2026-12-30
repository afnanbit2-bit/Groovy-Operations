// Loans (views/Loans.vue), same layout, wording, flows and role gating. Staff: four tiles, six tabs, a card per loan (Approve / Reject / Pause / Resume / Edit / Remove / payment history), New Loan with the
// calculated plan and the months slider, the requests workers sent with their Decide dialog (money/DecideLoan.tsx), and the grade limits table. A worker gets LoansSelf (a reason and a wish, never limits). The limits and every rule are the portal's own
// (logic/ppol.ts, logic/loans.ts, stores/loans.ts): owners and the payroll approver start a loan and edit its terms; only owners reject, remove, override eligibility and approve on the spot.
import { useEffect, useMemo, useState } from 'react'
import { whyOff } from '@hrm/data/offReasons'
import { isActiveEmployee } from '@hrm/logic/active'
import { pkr } from '@hrm/logic/payslip'
import { isCalculated, loanMonths, useLoansStore, type LoanRow } from '@hrm/stores/loans'
import { useEmployeesStore } from '@hrm/stores/employees'
import { useActor } from '@hrm/stores/p6'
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
import { GradeBadge, PAvatar } from '~/ui/people'
import { useLive } from '~/ui/hooks'
import { toast } from '~/ui/toast'
import { useVue } from '~/bridge'
import { DecideLoan, WishStrip } from './money/DecideLoan'
import { LoanMonthsSlider } from './money/LoanMonthsSlider'
import { LoansSelf } from './money/LoansSelf'
import { ErrLine, KV, Kick, Muted, Stat, StatGrid, TabStrip } from './money/parts'

type Done = { ok: boolean; message: string }
type Tab = 'active' | 'pending' | 'completed' | 'paused' | 'removed' | 'all'
type Dlg = '' | 'new' | 'edit' | 'reject' | 'remove' | 'approve' | 'decide'
// Studio colours: green active, yellow pending, grey completed / paused / removed, red rejected (Vue draws paused violet).
const THEME: Record<string, [string, string]> = { active: ['Active', 'green'], pending: ['Pending', 'amber'], completed: ['Completed', 'gray'], paused: ['Paused', 'gray'], rejected: ['Rejected', 'red'], removed: ['Removed', 'gray'] }
const TABS: Array<[Tab, string]> = [['active', 'Active'], ['pending', 'Pending'], ['completed', 'Completed'], ['paused', 'Paused'], ['removed', 'Removed'], ['all', 'All']]
const EMPTY_FORM = { employeeId: '', amount: '', months: '', installment: '', balance: '', reason: '', note: '', override: '' }

export function Loans() {
  const who = useActor()
  const isStaff = useVue(who.isStaff)
  return isStaff ? <LoansStaff /> : <LoansSelf />
}

function LoansStaff() {
  const ls = useLive(useLoansStore, (s) => [s.status, s.rows, s.busy, s.pendingIds, s.writeOn, s.canRequest, s.isOwner, s.pol, s.today, s.active, s.outstanding, s.clearedYtd, s.completingThisMonth, s.canDecide])
  const es = useLive(useEmployeesStore, (s) => [s.rows])
  const [tab, setTab] = useState<Tab>('active')
  const [dlg, setDlg] = useState<Dlg>('')
  const [target, setTarget] = useState('')
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [nf, setNf] = useState(EMPTY_FORM)
  useEffect(() => { void ls.load().then(() => { if (ls.canDecide) void ls.loadWishes() }) }, [ls])

  const count = (s: string) => ls.rows.filter((l) => l.status === s).length
  const list = ls.rows.filter((l) => (tab === 'all' ? l.status !== 'removed' : l.status === tab))
  const cur = ls.rows.find((l) => l._id === target) || null
  const people = useMemo(() => es.rows.filter(isActiveEmployee).sort((a, b) => String(a.name).localeCompare(String(b.name))), [es.rows])
  const editKind = dlg === 'edit' && cur ? ls.editKind(cur) : null
  const editTerms = editKind === 'terms'
  const editFigures = editKind === 'figures'
  const plan = (dlg === 'new' || editFigures) && nf.employeeId ? ls.preview(nf.employeeId, nf.amount, nf.months || null, dlg === 'edit' ? target : '') : null
  const p = plan?.plan
  // Owners: a soft block (not eligible) keeps Approve loan disabled until an override reason is typed; a hard block always disables it.
  const goDisabled = ls.busy || !!p?.problems.length || (dlg !== 'edit' && ls.isOwner && !!p?.reasons.length && !nf.override.trim())
  const offTip = whyOff({ off: !ls.writeOn })
  const pct = (l: LoanRow) => (loanMonths(l) ? Math.min(100, Math.round(((l.paymentHistory || []).length / loanMonths(l)) * 100)) : 0)
  const limits = ['P1', 'P2', 'P3', 'P4', 'P5'].map((g) => ({ g, row: (ls.pol.loanTable as Record<string, any>)[g] || {}, disc: (ls.pol.discountLadder as Record<string, number>)?.[g] }))
  const kind = (l: LoanRow) => (isCalculated(l) ? 'calculated loan' : 'legacy loan')
  const hist = (l: LoanRow) => (l.paymentHistory || []).map((h) => ({ period: h.month || h.date || '', ded: pkr(h.amount ?? h.deducted ?? 0), rem: pkr(h.remaining ?? h.remainingBalance ?? 0) }))
  /** the refusals an override reason cannot fix (the loan itself changed or cannot be approved): no override box, only Close */
  const approveFinal = !ls.isOwner || /legacy|moved|not pending|no longer|changed/i.test(err)

  function show(d: Dlg, id = '') {
    setTarget(id); setText(''); setErr('')
    if (d === 'new') setNf({ ...EMPTY_FORM, employeeId: people[0]?._id || '' })
    if (d === 'edit') { const l = ls.rows.find((x) => x._id === id); setNf({ employeeId: l?.employeeId || '', amount: String(l?.principal ?? ''), months: String(l?.calcMonths ?? ''), installment: String(l?.monthlyDeduction ?? ''), balance: String(l?.remainingBalance ?? ''), reason: l?.reason || '', note: (l?.status === 'pending' ? l?.requestNote : l?.notes) || '', override: '' }) }
    setDlg(d)
  }
  async function run(pr: Promise<Done>) {
    const r = await pr
    if (r.ok) { toast(r.message); setDlg('') } else setErr(r.message)
  }
  async function submitNew() {
    setErr('')
    if (dlg === 'edit') return run(ls.edit(target, { amount: nf.amount, months: nf.months || null, installment: nf.installment, balance: nf.balance, reason: nf.reason, note: nf.note }))
    const base = { employeeId: nf.employeeId, amount: nf.amount, months: nf.months || null, reason: nf.reason }
    if (ls.isOwner) return run(ls.approve({ ...base, expect: p ? { installment: p.installment, total: p.total, months: p.months, grade: p.grade } : null, override: nf.override }))
    return run(ls.request({ ...base, note: nf.note }))
  }
  async function pause(l: LoanRow, v: boolean) { toast((await ls.pauseResume(l._id, v)).message) }
  async function approve(l: LoanRow) {
    const r = await ls.approve({ loanId: l._id, override: '' })
    if (r.ok) toast(r.message)
    else { setTarget(l._id); setText(''); setErr(r.message); setDlg('approve') }
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4" data-testid="loans">
      <PageActions>{ls.status === 'ready' && ls.canRequest ? <Button data-testid="new-loan" title={offTip} onClick={() => show('new')}>New Loan</Button> : null}</PageActions>
      {ls.status === 'idle' || ls.status === 'loading' ? <Loading label="Loading loans" /> : ls.status === 'denied' ? (
        <NeedsRules title="This login cannot read loans" text="The rules let owners and managers read loans. Ask an owner to check your access." />
      ) : ls.status === 'error' ? (
        <Banner tone="red"><span>Could not load the loans. Check your connection and try again.</span></Banner>
      ) : (
        <>
          <StatGrid tid="stats">
            <Stat label="Active Loans" value={ls.active.length} sub="Being deducted now" />
            <Stat label="Total Outstanding" value={pkr(ls.outstanding)} tid="outstanding" sub="Active and paused" />
            <Stat label="Cleared YTD" value={pkr(ls.clearedYtd)} sub="Paid in full this year" />
            <Stat label="Completing This Month" value={ls.completingThisMonth} sub="Last installment this month" />
          </StatGrid>
          <WishStrip onDecide={(w) => { setTarget(w._id); setDlg('decide') }} />
          <TabStrip label="Loan status" value={tab} onChange={setTab} tabs={TABS.map(([id, label]) => ({ id, label, count: id === 'all' ? ls.rows.filter((l) => l.status !== 'removed').length : count(id) }))} />
          <div className="flex flex-col gap-3" data-testid="loan-list">
            {list.map((l) => (
              <Card key={l._id} className="gap-2 p-4" data-loan={l._id}>
                <div className="flex flex-wrap items-center gap-2"><PAvatar name={l.employeeName || '?'} size={28} /><b className="min-w-0 truncate">{l.employeeName}</b><Pill tone="gray">{kind(l)}</Pill><span className="flex-1" /><Pill tone={(THEME[l.status] || ['', 'gray'])[1]}>{(THEME[l.status] || [l.status])[0]}</Pill></div>
                <div><Kick>{l.status === 'pending' ? 'TO REPAY' : 'REMAINING'}</Kick><div className="text-2xl font-semibold tabular-nums">{pkr(l.status === 'pending' ? l.totalAmount || 0 : ls.left(l))}</div></div>
                {loanMonths(l) ? <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct(l)} aria-valuemin={0} aria-valuemax={100}><i className="block h-full bg-success" style={{ width: pct(l) + '%' }} /></div> : null}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <KV k="Progress"><span>{(l.paymentHistory || []).length} of {loanMonths(l) || '-'} months</span></KV>
                  <KV k="Monthly deduction"><span>{pkr(l.monthlyDeduction || 0)}</span></KV>
                  <KV k="Start"><span>{l.startMonth || 'On approval'}</span></KV>
                  <KV k="End"><span>{l.endMonth || 'On approval'}</span></KV>
                </div>
                {l.reason ? <p className="m-0 text-sm" data-testid="loan-reason">Reason: {l.reason}</p> : null}
                {l.notes ? <p className="m-0 text-sm" data-testid="loan-notes">Notes: {l.notes}</p> : null}
                {l.editedByName ? <Muted data-testid="loan-edited">Edited by {l.editedByName}</Muted> : null}
                {l.rejectReason ? <p className="m-0 text-sm">Rejected: {l.rejectReason}</p> : null}
                {l.removeReason ? <p className="m-0 text-sm">Removed ({l.removedFromStatus}): {l.removeReason}</p> : null}
                {l.override ? <p className="m-0 text-sm" data-testid="override-note">Approved with an override by {l.override.byName}: {l.override.reason}</p> : null}
                {l.status === 'pending' && l.eligibility && !l.eligibility.ok ? <Banner tone="amber"><span>Not eligible: {l.eligibility.reasons.map((r: { text: string }) => r.text).join(' ')}{l.requestNote ? ` Note: ${l.requestNote}` : ''}</span></Banner> : null}
                {l.requestedByName && l.status === 'pending' ? <Muted>Sent by {l.requestedByName} for approval.</Muted> : null}
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="outline" data-act="history" onClick={() => setOpen({ ...open, [l._id]: !open[l._id] })}>View Payment History</Button>
                  {l.status === 'pending' ? (ls.canRequest ? (
                    <>
                      <Button size="sm" data-act="approve" disabled={ls.busy} title={offTip} onClick={() => void approve(l)}>Approve loan</Button>
                      {ls.isOwner ? <Button size="sm" variant="outline" className="text-destructive" data-act="reject" title={offTip} onClick={() => show('reject', l._id)}>Reject</Button> : null}
                    </>
                  ) : <Muted>Waiting for an owner or the payroll approver</Muted>) : null}
                  {ls.canRequest && l.status === 'active' ? <Button size="sm" variant="outline" data-act="pause" disabled={ls.busy} title={offTip} onClick={() => void pause(l, true)}>Pause</Button> : null}
                  {ls.canRequest && l.status === 'paused' ? <Button size="sm" variant="outline" data-act="resume" disabled={ls.busy} title={offTip} onClick={() => void pause(l, false)}>Resume</Button> : null}
                  {ls.canRequest && ls.editKind(l) ? <Button size="sm" variant="outline" data-act="edit" disabled={ls.busy} title={offTip} onClick={() => show('edit', l._id)}>Edit</Button> : null}
                  {ls.isOwner && l.status !== 'pending' && l.status !== 'removed' && l.status !== 'rejected' ? <Button size="sm" variant="outline" className="text-destructive" data-act="remove" title={offTip} onClick={() => show('remove', l._id)}>Remove Loan</Button> : null}
                </div>
                {open[l._id] ? (
                  <div className="overflow-x-auto"><table className="w-full min-w-[360px] text-sm"><thead><tr className="text-left text-xs text-muted-foreground"><th scope="col" className="py-1">Period</th><th scope="col" className="py-1 text-right">Deducted</th><th scope="col" className="py-1 text-right">Remaining</th></tr></thead><tbody>
                    {hist(l).map((h, i) => <tr key={i} className="border-t"><td className="py-1">{h.period}</td><td className="py-1 text-right">{h.ded}</td><td className="py-1 text-right">{h.rem}</td></tr>)}
                    {!hist(l).length ? <tr className="border-t"><td colSpan={3} className="py-1 text-muted-foreground">No deductions yet.</td></tr> : null}
                  </tbody></table></div>
                ) : null}
              </Card>
            ))}
            {!list.length ? <Card><Empty title="No loans here">Nothing in this tab.</Empty></Card> : null}
          </div>
          <Card className="gap-2 p-4" data-testid="limits">
            <b className="text-sm">Grade limits</b>
            <Muted className="text-[12.5px]">One active loan at a time. {ls.pol.loanRules.coolOffDays} day cool-off after a loan is cleared. {ls.pol.loanRules.interestPct}% interest. These are the policy figures; they are changed in the Policy Engine.</Muted>
            <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-sm"><thead><tr className="text-xs text-muted-foreground"><th scope="col" className="py-1 text-left">Grade</th><th scope="col" className="py-1 text-right">Most it can borrow</th><th scope="col" className="py-1 text-right">Longest term</th><th scope="col" className="py-1 text-right">Installment cap</th><th scope="col" className="py-1 text-right">Service needed</th><th scope="col" className="py-1 text-right">Staff discount</th></tr></thead><tbody>
              {limits.map((r) => <tr key={r.g} className="border-t"><td className="py-1.5"><span className="inline-flex items-center gap-1.5"><GradeBadge grade={r.g} size={20} /> {r.g}</span></td><td className="py-1.5 text-right">{r.row.maxMultiple} x basic</td><td className="py-1.5 text-right">{r.row.maxMonths} months</td><td className="py-1.5 text-right">{r.row.maxInstallmentPct}% of basic</td><td className="py-1.5 text-right">{r.row.minServiceMonths} months</td><td className="py-1.5 text-right">{r.disc == null ? '-' : r.disc + '%'}</td></tr>)}
            </tbody></table></div>
          </Card>
        </>
      )}

      {dlg === 'new' || dlg === 'edit' ? (
        <Dialog title={dlg === 'edit' ? 'Edit loan' : 'New Loan'} onClose={() => setDlg('')} footer={<><Button variant="outline" data-close onClick={() => setDlg('')}>Cancel</Button><Button data-testid="loan-go" disabled={goDisabled} title={offTip} onClick={() => void submitNew()}>{dlg === 'edit' ? 'Save changes' : ls.isOwner ? 'Approve loan' : 'Send to an owner for approval'}</Button></>}>
          {dlg === 'edit' ? <p className="mb-2.5 text-sm text-muted-foreground" data-testid="edit-hint">{editFigures ? 'Not approved yet: the amount and months can change, and the plan is worked out again. An owner still approves it.' : editTerms ? 'Past payments and the original amount stay as they are. You can change the installment, the total months and what is still owed, going forward. Each change is logged.' : 'The amount, installment, months and payment history are locked. Only the reason and the notes can change.'}</p> : null}
          <div className="grid gap-3 sm:grid-cols-2" data-testid="loan-form">
            <Field id="nl-emp" label="Employee*">{dlg === 'new' ? <NativeSelect id="nl-emp" className="h-9" value={nf.employeeId} onChange={(e) => setNf({ ...nf, employeeId: e.target.value })}>{people.map((e) => <option key={e._id} value={e._id}>{e.name}</option>)}</NativeSelect> : <Input id="nl-emp" value={cur?.employeeName || ''} disabled readOnly />}</Field>
            {dlg === 'new' || editFigures ? (
              <>
                <Field id="nl-amt" label="Amount*"><Input id="nl-amt" inputMode="numeric" placeholder="PKR" value={nf.amount} onChange={(e) => setNf({ ...nf, amount: e.target.value })} /></Field>
                <LoanMonthsSlider months={nf.months} plan={plan ? plan.plan : null} onChange={(v) => setNf({ ...nf, months: v })} />
              </>
            ) : null}
            {editTerms ? (
              <>
                <Field id="nl-inst" label="Installment per month*"><Input id="nl-inst" inputMode="numeric" placeholder="PKR" data-testid="edit-installment" value={nf.installment} onChange={(e) => setNf({ ...nf, installment: e.target.value })} /></Field>
                {cur && isCalculated(cur) ? <Field id="nl-mon" label="Total months*"><Input id="nl-mon" inputMode="numeric" data-testid="edit-months" value={nf.months} onChange={(e) => setNf({ ...nf, months: e.target.value })} /></Field> : null}
                <Field id="nl-bal" label={`Still owed* (loan total ${pkr(cur?.totalAmount ?? 0)})`}><Input id="nl-bal" inputMode="numeric" placeholder="PKR" data-testid="edit-balance" value={nf.balance} onChange={(e) => setNf({ ...nf, balance: e.target.value })} /></Field>
              </>
            ) : null}
            <Field id="nl-why" label="Reason" className="sm:col-span-2"><Input id="nl-why" maxLength={300} value={nf.reason} onChange={(e) => setNf({ ...nf, reason: e.target.value })} /></Field>
          </div>
          {plan && p ? (
            <div className="mt-3 flex flex-col gap-1.5 rounded-lg border p-3 text-sm" data-testid="loan-plan">
              <div className="flex justify-between gap-2"><span>Grade</span><span>{p.grade || 'Not set'}</span></div>
              <div className="flex justify-between gap-2"><span>Most this grade can borrow</span><span>{p.limits?.ok ? pkr(p.limits.maxAmount) : '-'}</span></div>
              <div className="flex justify-between gap-2"><span>Installment</span><span>{p.installment == null ? '-' : pkr(p.installment)} for {p.months ?? '-'} months</span></div>
              <div className="flex justify-between gap-2"><span>Total to repay</span><span>{p.total == null ? '-' : pkr(p.total)}</span></div>
              {p.problems.length ? <Banner tone="red" role="alert" data-testid="loan-problems"><span>{p.problems.map((x: { text: string }) => x.text).join(' ')}</span></Banner>
                : p.reasons.length ? <Banner tone="amber" role="status" data-testid="loan-reasons"><span><b>Not eligible:</b> {p.reasons.map((x: { text: string }) => x.text).join(' ')}</span></Banner>
                : <Banner tone="gray" role="status" className="border-success/40 bg-success-soft text-success-soft-foreground"><span>Eligible.</span></Banner>}
            </div>
          ) : null}
          <div className="mt-3 flex flex-col gap-3">
            {ls.isOwner && dlg === 'new'
              ? <Field id="nl-ov" label="Override reason (owners only, needed when not eligible)"><Input id="nl-ov" maxLength={300} data-testid="override" value={nf.override} onChange={(e) => setNf({ ...nf, override: e.target.value })} /></Field>
              : <Field id="nl-note" label={dlg === 'edit' && cur?.status !== 'pending' ? 'Notes' : 'Note for the owner (needed when not eligible)'}><Input id="nl-note" maxLength={300} data-testid="req-note" value={nf.note} onChange={(e) => setNf({ ...nf, note: e.target.value })} /></Field>}
          </div>
          <ErrLine tid="dlg-error">{err}</ErrLine>
        </Dialog>
      ) : null}
      {dlg === 'decide' ? <DecideLoan id={target} onClose={() => setDlg('')} /> : null}
      {dlg === 'approve' ? (
        <Dialog title="Approve loan" onClose={() => setDlg('')} footer={<><Button variant="outline" data-close onClick={() => setDlg('')}>Close</Button>{!approveFinal ? <Button data-testid="approve-override-go" disabled={ls.busy || !text.trim()} onClick={() => void run(ls.approve({ loanId: target, override: text }))}>Approve with this reason</Button> : null}</>}>
          <p className="mb-2 text-sm text-muted-foreground">{cur?.employeeName}</p>
          <Banner tone="amber" role="alert"><span>{err}</span></Banner>
          {!approveFinal ? <div className="mt-2.5"><Field id="ap-ov" label="Override reason (owners only)"><Input id="ap-ov" maxLength={300} data-testid="approve-override" value={text} onChange={(e) => setText(e.target.value)} /></Field></div> : null}
        </Dialog>
      ) : null}
      {dlg === 'reject' || dlg === 'remove' ? (
        <Dialog title={dlg === 'reject' ? 'Reject loan' : 'Remove loan'} onClose={() => setDlg('')} footer={<><Button variant="outline" data-close onClick={() => setDlg('')}>Cancel</Button><Button variant="destructive" data-testid="reason-go" disabled={ls.busy} title={offTip} onClick={() => void run(dlg === 'reject' ? ls.reject(target, text) : ls.remove(target, text))}>{dlg === 'reject' ? 'Reject' : 'Remove loan'}</Button></>}>
          <p className="mb-2 text-sm text-muted-foreground">{cur?.employeeName}, {pkr(cur?.remainingBalance || cur?.totalAmount || 0)}. {dlg === 'remove' ? 'The record is kept, not deleted. It stays visible under Removed with your reason.' : ''}</p>
          <Field id="ln-why" label="Reason*"><Textarea id="ln-why" rows={2} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <ErrLine tid="dlg-error">{err}</ErrLine>
        </Dialog>
      ) : null}
    </div>
  )
}
