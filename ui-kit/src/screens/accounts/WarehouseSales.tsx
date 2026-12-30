import type React from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, Plus, RefreshCw, Search, TriangleAlert } from 'lucide-react'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Sheet } from './parts/Sheet'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { StatusChip } from '@/components/StatusChip'
import {
  WHS_FILTERS, WHS_MAX_DISCOUNT_PCT, WHS_PAID_VIA, daysBetween, fmtDay, fmtRs, whsBillUrl, whsBuildSale, whsCollected, whsDiscount, whsFilterSales,
  whsHandStatus, whsIsOverdue, whsLineTotals, whsSummary,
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
  isSuper: boolean
  me: { uid: string; name: string; u: string }
  maxUploadMb: number
}
type Done = Promise<{ ok: boolean }>
type Actions = {
  newSale: () => void
  open: (id: string) => void
  exportXlsx: (filter: string, q: string) => void
  retry: () => void
  confRetry: () => void
  openOld: () => void
  setSheetOpen: (b: boolean) => void
  loadCatalog: () => Promise<{ count: number; err: string; at: number }>
  searchCatalog: (q: string) => Sale[]
  manualLine: () => Sale
  uploadBill: (f: File) => Promise<{ ok: boolean; error?: string; bill?: { url: string; kind: string; name: string } }>
  saveSale: (f: Record<string, any>) => Done
  collect: (id: string, via: string, date: string) => Done
  uncollect: (id: string) => Done
  voidSale: (id: string, reason: string) => Done
  markReviewed: (id: string) => Done
  deleteSale: (id: string) => Done
}

// The chosen filter, search and page length survive a data reload (the old page repaints, and the screen is drawn again from scratch).
const kept = { filter: 'all', q: '', shown: 0 }

type SheetState =
  | null
  | { k: 'detail'; id: string }
  | { k: 'record'; from?: string }
  | { k: 'collect'; id: string }
  | { k: 'void'; id: string }
  | { k: 'confirm'; id: string; what: 'uncollect' | 'delete' }
