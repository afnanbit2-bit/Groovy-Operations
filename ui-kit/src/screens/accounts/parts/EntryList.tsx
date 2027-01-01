import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

// Shared by the Runner and Category pages. VIEW ONLY: js/store-accounts.js builds the model; every button calls its old function.
export type EntryRow = { id: string; date: string; type: string; part: string; cat: string; who: string; source: string; amount: number; out: boolean }
export type EntryListVm = {
  kind: 'runner' | 'category'; found: boolean; name?: string; since?: string; canEntry?: boolean; owed?: number
  tiles?: { l: string; v: number; danger?: boolean; sub?: string; count?: boolean }[]; rows?: EntryRow[]; total?: number
}
export type EntryListActions = { back: () => void; open: (id: string) => void; settle: (n: string) => void; give: (n: string) => void; openOld: () => void }
export const pkr = (n: number) => (n < 0 ? '−' : '') + '₨' + Math.abs(Math.round(n || 0)).toLocaleString('en-PK')

export default function EntryList({ vm, actions }: { vm: EntryListVm; actions: EntryListActions }) {
  const back = <Button variant="ghost" size="sm" onClick={actions.back}><ArrowLeft /> Store vendors</Button>
  if (!vm.found) return <Card><CardContent className="space-y-2 text-center"><p className="text-muted-foreground py-4 text-sm">{vm.kind === 'runner' ? 'Runner' : 'Category'} not found.</p>{back}</CardContent></Card>
  const rows = vm.rows || [], name = vm.name || '', runner = vm.kind === 'runner'
  const empty = runner ? `No floats given to ${name} yet.` : 'Nothing recorded under this category yet. A purchase’s Category, or a float’s, puts it here.'
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-3">
          <div>{back}</div>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-xl font-bold">{name}</h2>
              <p className="text-muted-foreground text-sm">{runner ? 'Runner · every float given, every bill paid from one and every change back' : 'Category · every purchase and runner float recorded under it'}{vm.since ? ` · since the ${vm.since} close` : ''}</p>
            </div>
            {runner && vm.canEntry ? (
              <div className="flex flex-wrap gap-2">
                {(vm.owed || 0) > 0 ? <Button variant="outline" onClick={() => actions.settle(name)}>Settle {pkr(vm.owed || 0)}</Button> : null}
                <Button onClick={() => actions.give(name)}>Give a float</Button>
              </div>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {(vm.tiles || []).map(t => (
              <Card key={t.l}><CardContent className="space-y-1">
                <div className="text-muted-foreground text-xs">{t.l}</div>
                <div className={`text-lg font-semibold tabular-nums ${t.danger ? 'text-destructive' : ''}`}>{t.count ? t.v : pkr(t.v)}</div>
                {t.sub ? <div className="text-muted-foreground text-xs">{t.sub}</div> : null}
              </CardContent></Card>
            ))}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          <ul className="divide-border divide-y md:hidden">
            {rows.length === 0 ? <li className="text-muted-foreground py-6 text-center text-sm">{empty}</li> : null}
            {rows.map(r => (
              <li key={r.id}>
                <button type="button" className="flex w-full items-start justify-between gap-3 py-3 text-left" onClick={() => actions.open(r.id)}>
                  <div className="min-w-0"><div className="font-medium">{r.type} {r.part}</div><div className="text-muted-foreground truncate text-xs">{r.date}{r.who ? ' · ' + r.who : ''}{runner && r.cat ? ' · ' + r.cat : ''}{!runner && r.source ? ' · ' + r.source : ''}</div></div>
                  <div className={`tabular-nums ${r.out ? 'text-destructive' : ''}`}>{pkr(r.amount)}</div>
                </button>
              </li>
            ))}
            {rows.length && vm.total != null ? <li className="flex justify-between py-3 font-semibold"><span>Total</span><span className="tabular-nums">{pkr(vm.total)}</span></li> : null}
          </ul>
          <div className="hidden md:block">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Date</TableHead><TableHead>Particulars</TableHead>
                {runner ? <><TableHead>Category</TableHead><TableHead>Vendor</TableHead></> : <><TableHead>Vendor / person</TableHead><TableHead>Source</TableHead></>}
                <TableHead className="text-right">Amount</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {rows.length === 0 ? <TableRow><TableCell colSpan={5} className="text-muted-foreground py-8 text-center">{empty}</TableCell></TableRow> : null}
                {rows.map(r => (
                  <TableRow key={r.id} tabIndex={0} className="cursor-pointer" onClick={() => actions.open(r.id)} onKeyDown={e => { if (e.key === 'Enter') actions.open(r.id) }}>
                    <TableCell className="whitespace-nowrap">{r.date}</TableCell>
                    <TableCell><span className="text-muted-foreground text-xs">{r.type}</span> {r.part}</TableCell>
                    {runner ? <><TableCell>{r.cat}</TableCell><TableCell>{r.who}</TableCell></> : <><TableCell>{r.who}</TableCell><TableCell>{r.source}</TableCell></>}
                    <TableCell className={`text-right tabular-nums ${r.out ? 'text-destructive' : ''}`}>{pkr(r.amount)}</TableCell>
                  </TableRow>
                ))}
                {rows.length && vm.total != null ? <TableRow className="font-semibold"><TableCell colSpan={4}>Total</TableCell><TableCell className="text-right tabular-nums">{pkr(vm.total)}</TableCell></TableRow> : null}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
      <div><Button variant="ghost" size="sm" onClick={actions.openOld}>Open today’s screen</Button></div>
    </div>
  )
}
