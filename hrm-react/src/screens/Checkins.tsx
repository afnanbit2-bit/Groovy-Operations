// Employee Checkin (views/Checkins.vue): the raw K40 punches for a day, newest first. READ-ONLY: the attendance source has no write.
// Owner and manager see everyone; a worker sees only their own punches (a single-person read).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { addDays } from '@hrm/logic/leave'
import { fmtDate, fmtTime12 } from '@hrm/logic/format'
import { useAttendanceStore, type DayBundle } from '@hrm/stores/attendance'
import { Card } from '@kit/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@kit/components/ui/table'
import { useStore, useStoreState, useVue } from '~/bridge'
import { session } from '~/shell/session'
import { Banner } from '~/ui/Banner'
import { Button } from '@kit/components/ui/button'
import { Empty } from '~/ui/Empty'
import { Loading } from '~/ui/Loading'
import { NativeSelect } from '~/ui/NativeSelect'
import { Pill } from '~/ui/Pill'

const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
interface Row { time: string; name: string; type: string; id: string; k40: string }

export function Checkins() {
  const att = useStore(useAttendanceStore)
  const today = useStoreState(useAttendanceStore, (a) => a.today)
  const allPeople = useStoreState(useAttendanceStore, (a) => a.people)
  const role = useVue(session.role)
  const staff = role !== 'worker'
  const [date, setDate] = useState('')
  const [pid, setPid] = useState('')
  const [type, setType] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')

  const dates = useMemo(() => Array.from({ length: 14 }, (_, i) => {
    const d = addDays(today, -i)
    return { value: d, label: (i === 0 ? 'Today' : i === 1 ? 'Yesterday' : DOW[new Date(d + 'T00:00:00Z').getUTCDay()]) + ' · ' + fmtDate(d) }
  }), [today])
  const people = useMemo(() => allPeople.filter((p) => String(p.k40UserId || '').trim()).sort((a, b) => String(a.name).localeCompare(String(b.name))), [allPeople])
  const shown = useMemo(() => rows.filter((r) => (!pid || r.k40 === pid) && (!type || r.type === type)).sort((a, b) => b.time.localeCompare(a.time)), [rows, pid, type])

  const load = useCallback(async (d: string) => {
    setStatus('loading')
    try {
      await att.loadBase()
      const day = d || att.today
      if (!d) setDate(day)
      if (staff) {
        const b: DayBundle = await att.loadDay(day)
        if (b.unread) throw new Error('unread')
        setRows(b.punchLog.map((p) => ({ time: p.time || '', name: p.empName, type: String(p.type || '').toUpperCase(), id: p.k40 + ":" + p.key, k40: p.k40 })))
      } else {
        const me = att.people[0]
        setRows((await att.ownDay(day)).map((p) => ({ time: p.time || '', name: me?.name || '', type: String(p.type || '').toUpperCase(), id: p.key, k40: String(me?.k40UserId || '') })))
      }
      setStatus('ready')
    } catch {
      setStatus('error')
    }
  }, [att, staff])
  useEffect(() => { void load(date) }, [load, date])

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-3" data-testid="checkins">
      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect aria-label="Date" data-testid="date-filter" value={date} onChange={(e) => setDate(e.target.value)}>{dates.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}</NativeSelect>
        {staff ? <NativeSelect aria-label="Person" className="max-w-[14rem]" value={pid} onChange={(e) => setPid(e.target.value)}><option value="">All people</option>{people.map((p) => <option key={p._id} value={String(p.k40UserId).trim()}>{p.name}</option>)}</NativeSelect> : null}
        <NativeSelect aria-label="Log type" value={type} onChange={(e) => setType(e.target.value)}><option value="">IN and OUT</option><option>IN</option><option>OUT</option></NativeSelect>
        <span className="flex-1" /><span className="text-sm text-muted-foreground">{shown.length} {shown.length === 1 ? 'checkin' : 'checkins'}</span>
      </div>
      {status === 'error' ? (
        <Banner tone="red">Could not read the K40 punches for this day. This is not the same as nobody punching. Try again. <Button size="sm" variant="outline" className="ml-auto" data-testid="checkin-retry" onClick={() => void load(date)}>Try again</Button></Banner>
      ) : status === 'loading' ? <Loading label="Loading checkins" /> : (
        <Card className="py-0"><Table data-testid="checkin-table">
          <TableHeader><TableRow><TableHead>Time</TableHead><TableHead>Person</TableHead><TableHead>Log type</TableHead><TableHead>Device</TableHead><TableHead>Machine ID</TableHead></TableRow></TableHeader>
          <TableBody>
            {!shown.length ? <TableRow><TableCell colSpan={5}><Empty title="No checkins">The K40 recorded no punches for these filters. Sunday and holidays have none.</Empty></TableCell></TableRow> : null}
            {shown.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="whitespace-nowrap">{fmtTime12(r.time)}</TableCell><TableCell>{r.name}</TableCell>
                <TableCell><Pill tone={r.type === 'IN' ? 'green' : 'gray'}>{r.type}</Pill></TableCell><TableCell>K40</TableCell><TableCell className="font-mono">{r.k40 || '-'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table></Card>
      )}
      <p className="m-0 text-xs text-muted-foreground">To fix a missing or wrong punch, use an attendance request. It makes a separate correction record and never edits a punch. Punches are shown as stored, under the day the K40 sync filed them.</p>
    </div>
  )
}
