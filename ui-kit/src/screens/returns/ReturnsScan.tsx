import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { CircleCheck, CircleX, Clock, Download, Hourglass, Inbox, PackageCheck, RefreshCw, RotateCcw, ScanLine, Search, Shirt, TriangleAlert, Undo2, Volume2, VolumeX, WifiOff, type LucideIcon } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SaveButton } from '@/components/SaveButton'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { ToggleButton, segmentTabClass } from '@/components/ui/toggle-button'
import { useIsMobile } from '@/hooks/use-mobile'
import { cn } from '@/lib/utils'
import { RESTOCK, RESULT, sessionCsv, statusLine } from '@/logic/returns.js'

// Returns scan: a VIEW. js/warehouse-returns.js reads, checks and saves everything exactly as today's screen does; every button here calls the function today's
// button calls (actions.*). The text boxes hold their own text (not React's), so a scan that lands in one can be taken out of it again (scbCatch, js/scan-box.js).
type Tone = 'ready' | 'wait' | 'ok' | 'check' | 'problem'
type Item = { title: string; variant: string; sku: string; qty: number }
type Line = { title: string; sku: string; sent: number; back: string; condition: string }
type CardVm = {
  id: number; kind: 'loading' | 'saved' | 'already' | 'choose' | 'notfound' | 'invalid' | 'badcn' | 'error' | 'ready'
  cn: string; input: string; order: string; city: string; status: string; known: boolean; items: Item[] | null; reading: boolean; itemsNote: string; busy: boolean; retry?: boolean; msg: string; why: string
  denim: boolean; unmatched: boolean; ask: boolean; asked: boolean; again: boolean; partial: boolean; condition: string; cond: string; note: string; restock: string; lines: Line[]
  cands: { cn: string; sub: string; items: string }[]; receipt: string; canVoid: boolean; twice: string; err: string; other: { courier: string; order: string } | null
}
type SessionRow = { id: number; time: string; when: string; cn: string; order: string; city: string; what: string; state: keyof typeof RESULT; denim: boolean; damaged: boolean; unmatched: boolean; again: boolean }
type AwaitRow = { cn: string; order: string; city: string; status: string; booked: string; days: number | null; denim: boolean }
type RecvRow = { cn: string; order: string; city: string; voided: boolean; line: string; note: string; denim: boolean; damaged: boolean; unmatched: boolean; mismatch: boolean; denimVoided: boolean }
export type ReturnsVm = {
  denied: boolean; look: boolean; offline: boolean; auto: boolean; cue: boolean; said: { kind: string; text: string } | null; card: CardVm | null; checking: number; waiting: number; denimErr: string
  tiles: { await: string; limited: number; denim: string; today: string; week: string; awaitBusy: boolean; recvBusy: boolean }
  tab: 'session' | 'await' | 'recv'
  session: { total: number; rows: SessionRow[] }
  await: { state: string; err: string; all: boolean; limited: boolean; limit: number; count: number; total: number; q: string; denimOnly: boolean; rows: AwaitRow[] }
  recv: { state: string; err: string; limit: number; range: string; q: string; total: number; rows: RecvRow[] }
}
type Actions = {
  scanBox: (inp: HTMLInputElement) => void; find: () => void; scan: (v: string) => void; auto: (v: boolean) => void; cue: (v: boolean) => void
  form: (i: number, k: string, v: string) => void; restock: (v: string) => void; confirm: () => void; record: () => void; save: () => void; clear: () => void; pick: (cn: string) => void; unpick: () => void
  void: (cn: string, reason: string) => Promise<{ ok: boolean }>; set: (k: string, v: string | boolean) => void; more: (k: string) => void; allSession: () => SessionRow[]
  refresh: () => void; loadAwaiting: (all: boolean) => void; loadReceived: () => void; loadDenim: () => void; focus: () => void
}

const TONE: Record<Tone, { Icon: LucideIcon; cls: string }> = {
  ready: { Icon: ScanLine, cls: 'bg-muted text-foreground' },
  wait: { Icon: Clock, cls: 'bg-muted text-foreground' },
  ok: { Icon: CircleCheck, cls: 'bg-success-soft text-success-soft-foreground' },
  check: { Icon: TriangleAlert, cls: 'bg-warning-soft text-warning-soft-foreground' },
  problem: { Icon: CircleX, cls: 'bg-destructive-soft text-destructive-soft-foreground' },
}
const COND = { good: 'Good', damaged: 'Damaged', missing: 'Missing' }
const BOX = { ok: 'Fine', damaged: 'Damaged' }

