import { useMemo, useState } from 'react'
import { AlertTriangle, FlaskConical, RefreshCw } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleButton } from '@/components/ui/toggle-button'
import { num } from '@/logic/courier.js'
import { matches, sortRows } from '@/logic/courier-more.js'
import { Bars, Chip, Empty, Facts, HowCounted, More, SearchBox, Section, SortHead, Tile, usePhone, type Sort, type Tone } from '@/screens/courier/parts/blocks'
import { Portal } from '@/screens/bridge/parts/Portal'

// Courier Performance, Bridge: parcels booked with Bridge and where they are. VIEW ONLY. Counts and stages are js/bridge.js's (brgSummary, brgStage).
type Row = { id: string; order: string; tracking: string; test: boolean; city: string; cod: number; codText: string; stage: string; label: string; tone: Tone; raw: string; groups: string[]; updated: number; updatedText: string; bookedText: string; by: string; message: string }
type Vm = { loading: boolean; err: string; busy: boolean; mode: string; testRows: boolean; total: number; moving: number; delivered: number; returned: number; needsCheck: number; codMoving: string; syncText: string; full: number; portal: string; page: number; filter: string; stages: { key: string; label: string; n: number; tone: Tone }[]; rows: Row[] }
type Actions = { refresh: () => void; act: (n: string, v?: string) => void }
const VIEWS = [['all', 'All'], ['moving', 'Moving'], ['delivered', 'Delivered'], ['returns', 'Returns'], ['cancelled', 'Cancelled'], ['check', 'Check needed']]

