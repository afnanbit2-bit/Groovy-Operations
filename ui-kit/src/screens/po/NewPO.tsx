import { useId, useState, useSyncExternalStore, type ReactNode } from 'react'
import { ArrowLeft, Check, CircleAlert, CircleCheck, CircleDashed, Circle, Clock, ListOrdered, TriangleAlert, X } from 'lucide-react'
import { DropZone } from '@/components/DropZone'
import { SaveButton } from '@/components/SaveButton'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { ToggleButton, segmentTabClass } from '@/components/ui/toggle-button'
import { cn } from '@/lib/utils'

// New PO, the form: a VIEW. js/po-new.js makes the model (_ponKitVm) and keeps every rule, check and save; a press goes to press() with what the button is for, typing to type().
// The ids are the ones of today's form: js/po-new.js puts the focus on the box that needs something.
type Only = { show: boolean; on: boolean }
type Chip = { v: string; t: string; s: string; dot: string; on: boolean }
type Box = { v: string; from: string; only: Only; chips: Chip[] }
type Choice = { k: string; label: string; had: string; now: string; go: boolean }
type Up = { n: number; round: number; say: string; bad: string }
type Kt = { k: string; t: string }
type Sell = { note?: string; head?: string; cls?: string; say?: string[]; again?: boolean; season?: boolean; dl?: [string, string][] | null; rows?: [string, string, string][]; fresh?: { at: string; run: boolean; old: boolean; say: string; bad: boolean } | null }
type Rec = { note?: string; head?: string; sizes?: string; work?: string; slow?: string; wait?: boolean }
type Qty = {
  total: string; some: boolean; layers: string; said: string; sug: { t: string; po?: string; use?: number; test?: number[] }; wants: boolean; last: boolean; gone: { t: string; add: string[] } | null; lay: number; max: number; left: string; calc: string; pieces: string; note: string
  sizes: { z: string; r: string; n: number; want: number; est: boolean; last: number }[]
}
type Det = {
  own: string[]; pics: string[]; upPics: Up; upChart: Up; chart: { img: string; mine: boolean; n: number; some: string } | null; like: { v: string; t: string; s: string }[]; sizes: { z: string; on: boolean }[]
  seasons: { id: string; t: string; on: boolean }[]; allYear: boolean; trims: string; href: string; note: string
}
type Done = { h: string; told: string; again: boolean; fail: string; lib: { busy: boolean; why: string; text: string; done: boolean; theirs: string } | null }
type Form = {
  key: string; look: boolean; out: boolean; has: boolean; sample: boolean; errs: Record<string, string>; msg: { text: string; id: string } | null; title: string; sub: string; save: string; clear: string; rail: { t: string; off: boolean }[]; news: string
  clash: { by: string; ver: number; id: string; sizes: string[]; rows: { t: string; n: number[] }[]; more: string } | null; warns: { t: string; po: string; go: string }[]; oldies: string
  prod: { name: string; code: string; img: string; gone: boolean; swap: boolean } | null; noProd: '' | 'failed' | 'loading' | 'pick'; sell: Sell; rec: Rec; tab: string; tabs: { k: string; t: string; need: number; n: number }[]
  type: string; reason: string; over: string; prio: string; lock: boolean; why: string; qty: Qty
  fab: { fab: Box; col: Box; fin: Box | null; roll: string; fab2: string; colour2: string; fabs: string[]; work: { k: string; t: string; on: boolean }[]; none: boolean; workFrom: string; workOnly: Only; order: Kt[] }
  det: Det | null; due: string; notes: string; noteLen: string; noteBad: boolean; need: Kt[]; good: Kt[]; chg: Choice[]; lib: string
}
type Base = { view: 'form' | 'list'; lay: string; ask: { h: string; t: string; yes: string } | null; done: Done | null; pdf: string; toast: string | null; waits: Record<string, boolean>; busy: boolean }
type Vm = Base & Form
type Press = Partial<Record<'do' | 'tabs' | 'tab' | 'v' | 'need' | 'pick' | 'add' | 'lib' | 'again' | 'off' | 'mz' | 'mzt' | 'sea' | 'w' | 'to' | 'n' | 'po', string>>
type Actions = { press: (d: Press) => void; type: (d: { k?: string; q?: string; r?: string; only?: string }, v: string | boolean) => void; files: (k: string, l: File[]) => void; hide: () => void }
type Part = { s: Vm; a: Actions }

const TALL = 'h-10 pointer-coarse:h-12'
const Err = ({ s, k }: { s: Vm; k: string }) => s.errs[k] ? <p role="alert" id={'pon-e-' + k} className="flex items-start gap-1.5 text-sm font-medium text-destructive-soft-foreground"><CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />{s.errs[k]}</p> : null
const bad = (s: Vm, k: string) => s.errs[k] ? { 'aria-invalid': true, 'aria-describedby': 'pon-e-' + k } : {}