function Pill({ tone, children }: { tone: Tone; children: string }) {
  const { Icon, cls } = TONE[tone]
  return <Badge variant="outline" className={cn('h-auto gap-1 border-transparent py-1', cls)}><Icon aria-hidden className="size-3.5" />{children}</Badge>
}
function Mark({ children, warn }: { children: string; warn?: boolean }) {
  return <Badge variant={warn ? 'outline' : 'secondary'} className={cn('h-auto py-0.5', warn && 'border-transparent bg-warning-soft text-warning-soft-foreground')}>{children}</Badge>
}
function Note({ tone, title, children, action }: { tone: Tone; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  const { Icon, cls } = TONE[tone]
  return (
    <Alert role={tone === 'ok' ? 'status' : 'alert'} className={cn('border-transparent', cls)}>
      <Icon aria-hidden />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="text-current">{children}{action ? <div className="mt-2">{action}</div> : null}</AlertDescription>
    </Alert>
  )
}

// A text box the page can write to: today's page reads and restores it through oninput / onchange, which React's own handlers would miss.
function useOwnBox<T extends HTMLInputElement | HTMLTextAreaElement>(value: string, on: 'oninput' | 'onchange', run: (v: string) => void) {
  const ref = useRef<T>(null)
  useEffect(() => { const el = ref.current; if (el) el[on] = () => run(el.value) })
  useEffect(() => { const el = ref.current; if (el && el.value !== value && (on === 'onchange' || document.activeElement !== el)) el.value = value }, [value, on])
  return ref
}

function ScanCard({ s, actions }: { s: ReturnsVm; actions: Actions }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (ref.current) actions.scanBox(ref.current) }, [actions])
  const st = statusLine(s) as { tone: Tone; word: string; text: string }
  return (
    <Card id="wrt-scan-card" className="scroll-mt-16">
      <CardContent className="flex flex-col gap-3">
        <Label htmlFor="wrt-scan" className="leading-snug">Scan the CN on the box, or type the CN or the order number, then press Enter</Label>
        <div className="flex gap-2">
          <Input ref={ref} id="wrt-scan" type="text" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="Scan or type here" disabled={s.look} className="h-14 min-w-0 flex-1 text-lg md:text-lg" />
          <Button className="h-14 px-5" disabled={s.look} onClick={actions.find}><Search aria-hidden />Find</Button>
        </div>
        <div role="status" aria-live="polite" data-testid="wrt-status" data-tone={st.tone} className="flex flex-wrap items-center gap-2 text-sm">
          <Pill tone={st.tone}>{st.word}</Pill><span className="min-w-0 break-words">{st.text}</span>
        </div>
        {s.said ? <div role={s.said.kind === 'err' ? 'alert' : 'status'} className={cn('text-sm', s.said.kind === 'err' ? 'text-destructive-soft-foreground' : 'text-muted-foreground')}>{s.said.text}</div> : null}
        {s.checking || s.waiting ? (
          <div role="status" data-testid="wrt-queue" className="text-sm text-muted-foreground">
            {s.checking ? `${s.checking} scan${s.checking === 1 ? '' : 's'} being checked. ` : ''}{s.waiting ? `${s.waiting} parcel${s.waiting === 1 ? '' : 's'} waiting for your decision after this one.` : ''}
          </div>
        ) : null}
        <div className="flex flex-col gap-1 border-t border-border pt-2">
          <Label className="min-h-11 gap-3 font-normal leading-snug"><Switch checked={s.auto} disabled={s.look} onCheckedChange={v => actions.auto(v)} />Receive ordinary returned parcels straight away (this device)</Label>
          <Label className="min-h-11 gap-3 font-normal leading-snug"><Switch checked={s.cue} onCheckedChange={v => actions.cue(v)} />{s.cue ? <Volume2 aria-hidden className="size-4" /> : <VolumeX aria-hidden className="size-4" />}Sound and vibration after each scan</Label>
        </div>
      </CardContent>
    </Card>
  )
}

