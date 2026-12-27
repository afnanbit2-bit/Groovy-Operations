import { useEffect, useState } from 'react'
import { CheckCircle2, Circle, Clock, PauseIcon, PlayIcon } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Face, Garment, Tile } from './art'
import { CARDS, ORDERS, nm, type Photo, type Tone, type Voice } from './data'

// Green = cleared, yellow = pending, grey = not started. An icon and a word every time, never colour alone. No red.
const TONES: Record<Tone, { Icon: typeof Clock; cls: string }> = {
  cleared: { Icon: CheckCircle2, cls: 'bg-success-soft text-success-soft-foreground' },
  pending: { Icon: Clock, cls: 'bg-warning-soft text-warning-soft-foreground' },
  idle: { Icon: Circle, cls: 'bg-muted text-muted-foreground' },
}
export function HubPill({ tone, word }: { tone: Tone; word: string }) {
  const { Icon, cls } = TONES[tone]
  return <span data-status={tone} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${cls}`}><Icon aria-hidden className="size-3" />{word}</span>
}

export function VoiceNote({ id, v }: { id: string; v: Voice }) {
  const [p, setP] = useState(0); const [on, setOn] = useState(false); const [tr, setTr] = useState(false)
  useEffect(() => {
    if (!on) return
    const total = Math.min(v.secs, 6) * 1000; const t0 = Date.now() - p * total
    const i = setInterval(() => { const x = (Date.now() - t0) / total; if (x >= 1) { setP(0); setOn(false); clearInterval(i) } else setP(x) }, 80)
    return () => clearInterval(i)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on])
  const bars = 26; let n = 7; for (const ch of id) n = (n * 31 + ch.charCodeAt(0)) % 997
  return (
    <div className="flex w-full min-w-[13rem] flex-col gap-1">
      <div className="flex items-center gap-2.5">
        <button type="button" aria-label={on ? 'Pause voice note' : 'Play voice note'} onClick={() => setOn((x) => !x)} className="grid size-9 shrink-0 place-items-center rounded-full bg-foreground text-background focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">{on ? <PauseIcon className="size-4" /> : <PlayIcon className="size-4" />}</button>
        <div className="flex h-8 min-w-0 flex-1 items-center gap-[2px] overflow-hidden" aria-hidden>{Array.from({ length: bars }, (_, i) => <i key={i} className={`w-[3px] shrink-0 rounded-full ${i / bars < p ? 'bg-foreground' : 'bg-foreground/30'}`} style={{ height: 6 + ((n * (i + 3) * 7) % 20) }} />)}</div>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{on ? `0:${String(Math.round(p * v.secs)).padStart(2, '0')}` : v.len}</span>
      </div>
      <button type="button" onClick={() => setTr((x) => !x)} className="w-fit text-xs font-medium text-brand-text hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">{tr ? 'Hide transcript' : 'Show transcript'}</button>
      {tr ? <p className="text-xs leading-relaxed text-muted-foreground">Draft transcript: {v.tr}</p> : null}
    </div>
  )
}

export function PhotoGrid({ ph }: { ph: Photo[] }) {
  const [open, setOpen] = useState<Photo | null>(null)
  return (
    <>
      <div className={`grid gap-1 ${ph.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {ph.map((p, i) => (
          <button key={i} type="button" onClick={() => setOpen(p)} className={`relative overflow-hidden rounded-lg focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none ${ph.length > 1 ? 'aspect-square' : 'aspect-[4/3] w-60 max-w-full'}`} aria-label="Open photo (placeholder art)">
            <Garment kind={p.kind} tone={p.tone} size={240} className="size-full rounded-none!" />
            {p.ring ? <span className="hub-ring absolute start-[38%] top-[18%] size-10 rounded-full border-[3px] border-brand" /> : null}
          </button>))}
      </div>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-w-md"><DialogHeader><DialogTitle>Photo</DialogTitle><DialogDescription>Placeholder art. Real photos come from the phone camera.</DialogDescription></DialogHeader>
          {open ? <Garment kind={open.kind} tone={open.tone} size={400} className="aspect-square w-full" /> : null}</DialogContent>
      </Dialog>
    </>
  )
}

export function OrderPrev({ id }: { id: string }) {
  const o = ORDERS[id]
  if (!o) return null
  return (
    <div role="group" aria-label={`Order ${o.id}`} className="flex w-full min-w-[13rem] items-center gap-2.5 rounded-lg bg-background/80 p-2 ring-1 ring-foreground/10">
      <Tile id={o.id} size={44} />
      <span className="min-w-0 flex-1"><span className="block text-[11px] text-muted-foreground">Order</span><span className="block text-sm font-medium">#{o.id} <span className="font-normal text-muted-foreground">{o.kind}</span></span><span className="block truncate text-xs">{o.items}</span></span>
      <span className="shrink-0 max-sm:hidden"><HubPill tone={o.tone} word={o.word} /></span>
    </div>
  )
}

export function CardPrev({ id }: { id: string }) {
  const c = CARDS[id]
  if (!c) return null
  return (
    <div role="group" aria-label={`Card ${c.t}`} className="flex w-full min-w-[13rem] flex-col gap-1.5 rounded-lg bg-background/80 p-2.5 ring-1 ring-foreground/10">
      <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] text-muted-foreground"><span>Card · {c.src}</span><HubPill tone={c.tone} word={c.word} /></span>
      <span className="text-sm font-medium leading-snug">{c.t}</span>
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Face k={c.who} size={18} />{nm(c.who)} · {c.ref}</span>
    </div>
  )
}
