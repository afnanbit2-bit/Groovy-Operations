import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Columns3, Eye, Search } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuGroup, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { ALL, COLUMNS, countsByDay, dayKey, dayLabel, facets, filterRows, nextSort, sortRows, whenText } from '@/logic/activity.js'

// The Activity screen (the owner's Activity Log): a read-only VIEW. js/activity.js reads the rows (same query as the old page)
// and classifies them; the filtering, sorting and per-day counting is src/logic/activity.js. Nothing is written from here.
export type ActivityRow = { id: string; user: string; action: string; detail: string; ts: number; dateText: string; typeKey: string; typeLabel: string; watched: boolean }
export type ActivityVm = { rows: ActivityRow[]; now: number }

function Who({ name }: { name: string }) {
  return <span className="flex items-center gap-2"><Avatar size="sm"><AvatarFallback>{(name || '?').charAt(0).toUpperCase()}</AvatarFallback></Avatar><span className="truncate">{name || '?'}</span></span>
}
function Watched() {
  return <Badge variant="outline" data-status="uncleared" className="h-auto gap-1 border-transparent bg-destructive-soft py-0.5 text-destructive-soft-foreground"><Eye aria-hidden className="size-3" />Watched</Badge>
}

export default function Activity({ vm }: { vm: ActivityVm }) {
  const [q, setQ] = useState('')
  const [type, setType] = useState<string>(ALL)
  const [person, setPerson] = useState<string>(ALL)
  const [sort, setSort] = useState({ col: 'when', dir: 'desc' })
  const [hidden, setHidden] = useState<string[]>([])
  const fac = useMemo(() => facets(vm.rows), [vm.rows])
  const shown = useMemo(() => sortRows(filterRows(vm.rows, { q, type, person }), sort.col, sort.dir), [vm.rows, q, type, person, sort])
  const counts = useMemo(() => countsByDay(shown), [shown])
  const show = (k: string) => hidden.indexOf(k) < 0
  const filtered = q.trim() !== '' || type !== ALL || person !== ALL
  const typeItems = [{ value: ALL, label: 'All types' }, ...fac.types.map(t => ({ value: t.key, label: t.label }))]
  const personItems = [{ value: ALL, label: 'Everyone' }, ...fac.people.map(p => ({ value: p, label: p }))]
  const clear = () => { setQ(''); setType(ALL); setPerson(ALL) }
  const byDay = useMemo(() => {
    const m = new Map<string, ActivityRow[]>()
    shown.forEach(r => { const k = dayKey(r.ts); const l = m.get(k); if (l) l.push(r); else m.set(k, [r]) })
    return [...m.entries()]
  }, [shown])

  return (
    <div data-testid="kit-activity" className="mx-auto flex max-w-6xl flex-col gap-3 p-1 pb-32 text-foreground sm:pb-24">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-xl font-semibold">Activity Log</h2>
        <p className="text-sm text-muted-foreground" data-testid="activity-total">{filtered ? counts.total + ' of ' + vm.rows.length + ' recent actions' : vm.rows.length + ' recent actions'}</p>
      </div>
      {counts.days.length ? (
        <ul className="flex flex-wrap gap-1.5" aria-label="Actions per day" data-testid="day-counts">
          {counts.days.slice(0, 7).map(d => (
            <li key={d.day}><Badge variant="secondary" data-day={d.day} data-count={d.count}>{dayLabel(d.day, vm.now)}: {d.count}</Badge></li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search person, action or detail" className="h-9 pl-8" placeholder="Search person, action or detail" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        <Select value={type} onValueChange={v => setType(String(v))} items={typeItems}>
          <SelectTrigger className="h-9" aria-label="Type"><SelectValue /></SelectTrigger>
          <SelectContent alignItemWithTrigger={false}>{typeItems.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={person} onValueChange={v => setPerson(String(v))} items={personItems}>
          <SelectTrigger className="h-9" aria-label="Person"><SelectValue /></SelectTrigger>
          <SelectContent alignItemWithTrigger={false}>{personItems.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
        </Select>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" className="hidden h-9 md:inline-flex" />}><Columns3 aria-hidden />Columns</DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Show columns</DropdownMenuLabel>
              {COLUMNS.map(c => (
                <DropdownMenuCheckboxItem key={c.key} checked={show(c.key)} onCheckedChange={on => setHidden(h => (on ? h.filter(x => x !== c.key) : [...h, c.key]))}>{c.label}</DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {!vm.rows.length ? (
        <Card><CardContent className="py-8 text-center text-sm text-muted-foreground" data-testid="activity-empty">No activity yet.</CardContent></Card>
      ) : !shown.length ? (
        <Card><CardContent className="flex flex-col items-center gap-2 py-8 text-sm text-muted-foreground" data-testid="activity-nomatch">Nothing matches these filters.<Button size="sm" variant="outline" onClick={clear}>Clear filters</Button></CardContent></Card>
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-lg border border-border md:block">
            <Table data-testid="activity-table">
              <TableHeader>
                <TableRow>
                  {COLUMNS.filter(c => show(c.key)).map(c => (
                    <TableHead key={c.key} aria-sort={sort.col === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                      {c.sortable ? (
                        <button type="button" className="inline-flex items-center gap-1 font-medium" onClick={() => setSort(s => nextSort(s, c.key))}>
                          {c.label}{sort.col === c.key ? (sort.dir === 'asc' ? <ArrowUp aria-hidden className="size-3.5" /> : <ArrowDown aria-hidden className="size-3.5" />) : null}
                        </button>
                      ) : c.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map(r => (
                  <TableRow key={r.id} data-testid="activity-row">
                    {show('when') ? <TableCell className="whitespace-nowrap">{whenText(r.ts, r.dateText)}</TableCell> : null}
                    {show('person') ? <TableCell><Who name={r.user} /></TableCell> : null}
                    {show('action') ? <TableCell><span className="inline-flex flex-wrap items-center gap-1.5">{r.action}{r.watched ? <Watched /> : null}</span></TableCell> : null}
                    {show('type') ? <TableCell><Badge variant="secondary">{r.typeLabel}</Badge></TableCell> : null}
                    {show('detail') ? <TableCell className="max-w-md whitespace-normal text-muted-foreground">{r.detail}</TableCell> : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="flex flex-col gap-2 md:hidden" data-testid="activity-cards">
            {byDay.map(([day, rows]) => (
              <section key={day} className="flex flex-col gap-2">
                <h3 className="px-1 pt-1 text-xs font-medium text-muted-foreground">{dayLabel(day, vm.now)} · {rows.length} {rows.length === 1 ? 'action' : 'actions'}</h3>
                {rows.map(r => (
                  <Card key={r.id} size="sm" data-testid="activity-card">
                    <CardContent className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2"><span className="font-medium">{r.user || '?'}</span><span className="text-xs text-muted-foreground">{whenText(r.ts, r.dateText)}</span></div>
                      <div className="flex flex-wrap items-center gap-1.5 text-sm">{r.action}{r.watched ? <Watched /> : null}<Badge variant="secondary">{r.typeLabel}</Badge></div>
                      {r.detail ? <div className="text-xs text-muted-foreground">{r.detail}</div> : null}
                    </CardContent>
                  </Card>
                ))}
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
