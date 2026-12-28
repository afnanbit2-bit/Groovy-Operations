import type React from 'react'
import { useMemo, useState } from 'react'
import { Download, Plus, RefreshCw, Search, TriangleAlert } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { StatusChip } from '@/components/StatusChip'
import {
  WHS_FILTERS, WHS_PAID_VIA, daysBetween, fmtDay, fmtRs, whsCollected, whsFilterSales, whsHandStatus, whsIsOverdue, whsSummary,
} from '@/logic/warehouse-sales'

// Warehouse sales (the Accounts section of Courier Performance): a READ-ONLY view of what js/warehouse-sales.js already loaded.
// The old file loads, records, collects, voids, reviews and deletes; every button here calls the function today's button calls (actions.*).
// Totals, filters and statuses come from src/logic/warehouse-sales.js, which tests/kit-warehouse-sales.test.js compares with the old file.
type Sale = Record<string, any>
type Conf = { loaded: boolean; err: { code: string; message: string } | null; confs: any[] }
export type WarehouseSalesVm = {
  denied: boolean
  isOwner: boolean
  canEntry: boolean
  today: string
  sales: Sale[]
  conf: Conf
  loadErr: { code: string; message: string } | null
  truncated: boolean
  cap: number
  pageSize: number
}
type Actions = {
  newSale: () => void
  open: (id: string) => void
  exportXlsx: () => void
  retry: () => void
  confRetry: () => void
  openOld: () => void
}

function Tile({ label, value, sub, bad }: { label: string; value: string; sub?: string; bad?: boolean }) {
  return (
    <Card>
      <CardContent className="space-y-1">
        <div className="text-muted-foreground text-xs">{label}</div>
        <div className={`text-xl font-semibold tabular-nums ${bad ? 'text-destructive' : ''}`}>{value}</div>
        {sub ? <div className="text-muted-foreground text-xs">{sub}</div> : null}
      </CardContent>
    </Card>
  )
}

function Chips({ s, today, conf }: { s: Sale; today: string; conf: Conf }) {
  const out: React.ReactElement[] = []
  if (s.status === 'void') out.push(<StatusChip key="v" tone="uncleared" label="Void" />)
  else if (whsCollected(s)) {
    const via = (WHS_PAID_VIA.find(v => v.key === s.collectedVia) || { label: 'paid' }).label
    out.push(<StatusChip key="c" tone="cleared" label={`Collected · ${via.toLowerCase()}`} />)
  } else if (s.terms === 'later') {
    if (whsIsOverdue(s, today)) {
      const n = daysBetween(s.dueDate, today)
      out.push(<StatusChip key="o" tone="uncleared" label={`Overdue · ${n} day${n === 1 ? '' : 's'}`} />)
    } else out.push(<StatusChip key="l" tone="pending" label={`Pay later · due ${fmtDay(s.dueDate)}`} />)
  } else {
    const via = (WHS_PAID_VIA.find(v => v.key === s.paidVia) || { label: 'paid' }).label
    out.push(<StatusChip key="p" tone="cleared" label={`Paid · ${via.toLowerCase()}`} />)
  }
  const h = whsHandStatus(s, conf)
  if (h && h.state === 'received') out.push(<StatusChip key="r" tone={h.changed ? 'pending' : 'cleared'} label={h.changed ? 'With Raees · bill changed since' : 'With Raees'} />)
  else if (h && h.state === 'waiting') out.push(<StatusChip key="w" tone="pending" label="Not with Raees yet" />)
  if (s.status !== 'void' && s.needsReview) out.push(<StatusChip key="rv" tone="uncleared" label="Review" />)
  return <div className="flex flex-wrap justify-end gap-1">{out}</div>
}

