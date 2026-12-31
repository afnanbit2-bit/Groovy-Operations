import { useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleButton } from '@/components/ui/toggle-button'
import { Badge } from '@/components/ui/badge'
import { num, rs } from '@/logic/courier.js'
import { ageGroups, filterParcels, pipelineActions, sortRows } from '@/logic/courier-more.js'
import { ActionCard, Bars, Chip, Columns, Empty, HowCounted, More, SearchBox, Section, SortHead, Tile, usePhone, type Sort, type Tone } from '@/screens/courier/parts/blocks'
import { ParcelSheet, type PxRow } from '@/screens/courier/parts/ParcelSheet'
import { PostexFrame, type FrameActions, type FrameVm } from '@/screens/courier/parts/PostexFrame'

// PostEx, Pipeline: where every parcel is now. VIEW ONLY. Totals are _postexPipeline's, stages are psStage's, colours psTone's (js/fulfillment.js, js/parcel-stage.js).
type Stage = { key: string; label: string; n: number; cod: number; flight: boolean; tone: Tone }
type Pipe = { total: number; inFlight: number; codFlight: number; delivered: number; returned: number; back: number; cancelled: number; stages: Stage[]; raw: { status: string; labels: string[]; unknown: boolean; n: number }[]; mode: string }
type Vm = FrameVm & { page: number; pipe?: Pipe }
type Actions = FrameActions & { rows: () => PxRow[]; copy: (t: string) => void; remember: (s: { mode: string }) => void }
const VIEWS = [['stages', 'Stages'], ['parcels', 'Parcels'], ['raw', 'Raw statuses']] as const

export default function PostexPipeline({ vm, actions }: { vm: Vm; actions: Actions }) {
  return <PostexFrame vm={vm} actions={actions} tab="pipeline" onTab={actions.tab} testid="kit-px-pipeline">{vm.pipe ? <Body vm={vm} p={vm.pipe} a={actions} /> : null}</PostexFrame>
}

function Body({ vm, p, a }: { vm: Vm; p: Pipe; a: Actions }) {
  const [view, setView] = useState('stages')
  const [mode, setMode] = useState(p.mode)
  const [stage, setStage] = useState('flight')
  const [q, setQ] = useState('')
  const views = useRef<HTMLDivElement>(null)
  const rows = useMemo(() => a.rows(), [a, vm.parcels, p.total])   // eslint-disable-line react-hooks/exhaustive-deps
  const ages = useMemo(() => ageGroups(rows.filter(r => r.flight), (r: PxRow) => r.days, (r: PxRow) => r.cod), [rows])
  const open = (key: string) => { setStage(key); setQ(''); setView('parcels'); requestAnimationFrame(() => views.current?.scrollIntoView({ block: 'start' })) }
  const bars = p.stages.filter(s => s.n > 0 && (mode === 'all' || s.flight))
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[15px] text-muted-foreground">Where every PostEx parcel is now, and the cash still on the road.</p>
      <ActionCard items={pipelineActions(p)} onShow={open} help="Parcels that were tried and not delivered, are not booked yet, or carry a status the app does not know. The app has no day limit for a slow parcel, so age alone never puts one here." />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
        <Tile testid="t-flight" label="In flight now" value={num(p.inFlight)} sub="still moving" />
        <Tile testid="t-cod" label="COD in flight" value={rs(p.codFlight)} sub="not collected yet" />
        <Tile testid="t-delivered" label="Delivered" value={num(p.delivered)} />
        <Tile testid="t-returned" label="Returned" value={num(p.returned)} sub="back with us" />
        <Tile testid="t-back" label="On the way back" value={num(p.back)} sub="not back yet" />
        <Tile testid="t-cancelled" label="Cancelled" value={num(p.cancelled)} />
      </div>
      <div ref={views} className="flex scroll-mt-20 flex-wrap gap-2" role="group" aria-label="Show">
        {VIEWS.map(([k, l]) => <ToggleButton key={k} className="h-11 sm:h-10" pressed={view === k} data-view={k} onClick={() => setView(k)}>{l}</ToggleButton>)}
      </div>
      {view === 'stages' ? (
        <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
          <Section testid="stages" title="Parcels by stage" sub={'Share of all ' + num(p.total) + ' parcels'}
            extra={<div className="flex gap-2 pt-1" role="group" aria-label="Stages shown">{[['all', 'All'], ['flight', 'In flight only']].map(([k, l]) => <ToggleButton key={k} className="h-11 sm:h-10" pressed={mode === k} data-mode={k} onClick={() => { setMode(k); a.remember({ mode: k }) }}>{l}</ToggleButton>)}</div>}>
            {bars.length ? <Bars testid="stage" rows={bars.map(s => ({ key: s.key, label: s.label, value: s.n, text: num(s.n), note: Math.round((100 * s.n) / (p.total || 1)) + '%', tone: s.tone }))} /> : <Empty title="No parcels in this view." />}
          </Section>
          <Section testid="ages" title="How long in flight" sub="Days since pickup, or since booking when there is no pickup date">
            {p.inFlight ? <Columns testid="age" rows={ages.map(g => ({ key: g.label, label: g.label, value: g.n, text: num(g.n) }))} /> : <Empty title="Nothing is in flight." />}
          </Section>
        </div>
      ) : view === 'parcels' ? <Parcels rows={rows} stages={p.stages} stage={stage} setStage={setStage} q={q} setQ={setQ} size={vm.page} a={a} /> : <Raw p={p} />}
      <HowCounted title="How each number is counted">
        <p>A parcel's stage comes from PostEx's own status text. If a final category (delivered, returned, cancelled) disagrees with a moving status, the final one wins.</p>
        <p>In flight = not booked, booked, picked up, at warehouse, in transit, out for delivery or attempted. "Delivery En-Route" is still in flight.</p>
        <p>A parcel on its way back is not in flight and not returned until it is back.</p>
      </HowCounted>
    </div>
  )
}

