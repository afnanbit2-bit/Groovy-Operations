import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, CalendarDays, Menu, ScanBarcode, TriangleAlert, CircleAlert, Info } from 'lucide-react'
import { StatusChip } from '@/components/StatusChip'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleButton } from '@/components/ui/toggle-button'
import { cn } from '@/lib/utils'
import { ageWords, count, floorGroups, headline, num, place as placeOf, strip, walk } from '@/logic/po-registry.js'

// The PO Registry, in the new look: a VIEW. js/por-screens.js (_prgKitVm) makes the model from today's state and every press goes to the same function today's button called.
// Counts, groups, filters and pages are ui-kit/src/logic/po-registry.js (the rules of prsGroups, prsTabs, prsWalk). Nothing is read or saved here.
type Row = { fb: string; id: string; name: string; mile: string; stuck: string; days: number | null; pieces: number; priority: string; cap: string }
type Pic = { chain: string[]; code: string; alt: string; none: string }
type Ask = Record<string, { ask: string; q: string; who?: string }>
type Press = { do: string; v?: string; list?: string; at?: number; date?: boolean; scan?: boolean }
type Actions = { press: (d: Press) => void; find: (q: string) => void }
type Found = { live: { fb: string; id: string; n: string; w: string }[]; old: { fb: string; id: string; n: string; w: string }[]; left: number }
type Wait = { n: number; bad: { id: string; n: string; say: string }[] }
type Moves =
  | null
  | { kind: 'wait'; say: string; n: string }
  | { kind: 'no'; text: string }
  | { kind: 'pick'; bad: string; places: { id: string; t: string; s: string; on: boolean }[]; pick: string; days: { t: string; v: string; on: boolean; off: boolean }[]; day: string; min: string; max: string; save: string; busy: boolean; err: string }
type OldRow = { fb: string; id: string; name: string; by: string; badges: { tone: string; t: string; title: string }[]; last: string; place: string; steps: { state: string; ask: boolean }[]; stepsSay: string; say: string; next: { label: string; why: string } | null; pcs: string[]; days: string; here: boolean; stuck: string; stuckTone: string; pic: Pic }
type PoVm = {
  missing?: boolean; fb: string; step: { i: number; n: number }; id: string; code: string; tags: string; name: string; written: string; notInShopify: boolean; age: string; tone: string; where: string; vendor: string
  ask: string; next: string; pieces: string; moves: Moves; entry: string; trail: string; more: boolean; moreBox: { seq: number; html: string } | null; pic: Pic
}
type Vm = {
  mode: 'ok' | 'loading' | 'error' | 'restricted'; inPage: boolean; view: 'floor' | 'place' | 'old' | 'po'; q: string; wait: Wait | null; pic: (fb: string) => Pic; found: Found | null
  dates: { open: boolean; label: string; on: boolean; bys: { k: string; t: string; on: boolean }[]; spans: { t: string; v: string; on: boolean }[]; from: string; to: string; max: string; maxFrom: string; n: string } | null
  range: { head: string; made: number; cut: number; qc: number; out: number } | null
  notes: { tone: string; t: string }[]; at: string; running: boolean; newPo: boolean; total: number; narrow: boolean; ranged: boolean
  rows: Row[]; ask: Ask; labels: Record<string, string>; place: string; chip: string; page: number; excel: number
  old: { count: number; sort: string; sorts: { id: string; t: string }[]; views: { id: string; t: string; n: number; on: boolean }[]; rows: OldRow[]; total: number; more: { n: number; left: number } | null } | null
  po: PoVm | null
}
type Props = { store: { get: () => Vm; subscribe: (f: () => void) => () => void }; actions: Actions }

const TOUCH = 'min-h-10 pointer-coarse:min-h-11'

function Note({ tone, children }: { tone: string; children: ReactNode }) {
  const Icon = tone === 'bad' ? CircleAlert : tone === 'warn' ? TriangleAlert : Info
  return (
    <Alert className={cn('border-transparent', tone === 'bad' ? 'bg-destructive-soft text-destructive-soft-foreground' : tone === 'warn' ? 'bg-warning-soft text-warning-soft-foreground' : 'bg-muted text-foreground')}>
      <Icon aria-hidden /><AlertDescription className="text-current">{children}</AlertDescription>
    </Alert>
  )
}

