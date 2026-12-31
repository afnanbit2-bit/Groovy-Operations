import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { ChevronDown, CircleAlert, Info, Search, TriangleAlert } from 'lucide-react'
import { StatusChip } from '@/components/StatusChip'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleButton } from '@/components/ui/toggle-button'
import { cn } from '@/lib/utils'

// New PO, the list before a product is picked, and the panel beside the form (side): a VIEW. js/po-suggest.js makes the model (_spoKitVm): the order, the words and every number.
// The ids are the ones of today's list: js/po-suggest.js puts the focus on them and walks along the rows with the arrow keys.
type Size = { z: string; q: string; out: boolean; make: number | string }
type Nums = { pace: string; lasts: string; making: string; order: string; sizes: Size[]; all: { q: string; out: boolean; make: string }; fit: string }
type Row = {
  code: string; rank: number; img: string; name: string; colour: string; sub: string; cur: boolean; level: 'late' | 'soon' | 'ok' | 'small' | 'none'; first: boolean; head: string; more: string; note: string; draft: string; drafted: string; old: string; season: string
  po: string; go: string; say: string; short: string; pieces: number; n: Nums | null
}
type Press = Partial<Record<'do' | 'f' | 'po' | 'go', string>>
type Vm = {
  side: boolean; pc: boolean; q: string; hint: string; mode: string; sample: boolean; sum: string; fresh: { at: string; run: boolean; old: boolean; say: string; bad: boolean } | null; rest: string; owed: { news: string; lib: string }
  notes: { warn?: boolean; b?: string; t?: string; link?: string; older?: string }[]; lib: string; state: 'found' | 'libwait' | 'libfail' | 'rows' | 'wait' | 'fail'; found: string; why: string; again: boolean; slow: string
  show: string; shows: { k: string; t: string; n: number }[]; none: string; more: number; add: boolean; rows: Row[]
}
type Actions = { press: (d: Press) => void; find: (q: string) => void; page: (d: { do: string }) => void }
type Part = { s: Vm; a: Actions }

const TALL = 'h-10 pointer-coarse:h-12'
const COLS = '@[860px]:grid-cols-[32px_56px_minmax(0,1.2fr)_minmax(0,1.4fr)_84px_110px_136px]'

function Note({ tone, children, live }: { tone: 'warn' | 'bad' | 'plain'; children: ReactNode; live?: 'status' | 'alert' }) {
  const Icon = tone === 'plain' ? Info : tone === 'warn' ? TriangleAlert : CircleAlert
  return (
    <Alert role={live} className={cn('border-transparent', tone === 'warn' ? 'bg-warning-soft text-warning-soft-foreground' : tone === 'bad' ? 'bg-destructive-soft text-destructive-soft-foreground' : 'bg-muted text-foreground')}>
      <Icon aria-hidden /><AlertDescription className="flex flex-wrap items-center gap-x-3 text-current">{children}</AlertDescription>
    </Alert>
  )
}
const link = 'h-auto min-h-8! px-0 text-left whitespace-normal text-current underline pointer-coarse:min-h-10!'
const Pic = ({ src, small }: { src: string; small?: boolean }) => <span className={cn('block shrink-0 overflow-hidden rounded-lg bg-muted', small ? 'size-10' : 'size-14')}>{src ? <img src={src} alt="" loading="lazy" decoding="async" className="size-full object-cover" /> : null}</span>
const LEVEL = { late: ['uncleared', 'Late'], soon: ['pending', 'Soon'], ok: ['cleared', 'Enough'] } as const
function Level({ r }: { r: Row }) {
  if (r.level === 'small') return <Badge variant="outline">Small top-up</Badge>
  if (r.level === 'none') return r.draft && !r.head ? null : <Badge variant="outline">No numbers</Badge>
  return <StatusChip tone={LEVEL[r.level][0]} label={LEVEL[r.level][1]} />
}

