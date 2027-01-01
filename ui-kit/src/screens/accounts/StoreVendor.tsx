import { ArrowLeft, Download } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { pkr } from './parts/EntryList'

// Store Accounts, one vendor: header, the three tabs (statement, rate card, unpaid bills). VIEW ONLY: every number comes from js/store-accounts.js.
type Stmt = { id: string; date: string; part: string; paidNow: boolean; ref: string; via: string; purchase: number; payment: number; paidAmt: number; bal: number | null; photo: boolean; void: boolean }
type Vm = {
  found: boolean; id: string; name: string; inactive: boolean; outsideWork: boolean; kind: string; terms: string; meter: string; nextPay: string
  contact: { person?: string; phone?: string; address?: string }; supplies: string[]; notes: string; bal: number; overdue: number; oldest: string
  can: { record: boolean; edit: boolean; daily: boolean; toggle: boolean; del: boolean }; outNote: boolean; tab: string; range: { from: string; to: string }
  statement?: { opening: number; closing: number; ranged: boolean; rows: Stmt[] }
  rates?: { desc: string; code: string; unit: string; rate: string; min: string; max: string; n: number; qty: number; date: string; trend: string }[]
  aging?: { advance: number; creditDays: number; unpaid: { id: string; date: string; label: string; amount: number; open: number; age: number; over: boolean; due: string }[] }
}
type Actions = Record<'back' | 'toggle' | 'del' | 'record' | 'pay' | 'edit' | 'daily' | 'excel' | 'openOld', () => void> & { open: (id: string) => void; tab: (t: string) => void; range: (k: string, v: string) => void }
const num = 'text-right tabular-nums'

