// My loan, worker side (components/LoansSelf.vue). Two tabs: "My loan" (the person's own loans, read only) and "Apply for loan": ONE figure ("You can ask for Rs X"), the months to pay it back over,
// what comes off the pay each month, a reason and Send. A worker never sets an amount or terms and never sees limits or why nothing is on offer. Everything comes from the store's own-records
// plan (loadMine, loadOffer, requestMine, cancelMine); no rule lives here. Worker copy says HR, never a name.
import { useEffect, useState } from 'react'
import { PLN_REASON_MAX } from '@hrm/logic/loans'
import { REASON_MIN, reasonOk } from '@hrm/logic/loanOffer'
import { loanMonths, useLoansStore, type LoanRow } from '@hrm/stores/loans'
import { Button } from '@kit/components/ui/button'
import { Card } from '@kit/components/ui/card'
import { Textarea } from '@kit/components/ui/textarea'
import { cn } from '@kit/lib/utils'
import { REFUSED_TEXT, useSendRefused } from '~/lib/sendRefused'
import { Banner } from '~/ui/Banner'
import { Empty, NeedsRules } from '~/ui/Empty'
import { Field } from '~/ui/Field'
import { Loading } from '~/ui/Loading'
import { Pill } from '~/ui/Pill'
import { useLive } from '~/ui/hooks'
import { ErrLine, KV, Kick } from './parts'

const rs = (n: number) => 'Rs ' + Math.round(n).toLocaleString('en-US')
// worker wording; Studio colours (green active, yellow waiting, grey completed and paused, red not approved)
const THEME: Record<string, [string, string]> = { active: ['Active', 'green'], pending: ['Waiting for approval', 'amber'], completed: ['Completed', 'gray'], paused: ['Paused', 'gray'], rejected: ['Not approved', 'red'] }

