// Leave requests by workers (views/LeaveSelf.vue), ported 1:1. A worker: balances, "Ask for leave" and "Your requests". An owner or manager: the queue of requests workers sent
// themselves, with a link to Approvals. Leave not switched on: "not switched on yet", nothing is written. Without the owner-written copy of the rules the days left are not shown.
// Worker copy says HR, never a name, and a worker never sees a loan or grade limit.
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Plus } from 'lucide-react'
import { PAID_TYPES, TYPE_NAME, halfDaysOf, nf, plural } from '@hrm/logic/leaveBoard'
import { autoReason, dayWords } from '@hrm/logic/leaveWords'
import { LEAVE_TYPE_INFO, type LeaveInput } from '@hrm/logic/leave'
import { whenText } from '@hrm/logic/dates'
import { whyOff } from '@hrm/data/offReasons'
import { useLeaveStore } from '@hrm/stores/leave'
import { usePersonNamesStore } from '@hrm/stores/personNames'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { cn } from '@kit/lib/utils'
import { useVue } from '~/bridge'
import { REFUSED_TEXT, useSendRefused } from '~/lib/sendRefused'
import { session } from '~/shell/session'
import { Banner } from '~/ui/Banner'
import { Empty, NeedsRules } from '~/ui/Empty'
import { Icon } from '~/ui/Icon'
import { Loading } from '~/ui/Loading'
import { Pill } from '~/ui/Pill'
import { useFeature, useLive } from '~/ui/hooks'
import { LaPill, LeaveAv, LeaveCells, LeaveForm, LeaveWords, TYPE_COLOR, spanText } from './leave/parts'

const H3 = ({ children }: { children: React.ReactNode }) => <h3 className="m-0 text-base font-semibold">{children}</h3>
const Hint = ({ children, className, ...rest }: { children: React.ReactNode; className?: string } & React.HTMLAttributes<HTMLParagraphElement>) => <p {...rest} className={cn('m-0 text-sm text-muted-foreground', className)}>{children}</p>
const Note = ({ children, warn, ...rest }: { children: React.ReactNode; warn?: boolean; role?: 'alert' | 'status'; 'data-testid'?: string }) => <Banner tone={warn ? 'amber' : 'gray'} {...rest}>{children}</Banner>
const Tag = ({ type, children }: { type: 'annual' | 'casual' | 'sick'; children: React.ReactNode }) => <b className="inline-flex items-center gap-1.5 font-semibold"><i className="size-2.5 rounded-sm" style={{ background: TYPE_COLOR[type] }} />{children}</b>

