import { useMemo, useState } from 'react'
import { CheckCircle2, ChevronRightIcon, Clock, HandHelpingIcon, PartyPopperIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { greeting, LATER_CARD_TOAST, presenceLine, winToast } from '@/logic/hub-today.js'
import { hubPkt } from '@/logic/hub-orders.js'
import { CARDS, HERE, HERE_NOTE, NEEDS_YES, PEOPLE, TODAY_CARDS, WINS, nm } from './data'
import { Face } from './art'
import { HubPill } from './parts'
import OrdersBoard from './TodayOrders'
import { SAMPLE_NOW, sampleOrders } from './orders-demo'
import type { OrdersSource } from './orders-types'

// Hub, Today view. Order of the page: greeting and who is here, the headline and today's orders (TodayOrders.tsx: three columns, an order sheet, per-person views),
// good things, then the one question and the cards for you. Ideal times are targets, never deadlines; nothing is red.
// Scrolls inside the Hub's content area (the parent gives it a fixed height), never the page.
// orders = the real source (js/hub-orders-data.js, emulator only for now); without one the page shows the labelled SAMPLE orders through the same logic.

function Section({ title, sub, children, testid }: { title: string; sub?: string; children: React.ReactNode; testid?: string }) {
  return (
    <section data-testid={testid} className="rounded-3xl bg-card p-4 shadow-xs ring-1 ring-foreground/10 md:p-5">
      <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
      {sub ? <p className="mt-0.5 text-sm text-muted-foreground">{sub}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  )
}

export default function Today({ me, role, readOnly = false, orders, say, celebrate }: { me?: string; role?: string; readOnly?: boolean; orders?: OrdersSource | null; say: (msg: string) => void; celebrate: () => void }) {
  const [answer, setAnswer] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const source = useMemo(() => orders ?? sampleOrders(me ?? 'afnan'), [orders, me])
  const name = me && PEOPLE[me] ? PEOPLE[me].n : ''
  const minute = hubPkt(orders ? Date.now() : SAMPLE_NOW).min

  return (
    <div data-testid="hub-today-scroll" className="@container/today h-full overflow-y-auto overscroll-contain">
      <div data-testid="hub-today" className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-3 pb-8 lg:p-6 lg:pb-10">
        {/* 1. greeting and who is here */}
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div><h2 data-testid="hub-greeting" className="text-2xl font-semibold tracking-tight @3xl/today:text-3xl">{greeting(minute, name)}</h2><p className="mt-1 text-sm text-muted-foreground">Here is what is moving today.</p></div>
          <div data-testid="hub-presence" className="flex items-center gap-2">
            <div className="flex -space-x-1.5">{HERE.map((k) => <span key={k} title={`${nm(k)}: ${HERE_NOTE[k]}`} className="rounded-full ring-2 ring-background"><Face k={k} size={30} here /></span>)}</div>
            <span className="whitespace-nowrap text-xs text-muted-foreground">{presenceLine(HERE.length)}</span>
          </div>
        </header>

        {/* 2 and 3. the headline (permanent) and today's orders */}
        <OrdersBoard me={me} role={role} readOnly={readOnly} source={source} sample={!orders} say={say} />

        {/* 4. good things today */}
        <Section testid="hub-wins" title="Good things today" sub="A thank you goes a long way">
          <div className="flex flex-col gap-2">
            {WINS.map((w) => (
              <div key={w.k} data-win={w.k} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-muted/60 p-2.5">
                <Face k={w.k} size={36} here /><div className="min-w-0 flex-1 basis-40 text-sm"><div className="font-medium">{nm(w.k)}</div><div className="text-muted-foreground">{w.t}</div></div>
                <div className="flex gap-1.5">
                  <Button size="sm" variant="outline" onClick={() => { celebrate(); say(winToast('thanks', nm(w.k))) }}><HandHelpingIcon />Say thanks</Button>
                  <Button size="sm" onClick={() => { celebrate(); say(winToast('five', nm(w.k))) }}><PartyPopperIcon />High five</Button>
                </div>
              </div>))}
          </div>
        </Section>

        {/* 5. one question, then the cards for you */}
        <div className="grid gap-4 @3xl/today:grid-cols-2">
          <Section testid="hub-needs" title="Needs your yes" sub="One question, one tap">
            {sent ? <p role="status" className="flex items-center gap-2 rounded-xl bg-success-soft p-3 text-sm text-success-soft-foreground"><CheckCircle2 className="size-4" />Answer sent. Faizan and Afnan can see it.</p> : (
              <form onSubmit={(e) => { e.preventDefault(); if (!answer) return; setSent(true); say('Answer sent') }} className="flex flex-col gap-3">
                <fieldset className="flex flex-col gap-2"><legend className="mb-2 text-sm font-medium">{NEEDS_YES.q}</legend>
                  {NEEDS_YES.choices.map((c) => (
                    <label key={c.v} className={`flex cursor-pointer items-start gap-2.5 rounded-xl border-2 p-2.5 hover:bg-accent/60 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${answer === c.v ? 'hub-a-border bg-accent' : 'border-border'}`}>
                      <input type="radio" name="needs" value={c.v} checked={answer === c.v} onChange={() => setAnswer(c.v)} className="mt-1 size-4 shrink-0 accent-current" />
                      <span className="text-sm"><span className="block font-medium">{c.t}</span><span className="block text-xs text-muted-foreground">{c.d}</span></span>
                    </label>))}
                </fieldset>
                <div><Button type="submit" disabled={!answer}>Send answer</Button></div>
              </form>)}
          </Section>
          <Section testid="hub-cards" title="Cards for you">
            <ul className="flex flex-col gap-1.5">
              {TODAY_CARDS.map((id) => { const c = CARDS[id]; return (
                <li key={id}><button type="button" data-card={id} onClick={() => say(LATER_CARD_TOAST)} className="flex w-full items-center gap-2.5 rounded-xl p-2.5 text-start ring-1 ring-foreground/10 hover:bg-accent/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
                  <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{c.t}</span><span className="block text-xs text-muted-foreground">{c.src} · {c.ref}</span></span>
                  <HubPill tone={c.tone} word={c.word} /><ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </button></li>) })}
            </ul>
            <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground"><Clock aria-hidden className="size-3" />Cards open in a later phase.</p>
          </Section>
        </div>
      </div>
    </div>
  )
}
