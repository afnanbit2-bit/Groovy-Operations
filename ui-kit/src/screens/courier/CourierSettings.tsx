import { useEffect, useRef, useState } from 'react'
import { Eye, PencilLine, Plus } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleButton } from '@/components/ui/toggle-button'
import { num } from '@/logic/courier.js'
import { barWidth, filterSetRows, settingsActions } from '@/logic/courier-more.js'
import { ActionCard, Empty, Facts, HowCounted, SearchBox, Section, usePhone } from '@/screens/courier/parts/blocks'

// Courier Settings: the brand and courier rows Record Day offers. VIEW ONLY: each change opens today's Settings form, which owns the save and its guards.
type Row = { id: string; list: string; pos: number; brand: string; courier: string; active: boolean; used: number | null; last: string }
type Vm = { canEdit: boolean; readError: string; notices: string[]; dirty: boolean; skipped: string[]; dispatched: Row[]; returns: Row[]; usageDays: number | null; renames: { kind: string; from: string; to: string }[]; builtIn: boolean; savedText: string; extras: boolean }
type Actions = { openForm: (rowId?: string) => void; addRow: (list: string, afterId?: string) => void; mountExtras: (h: HTMLElement) => void; unmountExtras: (h: HTMLElement) => void }
const LISTS = [['dispatched', 'Dispatched rows'], ['returns', 'Returns rows']] as const

function Extras({ a }: { a: Actions }) {   // the Bridge card's place: window.brgRenderBridgeCard(host) fills it
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { const h = ref.current; if (!h) return; a.mountExtras(h); return () => { a.unmountExtras(h) } }, [a])
  return <div id="kit-courier-settings-extras" ref={ref} />
}

