import { useSyncExternalStore } from 'react'
import { RefreshCw, Search } from 'lucide-react'
import { StatusChip } from '@/components/StatusChip'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { rowTone } from '@/logic/cutting.js'
import { Note, TALL } from '@/screens/po/cutting-parts'

// The cutting list of Production Ops (Kashif's first screen): a VIEW. js/ph-mod-cutting.js makes the model (_pcuListVm) with today's phkLists and rules; a press opens a PO
// (phkOpen), reads the list again (phkRefresh) or goes through the scan box (phkGo). The ids are the ones of today's page.
type Row = {
  id: string; img: string; name: string; meta: string; pcs: number; pcsText: string; draft: string; urgent: string; high: string; jobs: string[]; live: boolean; late: boolean; started: boolean
  state: string; typed: string; hold: string; btn: { text: string; primary: boolean; view: string }; noView: string
}
type Part = { title: string; rows: Row[]; none: string; older?: string }
type Vm = {
  q: string; busy: boolean; refresh: string; ph: string; msg: { text: string; old: string; open: string } | null; wait: { text: string; bad: boolean } | null; todo: Part; cut: Part
}
type Actions = {
  open: (id: string, view: string) => void; scanInput: (el: HTMLInputElement) => void; scanKey: (ev: unknown, el: HTMLInputElement) => void; scanBlur: () => void
  refresh: () => void; older: () => void; openOld: (id: string) => void
}

function Item({ r, a }: { r: Row; a: Actions }) {
  const tone = rowTone({ live: r.live, late: r.late })
  return (
    <li className="flex flex-wrap items-center gap-3 border-b border-border p-3 last:border-b-0" data-po={r.id}>
      <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-xs text-muted-foreground">{r.img ? <img src={r.img} alt="" loading="lazy" className="size-full object-cover" /> : null}</span>
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="link" className="h-auto min-h-8! px-0 text-base font-semibold text-foreground underline" onClick={() => a.open(r.id, r.noView)}>{r.id}</Button>
          {r.draft ? <Badge variant="secondary" className="h-auto py-1">{r.draft}</Badge> : null}
          {r.urgent ? <StatusChip tone="uncleared" label={r.urgent} /> : r.high ? <StatusChip tone="pending" label={r.high} /> : null}
        </div>
        <div className="text-sm [overflow-wrap:anywhere]"><b className="font-medium">{r.name}</b> <span className="text-muted-foreground">{r.meta}</span></div>
        <div className="text-sm text-muted-foreground"><b className="font-medium text-foreground">{r.pcs}</b> {r.pcsText}{r.jobs.length ? ' · ' + r.jobs.join(', ') : ''}</div>
      </div>
      <div className="flex flex-col items-start gap-1">
        <StatusChip tone={tone} label={r.state} />
        {r.typed ? <span className="text-xs text-muted-foreground">{r.typed}</span> : null}
        {r.hold ? <StatusChip tone="pending" label={r.hold} /> : null}
      </div>
      <Button variant={r.btn.primary ? 'default' : 'outline'} className={TALL} onClick={() => a.open(r.id, r.btn.view)}>{r.btn.text}</Button>
    </li>
  )
}
function Section({ p, a, id }: { p: Part; a: Actions; id: string }) {
  return (
    <section id={id} className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">{p.title}</h2>
      <Card className="gap-0 p-0">
        {p.rows.length ? <ul>{p.rows.map(r => <Item key={r.id} r={r} a={a} />)}</ul> : <p className="p-6 text-center text-muted-foreground">{p.none}</p>}
      </Card>
      {p.older ? <Button variant="outline" className={TALL + ' w-fit'} onClick={a.older}>{p.older}</Button> : null}
    </section>
  )
}

export default function CuttingList({ store, actions: a }: { store: { get: () => Vm; subscribe: (f: () => void) => () => void }; actions: Actions }) {
  const s = useSyncExternalStore(store.subscribe, store.get)
  if (!s) return null
  return (
    <div data-testid="kit-cutting-list" className="flex min-h-[calc(100dvh-52px)] flex-col gap-4 p-3 pb-32 sm:p-4 sm:pb-24">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-60">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input id="phk-scan" type="text" autoComplete="off" value={s.q} placeholder={s.ph} aria-label={s.ph} className="h-12 pl-9 text-base"
            onChange={e => a.scanInput(e.currentTarget)} onKeyDown={e => a.scanKey(e, e.currentTarget)} onBlur={a.scanBlur} />
        </div>
        <Button id="phk-refresh" variant="outline" className="h-12" disabled={s.busy} onClick={a.refresh}><RefreshCw aria-hidden className={s.busy ? 'animate-spin' : ''} />{s.refresh}</Button>
      </div>
      <div id="phk-said" role="status" className="flex flex-col gap-2 empty:hidden">
        {s.msg ? <Note tone="warn"><span>{s.msg.text}</span>{s.msg.old ? <Button variant="outline" className={TALL} onClick={() => a.openOld(s.msg!.old)}>{s.msg.open}</Button> : null}</Note> : null}
        <div id="pcu-note" className="empty:hidden" />
      </div>
      {s.wait ? <Note tone={s.wait.bad ? 'bad' : 'plain'} live="status"><span>{s.wait.text}</span></Note> : (
        <>
          <Section id="phk-todo" p={s.todo} a={a} />
          <Section id="phk-cut" p={s.cut} a={a} />
        </>
      )}
    </div>
  )
}
