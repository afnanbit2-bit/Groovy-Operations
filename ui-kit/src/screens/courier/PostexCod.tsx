import { useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleButton } from '@/components/ui/toggle-button'
import { num, rs } from '@/logic/courier.js'
import { ageGroups, codActions, filterCod, moneyParts, rsSigned, shortRs, sortRows } from '@/logic/courier-more.js'
import { ActionCard, Bars, Chip, Columns, Empty, HowCounted, More, SearchBox, Section, SortHead, Tile, usePhone, type Sort, type Tone } from '@/screens/courier/parts/blocks'
import { ParcelSheet, type PxRow } from '@/screens/courier/parts/ParcelSheet'
import { PostexFrame, type FrameActions, type FrameVm } from '@/screens/courier/parts/PostexFrame'

// PostEx, COD: cash collected, what PostEx kept, what it still owes. VIEW ONLY. Every total is _postexCOD's; the parcel rows add up to them.
type Cod = { collected: number; inflight: number; lost: number; delFee: number; delTax: number; revFee: number; revTax: number; released: number; fees: number; net: number; outstanding: number; feeRate: number; deliveredN: number; inflightN: number; returnedN: number }
type Vm = FrameVm & { page: number; cod?: Cod }
type Actions = FrameActions & { rows: () => PxRow[]; copy: (t: string) => void }
type Part = { key: string; label: string; sign: string; value: number; tone: Tone }

export default function PostexCod({ vm, actions }: { vm: Vm; actions: Actions }) {
  return <PostexFrame vm={vm} actions={actions} tab="cod" onTab={actions.tab} testid="kit-px-cod">{vm.cod ? <Body vm={vm} c={vm.cod} a={actions} /> : null}</PostexFrame>
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return <div className={'flex items-baseline justify-between gap-3 border-t pt-2.5 text-[15px] first:border-t-0 first:pt-0 ' + (strong ? 'font-semibold' : '')}><span className={strong ? '' : 'text-muted-foreground'}>{label}</span><span className="tabular-nums" data-testid="money">{value}</span></div>
}

function Body({ vm, c, a }: { vm: Vm; c: Cod; a: Actions }) {
  const [tab, setTab] = useState('breakdown')
  const [view, setView] = useState('owed')
  const [noCpr, setNoCpr] = useState(false)
  const top = useRef<HTMLDivElement>(null)
  const rows = useMemo(() => a.rows(), [a, vm.parcels, c.net])   // eslint-disable-line react-hooks/exhaustive-deps
  const owed = useMemo(() => rows.filter(r => r.kind === 'delivered' && r.owed > 0), [rows])
  const ages = useMemo(() => ageGroups(owed, (r: PxRow) => r.sinceDone, (r: PxRow) => r.owed), [owed])
  const parts = moneyParts(c) as Part[]
  const show = (key: string) => { setNoCpr(key === 'nocpr'); setView('owed'); setTab('parcels'); requestAnimationFrame(() => top.current?.scrollIntoView({ block: 'start' })) }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[15px] text-muted-foreground">The cash PostEx collected for you, what it kept, and what it still owes.</p>
      <ActionCard items={codActions(c, rows)} onShow={show} help="Money PostEx has not released yet, and delivered parcels without a payment receipt. The app has no day limit for a payout, so nothing here says it is late." />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        <Tile testid="t-collected" label="COD collected" value={rs(c.collected)} sub={num(c.deliveredN) + ' delivered'} />
        <Tile testid="t-tocollect" label="Still to collect" value={rs(c.inflight)} sub={num(c.inflightN) + ' in flight'} />
        <Tile testid="t-fees" label="PostEx charges" value={rs(c.fees)} sub={c.feeRate.toFixed(1) + '% of collected'} />
        <Tile testid="t-net" label="Net to you" value={rsSigned(c.net)} sub="after all charges" />
      </div>
      <div ref={top} className="flex scroll-mt-20 flex-wrap gap-2" role="group" aria-label="Show">{[['breakdown', 'Breakdown'], ['parcels', 'Parcels']].map(([k, l]) => <ToggleButton key={k} className="h-11 sm:h-10" pressed={tab === k} data-view={k} onClick={() => setTab(k)}>{l}</ToggleButton>)}</div>
      {tab === 'breakdown' ? (
        <>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Section testid="money-bars" title="Where the money went" sub="Collected cash, less every PostEx charge">
              <Bars testid="part" rows={parts.map(p => ({ key: p.key, label: p.label, value: p.value, text: (p.sign === '-' && p.value ? '-' : '') + rsSigned(p.value), tone: p.tone }))} />
            </Section>
            <Section testid="owed-ages" title="Delivered parcels PostEx still owes on" sub="Rupees owed, by days since delivery">
              {owed.length ? <Columns testid="owed" rows={ages.map(g => ({ key: g.label, label: g.label, value: g.sum, text: shortRs(g.sum), note: num(g.n) }))} /> : <Empty title="Nothing is owed on a delivered parcel." />}
              {owed.length ? <p className="text-sm text-muted-foreground">k = thousand, m = million. The small number is how many parcels.</p> : null}
            </Section>
          </div>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Section testid="settlement" title="Settlement with PostEx"><div className="flex flex-col gap-2.5"><Line label="Net earned" value={rsSigned(c.net)} /><Line label="Released to you" value={rs(c.released)} /><Line label="Outstanding from PostEx" value={rsSigned(c.outstanding)} strong /></div></Section>
            <Section testid="return-cost" title="Cost of returns"><div className="flex flex-col gap-2.5"><Line label="COD not collected" value={rs(c.lost)} /><Line label="Return charges paid" value={rs(c.revFee + c.revTax)} /></div><p className="text-sm text-muted-foreground">{num(c.returnedN)} parcels returned or on their way back.</p></Section>
          </div>
        </>
      ) : <Parcels rows={rows} view={view} setView={v => { setView(v); setNoCpr(false) }} noCpr={noCpr} setNoCpr={setNoCpr} size={vm.page} a={a} />}
      <HowCounted title="How each number is counted">
        <p>Collected = COD of delivered parcels. Charges = delivery fee and tax on delivered parcels, plus the return fee and tax on returns.</p>
        <p>Outstanding = net earned, less everything PostEx has released. A return with charges still to be taken makes it smaller, so it can be less than the total owed on delivered parcels.</p>
        <p>Figures are added up from the parcel records. The bank statement is not read here.</p>
      </HowCounted>
    </div>
  )
}

