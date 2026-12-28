// The payroll draft bar (components/DraftBar.vue): Save draft, Recalculate and Approve for one person's slip, with the state in plain words. The logic is the portal's stores/payroll.ts over
// stores/payrollWriter.ts (saveDraft, recalculate, draftStatus and the stale check inside approve); this file only shows it. Owners save and recalculate; the payroll approver approves.
import { useEffect, useRef, useState } from 'react'
import { whyOff } from '@hrm/data/offReasons'
import { clock12, stamp } from '@hrm/logic/dates'
import { DRAFT_PART_WORDS, stampOf, type DraftPart } from '@hrm/logic/payrollDraft'
import { usePayrollStore } from '@hrm/stores/payroll'
import { OWNERS_ONLY_TEXT } from '@hrm/stores/payrollWriter'
import { Button } from '@kit/components/ui/button'
import { Banner } from '~/ui/Banner'
import { Pill } from '~/ui/Pill'
import { useLive } from '~/ui/hooks'
import { toast } from '~/ui/toast'
import { Muted } from './parts'

const SHORT: Record<DraftPart, string> = { attendance: 'attendance', policy: 'the pay policy', balances: 'balances', loans: 'loan records', carry: 'a carried shortfall', purchases: 'purchases' }
const upper = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
type Check = { stamped: boolean; stale: boolean; changed: DraftPart[] }

