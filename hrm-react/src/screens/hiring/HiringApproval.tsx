// The approval step of a hiring request (components/HiringDetail.vue): a new request needs a yes from both owners. Each owner answers their own row; a decline needs a reason and closes the
// request for good; the person who filed it can edit or withdraw while it waits. The rules, the slots and the wording of the pills are the portal's (logic/recruitment.ts, stores/recruitment.ts).
import { useState } from 'react'
import * as R from '@hrm/logic/recruitment'
import { useRecruitmentStore } from '@hrm/stores/recruitment'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Pill } from '~/ui/Pill'
import { useAll } from '~/ui/live'
import { toast } from '~/ui/toast'
import { ErrLine, Muted } from '../money/parts'

type Done = { ok: boolean; message: string }

export function HiringApproval({ o, onEdit, onRefile }: { o: R.OpeningDoc; onEdit: (o: R.OpeningDoc) => void; onRefile: (o: R.OpeningDoc) => void }) {
  const rs = useAll(useRecruitmentStore)
  const id = o._id!
  const [declining, setDeclining] = useState(false)
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const [withdrawing, setWithdrawing] = useState(false)
  const [working, setWorking] = useState(false)
  const pending = R.isPending(o)
  const canAnswer = pending && rs.isOwner && rs.writeOn && !!rs.mySlot
  const isFiler = o.createdBy === rs.me
  const canEdit = pending && rs.writeOn && (isFiler || rs.isOwner)
  const off = working || rs.pendingIds.has(id)
  const card = R.apprPill(o) || { t: 'Approved', c: 'green' }
  const answer = (login: string) => R.apprOf(o)[login]
  const state = (login: string): R.Pill => { const v = answer(login)?.v; return v === 'yes' ? { t: 'Yes', c: 'green' } : v === 'no' ? { t: 'No', c: 'red' } : { t: 'Waiting', c: 'gray' } }
  const text = (login: string) => {
    const a = answer(login)
    if (a?.v === 'yes') return `Said yes, ${R.stampText(Date.parse(a.at), false)}`
    if (a?.v === 'no') return `Declined, ${R.stampText(Date.parse(a.at), false)}. "${a.reason || ''}"`
    return pending && login === rs.mySlot ? 'Your decision' : 'Not answered yet'
  }
  const stop = () => { setDeclining(false); setReason(''); setErr('') }
  async function run(p: Promise<Done>) { setWorking(true); const r = await p; setWorking(false); toast(r.message); return r.ok }
  async function decline() {
    const why = reason.trim()
    if (!why) return setErr('Write the reason for declining.')
    if (why.length > R.LIMITS.reason) return setErr(`Keep the reason under ${R.LIMITS.reason} characters.`)
    if (await run(rs.decline(id, o.rev, reason))) stop()
  }

  return (
    <>
      {!R.isLegacy(o) ? (
        <Card data-testid="hr-approval">
          <CardHeader className="flex flex-row items-center justify-between"><CardTitle>Approval</CardTitle><Pill tone={card.c} data-testid="hr-appr-pill">{card.t}</Pill></CardHeader>
          <CardContent className="flex flex-col gap-3">
            {R.APPR_LOGINS.map((l) => (
              <div key={l} data-appr={l} className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 text-sm">
                <div className="min-w-0"><b>{R.ownerNameOf(l)} (owner)</b><small className="block text-xs text-muted-foreground [overflow-wrap:anywhere]" data-testid={'appr-text-' + l}>{text(l)}</small></div>
                <div className="flex flex-wrap items-center gap-2">
                  <Pill tone={state(l).c} data-testid={'appr-state-' + l}>{state(l).t}</Pill>
                  {canAnswer && l === rs.mySlot && !declining ? (
                    <>
                      {answer(l)?.v !== 'yes' ? <Button size="sm" data-testid="appr-yes" disabled={off} onClick={() => void run(rs.approve(id, o.rev))}>Approve</Button> : null}
                      <Button size="sm" variant="outline" data-testid="appr-no" disabled={off} onClick={() => setDeclining(true)}>Decline</Button>
                    </>
                  ) : null}
                </div>
              </div>
            ))}
            {declining && canAnswer ? (
              <div className="flex flex-wrap items-center gap-2">
                <Input className="min-w-48 flex-1" maxLength={200} placeholder="Why are you declining? (required)" aria-label="Reason for declining" data-testid="appr-reason" value={reason} onChange={(e) => { setReason(e.target.value); setErr('') }} />
                <Button size="sm" variant="destructive" data-testid="appr-no-confirm" disabled={working} onClick={() => void decline()}>Decline request</Button>
                <Button size="sm" variant="outline" onClick={stop}>Cancel</Button>
              </div>
            ) : null}
            <ErrLine tid="appr-reason-err">{err}</ErrLine>
            {canAnswer && !declining ? <Muted>A reason is required if you decline. The requester sees it.</Muted> : null}
            {R.isDeclined(o) ? <Muted data-testid="appr-closed">Closed for good. {R.declineReason(o) === 'Withdrawn by requester' ? 'Withdrawn by requester. ' : ''}To try again, file a new request.</Muted> : null}
            {R.isDeclined(o) && rs.isStaff && rs.writeOn ? <div><Button size="sm" variant="outline" data-testid="refile" onClick={() => onRefile(o)}>File a new request from this one</Button></div> : null}
            {canEdit ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" data-testid="edit-request" disabled={off} onClick={() => onEdit(o)}>Edit request</Button>
                {!isFiler ? null : !withdrawing ? <Button size="sm" variant="outline" data-testid="withdraw" disabled={off} onClick={() => setWithdrawing(true)}>Withdraw</Button> : (
                  <span className="flex flex-wrap items-center gap-2 text-sm">Withdraw this request?<Button size="sm" variant="destructive" data-testid="withdraw-yes" disabled={working} onClick={() => void run(rs.withdraw(id, o.rev)).then(() => setWithdrawing(false))}>Withdraw</Button><Button size="sm" variant="outline" onClick={() => setWithdrawing(false)}>Keep</Button></span>
                )}
              </div>
            ) : null}
            {canEdit ? <Muted>Changing the role, department, openings, grade, salary or needed-by date clears both yeses.</Muted> : null}
          </CardContent>
        </Card>
      ) : null}
      {o.apprHist?.length ? (
        <Card data-testid="hr-history"><CardHeader><CardTitle>History</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-1.5 text-sm">{o.apprHist.map((h, i) => <div key={i}>{R.stampText(h.at, false)}, {h.t}</div>)}</CardContent></Card>
      ) : null}
    </>
  )
}
