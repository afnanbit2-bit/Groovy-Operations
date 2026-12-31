import { useCallback, useRef, useState } from 'react'
import { StatusChip } from '@/components/StatusChip'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { pkr } from './parts/EntryList'
import { Sheet } from './parts/Sheet'

// Store Accounts, Review & close (owners). VIEW ONLY: js/store-accounts.js works out every figure, runs today's checks when the close button is pressed
// and does every save. The close button is never greyed out for a missing answer: pressing it says what is missing.
type State = { diffs: { ok: boolean; label: string; text: string }[]; left: { key: string; done: boolean; status: 'done' | 'todo' | 'fix'; title: string; text: string; fix: string }[] }
type Bank = { name: string; book: number; counted: number; variance: number }
type Settings = { limit: string; receipt: string; warn: string; red: string; cats: string; runners: string; days: { n: string; on: boolean }[] }
export type StoreReviewVm = {
  queue: { id: string; date: string; part: string; who: string; amount: number; flags: string[]; why: string; by: string }[]
  limit: string; receipt: string; pending: { id: string; text: string }[]
  warehouse: { pending: number; sum: string; orphans: number; changed: number } | null
  close: {
    label: string; closed: boolean; lastDay: string; cash: number; banks: { key: string; name: string; book: number }[]
    last: { label: string; by: string; book: number; counted: number; variance: number } | null
    months: string[]; draft: Record<string, string>; state: State; say: string; busy: boolean
  }
  admin: { reopen: string } | null
  settings: Settings
  ask: { month: string; book: number; counted: number; variance: number; banks: Bank[]; payables: number } | null
}
type Actions = {
  type: (id: string, v: string) => State; close: () => void; answer: (yes: boolean) => void; openEntry: (id: string) => void; clear: (id: string) => void; warehouse: () => void
  reopen: () => void; reset: () => void; saveSettings: (s: Settings) => Promise<void>
}
const tall = 'h-11 md:h-9'
const signed = (n: number) => (n > 0 ? '+' : '') + pkr(n)
const s = (n: number) => (n === 1 ? '' : 's')

