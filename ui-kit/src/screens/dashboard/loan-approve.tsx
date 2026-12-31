import { useRef, useState } from 'react'
import { Check, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { approveBody, approveConfirmText, approveOutcome, attemptIds, APPROVE_TEXT } from '@/logic/dashboard.js'
import { useDash } from './parts'
import type { Ext } from './types'

type Item = NonNullable<Ext['requestItems']>[number]
type Stage = 'idle' | 'confirm' | 'sending' | 'ok' | 'off' | 'decided' | 'denied' | 'other' | 'retry'

/**
 * The loan Approve button, drawn only for a row that carries `approve` and only while the page's switch is on (see Requests in hr.tsx).
 * One tap on Approve asks "Approve PKR x for name?", the second tap sends. The request id is made once per attempt and reused on a retry
 * (src/logic/dashboard.js attemptIds). Every answer becomes one short message; anything but a success leaves the Review button.
 * The server decides everything again: this is a convenience, not a gate.
 */
export function LoanApprove({ item }: { item: Item }) {
  const { onAction, loan } = useDash()
  const [stage, setStage] = useState<Stage>('idle')
  const ids = useRef(attemptIds())
  const busy = useRef(false)   // a second tap while the request is out does nothing (the button is disabled too)
  const review = <Button size="sm" variant="outline" data-testid="item-review" onClick={() => onAction({ kind: 'review', what: 'loans' })}>Review</Button>

  async function send() {
    if (busy.current || !loan.send || !item.approve) return
    busy.current = true
    setStage('sending')
    const key = item.id
    let res: { status: number | null; body: unknown } = { status: null, body: null }
    try { res = await loan.send(approveBody(item.approve, ids.current.get(key))) } catch { res = { status: null, body: null } }
    const o = approveOutcome(res.status, res.body)
    if (o.final) ids.current.done(key)
    busy.current = false
    setStage(o.kind as Stage)
    if (o.kind === 'ok' && loan.refresh) { const r = loan.refresh; setTimeout(r, 1500) }
  }

  if (stage === 'ok') return <span className="flex items-center gap-1.5 text-sm font-medium text-success-soft-foreground" role="status" data-testid="approve-result" data-kind="ok"><Check aria-hidden className="size-4" />{APPROVE_TEXT.ok}</span>
  if (stage === 'confirm' || stage === 'sending' || stage === 'retry') {
    return (
      <div className="flex min-w-0 flex-col gap-2" data-testid="approve-confirm">
        <div className="text-sm font-medium" role="status">{stage === 'retry' ? APPROVE_TEXT.retry : approveConfirmText(item)}</div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={stage === 'sending'} aria-busy={stage === 'sending'} data-testid="approve-confirm-btn" onClick={send}>{stage === 'sending' ? <Loader2 aria-hidden className="animate-spin" /> : <Check aria-hidden />}{stage === 'sending' ? 'Sending' : stage === 'retry' ? 'Try again' : 'Confirm'}</Button>
          <Button size="sm" variant="ghost" disabled={stage === 'sending'} onClick={() => setStage('idle')}>Cancel</Button>
        </div>
      </div>
    )
  }
  if (stage === 'off' || stage === 'decided' || stage === 'denied' || stage === 'other') {
    return (
      <div className="flex min-w-0 flex-col gap-2" data-testid="approve-result" data-kind={stage}>
        <div className="text-sm text-muted-foreground" role="status">{APPROVE_TEXT[stage]}</div>
        <div className="flex flex-wrap gap-2">{stage === 'decided' && loan.refresh ? <Button size="sm" variant="outline" onClick={loan.refresh}>Refresh</Button> : null}{review}</div>
      </div>
    )
  }
  return <div className="flex flex-wrap gap-2"><Button size="sm" data-testid="approve-btn" onClick={() => setStage('confirm')}><Check aria-hidden />Approve</Button>{review}</div>
}
