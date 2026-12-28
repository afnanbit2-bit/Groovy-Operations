// Overtime manager (views/Overtime.vue), ported 1:1. Who is waiting for overtime approval, day by day, in rupees: To approve (one card per person, a time ruler per day, bulk bar),
// By person (month calendar) and History (decided days, Undo). The maths is the main app's (logic/shifts.ts computeOt) and the rupee rate is the SAME function payroll's otSummary
// uses (S.otDayRate); logic/overtime.ts has the screen's own pure parts. Approve / Reject write overtime_approvals through stores/overtime.ts (decide, decideMany), reduce-only;
// a day inside a PAID payslip's period is locked, in the store as well as here.
import { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import * as S from '@hrm/logic/shifts'
import * as O from '@hrm/logic/overtime'
import { fmtDate, fmtTime12 } from '@hrm/logic/format'
import { isActiveEmployee } from '@hrm/logic/active'
import { whyOff } from '@hrm/data/offReasons'
import { useOvertimeStore } from '@hrm/stores/overtime'
import { useAttendanceStore } from '@hrm/stores/attendance'
import { Button } from '@kit/components/ui/button'
import { Card } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { ToggleButton } from '@kit/components/ui/toggle-button'
import { cn } from '@kit/lib/utils'
import { Banner } from '~/ui/Banner'
import { NeedsRules } from '~/ui/Empty'
import { Loading } from '~/ui/Loading'
import { NativeSelect } from '~/ui/NativeSelect'
import { Segmented } from '~/ui/Segmented'
import { useLive } from '~/ui/hooks'
import { GradeBadge } from '~/ui/people'
import { toast } from '~/ui/toast'
import { OtDayRow, OtState } from './overtime/parts'

type Tab = 'appr' | 'ppl' | 'hist'
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const dayLabel = (d: string) => DOW[new Date(d + 'T00:00:00Z').getUTCDay()] + ' ' + fmtDate(d).replace(/ \d{4}$/, '')
const short = (d: string) => fmtDate(d).replace(/ \d{4}$/, '')
const hmText = (m: number) => (m ? S.otHM(m) : '0 min')
const Avatar = ({ name }: { name: unknown }) => <span aria-hidden="true" className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">{O.initials(name)}</span>
const Spark = ({ g, pol }: { g: O.PersonGroup; pol: S.NormPolicy }) => (
  <span className="hidden h-6 items-end gap-0.5 sm:flex" aria-hidden="true">
    {[...g.items].reverse().slice(-8).map((i) => <i key={i.key} className={cn('block w-1.5 rounded-sm', i.state === 'approved' ? 'bg-success' : i.state === 'rejected' ? 'bg-muted-foreground/40' : 'bg-warning')} style={{ height: Math.max(12, (i.computed / (S.otCapFor(pol.ot, i.x.k) || 1)) * 100) + '%' }} />)}
  </span>
)

export function Overtime() {
  const ot = useLive(useOvertimeStore, (s) => [s.month, s.approvals, s.status, s.monthKey, s.policy, s.items, s.noGrade, s.running, s.unread, s.canApprove, s.writeOn])
  const att = useLive(useAttendanceStore, (s) => [s.people, s.today, s.baseStatus])
  const [tab, setTab] = useState<Tab>('appr')
  const [period, setPeriod] = useState<O.Period>('month')
  const [anchor, setAnchor] = useState('')
  const [dept, setDept] = useState('')
  const [q, setQ] = useState('')
  const [person, setPerson] = useState<string | null>(null)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [mins, setMins] = useState<Record<string, number>>({})
  const [sel, setSel] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState(false)

  const resetAnchor = (k: string) => setAnchor(att.today.slice(0, 7) === k ? att.today : O.monthLast(k))
  useEffect(() => { void ot.load().then(() => resetAnchor(ot.monthKey)) }, [ot]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ot.monthKey) resetAnchor(ot.monthKey) }, [ot.monthKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const months = (() => {
    const out: Array<{ v: string; l: string }> = []
    let m = att.today.slice(0, 7)
    for (let i = 0; i < 6; i++) {
      out.push({ v: m, l: `${MON[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}` })
      const y = +m.slice(0, 4), mm = +m.slice(5, 7)
      m = mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, '0')}`
    }
    return out
  })()
  const clearAll = () => setSel({})
  async function pickMonth(k: string) { clearAll(); setPerson(null); await ot.load(k) }

  const mult = ot.policy.ot.multiplier
  const win = O.windowOf(period, ot.monthKey, anchor || ot.monthKey + '-01')
  const winText = period === 'month' ? '' : short(win.from) + (win.from === win.to ? '' : ' to ' + short(win.to))
  const canStep = (dir: 1 | -1) => O.stepAnchor(period, ot.monthKey, anchor, dir) !== anchor
  const step = (dir: 1 | -1) => setAnchor(O.stepAnchor(period, ot.monthKey, anchor, dir))
  const depts = [...new Set(ot.items.map((i) => String(i.e.department || '').trim()).filter(Boolean))].sort()
  const matches = (i: O.DayItem) => (!dept || String(i.e.department || '').trim() === dept) && (!q.trim() || String(i.e.name || '').toLowerCase().includes(q.trim().toLowerCase()))
  const inView = ot.items.filter((i) => matches(i) && O.inWin(i.x.d, win))
  const draft = (i: O.DayItem) => mins[i.key] ?? i.computed
  const geoOf = (i: O.DayItem) => O.rulerGeo(i.x, ot.policy)
  const tot = O.totals(inView, mins, mult)
  const splitTotal = tot.waitingPkr + tot.approvedPkr + tot.rejectedPkr || 1
  const wpct = (n: number) => (n / splitTotal) * 100
  const periodWord = period === 'month' ? 'this month' : period === 'week' ? 'this week' : 'in this half'
  const waitingGroups = O.byPerson(inView.filter((i) => i.state === 'pending'))
  const everyone = O.byPerson(inView)
  const history = inView.filter((i) => i.state !== 'pending').sort((a, b) => b.x.d.localeCompare(a.x.d) || String(a.e.name).localeCompare(String(b.e.name)))
  const personItems = person ? ot.items.filter((i) => i.e._id === person).sort((a, b) => b.x.d.localeCompare(a.x.d)) : []
  const personEmp = personItems[0]?.e || (person ? att.people.find((e) => e._id === person) : null) || null
  const personTot = O.totals(personItems, mins, mult)
  const personRate = personItems.find((i) => i.rate > 0)?.rate || 0
  const cal = O.calendar(ot.monthKey, personItems)
  const sumPkr = (items: O.DayItem[]) => items.reduce((s, i) => s + O.dayPkr(i, i.state === 'pending' ? draft(i) : i.minutes, mult), 0)
  const sumMin = (items: O.DayItem[]) => items.reduce((s, i) => s + (i.state === 'pending' ? draft(i) : i.minutes), 0)
  const waitingOf = (g: O.PersonGroup) => g.items.filter((i) => i.state === 'pending')
  const selectable = (i: O.DayItem) => i.state === 'pending' && !i.locked && ot.canApprove
  const selected = ot.items.filter((i) => sel[i.key] && selectable(i))
  const selPkr = sumPkr(selected)
  const allSel = (g: O.PersonGroup) => { const w = waitingOf(g).filter(selectable); return w.length > 0 && w.every((i) => sel[i.key]) }
  function togglePerson(g: O.PersonGroup, on: boolean) {
    setSel((s) => { const n = { ...s }; waitingOf(g).filter(selectable).forEach((i) => (n[i.key] = on)); return n })
    if (on) setOpen((o) => ({ ...o, [g.e._id]: true }))
  }
  const goPerson = (id: string) => { setPerson(id); setTab('ppl') }
  const setTabTo = (t: Tab) => { setTab(t); if (t !== 'ppl') setPerson(null) }
  const dropKeys = (key: string) => { setMins((m) => { const n = { ...m }; delete n[key]; return n }); setSel((s) => { const n = { ...s }; delete n[key]; return n }) }

  async function decideOne(i: O.DayItem, st: 'approved' | 'rejected') {
    const v = draft(i)
    if (st === 'approved') {
      if (!(v > 0)) return toast('Set minutes above 0, or reject the day.')
      if (v > i.computed) return toast(`Minutes can only be reduced, not raised (most ${i.computed}).`)
    }
    const res = await ot.decide(i.e._id, i.x.d, st, st === 'approved' ? v : null)
    if (res.ok) dropKeys(i.key)
    toast(res.message)
  }
  async function decideSet(items: O.DayItem[], st: 'approved' | 'rejected') {
    if (busy) return
    const todo = items.filter(selectable)
    const skip = st === 'approved' ? todo.filter((i) => !(draft(i) > 0)).length : 0
    const go = todo.filter((i) => st === 'rejected' || draft(i) > 0)
    if (!go.length) return toast('Nothing to ' + (st === 'approved' ? 'approve' : 'reject') + '.')
    setBusy(true)
    try {
      const r = await ot.decideMany(go.map((i) => ({ empId: i.e._id, date: i.x.d, minutes: draft(i) })), st)
      go.forEach((i) => { if (ot.items.find((x) => x.key === i.key)?.state !== 'pending') dropKeys(i.key) })
      const w = st === 'approved' ? 'approved' : 'rejected'
      toast(r.failed ? `${r.done} ${w}, ${r.failed} not saved. ${r.message}` : `${r.done} day${r.done === 1 ? '' : 's'} ${w}.` + (skip ? ` ${skip} left, no minutes set.` : ''))
    } finally { setBusy(false) }
  }
  async function histDo(i: O.DayItem) {
    const a = O.historyAct(i)
    if (!a) return
    const res = await ot.decide(i.e._id, i.x.d, a.status, a.status === 'approved' ? a.minutes : null)
    toast(res.message)
  }
  const jump = (date: string) => (document.querySelector(`[data-day$="|${date}"]`) as HTMLElement | null)?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })

  const emps = att.people.filter(isActiveEmployee)
  const reasons = emps.map((p) => S.otEligible(p, ot.policy).reason)
  const notEligible = { top: reasons.filter((r) => r === 'grade').length, piece: reasons.filter((r) => r === 'piece').length }
  const o = ot.policy.ot
  const hrs = (m: number) => (m % 60 ? m + ' minutes' : m / 60 + (m === 60 ? ' hour' : ' hours'))
  const rule = `Overtime counts ${o.countFrom === 'afterThreshold' ? `from minute ${o.thresholdMinutes + 1} after the shift end` : `from the shift end, once the last punch-out is more than ${o.thresholdMinutes} minutes after it`}, rounded down to ${o.roundMinutes} minutes, up to ${o.offDayCapMinutes === o.dailyCapMinutes ? hrs(o.dailyCapMinutes) + ' a day' : `${hrs(o.dailyCapMinutes)} on weekdays and ${hrs(o.offDayCapMinutes)} on Sundays and holidays`}, at the person's own hourly rate (basic salary divided by ${ot.policy.workingDays} working days and by the paid shift hours). Grade ${o.minGrade} and above, and piece-rate workers, do not earn overtime. Approved minutes can only be lowered. Once a pay run is paid, its days are locked.`

  const dayRow = (i: O.DayItem, withHist?: boolean) => (
    <OtDayRow key={i.key} item={i} geo={geoOf(i)} minutes={draft(i)} selected={!!sel[i.key]} canApprove={ot.canApprove} writeOff={!ot.writeOn} mult={mult} dayLabel={dayLabel(i.x.d)}
      onMinutes={(v) => setMins((m) => ({ ...m, [i.key]: v }))} onSelect={(v) => setSel((s) => ({ ...s, [i.key]: v }))} onApprove={() => void decideOne(i, 'approved')} onReject={() => void decideOne(i, 'rejected')} onHist={withHist ? () => void histDo(i) : undefined} />
  )
  const Empty2 = ({ title, children }: { title: string; children: React.ReactNode }) => <Card className="items-center gap-1 px-4 py-8 text-center text-sm"><b>{title}</b><span className="text-muted-foreground">{children}</span></Card>

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-3" data-testid="overtime">
      {ot.status === 'loading' || ot.status === 'idle' ? <Loading label="Loading overtime" />
        : att.baseStatus === 'denied' ? <NeedsRules title="This login cannot read overtime" text="The rules let owners and managers read the people list and overtime approvals." />
        : ot.status === 'error' ? <Banner tone="red">Could not load overtime. Check your connection and try again.</Banner>
        : (
          <>
            {ot.unread ? <Banner tone="red">Overtime approvals could not be read, so no overtime is paid until they can be.</Banner> : null}

            <section data-testid="ot-summary" aria-label="Overtime in rupees" className="grid gap-2.5 md:grid-cols-3">
              <Card className="gap-0.5 p-3.5"><small className="text-xs text-muted-foreground">Waiting for approval</small><b data-testid="ot-waiting-pkr" className="text-2xl tabular-nums text-warning-soft-foreground"><i className="mr-1 text-sm not-italic text-muted-foreground">Rs</i>{Math.round(tot.waitingPkr).toLocaleString('en-US')}</b><em className="text-xs not-italic text-muted-foreground">{tot.waitingDays} day{tot.waitingDays === 1 ? '' : 's'}, {hmText(tot.waitingMin)} of overtime</em></Card>
              <Card className="gap-0.5 p-3.5"><small className="text-xs text-muted-foreground">Approved, goes to payroll</small><b data-testid="ot-approved-pkr" className="text-2xl tabular-nums"><i className="mr-1 text-sm not-italic text-muted-foreground">Rs</i>{Math.round(tot.approvedPkr).toLocaleString('en-US')}</b><em className="text-xs not-italic text-muted-foreground">{tot.approvedDays} day{tot.approvedDays === 1 ? '' : 's'}, {hmText(tot.approvedMin)} of overtime</em></Card>
              <Card className="gap-1.5 p-3.5"><small className="text-xs text-muted-foreground">Everything computed {periodWord}</small>
                <div role="img" aria-label={`Approved ${O.rs(tot.approvedPkr)}, waiting ${O.rs(tot.waitingPkr)}, rejected ${O.rs(tot.rejectedPkr)}`} className="flex h-2.5 overflow-hidden rounded-full bg-muted"><span className="bg-success" style={{ width: wpct(tot.approvedPkr) + '%' }} /><span className="bg-warning" style={{ width: wpct(tot.waitingPkr) + '%' }} /><span className="bg-muted-foreground/40" style={{ width: wpct(tot.rejectedPkr) + '%' }} /></div>
                <div className="flex flex-wrap gap-3 text-xs text-muted-foreground"><span className="flex items-center gap-1"><u className="size-2 rounded-sm bg-success no-underline" />Approved</span><span className="flex items-center gap-1"><u className="size-2 rounded-sm bg-warning no-underline" />Waiting</span><span className="flex items-center gap-1"><u className="size-2 rounded-sm bg-muted-foreground/40 no-underline" />Rejected</span></div>
              </Card>
            </section>

            <div className="flex flex-wrap items-center gap-2">
              <Segmented tabs label="View" attr="data-tab" value={tab} onChange={setTabTo} options={[{ value: 'appr', label: 'To approve' }, { value: 'ppl', label: 'By person' }, { value: 'hist', label: 'History' }]} />
              <Segmented label="Period" attr="data-period" value={period} onChange={setPeriod} options={[{ value: 'week', label: 'Week' }, { value: 'half', label: '15 days' }, { value: 'month', label: 'Month' }]} />
              {period !== 'month' ? (
                <span className="flex items-center gap-1.5 text-sm">
                  <Button size="sm" variant="outline" aria-label="Earlier" disabled={!canStep(-1)} onClick={() => step(-1)}>&lsaquo;</Button>
                  <span data-testid="ot-window">{winText}</span>
                  <Button size="sm" variant="outline" aria-label="Later" disabled={!canStep(1)} onClick={() => step(1)}>&rsaquo;</Button>
                </span>
              ) : null}
              <NativeSelect aria-label="Month" data-testid="ot-month" value={ot.monthKey} onChange={(e) => void pickMonth(e.target.value)}>{months.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}</NativeSelect>
              <span className="flex-1" />
              <NativeSelect aria-label="Department" data-testid="ot-dept" value={dept} onChange={(e) => setDept(e.target.value)}><option value="">All departments</option>{depts.map((d) => <option key={d} value={d}>{d}</option>)}</NativeSelect>
              <Input type="search" className="max-w-48" placeholder="Search name" aria-label="Search name" data-testid="ot-search" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>

            {tab === 'appr' ? (
              <div data-testid="ot-rows">
                {waitingGroups.length ? (
                  <div className="flex flex-col gap-2.5">
                    {waitingGroups.map((g) => {
                      const isOpen = !!open[g.e._id]
                      return (
                        <Card key={g.e._id} data-person={g.e._id} className="gap-0 overflow-hidden p-0">
                          <div className="flex flex-wrap items-center gap-2 p-2.5">
                            {ot.canApprove ? <input type="checkbox" className="size-4" aria-label={'Select all waiting days for ' + g.e.name} checked={allSel(g)} onChange={(e) => togglePerson(g, e.target.checked)} /> : null}
                            <button type="button" aria-expanded={isOpen} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 bg-transparent text-left" onClick={() => setOpen({ ...open, [g.e._id]: !isOpen })}>
                              {isOpen ? <ChevronDown className="size-4 shrink-0" /> : <ChevronRight className="size-4 shrink-0" />}
                              <Avatar name={g.e.name} />
                              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2"><b className="truncate">{g.e.name}</b><GradeBadge grade={g.e.paygrade} size={18} /><span className="w-full truncate text-xs text-muted-foreground">{g.e.department || 'No department'}, {waitingOf(g).length} day{waitingOf(g).length === 1 ? '' : 's'} waiting</span></span>
                              <Spark g={g} pol={ot.policy} />
                              <span className="flex flex-col items-end text-warning-soft-foreground"><b className="tabular-nums">{O.rs(sumPkr(waitingOf(g)))}</b><small className="text-xs text-muted-foreground">{S.otHM(sumMin(waitingOf(g)))}</small></span>
                            </button>
                            {ot.canApprove && waitingOf(g).some(selectable) ? <Button size="sm" data-pa={g.e._id} disabled={busy} title={whyOff({ off: !ot.writeOn })} onClick={() => void decideSet(waitingOf(g), 'approved')}>Approve all</Button> : null}
                          </div>
                          {isOpen ? (
                            <div className="border-t bg-muted/20">
                              <div className="flex flex-wrap gap-x-4 gap-y-1 px-3 py-2 text-xs text-muted-foreground">
                                {ot.policy.ot.countFrom === 'afterThreshold' ? <span className="flex items-center gap-1"><s className="inline-block size-2.5 rounded-sm border" style={{ background: 'repeating-linear-gradient(135deg, var(--border) 0 4px, transparent 4px 8px)' }} />First {ot.policy.ot.thresholdMinutes} min, unpaid</span> : null}
                                <span className="flex items-center gap-1"><s className="inline-block size-2.5 rounded-sm bg-warning-soft" />Computed</span>
                                <span className="flex items-center gap-1"><s className="inline-block size-2.5 rounded-sm bg-warning" />Approved. Click or drag the bar, or use the arrow keys.</span>
                              </div>
                              {waitingOf(g).map((i) => dayRow(i))}
                              <div className="border-t px-3 py-2"><Button variant="link" size="sm" onClick={() => goPerson(g.e._id)}>See {String(g.e.name).split(' ')[0]}'s whole month</Button></div>
                            </div>
                          ) : null}
                        </Card>
                      )
                    })}
                  </div>
                ) : <Empty2 title={ot.running ? 'All overtime is decided.' : 'Overtime is not being counted.'}>{ot.running ? 'New days appear here the morning after.' : O.statusText(ot.policy)}</Empty2>}
              </div>
            ) : tab === 'ppl' ? (
              <div>
                {person && personEmp ? (
                  <Card className="gap-0 overflow-hidden p-0">
                    <div className="flex flex-wrap items-center gap-2.5 border-b p-3">
                      <Button size="sm" variant="outline" data-back onClick={() => setPerson(null)}>Everyone</Button>
                      <Avatar name={personEmp.name} />
                      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2"><b className="text-base">{personEmp.name}</b><GradeBadge grade={personEmp.paygrade} size={18} /><span className="w-full text-xs text-muted-foreground">{personEmp.department || 'No department'}{personRate ? ', ' + O.rs(personRate) + ' an hour' : ''}</span></span>
                    </div>
                    <div role="grid" aria-label={'Overtime calendar, ' + ot.monthKey} className="grid grid-cols-7 gap-1 border-b p-2.5 text-center text-xs">
                      {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="font-medium text-muted-foreground">{d}</div>)}
                      {cal.map((c, n) => !c ? <div key={n} /> : c.item ? (
                        <button key={n} type="button" data-cal={c.date} aria-label={dayLabel(c.date) + ', ' + S.otHM(c.item.state === 'approved' ? c.item.minutes : c.item.computed) + ', ' + (c.item.state === 'pending' ? 'waiting' : c.item.state)} className={cn('flex min-h-11 cursor-pointer flex-col items-center rounded-md border p-1', c.item.state === 'approved' ? 'border-success/50 bg-success-soft' : c.item.state === 'pending' ? 'border-warning/50 bg-warning-soft' : 'bg-muted')} onClick={() => jump(c.date)}>
                          <b>{c.day}</b><span>{S.otHM(c.item.state === 'approved' ? c.item.minutes : c.item.computed)}</span>
                          <i className="mt-0.5 block h-1 w-full overflow-hidden rounded bg-background/60"><u className="block h-full bg-foreground/60" style={{ width: ((c.item.state === 'approved' ? c.item.minutes : c.item.computed) / (S.otCapFor(ot.policy.ot, c.item.x.k) || 1)) * 100 + '%' }} /></i>
                        </button>
                      ) : <div key={n} className="p-1"><b>{c.day}</b></div>)}
                    </div>
                    <div className="grid grid-cols-3 gap-2 border-b p-3 text-sm">
                      <div className="flex flex-col"><small className="text-xs text-muted-foreground">Approved this month</small><b data-testid="ot-person-approved">{O.rs(personTot.approvedPkr)}</b></div>
                      <div className="flex flex-col text-warning-soft-foreground"><small className="text-xs text-muted-foreground">Waiting</small><b>{O.rs(personTot.waitingPkr)}</b></div>
                      <div className="flex flex-col"><small className="text-xs text-muted-foreground">Overtime days</small><b>{personItems.length}</b></div>
                    </div>
                    <div>
                      {personItems.map((i) => dayRow(i, true))}
                      {!personItems.length ? <div className="px-4 py-6 text-center text-sm text-muted-foreground">No overtime this month.</div> : null}
                    </div>
                  </Card>
                ) : everyone.length ? (
                  <div className="flex flex-col gap-2.5">
                    {everyone.map((g) => (
                      <Card key={g.e._id} className="gap-0 p-0">
                        <button type="button" data-pp={g.e._id} className="flex cursor-pointer flex-wrap items-center gap-2.5 bg-transparent p-2.5 text-left" onClick={() => goPerson(g.e._id)}>
                          <Avatar name={g.e.name} />
                          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2"><b className="truncate">{g.e.name}</b><GradeBadge grade={g.e.paygrade} size={18} /><span className="w-full truncate text-xs text-muted-foreground">{g.e.department || 'No department'}, {g.items.length} overtime day{g.items.length === 1 ? '' : 's'}</span></span>
                          <Spark g={g} pol={ot.policy} />
                          <span className="flex flex-col items-end"><b className="tabular-nums">{O.rs(O.totals(g.items, mins, mult).approvedPkr)}</b><small className="text-xs text-muted-foreground">approved</small></span>
                          <span className="flex flex-col items-end text-warning-soft-foreground"><b className="tabular-nums">{O.rs(O.totals(g.items, mins, mult).waitingPkr)}</b><small className="text-xs text-muted-foreground">waiting</small></span>
                        </button>
                      </Card>
                    ))}
                  </div>
                ) : <Empty2 title="No overtime in this period.">Try the whole month, or another month.</Empty2>}
              </div>
            ) : (
              <div data-testid="ot-history">
                {history.length ? (
                  <Card className="gap-0 overflow-hidden p-0">
                    {history.map((i) => (
                      <div key={i.key} data-hist={i.key} className="grid grid-cols-1 items-center gap-x-3 gap-y-1 border-t px-3 py-2.5 text-sm first:border-t-0 md:grid-cols-[minmax(0,1.5fr)_auto_minmax(0,1fr)_auto]">
                        <div className="flex min-w-0 flex-col"><b>{i.e.name}</b><small className="text-xs text-muted-foreground">{dayLabel(i.x.d)}, out {fmtTime12(i.x.last)}, {O.KIND_TEXT[i.x.k] ? O.KIND_TEXT[i.x.k] + ', ' : ''}computed {S.otHM(i.computed)}</small></div>
                        <div><OtState state={i.state}>{i.state === 'approved' ? 'Approved ' + S.otHM(i.minutes) : 'Rejected'}</OtState></div>
                        <div className="flex flex-col">{i.state === 'approved' ? <b>{O.rs(O.dayPkr(i, i.minutes, mult))}</b> : <span className="text-muted-foreground">Not paid</span>}<small className="text-xs text-muted-foreground">by {i.ap?.byName || i.ap?.by || '?'}</small></div>
                        <div className="md:text-right">
                          {i.locked ? <span data-testid="ot-locked" className="text-xs text-muted-foreground">Locked</span>
                            : ot.canApprove && O.historyAct(i) ? <Button size="sm" variant="outline" data-undo={i.key} onClick={() => void histDo(i)}>{O.historyAct(i)!.label}</Button> : null}
                        </div>
                      </div>
                    ))}
                  </Card>
                ) : <Empty2 title="No decisions in this period.">Approved and rejected days show here.</Empty2>}
              </div>
            )}

            {selected.length && ot.canApprove ? (
              <div role="region" aria-label="Selected days" data-testid="ot-bulk" className="sticky bottom-3 z-10 flex flex-wrap items-center gap-2 rounded-xl border bg-card px-3 py-2 shadow-lg">
                <span className="mr-auto text-sm"><b>{selected.length} day{selected.length === 1 ? '' : 's'}</b> selected, {O.rs(selPkr)}</span>
                <Button size="sm" data-ba disabled={busy} title={whyOff({ off: !ot.writeOn })} onClick={() => void decideSet(selected, 'approved')}>Approve</Button>
                <Button size="sm" variant="outline" data-br disabled={busy} title={whyOff({ off: !ot.writeOn })} onClick={() => void decideSet(selected, 'rejected')}>Reject</Button>
                <Button size="sm" variant="ghost" data-bc onClick={clearAll}>Clear</Button>
              </div>
            ) : null}

            <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground" data-testid="ot-rule">
              <p className="m-0">{rule}</p>
              <details data-testid="no-grade" className="mt-2">
                <summary className="cursor-pointer">No grade set: cannot earn overtime ({ot.noGrade.length})</summary>
                <ul className="mb-0 mt-1.5 list-disc pl-5">
                  {ot.noGrade.map((p) => <li key={p.id}><b>{p.name}</b>, {p.department || 'No department'}{p.grade ? ': grade "' + p.grade + '" is not a grade' : ''}. Set a grade on the employee record first.</li>)}
                  {!ot.noGrade.length ? <li>Everyone has a grade.</li> : null}
                </ul>
                <p className="mb-0 mt-1.5">Not eligible by rule: {notEligible.top} {notEligible.top === 1 ? 'person' : 'people'} at {ot.policy.ot.minGrade} and above, and {notEligible.piece} piece-rate {notEligible.piece === 1 ? 'worker' : 'workers'}.</p>
              </details>
            </div>
          </>
        )}
    </div>
  )
}
