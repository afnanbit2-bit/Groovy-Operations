// Logins (components/LoginsSection.vue): a read-only list of who already has a login and where it came from, so a duplicate is never created. A section of Policy Engine, owners only.
// Passwords are never shown and nothing here changes anything. Opens straight to one login from /policy?login=<username>&src=<signup|builtin>.
import { useEffect, useState } from 'react'
import { Link, useSearchParams, useLocation } from 'react-router'
import { Info, Search } from 'lucide-react'
import { useLoginsStore, type LoginTab } from '@hrm/stores/logins'
import { karachiWhen } from '@hrm/logic/format'
import type { LoginRow } from '@hrm/api/signup'
import { Button, buttonVariants } from '@kit/components/ui/button'
import { Card, CardContent } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@kit/components/ui/table'
import { ToggleButton } from '@kit/components/ui/toggle-button'
import { Banner } from '~/ui/Banner'
import { Dialog } from '~/ui/Dialog'
import { Empty } from '~/ui/Empty'
import { Loading } from '~/ui/Loading'
import { NativeSelect } from '~/ui/NativeSelect'
import { Pill } from '~/ui/Pill'
import { useAll } from '~/ui/live'
import { PAvatar } from '~/ui/people'

const TABS: Array<[LoginTab, string]> = [['all', 'All'], ['signup', 'Sign-up account'], ['builtin', 'Built-in login'], ['none', 'No login']]
const SRC = { signup: 'Sign-up account', builtin: 'Built-in login' } as const
const nm = (r: LoginRow) => r.name || r.username
const made = (r: LoginRow) => (r.createdAt ? karachiWhen(r.createdAt) : '')
const statusText = (r: LoginRow) => (r.status ? r.status.charAt(0).toUpperCase() + r.status.slice(1) : '')
const joined = (d: string) => (d ? karachiWhen(Date.parse(d + 'T00:00:00Z') - 5 * 3600000) : '')
const mono = 'font-mono'
const scroll = () => document.getElementById('logins')?.scrollIntoView?.({ block: 'start' })