function Stock({ r, n }: { r: Row; n: Nums }) {
  return (
    <div id={'spo-n-' + r.code} className="col-span-full flex flex-col gap-3 rounded-lg bg-muted/50 p-3 @[860px]:ml-[100px]">
      <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {[['Sells a day', n.pace], ['Lasts', n.lasts], ['Making', n.making], ['On order', n.order || 'None']].map(([t, v]) => <div key={t}><dt className="text-xs text-muted-foreground">{t}</dt><dd className="font-medium tabular-nums">{v}</dd></div>)}
      </dl>
      <Table aria-label={`${r.name}: stock and pieces to make by size`} className="max-w-xl text-center tabular-nums">
        <TableHeader><TableRow><TableHead><span className="sr-only">Size</span></TableHead>{n.sizes.map(x => <TableHead key={x.z} className="px-1.5 text-center">{x.z}</TableHead>)}<TableHead className="px-1.5 text-center">All</TableHead></TableRow></TableHeader>
        <TableBody>
          <TableRow><TableHead scope="row">Stock</TableHead>{[...n.sizes, { z: 'all', ...n.all }].map(x => <TableCell key={x.z} className={cn('px-1.5', x.out && 'font-semibold text-destructive-soft-foreground')}>{x.q}</TableCell>)}</TableRow>
          <TableRow><TableHead scope="row">Make</TableHead>{[...n.sizes, { z: 'all', ...n.all }].map(x => <TableCell key={x.z} className="px-1.5 font-medium">{x.make}</TableCell>)}</TableRow>
        </TableBody>
      </Table>
      {n.fit ? <p className="text-sm text-muted-foreground">{n.fit}</p> : null}
    </div>
  )
}

function Line({ r, a }: { r: Row; a: Actions }) {
  const [open, setOpen] = useState(false)
  return (
    <li className={cn('grid grid-cols-[56px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 border-b px-3 py-3 last:border-b-0', COLS)}>
      <span className="hidden text-sm text-muted-foreground tabular-nums @[860px]:block">{r.rank ? '#' + r.rank : ''}</span>
      <Pic src={r.img} />
      <div className="min-w-0">
        <p className="font-medium">{r.name}</p><p className="text-sm text-muted-foreground">{r.sub}</p>
        {r.note || r.draft ? <div className="mt-1 flex flex-wrap gap-1">{r.note ? <Badge variant="secondary">{r.note}</Badge> : null}{r.draft ? <Badge variant="outline" className="h-auto whitespace-normal">Draft {r.draft}</Badge> : null}</div> : null}
        {r.old ? <p className="mt-1 text-xs text-muted-foreground">{r.old}</p> : null}
      </div>
      <div className="col-span-2 flex min-w-0 flex-wrap items-start gap-x-2 gap-y-1 text-sm @[860px]:col-span-1">
        <Level r={r} />
        <div className="min-w-0 flex-1 basis-32">
          <p className="font-medium">{r.head}</p>
          {[r.more, r.drafted, r.season].filter(Boolean).map(t => <p key={t} className="text-muted-foreground">{t}</p>)}
          {r.n ? <Button variant="link" aria-expanded={open} aria-controls={open ? 'spo-n-' + r.code : undefined} aria-label={`Stock by size, ${r.name} ${r.colour}`} onClick={() => setOpen(!open)} className={link}>Stock by size<ChevronDown aria-hidden className={cn('transition-transform', open && 'rotate-180')} /></Button> : null}
        </div>
      </div>
      <span className="hidden text-sm tabular-nums @[860px]:block">{r.n?.pace}</span>
      <span className="hidden text-sm @[860px]:block">{r.n?.lasts}</span>
      <div className="col-span-2 @[860px]:col-span-1">
        {r.go ? <Button id={'spo-r-' + r.code} variant={r.level === 'late' && !r.po ? 'default' : 'outline'} aria-label={r.say} onClick={() => a.press(r.po ? { po: r.po } : { go: r.code })} className={cn(TALL, 'h-auto min-h-10 w-full whitespace-normal pointer-coarse:min-h-12')}>{r.go}</Button> : <span className="text-sm text-muted-foreground">Make it on a PC</span>}
      </div>
      {open && r.n ? <Stock r={r} n={r.n} /> : null}
    </li>
  )
}
/** Beside the form: the whole row is the button. */
function Slim({ r, a }: { r: Row; a: Actions }) {
  return (
    <li aria-current={r.cur || undefined} className={cn('border-b last:border-b-0', r.cur && 'bg-muted')}>
      <button type="button" id={'spo-r-' + r.code} onClick={() => a.press(r.po ? { po: r.po } : { go: r.code })} className="flex w-full items-center gap-2.5 px-3 py-2 text-left outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring">
        <span className="w-6 shrink-0 text-xs text-muted-foreground tabular-nums">{r.rank || ''}</span><Pic src={r.img} small />
        <span className="min-w-0 flex-1"><span className="block text-sm"><b className="font-medium">{r.name}</b> <span className="text-muted-foreground">{r.colour}</span></span><span className="block text-xs text-muted-foreground">{r.level === 'late' || r.level === 'soon' ? <b className="font-medium text-foreground">{r.level === 'late' ? 'Late. ' : 'Soon. '}</b> : null}{r.short}</span></span>
        <span className="shrink-0 text-sm font-medium tabular-nums">{r.pieces ? <>{r.pieces.toLocaleString('en-US')}<span className="sr-only"> pieces</span></> : ''}</span>
      </button>
    </li>
  )
}