/** `input`: what the owner typed on the slip (a variable loan's installment, the cap override); Save draft and Recalculate carry it. `blockedWhy` stops Save draft, Recalculate and Approve (a ticked override with no reason). */
export function DraftBar({ slipId, empId, periodStart, input, blockedWhy, onSaved, onApprove, onRefresh }: { slipId: string; empId: string; periodStart: string; input?: Record<string, unknown>; blockedWhy?: string; onSaved: (id: string) => void; onApprove: () => void; onRefresh: () => void }) {
  const ps = useLive(usePayrollStore, (s) => [s.slips, s.busy, s.writeOn, s.canProcess])
  const slip = slipId ? ps.byId(slipId) : null
  const st: 'none' | 'draft' | 'approved' | 'paid' = !slip ? 'none' : slip.status === 'approved' ? 'approved' : slip.status === 'paid' || slip.paidOn ? 'paid' : 'draft'
  const locked = st === 'approved' || st === 'paid'
  const sp = stampOf(slip)
  const off = !ps.writeOn
  const offTip = blockedWhy || (ps.canProcess ? whyOff({ off }) : OWNERS_ONLY_TEXT)
  const [err, setErr] = useState('')
  const [check, setCheck] = useState<Check | null>(null)
  const [checking, setChecking] = useState(false)
  const [checkErr, setCheckErr] = useState('')
  const seq = useRef('')

  useEffect(() => {
    setCheck(null); setCheckErr('')
    if (st !== 'draft' || !slipId) return
    setChecking(true)
    seq.current = slipId
    const id = slipId
    void ps.draftStatus(id).then((r) => {
      if (id !== seq.current) return
      setChecking(false)
      if (r.ok) setCheck({ stamped: r.stamped, stale: r.stale, changed: r.changed }); else setCheckErr(r.message)
    })
    return () => { seq.current = '' }
  }, [slipId, st, slip?.rev, slip?.updatedAt]) // eslint-disable-line react-hooks/exhaustive-deps

  const stale = !!check?.stale
  const changedShort = (check?.changed || []).map((k) => SHORT[k]).join(', ')
  const changedLong = (check?.changed || []).map((k) => DRAFT_PART_WORDS[k]).join('; ')
  /** A draft the portal stamped must be known to be current before Approve is offered; a draft made in the main app carries no stamp and is not judged here. */
  const mustVerify = st === 'draft' && !!sp
  const approveOff = ps.busy || !!blockedWhy || off || (st === 'none' ? !ps.canProcess : st !== 'draft') || (mustVerify && (checking || !check || stale))

  async function save() {
    setErr('')
    const r = await ps.saveDraft(empId, periodStart, slip ? Number(slip.rev) || 0 : undefined, input || {})
    if (!r.ok) { setErr(r.message); return }
    toast(`Draft saved ${clock12(r.slip.updatedAt || Date.now())}`)
    onSaved(r.id)
  }
  async function recalc() {
    setErr('')
    if (st === 'none') { onRefresh(); return }
    const r = await ps.recalculate(slipId, input || {})
    if (!r.ok) { setErr(r.message); return }
    toast(`Recalculated ${clock12(r.slip.updatedAt || Date.now())}`)
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3" data-testid="draft-bar" data-state={st}>
      <div className="flex flex-wrap items-center gap-2">
        {st === 'none' ? <Pill tone="gray" data-testid="draft-chip">Not saved yet</Pill>
          : st === 'draft' ? (
            <>
              <Pill tone="amber" data-testid="draft-chip">{sp ? `Draft saved ${clock12(sp.calculatedAt)}` : 'Draft made in GRVY Ops'}</Pill>
              {stale && sp ? <Pill tone="amber" data-testid="draft-stale-chip">{sp.recalculatedAt ? 'Recalculated' : 'Calculated'} {clock12(sp.recalculatedAt || sp.calculatedAt)}, {changedShort} changed since</Pill>
                : sp && sp.recalculatedAt && check ? <Pill tone="green" data-testid="draft-fresh-chip">Recalculated {clock12(sp.recalculatedAt)}</Pill> : null}
            </>
          ) : <Pill tone="green" data-testid="draft-chip">{st === 'paid' ? 'Paid and locked' : 'Approved and locked'}</Pill>}
        <span className="flex-1" />
        <Button size="sm" variant="outline" data-act="d-save" disabled={ps.busy || off || !ps.canProcess || locked || !!blockedWhy} title={offTip} onClick={() => void save()}>Save draft</Button>
        <Button size="sm" variant="outline" data-act="d-recalc" disabled={ps.busy || off || !ps.canProcess || (st !== 'draft' && st !== 'none') || !!blockedWhy} title={offTip} onClick={() => void recalc()}>Recalculate</Button>
        <Button size="sm" data-act="approve" disabled={approveOff} title={blockedWhy || (st === 'none' ? offTip : whyOff({ off }))} onClick={onApprove}>Approve</Button>
      </div>
      {stale ? <Banner tone="amber" role="status" data-testid="draft-stale"><span>{upper(changedLong)} changed after the draft was calculated. {ps.canProcess ? 'Press Recalculate before you approve.' : 'An owner needs to recalculate it before it can be approved.'}</span></Banner> : null}
      {checkErr ? <Banner tone="red" data-testid="draft-check-error"><span>{checkErr}</span></Banner> : null}
      {err ? <Banner tone="red" data-testid="draft-error"><span>{err}</span></Banner> : null}
      {st === 'none' ? <Muted className="text-[12.5px]" data-testid="draft-note">Calculated just now and not saved. {ps.canProcess ? 'Approve saves it as a draft and approves it in one step.' : 'An owner saves and approves it.'}</Muted>
        : st === 'draft' && check && !check.stamped ? <Muted className="text-[12.5px]" data-testid="draft-unstamped">This draft was made in GRVY Ops, so the portal cannot tell whether anything changed since. Recalculate it here if you are unsure.</Muted>
        : locked ? <Muted className="text-[12.5px]" data-testid="draft-locked">{st === 'paid' ? 'Paid. It cannot be changed.' : `Locked${slip?.approvedAt ? ' on ' + stamp(slip.approvedAt) : ''}${slip?.approvedByName ? ' by ' + slip.approvedByName : ''}. To change it, Unapprove it first; only a draft is recalculated.`}</Muted> : null}
      {!ps.canProcess && !locked ? <Muted className="text-[12.5px]" data-testid="draft-owners-only">{OWNERS_ONLY_TEXT}</Muted> : null}
    </div>
  )
}
