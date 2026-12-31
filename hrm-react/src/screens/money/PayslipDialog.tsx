// One payslip for payroll staff (components/PayslipDialog.vue): how the pay was worked out (the stored figures), the 50% deduction cap with the owner's override and its logged reason, a variable loan's
// installment, the draft bar (Save draft, Recalculate, Approve), then Unapprove and Mark paid. Money is the stored slip; the actions are the portal's stores/payroll.ts over payrollWriter.ts.
// Opened with no stored slip (`slipId` empty, `empId` + `periodStart` given) it shows the slip computed in memory, "Not saved yet": nothing is written on open.
import { useEffect, useMemo, useRef, useState } from 'react'
import { printPayslip } from '@hrm/components/printPayslip'
import { fromStored } from '@hrm/data/registry'
import { whyOff } from '@hrm/data/offReasons'
import { stamp, whenText } from '@hrm/logic/dates'
import { attendanceWarning, fmtPKR, loanIsVariable, loanTypedInput, loanTypedText, slipState, STATE_CHIP } from '@hrm/logic/payroll'
import { pkr, slipCapNote, slipView, type SlipRecord } from '@hrm/logic/payslip'
import { staffLabel } from '@hrm/logic/staffLabel'
import { usePayrollStore } from '@hrm/stores/payroll'
import { payNoCheckReason, payUnchecked } from '@hrm/stores/payrollWriter'
import { Button } from '@kit/components/ui/button'
import { Input } from '@kit/components/ui/input'
import { Textarea } from '@kit/components/ui/textarea'
import { cn } from '@kit/lib/utils'
import { useVue } from '~/bridge'
import { Banner } from '~/ui/Banner'
import { Dialog } from '~/ui/Dialog'
import { Field } from '~/ui/Field'
import { Loading } from '~/ui/Loading'
import { Pill } from '~/ui/Pill'
import { useLive } from '~/ui/hooks'
import { toast } from '~/ui/toast'
import { session } from '~/shell/session'
import { DraftBar } from './DraftBar'
import { CheckTag, Kick, KV, Muted, studioTone } from './parts'

type Row = Record<string, any>
type Done = { ok: boolean; message: string; notes?: string[]; settled?: Promise<Done> }