export function LeaveSelf() {
  const lv = useLive(useLeaveStore, (s) => [s.rows, s.people, s.status, s.state, s.policy, s.autoStatus, s.error, s.joins, s.adjustments, s.absences, s.today])
  const role = useVue(session.role)
  const sessionName = useVue(session.name)
  const navigate = useNavigate()
  const selfOn = useFeature('selfService')
  const [empId, setEmpId] = useState('')
  const [ownName, setOwnName] = useState('')
  const formCard = useRef<HTMLDivElement>(null)
  const worker = role === 'worker'

  useEffect(() => {
    let live = true
    void (async () => {
      await lv.load(true)
      const id = (await lv.myEmpId()) || ''
      const nm = await usePersonNamesStore().ownName()
      if (live) { setEmpId(id); setOwnName(nm) }
    })()
    return () => { live = false }
  }, [lv])

  const mine = lv.rows.filter((r) => r.employeeId === empId)
  const bal = lv.balanceFor(empId)
  const held = lv.annualHeld(empId)
  const tiles = PAID_TYPES.filter((t) => t !== 'annual' || !held)
  const known = lv.state === 'on'
  const yearStart = lv.policy.yearStart
  const halvesBy = { annual: halfDaysOf(mine, empId, 'annual', lv.year, yearStart), casual: halfDaysOf(mine, empId, 'casual', lv.year, yearStart), sick: halfDaysOf(mine, empId, 'sick', lv.year, yearStart) }
  const waiting = mine.filter((r) => r.status === 'pending')
  const history = mine.filter((r) => r.status !== 'pending')
  const events = lv.autoEvents(empId)
  const autoLive = lv.autoWanted
  const left = (t: 'annual' | 'casual' | 'sick') => (bal[t].allowance == null ? 0 : Math.max(0, bal[t].remaining ?? 0))
  const finished = autoLive && lv.policy.allowance.casual != null && left('casual') <= 0 && (held || (lv.policy.allowance.annual != null && left('annual') <= 0))
  const annualDone = autoLive && !finished && !held && lv.policy.allowance.annual != null && left('annual') <= 0
  const reversedN = events.filter((e) => e.reversed).length
  const upcoming = lv.state === 'upcoming'
  const queue = lv.rows.filter((r) => !r.onBehalf && r.status === 'pending')
  const [refused, noteRefusal] = useSendRefused('leave')
  const send = async (i: LeaveInput) => { const r = await lv.submitSelf(i, selfOn); noteRefusal(r); return r }
  const toForm = () => formCard.current?.scrollIntoView?.({ block: 'start' })
  const tileTone = (t: (typeof PAID_TYPES)[number]) => (known && bal[t].allowance != null ? ((bal[t].remaining ?? 0) <= 0 ? 'border-destructive/50' : (bal[t].remaining ?? 0) <= 1 ? 'border-warning/60' : '') : '')

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-3" data-testid="leave-self">
      {lv.status === 'loading' || lv.status === 'idle' ? <Loading label="Loading your leave" />
        : lv.status === 'error' ? <Banner tone="red">{lv.error}</Banner>
        : worker ? (
          <div className="flex flex-col gap-3" data-testid="my-leave">
            <Card className="gap-3 p-4">
              <div className="flex items-center gap-3"><LeaveAv name={ownName || sessionName} size={44} /><div><div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Leave</div><h2 className="m-0 text-lg font-semibold">My leave</h2></div></div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                {upcoming || known ? <Hint className="min-w-60 flex-1" data-testid="rule-line">{upcoming ? 'How leave works at GRVY. Your days left show here when leave opens.' : 'Your days left for ' + lv.year + ', and how leave works at GRVY.'}</Hint> : <span className="flex-1" />}
                {lv.state === 'on' ? <Button size="lg" data-testid="request-leave" onClick={toForm}><Plus />Request leave</Button> : null}
              </div>
            </Card>
            {lv.state === 'off' ? <NeedsRules title="Leave is not switched on yet" text="Leave requests open when an owner switches leave on in Policy Engine. Until then nothing can be sent here, and nothing is saved. Ask HR if you need time off." />
              : lv.state === 'unknown' ? <NeedsRules title="Your leave days are not shown here yet" text="The yearly days have not been made visible to workers yet, so what is left cannot be worked out. What you have used and what is waiting is below. Nothing can be sent from here yet." />
              : upcoming ? <Banner tone="gray" data-testid="leave-opens" className="gap-3"><Icon name="cal" size={18} /><div><b>Leave opens on {dayWords(lv.policy.from)}</b><div className="text-sm text-muted-foreground">You can read the rules below. Your days left will show here from that day.</div></div></Banner> : null}

            {lv.state === 'on' || upcoming ? <LeaveWords pol={lv.policy} today={lv.today} join={lv.joinOf(empId)} /> : null}

            {lv.state === 'on' || lv.state === 'unknown' ? (
              <Card className="gap-3 p-4" data-testid="leave-balances">
                <H3>Your days left</H3>
                <Hint>Leave year {lv.year}. Each square is a half-day. Solid: requested. Striped: taken automatically.</Hint>
                {finished ? <Note warn role="alert" data-testid="leave-finished"><Icon name="alert" size={16} /><span>Both leave types are finished. The next absence is cut from pay.</span></Note>
                  : annualDone ? <Note role="status"><Icon name="info" size={16} /><span>Annual is finished. The next absence comes off Casual.</span></Note>
                  : known && !lv.policy.autoDeduct ? <Note role="status"><Icon name="info" size={16} /><span>Leave is used only when you send a request. An absence without one is cut from pay.</span></Note> : null}
                {known && lv.autoWanted && lv.autoStatus === 'unread' ? <Note warn role="status" data-testid="auto-unread"><Icon name="alert" size={16} /><span>Your attendance days could not be read just now, so days taken automatically are not counted below. Try again in a moment.</span></Note> : null}
                <div className="grid gap-2.5 sm:grid-cols-3">
                  {tiles.map((t) => (
                    <div key={t} data-card={t} className={cn('flex flex-col gap-1.5 rounded-lg border p-3', tileTone(t))} style={{ borderTopColor: TYPE_COLOR[t], borderTopWidth: 3 }}>
                      <div className="flex items-center gap-1.5 text-sm font-medium"><span className="size-2.5 rounded-sm" style={{ background: TYPE_COLOR[t] }} /> {TYPE_NAME[t]}</div>
                      {known ? (
                        <>
                          <div className="text-2xl font-semibold tabular-nums">{nf(left(t))}<small className="ml-1 text-xs font-normal text-muted-foreground">{bal[t].allowance == null ? 'not available' : 'left of ' + nf(bal[t].allowance ?? 0)}</small></div>
                          {bal[t].allowance != null ? <LeaveCells line={bal[t]} type={t} /> : null}
                          <div className="text-xs text-muted-foreground">{nf(bal[t].used)} requested, {nf(bal[t].auto)} taken automatically{bal[t].pending ? ', ' + nf(bal[t].pending) + ' waiting' : ''}{bal[t].allowance != null && left(t) <= 0 ? <>. <b>All used.</b></> : null}</div>
                          {halvesBy[t] ? <div className="text-xs text-muted-foreground">{halvesBy[t]} half-day{halvesBy[t] === 1 ? '' : 's'} taken so far</div> : null}
                        </>
                      ) : <div className="text-xs text-muted-foreground">Used {nf(bal[t].used)} · Waiting {nf(bal[t].pending)}</div>}
                    </div>
                  ))}
                </div>
              </Card>
            ) : null}

            {lv.state === 'on' ? (
              <Card className="gap-3 p-4" data-testid="ask-leave"><div id="ask-leave" ref={formCard} tabIndex={-1} className="flex flex-col gap-3 outline-none">
                <H3>Ask for leave</H3><Hint>Your request goes to HR, who approve or decline it. Once sent, only HR can change it.</Hint>
                {refused ? <Note warn role="alert" data-testid="send-refused"><Icon name="alert" size={16} /><span>{REFUSED_TEXT.leave}</span></Note>
                  : <LeaveForm empId={empId} empName={ownName || sessionName} submit={send} tip={whyOff({ off: !selfOn })} />}
              </div></Card>
            ) : null}

            {known && lv.autoWanted ? (
              <Card className="gap-3 p-4" data-testid="auto-days">
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div><H3>Days taken automatically</H3><Hint>You were absent and no request was sent. Newest first. HR can reverse a day taken by mistake.</Hint></div>
                  <LaPill tone="n">{events.length - reversedN} {events.length - reversedN === 1 ? 'absence' : 'absences'}{reversedN ? ', ' + reversedN + ' reversed' : ''}</LaPill>
                </div>
                <div className="flex flex-col">
                  {events.map((e) => (
                    <div key={e.d} data-auto={e.d} className={cn('grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-0.5 border-t py-2 text-sm', e.reversed && 'opacity-70')}>
                      <span className="flex items-center gap-1.5">{e.taken[0] ? <i className="size-2.5 rounded-sm" style={{ background: TYPE_COLOR[e.taken[0].type] }} /> : null}<b>{dayWords(e.d)}</b></span>
                      {e.reversed ? <LaPill tone="n">Reversed</LaPill> : e.taken[0] ? <LaPill tone="auto">Came off {TYPE_NAME[e.taken[0].type]}</LaPill> : <LaPill tone="r">Cut from pay</LaPill>}
                      <small className="col-span-2 text-xs text-muted-foreground">{autoReason(e, lv.policy)}</small>
                    </div>
                  ))}
                  {!events.length ? <Empty title="Nothing taken automatically">Days appear here if you are absent and no request was sent.</Empty> : null}
                </div>
              </Card>
            ) : null}

            {lv.state === 'on' || lv.state === 'unknown' ? (
              <>
                <Card className="gap-2 p-4">
                  <H3>Waiting for approval</H3><Hint>These count against your balance until someone decides.</Hint>
                  {waiting.map((r) => (
                    <div key={r._id} data-leave={r._id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2 text-sm">
                      <div className="flex flex-col"><Tag type={r.type}>{LEAVE_TYPE_INFO[r.type].label} · {spanText(r)}</Tag><small className="text-xs text-muted-foreground">{r.halfDay ? 'Half day (0.5)' : plural(r.days, 'day')}</small></div>
                      <LaPill tone="a">Pending</LaPill>
                    </div>
                  ))}
                  {!waiting.length ? <Empty title="Nothing waiting">New requests show here until they are approved.</Empty> : null}
                </Card>
                <Card className="gap-2 p-4">
                  <H3>History</H3><Hint>Newest first.</Hint>
                  {history.map((r) => (
                    <div key={r._id} data-leave={r._id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2 text-sm">
                      <div className="flex flex-col"><Tag type={r.type}>{LEAVE_TYPE_INFO[r.type]?.label || r.type} · {spanText(r)}</Tag><small className="text-xs text-muted-foreground">{r.halfDay ? 'Half day (0.5)' : plural(r.days, 'day')}</small></div>
                      <LaPill tone={r.status === 'approved' ? 'o' : 'n'}>{r.status === 'approved' ? 'Approved' : r.status === 'rejected' ? 'Declined' : 'Cancelled'}</LaPill>
                    </div>
                  ))}
                  {!history.length ? <Empty title="No leave taken yet">Approved days will show here.</Empty> : null}
                </Card>
              </>
            ) : null}
          </div>
        ) : lv.state !== 'on' ? <NeedsRules title="Leave is not switched on yet" text="Leave is off in Policy Engine, so there is no queue and nothing is saved." />
        : (
          <Card>
            <CardHeader><CardTitle>Queue entry: requests sent by workers</CardTitle></CardHeader>
            <CardContent className="flex flex-col gap-2">
              {queue.map((r) => (
                <div key={r._id} className="flex flex-wrap items-center gap-2 border-b pb-2 text-sm last:border-b-0">
                  <div className="flex min-w-0 flex-1 flex-col"><b>{lv.nameOf(r)}</b><small className="text-xs text-muted-foreground">{LEAVE_TYPE_INFO[r.type].label}, {whenText(r.from)}{r.to !== r.from ? ' to ' + whenText(r.to) : ''}, {r.halfDay ? 'half day' : r.days + ' day' + (r.days === 1 ? '' : 's')}. Sent by the worker.</small></div>
                  <Pill tone="amber">Pending</Pill>
                  <Button size="sm" variant="outline" onClick={() => navigate('/leave')}>Open in Approvals</Button>
                </div>
              ))}
              {!queue.length ? <Empty title="No worker requests">When a worker sends one, it waits here and in Leave, Approvals.</Empty> : null}
            </CardContent>
          </Card>
        )}
    </div>
  )
}
