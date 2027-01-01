import { useState } from 'react'
import { Plus, Search } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { StatusChip } from '@/components/StatusChip'
import { MKT_DISPATCH_STATUSES, MKT_PAGE_SIZE, day7Chip, dayLabel, dispatchMonths, dispatchPage, dispatchProductsText, dispStatusLabel, dispatchStats } from '@/logic/marketing'
import { Gated, Pager, Tile, Tiles, dash } from './parts/common'

// Dispatch Log. VIEW ONLY: every action opens the old modal that does the write.
export default function MarketingDispatches({ vm, actions }: { vm: Record<string, any>; actions: Record<string, (...a: any[]) => any> }) {
  const [flt, setFlt] = useState<Record<string, any>>({ q: '', status: 'all', month: 'all', since: '', page: 1, ...(vm.filter || {}) })
  const set = (p: Record<string, any>) => { const n = { ...flt, page: 1, ...p }; setFlt(n); actions.saveFilter(n) }
  const go = (page: number) => { const n = { ...flt, page }; setFlt(n); actions.saveFilter(n) }
  return (
    <Gated vm={vm as any} actions={actions as any} title="Dispatch Log">
      {(() => {
        const all = vm.dispatches || [], creators = vm.creators || [], now = vm.now
        const st = dispatchStats(all, now)
        const pg = dispatchPage(all, creators, { ...flt, now }, vm.pageSize || MKT_PAGE_SIZE)
        const cById = new Map<string, any>(creators.map((c: any) => [c.id, c]))
        const months = dispatchMonths(all)
        const statusOpts: [string, string][] = [['all', 'Any status'], ['awaiting', 'Awaiting content'], ['day7', 'Day 7 due'], ...MKT_DISPATCH_STATUSES.map((s: any) => [s.k, s.label] as [string, string])]
        return (
          <div className="space-y-4">
            <Tiles cols={6}>
              <Tile label="Dispatches" value={String(st.total)} />
              <Tile label="Last 7 days" value={String(st.thisWeek)} />
              <Tile label="Awaiting content" value={String(st.awaiting)} />
              <Tile label="Day 7 due" value={String(st.day7Due)} bad={st.day7Due > 0} />
              <Tile label="Content received" value={String(st.received)} />
              <Tile label="On hold (stock)" value={String(st.onHold)} />
            </Tiles>
            <Card>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Button onClick={() => actions.logDispatch()}><Plus /> Log a dispatch</Button>
                  <div className="relative min-w-52 flex-1">
                    <Search aria-hidden className="text-muted-foreground absolute top-2.5 left-2.5 size-4" />
                    <Input type="search" aria-label="Search dispatches" className="pl-8" placeholder="Creator, handle, collection or product" value={flt.q} onChange={e => set({ q: e.target.value })} />
                  </div>
                  <Select value={flt.status} onValueChange={v => set({ status: v ?? 'all' })}>
                    <SelectTrigger aria-label="Status" className="w-48"><SelectValue>{statusOpts.find(o => o[0] === flt.status)?.[1]}</SelectValue></SelectTrigger>
                    <SelectContent>{statusOpts.map(o => <SelectItem key={o[0]} value={o[0]}>{o[1]}</SelectItem>)}</SelectContent>
                  </Select>
                  <Select value={flt.month} onValueChange={v => set({ month: v ?? 'all' })}>
                    <SelectTrigger aria-label="Month" className="w-44"><SelectValue>{flt.month === 'all' ? 'Any month' : months.find(m => m.key === flt.month)?.label}</SelectValue></SelectTrigger>
                    <SelectContent><SelectItem value="all">Any month</SelectItem>{months.map(m => <SelectItem key={m.key} value={m.key}>{m.label}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <ul className="divide-border divide-y md:hidden">
                  {pg.rows.length === 0 ? <li className="text-muted-foreground py-6 text-center text-sm">{all.length ? 'No dispatch matches these filters.' : 'No dispatches yet. Log the first one.'}</li> : null}
                  {pg.rows.map((d: any) => {
                    const c = cById.get(d.creator_id) || {}
                    return (
                      <li key={d.id}><button type="button" className="flex w-full items-start justify-between gap-3 py-3 text-left" onClick={() => actions.openDispatch(d.id, d.creator_id)}>
                        <div className="min-w-0"><div className="font-medium">{c.name || c.ig_handle || 'Unknown creator'}</div><div className="text-muted-foreground truncate text-xs">{dayLabel(d.date_of_dispatch)} · {dispatchProductsText(d) || d.collection_sent || '—'}</div></div>
                        <div className="text-right"><Badge variant="outline">{dispStatusLabel(d.status)}</Badge></div>
                      </button></li>
                    )
                  })}
                </ul>
                <div className="hidden md:block">
                  <Table>
                    <TableHeader><TableRow>{['Date', 'Creator', 'Collection / products', 'Type', 'Status', 'Day 7', 'Post'].map(h => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader>
                    <TableBody>
                      {pg.rows.length === 0 ? <TableRow><TableCell colSpan={7} className="text-muted-foreground py-8 text-center">{all.length ? 'No dispatch matches these filters.' : 'No dispatches yet. Log the first one.'}</TableCell></TableRow> : null}
                      {pg.rows.map((d: any) => {
                        const c = cById.get(d.creator_id) || {}
                        const d7 = day7Chip(d, now)
                        return (
                          <TableRow key={d.id} tabIndex={0} className="cursor-pointer" onClick={() => actions.openDispatch(d.id, d.creator_id)} onKeyDown={e => { if (e.key === 'Enter') actions.openDispatch(d.id, d.creator_id) }}>
                            <TableCell className="whitespace-nowrap">{dayLabel(d.date_of_dispatch)}</TableCell>
                            <TableCell><div className="font-medium">{c.name || c.ig_handle || 'Unknown creator'}</div>{c.ig_handle ? <div className="text-muted-foreground text-xs">@{c.ig_handle}</div> : null}</TableCell>
                            <TableCell className="max-w-72 truncate">{[d.collection_sent, dispatchProductsText(d)].filter(Boolean).join(' · ') || '—'}</TableCell>
                            <TableCell>{d.type === 'paid_pr' ? 'Paid PR' : 'Organic'}</TableCell>
                            <TableCell>{dispStatusLabel(d.status)}</TableCell>
                            <TableCell>{d7.kind === 'captured' ? <StatusChip tone="cleared" label="Captured" /> : d7.kind === 'due' ? <StatusChip tone="uncleared" label={d7.text} /> : d7.kind === 'waiting' ? <StatusChip tone="pending" label={d7.text} /> : '—'}</TableCell>
                            <TableCell>{dash(d.link_to_post ? 'Yes' : '')}</TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>
                <Pager page={pg.page} pages={pg.pages} onPage={go} shown={pg.rows.length} matched={pg.matched} />
              </CardContent>
            </Card>
          </div>
        )
      })()}
    </Gated>
  )
}
