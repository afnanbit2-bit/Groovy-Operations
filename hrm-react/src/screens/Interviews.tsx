// Interviews (views/Interviews.vue): Upcoming, Week calendar and Done tabs, "Schedule interview", and a feedback dialog (rating 1 to 5, hire or no hire, a few words).
// Times are shown in plain 12-hour words ("3:00 pm"). Owners and managers only.
import { useEffect, useState } from 'react'
import { useRecruitmentStore } from '@hrm/stores/recruitment'
import * as R from '@hrm/logic/recruitment'
import { fmtDate, fmtTime12 } from '@hrm/logic/format'
import { Button } from '@kit/components/ui/button'
import { Card } from '@kit/components/ui/card'
import { Textarea } from '@kit/components/ui/textarea'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@kit/components/ui/table'
import { cn } from '@kit/lib/utils'
import { Dialog } from '~/ui/Dialog'
import { Empty } from '~/ui/Empty'
import { PageActions } from '~/ui/PageActions'
import { Pill } from '~/ui/Pill'
import { Segmented } from '~/ui/Segmented'
import { toast } from '~/ui/toast'
import { useAll } from '~/ui/live'
import { PAvatar } from '~/ui/people'
import { ScheduleDialog } from './ScheduleDialog'
import { recruitGate } from './hiring/parts'