export function LoansSelf() {
  const ls = useLive(useLoansStore, (s) => [s.myStatus, s.myRows, s.offerStatus, s.offer, s.myRequest, s.rows])
  const [tab, setTab] = useState<'my' | 'apply'>('my')
  const [months, setMonths] = useState(0)
  const [reason, setReason] = useState('')
  const [sending, setSending] = useState(false)
  const [err, setErr] = useState('')
  const [sent, setSent] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [refused, noteRefusal] = useSendRefused('loan')
  useEffect(() => { void Promise.all([ls.loadMine(), ls.loadOffer()]) }, [ls])

  const offer = ls.offer
  const req = ls.myRequest
  const waiting = req && req.status === 'pending' ? req : null
  const notApproved = req && req.status === 'rejected' ? req : null
  const rows = ls.myRows
  const cut = months ? ls.monthlyCut(months) : null
  const ready = reasonOk(reason)
  const loadingOffer = ls.offerStatus === 'idle' || ls.offerStatus === 'loading'
  const left = (l: LoanRow) => ls.left(l)
  const monthsLeft = (l: LoanRow) => ((l.monthlyDeduction || 0) > 0 && l.status !== 'completed' && l.status !== 'pending' && l.status !== 'rejected' ? Math.ceil(left(l) / (l.monthlyDeduction as number)) : null)
  // the start: 6 months when it is on offer, else the nearest month that is
  useEffect(() => { if (offer && !offer.months.includes(months)) setMonths(offer.months.reduce((a: number, b: number) => (Math.abs(b - 6) < Math.abs(a - 6) ? b : a), offer.months[0])) }, [offer, months])

  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (sending || !offer || !ready) return
    setErr(''); setSending(true)
    const r = await ls.requestMine({ months, reason })
    setSending(false)
    noteRefusal(r)
    if (r.ok) { setSent(true); setReason('') } else setErr(r.message)
  }
  async function cancel() {
    if (cancelling) return
    setErr(''); setCancelling(true)
    const r = await ls.cancelMine()
    setCancelling(false)
    if (r.ok) setSent(false); else setErr(r.message)
  }

  return (
    <div className="mx-auto flex max-w-[760px] flex-col gap-3.5" data-testid="loans-self">
      <div role="tablist" aria-label="Loan" className="flex gap-1 self-start rounded-lg bg-muted p-1 max-sm:self-stretch">
        {([['my', 'My loan', 'tab-my'], ['apply', 'Apply for loan', 'tab-apply']] as const).map(([id, label, tid]) => (
          <button key={id} role="tab" type="button" aria-selected={tab === id} data-testid={tid} className={cn('min-h-10 rounded-md px-3.5 text-sm max-sm:flex-1', tab === id ? 'bg-primary font-semibold text-primary-foreground shadow-sm' : 'font-medium text-muted-foreground')} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      {tab === 'my' ? (
        ls.myStatus === 'idle' || ls.myStatus === 'loading' ? <Loading label="Loading your loan" />
          : ls.myStatus === 'denied' ? <NeedsRules title="Your loan cannot be shown here yet" text="Loans for your own login need a rules update first. Ask HR where your loan stands." />
          : ls.myStatus === 'error' ? <Banner tone="red"><span>Could not load your loan. Check your connection and try again.</span></Banner>
          : (
            <>
              {sent && waiting ? <Banner tone="gray" role="status" data-testid="loan-sent-note"><span><b>Your loan request is with HR.</b> HR will review it.</span></Banner> : null}
              <div className="flex flex-col gap-3" data-testid="my-loans">
                {waiting ? (
                  <Card className="gap-2 p-4" data-testid="my-loan-request">
                    <div className="flex items-center justify-between gap-2"><b>Loan request</b><Pill tone="amber" data-testid="my-loan-status">Waiting for approval</Pill></div>
                    <div><Kick>REQUESTED</Kick><div className="text-xl font-semibold tabular-nums">{rs(waiting.totalAmount || 0)}</div></div>
                    <div className="grid grid-cols-2 gap-2"><KV k="Monthly deduction"><span>{rs(waiting.monthlyDeduction || 0)}</span></KV><KV k="Months"><span>{waiting.totalMonths || '-'}</span></KV></div>
                  </Card>
                ) : null}
                {rows.map((l) => (
                  <Card key={l._id} className="gap-2 p-4" data-loan={l._id}>
                    <div className="flex items-center justify-between gap-2"><b>Loan</b><Pill tone={(THEME[l.status] || ['', 'gray'])[1]} data-testid="my-loan-status">{(THEME[l.status] || [l.status])[0]}</Pill></div>
                    <div><Kick>{l.status === 'pending' ? 'REQUESTED' : 'REMAINING'}</Kick><div className="text-xl font-semibold tabular-nums" data-testid="my-loan-left">{rs(l.status === 'pending' ? l.totalAmount || 0 : left(l))}</div></div>
                    <div className="grid grid-cols-2 gap-2">
                      <KV k="Monthly deduction"><span data-testid="my-loan-monthly">{(l.monthlyDeduction || 0) > 0 ? rs(l.monthlyDeduction || 0) : 'Not fixed'}</span></KV>
                      <KV k="Months left"><span data-testid="my-loan-months">{monthsLeft(l) ?? '-'}</span></KV>
                      <KV k="Paid so far"><span>{(l.paymentHistory || []).length}{loanMonths(l) ? ` of ${loanMonths(l)}` : ''} months</span></KV>
                      <KV k="Ends"><span>{l.endMonth || '-'}</span></KV>
                    </div>
                  </Card>
                ))}
                {!rows.length && !waiting ? <Card><Empty title="No loan">You have no loan right now.<span className="mt-2 block"><Button data-testid="empty-apply" onClick={() => setTab('apply')}>Apply for loan</Button></span></Empty></Card> : null}
              </div>
            </>
          )
      ) : loadingOffer ? <Loading label="Loading" />
        : waiting ? (
          <Card role="status" data-testid="loan-pending" className="items-start gap-2 p-4">
            <b className="text-[15px]">{sent ? 'Request sent.' : 'Your request is waiting.'}</b>
            <span className="text-sm text-muted-foreground">HR will review it.</span>
            <div className="w-full rounded-lg bg-muted p-3 text-sm" data-testid="loan-pending-summary">{rs(waiting.principal || 0)} over {waiting.totalMonths} {waiting.totalMonths === 1 ? 'month' : 'months'}, {rs(waiting.monthlyDeduction || 0)} a month.</div>
            <ErrLine tid="loan-err">{err}</ErrLine>
            <div className="flex flex-wrap gap-2"><Button variant="outline" data-testid="back-my" onClick={() => setTab('my')}>Back to My loan</Button><Button variant="outline" disabled={cancelling} data-testid="loan-cancel" onClick={() => void cancel()}>Cancel request</Button></div>
          </Card>
        ) : !offer ? (
          <Card role="status" data-testid="loan-none"><Empty title="No loan available right now" /></Card>
        ) : (
          <Card aria-label="Apply for loan" data-testid="loan-apply" className="p-4">
            <form className="flex flex-col gap-3.5" onSubmit={send}>
              {refused ? <Banner tone="amber" role="alert" data-testid="send-refused"><span>{REFUSED_TEXT.loan}</span></Banner> : null}
              {notApproved ? <Banner tone="amber" data-testid="loan-not-approved"><span><b>Your last request was not approved.</b>{notApproved.rejectReason ? ' ' + notApproved.rejectReason : ''}</span></Banner> : null}
              <div><Kick>You can ask for</Kick><div className="text-[26px] leading-tight font-semibold tabular-nums" data-testid="loan-offer">{rs(offer.amount)}</div></div>
              <div className="flex flex-col gap-1.5">
                <span id="ls-ml" className="text-[11px] font-bold tracking-widest text-muted-foreground uppercase">Pay it back over</span>
                <div role="group" aria-labelledby="ls-ml" data-testid="loan-months" className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {offer.months.map((m: number) => (
                    <button key={m} type="button" data-m={m} aria-pressed={months === m} className={cn('flex min-h-[52px] flex-col items-center justify-center rounded-lg border p-1 text-[13px] font-semibold', months === m ? 'border-primary bg-primary text-primary-foreground' : 'bg-background')} onClick={() => setMonths(m)}>
                      {m} {m === 1 ? 'month' : 'months'}<small className={cn('text-[11.5px] font-normal', months === m ? 'opacity-75' : 'text-muted-foreground')}>{ls.monthlyCut(m) != null ? rs(ls.monthlyCut(m) as number) : ''}</small>
                    </button>
                  ))}
                </div>
              </div>
              {cut != null ? <div className="rounded-lg bg-muted p-3 text-sm" aria-live="polite" data-testid="loan-preview"><b>{rs(cut)}</b> comes off your pay each month for {months} {months === 1 ? 'month' : 'months'}.</div> : null}
              <Field id="ls-why" label="Reason"><Textarea id="ls-why" rows={3} maxLength={PLN_REASON_MAX} placeholder={`A short reason (at least ${REASON_MIN} characters)`} data-testid="loan-reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
              <ErrLine tid="loan-err">{err}</ErrLine>
              <div className="flex flex-wrap items-center justify-between gap-2.5"><span className="min-w-0 flex-1 text-xs text-muted-foreground" data-testid="loan-need">{ready ? '' : `Write a short reason (at least ${REASON_MIN} characters).`}</span><Button type="submit" disabled={!ready || sending || refused} data-testid="loan-send">Send request</Button></div>
            </form>
          </Card>
        )}
    </div>
  )
}