function Parcels({ rows, view, setView, noCpr, setNoCpr, size, a }: { rows: PxRow[]; view: string; setView: (v: string) => void; noCpr: boolean; setNoCpr: (b: boolean) => void; size: number; a: Actions }) {
  const phone = usePhone()
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Sort>({ key: 'owed', dir: 'desc' })
  const [shown, setShown] = useState(size)
  const [row, setRow] = useState<PxRow | null>(null)
  const list = useMemo(() => (sortRows(filterCod(rows, { q, view }), sort.key, sort.dir) as PxRow[]).filter(r => !noCpr || !r.cpr), [rows, q, view, sort, noCpr])
  const sum = list.reduce((s, r) => s + r.owed, 0)
  return (
    <Section testid="parcels" title="Parcels" sub={view === 'moving' ? 'COD on these: ' + rs(list.reduce((s, r) => s + r.cod, 0)) : 'Owed on these: ' + rsSigned(sum)}>
      <SearchBox id="cod-q" label="Order, tracking or receipt" value={q} onChange={v => { setQ(v); setShown(size) }} />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Parcels shown">
        {[['owed', 'Owed to you'], ['moving', 'Not collected yet'], ['all', 'All in the sums']].map(([k, l]) => <ToggleButton key={k} className="h-11 sm:h-10" pressed={view === k} data-view={k} onClick={() => { setView(k); setShown(size) }}>{l}</ToggleButton>)}
        {view === 'owed' ? <ToggleButton className="h-11 sm:h-10" pressed={noCpr} data-view="nocpr" onClick={() => { setNoCpr(!noCpr); setShown(size) }}>No receipt yet</ToggleButton> : null}
      </div>
      {!list.length ? <Empty title="No parcels match.">{q ? <Button variant="outline" className="h-11 sm:h-10" onClick={() => setQ('')}>Clear the search</Button> : null}</Empty> : phone ? (
        <ul className="flex flex-col gap-2">
          {list.slice(0, shown).map(r => (
            <li key={r.id}><button type="button" data-testid="px-row" className="flex w-full flex-col gap-2 rounded-xl border p-3 text-left text-[15px]" onClick={() => setRow(r)}>
              <span className="flex items-start justify-between gap-2"><b className="font-semibold">{r.ref || r.trk}</b><Chip tone={r.tone} label={r.label} /></span>
              <span className="flex justify-between gap-2"><span className="text-muted-foreground">COD {rs(r.cod)}</span><span className="tabular-nums">Owed <b className="font-semibold">{rsSigned(r.owed)}</b></span></span>
            </button></li>
          ))}
        </ul>
      ) : (
        <Table>
          <TableHeader><TableRow><SortHead k="ref" label="Order" sort={sort} onSort={setSort} /><SortHead k="label" label="Stage" sort={sort} onSort={setSort} /><SortHead k="cod" label="COD" sort={sort} onSort={setSort} right /><SortHead k="fee" label="Charges" sort={sort} onSort={setSort} right /><SortHead k="released" label="Released" sort={sort} onSort={setSort} right /><SortHead k="owed" label="Owed" sort={sort} onSort={setSort} right /><SortHead k="cpr" label="Receipt" sort={sort} onSort={setSort} /></TableRow></TableHeader>
          <TableBody>
            {list.slice(0, shown).map(r => (
              <TableRow key={r.id} data-testid="px-row" className="text-[15px]">
                <TableCell><Button variant="link" className="h-11 sm:h-10 px-0 text-[15px]" onClick={() => setRow(r)}>{r.ref || r.trk}</Button></TableCell><TableCell><Chip tone={r.tone} label={r.label} /></TableCell>
                <TableCell className="text-right tabular-nums">{rs(r.cod)}</TableCell><TableCell className="text-right tabular-nums">{rs(r.fee)}</TableCell><TableCell className="text-right tabular-nums">{rs(r.released)}</TableCell><TableCell className="text-right font-medium tabular-nums">{rsSigned(r.owed)}</TableCell><TableCell>{r.cpr || 'None yet'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <More shown={shown} total={list.length} size={size} onMore={setShown} />
      <ParcelSheet row={row} money onClose={() => setRow(null)} onCopy={a.copy} />
    </Section>
  )
}
