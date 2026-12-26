import { useMemo, useState } from 'react'
import { ArrowLeft, ChevronDown, ChevronRight, Cog, Eye, KeyRound, Pencil, Plus, Trash2, TriangleAlert, Wallet, type LucideIcon } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { ToggleButton } from '@/components/ui/toggle-button'
import { drilldown, inRange, mayBeIncomplete, overview, PRESETS, whenText } from '@/logic/monitor.js'

// The Monitor screen (owner-only oversight): a read-only VIEW. js/activity.js reads the rows (same query as the old page) and decides
// each row's category / watched flag / role tier; the range, grouping and counting is src/logic/monitor.js. Nothing is written from here.
export type MonitorRow = { id: string; user: string; u: string; action: string; detail: string; ts: number; dateText: string; typeKey: string; typeLabel: string; watched: boolean; tier: number }
export type MonitorVm = { rows: MonitorRow[]; cats: { key: string; label: string }[]; watchLabel: string; fetchLimit: number; now: number }

const ICONS: Record<string, LucideIcon> = { auth: KeyRound, delete: Trash2, money: Wallet, edit: Pencil, create: Plus, other: Cog }

function Watched() {
  return <Badge variant="outline" data-status="uncleared" className="h-auto gap-1 border-transparent bg-destructive-soft py-0.5 text-destructive-soft-foreground"><Eye aria-hidden className="size-3" />Watched</Badge>
}

