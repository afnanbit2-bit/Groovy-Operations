// Loans, worker side (components/LoansSelf.vue). Two tabs. "My loan": the person's own loans, read only, or, until a loan exists, the latest answer from HR. "Ask for a loan": a reason and an
// optional wish; HR decides the amount and the months. One request waits at a time: while one is with HR the form is replaced by a plain card. A running loan does not block asking.
// No limit, grade or offer is ever shown. Everything comes from the store's own-records plan (loadMine, loadMyRequests, sendRequest); no rule lives here.
import { useEffect, useState } from 'react'
import { REPLY_TIME, loanCardView, rupees } from '@hrm/logic/workerRequests'
import { useLoansStore, type LoanRow } from '@hrm/stores/loans'
import { Button } from '@kit/components/ui/button'
import { Card } from '@kit/components/ui/card'
import { cn } from '@kit/lib/utils'
import { REFUSED_TEXT, useSendRefused } from '~/lib/sendRefused'
import { Banner } from '~/ui/Banner'
import { Empty } from '~/ui/Empty'
import { Loading } from '~/ui/Loading'
import { Pill } from '~/ui/Pill'
import { useLive } from '~/ui/hooks'
import { AskForm, HowList, Line, RequestCard, type AskState } from './WorkerRequest'
import { Muted } from './parts'

// worker wording; Studio colours (green active, yellow waiting, grey completed and paused)
const THEME: Record<string, [string, string]> = { active: ['Active', 'green'], completed: ['Completed', 'gray'], paused: ['Paused', 'gray'] }
const NONE: AskState = { reason: '', wish: '' }

