import { useState } from 'react'
import { CheckCircle2, ChevronRightIcon, Clock, HandHelpingIcon, PartyPopperIcon, RefreshCwIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { chipFor, greeting, headline, LATER_CARD_TOAST, LATER_TOAST, moreLabel, presenceLine, visibleTiles, winToast } from '@/logic/hub-today.js'
import { CARDS, DEMO_NOW, HERE, HERE_NOTE, NEEDS_YES, ORDER_LINE, PEOPLE, TODAY_CARDS, TODAY_COLS, WINS, nm } from './data'
import { Face, Tile, gv } from './art'
import { HubPill } from './parts'

// Hub, Today view (phase 0, view only, made-up data). Order of the page: greeting and who is here, the headline, today's orders moving through the
// teams, good things, then the one question and the cards for you. Ideal times are targets, never deadlines; a column is yellow or green, nothing is red.
// Scrolls inside the Hub's content area (the parent gives it a fixed height), never the page.

const TILES_PER_COLUMN = 3

function Section({ title, sub, children, testid }: { title: string; sub?: string; children: React.ReactNode; testid?: string }) {
  return (
    <section data-testid={testid} className="rounded-3xl bg-card p-4 shadow-xs ring-1 ring-foreground/10 md:p-5">
      <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
      {sub ? <p className="mt-0.5 text-sm text-muted-foreground">{sub}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  )
}

export default function Today({ me, say, celebrate }: { me?: string; say: (msg: string) => void; celebrate: () => void }) {
  const [answer, setAnswer] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const hl = headline(TODAY_COLS)
  const name = me && PEOPLE[me] ? PEOPLE[me].n : ''

  return (
    <div data-testid="hub-today-scroll" className="@container/today h-full overflow-y-auto overscroll-contain">
      <div data-testid="hub-today" className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-3 pb-8 lg:p-6 lg:pb-10">
        {/* 1. greeting and who is here */}
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div><h2 data-testid="hub-greeting" className="text-2xl font-semibold tracking-tight @3xl/today:text-3xl">{greeting(DEMO_NOW.min, name)}</h2><p className="mt-1 text-sm text-muted-foreground">Here is what is moving today.</p></div>
          <div data-testid="hub-presence" className="flex items-center gap-2">
            <div className="flex -space-x-1.5">{HERE.map((k) => <span key={k} title={`${nm(k)}: ${HERE_NOTE[k]}`} className="rounded-full ring-2 ring-background"><Face k={k} size={30} here /></span>)}</div>
            <span className="whitespace-nowrap text-xs text-muted-foreground">{presenceLine(HERE.length)}</span>
          </div>
        </header>

        {/* 2. the headline: a permanent part of the page */}
        <section data-testid="hub-headline" className="hub-headline relative overflow-hidden rounded-3xl p-5 md:p-7">
          <p className="text-sm opacity-70">{DEMO_NOW.label}</p>
          <h3 className="mt-1 text-4xl font-semibold leading-[1.02] tracking-tight md:text-6xl">{hl.first}<br /><span className="hub-a-on-dark">{hl.second}</span></h3>
        </section>

        {/* 3. today's orders, moving through the teams */}
        <Section testid="hub-flow" title="Today’s orders, moving through the teams" sub="Ideal targets, not deadlines. Tap an order to open it.">
          <div className="-mt-1 mb-3 flex items-start gap-1.5 text-xs text-muted-foreground"><RefreshCwIcon className="mt-0.5 size-3 shrink-0" />Packing data last updated {DEMO_NOW.packedAt} from Trade Unleashed</div>
          <ol data-testid="hub-flow-cols" className="grid snap-x snap-mandatory auto-cols-[78%] grid-flow-col gap-3 overflow-x-auto pb-2 @2xl/today:auto-cols-[42%] @4xl/today:auto-cols-fr">
            {TODAY_COLS.map((c) => {
              const chip = chipFor(c.passed); const v = visibleTiles(c.orders, TILES_PER_COLUMN)
              return (
                <li key={c.k} data-col={c.k} className="flex snap-start flex-col gap-2.5">
                  <div className="flex items-center gap-2"><span data-testid="hub-col-count" className="grid size-9 shrink-0 place-items-center rounded-full bg-card text-sm font-semibold tabular-nums ring-2 ring-border">{c.c}</span><span className="text-sm font-medium">{c.n}</span></div>
                  <div style={gv(c.g)} className="gtint flex flex-1 flex-col gap-2 rounded-2xl p-2.5">
                    <div className="flex items-center gap-2 px-0.5 text-xs">{c.o ? <><Face k={c.o} size={22} here /><span>{nm(c.o)} · {c.t}</span></> : <span>{c.t}</span>}</div>
                    <div><HubPill tone={chip.tone as 'pending' | 'cleared'} word={chip.text} /></div>
                    {v.shown.map((id) => (
                      <button key={id} type="button" data-order={id} onClick={() => say(LATER_TOAST)} className="flex w-full items-center gap-2.5 rounded-xl bg-card p-2 text-start ring-1 ring-foreground/10 transition hover:ring-foreground/30 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
                        <Tile id={id} size={40} /><span className="min-w-0"><span className="block text-sm font-medium">#{id}</span><span className="block truncate text-xs text-muted-foreground">{ORDER_LINE[id]}</span></span>
                      </button>))}
                    {moreLabel(c.c, v.shown.length) ? <div data-testid="hub-col-more" className="px-1 text-xs text-muted-foreground">{moreLabel(c.c, v.shown.length)}</div> : null}
                  </div>
                </li>)
            })}
          </ol>
        </Section>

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