function Facts({ c }: { c: CardVm }) {
  const rows = [['CN', c.cn], ['Order', c.order || '-'], ['City', c.city || '-'], ['PostEx status', c.status || '-']]
  return <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">{rows.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-medium break-words tabular-nums">{v}</dd></div>)}</dl>
}
function Items({ c }: { c: CardVm }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="text-sm font-medium">In the parcel</div>
      {c.reading ? <Skeleton className="h-12 w-full" /> : c.items && c.items.length
        ? c.items.map((i, n) => (
          <div key={n} className="flex items-start justify-between gap-3 rounded-lg bg-muted/60 px-3 py-2 text-sm">
            <div className="min-w-0"><div className="break-words">{i.title}</div><div className="text-xs text-muted-foreground">{[i.variant, i.sku].filter(Boolean).join(', ') || 'no SKU'}</div></div>
            <div className="shrink-0 tabular-nums">x {i.qty}</div>
          </div>
        ))
        : <div className="text-sm text-muted-foreground">{c.itemsNote || 'No item lines found for this order.'}</div>}
      {c.items && c.items.length && c.itemsNote ? <div className="text-xs text-muted-foreground">{c.itemsNote}</div> : null}
    </div>
  )
}

function Pick({ id, label, value, options, disabled, onChange, className }: { id: string; label: string; value: string; options: string[][]; disabled?: boolean; onChange: (v: string) => void; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} disabled={disabled} items={options.map(([v, l]) => ({ value: v, label: l }))} onValueChange={v => onChange(String(v ?? ''))}>
        <SelectTrigger id={id} className="h-11! w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{options.map(([v, l]) => <SelectItem key={v} value={v} className="min-h-10">{l}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  )
}
function DenimLine({ l, i, actions, busy }: { l: Line; i: number; actions: Actions; busy: boolean }) {
  const ref = useOwnBox<HTMLInputElement>(l.back, 'onchange', v => actions.form(i, 'qty', v))
  return (
    <div className="grid grid-cols-2 items-end gap-3 rounded-lg border border-border p-3 sm:grid-cols-[1fr_7rem_9rem]">
      <div className="col-span-2 min-w-0 self-center sm:col-span-1"><div className="font-medium break-words">{l.title}</div><div className="text-xs text-muted-foreground">Sent {l.sent}, {l.sku || 'no SKU'}</div></div>
      <div className="flex flex-col gap-1.5"><Label htmlFor={'wrt-q-' + i}>Quantity back</Label><Input ref={ref} id={'wrt-q-' + i} type="number" inputMode="numeric" min={0} max={l.sent} defaultValue={l.back} disabled={busy} className="h-11" /></div>
      <Pick id={'wrt-c-' + i} label="Condition" value={l.condition} options={Object.entries(COND)} disabled={busy} onChange={v => (v === 'missing' ? actions.form(i, 'qty', '0') : actions.form(i, 'lcond', v))} />{/* today's rule: none back = missing */}
    </div>
  )
}
function ReadyForm({ c, look, actions }: { c: CardVm; look: boolean; actions: Actions }) {
  const note = useOwnBox<HTMLTextAreaElement>(c.note, 'oninput', v => actions.form(0, 'note', v))
  const enter = !c.denim && !c.unmatched && (!c.ask || c.asked)
  return (
    <div className="flex flex-col gap-4">
      {c.why && !c.denim ? <p className="text-sm text-muted-foreground">Not treated as Project Denim: {c.why}.</p> : null}
      {c.ask ? (
        <Note tone="check" title="PostEx does not show this parcel as returned." action={c.asked ? <strong>Confirmed.</strong> : <Button variant="outline" className="h-11 text-foreground" onClick={() => { actions.confirm(); actions.focus() }}>Yes, the box is here (Enter)</Button>}>
          It says "{c.status || '?'}". Receive it only if the box is really here.
        </Note>
      ) : null}
      {c.denim ? <><p className="text-sm text-muted-foreground">Only the Babar lines are counted back. Other items in the same box are not recorded here.</p>{c.lines.map((l, i) => <DenimLine key={i} l={l} i={i} actions={actions} busy={c.busy} />)}</> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        {!c.denim && !c.unmatched ? <Pick id="wrt-cond" label="Condition" value={c.cond} options={Object.entries(BOX)} disabled={c.busy} onChange={v => actions.form(-1, 'cond', v)} /> : null}
        <Pick id="wrt-restock" label="What happens to the returned units?" value={c.restock} options={RESTOCK} disabled={c.busy} onChange={actions.restock} />
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">This is only written in the note of the receipt. It does not change stock.</p>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="wrt-note">{c.unmatched ? 'What is this parcel? (required)' : 'Note (optional)'}</Label>
        <Textarea ref={note} id="wrt-note" defaultValue={c.note} maxLength={460} disabled={c.busy} />
      </div>
      {c.msg ? <Note tone="problem" title="Not saved">{c.msg}</Note> : null}
      {c.again ? <p className="text-sm text-muted-foreground">An earlier receipt of this parcel was voided. Receiving it again keeps that record.</p> : null}
      <div className="flex flex-wrap gap-2">
        <SaveButton className="px-5" state={c.busy ? 'saving' : c.retry ? 'failed' : 'idle'} error="" disabled={look} onClick={actions.save}>{enter ? 'Receive (Enter)' : 'Receive'}</SaveButton>
        <Button variant="outline" className="h-11" onClick={actions.clear}>Cancel</Button>
      </div>
    </div>
  )
}

function Result({ c, look, actions, askVoid }: { c: CardVm; look: boolean; actions: Actions; askVoid: (cn: string) => void }) {
  const phone = useIsMobile()
  const [open, setOpen] = useState(true)
  // On a phone the result is below the scan box: one that needs a person comes into view, a saved one gives the scan box back.
  const card = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!phone || c.kind === 'loading') return
    const saved = c.kind === 'saved', el = saved ? document.getElementById('wrt-scan-card') : card.current
    if (!el) return
    const b = el.getBoundingClientRect()
    if (saved ? b.top < 56 : b.top > window.innerHeight * 0.45 || b.top < 56) el.scrollIntoView({ block: 'start' })
  }, [phone, c.kind, c.id])
  const next = <Button variant="outline" className="h-11" onClick={actions.clear}>Scan the next box</Button>
  const nr = c.cn || c.input
  const body = () => {
    switch (c.kind) {
      case 'loading': return c.known ? <><Facts c={c} /><Items c={c} /></> : <div className="flex flex-col gap-2"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-1/2" /></div>
      case 'saved': return <><Note tone="ok" title={'Received ' + nr}>{[c.unmatched && 'Recorded as unmatched (not on PostEx).', c.denim && (c.partial ? 'Project Denim parcel recorded, partly back.' : 'Project Denim parcel recorded with its lines.'), c.condition === 'damaged' && 'Marked damaged.', 'Scan the next box.'].filter(Boolean).join(' ')}</Note><Facts c={c} />{c.unmatched ? null : <Items c={c} />}</>
      case 'error': return <Note tone="problem" title="Not received" action={<Button variant="outline" className="h-11 text-foreground" onClick={() => actions.scan(c.input || c.cn)}><RotateCcw aria-hidden />Try again</Button>}>{c.err}</Note>
      case 'invalid': return c.other
        ? <><Note tone="problem" title="This box is from another courier">Order {c.other.order || nr} went with {c.other.courier}. Returns here are for PostEx boxes. Nothing was saved.</Note><div>{next}</div></>
        : <Note tone="problem" title="Not a CN or order number">{c.input}. A CN is letters and digits only, 6 to 40 characters.</Note>
      case 'badcn': return <Note tone="problem" title="This CN cannot be recorded here">{c.cn} is not 6 to 40 letters and digits. Tell an owner.</Note>
      case 'already': return <><Note tone="check" title={c.twice ? 'Scanned twice' : 'Already received'}>{c.twice ? `${nr} was received in this session at ${c.twice}.` : c.receipt} Nothing was saved.</Note><div className="flex flex-wrap gap-2">{next}{c.canVoid ? <Button variant="outline" className="h-11" disabled={look} onClick={() => askVoid(c.cn)}><Undo2 aria-hidden />Void this receipt</Button> : null}</div></>
      case 'choose': return <><Note tone="check" title="More than one parcel has this order number">Pick the box in your hands. The CN is on the label.</Note>{c.cands.map(x => (
        <div key={x.cn} className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
          <div className="min-w-0"><div className="font-medium tabular-nums">{x.cn}</div><div className="text-sm text-muted-foreground">{x.sub}</div><div className="text-sm text-muted-foreground">{x.items}</div></div>
          <Button className="h-11 shrink-0" onClick={() => actions.pick(x.cn)}>This one</Button>
        </div>))}<div><Button variant="outline" className="h-11" onClick={actions.unpick}>Cancel</Button></div></>
      case 'notfound': return <>{c.other
        ? <Note tone="problem" title="This box is from another courier">{nr} is a {c.other.courier} parcel{c.other.order ? ` (order ${c.other.order})` : ''}. Returns here are for PostEx boxes. Nothing was saved.</Note>
        : <Note tone="check" title="Not found on PostEx">{nr} is not a PostEx parcel this system knows. If the box is really here, record it. It is flagged "unmatched" and needs a note.</Note>}
        <div className="flex flex-wrap gap-2">{c.other ? next : null}<Button variant={c.other ? 'outline' : 'default'} className="h-11" onClick={actions.record}>Record anyway (flagged)</Button>{c.other ? null : <Button variant="outline" className="h-11" onClick={actions.clear}>Cancel</Button>}</div></>
      case 'ready': return <>
        <h3 className="font-semibold">{c.unmatched ? 'Record an unmatched box' : c.denim ? 'Return with Project Denim (Babar) units' : 'Return from the courier'}</h3>
        {c.unmatched ? <div className="font-medium tabular-nums">CN {c.cn}</div> : <><Facts c={c} />{c.denim ? null : <Items c={c} />}</>}
        {c.denim && phone ? <Button className="h-11" onClick={() => setOpen(true)}><Shirt aria-hidden />Count the lines</Button> : <ReadyForm c={c} look={look} actions={actions} />}
      </>
    }
  }
  const sheet = c.kind === 'ready' && c.denim && phone
  return (
    <Card ref={card} data-testid="wrt-card" data-kind={c.kind} className="scroll-mt-16">
      <CardContent className="flex flex-col gap-4">{body()}</CardContent>
      {sheet ? (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="bottom" className="max-h-[88dvh]">
            <SheetHeader><SheetTitle>Project Denim (Babar) lines</SheetTitle><SheetDescription>{[c.cn, c.order].filter(Boolean).join(', ')}</SheetDescription></SheetHeader>
            <div className="min-h-0 overflow-y-auto px-4 pb-6"><ReadyForm c={c} look={look} actions={actions} /></div>
          </SheetContent>
        </Sheet>
      ) : null}
    </Card>
  )
}

