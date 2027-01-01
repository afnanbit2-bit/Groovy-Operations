import { useState } from 'react'
import { Plus, Search } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { StatusChip } from '@/components/StatusChip'
import { MKT_PAGE_SIZE, MKT_STATUSES, MKT_TIER_FILTERS, creatorPage, creatorStats, fmtNum, fmtPct, pkr, statusLabel, tierChip } from '@/logic/marketing'
import { Gated, Pager, Tile, Tiles, dash } from './parts/common'

// Creator Database. VIEW ONLY: js/marketing.js loads the data and runs every action through the old modals.
export default function MarketingCreators({ vm, actions }: { vm: Record<string, any>; actions: Record<string, (...a: any[]) => any> }) {
  const [flt, setFlt] = useState<Record<string, any>>({ q: '', view: 'all', tier: 'all', status: 'all', page: 1, ...(vm.filter || {}) })
  const set = (p: Record<string, any>) => { const n = { ...flt, page: 1, ...p }; setFlt(n); actions.saveFilter(n) }
  const go = (page: number) => { const n = { ...flt, page }; setFlt(n); actions.saveFilter(n) }
  return (
    <Gated vm={vm as any} actions={actions as any} title="Creator Database">
      {(() => {
        const creators = vm.creators || []
        const st = creatorStats(creators)
        const pg = creatorPage(creators, flt, vm.pageSize || MKT_PAGE_SIZE)
        const acc = vm.access || {}
        return (
          <div className="space-y-4">
            {vm.scoringFailed ? <StatusChip tone="uncleared" label="The scoring settings could not be read: tiers may be out of date" /> : null}
            <Tiles cols={6}>
              <Tile label="Creators" value={String(st.total)} sub={`${st.active} active`} />
              <Tile label="Tier A" value={String(st.tierA)} />
              <Tile label="Tier B" value={String(st.tierB)} />
              <Tile label="Tier C" value={String(st.tierC)} sub={`${st.belowThreshold} below threshold`} />
              <Tile label="Unscored" value={String(st.unscored)} />
              <Tile label="Incomplete" value={String(st.incomplete)} sub="missing profile fields" bad={st.incomplete > 0} />
            </Tiles>
            <Card>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Button onClick={() => actions.addCreator()}><Plus /> Add creator</Button>
                  <Button variant="outline" onClick={() => actions.openImport()}>Import</Button>
                  <Button variant="outline" onClick={() => actions.openIgBulk()}>Instagram numbers</Button>
                  <Button variant="outline" onClick={() => actions.openNicheTags()}>Niche tags</Button>
                  {acc.canEditScoring ? <Button variant="outline" onClick={() => actions.openScoring()}>Scoring</Button> : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-52 flex-1">
                    <Search aria-hidden className="text-muted-foreground absolute top-2.5 left-2.5 size-4" />
                    <Input type="search" aria-label="Search creators" className="pl-8" placeholder="Name, handle, city or niche" value={flt.q} onChange={e => set({ q: e.target.value })} />
                  </div>
                  <Select value={flt.view} onValueChange={v => set({ view: v ?? 'all' })}>
                    <SelectTrigger aria-label="View" className="w-40"><SelectValue>{flt.view === 'incomplete' ? 'Incomplete only' : 'All creators'}</SelectValue></SelectTrigger>
                    <SelectContent><SelectItem value="all">All creators</SelectItem><SelectItem value="incomplete">Incomplete only</SelectItem></SelectContent>
                  </Select>
                  <Select value={flt.tier} onValueChange={v => set({ tier: v ?? 'all' })}>
                    <SelectTrigger aria-label="Tier" className="w-40"><SelectValue>{MKT_TIER_FILTERS.find((t: any) => t[0] === flt.tier)?.[1]}</SelectValue></SelectTrigger>
                    <SelectContent>{MKT_TIER_FILTERS.map((t: any) => <SelectItem key={t[0]} value={t[0]}>{t[1]}</SelectItem>)}</SelectContent>
                  </Select>
                  <Select value={flt.status} onValueChange={v => set({ status: v ?? 'all' })}>
                    <SelectTrigger aria-label="Status" className="w-40"><SelectValue>{flt.status === 'all' ? 'Any status' : statusLabel(flt.status)}</SelectValue></SelectTrigger>
                    <SelectContent><SelectItem value="all">Any status</SelectItem>{MKT_STATUSES.map((s: any) => <SelectItem key={s.k} value={s.k}>{s.label}</SelectItem>)}</SelectContent>
                  </Select>
                </div>

                <ul className="divide-border divide-y md:hidden">
                  {pg.rows.length === 0 ? <li className="text-muted-foreground py-6 text-center text-sm">{creators.length ? 'No creator matches these filters.' : 'No creators yet. Add the first one, or import a list.'}</li> : null}
                  {pg.rows.map((c: any) => {
                    const t = tierChip(c)
                    return (
                      <li key={c.id}>
                        <button type="button" className="flex w-full items-start justify-between gap-3 py-3 text-left" onClick={() => actions.openCreator(c.id)}>
                          <div className="min-w-0"><div className="font-medium">{c.name || c.ig_handle}</div><div className="text-muted-foreground truncate text-xs">@{c.ig_handle}{c.city ? ' · ' + c.city : ''} · {fmtNum(c.follower_count)} followers</div>{c.missing.length ? <div className="text-xs">Missing: {c.missing.join(', ')}</div> : null}</div>
                          <div className="text-right"><Badge variant="outline">{t.label}{t.manual ? ' (manual)' : ''}</Badge><div className="text-muted-foreground mt-1 text-xs">{statusLabel(c.status)}</div></div>
                        </button>
                      </li>
                    )
                  })}
                </ul>

                <div className="hidden md:block">
                  <Table>
                    <TableHeader><TableRow>{['Creator', 'City', 'Tier', 'Score', 'Status'].map(h => <TableHead key={h}>{h}</TableHead>)}{['Followers', 'Avg views', 'Engagement', 'Spent', 'Code uses'].map(h => <TableHead key={h} className="text-right">{h}</TableHead>)}<TableHead>Missing</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {pg.rows.length === 0 ? <TableRow><TableCell colSpan={11} className="text-muted-foreground py-8 text-center">{creators.length ? 'No creator matches these filters.' : 'No creators yet. Add the first one, or import a list.'}</TableCell></TableRow> : null}
                      {pg.rows.map((c: any) => {
                        const t = tierChip(c)
                        return (
                          <TableRow key={c.id} tabIndex={0} className="cursor-pointer" onClick={() => actions.openCreator(c.id)} onKeyDown={e => { if (e.key === 'Enter') actions.openCreator(c.id) }}>
                            <TableCell><div className="font-medium">{c.name || c.ig_handle}</div><div className="text-muted-foreground text-xs">@{c.ig_handle}{c.tiktok_handle ? ' · tt @' + c.tiktok_handle : ''}</div></TableCell>
                            <TableCell>{dash(c.city)}</TableCell>
                            <TableCell title={t.manual ? `Set by hand (formula says ${t.formula}). ${t.reason}` : ''}><Badge variant="outline">{t.label}{t.manual ? ' (manual)' : ''}</Badge></TableCell>
                            <TableCell className="tabular-nums">{dash(c.score)}</TableCell>
                            <TableCell>{statusLabel(c.status)}</TableCell>
                            <TableCell className="text-right tabular-nums">{fmtNum(c.follower_count)}</TableCell>
                            <TableCell className="text-right tabular-nums">{fmtNum(c.avg_views)}</TableCell>
                            <TableCell className="text-right tabular-nums">{fmtPct(c.engagement_rate)}</TableCell>
                            <TableCell className="text-right tabular-nums">{vm.spentByCreator ? pkr(vm.spentByCreator[c.id] || 0) : '…'}</TableCell>
                            <TableCell className="text-right tabular-nums">{vm.codeUsesByCreator ? vm.codeUsesByCreator[c.id] || 0 : '…'}</TableCell>
                            <TableCell className="text-xs">{c.missing.length ? c.missing.join(', ') : ''}</TableCell>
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
