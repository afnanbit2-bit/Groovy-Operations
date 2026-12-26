import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Clock, Lock, Pencil, RefreshCw, Search } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { StatusChip } from '@/components/StatusChip'
import { counts, daysLateText, filterRows, FILTERS, nextShown, num, pageOf, stageCounts, stageTone } from '@/logic/order-lookup.js'

// The Order Lookup screen (support): a read-only VIEW. js/order-lookup.js reads everything (the same queries, the same stage, due-date and late
// rules, the same session cache) and hands this screen plain strings; src/logic/order-lookup.js counts, filters and cuts the list into parts.
// Hold reasons are NOT written here: "Set a hold" calls actions.openOld, which shows today's screen with its form. Nothing in this file writes.
type Hold = { reason: string; expected: string; note: string }
export type LateRow = { name: string; exchangeOf: string; placed: string; due: string; daysLate: number; courier: string; stage: string; diff: boolean; diffExtra: string; hold: Hold | null }
export type LateModel = { rows: LateRow[]; holdsOk: boolean; scanned: number; scannedText: string; parcels: number; days: number; from: string; loadedText: string; loadedAgo: string; refreshError: string; ordersCut: string; parcelsCut: string; sync: string }
type Parcel = { no: string; stage: string; courier: string; tracking: string; skus: { sku: string; qty: number }[]; itemsText: string; steps: { label: string; text: string; done: boolean }[] }
export type LookupModel = { kind: 'bad' | 'none' | 'many' | 'error'; shown: string; err: string } | {
  kind: 'ok'; name: string; exchangeOf: string; placed: string; stage: string; late: boolean; daysLate: number; items: { label: string; qty: number; refunded: number }[]
  due: { label: string; why: string } | null; diff: boolean; diffText: string; hold: Hold | null; parcels: Parcel[]; noParcel: { courier: string } | null; hidden: string[]; notes: string[]; sync: string
}
export type HoldsModel = { ok: boolean; list: { order: string; reason: string; expected: string; note: string }[] }
export type OlVm = { canHold: boolean; tab: string; q: string; page: number; days: number; lookup: LookupModel | null; late: LateModel | null; holds: HoldsModel | null }
type Actions = {
  setTab: (t: string) => void
  lookup: (q: string) => Promise<LookupModel | null>
  loadLate: (force: boolean, onProgress: (p: { orders: number; parcels: number }) => void) => Promise<{ model?: LateModel; error?: string }>
  loadHolds: () => Promise<HoldsModel>
  openOld: (tab: string) => void
}

const TABS = [['lookup', 'Order lookup'], ['late', 'Late orders'], ['hold', 'Hold reasons']] as const