function Tiles({ t }: { t: ReturnsVm['tiles'] }) {
  const all: [LucideIcon, string, string, boolean][] = [[Hourglass, t.await, 'Awaiting' + (t.limited ? ` (newest ${t.limited})` : ''), t.awaitBusy], [Shirt, t.denim, 'Awaiting, with denim', t.awaitBusy], [PackageCheck, t.today, 'Received today', t.recvBusy], [PackageCheck, t.week, 'Received, last 7 days', t.recvBusy]]
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {all.map(([Icon, n, l, busy]) => (
        <Card key={l} className="py-3"><CardContent className="flex flex-col gap-1 px-3">
          <Icon aria-hidden className="size-4 text-muted-foreground" />
          {busy ? <Skeleton className="h-7 w-12" /> : <div className={cn('tabular-nums', n ? 'text-xl font-semibold' : 'text-sm leading-7')}>{n || 'Could not be read'}</div>}
          <div className="text-xs text-muted-foreground">{l}</div>
        </CardContent></Card>
      ))}
    </div>
  )
}

function More({ shown, total, onMore }: { shown: number; total: number; onMore: () => void }) {
  if (!total) return null
  return <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground"><span>Showing {shown} of {total}</span>{total > shown ? <Button variant="outline" className="h-11 text-foreground" onClick={onMore}>Show {Math.min(10, total - shown)} more</Button> : null}</div>
}
function Empty({ title, text }: { title: string; text?: string }) {
  return <div className="flex flex-col items-center gap-1 rounded-lg border border-dashed border-border px-4 py-8 text-center"><Inbox aria-hidden className="size-5 text-muted-foreground" /><div className="font-medium">{title}</div>{text ? <div className="text-sm text-muted-foreground">{text}</div> : null}</div>
}
function Loading() { return <div role="status" aria-label="Loading" className="flex flex-col gap-2">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-12 w-full" />)}</div> }
// One list: a table from 640px up, cards on a phone.
function List({ heads, rows }: { heads: string[]; rows: { key: string | number; cells: React.ReactNode[]; end?: React.ReactNode }[] }) {
  const phone = useIsMobile()
  if (phone) return <div className="flex flex-col gap-2">{rows.map(r => <div key={r.key} data-row className="flex flex-col gap-1.5 rounded-lg border border-border bg-card p-3 text-sm">{r.cells.map((c, i) => <div key={i} className="min-w-0 break-words">{c}</div>)}{r.end ? <div className="pt-1">{r.end}</div> : null}</div>)}</div>
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-card">
      <Table>
        <TableHeader><TableRow>{heads.map(h => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader>
        <TableBody>{rows.map(r => <TableRow key={r.key} data-row>{r.cells.map((c, i) => <TableCell key={i} className="align-top whitespace-normal">{c}</TableCell>)}{r.end !== undefined ? <TableCell className="text-right align-top">{r.end}</TableCell> : null}</TableRow>)}</TableBody>
      </Table>
    </div>
  )
}
const Cn = ({ cn: n, sub }: { cn: string; sub: string }) => <div><div className="font-medium tabular-nums">{n}</div><div className="text-xs text-muted-foreground">{sub}</div></div>
const Marks = ({ children }: { children: React.ReactNode }) => <div className="flex flex-wrap gap-1">{children}</div>

function SearchBox({ value, label, onChange }: { value: string; label: string; onChange: (v: string) => void }) {
  const ref = useOwnBox<HTMLInputElement>(value, 'oninput', onChange)
  return <Input ref={ref} type="search" aria-label={label} placeholder={label} defaultValue={value} className="h-11 min-w-0 flex-1 basis-56" />
}

function SessionPane({ s, actions }: { s: ReturnsVm; actions: Actions }) {
  if (!s.session.total) return <Empty title="Nothing scanned yet" text="Scan the first box. Every result lands here: received, already received, not valid." />
  const save = () => {
    const url = URL.createObjectURL(new Blob(['\ufeff' + sessionCsv(actions.allSession())], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a'); a.href = url; a.download = 'returns-session.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000)
  }
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm text-muted-foreground">This list is on this screen only. It is empty again after a reload.</span><Button variant="outline" className="h-11" onClick={save}><Download aria-hidden />Export CSV</Button></div>
      <List heads={['Time', 'CN and order', 'What was in it', 'Result']} rows={s.session.rows.map(r => ({ key: r.id, cells: [
        <span className="tabular-nums">{r.time}</span>, <Cn cn={r.cn} sub={[r.order, r.city].filter(Boolean).join(', ')} />, r.what,
        <Marks><Pill tone={RESULT[r.state].tone as Tone}>{RESULT[r.state].word}</Pill>{r.denim ? <Mark>Denim (Babar)</Mark> : null}{r.damaged ? <Mark warn>Damaged</Mark> : null}{r.unmatched ? <Mark warn>Not on PostEx</Mark> : null}{r.again ? <Mark>Received again</Mark> : null}</Marks>,
      ] }))} />
      <More shown={s.session.rows.length} total={s.session.total} onMore={() => actions.more('session')} />
    </>
  )
}
function AwaitPane({ s, actions }: { s: ReturnsVm; actions: Actions }) {
  const a = s.await
  if (a.state === 'idle' || a.state === 'loading') return <Loading />
  if (a.state === 'noindex') return <Note tone="check" title="The newest-first list needs an index that is not published yet" action={<Button variant="outline" className="h-11 text-foreground" onClick={() => actions.loadAwaiting(true)}>Load all returned parcels (one big read)</Button>}>Scanning still works for any CN. To see the list, ask an owner to publish the index, or load every returned parcel once (about 2,800 documents of reads).</Note>
  if (a.state === 'error') return <Note tone="problem" title="The returned parcels could not be listed" action={<Button variant="outline" className="h-11 text-foreground" onClick={() => actions.loadAwaiting(a.all)}><RotateCcw aria-hidden />Try again</Button>}>{a.err}</Note>
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <SearchBox value={a.q} label="Search CN, order, city" onChange={v => actions.set('aq', v)} />
        <ToggleButton pressed={a.denimOnly} className="h-11" onClick={() => actions.set('denimOnly', !a.denimOnly)}>Denim only</ToggleButton>
        <Button variant="outline" className="h-11" onClick={actions.refresh}><RefreshCw aria-hidden />Refresh</Button>
      </div>
      <p className="text-sm text-muted-foreground">{a.limited ? `The newest ${a.limit} returned parcels PostEx lists. Older ones can still be received: scan the CN. ` : ''}{a.all ? 'Loaded without the index: every returned parcel PostEx lists, newest booked first. ' : ''}"Booked" is the day the order was booked; PostEx gives no return date.</p>
      {a.rows.length
        ? <List heads={['CN and order', 'City and status', 'Booked', '', '']} rows={a.rows.map(r => ({ key: r.cn, cells: [
          <Cn cn={r.cn} sub={r.order || 'no order number'} />, [r.city, r.status].filter(Boolean).join(', '), r.booked ? r.booked + (r.days != null ? ` (${r.days} days ago)` : '') : 'booking date unknown', r.denim ? <Mark>Denim (Babar)</Mark> : null,
        ], end: <Button variant="outline" className="h-11" disabled={s.look} onClick={() => { actions.scan(r.cn); actions.focus() }}>Receive</Button> }))} />
        : <Empty title={a.count ? 'No parcel matches.' : 'Every returned parcel in this list has been received.'} />}
      <More shown={a.rows.length} total={a.total} onMore={() => actions.more('await')} />
    </>
  )
}
function RecvPane({ s, actions, askVoid }: { s: ReturnsVm; actions: Actions; askVoid: (cn: string) => void }) {
  const l = s.recv
  if (l.state === 'idle' || l.state === 'loading') return <Loading />
  if (l.state === 'error') return <Note tone="problem" title="The receipts could not be read" action={<Button variant="outline" className="h-11 text-foreground" onClick={actions.loadReceived}><RotateCcw aria-hidden />Try again</Button>}>{l.err}</Note>
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {[['today', 'Today'], ['week', 'Last 7 days'], ['all', 'Newest ' + l.limit]].map(([k, w]) => <ToggleButton key={k} pressed={l.range === k} className="h-11" onClick={() => actions.set('rf', k)}>{w}</ToggleButton>)}
        <SearchBox value={l.q} label="Search CN, order, city, person" onChange={v => actions.set('rq', v)} />
      </div>
      {l.rows.length
        ? <List heads={['CN and order', 'Receipt', '', '']} rows={l.rows.map(r => ({ key: r.cn, cells: [
          <Cn cn={r.cn} sub={[r.order, r.city].filter(Boolean).join(', ') || 'no order number'} />, <div className="max-w-md">{r.line}{r.note ? <div className="text-xs text-muted-foreground">Note: {r.note}</div> : null}</div>,
          <Marks>{r.voided ? <Mark>Voided</Mark> : null}{r.denim ? <Mark>Denim (Babar)</Mark> : null}{r.damaged ? <Mark warn>Damaged</Mark> : null}{r.unmatched ? <Mark warn>Not on PostEx</Mark> : null}{r.mismatch ? <Mark warn>PostEx not returned</Mark> : null}{r.denimVoided ? <Mark warn>Denim receipt voided</Mark> : null}</Marks>,
        ], end: r.voided ? <Button variant="outline" className="h-11" disabled={s.look} onClick={() => { actions.scan(r.cn); actions.focus() }}>Receive again</Button> : <Button variant="outline" className="h-11" disabled={s.look} onClick={() => askVoid(r.cn)}>Void</Button> }))} />
        : <Empty title="Nothing received in this range yet." />}
      <More shown={l.rows.length} total={l.total} onMore={() => actions.more('recv')} />
    </>
  )
}

