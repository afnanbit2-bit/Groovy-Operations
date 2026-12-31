// Sign-up Requests, HR side, list (views/SignupRequests.vue). Every action is a call to a server function (api/signup.ts); with the backend flag OFF the screen says plainly
// that the backend is not deployed. Errors from the server are shown as they come (see the "add" note: the server has no such action today and the screen says what it was told).
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { Archive, Lock } from 'lucide-react'
import { fmtDmy } from '@hrm/logic/format'
import { useSignupStore } from '@hrm/stores/signup'
import { SIGNUP_FLAGS, SIGNUP_STATUSES, SignupApiError, type AddRequestInput } from '@hrm/api/signup'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@kit/components/ui/table'
import { ToggleButton } from '@kit/components/ui/toggle-button'
import { useVue } from '~/bridge'
import { session } from '~/shell/session'
import { Banner } from '~/ui/Banner'
import { Loading } from '~/ui/Loading'
import { NativeSelect } from '~/ui/NativeSelect'
import { PageActions } from '~/ui/PageActions'
import { Pill } from '~/ui/Pill'
import { toast } from '~/ui/toast'
import { useAll } from '~/ui/live'
import { PAvatar } from '~/ui/people'
import { ConfirmReasonDialogs } from './signup/Dialogs'

export const SIGNUP_TONE: Record<string, string> = { Pending: 'amber', Approved: 'green', Rejected: 'red', Activated: 'blue', Expired: 'gray' }
export const SIGNUP_FTONE: Record<string, string> = { 'Ambiguous match': 'amber', 'Already has a login': 'blue', 'Name differs': 'violet' }

