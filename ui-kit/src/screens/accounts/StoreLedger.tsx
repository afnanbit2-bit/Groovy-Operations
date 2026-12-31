import type React from 'react'
import { useEffect, useRef } from 'react'
import { Download, Paperclip } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { StatusChip } from '@/components/StatusChip'

// Store Accounts, Ledger page body: tiles, alerts, book tabs, filters and the table. VIEW ONLY. The old js/store-accounts.js computes every number
// (the same functions its own page uses) and keeps the page state (book, period, filters, page); every button here calls the function today's button calls.
type Row = Record<string, any>
type Tile = { key: string; label: string; value: number; danger: boolean; sub?: string }
type Seg = { b?: boolean; t: string }
export type StoreLedgerVm = {
  tiles: Tile[]
  alerts: { k: string; segs: Seg[]; go: string }[]
  moreAlerts: number
  views: { key: string; label: string }[]
  view: string
  book: boolean
  payablesView: boolean
  accounts: { key: string; short: string }[]
  period: { preset: string; from: string; to: string; label: string }
  types: { key: string; label: string }[]
  vendors: { id: string; name: string }[]
  filter: { type: string; vendor: string; q: string }
  focusQ: boolean
  rows: Row[]
  opening: number | null
  closing: number | null
  total: number
  tin: number
  tout: number
  sums: Record<string, number>
  page: number
  pages: number
  periodLabel: string
  filtered: boolean
}
type Actions = {
  setView: (v: string) => void
  setPeriod: (p: string) => void
  setRange: (k: string, v: string) => void
  setFilter: (k: string, v: string) => void
  search: (v: string) => void
  pageNav: (n: number) => void
  open: (id: string) => void
  exportXlsx: () => void
  alertGo: (go: string) => void
  openOld: () => void
}

const pkr = (n: number) => (n < 0 ? '−' : '') + '₨' + Math.abs(Math.round(n || 0)).toLocaleString('en-PK')
const signed = (n: number) => (!n ? '' : (n > 0 ? '+' : '−') + '₨' + Math.abs(Math.round(n)).toLocaleString('en-PK'))
const PERIODS: [string, string][] = [['month', 'This month'], ['last', 'Last month'], ['3m', 'Last 3 months'], ['year', 'This year'], ['all', 'All time'], ['custom', 'Custom range…']]
const tone = (k: string) => (k === 'urgent' ? 'uncleared' : k === 'warn' ? 'pending' : 'cleared')

function Chips({ r }: { r: Row }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {r.photo ? <Paperclip aria-label="Receipt attached" className="text-muted-foreground size-3.5" /> : null}
      {r.pending ? <StatusChip tone="pending" label="Pending" /> : null}
      {r.void ? <StatusChip tone="uncleared" label="Void" /> : null}
      {r.review ? <StatusChip tone="uncleared" label="Review" /> : null}
      {r.stockBad ? <StatusChip tone="uncleared" label="Stock not posted" /> : null}
      {r.stockOk ? <StatusChip tone="cleared" label="Stock posted" /> : null}
      {r.edits ? <span className="text-muted-foreground text-xs">edited {r.edits}×</span> : null}
    </span>
  )
}