export default function WarehouseSales({ vm, actions }: { vm: WarehouseSalesVm; actions: Actions }) {
  const [filter, setFilter] = useState('all')
  const [q, setQ] = useState('')
  const [shown, setShown] = useState(vm.pageSize)
  const { today, conf } = vm
  const sum = useMemo(() => whsSummary(vm.sales, today, conf), [vm.sales, today, conf])
  const list = useMemo(() => whsFilterSales(vm.sales, filter, q, today, conf), [vm.sales, filter, q, today, conf])
  if (vm.denied) return <Alert><AlertTitle>Accounts</AlertTitle><AlertDescription>Accounts is for the warehouse manager and the owners.</AlertDescription></Alert>
  const confKnown = conf.loaded && !conf.err
  const rows = list.slice(0, shown)
  return (
    <div className="space-y-4">
      {vm.loadErr ? (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>The sales could not be read</AlertTitle>
          <AlertDescription>
            wh_sales: {vm.loadErr.code || vm.loadErr.message || 'unknown error'}. Nothing is shown because nothing was read, not because there are no sales.
            <div className="mt-2"><Button size="sm" variant="outline" onClick={actions.retry}><RefreshCw /> Retry</Button></div>
          </AlertDescription>
        </Alert>
      ) : null}
      {vm.truncated ? (
        <Alert>
          <TriangleAlert />
          <AlertTitle>Older sales are left out</AlertTitle>
          <AlertDescription>Only the newest {vm.cap.toLocaleString('en-US')} sales are loaded. Anything older is left out of the totals, the overdue count, the list and the export.</AlertDescription>
        </Alert>
      ) : null}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Tile label="Today" value={fmtRs(sum.todayTotal)} sub={`${sum.todayCount} sale${sum.todayCount === 1 ? '' : 's'}`} />
        <Tile label="This month" value={fmtRs(sum.monthTotal)} sub={`${sum.monthCount} sale${sum.monthCount === 1 ? '' : 's'}`} />
        <Tile
          label="Not with Raees yet"
          value={conf.err || !conf.loaded ? '—' : fmtRs(sum.withMeTotal)}
          sub={conf.err ? 'could not be read' : !conf.loaded ? 'loading…' : sum.withMeCount ? `${sum.withMeCount} payment${sum.withMeCount === 1 ? '' : 's'} waiting for Raees` : 'everything handed over'}
        />
        <Tile label="Pay later, to collect" value={fmtRs(sum.laterTotal)} sub={sum.laterCount ? `${sum.laterCount} bill${sum.laterCount === 1 ? '' : 's'} · ${sum.laterCustomers} customer${sum.laterCustomers === 1 ? '' : 's'}` : 'nothing outstanding'} />
        <Tile label="Overdue" value={fmtRs(sum.overdueTotal)} sub={sum.overdueCount ? `${sum.overdueCount} past the due date` : 'none'} bad={sum.overdueCount > 0} />
      </div>
      {sum.overdueCount ? <button className="w-full text-left" onClick={() => { setFilter('overdue'); setShown(vm.pageSize) }}><Alert variant="destructive"><AlertDescription>{sum.overdueCount} pay-later bill{sum.overdueCount === 1 ? ' is' : 's are'} past the due date. {fmtRs(sum.overdueTotal)} to collect.</AlertDescription></Alert></button> : null}
      {sum.withMeCount && confKnown ? <button className="w-full text-left" onClick={() => { setFilter('handover'); setShown(vm.pageSize) }}><Alert><AlertDescription>{sum.withMeCount} payment{sum.withMeCount === 1 ? ' has' : 's have'} not been confirmed by Raees yet. {fmtRs(sum.withMeTotal)}. Hand the cash over; he confirms it in Store Accounts.</AlertDescription></Alert></button> : null}
      {conf.loaded && conf.err ? (
        <Alert variant="destructive"><AlertDescription>Could not read what Raees has confirmed ({conf.err.code || conf.err.message || 'error'}). The “with Raees” status is not shown. <Button size="sm" variant="outline" onClick={actions.confRetry}>Retry</Button></AlertDescription></Alert>
      ) : null}
      {sum.reviewCount && vm.isOwner ? <button className="w-full text-left" onClick={() => { setFilter('review'); setShown(vm.pageSize) }}><Alert><AlertDescription>{sum.reviewCount} sale{sum.reviewCount === 1 ? '' : 's'} to review: a price that differs from the catalog, or an article that is not in it.</AlertDescription></Alert></button> : null}
      <Card>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {vm.canEntry ? <Button onClick={actions.newSale}><Plus /> Record a sale</Button> : null}
            <Select value={filter} onValueChange={v => { setFilter(v ?? 'all'); setShown(vm.pageSize) }}>
              <SelectTrigger aria-label="Show" className="w-56"><SelectValue>{WHS_FILTERS.find(f => f[0] === filter)?.[1]}</SelectValue></SelectTrigger>
              <SelectContent>{WHS_FILTERS.map(f => <SelectItem key={f[0]} value={f[0]}>{f[1]}</SelectItem>)}</SelectContent>
            </Select>
            <div className="relative min-w-52 flex-1">
              <Search aria-hidden className="text-muted-foreground absolute top-2.5 left-2.5 size-4" />
              <Input type="search" aria-label="Search sales" className="pl-8" placeholder="Order #, customer, phone or article" value={q} onChange={e => { setQ(e.target.value); setShown(vm.pageSize) }} />
            </div>
            <Button variant="outline" onClick={actions.exportXlsx}><Download /> Export Excel</Button>
          </div>
          {rows.length ? (
            <ul className="divide-border divide-y">
              {rows.map((s: Sale) => {
                const lines: Sale[] = s.lines || []
                const first = lines[0] ? lines[0].title + (lines[0].variant ? ' · ' + lines[0].variant : '') : ''
                const qty = Number(s.qtyTotal) || 0
                return (
                  <li key={s._id}>
                    <button type="button" onClick={() => actions.open(s._id)} className={`hover:bg-accent flex w-full flex-wrap items-center justify-between gap-2 py-3 text-left ${s.status === 'void' ? 'opacity-60' : ''}`}>
                      <div className="min-w-0">
                        <div className="text-sm font-medium">{s.orderNo || s._id} <span className="text-muted-foreground font-normal">· {fmtDay(s.date)}</span></div>
                        <div className="truncate">{s.customerName}</div>
                        <div className="text-muted-foreground truncate text-xs">{s.customerPhone} · {qty} item{qty === 1 ? '' : 's'}{first ? ' · ' + first : ''}{lines.length > 1 ? ` + ${lines.length - 1} more` : ''}</div>
                      </div>
                      <div className="flex flex-col items-end gap-1"><div className="font-semibold tabular-nums">{fmtRs(s.total)}</div><Chips s={s} today={today} conf={conf} /></div>
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <div className="text-muted-foreground py-6 text-center text-sm">{vm.sales.length ? 'No sale matches this filter.' : vm.loadErr ? '—' : 'No sales recorded yet. Press “Record a sale” with the ERP bill in hand.'}</div>
          )}
          {list.length > rows.length ? (
            <div className="flex items-center gap-3 text-sm"><Button variant="outline" size="sm" onClick={() => setShown(n => n + vm.pageSize)}>Show {Math.min(vm.pageSize, list.length - rows.length)} more</Button><span className="text-muted-foreground">{rows.length} of {list.length}</span></div>
          ) : null}
        </CardContent>
      </Card>
      <p className="text-muted-foreground text-xs">Paid sales, and pay-later bills once you mark them collected, go to Raees's Store Accounts. They count in his books only after he confirms he received the money: cash into the drawer, a bank transfer into MCB.</p>
      <div><Button variant="ghost" size="sm" onClick={actions.openOld}>Open today's screen</Button></div>
    </div>
  )
}