function usePhone() {
  const q = '(max-width: 639px)'
  const [p, setP] = useState(() => (typeof matchMedia === 'function' ? matchMedia(q).matches : false))
  useEffect(() => {
    if (typeof matchMedia !== 'function') return
    const m = matchMedia(q)
    const f = () => setP(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return p
}

function Tone({ stage, late, label }: { stage: string; late: boolean; label?: string }) {
  const t = stageTone(stage, late)
  if (!t) return <Badge variant="secondary">{label ?? stage}</Badge>
  return <StatusChip tone={t} label={label ?? stage} />
}

function Empty({ title, children, testid }: { title: string; children?: React.ReactNode; testid: string }) {
  return <div role="status" data-testid={testid} className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground"><span className="font-medium text-foreground">{title}</span>{children}</div>
}

function Stat({ children, testid }: { children: React.ReactNode; testid?: string }) {
  return <p data-testid={testid} className="text-sm">{children}</p>
}

/* ---------------- Order lookup tab ---------------- */
function ParcelCard({ p }: { p: Parcel }) {
  return (
    <div data-testid="ol-parcel" className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2"><b>{p.no}</b><Badge variant="outline">{p.stage}</Badge></div>
      <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1">
        {p.skus.length ? <><dt className="text-muted-foreground">Items</dt><dd className="font-mono text-xs">{p.skus.map(x => <div key={x.sku}>{x.sku} x{x.qty}</div>)}</dd></> : p.itemsText ? <><dt className="text-muted-foreground">Items</dt><dd>{p.itemsText}</dd></> : null}
        <dt className="text-muted-foreground">Courier</dt><dd>{p.courier}</dd>
        <dt className="text-muted-foreground">Tracking</dt><dd className="font-mono text-xs break-all">{p.tracking || 'None'}</dd>
      </dl>
      <ul className="flex flex-col gap-1.5 border-t border-border pt-2">
        {p.steps.map(t => <li key={t.label} className={t.done ? '' : 'text-muted-foreground'}><b className="font-medium">{t.label}</b><div className="text-xs">{t.text}</div></li>)}
      </ul>
    </div>
  )
}

function LookupResult({ r }: { r: LookupModel }) {
  if (r.kind !== 'ok') {
    if (r.kind === 'bad') return <Card size="sm"><CardContent><Empty testid="ol-bad" title="Enter an order number like 48213, #48213 or EX224118." /></CardContent></Card>
    if (r.kind === 'none') return <Card size="sm"><CardContent><Empty testid="ol-none" title={'No order found for ' + r.shown + '.'}>Check the number and try again.</Empty></CardContent></Card>
    if (r.kind === 'many') return <Card size="sm"><CardContent><Empty testid="ol-many" title={'More than one order has the number ' + r.shown + ', so nothing is shown.'}>Ask Ops to check it.</Empty></CardContent></Card>
    return <Alert variant="destructive" data-testid="ol-error"><AlertTriangle aria-hidden /><AlertTitle>The order could not be read</AlertTitle><AlertDescription>{r.err}. Try again in a moment.</AlertDescription></Alert>
  }
  return (
    <Card data-testid="ol-result" data-stage={r.stage}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-lg"><span data-testid="ol-name">{r.name}</span><Tone stage={r.stage} late={false} />{r.late ? <StatusChip tone="uncleared" label={daysLateText(r.daysLate)} /> : null}</CardTitle>
        {r.exchangeOf ? <CardDescription>Exchange against {r.exchangeOf}</CardDescription> : null}
        {r.placed ? <CardDescription>Placed {r.placed}</CardDescription> : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <div className="grid gap-4 md:grid-cols-2">
          <section className="flex flex-col gap-2"><h3 className="font-semibold">Order</h3>
            <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-2">
              {r.items.length ? <><dt className="text-muted-foreground">Items</dt><dd className="font-mono text-xs">{r.items.map((l, i) => <div key={i}>{l.label} x{l.qty}{l.refunded ? ' (' + l.refunded + ' refunded)' : ''}</div>)}</dd></> : null}
              {r.due ? <><dt className="text-muted-foreground">Due</dt><dd><b data-testid="ol-due">{r.due.label}</b><div className="text-xs text-muted-foreground">{r.due.why}</div></dd></> : null}
              <dt className="text-muted-foreground">Stage</dt><dd>{r.stage}{r.diff ? <div className="mt-1"><StatusChip tone="pending" label={r.diffText} /></div> : null}</dd>
              {r.late ? <><dt className="text-muted-foreground">Status</dt><dd><StatusChip tone="uncleared" label={daysLateText(r.daysLate)} /></dd></> : null}
              {r.hold ? <><dt className="text-muted-foreground">Hold</dt><dd><b>{r.hold.reason}</b>{r.hold.expected ? <div className="text-xs text-muted-foreground">Expected {r.hold.expected}</div> : null}{r.hold.note ? <div className="text-xs text-muted-foreground">{r.hold.note}</div> : null}</dd></> : null}
            </dl>
          </section>
          <section className="flex flex-col gap-2"><h3 className="font-semibold">Courier</h3>
            {r.parcels.length ? r.parcels.map(p => <ParcelCard key={p.no} p={p} />) : r.noParcel ? (
              <div data-testid="ol-parcel" className="flex flex-col gap-2 rounded-lg border border-border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><b>{r.name}</b><Badge variant="outline">{r.stage}</Badge></div>
                <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1"><dt className="text-muted-foreground">Courier</dt><dd>{r.noParcel.courier}</dd><dt className="text-muted-foreground">Tracking</dt><dd className="font-mono text-xs">None</dd></dl></div>
            ) : null}
            {r.hidden.map(h => <p key={h} className="text-xs text-muted-foreground">{h}</p>)}
            {r.notes.map(n => <p key={n} className="rounded-md bg-muted px-3 py-2 text-xs text-foreground" data-testid="ol-note">{n}</p>)}
          </section>
        </div>
        <p className="text-xs text-muted-foreground">{r.sync}</p>
      </CardContent>
    </Card>
  )
}

function LookupTab({ vm, a }: { vm: OlVm; a: Actions }) {
  const [q, setQ] = useState(vm.q)
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<LookupModel | null>(vm.lookup)
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const r = await a.lookup(q)
    if (!alive.current) return
    setRes(r); setBusy(false)
  }
  return (
    <>
      <Card size="sm">
        <CardHeader><CardTitle className="text-lg">Order lookup</CardTitle><CardDescription>Enter an order number. No customer details are shown on this screen.</CardDescription></CardHeader>
        <CardContent>
          <form className="flex gap-2" onSubmit={submit} role="search">
            <Input type="search" aria-label="Order number" inputMode="text" autoComplete="off" placeholder="48213, #48213 or EX224118" className="h-10 flex-1" value={q} onChange={e => setQ(e.target.value)} />
            <Button type="submit" className="h-10 px-4" disabled={busy}><Search aria-hidden />{busy ? 'Looking up...' : 'Search'}</Button>
          </form>
        </CardContent>
      </Card>
      {busy ? <Card size="sm"><CardContent className="flex flex-col gap-2" role="status" data-testid="ol-busy"><Skeleton className="h-6 w-40" /><Skeleton className="h-4 w-64" /><Skeleton className="h-24 w-full" /></CardContent></Card> : res ? <LookupResult r={res} /> : null}
      <p className="text-xs text-muted-foreground">Stage comes from courier events, never from Shopify 'fulfilled'. Due dates: placed before 14:00 Mon to Sat is due the next working day, after 14:00 the working day after that. A Sunday order counts as Monday morning. Sundays and holidays are skipped.</p>
    </>
  )
}

/* ---------------- Late orders tab ---------------- */
function HoldCell({ r, holdsOk }: { r: LateRow; holdsOk: boolean }) {
  if (r.hold) return <span>{r.hold.reason}</span>
  return holdsOk ? <StatusChip tone="uncleared" label="No reason given" /> : <span className="text-muted-foreground">Not available</span>
}

function LateTable({ rows, holdsOk }: { rows: LateRow[]; holdsOk: boolean }) {
  return (
    <Table data-testid="ol-table">
      <TableHeader><TableRow><TableHead>Order</TableHead><TableHead>Placed</TableHead><TableHead>Due</TableHead><TableHead>Days late</TableHead><TableHead>Courier and stage</TableHead><TableHead>Hold reason</TableHead><TableHead>Expected</TableHead></TableRow></TableHeader>
      <TableBody>
        {rows.map((r, i) => (
          <TableRow key={i} data-testid="ol-row" data-order={r.name}>
            <TableCell className="align-top"><b>{r.name}</b>{r.exchangeOf ? <div className="text-xs text-muted-foreground">Exchange against {r.exchangeOf}</div> : null}</TableCell>
            <TableCell className="align-top">{r.placed}</TableCell>
            <TableCell className="align-top">{r.due}</TableCell>
            <TableCell className="align-top"><StatusChip tone="uncleared" label={daysLateText(r.daysLate)} /></TableCell>
            <TableCell className="align-top whitespace-normal">{r.courier}{r.diff ? <div className="mt-1"><StatusChip tone="pending" label="Different items sent, check" /><div className="text-xs text-muted-foreground">Parcel has {r.diffExtra}, not on the order</div></div> : null}</TableCell>
            <TableCell className="align-top"><HoldCell r={r} holdsOk={holdsOk} /></TableCell>
            <TableCell className="align-top">{r.hold && r.hold.expected ? r.hold.expected : 'None'}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function LateCards({ rows, holdsOk }: { rows: LateRow[]; holdsOk: boolean }) {
  return (
    <ul className="flex flex-col gap-2" data-testid="ol-cards">
      {rows.map((r, i) => (
        <li key={i} data-testid="ol-row" data-order={r.name} className="flex flex-col gap-1.5 rounded-lg border border-border p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2"><b>{r.name}</b><StatusChip tone="uncleared" label={daysLateText(r.daysLate)} /></div>
          {r.exchangeOf ? <div className="text-xs text-muted-foreground">Exchange against {r.exchangeOf}</div> : null}
          <div className="text-muted-foreground">{r.courier}. Due {r.due}</div>
          {r.diff ? <div><StatusChip tone="pending" label="Different items sent, check" /><div className="mt-1 text-xs text-muted-foreground">Parcel has {r.diffExtra}, not on the order</div></div> : null}
          <div className="text-xs">{r.hold ? r.hold.reason + (r.hold.expected ? ', expected ' + r.hold.expected : '') : holdsOk ? <StatusChip tone="uncleared" label="No reason given" /> : 'Hold reason not available'}</div>
          <div className="text-xs text-muted-foreground">Placed {r.placed}</div>
        </li>
      ))}
    </ul>
  )
}

function LateTab({ vm, a, onCount }: { vm: OlVm; a: Actions; onCount: (n: number | null) => void }) {
  const [model, setModel] = useState<LateModel | null>(vm.late)
  const [state, setState] = useState<'idle' | 'loading' | 'error' | 'done'>(vm.late ? 'done' : 'idle')
  const [err, setErr] = useState('')
  const [prog, setProg] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const [filter, setFilter] = useState('all')
  const [stage, setStage] = useState('')
  const [q, setQ] = useState('')
  const [shown, setShown] = useState(vm.page)
  const alive = useRef(true)
  const phone = usePhone()
  useEffect(() => () => { alive.current = false }, [])

  const load = useCallback((force: boolean) => {
    if (force) setRefreshing(true); else setState('loading')
    setProg(0); setErr('')
    a.loadLate(force, p => { if (alive.current) setProg(p.orders) }).then(r => {
      if (!alive.current) return
      setRefreshing(false)
      if (r.model) { setModel(r.model); setState('done'); setShown(vm.page); onCount(r.model.rows.length) } else { setErr(r.error || 'error'); setState('error') }
    })
  }, [a, vm.page, onCount])
  useEffect(() => { if (!model && state === 'idle') load(false); else if (model) onCount(model.rows.length) }, [])   // eslint-disable-line react-hooks/exhaustive-deps

  const all = useMemo(() => (model ? model.rows : []), [model])
  const c = useMemo(() => (model ? counts(all, model.holdsOk) : { pastDue: 0, noReason: 0, diff: 0 }), [model, all])
  const stages = useMemo(() => stageCounts(all), [all])
  const matched = useMemo(() => filterRows(all, { q, filter, stage }, !!(model && model.holdsOk)), [all, q, filter, stage, model])
  const part = useMemo(() => pageOf(matched, shown), [matched, shown])
  const clear = () => { setFilter('all'); setStage(''); setQ(''); setShown(vm.page) }
  const filtered = !!(q || stage || filter !== 'all')

  if (state === 'loading' || (state === 'idle' && !model)) {
    return (
      <Card><CardContent className="flex flex-col gap-3" role="status" data-testid="ol-loading">
        <span className="font-medium">Loading late orders...{prog ? ' ' + num(prog) + ' orders read so far.' : ''}</span>
        <Skeleton className="h-5 w-3/4" /><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" />
      </CardContent></Card>
    )
  }
  if (state === 'error' || !model) {
    return (
      <Alert variant="destructive" data-testid="ol-late-error"><AlertTriangle aria-hidden /><AlertTitle>The late list could not be read</AlertTitle>
        <AlertDescription className="flex flex-col items-start gap-2">({err}). Try again in a moment.<Button size="sm" variant="outline" className="text-foreground" onClick={() => load(false)}><RefreshCw aria-hidden />Try again</Button></AlertDescription></Alert>
    )
  }
  return (
    <Card data-testid="ol-late">
      <CardHeader><CardTitle className="text-lg">Late orders</CardTitle>
        <CardDescription>Oldest first. Past due means the due date has passed and the order is not delivered, returned or cancelled. Booked orders the courier has not picked up stay on the list.</CardDescription></CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Stat testid="ol-summary"><b data-testid="ol-pastdue">{c.pastDue} past due</b>{model.holdsOk ? <>, <b data-testid="ol-noreason">{c.noReason} with no reason</b></> : null}{c.diff ? <span data-testid="ol-diffcount">, {c.diff} with different items sent</span> : null}</Stat>
        {!model.holdsOk ? <p className="rounded-md bg-muted px-3 py-2 text-xs" data-testid="ol-holds-off">Holds are not enabled yet, so hold reasons are not shown.</p> : null}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2 text-sm">
          <span>Orders placed in the last {model.days} days (from {model.from}). <b data-testid="ol-loaded">{model.scannedText} orders loaded.</b></span>
          <span className="text-muted-foreground" data-testid="ol-loaded-at">Loaded {model.loadedText} ({model.loadedAgo})</span>
          <Button size="sm" variant="outline" className="h-9" onClick={() => load(true)} disabled={refreshing} data-testid="ol-refresh"><RefreshCw aria-hidden className={refreshing ? 'animate-spin' : ''} />{refreshing ? 'Refreshing...' : 'Refresh'}</Button>
        </div>
        {refreshing ? <p role="status" className="text-xs text-muted-foreground" data-testid="ol-refreshing">Refreshing...{prog ? ' ' + num(prog) + ' orders read so far.' : ''}</p> : null}
        {model.refreshError ? <Alert variant="destructive" data-testid="ol-refresh-error"><AlertTriangle aria-hidden /><AlertDescription>The refresh failed ({model.refreshError}). This is the list from the last successful load.</AlertDescription></Alert> : null}
        {model.ordersCut ? <Alert variant="destructive" data-testid="ol-cut"><AlertTriangle aria-hidden /><AlertDescription>{model.ordersCut}</AlertDescription></Alert> : null}
        {model.parcelsCut ? <Alert variant="destructive" data-testid="ol-cut-parcels"><AlertTriangle aria-hidden /><AlertDescription>{model.parcelsCut}</AlertDescription></Alert> : null}

        {all.length ? (
          <div className="flex flex-col gap-2" data-testid="ol-filters">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter">
              {FILTERS.filter(f => f.key !== 'noReason' || model.holdsOk).filter(f => f.key !== 'held' || model.holdsOk).map(f => (
                <Button key={f.key} size="sm" className="h-9" variant={filter === f.key ? 'secondary' : 'outline'} aria-pressed={filter === f.key} data-filter={f.key} onClick={() => { setFilter(f.key); setShown(vm.page) }}>
                  {f.label}{f.key === 'noReason' ? ' (' + c.noReason + ')' : f.key === 'diff' ? ' (' + c.diff + ')' : ''}
                </Button>
              ))}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input type="search" aria-label="Search order number" placeholder="Search order number" className="h-9 sm:max-w-56" value={q} onChange={e => { setQ(e.target.value); setShown(vm.page) }} />
              <Select value={stage || 'all'} onValueChange={v => { setStage(v === 'all' ? '' : String(v)); setShown(vm.page) }} items={[{ value: 'all', label: 'All stages' }, ...stages.map(s => ({ value: s.stage, label: s.stage + ' (' + s.n + ')' }))]}>
                <SelectTrigger className="h-9 sm:w-56" aria-label="Stage"><SelectValue /></SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  <SelectItem value="all">All stages</SelectItem>
                  {stages.map(s => <SelectItem key={s.stage} value={s.stage}>{s.stage} ({s.n})</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
        ) : null}

        {!all.length ? (
          <Empty testid="ol-empty" title={'No late orders in the last ' + model.days + ' days.'} />
        ) : !matched.length ? (
          <Empty testid="ol-nomatch" title="No late orders match."><Button size="sm" variant="outline" onClick={clear}>Clear filters</Button></Empty>
        ) : (
          <>
            {phone ? <LateCards rows={part} holdsOk={model.holdsOk} /> : <LateTable rows={part} holdsOk={model.holdsOk} />}
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm" data-testid="ol-pager">
              <span data-testid="ol-showing">Showing {num(part.length)} of {num(matched.length)}{filtered ? ' matching' : ''} late orders</span>
              {part.length < matched.length ? <Button size="sm" variant="outline" className="h-9" data-testid="ol-more" onClick={() => setShown(s => nextShown(s, matched.length, vm.page))}>Show {Math.min(vm.page, matched.length - part.length)} more</Button> : null}
            </div>
          </>
        )}
        <p className="text-xs text-muted-foreground">{model.sync}</p>
      </CardContent>
    </Card>
  )
}

/* ---------------- Hold reasons tab (read only) ---------------- */
function HoldsTab({ vm, a }: { vm: OlVm; a: Actions }) {
  const [holds, setHolds] = useState<HoldsModel | null>(vm.holds)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; if (!vm.holds) a.loadHolds().then(h => { if (alive.current) setHolds(h) }); return () => { alive.current = false } }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <Card size="sm">
        <CardHeader><CardTitle className="text-lg">Hold reasons</CardTitle>
          <CardDescription>{vm.canHold ? 'Set why an order is on hold and when it should move. The form is on the current screen.' : 'Only Ops (Mustafa, Umair) can set hold reasons. You can see the recent list below.'}</CardDescription></CardHeader>
        {vm.canHold ? <CardContent><Button onClick={() => a.openOld('hold')} data-testid="ol-open-old"><Pencil aria-hidden />Set or change a hold</Button></CardContent> : null}
      </Card>
      <Card size="sm">
        <CardHeader><CardTitle>Recent holds</CardTitle></CardHeader>
        <CardContent>
          {!holds ? <div role="status" className="flex flex-col gap-2" data-testid="ol-holds-loading"><span className="text-sm text-muted-foreground">Loading holds...</span><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /></div>
            : !holds.ok ? <Empty testid="ol-holds-off2" title="Holds are not enabled yet." />
            : !holds.list.length ? <Empty testid="ol-holds-empty" title="No holds have been set." />
            : <ul className="flex flex-col gap-2" data-testid="ol-holds">{holds.list.map((h, i) => (
              <li key={i} data-testid="ol-hold" className="flex flex-col gap-1 rounded-lg border border-border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2"><b>{h.order}</b><Badge variant="secondary">{h.reason}</Badge></div>
                <div className="text-xs text-muted-foreground">{h.expected ? 'Expected ' + h.expected : 'No expected date'}{h.note ? ' · ' + h.note : ''}</div>
              </li>))}</ul>}
        </CardContent>
      </Card>
    </>
  )
}

export default function OrderLookup({ vm, actions }: { vm: OlVm; actions: Actions }) {
  const [tab, setTab] = useState(vm.tab || 'lookup')
  const [lateCount, setLateCount] = useState<number | null>(vm.late ? vm.late.rows.length : null)
  const [seen, setSeen] = useState<Set<string>>(() => new Set([vm.tab || 'lookup']))
  const pick = (t: string) => { setTab(t); setSeen(s => (s.has(t) ? s : new Set(s).add(t))); actions.setTab(t) }
  const onCount = useCallback((n: number | null) => setLateCount(n), [])
  return (
    <div data-testid="kit-order-lookup" className="mx-auto flex max-w-5xl flex-col gap-4 p-1 pb-32 text-foreground sm:pb-24">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <Badge variant="outline" data-testid="ol-mode">{vm.canHold ? <><Pencil aria-hidden />Can set holds</> : <><Lock aria-hidden />Read only</>}</Badge>
        <span>Support lookup. No customer details are shown on this screen.</span>
      </div>
      <div role="tablist" aria-label="Order lookup sections" className="flex w-full gap-1 self-start overflow-x-auto rounded-lg bg-muted p-1 sm:w-auto">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} data-tab={k} onClick={() => pick(k)}
            className={'flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-md px-1.5 text-[13px] font-medium whitespace-nowrap sm:flex-none sm:px-3 sm:text-sm ' + (tab === k ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground')}>
            {label}{k === 'late' && lateCount != null ? <Badge variant="secondary" data-testid="ol-tab-count" className="max-sm:px-1.5 max-sm:[&>svg]:hidden"><Clock aria-hidden />{num(lateCount)}</Badge> : null}
          </button>
        ))}
      </div>
      {/* a tab is drawn the first time it is opened and then only hidden, so its search, filters and shown part survive a switch */}
      {seen.has('lookup') ? <div role="tabpanel" hidden={tab !== 'lookup'} className="flex flex-col gap-4"><LookupTab vm={vm} a={actions} /></div> : null}
      {seen.has('late') ? <div role="tabpanel" hidden={tab !== 'late'} className="flex flex-col gap-4"><LateTab vm={vm} a={actions} onCount={onCount} /></div> : null}
      {seen.has('hold') ? <div role="tabpanel" hidden={tab !== 'hold'} className="flex flex-col gap-4"><HoldsTab vm={vm} a={actions} /></div> : null}
    </div>
  )
}
