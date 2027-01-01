import { useMemo, useState, type ReactNode } from 'react'
import { CircleAlert, Plus, Trash2, TriangleAlert } from 'lucide-react'
import { SaveButton } from '@/components/SaveButton'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { ToggleButton } from '@/components/ui/toggle-button'
import { useSave } from '@/lib/use-save'
import { cn } from '@/lib/utils'
import { newLine, setItem, toDraft } from '@/logic/library-trims.js'

// Product Library, Trims: the editor beside the list (a side sheet): a VIEW. js/product-library-trims.js makes the model (_pltKitOpen) and keeps today's draft, checks and save.
export type SizeBox = { item: string; code: string; name: string; qty: string; price: string }
export type Line = {
  i?: number; x?: object; hasQ?: boolean; hasP?: boolean; q0?: string; p0?: string; item: string; code: string; name: string; qty: string; price: string; zs?: string[]; by: null | Record<string, SizeBox>
}
export type Item = { code: string; name: string; stock: string }
export type Open = {
  id: string; key: string; none?: string; code: string; name: string; img: string; sizes: string[]; sizesSay: string; one: boolean; stop: string; cap: boolean; other: string; more: boolean
  lines: Line[]; cost: string; notSaved: boolean; canSave: boolean; busy: boolean; drBad: boolean; err: string; wrong: string
  clash: { who: string; label: string; theirs: string; mine: string }[]; scope: { n: number; one: boolean; colour: string; text: string } | null
  log: { kind: 'new' | 'approved' | 'change'; lead: string; from: string; to: string; who: string; when: string }[]
}
export type EditorActions = {
  edit: (list: object[]) => void; save: () => Promise<void>; undo: () => void; mine: (i: number) => void; theirs: (i: number) => void; scope: (one: boolean) => void; own: () => void; items: () => void; price: (code: string) => number; close: () => void
}

const TALL = 'h-10 pointer-coarse:h-12'
export function Note({ tone, children, live }: { tone: 'warn' | 'bad' | 'plain'; children: ReactNode; live?: 'status' | 'alert' }) {
  const Icon = tone === 'warn' ? TriangleAlert : CircleAlert
  return (
    <Alert role={live} className={cn('border-transparent', tone === 'warn' ? 'bg-warning-soft text-warning-soft-foreground' : tone === 'bad' ? 'bg-destructive-soft text-destructive-soft-foreground' : 'bg-muted text-foreground')}>
      <Icon aria-hidden /><AlertDescription className="flex flex-wrap items-center gap-x-3 text-current">{children}</AlertDescription>
    </Alert>
  )
}
const linkBtn = 'h-auto min-h-8! px-0 text-left whitespace-normal text-current underline pointer-coarse:min-h-10!'
export const Pic = ({ src }: { src: string }) => <span className="block size-14 shrink-0 overflow-hidden rounded-lg bg-muted">{src ? <img src={src} alt="" decoding="async" className="size-full object-cover" /> : null}</span>

