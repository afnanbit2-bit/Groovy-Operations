// The strip of loan requests workers sent, and the Decide dialog (views/Loans.vue). HR gives the amount and the months; the plan, the limits and every refusal come from the portal's store
// (decideWish, declineWish, preview). Declining needs a note, which the worker reads.
import { useState } from 'react'
import { NOTE_MAX, rupees, type LoanWish } from '@hrm/logic/workerRequests'
import { useLoansStore } from '@hrm/stores/loans'
import { Button } from '@kit/components/ui/button'
import { Card } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Textarea } from '@kit/components/ui/textarea'
import { Dialog } from '~/ui/Dialog'
import { Field } from '~/ui/Field'
import { Pill } from '~/ui/Pill'
import { useLive } from '~/ui/hooks'
import { toast } from '~/ui/toast'
import { RsInput } from './WorkerRequest'
import { ErrLine, Muted } from './parts'

const MONTHS = [3, 4, 5, 6, 9]
type Reason = { text: string }

/** Whole-number choices as a row of buttons (months of a loan, pay periods of an advance). */
export const NumberChips = ({ id, values, value, onChange }: { id: string; values: readonly number[]; value: number; onChange: (n: number) => void }) => (
  <div className="flex flex-wrap gap-2" role="group" aria-labelledby={id}>{values.map((n) => <Button key={n} type="button" size="sm" className="min-h-10 min-w-12" variant={n === value ? 'default' : 'outline'} aria-pressed={n === value} data-n={n} onClick={() => onChange(n)}>{n}</Button>)}</div>
)

export function WishStrip({ onDecide }: { onDecide: (w: LoanWish) => void }) {
  const ls = useLive(useLoansStore, (s) => [s.canDecide, s.wishStatus, s.wishes, s.busy])
  if (!ls.canDecide || ls.wishStatus !== 'ready' || !ls.wishes.length) return null
  return (
    <Card className="gap-0 p-0" data-testid="wish-strip">
      <div className="flex items-center justify-between gap-2 px-4 py-3"><b className="text-sm">Requests from workers</b><Pill tone="amber" data-testid="wish-count">{ls.wishes.length} waiting</Pill></div>
      {ls.wishes.map((w) => (
        <div key={w._id} data-wish={w._id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t px-4 py-2.5 text-sm">
          <b>{w.employeeName}</b><span className="min-w-0 flex-[1_1_12rem] text-muted-foreground [overflow-wrap:anywhere]">{w.reason}</span>
          <span className="tabular-nums">{w.wishAmount > 0 ? <>Wish <b>{rupees(w.wishAmount)}</b></> : 'No amount given'}</span>
          <Button size="sm" data-act="decide" disabled={ls.busy} onClick={() => onDecide(w)}>Decide</Button>
        </div>
      ))}
    </Card>
  )
}

export function DecideLoan({ id, onClose }: { id: string; onClose: () => void }) {
  const ls = useLive(useLoansStore, (s) => [s.wishRows, s.busy, s.isOwner, s.rows, s.pol])
  const w = ls.wishRows.find((r) => r._id === id)
  const [amount, setAmount] = useState(w && w.wishAmount > 0 ? String(w.wishAmount) : '')
  const [months, setMonths] = useState(6)
  const [note, setNote] = useState('')
  const [override, setOverride] = useState('')
  const [declining, setDeclining] = useState(false)
  const [err, setErr] = useState('')
  if (!w) return null
  const clean = amount.replace(/[\s,]/g, '')
  const n = Number(clean)
  const each = Number.isInteger(n) && n > 0 ? Math.ceil(n / months) : null
  const p = ls.preview(w.employeeId, clean, months)?.plan
  const soft = !!p && !p.problems.length && !!p.reasons.length
  const off = ls.busy || !!p?.problems.length || (ls.isOwner && soft && !override.trim())
  const words = (r: Reason[]) => r.map((x) => x.text).join(' ')
  async function run(pr: Promise<{ ok: boolean; message: string }>) {
    setErr('')
    const r = await pr
    if (r.ok) { toast(r.message); onClose() } else setErr(r.message)
  }
  return (
    <Dialog title={`Loan request, ${w.employeeName}`} onClose={onClose} footer={<>
      <Button variant="outline" data-testid="decide-decline" disabled={ls.busy} onClick={() => { if (declining) void run(ls.declineWish(id, note)); else { setErr(''); setDeclining(true) } }}>{declining ? 'Confirm decline' : 'Decline'}</Button>
      <Button data-testid="decide-go" disabled={off} onClick={() => void run(ls.decideWish(id, { amount, months, note, override }))}>Approve loan</Button>
    </>}>
      <div className="flex flex-col gap-3.5" data-testid="decide-form">
        <div className="rounded-lg bg-muted px-3 py-2 text-sm [overflow-wrap:anywhere]" data-testid="decide-reason"><small className="block text-xs text-muted-foreground">Their reason</small>{w.reason}<br /><span className="text-muted-foreground">{w.wishAmount > 0 ? `They asked for ${rupees(w.wishAmount)} (a wish)` : 'No amount given'}</span></div>
        <Field id="dc-amt" label="Amount to lend"><RsInput id="dc-amt" data-testid="decide-amount" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <div className="flex flex-col gap-1.5"><span id="dc-mo" className="text-sm font-medium">Months</span><NumberChips id="dc-mo" values={MONTHS} value={months} onChange={setMonths} /></div>
        {each ? (
          <div className="flex flex-col gap-1.5 rounded-lg border p-3 text-sm" data-testid="decide-preview">
            <div className="flex justify-between gap-2"><span>Each month</span><b>{rupees(each)} for {months} months</b></div>
            {p ? <div className="flex justify-between gap-2"><span>Total to repay</span><b>{p.total == null ? '-' : rupees(p.total)}</b></div> : null}
            {p ? <Muted data-testid="decide-staffinfo">Staff only: grade {p.grade || 'not set'}{p.limits?.ok ? `, most this grade can borrow ${rupees(p.limits.maxAmount)}` : ''}. {p.problems.length ? <b className="text-destructive">{words(p.problems)}</b> : p.reasons.length ? <b className="text-foreground">Not eligible: {words(p.reasons)}</b> : 'Eligible.'}</Muted> : null}
          </div>
        ) : null}
        {ls.isOwner && soft ? <Field id="dc-ov" label="Override reason (owners only, needed when not eligible)"><Input id="dc-ov" maxLength={300} data-testid="decide-override" value={override} onChange={(e) => setOverride(e.target.value)} /></Field> : null}
        <Field id="dc-note" label={declining ? 'Why is it not approved? (needed)' : 'Note for the worker (optional when approving)'}>
          {declining ? <Textarea id="dc-note" rows={3} maxLength={NOTE_MAX} placeholder="The worker will read this" aria-invalid={!!err} data-testid="decide-note" value={note} onChange={(e) => setNote(e.target.value)} />
            : <Input id="dc-note" maxLength={NOTE_MAX} placeholder="Shown to the worker on their Loans screen" data-testid="decide-note" value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </div>
      <ErrLine tid="dlg-error">{err}</ErrLine>
    </Dialog>
  )
}