function Field({ s, k, label, children, className }: { s: Vm; k: string; label?: ReactNode; children: ReactNode; className?: string }) {
  return <div id={'pon-w-' + k} className={cn('flex min-w-0 scroll-mt-20 flex-col gap-2', className)}>{label}{children}<Err s={s} k={k} /></div>
}
/** A label, where the value came from, and the choice to keep it off the library. */
function Head({ label, htmlFor, id, from, only, k, a }: { label: string; htmlFor?: string; id?: string; from: string; only: Only; k: string; a: Actions }) {
  return (
    <div className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1">
      {htmlFor ? <Label htmlFor={htmlFor}>{label}</Label> : <span id={id} className="text-sm leading-none font-medium">{label}</span>}
      {from ? <span className="text-xs text-muted-foreground">{from}</span> : null}
      {only.show ? <Label className="ml-auto min-h-6 text-xs font-normal"><Switch size="sm" checked={only.on} onCheckedChange={v => a.type({ only: k }, v)} />Only for this PO</Label> : null}
    </div>
  )
}
function Pick({ s, a, k, label, options, value, invalid, locked }: Part & { k: string; label: ReactNode; options: string[][]; value: string; invalid?: boolean; locked?: string }) {
  const id = useId()
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span id={id} className="text-sm leading-none font-medium">{label}</span>
      <div id={'pon-' + k} role="group" aria-labelledby={id} aria-describedby={s.errs[k] ? 'pon-e-' + k : undefined} className={cn('flex flex-wrap gap-1.5', invalid && 'rounded-lg ring-2 ring-destructive ring-offset-2 ring-offset-card')}>
        {options.map(([v, t]) => <ToggleButton key={v} pressed={value === v} disabled={!!locked && v !== locked} onClick={() => a.press({ tabs: k, v })} className={cn(TALL, 'flex-1 px-2.5')}>{t}</ToggleButton>)}
      </div>
    </div>
  )
}
function Link({ onClick, children, id, label, busy }: { onClick: () => void; children: ReactNode; id?: string; label?: string; busy?: boolean }) {
  return <Button id={id} variant="link" aria-label={label} aria-disabled={busy || undefined} onClick={() => { if (!busy) onClick() }} className="h-auto min-h-8! px-0 text-left whitespace-normal text-current underline pointer-coarse:min-h-10!">{children}</Button>
}
function Note({ tone, children, id, live }: { tone: 'warn' | 'bad' | 'plain'; children: ReactNode; id?: string; live?: 'status' | 'alert' }) {
  const Icon = tone === 'plain' ? CircleDashed : tone === 'warn' ? TriangleAlert : CircleAlert
  return (
    <Alert id={id} role={live} className={cn('scroll-mt-20 border-transparent', tone === 'warn' ? 'bg-warning-soft text-warning-soft-foreground' : tone === 'bad' ? 'bg-destructive-soft text-destructive-soft-foreground' : 'bg-muted text-foreground')}>
      <Icon aria-hidden /><AlertDescription className="flex flex-wrap items-center gap-x-3 text-current">{children}</AlertDescription>
    </Alert>
  )
}
function Chips({ list, k, id, a }: { list: Chip[]; k: string; id: string; a: Actions }) {
  if (!list.length) return null
  return (
    <div className="flex flex-wrap gap-1.5">
      {list.map((o, i) => (
        <ToggleButton key={o.v} id={`pon-ch-${id}-${i}`} pressed={o.on} onClick={() => a.press({ pick: k, v: o.v })} className="h-auto min-h-10 max-w-full px-2.5 py-1 text-left whitespace-normal">
          {o.dot ? <i aria-hidden className="size-3.5 shrink-0 rounded-full border border-border" style={{ background: o.dot }} /> : null}<span>{o.t}{o.s ? <span className="block text-xs font-normal opacity-80">{o.s}</span> : null}</span>
        </ToggleButton>
      ))}
    </div>
  )
}
/** A library value that would change: the old one, the new one, and the two-way choice. */
function Change({ q, a }: { q?: Choice; a: Actions }) {
  if (!q) return null
  return (
    <div role="group" aria-label={`${q.label}: only this PO, or change the library`} className="flex flex-col gap-2 rounded-lg border border-border p-2.5 text-sm">
      <p><b>{q.label}</b> Library: <s className="text-muted-foreground">{q.had}</s> This PO: <b>{q.now}</b></p>
      <div className="flex flex-wrap gap-1.5">
        <ToggleButton pressed={!q.go} onClick={() => a.press({ lib: q.k, v: 'po' })} className="h-10 flex-1">Only this PO</ToggleButton>
        <ToggleButton pressed={q.go} onClick={() => a.press({ lib: q.k, v: 'lib' })} className="h-10 flex-1">Change in library</ToggleButton>
      </div>
    </div>
  )
}

