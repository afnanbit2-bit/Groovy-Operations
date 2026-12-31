import { useCallback, useEffect, useMemo, useState } from 'react'
import { BoxesIcon, ChevronRightIcon, ClockIcon, PauseCircleIcon, PlusIcon, RefreshCwIcon, TruckIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  HUB_LOAD_ERROR, HUB_PACKING_NOTE, HUB_REASON_LABEL, HUB_REFRESH_NOTE, HUB_VIEWS, HUB_VIEW_LABEL,
  hubBoard, hubCanHold, hubCanSwitch, hubDateLabel, hubDefaultView, hubExpected, hubShipShort, hubSummaryToData, hubToday,
} from '@/logic/hub-orders.js'
import { gv } from './art'
import { HubPill } from './parts'
import OrderSheet, { cardGarmentsOf, Tiles } from './OrderSheet'
import type { OrdersData, OrdersLoad, OrdersSource } from './orders-types'

// Hub Today, the orders: the headline, the "Viewing as" preview (owners only), the three columns (a segmented control on a phone), the quiet bank-payment line and the order sheet.
// Every rule is in logic/hub-orders.js; this file only draws. A tap on an order opens its sheet. Nothing here is red; "Past ideal time" and "Due today" are yellow chips.

type Row = ReturnType<typeof hubBoard>['rows'][number]
type Col = ReturnType<typeof hubToday>['cols'][number]
const PAGE = 20   // cards drawn per column before "Show N more": the courier column can hold hundreds
const CINFO: Record<string, { icon: typeof BoxesIcon; g: string; sub: string }> = {
  wait: { icon: BoxesIcon, g: 'ops', sub: 'Not yet booked with a courier' },
  hold: { icon: PauseCircleIcon, g: 'own', sub: 'Orders with a reason attached' },
  courier: { icon: TruckIcon, g: 'perf', sub: 'Picked up or on the way' },
  cust: { icon: PauseCircleIcon, g: 'own', sub: 'Address, confirmation' },
}
const SHORT: Record<string, string> = { 'Waiting to go out': 'Waiting', 'With the courier': 'Courier', 'Waiting on a customer': 'Customer', 'Has to leave': 'To leave' }

function DueChip({ r }: { r: Row }) {
  if (r.col === 'courier') return null
  if (r.due === 'today') return <HubPill tone="pending" word="Due today" />
  if (r.due === 'past' && r.col === 'wait') return <HubPill tone="pending" word="Past ideal time" />   // a held order is waiting on purpose: only "Due today" is said there
  return null
}

function Card({ r, can, onOpen }: { r: Row; can: boolean; onOpen: () => void }) {
  const noReason = r.col === 'hold' && !r.reason
  const sub = r.col === 'courier' ? hubShipShort(r) : r.col === 'hold' ? [r.reason ? HUB_REASON_LABEL[r.reason as keyof typeof HUB_REASON_LABEL] : 'No reason added yet', hubExpected(r)].filter(Boolean).join(', ') : `${r.payText}${r.confirmed === false ? ' · Not confirmed yet' : ''}`
  return (
    <div data-order={r.key} data-col={r.col} className="rounded-xl bg-card p-2.5 ring-1 ring-foreground/10 transition hover:ring-foreground/30 focus-within:ring-foreground/30">
      <button type="button" onClick={onOpen} aria-label={`Open order ${r.name}`} className="flex w-full items-center gap-2.5 rounded-lg text-start focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
        <span data-garment={cardGarmentsOf(r)[0].kind} className="relative flex shrink-0">
          <Tiles items={cardGarmentsOf(r)} />
          {!r.items.length && r.lineCount > 1 ? <span data-more={r.lineCount - 1} aria-label={`${r.lineCount - 1} more item${r.lineCount - 1 === 1 ? '' : 's'}`} className="absolute -bottom-1 -end-1 grid h-4 min-w-4 place-items-center rounded-full bg-foreground px-1 text-[10px] font-semibold leading-none text-background ring-2 ring-card">+{r.lineCount - 1}</span> : null}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-sm font-medium">{r.name}</span><DueChip r={r} /></span>
          <span className={`mt-0.5 block text-xs text-muted-foreground ${r.col === 'hold' ? '' : 'truncate'}`}>{sub}</span>
        </span>
        <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
      {noReason && can ? <div className="mt-2 ps-1"><Button size="xs" variant="outline" onClick={onOpen}><PlusIcon />Add a reason</Button></div> : null}
    </div>
  )
}

function MoreRows({ rows, can, open }: { rows: Row[]; can: boolean; open: (r: Row) => void }) {
  const [shown, setShown] = useState(PAGE)
  return (
    <>
      {rows.slice(0, shown).map((r: Row) => <Card key={r.key} r={r} can={can} onOpen={() => open(r)} />)}
      {rows.length > shown ? <Button variant="ghost" size="sm" className="self-start" onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, rows.length - shown)} more of {rows.length - shown}</Button> : null}
    </>
  )
}

