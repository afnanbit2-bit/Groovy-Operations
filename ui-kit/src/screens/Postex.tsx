import { useState } from 'react'
import { AlertTriangle, RefreshCw, Zap } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleButton, segmentTabClass } from '@/components/ui/toggle-button'
import { RateChip } from '@/components/RateChip'
import { num, rs } from '@/logic/courier.js'

// Courier Performance, PostEx: Overview and Return rate. js/fulfillment.js computes the numbers with the old tabs' own helpers (_postexOverview,
// _postexCohorts) and owns `actions`: "Sync now" is today's sync function, Retry is today's retry function. Pipeline, COD and CPR are
// today's views (no mockup yet): their tabs hand over to them. Status wording and counts are today's (statusCategory), not js/parcel-stage.js.
type Cohort = { period: string; rows: { key: string; label: string; ship: number; delivered: number; returned: number; inTransit: number; rate: number | null; mature: boolean; resolvedPct: number }[]; totShip?: number; totDel?: number; totRet?: number; totIn?: number; totRes?: number; portfolio?: number; trueRate?: number; mRes?: number }
export type PostexVm = {
  tab: string; error: string; parcels: number; syncedAgo: string; syncing: boolean; wrote: number; period: string
  overview: { total: number; dispatched: number; delivered: number; returned: number; inTransit: number; pending: number; cancelled: number; delRate: number; retRate: number; codDelivered: number; codInFlight: number }
  cohort: { weekly: Cohort; monthly: Cohort }
}
type Actions = { sync: () => void; retry: () => void; tab: (t: string) => void; remember: (s: { tab?: string; period?: string }) => void }
const TABS = [['overview', 'Overview'], ['pipeline', 'Pipeline'], ['cohort', 'Return rate'], ['cod', 'COD'], ['cpr', 'CPR']] as const

function Tile({ label, value, sub, testid, children }: { label: string; value: string; sub?: string; testid: string; children?: React.ReactNode }) {
  return (
    <Card size="sm" data-testid={testid} className="gap-1 py-3">
      <CardContent className="flex flex-col gap-1 px-3">
        <span className="text-sm text-muted-foreground">{label}</span>
        <span className="text-2xl font-semibold tabular-nums" data-testid={testid + '-n'}>{value}</span>
        {sub ? <span className="text-xs text-muted-foreground">{sub}</span> : null}
        {children}
      </CardContent>
    </Card>
  )
}

function SyncBar({ vm, a }: { vm: PostexVm; a: Actions }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-primary px-4 py-3 text-primary-foreground" data-testid="px-sync">
      <div className="flex min-w-0 items-center gap-3"><Zap aria-hidden className="size-5 shrink-0" /><div><div className="font-semibold">PostEx courier data</div><div className="text-sm" data-testid="px-sync-text">{num(vm.parcels)} parcels cached · synced {vm.syncedAgo}</div></div></div>
      <Button size="sm" variant="secondary" className="h-9" disabled={vm.syncing} onClick={a.sync} data-testid="px-sync-btn"><RefreshCw aria-hidden className={vm.syncing ? 'animate-spin' : ''} />{vm.syncing ? 'Syncing...' : 'Sync now'}</Button>
    </div>
  )
}

const STATUS = [['delivered', 'Delivered'], ['inTransit', 'In transit'], ['pending', 'Pending'], ['returned', 'Returned'], ['cancelled', 'Cancelled']] as const

function OverviewView({ vm }: { vm: PostexVm }) {
  const o = vm.overview
  const segs = STATUS.map(([k, l]) => ({ k, l, v: o[k as keyof typeof o] as number })).filter(x => x.v > 0)
  const tot = segs.reduce((a, x) => a + x.v, 0) || 1
  return (
    <div className="flex flex-col gap-4" data-testid="px-overview">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        <Tile testid="px-t-total" label="Total parcels" value={num(o.total)} sub={num(o.dispatched) + ' dispatched'} />
        <Tile testid="px-t-delivered" label="Delivered" value={num(o.delivered)} sub={o.delRate + '% of completed'} />
        <Tile testid="px-t-transit" label="In transit" value={num(o.inTransit + o.pending)} sub="still moving" />
        <Tile testid="px-t-returned" label="Returned" value={num(o.returned)} sub={o.retRate + '% return rate'}><span><RateChip pct={o.retRate} text={o.retRate + '%'} /></span></Tile>
      </div>
      <Card size="sm" data-testid="px-status">
        <CardHeader><CardTitle className="text-lg">By status</CardTitle><CardDescription>Share of all synced parcels</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-3">
          {segs.map(x => (
            <div key={x.k} className="grid grid-cols-[6rem_1fr_4rem] items-center gap-3 text-sm" data-testid="px-status-row" data-status={x.k}>
              <span>{x.l}</span>
              <span className="h-2 rounded-full bg-muted" aria-hidden="true"><span className="block h-full rounded-full bg-primary" style={{ width: (100 * x.v / tot).toFixed(1) + '%' }} /></span>
              <span className="text-right tabular-nums" data-testid="px-status-n">{num(x.v)}</span>
            </div>
          ))}
          {segs.length === 0 ? <p className="text-sm text-muted-foreground">No parcels.</p> : null}
        </CardContent>
      </Card>
      <Card size="sm" data-testid="px-cod">
        <CardHeader><CardTitle className="text-lg">COD value</CardTitle><CardDescription>Cash on delivery across all synced parcels</CardDescription></CardHeader>
        <CardContent className="grid grid-cols-2 gap-3">
          <Tile testid="px-cod-collected" label="Delivered (collected)" value={rs(o.codDelivered)} sub="cash realised" />
          <Tile testid="px-cod-flight" label="In flight" value={rs(o.codInFlight)} sub="not yet collected" />
        </CardContent>
      </Card>
    </div>
  )
}