// The picture of a PO: the addresses in order, then the stand-in of today's page (the code and "No photo").
function Pic({ pic, className }: { pic: Pic; className?: string }) {
  const [at, setAt] = useState(0)
  const [key, setKey] = useState(pic.chain.join('|'))
  if (key !== pic.chain.join('|')) { setKey(pic.chain.join('|')); setAt(0) }
  const src = pic.chain[at]
  return (
    <span className={cn('block overflow-hidden rounded-xl bg-muted', className)}>
      {src
        ? <img src={src} alt={pic.alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setAt(at + 1)} className="size-full object-cover object-[50%_30%]" />
        : <span className="grid size-full place-content-center p-2 text-center text-sm text-muted-foreground">{pic.none}</span>}
    </span>
  )
}

const ageCls = (stuck: string) => (stuck === 'stuck' ? 'text-destructive-soft-foreground' : stuck ? 'text-warning-soft-foreground' : 'text-muted-foreground')

function Tile({ r, pic, small, list, a }: { r: Row; pic: Pic; small?: boolean; list: string; a: Actions }) {
  return (
    <button type="button" id={'prs-o-' + r.fb} onClick={() => a.press({ do: 'open', v: r.fb, list })} aria-label={`Open ${r.id}, ${r.name}, ${ageWords(r.days)}`} className="flex min-w-0 flex-col gap-1 rounded-xl text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
      <Pic pic={pic} className="aspect-[4/5] w-full" />
      <span className="flex flex-wrap items-baseline justify-between gap-x-2"><span className="font-semibold">{r.id}</span><span className={cn('text-sm font-medium', ageCls(r.stuck))}>{ageWords(r.days)}</span></span>
      {small ? null : <><span className="text-sm">{r.name}</span><span className="text-sm text-muted-foreground">{r.cap}</span>{r.priority === 'urgent' ? <span className="text-sm font-semibold text-destructive-soft-foreground">Urgent</span> : null}</>}
    </button>
  )
}

function Header({ vm, a }: { vm: Vm; a: Actions }) {
  const D = vm.dates
  useEffect(() => {   // a press outside the date box or the search box closes it (today's page did the same on a click)
    const f = (e: PointerEvent) => { const t = e.target as Element | null; a.press({ do: 'outside', date: !!t?.closest?.('[data-kit-date]'), scan: !!t?.closest?.('[data-kit-scan]') }) }
    document.addEventListener('pointerdown', f, true)
    return () => document.removeEventListener('pointerdown', f, true)
  }, [a])
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {vm.inPage ? <Button variant="outline" size="icon" aria-label="Open the app menu" className="size-10 pointer-coarse:size-11" onClick={() => a.press({ do: 'menu' })}><Menu aria-hidden /></Button> : null}
      <h2 className="text-xl font-semibold">PO Registry</h2>
      {vm.view !== 'old' && D ? (
        <div data-kit-date className="relative ml-auto">
          <Button variant="outline" aria-expanded={D.open} aria-pressed={D.on} className={cn('h-10 pointer-coarse:h-11', D.on && 'border-primary')} onClick={() => a.press({ do: 'dates' })}><CalendarDays aria-hidden />{D.label}</Button>
          {D.open ? (
            <Card className="absolute top-12 right-0 z-20 flex w-[min(24rem,88vw)] flex-col gap-4 p-4" id="prs-pop">
              <div className="flex flex-col gap-2"><b>Show POs that were</b><div className="grid grid-cols-3 gap-1.5">{D.bys.map(x => <ToggleButton key={x.k} pressed={x.on} className={TOUCH} onClick={() => a.press({ do: 'by', v: x.k })}>{x.t}</ToggleButton>)}</div></div>
              <div className="flex flex-col gap-2"><b>When</b><div className="grid grid-cols-2 gap-1.5">{D.spans.map(x => <ToggleButton key={x.t} pressed={x.on} className={TOUCH} onClick={() => a.press({ do: 'span', v: x.v })}>{x.t}</ToggleButton>)}</div></div>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-sm text-muted-foreground">From<Input type="date" id="prs-k-from" max={D.maxFrom} value={D.from} onChange={e => a.press({ do: 'dfrom', v: e.target.value })} className="h-10 min-w-0 px-2 text-sm pointer-coarse:h-11" /></label>
                <label className="flex flex-col gap-1 text-sm text-muted-foreground">To<Input type="date" id="prs-k-to" max={D.max} value={D.to} onChange={e => a.press({ do: 'dto', v: e.target.value })} className="h-10 min-w-0 px-2 text-sm pointer-coarse:h-11" /></label>
              </div>
              <Button className="h-11" onClick={() => a.press({ do: 'dates' })}>Show {D.n}</Button>
            </Card>
          ) : null}
        </div>
      ) : null}
      <Scan vm={vm} a={a} className="min-w-0 flex-1 basis-full sm:basis-64" />
    </header>
  )
}

