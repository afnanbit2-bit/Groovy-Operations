// One sign-up request, HR side (views/SignupRequest.vue and SignupRequestGuarded.vue). Approve / Reject / Regenerate are SERVER calls; the owner check is made by the server.
// The buttons are disabled for non-owners only so the screen is honest about who can act. The guard is an error boundary: a bad record can never leave a blank page.
import { Component, useEffect, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowLeft, Info } from 'lucide-react'
import { fmtDmy } from '@hrm/logic/format'
import { useSignupStore } from '@hrm/stores/signup'
import { MAX_WRONG_TRIES, SignupApiError, type ApprovalResult, type SignupRole } from '@hrm/api/signup'
import { Button, buttonVariants } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { cn } from '@kit/lib/utils'
import { useVue } from '~/bridge'
import { session } from '~/shell/session'
import { Banner } from '~/ui/Banner'
import { Empty } from '~/ui/Empty'
import { Field } from '~/ui/Field'
import { Loading } from '~/ui/Loading'
import { Pill } from '~/ui/Pill'
import { toast } from '~/ui/toast'
import { useAll } from '~/ui/live'
import { PAvatar } from '~/ui/people'
import { SIGNUP_FTONE, SIGNUP_TONE } from './SignupRequests'
import { ApproveDialog, CodeDialog, ConfirmReasonDialogs } from './signup/Dialogs'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const norm = (x: string) => x.replace(/\s+/g, '').toLowerCase()

class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(e: unknown) { console.error('screen failed to render', e) }
  render() {
    if (!this.state.failed) return this.props.children
    return <div className="mx-auto max-w-5xl" data-testid="render-error"><Banner tone="red">This screen could not be shown. Go back and try again.</Banner><Link className={buttonVariants({ variant: 'outline', size: 'sm' }) + ' mt-2'} to="/signup-requests">Back to Sign-up Requests</Link></div>
  }
}
export function SignupRequestGuarded() { return <Guard><SignupRequest /></Guard> }