export function LoginsSection() {
  const s = useAll(useLoginsStore)
  const [params] = useSearchParams()
  const loc = useLocation()
  const [open, setOpen] = useState<LoginRow | null>(null)
  const u = params.get('login') || '', src = params.get('src') || ''
  useEffect(() => { void s.load().then(() => { if (loc.hash === '#logins') scroll() }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!u || s.status !== 'ready') return
    const hit = s.find(u, src) || s.find(u)
    if (hit) setOpen(hit)
    scroll()
  }, [u, src, s.status]) // eslint-disable-line react-hooks/exhaustive-deps
  const srcPill = (r: LoginRow) => <Pill tone={r.source === 'signup' ? 'blue' : 'gray'}>{SRC[r.source]}</Pill>
  return (
    <section className="flex flex-col gap-3" data-testid="logins">
      <p className="m-0 max-w-[70ch] text-sm text-muted-foreground">Read only. Shows who already has a login and where it came from, so a duplicate is never created. Passwords are not shown. Owners only.</p>
      {s.status === 'idle' || s.status === 'loading' ? <Loading label="Loading logins" />
        : s.status === 'off' ? <Card data-testid="logins-off"><CardContent><Empty title="Sign-up backend not deployed">Logins switch on when the sign-up server functions are deployed.</Empty></CardContent></Card>
        : s.status === 'error' ? <Banner tone="red" data-testid="logins-error">{s.error}</Banner>
        : (
          <>
            <div role="group" aria-label="Filter by source" className="flex flex-wrap gap-1.5">{TABS.map(([k, l]) => <ToggleButton key={k} size="sm" pressed={s.tab === k} data-tab={k} onClick={() => s.setTab(k)}>{l} <i className="not-italic opacity-70">{s.counts[k]}</i></ToggleButton>)}</div>
            {s.tab === 'none' ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Input className="max-w-48" aria-label="Name" placeholder="Name" value={s.f.name} onChange={(e) => { s.f.name = e.target.value }} />
                  <Input className="max-w-36" aria-label="Machine ID" placeholder="Machine ID" value={s.f.machineId} onChange={(e) => { s.f.machineId = e.target.value }} />
                  <span className="ml-auto text-sm text-muted-foreground" data-testid="logins-count">{s.filtered ? s.shownNone.length + ' of ' + s.counts.none : s.counts.none} employees without a login</span>
                </div>
                <Card className="gap-0 overflow-hidden py-0"><Table className="min-w-[720px]" data-testid="nologin-table">
                  <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Machine ID</TableHead><TableHead>Department</TableHead><TableHead>Employee</TableHead><TableHead>Joined</TableHead><TableHead>Note</TableHead><TableHead><span className="sr-only">Action</span></TableHead></TableRow></TableHeader>
                  <TableBody>
                    {s.shownNone.map((x) => (
                      <TableRow key={x.employeeId} data-testid="nologin-row">
                        <TableCell><span className="flex items-center gap-2"><PAvatar name={x.name || '?'} size={28} /><b>{x.name}</b></span></TableCell>
                        <TableCell className={mono}>{x.machineId || 'None'}</TableCell><TableCell>{x.department || 'None'}</TableCell><TableCell className={mono}>{x.employeeId}</TableCell>
                        <TableCell>{joined(x.joinDate) || 'Not recorded'}</TableCell>
                        <TableCell>{x.usernamePrefilled ? <Pill tone="amber" data-testid="prefilled-note">Username pre-filled, not a login</Pill> : <span className="text-muted-foreground">None</span>}</TableCell>
                        <TableCell><Link className={buttonVariants({ variant: 'outline', size: 'sm' })} to="/employees">View employee</Link></TableCell>
                      </TableRow>
                    ))}
                    {!s.shownNone.length ? <TableRow><TableCell colSpan={7}><div className="flex flex-col items-center gap-1 py-6 text-center"><Search className="size-5 text-muted-foreground" aria-hidden /><b className="text-sm">{s.filtered ? 'No employees match.' : 'Everyone has a login.'}</b><p className="m-0 text-sm text-muted-foreground">{s.filtered ? 'Try a different name or machine ID.' : 'No active employee is without a sign-up account or a built-in login.'}</p>{s.filtered ? <Button size="sm" variant="outline" onClick={() => s.clear()}>Clear filters</Button> : null}</div></TableCell></TableRow> : null}
                  </TableBody>
                </Table></Card>
                <p className="m-0 text-xs text-muted-foreground">These employees have no sign-up account and no built-in login. A sign-up request from any of them will not be flagged.</p>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Input className="max-w-48" aria-label="Name" placeholder="Name" value={s.f.name} onChange={(e) => { s.f.name = e.target.value }} />
                  <Input className="max-w-48" aria-label="Username" placeholder="Username" value={s.f.username} onChange={(e) => { s.f.username = e.target.value }} />
                  <NativeSelect aria-label="Source" value={s.f.source} onChange={(e) => { s.f.source = e.target.value as typeof s.f.source }}><option value="">Source</option><option value="signup">Sign-up account</option><option value="builtin">Built-in login</option></NativeSelect>
                  <span className="ml-auto text-sm text-muted-foreground" data-testid="logins-count">{s.filtered ? s.shown.length + ' of ' + s.counts[s.tab] : s.shown.length} logins</span>
                </div>
                <Card className="gap-0 overflow-hidden py-0"><Table className="min-w-[880px]" data-testid="logins-table">
                  <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Username</TableHead><TableHead>Source</TableHead><TableHead>Role</TableHead><TableHead>Department</TableHead><TableHead>Created</TableHead><TableHead><span className="sr-only">Action</span></TableHead></TableRow></TableHeader>
                  <TableBody>
                    {s.shown.map((r) => (
                      <TableRow key={r.source + r.username} data-testid="login-row" data-state={open && open.username === r.username && open.source === r.source ? 'selected' : undefined}>
                        <TableCell><span className="flex items-center gap-2"><PAvatar name={nm(r)} size={28} /><b>{nm(r)}</b></span></TableCell>
                        <TableCell className={mono}>{r.username}</TableCell><TableCell>{srcPill(r)}</TableCell>
                        <TableCell>{r.role || <span className="text-muted-foreground">Not recorded</span>}</TableCell><TableCell>{r.department || <span className="text-muted-foreground">Not linked</span>}</TableCell>
                        <TableCell>{made(r) || <span className="text-muted-foreground">Built in</span>}</TableCell>
                        <TableCell><Button size="sm" variant="outline" aria-label={'View ' + nm(r)} data-testid="login-view" onClick={() => setOpen(r)}>View</Button></TableCell>
                      </TableRow>
                    ))}
                    {!s.shown.length ? <TableRow><TableCell colSpan={7}><div className="flex flex-col items-center gap-1 py-6 text-center" data-testid="logins-empty"><Search className="size-5 text-muted-foreground" aria-hidden /><b className="text-sm">No logins match.</b><p className="m-0 max-w-prose text-sm text-muted-foreground">Try a different name or username, or clear the source filter. If the person is not here, check the No login tab.</p><Button size="sm" variant="outline" data-testid="logins-clear" onClick={() => s.clear()}>Clear filters</Button></div></TableCell></TableRow> : null}
                  </TableBody>
                </Table></Card>
              </>
            )}
          </>
        )}
      {open ? (
        <Dialog drawer title="Login detail" onClose={() => setOpen(null)}>
          <div className="flex flex-col gap-3 text-sm" data-testid="login-detail">
            <div className="flex items-center gap-2"><PAvatar name={nm(open)} size={36} /><b className="text-base">{nm(open)}</b></div>
            <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-2">
              <dt className="text-muted-foreground">Username</dt><dd className={'m-0 ' + mono}>{open.username}</dd>
              <dt className="text-muted-foreground">Linked employee</dt><dd className="m-0">{open.employeeId ? <>{open.name} <span className={'text-muted-foreground ' + mono}>{open.employeeId}</span></> : <span className="text-muted-foreground">Not linked to an employee</span>}</dd>
              <dt className="text-muted-foreground">Machine ID</dt><dd className={'m-0 ' + mono}>{open.machineId || <span className="text-muted-foreground">None</span>}</dd>
              <dt className="text-muted-foreground">Department</dt><dd className="m-0">{open.department || <span className="text-muted-foreground">None</span>}</dd>
              <dt className="text-muted-foreground">Source</dt><dd className="m-0">{srcPill(open)}</dd>
              <dt className="text-muted-foreground">Role</dt><dd className="m-0">{open.role || <span className="text-muted-foreground">Not recorded</span>}</dd>
              <dt className="text-muted-foreground">Created</dt><dd className="m-0">{made(open) || <span className="text-muted-foreground">Built in to the app, no created date</span>}</dd>
              <dt className="text-muted-foreground">Status</dt><dd className="m-0">{statusText(open) ? <Pill tone="green">{statusText(open)}</Pill> : <span className="text-muted-foreground">Not recorded</span>}</dd>
            </dl>
            <div className="flex items-start gap-2 rounded-lg border bg-muted px-3 py-2"><Info className="mt-0.5 size-4 shrink-0" aria-hidden /><span>Resets are done by owners in Security. Nothing about the password is shown here.{open.source === 'builtin' ? ' This login comes from the app itself and has no sign-up request.' : ''}</span></div>
            <p className="m-0 text-xs text-muted-foreground">Read only. Visible to owners only.</p>
          </div>
        </Dialog>
      ) : null}
    </section>
  )
}