export function Editor({ o, items, itErr, a }: { o: Open; items: Item[]; itErr: boolean; a: EditorActions }) {
  const [lines, setLines] = useState<Line[]>(o.lines)
  const sv = useSave(() => a.save())
  const by = useMemo(() => new Map(items.map(i => [i.code, i])), [items])
  const push = (next: Line[]) => { setLines(next); a.edit(toDraft(next)) }
  const set = (i: number, f: (l: Line) => Line) => push(lines.map((l, j) => (j === i ? f(l) : l)))
  const stop = !!o.stop
  const stock = (code: string) => (by.has(code) ? by.get(code)!.stock : '')
  const gone = (code: string) => !!code && items.length > 0 && !by.has(code)
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <datalist id="plt-items">{items.map(i => <option key={i.code} value={i.name && i.name !== i.code ? i.code + ' ' + i.name : i.code} />)}</datalist>
      <div className="flex flex-col gap-4 p-4 pb-24">
        {o.other ? <Note tone="warn"><span>These trims were saved for "{o.other}", which uses the same code.</span>{stop ? null : <Button variant="link" className={linkBtn} onClick={() => a.own()}>They are right for this product</Button>}</Note> : null}
        {o.more ? <Note tone="plain"><span>Several trim lists are saved under {o.code}. The Store uses this one, so this is the one you change.</span></Note> : null}
        {stop && !lines.length ? <p className="text-sm text-muted-foreground">{o.stop}</p> : (
          <>
            {lines.length ? (
              <ul className="flex flex-col gap-3">
                {lines.map((l, i) => {
                  const n = l.name || l.code || 'trim ' + (i + 1), zs = [...new Set([...(l.zs && l.zs.length ? l.zs : o.sizes), ...Object.keys(l.by || {})])]
                  return (
                    <li key={i}>
                      <Card className="gap-3 p-3">
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_88px_104px]">
                          <div className="col-span-2 flex min-w-0 flex-col gap-1.5 sm:col-span-1">
                            <Label htmlFor={`plt-i-${i}`}>Store item</Label>
                            <Input id={`plt-i-${i}`} list="plt-items" disabled={stop} value={l.item} maxLength={120} autoComplete="off" placeholder="Code or name" aria-label={`Store item, line ${i + 1}`} className={TALL}
                              onChange={e => set(i, x => ({ ...x, ...setItem(x, e.target.value, items, a.price) }))} />
                          </div>
                          <div className="flex min-w-0 flex-col gap-1.5">
                            <Label htmlFor={`plt-q-${i}`}>For one piece</Label>
                            <Input id={`plt-q-${i}`} inputMode="decimal" disabled={stop} value={l.qty} maxLength={120} autoComplete="off" aria-label={`${n} for one piece`} className={TALL} onChange={e => set(i, x => ({ ...x, qty: e.target.value }))} />
                          </div>
                          <div className="flex min-w-0 flex-col gap-1.5">
                            <Label htmlFor={`plt-p-${i}`}>Price of one, Rs</Label>
                            <Input id={`plt-p-${i}`} inputMode="decimal" disabled={stop} value={l.price} maxLength={120} autoComplete="off" aria-label={`Price of one ${n}`} className={TALL} onChange={e => set(i, x => ({ ...x, price: e.target.value }))} />
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                          {stop || o.one ? null : (
                            <span className="flex items-center gap-2"><Switch id={`plt-s-${i}`} checked={!!l.by} onCheckedChange={v => set(i, x => ({ ...x, by: v ? {} : null }))} aria-label={`${n}: trims by size`} /><Label htmlFor={`plt-s-${i}`}>Trims by size</Label></span>
                          )}
                          {stop ? null : <Button variant="outline" aria-label={`Remove ${n}`} className={TALL} onClick={() => push(lines.filter((_, j) => j !== i))}><Trash2 aria-hidden />Remove</Button>}
                          <span className={cn('text-sm', gone(l.code) ? 'font-medium text-destructive-soft-foreground' : 'text-muted-foreground')}>{gone(l.code) ? 'This item is not in the Store any more.' : stock(l.code)}</span>
                        </div>
                        {l.by ? (
                          <div className="flex flex-col gap-2">
                            <p className="text-sm text-muted-foreground">Fill only the sizes that differ. 0 means that size does not use it.</p>
                            <ul className="flex flex-col gap-2">
                              {zs.map(z => {
                                const s = l.by![z] || { item: '', code: '', name: '', qty: '', price: '' }, own = !!s.code
                                const put = (f: (x: SizeBox) => SizeBox) => set(i, x => ({ ...x, by: { ...(x.by || {}), [z]: f(x.by?.[z] || { item: '', code: '', name: '', qty: '', price: '' }) } }))
                                return (
                                  <li key={z} className={cn('grid grid-cols-[48px_minmax(0,1fr)_72px] items-start gap-2 rounded-lg p-2', own || s.qty !== '' ? 'bg-muted/60' : '')}>
                                    <span className="pt-2.5 text-sm font-medium">{z}{o.sizes.includes(z) ? null : <small className="block text-xs font-normal text-muted-foreground">Not made now</small>}</span>
                                    <div className="flex min-w-0 flex-col gap-1.5">
                                      <Input list="plt-items" disabled={stop} value={s.item} maxLength={120} autoComplete="off" placeholder={l.item || 'Same item'} aria-label={`${n}, size ${z}: store item`} className={TALL}
                                        onChange={e => put(x => ({ ...x, ...setItem(x, e.target.value, items, a.price) }))} />
                                      {own ? <Input inputMode="decimal" disabled={stop} value={s.price} autoComplete="off" placeholder="Price of one, Rs" aria-label={`${s.name || n}: price of one`} className={TALL} onChange={e => put(x => ({ ...x, price: e.target.value }))} /> : null}
                                    </div>
                                    <Input inputMode="decimal" disabled={stop} value={s.qty} autoComplete="off" placeholder={l.qty} aria-label={`${n}, size ${z}: for one piece`} className={TALL} onChange={e => put(x => ({ ...x, qty: e.target.value }))} />
                                  </li>
                                )
                              })}
                            </ul>
                          </div>
                        ) : null}
                      </Card>
                    </li>
                  )
                })}
              </ul>
            ) : <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">{o.cap ? 'A cap needs no trims.' : 'No trims yet.'}</p>}
            {itErr ? <Note tone="bad" live="alert"><span>The items of the Store could not be loaded.</span><Button variant="link" className={linkBtn} onClick={() => a.items()}>Try again</Button></Note> : null}
            <div className="flex flex-wrap items-center gap-3">
              {stop ? null : <Button variant="outline" className={TALL} onClick={() => push([...lines, newLine()])}><Plus aria-hidden />Add a trim</Button>}
              {o.cost ? <span className="text-sm text-muted-foreground">Trims for one piece: Rs {o.cost}</span> : null}
            </div>
          </>
        )}
        <p className="text-sm text-muted-foreground">A change applies from the next PO. Trims need no approval.</p>

        {o.scope ? (
          <div className="flex flex-col gap-1.5">
            <div role="group" aria-label="Which colours" className="flex flex-wrap gap-1.5">
              <ToggleButton pressed={!o.scope.one} className={TALL} onClick={() => a.scope(false)}>All {o.scope.n} colours</ToggleButton>
              <ToggleButton pressed={o.scope.one} className={TALL} onClick={() => a.scope(true)}>Only {o.scope.colour}</ToggleButton>
            </div>
            {o.scope.text ? <p className="text-sm text-muted-foreground">{o.scope.text}</p> : null}
          </div>
        ) : null}

        {o.clash.map((c, i) => (
          <Note key={i} tone="bad" live="alert">
            <span className="flex flex-col gap-1"><b>{c.who} changed "{c.label}" while you were editing. Nothing was saved.</b><span>Saved now: {c.theirs}. Yours: {c.mine}.</span></span>
            <span className="flex flex-wrap gap-2"><Button variant="outline" className={TALL} onClick={() => a.mine(i)}>Use mine</Button><Button variant="outline" className={TALL} onClick={() => a.theirs(i)}>Keep the saved one</Button></span>
          </Note>
        ))}
        {o.drBad ? <Note tone="warn"><b>This device could not keep your changes. Save before you leave.</b></Note> : null}

        <section aria-label="Changes to the trims" className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Changes to the trims</h3>
          {o.log.length ? (
            <ul className="flex flex-col divide-y rounded-lg border">
              {o.log.map((l, i) => (
                <li key={i} className="flex flex-col gap-0.5 p-3 text-sm">
                  <span>{l.kind === 'new' ? 'Added to the product list' : l.kind === 'approved' ? l.to : <>{l.lead}: {l.from} <i>to</i> <b className="font-semibold">{l.to}</b></>}</span>
                  <small className="text-muted-foreground">{l.who}, {l.when}</small>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">Nothing was changed here yet.</p>}
        </section>
      </div>
      {stop ? null : (
        <div className="sticky bottom-0 mt-auto flex flex-col gap-2 border-t bg-popover p-4">
          {o.err || o.wrong ? <div className="max-h-28 overflow-y-auto"><Note tone="bad" live="alert"><span>{o.err || <b>{o.wrong}</b>}</span></Note></div> : null}
          <div className="flex flex-wrap items-center gap-3">
            <SaveButton state={o.busy && sv.state === 'idle' ? 'saving' : sv.state} error="" disabled={!o.canSave} onClick={() => void sv.run()}>Save trims</SaveButton>
            <Button variant="outline" disabled={!o.notSaved} className={TALL} onClick={() => a.undo()}>Undo</Button>
            <span className="text-sm text-muted-foreground" role="status">{o.notSaved ? 'Not saved yet: trims. They apply from the next PO.' : 'Nothing is changed.'}</span>
          </div>
        </div>
      )}
    </div>
  )
}