function VoidDialog({ cn: nr, said, actions, close }: { cn: string; said: ReturnsVm['said']; actions: Actions; close: () => void }) {
  const [reason, setReason] = useState(''), [busy, setBusy] = useState(false), [tried, setTried] = useState(false)
  const ref = useOwnBox<HTMLInputElement>(reason, 'oninput', setReason)
  const go = () => { setBusy(true); setTried(true); actions.void(nr, reason).then(r => { setBusy(false); if (r.ok) close() }) }
  return (
    <AlertDialog open onOpenChange={o => { if (!o && !busy) close() }}>
      <AlertDialogContent className="sm:max-w-md!">
        <AlertDialogHeader><AlertDialogTitle>Void the receipt of {nr}?</AlertDialogTitle><AlertDialogDescription>The parcel counts as not received again. The receipt stays in the list, marked Voided, with your reason.</AlertDialogDescription></AlertDialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="wrt-void-reason">Why? (required)</Label>
          <Input ref={ref} id="wrt-void-reason" maxLength={500} autoComplete="off" className="h-11" disabled={busy} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); go() } }} />
          {tried && !busy && said && said.kind === 'err' ? <div role="alert" className="text-sm text-destructive-soft-foreground">{said.text}</div> : null}
        </div>
        <AlertDialogFooter><Button variant="outline" className="h-11" disabled={busy} onClick={close}>Keep it</Button><Button variant="destructive" className="h-11" disabled={busy} onClick={go}>{busy ? 'Voiding...' : 'Void receipt'}</Button></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export default function ReturnsScan({ store, actions }: { store: { get: () => ReturnsVm; subscribe: (f: () => void) => () => void }; actions: Actions }) {
  const s = useSyncExternalStore(store.subscribe, store.get)
  const [voidCn, setVoidCn] = useState('')
  if (s.denied) return <div className="py-4"><Note tone="problem" title="No access">Returns is for the warehouse manager, Mustafa and the owners. If you need it, ask an owner.</Note></div>
  const tabs: [ReturnsVm['tab'], string][] = [['session', `This session (${s.session.total})`], ['await', 'Awaiting' + (s.await.state === 'ok' ? ` (${s.await.count})` : '')], ['recv', 'Received']]
  return (
    <div className="flex flex-col gap-4 pb-24 text-sm">
      <p className="text-muted-foreground max-sm:hidden">Boxes PostEx sent back. Scan each one to record that it reached the warehouse. Project Denim (Babar) boxes are counted per line; every other box is just received.</p>
      {s.offline ? <Alert role="alert" className="border-transparent bg-destructive-soft text-destructive-soft-foreground"><WifiOff aria-hidden /><AlertTitle>No connection</AlertTitle><AlertDescription className="text-current">Receiving a returned parcel needs one. Scans are not saved until it is back.</AlertDescription></Alert> : null}
      <ScanCard s={s} actions={actions} />
      {s.card ? <Result key={s.card.id} c={s.card} look={s.look} actions={actions} askVoid={setVoidCn} /> : null}
      <Tiles t={s.tiles} />
      {s.denimErr ? <Note tone="problem" title="Project Denim could not be checked" action={<Button variant="outline" className="h-11 text-foreground" onClick={actions.loadDenim}><RotateCcw aria-hidden />Try again</Button>}>{s.denimErr}</Note> : null}
      <div role="tablist" aria-label="Returned parcels" className="flex gap-1 rounded-lg bg-muted p-1">
        {tabs.map(([k, w]) => <button key={k} type="button" role="tab" id={'wrt-tab-' + k} aria-controls="wrt-pane" aria-selected={s.tab === k} className={cn(segmentTabClass(s.tab === k), 'min-h-11 sm:flex-1')} onClick={() => actions.set('tab', k)}>{w}</button>)}
      </div>
      <div role="tabpanel" id="wrt-pane" aria-labelledby={'wrt-tab-' + s.tab} className="flex flex-col gap-3">
        {s.tab === 'session' ? <SessionPane s={s} actions={actions} /> : s.tab === 'await' ? <AwaitPane s={s} actions={actions} /> : <RecvPane s={s} actions={actions} askVoid={setVoidCn} />}
      </div>
      {voidCn ? <VoidDialog cn={voidCn} said={s.said} actions={actions} close={() => { setVoidCn(''); setTimeout(actions.focus, 200) }} /> : null}
    </div>
  )
}
