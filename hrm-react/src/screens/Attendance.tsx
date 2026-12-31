// Attendance (views/Attendance.vue). Tabs Daily and Monthly, the K40 sync pill, and the "Correct a day" dialog. Staff read the whole day from the K40 feed (read-only);
// a worker gets their own screen (WorkerAttendance), which reads ONLY their own punches. The numbers come from logic/attendance.ts; the portal never writes attendance:
// a correction is a separate overlay record, and saving one needs VITE_CORRECTIONS_WRITE (att.correctionsWriteOn).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Textarea } from '@kit/components/ui/textarea'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@kit/components/ui/table'
import { cn } from '@kit/lib/utils'
import * as A from '@hrm/logic/attendance'
import * as C from '@hrm/logic/corrections'
import * as S from '@hrm/logic/shifts'
import { addDays } from '@hrm/logic/leave'
import { fmtDate, fmtTime12 } from '@hrm/logic/format'
import { isActiveEmployee } from '@hrm/logic/active'
import { whyOff } from '@hrm/data/offReasons'
import { useAttendanceSource } from '@hrm/data/provider'
import { useAttendanceStore, type DayBundle, type MonthBundle } from '@hrm/stores/attendance'
import { useStore, useStoreState, useVue } from '~/bridge'
import { session } from '~/shell/session'
import { Banner } from '~/ui/Banner'
import { Dialog } from '~/ui/Dialog'
import { Empty, NeedsRules } from '~/ui/Empty'
import { Field } from '~/ui/Field'
import { Loading } from '~/ui/Loading'
import { NativeSelect } from '~/ui/NativeSelect'
import { PageActions } from '~/ui/PageActions'
import { PAvatar, GradeBadge, PersonLink } from '~/ui/people'
import { Pill } from '~/ui/Pill'
import { Segmented } from '~/ui/Segmented'
import { toast } from '~/ui/toast'
import { WorkerAttendance } from './WorkerAttendance'

const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const ymLabel = (ym: string) => `${MON[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`
const fmtN = (n: number) => n.toLocaleString('en-US')
type RawPunch = { time?: string; type?: string; timestamp?: string }

const stDesc = (r: A.DailyRow) => {
  switch (r.status) {
    case 'holiday': return { t: r.holiday ? 'Public holiday: ' + r.holiday : 'Weekly off', th: 'gray', sub: '', pulse: false }
    case 'leave': return { t: 'On leave', th: 'blue', sub: r.leave ? r.leave.type.charAt(0).toUpperCase() + r.leave.type.slice(1) : '', pulse: false }
    case 'present': return { t: 'Present', th: 'green', sub: 'machine down', pulse: false }
    case 'unpaid': return { t: 'Unpaid day', th: 'amber', sub: '', pulse: false }
    case 'absent': return { t: 'Not punched', th: 'gray', sub: '', pulse: false }
    case 'untracked': return { t: 'Not counted', th: 'gray', sub: 'before the policy start', pulse: false }
    case 'in': return { t: 'IN', th: 'green', sub: 'since ' + fmtTime12(r.first), pulse: true }
    case 'late': return { t: 'LATE', th: 'amber', sub: 'since ' + fmtTime12(r.first), pulse: false }
    default: return { t: 'OUT', th: 'gray', sub: 'out at ' + fmtTime12(r.last), pulse: false }
  }
}
const hoursOf = (r: A.DailyRow) => (r.first && r.last && r.punches.length > 1 ? S.otHM(S.minutesBetween(r.first, r.last)) : '')
const Chip = ({ tone, children, ...p }: { tone?: 'a' | 'b' | 'g' | 'o'; children: React.ReactNode } & React.HTMLAttributes<HTMLSpanElement>) => <span {...p} className={cn('inline-flex items-center rounded-md border px-1.5 py-0.5 text-xs', tone === 'a' && 'border-transparent bg-warning-soft text-warning-soft-foreground', tone === 'o' && 'border-transparent bg-warning-soft text-warning-soft-foreground', tone === 'b' && 'border-transparent bg-secondary text-secondary-foreground', tone === 'g' && 'border-transparent bg-success-soft text-success-soft-foreground', p.className)}>{children}</span>
const Row = ({ children }: { children: React.ReactNode }) => <div className="flex flex-wrap items-center justify-between gap-2 border-b py-2.5 last:border-b-0">{children}</div>

export function Attendance() {
  const role = useVue(session.role)
  return role === 'worker' ? <WorkerAttendance /> : <StaffAttendance />
}

