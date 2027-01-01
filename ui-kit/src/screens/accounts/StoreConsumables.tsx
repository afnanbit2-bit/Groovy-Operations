import { useCallback, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { StatusChip } from '@/components/StatusChip'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { pkr } from './parts/EntryList'
import { Sheet } from './parts/Sheet'

// Store Accounts, Consumables: one row a day, each box saves when you leave it, a month total and Generate bill. VIEW ONLY: js/store-accounts.js
// works out every figure and does every save. One list for both sizes: a row on a computer, a card on a phone, so a day has one set of boxes. On a phone the note box waits until the day has a number.
type Row = { date: string; day: number; wd: string; today: boolean; qty: string; residual: string; note: string; net: number | null; amount: number | null; by: string; bad: boolean }
export type StoreConsumablesVm = {
  vendors: { id: string; name: string }[]; vendorId: string; name: string; weighed: boolean; unit: string; units: string; rate: string
  month: string; monthLabel: string; prev: string; next: string; closed: boolean; can: boolean; loading: boolean; err: string; busy: boolean
  rows: Row[]; total: number; amount: number; logged: boolean; canCompare: boolean; say: string
  bill: { id: string; amount: number; date: string; vendor: number | null; diff: number } | null
  ask: { kind: string; month: string; vendor: string; amount: number; sum: string } | null
}
type Vals = { qty: string; residual: string; note: string }
type Actions = {
  open: (vendor: string, month: string) => void; retry: () => void; save: (date: string, v: Vals) => Promise<boolean>; generate: () => void
  answer: (yes: boolean) => void; openBill: (id: string) => void; pdf: () => void; compare: (id: string, text: string) => Promise<string>
}
const tall = 'h-11 md:h-9'

function Day({ r, vm, save }: { r: Row; vm: StoreConsumablesVm; save: Actions['save'] }) {
  const [edit, setEdit] = useState<Partial<Vals>>({})
  const val = (k: keyof Vals) => edit[k] ?? r[k]
  const leave = (k: keyof Vals) => {
    if (edit[k] === undefined || (edit[k] === r[k] && !r.bad)) return
    const sent = { qty: val('qty'), residual: val('residual'), note: val('note') }
    // Typed again while it was saving: that newer text stays and saves when its own box is left.
    void save(r.date, sent).then(ok => { if (ok) setEdit(e => Object.fromEntries(Object.entries(e).filter(([f, v]) => v !== sent[f as keyof Vals]))) })
  }
  const box = (k: keyof Vals, label: string) => vm.can
    ? <Input aria-label={`${label}, ${r.day} ${r.wd}`} aria-invalid={r.bad || undefined} value={val(k)} onChange={e => setEdit(x => ({ ...x, [k]: e.target.value }))} onBlur={() => leave(k)}
        {...(k === 'note' ? { placeholder: 'Note' } : { type: 'number', inputMode: 'decimal' as const, min: 0, step: 'any', placeholder: '—' })} className={`${tall} ${k === 'note' ? 'md:placeholder:text-transparent' : 'text-right tabular-nums'}`} />
    : <span className={k === 'note' ? '' : 'block text-right tabular-nums'}>{r[k] || (k === 'note' ? '' : '—')}</span>
  return (
    <li data-day={r.date} className={`border-border border-b py-2 md:px-2 ${r.today ? 'bg-success-soft/50' : ''}`}>
      <div className={`grid items-center gap-x-3 gap-y-1 ${vm.weighed ? 'grid-cols-[4.5rem_1fr_1fr] md:grid-cols-[5rem_7rem_7rem_5rem_6rem_7rem_1fr]' : 'grid-cols-[4.5rem_1fr_5rem] md:grid-cols-[5rem_8rem_6rem_8rem_1fr]'}`}>
        <div className="text-sm"><b>{r.day}</b> <span className="text-muted-foreground">{r.wd}</span></div>
        <div>{box('qty', vm.weighed ? 'Delivered' : 'Received')}</div>
        {vm.weighed ? <div>{box('residual', 'Returned in cylinder')}</div> : null}
        {vm.weighed ? <div className="text-muted-foreground col-start-2 text-right text-sm tabular-nums md:text-foreground md:col-start-auto">{r.net != null ? <><span className="md:hidden">Net </span>{r.net}</> : null}</div> : null}
        <div className="text-right text-sm tabular-nums">{r.amount != null ? pkr(r.amount) : ''}</div>
        <div className={`text-muted-foreground truncate text-xs md:text-foreground md:text-sm ${r.by ? '' : 'hidden md:block'} ${vm.weighed ? 'col-span-3 md:col-span-1' : 'col-span-3 md:col-span-1'}`}>{r.by ? <><span className="md:hidden">Logged by </span>{r.by}</> : null}</div>
        <div className={`text-sm ${r.note || (vm.can && (r.today || val('qty') || val('note'))) ? 'col-span-3 md:col-span-1' : 'hidden md:block'}`}>{box('note', 'Note')}</div>
      </div>
      {r.bad ? <p role="alert" className="text-destructive pt-1 text-xs">Not saved. Check the number and leave the box again.</p> : null}
    </li>
  )
}

function Compare({ vm, onClose, compare }: { vm: StoreConsumablesVm; onClose: () => void; compare: Actions['compare'] }) {
  const [text, setText] = useState(vm.bill?.vendor != null ? String(vm.bill.vendor) : ''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const bill = vm.bill
  if (!bill) return null
  const go = () => { if (busy) return; setBusy(true); void compare(bill.id, text).then(e => { setBusy(false); setErr(e); if (!e) onClose() }) }
  return (
    <Sheet title="The vendor's own bill" onClose={onClose} footer={<><Button variant="outline" className={tall} onClick={onClose}>Cancel</Button><Button className={tall} disabled={busy} onClick={go}>{busy ? 'Saving' : 'Save the amount'}</Button></>}>
      <div className="space-y-2">
        <Label htmlFor="kit-cons-vb">Amount on {vm.name}&apos;s own bill (₨)</Label>
        <Input id="kit-cons-vb" inputMode="numeric" className={tall} value={text} aria-invalid={!!err || undefined} onChange={e => { setText(e.target.value); setErr('') }} onKeyDown={e => { if (e.key === 'Enter') go() }} />
        {err ? <p role="alert" className="text-destructive text-sm">{err}</p> : null}
        <p className="text-muted-foreground text-sm">Our log makes it {pkr(bill.amount)}.</p>
      </div>
    </Sheet>
  )
}

export default function StoreConsumables({ vm, actions }: { vm: StoreConsumablesVm; actions: Actions }) {
  const [comparing, setComparing] = useState(false)
  const closeCompare = useCallback(() => setComparing(false), [])
  const answer = actions.answer
  const cancel = useCallback(() => answer(false), [answer])
  const sum = `${vm.total} ${vm.units} × ${vm.rate}`, ready = !vm.loading && !vm.err
  const head = (vm.weighed ? ['Day', `Delivered (${vm.unit})`, `Returned (${vm.unit})`, 'Net used', 'Amount', 'Logged by', 'Note'] : ['Day', `Received (${vm.units})`, 'Amount', 'Logged by', 'Note'])
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Vendor">
              {vm.vendors.map(v => <Button key={v.id} variant={v.id === vm.vendorId ? 'default' : 'outline'} aria-pressed={v.id === vm.vendorId} className={tall} onClick={() => actions.open(v.id, '')}>{v.name}</Button>)}
            </div>
            <div className="ml-auto flex items-center gap-2">
              <Button variant="outline" size="icon" className="size-11 md:size-9" aria-label="Month before" onClick={() => actions.open('', vm.prev)}><ChevronLeft /></Button>
              <div className="min-w-32 text-center font-medium">{vm.monthLabel}</div>
              <Button variant="outline" size="icon" className="size-11 md:size-9" aria-label="Month after" disabled={!vm.next} onClick={() => actions.open('', vm.next)}><ChevronRight /></Button>
            </div>
          </div>
          <p className="text-muted-foreground text-sm">
            <b className="text-foreground">{vm.name}</b> is <b className="text-foreground">{vm.weighed ? 'weighed' : 'counted'}</b>: {vm.weighed
              ? `enter the ${vm.unit} delivered each day and the ${vm.unit} still in the cylinder you handed back. Net = delivered − returned, billed at `
              : `enter how many ${vm.units} came in each day. Billed at `}<b className="text-foreground">{vm.rate} / {vm.unit}</b>. {vm.closed ? <Badge variant="outline">month closed</Badge> : null}
          </p>
          {vm.loading ? <p role="status" className="text-muted-foreground py-8 text-center text-sm">Loading daily log</p> : null}
          {vm.err ? <Alert variant="destructive"><AlertTitle>Could not read the daily log</AlertTitle><AlertDescription>{vm.err} <Button variant="outline" size="sm" className="mt-2" onClick={actions.retry}>Retry</Button></AlertDescription></Alert> : null}
          {ready ? (
            <div>
              <div aria-hidden className={`border-border hidden gap-x-3 border-b px-2 pb-2 text-sm font-medium md:grid ${vm.weighed ? 'md:grid-cols-[5rem_7rem_7rem_5rem_6rem_7rem_1fr]' : 'md:grid-cols-[5rem_8rem_6rem_8rem_1fr]'}`}>
                {head.map((h, i) => <div key={h} className={i > 0 && i < head.length - 2 ? 'text-right' : ''}>{h}</div>)}
              </div>
              {vm.weighed ? <div aria-hidden className="text-muted-foreground grid grid-cols-[4.5rem_1fr_1fr] gap-x-3 pb-1 text-right text-xs md:hidden"><span /><span>Delivered ({vm.unit})</span><span>Returned ({vm.unit})</span></div> : null}
              <ul>{vm.rows.map(r => <Day key={vm.vendorId + r.date} r={r} vm={vm} save={actions.save} />)}</ul>
              <div data-total className="bg-muted flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-2 py-3 text-sm font-semibold">
                <span>Month total</span><span className="text-muted-foreground font-normal">{sum}</span><span className="tabular-nums">{pkr(vm.amount)}</span>
              </div>
              {vm.can ? <p className="text-muted-foreground pt-2 text-xs">Each box saves by itself when you leave it.</p> : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {ready ? (
        <Card>
          <CardContent className="space-y-3">
            {vm.say ? <Alert variant="destructive"><AlertDescription>{vm.say}</AlertDescription></Alert> : null}
            {vm.bill ? (
              <>
                <div className="flex flex-wrap gap-x-10 gap-y-3">
                  <div><div className="text-muted-foreground text-xs">Bill generated</div><div className="flex flex-wrap items-center gap-2 font-semibold tabular-nums">{pkr(vm.bill.amount)} · {vm.bill.date} <StatusChip tone="cleared" label="On account" /></div></div>
                  <div><div className="text-muted-foreground text-xs">Vendor&apos;s bill</div><div className="flex flex-wrap items-center gap-2 font-semibold tabular-nums">{vm.bill.vendor == null ? <>Not entered</> : <>{pkr(vm.bill.vendor)} {vm.bill.diff === 0 ? <StatusChip tone="cleared" label="Matches" /> : <StatusChip tone="uncleared" label={`Vendor bills ${pkr(Math.abs(vm.bill.diff))} ${vm.bill.diff > 0 ? 'more' : 'less'}`} />}</>}</div></div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" className={tall} onClick={() => vm.bill && actions.openBill(vm.bill.id)}>Open bill</Button>
                  {vm.canCompare ? <Button variant="outline" className={tall} onClick={() => setComparing(true)}>Enter vendor&apos;s bill amount</Button> : null}
                  <Button variant="outline" className={tall} onClick={actions.pdf}>Print log (PDF)</Button>
                </div>
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><div className="text-muted-foreground text-xs">Expected bill for {vm.monthLabel}</div><div className="font-semibold tabular-nums">{sum} = {pkr(vm.amount)}</div>{vm.logged ? null : <div className="text-muted-foreground text-sm">Log at least one day first.</div>}</div>
                <div className="flex flex-wrap gap-2">
                  {vm.logged ? <Button variant="outline" className={tall} onClick={actions.pdf}>Print log (PDF)</Button> : null}
                  {vm.can && vm.logged ? <Button className={`${tall} h-auto min-h-11 py-2 whitespace-normal md:min-h-9`} disabled={vm.busy} onClick={actions.generate}>Generate bill on {vm.name}&apos;s account</Button> : null}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {vm.ask ? (
        <Sheet title={`Generate the ${vm.ask.month} bill?`} onClose={cancel} footer={<><Button variant="outline" className={tall} onClick={cancel}>Cancel</Button><Button className={tall} onClick={() => actions.answer(true)}>Generate bill</Button></>}>
          <div className="space-y-3 text-sm">
            <p>This puts <b>{pkr(vm.ask.amount)}</b> on {vm.ask.vendor}&apos;s account for {vm.ask.month} ({vm.ask.sum}), as a credit purchase. Pay it from the vendor page.</p>
            <p className="text-muted-foreground">You can still enter the vendor&apos;s own bill amount afterwards to compare the two.</p>
          </div>
        </Sheet>
      ) : null}
      {comparing && vm.bill ? <Compare vm={vm} onClose={closeCompare} compare={actions.compare} /> : null}
    </div>
  )
}
