import { useState } from 'react'
import { AlertTriangle, Check, ChevronsUpDown, FlaskConical, Info, Printer, Truck, X } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { Portal } from '@/screens/bridge/parts/Portal'
import { Chip, Facts, type Tone } from '@/screens/courier/parts/blocks'

// Order Lookup, "Book with Bridge". A drawing of js/bridge.js: which view is shown, the checks, the calls and the messages are all its own (_brgAct,
// _brgSetField). Whether a booking is real is decided on the server; this screen can only show it.
type Form = { cityId: string; cityName: string; weight: string; cod: string; pieces: string; open: boolean; name: string; phone: string; address: string; note: string }
type Parcel = { stage: string; label: string; tone: Tone; tracking: string; test: boolean; cod: string; charges: string; message: string; history: { text: string; when: string; done: boolean }[]; canCancel: boolean; canAdvise: boolean }
type Msg = { kind: string; text?: string; detail?: string; list?: string[] }
type Vm = { view: string; look: boolean; order: string; err: string; mode: string; banner: { title: string; text: string }; notice: string; msg: Msg | null; busy: string; parcel: Parcel | null; portal: string; cancelAsk: boolean; adviceAsk: string; canRebook: boolean; starting: boolean
  form?: Form; cities?: { id: string; name: string }[]; citiesFail?: boolean; partPaid?: boolean; ack?: boolean; orderName?: string; codText?: string; failed?: string }
type Actions = { act: (name: string, v?: string) => void; field: (name: string, value: string | boolean) => void }

export default function BridgeBooking({ vm, actions: a }: { vm: Vm; actions: Actions }) {
  if (vm.view === 'none') return null
  // Order Lookup styles bare inputs and buttons inside its page (.olk input:focus ...): the panel keeps the kit's own look
  return (
    <Card size="sm" data-testid="kit-brg-panel" data-view={vm.view} className="mt-3 text-foreground [&_button]:outline-none! [&_input]:outline-none!">
      <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Truck aria-hidden className="size-5" />{vm.look ? 'Bridge parcel' : 'Book with Bridge'}</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-4 text-[15px]"><Inner key={vm.order} vm={vm} a={a} /></CardContent>
    </Card>
  )
}

function Inner({ vm, a }: { vm: Vm; a: Actions }) {
  if (vm.view === 'loading') return <p role="status" className="text-muted-foreground">Loading...</p>
  if (vm.view === 'error') return (
    <Alert variant="destructive"><AlertTriangle aria-hidden /><AlertTitle>{vm.err === 'rules' ? 'Parcel records are not readable yet' : 'The Bridge parcel record could not be read'}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">{vm.look ? 'This login cannot see whether the order has a parcel.' : vm.err === 'rules' ? 'The read rule for bridge_parcels has not been published, so this screen cannot tell whether the order is already booked. Booking is switched off here until it is.' : 'Booking is switched off here until it can.'}
        {vm.err !== 'rules' && !vm.look ? <Button variant="outline" className="h-11 sm:h-10 text-foreground" data-testid="reload" onClick={() => a.act('reload')}>Try again</Button> : null}</AlertDescription></Alert>
  )
  const p = vm.parcel, test = vm.mode === 'standin'
  return (
    <>
      {vm.look ? <Alert><Info aria-hidden /><AlertTitle>Look only</AlertTitle><AlertDescription>This login can see the parcel but not book, cancel or print.</AlertDescription></Alert>
        : <Alert data-testid="mode" data-mode={vm.mode} className={test ? 'border-transparent bg-warning-soft text-warning-soft-foreground *:data-[slot=alert-description]:text-warning-soft-foreground' : ''}>{test ? <FlaskConical aria-hidden /> : <Info aria-hidden />}<AlertTitle>{vm.banner.title}</AlertTitle><AlertDescription>{vm.banner.text}</AlertDescription></Alert>}
      {vm.notice ? <p role="status" className="text-muted-foreground">{vm.notice}</p> : null}
      {vm.view === 'empty' ? <p>{p ? 'Last booking failed: ' + (p.message || 'Bridge refused it.') : 'No Bridge parcel for this order.'}</p> : null}
      {vm.view === 'form' ? <BookForm vm={vm} f={vm.form!} a={a} /> : null}
      {vm.view === 'confirm' ? <Confirm vm={vm} a={a} /> : null}
      {vm.view === 'booked' && p ? <Booked vm={vm} p={p} a={a} /> : null}
      {vm.view === 'cancelled' && p ? (
        <>
          <div className="rounded-xl border p-4"><div className="text-muted-foreground">Tracking number</div><div className="font-mono text-xl font-semibold line-through [overflow-wrap:anywhere]">{p.tracking}</div><div className="mt-2"><Chip tone={null} label="Cancelled" /></div></div>
          <p className="text-muted-foreground">{p.history[1] ? p.history[1].text + ', ' + p.history[1].when + '.' : 'Cancelled.'}{vm.canRebook ? ' You can book this order again.' : ''}</p>
          <Message m={vm.msg} />
          {vm.canRebook ? <Button className="h-11 self-start" data-testid="rebook" onClick={() => a.act('rebook')}>Book again</Button> : null}
        </>
      ) : null}
      {vm.view === 'check' && p ? (
        <Alert variant="destructive" data-testid="check"><AlertTriangle aria-hidden /><AlertTitle>Check the Bridge portal before doing anything else</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-3">{vm.starting ? 'A booking was started and never finished. The parcel may or may not exist.' : p.message || "Bridge's answer could not be read, so the parcel may exist."} Booking again is blocked until it is checked.
            <span className="flex flex-wrap gap-2"><Portal href={vm.portal} button>Open the Bridge portal</Portal><Button variant="outline" className="h-11 sm:h-10 text-foreground" data-testid="reload" onClick={() => a.act('reload')}>Reload</Button></span></AlertDescription></Alert>
      ) : null}
    </>
  )
}