/* ── the head ── */
function Top({ s, a }: Part) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button id="pon-back" variant="outline" className={TALL} onClick={() => a.press({ do: 'back' })}><ArrowLeft aria-hidden />Back to all suggestions</Button>
        <Button id="pon-sugs" variant="outline" className={TALL} aria-expanded={s.out} aria-controls="spo" onClick={() => a.press({ do: 'sugs' })}><ListOrdered aria-hidden />Suggestions</Button>
        <div className="min-w-0"><h1 id="pon-h" className="text-xl leading-tight font-semibold">{s.title}</h1><p id="pon-sub" className="text-sm text-muted-foreground">{s.sub}</p></div>
      </div>
      <ol id="pon-rail" aria-label="Where this PO goes" className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
        {s.rail.map((r, i) => {
          const Icon = i ? r.off ? CircleDashed : Circle : CircleCheck
          return <li key={i} aria-current={i ? undefined : 'step'} className={cn('flex items-start gap-1.5', i ? 'text-muted-foreground' : 'font-semibold')}><Icon aria-hidden className="mt-1 size-3.5 shrink-0" /><span>{r.t}{r.off ? <span className="block text-xs">not needed</span> : null}</span></li>
        })}
      </ol>
    </>
  )
}
function Clash({ s, a }: Part) {
  const c = s.clash
  if (!c) return null
  return (
    <Card id="pon-clash" role="group" aria-label="Two versions of this PO" className="gap-3 bg-warning-soft p-4 text-warning-soft-foreground">
      <p><b>{c.by} saved version {c.ver} of {c.id} while you were changing it.</b> What you typed is not saved. It is still here.</p>
      <Table>
        <TableHeader><TableRow><TableHead className="text-current">Pieces</TableHead>{[...c.sizes, 'Total'].map(z => <TableHead key={z} className="text-right text-current">{z}</TableHead>)}</TableRow></TableHeader>
        <TableBody>{c.rows.map(r => <TableRow key={r.t}><TableHead scope="row" className="text-current">{r.t}</TableHead>{r.n.map((n, i) => <TableCell key={i} className={cn('text-right tabular-nums', c.rows[0].n[i] !== c.rows[1].n[i] && 'font-bold underline')}>{n}</TableCell>)}</TableRow>)}</TableBody>
      </Table>
      {c.more ? <p className="text-sm">From version {c.ver} to yours: {c.more}.</p> : null}
      <div className="flex flex-wrap gap-2"><Button id="pon-theirs" variant="outline" className={cn(TALL, 'text-foreground')} onClick={() => a.press({ do: 'theirs' })}>Use version {c.ver}</Button><Button id="pon-mine" variant="outline" className={cn(TALL, 'text-foreground')} onClick={() => a.press({ do: 'mine' })}>Keep what I typed</Button></div>
    </Card>
  )
}

/* ── the product, how it sells, the last PO ── */
function Product({ s, a }: Part) {
  const p = s.prod
  return (
    <Card className="gap-3 p-3">
      <Field s={s} k="prod">
        <div className="flex items-center gap-3">
          <div id="pon-pic" className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-center text-xs text-muted-foreground">{p?.img ? <img src={p.img} alt="" className="size-full object-cover" /> : p ? 'No picture' : 'Picture'}</div>
          <div id="pon-what" className="min-w-0 flex-1 text-sm">
            {p ? <><div className="text-base leading-snug font-semibold [overflow-wrap:anywhere]">{p.name}</div><div className="text-muted-foreground">{p.code}</div>{p.gone ? <p className="text-muted-foreground">Not in the Product Library any more. The PO keeps its own details.</p> : null}{p.swap ? <Link id="pon-swap" onClick={() => a.press({ do: 'swap' })}>Change the product</Link> : null}</>
              : s.noProd === 'failed' ? <><p className="font-medium text-destructive-soft-foreground">The products could not be loaded.</p><Link onClick={() => a.press({ do: 'lib' })}>Try again</Link></>
                : <p className="text-muted-foreground">{s.noProd === 'loading' ? 'Loading the Product Library.' : 'Pick a product from the suggestions, or search. Its picture, fabric and sizes come from the Product Library.'}</p>}
          </div>
        </div>
      </Field>
    </Card>
  )
}
const LEVEL: Record<string, { Icon: typeof Clock; cls: string }> = {
  red: { Icon: TriangleAlert, cls: 'bg-destructive-soft text-destructive-soft-foreground' }, amber: { Icon: Clock, cls: 'bg-warning-soft text-warning-soft-foreground' }, green: { Icon: CircleCheck, cls: 'bg-success-soft text-success-soft-foreground' },
}
function Selling({ v, a }: { v: Sell; a: Actions }) {
  const L = LEVEL[v.cls || '']
  return (
    <Card id="pon-sell" aria-live="polite" className="order-last gap-2 p-3 @[960px]:order-none">
      {v.note ? <><h2 className="font-semibold">Selling</h2><p className="text-muted-foreground">{v.note}</p></> : (
        <>
          <h2 className={cn('flex items-center gap-1.5 font-semibold', L && 'rounded-md px-2 py-1', L?.cls)}>{L ? <L.Icon aria-hidden className="size-4 shrink-0" /> : null}{v.head}</h2>
          {v.say?.map(t => <p key={t}>{t}</p>)}
          {v.again ? <Link onClick={() => a.press({ do: 'sell' })}>Try again</Link> : null}
          {v.season ? <Link id="pon-seasn" onClick={() => a.press({ need: 'season' })}>Set its season</Link> : null}
          {v.dl ? <dl className="grid grid-cols-2 gap-x-3 gap-y-1">{v.dl.map(([t, d]) => <div key={t} className="contents"><dt className="text-muted-foreground">{t}</dt><dd className="font-medium">{d}</dd></div>)}</dl> : null}
          {v.dl && v.rows?.length ? (
            <Table>
              <TableHeader><TableRow><TableHead className="h-8 px-1">Size</TableHead><TableHead className="h-8 px-1 text-right">Stock</TableHead><TableHead className="h-8 px-1 text-right">Days left</TableHead></TableRow></TableHeader>
              <TableBody>{v.rows.map(r => <TableRow key={r[0]}><TableHead scope="row" className="h-8 px-1">{r[0]}</TableHead><TableCell className={cn('px-1 py-1 text-right tabular-nums', Number(r[1]) <= 0 && 'font-semibold text-destructive-soft-foreground')}>{r[1]}</TableCell><TableCell className={cn('px-1 py-1 text-right tabular-nums', r[2] === 'Out' && 'font-semibold text-destructive-soft-foreground')}>{r[2]}</TableCell></TableRow>)}</TableBody>
            </Table>
          ) : null}
          {v.fresh ? (
            <div className="flex flex-col gap-1 text-xs text-muted-foreground">
              <div className="flex flex-wrap items-center justify-between gap-x-2"><span>{v.fresh.at ? <>Stock numbers of <b>{v.fresh.at}</b></> : 'Reading the numbers'}</span><Link id="pon-fresh" busy={v.fresh.run} onClick={() => a.press({ do: 'fresh' })}>{v.fresh.run ? 'Reading' : 'Refresh'}</Link></div>
              {v.fresh.old ? <Note tone="warn" live="status"><span><b>These numbers are more than 24 hours old.</b> Press Refresh before you use them.</span></Note> : null}
              {v.fresh.say ? <p role="status" className={v.fresh.bad ? 'font-medium text-destructive-soft-foreground' : ''}>{v.fresh.say}</p> : null}
            </div>
          ) : null}
        </>
      )}
    </Card>
  )
}
function Recipe({ v, a }: { v: Rec; a: Actions }) {
  return (
    <Card id="pon-rec" className="order-last gap-1.5 p-3 @[960px]:order-none">
      <h2 className="font-semibold">Recipe book</h2>
      {v.note ? <p className="text-muted-foreground">{v.note}</p> : <><p>{v.head}</p><p className="text-muted-foreground">{v.sizes}</p><p>{v.work}</p>{v.slow ? <p>{v.slow}</p> : null}{v.wait ? <p className="text-muted-foreground">Real days show here once a PO finishes.</p> : null}<Button variant="outline" className={TALL} onClick={() => a.press({ do: 'last' })}>Use last settings</Button></>}
    </Card>
  )
}