function CohortView({ vm, a }: { vm: PostexVm; a: Actions }) {
  const [period, setPeriod] = useState(vm.period === 'monthly' ? 'monthly' : 'weekly')
  const c = vm.cohort[period as 'weekly' | 'monthly']
  const [shown, setShown] = useState(25)
  if (!c.rows.length) return <div role="status" data-testid="px-cohort-empty" className="py-8 text-center text-sm text-muted-foreground">No dispatched parcels yet.</div>
  const tr = c.trueRate || 0
  return (
    <div className="flex flex-col gap-4" data-testid="px-cohort">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        <Tile testid="px-c-ship" label="Dispatched" value={num(c.totShip)} sub="in these cohorts" />
        <Tile testid="px-c-delivered" label="Delivered" value={num(c.totDel)} sub={'returned ' + num(c.totRet)} />
        <Tile testid="px-c-true" label="True return rate" value={tr.toFixed(1) + '%'} sub={'mature cohorts · ' + num(c.mRes) + ' resolved'}><span><RateChip pct={tr} text={tr.toFixed(1) + '%'} /></span></Tile>
        <Tile testid="px-c-unresolved" label="Unresolved" value={num(c.totIn)} sub={'not counted yet · portfolio rate ' + (c.portfolio || 0).toFixed(1) + '%'} />
      </div>
      <Card size="sm">
        <CardHeader>
          <CardTitle className="text-lg">Return rate by dispatch {period === 'monthly' ? 'month' : 'week'}</CardTitle>
          <CardDescription>Return % = returned ÷ (delivered + returned). ~ marks cohorts under 90% resolved: the rate is still provisional.</CardDescription>
          <div className="flex gap-2 pt-1" role="group" aria-label="Group by">
            {[['weekly', 'Weekly'], ['monthly', 'Monthly']].map(([k, l]) => <ToggleButton key={k} size="sm" className="h-9" pressed={period === k} data-period={k} onClick={() => { setPeriod(k); setShown(25); a.remember({ period: k }) }}>{l}</ToggleButton>)}
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <Table>
            <TableHeader><TableRow><TableHead>{period === 'monthly' ? 'Month' : 'Week of'}</TableHead><TableHead className="text-right">Dispatched</TableHead><TableHead className="text-right">Delivered</TableHead><TableHead className="text-right">Returned</TableHead><TableHead className="text-right">In transit</TableHead><TableHead>Return rate</TableHead><TableHead className="text-right">Resolved</TableHead></TableRow></TableHeader>
            <TableBody>
              {c.rows.slice(0, shown).map(r => (
                <TableRow key={r.key} data-testid="px-cohort-row">
                  <TableCell className="font-medium whitespace-nowrap">{r.label}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(r.ship)}</TableCell><TableCell className="text-right tabular-nums">{num(r.delivered)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(r.returned)}</TableCell><TableCell className="text-right tabular-nums">{r.inTransit ? num(r.inTransit) : '-'}</TableCell>
                  <TableCell>{r.rate == null ? <span className="text-muted-foreground">-</span> : <RateChip pct={r.rate} text={r.rate.toFixed(1) + '%'} provisional={!r.mature} />}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.resolvedPct}%</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {c.rows.length > shown ? <div className="flex items-center justify-between text-sm"><span data-testid="px-showing">Showing {shown} of {c.rows.length}</span><Button size="sm" variant="outline" className="h-9" data-testid="px-more" onClick={() => setShown(s => Math.min(c.rows.length, s + 25))}>Show more</Button></div> : null}
        </CardContent>
      </Card>
    </div>
  )
}

export default function Postex({ vm, actions }: { vm: PostexVm; actions: Actions }) {
  const [tab, setTab] = useState(vm.tab)
  const pick = (t: string) => { if (t === 'overview' || t === 'cohort') { setTab(t); actions.remember({ tab: t }) } else actions.tab(t) }
  return (
    <div data-testid="kit-postex" className="flex flex-col gap-4 pb-32 text-foreground sm:pb-24">
      <SyncBar vm={vm} a={actions} />
      {vm.error ? (
        <Alert variant="destructive" data-testid="px-error"><AlertTriangle aria-hidden /><AlertTitle>The courier data could not be read</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-2">({vm.error}). This is not an empty list. If this mentions permissions, the postex_orders read rule needs publishing. <Button size="sm" variant="outline" className="text-foreground" onClick={actions.retry}><RefreshCw aria-hidden />Try again</Button></AlertDescription></Alert>
      ) : vm.parcels === 0 ? (
        <div role="status" data-testid="px-empty" className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{vm.wrote ? 'Synced ' + num(vm.wrote) + ' parcels, but this account cannot read them yet.' : 'No PostEx parcels synced yet.'}</span>
          {vm.wrote ? 'The last sync wrote ' + num(vm.wrote) + ' parcels but the app read back 0: the postex_orders read rule needs publishing. Then press Sync now or reload.' : 'Press Sync now, or the scheduled sync will pull them within a few hours.'}
        </div>
      ) : (
        <>
          <div role="tablist" aria-label="PostEx views" className="flex w-full gap-1 overflow-x-auto rounded-lg bg-muted p-1 sm:w-fit">
            {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} data-tab={k} className={segmentTabClass(tab === k)} onClick={() => pick(k)}>{l}</button>)}
          </div>
          {tab === 'cohort' ? <CohortView vm={vm} a={actions} /> : <OverviewView vm={vm} />}
        </>
      )}
    </div>
  )
}
