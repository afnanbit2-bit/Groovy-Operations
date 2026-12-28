import { useState } from 'react'
import { Megaphone } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { agoText, announcementRows, canApprove, lateRows, requestRows, waitingTotal } from '@/logic/dashboard.js'
import { Block, Empty, NotAvailable, Pill, Tile, useDash } from './parts'
import { LoanApprove } from './loan-approve'
import type { DashModel, Ext, Tone } from './types'

const TYPE_LABEL: Record<string, string> = { leave: 'Leave', attendance: 'Attendance', shift: 'Shift', advance: 'Advance', hiring: 'Hiring', loan: 'Loan', loanRequest: 'Loan request' }
const KEY_OF: Record<string, string> = { advance: 'advances', loan: 'loans', loanRequest: 'loanRequests' }

/** The announcements the function sent for this scope. */
export function Notices({ model }: { model: DashModel }) {
  const list = announcementRows(model.announcements)
  if (!list.length) return <Empty text="No announcements." />
  return (
    <ul className="flex flex-col divide-y">
      {list.map((n) => (
        <li key={n.id} className="flex gap-3 py-3 first:pt-0 last:pb-0"><Megaphone aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-2 text-sm font-medium">{n.title}{n.important ? <Pill tone="wait" icon={false}>Important</Pill> : null}<span className="text-xs font-normal text-muted-foreground">{agoText(n.createdAt, model.generatedAt)}</span></div>
            <div className="text-sm text-muted-foreground">{n.body}</div></div></li>
      ))}
    </ul>
  )
}
export const NoticesBlock = ({ model, className }: { model: DashModel; className?: string }) => <Block title="Announcements" prov="readable by everyone signed in" className={className}><Notices model={model} /></Block>

/** Waiting counts by type, each with a Review button. Each waiting item has a Review button (decline lives there); a loan that carries `approve` gets Approve when the switch is on. */
export function Requests({ model, ext, types, limit = 6 }: { model: DashModel; ext?: Ext; types?: string[]; limit?: number }) {
  const { onAction, loan } = useDash()
  const [more, setMore] = useState(false)
  const rows = requestRows(model).filter((r) => !types || types.includes(r.key))
  const items = (ext?.requestItems || []).filter((i) => !types || types.includes(KEY_OF[i.type] || i.type))
  // Three labelled groups: everything else, loans waiting for approval (the `loans` documents), loan requests from workers (their own `loan_requests`; Review only).
  const groups = [
    { id: 'other', title: 'Waiting now', list: items.filter((i) => i.type !== 'loan' && i.type !== 'loanRequest') },
    { id: 'loan', title: 'Loans waiting for approval', list: items.filter((i) => i.type === 'loan') },
    { id: 'loanRequest', title: 'Loan requests from workers', list: items.filter((i) => i.type === 'loanRequest') },
  ].filter((g) => g.list.length)
  if (!rows.length) return <NotAvailable why="No request counts came with this view." />
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col divide-y" data-testid="request-counts">
        {rows.map((r) => (
          <li key={r.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 first:pt-0 last:pb-0" data-request={r.key}>
            <span className="min-w-0 flex-1 basis-32 text-sm font-medium">{r.label}</span>
            {r.state === 'ok' ? <Pill tone={r.tone as Tone} icon={false}><span className="tabular-nums">{r.text}</span> {r.key === 'hiring' ? 'open' : 'waiting'}</Pill> : <span className="text-xs text-muted-foreground">Not available yet</span>}
            <Button size="sm" variant="outline" disabled={r.state !== 'ok'} onClick={() => onAction({ kind: 'review', what: r.key })}>Review</Button>
          </li>
        ))}
      </ul>
      {groups.length ? (
        <div className="flex flex-col gap-4" data-testid="request-items">
          {groups.map((g) => (
        <div key={g.id} data-group={g.id}>
          <div className="mb-2 text-xs font-medium text-muted-foreground">{g.title}<span className="ms-1 tabular-nums">({g.list.length})</span></div>
          <ul className="flex flex-col divide-y">
            {(more ? g.list : g.list.slice(0, limit)).map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1 basis-48">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-sm font-medium">{r.who}</span><span className="text-xs text-muted-foreground">{r.dept}</span><Badge variant="outline">{TYPE_LABEL[r.type] || r.type}</Badge></div>
                  <div className="text-sm text-muted-foreground">{r.text}</div><div className="text-xs text-muted-foreground">{[r.when, r.approver].filter(Boolean).join(', ')}</div>
                </div>
                {r.type === 'loan' && canApprove(r) && loan.enabled ? <LoanApprove item={r} /> : <div className="flex gap-2"><Button size="sm" variant="outline" data-testid="item-review" onClick={() => onAction({ kind: 'review', what: KEY_OF[r.type] || r.type })}>Review</Button></div>}
              </li>
            ))}
          </ul>
        </div>
          ))}
          {groups.some((g) => g.list.length > limit) ? <Button variant="ghost" size="sm" className="w-full" onClick={() => setMore(!more)}>{more ? 'Show fewer' : 'Show all'}</Button> : null}
        </div>
      ) : null}
    </div>
  )
}