/* ── the three parts of the form ── */
function Total({ q, a, s }: { q: Qty; a: Actions; s: Vm }) {
  const [own, setOwn] = useState<string | null>(null)   // the box keeps what is typed until it is left; then it says what the layers make of it
  return <Input id="pon-total" inputMode="numeric" autoComplete="off" maxLength={6} placeholder="0" className="h-11 text-lg tabular-nums md:text-lg" {...bad(s, 'qty')} value={own !== null && q.some ? own : q.total} onChange={e => { setOwn(e.target.value); a.type({ q: 'total' }, e.target.value) }} onBlur={() => setOwn(null)} />
}
function Quantity({ s, a }: Part) {
  const q = s.qty, over = q.lay > q.max
  return (
    <div className="flex flex-col gap-4">
      <div className="grid items-start gap-3 @[420px]/mid:grid-cols-2 @[620px]/mid:grid-cols-[1.2fr_1.2fr_1fr]">
        <Pick s={s} a={a} k="type" label="PO type" value={s.type} options={[['production', 'Production'], ['sample', 'Sample']]} />
        {s.sample ? null : <Pick s={s} a={a} k="reason" label="Reason" value={s.reason} options={[['restock', 'Restock'], ['new_drop', 'New drop']]} />}
        {s.sample ? null : <Field s={s} k="over"><Pick s={s} a={a} k="over" label="For overselling?" value={s.over} invalid={!!s.errs.over} options={[['yes', 'Yes'], ['no', 'No']]} /></Field>}
      </div>
      <div id="pon-w-qty" className="flex scroll-mt-20 flex-col gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex w-32 flex-col gap-2"><Label htmlFor="pon-total">Total pieces</Label><Total key={s.key} s={s} q={q} a={a} /></div>
          <div className="flex w-24 flex-col gap-2"><Label htmlFor="pon-layers">Layers</Label><Input id="pon-layers" inputMode="numeric" autoComplete="off" maxLength={5} placeholder="0" className="h-11 text-lg tabular-nums md:text-lg" {...bad(s, 'qty')} value={q.layers} onChange={e => a.type({ q: 'layers' }, e.target.value)} /></div>
          <div id="pon-sug" className="flex min-h-11 min-w-0 flex-1 basis-56 flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {q.sug.use ? <Button variant="outline" className={cn(TALL, 'text-foreground')} onClick={() => a.press({ do: 'use' })}>Use these {q.sug.use}</Button> : null}
            {q.sug.test ? <><span>Test run</span>{q.sug.test.map(n => <Button key={n} variant="outline" className={cn(TALL, 'text-foreground')} onClick={() => a.press({ n: String(n) })}>{n}</Button>)}</> : null}
            <span>{q.sug.t}</span>{q.sug.po ? <Button id="pon-dr" variant="outline" className={cn(TALL, 'text-foreground')} onClick={() => a.press({ po: q.sug.po })}>See it</Button> : null}
          </div>
        </div>
        {q.said ? <p id="pon-said" role="status" className="text-sm">{q.said}</p> : null}
        {q.sizes.length ? (
          <Table id="pon-sizes" aria-label="Pieces of each size" className="table-fixed">
            <TableHeader><TableRow><TableHead className="w-24 px-1">Size</TableHead>{q.sizes.map(x => <TableHead key={x.z} className="px-1 text-center"><label htmlFor={'pon-r-' + x.z}>{x.z}</label></TableHead>)}</TableRow></TableHeader>
            <TableBody>
              <TableRow><TableHead scope="row" className="px-1 whitespace-normal">In one layer</TableHead>{q.sizes.map(x => <TableCell key={x.z} className="p-1"><Input id={'pon-r-' + x.z} inputMode="numeric" autoComplete="off" maxLength={3} placeholder="0" aria-label={`${x.z}, pieces in one layer`} aria-invalid={over || undefined} className="h-11 min-w-10 px-1 text-center text-lg tabular-nums md:text-lg" value={x.r} onChange={e => a.type({ r: x.z }, e.target.value)} /></TableCell>)}</TableRow>
              <TableRow><TableHead scope="row" className="px-1">Pieces</TableHead>{q.sizes.map(x => <TableCell key={x.z} className="px-1 text-center text-base font-semibold tabular-nums"><output id={'pon-n-' + x.z} htmlFor={`pon-r-${x.z} pon-layers`}>{x.n || '–'}</output></TableCell>)}</TableRow>
              {q.wants ? <TableRow><TableHead scope="row" className="px-1 font-normal text-muted-foreground">App wants</TableHead>{q.sizes.map(x => <TableCell key={x.z} className="px-1 text-center text-muted-foreground tabular-nums">{x.want || '–'}{x.est ? <span className="block text-xs">estimate</span> : null}</TableCell>)}</TableRow> : null}
              {q.last ? <TableRow><TableHead scope="row" className="px-1 font-normal text-muted-foreground">Last PO</TableHead>{q.sizes.map(x => <TableCell key={x.z} className="px-1 text-center text-muted-foreground tabular-nums">{x.last || '–'}</TableCell>)}</TableRow> : null}
            </TableBody>
          </Table>
        ) : null}
        {q.gone ? <p id="pon-nosize" role="status" className="flex flex-wrap items-center gap-x-3 text-sm"><b>{q.gone.t}</b>{q.gone.add.map(z => <Link key={z} id={'pon-add-' + z} onClick={() => a.press({ add: z })}>Add {z}</Link>)}</p> : null}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <span id="pon-left" className={cn('flex items-center gap-1.5 text-sm', over ? 'font-semibold text-destructive-soft-foreground' : 'text-muted-foreground')}>{over ? <TriangleAlert aria-hidden className="size-4" /> : null}{q.left}</span>
          <span id="pon-sum" className="text-base">{q.calc}<b className="text-lg tabular-nums">{q.pieces}</b></span>
        </div>
        <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted"><div className={cn('h-full rounded-full transition-[width] motion-reduce:transition-none', over ? 'bg-destructive' : 'bg-primary')} style={{ width: Math.min(100, q.lay / q.max * 100) + '%' }} /></div>
        <Err s={s} k="qty" />
        {q.note ? <p id="pon-zn" className="text-sm text-muted-foreground">{q.note}</p> : null}
      </div>
    </div>
  )
}
function Fabric({ s, a }: Part) {
  const f = s.fab, c = (k: string) => s.chg.find(q => q.k === k), list = useId()
  const text = (id: string, k: string, v: string, max: number, more?: object) => <Input id={'pon-' + id} maxLength={max} autoComplete="off" className="h-11" value={v} onChange={e => a.type({ k }, e.target.value)} {...more} />
  return (
    <div className="flex flex-col gap-5">
      <Field s={s} k="fab" label={<Head label="Fabric type" htmlFor="pon-fab" from={f.fab.from} only={f.fab.only} k="fab" a={a} />}>{text('fab', 'fab', f.fab.v, 80, { placeholder: 'Search, or type a new one', ...bad(s, 'fab') })}<Chips list={f.fab.chips} k="fab" id="fab" a={a} /><Change q={c('fab')} a={a} /></Field>
      <Field s={s} k="col" label={<Head label={f.fin ? 'Fabric colour before dyeing' : 'Fabric colour'} htmlFor="pon-col" from={f.col.from} only={f.col.only} k="col" a={a} />}>{text('col', 'colour', f.col.v, 80, bad(s, 'col'))}<Chips list={f.col.chips} k="colour" id="col" a={a} /></Field>
      {f.fin ? <Field s={s} k="fin" label={<Head label="Colour after dyeing" htmlFor="pon-fin" from={f.fin.from} only={f.fin.only} k="col" a={a} />}>{text('fin', 'fin', f.fin.v, 60, bad(s, 'fin'))}<Chips list={f.fin.chips} k="fin" id="fin" a={a} /></Field> : null}
      {s.sample ? <div className="flex flex-col gap-2"><Label htmlFor="pon-roll">Fabric or roll number</Label>{text('roll', 'roll', f.roll, 120, { placeholder: 'For the sample only' })}</div> : <Change q={c('col')} a={a} />}
      <Field s={s} k="two">
        <div className="grid gap-3 @[480px]/mid:grid-cols-2">
          <div className="flex flex-col gap-2"><Label htmlFor="pon-fab2">Second fabric (optional)</Label>{text('fab2', 'fab2', f.fab2, 80, { placeholder: 'Rib or contrast', list })}</div>
          <div className="flex flex-col gap-2"><Label htmlFor="pon-colour2">Its colour</Label>{text('colour2', 'colour2', f.colour2, 80)}</div>
        </div>
        <datalist id={list}>{f.fabs.map(x => <option key={x} value={x} />)}</datalist>
      </Field>
      <Field s={s} k="work" label={<Head label="Extra work on this PO" id="pon-l-work" from={f.workFrom} only={f.workOnly} k="work" a={a} />}>
        <div id="pon-work" role="group" aria-labelledby="pon-l-work" className={cn('flex flex-wrap gap-1.5', s.errs.work && 'rounded-lg ring-2 ring-destructive ring-offset-2 ring-offset-card')}>
          {f.work.map(w => <ToggleButton key={w.k} pressed={w.on} onClick={() => a.press({ w: w.k })} className={TALL}>{w.t}</ToggleButton>)}<ToggleButton pressed={f.none} onClick={() => a.press({ w: 'none' })} className={TALL}>None</ToggleButton>
        </div>
        {f.order.length > 1 ? <p id="pon-order" className="flex flex-wrap items-center gap-x-1.5 text-sm">Goes to {f.order.map((j, i) => i ? <span key={j.k} className="inline-flex items-center gap-1.5">then <Link id={'pon-to-' + j.k} label={`${j.t}: go there before ${f.order[i - 1].t}`} onClick={() => a.press({ to: j.k })}>{j.t}</Link></span> : <b key={j.k}>{j.t}</b>)}<span className="text-muted-foreground">Press a name to go there earlier.</span></p> : null}
        <Change q={c('work')} a={a} />
      </Field>
    </div>
  )
}
function Thumb({ src, off, label }: { src: string; off?: () => void; label?: string }) {
  return (
    <span className="relative inline-flex size-20 overflow-hidden rounded-lg border border-border bg-muted">
      <img src={src} alt="" className="size-full object-cover" />
      {off ? <Button size="icon" variant="secondary" aria-label={label} onClick={off} className="absolute top-0 right-0 size-10"><X aria-hidden /></Button> : null}
    </span>
  )
}
function Upload({ k, up, a, multiple }: { k: 'pics' | 'chart'; up: Up; a: Actions; multiple?: boolean }) {
  return (
    <div id={'pon-up-' + k} className="flex flex-col gap-2">
      {up.n ? <p role="status" className="text-sm font-medium">Uploading {up.n === 1 ? '1 picture' : up.n + ' pictures'}</p> : null}
      <DropZone key={up.round} accept="image/*" multiple={multiple} disabled={!!up.n} onFilesChange={l => { if (l.length) a.files(k, l) }} />
      {up.say || up.bad ? <Note tone="bad" live="alert"><span>{[up.say, up.bad && `${up.bad} did not upload.`].filter(Boolean).join(' ')}</span>{up.bad ? <Link id={'pon-again-' + k} onClick={() => a.press({ again: k })}>Try again</Link> : null}</Note> : null}
    </div>
  )
}
function Details({ s, a }: Part) {
  const d = s.det, c = (k: string) => s.chg.find(q => q.k === k)
  if (!d) return <p className="text-muted-foreground">Pick a product first.</p>
  const head = (t: string) => <span className="text-sm leading-none font-medium">{t}</span>
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-5 @[620px]/mid:grid-cols-2">
        <div data-drop="pics"><Field s={s} k="pic" label={head('Pictures')}>
          {d.own.length || d.pics.length ? <div id="pon-pics" className="flex flex-wrap gap-2">{d.own.map(u => <Thumb key={u} src={u} />)}{d.pics.map((u, i) => <Thumb key={u} src={u} label="Remove this picture" off={() => a.press({ off: String(i) })} />)}</div> : null}
          <Upload k="pics" up={d.upPics} a={a} multiple />
        </Field></div>
        {s.sample ? null : <div data-drop="chart"><Field s={s} k="chart" label={head('Size chart')}>
          {d.chart?.img ? <div><Thumb src={d.chart.img} label="Remove the size chart" off={d.chart.mine ? () => a.press({ off: 'chart' }) : undefined} /></div> : null}
          {d.chart?.n ? <p className="text-sm"><b>{d.chart.n} {d.chart.n === 1 ? 'measure' : 'measures'}</b> {d.chart.some}</p> : null}
          <Upload k="chart" up={d.upChart} a={a} /><Change q={c('chart')} a={a} />
        </Field></div>}
      </div>
      {s.sample ? null : <>
        <Field s={s} k="sizes" label={head('Sizes it is made in')}>
          {d.like.length ? <div className="flex flex-wrap gap-1.5">{d.like.map(o => <Button key={o.v} variant="outline" className="h-auto min-h-10 px-2.5 py-1" onClick={() => a.press({ mz: o.v })}><span>{o.t}{o.s ? <span className="block text-xs text-muted-foreground">{o.s}</span> : null}</span></Button>)}</div> : null}
          <div role="group" aria-label="Sizes it is made in" className="flex flex-wrap gap-1.5">{d.sizes.map(x => <ToggleButton key={x.z} id={'pon-mzt-' + x.z} pressed={x.on} onClick={() => a.press({ mzt: x.z })} className={cn(TALL, 'min-w-12')}>{x.z}</ToggleButton>)}</div>
          <Change q={c('sizes')} a={a} />
        </Field>
        <Field s={s} k="season" label={head('When do we sell it?')}>
          <div role="group" aria-label="Seasons" className="flex flex-wrap gap-1.5">{d.seasons.map(x => <ToggleButton key={x.id} id={'pon-sea-' + x.id} pressed={x.on} onClick={() => a.press({ sea: x.id })} className={TALL}>{x.t}</ToggleButton>)}<ToggleButton id="pon-sea-all" pressed={d.allYear} onClick={() => a.press({ sea: 'all' })} className={TALL}>All year</ToggleButton></div>
          <Change q={c('seas')} a={a} />
        </Field>
      </>}
      <div id="pon-trims" className="rounded-lg bg-muted px-3 py-2 text-sm"><b>Trims:</b> {d.trims} {d.href ? <a href={d.href} className="font-medium underline underline-offset-4">Open the product in the library</a> : null}{d.note ? <p className="text-muted-foreground">{d.note}</p> : null}</div>
    </div>
  )
}