export function PayslipDialog({ slipId, empId, periodStart, onClose }: { slipId: string; empId?: string; periodStart?: string; onClose: () => void }) {
  const ps = useLive(usePayrollStore, (s) => [s.slips, s.busy, s.writeOn, s.canProcess, s.canView, s.today, s.empRows, s.canCheck, s.me])
  const role = useVue(session.role)
  const isStaff = role !== 'worker' // a worker sees HR, never the approver's name
  const [curId, setCurId] = useState(slipId)
  const [preview, setPreview] = useState<Row | null>(null)
  const [previewMsg, setPreviewMsg] = useState('')
  const [loading, setLoading] = useState(false)
  const [typedSlip, setTypedSlip] = useState<Row | null>(null)
  const stored = ps.byId(curId)
  const s: Row | null = typedSlip || stored || preview
  const unsaved = !stored && !!preview
  const base: Row | null = stored || preview

  // ---- the installment of a VARIABLE loan: the owner types what is taken from this slip (a slip that can still change, owners only) ----
  const loanVar = loanIsVariable(base)
  const draftOpen = !!base && (unsaved || slipState(base) === 'draft')
  const loanEditable = loanVar && draftOpen && ps.canProcess && ps.writeOn
  const [loanText, setLoanText] = useState('')
  const [loanBase, setLoanBase] = useState('')
  const loanStr = String(loanText ?? '')
  const loanDirty = loanEditable && loanStr.trim() !== loanBase.trim()
  const loanInput: Record<string, unknown> = loanEditable ? loanTypedInput(loanStr) : {}
  const loanBal = Number(base?.deductionDetail?.loan?.balanceBefore) || 0
  const loanTaken = Number(s?.loanDeduction) || 0
  const loanTypedNum = loanStr.trim() === '' ? NaN : Number(loanStr)
  const loanCapped = loanDirty && Number.isFinite(loanTypedNum) && Math.round(loanTypedNum) > loanTaken
  const [loanMsg, setLoanMsg] = useState('')

  // ---- the owner's override of the deduction cap: owners only, only on a slip that can still change, only where the cap applies (or an override is already on it) ----
  const capD: Row = base?.deductionDetail || {}
  const capSaved = String(capD.capOverride?.reason || '').trim()
  const capPct = Number(capD.cap?.pct) || 50
  const [capOn, setCapOn] = useState(false)
  const [capWhy, setCapWhy] = useState('')
  const [capTouched, setCapTouched] = useState(false)
  const capShown = ps.canProcess && draftOpen && !!capD.cap && (capD.cap.applied === true || !!capSaved || capOn)
  const capEditable = capShown && ps.writeOn
  const capDirty = capShown && (capOn !== !!capSaved || capWhy.trim() !== capSaved)
  /** A ticked box with no reason blocks Save draft, Recalculate and Approve (and the figures keep the cap until a reason is typed). */
  const capBlocked = capShown && capOn && !capWhy.trim() ? 'Type the reason for lifting the cap first.' : ''
  /** What the writer is told: the ticked box with its reason, or an explicit "off" when a stored override is being taken away. */
  const capInput: Record<string, unknown> = !capShown ? {} : capOn && capWhy.trim() ? { capOverride: { on: true, reason: capWhy.trim() } } : !capOn && capSaved ? { capOverride: { on: false } } : {}
  const slipInput: Record<string, unknown> = { ...loanInput, ...capInput }
  const inputDirty = loanDirty || capDirty

  async function loadPreview(input: Record<string, unknown> = slipInput) {
    if (curId || !empId || !periodStart) return
    setLoading(true); setPreviewMsg('')
    const r = await ps.previewDraft(empId, periodStart, input)
    setLoading(false)
    if (r.ok) setPreview(r.slip); else { setPreview(null); setPreviewMsg(r.message) }
  }
  useEffect(() => { void loadPreview() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // a slip that arrives (opened, saved, recalculated, approved) sets the boxes to what it holds
  useEffect(() => {
    setLoanText(loanTypedText(base)); setLoanBase(String(loanTypedText(base)))
    setCapOn(!!capSaved); setCapWhy(capSaved); setCapTouched(false); setTypedSlip(null); setLoanMsg('')
  }, [base?._id, base?.updatedAt, base?.status]) // eslint-disable-line react-hooks/exhaustive-deps

  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const seq = useRef(0)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    if (!loanEditable && !capEditable) return
    clearTimeout(timer.current)
    const mine = ++seq.current
    timer.current = setTimeout(async () => {
      if (!inputDirty || capBlocked) { setTypedSlip(null); setLoanMsg(''); return }
      const b = base!
      const r = await ps.previewDraft(String(b.employeeId), String(b.periodStart), slipInput)
      if (mine !== seq.current) return
      if (r.ok) { setTypedSlip(r.slip); setLoanMsg('') } else { setTypedSlip(null); setLoanMsg(r.message) }
    }, 300)
    return () => clearTimeout(timer.current)
  }, [loanText, capOn, capWhy]) // eslint-disable-line react-hooks/exhaustive-deps

  const rec = useMemo(() => (s ? fromStored<SlipRecord>('Salary Slip', { id: s._id, ...s }) : null), [s])
  const view = rec ? slipView(rec) : null
  const [printing, setPrinting] = useState(false)
  const [err, setErr] = useState('')
  const [notes, setNotes] = useState<string[]>([])
  const [paying, setPaying] = useState(false)
  const [form, setForm] = useState({ paidOn: ps.today, by: '', why: '' })
  async function downloadPdf() {
    if (!rec || printing) return
    setPrinting(true)
    try { await printPayslip(rec) } catch { setErr('The PDF could not be opened. Allow pop-ups and printing for this site, then try again.') } finally { setPrinting(false) }
  }
  const chip = unsaved ? { label: 'Not saved yet', theme: 'gray' } : s ? STATE_CHIP[slipState(s)] : STATE_CHIP.draft
  const attWarn = attendanceWarning(s)
  const state = s ? slipState(s) : 'draft'
  // ---- the second check (Afnan or Ammar look at an approved slip before it can be paid) ----
  const staffView = isStaff && ps.canView
  const checked = state === 'approved' && !!s?.checkedBy
  /** Approved with no valid check (not checked, or the net moved since): it can still be paid, but only with a typed reason, which is kept on the slip. */
  const unchecked = state === 'approved' && payUnchecked(s)
  const paidNoCheck = state === 'paid' && s?.paidWithoutCheck === true && staffView
  /** Why Check slip is off: only Afnan or Ammar, and never the person who approved the slip. */
  const checkWhy = !ps.canCheck || (s?.approvedBy && s.approvedBy === ps.me) ? 'Someone else must check this.' : ''
  const clearedCheck = state === 'draft' && Array.isArray(s?.manualAdjustments) && s.manualAdjustments.some((x: Row) => x?.reason === 'check cleared')
  const piece = s?.payType === 'piece'
  const lines: Row[] = Array.isArray(s?.pieceLines) ? s!.pieceLines : []
  const a = s?.applied
  const applied = a && (a.advance > 0 || a.loan > 0) ? `Taken from balances: ${[a.advance > 0 ? 'advance ' + fmtPKR(a.advance) : '', a.loan > 0 ? 'loan ' + fmtPKR(a.loan) : ''].filter(Boolean).join(' and ')}.` : ''
  /** What the person still owes (read only), shown on a payslip that is not paid yet. */
  const owing = (() => {
    if (!s || state === 'paid' || state === 'paidout') return null
    const e = ps.empRows.find((x: Row) => x._id === s.employeeId)
    const n = (v: unknown) => Math.max(0, Math.round(Number(v) || 0))
    const loan = n(e ? e.loanBalance : s.deductionDetail?.loan?.balanceBefore)
    const adv = n(e ? e.advanceBalance : s.deductionDetail?.advance?.balanceBefore)
    const monthly = n(e ? e.loanMonthlyDeduction : 0)
    return loan > 0 || adv > 0 ? { loan, adv, monthly } : null
  })()
  const capNote = rec ? slipCapNote(rec) : null
  const purchases: Array<{ id: string; finalPrice: number }> = s?.deductionDetail?.purchases?.items || []
  const off = !ps.writeOn
  const offTip = whyOff({ off })

  async function act(p: Promise<Done>) {
    setErr(''); setNotes([])
    const r = await p
    if (r.ok) {
      toast(r.message); setNotes(r.notes || []); setPaying(false)
      // An instant action (Mark paid) answers before its write has landed: if the write is refused, the store has already put the slip back, so say why.
      void r.settled?.then((d) => { if (d.ok) setNotes(d.notes || []); else { setErr(d.message); toast('Not saved: ' + d.message) } })
    } else setErr(r.message)
  }
  function savedAs(id: string) { setCurId(id); setPreview(null) }
  /** With no stored draft, Approve saves the previewed slip as a draft (owners only; the writer refuses anyone else) and approves that draft in one action. */
  async function approve() {
    if (capBlocked) { setErr(capBlocked); return }
    if (unsaved) {
      setErr('')
      const r = await ps.saveDraft(String(s!.employeeId), String(s!.periodStart), undefined, slipInput)
      if (!r.ok) { setErr(r.message); return }
      toast('Draft saved'); savedAs(r.id)
      return act(ps.approve(r.id, Number(ps.byId(r.id)?.rev ?? r.rev) || 0))
    }
    // a typed installment or override that is not saved yet: the draft is made again with it first, so the amount approved is the amount shown
    if (inputDirty) {
      setErr('')
      const r = await ps.saveDraft(String(s!.employeeId), String(s!.periodStart), Number(stored?.rev) || 0, slipInput)
      if (!r.ok) { setErr(r.message); return }
      toast('Draft saved')
      return act(ps.approve(curId, Number(ps.byId(curId)?.rev ?? r.rev) || 0))
    }
    return act(ps.approve(curId, Number(s?.rev) || 0))
  }

  if (!(s && view)) {
    return (
      <Dialog title="Payslip" onClose={onClose} footer={<Button data-close onClick={onClose}>Close</Button>}>
        {loading ? <div data-testid="slip-loading"><Loading label="Working out the payslip" /></div> : previewMsg ? <Banner tone="amber" role="status" data-testid="slip-unavailable"><span>{previewMsg}</span></Banner> : null}
      </Dialog>
    )
  }
  return (
    <Dialog title={`Payslip, ${s.periodLabel || s.month || s._id}`} onClose={onClose} footer={<>
      {ps.canView && state === 'approved' ? (
        <>
          <Button variant="outline" data-act="unapprove" disabled={ps.busy || off} title={offTip} onClick={() => void act(ps.unapprove(curId, Number(s.rev) || 0))}>Unapprove</Button>
          <Button data-act="markpaid" disabled={ps.busy || off || paying} title={offTip} onClick={() => { setErr(''); setForm({ paidOn: ps.today, by: '', why: '' }); setPaying(true) }}>Mark paid</Button>
        </>
      ) : null}
      <Button variant="outline" disabled={printing} title="Opens the print dialog; choose Save as PDF" data-testid="slip-pdf" onClick={() => void downloadPdf()}>Download PDF</Button>
      <span className="flex-1" />
      {ps.canView && state === 'approved' && !checked ? <Button variant="outline" data-act="check" disabled={ps.busy || off || !!checkWhy} title={checkWhy || offTip} onClick={() => void act(ps.check(curId, Number(s.rev) || 0, Number(s.netPayable)))}>Check slip</Button> : null}
      <Button data-close onClick={onClose}>Close</Button>
    </>}>
      <div className="flex flex-col gap-3" data-testid="slip-detail">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{s.employeeName}</span>
          <h2 className="m-0 flex flex-wrap items-center gap-2 text-lg font-semibold">{s.periodLabel} <Pill tone={studioTone(chip.theme)} data-testid="slip-state">{chip.label}</Pill>
            {!staffView ? null : checked ? <CheckTag ok tid="check-tag">Checked by {s.checkedByName || s.checkedBy}</CheckTag> : state === 'approved' ? <CheckTag tid="check-tag">Waiting for check</CheckTag> : clearedCheck ? <CheckTag tid="check-tag">Earlier check cleared</CheckTag> : null}
            {paidNoCheck ? <CheckTag tid="nocheck-tag">Paid without check</CheckTag> : null}</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <KV k="Pay day"><span>{s.payDay ? whenText(s.payDay) : '-'}</span></KV>
            <KV k="Pay type"><span>{piece ? 'Piece rate' : 'Fixed salary'}</span></KV>
            <KV k="Grade"><span>{s.paygrade || '-'}</span></KV>
            <KV k="Department"><span>{s.department || '-'}</span></KV>
            {s.approvedByName ? <KV k="Approved by"><span>{staffLabel(s.approvedByName, isStaff)}{s.approvedAt ? `, ${stamp(s.approvedAt)}` : ''}</span></KV> : null}
            {staffView && checked ? <KV k="Checked by"><span>{staffLabel(s.checkedByName || s.checkedBy, isStaff)}{s.checkedAt ? `, ${stamp(s.checkedAt)}` : ''}</span></KV> : null}
            {state === 'paid' || state === 'paidout' ? <KV k="Paid"><span>{s.paidOn ? whenText(s.paidOn) : '-'}{s.paidBy ? `, by ${staffLabel(s.paidBy, isStaff)}` : ''}</span></KV> : null}
            {paidNoCheck ? <KV k="Paid without check"><span className="[overflow-wrap:anywhere]" data-testid="nocheck-meta">{s.paidWithoutCheckReason}{s.paidWithoutCheckByName ? `, by ${staffLabel(s.paidWithoutCheckByName, isStaff)}` : ''}{s.paidWithoutCheckAt ? `, ${stamp(s.paidWithoutCheckAt)}` : ''}</span></KV> : null}
            {s.handedOverBy ? <KV k="Handed over by"><span>{staffLabel(s.handedOverBy, isStaff)}</span></KV> : null}
          </div>
        </div>
        <table className="w-full text-sm"><tbody>
          {view.lines.map((l) => <tr key={l.label} className="border-t"><td className="py-1.5">{l.label}{l.sub ? <><br /><small className="text-muted-foreground">{l.sub}</small></> : null}</td><td className="py-1.5 text-right">{l.neg ? '-' : ''}{pkr(l.amount)}</td></tr>)}
          <tr className="border-t"><td className="py-1.5"><b>Gross pay</b></td><td className="py-1.5 text-right"><b>{pkr(view.gross)}</b></td></tr>
          <tr className="border-t"><td className="py-1.5"><b>Total deductions</b></td><td className="py-1.5 text-right"><b>{view.deductions ? '-' : ''}{pkr(view.deductions)}</b></td></tr>
        </tbody></table>
        <div className="flex items-center justify-between rounded-lg bg-muted px-3 py-2"><Kick>NET PAYABLE</Kick><b className="text-xl tabular-nums" data-testid="slip-net">{pkr(view.net)}</b></div>
        {!piece ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{view.time.map((t) => <KV key={t.label} k={t.label}><b>{t.value}</b></KV>)}</div> : null}
        {owing ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" data-testid="owing">
            {owing.loan > 0 ? <KV k="Loan balance pending"><b data-testid="owing-loan">{fmtPKR(owing.loan)}</b></KV> : null}
            {owing.loan > 0 ? <KV k="Monthly installment"><b data-testid="owing-monthly">{owing.monthly > 0 ? fmtPKR(owing.monthly) : 'Not fixed'}</b></KV> : null}
            {owing.adv > 0 ? <KV k="Advance balance pending"><b data-testid="owing-adv">{fmtPKR(owing.adv)}</b></KV> : null}
          </div>
        ) : null}
        {piece && lines.length ? (
          <section className="flex flex-col gap-1.5" data-testid="piece-lines"><Kick>PIECE LINES</Kick>
            {lines.map((l, i) => <div key={i} className="flex justify-between gap-2 text-sm"><span className="flex min-w-0 flex-col"><b>{l.articleCode || 'Any article'}</b><small className="text-muted-foreground">{l.qty} pieces at {(Number(l.ratePaisa) / 100).toFixed(2)} each, {(l.passes || []).length} gate pass{(l.passes || []).length === 1 ? '' : 'es'}</small></span><span>{pkr(l.amount)}</span></div>)}
          </section>
        ) : null}
        {purchases.length ? (
          <section className="flex flex-col gap-1.5" data-testid="purchase-lines"><Kick>PURCHASES ON THIS PAYSLIP</Kick>
            {purchases.map((p) => <div key={p.id} className="flex justify-between gap-2 text-sm"><span>{p.id}</span><span>- {pkr(p.finalPrice)}</span></div>)}
          </section>
        ) : null}
        {capNote && !capShown ? <Muted className="text-[12.5px]" data-testid="slip-capped">{capNote.en}</Muted> : null}
        {capShown ? (
          <Banner tone="amber" role="status" data-testid="cap-flag" className="gap-x-2.5">
            <b>{capOn && capWhy.trim() && !capBlocked ? 'Overridden' : 'Capped'}</b>
            <span className="min-w-0 [overflow-wrap:anywhere]" data-testid="slip-capped">{capNote ? capNote.en : `Capped at ${capPct}% of pay, rest carried to next payslip`}</span>
            <label className="ml-auto flex min-h-11 cursor-pointer items-center gap-2 text-[12.5px] text-foreground"><input type="checkbox" className="size-5 shrink-0" checked={capOn} disabled={!capEditable} data-testid="cap-override" onChange={(e) => setCapOn(e.target.checked)} /> Override {capPct}% cap (owner only)</label>
          </Banner>
        ) : null}
        {capShown && capOn ? (
          <div className={cn('flex flex-col gap-1', capTouched && capBlocked && '[&_textarea]:border-warning')} data-testid="cap-reason-box">
            <Field id="cap-why" label="Reason for the override (required, saved with the payslip)" error={capTouched && capBlocked ? 'A reason is needed before the cap can be lifted.' : undefined} errorTestId="cap-reason-error">
              <Textarea id="cap-why" maxLength={200} rows={2} placeholder="Why is the cap being lifted for this payslip?" disabled={!capEditable} data-testid="cap-reason" value={capWhy} onBlur={() => setCapTouched(true)} onChange={(e) => { setCapWhy(e.target.value); setCapTouched(true) }} />
            </Field>
          </div>
        ) : null}
        {s.otherNote ? <Muted className="text-[12.5px]">Other deduction: {s.otherNote}</Muted> : null}
        {applied ? <Muted className="text-[12.5px]" data-testid="applied">{applied}</Muted> : null}
        {loanVar ? (
          <section className="flex flex-col gap-1.5" data-testid="loan-variable"><Kick>LOAN INSTALLMENT (NO FIXED AMOUNT)</Kick>
            {loanEditable ? (
              <Field id="ls-loan" label="Deduct this month" hint={`This loan has no fixed installment: type what is taken now. Blank means none entered; 0 means none this month. Loan balance ${fmtPKR(loanBal)}.`}>
                <Input id="ls-loan" type="number" inputMode="numeric" step={1} min={0} max={loanBal || undefined} placeholder="0" data-testid="loan-typed" value={loanText} onChange={(e) => setLoanText(e.target.value)} />
              </Field>
            ) : <Muted className="text-[12.5px]" data-testid="loan-variable-note">Loan installment is variable: {loanTaken > 0 ? `${fmtPKR(loanTaken)} entered on this payslip` : 'none was entered'}.{draftOpen && !ps.canProcess ? ' An owner types it.' : ''}</Muted>}
            {loanCapped ? <Muted className="text-[12.5px]" data-testid="loan-capped">Only {fmtPKR(loanTaken)} can be taken: no more than the loan balance or the pay that is left after the advance.</Muted> : null}
            {loanDirty && !loanMsg ? <Muted className="text-[12.5px]" data-testid="loan-unsaved">Not saved yet: Save draft, Recalculate or Approve keeps {loanStr.trim() === '' ? 'none entered' : fmtPKR(loanTaken)}.</Muted> : null}
            {loanMsg ? <Banner tone="red" data-testid="loan-error"><span>{loanMsg}</span></Banner> : null}
          </section>
        ) : null}
        {staffView && state === 'approved' ? <Muted className="text-[12.5px]" role="status" data-testid="check-note">{checked ? `Checked against net pay ${pkr(Number(s.checkedNet))}. If any figure changes, the check is cleared.` : `Waiting for a check. Afnan or Ammar should check these figures before this slip is paid.${s.approvedByName ? ` Prepared by ${staffLabel(s.approvedByName, isStaff)}.` : ''}`}</Muted> : null}
        {attWarn ? <Banner tone="amber" role="status" data-testid="att-warning"><span>{attWarn}</span></Banner> : null}
        {notes.length ? <Banner tone="amber" role="status" data-testid="pay-notes"><span>{notes.join(' ')}</span></Banner> : null}
        {err ? <Banner tone="red" data-testid="slip-error"><span>{err}</span></Banner> : null}
        {paying ? (
          <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2" data-testid="pay-form">
            {loanVar && !(loanTaken > 0) ? <Banner tone="amber" role="status" className="sm:col-span-2" data-testid="pay-loan-none"><span>No loan installment was entered: nothing will be taken from the loan.</span></Banner> : null}
            <Field id="pf-on" label="Paid on"><Input id="pf-on" type="date" max={ps.today} value={form.paidOn} onChange={(e) => setForm({ ...form, paidOn: e.target.value })} /></Field>
            <Field id="pf-by" label="Handed over by"><Input id="pf-by" type="text" maxLength={60} placeholder="Name" value={form.by} onChange={(e) => setForm({ ...form, by: e.target.value })} /></Field>
            {unchecked ? <Banner tone="amber" role="status" className="sm:col-span-2" data-testid="nocheck-note"><span>This slip has not been checked by Afnan or Ammar.</span></Banner> : null}
            {unchecked ? <Field id="pf-why" label="Reason for paying without a check" className="sm:col-span-2"><Textarea id="pf-why" rows={2} maxLength={200} placeholder="Why is it paid now?" data-testid="nocheck-reason" value={form.why} onChange={(e) => setForm({ ...form, why: e.target.value })} /></Field> : null}
            <div className="flex gap-2 sm:col-span-2"><Button data-act="paynow" disabled={ps.busy || off || (unchecked && !payNoCheckReason(form.why))} title={offTip} onClick={() => void act(ps.pay(curId, { paidOn: form.paidOn, handedOverBy: form.by, ...(unchecked ? { paidWithoutCheckReason: form.why } : {}) }))}>Pay now</Button><Button variant="outline" data-act="paycancel" onClick={() => setPaying(false)}>Cancel</Button></div>
          </div>
        ) : null}
        {ps.canView && (state === 'draft' || state === 'approved') ? <DraftBar slipId={curId} empId={String(s.employeeId)} periodStart={String(s.periodStart)} input={slipInput} blockedWhy={capBlocked} onApprove={() => void approve()} onSaved={savedAs} onRefresh={() => void loadPreview()} /> : null}
      </div>
    </Dialog>
  )
}