type Group = { title: string; count: number; rows: Row[] }
/** A second list inside a column, closed until it is pressed, with its own count. */
function RowGroup({ g, can, open }: { g: Group; can: boolean; open: (r: Row) => void }) {
  const [on, setOn] = useState(false)
  return (
    <div data-testid="hub-col-group" className="mt-1 flex flex-col gap-2">
      <button type="button" aria-expanded={on} onClick={() => setOn((v) => !v)} data-testid="hub-group-toggle" className="flex min-h-9 items-center justify-between gap-2 rounded-xl bg-card/60 px-3 text-start text-sm font-medium focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-black/20">
        <span className="flex items-center gap-1.5"><ChevronRightIcon aria-hidden className={`size-4 shrink-0 ${on ? 'rotate-90' : ''}`} />{g.title}</span>{' '}<span data-testid="hub-group-count" className="tabular-nums text-xs text-muted-foreground">{g.count}</span>
      </button>
      {on ? <MoreRows rows={g.rows} can={can} open={open} /> : null}
    </div>
  )
}

function Column({ c, active, can, open }: { c: Col; active: boolean; can: boolean; open: (r: Row) => void }) {
  const info = CINFO[c.k] ?? CINFO.wait
  const I = info.icon
  const [shown, setShown] = useState(PAGE)
  const { more, groups } = c as Col & { more?: Group; groups?: Group[] }
  const lists = [...(more && more.count ? [more] : []), ...(groups ?? [])]
  const sub = c.sub || info.sub
  return (
    <section aria-label={c.title} data-testid={`hub-col-${c.k}`} data-active={active ? '1' : '0'} style={gv(info.g)} className={`${active ? 'flex' : 'hidden'} min-w-0 flex-col gap-2 rounded-2xl p-2.5 gtint md:flex`}>
      <header className="px-0.5">
        <div className="flex items-center gap-2"><I aria-hidden className="size-4" /><h4 className="text-sm font-semibold">{c.title}</h4><span data-testid="hub-col-count" className="rounded-full bg-card/70 px-2 text-xs tabular-nums text-foreground dark:bg-black/25 dark:text-inherit">{c.count}</span></div>
        <p className="mt-0.5 text-xs opacity-90">{sub}</p>
        <p data-testid="hub-col-updated" className="mt-0.5 flex items-center gap-1 text-xs opacity-80"><ClockIcon aria-hidden className="size-3" />{c.updated}</p>
      </header>
      {c.rows.length ? c.rows.slice(0, shown).map((r: Row) => <Card key={r.key} r={r} can={can} onOpen={() => open(r)} />) : <div className="rounded-xl bg-card/60 p-3 text-xs dark:bg-black/20">Nothing here right now</div>}
      {c.rows.length > shown ? <Button variant="ghost" size="sm" className="self-start" data-testid="hub-col-more" onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, c.rows.length - shown)} more of {c.rows.length - shown}</Button> : null}
      {lists.map((g) => <RowGroup key={g.title} g={g} can={can} open={open} />)}
    </section>
  )
}