/* ── the last column ── */
function Finish({ s, a }: Part) {
  const state = s.waits.save ? 'saving' as const : s.msg ? 'failed' as const : 'idle' as const
  const needs = (l: Kt[]) => <div className="flex flex-wrap gap-x-3">{l.map(x => <Link key={x.k} id={'pon-g-' + x.k} onClick={() => a.press({ need: x.k })}>{x.t}</Link>)}</div>
  return (
    <>
      <Card className="gap-4 p-4">
        <div className="flex flex-col gap-2"><Pick s={s} a={a} k="prio" label="Priority" value={s.prio} locked={s.lock ? 'urgent' : ''} options={[['urgent', 'Urgent'], ['high', 'High'], ['normal', 'Normal']]} />{s.why ? <p id="pon-why" className="text-sm text-muted-foreground">{s.why}</p> : null}</div>
        <Field s={s} k="due" label={<Label htmlFor="pon-due">Due date (optional)</Label>}><Input id="pon-due" type="date" className="h-11" value={s.due} onChange={e => a.type({ k: 'due' }, e.target.value)} {...bad(s, 'due')} /></Field>
        <Field s={s} k="notes" label={<div className="flex flex-wrap items-baseline justify-between gap-x-2"><Label htmlFor="pon-notes">Notes for the floor</Label><span id="pon-nn" className={cn('text-xs', s.noteBad ? 'font-semibold text-destructive-soft-foreground' : 'text-muted-foreground')}>{s.noteLen}</span></div>}><Textarea id="pon-notes" rows={3} className="max-h-64" aria-describedby="pon-nn" value={s.notes} onChange={e => a.type({ k: 'notes' }, e.target.value)} {...(s.errs.notes ? { 'aria-invalid': true } : {})} /></Field>
      </Card>
      <Card className="gap-3 p-4">
        {s.has ? <div id="pon-need" className="flex flex-col">
          {s.need.length ? <><h2 className="font-semibold">Still needed</h2>{needs(s.need)}</> : <p className="flex items-center gap-1.5 font-medium text-success-soft-foreground"><Check aria-hidden className="size-4" />Nothing is missing.</p>}
          {s.good.length ? <><p className="mt-1 text-muted-foreground">Good to add:</p>{needs(s.good)}</> : null}
        </div> : null}
        {s.chg.length || s.lib ? <div id="pon-lib" className="flex flex-col gap-2">{s.chg.map(q => <Change key={q.k} q={q} a={a} />)}{s.lib ? <p className="text-sm"><b>Saved to the Product Library with this PO:</b> {s.lib}.</p> : null}</div> : null}
        <div className="flex flex-col gap-2 *:data-[slot=save]:flex *:data-[slot=save]:items-stretch">
          <SaveButton id="pon-save" state={state} error="" text={{ saving: 'Saving', saved: 'Saved', failed: s.save, queued: 'Queued, not saved yet' }} disabled={s.look} onClick={() => a.press({ do: 'save' })} className="h-11 w-full text-base">{s.save}</SaveButton>
          {s.look ? <p className="text-sm text-muted-foreground">This login can look only. Nothing is saved.</p> : null}
          <div className="flex flex-wrap gap-2"><Button variant="outline" className={cn(TALL, 'flex-1')} aria-disabled={s.waits.look || undefined} onClick={() => a.press({ do: 'look' })}>{s.waits.look ? 'Making the preview' : 'Preview sheet'}</Button><Button id="pon-clear" variant="outline" className={cn(TALL, 'flex-1')} onClick={() => a.press({ do: 'clear' })}>{s.clear}</Button></div>
          <p className="text-xs leading-6 text-muted-foreground pointer-coarse:hidden">{[['Enter', 'next box'], ['Ctrl Enter', 'save'], ['/', 'find'], ['Esc', 'back']].map(([k, t]) => <span key={k} className="mr-2 inline-block">{k.split(' ').map(x => <kbd key={x} className="mr-1 rounded border border-border px-1 font-sans">{x}</kbd>)}{t}</span>)}</p>
        </div>
      </Card>
    </>
  )
}

