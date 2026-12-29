import { useMemo, useState } from 'react'
import { AlertTriangle, Bug, ChevronDown, ChevronUp, PackageOpen, RefreshCw, ThumbsUp } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleButton, segmentTabClass } from '@/components/ui/toggle-button'
import { StatusChip } from '@/components/StatusChip'
import { bugStats, catLabel, exportable, FILTERS, listFor, nextShown, safeUrl, SORTS, sevLabel, statusLabel, statusTone } from '@/logic/bugs.js'
import { cn } from '@/lib/utils'

// The Bug Tracker screen (Bugs tab): a VIEW of the bug list js/shared.js already loaded. js/activity.js builds `vm` (the visible bugs, the page's own
// filter / sort / open cards) and owns `actions`: every button calls TODAY's own bug function (assign, status, comment, upvote, duplicate, verify,
// export, report). No new read or write is made here (nothing in this file talks to the database). The Fix sessions tab stays today's page (actions.setTab('sessions')).
export type Bug = {
  id: string; title: string; description: string; expected: string; severity: string; status: string; category: string
  reporter: string; role: string; page: string; ago: string; resolvedAt: number; reportedAt: number; upvotes: string[]; screenshot: string
  assignedTo: string; resolution: string; duplicateOf: string; verified: boolean; fixedByClaude: string
  comments: { by: string; text: string; ago: string }[]
}
export type BugVm = { isOM: boolean; me: string; bugs: Bug[]; now: number; error: string; filter: string; sort: string; open: string[]; page: number }
type Actions = {
  report: () => void; setTab: (t: string) => void; retry: () => void; exportFix: () => void
  upvote: (id: string) => void; comment: (id: string) => void; assign: (id: string) => void; status: (id: string, s: string) => void
  duplicate: (id: string) => void; verify: (id: string) => void; openUrl: (u: string) => void
  remember: (st: { filter?: string; sort?: string; open?: string[] }) => void
}

const SEV_CLS: Record<string, string> = {
  critical: 'border-transparent bg-destructive-soft text-destructive-soft-foreground',
  high: 'border-destructive text-foreground',
}
const SEV_BORDER: Record<string, string> = { critical: 'border-l-destructive', high: 'border-l-destructive/60' }

function Tile({ label, value, tone, testid }: { label: string; value: number; tone?: 'red' | 'green'; testid: string }) {
  return (
    <Card size="sm" className={cn('gap-1 py-3', tone === 'red' && 'bg-destructive-soft', tone === 'green' && 'bg-success-soft')} data-testid={testid}>
      <CardContent className="flex flex-col gap-1 px-3">
        <span className={cn('text-sm text-muted-foreground', tone === 'red' && 'text-destructive-soft-foreground', tone === 'green' && 'text-success-soft-foreground')}>{label}</span>
        <span className={cn('text-2xl font-semibold tabular-nums', tone === 'red' && 'text-destructive-soft-foreground', tone === 'green' && 'text-success-soft-foreground')} data-testid={testid + '-n'}>{value}</span>
      </CardContent>
    </Card>
  )
}

