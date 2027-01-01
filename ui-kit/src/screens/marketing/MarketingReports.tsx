import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { StatusChip } from '@/components/StatusChip'
import { fmtNum, fmtPct, mktCodesSummary, monthLabel, pkr, reportsData, shortMonth, whenLabel } from '@/logic/marketing'
import { Gated, Tile, Tiles, dash } from './parts/common'

// Reports. VIEW ONLY: the page's choices (months, organic sort, lift window) are kept in the kit's state and remembered by the old file through actions.setPrefs.
type A = Record<string, (...a: any[]) => any>
function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return <Card><CardContent className="space-y-3"><div><h3 className="font-semibold">{title}</h3>{note ? <p className="text-muted-foreground text-sm">{note}</p> : null}</div>{children}</CardContent></Card>
}
function Seg({ value, options, onChange, label }: { value: any; options: [any, string][]; onChange: (v: any) => void; label: string }) {
  return <div role="radiogroup" aria-label={label} className="flex gap-1">{options.map(o => <Button key={String(o[0])} role="radio" aria-checked={value === o[0]} size="sm" variant={value === o[0] ? 'default' : 'outline'} onClick={() => onChange(o[0])}>{o[1]}</Button>)}</div>
}
function igText(s: any): string {
  if (!s) return 'Not checked'
  if (s.configured === false) return 'Not set up: IG_ACCESS_TOKEN and META_APP_SECRET need to be added in Netlify, then a redeploy.'
  if (s.error && s.configured !== true) return s.error
  if (!s.valid) return 'Meta does not accept the token' + (s.error ? ' (' + s.error + ')' : '') + '.'
  return 'Ready: ' + (s.kind === 'page' ? 'page token' : 'user token') + ', ' + (s.days_left == null ? 'does not expire' : 'expires in ' + s.days_left + ' day' + (s.days_left === 1 ? '' : 's')) + '.' + (s.has_scope === false ? ' The token is missing instagram_basic or pages_show_list.' : '')
}
function shopText(s: any): string {
  if (!s) return 'Not checked'
  if (s.error) return s.error
  if (s.missing && s.missing.length) return 'Missing permissions: ' + s.missing.join(', ') + '.'
  return s.canCreate ? 'Ready to make discount codes.' : 'Connected, but codes cannot be made yet.'
}
const cname = (c: any) => (c ? c.name || c.ig_handle || '—' : 'Unknown creator')