function Scan({ vm, a, className, short }: { vm: Vm; a: Actions; className?: string; short?: boolean }) {
  const F = vm.found
  return (
    <div data-kit-scan className={cn('relative', className)}>
      <ScanBarcode aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input id="prs-q" type="text" value={vm.q} onChange={e => a.find(e.target.value)} placeholder={short ? 'Scan or type a PO' : 'Scan or type a PO number or name'} aria-label="Scan or type a PO number or name" autoComplete="off" enterKeyHint="go" className="h-10 pl-9 pointer-coarse:h-11" />
      {F ? (
        <Card id="prs-k-found" className="absolute top-12 right-0 left-0 z-20 flex max-h-[70dvh] flex-col gap-0.5 overflow-auto p-1.5 sm:min-w-80">
          {F.live.map(x => <Hit key={x.fb} x={x} a={a} />)}
          {F.live.length ? null : <p className="p-3 text-sm text-muted-foreground">No live PO matches that.</p>}
          {F.old.length ? <p className="px-3 pt-2 text-xs font-medium text-muted-foreground">Not on the screens</p> : null}
          {F.old.map(x => <Hit key={x.fb} x={x} a={a} />)}
          {F.left ? <p className="p-3 text-sm text-muted-foreground">{num(F.left)} more. Type more to find it.</p> : null}
        </Card>
      ) : null}
    </div>
  )
}
function Hit({ x, a }: { x: { fb: string; id: string; n: string; w: string }; a: Actions }) {
  return (
    <button type="button" onClick={() => a.press({ do: 'hit', v: x.fb })} className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg px-3 py-2 text-left hover:bg-muted">
      <b>{x.id}</b><span className="min-w-0 flex-1 basis-40">{x.n}</span><span className="text-sm text-muted-foreground">{x.w}</span>
    </button>
  )
}

function Banners({ vm, a }: { vm: Vm; a: Actions }) {
  const W = vm.wait, R = vm.range
  return (
    <>
      {W ? (
        <Alert role="status" className="border-warning bg-card"><AlertDescription className="flex flex-col gap-2">
          {W.n ? <p className="flex flex-wrap items-center gap-x-3 gap-y-1"><b>Not sent yet, {W.n} waiting.</b><span className="text-muted-foreground">Kept on this device. {W.n === 1 ? 'It goes' : 'They go'} by itself when the internet is back.</span><Button variant="outline" className={TOUCH} onClick={() => a.press({ do: 'send' })}>Send now</Button></p> : null}
          {W.bad.map(x => <p key={x.n} className="flex flex-wrap items-center gap-x-3 gap-y-1"><b>{x.id}: not saved.</b><span className="text-muted-foreground">{x.say}</span><Button variant="outline" className={TOUCH} onClick={() => a.press({ do: 'hit', v: x.id })}>Look and say again</Button><Button variant="outline" className={TOUCH} onClick={() => a.press({ do: 'drop', v: x.n })}>Forget mine</Button></p>)}
        </AlertDescription></Alert>
      ) : null}
      {R ? (
        <Card className="flex flex-row flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3">
          <b>{R.head}</b><span className="text-sm text-muted-foreground">In these dates: {R.made} made, {R.cut} cut, {R.qc} came to QC</span>
          {R.out ? <StatusChip tone="uncleared" label={`${count(R.out, 'stuck PO')} ${R.out === 1 ? 'is' : 'are'} outside these dates`} /> : null}
          <Button variant="link" className="h-auto min-h-8 px-0" onClick={() => a.press({ do: 'nodates' })}>Show all dates</Button>
        </Card>
      ) : null}
    </>
  )
}

