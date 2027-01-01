import { useMemo, useRef, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleButton } from '@/components/ui/toggle-button'
import { StatusChip } from '@/components/StatusChip'
import { num, rs } from '@/logic/courier.js'
import { filterReceipts, receiptActions, receiptCleared, recentPayouts, rsSigned, shortRs, sortRows } from '@/logic/courier-more.js'
import { ActionCard, Columns, Empty, Facts, HowCounted, More, SearchBox, Section, SortHead, Tile, usePhone, type Sort } from '@/screens/courier/parts/blocks'
import type { PxRow } from '@/screens/courier/parts/ParcelSheet'
import { PostexFrame, type FrameActions, type FrameVm } from '@/screens/courier/parts/PostexFrame'

// PostEx, Cash payment receipts (CPR). VIEW ONLY. Receipts, payouts and progress are _postexCPRs'. Matching against PostEx's paper is done by eye and
// nothing about it is stored, so a receipt is only ever Open or Cleared (PostEx's own `settle` mark on its shipments).
type Rec = { cpr: string; day: string; date: string; n: number; delivered: number; returned: number; gross: number; net: number; settled: number }
type Receipts = { withCpr: number; eligible: number; pct: number; fetching: boolean; list: Rec[] }
type Vm = FrameVm & { page: number; receipts?: Receipts }
type Actions = FrameActions & { rows: () => PxRow[]; copy: (t: string) => void; fetchCpr: () => void }

export default function PostexReceipts({ vm, actions }: { vm: Vm; actions: Actions }) {
  return <PostexFrame vm={vm} actions={actions} tab="cpr" onTab={actions.tab} testid="kit-px-receipts">{vm.receipts ? <Body vm={vm} r={vm.receipts} a={actions} /> : null}</PostexFrame>
}
const State = ({ c }: { c: Rec }) => (receiptCleared(c) ? <StatusChip tone="cleared" label="Cleared" /> : <StatusChip tone="pending" label="Open" />)

function Body({ vm, r, a }: { vm: Vm; r: Receipts; a: Actions }) {
  const phone = usePhone()
  const [q, setQ] = useState('')
  const [view, setView] = useState('all')
  const [sort, setSort] = useState<Sort>({ key: 'day', dir: 'desc' })
  const [shown, setShown] = useState(vm.page)
  const [rec, setRec] = useState<Rec | null>(null)
  const listTop = useRef<HTMLDivElement>(null)
  const list = useMemo(() => sortRows(filterReceipts(r.list, { q, view }), sort.key, sort.dir) as Rec[], [r.list, q, view, sort])
  const pays = recentPayouts(r.list, phone ? 5 : 10) as Rec[]
  const act = (key: string) => { if (key === 'fetch') a.fetchCpr(); else { setView('open'); setQ(''); requestAnimationFrame(() => listTop.current?.scrollIntoView({ block: 'start' })) } }
  const fetchBtn = <Button variant="outline" className="h-11 sm:h-10 self-start" disabled={r.fetching} data-testid="fetch" onClick={a.fetchCpr}><Download aria-hidden />{r.fetching ? 'Fetching...' : 'Fetch CPR now'}</Button>
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[15px] text-muted-foreground">Each Cash Payment Receipt from PostEx, rebuilt from its parcels, to check against the PostEx paper.</p>
      <ActionCard items={receiptActions(r).filter((x: { key: string }) => x.key !== 'fetch' || !r.fetching)} onShow={act} showLabel={k => (k === 'fetch' ? 'Fetch CPR now' : 'Show')} help="Receipts PostEx has not fully settled, and finished parcels whose receipt number has not been fetched yet." />
      <Section testid="progress" title="Receipt numbers fetched" sub={num(r.withCpr) + ' of ' + num(r.eligible) + ' delivered or returned parcels have one'}>
        <div role="progressbar" aria-valuenow={r.pct} aria-valuemin={0} aria-valuemax={100} aria-label="Parcels with a receipt number" className="h-3 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: r.pct + '%' }} /></div>
        {fetchBtn}
      </Section>
      {!r.list.length ? <Empty title="No receipts yet.">Press Fetch CPR now, or wait for the daily run. Then press Sync now.</Empty> : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:gap-3">
            <Tile testid="t-receipts" label="Receipts" value={num(r.list.length)} sub={num(r.list.reduce((s, c) => s + c.n, 0)) + ' shipments'} />
            <Tile testid="t-payout" label="Total net payout" value={rsSigned(r.list.reduce((s, c) => s + c.net, 0))} sub="PostEx to you" />
          </div>
          {pays.length > 1 ? <Section testid="payouts" title="Net payout per receipt" sub={'The last ' + pays.length + ' receipts with a date, oldest first'}><Columns testid="pay" rows={pays.map(c => ({ key: c.cpr, label: c.date.replace(/,? \d{4}$/, ''), value: c.net, text: shortRs(c.net) }))} /></Section> : null}
          <div ref={listTop} className="scroll-mt-20">
            <Section testid="receipts" title="Receipts">
              <SearchBox id="cpr-q" label="Receipt number or date" value={q} onChange={v => { setQ(v); setShown(vm.page) }} />
              <div className="flex flex-wrap gap-2" role="group" aria-label="Receipts shown">{[['all', 'All'], ['open', 'Open'], ['cleared', 'Cleared'], ['returns', 'Returns only']].map(([k, l]) => <ToggleButton key={k} className="h-11 sm:h-10" pressed={view === k} data-view={k} onClick={() => { setView(k); setShown(vm.page) }}>{l}</ToggleButton>)}</div>
              {!list.length ? <Empty title="No receipts match.">{q ? <Button variant="outline" className="h-11 sm:h-10" onClick={() => setQ('')}>Clear the search</Button> : null}</Empty> : phone ? (
                <ul className="flex flex-col gap-2">{list.slice(0, shown).map(c => (
                  <li key={c.cpr}><button type="button" data-testid="cpr-row" className="flex w-full flex-col gap-2 rounded-xl border p-3 text-left text-[15px]" onClick={() => setRec(c)}>
                    <span className="flex items-start justify-between gap-2"><b className="min-w-0 font-semibold [overflow-wrap:anywhere]">{c.cpr}</b><State c={c} /></span>
                    <span className="flex justify-between gap-2"><span className="text-muted-foreground">{c.date} · {num(c.n)} shipments</span><b className="font-semibold tabular-nums">{rsSigned(c.net)}</b></span>
                  </button></li>))}</ul>
              ) : (
                <Table>
                  <TableHeader><TableRow><SortHead k="cpr" label="Receipt" sort={sort} onSort={setSort} /><SortHead k="day" label="Paid on" sort={sort} onSort={setSort} /><SortHead k="n" label="Shipments" sort={sort} onSort={setSort} right /><SortHead k="delivered" label="Delivered" sort={sort} onSort={setSort} right /><SortHead k="returned" label="Returned" sort={sort} onSort={setSort} right /><SortHead k="net" label="Net payout" sort={sort} onSort={setSort} right /><SortHead k="settled" label="Settled" sort={sort} onSort={setSort} /></TableRow></TableHeader>
                  <TableBody>{list.slice(0, shown).map(c => (
                    <TableRow key={c.cpr} data-testid="cpr-row" className="text-[15px]"><TableCell><Button variant="link" className="h-11 sm:h-10 px-0 text-[15px]" onClick={() => setRec(c)}>{c.cpr}</Button></TableCell><TableCell className="whitespace-nowrap">{c.date}</TableCell><TableCell className="text-right tabular-nums">{num(c.n)}</TableCell><TableCell className="text-right tabular-nums">{num(c.delivered)}</TableCell><TableCell className="text-right tabular-nums">{num(c.returned)}</TableCell><TableCell className="text-right font-medium tabular-nums">{rsSigned(c.net)}</TableCell><TableCell><State c={c} /></TableCell></TableRow>))}</TableBody>
                </Table>
              )}
              <More shown={shown} total={list.length} size={vm.page} onMore={setShown} />
            </Section>
          </div>
        </>
      )}
      <HowCounted title="How each number is counted">
        <p>Net payout = collected COD, less shipping and GST, over every shipment on the receipt. A return collects nothing but is still charged. Compare it with "Net Total" on the PostEx receipt.</p>
        <p>Cleared = PostEx has marked every shipment on the receipt as settled. Open = not all of them yet. The app does not record who checked a receipt.</p>
      </HowCounted>
      <ReceiptSheet rec={rec} a={a} phone={phone} onClose={() => setRec(null)} />
    </div>
  )
}