type Tab = 'upcoming' | 'week' | 'past'
export function Interviews() {
  const rs = useAll(useRecruitmentStore)
  const [tab, setTab] = useState<Tab>('upcoming')
  const [wk, setWk] = useState(0)
  const [scheduling, setScheduling] = useState(false)
  const [selId, setSelId] = useState<string | null>(null)
  const [rating, setRating] = useState(0)
  const [rec, setRec] = useState('')
  const [fb, setFb] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { void rs.load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const upcoming = rs.ivs.filter((i) => i.status === 'Scheduled').sort(R.byWhen)
  const past = rs.ivs.filter((i) => i.status === 'Done').sort((a, b) => R.byWhen(b, a))
  const nameOf = (i: R.InterviewDoc) => rs.candOf(i.applicant)?.fullName || 'Candidate removed'
  const roleOf = (i: R.InterviewDoc) => rs.openingOf(i.opening)?.title || 'Opening removed'
  const canWrite = rs.isStaff && rs.writeOn
  const monday = R.addDays(R.mondayOf(rs.today), wk * 7)
  const days = R.WEEKDAYS.map((label, d) => {
    const iso = R.addDays(monday, d)
    return { label, iso, n: +iso.slice(8), today: iso === rs.today, evs: rs.ivs.filter((i) => i.date === iso).sort((a, b) => (a.time < b.time ? -1 : 1)) }
  })
  const sel = selId ? rs.ivs.find((i) => i._id === selId) ?? null : null
  function openFb(i: R.InterviewDoc) { setSelId(i._id!); setRating(i.rating || 0); setRec(i.recommendation || ''); setFb(i.feedback || ''); setErr('') }
  async function submit() {
    if (!sel) return
    if (!rating || !rec) { setErr('Pick a rating and a hire or no hire recommendation.'); return }
    setBusy(true)
    const r = await rs.submitFeedback(sel._id!, rating, rec, fb)
    setBusy(false)
    if (r.ok) { toast(r.message); setSelId(null) } else setErr(r.message)
  }

  const gate = recruitGate(rs, 'interviews', 'interviews')
  if (gate) return gate
  const list = tab === 'past' ? past : upcoming
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-3" data-testid="interviews">
      <PageActions>{canWrite ? <Button size="sm" data-testid="schedule-open" onClick={() => setScheduling(true)}>Schedule interview</Button> : null}</PageActions>
      <Segmented tabs label="Interviews" value={tab} onChange={setTab} attr="data-tab" className="max-w-lg" options={[{ value: 'upcoming', label: <>Upcoming <i className="not-italic opacity-70">{upcoming.length}</i></> }, { value: 'week', label: 'Week calendar' }, { value: 'past', label: <>Done <i className="not-italic opacity-70">{past.length}</i></> }]} />
      {tab === 'week' ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2"><b data-testid="week-range">{fmtDate(monday)} to {fmtDate(R.addDays(monday, 6))}</b>
            <span className="flex gap-2"><Button size="sm" variant="outline" data-wk="-1" onClick={() => setWk(wk - 1)}>Previous week</Button><Button size="sm" variant="outline" data-wk="0" onClick={() => setWk(0)}>This week</Button><Button size="sm" variant="outline" data-wk="1" onClick={() => setWk(wk + 1)}>Next week</Button></span></div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4 lg:grid-cols-7" data-testid="week">
            {days.map((d) => (
              <div key={d.iso} data-day={d.iso} className={cn('flex min-h-24 flex-col gap-1.5 rounded-lg border p-2', d.today && 'border-ring bg-accent/40')}>
                <h5 className="m-0 text-sm font-semibold">{d.label} <i className="not-italic font-normal text-muted-foreground">{d.n}</i></h5>
                {d.evs.map((i) => <button key={i._id} type="button" data-iv={i._id} onClick={() => openFb(i)} className={cn('flex flex-col rounded-md border p-1.5 text-left text-xs hover:border-ring', i.status === 'Done' ? 'bg-muted text-muted-foreground' : 'bg-card')}><b>{fmtTime12(i.time)}</b><span>{nameOf(i)}</span><small className="text-muted-foreground">{i.round}, {i.mode}</small></button>)}
                {!d.evs.length ? <small className="text-muted-foreground">Free</small> : null}
              </div>
            ))}
          </div>
        </>
      ) : (
        <Card className="gap-0 overflow-hidden py-0">
          <Table className="min-w-[780px]" data-testid={tab === 'past' ? 'iv-past' : 'iv-upcoming'}>
            <TableHeader><TableRow><TableHead>Candidate</TableHead><TableHead>Round</TableHead><TableHead>Interviewer</TableHead><TableHead>Mode</TableHead><TableHead>When</TableHead><TableHead>{tab === 'past' ? 'Result' : 'Status'}</TableHead></TableRow></TableHeader>
            <TableBody>
              {!list.length ? <TableRow><TableCell colSpan={6}><Empty title={tab === 'past' ? 'No finished interviews yet.' : 'No interviews booked.'}>{tab === 'past' ? 'Feedback appears here once an interview is marked done.' : 'Use Schedule interview to book one.'}</Empty></TableCell></TableRow> : null}
              {list.map((i) => (
                <TableRow key={i._id} tabIndex={0} data-row={i._id} className="cursor-pointer" onClick={() => openFb(i)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); openFb(i) } }}>
                  <TableCell><span className="flex items-center gap-2"><PAvatar name={nameOf(i)} size={28} /><span className="flex flex-col"><b>{nameOf(i)}</b><small className="text-muted-foreground">{roleOf(i)}</small></span></span></TableCell>
                  <TableCell>{i.round}</TableCell><TableCell>{i.interviewer}</TableCell><TableCell><Pill tone={i.mode === 'Phone' ? 'blue' : 'violet'}>{i.mode}</Pill></TableCell><TableCell>{R.whenOf(i, rs.today)}</TableCell>
                  <TableCell>{tab === 'past' ? <><Pill tone={i.recommendation === 'Hire' ? 'green' : 'red'}>{i.recommendation}</Pill> <span className="text-muted-foreground">{i.rating} of 5</span></> : <Pill tone={i.date === rs.today ? 'amber' : 'gray'}>{i.date === rs.today ? 'Today' : 'Scheduled'}</Pill>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {sel ? (
        <Dialog title={sel.status === 'Done' ? 'Interview feedback' : 'Interview for ' + nameOf(sel)} onClose={() => setSelId(null)}
          footer={<><Button variant="outline" data-close onClick={() => setSelId(null)}>Close</Button>{canWrite ? <Button disabled={busy} data-testid="fb-save" onClick={() => void submit()}>{sel.status === 'Done' ? 'Update feedback' : 'Submit feedback'}</Button> : null}</>}>
          <div data-testid="feedback-form" className="flex flex-col gap-1.5 text-sm">
            {([['Candidate', nameOf(sel)], ['Opening', roleOf(sel)], ['Round', sel.round], ['Interviewer', sel.interviewer], ['Mode', sel.mode], ['When', fmtDate(sel.date) + ', ' + fmtTime12(sel.time)]] as const).map(([k, v]) => <div key={k} className="flex justify-between gap-3"><span className="text-muted-foreground">{k}</span><span className="text-right">{v}</span></div>)}
            {canWrite ? (
              <>
                <div className="mt-2 text-xs font-semibold uppercase text-muted-foreground">Rating, 1 is weak and 5 is excellent</div>
                <div role="group" aria-label="Rating" className="flex gap-1.5">{[1, 2, 3, 4, 5].map((n) => <Button key={n} size="sm" variant={n === rating ? 'default' : 'outline'} aria-pressed={n === rating} data-rate={n} onClick={() => setRating(n)}>{n}</Button>)}</div>
                <div className="mt-2 text-xs font-semibold uppercase text-muted-foreground">Recommendation</div>
                <div role="group" aria-label="Recommendation" className="flex gap-1.5">{['Hire', 'No hire'].map((t) => <Button key={t} size="sm" variant={t === rec ? 'default' : 'outline'} aria-pressed={t === rec} data-rec={t} onClick={() => setRec(t)}>{t}</Button>)}</div>
                <div className="mt-2 text-xs font-semibold uppercase text-muted-foreground">Feedback</div>
                <Textarea rows={4} maxLength={1000} placeholder="What did you see? Keep it short and specific." aria-label="Feedback" data-testid="fb-text" value={fb} onChange={(e) => setFb(e.target.value)} />
              </>
            ) : (
              <><div className="mt-2 text-xs font-semibold uppercase text-muted-foreground">Feedback</div><p className="m-0">{sel.status === 'Done' ? sel.rating + ' of 5, ' + sel.recommendation.toLowerCase() + '. ' + sel.feedback : 'No feedback yet.'}</p></>
            )}
            {err ? <div role="alert" data-testid="fb-error" className="text-sm text-destructive">{err}</div> : null}
          </div>
        </Dialog>
      ) : null}
      {scheduling ? <ScheduleDialog onClose={() => setScheduling(false)} onDone={() => setScheduling(false)} /> : null}
    </div>
  )
}
