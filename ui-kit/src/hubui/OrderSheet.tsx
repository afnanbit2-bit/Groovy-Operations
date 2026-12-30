import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { PlusIcon, SendHorizontalIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { HUB_DELETE_MIN, HUB_SEND_FAILED, HUB_TEXT_MAX, createHubStore } from '@/logic/hub-data.js'
import {
  HUB_NO_REASON, HUB_REASONS, HUB_REASON_LABEL, hubDueLine, hubGarment, hubHoldBuild, hubHoldLine, hubHoldKey, hubNeedsCustomer, hubShipLine,
} from '@/logic/hub-orders.js'
import { Face, Garment, type Kind } from './art'
import { nm } from './data'
import { HubPill } from './parts'
import type { Hold, Line, OrdersSource } from './orders-types'

// The order sheet: opens on a tap of an order card. A side sheet on a desktop, a full-height sheet on a phone. It says, in plain words: the garments, how it is paid,
// the courier, when it ideally goes out (an ideal, never a deadline), why it is on hold (and, for the three people who may, a way to add a reason) and a small chat
// about this order. Rules for all of that are in logic/hub-orders.js; the chat is the group chat's own store pointed at hub_order_threads.

type Row = {
  key: string; name: string; id: string; col: string; due: string; reason: string | null; expected: string; note: string; by: string; pay: string; payText: string
  confirmed: boolean; items: { title: string }[]; courier: string; ship: string; tracked: boolean; moving: boolean; dueLabel: string; bookedMs: number | null
}
type G = { kind: Kind; tone: string; title?: string }

export const garmentsOf = (r: { items: { title: string }[] }): G[] => (r.items.length ? r.items.map((i) => ({ ...(hubGarment(i.title) as { kind: Kind; tone: string }), title: i.title })) : [{ kind: 'generic', tone: 'grey' }])

type Main = { kind: Kind; tone: string; title: string } | null
/** The tile(s) on a card: lines when the document carries them (the sample), else the main item (the synced order), else the generic folded garment. */
export const cardGarmentsOf = (r: { items: { title: string }[]; main?: Main }): G[] => (r.items.length ? garmentsOf(r) : r.main ? [r.main] : [{ kind: 'generic', tone: 'grey' }])

export function Tiles({ items, size = 36, max = 3 }: { items: G[]; size?: number; max?: number }) {
  return <span className="flex shrink-0 -space-x-2">{items.slice(0, max).map((g, i) => <Garment key={i} kind={g.kind} tone={g.tone} size={size} className="ring-2 ring-card" />)}</span>
}

function DueChips({ r }: { r: Row }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {r.col !== 'courier' && r.due === 'today' ? <HubPill tone="pending" word="Due today" /> : null}
      {r.col !== 'courier' && r.due === 'past' ? <HubPill tone="pending" word="Past ideal time" /> : null}
      {hubNeedsCustomer(r) ? <HubPill tone="pending" word="Waiting on a customer" /> : null}
    </div>
  )
}