function ReceiptSheet({ rec, a, phone, onClose }: { rec: Rec | null; a: Actions; phone: boolean; onClose: () => void }) {
  const ships = useMemo(() => (rec ? a.rows().filter(r => r.cpr === rec.cpr) : []), [rec, a])
  return (
    <Sheet open={!!rec} onOpenChange={o => { if (!o) onClose() }}>
      <SheetContent side={phone ? 'bottom' : 'right'} className={phone ? 'max-h-[88dvh]' : 'w-full sm:max-w-lg'} data-testid="cpr-sheet">
        {rec ? (
          <>
            <SheetHeader className="pr-14"><SheetTitle className="text-lg [overflow-wrap:anywhere]">{rec.cpr}</SheetTitle><SheetDescription className="text-[15px]">Cash Payment Receipt, {rec.day ? 'paid on ' + rec.date : 'no date yet'}</SheetDescription></SheetHeader>
            <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-4">
              <div><State c={rec} /></div>
              <Facts rows={[['Net payout', <b key="n" className="font-semibold">{rsSigned(rec.net)}</b>], ['COD collected', rs(rec.gross)], ['Charges', rs(rec.gross - rec.net)], ['Shipments', num(rec.n) + ' (' + num(rec.delivered) + ' delivered, ' + num(rec.returned) + ' returned)'], ['Settled', num(rec.settled) + ' of ' + num(rec.n)]]} />
              <ul className="flex flex-col" aria-label="Shipments on this receipt">
                {ships.map(r => <li key={r.id} data-testid="ship" className="flex items-start justify-between gap-3 border-t py-2.5 text-[15px]"><span className="min-w-0"><span className="font-medium">{r.ref || r.trk}</span><span className="block text-sm text-muted-foreground">{r.label}</span></span><span className="shrink-0 text-right tabular-nums">{rsSigned((r.kind === 'delivered' ? r.cod : 0) - r.shipFee)}</span></li>)}
              </ul>
            </div>
            <SheetFooter><Button variant="outline" className="h-11" data-testid="copy-cpr" onClick={() => a.copy(rec.cpr)}><Copy aria-hidden />Copy CPR number</Button></SheetFooter>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  )
}
