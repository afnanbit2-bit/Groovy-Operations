// Home per role (views/Home.vue + components/WorkerHomeCards.vue). Greeting and live clock, KPI cards (owner / manager) or the worker cards, the important-notice banner,
// Announcements, Reports (3 tiles), Needs your decision, Quickies. Every number comes from a store that has loaded; where the data is not available to this person
// or cannot be read, the card shows a dash and says why, never an invented figure. Worker copy says "HR", not a person's name.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { ArrowRight, Lock } from 'lucide-react'
import { audienceKind } from '@hrm/logic/announcements'
import { LEAVE_TYPE_INFO, addDays, annualStartLine, leaveYearWords, todayKarachi } from '@hrm/logic/leave'
import { dayShort, dayWords, homeRule } from '@hrm/logic/leaveWords'
import { PAID_TYPES, TYPE_NAME, nf } from '@hrm/logic/leaveBoard'
import { whenText, stamp, clock12 } from '@hrm/logic/dates'
import { DEFAULT_FILTERS } from '@hrm/logic/reports'
import { pkr, slipPeriod, slipStatus } from '@hrm/logic/payslip'
import { isActiveEmployee } from '@hrm/logic/active'
import { outCount } from '@hrm/logic/attendance'
import { kioskAllowed } from '@hrm/logic/kiosk'
import { advanceCard, leaveCard, loanCard, rs } from '@hrm/logic/homeCards'
import { upcoming } from '@hrm/logic/birthdays'
import { useBirthdaysStore } from '@hrm/stores/birthdays'
import { useReportsStore, type Run } from '@hrm/stores/reports'
import { useMeStore } from '@hrm/stores/me'
import { usePersonNamesStore } from '@hrm/stores/personNames'
import { greetName } from '~/lib/greet'
import { useLeaveStore } from '@hrm/stores/leave'
import { useEmployeesStore } from '@hrm/stores/employees'
import { useRequestsStore } from '@hrm/stores/requests'
import { usePayslipsStore } from '@hrm/stores/payslips'
import { useKioskStore } from '@hrm/stores/kiosk'
import { useAttendanceStore } from '@hrm/stores/attendance'
import { useAnnouncementsStore } from '@hrm/stores/announcements'
import { useNotificationsStore } from '@hrm/stores/notifications'
import { useLoansStore } from '@hrm/stores/loans'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { cn } from '@kit/lib/utils'
import { useStore, useStoreState, useVue } from '~/bridge'
import { session } from '~/shell/session'
import { useFeature } from '~/ui/hooks'
import { Banner } from '~/ui/Banner'
import { Empty } from '~/ui/Empty'
import { Icon } from '~/ui/Icon'
import { Loading } from '~/ui/Loading'
import { PAvatar, GradeBadge } from '~/ui/people'
import { Pill } from '~/ui/Pill'
import { ReportTile } from '~/ui/ReportTile'
import { toast } from '~/ui/toast'

const DASH = '-'
const show = (v: number | null | undefined) => (v == null ? DASH : String(v))