export function LoansSelf() {
  const ls = useLive(useLoansStore, (s) => [s.myStatus, s.myRows, s.reqStatus, s.myReqs, s.waitingMine])
  const [tab, setTab] = useState<'my' | 'ask'>('my')
  const [form, setForm] = useState(NONE)
  const [bad, setBad] = useState(NONE)
  const [err, setErr] = useState('')
  const [sending, setSending] = useState(false)
  const [refused, noteRefusal] = useSendRefused('loan')
  const [sentId, setSentId] = useState<string | null>(null)
  useEffect(() => { void Promise.all([ls.loadMine(), ls.loadMyRequests()]) }, [ls])

  const rows = ls.myRows.filter((l) => l.status !== 'pending' && l.status !== 'rejected')
  const left = (l: LoanRow) => ls.left(l)
  const monthsLeft = (l: LoanRow) => ((l.monthlyDeduction || 0) > 0 && l.status !== 'completed' ? Math.ceil(left(l) / (l.monthlyDeduction as number)) : 0)
  const running = rows.some((l) => l.status === 'active' || l.status === 'paused')
  const cards = ls.myReqs.map((r) => ({ r, v: loanCardView(r, r._id === sentId) }))
  const latest = cards[0]
  const failed = (s: string) => s === 'denied' || s === 'error'
  // the loans and the requests are two reads: a refused request list never hides a loan that did load, and never lets the screen claim there is none
  const hidden = tab === 'my' ? failed(ls.myStatus) || (!rows.length && failed(ls.reqStatus)) : failed(ls.reqStatus)
  const loading = !sending && [ls.myStatus, ls.reqStatus].some((s) => s === 'idle' || s === 'loading')

  async function send() {
    if (sending) return
    setErr(''); setBad(NONE); setSending(true)
    const r = await ls.sendRequest({ reason: form.reason, wish: form.wish })
    setSending(false)
    noteRefusal(r)
    if (r.ok) { setSentId(r.id || ''); setForm(NONE) } else if (r.field) setBad({ ...NONE, [r.field]: r.message }); else setErr(r.message)
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-3.5" data-testid="loans-self">
      <div role="tablist" aria-label="Loan" className="flex gap-1 self-start rounded-lg bg-muted p-1 max-sm:self-stretch">
        {([['my', 'My loan', 'tab-my'], ['ask', 'Ask for a loan', 'tab-ask']] as const).map(([id, label, tid]) => (
          <button key={id} role="tab" type="button" aria-selected={tab === id} data-testid={tid} className={cn('min-h-10 rounded-md px-3.5 text-sm max-sm:flex-1', tab === id ? 'bg-primary font-semibold text-primary-foreground shadow-sm' : 'font-medium text-muted-foreground')} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      {loading ? <Loading label="Loading" /> : hidden ? (
        <Card data-testid="loans-denied"><Empty title={tab === 'my' ? 'Your loan cannot be shown right now' : 'Your loan requests cannot be shown right now'}>Try again in a moment. If it keeps happening, tell HR.</Empty></Card>
      ) : tab === 'my' ? (
        <div className="flex flex-col gap-3" data-testid="my-loans">
          {rows.map((l) => (
            <Card key={l._id} className="gap-2 p-4" data-loan={l._id}>
              <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-[17px]">{l.status === 'completed' ? 'Loan cleared' : 'Loan running'}</b><Pill tone={(THEME[l.status] || ['', 'gray'])[1]} data-testid="my-loan-status">{(THEME[l.status] || [l.status])[0]}</Pill></div>
              <Line k="Left to repay"><b data-testid="my-loan-left">{rupees(left(l))}</b></Line>
              <Line k="Taken from your pay"><b data-testid="my-loan-monthly">{(l.monthlyDeduction || 0) > 0 ? rupees(l.monthlyDeduction || 0) + ' a month' : 'Not fixed yet'}{monthsLeft(l) ? `, ${monthsLeft(l)} ${monthsLeft(l) === 1 ? 'month' : 'months'} left` : ''}</b></Line>
            </Card>
          ))}
          {!rows.length && latest ? <RequestCard view={latest.v} reason={latest.r.reason} statusId="my-loan-status" data-testid="my-loan-request" /> : null}
          {!rows.length && !latest
            ? <Card data-testid="my-loan-none"><Empty title="No loan">You have no loan right now.<span className="mt-2 block"><Button data-testid="empty-ask" onClick={() => setTab('ask')}>Ask HR for a loan</Button></span></Empty></Card>
            : <Card className="gap-1 p-4"><b className="text-sm">Ask for another loan</b><p className="m-0 text-sm text-muted-foreground">Open the Ask for a loan tab when you need one. HR decides every time.</p></Card>}
        </div>
      ) : (
        <div className="grid items-start gap-6 [grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr))]">
          <div className="flex flex-col gap-3">
            {sentId !== null ? <Banner tone="gray" role="status" data-testid="loan-sent-note"><span>Request sent to HR. You will see the answer here.</span></Banner> : null}
            {ls.waitingMine ? (
              <Card role="status" data-testid="loan-pending" className="gap-1.5 p-4"><b className="text-sm">Your request is with HR</b>
                <Muted className="text-sm">{sentId !== null ? 'HR decides the amount and the months. You cannot send a second loan request while this one is waiting.' : 'You already have a loan request waiting, so the form is closed. HR decides the amount and the months. You will see the answer here.'}</Muted></Card>
            ) : (
              <Card aria-label="Ask for a loan" data-testid="loan-apply" className="gap-3.5 p-4">
                <b className="text-sm">Ask HR for a loan</b>
                <HowList steps={['Tell HR why you need the loan.', <><b>HR decides the amount and the number of months.</b> A fixed amount is then taken from your pay each month.</>, `You will see the answer here. A loan usually takes ${REPLY_TIME}.`]} />
                {running ? <Banner tone="amber" data-testid="loan-running-note"><span>You have a loan running. You can still ask. HR will tell you if a second one is possible.</span></Banner> : null}
                <AskForm ids={{ reason: 'ls-why', wish: 'ls-amt', test: 'loan' }} form={form} setForm={setForm} bad={bad} err={err} busy={sending} refused={refused ? REFUSED_TEXT.loan : ''} wishExample="For example 40,000"
                  wishHint="This is only a wish. HR decides the amount and the months, and may decide differently." foot="Sending a request does not approve it." onSend={() => void send()} />
              </Card>
            )}
          </div>
          <div className="flex flex-col gap-3">
            <h3 className="mt-1 text-sm font-semibold">My loan requests</h3>
            {cards.map((c) => <RequestCard key={c.r._id} view={c.v} reason={c.r.reason} statusId="req-status" data-req={c.r._id} />)}
            {!cards.length ? <div data-testid="req-empty"><Empty title="Nothing sent yet">When you send a request, you will see where it stands here.</Empty></div> : null}
          </div>
        </div>
      )}
    </div>
  )
}