export default function Monitor({ vm }: { vm: MonitorVm }) {
  const [preset, setPreset] = useState('today')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [applied, setApplied] = useState({ from: '', to: '' })
  const [q, setQ] = useState('')
  const [person, setPerson] = useState<string | null>(null)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [authOpen, setAuthOpen] = useState(false)
  const filter = useMemo(() => ({ preset, from: applied.from, to: applied.to }), [preset, applied])
  const rangeRows = useMemo(() => inRange(vm.rows, filter, vm.now), [vm.rows, vm.now, filter])
  const incomplete = mayBeIncomplete(vm.rows, vm.fetchLimit, filter, vm.now)
  const ov = useMemo(() => overview(rangeRows, person ? '' : q, vm.cats), [rangeRows, q, person, vm.cats])
  const dd = useMemo(() => (person ? drilldown(rangeRows, person, q, vm.cats) : null), [rangeRows, person, q, vm.cats])
  const toggle = (id: string) => setOpen(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const goPerson = (name: string | null) => { setPerson(name); setQ(''); setOpen(new Set()); setAuthOpen(false) }

  return (
    <div data-testid="kit-monitor" className="mx-auto flex max-w-4xl flex-col gap-4 p-1 pb-32 text-foreground sm:pb-24">
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold">Monitor</h2>
        <p className="text-sm text-muted-foreground">Who is doing what, grouped by person. Owners only.</p>
      </div>

      <Card size="sm"><CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Date range">
          {PRESETS.map(p => <ToggleButton key={p.key} size="sm" pressed={preset === p.key} data-preset={p.key} onClick={() => setPreset(p.key)}>{p.label}</ToggleButton>)}
        </div>
        {preset === 'custom' ? (
          <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); setApplied({ from, to }) }}>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">From<Input type="date" aria-label="From" className="h-9 w-auto" value={from} onChange={e => setFrom(e.target.value)} /></label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">To<Input type="date" aria-label="To" className="h-9 w-auto" value={to} onChange={e => setTo(e.target.value)} /></label>
            <Button type="submit" size="sm">Apply</Button>
          </form>
        ) : null}
        {incomplete ? <p className="text-xs text-muted-foreground" data-testid="monitor-incomplete">Showing the most recent {vm.fetchLimit} platform-wide actions (back to {new Date(vm.rows[vm.rows.length - 1].ts).toLocaleDateString('en-GB')}). Older activity in this range is not included.</p> : null}
      </CardContent></Card>

      {person && dd ? (
        <>
          <Button variant="outline" size="sm" className="self-start" onClick={() => goPerson(null)}><ArrowLeft aria-hidden />All profiles</Button>
          <Card size="sm"><CardContent className="flex items-center gap-3">
            <Avatar className="size-10"><AvatarFallback>{person.charAt(0).toUpperCase()}</AvatarFallback></Avatar>
            <div><div className="text-lg font-semibold" data-testid="monitor-person">{person}</div><div className="text-sm text-muted-foreground" data-testid="monitor-person-count">{dd.total} action{dd.total === 1 ? '' : 's'} in range</div></div>
          </CardContent></Card>
          <Input aria-label={'Search ' + person + "'s actions"} placeholder={'Search ' + person + "'s actions"} value={q} onChange={e => setQ(e.target.value)} />
          {!dd.sections.length ? (
            <Card size="sm"><CardContent className="py-6 text-center text-sm text-muted-foreground" data-testid="monitor-nomatch">No matching actions.</CardContent></Card>
          ) : dd.sections.map(s => {
            const I = ICONS[s.key] || Cog
            return (
              <Card key={s.key} size="sm" data-testid="monitor-section" data-cat={s.key}>
                <CardHeader><CardTitle className="flex items-center gap-2 text-sm"><I aria-hidden className="size-4" />{s.label}<Badge variant="secondary" data-testid="monitor-section-count">{s.rows.length}</Badge></CardTitle></CardHeader>
                <CardContent>
                  {s.key === 'auth' && s.rows.length > 1 ? (
                    <div>
                      <button type="button" aria-expanded={authOpen} data-testid="monitor-auth-toggle" onClick={() => setAuthOpen(v => !v)} className="flex min-h-10 w-full items-center justify-between gap-2 text-start text-sm">
                        <span>{s.rows.length} sign-ins, last {whenText(s.rows[0].ts, s.rows[0].dateText)}</span>{authOpen ? <ChevronDown aria-hidden className="size-4" /> : <ChevronRight aria-hidden className="size-4" />}
                      </button>
                      {authOpen ? <ul className="mt-1 flex flex-col gap-1 text-xs text-muted-foreground">{s.rows.map(a => <li key={a.id} data-testid="monitor-entry">{whenText(a.ts, a.dateText)}</li>)}</ul> : null}
                    </div>
                  ) : s.rows.map(a => {
                    const o = open.has(a.id)
                    return (
                      <button key={a.id} type="button" aria-expanded={o} data-testid="monitor-entry" data-watched={a.watched ? '1' : '0'} onClick={() => toggle(a.id)}
                        className={'flex min-h-10 w-full flex-col justify-center border-b border-border py-2 text-start text-sm last:border-b-0 ' + (a.watched ? 'border-s-4 border-s-destructive bg-destructive-soft ps-2' : '')}>
                        <span className="flex items-center justify-between gap-2">
                          <span className="flex flex-wrap items-center gap-1.5">{a.watched ? <TriangleAlert aria-hidden className="size-3.5 text-destructive-soft-foreground" /> : null}{a.action}{a.watched ? <Watched /> : null}</span>
                          {o ? <ChevronDown aria-hidden className="size-3.5 text-muted-foreground" /> : <ChevronRight aria-hidden className="size-3.5 text-muted-foreground" />}
                        </span>
                        {o ? <span className="mt-1 text-xs text-muted-foreground">{a.detail}<br />{whenText(a.ts, a.dateText)}</span> : null}
                      </button>
                    )
                  })}
                </CardContent>
              </Card>
            )
          })}
        </>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3">
            <Card size="sm"><CardHeader className="text-center"><CardTitle className="text-2xl tabular-nums" data-testid="monitor-actions">{ov.actions}</CardTitle><CardDescription>Actions in range</CardDescription></CardHeader></Card>
            <Card size="sm"><CardHeader className="text-center"><CardTitle className="text-2xl tabular-nums" data-testid="monitor-accounts">{ov.accounts}</CardTitle><CardDescription>Active accounts</CardDescription></CardHeader></Card>
            <Card size="sm" data-status={ov.watched ? 'uncleared' : undefined} className={ov.watched ? 'bg-destructive-soft' : ''}>
              <CardHeader className="text-center"><CardTitle className="text-2xl tabular-nums" data-testid="monitor-watched">{ov.watched}</CardTitle><CardDescription className={ov.watched ? 'text-destructive-soft-foreground' : ''}>Watched ({vm.watchLabel})</CardDescription></CardHeader>
            </Card>
          </div>
          {ov.watched ? (
            <Alert variant="destructive" data-testid="monitor-watched-panel">
              <Eye aria-hidden />
              <AlertTitle>Recent watched activity: {vm.watchLabel}</AlertTitle>
              <AlertDescription className="flex flex-col gap-1">
                {ov.watchedShown.map(a => (
                  <button key={a.id} type="button" data-testid="monitor-watched-row" className="min-h-8 text-start text-foreground" onClick={() => goPerson(a.user || 'Unknown')}><b>{a.action}</b> · {a.detail} · <span className="text-xs">{whenText(a.ts, a.dateText)}</span></button>
                ))}
                {ov.watchedMore ? <span className="text-xs">+{ov.watchedMore} more. Open the person's card to see all.</span> : null}
              </AlertDescription>
            </Alert>
          ) : null}
          <Input aria-label="Search people" placeholder="Search people" value={q} onChange={e => setQ(e.target.value)} />
          {ov.accounts === 0 ? (
            <Card size="sm"><CardContent className="flex flex-col items-center gap-2 py-6 text-center text-sm text-muted-foreground" data-testid="monitor-empty"><span className="font-medium text-foreground">No activity in this range</span>Try This week or All time.</CardContent></Card>
          ) : ov.matches === 0 ? (
            <Card size="sm"><CardContent className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground" data-testid="monitor-nomatch">No matching accounts.<Button size="sm" variant="outline" onClick={() => setQ('')}>Clear search</Button></CardContent></Card>
          ) : ov.tiers.map(t => t.people.length ? (
            <section key={t.label} className="flex flex-col gap-2" data-testid="monitor-tier" data-tier={t.label}>
              <h3 className="mt-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t.label}</h3>
              {t.people.map(p => (
                <Card key={p.name} size="sm" data-testid="monitor-person-card" data-person={p.name} className={p.watched ? 'ring-destructive/50' : ''}>
                  <CardContent>
                    <button type="button" className="flex min-h-12 w-full items-center gap-3 text-start" onClick={() => goPerson(p.name)}>
                      <Avatar><AvatarFallback>{p.name.charAt(0).toUpperCase()}</AvatarFallback></Avatar>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2 font-medium">{p.name}{p.watched ? <Badge variant="outline" data-status="uncleared" className="h-auto gap-1 border-transparent bg-destructive-soft py-0.5 text-destructive-soft-foreground"><TriangleAlert aria-hidden className="size-3" />{p.watched} watched</Badge> : null}</span>
                        <span className="block text-xs text-muted-foreground">{p.count} action{p.count === 1 ? '' : 's'} · last {whenText(p.last.ts, p.last.dateText)}</span>
                        <span className="mt-1.5 flex flex-wrap gap-1">{p.chips.map(c => <Badge key={c.key} variant="secondary" data-chip={c.key}>{c.label} {c.count}</Badge>)}</span>
                      </span>
                      <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
                    </button>
                  </CardContent>
                </Card>
              ))}
            </section>
          ) : null)}
        </>
      )}
    </div>
  )
}