export default function BridgeParcels({ vm, actions: a }: { vm: Vm; actions: Actions }) {
  const phone = usePhone()
  const [view, setView] = useState(vm.filter || 'all')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Sort>({ key: '', dir: 'desc' })
  const [shown, setShown] = useState(vm.page)
  const [row, setRow] = useState<Row | null>(null)
  const list = useMemo(() => {
    const l = vm.rows.filter(r => (view === 'all' || r.groups.indexOf(view) > -1) && matches(q, [r.order, r.tracking, r.city, r.label]))
    return (sort.key ? sortRows(l, sort.key, sort.dir) : l) as Row[]
  }, [vm.rows, view, q, sort])
  const pick = (v: string) => { setView(v); setShown(vm.page); a.act('secFilter', v) }
  if (vm.loading) return <div data-testid="kit-brg-parcels" data-state="loading" role="status" aria-label="Loading Bridge parcels" className="flex flex-col gap-3"><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-20" />)}</div><Skeleton className="h-72" /></div>
  const refresh = <Button variant="outline" className="h-11 sm:h-10 self-start" data-testid="refresh" disabled={vm.busy} onClick={a.refresh}><RefreshCw aria-hidden className={vm.busy ? 'animate-spin' : ''} />{vm.busy ? 'Refreshing...' : 'Refresh'}</Button>
  return (
    <div data-testid="kit-brg-parcels" className="flex flex-col gap-4 pb-32 text-foreground sm:pb-24">
      <p className="text-[15px] text-muted-foreground">Parcels booked with Bridge from Order Lookup, and where they are.</p>
      {vm.err ? <Alert variant="destructive" data-testid="err"><AlertTriangle aria-hidden /><AlertTitle>{vm.err === 'rules' ? 'Parcel records are not readable yet' : 'Bridge parcels could not be read'}</AlertTitle><AlertDescription className="flex flex-col items-start gap-2">{vm.err === 'rules' ? 'The read rule for bridge_parcels has not been published. Nothing is wrong with the parcels themselves.' : 'This is not an empty list.' + (vm.total ? ' The parcels below are from the last good read.' : '')}{vm.err === 'rules' ? null : <Button variant="outline" className="h-11 sm:h-10 text-foreground" data-testid="retry" onClick={a.refresh}>Try again</Button>}</AlertDescription></Alert> : null}
      {vm.mode === 'standin' || (vm.mode === 'unknown' && vm.testRows) ? <Alert data-testid="standin" className="border-transparent bg-warning-soft text-warning-soft-foreground *:data-[slot=alert-description]:text-warning-soft-foreground"><FlaskConical aria-hidden /><AlertTitle>{vm.mode === 'standin' ? 'Stand-in mode: test parcels only' : 'Some rows are test parcels'}</AlertTitle><AlertDescription>{vm.mode === 'standin' ? 'Rows marked Test are fake. Real parcels appear once booking is switched on.' : 'They are marked Test in the list.'}</AlertDescription></Alert> : null}
      {vm.needsCheck ? <Alert variant="destructive" data-testid="needs-check"><AlertTriangle aria-hidden /><AlertTitle>{num(vm.needsCheck)} {vm.needsCheck === 1 ? 'parcel needs' : 'parcels need'} a check</AlertTitle><AlertDescription className="flex flex-col items-start gap-2">Bridge's answer could not be read. Look for {vm.needsCheck === 1 ? 'it' : 'them'} in the Bridge portal.<span className="flex flex-wrap gap-2"><Button variant="outline" className="h-11 sm:h-10 text-foreground" data-testid="show-check" onClick={() => pick('check')}>Show</Button><Portal href={vm.portal} button>Bridge portal</Portal></span></AlertDescription></Alert> : null}
      {vm.err && !vm.total ? null : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
            <Tile testid="t-total" label="Parcels" value={num(vm.total)} sub={vm.full ? 'the newest ' + num(vm.full) + ' only' : undefined} /><Tile testid="t-moving" label="Still moving" value={num(vm.moving)} sub={vm.codMoving + ' COD'} /><Tile testid="t-delivered" label="Delivered" value={num(vm.delivered)} /><Tile testid="t-returned" label="Returned" value={num(vm.returned)} sub="or on the way back" />
          </div>
          <Section testid="where" title="Where parcels are" sub={vm.syncText + '. Statuses are fetched every 30 minutes, not live.'}><Bars testid="stage" rows={vm.stages.map(s => ({ key: s.key, label: s.label, value: s.n, text: num(s.n), tone: s.tone }))} />{refresh}</Section>
          <Section testid="parcels" title="Parcels">
            {vm.total ? <><SearchBox id="brg-q" label="Order, tracking or city" value={q} onChange={v => { setQ(v); setShown(vm.page) }} />
              <div className="flex flex-wrap gap-2" role="group" aria-label="Parcels shown">{VIEWS.map(([k, l]) => <ToggleButton key={k} className="h-11 sm:h-10" pressed={view === k} data-view={k} onClick={() => pick(k)}>{l}</ToggleButton>)}</div></> : null}
            {!list.length ? <Empty title={vm.total ? 'No parcels in this view.' : 'No Bridge parcels yet.'}>{vm.total ? null : 'Book one from Order Lookup.'}</Empty> : phone ? (
              <ul className="flex flex-col gap-2">{list.slice(0, shown).map(r => <li key={r.id}><button type="button" data-testid="brg-row" className="flex w-full flex-col gap-2 rounded-xl border p-3 text-left text-[15px]" onClick={() => setRow(r)}>
                <span className="flex items-start justify-between gap-2"><span className="flex flex-wrap items-center gap-2"><b className="font-semibold">{r.order}</b>{r.test ? <Badge variant="outline">Test</Badge> : null}</span><Chip tone={r.tone} label={r.label} /></span>
                <span className="flex justify-between gap-2 text-muted-foreground"><span className="min-w-0 [overflow-wrap:anywhere]">{r.city || 'City not saved'} · {r.codText}</span><span className="shrink-0">{r.updatedText}</span></span></button></li>)}</ul>
            ) : (
              <Table><TableHeader><TableRow><SortHead k="order" label="Order" sort={sort} onSort={setSort} /><SortHead k="tracking" label="Tracking" sort={sort} onSort={setSort} /><SortHead k="city" label="City" sort={sort} onSort={setSort} /><SortHead k="cod" label="COD" sort={sort} onSort={setSort} right /><SortHead k="label" label="Status" sort={sort} onSort={setSort} /><SortHead k="updated" label="Updated" sort={sort} onSort={setSort} /></TableRow></TableHeader>
                <TableBody>{list.slice(0, shown).map(r => <TableRow key={r.id} data-testid="brg-row" className="text-[15px]"><TableCell><Button variant="link" className="h-11 sm:h-10 px-0 text-[15px]" onClick={() => setRow(r)}>{r.order}</Button></TableCell><TableCell>{r.tracking || 'None'}{r.test ? <Badge variant="outline" className="ml-2">Test</Badge> : null}</TableCell><TableCell>{r.city || 'Not saved'}</TableCell><TableCell className="text-right tabular-nums">{r.codText}</TableCell><TableCell><Chip tone={r.tone} label={r.label} /></TableCell><TableCell className="whitespace-nowrap">{r.updatedText}</TableCell></TableRow>)}</TableBody></Table>
            )}
            <More shown={shown} total={list.length} size={vm.page} onMore={setShown} />
          </Section>
        </>
      )}
      <HowCounted title="What is not shown here"><p>Complaints, COD settlement, invoices and the full advice list are in the <Portal href={vm.portal}>Bridge portal</Portal></p><p>To cancel a parcel, print its label or tell Bridge what to do with it, open the order in Order Lookup.</p></HowCounted>
      <Sheet open={!!row} onOpenChange={o => { if (!o) setRow(null) }}>
        <SheetContent side={phone ? 'bottom' : 'right'} className={phone ? 'max-h-[88dvh]' : 'w-full sm:max-w-md'} data-testid="brg-sheet">
          {row ? <><SheetHeader className="pr-14"><SheetTitle className="text-lg">{row.order}</SheetTitle><SheetDescription className="text-[15px]">{row.test ? 'Test parcel' : 'Bridge parcel'} {row.tracking}</SheetDescription></SheetHeader>
            <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-4 pb-6"><div><Chip tone={row.tone} label={row.label} /></div><Facts rows={[['Bridge says', row.raw || 'Nothing yet'], ['City', row.city || 'Not saved'], ['COD', row.codText], ['Booked', row.bookedText + ' by ' + row.by], ['Updated', row.updatedText], ...(row.message ? [['Message', row.message] as [string, string]] : [])]} /></div></> : null}
        </SheetContent>
      </Sheet>
    </div>
  )
}
