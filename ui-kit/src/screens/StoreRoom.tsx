import { useEffect, useMemo, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, Check, ChevronLeft, ChevronRight, ClipboardList, CircleX, Lock, Package, Pencil, Plus, RefreshCw, Search, TriangleAlert } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleButton, segmentTabClass } from '@/components/ui/toggle-button'
import { StatusChip } from '@/components/StatusChip'
import { cutSections, DASH_LOW_CAP, filterTx, INV_PART, INV_SORTS, inventoryList, inventorySections, catChips, LEVEL_WORD, lowOf, nextShown, pageCount, pageSlice, txKind, txParty } from '@/logic/store.js'

// The Store Room reads (Dashboard, Inventory, Log): a read-only VIEW. js/store.js reads everything (the same loads, the same stock-level
// rule getStatus / getBalance, the same low list) and hands this screen plain data; src/logic/store.js filters, sorts and cuts the lists.
// Nothing in this file writes. Every button calls the function today's button calls (actions.*): Add item / Edit open today's item form,
// Issue opens today's PO issue page. Delete and the Admin danger zone are NOT here (open decision): "Open today's ..." shows today's screen.
export type Level = 'green' | 'amber' | 'red'
export type StoreItem = { code: string; name: string; category: string; unit: string; balance: number; min: number; level: Level; sizes: string; imageUrl: string; createdAt: number }
export type StoreTx = { id: string; type: string; qty: number; unit: string; itemCode: string; itemName: string; size: string; poRef: string; supplier: string; issuedTo: string; purpose: string; notes: string; date: string; by: string }
type LoadErr = { why: string; message: string } | null
export type StoreVm = {
  view: 'dashboard' | 'inventory' | 'log'
  userName: string
  isSuper: boolean
  items: StoreItem[]
  itemsError: LoadErr
  cats: { key: string; label: string }[]
  catError: string
  pirs: { id: string; poId: string; poName: string; poQty: number; remaining: number }[]
  txs: StoreTx[]
  txError: LoadErr
}
type Actions = {
  go: (page: string) => void
  addItem: () => void
  edit: (code: string) => void
  preview: (url: string, code: string) => void
  issuePo: (id: string) => void
  openOld: () => void
  retry: () => Promise<void>
}

const TABS = [['store-dashboard', 'dashboard', 'Dashboard'], ['store-inventory', 'inventory', 'Inventory'], ['store-log', 'log', 'Log']] as const
const LV = {
  green: { Icon: Check, cls: 'bg-success-soft text-success-soft-foreground', num: 'text-success-soft-foreground' },
  amber: { Icon: TriangleAlert, cls: 'bg-warning-soft text-warning-soft-foreground', num: 'text-warning-soft-foreground' },
  red: { Icon: CircleX, cls: 'bg-destructive-soft text-destructive-soft-foreground', num: 'text-destructive-soft-foreground' },
} as const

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

/* Stock level: today's three colours (green, amber, red) with an icon and a word. This is NOT a status (cleared / pending / uncleared). */
function StockLevel({ level }: { level: Level }) {
  const { Icon, cls } = LV[level]
  return <Badge variant="outline" data-level={level} aria-label={'Stock level: ' + LEVEL_WORD[level]} className={'h-auto gap-1 border-transparent py-0.5 ' + cls}><Icon aria-hidden className="size-3" />{LEVEL_WORD[level]}</Badge>
}

function Thumb({ i, actions }: { i: StoreItem; actions: Actions }) {
  return i.imageUrl
    ? <button type="button" aria-label={'Show picture of ' + i.code} className="size-10 shrink-0 cursor-zoom-in overflow-hidden rounded-md border border-border" onClick={() => actions.preview(i.imageUrl, i.code)}><img src={i.imageUrl} alt="" loading="lazy" className="size-full object-cover" /></button>
    : <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground"><Package className="size-4" /></span>
}

function Empty({ title, children, testid }: { title: string; children?: React.ReactNode; testid: string }) {
  return <div role="status" data-testid={testid} className="flex flex-col items-center gap-2 py-6 text-center text-sm text-muted-foreground"><span className="font-medium text-foreground">{title}</span>{children}</div>
}

