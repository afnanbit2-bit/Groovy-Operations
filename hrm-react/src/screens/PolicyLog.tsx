// Policy change log (views/PolicyLog.vue): every change with who made it, when, the old and new value, the reason and how many active people it touched. Owners and managers read it.
// Divergence from Vue (a Vue bug, fixed here): Vue prints JSON.stringify of the old and new value, so the loan table and the holiday list come out as raw JSON and run off the table edge.
// Here the Change column is a readable summary (lib/policyLog.ts) that wraps inside the cell.
import { useEffect } from 'react'
import { useDefsStore } from '@hrm/stores/policy'
import { karachiWhen } from '@hrm/logic/format'
import { Card, CardContent } from '@kit/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@kit/components/ui/table'
import { logChange } from '~/lib/policyLog'
import { Banner } from '~/ui/Banner'
import { NeedsRules } from '~/ui/Empty'
import { Loading } from '~/ui/Loading'
import { useAll } from '~/ui/live'

export function PolicyLog() {
  const ps = useAll(useDefsStore)
  useEffect(() => { void ps.load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  if (!ps.isStaff) return <div className="mx-auto max-w-5xl" data-testid="policylog-denied"><NeedsRules title="Owners and managers only." text="The change log is for owners and managers." /></div>
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-3" data-testid="policy-log">
      <div><h2 className="m-0 text-lg font-semibold">Recent Policy Changes</h2><span className="text-sm text-muted-foreground">Every change is logged with who made it and who it touched.</span></div>
      {ps.status === 'idle' || ps.status === 'loading' ? <Loading label="Loading the log" />
        : ps.status === 'denied' ? <NeedsRules title="This login cannot read the log" text="Nothing was loaded." />
        : ps.status === 'error' ? <Banner tone="red">Could not load the log. Check your connection and try again.</Banner>
        : (
          <Card><CardContent>
            <ul className="m-0 flex list-none flex-col gap-3 p-0 sm:hidden" data-testid="log-cards">
              {ps.log.map((l) => <li key={l._id} className="flex flex-col gap-0.5 border-b pb-3 text-sm last:border-b-0"><b>{l.policyKey}</b><span className="text-xs text-muted-foreground">{karachiWhen(l.changedAt, true)}</span><span className="break-words">{logChange(l)}</span><span className="break-words text-muted-foreground">{l.reason}</span></li>)}
              {!ps.log.length ? <li className="text-sm text-muted-foreground">No changes yet.</li> : null}
            </ul>
            <div className="overflow-x-auto max-sm:hidden"><Table className="min-w-[640px]" data-testid="log-table">
              <TableHeader><TableRow><TableHead>When</TableHead><TableHead>Policy</TableHead><TableHead>Change</TableHead><TableHead>Reason</TableHead><TableHead>By</TableHead><TableHead className="text-right">People</TableHead></TableRow></TableHeader>
              <TableBody>
                {ps.log.map((l) => <TableRow key={l._id}><TableCell>{karachiWhen(l.changedAt, true)}</TableCell><TableCell>{l.policyKey}</TableCell><TableCell className="max-w-[26rem] whitespace-normal break-words">{logChange(l)}</TableCell><TableCell className="max-w-[16rem] whitespace-normal break-words">{l.reason}</TableCell><TableCell>{l.changedBy}</TableCell><TableCell className="text-right">{l.affectedEmployees}</TableCell></TableRow>)}
                {!ps.log.length ? <TableRow><TableCell colSpan={6} className="text-muted-foreground">No changes yet.</TableCell></TableRow> : null}
              </TableBody>
            </Table></div>
          </CardContent></Card>
        )}
    </div>
  )
}