export default function OrdersBoard({ me, role, readOnly, source, sample, say }: { me?: string; role?: string; readOnly: boolean; source: OrdersSource; sample: boolean; say: (m: string) => void }) {
  const [data, setData] = useState<OrdersData | null>(null)
  const [failed, setFailed] = useState(false)
  const [view, setView] = useState<string>(() => hubDefaultView(me, role))
  const [seg, setSeg] = useState('wait')
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [bankOpen, setBankOpen] = useState(false)
  const can = hubCanHold(me, readOnly)

  const load = useCallback((force: boolean) => {
    setFailed(false)
    source.load(force).then((d) => setData('summary' in d ? (hubSummaryToData((d as OrdersLoad).summary, (d as OrdersLoad).overlay, (d as OrdersLoad).now) as OrdersData) : d), () => setFailed(true))
  }, [source])
  useEffect(() => { load(false) }, [load])

  const missing = !!data && data.generatedAt === null   // no summary document yet: say so, never claim "nothing due" from an empty board
  const board = useMemo(() => (data ? hubBoard(data) : null), [data])
  const t = useMemo(() => (board ? hubToday(board, view) : null), [board, view])
  const open = board && openKey ? board.rows.find((r) => r.key === openKey) ?? null : null
  // the sheet stays on the order after a hold is saved (the order moved column, the sheet follows it by key)
  const onSaved = (b: { id: string; doc: NonNullable<OrdersData['holds'][string]> }) => setData((d) => (d ? { ...d, holds: { ...d.holds, [b.id]: b.doc } } : d))

  const segKeys = t ? t.cols.map((c) => c.k) : []
  const segOn = segKeys.indexOf(seg) > -1 ? seg : segKeys[0]

  return (
    <>
      <section data-testid="hub-headline" className="hub-headline relative overflow-hidden rounded-3xl p-5 md:p-7" aria-label="Headline">
        <p className="text-sm opacity-70">{data ? hubDateLabel(data.now) : 'Today'}</p>
        {t && !missing ? (
          <h3 className="mt-1 text-4xl font-semibold leading-[1.02] tracking-tight md:text-6xl"><span data-testid="hub-h1">{t.h1}</span>{t.h2 ? <><br /><span data-testid="hub-h2" className="hub-a-on-dark">{t.h2}</span></> : null}</h3>
        ) : (
          <h3 className="mt-1 text-4xl font-semibold leading-[1.02] tracking-tight md:text-6xl">{failed ? 'Today’s orders' : missing ? 'Today’s orders' : 'Loading today’s orders'}<span className="hub-a-on-dark">{failed || missing ? '' : '.'}</span></h3>
        )}
      </section>

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          {hubCanSwitch(me) ? (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Viewing as" data-testid="hub-viewas">
              <span className="text-xs text-muted-foreground">Viewing as <span className="hidden sm:inline">(a preview of how each person sees Today)</span></span>
              <div className="inline-flex rounded-full bg-muted p-0.5">
                {HUB_VIEWS.map((v: string) => <button key={v} type="button" aria-pressed={view === v} data-view={v} onClick={() => setView(v)} className={`min-h-8 rounded-full px-3 py-1 text-sm transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${view === v ? 'bg-card font-medium shadow-xs' : 'text-muted-foreground hover:text-foreground'}`}>{HUB_VIEW_LABEL[v as keyof typeof HUB_VIEW_LABEL]}</button>)}
              </div>
            </div>
          ) : <span />}
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><RefreshCwIcon aria-hidden className="size-3" />{HUB_REFRESH_NOTE}{sample ? <span data-testid="hub-sample-tag" className="rounded-full bg-muted px-2 py-0.5 font-medium text-foreground">Sample orders</span> : null}</p>
        </div>

        {failed ? (
          <button type="button" data-testid="hub-orders-error" onClick={() => load(true)} className="rounded-2xl bg-muted/60 p-4 text-start text-sm focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">{HUB_LOAD_ERROR}</button>
        ) : missing ? (
          <div data-testid="hub-orders-notice" role="status" className="rounded-2xl bg-muted/60 p-4 text-sm">{data?.notice}</div>
        ) : !t ? (
          <div data-testid="hub-orders-loading" role="status" className="rounded-2xl bg-muted/60 p-4 text-sm text-muted-foreground">Loading orders. The first load can take a little while.</div>
        ) : (
          <>
            {data?.notice ? <p data-testid="hub-orders-notice" role="status" className="rounded-2xl bg-muted/60 p-3 text-sm">{data.notice}</p> : null}
            {t.cols.length > 1 ? (
              <div className="grid gap-0.5 rounded-full bg-muted p-0.5 md:hidden" style={{ gridTemplateColumns: `repeat(${t.cols.length}, minmax(0, 1fr))` }} role="group" aria-label="Columns" data-testid="hub-seg">
                {t.cols.map((c) => <button key={c.k} type="button" aria-pressed={segOn === c.k} data-seg={c.k} onClick={() => setSeg(c.k)} className={`min-h-9 rounded-full px-1 py-1.5 text-xs transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${segOn === c.k ? 'bg-card font-medium shadow-xs' : 'text-muted-foreground'}`}>{SHORT[c.title] ?? c.title} <span className="tabular-nums">{c.count}</span></button>)}
              </div>
            ) : null}
            <div data-testid="hub-cols" className={`grid gap-3 ${t.cols.length > 1 ? 'md:grid-cols-3' : ''}`}>
              {t.cols.map((c) => <Column key={`${view}-${c.k}`} c={c} active={t.cols.length === 1 || segOn === c.k} can={can} open={(r) => setOpenKey(r.key)} />)}
            </div>
            {t.olderText ? <p data-testid="hub-older" className="text-xs text-muted-foreground">{t.olderText}</p> : null}
            {t.restNote ? <p data-testid="hub-rest" className="rounded-2xl bg-muted/60 p-3 text-sm text-muted-foreground">{t.restNote}</p> : null}
            {t.bank.n ? <button type="button" data-testid="hub-bank" onClick={() => setBankOpen(true)} className="w-fit rounded text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">{t.bank.text}</button> : null}
          </>
        )}
        <p className="text-xs text-muted-foreground">{HUB_PACKING_NOTE}</p>
      </div>

      <Dialog open={bankOpen} onOpenChange={setBankOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Waiting for a bank payment</DialogTitle><DialogDescription>These orders are not counted as ready to go out until the payment is in.</DialogDescription></DialogHeader>
          <ul data-testid="hub-bank-list" className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto p-1">
            {(t?.bank.rows ?? []).map((r: Row) => <li key={r.key}><Card r={r} can={false} onOpen={() => { setBankOpen(false); setOpenKey(r.key) }} /></li>)}
          </ul>
        </DialogContent>
      </Dialog>

      <OrderSheet row={open} me={me} readOnly={readOnly} can={can} source={source} onClose={() => setOpenKey(null)} onSaved={onSaved} say={say} />
    </>
  )
}