export default function CourierSettings({ vm, actions: a }: { vm: Vm; actions: Actions }) {
  const [q, setQ] = useState('')
  const [view, setView] = useState('all')
  const [row, setRow] = useState<Row | null>(null)
  const phone = usePhone()
  const views = [['all', 'All'], ['active', 'Active'], ['archived', 'Archived'], ...(vm.usageDays ? [['unused', 'Never used']] : [])]
  const maxUsed = Math.max(0, ...vm.dispatched.concat(vm.returns).map(r => r.used || 0))
  return (
    <div data-testid="kit-courier-settings" className="flex flex-col gap-4 pb-32 text-foreground sm:pb-24">
      <p className="text-[15px] text-muted-foreground">The brand and courier rows that Record Day offers.{vm.savedText ? ' ' + vm.savedText + '.' : vm.builtIn ? ' These are the built-in rows.' : ''}</p>
      <Alert><Eye aria-hidden /><AlertTitle>{vm.canEdit ? 'You can look here. Changes are made on today\'s form.' : 'Look only'}</AlertTitle>
        <AlertDescription className="flex flex-col items-start gap-3 text-[15px]">{vm.canEdit ? 'Adding, renaming, moving, archiving and deleting open the form you know, with its own Save.' : 'This login can see the rows but not change them.'}
          {vm.canEdit ? <Button className="h-11 sm:h-10" data-testid="open-form" onClick={() => a.openForm()}><PencilLine aria-hidden />Open today's Settings form</Button> : null}</AlertDescription></Alert>
      <ActionCard items={settingsActions(vm)} onShow={vm.canEdit ? () => a.openForm() : undefined} showLabel={() => 'Open the form'} help="Saved rows that are damaged or could not be read, renames that were not merged, and changes waiting on today's form." />
      <div className="flex flex-col gap-3">
        <SearchBox id="set-q" label="Brand or courier" value={q} onChange={setQ} />
        <div className="flex flex-wrap gap-2" role="group" aria-label="Rows shown">{views.map(([k, l]) => <ToggleButton key={k} className="h-11 sm:h-10" pressed={view === k} data-view={k} onClick={() => setView(k)}>{l}</ToggleButton>)}</div>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {LISTS.map(([k, title]) => {
          const all = vm[k], list = filterSetRows(all, { q, view }) as Row[], act = all.filter(r => r.active)
          return (
            <Section key={k} testid={'list-' + k} title={title} sub={num(act.length) + ' active' + (all.length > act.length ? ', ' + num(all.length - act.length) + ' archived' : '')}>
              {!list.length ? <Empty title="No rows match." /> : phone ? (
                <ul className="flex flex-col gap-2">{list.map(r => (
                  <li key={r.id}><button type="button" data-testid="set-row" className="flex w-full flex-col gap-2 rounded-xl border p-3 text-left text-[15px]" onClick={() => setRow(r)}>
                    <span className="flex items-start justify-between gap-2"><b className="min-w-0 font-semibold [overflow-wrap:anywhere]">{r.brand} · {r.courier}</b>{r.active ? null : <Badge variant="outline">Archived</Badge>}</span>
                    {vm.usageDays ? <Used r={r} max={maxUsed} /> : null}
                  </button></li>))}</ul>
              ) : (
                <Table>
                  <TableHeader><TableRow><TableHead>Brand</TableHead><TableHead>Courier</TableHead>{vm.usageDays ? <TableHead>Used</TableHead> : null}</TableRow></TableHeader>
                  <TableBody>{list.map(r => (
                    <TableRow key={r.id} data-testid="set-row" className="text-[15px]"><TableCell className="whitespace-normal"><Button variant="link" className="h-auto min-h-11 px-0 text-left text-[15px] whitespace-normal" onClick={() => setRow(r)}>{r.brand}</Button>{r.active ? null : <Badge variant="outline" className="ml-2">Archived</Badge>}</TableCell><TableCell>{r.courier}</TableCell>{vm.usageDays ? <TableCell className="w-40"><Used r={r} max={maxUsed} /></TableCell> : null}</TableRow>))}</TableBody>
                </Table>
              )}
              {vm.canEdit ? <Button variant="outline" className="h-11 sm:h-10 self-start" data-testid={'add-' + k} onClick={() => a.addRow(k)}><Plus aria-hidden />Add row</Button> : null}
              <div className="flex flex-col gap-2 border-t pt-3"><h3 className="text-[15px] font-medium">Record Day preview</h3>
                <ol className="list-decimal pl-6 text-[15px] text-muted-foreground" data-testid={'preview-' + k}>{act.map(r => <li key={r.id}>{r.brand} · {r.courier}</li>)}</ol></div>
            </Section>
          )
        })}
      </div>
      <HowCounted title="What renaming, archiving and deleting do">
        <p>Renaming keeps history together: Analytics shows the old and the new name as one. Saved days, the Log, the PDF and WhatsApp keep the name that was recorded.</p>
        <p>Archiving or deleting a row changes new and edited days only. No saved day is rewritten.</p>
        {vm.usageDays ? <p>Used = days with at least one shipment on that row, out of the {num(vm.usageDays)} recorded days this page has read. Old names count for the new one.</p> : null}
        {vm.renames.length ? <div><p>Renames on record:</p><ul className="list-disc pl-6" data-testid="renames">{vm.renames.map(x => <li key={x.kind + x.from}>{x.kind === 'brand' ? 'Brand' : 'Courier'} {x.from} is now {x.to}</li>)}</ul></div> : null}
      </HowCounted>
      {vm.extras ? <Extras a={a} /> : null}
      <Sheet open={!!row} onOpenChange={o => { if (!o) setRow(null) }}>
        <SheetContent side={phone ? 'bottom' : 'right'} className={phone ? 'max-h-[88dvh]' : 'w-full sm:max-w-md'} data-testid="set-sheet">
          {row ? (
            <>
              <SheetHeader className="pr-14"><SheetTitle className="text-lg">{row.brand} · {row.courier}</SheetTitle><SheetDescription className="text-[15px]">{row.list === 'returns' ? 'Returns' : 'Dispatched'} row {row.pos}</SheetDescription></SheetHeader>
              <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-4"><Facts rows={[['On Record Day', row.active ? 'Yes' : 'No, archived'], ...(vm.usageDays ? [['Used', row.used ? row.used + ' of ' + vm.usageDays + ' days' : 'Never'], ['Last used', row.last || 'Never']] as [string, string][] : [])]} /></div>
              {vm.canEdit ? <SheetFooter><Button className="h-11" data-testid="row-edit" onClick={() => a.openForm(row.id)}><PencilLine aria-hidden />Change this row on today's form</Button>{row.active ? <Button variant="outline" className="h-11" data-testid="row-add" onClick={() => a.addRow(row.list, row.id)}><Plus aria-hidden />Add a courier for {row.brand}</Button> : null}</SheetFooter> : null}
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  )
}
function Used({ r, max }: { r: Row; max: number }) {
  return <span className="flex w-full flex-col gap-1"><span className="text-sm tabular-nums">{r.used ? num(r.used) + (r.used === 1 ? ' day' : ' days') : 'Never'}</span><span aria-hidden="true" className="h-2 w-full overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: barWidth(r.used || 0, max) + '%' }} /></span></span>
}