export default function StoreLedger({ vm, actions }: { vm: StoreLedgerVm; actions: Actions }) {
  const qRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const i = qRef.current
    if (vm.focusQ && i) { i.focus(); try { i.setSelectionRange(i.value.length, i.value.length) } catch { /* not a text input */ } }
  }, [vm.focusQ])
  const { rows, book } = vm
  const cols = vm.payablesView ? ['Purchases', 'Payments', 'Balance owed'] : book ? ['In', 'Out', 'Balance'] : [...vm.accounts.map(a => a.short), 'Credit', 'Amount']
  const num = 'text-right tabular-nums'
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {vm.tiles.map(t => {
          const inner = (
            <CardContent className="space-y-1">
              <div className="text-muted-foreground text-xs">{t.label}</div>
              <div className={`text-xl font-semibold tabular-nums ${t.danger ? 'text-destructive' : ''}`}>{pkr(t.value)}</div>
              {t.sub ? <div className="text-muted-foreground text-xs">{t.sub}</div> : null}
            </CardContent>
          )
          const go = vm.accounts.some(a => a.key === t.key) ? () => actions.setView(t.key) : t.key === 'runners' ? () => actions.setFilter('type', 'float_out') : null
          return <Card key={t.key}>{go ? <button type="button" className="w-full text-left" onClick={go}>{inner}</button> : inner}</Card>
        })}
      </div>
      {vm.alerts.length ? (
        <div className="space-y-2">
          {vm.alerts.map((a, i) => (
            <button key={i} type="button" className="w-full text-left" onClick={() => actions.alertGo(a.go)}>
              <Alert variant={a.k === 'urgent' ? 'destructive' : 'default'}>
                <AlertDescription className="flex items-start gap-2">
                  <StatusChip tone={tone(a.k) as 'cleared' | 'pending' | 'uncleared'} label={a.k === 'urgent' ? 'Act' : a.k === 'warn' ? 'Check' : 'Note'} />
                  <span>{a.segs.map((s, j) => (s.b ? <b key={j}>{s.t}</b> : <span key={j}>{s.t}</span>))}</span>
                </AlertDescription>
              </Alert>
            </button>
          ))}
          {vm.moreAlerts ? <p className="text-muted-foreground text-sm">+{vm.moreAlerts} more</p> : null}
        </div>
      ) : null}
      <Card>
        <CardContent className="space-y-3">
          <div role="tablist" aria-label="Book" className="flex flex-wrap gap-1">
            {vm.views.map(v => (
              <Button key={v.key} role="tab" aria-selected={vm.view === v.key} size="sm" variant={vm.view === v.key ? 'default' : 'outline'} onClick={() => actions.setView(v.key)}>{v.label}</Button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={vm.period.preset} onValueChange={v => actions.setPeriod(v ?? 'month')}>
              <SelectTrigger aria-label="Period" className="w-44"><SelectValue>{PERIODS.find(p => p[0] === vm.period.preset)?.[1]}</SelectValue></SelectTrigger>
              <SelectContent>{PERIODS.map(p => <SelectItem key={p[0]} value={p[0]}>{p[1]}</SelectItem>)}</SelectContent>
            </Select>
            {vm.period.preset === 'custom' ? (
              <>
                <Input aria-label="From" type="date" className="w-40" value={vm.period.from} onChange={e => actions.setRange('from', e.target.value)} />
                <Input aria-label="To" type="date" className="w-40" value={vm.period.to} onChange={e => actions.setRange('to', e.target.value)} />
              </>
            ) : null}
            <Select value={vm.filter.type || 'all'} onValueChange={v => actions.setFilter('type', !v || v === 'all' ? '' : v)}>
              <SelectTrigger aria-label="Type" className="w-44"><SelectValue>{vm.filter.type ? vm.types.find(t => t.key === vm.filter.type)?.label : 'All types'}</SelectValue></SelectTrigger>
              <SelectContent><SelectItem value="all">All types</SelectItem>{vm.types.map(t => <SelectItem key={t.key} value={t.key}>{t.label}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={vm.filter.vendor || 'all'} onValueChange={v => actions.setFilter('vendor', !v || v === 'all' ? '' : v)}>
              <SelectTrigger aria-label="Vendor" className="w-44"><SelectValue>{vm.filter.vendor ? vm.vendors.find(v => v.id === vm.filter.vendor)?.name : 'All vendors'}</SelectValue></SelectTrigger>
              <SelectContent><SelectItem value="all">All vendors</SelectItem>{vm.vendors.map(v => <SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>)}</SelectContent>
            </Select>
            <Input id="acct-q" ref={qRef} type="search" aria-label="Search particulars, ref, note" className="min-w-52 flex-1" placeholder="Search particulars, ref, note" defaultValue={vm.filter.q} onChange={e => actions.search(e.target.value)} />
            <Button variant="outline" onClick={actions.exportXlsx}><Download /> Excel</Button>
          </div>

          {/* phone: one card per entry; the table below is for wider screens */}
          <ul className="divide-border divide-y md:hidden">
            {rows.length === 0 ? <li className="text-muted-foreground py-6 text-center text-sm">No entries for {vm.periodLabel}{vm.filtered ? ' with these filters' : ''}.</li> : null}
            {rows.map(r => (
              <li key={r.id}>
                <button type="button" onClick={() => actions.open(r.id)} className={`flex w-full items-start justify-between gap-3 py-3 text-left ${r.void ? 'opacity-60' : ''}`}>
                  <div className="min-w-0">
                    <div className="text-muted-foreground text-xs">{r.date} · {r.type}</div>
                    <div className="truncate text-sm font-medium">{r.particulars}</div>
                    <div className="text-muted-foreground truncate text-xs">{[r.who, r.ref, r.source].filter(Boolean).join(' · ')}</div>
                    <div className="mt-1"><Chips r={r} /></div>
                  </div>
                  <div className="text-right tabular-nums">
                    {vm.book ? (
                      <>
                        <div className={r.inn ? 'text-success font-semibold' : r.out ? 'text-destructive font-semibold' : ''}>{r.inn ? '+' + pkr(r.inn) : r.out ? '−' + pkr(r.out) : ''}</div>
                        {r.bal != null ? <div className="text-muted-foreground text-xs">bal {pkr(r.bal)}</div> : null}
                      </>
                    ) : <div className="font-semibold">{pkr(r.amount)}</div>}
                  </div>
                </button>
              </li>
            ))}
          </ul>

          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  {['Date', 'Particulars', 'Vendor / person', 'Ref', 'Source'].map(c => <TableHead key={c}>{c}</TableHead>)}
                  {cols.map(c => <TableHead key={c} className="text-right">{c}</TableHead>)}
                  <TableHead><span className="sr-only">Flags</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 ? <TableRow><TableCell colSpan={cols.length + 6} className="text-muted-foreground py-8 text-center">No entries for {vm.periodLabel}{vm.filtered ? ' with these filters' : ''}.</TableCell></TableRow> : null}
                {rows.map(r => (
                  <TableRow key={r.id} tabIndex={0} className={`cursor-pointer ${r.void ? 'opacity-60' : ''}`} onClick={() => actions.open(r.id)} onKeyDown={(e: React.KeyboardEvent) => { if (e.key === 'Enter') actions.open(r.id) }}>
                    <TableCell className="whitespace-nowrap">{r.date}</TableCell>
                    <TableCell><span className="text-muted-foreground mr-1 text-xs">{r.type}</span>{r.particulars}</TableCell>
                    <TableCell>{r.who}</TableCell>
                    <TableCell className="text-muted-foreground">{r.ref}</TableCell>
                    <TableCell>{r.source}</TableCell>
                    {vm.book ? (
                      <>
                        <TableCell className={`${num} text-success`}>{r.inn ? pkr(r.inn) : ''}</TableCell>
                        <TableCell className={`${num} text-destructive`}>{r.out ? pkr(r.out) : ''}</TableCell>
                        <TableCell className={`${num} font-medium`}>{r.bal != null ? pkr(r.bal) : ''}</TableCell>
                      </>
                    ) : (
                      <>
                        {vm.accounts.map(a => <TableCell key={a.key} className={num}>{signed(r.fx[a.key])}</TableCell>)}
                        <TableCell className={num}>{signed(r.fx.payable)}</TableCell>
                        <TableCell className={`${num} font-medium`}>{pkr(r.amount)}</TableCell>
                      </>
                    )}
                    <TableCell><Chips r={r} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                {vm.book ? (
                  <>
                    <TableRow><TableCell colSpan={vm.payablesView ? 7 : 7}>Opening {vm.periodLabel}</TableCell><TableCell className={`${num}`}>{vm.opening != null ? pkr(vm.opening) : '—'}</TableCell><TableCell /></TableRow>
                    <TableRow><TableCell colSpan={5}>Period totals · {vm.total} entr{vm.total === 1 ? 'y' : 'ies'}</TableCell><TableCell className={num}>{pkr(vm.tin)}</TableCell><TableCell className={num}>{pkr(vm.tout)}</TableCell><TableCell className={num}>{vm.closing != null ? pkr(vm.closing) : '—'}</TableCell><TableCell /></TableRow>
                  </>
                ) : (
                  <TableRow><TableCell colSpan={5}>Period net · {vm.total} entr{vm.total === 1 ? 'y' : 'ies'}</TableCell>{vm.accounts.map(a => <TableCell key={a.key} className={num}>{signed(vm.sums[a.key]) || '—'}</TableCell>)}<TableCell className={num}>{signed(vm.sums.pay) || '—'}</TableCell><TableCell /><TableCell /><TableCell /></TableRow>
                )}
              </TableFooter>
            </Table>
          </div>
          {vm.pages > 1 ? (
            <div className="flex items-center justify-between gap-2 text-sm">
              <Button variant="outline" size="sm" disabled={vm.page === 0} onClick={() => actions.pageNav(vm.page - 1)}>← Newer</Button>
              <span>Page {vm.page + 1} / {vm.pages}</span>
              <Button variant="outline" size="sm" disabled={vm.page >= vm.pages - 1} onClick={() => actions.pageNav(vm.page + 1)}>Older →</Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
      <div><Button variant="ghost" size="sm" onClick={actions.openOld}>Open today's screen</Button></div>
    </div>
  )
}
