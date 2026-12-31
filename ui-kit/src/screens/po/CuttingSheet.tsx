import { useSyncExternalStore } from 'react'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Notices, Note, ReadOnly, TALL, TopBar, type Base, type Common } from '@/screens/po/cutting-parts'

// The PO page of the cutting floor: the sheet exactly as it prints (the print engine's own drawing, put into #pov-paper by js/po-sheet.js _povDraw), the line about the last print, the managers'
// marks (today's own part, put into #pcu-marks) and the way into the entry. A VIEW: js/po-entry.js makes the model (_pcuKitVm, view 'sheet') and every press is one of its actions.
type Vm = Base & {
  sheet: boolean; paperKey: string; drawn: boolean; printed: string; phone: string; work: { text: string; known: boolean; btn: string } | null; plain: { text: string; info: [string, string][] } | null
}
type Actions = Common & { work: () => void } & Record<string, (...x: never[]) => unknown>

export default function CuttingSheet({ store, actions: a }: { store: { get: () => Vm; subscribe: (f: () => void) => () => void }; actions: Actions }) {
  const s = useSyncExternalStore(store.subscribe, store.get)
  if (!s) return null
  return (
    <div data-testid="kit-cutting-sheet" className="flex min-h-[calc(100dvh-52px)] flex-col gap-4 p-3 pb-32 sm:p-4 sm:pb-24">
      <TopBar b={s.bar} a={a} />
      <Notices list={s.notices} a={a} />
      <ReadOnly s={s} a={a} />
      {s.phone && !s.ro ? <Note tone="plain" live="status"><span>{s.phone}</span></Note> : null}
      {s.printed ? <p className="rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">{s.printed}</p> : null}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        {s.sheet ? (
          <Card className="items-center gap-2 overflow-auto p-3">
            {s.drawn ? null : <p className="text-sm text-muted-foreground">{a.say('pov.drawing')}</p>}
            <div id="pov-paper" data-key={s.paperKey} className="w-full max-w-3xl [&_svg]:h-auto [&_svg]:max-w-full" />
          </Card>
        ) : s.plain ? (
          <Card className="gap-3 p-4 text-sm">
            <p>{s.plain.text}</p>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4">{s.plain.info.map(([k, v]) => <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="font-medium [overflow-wrap:anywhere]">{v}</dd></div>)}</dl>
          </Card>
        ) : null}
        <div className="flex flex-col gap-3">
          {s.work ? <Note tone={s.work.known ? 'plain' : 'warn'}><span>{s.work.text}</span><Button id="pov-work" variant="outline" className={TALL} onClick={a.work}>{s.work.btn}</Button></Note> : null}
          <div id="pcu-marks" className="empty:hidden" />
        </div>
      </div>
    </div>
  )
}