export default function StoreVendor({ vm, actions }: { vm: Vm; actions: Actions }) {
  const c = vm.contact
  const tabs: [string, string][] = [['statement', 'Statement'], ['rates', 'Rate card'], ['aging', 'Unpaid bills']]
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-3">
          <div><Button variant="ghost" size="sm" onClick={actions.back}><ArrowLeft /> Vendors</Button></div>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <h2 className="text-xl font-bold">{vm.name} {vm.inactive ? <Badge variant="outline">inactive</Badge> : null} {vm.outsideWork ? <Badge variant="outline">outside work</Badge> : null}</h2>
              <p className="text-muted-foreground text-sm">{vm.kind} · {vm.terms}{vm.meter ? ' · ' + vm.meter : ''}{vm.nextPay ? <> · next pay day <b>{vm.nextPay}</b></> : null}</p>
              <p className="text-sm">{[c.person, c.phone, c.address].filter(Boolean).join(' · ')}</p>
              {vm.supplies.length ? <div className="flex flex-wrap gap-1">{vm.supplies.map(s => <Badge key={s} variant="outline">{s}</Badge>)}</div> : null}
              {vm.notes ? <p className="text-muted-foreground text-sm">{vm.notes}</p> : null}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Card><CardContent className="space-y-1"><div className="text-muted-foreground text-xs">Balance owed</div><div className={`text-lg font-semibold tabular-nums ${vm.bal > 0 && vm.overdue > 0 ? 'text-destructive' : ''}`}>{pkr(vm.bal)}</div></CardContent></Card>
              <Card><CardContent className="space-y-1"><div className="text-muted-foreground text-xs">Overdue</div><div className={`text-lg font-semibold tabular-nums ${vm.overdue > 0 ? 'text-destructive' : ''}`}>{pkr(vm.overdue)}</div>{vm.oldest ? <div className="text-muted-foreground text-xs">oldest bill {vm.oldest}</div> : null}</CardContent></Card>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {vm.can.record ? <><Button onClick={actions.record}>Record purchase</Button><Button variant="outline" onClick={actions.pay}>{vm.bal > 0 ? `Pay ${pkr(vm.bal)}` : 'Pay vendor'}</Button></> : null}
            {vm.can.record && vm.can.edit ? <Button variant="outline" onClick={actions.edit}>Edit profile</Button> : null}
            {vm.can.daily ? <Button variant="outline" onClick={actions.daily}>Daily log</Button> : null}
            <Button variant="outline" onClick={actions.excel}><Download /> Excel</Button>
            {vm.can.toggle ? <Button variant="outline" onClick={actions.toggle}>{vm.inactive ? 'Reactivate' : 'Deactivate'}</Button> : null}
            {vm.can.del ? <Button variant="destructive" onClick={actions.del}>Delete vendor…</Button> : null}
          </div>
          {vm.outNote ? <p className="text-muted-foreground text-sm">You can record bills and payments here once Afnan or Ammar sets “Outside work” to Yes in this profile.</p> : null}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div role="tablist" aria-label="Vendor view" className="flex gap-1">
              {tabs.map(t => <Button key={t[0]} role="tab" aria-selected={vm.tab === t[0]} size="sm" variant={vm.tab === t[0] ? 'default' : 'outline'} onClick={() => actions.tab(t[0])}>{t[1]}</Button>)}
            </div>
            {vm.tab === 'statement' ? <div className="flex gap-2"><Input type="date" aria-label="From" className="w-40" value={vm.range.from} onChange={e => actions.range('from', e.target.value)} /><Input type="date" aria-label="To" className="w-40" value={vm.range.to} onChange={e => actions.range('to', e.target.value)} /></div> : null}
          </div>

          {vm.statement ? (
            <>
              <ul className="divide-border divide-y md:hidden">
                <li className="flex justify-between py-2 text-sm font-semibold"><span>Opening balance</span><span className="tabular-nums">{pkr(vm.statement.opening)}</span></li>
                {vm.statement.rows.length === 0 ? <li className="text-muted-foreground py-6 text-center text-sm">No transactions with this vendor{vm.statement.ranged ? ' in this range' : ''}.</li> : null}
                {vm.statement.rows.map(r => (
                  <li key={r.id} className={r.void ? 'opacity-50' : ''}>
                    <button type="button" className="flex w-full items-start justify-between gap-3 py-3 text-left" onClick={() => actions.open(r.id)}>
                      <div className="min-w-0"><div className="font-medium">{r.part} {r.paidNow ? <Badge variant="outline">paid at purchase</Badge> : null} {r.void ? <Badge variant="outline">void</Badge> : null}</div><div className="text-muted-foreground text-xs">{r.date}{r.ref ? ' · ' + r.ref : ''} · {r.via}</div></div>
                      <div className="text-right tabular-nums"><div className={r.purchase ? 'text-destructive' : ''}>{r.purchase ? '+' + pkr(r.purchase) : r.payment ? '−' + pkr(r.payment) : r.paidAmt ? pkr(r.paidAmt) : ''}</div>{r.bal != null ? <div className="text-muted-foreground text-xs">bal {pkr(r.bal)}</div> : null}</div>
                    </button>
                  </li>
                ))}
                <li className="flex justify-between py-2 text-sm font-semibold"><span>Closing balance</span><span className="tabular-nums">{pkr(vm.statement.closing)}</span></li>
              </ul>
              <div className="hidden md:block">
                <Table>
                  <TableHeader><TableRow>{['Date', 'Particulars', 'Ref', 'Paid via'].map(h => <TableHead key={h}>{h}</TableHead>)}{['Purchases', 'Payments', 'Balance owed'].map(h => <TableHead key={h} className={num}>{h}</TableHead>)}<TableHead /></TableRow></TableHeader>
                  <TableBody>
                    <TableRow className="font-semibold"><TableCell colSpan={6}>Opening balance</TableCell><TableCell className={num}>{pkr(vm.statement.opening)}</TableCell><TableCell /></TableRow>
                    {vm.statement.rows.length === 0 ? <TableRow><TableCell colSpan={8} className="text-muted-foreground py-8 text-center">No transactions with this vendor{vm.statement.ranged ? ' in this range' : ''}.</TableCell></TableRow> : null}
                    {vm.statement.rows.map(r => (
                      <TableRow key={r.id} tabIndex={0} className={`cursor-pointer ${r.void ? 'opacity-50' : ''}`} onClick={() => actions.open(r.id)} onKeyDown={e => { if (e.key === 'Enter') actions.open(r.id) }}>
                        <TableCell className="whitespace-nowrap">{r.date}</TableCell>
                        <TableCell>{r.part} {r.paidNow ? <Badge variant="outline">paid at purchase</Badge> : null}</TableCell>
                        <TableCell>{r.ref}</TableCell><TableCell>{r.via}</TableCell>
                        <TableCell className={`${num} ${r.purchase ? 'text-destructive' : 'text-muted-foreground'}`}>{r.purchase ? pkr(r.purchase) : r.paidNow ? pkr(r.paidAmt) : ''}</TableCell>
                        <TableCell className={num}>{r.payment ? pkr(r.payment) : ''}</TableCell>
                        <TableCell className={num}>{r.bal != null ? pkr(r.bal) : ''}</TableCell>
                        <TableCell>{r.photo ? '📎' : ''}{r.void ? <Badge variant="outline">void</Badge> : null}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter><TableRow className="font-semibold"><TableCell colSpan={6}>Closing balance</TableCell><TableCell className={num}>{pkr(vm.statement.closing)}</TableCell><TableCell /></TableRow></TableFooter>
                </Table>
              </div>
            </>
          ) : null}

          {vm.rates ? (
            vm.rates.length === 0 ? <p className="text-muted-foreground py-6 text-center text-sm">No purchase lines yet. Rates appear here automatically from every purchase recorded against this vendor.</p> : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader><TableRow>{['Item', 'Code', 'Unit'].map(h => <TableHead key={h}>{h}</TableHead>)}{['Last rate', 'Lowest', 'Highest', 'Bought', 'Total qty', 'Last bought'].map(h => <TableHead key={h} className={num}>{h}</TableHead>)}</TableRow></TableHeader>
                  <TableBody>{vm.rates.map((r, i) => (
                    <TableRow key={i}><TableCell className="font-medium">{r.desc}</TableCell><TableCell>{r.code}</TableCell><TableCell>{r.unit}</TableCell>
                      <TableCell className={num}>{r.rate} {r.trend ? <Badge variant="outline">{r.trend}</Badge> : null}</TableCell><TableCell className={num}>{r.min}</TableCell><TableCell className={num}>{r.max}</TableCell><TableCell className={num}>{r.n}×</TableCell><TableCell className={num}>{r.qty}</TableCell><TableCell className={num}>{r.date}</TableCell></TableRow>
                  ))}</TableBody>
                </Table>
              </div>
            )
          ) : null}

          {vm.aging ? (
            vm.aging.unpaid.length === 0 ? <p className="text-muted-foreground py-6 text-center text-sm">Nothing unpaid{vm.aging.advance ? ' — in fact ' + pkr(vm.aging.advance) + ' has been paid in advance' : ''}.</p> : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader><TableRow><TableHead>Bill date</TableHead><TableHead>Particulars</TableHead><TableHead className={num}>Bill</TableHead><TableHead className={num}>Still open</TableHead><TableHead className={num}>Age</TableHead><TableHead>Due</TableHead></TableRow></TableHeader>
                  <TableBody>{vm.aging.unpaid.map((u, i) => (
                    <TableRow key={i} className={u.id ? 'cursor-pointer' : ''} onClick={() => { if (u.id) actions.open(u.id) }}>
                      <TableCell className="whitespace-nowrap">{u.date}</TableCell><TableCell>{u.label}</TableCell><TableCell className={num}>{pkr(u.amount)}</TableCell><TableCell className={`${num} text-destructive`}>{pkr(u.open)}</TableCell>
                      <TableCell className={`${num} ${u.over ? 'text-destructive' : ''}`}>{u.age}d</TableCell><TableCell>{u.over ? <Badge variant="destructive">{u.due}</Badge> : u.due || '—'}</TableCell>
                    </TableRow>
                  ))}</TableBody>
                </Table>
              </div>
            )
          ) : null}
        </CardContent>
      </Card>
      <div><Button variant="ghost" size="sm" onClick={actions.openOld}>Open today’s screen</Button></div>
    </div>
  )
}