/* ── the dialogs. They stand over the form and over the list of suggestions ── */
function Dialogs({ s, a }: Part) {
  const d = s.done, close = (open: boolean) => { if (!open) a.hide() }, L = d?.lib
  return (
    <>
      <AlertDialog open={s.lay === 'ask'} onOpenChange={close}>
        <AlertDialogContent id="pon-ask" finalFocus={false}>
          <AlertDialogHeader><AlertDialogTitle>{s.ask?.h}</AlertDialogTitle><AlertDialogDescription>{s.ask?.t}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><Button variant="outline" className={TALL} autoFocus onClick={() => a.press({ do: 'close' })}>Go back</Button><Button id="pon-ay" className={TALL} onClick={() => a.press({ do: 'yes' })}>{s.ask?.yes}</Button></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog open={s.lay === 'done'} onOpenChange={close}>
        <DialogContent id="pon-done" finalFocus={false} className="sm:max-w-md">
          <DialogHeader><DialogTitle className="flex items-center gap-2 pr-10 text-lg leading-tight"><CircleCheck aria-hidden className="size-6 shrink-0 text-success" />{d?.h}</DialogTitle><DialogDescription>{d?.told}</DialogDescription></DialogHeader>
          <div role="status" className="flex flex-col gap-2 empty:hidden">
            {L?.busy ? <p>Saving the details to the Product Library.</p> : L?.why ? <Note tone="bad"><span>The PO is saved, but its details are not in the Product Library yet. {L.why} They are kept here.</span><Link id="pon-libs" onClick={() => a.press({ do: 'libsave' })}>Try again</Link></Note> : L?.done ? <p>Product Library: {L.text}.</p> : null}
            {L?.theirs && !L.busy && !L.why ? <Note tone="warn">{L.theirs}</Note> : null}
            {d?.again ? <Note tone="warn"><span><b>Print the sheet again.</b> The one on paper is an older version.</span></Note> : null}
            {d?.fail ? <Note tone="bad"><span>The PO is saved, but {d.fail} could not be told.</span><Link onClick={() => a.press({ do: 'tell' })}>Try again</Link></Note> : null}
          </div>
          <DialogFooter className="sm:flex-wrap"><Button variant="outline" className={TALL} onClick={() => a.press({ do: 'close' })}>New PO</Button><Button variant="outline" className={TALL} onClick={() => a.press({ do: 'see' })}>See this PO</Button><Button className={TALL} autoFocus aria-disabled={s.waits.print || undefined} onClick={() => a.press({ do: 'print' })}>{s.waits.print ? 'Making the sheet' : 'Print sheet'}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={s.lay === 'view'} onOpenChange={close}>
        <DialogContent id="pon-view" finalFocus={false} initialFocus={() => document.getElementById('pon-view')} className="grid-rows-[auto_1fr] sm:h-[88dvh] sm:max-w-3xl">
          <DialogHeader><DialogTitle>Sheet preview</DialogTitle><DialogDescription>Preview only. Save the PO, then print it.</DialogDescription></DialogHeader>
          {s.pdf ? <iframe id="pon-pdf" title="Sheet preview" src={s.pdf} className="size-full min-h-96 rounded-lg border border-border bg-muted" /> : null}
        </DialogContent>
      </Dialog>
    </>
  )
}

