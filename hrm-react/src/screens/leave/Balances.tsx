// Balances tab of the Leave workspace (components/LeaveBalances.vue): one row per active person with the three types as half-day squares; a row opens in place with the days taken
// automatically (an approver can reverse one, with a reason) and the requested leave. Everything comes from logic/leave.ts allocate() through logic/leaveBoard.ts, the same function payroll uses.
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { ChevronDown, ChevronRight, Lock } from 'lucide-react'
import { ASK_REVERSE, LEAVE_TYPE_INFO, dayText, type LeaveRow } from '@hrm/logic/leave'
import { PAID_TYPES, TYPE_NAME, boardFilter, boardRows, boardStats, nf, plural, type BoardRow } from '@hrm/logic/leaveBoard'
import { autoReason, dayShort } from '@hrm/logic/leaveWords'
import { whenText } from '@hrm/logic/dates'
import type { EmployeeRecord } from '@hrm/data/types'
import { useLeaveStore } from '@hrm/stores/leave'
import { Button } from '@kit/components/ui/button'
import { Card } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { ToggleButton } from '@kit/components/ui/toggle-button'
import { cn } from '@kit/lib/utils'
import { useStoreState } from '~/bridge'
import { Banner } from '~/ui/Banner'
import { Icon } from '~/ui/Icon'
import { NativeSelect } from '~/ui/NativeSelect'
import { useLive } from '~/ui/hooks'
import { toast } from '~/ui/toast'
import { LaPill, LeaveAv, LeaveCells, TYPE_COLOR } from './parts'

const span = (r: LeaveRow) => (r.to !== r.from ? `${whenText(r.from)} to ${whenText(r.to)}` : whenText(r.from))
const outOf = (r: BoardRow) => (r.zero.includes('annual') || !!r.annualFrom) && r.zero.includes('casual')
const annualDone = (r: BoardRow) => r.zero.includes('annual') && !r.zero.includes('casual')
const lc = (r: BoardRow, t: (typeof PAID_TYPES)[number]) => (r.zero.includes(t) ? 'font-semibold text-destructive' : r.low.includes(t) ? 'font-semibold text-warning-soft-foreground' : '')

function Stat({ label, value, sub, hot, tid }: { label: string; value: string | number; sub: string; hot?: boolean; tid?: string }) {
  return <Card className={cn('gap-0.5 p-3', hot && 'border-destructive/50')}><div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</div><div data-testid={tid} className="text-2xl font-semibold tabular-nums">{value}</div><div className="text-xs text-muted-foreground">{sub}</div></Card>
}