function Message({ m }: { m: Msg | null }) {
  if (!m) return null
  if (m.kind === 'ok') return <p role="status" data-testid="msg" className="flex items-start gap-2"><Check aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />{m.text}</p>
  return <Alert variant="destructive" data-testid="msg"><AlertTriangle aria-hidden /><AlertTitle>{m.kind === 'errors' ? 'Check the form' : 'Not done'}</AlertTitle><AlertDescription>{m.kind === 'errors' ? <ul className="list-disc pl-5">{(m.list || []).map(x => <li key={x}>{x}</li>)}</ul> : <>{m.text}{m.detail ? <span className="block">{m.detail}</span> : null}</>}</AlertDescription></Alert>
}

// Its own component, so the tick starts empty every time this step opens (as today): a tick given for an earlier try never carries over.
function Confirm({ vm, a }: { vm: Vm; a: Actions }) {
  const [ack, setAck] = useState(!!vm.ack)
  return (
    <>
      <div className="rounded-xl border p-4"><div className="text-muted-foreground">Cash to collect</div><div className="text-3xl font-bold tabular-nums" data-testid="cod-big">{vm.codText}</div>
        <div className="mt-3"><Facts rows={[['City', vm.form!.cityName], ['Weight', vm.form!.weight + ' kg'], ['Pieces', vm.form!.pieces], ['Open parcel', vm.form!.open ? 'Yes' : 'No'], ['Order', vm.orderName + ', one parcel per order']]} /></div></div>
      <div className="flex min-h-11 items-center gap-3"><Switch id="kb-ack" checked={ack} data-testid="ack" onCheckedChange={v => { setAck(v); a.field('ack', v) }} /><Label htmlFor="kb-ack" className="min-h-11 flex-1 text-[15px] font-normal">The amount above is correct</Label></div>
      <Message m={vm.msg} />
      <div className="flex flex-wrap gap-2"><Button className="h-11" data-testid="book" disabled={!ack || !!vm.busy} onClick={() => a.act('book')}>{vm.busy === 'book' ? 'Booking...' : vm.mode === 'live' ? 'Book real parcel' : vm.mode === 'standin' ? 'Book test parcel' : 'Book parcel'}</Button>
        <Button variant="outline" className="h-11" data-testid="back" disabled={!!vm.busy} onClick={() => a.act('backForm')}>Back</Button></div>
    </>
  )
}

// Only the name is searched (the id is in the value to keep two cities of one name apart); names that start with the typing come first.
const cityMatch = (value: string, typed: string) => { const n = value.split('|')[0].toLowerCase(), q = typed.trim().toLowerCase(); return n.startsWith(q) ? 1 : n.includes(q) ? 0.5 : 0 }