function Foot({ vm, a, old }: { vm: Vm; a: Actions; old?: boolean }) {
  return (
    <footer className="flex flex-col gap-2 text-sm text-muted-foreground">
      {vm.notes.map(n => <Note key={n.t} tone={n.tone}>{n.t}</Note>)}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <span id="por-at">{vm.at}</span>
        <Button variant="link" className="h-auto min-h-8 px-0 text-current" disabled={vm.running} onClick={() => a.press({ do: 'refresh' })}>{vm.running ? 'Reading' : 'Refresh'}</Button>
        {vm.excel ? <Button variant="link" className="h-auto min-h-8 px-0 text-current" onClick={() => a.press({ do: 'excel' })}>Excel ({vm.excel})</Button> : null}
        {vm.view === 'floor' && !old ? <Button variant="link" className="h-auto min-h-8 px-0 text-current" onClick={() => a.press({ do: 'old' })}>Old POs</Button> : null}
      </div>
    </footer>
  )
}

function Floor({ vm, a }: { vm: Vm; a: Actions }) {
  if (!vm.total) return <div className="flex flex-col items-start gap-4 py-6"><h1 className="text-4xl font-semibold tracking-tight">No POs yet</h1>{vm.newPo ? <Button className="h-11" onClick={() => a.press({ do: 'newpo' })}>New PO</Button> : null}</div>
  const H = headline(vm.rows, vm.ranged), W = walk(vm.rows, vm.ask, () => 0), G = floorGroups(vm.rows, vm.ask, vm.narrow), S = strip(vm.rows, vm.ask, vm.labels, vm.ranged)
  const byFb = new Map(vm.rows.map(r => [r.fb, r]))
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4 py-2 md:py-6">
        <div><h1 className="text-4xl font-semibold tracking-tight @3xl:text-6xl"><span className={H.n ? 'text-destructive-soft-foreground' : ''}>{H.n || 'No'}</span> {H.n === 1 ? 'PO is' : 'POs are'} stuck</h1><p className="mt-2 text-lg text-muted-foreground">{H.sub}</p></div>
        {H.n ? <Button className="h-12 px-6 text-base" onClick={() => a.press({ do: 'walk' })}>{W.label}</Button> : null}
      </div>
      {G.length ? (
        <div className="flex flex-col flex-wrap gap-8 @3xl:flex-row @3xl:items-start">
          {G.map(g => (
            <section key={g.id} style={{ flex: `${g.cols} 1 0` }} className="flex min-w-0 flex-col gap-3 @3xl:min-w-[calc(var(--c)*8rem)]" ref={el => { el?.style.setProperty('--c', String(g.cols)) }}>
              <div className="border-t-4 border-destructive pt-3"><h2 className="text-xl font-semibold">{g.q}</h2><p className="text-muted-foreground">Ask {g.ask}. {count(g.n, 'PO')}, {count(g.pieces, 'piece')}</p></div>
              <div className="grid gap-x-3 gap-y-4" style={{ gridTemplateColumns: `repeat(${g.cols}, minmax(0, 1fr))` }}>
                {g.show.map((r: Row) => <Tile key={r.fb} r={byFb.get(r.fb) as Row} pic={vm.pic(r.fb)} small list={W.lots ? g.id : 'walk'} a={a} />)}
                {g.rest ? <button type="button" onClick={() => a.press({ do: 'place', v: g.id })} className="flex aspect-[4/5] flex-col items-center justify-center rounded-xl border p-1 text-center hover:bg-muted"><b className="text-2xl">+{g.rest}</b><span className="text-sm text-muted-foreground">{g.restWord}</span></button> : null}
              </div>
            </section>
          ))}
        </div>
      ) : null}
      <nav aria-label="All places" className="grid grid-cols-2 gap-2 @xl:grid-cols-3 @5xl:grid-cols-9">
        {S.map(c => (
          <button key={c.id} type="button" disabled={!c.n} onClick={() => a.press({ do: 'place', v: c.id })} className={cn('flex min-w-0 flex-col items-start gap-0.5 rounded-xl border-t-4 bg-card p-3 text-left ring-1 ring-foreground/10 enabled:hover:bg-muted/60 disabled:opacity-70', c.tone === 'stuck' ? 'border-t-destructive' : c.tone === 'wait' ? 'border-t-warning' : c.tone === 'ok' ? 'border-t-foreground' : 'border-t-border')}>
            <span className="text-sm font-medium">{c.label}</span>
            <b className="text-3xl font-semibold tabular-nums">{c.n}</b>
            {c.tone === 'stuck' ? <StatusChip tone="uncleared" label={c.say} /> : c.tone === 'wait' ? <StatusChip tone="pending" label={c.say} /> : <span className="text-sm text-muted-foreground">{c.say}</span>}
          </button>
        ))}
      </nav>
      <Foot vm={vm} a={a} />
    </div>
  )
}

