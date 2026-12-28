// The worker's own Attendance (views/WorkerAttendance.vue). Read-only: a worker cannot fix a day from here. A missing punch-out says so and points to Attendance Requests.
// Every judgement comes from the staff engine through stores/attendance.ts loadOwnMonth -> logic/workerAttendance.ts, so a number here is the number payroll uses. Copy says HR, never a name.
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { CheckCircle2 } from 'lucide-react'
import { dayShort, dowShort, type WorkerMonth } from '@hrm/logic/workerAttendance'
import { useAttendanceStore } from '@hrm/stores/attendance'
import { useMissedOutStore } from '@hrm/stores/missedOut'
import { Button } from '@kit/components/ui/button'
import { Card } from '@kit/components/ui/card'
import { cn } from '@kit/lib/utils'
import { useStore } from '~/bridge'
import { Banner } from '~/ui/Banner'
import { NeedsRules } from '~/ui/Empty'
import { Loading } from '~/ui/Loading'

const SHOWN = 10
type St = 'loading' | 'ready' | 'empty' | 'unset' | 'denied' | 'error'
const TAG: Record<string, string> = { amber: 'bg-warning-soft text-warning-soft-foreground', muted: 'bg-muted text-muted-foreground border', red: 'bg-destructive-soft text-destructive-soft-foreground font-semibold' }