export function LeaveBalances({ people }: { people: EmployeeRecord[] }) {
  const lv = useLive(useLeaveStore, (s) => [s.rows, s.policy, s.joins, s.adjustments, s.absences, s.autoStatus, s.today, s.state, s.people])
  const navigate = useNavigate()
  const canDecide = useStoreState(useLeaveStore, (s) => s.canDecide)
  const askAnother = useStoreState(useLeaveStore, (s) => s.askAnother)
  const notListed = useStoreState(useLeaveStore, (s) => s.notListed)
  const all = useMemo(() => boardRows(
    people.map((e) => ({ id: e.name, name: e.employee_name, dept: e.department || 'No department', role: e.designation || '', join: lv.joinOf(e.name) })),
    lv.rows, lv.policy, lv.year,
    (id) => (lv.autoWanted && lv.autoStatus === 'ready' ? { absences: lv.absences[id] || [], adjustments: lv.adjustments } : undefined),
    lv.today,
  ).sort((a, b) => a.person.name.localeCompare(b.person.name)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [people, lv.rows, lv.policy, lv.joins, lv.absences, lv.adjustments, lv.autoStatus, lv.today, lv.state])
  const stats = boardStats(all)
  const out = all.filter(outOf).length
  const autoSum = all.reduce((a, r) => a + r.auto, 0)
  const [f, setF] = useState({ q: '', dept: '', need: false })
  const depts = [...new Set(all.map((r) => r.person.dept))].sort()
  const list = boardFilter(all, f)
  const [open, setOpen] = useState('')
  // a day inside a closed pay run is read from the opened person's payslips, so the lock state of that row is one tracked value
  useStoreState(useLeaveStore, (s) => (open ? s.autoEvents(open).map((e) => s.lockOf(open, e.d)).join(',') : ''))
  const [rv, setRv] = useState({ date: '', reason: '', err: '', busy: false, confirm: false })
  const pol = lv.policy
  const a = (t: 'annual' | 'casual' | 'sick') => (pol.allowance[t] == null ? 'no' : String(pol.allowance[t]))
  const sub = `Year ${lv.year}. Each person gets ${a('annual')} Annual, ${a('casual')} Casual and ${a('sick')} Sick days. Each square is a half-day.`
  const asked = (id: string) => lv.rows.filter((r) => r.employeeId === id && r.status === 'approved').reduce((x, r) => x + (r.days || 0), 0)
  const waiting = (id: string) => lv.rows.filter((r) => r.employeeId === id && r.status === 'pending').length

  function toggle(id: string) {
    const next = open === id ? '' : id
    setOpen(next)
    setRv((x) => ({ ...x, date: '' }))
    if (next) void lv.loadSlips(id)
  }
  async function doReverse(empId: string) {
    if (rv.busy) return
    if (rv.reason.trim().length < 5) return setRv((x) => ({ ...x, err: 'A reason is needed. It goes in the Change Log.' }))
    setRv((x) => ({ ...x, busy: true, err: '' }))
    const r = await lv.reverse(empId, rv.date, rv.reason, { confirmApproved: rv.confirm })
    if (r.needsConfirm) return setRv((x) => ({ ...x, busy: false, confirm: true, err: r.message }))
    if (!r.ok) return setRv((x) => ({ ...x, busy: false, err: r.message }))
    setRv({ date: '', reason: '', err: '', busy: false, confirm: false })
    toast(r.message)
  }

  return (
    <div className="flex flex-col gap-3" data-testid="leave-balances">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Leave</div><h2 className="m-0 text-lg font-semibold">Leave balances</h2><p className="m-0 text-sm text-muted-foreground">{sub}</p></div>
        <Button variant="outline" data-testid="to-policy" onClick={() => navigate('/policy')}><Icon name="sliders" size={14} />Leave rules</Button>
      </div>
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Stat label="People" value={stats.people} sub={`in ${stats.departments} ${stats.departments === 1 ? 'department' : 'departments'}`} />
        <Stat label="Out of paid leave" value={out} sub="next absence is docked" hot={!!out} />
        <Stat label="Auto-deducted" value={nf(autoSum)} sub="days, all types" tid="auto-sum" />
        <Stat label="Pending" value={stats.pending} sub="requests to decide" />
      </div>
      {lv.autoWanted && lv.autoStatus === 'unread' ? <Banner tone="amber" data-testid="auto-unread"><Icon name="alert" size={16} /><span>Some attendance days could not be read, so days taken automatically are not counted below. Balances look higher than they are. Reload to try again.</span></Banner>
        : lv.autoWanted && lv.autoStatus !== 'ready' ? <Banner tone="gray"><Icon name="info" size={16} /><span>Reading attendance days. Days taken automatically show in a moment.</span></Banner> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Input type="search" className="max-w-60" placeholder="Search people" aria-label="Search people" data-testid="bal-search" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <NativeSelect aria-label="Department" data-testid="bal-dept" value={f.dept} onChange={(e) => setF({ ...f, dept: e.target.value })}><option value="">All departments</option>{depts.map((d) => <option key={d} value={d}>{d}</option>)}</NativeSelect>
        <ToggleButton size="sm" pressed={f.need} data-testid="bal-need" onClick={() => setF({ ...f, need: !f.need })}>Needs attention</ToggleButton>
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground"><span className="flex items-center gap-1"><i className="size-2.5 rounded-[3px] bg-foreground" />Requested</span><span className="flex items-center gap-1"><i className="size-2.5 rounded-[3px] border" style={{ background: 'repeating-linear-gradient(135deg, currentColor 0 2px, transparent 2px 4px)' }} />Auto-deducted</span><span className="flex items-center gap-1"><i className="size-2.5 rounded-[3px] border border-warning" style={{ background: 'repeating-linear-gradient(135deg, var(--warning) 0 2px, transparent 2px 4px)' }} />Pending</span><span className="flex items-center gap-1"><i className="size-2.5 rounded-[3px] bg-muted" />Left</span></div>
      </div>
      <div role="list" className="flex flex-col gap-2">
        {!list.length ? (
          <Card data-testid="bal-empty" className="items-center gap-1 py-8 text-center text-sm"><b>No one matches</b><span className="text-muted-foreground">Try a different name or department.</span><Button variant="outline" className="mt-2" onClick={() => setF({ q: '', dept: '', need: false })}>Clear filters</Button></Card>
        ) : list.map((r) => {
          const isOpen = open === r.person.id
          const events = lv.autoEvents(r.person.id)
          return (
            <Card key={r.person.id} role="listitem" className="gap-0 overflow-hidden p-0">
              <button type="button" data-person={r.person.id} aria-expanded={isOpen} aria-label={(isOpen ? 'Hide' : 'Show') + ' leave for ' + r.person.name} className="grid min-h-14 w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-start gap-3 bg-transparent p-3 text-left hover:bg-muted/40 lg:grid-cols-[minmax(0,1.3fr)_repeat(3,minmax(0,1fr))_auto]" onClick={() => toggle(r.person.id)}>
                <div className="flex min-w-0 gap-2.5">
                  <LeaveAv name={r.person.name} size={36} />
                  <div className="flex min-w-0 flex-col gap-1">
                    <b className="truncate">{r.person.name}</b><small className="truncate text-xs text-muted-foreground">{r.person.dept}{r.person.role ? ' · ' + r.person.role : ''}</small>
                    <div className="flex flex-wrap gap-1">
                      {outOf(r) ? <LaPill tone="r">Out of paid leave: absences are docked</LaPill>
                        : annualDone(r) ? <LaPill tone="a">Annual used up: Casual is next</LaPill>
                        : r.zero.length || r.low.length ? <LaPill tone="a">{r.zero.length ? 'None left: ' : 'Low: '}{(r.zero.length ? r.zero : r.low).map((t) => TYPE_NAME[t]).join(', ')}</LaPill> : null}
                      {r.auto ? <LaPill tone="auto" data-testid="auto-chip">{nf(r.auto)} auto-deducted</LaPill> : null}
                      {r.pendingRequests ? <LaPill tone="o">{r.pendingRequests} pending</LaPill> : null}
                    </div>
                  </div>
                </div>
                <span className="order-last self-center lg:order-none lg:hidden" aria-hidden="true">{isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</span>
                <div className="col-span-2 grid grid-cols-1 gap-2 sm:grid-cols-3 lg:col-span-3 lg:grid-cols-subgrid">
                  {PAID_TYPES.map((t) => (
                    <div key={t} className="flex min-w-0 flex-col gap-1">
                      <span className="text-xs font-medium text-muted-foreground">{TYPE_NAME[t]}</span>
                      {t === 'annual' && r.annualFrom ? <LaPill tone="n" data-testid="annual-from">Annual from {dayText(r.annualFrom)}</LaPill> : (
                        <>
                          <LeaveCells line={r.bal[t]} type={t} size="sm" />
                          <span className="flex flex-col text-xs"><b className={cn('tabular-nums', lc(r, t))}>{r.bal[t].allowance == null ? 'Not set' : nf(Math.max(0, r.bal[t].remaining ?? 0)) + ' left'}</b>
                            <span className="text-muted-foreground tabular-nums">{r.bal[t].used ? nf(r.bal[t].used) + ' requested' : ''}{r.bal[t].used && r.bal[t].auto ? ', ' : ''}{r.bal[t].auto ? nf(r.bal[t].auto) + ' auto' : ''}{r.bal[t].pending ? (r.bal[t].used || r.bal[t].auto ? ', ' : '') + nf(r.bal[t].pending) + ' pending' : ''}</span></span>
                        </>
                      )}
                    </div>
                  ))}
                </div>
                <span className="hidden self-center lg:block" aria-hidden="true">{isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</span>
              </button>
              {isOpen ? (
                <div className="flex flex-col gap-2 border-t bg-muted/30 p-3" data-testid={'exp-' + r.person.id}>
                  {events.map((e) => {
                    const t = e.taken[0]
                    const locked = t && !e.reversed && lv.lockOf(r.person.id, e.d) === 'paid'
                    return (
                      <div key={e.d} data-auto={e.d} className={cn('flex flex-col gap-1 rounded-lg border bg-card p-2.5 text-sm', e.reversed && 'opacity-70')}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <b className="flex items-center gap-1.5">
                            {t || e.backOn ? <span className="size-2.5 rounded-sm" style={{ background: TYPE_COLOR[(t?.type || e.backOn) as 'annual'] }} /> : null}
                            {t ? TYPE_NAME[t.type] : e.backOn ? TYPE_NAME[e.backOn] : 'Absence'} · {dayShort(e.d)}
                          </b>
                          <span className="flex flex-wrap items-center gap-1.5">
                            {e.reversed ? <LaPill tone="n">Reversed</LaPill>
                              : t ? (
                                <>
                                  <LaPill tone="auto">Auto-deducted</LaPill>
                                  {locked ? <span data-testid="locked" className="flex items-center gap-1 text-xs text-muted-foreground"><Lock className="size-3" />Locked, pay run closed</span>
                                    : canDecide ? <Button size="sm" variant="outline" data-reverse={e.d} onClick={() => setRv({ date: e.d, reason: '', err: '', busy: false, confirm: false })}>Reverse</Button> : null}
                                </>
                              ) : <LaPill tone="r">Cut from pay</LaPill>}
                          </span>
                        </div>
                        <div className="text-xs text-muted-foreground">{autoReason(e, lv.policy)}</div>
                        {rv.date === e.d ? (
                          <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/40 p-2.5" data-testid="reverse-form">
                            <label htmlFor={'rv-' + e.d}><b>Reason for reversing*</b></label>
                            <span className="text-xs text-muted-foreground">{e.taken.reduce((x, y) => x + y.days, 0)} day goes back on {t ? TYPE_NAME[t.type] : ''}. Saved with your name.</span>
                            <Input id={'rv-' + e.d} maxLength={300} placeholder="For example: approved on the paper register" data-testid="reverse-reason" value={rv.reason} onChange={(ev) => setRv({ ...rv, reason: ev.target.value })} onKeyDown={(ev) => { if (ev.key === 'Enter') { ev.preventDefault(); void doReverse(r.person.id) } }} />
                            {rv.err ? <div role="alert" data-testid="reverse-err" className="text-xs text-destructive">{rv.err}</div> : null}
                            <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setRv({ ...rv, date: '' })}>Cancel</Button><Button data-testid="reverse-go" disabled={rv.busy} onClick={() => void doReverse(r.person.id)}>{rv.confirm ? 'Reverse anyway' : 'Reverse this absence'}</Button></div>
                          </div>
                        ) : null}
                      </div>
                    )
                  })}
                  {askAnother ? <div className="text-xs text-muted-foreground" data-testid="reverse-ask">{ASK_REVERSE}</div> : null}
                  {notListed ? <div className="text-xs text-muted-foreground">You are not on the list of people who approve leave, so days cannot be reversed from here.</div> : null}
                  <div className="flex flex-col gap-1 rounded-lg border bg-card p-2.5 text-sm" data-testid="requested-leave">
                    <div className="flex items-center justify-between gap-2"><b>Requested leave</b><LaPill tone="o">{waiting(r.person.id) ? waiting(r.person.id) + ' pending' : 'Approved'}</LaPill></div>
                    <div className="text-xs text-muted-foreground">{asked(r.person.id) ? nf(asked(r.person.id)) + ' days across all types' : 'No approved requests this year'}</div>
                    {lv.rows.filter((x) => x.employeeId === r.person.id).slice(0, 5).map((q) => <div key={q._id} className="text-xs text-muted-foreground">{LEAVE_TYPE_INFO[q.type]?.label || q.type} · {span(q)} · {q.halfDay ? 'half day' : plural(q.days, 'day')} · {q.status}</div>)}
                  </div>
                  {outOf(r) ? <Banner tone="amber"><Icon name="alert" size={16} /><span>{r.person.name} has no {r.annualFrom ? '' : 'Annual or '}Casual left. A day without leave is an absence and pay is docked.</span></Banner> : null}
                </div>
              ) : null}
            </Card>
          )
        })}
      </div>
    </div>
  )
}