function Rows({ s, a }: Part) {
  if (s.state === 'wait') return <div role="status" aria-label="Reading the numbers" className="flex flex-col gap-2">{s.slow ? <Note tone="plain">{s.slow}</Note> : null}{Array.from({ length: 7 }, (_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
  if (s.state === 'fail') return <Note tone="bad" live="alert"><span><b>The list cannot be made now.</b> {s.why} Search still works.</span>{s.again ? <Button id="spo-retry" variant="link" className={link} onClick={() => a.press({ do: 'again' })}>Try again</Button> : null}</Note>
  if (s.state === 'libwait') return null
  if (s.state === 'libfail') return <Button id="spo-lib" variant="outline" className={cn(TALL, 'self-start')} onClick={() => a.press({ do: 'lib' })}>Try again</Button>
  if (!s.rows.length) return <Card className="p-6 text-center text-sm text-muted-foreground">{s.state === 'found' ? 'Try fewer words.' : s.none}</Card>
  return (
    <Card className="shrink-0 gap-0 p-0">
      {s.side ? null : <div aria-hidden className={cn('hidden items-center gap-x-3 border-b px-3 py-2 text-xs text-muted-foreground @[860px]:grid', COLS)}><span>#</span><span /><span>Product</span><span>Why</span><span>Sells a day</span><span>Lasts</span><span>Make</span></div>}
      <ol>
        {s.rows.map(r => [
          r.first ? <li key="small" className="border-b bg-muted/50 px-3 py-2 text-sm"><b className="font-medium">Small top-ups</b> <span className="text-muted-foreground">Too few pieces counted for a PO of their own.</span></li> : null,
          s.side ? <Slim key={r.code} r={r} a={a} /> : <Line key={r.code} r={r} a={a} />
        ])}
      </ol>
    </Card>
  )
}

export default function NewPOList({ store, actions: a }: { store: { get: () => Vm; subscribe: (f: () => void) => () => void }; actions: Actions }) {
  const s = useSyncExternalStore(store.subscribe, store.get), f = s.fresh, find = s.state === 'found' || s.state.startsWith('lib')
  return (
    <div data-testid="kit-new-po-list" className={cn('@container flex flex-col gap-4', s.side ? 'h-full gap-3 border-r bg-background p-3' : 'min-h-[calc(100dvh-52px)] p-3 pb-32 sm:p-4 sm:pb-24')}>
      {s.side ? null : <h1 className="text-xl leading-tight font-semibold">New PO</h1>}
      {s.pc ? null : <div id="po-create-pc-note"><Note tone="plain"><span><b>Creating a PO needs a computer.</b> Nothing can be saved from this screen on a phone or tablet.</span></Note></div>}
      <div className="flex flex-col gap-2 @[560px]:flex-row">
        <div className="relative min-w-0 flex-1">
          <Search aria-hidden className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input id="spo-q" type="search" value={s.q} onChange={e => a.find(e.target.value)} placeholder={s.hint} aria-label="Find any product by name, code or colour" autoComplete="off" spellCheck={false} className="h-12 pl-9 text-base" />
        </div>
        {s.pc && !s.side ? <ToggleButton id="spo-smp" pressed={s.sample} className="h-12" onClick={() => a.press({ do: 'sample' })}>Make a sample</ToggleButton> : null}
      </div>
      <div id="spo-mode" role="status" className="empty:hidden">{s.mode ? <Note tone="plain"><b>{s.mode}</b><Button id="spo-off" variant="link" className={link} onClick={() => a.press({ do: 'off' })}>Cancel</Button></Note> : null}</div>
      {s.side ? null : (
        <div className="flex flex-col gap-2 empty:hidden">
          {s.rest ? <div id="pon-rest"><Note tone="plain"><b className="py-1">{s.rest}</b><Button id="pon-cont" className={TALL} onClick={() => a.page({ do: 'cont' })}>Continue</Button><Button id="pon-drop" variant="outline" className={TALL} onClick={() => a.page({ do: 'clear' })}>Clear</Button></Note></div> : null}
          {s.owed.news ? <Note tone="warn"><span>{s.owed.news}</span><Button id="pon-owedok" variant="link" className={link} onClick={() => a.page({ do: 'owedok' })}>Close</Button></Note> : null}
          {s.owed.lib ? <Note tone="warn"><span>{s.owed.lib}</span><Button variant="link" className={link} onClick={() => a.page({ do: 'libsave' })}>Try again</Button></Note> : null}
        </div>
      )}
      {s.side ? null : (
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div><h2 className="text-lg font-semibold">{find ? <span role="status">{s.found}</span> : 'Make these next'}</h2><p id="spo-sum" className="text-sm text-muted-foreground">{s.sum}</p></div>
          {f ? <div id="spo-fresh" className="text-sm text-muted-foreground"><span>{f.at ? <>Stock numbers of <b className="font-medium">{f.at}</b></> : 'Reading the numbers'}</span> <Button id="spo-again" variant="link" aria-disabled={f.run || undefined} onClick={() => { if (!f.run) a.press({ do: 'fresh' }) }} className={link}>{f.run ? 'Reading' : 'Refresh'}</Button>{f.say ? <p role="status" className={cn(f.bad && 'font-medium text-destructive-soft-foreground')}>{f.say}</p> : null}</div> : null}
        </div>
      )}
      {s.side ? find ? <h2 className="text-sm font-semibold"><span role="status">{s.found}</span></h2> : null : (
        <div id="spo-notes" className="flex flex-col gap-2 empty:hidden">
          {f?.old ? <Note tone="warn" live="status"><span><b>These numbers are more than 24 hours old.</b> Press Refresh before you use them.</span></Note> : null}
          {s.notes.map(n => <Note key={(n.b || '') + n.t} tone={n.warn ? 'warn' : 'plain'}><span>{n.b ? <b>{n.b} </b> : null}{n.t}</span>{n.link ? <a href={s.lib} className="inline-flex min-h-8 items-center font-medium underline underline-offset-4 pointer-coarse:min-h-10">{n.link}</a> : null}{n.older ? <Button id="spo-older" variant="link" className={link} onClick={() => a.press({ do: 'older' })}>{n.older}</Button> : null}</Note>)}
        </div>
      )}
      {s.state === 'rows' ? (
        <div role="group" aria-label="Show" className={cn('flex shrink-0 gap-1.5', s.side ? 'overflow-x-auto p-1' : 'flex-wrap')}>
          {s.shows.map(x => <ToggleButton key={x.k} id={'spo-f-' + x.k} pressed={s.show === x.k} onClick={() => a.press({ f: x.k })} className={TALL}>{x.t} <span className="text-xs">{x.n}</span></ToggleButton>)}
        </div>
      ) : null}
      <div id="spo-list" className={cn('flex flex-col gap-3', s.side && 'min-h-0 flex-1 overflow-y-auto pb-20')}>
        <Rows s={s} a={a} />
        {s.more ? <Button id="spo-more" variant="outline" className={cn(TALL, 'shrink-0 self-start')} onClick={() => a.press({ do: 'more' })}>Show 30 more of {s.more}</Button> : null}
        {s.add ? <p className="text-sm text-muted-foreground">Not in the list? <Button id="spo-new" variant="link" className={link} onClick={() => a.press({ do: 'new' })}>Make a new product</Button></p> : null}
      </div>
    </div>
  )
}