export default function MarketingReports({ vm, actions }: { vm: Record<string, any>; actions: A }) {
  const [prefs, setPrefs0] = useState({ months: 6, organicSort: 'views', liftDays: 14, ...(vm.prefs || {}) })
  const setPrefs = (p: Record<string, any>) => { const n = { ...prefs, ...p }; setPrefs0(n); actions.setPrefs(n) }
  const [lift, setLift] = useState<any>(vm.lift)
  const [lifting, setLifting] = useState(false)
  const [shop, setShop] = useState<any>(vm.shopify)
  const [ig, setIg] = useState<any>(vm.instagram)
  const [busy, setBusy] = useState('')
  return (
    <Gated vm={vm as any} actions={actions as any} title="Reports">
      {(() => {
        const now = vm.now
        const rd = reportsData({ dispatches: vm.dispatches, creators: vm.creators, requests: vm.requests, codes: vm.codes, codesLoaded: vm.codesLoaded, lineItems: lift && !lift.error ? lift.lineItems : null, skuByVariant: lift?.skuByVariant, months: prefs.months, organicSort: prefs.organicSort, liftDays: prefs.liftDays, now })
        const cs = mktCodesSummary(vm.codes || [], now)
        const maxAct = Math.max(1, ...rd.activity.map((m: any) => m.organic + m.paid))
        const maxTier = Math.max(1, ...rd.tiers.map((t: any) => t.count))
        const spendTotal = rd.spend.reduce((n: number, m: any) => n + m.approved, 0)
        return (
          <div className="space-y-4">
            {vm.missing?.length ? <StatusChip tone="pending" label={`Some data is still loading or failed: ${vm.missing.join(', ')}`} /> : null}
            <Tiles cols={4}>
              <Tile label="Creators" value={String(vm.creators.length)} />
              <Tile label="Dispatches" value={String(vm.dispatches.length)} sub={rd.undated ? `${rd.undated} without a date` : undefined} />
              <Tile label="Approved Paid PR spend" value={pkr(spendTotal)} />
              <Tile label="Discount codes live" value={vm.codesLoaded ? String(cs.live) : '…'} sub={vm.codesLoaded ? `${pkr(cs.redeemedPkr)} redeemed this month` : undefined} />
            </Tiles>

            <Section title="Dispatches by month" note="Organic and Paid PR, and how many came back with a post.">
              <Seg label="Months" value={prefs.months} options={[[6, '6 months'], [12, '12 months'], [24, '24 months']]} onChange={v => setPrefs({ months: v })} />
              <ul className="space-y-1.5">
                {rd.activity.map((m: any) => (
                  <li key={m.month} className="flex items-center gap-2 text-sm">
                    <span className="w-14 shrink-0">{shortMonth(m.month)}</span>
                    <div className="bg-muted h-3 flex-1 overflow-hidden rounded"><div className="bg-primary h-full" style={{ width: `${((m.organic + m.paid) / maxAct) * 100}%` }} /></div>
                    <span className="w-48 shrink-0 text-right tabular-nums">{m.organic} organic · {m.paid} paid · {m.delivered} posted</span>
                  </li>
                ))}
              </ul>
            </Section>

            <Section title="Paid PR spend by month" note="Approved requests, by the month they were decided.">
              {rd.spend.length ? (
                <Table><TableHeader><TableRow><TableHead>Month</TableHead><TableHead className="text-right">Requests</TableHead><TableHead className="text-right">Approved</TableHead><TableHead className="text-right">Paid</TableHead><TableHead className="text-right">Not paid</TableHead></TableRow></TableHeader>
                  <TableBody>{rd.spend.map((m: any) => <TableRow key={m.month}><TableCell>{monthLabel(m.month)}</TableCell><TableCell className="text-right tabular-nums">{m.count}</TableCell><TableCell className="text-right tabular-nums">{pkr(m.approved)}</TableCell><TableCell className="text-right tabular-nums">{pkr(m.paid)}</TableCell><TableCell className={`text-right tabular-nums ${m.unpaid ? 'text-destructive' : ''}`}>{pkr(m.unpaid)}</TableCell></TableRow>)}</TableBody></Table>
              ) : <p className="text-muted-foreground text-sm">No approved requests yet.</p>}
            </Section>

            <Section title="Paid PR return" note={rd.haveCodes ? 'Revenue from the discount codes on Paid PR dispatches, against what was approved.' : 'No Paid PR discount codes yet, so creators are ranked by spend.'}>
              {rd.roi.length ? (
                <Table><TableHeader><TableRow><TableHead>Creator</TableHead><TableHead className="text-right">Paid PRs</TableHead><TableHead className="text-right">Spend</TableHead>{rd.haveCodes ? <><TableHead className="text-right">Revenue</TableHead><TableHead className="text-right">Return</TableHead></> : null}</TableRow></TableHeader>
                  <TableBody>{rd.roi.map((r: any) => <TableRow key={r.creator_id}><TableCell>{cname(r.creator)}</TableCell><TableCell className="text-right tabular-nums">{r.paidPrs}</TableCell><TableCell className="text-right tabular-nums">{pkr(r.spend)}</TableCell>{rd.haveCodes ? <><TableCell className="text-right tabular-nums">{pkr(r.revenue)}</TableCell><TableCell className="text-right tabular-nums">{r.roi == null ? '—' : r.roi + '×'}</TableCell></> : null}</TableRow>)}</TableBody></Table>
              ) : <p className="text-muted-foreground text-sm">No approved Paid PR yet.</p>}
            </Section>

            <Section title="Organic creators" note="Ranked from the Day 7 captures.">
              <Seg label="Sort" value={prefs.organicSort} options={[['views', 'By views'], ['engagement', 'By engagement']]} onChange={v => setPrefs({ organicSort: v })} />
              {rd.organic.length ? (
                <Table><TableHeader><TableRow><TableHead>Creator</TableHead><TableHead className="text-right">Posts</TableHead><TableHead className="text-right">Avg views</TableHead><TableHead className="text-right">Engagement</TableHead></TableRow></TableHeader>
                  <TableBody>{rd.organic.map((r: any) => <TableRow key={r.creator_id}><TableCell>{cname(r.creator)}</TableCell><TableCell className="text-right tabular-nums">{r.posts}</TableCell><TableCell className="text-right tabular-nums">{fmtNum(r.avgViews)}</TableCell><TableCell className="text-right tabular-nums">{fmtPct(r.engagementRate)}</TableCell></TableRow>)}</TableBody></Table>
              ) : <p className="text-muted-foreground text-sm">No Day 7 captures yet.</p>}
            </Section>

            <Section title="Creators by tier">
              <ul className="space-y-1.5">{rd.tiers.map((t: any) => <li key={t.tier} className="flex items-center gap-2 text-sm"><span className="w-32 shrink-0">{t.label}</span><div className="bg-muted h-3 flex-1 overflow-hidden rounded"><div className="bg-primary h-full" style={{ width: `${(t.count / maxTier) * 100}%` }} /></div><span className="w-8 text-right tabular-nums">{t.count}</span></li>)}</ul>
            </Section>

            <Section title="Discount codes" note={vm.codesLastRunAt ? `Last updated ${whenLabel(vm.codesLastRunAt)}.` : 'Not updated yet.'}>
              <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => actions.rollupNow()}>Update now</Button></div>
              {rd.attributed == null ? <p className="text-muted-foreground text-sm">Codes are still loading.</p> : rd.attributed.length ? (
                <Table><TableHeader><TableRow><TableHead>Code</TableHead><TableHead>Creator</TableHead><TableHead>Type</TableHead><TableHead className="text-right">Uses</TableHead><TableHead className="text-right">Revenue</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
                  <TableBody>{rd.attributed.map((r: any, i: number) => <TableRow key={i}><TableCell className="font-medium">{r.code}</TableCell><TableCell>{cname(r.creator)}</TableCell><TableCell>{r.type === 'paid_pr' ? 'Paid PR' : 'Organic'}</TableCell><TableCell className="text-right tabular-nums">{r.redemptions}</TableCell><TableCell className="text-right tabular-nums">{pkr(r.revenue)}</TableCell><TableCell>{dash(r.status)}</TableCell></TableRow>)}</TableBody></Table>
              ) : <p className="text-muted-foreground text-sm">No codes yet.</p>}
            </Section>

            <Section title="Sales lift without a code" note="Units sold in the days after a dispatch, against the same days before. Directional only.">
              <div className="flex flex-wrap items-center gap-2">
                <Seg label="Window" value={prefs.liftDays} options={[[7, '7 days'], [14, '14 days'], [30, '30 days']]} onChange={v => setPrefs({ liftDays: v })} />
                {!lift ? <Button size="sm" disabled={lifting} onClick={async () => { setLifting(true); setLift(await actions.loadLift()); setLifting(false) }}>{lifting ? 'Loading…' : 'Load the sales'}</Button> : null}
              </div>
              {lift?.error ? <StatusChip tone="uncleared" label={`Sales could not be read: ${lift.error}`} /> : null}
              {rd.lift ? (
                rd.lift.length ? (
                  <Table><TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Creator</TableHead><TableHead>Product</TableHead><TableHead className="text-right">Before</TableHead><TableHead className="text-right">After</TableHead><TableHead className="text-right">Change</TableHead></TableRow></TableHeader>
                    <TableBody>{rd.lift.map((r: any, i: number) => <TableRow key={i}><TableCell>{r.date}</TableCell><TableCell>{cname(r.creator)}</TableCell><TableCell>{r.product}</TableCell><TableCell className="text-right tabular-nums">{dash(r.before)}</TableCell><TableCell className="text-right tabular-nums">{dash(r.after)}</TableCell><TableCell className="text-right tabular-nums">{r.change == null ? '—' : (r.change > 0 ? '+' : '') + r.change}</TableCell></TableRow>)}</TableBody></Table>
                ) : <p className="text-muted-foreground text-sm">No dispatch without a code to measure.</p>
              ) : null}
            </Section>

            <Section title="Connections">
              <div className="flex flex-wrap gap-6 text-sm">
                <div className="space-y-1"><div className="font-medium">Shopify</div><div className="text-muted-foreground">{shopText(shop)}</div><Button size="sm" variant="outline" disabled={busy === 'shop'} onClick={async () => { setBusy('shop'); setShop(await actions.checkShopify()); setBusy('') }}>{busy === 'shop' ? 'Checking…' : 'Check'}</Button></div>
                <div className="space-y-1"><div className="font-medium">Instagram</div><div className="text-muted-foreground">{igText(ig)}</div><Button size="sm" variant="outline" disabled={busy === 'ig'} onClick={async () => { setBusy('ig'); setIg(await actions.checkInstagram()); setBusy('') }}>{busy === 'ig' ? 'Checking…' : 'Check'}</Button></div>
              </div>
            </Section>
            <div><Button variant="ghost" size="sm" onClick={() => actions.openOld()}>Open today's page</Button></div>
          </div>
        )
      })()}
    </Gated>
  )
}