function ErrorBox({ title, err, onRetry, busy, testid }: { title: string; err: NonNullable<LoadErr>; onRetry: () => void; busy: boolean; testid: string }) {
  return (
    <Alert variant="destructive" data-testid={testid}>
      <TriangleAlert aria-hidden />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        <span>{err.why}</span>
        <span className="text-xs">{err.message}</span>
        <Button size="sm" variant="outline" disabled={busy} onClick={onRetry} data-testid={testid + '-retry'}><RefreshCw aria-hidden className={busy ? 'animate-spin' : ''} />{busy ? 'Loading' : 'Retry'}</Button>
      </AlertDescription>
    </Alert>
  )
}

function Tx({ tx }: { tx: StoreTx }) {
  const k = txKind(tx)
  return (
    <div data-testid="store-tx" data-dir={k.word.toLowerCase()} className="flex items-start gap-3 border-b border-border py-3 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary" className="gap-1">{k.isIn ? <ArrowDownLeft aria-hidden className="size-3" /> : <ArrowUpRight aria-hidden className="size-3" />}{k.word}</Badge>
          <span className="text-xs font-semibold">{tx.itemCode || '\u2014'}</span>
          {tx.size ? <Badge variant="outline">{tx.size}</Badge> : null}
          {tx.poRef ? <Badge variant="outline">{tx.poRef}</Badge> : null}
        </div>
        <div className="mt-0.5 text-sm font-medium">{tx.itemName || '\u2014'}</div>
        <div className="mt-0.5 text-xs text-muted-foreground">{txParty(tx)}</div>
      </div>
      <div className="shrink-0 text-end">
        <div className="text-base font-semibold tabular-nums">{k.sign}{k.qtyText} <span className="text-xs font-normal text-muted-foreground">{tx.unit || 'pcs'}</span></div>
        <div className="text-xs text-muted-foreground">{tx.date || ''}</div>
        <div className="text-xs text-muted-foreground">{tx.by || '\u2014'}</div>
      </div>
    </div>
  )
}

function LowRow({ i }: { i: StoreItem }) {
  return (
    <div data-testid="store-low-row" data-code={i.code} className="flex items-center justify-between gap-2 border-b border-border py-2 text-sm last:border-b-0">
      <span className="min-w-0"><b>{i.code}</b> <span className="text-muted-foreground">{'\u2014'}</span> {i.name}</span>
      <span className="flex shrink-0 items-center gap-2"><span className={'font-semibold tabular-nums ' + LV[i.level].num}>{i.balance}{i.min > 0 ? ' of ' + i.min : ''} {i.unit}</span><StockLevel level={i.level} /></span>
    </div>
  )
}