function Place({ vm, a }: { vm: Vm; a: Actions }) {
  const P = placeOf(vm.rows, vm.place, vm.ask, { chip: vm.chip, page: vm.page, narrow: vm.narrow })
  const byFb = new Map(vm.rows.map(r => [r.fb, r]))
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Button variant="link" className="h-auto min-h-10 gap-1 px-0 font-medium" onClick={() => a.press({ do: 'up' })}><ChevronLeft aria-hidden />All places</Button>
          <h1 className="text-4xl font-semibold tracking-tight @3xl:text-5xl">{vm.labels[vm.place] || vm.place}</h1>
          <p className="mt-1 text-lg text-muted-foreground">{count(P.n, 'PO')}, {count(P.pieces, 'piece')}{P.askLine ? '. ' + P.askLine : ''}</p>
        </div>
        {P.walkHere ? <Button className="h-12 px-6 text-base" onClick={() => a.press({ do: 'walkhere' })}>{P.walkHere.label}</Button> : null}
      </div>
      {P.full ? (
        <section className="flex flex-col gap-4">
          <div role="group" aria-label="Which POs" className="flex flex-wrap gap-2">{P.tabs.map((t: { id: string; label: string; n: number }) => <ToggleButton key={t.id} pressed={t.id === P.on} className={TOUCH} onClick={() => a.press({ do: 'chip', v: t.id })}>{t.label} <b>{t.n}</b></ToggleButton>)}</div>
          <div className="grid grid-cols-1 gap-x-8 @2xl:grid-cols-2 @5xl:grid-cols-3">
            {P.rows.map((r: Row) => (
              <button key={r.fb} type="button" id={'prs-o-' + r.fb} onClick={() => a.press({ do: 'open', v: r.fb, list: 'tab' })} className="flex min-h-16 min-w-0 items-center gap-3 border-b py-2 text-left hover:bg-muted/50">
                <Pic pic={vm.pic(r.fb)} className="h-14 w-11 shrink-0 rounded-md" />
                <span className="min-w-0 flex-1"><span className="flex gap-2"><b>{r.id}</b>{r.priority === 'urgent' ? <b className="text-destructive-soft-foreground">Urgent</b> : null}</span><span className="block truncate text-sm text-muted-foreground">{r.name}</span></span>
                <span className="shrink-0 text-right"><b className={cn('block font-semibold', ageCls(r.stuck))}>{ageWords(r.days)}</b><span className="text-sm text-muted-foreground">{r.cap}</span></span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Button variant="outline" size="icon" aria-label="Previous page" disabled={P.page < 1} className="size-10" onClick={() => a.press({ do: 'page', v: '-1', at: P.page })}><ChevronLeft aria-hidden /></Button>
            <Button variant="outline" size="icon" aria-label="Next page" disabled={P.to >= P.total} className="size-10" onClick={() => a.press({ do: 'page', v: '1', at: P.page })}><ChevronRight aria-hidden /></Button>
            <span>{P.from} to {P.to} of {P.total}, longest here first</span>
          </div>
        </section>
      ) : P.sections.map((sec: { list: string; title: string; tone: string; rows: Row[] }) => (
        <section key={sec.list} className="flex flex-col gap-3">
          <h2 className={cn('border-t pt-3 text-xl font-semibold', sec.tone === 'stuck' && 'text-destructive-soft-foreground', sec.tone === 'wait' && 'text-warning-soft-foreground')}>{sec.title}</h2>
          <div className="grid grid-cols-2 gap-3 @xl:grid-cols-3 @3xl:grid-cols-4 @5xl:grid-cols-6">{sec.rows.map((r: Row) => <Tile key={r.fb} r={byFb.get(r.fb) as Row} pic={vm.pic(r.fb)} list={sec.list} a={a} />)}</div>
        </section>
      ))}
      <Foot vm={vm} a={a} />
    </div>
  )
}

function Old({ vm, a }: { vm: Vm; a: Actions }) {
  const O = vm.old as NonNullable<Vm['old']>
  return (
    <div className="flex flex-col gap-6">
      <div>
        <Button variant="link" className="h-auto min-h-10 gap-1 px-0 font-medium" onClick={() => a.press({ do: 'up' })}><ChevronLeft aria-hidden />All places</Button>
        <h1 className="text-4xl font-semibold tracking-tight">Old POs</h1>
        <p className="mt-1 text-lg text-muted-foreground">{count(O.count, 'PO')} nobody follows now, and the finished ones. To follow one again, open it and say where it is.</p>
      </div>
      <div role="group" aria-label="Which POs" className="flex flex-wrap items-center gap-2">
        {O.views.map(v => <ToggleButton key={v.id} pressed={v.on} className={TOUCH} onClick={() => a.press({ do: 'view', v: v.id })}>{v.t} <b>{num(v.n)}</b></ToggleButton>)}
        <label className="flex items-center gap-2 text-sm text-muted-foreground">Sort
          <Select value={O.sort} onValueChange={v => a.press({ do: 'sort', v: String(v) })} items={O.sorts.map(s => ({ value: s.id, label: s.t }))}>
            <SelectTrigger id="prs-k-sort" aria-label="Sort" className="h-10 pointer-coarse:h-11"><SelectValue /></SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>{O.sorts.map(s => <SelectItem key={s.id} value={s.id}>{s.t}</SelectItem>)}</SelectContent>
          </Select>
        </label>
      </div>
      <Card className="gap-0 p-0">
        {O.rows.length ? O.rows.map(r => <OldRowView key={r.fb} r={r} a={a} />) : <p className="p-9 text-center text-muted-foreground">No PO here.</p>}
      </Card>
      {O.more ? <div><Button variant="outline" className="h-11" onClick={() => a.press({ do: 'older' })}>Show {O.more.n} more of {num(O.more.left)}</Button></div> : null}
      <Foot vm={vm} a={a} old />
    </div>
  )
}
function OldRowView({ r, a }: { r: OldRow; a: Actions }) {
  return (
    <div className="relative grid grid-cols-[3rem_minmax(0,1fr)] gap-x-3 gap-y-2 border-b px-3 py-3 last:border-b-0 hover:bg-muted/40 @3xl:grid-cols-[3rem_minmax(0,1.3fr)_minmax(0,1.6fr)_7rem_7rem]">
      <Pic pic={r.pic} className="h-14 w-12 rounded-md" />
      <div className="min-w-0">
        <button type="button" id={'prs-o-' + r.fb} onClick={() => a.press({ do: 'hit', v: r.fb })} className="text-left outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring"><b>{r.id}</b> <span className="font-semibold">{r.name}</span></button>
        <p className="text-sm text-muted-foreground">{r.by}</p>
        {r.badges.length ? <div className="mt-1 flex flex-wrap gap-1">{r.badges.map(b => <Badge key={b.t} variant={b.tone === '' ? 'secondary' : 'outline'} title={b.title || undefined} className={cn('h-auto whitespace-normal', b.tone === 'bad' && 'border-transparent bg-destructive-soft text-destructive-soft-foreground', (b.tone === 'amb' || b.tone === 'urg') && 'border-transparent bg-warning-soft text-warning-soft-foreground')}>{b.t}</Badge>)}</div> : null}
        {r.last ? <p className="mt-1 text-sm text-muted-foreground">{r.last}</p> : null}
      </div>
      <div className="col-span-2 flex min-w-0 flex-col gap-0.5 @3xl:col-span-1">
        <b className="text-sm">{r.place}</b>
        <span role="img" aria-label={r.stepsSay} className="my-1 flex items-center gap-3.5">{r.steps.map((s, i) => <i key={i} className={cn('size-2.5 rounded-full border-2 border-muted-foreground', s.state === 'done' && 'border-primary bg-primary', s.state === 'now' && 'size-3.5 border-4 border-primary', s.state === 'missed' && 'border-dotted')} />)}</span>
        <span className="text-sm text-muted-foreground">{r.say}</span>
        {r.next ? <span className="text-sm text-muted-foreground">Next: <b>{r.next.label}</b> ({r.next.why})</span> : null}
      </div>
      <div className="flex flex-col text-sm"><b>{r.pcs[0]}</b>{r.pcs.slice(1).map(x => <span key={x} className="text-muted-foreground">{x}</span>)}</div>
      <div className="flex flex-col items-start gap-0.5 text-sm">{r.days ? <><b>{r.days}</b>{r.here ? <span className="text-muted-foreground">here</span> : null}</> : null}{r.stuck ? <StatusChip tone={r.stuckTone === 'stuck' ? 'uncleared' : 'pending'} label={r.stuck} /> : null}</div>
    </div>
  )
}

// What other modules hang on a PO ("More": holds, notes, the approve buttons, the track, sizes) is today's own HTML, put in once and left alone, so every button there is today's button.
function MoreBox({ box, a }: { box: { seq: number; html: string }; a: Actions }) {
  useEffect(() => { a.press({ do: 'moreReady', v: String(box.seq) }) }, [box.seq, a])
  return <div className="prs prs-more-old"><div className="moreb" dangerouslySetInnerHTML={{ __html: box.html }} /></div>
}

function PoView({ vm, a }: { vm: Vm; a: Actions }) {
  const p = vm.po as PoVm
  if (p.missing) return <div className="flex flex-col items-start gap-4 py-6"><h1 className="text-2xl font-semibold">This PO is not on file</h1><Button variant="outline" className="h-11" onClick={() => a.press({ do: 'up' })}>Close</Button></div>
  const M = p.moves
  return (
    <div className="grid min-h-dvh gap-0 @3xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <Pic pic={p.pic} className="aspect-[4/3] w-full rounded-none @3xl:sticky @3xl:top-0 @3xl:aspect-auto @3xl:h-dvh" />
      <div className="flex min-w-0 flex-col gap-6 p-5 pb-24 @3xl:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="icon" variant="outline" aria-label="Previous PO" disabled={p.step.i < 1} className="size-10 pointer-coarse:size-11" onClick={() => a.press({ do: 'step', v: '-1' })}><ChevronLeft aria-hidden /></Button>
          <Button size="icon" variant="outline" aria-label="Next PO" disabled={p.step.i >= p.step.n - 1} className="size-10 pointer-coarse:size-11" onClick={() => a.press({ do: 'step', v: '1' })}><ChevronRight aria-hidden /></Button>
          <span className="text-sm whitespace-nowrap text-muted-foreground">{p.step.i + 1} of {p.step.n}</span>
          <Scan vm={vm} a={a} short className="min-w-0 flex-1 basis-40 @3xl:max-w-60 @3xl:flex-none @3xl:ml-auto" />
          <Button variant="outline" className="h-10 pointer-coarse:h-11" onClick={() => a.press({ do: 'up' })}>Close</Button>
        </div>
        <Banners vm={{ ...vm, range: null }} a={a} />
        <div>
          <p className="flex flex-wrap items-center gap-x-2"><b>{p.id}</b><span className="text-muted-foreground">{p.code}</span>{p.tags ? <Badge variant="outline" className="border-transparent bg-warning-soft text-warning-soft-foreground">{p.tags}</Badge> : null}</p>
          <h1 className="text-2xl font-semibold">{p.name}</h1>
          {p.written ? <p className="text-muted-foreground">Written on the PO as: {p.written}</p> : null}
          {p.notInShopify ? <p className="mt-1"><StatusChip tone="pending" label={`${p.code} is not in Shopify. Check the code.`} /></p> : null}
        </div>
        <div>
          <div className={cn('text-6xl font-semibold tracking-tight @3xl:text-7xl', p.tone === 'stuck' ? 'text-destructive-soft-foreground' : p.tone ? 'text-warning-soft-foreground' : '')}>{p.age}</div>
          <p className="mt-1 text-lg">{p.where}</p>
          {p.vendor ? <p className="text-muted-foreground">{p.vendor}</p> : null}
        </div>
        <dl className="grid grid-cols-1 gap-4 @xl:grid-cols-3">
          {[['Ask', p.ask], ['Next', p.next], ['Pieces', p.pieces]].map(([k, v]) => <div key={k} className="border-t pt-2"><dt className="text-sm text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>)}
        </dl>
        {M ? <Moves M={M} a={a} /> : null}
        {p.entry ? <div><Button className="h-12 px-6" onClick={() => a.press({ do: 'entry', v: p.entry })}>Open data entry (PC)</Button></div> : null}
        <div className="mt-auto flex items-center justify-between gap-2"><span className="text-sm text-muted-foreground">{p.trail}</span><Button variant="link" className="px-0" aria-expanded={p.more} onClick={() => a.press({ do: 'more' })}>More</Button></div>
        {p.moreBox ? <MoreBox key={p.moreBox.seq} box={p.moreBox} a={a} /> : null}
      </div>
    </div>
  )
}

function Moves({ M, a }: { M: NonNullable<Moves>; a: Actions }) {
  if (M.kind === 'wait') return <Alert><AlertDescription className="flex flex-wrap items-center gap-3"><span>{M.say}</span><Button variant="outline" className={TOUCH} onClick={() => a.press({ do: 'drop', v: M.n })}>Take it back</Button></AlertDescription></Alert>
  if (M.kind === 'no') return <p className="text-muted-foreground">{M.text}</p>
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold">Where is it now?</h2>
      {M.bad ? <p role="alert" className="text-destructive-soft-foreground">{M.bad}</p> : null}
      <div className="grid grid-cols-2 gap-2 @xl:grid-cols-3 @3xl:grid-cols-4">
        {M.places.map(x => <ToggleButton key={x.id} id={'prs-to-' + x.id} pressed={x.on} onClick={() => a.press({ do: 'to', v: x.id })} className="h-auto min-h-16 flex-col items-start justify-center gap-0 py-2 whitespace-normal"><b>{x.t}</b>{x.s ? <span className="text-sm font-normal">{x.s}</span> : null}</ToggleButton>)}
      </div>
      {M.pick ? (
        <div className="flex flex-wrap items-center gap-2">
          {M.days.map(d => <ToggleButton key={d.v} pressed={d.on} disabled={d.off} className="h-11" onClick={() => a.press({ do: 'day', v: d.v })}>{d.t}</ToggleButton>)}
          <label className="flex items-center gap-2 text-sm text-muted-foreground">or<Input type="date" id="prs-k-day" aria-label="Another day" min={M.min} max={M.max} value={M.day} onChange={e => a.press({ do: 'day', v: e.target.value })} className="h-11 w-auto" /></label>
          <Button className="h-12 flex-1 basis-52 px-6 text-base" disabled={M.busy} onClick={() => a.press({ do: 'save' })}>{M.save}</Button>
        </div>
      ) : null}
      {M.err ? <p role="alert" className="text-destructive-soft-foreground">{M.err}</p> : null}
    </div>
  )
}

export default function PORegistry({ store, actions }: Props) {
  const vm = useSyncExternalStore(store.subscribe, store.get)
  if (vm.mode === 'ok' && vm.view === 'po' && vm.po) return <div className="@container bg-background text-foreground"><PoView vm={vm} a={actions} /></div>
  return (
    <div className="@container min-h-dvh bg-background text-foreground">
      <div className="mx-auto flex max-w-[110rem] flex-col gap-5 p-4 pb-32 @3xl:p-8 @3xl:pb-24">
        {vm.mode === 'ok' ? <Header vm={vm} a={actions} /> : <header className="flex items-center gap-4">{vm.inPage ? <Button variant="outline" size="icon" aria-label="Open the app menu" className="size-10" onClick={() => actions.press({ do: 'menu' })}><Menu aria-hidden /></Button> : null}<h2 className="text-xl font-semibold">PO Registry</h2></header>}
        {vm.mode === 'restricted' ? <p data-por-restricted="1">The PO Registry is not on your account. Your POs are in the <b>QC Department</b>.</p> : null}
        {vm.mode === 'loading' ? <p>Loading the POs</p> : null}
        {vm.mode === 'error' ? (
          <Alert variant="destructive" role="alert"><CircleAlert aria-hidden /><AlertDescription className="flex flex-col items-start gap-2"><b>The PO list could not be read</b><span>pos: the read failed. Check the firestore.rules block for pos and that the published rules match the repo.</span><Button variant="outline" className="h-11" onClick={() => actions.press({ do: 'retry' })}>Try again</Button></AlertDescription></Alert>
        ) : null}
        {vm.mode === 'ok' ? <><Banners vm={vm} a={actions} />{vm.view === 'old' ? <Old vm={vm} a={actions} /> : vm.view === 'place' ? <Place vm={vm} a={actions} /> : <Floor vm={vm} a={actions} />}</> : null}
      </div>
    </div>
  )
}