function BugCard({ b, isOM, me, open, toggle, a }: { b: Bug; isOM: boolean; me: string; open: boolean; toggle: () => void; a: Actions }) {
  const tone = statusTone(b.status)
  const up = b.upvotes.length
  const mine = b.upvotes.indexOf(me) > -1
  const shot = safeUrl(b.screenshot)
  return (
    <Card size="sm" data-testid="bug-card" data-bug={b.id} data-severity={b.severity} data-status={b.status} className={cn('border-l-4 border-l-border py-0', SEV_BORDER[b.severity])}>
      <div className="flex items-start gap-2 p-3 sm:p-4">
        <button type="button" onClick={toggle} aria-expanded={open} aria-controls={'bug-body-' + b.id} data-testid="bug-head" className="flex min-w-0 flex-1 flex-col items-start gap-2 text-left">
          <span className="flex flex-wrap items-center gap-1.5">
            <Badge variant="outline" className={cn('h-auto py-1', SEV_CLS[b.severity])} data-testid="bug-sev">{sevLabel(b.severity)}</Badge>
            {tone ? <StatusChip tone={tone} label={statusLabel(b.status)} /> : <Badge variant="secondary" className="h-auto py-1">{statusLabel(b.status)}</Badge>}
            <Badge variant="outline" className="h-auto py-1">{catLabel(b.category)}</Badge>
          </span>
          <span className="text-base font-semibold break-words" data-testid="bug-title">{b.title}</span>
          <span className="text-xs text-muted-foreground">Reported by {b.reporter || '-'} ({b.role || '-'}) · {b.ago} · on {b.page || '-'}</span>
        </button>
        <div className="flex shrink-0 items-center gap-1">
          <Button size="sm" variant={mine ? 'default' : 'outline'} className="h-9" aria-pressed={mine} aria-label={'Upvote, ' + up + ' so far'} data-testid="bug-up" onClick={() => a.upvote(b.id)}><ThumbsUp aria-hidden />{up}</Button>
          <Button size="icon-sm" variant="ghost" className="size-9" aria-label={open ? 'Close details' : 'Open details'} onClick={toggle}>{open ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}</Button>
        </div>
      </div>
      {open ? (
        <div id={'bug-body-' + b.id} data-testid="bug-body" className="flex flex-col gap-3 border-t border-border p-3 text-sm sm:p-4">
          {b.fixedByClaude ? (
            <div className="flex flex-wrap items-center gap-2 rounded-md bg-success-soft px-3 py-2 text-success-soft-foreground" data-testid="bug-claude">
              <span>Fixed by Claude Code · {b.fixedByClaude}</span>
              {b.verified ? <Badge className="h-auto bg-success py-1 text-success-foreground">Verified</Badge> : isOM ? <Button size="sm" variant="outline" className="ms-auto h-9 text-foreground" onClick={() => a.verify(b.id)}>Verify fix</Button> : null}
            </div>
          ) : null}
          <div><div className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Description</div><p className="whitespace-pre-wrap break-words">{b.description || '(none)'}</p></div>
          {b.expected ? <div><div className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Expected</div><p className="whitespace-pre-wrap break-words">{b.expected}</p></div> : null}
          {shot ? <button type="button" onClick={() => a.openUrl(shot)} aria-label="Open the screenshot in a new tab" className="w-fit"><img src={shot} alt="Screenshot sent with the report" className="max-h-64 max-w-full rounded-md border border-border" /></button> : null}
          {b.assignedTo ? <p className="text-muted-foreground">Assigned to: <b className="text-foreground">{b.assignedTo}</b></p> : null}
          {b.resolution ? <p className="text-success-soft-foreground dark:text-success-soft-foreground">Resolution: {b.resolution}</p> : null}
          {b.duplicateOf ? <p className="text-muted-foreground">Duplicate of: {b.duplicateOf}</p> : null}
          {b.comments.length ? (
            <div data-testid="bug-comments"><div className="mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">Comments ({b.comments.length})</div>
              <div className="flex flex-col gap-1">{b.comments.map((c, i) => <div key={i} className="rounded-md bg-muted px-3 py-2"><div className="text-xs text-muted-foreground">{c.by || '-'} · {c.ago}</div><div className="break-words">{c.text}</div></div>)}</div></div>
          ) : null}
          <div className="flex gap-2">
            <Input id={'bug-comment-' + b.id} aria-label="Add a comment" placeholder="Add a comment" className="h-9 flex-1" data-testid="bug-comment-input" />
            <Button size="sm" variant="outline" className="h-9" data-testid="bug-comment-send" onClick={() => a.comment(b.id)}>Send</Button>
          </div>
          {isOM ? (
            <div className="flex flex-wrap gap-2 border-t border-border pt-3" data-testid="bug-owner-actions">
              <Button size="sm" variant="outline" className="h-9" onClick={() => a.assign(b.id)}>Assign</Button>
              <Button size="sm" variant="outline" className="h-9" onClick={() => a.status(b.id, 'investigating')}>Investigating</Button>
              <Button size="sm" variant="outline" className="h-9" onClick={() => a.status(b.id, 'fixed')}>Mark fixed</Button>
              <Button size="sm" variant="outline" className="h-9" onClick={() => a.status(b.id, 'wont-fix')}>Won't fix</Button>
              <Button size="sm" variant="outline" className="h-9" onClick={() => a.duplicate(b.id)}>Duplicate</Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </Card>
  )
}

export default function BugTracker({ vm, actions }: { vm: BugVm; actions: Actions }) {
  const [filter, setFilter] = useState(vm.filter)
  const [sort, setSort] = useState(vm.sort)
  const [openIds, setOpenIds] = useState<string[]>(vm.open)
  const [shown, setShown] = useState(vm.page)
  const stats = useMemo(() => bugStats(vm.bugs, vm.now), [vm.bugs, vm.now])
  const list = useMemo(() => listFor(vm.bugs, filter, sort), [vm.bugs, filter, sort])
  const exp = useMemo(() => (vm.isOM ? exportable(vm.bugs, filter).length : 0), [vm.bugs, filter, vm.isOM])
  const part = list.slice(0, shown)
  const toggle = (id: string) => setOpenIds(o => { const n = o.indexOf(id) > -1 ? o.filter(x => x !== id) : o.concat(id); actions.remember({ open: n }); return n })
  const pick = (f: string) => { setFilter(f); setShown(vm.page); actions.remember({ filter: f }) }
  return (
    <div data-testid="kit-bugs" className="mx-auto flex max-w-5xl flex-col gap-4 p-1 pb-32 text-foreground sm:pb-24">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{vm.isOM ? 'Internal bug reports across the app' : 'Your reported bugs'}</p>
        <Button onClick={actions.report} data-testid="bug-report"><Bug aria-hidden />Report a bug</Button>
      </div>
      {vm.error ? (
        <Alert variant="destructive" data-testid="bug-error"><AlertTriangle aria-hidden /><AlertTitle>The bug reports could not be read</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-2">({vm.error}). This is not an empty list. Try again in a moment.<Button size="sm" variant="outline" className="text-foreground" onClick={actions.retry}><RefreshCw aria-hidden />Try again</Button></AlertDescription></Alert>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 sm:gap-3" data-testid="bug-stats">
            <Tile label="Critical" value={stats.critical} tone="red" testid="bug-s-critical" />
            <Tile label="High" value={stats.high} testid="bug-s-high" />
            <Tile label="Open" value={stats.open} testid="bug-s-open" />
            <Tile label="Fixed this week" value={stats.fixedWeek} tone="green" testid="bug-s-fixed" />
            <Tile label="Total" value={stats.total} testid="bug-s-total" />
          </div>
          {vm.isOM ? (
            <div role="tablist" aria-label="Bug tracker" className="flex w-full gap-1 rounded-lg bg-muted p-1 sm:w-fit">
              <button role="tab" aria-selected="true" className={segmentTabClass(true)}>Bugs</button>
              <button role="tab" aria-selected="false" data-testid="bug-tab-sessions" className={segmentTabClass(false)} onClick={() => actions.setTab('sessions')}>Fix sessions</button>
            </div>
          ) : null}
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center" data-testid="bug-filters">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter">
              {FILTERS.map(f => <ToggleButton key={f.key} size="sm" className="h-9" pressed={filter === f.key} data-filter={f.key} onClick={() => pick(f.key)}>{f.label}</ToggleButton>)}
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:ms-auto">
              {vm.isOM ? <Button size="sm" variant="outline" className="h-9" data-testid="bug-export" onClick={actions.exportFix}><PackageOpen aria-hidden />Export for fix ({exp})</Button> : null}
              <Select value={sort} onValueChange={v => { setSort(String(v)); actions.remember({ sort: String(v) }) }} items={SORTS.map(s => ({ value: s.key, label: s.label }))}>
                <SelectTrigger className="h-9 sm:w-48" aria-label="Sort" data-testid="bug-sort"><SelectValue /></SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>{SORTS.map(s => <SelectItem key={s.key} value={s.key}>{s.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          {vm.bugs.length === 0 ? (
            <div role="status" data-testid="bug-empty" className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground"><span className="font-medium text-foreground">No bugs reported yet.</span>Use "Report a bug" when something does not work.</div>
          ) : list.length === 0 ? (
            <div role="status" data-testid="bug-nomatch" className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground"><span className="font-medium text-foreground">No bugs match this filter.</span><Button size="sm" variant="outline" onClick={() => pick('all')}>Show all</Button></div>
          ) : (
            <>
              <div className="flex flex-col gap-3" data-testid="bug-list">{part.map((b: Bug) => <BugCard key={b.id} b={b} isOM={vm.isOM} me={vm.me} open={openIds.indexOf(b.id) > -1} toggle={() => toggle(b.id)} a={actions} />)}</div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm" data-testid="bug-pager">
                <span data-testid="bug-showing">Showing {part.length} of {list.length} bugs</span>
                {part.length < list.length ? <Button size="sm" variant="outline" className="h-9" data-testid="bug-more" onClick={() => setShown(s => nextShown(s, list.length, vm.page))}>Show {Math.min(vm.page, list.length - part.length)} more</Button> : null}
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