function Close({ vm, actions, pendingRef }: { vm: StoreReviewVm; actions: Actions; pendingRef: React.RefObject<HTMLDivElement | null> }) {
  const c = vm.close
  const [vals, setVals] = useState(c.draft), [typed, setTyped] = useState<State | null>(null), [hideSay, setHideSay] = useState('')
  const form = useRef<HTMLDivElement>(null)
  const st = typed || c.state, open = st.left.filter(x => !x.done), say = c.say && hideSay !== c.say ? c.say : ''
  const bad = (k: string) => open.some(x => x.key === k && x.status === 'fix') || (!!say && open.some(x => x.key === k)) || undefined
  const put = (id: string, v: string) => { setVals(x => ({ ...x, [id]: v })); setHideSay(c.say); setTyped(actions.type(id, v)) }
  const field = (id: string, label: string, ph: string, inv?: boolean, text?: boolean) => (
    <div className={`space-y-1.5 ${text ? 'sm:col-span-2' : ''}`}>
      <Label htmlFor={'k-' + id}>{label}</Label>
      <Input id={'k-' + id} className={tall} value={vals[id] || ''} placeholder={ph} aria-invalid={inv} onChange={e => put(id, e.target.value)} {...(text ? {} : { type: 'number', inputMode: 'numeric' as const })} />
    </div>
  )
  const book = (label: string, v: number) => <div className="space-y-1.5"><div className="text-sm leading-none font-medium">{label}</div><div className={`bg-muted flex items-center rounded-lg px-2.5 text-sm tabular-nums ${tall}`}>{pkr(v)}</div></div>
  const go = (fix: string) => {
    if (fix === 'warehouse') return actions.warehouse()
    if (fix === 'pending') { pendingRef.current?.scrollIntoView({ block: 'center' }); pendingRef.current?.focus({ preventScroll: true }); return }
    const box = fix === 'bank' ? form.current?.querySelector<HTMLInputElement>('[id^="k-acct-close-bank-"][aria-invalid="true"]') : form.current?.querySelector<HTMLInputElement>(fix === 'count' ? '#k-acct-close-counted' : '#k-acct-close-note')
    box?.focus()
  }
  if (c.closed) return <p className="text-muted-foreground py-3 text-sm">{c.label} is already closed. The current month can be closed once it ends.</p>
  return (
    <div ref={form} className="space-y-4">
      <p className="text-sm font-medium">Month to close: {c.label}</p>
      {st.left.length ? (
        <div className="border-border rounded-lg border">
          <p className="border-border border-b px-3 py-2 text-sm font-medium">{open.length ? `${open.length} of ${st.left.length} still to do before ${c.label} can be closed` : `Ready to close ${c.label}`}</p>
          <ul className="divide-border divide-y">
            {st.left.map(x => (
              <li key={x.key} data-left={x.key} className="grid grid-cols-[5.5rem_1fr] items-center gap-x-3 gap-y-2 px-3 py-2 text-sm sm:grid-cols-[5.5rem_1fr_auto]">
                <span><StatusChip tone={x.status === 'done' ? 'cleared' : x.status === 'fix' ? 'uncleared' : 'pending'} label={x.status === 'done' ? 'Done' : x.status === 'fix' ? 'Fix this' : 'To do'} /></span>
                <span><b>{x.title}</b> <span className="text-muted-foreground block">{x.text}</span></span>
                {x.fix ? <Button variant="outline" className={`${tall} col-start-2 justify-self-start sm:col-start-auto`} onClick={() => go(x.fix)}>{{ count: 'Type the count', pending: 'Show them', warehouse: 'Open', bank: 'Go to the field', note: 'Write the note' }[x.fix]}</Button> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        {book(`Cash book balance at ${c.lastDay}`, c.cash)}
        {field('acct-close-counted', 'Cash actually counted (₨) *', '0', bad('count'))}
        {c.banks.map(b => (
          <div key={b.key} className="contents">
            {book(`${b.name} balance (book)`, b.book)}
            {field('acct-close-bank-' + b.key, `${b.name} statement (₨), blank = matches`, String(Math.round(b.book)), bad('bank') && open.some(x => x.key === 'bank' && x.text.includes(b.name)) || undefined)}
          </div>
        ))}
        {field('acct-close-note', 'Note (required if there is a variance)', 'e.g. ₨200 short, torn note replaced', bad('note'), true)}
      </div>
      {st.diffs.length ? <ul aria-live="polite" className="space-y-2">{st.diffs.map(d => <li key={d.label} className="flex flex-wrap items-center gap-2 text-sm"><StatusChip tone={d.ok ? 'cleared' : 'uncleared'} label={d.label} /><span className="text-muted-foreground">{d.text}</span></li>)}</ul> : null}
      {say ? <Alert variant="destructive"><AlertTitle>{c.label} was not closed</AlertTitle><AlertDescription>{say}</AlertDescription></Alert> : null}
      <Button className={tall} aria-busy={c.busy || undefined} onClick={() => { setHideSay(''); actions.close() }}>{c.busy && !vm.ask ? 'Checking the books' : `Close ${c.label}`}</Button>
    </div>
  )
}

function SettingsCard({ from, save }: { from: Settings; save: Actions['saveSettings'] }) {
  const [v, setV] = useState(from), [busy, setBusy] = useState(false)
  const f = (k: 'limit' | 'receipt' | 'warn' | 'red' | 'cats' | 'runners', label: string, wide?: boolean) => (
    <div className={`space-y-1.5 ${wide ? 'sm:col-span-2' : ''}`}><Label htmlFor={'k-set-' + k}>{label}</Label>
      <Input id={'k-set-' + k} className={tall} value={v[k]} onChange={e => setV(x => ({ ...x, [k]: e.target.value }))} {...(wide ? {} : { type: 'number', inputMode: 'numeric' as const, min: k === 'warn' || k === 'red' ? 1 : 0 })} /></div>
  )
  return (
    <Card>
      <CardContent className="space-y-4">
        <h3 className="font-semibold">Settings</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          {f('limit', 'Approval limit (₨), 0 = off')}{f('receipt', 'Receipt required above (₨)')}{f('warn', 'Float warning after (days)')}{f('red', 'Float red after (days)')}
          {f('cats', 'Expense categories (comma separated)', true)}{f('runners', 'Runners (people who take floats)', true)}
          <fieldset className="sm:col-span-2">
            <legend className="pb-1 text-sm font-medium">Payable days, when vendors are paid</legend>
            <div className="flex flex-wrap gap-x-5">{v.days.map((d, i) => <label key={d.n} className="flex min-h-11 items-center gap-2 text-sm md:min-h-9"><input type="checkbox" className="accent-primary size-4" checked={d.on} onChange={e => setV(x => ({ ...x, days: x.days.map((y, j) => (j === i ? { ...y, on: e.target.checked } : y)) }))} /> {d.n}</label>)}</div>
          </fieldset>
        </div>
        <Button variant="outline" className={tall} disabled={busy} onClick={() => { setBusy(true); void Promise.resolve(save(v)).finally(() => setBusy(false)) }}>{busy ? 'Saving' : 'Save settings'}</Button>
      </CardContent>
    </Card>
  )
}

export default function StoreReview({ vm, actions }: { vm: StoreReviewVm; actions: Actions }) {
  const pendingRef = useRef<HTMLDivElement>(null), c = vm.close, a = vm.ask, w = vm.warehouse, answer = actions.answer
  const cancel = useCallback(() => answer(false), [answer])
  const line = (l: string, r: string, red?: boolean) => <div key={l} className="border-border flex justify-between gap-4 border-b py-2.5"><span>{l}</span><span className={`text-right tabular-nums ${red ? 'text-destructive font-semibold' : ''}`}>{r}</span></div>
  const posts = a ? [['Cash', a.variance] as const, ...a.banks.map(b => [b.name, b.variance] as const)].filter(x => x[1] !== 0) : []
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Needs review · {vm.queue.length}</h3>{vm.queue.length ? null : <StatusChip tone="cleared" label="Nothing waiting" />}</div>
          {vm.queue.length ? (
            <ul className="divide-border divide-y">
              {vm.queue.map(q => (
                <li key={q.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
                  <button type="button" className="min-h-11 min-w-0 flex-1 basis-56 text-left" onClick={() => actions.openEntry(q.id)}>
                    <span className="block font-medium">{q.part}</span>
                    <span className="text-muted-foreground block">{[q.date, q.who, 'by ' + q.by].filter(Boolean).join(' · ')}</span>
                    {q.why ? <span className="text-muted-foreground block italic">{q.why}</span> : null}
                  </button>
                  <span className="flex flex-wrap gap-1">{q.flags.map(f => <StatusChip key={f} tone="uncleared" label={f} />)}</span>
                  <span className="ml-auto font-semibold tabular-nums">{pkr(q.amount)}</span>
                  <Button variant="outline" className={tall} onClick={() => actions.clear(q.id)}>Clear</Button>
                </li>
              ))}
            </ul>
          ) : <p className="text-muted-foreground text-sm">Entries above the approval limit ({vm.limit}) or without a receipt above {vm.receipt} land here.</p>}
        </CardContent>
      </Card>

      {vm.pending.length ? (
        <Card ref={pendingRef} tabIndex={-1}>
          <CardContent className="space-y-1">
            <h3 className="font-semibold">Cash in awaiting Raees&apos;s confirmation · {vm.pending.length}</h3>
            <ul className="divide-border divide-y">{vm.pending.map(p => <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm"><span>{p.text}</span><Button variant="outline" className={tall} onClick={() => actions.openEntry(p.id)}>Open</Button></li>)}</ul>
          </CardContent>
        </Card>
      ) : null}

      {w ? (
        <Card>
          <CardContent className="space-y-2 text-sm">
            <h3 className="text-base font-semibold">From the warehouse</h3>
            {w.pending ? <p><b>{w.pending}</b> payment{s(w.pending)} ({w.sum}) not yet confirmed as received. They are not in the books, and a month cannot be closed while any dated in it is waiting.</p> : null}
            {w.orphans ? <p className="text-destructive"><b>{w.orphans}</b> received payment{s(w.orphans)} whose sale was voided or un-collected afterwards.</p> : null}
            {w.changed ? <p><b>{w.changed}</b> bill{s(w.changed)} changed after the money was received.</p> : null}
            <Button variant="outline" className={tall} onClick={actions.warehouse}>Open</Button>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardContent className="space-y-4">
          <div className="space-y-1">
            <h3 className="font-semibold">Month close</h3>
            <p className="text-muted-foreground text-sm">{c.last
              ? <>Last closed: <b>{c.last.label}</b> by {c.last.by} · cash book {pkr(c.last.book)}, counted {pkr(c.last.counted)}{c.last.variance ? ` · variance ${pkr(c.last.variance)}` : ' · no variance'}</>
              : 'No month has been closed yet. Closing a month freezes it (no new entries, no voids) and stores a checkpoint so the ledger never has to replay from day one.'}</p>
          </div>
          <Close vm={vm} actions={actions} pendingRef={pendingRef} />
          {c.months.length ? <p className="flex flex-wrap items-center gap-1 text-sm"><b>Closed months:</b> {c.months.map(m => <Badge key={m} variant="outline">{m}</Badge>)}</p> : null}
        </CardContent>
      </Card>

      <SettingsCard from={vm.settings} save={actions.saveSettings} />

      {vm.admin ? (
        <Card>
          <CardContent className="space-y-3">
            <h3 className="font-semibold">Admin tools · Afnan and Ammar only</h3>
            <p className="text-muted-foreground text-sm">Correction tools, not the daily workflow. Open any entry to <b>Edit (admin)</b> or <b>Delete (admin)</b> it. Reopen the last closed month here, or reset the module to start again.</p>
            <div className="flex flex-wrap gap-2">
              {vm.admin.reopen ? <Button variant="outline" className={tall} onClick={actions.reopen}>Reopen {vm.admin.reopen}</Button> : null}
              <Button variant="destructive" className={tall} onClick={actions.reset}>Reset Store Accounts…</Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {a ? (
        <Sheet title={`Close ${a.month}?`} onClose={cancel} footer={<><Button variant="outline" className={tall} onClick={cancel}>Cancel</Button><Button className={tall} onClick={() => actions.answer(true)}>Close the month</Button></>}>
          <div className="space-y-4 text-sm">
            <div>
              {line('Cash book', pkr(a.book))}{line('Counted', pkr(a.counted))}{a.variance ? line('Cash variance', signed(a.variance), true) : null}
              {a.banks.map(b => line(`${b.name} book / statement`, `${pkr(b.book)} / ${b.variance ? `${pkr(b.counted)} (${signed(b.variance)})` : 'matches'}`, !!b.variance))}
              {line('Payables', pkr(a.payables))}
            </div>
            <Alert><AlertTitle>This freezes the month</AlertTitle><AlertDescription>No entry can be added to or voided in {a.month} afterwards. Only Afnan or Ammar can reopen it, under Admin tools.{posts.length ? ` Posted with your note: ${posts.map(p => `${p[0]} ${signed(p[1])}`).join(', ')}.` : ''}</AlertDescription></Alert>
          </div>
        </Sheet>
      ) : null}
    </div>
  )
}