export function SignupRequests() {
  const s = useAll(useSignupStore)
  const role = useVue(session.role)
  const navigate = useNavigate()
  const [adding, setAdding] = useState(false)
  const [addErr, setAddErr] = useState('')
  const [busy, setBusy] = useState(false)
  const blocked = role !== 'owner' // the sign-up server (signup-admin) answers 403 to everyone but an owner
  useEffect(() => { if (!blocked) void s.load(true) }, []) // eslint-disable-line react-hooks/exhaustive-deps; every visit reads the list again (a new request may have come in)
  const count = (k: string) => (k === 'All' ? s.requests.length : s.requests.filter((r) => r.status === k).length)
  async function add(v: AddRequestInput) {
    setBusy(true); setAddErr('')
    try { const r = await s.add(v); setAdding(false); toast(`Sign-up request added for ${r.name}.`) }
    catch (e) { setAddErr(e instanceof SignupApiError ? e.message : 'Could not add the request.') }
    finally { setBusy(false) }
  }
  if (blocked) return <div className="mx-auto max-w-5xl" data-testid="signup-blocked"><Card><CardContent><div className="flex flex-col items-center gap-1 px-4 py-6 text-center"><Lock className="size-5 text-muted-foreground" aria-hidden /><b className="text-sm">Owners only.</b><p className="m-0 text-sm text-muted-foreground">Only an owner can see and decide sign-up requests. Ask an owner if you need something here.</p></div></CardContent></Card></div>
  const open = (id: string) => navigate('/signup-request/' + id)
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-3" data-testid="signup-requests">
      <PageActions>
        {s.status === 'ready' ? <Button size="sm" variant="outline" data-testid="signup-refresh" disabled={s.refreshing} onClick={() => void s.load(true)}>{s.refreshing ? 'Refreshing' : 'Refresh'}</Button> : null}
        {s.status === 'ready' ? <Button size="sm" data-testid="add-request" onClick={() => setAdding(true)}>Add Sign-up Request</Button> : null}
      </PageActions>
      {s.refreshError && s.status === 'ready' ? <Banner tone="red" data-testid="signup-refresh-error">{s.refreshError}</Banner> : null}
      {s.status === 'off' ? (
        <Card data-testid="backend-off"><CardContent><div className="flex flex-col items-center gap-1 px-4 py-6 text-center"><Archive className="size-5 text-muted-foreground" aria-hidden /><b className="text-sm">Sign-up backend not deployed</b><p className="m-0 max-w-prose text-sm text-muted-foreground">Self sign-up is built on the server (the sign-up requests collection and the approve function). That part is not live yet, so this screen has nothing to show. It switches on when the backend is deployed.</p></div></CardContent></Card>
      ) : s.status === 'error' ? (
        <div data-testid="signup-error" className="flex flex-col items-start gap-2"><Banner tone="red">{s.notDeployed ? 'The sign-up service is not deployed yet.' : s.error}</Banner>{!s.notDeployed ? <Button variant="outline" onClick={() => void s.load(true)}>Try again</Button> : null}</div>
      ) : s.status !== 'ready' ? <Loading label="Loading sign-up requests" /> : (
        <>
          <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-1.5">
            {['All', ...SIGNUP_STATUSES].map((k) => <ToggleButton key={k} size="sm" pressed={s.chip === k} data-chip={k} onClick={() => { s.chip = k as typeof s.chip }}>{k} <i className="not-italic opacity-70">{count(k)}</i></ToggleButton>)}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input type="text" className="max-w-48" aria-label="Name" placeholder="Name" data-testid="f-name" value={s.filter.q} onChange={(e) => { s.filter.q = e.target.value }} />
            <Input type="text" className="max-w-36" aria-label="Machine ID" placeholder="Machine ID" value={s.filter.mid} onChange={(e) => { s.filter.mid = e.target.value }} />
            <NativeSelect aria-label="Flag" value={s.filter.flag} onChange={(e) => { s.filter.flag = e.target.value as typeof s.filter.flag }}><option value="">Flag</option>{SIGNUP_FLAGS.map((f) => <option key={f} value={f}>{f}</option>)}</NativeSelect>
            <span className="ml-auto text-sm text-muted-foreground">{s.filtered.length === s.requests.length ? s.requests.length : s.filtered.length + ' of ' + s.requests.length} requests</span>
          </div>
          <Card className="gap-0 overflow-hidden py-0">
            <Table className="min-w-[672px]">
              <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Username</TableHead><TableHead>Status</TableHead><TableHead>Flags</TableHead><TableHead>Machine ID</TableHead><TableHead>Requested</TableHead></TableRow></TableHeader>
              <TableBody>
                {!s.filtered.length ? <TableRow><TableCell colSpan={6}><div className="flex flex-col items-center gap-1 py-6 text-center"><b className="text-sm">No sign-up requests match.</b><p className="m-0 text-sm text-muted-foreground">Try a different name, machine ID or status.</p></div></TableCell></TableRow> : null}
                {s.filtered.map((r) => (
                  <TableRow key={r.id} tabIndex={0} data-row={r.id} className="cursor-pointer" onClick={() => open(r.id)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); open(r.id) } }}>
                    <TableCell><span className="flex items-center gap-2"><PAvatar name={r.name} size={28} /><b>{r.name}</b></span></TableCell>
                    <TableCell>{r.username ? <span className="font-mono">{r.username}</span> : <span className="text-muted-foreground">{r.status === 'Rejected' ? 'None' : 'Set at approval'}</span>}</TableCell>
                    <TableCell><Pill tone={SIGNUP_TONE[r.status]}>{r.status}</Pill></TableCell>
                    <TableCell>{r.flags.length ? <span className="flex flex-wrap gap-1">{r.flags.map((f) => <Pill key={f} tone={SIGNUP_FTONE[f]}>{f}</Pill>)}</span> : <span className="text-muted-foreground">None</span>}</TableCell>
                    <TableCell>{r.machineId}</TableCell><TableCell>{fmtDmy(r.requested)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </>
      )}
      {adding ? <ConfirmReasonDialogs kind="add" busy={busy} error={addErr} onClose={() => setAdding(false)} onAdd={(v) => void add(v)} /> : null}
    </div>
  )
}
