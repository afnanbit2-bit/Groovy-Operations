import type React from 'react'
import { Download, Plus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

// Store Accounts, Vendors page: the vendors table and the runners table. VIEW ONLY: js/store-accounts.js computes every number with the functions its own page uses.
type Vendor = { id: string; name: string; inactive: boolean; outside: boolean; supplies: string; terms: string; contact: string; owed: number; overdue: number; last: string }
export type StoreVendorsVm = {
  total: number
  canEntry: boolean
  vendors: Vendor[]
  outside: { id: string; name: string; inactive: boolean; contact: string }[]
  runners: { name: string; given: number; spent: number; back: number; openLeft: number; owed: number; last: string }[]
}
type Actions = { openVendor: (id: string) => void; openRunner: (n: string) => void; newVendor: () => void; exportPayables: () => void; openOld: () => void }

const pkr = (n: number) => (n < 0 ? '−' : '') + '₨' + Math.abs(Math.round(n || 0)).toLocaleString('en-PK')
const dash = (n: number) => (n ? pkr(n) : '—')
const num = 'text-right tabular-nums'
const key = (fn: () => void) => (e: React.KeyboardEvent) => { if (e.key === 'Enter') fn() }

export default function StoreVendors({ vm, actions }: { vm: StoreVendorsVm; actions: Actions }) {
  const n = vm.vendors.length
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-full font-semibold sm:w-auto sm:flex-1">{n} vendor{n === 1 ? '' : 's'} · owed {pkr(vm.total)}</div>
            <Button variant="outline" onClick={actions.exportPayables}><Download /> Payables</Button>
            {vm.canEntry ? <Button onClick={actions.newVendor}><Plus /> New vendor</Button> : null}
          </div>

          <ul className="divide-border divide-y md:hidden">
            {n === 0 && vm.outside.length === 0 ? <li className="text-muted-foreground py-6 text-center text-sm">No vendors yet. Create the first one: the wizard asks how you pay them and sets the profile up to match.</li> : null}
            {vm.vendors.map(v => (
              <li key={v.id}>
                <button type="button" onClick={() => actions.openVendor(v.id)} className={`flex w-full items-start justify-between gap-3 py-3 text-left ${v.inactive ? 'opacity-60' : ''}`}>
                  <div className="min-w-0">
                    <div className="font-medium">{v.name} {v.inactive ? <Badge variant="outline">inactive</Badge> : null} {v.outside ? <Badge variant="outline">outside work</Badge> : null}</div>
                    <div className="text-muted-foreground truncate text-xs">{[v.supplies, v.terms, v.contact].filter(Boolean).join(' · ')}</div>
                    <div className="text-muted-foreground text-xs">Last purchase {v.last || '—'}</div>
                  </div>
                  <div className="text-right tabular-nums"><div className={v.owed > 0 ? 'text-destructive font-semibold' : ''}>{pkr(v.owed)}</div>{v.overdue ? <div className="text-destructive text-xs">{pkr(v.overdue)} overdue</div> : null}</div>
                </button>
              </li>
            ))}
            {vm.outside.map(v => (
              <li key={v.id}><button type="button" onClick={() => actions.openVendor(v.id)} className={`w-full py-3 text-left ${v.inactive ? 'opacity-60' : ''}`}><div className="font-medium">{v.name}</div><div className="text-muted-foreground text-xs">Outside work: gate passes only{v.contact ? ' · ' + v.contact : ''}</div></button></li>
            ))}
          </ul>

          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  {['Vendor', 'Supplies', 'Terms', 'Contact'].map(c => <TableHead key={c}>{c}</TableHead>)}
                  {['Balance owed', 'Overdue', 'Last purchase'].map(c => <TableHead key={c} className="text-right">{c}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {n === 0 && vm.outside.length === 0 ? <TableRow><TableCell colSpan={7} className="text-muted-foreground py-8 text-center">No vendors yet. Create the first one: the wizard asks how you pay them and sets the profile up to match.</TableCell></TableRow> : null}
                {vm.vendors.map(v => (
                  <TableRow key={v.id} tabIndex={0} className={`cursor-pointer ${v.inactive ? 'opacity-60' : ''}`} onClick={() => actions.openVendor(v.id)} onKeyDown={key(() => actions.openVendor(v.id))}>
                    <TableCell className="font-medium">{v.name} {v.inactive ? <Badge variant="outline">inactive</Badge> : null} {v.outside ? <Badge variant="outline">outside work</Badge> : null}</TableCell>
                    <TableCell>{v.supplies}</TableCell>
                    <TableCell>{v.terms}</TableCell>
                    <TableCell>{v.contact}</TableCell>
                    <TableCell className={`${num} ${v.owed > 0 ? 'text-destructive' : ''}`}>{pkr(v.owed)}</TableCell>
                    <TableCell className={`${num} ${v.overdue > 0 ? 'text-destructive' : ''}`}>{dash(v.overdue)}</TableCell>
                    <TableCell className={num}>{v.last || '—'}</TableCell>
                  </TableRow>
                ))}
                {vm.outside.map(v => (
                  <TableRow key={v.id} tabIndex={0} className={`cursor-pointer ${v.inactive ? 'opacity-60' : ''}`} onClick={() => actions.openVendor(v.id)} onKeyDown={key(() => actions.openVendor(v.id))}>
                    <TableCell className="font-medium">{v.name}</TableCell><TableCell colSpan={2}>Outside work: gate passes only</TableCell><TableCell>{v.contact}</TableCell><TableCell colSpan={3} />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3">
          <div>
            <div className="font-semibold">{vm.runners.length} runner{vm.runners.length === 1 ? '' : 's'}</div>
            <div className="text-muted-foreground text-sm">Everyone who takes a float, each with their own log. A new runner is added by typing their name on the float form.</div>
          </div>
          <ul className="divide-border divide-y md:hidden">
            {vm.runners.map(r => (
              <li key={r.name}><button type="button" className="flex w-full items-start justify-between gap-3 py-3 text-left" onClick={() => actions.openRunner(r.name)}>
                <div><div className="font-medium">{r.name}</div><div className="text-muted-foreground text-xs">Given {dash(r.given)} · spent {dash(r.spent)} · back {dash(r.back)}</div></div>
                <div className="text-right text-sm tabular-nums">{r.openLeft > 0 ? <div className="text-destructive">{pkr(r.openLeft)} to account for</div> : null}{r.owed > 0 ? <div className="text-destructive">{pkr(r.owed)} owed to runner</div> : null}</div>
              </button></li>
            ))}
          </ul>
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Runner</TableHead>
                  {['Floats given', 'Spent on bills', 'Change back', 'Still to account for', 'Owed to runner', 'Last float'].map(c => <TableHead key={c} className="text-right">{c}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {vm.runners.map(r => (
                  <TableRow key={r.name} tabIndex={0} className="cursor-pointer" onClick={() => actions.openRunner(r.name)} onKeyDown={key(() => actions.openRunner(r.name))}>
                    <TableCell className="font-medium">{r.name}</TableCell>
                    <TableCell className={num}>{dash(r.given)}</TableCell>
                    <TableCell className={num}>{dash(r.spent)}</TableCell>
                    <TableCell className={num}>{dash(r.back)}</TableCell>
                    <TableCell className={`${num} ${r.openLeft > 0 ? 'text-destructive' : ''}`}>{r.openLeft > 0 ? pkr(r.openLeft) : '—'}</TableCell>
                    <TableCell className={`${num} ${r.owed > 0 ? 'text-destructive' : ''}`}>{r.owed > 0 ? pkr(r.owed) : '—'}</TableCell>
                    <TableCell className={num}>{r.last || '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
      <div><Button variant="ghost" size="sm" onClick={actions.openOld}>Open today's screen</Button></div>
    </div>
  )
}