export function RequestsBlock({ model, ext, types, title, desc, className }: { model: DashModel; ext?: Ext; types?: string[]; title: string; desc?: string; className?: string }) {
  const rows = requestRows(model).filter((r) => !types || types.includes(r.key))
  const n = waitingTotal(rows)
  return <Block id="requests" title={title} desc={desc} action={<Badge variant="outline" data-testid="waiting-badge">{n} waiting</Badge>} prov="via dash-summary, requests in your scope" className={className}><Requests model={model} ext={ext} types={types} /></Block>
}

export function LateList({ model }: { model: DashModel }) {
  const a = model.attendance
  if (!a || a.unavailable || !a.people) return <NotAvailable why="Today's punches could not be read just now." />
  const l = lateRows(a.people)
  if (!l.known) return <NotAvailable why="The late rule could not be read just now, so no late list is shown." />
  if (!l.rows.length) return <Empty text="No late arrivals today." />
  return <ul className="flex flex-col divide-y">{l.rows.map((x: { name: string; dept: string; at: string }) => <li key={x.name} className="flex items-center justify-between gap-2 py-2 text-sm first:pt-0 last:pb-0"><span className="font-medium">{x.name}<span className="ms-2 text-xs font-normal text-muted-foreground">{x.dept}</span></span><Pill tone="bad">In {x.at}</Pill></li>)}</ul>
}

export function LeaveToday({ ext }: { ext?: Ext }) {
  if (!ext?.onLeave) return <NotAvailable why="Who is on leave today is not part of this view yet." />
  if (!ext.onLeave.length) return <Empty text="Nobody is on leave today." />
  return <ul className="flex flex-col divide-y">{ext.onLeave.map((x) => <li key={x.name} className="flex items-center justify-between gap-2 py-2 text-sm first:pt-0 last:pb-0"><span className="font-medium">{x.name}<span className="ms-2 text-xs font-normal text-muted-foreground">{x.dept}</span></span><span className="text-xs text-muted-foreground">{x.back}</span></li>)}</ul>
}

