// DEMO screen: the portal's Holidays list, read-only, through the bridge. Everything it shows comes from hrm-portal's holidays store
// (stores/holidays.ts) and logic (logic/holidays.ts); this file only draws it. Saving / the suggest step stay in the Vue screen for now.
import { useEffect } from 'react'
import { CalendarDays, Clock } from 'lucide-react'
import { dayWords, DOW_NAMES } from '@hrm/logic/holidays'
import { useHolidaysStore } from '@hrm/stores/holidays'
import { Alert, AlertDescription, AlertTitle } from '@kit/components/ui/alert'
import { Badge } from '@kit/components/ui/badge'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Skeleton } from '@kit/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@kit/components/ui/table'
import { useStore, useStoreState } from '~/bridge'

const dow = (d: string) => DOW_NAMES[new Date(d + 'T00:00:00Z').getUTCDay()]

export function Holidays() {
  const store = useStore(useHolidaysStore)
  const status = useStoreState(useHolidaysStore, (s) => s.status)
  const list = useStoreState(useHolidaysStore, (s) => s.list)
  const next = useStoreState(useHolidaysStore, (s) => s.next)
  const today = useStoreState(useHolidaysStore, (s) => s.today)
  const templatesOn = useStoreState(useHolidaysStore, (s) => s.templatesOn)

  useEffect(() => { void store.load() }, [store])

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      {status === 'denied' ? (
        <Alert variant="destructive"><AlertTitle>Not allowed</AlertTitle><AlertDescription>The rules do not let this login read the holidays yet.</AlertDescription></Alert>
      ) : status === 'error' ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load</AlertTitle>
          <AlertDescription>Something went wrong reading the list. <Button size="xs" variant="outline" onClick={() => void store.load(true)}>Try again</Button></AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><CalendarDays className="size-4" /> Holidays</CardTitle>
          <CardDescription>
            {next ? <>Next: <strong>{next.name}</strong>, {dayWords(next.date)} ({dow(next.date)}).</> : 'No upcoming holiday on the list.'}
            {!templatesOn && status === 'ready' ? ' Holidays only count once department shift templates are in force.' : ''}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {status === 'idle' || status === 'loading' ? (
            <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading holidays">
              <Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" />
            </div>
          ) : list.length === 0 ? (
            <p className="text-sm text-muted-foreground">No holidays saved yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow><TableHead>Date</TableHead><TableHead>Day</TableHead><TableHead>Name</TableHead><TableHead className="text-right">Status</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {list.map((h) => {
                  const past = h.date < today
                  const isNext = next?.date === h.date
                  return (
                    <TableRow key={h.date} className={past ? 'text-muted-foreground' : undefined}>
                      <TableCell className="whitespace-nowrap">{dayWords(h.date)}</TableCell>
                      <TableCell>{dow(h.date)}</TableCell>
                      <TableCell className="whitespace-normal">{h.name}</TableCell>
                      <TableCell className="text-right">
                        {isNext ? <Badge className="bg-warning-soft text-warning-soft-foreground"><Clock /> Next</Badge>
                          : past ? <Badge variant="secondary">Past</Badge>
                          : <Badge variant="outline">Upcoming</Badge>}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">Read-only demo of the bridge: the list, today and the next holiday come from the portal's Pinia holidays store.</p>
    </div>
  )
}