function StaffAttendance() {
  const att = useStore(useAttendanceStore)
  const role = useVue(session.role)
  const today = useStoreState(useAttendanceStore, (a) => a.today)
  const people = useStoreState(useAttendanceStore, (a) => a.people)
  const baseStatus = useStoreState(useAttendanceStore, (a) => a.baseStatus)
  const metaStatus = useStoreState(useAttendanceStore, (a) => a.metaStatus)
  const meta = useStoreState(useAttendanceStore, (a) => a.meta)
  const pol = useStoreState(useAttendanceStore, (a) => a.policy)
  const rawPolicy = useStoreState(useAttendanceStore, (a) => a.rawPolicy)
  const corrOn = useStoreState(useAttendanceStore, (a) => a.correctionsWriteOn)

  const [tab, setTab] = useState<'daily' | 'monthly'>('daily')
  const [off, setOff] = useState(0)
  const [view, setView] = useState<'cards' | 'list'>('cards')
  const [month, setMonth] = useState('')
  const [day, setDay] = useState<DayBundle | null>(null)
  const [mon, setMon] = useState<MonthBundle | null>(null)
  const [monthForLates, setMonthForLates] = useState<MonthBundle | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [allEx, setAllEx] = useState(false)
  const [now, setNow] = useState(Date.now())
  const [dlg, setDlg] = useState(false)

  const date = addDays(today, off)
  const dayLabel = (iso: string) => (iso === today ? 'Today' : iso === addDays(today, -1) ? 'Yesterday' : DOW[new Date(iso + 'T00:00:00Z').getUTCDay()])
  const months = useMemo(() => {
    const out: string[] = []
    let m = today.slice(0, 7)
    for (let i = 0; i < 12; i++) { out.push(m); const y = +m.slice(0, 4), mm = +m.slice(5, 7); m = mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, '0')}` }
    return out
  }, [today])
  const pill = A.syncPill(metaStatus === 'unreadable' ? undefined : meta, now)
  const lateGrace = pol.graceLate ?? 30
  const latesPerDay = S.lateCount(rawPolicy, date)
  const tracked = people.filter((p) => isActiveEmployee(p) && String(p.k40UserId || '').trim())

  const load = useCallback(async () => {
    setStatus('loading')
    try {
      await att.loadBase()
      if (att.baseStatus === 'denied') return void setStatus('error')
      const mk = month || att.today.slice(0, 7)
      if (!month) setMonth(mk)
      void att.loadMeta()
      if (tab === 'daily') {
        setDay(await att.loadDay(addDays(att.today, off)))
        void att.loadMonth(addDays(att.today, off).slice(0, 7)).then(setMonthForLates).catch(() => undefined)
      } else setMon(await att.loadMonth(mk))
      setStatus(att.baseStatus === 'ready' ? 'ready' : 'error')
    } catch { setStatus('error') }
  }, [att, tab, off, month])
  useEffect(() => { void load() }, [load])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t) }, [])

  const punched = day?.rows.filter((r) => ['in', 'late', 'out', 'present'].includes(r.status)).length ?? 0
  const lates = day?.rows.filter((r) => r.status === 'late') ?? []
  const noOut = day?.rows.filter((r) => r.noOut) ?? []
  const allOff = !!day?.rows.length && day.rows.every((r) => r.status === 'holiday')
  const firstLate = (r: A.DailyRow) => r.punches.find((p) => p.time === r.first)
  const monthLates = (id: string) => monthForLates?.range.byEmp[id]?.late ?? 0
  const showEm = !!mon?.rows.some((r) => r.emq.has)
  const outShown = (allEx ? mon?.outList : mon?.outList.slice(0, 8)) ?? []
  async function excuse(o: MonthBundle['outList'][number], reason: string) {
    const r = await att.excuse(o.empId, o.date, o.kind, reason)
    toast(r.message)
    if (r.ok) setMon(await att.loadMonth(month))
  }
  const [corrInit, setCorrInit] = useState<{ pid?: string; iso?: string }>({})
  const openCorr = (pid?: string, iso?: string) => { setCorrInit({ pid, iso }); setDlg(true) }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4" data-testid="attendance">
      <PageActions><Button data-testid="open-corr" onClick={() => openCorr()}>Corrections</Button></PageActions>

      {status === 'loading' ? <Loading label="Loading attendance" />
        : baseStatus === 'denied' ? <NeedsRules title="This login cannot read attendance yet" text="The rules do not let this account read the people list the attendance screens need." />
        : status === 'error' ? <Banner tone="red">Could not load attendance. Check your connection and try again. <Button size="sm" variant="outline" className="ml-auto" data-testid="att-retry" onClick={() => void load()}>Try again</Button></Banner>
        : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1"><Segmented tabs label="Attendance" attr="data-tab" value={tab} onChange={setTab} options={[{ value: 'daily', label: 'Daily' }, { value: 'monthly', label: 'Monthly' }]} /></div>
              <Pill tone={pill.theme === 'orange' ? 'amber' : pill.theme} title={pill.tip} aria-label={pill.text + '. ' + pill.tip} data-testid="sync-pill">{pill.text}</Pill>
            </div>
            <p className="m-0 text-sm text-muted-foreground">{tracked.length} tracked staff</p>

            {tab === 'daily' && day ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="outline" data-testid="prev" disabled={off <= -30} onClick={() => setOff(off - 1)}>Previous</Button>
                  <span className="text-sm font-medium" data-testid="day-label">{dayLabel(date)} · {fmtDate(date)}</span>
                  <Button size="sm" variant="outline" data-testid="next" disabled={off >= 0} onClick={() => setOff(off + 1)}>Next</Button>
                  <span className="flex-1" />
                  <Segmented label="View" attr="data-view" value={view} onChange={setView} options={[{ value: 'cards', label: 'Cards' }, { value: 'list', label: 'List' }]} />
                </div>
                {day.unread ? <Banner tone="red">This day could not be read from the K40 feed. It is NOT the same as nobody punching. Try again.</Banner> : null}
                {day.correctionsUnread ? <Banner tone="amber" role="alert">The corrections for this day could not be read, so corrected days may show as the machine recorded them.</Banner> : null}
                {day.leaveUnread ? <Banner tone="gray" role="status" data-testid="day-leave-unread">Approved leave could not be read for this day, so someone shown as not punched may be on leave. Try again before relying on the Not punched count.</Banner> : null}
                {day.shiftRequestsUnread ? <Banner tone="gray" role="status" data-testid="day-srq-unread">Approved shift requests could not be read for this day, so late and early are judged on the usual shift only. Try again.</Banner> : null}
                {allOff ? <p className="m-0 text-sm text-muted-foreground" data-testid="day-holiday">{day.rows[0].holiday ? 'Public holiday: ' + day.rows[0].holiday : 'Weekly off'}. Nobody is marked absent or late today.</p> : null}

                <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="day-stats">
                  {[
                    { l: 'Punched IN', v: punched, s: `of ${day.totals.tracked} tracked`, tone: 'text-success-soft-foreground' },
                    { l: 'Absent', v: day.totals.absent, s: day.totals.absent ? 'not punched' : 'nobody', tone: day.totals.absent ? 'text-destructive' : '' },
                    { l: 'Late Arrivals', v: day.totals.late, s: `after the ${lateGrace} min grace`, tone: day.totals.late ? 'text-warning-soft-foreground' : '' },
                    { l: 'Tracked Staff', v: day.totals.tracked, s: 'on the K40', tone: '' },
                  ].map((k) => <div key={k.l} className="flex flex-col gap-1 rounded-xl border bg-card p-3"><span className="text-xs text-muted-foreground">{k.l}</span><span className="text-2xl font-semibold leading-none">{k.v}</span><span className={cn('text-xs text-muted-foreground', k.tone)}>{k.s}</span></div>)}
                </div>

                {view === 'list' ? (
                  <Card data-testid="day-list" className="gap-0 py-0">
                    <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-2 border-b bg-muted px-3 py-2 text-xs text-muted-foreground md:grid-cols-[minmax(0,1.6fr)_1fr_80px_120px_minmax(0,1.4fr)]"><span>Employee</span><span>Status</span><span className="hidden md:block">Hours</span><span className="hidden md:block">Attendance Date</span><span className="hidden md:block">Notes</span></div>
                    {day.rows.map((r) => (
                      <div key={r.e._id} className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] items-center gap-2 border-b px-3 py-2 text-sm md:grid-cols-[minmax(0,1.6fr)_1fr_80px_120px_minmax(0,1.4fr)]">
                        <span className="min-w-0"><PersonLink id={String(r.e._id)} name={r.e.name} month={date.slice(0, 7)} /> <GradeBadge grade={r.e.paygrade} size={18} /><small className="block text-xs text-muted-foreground">{r.e.designation}</small></span>
                        <span><Pill tone={stDesc(r).th}>{stDesc(r).t}</Pill></span>
                        <span className="hidden md:block">{hoursOf(r)}</span><span className="hidden md:block">{fmtDate(date)}</span>
                        <span className="hidden text-muted-foreground md:block">{[r.corrected ? 'corrected' : '', r.noOut ? 'no punch-out' : '', r.early ? 'left early' : ''].filter(Boolean).join(' · ')}</span>
                      </div>
                    ))}
                    <div className="px-3 py-2 text-xs text-muted-foreground">{day.rows.length} of {day.rows.length}</div>
                  </Card>
                ) : (
                  <Card><CardHeader><CardTitle>Staff Presence</CardTitle></CardHeader><CardContent>
                    <div data-testid="presence" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {day.rows.map((r) => (
                        <div key={r.e._id} className="flex min-w-0 flex-col gap-1.5 rounded-lg border p-2.5 text-sm">
                          <div className="flex items-center gap-2"><PAvatar name={r.e.name} size={28} /><span className="flex min-w-0 flex-col"><span className="flex min-w-0 items-center gap-1.5"><PersonLink id={String(r.e._id)} name={r.e.name} month={date.slice(0, 7)} /><GradeBadge grade={r.e.paygrade} size={18} /></span><small className="truncate text-xs text-muted-foreground">{r.e.designation}</small></span></div>
                          <span className="flex flex-wrap items-center gap-1.5">{stDesc(r).pulse ? <i className="size-2 animate-pulse rounded-full bg-success" aria-hidden /> : null}<Pill tone={stDesc(r).th}>{stDesc(r).t}</Pill>{stDesc(r).sub ? <small className="text-xs text-muted-foreground">{stDesc(r).sub}</small> : null}</span>
                          {hoursOf(r) ? <small className="text-xs">Hours: {hoursOf(r)}</small> : null}
                          {r.corrected || r.noOut || r.early ? <div className="flex flex-wrap gap-1">
                            {r.corrected ? <Chip tone="b">corrected</Chip> : null}
                            {r.noOut ? <Chip tone="a">No punch-out</Chip> : null}
                            {r.early ? <Chip tone="o">Left early {r.facts?.earlyMinutes} min ({fmtTime12(r.facts?.last || r.last)})</Chip> : null}
                            {r.early && r.facts?.needsReview ? <Chip tone="a">needs review</Chip> : null}
                          </div> : null}
                        </div>
                      ))}
                    </div>
                  </CardContent></Card>
                )}

                {role === 'owner' ? (
                  <Card><CardHeader><CardTitle>Punch Log</CardTitle></CardHeader><CardContent>
                    <Table data-testid="punch-log">
                      <TableHeader><TableRow><TableHead>Time</TableHead><TableHead>Name</TableHead><TableHead>Type</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
                      <TableBody>
                        {!day.punchLog.length ? <TableRow><TableCell colSpan={4}><Empty title="No punches">The K40 has no punches for this day.</Empty></TableCell></TableRow> : null}
                        {day.punchLog.map((p, i) => <TableRow key={i}><TableCell className="whitespace-nowrap">{fmtTime12(p.time)}</TableCell><TableCell>{p.empName}</TableCell><TableCell><Chip tone={String(p.type).toLowerCase() === 'in' ? 'g' : undefined}>{String(p.type || '').toUpperCase()}</Chip></TableCell><TableCell>{lates.some((l) => l.k40 === p.k40 && firstLate(l) === p) ? <Pill tone="amber">LATE +{lates.find((l) => l.k40 === p.k40)?.lateMinutes}m</Pill> : <span className="text-muted-foreground">-</span>}</TableCell></TableRow>)}
                      </TableBody>
                    </Table>
                    <p className="mb-0 mt-2 text-xs text-muted-foreground">Raw K40 punches. Corrections never change them.</p>
                  </CardContent></Card>
                ) : null}

                <Card><CardHeader><CardTitle>Late Arrivals</CardTitle></CardHeader><CardContent data-testid="late-card">
                  {!lates.length ? <Empty title="No late arrivals">Everyone who punched in was inside the grace time.</Empty> : null}
                  {lates.map((r) => (
                    <Row key={r.e._id}>
                      <div className="flex min-w-0 flex-col"><span><PersonLink id={String(r.e._id)} name={r.e.name} month={date.slice(0, 7)} /> <GradeBadge grade={r.e.paygrade} size={18} /></span><small className="text-xs text-muted-foreground">Arrived {fmtTime12(r.first)}</small></div>
                      <div className="text-sm font-semibold text-warning-soft-foreground">Late by {r.lateMinutes} mins</div>
                      {monthForLates ? <Pill tone={monthLates(r.e._id) >= latesPerDay ? 'red' : 'amber'}>{monthLates(r.e._id)} lates this month{monthLates(r.e._id) >= latesPerDay ? ' · Absent triggered' : ''}</Pill> : null}
                    </Row>
                  ))}
                </CardContent></Card>
                <Card><CardHeader><CardTitle>No punch-out</CardTitle></CardHeader><CardContent data-testid="noout-card">
                  {!noOut.length ? <Empty title="Nobody is missing a punch-out">Everyone who punched in also punched out.</Empty> : null}
                  {noOut.map((r) => <Row key={r.e._id}><div className="flex min-w-0 flex-col"><span><PersonLink id={String(r.e._id)} name={r.e.name} month={date.slice(0, 7)} /> <GradeBadge grade={r.e.paygrade} size={18} /></span><small className="text-xs text-muted-foreground">In at {fmtTime12(r.first)}, no OUT punch on this day</small></div><Chip tone="a">counts toward {pol.missingOutCountBeforeAbsent} = 1 absent</Chip></Row>)}
                </CardContent></Card>
              </>
            ) : null}

            {tab === 'monthly' && mon ? (
              <>
                <div className="flex flex-wrap items-center gap-2"><NativeSelect aria-label="Month" data-testid="month-select" value={month} onChange={(e) => setMonth(e.target.value)}>{months.map((m) => <option key={m} value={m}>{ymLabel(m)}</option>)}</NativeSelect></div>
                {mon.range.failedDays.length ? <Banner tone="red">{mon.range.failedDays.length} day(s) could not be read ({mon.range.failedDays.slice(0, 4).join(', ')}{mon.range.failedDays.length > 4 ? ', ...' : ''}). Their numbers are missing, not zero.</Banner>
                  : mon.range.noPunchDays.length ? <Banner tone="amber" role="status">Nobody punched on {mon.range.noPunchDays.slice(0, 5).map(fmtDate).join(', ')}{mon.range.noPunchDays.length > 5 ? ', ...' : ''}. If those were working days, check the K40 sync.</Banner> : null}
                <p className="m-0 text-sm text-muted-foreground" data-testid="late-rule">Late to Absent rule: {S.lateCount(rawPolicy, mon.range.endDay)} lates count as 1 absent. {showEm ? `Early leaves and missing punch-outs follow their own counts (${pol.earlyLeaveCountBeforeAbsent} and ${pol.missingOutCountBeforeAbsent} = 1 absent). ` : ''}Red row: more than 3 absent. Amber row: close to the late limit.</p>
                <Card className="py-0"><Table data-testid="month-table" className={showEm ? 'min-w-[1100px]' : 'min-w-[860px]'}>
                  <TableHeader><TableRow><TableHead>Employee</TableHead><TableHead>Grade</TableHead><TableHead className="text-right">Present</TableHead><TableHead className="text-right">Late</TableHead><TableHead className="text-right">Late to Absent</TableHead><TableHead className="text-right">Absent</TableHead>
                    {showEm ? <><TableHead className="text-right">Early leaves</TableHead><TableHead className="text-right">No punch-out</TableHead><TableHead className="text-right">Early + no punch-out to Absent</TableHead></> : null}
                    <TableHead className="text-right">Deduction PKR</TableHead><TableHead className="text-right">Net Est.</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {!mon.rows.length ? <TableRow><TableCell colSpan={11}><Empty title="No tracked staff">Nobody has a K40 device id yet.</Empty></TableCell></TableRow> : null}
                    {mon.rows.map((r) => (
                      <TableRow key={r.e._id} className={r.tone === 'red' ? 'bg-destructive-soft' : r.tone === 'amber' ? 'bg-warning-soft/60' : ''}>
                        <TableCell><span className="flex items-center gap-2"><PAvatar name={r.e.name} size={24} /><PersonLink id={String(r.e._id)} name={r.e.name} month={month} /></span></TableCell>
                        <TableCell><GradeBadge grade={r.e.paygrade} size={20} /></TableCell>
                        <TableCell className="text-right">{r.s.present}{r.s.corrDays?.length ? <Chip tone="b" className="ml-1">{r.s.corrDays.length} corrected</Chip> : null}</TableCell>
                        <TableCell className="text-right">{r.s.late}</TableCell><TableCell className="text-right">{r.lateAbsentEquiv}</TableCell>
                        <TableCell className="text-right">{r.s.absent}{r.s.leavePaid ? <Chip className="ml-1">{r.s.leavePaid} leave</Chip> : null}{r.s.leaveAuto ? <Chip className="ml-1">{r.s.leaveAuto} taken automatically</Chip> : null}</TableCell>
                        {showEm ? <><TableCell className="text-right">{r.s.early ?? 0}</TableCell><TableCell className="text-right">{r.s.missingOut ?? 0}</TableCell><TableCell className="text-right">{r.emq.earlyEq + r.emq.missingOutEq}</TableCell></> : null}
                        <TableCell className="text-right">{fmtN(r.deduction)}</TableCell><TableCell className="text-right">{fmtN(r.netEst)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table></Card>
                <Card><CardHeader><CardTitle>Missing punch-outs and early leaves</CardTitle></CardHeader><CardContent data-testid="out-card">
                  {!mon.outList.length ? <Empty title="Nothing to excuse">No missing punch-outs or early leaves in {ymLabel(month)}{S.activeOn(pol, mon.range.endDay) ? '' : '. Department shift templates are not switched on yet, so these are not tracked'}.</Empty> : null}
                  {outShown.map((o) => (
                    <Row key={o.empId + o.date + o.kind}>
                      <div className="flex min-w-0 flex-col"><PersonLink id={String(o.empId)} name={o.name} month={month} /><small className="text-xs text-muted-foreground">{fmtDate(o.date)} · {o.kind === 'missingOut' ? 'No punch-out' : 'Left early'}{o.excused ? ' (excused: ' + (o.reason === 'machine_fault' ? 'Machine fault' : 'Genuine mistake') + ')' : ''}</small></div>
                      {o.excused ? <Button size="sm" disabled title="The portal never deletes a record. Take an excuse back in GRVY Ops (owners only).">Undo excuse</Button>
                        : <div className="flex flex-wrap gap-1.5"><Button size="sm" variant="outline" data-testid="excuse-machine" title={whyOff({ off: !corrOn })} onClick={() => void excuse(o, 'machine_fault')}>Machine fault</Button><Button size="sm" variant="outline" data-testid="excuse-mistake" title={whyOff({ off: !corrOn })} onClick={() => void excuse(o, 'genuine_mistake')}>Genuine mistake</Button></div>}
                    </Row>
                  ))}
                  {mon.outList.length > 8 ? <div className="pt-2.5"><Button size="sm" variant="outline" onClick={() => setAllEx(!allEx)}>{allEx ? 'Show fewer' : 'Show all ' + mon.outList.length}</Button></div> : null}
                  <p className="mb-0 mt-2.5 text-xs text-muted-foreground">An excuse stops the day counting toward the absent rule. It does not touch the K40 punch.</p>
                </CardContent></Card>
              </>
            ) : null}
          </>
        )}

      {dlg ? <CorrectDialog init={corrInit} onClose={() => setDlg(false)} onSaved={() => void load()} /> : null}
    </div>
  )
}

// ---- the "Correct a day" dialog ----
interface CS { pid: string; iso: string; what: 'add' | 'fix' | 'present' | 'unpaid'; punch: 'IN' | 'OUT'; time: string; from: string; reason: string; ack: boolean }
function CorrectDialog({ init, onClose, onSaved }: { init: { pid?: string; iso?: string }; onClose: () => void; onSaved: () => void }) {
  const att = useStore(useAttendanceStore)
  const today = useStoreState(useAttendanceStore, (a) => a.today)
  const allPeople = useStoreState(useAttendanceStore, (a) => a.people)
  const corrOn = useStoreState(useAttendanceStore, (a) => a.correctionsWriteOn)
  const people = useMemo(() => allPeople.filter((p) => isActiveEmployee(p) && String(p.k40UserId || '').trim()).sort((a, b) => String(a.name).localeCompare(String(b.name))), [allPeople])
  const [cs, setCs] = useState<CS>({ pid: init.pid || people[0]?._id || '', iso: init.iso || addDays(today, -1), what: 'add', punch: 'OUT', time: '19:00', from: '', reason: '', ack: false })
  const [cerr, setCerr] = useState('')
  const [cbusy, setCbusy] = useState(false)
  const [cpunches, setCpunches] = useState('')
  const [cexisting, setCexisting] = useState<Record<string, any> | null>(null) // eslint-disable-line @typescript-eslint/no-explicit-any
  const [cguard, setCguard] = useState<{ block: string; needsConfirm: boolean; text: string } | null>(null)
  const [rawList, setRawList] = useState<RawPunch[]>([])
  const set = (p: Partial<CS>) => setCs((c) => ({ ...c, ...p }))

  useEffect(() => {
    let live = true
    void (async () => {
      const e = att.people.find((p) => p._id === cs.pid)
      setCpunches(''); setCexisting(null); setCguard(null); setRawList([])
      if (!e || !cs.iso) return
      try {
        const m = await useAttendanceSource().getPerson(cs.iso, String(e.k40UserId).trim())
        const list = (Object.values(m || {}) as RawPunch[]).sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''))
        if (!live) return
        setRawList(list)
        setCpunches(list.length ? list.map((p) => `${String(p.type || 'in').toUpperCase()} ${fmtTime12(p.time)}`).join(', ') : 'No punches from the K40 on this day.')
      } catch { if (live) setCpunches('The K40 punches for this day could not be read.') }
      const ex = await att.correctionOf(cs.pid, cs.iso)
      if (live) setCexisting(ex && ex.status === 'active' ? ex : null)
      try { const g = await att.slipCheck(cs.pid, [cs.iso]); if (live) setCguard(g) } catch { if (live) setCguard({ block: '', needsConfirm: false, text: "Could not read this person's payslips, so it cannot be checked that this day is not already paid." }) }
    })()
    return () => { live = false }
  }, [att, cs.pid, cs.iso])

  const punchChoices = useMemo(() => rawList.map((p) => String(p.time || '').slice(0, 5)).filter((t) => /^\d{2}:\d{2}$/.test(t)).sort(), [rawList])
  // a sensible default: fixing an OUT starts on the last punch of the day, fixing an IN on the first
  useEffect(() => {
    if (cs.what !== 'fix') return
    if (!punchChoices.length) { if (cs.from) set({ from: '' }) }
    else if (!punchChoices.includes(cs.from)) set({ from: cs.punch === 'OUT' ? punchChoices[punchChoices.length - 1] : punchChoices[0] })
  }, [cs.what, cs.punch, cs.from, punchChoices])

  function input(raw: RawPunch[]): C.CorrInput {
    const t = { add: 'add_punch', fix: 'fix_time', present: 'day_present', unpaid: 'day_unpaid' }[cs.what] as C.CorrInput['type']
    const type = cs.punch === 'IN' ? 'in' : 'out'
    let ops: C.CorrOp[] = []
    if (cs.what === 'add') ops = [{ action: 'add', from: '', time: cs.time, punchType: type }]
    if (cs.what === 'fix') ops = [{ action: 'replace', from: cs.from || raw.find((p) => String(p.type || 'in').toLowerCase() === type)?.time || '', time: cs.time, punchType: type }]
    return { type: t, ops, reason: cs.reason }
  }
  async function saveCorr(mode?: 'void') {
    setCerr('')
    if (cguard?.block) return void setCerr(cguard.block)
    const L = cs.reason.trim().length
    if (mode !== 'void' && (L < 10 || L > 300)) return void setCerr(`The reason must be 10 to 300 characters (now ${L}).`)
    if (mode === 'void' && L < 10) return void setCerr('Write why this correction is void (10 to 300 characters) in the reason box.')
    if (mode !== 'void' && (cs.what === 'add' || cs.what === 'fix') && !cs.time) return void setCerr('Pick the time.')
    if (cguard?.needsConfirm && !cs.ack) return void setCerr('Tick "I understand" to correct a day in an approved payslip.')
    let raw = rawList
    const e = att.people.find((p) => p._id === cs.pid)
    if (e) { try { raw = Object.values((await useAttendanceSource().getPerson(cs.iso, String(e.k40UserId).trim())) || {}) as RawPunch[] } catch { raw = [] } }
    setCbusy(true)
    const r = await att.saveCorrection(cs.pid, cs.iso, mode === 'void' ? null : input(raw), { mode, voidReason: cs.reason, confirmApproved: cs.ack })
    setCbusy(false)
    if (r.ok) { onClose(); toast(mode === 'void' ? 'Correction voided. The K40 punches were never changed.' : 'Correction saved. The K40 punches were not changed.'); onSaved() } else setCerr(r.message)
  }

  return (
    <Dialog title="Correct a day" onClose={onClose} footer={<>
      <Button variant="outline" data-close onClick={onClose}>Cancel</Button>
      {cexisting ? <Button variant="destructive" disabled={cbusy} title={whyOff({ off: !corrOn })} onClick={() => void saveCorr('void')}>Void correction</Button> : null}
      <Button disabled={cbusy} data-testid="corr-save" title={whyOff({ off: !corrOn })} onClick={() => void saveCorr()}>Save correction</Button>
    </>}>
      <div className="grid gap-3 sm:grid-cols-2" data-testid="corr-form">
        <Field id="sbc-p" label="Employee" className="sm:col-span-2"><NativeSelect id="sbc-p" className="h-9" value={cs.pid} onChange={(e) => set({ pid: e.target.value })}>{people.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</NativeSelect></Field>
        <Field id="sbc-d" label="Day"><Input id="sbc-d" type="date" max={today} value={cs.iso} onChange={(e) => set({ iso: e.target.value })} /></Field>
        <div className="flex flex-col gap-1"><span className="text-sm font-medium">Machine punches (read only)</span><div className="min-h-8 rounded-lg border px-2.5 py-1.5 text-sm text-muted-foreground" data-testid="corr-punches">{cpunches}</div></div>
        <Field id="sbc-w" label="What" className="sm:col-span-2"><NativeSelect id="sbc-w" className="h-9" value={cs.what} onChange={(e) => set({ what: e.target.value as CS['what'] })}><option value="add">Add a missing punch (IN or OUT) at</option><option value="fix">Fix a wrong time</option><option value="present">Whole day present (machine down)</option><option value="unpaid">Unpaid day</option></NativeSelect></Field>
        {cs.what === 'fix' ? <Field id="sbc-f" label="Which punch is wrong" className="sm:col-span-2"><NativeSelect id="sbc-f" data-testid="corr-from" className="h-9" value={cs.from} onChange={(e) => set({ from: e.target.value })}>{!punchChoices.length ? <option value="">No machine punches on this day</option> : null}{punchChoices.map((t) => <option key={t} value={t}>{fmtTime12(t)}</option>)}</NativeSelect></Field> : null}
        {cs.what === 'add' || cs.what === 'fix' ? (
          <>
            <Field id="sbc-k" label={cs.what === 'fix' ? 'Right punch type' : 'Which punch'}><NativeSelect id="sbc-k" className="h-9" value={cs.punch} onChange={(e) => set({ punch: e.target.value as 'IN' | 'OUT' })}><option>IN</option><option>OUT</option></NativeSelect></Field>
            <Field id="sbc-t" label={cs.what === 'add' ? 'Add at' : 'Correct time'}><Input id="sbc-t" type="time" value={cs.time} onChange={(e) => set({ time: e.target.value })} /></Field>
          </>
        ) : null}
        <Field id="sbc-r" label="Reason (10 to 300 characters)" className="sm:col-span-2"><Textarea id="sbc-r" rows={3} maxLength={300} placeholder="What happened and who confirmed it" value={cs.reason} onChange={(e) => set({ reason: e.target.value })} /><div className="text-right text-xs text-muted-foreground">{cs.reason.length} / 300</div></Field>
      </div>
      {cguard?.block ? <Banner tone="red" className="mt-2.5">{cguard.block}</Banner>
        : cguard?.needsConfirm ? <div className="mt-2.5"><Banner tone="amber">{cguard.text}</Banner><label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={cs.ack} onChange={(e) => set({ ack: e.target.checked })} /> I understand</label></div> : null}
      {cexisting ? <div className="mt-3 flex flex-col gap-0.5 rounded-lg border p-2.5"><b className="text-sm">Existing correction</b><span className="text-sm">{C.TYPE_LABELS[cexisting.type as C.CorrType]}</span><span className="text-xs text-muted-foreground">Reason: {cexisting.reason}</span><div className="text-xs text-muted-foreground">History: {Array.isArray(cexisting.edits) ? cexisting.edits.length : 0} earlier change(s)</div></div> : null}
      <p className="mb-0 mt-2.5 text-xs text-muted-foreground">K40 data is never altered. A correction is a separate record that attendance reads on top of the machine punches.</p>
      <div role="alert" data-testid="corr-err" className="mt-2 min-h-4 text-sm text-destructive">{cerr}</div>
    </Dialog>
  )
}