function HoldArea({ r, can, me, source, onSaved, say }: { r: Row; can: boolean; me?: string; source: OrdersSource; onSaved: (b: { id: string; doc: Hold }) => void; say: (m: string) => void }) {
  const [form, setForm] = useState(false)
  const [reason, setReason] = useState('')
  const [date, setDate] = useState('')
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const reset = () => { setForm(false); setReason(''); setDate(''); setNote(''); setErr('') }
  const save = async () => {
    const b = hubHoldBuild(r.name, reason, date, note, nm(me), Date.now()) as { ok: boolean; id: string; doc: Hold; error?: string }
    if (!b.ok) { setErr(b.error || 'Pick a reason first.'); return }
    setBusy(true); setErr('')
    try {
      await source.saveHold({ id: b.id, doc: b.doc })
      onSaved({ id: b.id, doc: b.doc }); say(`Reason added: ${HUB_REASON_LABEL[reason as keyof typeof HUB_REASON_LABEL]}`); reset()
    } catch (e) {
      const code = String((e as { code?: string })?.code ?? '')
      setErr(code === 'permission-denied' ? 'Only Umair, Mustafa and the owners can add a reason.' : 'The reason could not be saved. Nothing was changed. Try again in a moment.')
    }
    setBusy(false)
  }
  return (
    <section aria-label="Hold reason" data-testid="hub-hold-area" className="rounded-2xl bg-muted/60 p-3">
      <h5 className="text-xs font-medium text-muted-foreground">Hold reason</h5>
      {r.col === 'courier' ? <p className="mt-1 text-sm">This order is not on hold.</p> : r.col === 'hold' && r.reason !== null && r.reason !== '' ? (
        <div className="mt-1.5 flex flex-col gap-1" data-testid="hub-hold-set">
          <div className="flex flex-wrap items-center gap-2"><HubPill tone="pending" word={HUB_REASON_LABEL[r.reason as keyof typeof HUB_REASON_LABEL] ?? r.reason} /></div>
          <p className="text-sm">{[hubHoldLine(r), r.by ? `set by ${nm(r.by.toLowerCase())}` : ''].filter(Boolean).join(', ')}</p>
        </div>
      ) : (
        <div className="mt-1 flex flex-col items-start gap-2">
          <p className="text-sm" data-testid="hub-no-reason">{HUB_NO_REASON}</p>
          {can && !form ? <Button size="sm" variant="outline" data-testid="hub-add-reason" onClick={() => setForm(true)}><PlusIcon />Add a reason</Button> : null}
          {can && form ? (
            <form data-testid="hub-reason-form" className="flex w-full flex-col gap-2.5" onSubmit={(e) => { e.preventDefault(); void save() }}>
              <fieldset className="flex flex-wrap gap-2"><legend className="mb-1.5 text-xs text-muted-foreground">Pick one</legend>
                {HUB_REASONS.map((k: string) => (
                  <label key={k} className={`cursor-pointer rounded-full px-3 py-1.5 text-sm ring-1 transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${reason === k ? 'bg-foreground text-background ring-foreground' : 'bg-card ring-foreground/20 hover:ring-foreground/50'}`}>
                    <input type="radio" name="hub-reason" value={k} checked={reason === k} onChange={() => { setReason(k); setErr('') }} className="sr-only" data-reason={k} />{HUB_REASON_LABEL[k as keyof typeof HUB_REASON_LABEL]}
                  </label>))}
              </fieldset>
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">Expected date (optional)<Input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Expected date" className="h-9 max-w-48 text-foreground" /></label>
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">Note (optional)<Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} aria-label="Note" placeholder="For example: back from QC Monday" className="h-9 text-foreground" /></label>
              {err ? <p role="status" data-testid="hub-reason-error" className="text-sm">{err}</p> : null}
              <div className="flex gap-2"><Button type="submit" size="sm" disabled={busy || !reason} data-testid="hub-save-reason">Save reason</Button><Button type="button" size="sm" variant="ghost" onClick={reset}>Cancel</Button></div>
            </form>
          ) : null}
        </div>
      )}
    </section>
  )
}

function ChatBody({ store, k, me, readOnly }: { store: ReturnType<typeof createHubStore>; k: string; me: string; readOnly: boolean }) {
  const S = useSyncExternalStore(store.subscribe, store.getState)
  const [txt, setTxt] = useState('')
  const list = ((S.msgs as Record<string, { id: string; a: string; t: string; x?: string; st?: string; ms: number; day?: string; ed?: boolean }[]>)[k] ?? []).filter((m) => !m.day)
  const send = () => { const t = txt.trim(); if (!t || t.length > HUB_TEXT_MAX) return; store.send(k, { text: t }); setTxt('') }
  return (
    <>
      {list.length ? null : <p className="text-sm text-muted-foreground" data-testid="hub-thread-empty">No messages about this order yet.</p>}
      {list.map((m) => (
        <div key={m.id} data-msg={m.id} className="flex items-start gap-2">
          <Face k={m.a} size={28} />
          <div className="min-w-0 rounded-2xl rounded-ss-sm bg-muted/60 px-3 py-2 text-sm">
            <div className="text-xs text-muted-foreground">{nm(m.a)} · {m.t}{m.ed ? ' · edited' : ''}{m.st === 'sending' ? ' · sending' : ''}</div>
            <span className="whitespace-pre-wrap break-words">{m.x}</span>
            {m.st === 'failed' ? <button type="button" className="mt-1 block text-xs underline" onClick={() => store.retry(k, m.id)}>{HUB_SEND_FAILED}</button> : null}
            {m.a === me && !m.st && m.ms + HUB_DELETE_MIN * 60000 >= Date.now() ? <button type="button" className="mt-1 block text-xs text-muted-foreground underline" data-testid="hub-thread-delete" onClick={() => { void store.remove(k, m.id) }}>Delete</button> : null}
          </div>
        </div>))}
      {readOnly ? <p className="text-xs text-muted-foreground">Read only for this login.</p> : (
        <form className="mt-1 flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); send() }}>
          <Input aria-label="Write a message about this order" data-testid="hub-thread-input" value={txt} onChange={(e) => setTxt(e.target.value)} placeholder="Write to the team about this order" className="h-9" />
          <Button type="submit" size="icon" aria-label="Send" data-testid="hub-thread-send"><SendHorizontalIcon /></Button>
        </form>)}
    </>
  )
}