export default function NewPO({ store, actions: a }: { store: { get: () => Vm; subscribe: (f: () => void) => () => void }; actions: Actions }) {
  const s = useSyncExternalStore(store.subscribe, store.get)
  return (
    <>
      {s.view === 'form' ? (
        <div data-testid="kit-new-po" inert={s.busy} className={cn('@container flex min-h-[calc(100dvh-52px)] flex-col gap-4 p-3 pb-32 sm:p-4 sm:pb-24', s.busy && 'opacity-60')}>
          <Top s={s} a={a} />
          <div className="flex flex-col gap-2 empty:hidden">
            {s.msg ? <Note tone="bad" id="pon-msg" live="alert"><span>{s.msg.text}</span>{s.msg.id ? <><Link onClick={() => a.press({ po: s.msg!.id })}>See {s.msg.id}</Link><Link onClick={() => a.press({ do: 'another' })}>Make a new PO from this form</Link></> : null}</Note> : null}
            {s.news ? <Note tone="warn" live="status"><span>{s.news}</span><Link id="pon-newsok" onClick={() => a.press({ do: 'newsok' })}>OK</Link></Note> : null}
            <Clash s={s} a={a} />
            {s.warns.length || s.oldies ? <div id="pon-warn" className="flex flex-col gap-2">{s.warns.map(w => <Note key={w.t} tone="warn" live="status"><span>{w.t}</span>{w.po ? <Link onClick={() => a.press({ po: w.po })}>See it</Link> : w.go ? <Link id="pon-pos" busy={s.waits[w.go]} onClick={() => a.press({ do: w.go })}>Try again</Link> : null}</Note>)}{s.oldies ? <p className="text-sm text-muted-foreground">{s.oldies}</p> : null}</div> : null}
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 @[960px]:grid-cols-[240px_minmax(0,1fr)_280px]">
            <div className="contents @[960px]:flex @[960px]:flex-col @[960px]:gap-3"><Product s={s} a={a} /><Selling v={s.sell} a={a} /><Recipe v={s.rec} a={a} /></div>
            <Card className="gap-4 overflow-visible p-4">
              <div role="tablist" aria-label="Parts of the PO" className="flex gap-1 overflow-x-auto rounded-lg bg-muted p-1">
                {s.tabs.map(t => {
                  const on = s.tab === t.k
                  return <button key={t.k} type="button" role="tab" id={'pon-t-' + t.k} aria-controls={'pon-p-' + t.k} aria-selected={on} tabIndex={on ? 0 : -1} onClick={() => a.press({ tab: t.k })} className={segmentTabClass(on)}>{t.t}{t.n ? <span aria-label={`${t.n} missing${t.need ? `, ${t.need} needed` : ''}`} className={cn('rounded-full bg-background px-1.5 text-xs font-semibold', t.need ? 'text-destructive-soft-foreground' : 'text-foreground')}>{t.need ? '! ' : ''}{t.n}</span> : null}</button>
                })}
              </div>
              {[['qty', Quantity], ['fab', Fabric], ['det', Details]].map(([k, Body]) => { const B = Body as typeof Quantity; return <div key={k as string} role="tabpanel" id={'pon-p-' + k} aria-labelledby={'pon-t-' + k} hidden={s.tab !== k} className="@container/mid"><B s={s} a={a} /></div> })}
            </Card>
            <div className="flex flex-col gap-3"><Finish s={s} a={a} /></div>
          </div>
        </div>
      ) : null}
      <Dialogs s={s} a={a} />
      <div role="status" className="sr-only">{s.busy ? 'Saving the PO. The form is locked until the answer is here.' : ''}</div>
      <div role="status" id="pon-toast" className={cn(s.toast && 'fixed bottom-20 left-1/2 z-[1100] max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-lg bg-foreground px-4 py-2.5 text-sm font-medium text-background shadow-lg')}>{s.toast}</div>
    </>
  )
}