function Parcels({ rows, stages, stage, setStage, q, setQ, size, a }: { rows: PxRow[]; stages: Stage[]; stage: string; setStage: (s: string) => void; q: string; setQ: (s: string) => void; size: number; a: Actions }) {
  const phone = usePhone()
  const [sort, setSort] = useState<Sort>({ key: 'days', dir: 'desc' })
  const [shown, setShown] = useState(size)
  const [row, setRow] = useState<PxRow | null>(null)
  const list = useMemo(() => sortRows(filterParcels(rows, { q, stage }), sort.key, sort.dir) as PxRow[], [rows, q, stage, sort])
  const pick = (s: string) => { setStage(s); setShown(size) }
  const opts = [['flight', 'In flight'], ['all', 'All'], ...stages.filter(s => s.n > 0).map(s => [s.key, s.label])]
  return (
    <Section testid="parcels" title="Parcels">
      <SearchBox id="px-q" label="Order, tracking or city" value={q} onChange={v => { setQ(v); setShown(size) }} />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Stage">{opts.map(([k, l]) => <ToggleButton key={k} className="h-11 sm:h-10" pressed={stage === k} data-stage={k} onClick={() => pick(k)}>{l}</ToggleButton>)}</div>
      {!list.length ? <Empty title="No parcels match.">{q ? <Button variant="outline" className="h-11 sm:h-10" onClick={() => setQ('')}>Clear the search</Button> : null}</Empty> : phone ? (
        <ul className="flex flex-col gap-2">
          {list.slice(0, shown).map(r => (
            <li key={r.id}><button type="button" data-testid="px-row" className="flex w-full flex-col gap-2 rounded-xl border p-3 text-left text-[15px]" onClick={() => setRow(r)}>
              <span className="flex items-start justify-between gap-2"><b className="font-semibold">{r.ref || r.trk}</b><Chip tone={r.tone} label={r.label} /></span>
              <span className="flex justify-between gap-2 text-muted-foreground"><span className="min-w-0 [overflow-wrap:anywhere]">{r.city || 'No city'} · {rs(r.cod)}</span>{r.days != null ? <span className="shrink-0">{r.days} days</span> : null}</span>
            </button></li>
          ))}
        </ul>
      ) : (
        <Table>
          <TableHeader><TableRow><SortHead k="ref" label="Order" sort={sort} onSort={setSort} /><SortHead k="city" label="City" sort={sort} onSort={setSort} /><SortHead k="label" label="Stage" sort={sort} onSort={setSort} /><SortHead k="cod" label="COD" sort={sort} onSort={setSort} right /><SortHead k="booked" label="Booked" sort={sort} onSort={setSort} /><SortHead k="days" label="Days in flight" sort={sort} onSort={setSort} right /></TableRow></TableHeader>
          <TableBody>
            {list.slice(0, shown).map(r => (
              <TableRow key={r.id} data-testid="px-row" className="text-[15px]">
                <TableCell><Button variant="link" className="h-11 sm:h-10 px-0 text-[15px]" onClick={() => setRow(r)}>{r.ref || r.trk}</Button><div className="text-sm text-muted-foreground">{r.trk}</div></TableCell>
                <TableCell>{r.city || '-'}</TableCell><TableCell><Chip tone={r.tone} label={r.label} /></TableCell>
                <TableCell className="text-right tabular-nums">{rs(r.cod)}</TableCell><TableCell className="whitespace-nowrap">{r.bookedText}</TableCell><TableCell className="text-right tabular-nums">{r.days == null ? '-' : r.days}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <More shown={shown} total={list.length} size={size} onMore={setShown} />
      <ParcelSheet row={row} onClose={() => setRow(null)} onCopy={a.copy} />
    </Section>
  )
}

function Raw({ p }: { p: Pipe }) {
  return (
    <Section testid="raw" title="Raw statuses" sub="The exact words PostEx sends, and the stage the app gives them. One status can map to two stages, because the category is read too.">
      <Table>
        <TableHeader><TableRow><TableHead className="whitespace-normal">PostEx status</TableHead><TableHead className="whitespace-normal">Stage in the app</TableHead><TableHead className="text-right">Parcels</TableHead></TableRow></TableHeader>
        <TableBody>{p.raw.map(r => <TableRow key={r.status} data-testid="raw-row" className="text-[15px]"><TableCell className="whitespace-normal">{r.status}</TableCell><TableCell className="whitespace-normal">{r.unknown ? <Badge variant="outline" className="h-auto py-1 whitespace-normal">Unknown, please report</Badge> : r.labels.join(' or ')}</TableCell><TableCell className="text-right tabular-nums">{num(r.n)}</TableCell></TableRow>)}</TableBody>
      </Table>
    </Section>
  )
}