export function WorkerAttendance() {
  const att = useStore(useAttendanceStore)
  const missedOut = useStore(useMissedOutStore)
  const [status, setStatus] = useState<St>('loading')
  const [m, setM] = useState<WorkerMonth | null>(null)
  const [showAll, setShowAll] = useState(false)

  const load = useCallback(async () => {
    setStatus('loading')
    try {
      await att.loadBase()
      if (att.baseStatus === 'denied') return void setStatus('denied')
      if (att.baseStatus !== 'ready') return void setStatus('error')
      const r = await att.loadOwnMonth()
      if (!r) return void setStatus('unset')
      setM(r)
      setStatus(r.hasAnyPunch ? 'ready' : 'empty')
      void missedOut.check(r) // one bell notice per missed punch-out day, best effort and silent
    } catch { setStatus('error') }
  }, [att, missedOut])
  useEffect(() => { void load() }, [load])

  const shown = m ? (showAll ? m.days : m.days.slice(0, SHOWN)) : []
  const hidden = m ? Math.max(0, m.days.length - SHOWN) : 0
  const centre = (title: string, text: string, testid: string) => <Card data-testid={testid} className="items-center gap-1.5 px-4 py-9 text-center"><b>{title}</b><span className="text-sm text-muted-foreground">{text}</span></Card>

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4" data-testid="attendance">
      {status === 'loading' ? <Loading label="Loading your attendance" />
        : status === 'denied' ? <NeedsRules title="This login cannot read attendance yet" text="The rules do not let this account read its own record." />
        : status === 'error' ? <Banner tone="red">Could not load your attendance. Check your connection and try again. <Button size="sm" variant="outline" className="ml-auto" data-testid="att-retry" onClick={() => void load()}>Try again</Button></Banner>
        : status === 'unset' ? centre('No days yet', 'Your attendance is not set up yet. Ask HR.', 'wa-unset')
        : m ? (
          <>
            {m.banner ? <Banner tone="red" data-testid="wa-banner" className="flex-col items-start gap-0.5 border-l-4"><strong>{m.banner}</strong><span className="text-sm text-muted-foreground">Ask HR to correct it from <Link className="font-semibold text-foreground underline underline-offset-4" to="/att-requests" data-testid="wa-link">Attendance Requests</Link>.</span></Banner> : null}

            {m.judged ? (
              <Card data-testid="wa-strip" aria-label="This month" className="gap-2.5 p-3.5">
                <div className="flex items-baseline justify-between gap-2"><h2 className="m-0 text-sm font-semibold">This month</h2><span className="text-sm text-muted-foreground">{m.monthLabel}</span></div>
                <div className="grid grid-cols-3 gap-2">
                  {m.counters.map((c) => (
                    <div key={c.key} data-counter={c.key} role="group" aria-label={`${c.label}, ${c.n} of ${c.limit}`} className={cn('flex min-w-0 flex-col gap-1.5 rounded-lg border p-2.5', c.live && c.n >= c.limit - 1 && c.n > 0 && 'border-warning/60')}>
                      <span className="text-xs text-muted-foreground">{c.label}</span>
                      <span className="text-xl font-semibold leading-none">{c.n} <small className="text-xs font-medium text-muted-foreground">of {c.limit}</small></span>
                      <div className="flex gap-1" aria-hidden="true">{Array.from({ length: c.limit }, (_, i) => <i key={i} className={cn('h-1.5 flex-1 rounded-sm border', i < c.n ? (c.live ? 'border-warning bg-warning' : 'border-dashed border-warning bg-transparent') : 'bg-muted')} />)}</div>
                      <span className="text-[11.5px] leading-tight text-muted-foreground">{c.sub}</span>
                    </div>
                  ))}
                </div>
                <p className="m-0 text-sm text-muted-foreground" data-testid="wa-rule">{m.hint ? m.hint + ' ' : ''}{m.rule}</p>
              </Card>
            ) : <p className="m-0 text-sm text-muted-foreground" role="status" data-testid="wa-unjudged">Your hours are shown below. Late and early marks are not available right now.</p>}

            {m.clean ? <div className="flex items-center gap-2.5 rounded-xl border bg-muted/50 p-3" data-testid="wa-clean"><CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden /><div><b>No problems this month.</b> <span className="text-muted-foreground">Every day is punched in and out.</span></div></div> : null}

            {status === 'empty' ? centre('No days yet', 'Your days show up here after your first punch.', 'wa-empty') : (
              <Card data-testid="own-days" aria-label="Days" className="gap-0 overflow-hidden py-0">
                <div className="flex items-center justify-between border-b px-3.5 py-3"><h2 className="m-0 text-sm font-semibold">Days</h2><span className="text-sm text-muted-foreground">Newest first</span></div>
                {shown.map((d) => (
                  <div key={d.date} data-day={d.date} data-kind={d.kind} className={cn('grid grid-cols-[78px_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 border-b px-3 py-2.5 text-[13px] sm:grid-cols-[92px_minmax(0,1fr)_auto] sm:px-3.5 sm:text-sm', (d.kind === 'off' || d.kind === 'leave') && 'bg-muted/50 text-muted-foreground', d.bar === 'amber' && 'border-l-[3px] border-l-warning bg-warning-soft/50', d.bar === 'red' && 'border-l-[5px] border-l-destructive bg-destructive-soft')}>
                    <div className="whitespace-nowrap text-muted-foreground"><b className={cn('font-semibold', d.bar === 'red' ? 'text-destructive' : 'text-foreground')}>{dowShort(d.date)}</b> {dayShort(d.date)}</div>
                    <div className={cn(d.bar === 'red' && 'font-semibold text-destructive')}>{d.line}</div>
                    <div className="text-right tabular-nums text-muted-foreground">{d.hours}</div>
                    {d.tags.length ? <div className="col-span-3 mt-1 flex flex-wrap items-center gap-2 sm:col-span-2 sm:col-start-2">{d.tags.map((t) => <span key={t.text} className={cn('inline-flex h-[22px] items-center whitespace-nowrap rounded-full px-2 text-xs font-medium', TAG[t.tone] ?? TAG.muted)}>{t.text}</span>)}{d.cost ? <span className="min-w-36 flex-1 text-xs text-muted-foreground">{d.cost}</span> : null}</div> : null}
                  </div>
                ))}
                {hidden && !showAll ? <button type="button" data-testid="wa-more" className="min-h-11 w-full border-0 border-t bg-transparent text-sm text-muted-foreground hover:bg-muted" onClick={() => setShowAll(true)}>Show earlier days ({hidden})</button> : null}
              </Card>
            )}
          </>
        ) : null}
    </div>
  )
}