export function HiringList({ model }: { model: DashModel }) {
  const h = model.hiring
  if (!h) return <NotAvailable why="Hiring is not part of this view." />
  if (h.unavailable) return <NotAvailable why="Open roles could not be read just now." />
  if (!h.openings?.length) return <Empty text="No open hiring." />
  return <ul className="flex flex-col divide-y">{h.openings.map((x) => <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm first:pt-0 last:pb-0"><span className="font-medium">{x.title}<span className="ms-2 text-xs font-normal text-muted-foreground">{x.dept}</span></span><span className="text-xs text-muted-foreground">{x.vacancies} {x.vacancies === 1 ? 'vacancy' : 'vacancies'}</span></li>)}</ul>
}

type Part = 'waiting' | 'late' | 'leave' | 'hiring' | 'notices'

/** The mockup's "HR activity today" card: four numbers, then tabs for the lists. Shows only the parts the response holds. */
export function HrBlock({ model, ext, parts = ['waiting', 'late', 'leave', 'hiring', 'notices'], title = 'HR activity today', desc, className }: { model: DashModel; ext?: Ext; parts?: Part[]; title?: string; desc?: string; className?: string }) {
  const a = model.attendance
  const rows = requestRows(model)
  const waiting = waitingTotal(rows)
  const att = a && !a.unavailable && a.people ? a : null
  const late = att ? lateRows(att.people || []) : null
  const lateN = att && !att.lateUnavailable && typeof att.late === 'number' ? att.late : null
  const hasReq = rows.some((r) => r.key !== 'hiring')
  const tabs = ([
    { k: 'waiting', label: 'Waiting', n: waiting }, { k: 'late', label: 'Late', n: late?.rows.length }, { k: 'leave', label: 'On leave', n: ext?.onLeave?.length },
    { k: 'hiring', label: 'Hiring', n: model.hiring && !model.hiring.unavailable ? model.hiring.open : undefined }, { k: 'notices', label: 'Notices', n: undefined },
  ] as { k: Part; label: string; n?: number }[]).filter((t) => parts.includes(t.k) && (t.k !== 'waiting' || hasReq) && (t.k !== 'hiring' || !!model.hiring))
  const NA = <span className="text-base font-medium text-muted-foreground">Not available yet</span>
  return (
    <Block id="hr" title={title} desc={desc || (model.scope.template === 'owner' || model.scope.template === 'ops' ? 'Whole floor today' : 'Your branch only, today')} prov={'via dash-summary, ' + (model.scope.kind === 'all' || model.scope.kind === 'ops' ? 'all branches (RTDB today + HRM)' : 'your branch only (from reports-to)')} className={className}>
      <div className="grid grid-cols-2 gap-2 @xl:grid-cols-4">
        <Tile label="In today" value={att ? `${(att.in || 0) + (att.out || 0)} / ${att.total || 0}` : NA} sub={att ? 'Punched in so far' : undefined} tone={att ? 'ok' : 'none'} />
        <Tile label="Late" value={lateN == null ? NA : lateN} sub={lateN == null ? undefined : 'First punch after shift'} tone={lateN ? 'bad' : 'none'} />
        <Tile label="On leave" value={ext?.onLeave ? ext.onLeave.length : NA} sub={ext?.onLeave ? 'Approved leave' : undefined} />
        <Tile label="Waiting" value={hasReq ? waiting : NA} sub={hasReq ? 'To decide or forward' : undefined} tone={waiting ? 'wait' : 'none'} />
      </div>
      {tabs.length ? (
        <Tabs defaultValue={tabs[0].k} className="mt-4">
          <div className="overflow-x-auto pb-1"><TabsList className="!w-max">{tabs.map((t) => <TabsTrigger key={t.k} value={t.k} className="px-3">{t.label}{t.n !== undefined ? <Badge variant="secondary" className="ms-1 h-4 min-w-4 px-1 text-[10px]">{t.n}</Badge> : null}</TabsTrigger>)}</TabsList></div>
          <TabsContent value="waiting"><Requests model={model} ext={ext} types={['leave', 'attendance', 'shift']} /></TabsContent>
          <TabsContent value="late"><LateList model={model} /></TabsContent>
          <TabsContent value="leave"><LeaveToday ext={ext} /></TabsContent>
          <TabsContent value="hiring"><HiringList model={model} /></TabsContent>
          <TabsContent value="notices"><Notices model={model} /></TabsContent>
        </Tabs>
      ) : null}
    </Block>
  )
}