const tidy = (n: number) => (Number.isFinite(n) ? n : 0)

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
  const [filter, setFilter0] = useState(kept.filter)
  const [q, setQ0] = useState(kept.q)
  const [shown, setShown0] = useState(kept.shown || vm.pageSize)
  const [sheet, setSheet0] = useState<SheetState>(null)
  const setFilter = (v: string) => { kept.filter = v; setFilter0(v) }
  const setQ = (v: string) => { kept.q = v; setQ0(v) }
  const setShown = (v: number | ((n: number) => number)) => setShown0(n => { const r = typeof v === 'function' ? v(n) : v; kept.shown = r; return r })
  const setSheet = (s: SheetState) => { actions.setSheetOpen(!!s); setSheet0(s) }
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
            {vm.canEntry ? <Button onClick={() => setSheet({ k: 'record' })}><Plus /> Record a sale</Button> : null}
            <Select value={filter} onValueChange={v => { setFilter(v ?? 'all'); setShown(vm.pageSize) }}>
              <SelectTrigger aria-label="Show" className="w-56"><SelectValue>{WHS_FILTERS.find(f => f[0] === filter)?.[1]}</SelectValue></SelectTrigger>
              <SelectContent>{WHS_FILTERS.map(f => <SelectItem key={f[0]} value={f[0]}>{f[1]}</SelectItem>)}</SelectContent>
            </Select>
            <div className="relative min-w-52 flex-1">
              <Search aria-hidden className="text-muted-foreground absolute top-2.5 left-2.5 size-4" />
              <Input type="search" aria-label="Search sales" className="pl-8" placeholder="Order #, customer, phone or article" value={q} onChange={e => { setQ(e.target.value); setShown(vm.pageSize) }} />
            </div>
            <Button variant="outline" onClick={() => actions.exportXlsx(filter, q)}><Download /> Export Excel</Button>
          </div>
          {rows.length ? (
            <ul className="divide-border divide-y">
              {rows.map((s: Sale) => {
                const lines: Sale[] = s.lines || []
                const first = lines[0] ? lines[0].title + (lines[0].variant ? ' · ' + lines[0].variant : '') : ''
                const qty = Number(s.qtyTotal) || 0
                return (
                  <li key={s._id}>
                    <button type="button" onClick={() => setSheet({ k: 'detail', id: s._id })} className={`hover:bg-accent flex w-full flex-wrap items-center justify-between gap-2 py-3 text-left ${s.status === 'void' ? 'opacity-60' : ''}`}>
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
      {sheet?.k === 'detail' ? <Detail vm={vm} actions={actions} id={sheet.id} setSheet={setSheet} /> : null}
      {sheet?.k === 'record' ? <Record vm={vm} actions={actions} from={sheet.from} close={() => setSheet(null)} /> : null}
      {sheet?.k === 'collect' ? <Collect vm={vm} actions={actions} id={sheet.id} setSheet={setSheet} /> : null}
      {sheet?.k === 'void' ? <Void vm={vm} actions={actions} id={sheet.id} setSheet={setSheet} /> : null}
      {sheet?.k === 'confirm' ? <Confirm vm={vm} actions={actions} id={sheet.id} what={sheet.what} setSheet={setSheet} /> : null}
    </div>
  )
}

const who = (u: string, name: string) => name || u || 'someone'
const stamp = (ms: any) => { const n = Number(ms && ms.toMillis ? ms.toMillis() : ms); return n ? new Date(n).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '' }
function Kv({ k, children }: { k: string; children: React.ReactNode }) {
  return <div className="flex justify-between gap-3 py-1 text-sm"><span className="text-muted-foreground">{k}</span><span className="text-right font-medium">{children}</span></div>
}
function Err({ text }: { text: string }) {
  return text ? <Alert variant="destructive" role="alert"><AlertDescription>{text}</AlertDescription></Alert> : null
}
function Pick({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: [string, string][]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map(o => (
        <Button key={o[0]} type="button" role="radio" aria-checked={value === o[0]} size="sm" variant={value === o[0] ? 'default' : 'outline'} onClick={() => onChange(o[0])}>{o[1]}</Button>
      ))}
    </div>
  )
}

function Detail({ vm, actions, id, setSheet }: { vm: WarehouseSalesVm; actions: Actions; id: string; setSheet: (s: SheetState) => void }) {
  const s = vm.sales.find((x: Sale) => x._id === id)
  const [busy, setBusy] = useState(false)
  if (!s) return null
  const h = whsHandStatus(s, vm.conf)
  const lines: Sale[] = s.lines || []
  const prior: Sale[] = Array.isArray(s.priorVoids) ? s.priorVoids : []
  const close = () => setSheet(null)
  const later = s.status !== 'void' && s.terms === 'later'
  const live = s.status !== 'void'
  const footer = (
    <>
      {!live && vm.canEntry ? <Button onClick={() => setSheet({ k: 'record', from: s._id })}>Record this bill again</Button> : null}
      {later && vm.canEntry && !whsCollected(s) ? <Button onClick={() => setSheet({ k: 'collect', id })}>Mark collected</Button> : null}
      {later && vm.canEntry && whsCollected(s) && h && (h.state === 'waiting' || h.state === 'unknown') ? <Button variant="outline" onClick={() => setSheet({ k: 'confirm', id, what: 'uncollect' })}>Undo collection</Button> : null}
      {live && vm.isOwner && s.needsReview ? (
        <Button disabled={busy} onClick={async () => { setBusy(true); const r = await actions.markReviewed(id); setBusy(false); if (r.ok) setSheet(null) }}>Mark reviewed</Button>
      ) : null}
      {live && vm.canEntry ? <Button variant="outline" onClick={() => setSheet({ k: 'void', id })}>Void this sale</Button> : null}
      {vm.isSuper ? <Button variant="outline" className="text-destructive" onClick={() => setSheet({ k: 'confirm', id, what: 'delete' })}>Delete (admin)</Button> : null}
      <Button variant="outline" onClick={close}>Close</Button>
    </>
  )
  return (
    <Sheet title={`Sale ${s.orderNo || s._id}`} onClose={close} footer={footer} wide>
      <div className="space-y-4">
        {!live ? <Alert variant="destructive"><AlertDescription>Void: {s.voidReason || ''} ({who(s.voidedBy, s.voidedByName)}{stamp(s.voidedAt) ? ', ' + stamp(s.voidedAt) : ''}){vm.canEntry ? '. If this bill was entered wrong, record it again below. This entry is kept in its history.' : ''}</AlertDescription></Alert> : null}
        {live && s.needsReview ? <Alert><AlertDescription>Needs review: {(s.reviewFlags || []).join(' · ') || 'flagged'}</AlertDescription></Alert> : null}
        {!s.needsReview && s.reviewedBy ? <p className="text-muted-foreground text-sm">Reviewed by {who(s.reviewedBy, s.reviewedByName)}.</p> : null}
        <div className="divide-border divide-y">
          <Kv k="Order #">{s.orderNo || s._id}</Kv>
          <Kv k="Date">{fmtDay(s.date)}</Kv>
          <Kv k="Customer">{s.customerName}</Kv>
          <Kv k="Phone">{s.customerPhone}</Kv>
          <Kv k="Payment">
            {whsCollected(s) ? <StatusChip tone="cleared" label={`Collected ${fmtDay(s.collectedDate)} · ${(WHS_PAID_VIA.find(v => v.key === s.collectedVia) || { label: '' }).label.toLowerCase()}`} />
              : s.terms === 'later' ? (whsIsOverdue(s, vm.today) ? <StatusChip tone="uncleared" label={`Overdue · due ${fmtDay(s.dueDate)}`} /> : <StatusChip tone="pending" label={`Pay later · due ${fmtDay(s.dueDate)}`} />)
              : <StatusChip tone="cleared" label={`Paid · ${(WHS_PAID_VIA.find(v => v.key === s.paidVia) || { label: '' }).label.toLowerCase()}`} />}
          </Kv>
          {h ? (
            <Kv k="Raees">
              {h.state === 'unknown' ? (vm.conf.err ? 'Could not be read' : 'Checking…')
                : h.state === 'waiting' ? <StatusChip tone="pending" label={`Not with Raees yet · ${fmtRs(h.money.amount)} ${h.money.account === 'mcb' ? 'in MCB' : 'in cash'}`} />
                : <StatusChip tone={h.changed ? 'pending' : 'cleared'} label={h.changed ? `With Raees · bill changed since (${fmtRs(h.received)} confirmed)` : `With Raees · ${fmtRs(h.received)}${h.received !== h.money.amount ? (h.received < h.money.amount ? ` · ${fmtRs(h.money.amount - h.received)} short` : ` · ${fmtRs(h.received - h.money.amount)} more than the bill`) : ''}`} />}
            </Kv>
          ) : null}
          <Kv k="Recorded by">{who(s.createdByU, s.createdByName)}{stamp(s.createdAt) ? ' · ' + stamp(s.createdAt) : ''}</Kv>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-muted-foreground text-left text-xs"><th className="py-1">Article</th><th>Barcode</th><th className="text-right">Qty</th><th className="text-right">Price</th><th className="text-right">Total</th></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i} className="border-border border-t align-top">
                  <td className="py-1">{l.title}{l.variant ? <div className="text-muted-foreground text-xs">{l.variant}</div> : null}{l.manual ? <div className="text-xs">not in the catalog</div> : null}{l.priceEdited ? <div className="text-xs">catalog price {fmtRs(l.catalogPrice)}</div> : null}</td>
                  <td className="text-muted-foreground text-xs">{l.sku || ''}</td>
                  <td className="text-right tabular-nums">{Number(l.qty) || 0}</td>
                  <td className="text-right tabular-nums">{fmtRs(l.price)}</td>
                  <td className="text-right tabular-nums">{fmtRs(l.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="divide-border divide-y border-t">
          <Kv k="Subtotal">{fmtRs(s.subtotal)}</Kv>
          {s.discount ? <Kv k={`Discount (${Number(s.discountPct) || 0}%)`}>−{fmtRs(s.discount)}</Kv> : null}
          <Kv k="Total"><span className="text-base font-semibold">{fmtRs(s.total)}</span></Kv>
        </div>
        {s.note ? <p className="text-sm"><span className="text-muted-foreground">Note:</span> {s.note}</p> : null}
        {whsBillUrl(s.billUrl) ? <a className="text-sm underline" href={s.billUrl} target="_blank" rel="noopener noreferrer">{s.billKind === 'pdf' ? 'Open the bill (PDF)' : 'Open the bill'}</a> : <Err text="No bill is attached to this sale." />}
        {prior.length ? (
          <div className="space-y-2">
            <div className="text-sm font-medium">Recorded before and voided</div>
            {prior.map((p, i) => (
              <div key={i} className="text-sm"><b>{fmtRs(p.total)}</b> · {fmtDay(p.date)} · recorded by {who(p.createdByU, p.createdByName)}
                <div className="text-muted-foreground text-xs">Voided by {who(p.voidedBy, p.voidedByName)}{p.voidedAt ? ' · ' + stamp(p.voidedAt) : ''}: {p.voidReason || 'no reason given'}</div></div>
            ))}
          </div>
        ) : null}
      </div>
    </Sheet>
  )
}

function Collect({ vm, actions, id, setSheet }: { vm: WarehouseSalesVm; actions: Actions; id: string; setSheet: (s: SheetState) => void }) {
  const s = vm.sales.find((x: Sale) => x._id === id)
  const [via, setVia] = useState('')
  const [date, setDate] = useState(vm.today)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  if (!s) return null
  const save = async () => {
    if (!via) return setErr('Choose how the customer paid: cash or bank transfer.')
    if (!date) return setErr('Pick the date the customer paid.')
    if (date > vm.today) return setErr('The date cannot be in the future.')
    if (date < s.date) return setErr(`The customer cannot have paid before the sale (${fmtDay(s.date)}).`)
    setErr(''); setBusy(true)
    const r = await actions.collect(id, via, date)
    setBusy(false)
    if (r.ok) setSheet(null)
    else setErr('It was not saved. The reason is shown at the top of the screen.')
  }
  return (
    <Sheet title="Mark collected" onClose={() => setSheet({ k: 'detail', id })} footer={<><Button variant="outline" onClick={() => setSheet({ k: 'detail', id })}>Cancel</Button><Button disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Mark collected'}</Button></>}>
      <div className="space-y-4">
        <p className="text-sm">{s.orderNo || s._id} · {s.customerName} · <b>{fmtRs(s.total)}</b>. Collected in full. A part payment is not recorded here.</p>
        <div className="space-y-2"><Label>How did the customer pay?</Label><Pick label="How the customer paid" value={via} onChange={setVia} options={WHS_PAID_VIA.map(v => [v.key, v.label] as [string, string])} /></div>
        <div className="space-y-2"><Label htmlFor="whs-k-date">Date the customer paid</Label><Input id="whs-k-date" type="date" value={date} max={vm.today} onChange={e => setDate(e.target.value)} /></div>
        <Err text={err} />
      </div>
    </Sheet>
  )
}

function Void({ vm, actions, id, setSheet }: { vm: WarehouseSalesVm; actions: Actions; id: string; setSheet: (s: SheetState) => void }) {
  const s = vm.sales.find((x: Sale) => x._id === id)
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  if (!s) return null
  const save = async () => {
    if (reason.trim().length < 3) return setErr('Say why this sale is being voided.')
    setErr(''); setBusy(true)
    const r = await actions.voidSale(id, reason.trim())
    setBusy(false)
    if (r.ok) setSheet(null)
    else setErr('It was not voided. The reason is shown at the top of the screen.')
  }
  return (
    <Sheet title="Void this sale" onClose={() => setSheet({ k: 'detail', id })} footer={<><Button variant="outline" onClick={() => setSheet({ k: 'detail', id })}>Cancel</Button><Button variant="destructive" disabled={busy} onClick={save}>{busy ? 'Voiding…' : 'Void this sale'}</Button></>}>
      <div className="space-y-4">
        <p className="text-sm">{s.orderNo || s._id} · {s.customerName} · <b>{fmtRs(s.total)}</b>. A voided sale stays in the history and stops counting in the totals. If the bill was entered wrong, void it and record it again.</p>
        <div className="space-y-2"><Label htmlFor="whs-k-reason">Why is it being voided?</Label><Textarea id="whs-k-reason" value={reason} maxLength={200} onChange={e => setReason(e.target.value)} /></div>
        <Err text={err} />
      </div>
    </Sheet>
  )
}

function Confirm({ vm, actions, id, what, setSheet }: { vm: WarehouseSalesVm; actions: Actions; id: string; what: 'uncollect' | 'delete'; setSheet: (s: SheetState) => void }) {
  const s = vm.sales.find((x: Sale) => x._id === id)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  if (!s) return null
  const del = what === 'delete'
  const go = async () => {
    setBusy(true)
    const r = del ? await actions.deleteSale(id) : await actions.uncollect(id)
    setBusy(false)
    if (r.ok) setSheet(null)
    else setErr('It was not done. The reason is shown at the top of the screen.')
  }
  return (
    <Sheet title={del ? 'Delete this sale' : 'Undo the collection'} onClose={() => setSheet({ k: 'detail', id })} footer={<><Button variant="outline" onClick={() => setSheet({ k: 'detail', id })}>Cancel</Button><Button variant={del ? 'destructive' : 'default'} disabled={busy} onClick={go}>{busy ? 'Working…' : del ? 'Delete for good' : 'Undo collection'}</Button></>}>
      <div className="space-y-4">
        <p className="text-sm">{s.orderNo || s._id} · {s.customerName} · <b>{fmtRs(s.total)}</b>.</p>
        <p className="text-sm">{del ? 'This removes the sale for good. It is for mistakes only; a wrong bill is voided, not deleted.' : 'The bill goes back to pay later and is no longer marked collected.'}</p>
        <Err text={err} />
      </div>
    </Sheet>
  )
}

type Form = { orderNo: string; date: string; customerName: string; customerPhone: string; discMode: string; discVal: string; terms: string; paidVia: string; dueDate: string; note: string; bill: { url: string; kind: string; name: string } | null; lines: Sale[] }
function Record({ vm, actions, from, close }: { vm: WarehouseSalesVm; actions: Actions; from?: string; close: () => void }) {
  const old = from ? vm.sales.find((x: Sale) => x._id === from && x.status === 'void') : undefined
  const [f, setF] = useState<Form>(() => ({
    orderNo: old ? String(old.orderNo || old._id) : '', date: old ? old.date : vm.today, customerName: old ? old.customerName : '', customerPhone: old ? old.customerPhone : '',
    discMode: old && Number(old.discount) > 0 ? 'rs' : 'none', discVal: old && Number(old.discount) > 0 ? String(old.discount) : '', terms: old ? old.terms : '', paidVia: old ? old.paidVia || '' : '', dueDate: old ? old.dueDate || '' : '', note: old ? old.note || '' : '',
    bill: old && whsBillUrl(old.billUrl) ? { url: old.billUrl, kind: old.billKind || 'image', name: '' } : null,
    lines: old ? (old.lines || []).filter(Boolean).map((l: Sale) => ({ manual: !!l.manual || !l.variantId, variantId: String(l.variantId || ''), sku: String(l.sku || ''), code: String(l.code || ''), title: String(l.title || ''), variant: String(l.variant || ''), price: String(l.price == null ? '' : l.price), catalogPrice: l.catalogPrice == null ? null : l.catalogPrice, qty: l.qty })) : [],
  }))
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [up, setUp] = useState('')
  const [cat, setCat] = useState<{ count: number; err: string } | null>(null)
  const [term, setTerm] = useState('')
  const set = (p: Partial<Form>) => setF(x => ({ ...x, ...p }))
  // Returning customers: the same phone-to-name list the old form uses (first sale per phone wins), so typing a known name fills in the phone.
  const known = useMemo(() => { const m = new Map<string, string>(); for (const s of vm.sales) if (s && s.customerPhone && !m.has(s.customerPhone)) m.set(s.customerPhone, String(s.customerName || '')); return m }, [vm.sales])
  const auto = useRef('')
  const fmtPh = (p: string) => (/^03\d{9}$/.test(p) ? p.slice(0, 4) + '-' + p.slice(4) : p)
  const nameInput = (v: string) => {
    const want = v.trim().toLowerCase()
    let hit = ''
    if (want) for (const [ph, n] of known) if (n.trim().toLowerCase() === want) { hit = fmtPh(ph); break }
    setF(x => {
      let phone = x.customerPhone
      if (auto.current && phone.trim() === auto.current && phone.trim() !== hit) { phone = ''; auto.current = '' }
      if (hit && !phone.trim()) { phone = hit; auto.current = hit }
      return { ...x, customerName: v, customerPhone: phone }
    })
  }
  const upd = (i: number, p: Sale) => setF(x => ({ ...x, lines: x.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) }))
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; actions.loadCatalog().then(r => { if (mounted.current) setCat(r) }); return () => { mounted.current = false } }, [actions])
  const found = term.trim().length >= 2 ? actions.searchCatalog(term) : []
  const tot = whsLineTotals(f.lines)
  const disc = whsDiscount(tot.subtotal, f.discMode, f.discVal)
  const total = tot.subtotal - (disc.error ? 0 : disc.amount)
  const pick = async (file: File | undefined) => {
    if (!file) return
    setUp('uploading'); setErr('')
    const r = await actions.uploadBill(file)
    if (!mounted.current) return
    if (r.ok && r.bill) { set({ bill: r.bill }); setUp('') } else { setUp(''); setErr(r.error || 'The bill did not upload.') }
  }
  const save = async () => {
    if (up) return setErr('Wait for the bill to finish uploading.')
    if (disc.error) return setErr(disc.error)
    const built = whsBuildSale({ ...f, discVal: f.discVal, bill: f.bill || {} }, { today: vm.today, uid: vm.me.uid, name: vm.me.name, u: vm.me.u, now: Date.now() })
    if ('error' in built && built.error) return setErr(built.error)
    setErr(''); setBusy(true)
    const r = await actions.saveSale({ ...f, fromVoid: from || '' })
    if (!mounted.current) return
    setBusy(false)
    if (r.ok) close()
    else setErr('It was not saved. The reason is shown at the top of the screen.')
  }
  const cancel = () => { actions.setSheetOpen(false); close() }
  return (
    <Sheet title={old ? 'Record this bill again' : 'Record a sale'} onClose={cancel} wide footer={<><Button variant="outline" onClick={cancel}>Cancel</Button><Button disabled={busy || !!up} onClick={save}>{busy ? 'Saving…' : 'Save sale'}</Button></>}>
      <div className="space-y-5">
        <section className="space-y-2">
          <h3 className="text-sm font-medium">The bill *</h3>
          <div className="flex flex-wrap items-center gap-2">
            <Input aria-label="Photo or PDF of the bill" type="file" accept="image/*,application/pdf,.pdf" className="max-w-xs" onChange={e => pick(e.target.files?.[0])} />
            {up ? <span className="text-muted-foreground text-sm">Uploading…</span> : f.bill ? <StatusChip tone="cleared" label={`Bill attached${f.bill.name ? ' · ' + f.bill.name : ''}`} /> : <span className="text-muted-foreground text-sm">{vm.maxUploadMb} MB at most</span>}
          </div>
        </section>
        <section className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="whs-r-order">Order # (from the bill) *</Label><Input id="whs-r-order" placeholder="e.g. SO0334" autoCapitalize="characters" spellCheck={false} value={f.orderNo} onChange={e => set({ orderNo: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="whs-r-date">Date of sale *</Label><Input id="whs-r-date" type="date" max={vm.today} value={f.date} onChange={e => set({ date: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="whs-r-name">Customer name *</Label><Input id="whs-r-name" list="whs-r-names" autoComplete="off" value={f.customerName} onChange={e => nameInput(e.target.value)} /><datalist id="whs-r-names">{[...new Set([...known.values()].filter(Boolean))].map(n => <option key={n} value={n} />)}</datalist></div>
          <div className="space-y-1"><Label htmlFor="whs-r-phone">Phone number *</Label><Input id="whs-r-phone" type="tel" inputMode="tel" placeholder="0300 1234567" value={f.customerPhone} onChange={e => set({ customerPhone: e.target.value })} /></div>
        </section>
        <section className="space-y-2">
          <h3 className="text-sm font-medium">Articles *</h3>
          <Input type="search" aria-label="Search an article" placeholder="Search a name, or type or scan the barcode (e.g. GP092-M)" value={term} onChange={e => setTerm(e.target.value)} />
          {cat && cat.err ? <p className="text-sm">The catalog could not be read ({cat.err}). Add the article by hand below.</p> : cat && !cat.count ? <p className="text-muted-foreground text-sm">The catalog is empty. Add the article by hand below.</p> : null}
          {found.length ? (
            <ul className="border-border divide-border max-h-52 divide-y overflow-y-auto rounded-md border">
              {found.map((l, i) => (
                <li key={i}><button type="button" className="hover:bg-accent flex w-full justify-between gap-2 px-3 py-2 text-left text-sm" onClick={() => { set({ lines: [...f.lines, { ...l, qty: 1, price: String(l.price == null ? '' : l.price) }] }); setTerm('') }}>
                  <span>{l.title}{l.variant ? ' · ' + l.variant : ''} <span className="text-muted-foreground text-xs">{l.sku}</span></span><span className="tabular-nums">{fmtRs(l.price)}</span></button></li>
              ))}
            </ul>
          ) : null}
          <ul className="space-y-2">
            {f.lines.map((l, i) => (
              <li key={i} className="border-border space-y-2 rounded-md border p-2">
                <div className="flex items-start justify-between gap-2">
                  {l.manual ? <Input aria-label="Article name" placeholder="Name of the article" value={l.title} onChange={e => upd(i, { title: e.target.value })} /> : <div className="text-sm">{l.title}{l.variant ? ' · ' + l.variant : ''} <span className="text-muted-foreground text-xs">{l.sku}</span></div>}
                  <Button type="button" variant="ghost" size="sm" onClick={() => set({ lines: f.lines.filter((_, j) => j !== i) })} aria-label="Remove this article">Remove</Button>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Label className="text-xs">Qty</Label><Input aria-label="Quantity" type="number" inputMode="numeric" min={1} className="w-20" value={String(l.qty ?? '')} onChange={e => upd(i, { qty: e.target.value })} />
                  <Label className="text-xs">Price</Label><Input aria-label="Price" type="number" inputMode="decimal" min={1} className="w-28" value={String(l.price ?? '')} onChange={e => upd(i, { price: e.target.value })} />
                  <span className="tabular-nums">{fmtRs(tidy(Number(l.qty)) * tidy(Math.round(Number(l.price))))}</span>
                  {l.catalogPrice != null && Number(l.price) !== Number(l.catalogPrice) ? <StatusChip tone="pending" label={`Catalog price ${fmtRs(l.catalogPrice)}`} /> : null}
                </div>
              </li>
            ))}
          </ul>
          <Button type="button" variant="outline" size="sm" onClick={() => set({ lines: [...f.lines, actions.manualLine()] })}><Plus /> An article that is not in the list</Button>
        </section>
        <section className="space-y-2">
          <h3 className="text-sm font-medium">Discount <span className="text-muted-foreground font-normal">({WHS_MAX_DISCOUNT_PCT}% at most)</span></h3>
          <Pick label="Discount" value={f.discMode} onChange={v => set({ discMode: v, discVal: '' })} options={[['none', 'No discount'], ['pct', 'Percent'], ['rs', 'Rupees']]} />
          {f.discMode !== 'none' ? <Input aria-label="Discount amount" type="number" inputMode="decimal" min={0} className="w-40" placeholder={f.discMode === 'rs' ? 'Rs' : '%'} value={f.discVal} onChange={e => set({ discVal: e.target.value })} /> : null}
          {disc.error ? <p className="text-destructive text-sm">{disc.error}</p> : null}
        </section>
        <section className="space-y-2">
          <h3 className="text-sm font-medium">Payment *</h3>
          <Pick label="Payment" value={f.terms} onChange={v => set({ terms: v })} options={[['paid', 'Paid now'], ['later', 'Pay later']]} />
          {f.terms === 'paid' ? <Pick label="Paid by" value={f.paidVia} onChange={v => set({ paidVia: v })} options={WHS_PAID_VIA.map(v => [v.key, v.label] as [string, string])} /> : null}
          {f.terms === 'later' ? <div className="max-w-60 space-y-1"><Label htmlFor="whs-r-due">Due date: when the customer will pay *</Label><Input id="whs-r-due" type="date" value={f.dueDate} onChange={e => set({ dueDate: e.target.value })} /></div> : null}
        </section>
        <div className="space-y-1"><Label htmlFor="whs-r-note">Note</Label><Input id="whs-r-note" maxLength={300} placeholder="e.g. Awaiting payment" value={f.note} onChange={e => set({ note: e.target.value })} /></div>
        <div className="divide-border divide-y border-t">
          <Kv k={`Items: ${tot.qty}`}>{fmtRs(tot.subtotal)}</Kv>
          {disc.amount && !disc.error ? <Kv k="Discount">−{fmtRs(disc.amount)}</Kv> : null}
          <Kv k="Total"><span className="text-base font-semibold">{fmtRs(total)}</span></Kv>
        </div>
        <Err text={err} />
      </div>
    </Sheet>
  )
}
