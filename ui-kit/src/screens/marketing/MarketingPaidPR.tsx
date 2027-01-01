import { useState } from 'react'
import { Plus, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { StatusChip } from '@/components/StatusChip'
import { MKT_PR_TABS, mktFilteredPaidPRs, paidPrStats, pkr, whenLabel } from '@/logic/marketing'
import { Gated, Tile, Tiles } from './parts/common'

// Paid PR Approvals. VIEW ONLY: approve, reject and the payment log all live in the one old window each request opens.
export default function MarketingPaidPR({ vm, actions }: { vm: Record<string, any>; actions: Record<string, (...a: any[]) => any> }) {
  const [flt, setFlt] = useState<Record<string, any>>({ q: '', status: 'pending', ...(vm.filter || {}) })
  const set = (p: Record<string, any>) => { const n = { ...flt, ...p }; setFlt(n); actions.saveFilter(n) }
  return (
    <Gated vm={vm as any} actions={actions as any} title="Paid PR Approvals">
      {(() => {
        const all = vm.requests || [], creators = vm.creators || [], now = vm.now
        const st = paidPrStats(all, now)
        const rows = mktFilteredPaidPRs(all, creators, flt)
        const cById = new Map<string, any>(creators.map((c: any) => [c.id, c]))
        const canApprove = !!vm.access?.canApprove
        return (
          <div className="space-y-4">
            <Tiles cols={4}>
              <Tile label="Waiting for a decision" value={String(st.pendingCount)} sub={pkr(st.pendingPkr)} bad={st.pendingCount > 0} />
              <Tile label={`Approved in ${st.monthName}`} value={pkr(st.approvedInMonthPkr)} />
              <Tile label="Approved, not paid" value={String(st.unpaidCount)} sub={pkr(st.unpaidPkr)} bad={st.unpaidCount > 0} />
              <Tile label="Rejected" value={String(st.rejectedCount)} />
            </Tiles>
            <Card>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Button onClick={() => actions.request()}><Plus /> New request</Button>
                  <div role="tablist" aria-label="Status" className="flex flex-wrap gap-1">
                    {MKT_PR_TABS.map((t: any) => <Button key={t[0]} role="tab" aria-selected={flt.status === t[0]} size="sm" variant={flt.status === t[0] ? 'default' : 'outline'} onClick={() => set({ status: t[0] })}>{t[1]} {(st.tabs as any)[t[0]]}</Button>)}
                  </div>
                  <div className="relative min-w-52 flex-1">
                    <Search aria-hidden className="text-muted-foreground absolute top-2.5 left-2.5 size-4" />
                    <Input type="search" aria-label="Search requests" className="pl-8" placeholder="Creator, handle or deliverable" value={flt.q} onChange={e => set({ q: e.target.value })} />
                  </div>
                </div>
                {!canApprove ? <p className="text-muted-foreground text-sm">Only the people named as approvers can approve or reject. You can open a request to read it.</p> : null}
                <ul className="divide-border divide-y">
                  {rows.length === 0 ? <li className="text-muted-foreground py-6 text-center text-sm">{all.length ? 'No request matches this tab.' : 'No Paid PR requests yet.'}</li> : null}
                  {rows.map((r: any) => {
                    const c = cById.get(r.creator_id) || {}
                    const paid = r.payment_status === 'paid'
                    return (
                      <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => actions.openPaidPR(r.id, r.creator_id)}>
                          <div className="font-medium">{c.name || c.ig_handle || 'Unknown creator'} <span className="text-muted-foreground font-normal">· {r.deliverable}</span></div>
                          <div className="text-muted-foreground text-xs">Asked by {r.requested_by} on {whenLabel(r.created_at)}{r.decided_at ? ` · decided by ${r.decided_by || '—'} on ${whenLabel(r.decided_at)}` : ''}</div>
                          {r.rationale ? <div className="text-muted-foreground mt-1 line-clamp-2 text-sm">{r.rationale}</div> : null}
                          {r.status === 'rejected' && r.rejection_reason ? <div className="text-sm">Rejected: {r.rejection_reason}</div> : null}
                        </button>
                        <div className="flex flex-col items-end gap-1">
                          <div className="font-semibold tabular-nums">{pkr(r.proposed_amount_pkr)}</div>
                          {r.status === 'pending' ? <StatusChip tone="pending" label="Waiting" /> : r.status === 'rejected' ? <StatusChip tone="uncleared" label="Rejected" /> : paid ? <StatusChip tone="cleared" label={`Paid${r.payment_method ? ' · ' + r.payment_method : ''}`} /> : <StatusChip tone="pending" label="Approved, not paid" />}
                          <div className="flex gap-1">
                            {r.status === 'pending' && canApprove ? <><Button size="sm" onClick={() => actions.approve(r.id)}>Approve</Button><Button size="sm" variant="outline" onClick={() => actions.reject(r.id)}>Reject</Button></> : null}
                            {r.status === 'approved' && !paid && canApprove ? <Button size="sm" onClick={() => actions.logPayment(r.id)}>Log payment</Button> : null}
                          </div>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </CardContent>
            </Card>
          </div>
        )
      })()}
    </Gated>
  )
}
