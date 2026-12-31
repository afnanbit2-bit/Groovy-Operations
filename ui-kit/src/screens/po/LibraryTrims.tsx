import { useSyncExternalStore } from 'react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { ToggleButton } from '@/components/ui/toggle-button'
import { StatusChip } from '@/components/StatusChip'
import { moreSay, trimsView, words } from '@/logic/library-trims.js'
import { Editor, Note, Pic, type EditorActions, type Item, type Open } from './trims/Editor'

// Product Library, the Trims tab: a VIEW. js/product-library-trims.js makes the model (_pltKitVm) and keeps every rule, check and save of today's tab.
// The search box, the tabs and Refresh stay today's (the page around it). Only the Trims tab is drawn here.
type Base = { id: string; code: string; name: string; sub: string; img: string; text: string; use: string[]; sized: boolean; say: string; n: number; other: string; href: string }
type Vm = {
  base: Base[]; names: Record<string, string>; sub: Record<string, string>; q: string; show: string; item: string; shown: number; page: number; itErr: boolean; items: Item[]; open: Open | null
}
type Actions = EditorActions & { show: (v: string) => void; item: (c: string) => void; pick: (c: string) => void; more: () => void }
const SHOWS: [string, string][] = [['', 'All products'], ['no', 'No trims yet'], ['size', 'Trims by size']]
const TALL = 'h-10 pointer-coarse:h-12'
const ANY = '__any'

function Row({ r }: { r: Base }) {
  const has = r.use.length > 0
  return (
    <li className="border-b last:border-b-0">
      <a href={r.href} data-testid="trims-row" data-id={r.id} className="grid grid-cols-[56px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 p-3 outline-none hover:bg-muted/60 sm:grid-cols-[56px_minmax(0,1fr)_auto] focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring">
        <Pic src={r.img} />
        <span className="min-w-0">
          <span className="block font-medium">{r.name}</span>
          <span className="block text-sm text-muted-foreground">{r.sub}</span>
          {has ? <span className="mt-1 block text-sm text-muted-foreground [overflow-wrap:anywhere]">{r.say}</span> : null}
        </span>
        <span className="col-span-2 flex flex-wrap items-center gap-1.5 sm:col-span-1 sm:shrink-0">
          {has ? <><StatusChip tone="cleared" label={words(r.n, 'trim')} />{r.sized ? <Badge variant="outline">By size</Badge> : null}</>
            : r.other ? <StatusChip tone="pending" label={`Saved for "${r.other}"`} /> : <StatusChip tone="uncleared" label="No trims yet" />}
          <span aria-hidden className="hidden rounded-md border px-3 py-1.5 text-sm font-medium sm:block">{has ? 'Edit trims' : r.other ? 'Look' : 'Add trims'}</span>
        </span>
      </a>
    </li>
  )
}

export default function LibraryTrims({ store, actions: a }: { store: { get: () => Vm; subscribe: (f: () => void) => () => void }; actions: Actions }) {
  const s = useSyncExternalStore(store.subscribe, store.get)
  const v = trimsView(s), o = s.open
  const itemName = s.item ? s.names[s.item] || s.item : ''
  return (
    <div data-testid="kit-library-trims" className="@container flex flex-col gap-4 pb-32">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 @[900px]:grid-cols-[minmax(0,1fr)_280px]">
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-col gap-2 @[560px]:flex-row @[560px]:flex-wrap @[560px]:items-center">
            <div role="group" aria-label="Which products" className="flex flex-wrap gap-1.5">
              {SHOWS.map(([k, l]) => <ToggleButton key={k} pressed={s.show === k} className={TALL} onClick={() => a.show(k)}>{l}</ToggleButton>)}
            </div>
            <Select value={s.item || ANY} onValueChange={x => a.item(!x || x === ANY ? '' : String(x))} items={[{ value: ANY, label: 'Any trim item' }, ...v.items.map(i => ({ value: i.c, label: `${i.name} (${i.n.toLocaleString('en-US')})` }))]}>
              <SelectTrigger aria-label="Trim item" className={`${TALL} w-full @[560px]:w-56`}><SelectValue>{itemName ? itemName : 'Any trim item'}</SelectValue></SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>Any trim item</SelectItem>
                {v.items.map(i => <SelectItem key={i.c} value={i.c}>{i.name} ({i.n.toLocaleString('en-US')})</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <p className="text-sm text-muted-foreground" role="status" data-testid="trims-count">{v.count}</p>
          {v.rows.length ? (
            <>
              <Card className="gap-0 p-0"><ol aria-label="Products">{v.rows.map(r => <Row key={r.id} r={r as Base} />)}</ol></Card>
              {v.left ? <div className="flex flex-wrap items-center gap-3"><Button variant="outline" className={TALL} onClick={() => a.more()}>{moreSay(v.left, s.page)}</Button><span className="text-sm text-muted-foreground">{s.shown} of {v.total.toLocaleString('en-US')}</span></div> : null}
            </>
          ) : <Card className="p-8 text-center text-sm text-muted-foreground">No product matches.</Card>}
        </div>

        <Card aria-label="Trim items" data-testid="trims-items" className="h-fit gap-2 p-4 text-sm">
          <h2 className="font-semibold">Trim items</h2>
          <p className="text-muted-foreground">Press one to see its products.</p>
          {s.itErr ? <Note tone="bad" live="alert"><span>How many are in the Store could not be loaded.</span><Button variant="link" className="h-auto min-h-8! px-0 text-current underline" onClick={() => a.items()}>Try again</Button></Note> : null}
          {v.items.length ? (
            <ul className="flex flex-col gap-1">
              {v.items.map(i => (
                <li key={i.c}>
                  <Button type="button" variant="ghost" aria-pressed={i.on} onClick={() => a.pick(i.c)} className={`h-auto min-h-10 w-full flex-col items-stretch gap-0.5 px-2 py-1.5 text-left font-normal whitespace-normal ${i.on ? 'bg-muted' : ''}`}>
                    <span className="flex items-baseline justify-between gap-2"><b className="min-w-0 font-medium [overflow-wrap:anywhere]">{i.name}</b><span className="shrink-0 text-muted-foreground">{words(i.n, 'product')}</span></span>
                    <small className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{i.c}{s.sub[i.c] ? s.sub[i.c].slice(i.c.length) : ''}</small>
                  </Button>
                </li>
              ))}
            </ul>
          ) : <p className="text-muted-foreground">None is used yet.</p>}
        </Card>
      </div>

      <Sheet open={!!o} onOpenChange={x => { if (!x) a.close() }}>
        <SheetContent side="right" className="gap-0 overflow-hidden p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
          {o ? (
            <>
              <SheetHeader className="border-b p-4 text-left">
                <div className="flex items-center gap-3">
                  <Pic src={o.img} />
                  <div className="min-w-0"><SheetTitle className="[overflow-wrap:anywhere]">{o.none ? 'Trims' : o.name}</SheetTitle><SheetDescription>{o.none ? o.id : `${o.code} · ${o.sizesSay}`}</SheetDescription></div>
                </div>
              </SheetHeader>
              {o.none ? <div className="flex flex-col gap-3 p-4"><p className="text-sm">{o.none}</p><Button variant="outline" className={`${TALL} self-start`} onClick={() => a.close()}>See all products</Button></div>
                : <Editor key={o.key} o={o} items={s.items} itErr={s.itErr} a={a} />}
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  )
}