function BookForm({ vm, f, a }: { vm: Vm; f: Form; a: Actions }) {
  const [v, setV] = useState<Form>(f)
  const [pick, setPick] = useState(false)
  const set = (k: keyof Form, x: string | boolean) => { setV(o => ({ ...o, [k]: x })); a.field(k, x) }
  const text = (k: 'weight' | 'cod' | 'pieces' | 'name' | 'phone' | 'address' | 'note', label: string, props: React.ComponentProps<'input'> = {}, cls = '') => (
    <div className={'flex min-w-0 flex-col gap-1.5 ' + cls}><Label htmlFor={'kb-' + k} className="text-[15px]">{label}</Label><Input id={'kb-' + k} className="h-11 text-base" autoComplete="off" value={v[k]} onChange={e => set(k, e.target.value)} {...props} /></div>
  )
  const cities = vm.cities || []
  return (
    <>
      {vm.failed ? <Alert variant="destructive"><AlertTriangle aria-hidden /><AlertTitle>Last booking failed</AlertTitle><AlertDescription>{vm.failed} You can try again.</AlertDescription></Alert> : null}
      {vm.partPaid ? <Alert variant="destructive"><AlertTriangle aria-hidden /><AlertTitle>Part paid</AlertTitle><AlertDescription>The cash to collect cannot be worked out here, so this order cannot be booked from this screen.</AlertDescription></Alert> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1.5"><Label className="text-[15px]" id="kb-city-l">City (Bridge list)</Label>
          {vm.citiesFail ? <div className="flex flex-wrap items-center gap-2" role="alert"><span>The Bridge city list could not be loaded.</span><Button variant="outline" className="h-11 sm:h-10" data-testid="retry-cities" onClick={() => a.act('retryCities')}>Try again</Button></div>
            : !cities.length ? <p className="flex min-h-11 items-center text-muted-foreground" role="status">Loading cities...</p> : (
              <Popover open={pick} onOpenChange={setPick}>
                <PopoverTrigger render={<Button variant="outline" className="h-11 justify-between text-base font-normal" aria-labelledby="kb-city-l kb-city" data-testid="city" />}><span id="kb-city" className={'truncate ' + (v.cityName ? '' : 'text-muted-foreground')}>{v.cityName || 'Pick a city'}</span><ChevronsUpDown aria-hidden className="opacity-50" /></PopoverTrigger>
                <PopoverContent align="start" className="w-(--anchor-width) min-w-64 p-0"><Command filter={cityMatch}><CommandInput className="h-9 min-h-9! w-auto! min-w-0 flex-1 rounded-none! border-0! bg-transparent! p-0! px-2! outline-none!" placeholder="Type to find a city" /><CommandList><CommandEmpty>No city found.</CommandEmpty><CommandGroup>
                  {cities.map(c => <CommandItem key={c.id} value={c.name + '|' + c.id} className="min-h-11 text-[15px]" data-checked={c.id === v.cityId} onSelect={() => { setV(o => ({ ...o, cityId: c.id, cityName: c.name })); a.field('city', c.id); setPick(false) }}>{c.name}</CommandItem>)}
                </CommandGroup></CommandList></Command></PopoverContent>
              </Popover>)}</div>
        {text('cod', 'COD total (Rs)', { type: 'number', min: 0, step: 1, inputMode: 'numeric' })}
        {text('weight', 'Weight (kg)', { type: 'number', min: 0.1, max: 100, step: 0.1, inputMode: 'decimal' })}
        {text('pieces', 'Pieces', { type: 'number', min: 1, max: 50, step: 1, inputMode: 'numeric' })}
        {text('name', 'Customer name', { maxLength: 120 })}
        {text('phone', 'Phone', { type: 'tel', maxLength: 40, inputMode: 'tel' })}
        {text('address', 'Delivery address', { maxLength: 300 }, 'sm:col-span-2')}
        {text('note', 'Note for the rider (optional)', { maxLength: 150, placeholder: 'Call before delivery' }, 'sm:col-span-2')}
      </div>
      <div className="flex min-h-11 items-center gap-3"><Switch id="kb-open" checked={v.open} data-testid="open-parcel" onCheckedChange={x => set('open', x)} /><Label htmlFor="kb-open" className="min-h-11 flex-1 text-[15px] font-normal">Customer may open before paying</Label></div>
      <p className="text-muted-foreground">Copy the name, phone and address from Shopify, and pick the city yourself. They go to Bridge and are not saved in the app.</p>
      <Message m={vm.msg} />
      <Button className="h-11 self-start" data-testid="review" disabled={!!vm.partPaid} onClick={() => a.act('toReview')}>Review booking</Button>
    </>
  )
}

function Ask({ text, yes, no, busy, onYes, onNo }: { text: string; yes: string; no: string; busy: boolean; onYes: () => void; onNo: () => void }) {
  return <Alert variant="destructive" data-testid="ask"><AlertTriangle aria-hidden /><AlertTitle>{text}</AlertTitle><AlertDescription className="flex flex-wrap gap-2 pt-2"><Button className="h-11 bg-destructive text-destructive-foreground hover:bg-destructive/90 sm:h-10" data-testid="yes" disabled={busy} onClick={onYes}>{yes}</Button><Button variant="outline" className="h-11 sm:h-10 text-foreground" data-testid="no" onClick={onNo}>{no}</Button></AlertDescription></Alert>
}

function Booked({ vm, p, a }: { vm: Vm; p: Parcel; a: Actions }) {
  const busy = !!vm.busy
  return (
    <>
      <div className="flex flex-col gap-2 rounded-xl border p-4"><div className="text-muted-foreground">Tracking number</div><div className="font-mono text-xl font-semibold [overflow-wrap:anywhere]" data-testid="tracking">{p.tracking || 'None yet'}</div>
        <div className="flex flex-wrap items-center gap-2"><Chip tone={p.tone} label={p.label} /><Badge variant="outline" className="h-auto py-1">{p.test ? 'Test parcel' : 'Real parcel'}</Badge><span>COD {p.cod}</span></div>
        <div className="text-muted-foreground">{p.charges ? 'Delivery charges ' + p.charges : 'Charges and invoices are in the Bridge portal.'}</div></div>
      <Message m={vm.msg} />
      {!vm.look ? <div className="flex flex-wrap gap-2"><Button variant="outline" className="h-11" data-testid="label" disabled={busy} onClick={() => a.act('label')}><Printer aria-hidden />{vm.busy === 'label' ? 'Opening...' : 'Print label'}</Button>
        {p.canCancel ? <Button variant="outline" className="h-11" data-testid="cancel" disabled={busy} onClick={() => a.act('askCancel')}><X aria-hidden />Cancel parcel</Button> : null}</div> : null}
      {vm.cancelAsk && p.canCancel ? <Ask text="Cancel this parcel? This cannot be undone." yes={vm.busy === 'cancel' ? 'Cancelling...' : 'Yes, cancel'} no="Keep it" busy={busy} onYes={() => a.act('yesCancel')} onNo={() => a.act('noCancel')} /> : null}
      {p.canAdvise ? <div className="flex flex-col gap-2 border-t pt-4"><h3 className="font-medium">Tell Bridge what to do</h3><div className="flex flex-wrap gap-2"><Button variant="outline" className="h-11" data-testid="reattempt" disabled={busy} onClick={() => a.act('askAdvice', 'reattempt')}>Try again</Button><Button variant="outline" className="h-11" data-testid="return" disabled={busy} onClick={() => a.act('askAdvice', 'return')}>Send it back</Button></div>
        {vm.adviceAsk ? <Ask text={vm.adviceAsk === 'return' ? 'Send this parcel back? Bridge will return it to the warehouse.' : 'Ask Bridge to try delivering again?'} yes={vm.busy === 'advise' ? 'Sending...' : 'Yes, send'} no="Not now" busy={busy} onYes={() => a.act('yesAdvice')} onNo={() => a.act('noAdvice')} /> : null}</div> : null}
      <p className="text-muted-foreground">{vm.look ? '' : p.canCancel ? 'Cancel works until the rider picks the parcel up. ' : 'This parcel can no longer be cancelled here. '}One parcel per order, so booking again is blocked.</p>
      <div className="flex flex-col gap-2 border-t pt-4"><h3 className="font-medium">History</h3><ol className="flex flex-col gap-3">{p.history.map(h => <li key={h.text} className="flex gap-3"><span aria-hidden="true" className={'mt-1.5 size-2.5 shrink-0 rounded-full border-2 ' + (h.done ? 'border-primary bg-primary' : 'border-muted-foreground')} /><span>{h.text}{h.when ? <span className="block text-sm text-muted-foreground">{h.when}</span> : null}</span></li>)}</ol></div>
      <p className="text-muted-foreground">Complaints, COD settlement and invoices: <Portal href={vm.portal}>Bridge portal</Portal></p>
    </>
  )
}