function OrderChat({ source, k, me, readOnly }: { source: OrdersSource; k: string; me: string; readOnly: boolean }) {
  const store = useMemo(() => { const b = source.thread(k); return b ? createHubStore({ backend: b, me, readOnly }) : null }, [source, k, me, readOnly])
  useEffect(() => { if (!store) return; store.start(); return () => store.stop() }, [store])
  return (
    <section aria-label="Order thread" data-testid="hub-thread" className="flex flex-col gap-2">
      <h5 className="text-xs font-medium text-muted-foreground">About this order</h5>
      {store ? <ChatBody store={store} k={k} me={me} readOnly={readOnly} /> : <p className="text-sm text-muted-foreground">The order chat is not available here yet.</p>}
    </section>
  )
}

function Details({ r, can, me, readOnly, source, onClose, onSaved, say }: { r: Row; can: boolean; me?: string; readOnly: boolean; source: OrdersSource; onClose: () => void; onSaved: (b: { id: string; doc: Hold }) => void; say: (m: string) => void }) {
  const [lines, setLines] = useState<Line[] | null>(null)
  useEffect(() => { let on = true; if (!r.items.length) source.loadLines(r.id).then((l) => { if (on) setLines(l) }, () => { if (on) setLines([]) }); return () => { on = false } }, [r.id, r.items.length, source])
  const gs: G[] = r.items.length ? garmentsOf(r) : lines && lines.length ? lines.map((l) => ({ ...(hubGarment(l.title) as { kind: Kind; tone: string }), title: l.title })) : [{ kind: 'generic', tone: 'grey' }]
  const desc = r.items.length || (lines && lines.length) ? gs.map((g) => g.title).filter(Boolean).join(', ') : 'Garments are not listed for this order'
  return (
    <>
      <SheetHeader className="border-b pb-3">
        <div className="flex items-center gap-3"><Tiles items={gs} size={44} /><div className="min-w-0"><SheetTitle className="text-2xl font-semibold tracking-tight">{r.name}</SheetTitle><SheetDescription className="truncate">{desc}</SheetDescription></div></div>
      </SheetHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4">
        <DueChips r={r} />
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Garments</dt>
          <dd className="flex flex-wrap gap-2">{gs.map((g, i) => <span key={i} className="flex items-center gap-1.5 rounded-lg bg-muted/60 py-1 pe-2 ps-1"><Garment kind={g.kind} tone={g.tone} size={28} />{g.title || 'Garment'}</span>)}</dd>
          <dt className="text-muted-foreground">Payment</dt><dd data-testid="hub-pay">{r.payText}</dd>
          <dt className="text-muted-foreground">Courier</dt><dd data-testid="hub-ship">{hubShipLine(r)}</dd>
          <dt className="text-muted-foreground">Timing</dt><dd data-testid="hub-timing">{hubDueLine(r)}</dd>
        </dl>
        <HoldArea r={r} can={can} me={me} source={source} onSaved={onSaved} say={say} />
        <OrderChat source={source} k={hubHoldKey(r.name)} me={me ?? ''} readOnly={readOnly} />
        <Button variant="ghost" size="sm" className="self-start" onClick={onClose}>Close</Button>
      </div>
    </>
  )
}

export default function OrderSheet({ row, can, me, readOnly, source, onClose, onSaved, say }: { row: Row | null; can: boolean; me?: string; readOnly: boolean; source: OrdersSource; onClose: () => void; onSaved: (b: { id: string; doc: Hold }) => void; say: (m: string) => void }) {
  return (
    <Sheet open={!!row} onOpenChange={(v) => { if (!v) onClose() }}>
      <SheetContent side="right" data-testid="hub-sheet" className="data-[side=right]:w-full data-[side=right]:max-w-none data-[side=right]:sm:w-[30rem] data-[side=right]:sm:max-w-[30rem]">
        {row ? <Details key={row.key} r={row} can={can} me={me} readOnly={readOnly} source={source} onClose={onClose} onSaved={onSaved} say={say} /> : null}
      </SheetContent>
    </Sheet>
  )
}