function Kpi({ icon, label, value, sub, subTone, onGo, testid, disabled }: { icon: string; label: string; value: ReactNode; sub: string; subTone?: 'amber'; onGo?: () => void; testid?: string; disabled?: boolean }) {
  const go = !!onGo && !disabled
  return (
    <div data-testid={testid} {...(go ? { role: 'link', tabIndex: 0, onClick: onGo, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter') onGo() } } : {})}
      className={cn('flex min-w-0 flex-col gap-1 rounded-xl border bg-card p-3', go && 'cursor-pointer hover:border-ring')}>
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon name={icon} size={14} />{label}</span>
      <span className="text-2xl font-semibold leading-none">{value}</span>
      <span className={cn('text-xs', subTone === 'amber' ? 'text-warning-soft-foreground' : 'text-muted-foreground')}>{sub}</span>
    </div>
  )
}

function WCard({ icon, title, testid, tone, right, to, children }: { icon: string; title: string; testid: string; tone?: 'wait' | 'deny'; right?: ReactNode; to?: string; children: ReactNode }) {
  const inner = (
    <>
      <CardHeader className="flex-row items-center gap-2"><Icon name={icon} size={16} /><CardTitle className="flex-1 text-sm">{title}</CardTitle>{right}</CardHeader>
      <CardContent className={cn('flex flex-col gap-2.5', tone === 'deny' && 'flex-row items-center gap-2 text-sm text-muted-foreground')}>{children}</CardContent>
    </>
  )
  return to ? <Link to={to} data-testid={testid} className="block rounded-xl no-underline outline-none focus-visible:ring-3 focus-visible:ring-ring/50"><Card className="h-full hover:border-ring">{inner}</Card></Link> : <Card data-testid={testid}>{inner}</Card>
}
const Bar = ({ pct, label }: { pct: number; label?: string }) => <div role={label ? 'img' : undefined} aria-label={label} className="h-2 overflow-hidden rounded-full bg-muted"><i className="block h-full rounded-full bg-primary" style={{ width: pct + '%' }} /></div>
const Kv = ({ k, children }: { k: string; children: ReactNode }) => <div className="flex justify-between gap-2 text-sm"><span className="text-muted-foreground">{k}</span><b>{children}</b></div>
const Go = ({ children }: { children: string }) => <span className="inline-flex items-center gap-1 text-sm font-medium text-primary">{children}<ArrowRight className="size-3.5" /></span>

/** WorkerHomeCards.vue: My loan, My advances, My leave, Upcoming birthdays. Each has its own load and states, so one refused read never blanks the others. */
function WorkerCards({ children }: { children: ReactNode }) {
  const ls = useStore(useLoansStore); const rq = useStore(useRequestsStore); const lv = useStore(useLeaveStore); const bs = useStore(useBirthdaysStore)
  const selfOn = useFeature('selfService')
  const myStatus = useStoreState(useLoansStore, (s) => s.myStatus); const myRows = useStoreState(useLoansStore, (s) => s.myRows)
  const advStatus = useStoreState(useRequestsStore, (s) => s.advStatus); const adv = useStoreState(useRequestsStore, (s) => s.adv)
  const lvStatus = useStoreState(useLeaveStore, (s) => s.status); const lvState = useStoreState(useLeaveStore, (s) => s.state)
  const [myEmp, setMyEmp] = useState('')
  const leaveData = useStoreState(useLeaveStore, (s) => (s.state === 'on' && s.status === 'ready' && myEmp ? leaveCard(s.policy, s.rows, myEmp, s.year, todayKarachi(), s.balanceFor(myEmp), s.annualHeld(myEmp)) : null))
  const lvYear = useStoreState(useLeaveStore, (s) => leaveYearWords(s.year, s.policy.yearStart))
  const bStatus = useStoreState(useBirthdaysStore, (s) => s.status); const bItems = useStoreState(useBirthdaysStore, (s) => s.items)
  useEffect(() => {
    const t = setTimeout(() => {
      void ls.loadMine(); void rq.loadAdv(selfOn)
      void (lv.status === 'idle' ? lv.load() : Promise.resolve()).then(async () => setMyEmp((await lv.myEmpId()) || ''))
      void bs.load()
    }, 0)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const waiting = (s: string) => s === 'idle' || s === 'loading'
  const loan = myStatus === 'ready' ? loanCard(myRows) : null
  const advC = advStatus === 'ready' ? advanceCard(adv) : null
  const leaveWaiting = lvStatus === 'idle' || lvStatus === 'loading' || (lvState === 'on' && !myEmp)
  const bdays = upcoming(bItems, todayKarachi())
  const todayN = bdays.filter((b) => b.today).length
  const wait = (icon: string, title: string, id: string) => <WCard icon={icon} title={title} testid={id} tone="wait"><Loading label="Loading" lines={2} /></WCard>
  const deny = (icon: string, title: string, id: string, text: string, lock = true) => <WCard icon={icon} title={title} testid={id} tone="deny">{lock ? <Lock className="size-4 shrink-0" /> : null}<span>{text}</span></WCard>

  return (
    <div data-testid="worker-new-cards" className="flex flex-col gap-4">
      <div className="grid gap-3 md:grid-cols-3">
        {waiting(myStatus) ? wait('loan', 'My loan', 'card-loan-loading')
          : myStatus === 'denied' ? deny('loan', 'My loan', 'card-loan-denied', 'Your login cannot read loans yet. Rules need publishing.')
          : myStatus === 'error' || !loan ? deny('loan', 'My loan', 'card-loan-error', 'Could not load your loan right now. Try again later.', false)
          : (
            <WCard icon="loan" title="My loan" to="/loans" testid={loan.kind === 'none' ? 'card-loan-empty' : 'card-loan'}
              right={loan.kind === 'loan' ? <Pill tone={loan.paused ? 'gray' : 'amber'}>{loan.paused ? 'Paused' : 'Active'}</Pill> : loan.kind === 'pending' ? <Pill tone="amber">Waiting</Pill> : <Pill tone="gray">None</Pill>}>
              {loan.kind === 'loan' ? (
                <>
                  <div><div className="text-2xl font-semibold" data-testid="loan-left">{rs(loan.left)}</div><div className="text-xs text-muted-foreground">Balance remaining, of {rs(loan.total)}</div></div>
                  <div><Bar pct={loan.pct} label={loan.pct + ' percent repaid'} /><div className="mt-1 flex justify-between text-xs text-muted-foreground"><span>{loan.paid}{loan.months ? ` of ${loan.months}` : ''} months paid</span><span>{loan.pct}%</span></div></div>
                  <div><Kv k="Monthly deduction">{loan.monthly > 0 ? rs(loan.monthly) : 'Not fixed'}</Kv><Kv k="Months left">{loan.monthsLeft ?? '-'}</Kv></div>
                </>
              ) : loan.kind === 'pending' ? <div><div className="text-2xl font-semibold">{rs(loan.amount)}</div><div className="text-xs text-muted-foreground">Requested. It is waiting for approval.</div></div>
                : <Empty title="No active loan">If you take a loan, its balance and deductions will show here.</Empty>}
              <Go>Open My loan</Go>
            </WCard>
          )}
        {waiting(advStatus) ? wait('coins', 'My advances', 'card-advances-loading')
          : advStatus === 'denied' ? deny('coins', 'My advances', 'card-advances-denied', 'Your login cannot read advances yet. Rules need publishing.')
          : advStatus === 'error' || !advC ? deny('coins', 'My advances', 'card-advances-error', 'Could not load your advances right now. Try again later.', false)
          : (
            <WCard icon="coins" title="My advances" to="/advances" testid={advC.none ? 'card-advances-empty' : 'card-advances'}
              right={advC.pendingCount ? <Pill tone="amber">{advC.pendingCount} waiting</Pill> : advC.none ? <Pill tone="gray">None</Pill> : null}>
              {!advC.none ? (
                <>
                  <div><div className="text-2xl font-semibold" data-testid="adv-to-deduct">{rs(advC.toDeduct)}</div><div className="text-xs text-muted-foreground">Approved, still to be deducted</div></div>
                  <div><Kv k="Next deduction">{advC.nextDeduction > 0 ? rs(advC.nextDeduction) + ', next payroll' : 'None due'}</Kv><Kv k="Pending requests">{advC.pendingCount}{advC.pendingCount ? ` (${rs(advC.pendingAmount)})` : ''}</Kv></div>
                  {advC.latest ? <div className="text-xs text-muted-foreground">Latest request<b className="block text-sm text-foreground">{rs(advC.latest.amount)}, {advC.latest.day}: {advC.latest.text}</b></div> : null}
                </>
              ) : <Empty title="No advances yet">Ask for an advance and its status will show here. Approved advances are taken in full from your next pay.</Empty>}
              <Go>Open My advances</Go>
            </WCard>
          )}
        {leaveWaiting ? wait('cal', 'My leave', 'card-leave-loading')
          : lvStatus === 'error' ? deny('cal', 'My leave', 'card-leave-error', 'Could not load your leave right now. Try again later.', false)
          : lvState === 'unknown' ? deny('cal', 'My leave', 'card-leave-denied', 'Your login cannot read leave yet. Rules need publishing.')
          : (
            <WCard icon="cal" title="My leave" to="/leave-self" testid={leaveData && leaveData.lines.length ? 'card-leave' : 'card-leave-empty'} right={leaveData && leaveData.lines.length ? <Pill tone="blue">{lvYear}</Pill> : null}>
              {leaveData && leaveData.lines.length ? (
                <>
                  <div className="flex flex-col gap-2">{leaveData.lines.map((l) => <div key={l.type} data-leave={l.type} className="flex flex-col gap-1 text-sm"><span>{l.name}</span><Bar pct={l.pct} /><b>{l.remaining} of {l.allowance} days</b></div>)}</div>
                  {leaveData.next ? <div className="text-xs text-muted-foreground" data-testid="leave-next">Next approved leave<b className="block text-sm text-foreground">{leaveData.next.text}</b></div> : null}
                </>
              ) : <Empty title="No leave balance yet">{lvState === 'off' ? 'Leave is not switched on yet.' : 'Your leave balances show here once your allowance is set.'}</Empty>}
              <Go>Open Leave</Go>
            </WCard>
          )}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {waiting(bStatus) ? wait('cake', 'Upcoming birthdays', 'card-birthdays-loading')
          : bStatus === 'denied' ? deny('cake', 'Upcoming birthdays', 'card-birthdays-denied', 'Your login cannot read birthdays yet. Rules need publishing.')
          : bStatus === 'error' ? deny('cake', 'Upcoming birthdays', 'card-birthdays-error', 'Could not load birthdays right now. Try again later.', false)
          : (
            <WCard icon="cake" title="Upcoming birthdays" testid={bdays.length ? 'card-birthdays' : 'card-birthdays-empty'} right={todayN ? <Pill tone="amber">{todayN} today</Pill> : null}>
              {bdays.length ? <div className="flex flex-col gap-1.5">{bdays.map((b) => <div key={b.name + b.iso} data-testid="birthday-row" className={cn('flex items-center gap-2 rounded-lg px-2 py-1 text-sm', b.today && 'bg-warning-soft')}><span className="flex size-7 items-center justify-center rounded-full bg-muted text-xs font-semibold">{b.initials}</span><span className="min-w-0 flex-1 truncate">{b.name}</span><span className="text-xs text-muted-foreground">{b.label}</span></div>)}</div>
                : <Empty title="No birthdays in the next 30 days">Birthdays of your team will show here as they come up.</Empty>}
            </WCard>
          )}
        <div className="flex flex-col gap-3">{children}</div>
      </div>
    </div>
  )
}

export function Home() {
  const navigate = useNavigate()
  const role = useVue(session.role)
  const isQa = useVue(session.isQa)
  const name = useVue(session.name)
  const [ownName, setOwnName] = useState('') // the name on the employee record; the session name is the login name for an account without a display name
  const staff = role !== 'worker'
  const annOn = useFeature('announcements'); const selfOn = useFeature('selfService'); const kioskOn = useFeature('kiosk')
  const me = useStore(useMeStore); const lv = useStore(useLeaveStore); const emps = useStore(useEmployeesStore); const rq = useStore(useRequestsStore)
  const ps = useStore(usePayslipsStore); const k = useStore(useKioskStore); const att = useStore(useAttendanceStore); const a = useStore(useAnnouncementsStore)
  const notes = useStore(useNotificationsStore); const bday = useStore(useBirthdaysStore); const reportsStore = useStore(useReportsStore)

  const designation = useStoreState(useMeStore, (s) => s.employee?.designation as string | undefined)
  const grade = useStoreState(useMeStore, (s) => s.grade)
  const lvState = useStoreState(useLeaveStore, (s) => s.state); const lvStatus = useStoreState(useLeaveStore, (s) => s.status); const lvRows = useStoreState(useLeaveStore, (s) => s.rows)
  const lvPolicy = useStoreState(useLeaveStore, (s) => s.policy); const lvYear = useStoreState(useLeaveStore, (s) => s.year); const lvToday = useStoreState(useLeaveStore, (s) => s.today)
  const autoWanted = useStoreState(useLeaveStore, (s) => s.autoWanted)
  const empStatus = useStoreState(useEmployeesStore, (s) => s.status); const empRows = useStoreState(useEmployeesStore, (s) => s.rows)
  const attStatus = useStoreState(useRequestsStore, (s) => s.attStatus); const attReqs = useStoreState(useRequestsStore, (s) => s.att)
  const kStatus = useStoreState(useKioskStore, (s) => s.status); const kRows = useStoreState(useKioskStore, (s) => s.rows)
  const psStatus = useStoreState(usePayslipsStore, (s) => s.status); const psRows = useStoreState(usePayslipsStore, (s) => s.rows)
  const banners = useStoreState(useAnnouncementsStore, (s) => s.banners); const annStatus = useStoreState(useAnnouncementsStore, (s) => s.status)
  const feed = useStoreState(useAnnouncementsStore, (s) => s.active.slice(0, 3)); const annDepts = useStoreState(useAnnouncementsStore, (s) => s.departments)
  const todays = useStoreState(useAnnouncementsStore, (s) => s.anniversaries.filter((b) => b.iso === s.today))
  const reportsReady = useStoreState(useReportsStore, (s) => s.status === 'ready')
  const homeReports = useStoreState(useReportsStore, (s) => (staff && s.status === 'ready' ? s.homePick() : []))
  const lastRuns = useStoreState(useReportsStore, (s) => s.prefs.last)

  const [clock, setClock] = useState(() => clock12(Date.now()))
  const [staffIn, setStaffIn] = useState<{ in: number; tracked: number; out: number } | null>(null)
  const [homeRuns, setHomeRuns] = useState<Record<string, Run>>({})
  const [myEmp, setMyEmp] = useState('')
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    const timer = setInterval(() => setClock(clock12(Date.now())), 20000)
    void notes.load(); void lv.load(); void ps.load()
    if (staff) {
      void rq.loadAtt(selfOn)
      void (async () => {
        try {
          await att.loadBase()
          if (att.baseStatus !== 'ready') return
          const d = await att.loadDay(att.today)
          if (alive.current && !d.unread) setStaffIn({ in: d.totals.in, tracked: d.totals.tracked, out: outCount(d.rows) })
        } catch { if (alive.current) setStaffIn(null) }
      })()
      void emps.load()
      void bday.load().then(() => bday.backfill()) // an owner opening Home brings the worker-readable birthdays copy up to date (silent when the rules do not allow it)
    }
    if (annOn) void a.load()
    // me.load() is shared: this waits for the one load, then the grade is known and the kiosk count can be decided.
    void me.load().then(async () => { if (kioskOn && kioskAllowed(role, me.grade)) await k.load() })
    void lv.myEmpId().then((id) => alive.current && setMyEmp(id || ''))
    void usePersonNamesStore().ownName().then((n) => alive.current && setOwnName(n))
    if (staff) {
      void (async () => {
        await reportsStore.init()
        for (const d of reportsStore.homePick()) {
          try { const r = await reportsStore.run(d, { ...DEFAULT_FILTERS }); if (alive.current) setHomeRuns((m) => ({ ...m, [d.id]: r })) } catch { /* the tile stays without a figure */ }
        }
      })()
    }
    return () => { alive.current = false; clearInterval(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const kioskOk = kioskOn && kioskAllowed(role, grade)
  const first = greetName(ownName, name) // never a login name such as imran.t
  const h = +new Date(Date.now() + 5 * 3600000).toISOString().slice(11, 13)
  const greet = `Good ${h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'}, ${first}`
  const sub = designation || (role === 'owner' ? 'Owner' : role === 'manager' ? 'Manager' : 'Team member')
  const leaveOn = lvState === 'on'
  const leaveWaiting = lvStatus === 'ready' && leaveOn ? lvRows.filter((r) => r.status === 'pending').length : null
  const attWaiting = attStatus === 'ready' ? attReqs.filter((r) => r.status === 'waiting').length : null
  const kioskOpen = kStatus === 'ready' ? kRows.filter((r) => r.status === 'Open').length : null
  const people = empStatus === 'ready' ? empRows.filter(isActiveEmployee).length : null
  const myBal = useStoreState(useLeaveStore, (s) => (s.status === 'ready' && s.state === 'on' && myEmp ? s.balanceFor(myEmp) : null))
  const myHeld = useStoreState(useLeaveStore, (s) => !!myEmp && s.annualHeld(myEmp))
  const leftOf = (t: 'annual' | 'casual' | 'sick') => (myBal && myBal[t].allowance != null ? Math.max(0, myBal[t].remaining ?? 0) : 0)
  const myTiles = PAID_TYPES.filter((t) => t !== 'annual' || !myHeld)
  const leaveDone = autoWanted && !!myBal && myBal.casual.allowance != null && leftOf('casual') <= 0 && (myHeld || (myBal.annual.allowance != null && leftOf('annual') <= 0))
  const lastAuto = useStoreState(useLeaveStore, (s) => (s.status === 'ready' && s.state === 'on' && myEmp ? s.autoEvents(myEmp).filter((e) => !e.reversed).find((e) => e.d >= addDays(s.today, -14)) || null : null))
  const myPending = lvStatus === 'ready' && leaveOn && myEmp ? lvRows.filter((r) => r.employeeId === myEmp && r.status === 'pending').length : null
  const last = psStatus === 'ready' ? psRows[0] : undefined
  const decisions = (() => {
    const out: Array<{ id: string; ico: string; title: string; sub: string; to: string }> = []
    if (leaveOn) for (const r of lvRows.filter((x) => x.status === 'pending')) out.push({ id: 'l' + r._id, ico: 'calx', title: lv.nameOf(r), sub: `${LEAVE_TYPE_INFO[r.type].label}, ${whenText(r.from)}${r.to !== r.from ? ' to ' + whenText(r.to) : ''}`, to: '/leave' })
    for (const r of attReqs.filter((x) => x.status === 'waiting')) out.push({ id: 'a' + r._id, ico: 'uchk', title: rq.nameOf(r.employeeId, r.employeeName), sub: `Attendance, ${whenText(r.day)}: ${r.reason}`, to: '/att-requests' })
    return out.slice(0, 6)
  })()
  const quick = staff
    ? [{ to: '/att-requests', ico: 'uchk', t: 'Attendance requests' }, { to: '/leave', ico: 'calx', t: 'Leave approvals' }, { to: '/announcements', ico: 'bell', t: 'Post an announcement' }, { to: '/payslips', ico: 'file', t: 'My payslips' }, ...(role === 'owner' ? [{ to: '/holidays', ico: 'cal', t: 'Open holidays' }] : [])]
    : [{ to: '/leave-self', ico: 'calx', t: 'Ask for leave' }, { to: '/att-requests', ico: 'uchk', t: 'Attendance request' }, { to: '/advances', ico: 'coins', t: 'Ask for an advance' }, { to: '/payslips', ico: 'file', t: 'My payslips' }]
  async function gotIt(id?: string) { if (id) toast((await a.markRead(id)).message) }
  const openAttToday = () => { reportsStore.opened('att'); navigate({ pathname: '/reports', search: '?r=att&range=today' }) }
  const openHomeReport = (id: string) => { reportsStore.opened(id); navigate({ pathname: '/reports', search: '?r=' + id }) }
  void reportsReady

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4" data-testid="home">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="m-0 text-xl font-semibold" data-testid="home-greeting">{greet}</h2><div className="flex items-center gap-2 text-sm text-muted-foreground"><span>{sub}</span>{grade ? <GradeBadge grade={grade} size={26} /> : null}</div></div>
        <div className="text-right text-xs text-muted-foreground"><b className="block text-lg text-foreground">{clock || '-:-- --'}</b>Live time</div>
      </div>

      {banners.map((n) => (
        <Banner key={n._id} tone="red" data-testid="important-banner"><Icon name="bell" size={16} /><span className="min-w-0 flex-1"><b>{n.title}.</b> {n.body}</span>
          {!isQa ? <Button size="sm" variant="outline" data-testid="banner-got-it" onClick={() => void gotIt(n._id)}>Got it</Button> : null}</Banner>
      ))}

      {staff ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3" data-testid="kpis">
          <Kpi testid="kpi-people" icon="users" label="People" value={show(people)} sub="Employees on file" onGo={() => navigate('/employees')} />
          <Kpi icon="calx" label="Leave waiting" value={show(leaveWaiting)} sub={leaveOn ? 'Needs a decision' : 'Leave is not switched on'} subTone={leaveWaiting ? 'amber' : undefined} onGo={() => navigate('/leave')} />
          <Kpi icon="uchk" label="Attendance requests" value={show(attWaiting)} sub="Waiting for an answer" onGo={() => navigate('/att-requests')} />
          <Kpi icon="inbox" label="Kiosk open" value={show(kioskOpen)} sub={kioskOk ? 'Still open' : 'Not switched on'} disabled={!kioskOk} onGo={() => navigate('/kiosk-requests')} />
          <Kpi testid="kpi-staff-in" icon="clock" label="Staff IN today" value={staffIn ? staffIn.in : DASH} sub={staffIn ? `of ${staffIn.tracked} tracked` : 'Open Attendance'} onGo={openAttToday} />
          <Kpi testid="kpi-out-today" icon="out" label="Out today" value={staffIn ? staffIn.out : DASH} sub={staffIn ? 'punched out' : 'Open Attendance'} onGo={openAttToday} />
        </div>
      ) : (
        <WorkerCards>
          {lastAuto ? (
            <Banner tone="amber" role="status" data-testid="home-auto-alert"><Icon name="alert" size={16} />
              <span className="min-w-0 flex-1"><b>{lastAuto.taken[0] ? '1 ' + TYPE_NAME[lastAuto.taken[0].type] + ' day was used for your absence on ' + dayShort(lastAuto.d) : 'Your absence on ' + dayShort(lastAuto.d) + ' was cut from pay'}</b><br />{lastAuto.taken[0] ? 'You were absent and no request was sent.' : 'Both leave types are finished.'}</span>
              <Button size="sm" variant="outline" onClick={() => navigate('/leave-self')}>See details</Button></Banner>
          ) : null}
          <div className="grid gap-3" data-testid="worker-cards">
            <Card data-testid="home-leave">
              <CardHeader className="flex-row items-center justify-between"><CardTitle className="text-sm">Leave</CardTitle>{lvState === 'upcoming' ? <Pill tone="amber">Not open yet</Pill> : leaveOn ? <Pill tone="blue">{lvYear}</Pill> : null}</CardHeader>
              <CardContent className="flex flex-col gap-2.5">
                {leaveOn && myBal ? (
                  <>
                    {myHeld ? <Banner tone="gray" role="status" data-testid="home-annual-starts"><Icon name="cal" size={16} /><span>{annualStartLine(lvPolicy, lv.annualFrom(myEmp))}</span></Banner> : null}
                    <div className="grid grid-cols-3 gap-2">{myTiles.map((t) => <div key={t} data-mini={t} className={cn('rounded-lg border p-2', myBal[t].allowance != null && leftOf(t) <= 0 && 'opacity-60')}><div className="text-xs text-muted-foreground">{TYPE_NAME[t]}</div><div className="text-xl font-semibold">{nf(leftOf(t))}<small className="ml-1 text-xs font-normal text-muted-foreground">left</small></div></div>)}</div>
                    {leaveDone ? <Banner tone="amber" role="alert" data-testid="home-finished"><Icon name="alert" size={16} /><span>Both leave types are finished. The next absence is cut from pay.</span></Banner> : null}
                  </>
                ) : lvState === 'upcoming' ? <div className="flex items-center gap-2" role="status" data-testid="home-opens"><Icon name="cal" size={18} /><div><b>Leave opens on {dayWords(lvPolicy.from)}</b><div className="text-xs text-muted-foreground">Your days left show here from that day.</div></div></div>
                  : <div className="text-sm text-muted-foreground">{lvStatus === 'ready' ? 'Shown once leave is switched on for you.' : DASH}</div>}
                {leaveOn || lvState === 'upcoming' ? <div className="text-sm text-muted-foreground" data-testid="home-rule">{homeRule(lvPolicy, myHeld)}</div> : null}
                {leaveOn || lvState === 'upcoming' ? <div><Button size="sm" variant="outline" onClick={() => navigate('/leave-self')}>{leaveOn ? 'Open My leave' : 'Read how leave works'}</Button></div> : null}
              </CardContent>
            </Card>
            <Card><CardHeader><CardTitle className="text-sm">My requests</CardTitle></CardHeader><CardContent><div className="text-2xl font-semibold">{show(myPending)}</div><div className="text-sm text-muted-foreground">{myPending == null ? 'Shown once leave is switched on for you.' : 'Leave requests waiting.'}</div></CardContent></Card>
          </div>
          <Card>
            <CardHeader className="flex-row items-center justify-between"><CardTitle className="text-sm">Last Payslip</CardTitle><Button size="sm" variant="outline" onClick={() => navigate('/payslips')}>Open</Button></CardHeader>
            <CardContent>
              {last ? <div className="flex items-center justify-between gap-2"><div><b>{slipPeriod(last)}</b><div className="text-sm text-muted-foreground">Net pay {pkr(last.net_pay || 0)}</div></div><Pill tone={slipStatus(last.status).theme}>{slipStatus(last.status).label}</Pill></div>
                : <div className="text-sm text-muted-foreground">{psStatus === 'ready' ? 'No payslips yet.' : psStatus === 'unlinked' ? 'Your login is not linked to an employee record yet.' : DASH}</div>}
            </CardContent>
          </Card>
        </WorkerCards>
      )}

      <Card data-testid="home-announcements">
        <CardHeader className="flex-row items-center justify-between"><CardTitle className="text-sm">Announcements</CardTitle><Button size="sm" variant="outline" onClick={() => navigate('/announcements')}>View all</Button></CardHeader>
        <CardContent className="flex flex-col gap-2.5">
          {!annOn ? <div className="text-sm text-muted-foreground">Announcements are not switched on yet.</div>
            : annStatus === 'denied' ? <div className="text-sm text-muted-foreground">Announcements are not switched on on the server yet.</div>
            : (
              <>
                {feed.map((n) => <div key={n._id} className="flex gap-2.5"><span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted"><Icon name="bell" size={16} /></span><div className="flex min-w-0 flex-col text-sm"><b>{n.title}</b><span className="break-words">{n.body}</span><small className="text-xs text-muted-foreground">{n.postedByName}, {stamp(n.createdAt)}. {audienceKind(n.audience, annDepts)}</small></div></div>)}
                {!feed.length && annStatus === 'ready' ? <div className="text-sm text-muted-foreground">No notices right now.</div> : null}
                {todays.map((b) => <div key={b.name} data-testid="home-occasion" className="flex items-center gap-2 text-sm"><PAvatar name={b.name} size={24} /><span>{b.name}: {b.years} {b.years === 1 ? 'year' : 'years'} with us today.</span></div>)}
              </>
            )}
        </CardContent>
      </Card>

      {staff ? (
        <Card data-testid="home-reports">
          <CardHeader className="flex-row items-center justify-between"><CardTitle className="text-sm">Reports</CardTitle><Button size="sm" variant="outline" onClick={() => navigate('/reports')}>View all reports</Button></CardHeader>
          <CardContent><div className="grid gap-3 md:grid-cols-3">{homeReports.map((d) => <ReportTile key={d.id} def={d} run={homeRuns[d.id]} last={lastRuns[d.id]} home onOpen={() => openHomeReport(d.id)} />)}</div></CardContent>
        </Card>
      ) : null}

      <div className={staff ? 'grid gap-4 md:grid-cols-2' : ''}>
        {staff ? (
          <Card data-testid="home-decisions">
            <CardHeader className="flex-row items-center justify-between"><CardTitle className="text-sm">Needs your decision</CardTitle>{decisions.length ? <Pill tone="amber">{decisions.length} waiting</Pill> : null}</CardHeader>
            <CardContent className="px-0">
              {decisions.map((d) => <div key={d.id} className="flex items-center gap-2.5 border-b px-4 py-2 last:border-b-0"><span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted"><Icon name={d.ico} size={16} /></span><div className="flex min-w-0 flex-1 flex-col text-sm"><b className="truncate">{d.title}</b><small className="break-words text-xs text-muted-foreground">{d.sub}</small></div><Button size="sm" variant="outline" onClick={() => navigate(d.to)}>Review</Button></div>)}
              {!decisions.length ? <Empty title="Nothing waiting">Requests that need an answer show here.</Empty> : null}
            </CardContent>
          </Card>
        ) : null}
        <Card><CardHeader><CardTitle className="text-sm">Quickies</CardTitle></CardHeader><CardContent><div className="grid gap-2 sm:grid-cols-2">{quick.map((q) => <Button key={q.to} variant="outline" className="h-auto min-h-10 justify-start whitespace-normal py-2 text-left" onClick={() => navigate(q.to)}><Icon name={q.ico} size={16} />{q.t}</Button>)}</div></CardContent></Card>
      </div>
    </div>
  )
}