function Dashboard({ vm, actions }: { vm: StoreVm; actions: Actions }) {
  const low: StoreItem[] = useMemo(() => lowOf(vm.items), [vm.items])
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const shown = all ? low : low.slice(0, DASH_LOW_CAP)
  const recent = vm.txs.slice(0, 10)
  const retry = async () => { setBusy(true); try { await actions.retry() } finally { setBusy(false) } }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">Welcome, {vm.userName}</p>
      {vm.itemsError ? <ErrorBox testid="store-items-error" title="Could not load the store items" err={vm.itemsError} onRetry={retry} busy={busy} /> : null}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Card size="sm"><CardHeader className="text-center"><CardTitle className="text-2xl font-semibold tabular-nums" data-testid="store-tile-items">{vm.items.length}</CardTitle><CardDescription>Items tracked</CardDescription></CardHeader></Card>
        <Card size="sm"><CardHeader className="text-center"><CardTitle className="text-2xl font-semibold tabular-nums" data-testid="store-tile-low">{low.length}</CardTitle><CardDescription>Low or out of stock</CardDescription></CardHeader></Card>
        <Card size="sm"><CardHeader className="text-center"><CardTitle className="text-2xl font-semibold tabular-nums" data-testid="store-tile-pirs">{vm.pirs.length}</CardTitle><CardDescription>PO issue requests</CardDescription></CardHeader></Card>
      </div>

      <Card size="sm" data-testid="store-pirs">
        <CardHeader><CardTitle className="flex items-center gap-2 text-sm"><ClipboardList aria-hidden className="size-4" />PO issue requests{vm.pirs.length ? <Badge variant="secondary">{vm.pirs.length}</Badge> : null}</CardTitle><CardDescription>Waiting for the store</CardDescription></CardHeader>
        <CardContent>
          {!vm.pirs.length ? <Empty testid="store-pirs-empty" title="No pending requests" /> : (
            <>
              {vm.pirs.slice(0, 5).map(r => (
                <div key={r.id} data-testid="store-pir" data-po={r.poId} className="flex items-center justify-between gap-3 border-b border-border py-2 last:border-b-0">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">{r.poId || '\u2014'}<StatusChip tone="pending" /></div>
                    <div className="text-xs text-muted-foreground">{r.poName || '\u2014'} {'\u00b7'} {r.poQty || 0} pcs {'\u00b7'} {r.remaining} item(s) remaining</div>
                  </div>
                  <Button size="sm" className="h-9" onClick={() => actions.issuePo(r.id)}>Issue<ChevronRight aria-hidden /></Button>
                </div>
              ))}
              {vm.pirs.length > 5 ? <Button size="sm" variant="outline" className="mt-2 h-9" data-testid="store-pirs-all" onClick={() => actions.go('po-issue-list')}>View all {vm.pirs.length} requests</Button> : null}
            </>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
      <Card size="sm" data-testid="store-low" className="self-start">
        <CardHeader><CardTitle className="flex items-center gap-2 text-sm"><TriangleAlert aria-hidden className="size-4" />Low and out of stock{low.length ? <Badge variant="secondary" data-testid="store-low-count">{low.length}</Badge> : null}</CardTitle><CardDescription>Stock level of every item below its minimum</CardDescription></CardHeader>
        <CardContent>
          {!low.length ? <Empty testid="store-low-empty" title="All items are in stock" /> : (
            <>
              {shown.map((i: StoreItem) => <LowRow key={i.code} i={i} />)}
              {low.length > DASH_LOW_CAP ? (
                <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span data-testid="store-low-more">{all ? 'All ' + low.length + ' shown' : '+' + (low.length - DASH_LOW_CAP) + ' more items below threshold'}</span>
                  <Button size="sm" variant="outline" className="h-9" data-testid="store-low-toggle" onClick={() => setAll(v => !v)}>{all ? 'Show less' : 'Show all ' + low.length}</Button>
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      <Card size="sm" data-testid="store-recent" className="self-start">
        <CardHeader><CardTitle className="text-sm">Recent activity</CardTitle><CardDescription>Last 10 movements</CardDescription></CardHeader>
        <CardContent>
          {vm.txError ? <ErrorBox testid="store-tx-error" title="Could not load recent activity" err={vm.txError} onRetry={retry} busy={busy} />
            : !recent.length ? <Empty testid="store-recent-empty" title="No transactions yet" />
            : recent.map((t: StoreTx) => {
              const k = txKind(t)
              return (
                <div key={t.id} data-testid="store-recent-row" className="flex items-center justify-between gap-3 border-b border-border py-2 last:border-b-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs"><Badge variant="secondary" className="gap-1">{k.isIn ? <ArrowDownLeft aria-hidden className="size-3" /> : <ArrowUpRight aria-hidden className="size-3" />}{k.word}</Badge><b>{t.itemCode || '\u2014'}</b></div>
                    <div className="truncate text-sm">{t.itemName || '\u2014'}</div>
                  </div>
                  <div className="shrink-0 text-end"><div className="text-sm font-semibold tabular-nums">{k.sign}{k.qtyText} {t.unit || 'pcs'}</div><div className="text-xs text-muted-foreground">{t.date || ''}</div></div>
                </div>
              )
            })}
        </CardContent>
      </Card>
      </div>

      {vm.isSuper ? (
        <Card size="sm" data-testid="store-owner-tools"><CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm"><Lock aria-hidden className="size-4" />Owner tools</CardTitle>
          <CardDescription>The full stock overwrite and the reconstruction overwrite live balances. They are left out of this screen on purpose and stay on today's Dashboard until they are reviewed.</CardDescription>
          <div><Button size="sm" variant="outline" className="mt-1 h-9" data-testid="store-open-old" onClick={actions.openOld}>Open today's Dashboard</Button></div>
        </CardHeader></Card>
      ) : null}
    </div>
  )
}

function Inventory({ vm, actions }: { vm: StoreVm; actions: Actions }) {
  const [cat, setCat] = useState('all')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState('category')
  const [shown, setShown] = useState(INV_PART)
  const [lowAll, setLowAll] = useState(false)
  const [lowOnly, setLowOnly] = useState(false)
  const phone = usePhone()
  const [busy, setBusy] = useState(false)
  const low: StoreItem[] = useMemo(() => lowOf(vm.items), [vm.items])
  const catLabel = useMemo(() => new Map(vm.cats.map(c => [c.key, c.label])), [vm.cats])
  const chips = useMemo(() => catChips(vm.items, vm.cats), [vm.items, vm.cats])
  const list = useMemo(() => inventoryList(vm.items, { cat, q, sort, lowOnly }), [vm.items, cat, q, sort, lowOnly])
  const sections = useMemo(() => inventorySections(list, vm.cats, sort), [list, vm.cats, sort])
  const part = useMemo(() => cutSections(sections, shown), [sections, shown])
  const retry = async () => { setBusy(true); try { await actions.retry() } finally { setBusy(false) } }
  const reset = (f: () => void) => { f(); setShown(INV_PART) }
  const lowShown = lowAll ? low : low.slice(0, 8)
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-sm text-muted-foreground" data-testid="store-inv-sub">{vm.items.length} items across {vm.cats.length} categories</p>
        <Button size="sm" className="h-9" data-testid="store-add" onClick={actions.addItem}><Plus aria-hidden />Add item</Button>
      </div>
      {vm.itemsError ? <ErrorBox testid="store-items-error" title="Could not load the store items" err={vm.itemsError} onRetry={retry} busy={busy} /> : null}
      {vm.catError ? (
        <Alert data-testid="store-cat-error"><TriangleAlert aria-hidden /><AlertTitle>Custom categories could not be loaded</AlertTitle><AlertDescription>Only the built-in categories are listed below. Any category added in the app is missing from the filters until this loads. {vm.catError}</AlertDescription></Alert>
      ) : null}
      {low.length ? (
        <Card size="sm" data-testid="store-low">
          <CardHeader><CardTitle className="flex items-center gap-2 text-sm"><TriangleAlert aria-hidden className="size-4" />Low and out of stock<Badge variant="secondary" data-testid="store-low-count">{low.length}</Badge></CardTitle></CardHeader>
          <CardContent>
            {lowShown.map((i: StoreItem) => <LowRow key={i.code} i={i} />)}
            {low.length > 8 ? <Button size="sm" variant="outline" className="mt-2 h-9" data-testid="store-low-toggle" onClick={() => setLowAll(v => !v)}>{lowAll ? 'Show less' : 'Show all ' + low.length}</Button> : null}
          </CardContent>
        </Card>
      ) : null}

      <Card size="sm"><CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Category">
          {chips.map(c => <ToggleButton key={c.key} size="sm" pressed={cat === c.key} data-cat={c.key} onClick={() => reset(() => setCat(c.key))}>{c.label} <span className="font-normal opacity-80">{c.count}</span></ToggleButton>)}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1"><Search aria-hidden className="pointer-events-none absolute start-2.5 top-2.5 size-4 text-muted-foreground" /><Input aria-label="Search code or name" placeholder="Search code or name" className="h-9 ps-8" value={q} onChange={e => reset(() => setQ(e.target.value))} data-testid="store-inv-search" /></div>
          <Select value={sort} onValueChange={v => reset(() => setSort(String(v)))} items={INV_SORTS.map(([value, label]) => ({ value, label }))}>
            <SelectTrigger className="h-9 sm:w-48" aria-label="Sort" data-testid="store-inv-sort"><SelectValue /></SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>{INV_SORTS.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="flex min-h-10 items-center gap-2"><Switch id="store-low-only" checked={lowOnly} onCheckedChange={v => reset(() => setLowOnly(!!v))} data-testid="store-low-only" /><Label htmlFor="store-low-only" className="min-h-10 flex-1 cursor-pointer">Low or out of stock only</Label></div>
      </CardContent></Card>

      {!list.length ? (
        <Card size="sm"><CardContent><Empty testid="store-inv-empty" title={vm.items.length ? 'No items match this filter' : 'No items yet'}>{vm.items.length ? <Button size="sm" variant="outline" className="h-9" onClick={() => reset(() => { setCat('all'); setQ(''); setLowOnly(false) })}>Clear filters</Button> : null}</Empty></CardContent></Card>
      ) : (
        <>
          {phone ? part.map((s: { key: string; label: string; items: StoreItem[] }) => (
            <section key={s.key || 'all'} className="flex flex-col gap-2" data-testid="store-inv-section" data-cat={s.key}>
              {s.label ? <h3 className="mt-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{s.label}</h3> : null}
              <div className="grid gap-2">
                {s.items.map((i: StoreItem) => (
                  <Card key={i.code} size="sm" data-testid="store-item" data-code={i.code} data-level={i.level}>
                    <CardContent className="flex flex-col gap-2">
                      <div className="flex items-start gap-2">
                        <Thumb i={i} actions={actions} />
                        <div className="min-w-0 flex-1"><div className="text-xs font-semibold text-muted-foreground">{i.code}</div><div className="text-sm font-medium">{i.name}</div></div>
                      </div>
                      <div className={'text-2xl font-semibold tabular-nums ' + LV[i.level].num} data-testid="store-item-bal">{i.balance} <span className="text-sm font-normal">{i.unit}</span><span className="ms-2 text-xs font-normal text-muted-foreground">minimum {i.min}</span></div>
                      {i.sizes ? <div className="text-xs text-muted-foreground">{i.sizes}</div> : null}
                      <div className="flex flex-wrap items-center gap-2"><StockLevel level={i.level} /><Button size="sm" variant="outline" className="h-9" aria-label={'Edit ' + i.code} onClick={() => actions.edit(i.code)}><Pencil aria-hidden />Edit</Button></div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </section>
          )) : (
            <Card size="sm"><CardContent>
              <Table>
                <TableHeader><TableRow><TableHead>Item</TableHead><TableHead>Category</TableHead><TableHead className="text-end">In stock</TableHead><TableHead className="text-end">Minimum</TableHead><TableHead>Stock level</TableHead><TableHead><span className="sr-only">Edit</span></TableHead></TableRow></TableHeader>
                <TableBody>
                  {part.map((s: { key: string; label: string; items: StoreItem[] }) => [
                    s.label ? <TableRow key={'h' + s.key} data-testid="store-inv-section" data-cat={s.key} className="bg-muted/50 hover:bg-muted/50"><TableCell colSpan={6} className="py-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase"><h3 className="contents">{s.label}</h3></TableCell></TableRow> : null,
                    ...s.items.map((i: StoreItem) => (
                      <TableRow key={i.code} data-testid="store-item" data-code={i.code} data-level={i.level}>
                        <TableCell><div className="flex items-center gap-2"><Thumb i={i} actions={actions} /><div className="min-w-0"><div className="text-xs font-semibold text-muted-foreground">{i.code}</div><div className="font-medium whitespace-normal">{i.name}</div></div></div></TableCell>
                        <TableCell className="text-muted-foreground">{catLabel.get(i.category) || 'Uncategorised'}</TableCell>
                        <TableCell className="text-end"><span className={'font-semibold tabular-nums ' + LV[i.level].num} data-testid="store-item-bal">{i.balance} <span className="font-normal">{i.unit}</span></span>{i.sizes ? <div className="text-xs font-normal text-muted-foreground">{i.sizes}</div> : null}</TableCell>
                        <TableCell className="text-end tabular-nums text-muted-foreground">{i.min}</TableCell>
                        <TableCell><StockLevel level={i.level} /></TableCell>
                        <TableCell className="text-end"><Button size="sm" variant="outline" className="h-9" aria-label={'Edit ' + i.code} onClick={() => actions.edit(i.code)}><Pencil aria-hidden />Edit</Button></TableCell>
                      </TableRow>
                    )),
                  ])}
                </TableBody>
              </Table>
            </CardContent></Card>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span data-testid="store-inv-count">Showing {Math.min(shown, list.length)} of {list.length}</span>
            {shown < list.length ? <Button size="sm" variant="outline" className="h-9" data-testid="store-inv-more" onClick={() => setShown(s => nextShown(s, list.length, INV_PART))}>Show {Math.min(INV_PART, list.length - shown)} more</Button> : null}
          </div>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">Deleting an item stays on today's Inventory.<Button size="sm" variant="outline" className="h-9" data-testid="store-open-old" onClick={actions.openOld}>Open today's Inventory</Button></div>
    </div>
  )
}

function Log({ vm, actions }: { vm: StoreVm; actions: Actions }) {
  const [dir, setDir] = useState('')
  const [q, setQ] = useState('')
  const [po, setPo] = useState('')
  const [page, setPage] = useState(1)
  const [busy, setBusy] = useState(false)
  const list = useMemo(() => filterTx(vm.txs, { dir, q, po }), [vm.txs, dir, q, po])
  const pages = pageCount(list.length)
  const cur = Math.min(page, pages)
  const slice = pageSlice(list, cur)
  const filtered = !!(dir || q || po)
  const retry = async () => { setBusy(true); try { await actions.retry() } finally { setBusy(false) } }
  const set = (f: () => void) => { f(); setPage(1) }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground" data-testid="store-log-sub">{vm.txError ? 'could not be loaded' : vm.txs.length + ' movements'}</p>
      <Card size="sm"><CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Direction">
          {[['', 'All'], ['received', 'Inbound'], ['issued', 'Outbound']].map(([v, l]) => <ToggleButton key={v || 'all'} size="sm" pressed={dir === v} data-dir={v || 'all'} onClick={() => set(() => setDir(v))}>{l}</ToggleButton>)}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1"><Search aria-hidden className="pointer-events-none absolute start-2.5 top-2.5 size-4 text-muted-foreground" /><Input aria-label="Search item or person" placeholder="Search item or person" className="h-9 ps-8" value={q} onChange={e => set(() => setQ(e.target.value))} data-testid="store-log-q" /></div>
          <Input aria-label="Filter PO" placeholder="Filter PO" className="h-9 sm:w-36" value={po} onChange={e => set(() => setPo(e.target.value))} data-testid="store-log-po" />
        </div>
      </CardContent></Card>
      <Card size="sm"><CardContent>
        {vm.txError ? <ErrorBox testid="store-tx-error" title="Could not load the movement log" err={vm.txError} onRetry={retry} busy={busy} />
          : !slice.length ? <Empty testid="store-log-empty" title={filtered ? 'No movements match' : 'No records found'}>{filtered ? <Button size="sm" variant="outline" className="h-9" onClick={() => { setDir(''); setQ(''); setPo(''); setPage(1) }}>Clear filters</Button> : null}</Empty>
          : (
            <>
              <div data-testid="store-log-count" className="pb-1 text-xs text-muted-foreground">{filtered ? list.length + ' of ' + vm.txs.length + ' movements' : list.length + ' movements'}</div>
              {slice.map((t: StoreTx) => <Tx key={t.id} tx={t} />)}
              {pages > 1 ? (
                <div className="mt-2 flex items-center justify-center gap-3 border-t border-border pt-3">
                  <Button size="sm" variant="outline" className="h-9" disabled={cur === 1} data-testid="store-log-prev" onClick={() => setPage(cur - 1)}><ChevronLeft aria-hidden />Prev</Button>
                  <span className="text-sm text-muted-foreground" data-testid="store-log-page">Page {cur} of {pages}</span>
                  <Button size="sm" variant="outline" className="h-9" disabled={cur === pages} data-testid="store-log-next" onClick={() => setPage(cur + 1)}>Next<ChevronRight aria-hidden /></Button>
                </div>
              ) : null}
            </>
          )}
      </CardContent></Card>
    </div>
  )
}

export default function StoreRoom({ vm, actions }: { vm: StoreVm; actions: Actions }) {
  const title = vm.view === 'dashboard' ? 'Store Dashboard' : vm.view === 'inventory' ? 'Inventory' : 'Log'
  return (
    <div data-testid="kit-store" data-view={vm.view} className="mx-auto flex max-w-6xl flex-col gap-4 p-1 pb-32 text-foreground sm:pb-24">
      <div className="flex flex-col gap-1"><h2 className="text-xl font-semibold">{title}</h2></div>
      <div role="tablist" aria-label="Store Room sections" className="flex w-full gap-1 self-start overflow-x-auto rounded-lg bg-muted p-1 [scrollbar-width:none] sm:w-auto [&::-webkit-scrollbar]:hidden">
        {TABS.map(([page, v, label]) => (
          <button key={v} type="button" role="tab" aria-selected={vm.view === v} data-tab={v} onClick={() => { if (vm.view !== v) actions.go(page) }} className={segmentTabClass(vm.view === v)}>{label}</button>
        ))}
      </div>
      {vm.view === 'dashboard' ? <Dashboard vm={vm} actions={actions} /> : vm.view === 'inventory' ? <Inventory vm={vm} actions={actions} /> : <Log vm={vm} actions={actions} />}
    </div>
  )
}