export function SignupRequest() {
  const { rid = '' } = useParams()
  const s = useAll(useSignupStore)
  const role = useVue(session.role)
  const blocked = role === 'worker', owner = role === 'owner'
  const r = s.byId(rid)
  const [pick, setPick] = useState(-1)
  const [dlg, setDlg] = useState<'' | 'approve' | 'reject' | 'regen'>('')
  const [issued, setIssued] = useState<ApprovalResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { if (!blocked) void s.load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (r && pick === -1 && r.pick >= 0) setPick(r.pick) }, [r, pick])

  const pend = r?.status === 'Pending'
  const rec = r && pick >= 0 ? r.candidates[pick] : null
  const shown = r && !pend && r.pick >= 0 ? r.candidates[r.pick] : rec
  const amb = (r?.candidates.length || 0) > 1
  const sugRole: SignupRole = !shown ? 'Worker' : shown.grade >= 4 ? 'Manager' : shown.grade === 3 ? 'Supervisor' : 'Worker'
  const hasLogin = !!shown?.hasLogin
  const reasonRec = shown ? (shown.hasLogin ? shown : null) : r?.candidates.find((c) => c.hasLogin) || null
  const login = reasonRec?.login || null
  const madeShort = (() => { const ms = login?.createdAt; if (typeof ms !== 'number') return ''; const d = new Date(ms + 5 * 3600000); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` })()
  const loginLink = '/policy' + (login ? '?' + new URLSearchParams({ login: login.username, src: login.source }).toString() : '') + '#logins'
  const loginOnFile = !shown ? '' : login && shown.hasLogin ? (login.source === 'signup' ? 'Sign-up account' : 'Built-in login') : shown.hasLogin ? 'Yes' : 'None'
  const prefilledOnly = !!shown && !shown.hasLogin && shown.usernamePrefilled === true
  const canApprove = owner && pend && !!rec && !hasLogin
  const locked = !!r && r.status === 'Approved' && r.wrongTries >= MAX_WRONG_TRIES
  const hint = !pend ? '' : !owner ? 'Only the owner approves sign-ups.'
    : hasLogin ? 'Approve is off because this employee already has a login. Reject this request, or ask an owner to reset the login in Security.'
    : !rec ? (amb ? 'Pick one record in Match detail to enable Approve.' : 'No active employee record has this machine ID and CNIC. Reject this request, or fix the employee record and ask the worker to send it again.')
    : 'Approve asks for the role and a username. Approval is done by the owner.'
  function cls(c: { name: string; machineId: string; cnicLast6: string; mobileOnFile: string } | undefined, k: 'name' | 'machineId' | 'cnicLast6' | 'mobileOnFile') {
    if (!c || !r) return ''
    const typed = { name: r.name, machineId: r.machineId, cnicLast6: r.cnicLast6, mobileOnFile: r.mobile }[k]
    return norm(c[k]) === norm(typed) ? 'text-success-soft-foreground' : k === 'machineId' || k === 'cnicLast6' ? 'bg-destructive-soft text-destructive-soft-foreground' : 'bg-warning-soft text-warning-soft-foreground'
  }
  const deptCls = (i: number) => (i > 0 && r && r.candidates[i] && r.candidates[i].department !== r.candidates[0].department ? 'bg-warning-soft text-warning-soft-foreground' : '')
  const close = () => { setDlg(''); setErr('') }
  const message = (e: unknown) => (e instanceof SignupApiError ? e.message : 'Something went wrong. Try again.')
  async function doApprove(v: { role: SignupRole; username: string }) {
    if (!r || !rec) return
    setBusy(true); setErr('')
    try { setIssued(await s.approve({ id: r.id, employeeId: rec.employeeId, role: v.role, username: v.username })); setDlg('') } catch (e) { setErr(message(e)) } finally { setBusy(false) }
  }
  async function doReject(reason: string) {
    if (!r) return
    setBusy(true); setErr('')
    try { await s.reject({ id: r.id, reason }); setDlg(''); toast('Request rejected.') } catch (e) { setErr(message(e)) } finally { setBusy(false) }
  }
  async function doRegen() {
    if (!r) return
    setBusy(true); setErr('')
    try { setIssued(await s.regenerate(r.id)); setDlg('') } catch (e) { setErr(message(e)) } finally { setBusy(false) }
  }
  function codeClosed() { const x = issued; setIssued(null); if (x) toast(`${x.request.name} approved. Username ${x.username} and code handed over.`) }

  if (blocked) return <div className="mx-auto max-w-5xl" data-testid="signup-blocked"><Card><CardContent><Empty title="Owners and managers only.">This screen is for owners and managers. Ask one of them if you need something here.</Empty></CardContent></Card></div>
  const dis = (v: string, ph = '') => <Input disabled readOnly value={v} placeholder={ph} />
  const THead = ({ i }: { i: number }) => r!.candidates[i]
    ? <label className="flex items-center gap-1.5 font-medium"><input type="radio" name="se-pick" checked={(pend ? pick : r!.pick) === i} disabled={!pend} aria-label={`Use record ${i + 1}, ${r!.candidates[i].employeeId}`} data-pick={i} onChange={() => setPick(i)} /> Record {i + 1}</label>
    : <>Record {i + 1}</>
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-3" data-testid="signup-request">
      <div><Link className={buttonVariants({ variant: 'outline', size: 'sm' })} to="/signup-requests"><ArrowLeft />Back to Sign-up Requests</Link></div>
      {s.status === 'off' ? <Card data-testid="backend-off"><CardContent><Empty title="Sign-up backend not deployed">This screen switches on when the sign-up server functions are deployed.</Empty></CardContent></Card>
        : s.status === 'error' ? <Banner tone="red">{s.notDeployed ? 'The sign-up service is not deployed yet.' : s.error}</Banner>
        : s.status !== 'ready' ? <Loading label="Loading" />
        : !r ? <Card><CardContent><Empty title="Request not found">It may have been removed. Go back to the list.</Empty></CardContent></Card>
        : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <PAvatar name={r.name} size={36} /><h2 className="m-0 text-lg font-semibold">{r.name}</h2>
              <Pill tone={SIGNUP_TONE[r.status]}>{r.status}</Pill>
              {r.flags.map((f) => <Pill key={f} tone={SIGNUP_FTONE[f]}>{f}</Pill>)}
              <span className="text-xs text-muted-foreground">{r.id}</span>
            </div>
            {reasonRec ? (
              <div role="status" data-testid="flag-reason" className="flex items-start gap-2 rounded-lg border bg-muted px-3 py-2 text-sm"><Info className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span><b>Already has a login:</b>
                  {login && login.source === 'signup' ? <> username <span className="font-mono">'{login.username}'</span> (Sign-up account{madeShort ? `, created ${madeShort}` : ''}).</> : login ? <> built-in login <span className="font-mono">'{login.username}'</span>.</> : <> this employee already has a login.</>}
                  {' '}{owner ? <Link className="underline underline-offset-2" to={loginLink} data-testid="view-in-logins">View in Logins</Link> : null}
                </span></div>
            ) : null}
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <div className="flex flex-col gap-3">
                <Card><CardHeader><CardTitle>Request details</CardTitle></CardHeader><CardContent>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field id="se-f1" label="Full name">{dis(r.name)}</Field><Field id="se-f2" label="Machine ID">{dis(r.machineId)}</Field>
                    <Field id="se-f3" label="CNIC last 6 digits">{dis(r.cnicLast6)}</Field><Field id="se-f4" label="Mobile">{dis(r.mobile)}</Field>
                    <Field id="se-f5" label="Username" hint={r.username ? 'Cannot be changed after approval.' : 'HR types it when approving.'}>{dis(r.username, 'Set at approval')}</Field>
                  </div>
                  <p className="mb-0 mt-2.5 text-xs text-muted-foreground">Name, machine ID, CNIC and mobile were typed by the worker on the sign-in screen. The username is typed by HR. The mobile only helps the match; the code is never sent to it.</p>
                </CardContent></Card>
                <Card><CardHeader><CardTitle>Match</CardTitle></CardHeader><CardContent>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1 text-sm"><span className="text-xs font-medium">Matched employee</span>{shown ? <span data-testid="matched">{shown.employeeId} {shown.name}</span> : <span className="text-muted-foreground">{amb && pend ? 'Pick a record in Match detail' : 'No active record has this machine ID and CNIC'}</span>}</div>
                    <Field id="m-d" label="Department">{dis(shown?.department || '', 'None')}</Field><Field id="m-g" label="Grade">{dis(shown ? 'P' + shown.grade : '', 'None')}</Field>
                    <Field id="m-s" label="Suggested role" hint="From department and grade.">{dis(shown ? sugRole : '', 'None')}</Field>
                    <Field id="m-r" label="Role" hint={owner && pend ? 'The owner chooses the role and username in the Approve dialog.' : undefined}>{dis(r.role || sugRole)}</Field>
                    <div className="flex flex-col gap-1 text-sm"><span className="text-xs font-medium">Status</span><span><Pill tone={SIGNUP_TONE[r.status]}>{r.status}</Pill></span></div>
                    <div className="flex flex-col gap-1 text-sm"><span className="text-xs font-medium">Login on file</span><span data-testid="login-on-file">{loginOnFile || 'None'}</span></div>
                  </div>
                  {prefilledOnly ? <div className="mt-3 flex items-start gap-2 rounded-lg border bg-muted px-3 py-2 text-sm" data-testid="prefilled-note"><Info className="mt-0.5 size-4 shrink-0" aria-hidden /><span>A username is pre-filled on the employee record. It is not a login.</span></div> : null}
                </CardContent></Card>
                <Card><CardHeader><CardTitle>Decision</CardTitle></CardHeader><CardContent>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field id="d1" label="Requested">{dis(fmtDmy(r.requested))}</Field><Field id="d2" label="Decided by">{dis(r.decidedBy, 'Not decided')}</Field>
                    <Field id="d3" label="Decided on">{dis(fmtDmy(r.decidedOn), 'Not decided')}</Field><Field id="d4" label="Reject reason">{dis(r.rejectReason, 'None')}</Field>
                  </div>
                </CardContent></Card>
              </div>
              <div className="flex flex-col gap-3">
                {amb && pend ? <Banner tone="amber">Ambiguous match: {r.candidates.length} active employee records fit. Pick the right one in the table before approving.</Banner> : null}
                <Card className="gap-0 overflow-hidden py-0">
                  <CardHeader className="flex flex-row items-center justify-between border-b py-3"><CardTitle>Match detail</CardTitle><Pill tone={amb ? 'amber' : 'gray'}>{r.candidates.length} record{r.candidates.length === 1 ? '' : 's'}</Pill></CardHeader>
                  <div className="overflow-x-auto"><table className="w-full min-w-[420px] text-sm" data-testid="match-table">
                    <thead><tr className="border-b text-left"><th scope="col" className="p-2" /><th scope="col" className="p-2">Typed</th><th scope="col" className="p-2"><THead i={0} /></th><th scope="col" className="p-2"><THead i={1} /></th></tr></thead>
                    <tbody>
                      <tr className="border-b"><td className="p-2 font-medium">Employee</td><td className="p-2 text-muted-foreground">Not typed</td>{[0, 1].map((i) => <td key={i} className="p-2">{r.candidates[i]?.employeeId || ''}{!r.candidates[i] ? <span className="text-muted-foreground">None</span> : null}</td>)}</tr>
                      {([['Name', r.name, 'name'], ['Machine ID', r.machineId, 'machineId'], ['CNIC last 6', r.cnicLast6, 'cnicLast6'], ['Mobile', r.mobile, 'mobileOnFile']] as const).map(([lab, typed, k]) => (
                        <tr key={k} className="border-b"><td className="p-2 font-medium">{lab}</td><td className="p-2">{typed}</td>
                          {[0, 1].map((i) => <td key={i} className={cn('p-2', cls(r.candidates[i], k))}>{r.candidates[i] ? (k === 'mobileOnFile' ? r.candidates[i].mobileOnFile || 'None on file' : r.candidates[i][k]) : <span className="text-muted-foreground">{k === 'name' && i === 1 && r.candidates.length === 1 ? 'No second record' : 'No record'}</span>}</td>)}</tr>
                      ))}
                      <tr><td className="p-2 font-medium">Department</td><td className="p-2 text-muted-foreground">Not typed</td>{[0, 1].map((i) => <td key={i} className={cn('p-2', deptCls(i))}>{r.candidates[i] ? r.candidates[i].department : <span className="text-muted-foreground">None</span>}</td>)}</tr>
                    </tbody>
                  </table></div>
                  <p className="m-0 p-3 text-xs text-muted-foreground">! means machine ID or CNIC does not match. ~ means name, mobile or department differs. Only active employee records are searched, on machine ID and CNIC last 6; mobile supports the match.{amb ? ' Pick the right record with the radio button.' : ''}</p>
                </Card>
                <Card><CardHeader><CardTitle>Approve or reject</CardTitle></CardHeader><CardContent className="flex flex-col gap-2.5">
                  {pend ? (
                    <>
                      <div className="flex flex-wrap gap-2"><Button variant="destructive" disabled={!owner} data-testid="reject" onClick={() => setDlg('reject')}>Reject</Button><Button disabled={!canApprove} data-testid="approve" onClick={() => setDlg('approve')}>Approve</Button></div>
                      <p className="m-0 text-xs text-muted-foreground" data-testid="hint">{hint}</p>
                    </>
                  ) : r.status === 'Approved' || r.status === 'Expired' ? (
                    <>
                      <div><Button variant={locked ? 'default' : 'outline'} disabled={!owner} data-testid="regenerate" onClick={() => setDlg('regen')}>Regenerate code</Button></div>
                      {r.status === 'Approved' ? <p className={cn('m-0 text-xs', locked ? 'font-semibold text-destructive' : 'text-muted-foreground')}>{locked ? 'Wrong tries: 5 of 5, locked. Regenerate to issue a new code.' : `Wrong tries: ${r.wrongTries} of 5`}</p> : null}
                      <p className="m-0 text-xs text-muted-foreground">{!owner ? 'Only the owner approves sign-ups.' : r.status === 'Expired' ? 'The code expired after 48 hours without being used. Regenerate to issue a new one.' : 'The code is not stored and cannot be shown again. Regenerate issues a new code and stops the old one working.'}</p>
                    </>
                  ) : r.status === 'Activated' ? <p className="m-0 text-xs text-muted-foreground">The worker used the code and chose a password. Nothing more to do here.</p>
                    : <p className="m-0 text-xs text-muted-foreground">Rejected on {fmtDmy(r.decidedOn)} by {r.decidedBy}. Reason: {r.rejectReason || 'none given'}</p>}
                  <p className="m-0 text-xs text-muted-foreground">The reply to the worker is always generic, whatever the match result. It never says whether a record was found.</p>
                  {r.status !== 'Activated' && r.status !== 'Rejected' ? <p className="m-0 text-xs text-muted-foreground">Until the code is used, this person has no access to anything.</p> : null}
                  <p className="m-0 text-xs text-muted-foreground">On activation the worker sees the username read-only, then chooses a password. The password needs 12 or more characters, with at least 3 of: capital letter, small letter, number, symbol.</p>
                </CardContent></Card>
              </div>
            </div>
            {dlg === 'approve' ? <ApproveDialog name={r.name} requestId={r.id} suggested={sugRole} availability={s.usernameAvailable} busy={busy} error={err} onClose={close} onApprove={(v) => void doApprove(v)} /> : null}
            {dlg === 'reject' ? <ConfirmReasonDialogs kind="reject" name={r.name} busy={busy} error={err} onClose={close} onReject={(v) => void doReject(v)} /> : null}
            {dlg === 'regen' ? <ConfirmReasonDialogs kind="regenerate" name={r.name} username={r.username} busy={busy} error={err} onClose={close} onRegenerate={() => void doRegen()} /> : null}
            {issued ? <CodeDialog name={issued.request.name} username={issued.username} code={issued.code} numberOnFile={issued.numberOnFile} typedMobile={issued.request.mobile} onClose={codeClosed} /> : null}
          </>
        )}
    </div>
  )
}
