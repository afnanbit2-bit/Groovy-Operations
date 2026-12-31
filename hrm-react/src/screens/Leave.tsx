// Leave, the approver view (views/Leave.vue), ported 1:1. Tabs: Approvals, All requests, Balances, New request. Owners and managers only.
// Decide = the leave store's `decide` (fresh read, status checks, payslip guard, ONE write). Only the people the rules allow may decide: anyone else sees the queue read-only.
// The Calendar tab of the plan is not built in the Vue portal either (a Phase 3 view over attendance), so it is not drawn here.
import { useEffect, useState } from 'react'
import { LEAVE_STATUSES, NOTE_MAX, NOTE_MIN, type LeaveAction, type LeaveInput, type LeaveRow } from '@hrm/logic/leave'
import { isActiveEmployee } from '@hrm/logic/active'
import { useLeaveStore } from '@hrm/stores/leave'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Textarea } from '@kit/components/ui/textarea'
import { useStoreState, useVue } from '~/bridge'
import { session } from '~/shell/session'
import { Banner } from '~/ui/Banner'
import { Dialog } from '~/ui/Dialog'
import { Empty, NeedsRules } from '~/ui/Empty'
import { Field } from '~/ui/Field'
import { Loading } from '~/ui/Loading'
import { NativeSelect } from '~/ui/NativeSelect'
import { Segmented } from '~/ui/Segmented'
import { useLive } from '~/ui/hooks'
import { toast } from '~/ui/toast'
import { LeaveBalances } from './leave/Balances'
import { LeaveCard, LeaveForm } from './leave/parts'

type Tab = 'pending' | 'all' | 'balances' | 'new'
const VERB: Record<LeaveAction, string> = { approve: 'Approve', reject: 'Reject', cancel: 'Cancel' }

export function Leave() {
  const lv = useLive(useLeaveStore, (s) => [s.rows, s.people, s.status, s.state, s.policy, s.autoStatus, s.error, s.readFault])
  const role = useVue(session.role)
  const isQa = useVue(session.isQa)
  const canDecide = useStoreState(useLeaveStore, (s) => s.canDecide)
  const blocked = role === 'worker'
  const [tab, setTab] = useState<Tab>('pending')
  const [statusF, setStatusF] = useState('')
  const [q, setQ] = useState('')
  const [pick, setPick] = useState('')
  const [dec, setDec] = useState<{ row: LeaveRow; action: LeaveAction } | null>(null)
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const [confirmText, setConfirmText] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => { if (!blocked) void lv.load(true) }, [lv, blocked])

  if (blocked) return <div className="mx-auto max-w-5xl" data-testid="leave-blocked"><NeedsRules title="Owners and managers only" text="Workers use Leave requests for their own days." /></div>

  const pending = lv.rows.filter((r) => r.status === 'pending')
  const all = lv.rows.filter((r) => (!statusF || r.status === statusF) && (!q || lv.nameOf(r).toLowerCase().includes(q.toLowerCase())))
  const people = lv.people.filter(isActiveEmployee).sort((a, b) => a.employee_name.localeCompare(b.employee_name))
  const rowsFor = (id: string) => lv.rows.filter((r) => r.employeeId === id)

  function open(row: LeaveRow, action: LeaveAction) { setDec({ row, action }); setNote(''); setErr(''); setConfirmText('') }
  async function go(confirm = false) {
    if (!dec) return
    setBusy(true)
    const r = await lv.decide(dec.row._id!, dec.action, note, { confirmApproved: confirm })
    setBusy(false)
    if (r.ok) { setDec(null); toast(r.message) } else if (r.needsConfirm) { setConfirmText(r.message) } else setErr(r.message)
  }
  const submitFor = (i: LeaveInput) => lv.submitOnBehalf(pick, i)
  const tabs: Array<{ value: Tab; label: React.ReactNode }> = ([['pending', 'Approvals'], ['all', 'All requests'], ['balances', 'Balances'], ['new', 'New request']] as const)
    .filter((x) => x[0] !== 'new' || !isQa)
    .map((t) => ({ value: t[0], label: <>{t[1]}{t[0] === 'pending' ? <i className="ml-1 not-italic opacity-70">{pending.length}</i> : null}</> }))

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-3" data-testid="leave">
      {lv.status === 'loading' || lv.status === 'idle' ? <Loading label="Loading leave" />
        : lv.status === 'error' ? <Banner tone="red">{lv.error}</Banner>
        : lv.state !== 'on' ? <NeedsRules title="Leave is not switched on yet" text={lv.state === 'unknown' ? 'The leave switch could not be read, so nothing is shown or saved.' : 'Leave is off in Policy Engine (Leave Active, or before its start date). Nothing is listed and nothing is saved until an owner turns it on.'} />
        : (
          <>
            <Segmented tabs label="Leave views" attr="data-tab" value={tab} onChange={setTab} options={tabs} />

            {tab === 'pending' ? (
              <div className="flex flex-col gap-2.5" data-testid="leave-approvals">
                {pending.map((r) => (
                  <LeaveCard key={r._id} row={r} showWho>
                    {canDecide ? <div className="flex flex-wrap gap-2"><Button size="sm" data-act="approve" onClick={() => open(r, 'approve')}>Approve</Button><Button size="sm" variant="outline" data-act="reject" onClick={() => open(r, 'reject')}>Reject</Button></div> : null}
                  </LeaveCard>
                ))}
                {!pending.length ? <Empty title="Nothing waiting">New requests show here until someone decides them.</Empty> : null}
              </div>
            ) : tab === 'all' ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Input type="text" className="max-w-60" aria-label="Search by name" placeholder="Name" value={q} onChange={(e) => setQ(e.target.value)} />
                  <NativeSelect aria-label="Status" value={statusF} onChange={(e) => setStatusF(e.target.value)}><option value="">Status</option>{LEAVE_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</NativeSelect>
                  <span className="ml-auto text-sm text-muted-foreground">{all.length} requests</span>
                </div>
                <div className="flex flex-col gap-2.5" data-testid="leave-all">
                  {all.map((r) => (
                    <LeaveCard key={r._id} row={r} showWho>
                      {canDecide && r.status === 'approved' ? <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" data-act="cancel" onClick={() => open(r, 'cancel')}>Cancel leave</Button></div> : null}
                    </LeaveCard>
                  ))}
                  {!all.length ? <Empty title="No requests match">Try a different name or status.</Empty> : null}
                </div>
              </>
            ) : tab === 'balances' ? <LeaveBalances people={people} />
            : (
              <Card className="max-w-2xl" data-testid="leave-new">
                <CardHeader><CardTitle>New request</CardTitle></CardHeader>
                <CardContent className="flex flex-col gap-3">
                  {!canDecide ? <p className="m-0 text-sm text-muted-foreground">Only Afnan, Ammar and Mustafa can enter leave for a person.</p> : (
                    <>
                      <Field id="lv-who" label="Person"><NativeSelect id="lv-who" className="h-9" value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Pick a person</option>{people.map((p) => <option key={p.name} value={p.name}>{p.employee_name}</option>)}</NativeSelect></Field>
                      {pick ? <LeaveForm key={pick} empId={pick} empName={lv.emp(pick)?.name || ''} submit={submitFor} /> : null}
                      {pick && rowsFor(pick).length ? <p className="m-0 text-xs text-muted-foreground">This person has {rowsFor(pick).length} request(s) on file.</p> : null}
                    </>
                  )}
                </CardContent>
              </Card>
            )}
          </>
        )}

      {dec ? (
        <Dialog title={`${VERB[dec.action]} leave for ${lv.nameOf(dec.row)}?`} onClose={() => setDec(null)}
          footer={<><Button variant="outline" data-close-btn onClick={() => setDec(null)}>Back</Button>
            {!confirmText ? <Button disabled={busy} data-testid="decision-ok" onClick={() => void go(false)}>{busy ? 'Working…' : VERB[dec.action]}</Button>
              : <Button disabled={busy} data-testid="decision-confirm" onClick={() => void go(true)}>{busy ? 'Working…' : 'Yes, continue'}</Button>}</>}>
          <div className="flex flex-col gap-3">
            <Field id="lv-note" label={dec.action === 'approve' ? `Note (optional, up to ${NOTE_MAX} characters)` : `Note (${NOTE_MIN} to ${NOTE_MAX} characters)`}><Textarea id="lv-note" rows={3} maxLength={NOTE_MAX} placeholder="Why" data-testid="decision-note" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            {confirmText ? <Banner tone="amber" data-testid="slip-confirm">{confirmText}</Banner> : null}
            {err ? <div role="alert" data-testid="decision-error" className="text-sm text-destructive">{err}</div> : null}
            {busy ? <Banner tone="gray" data-testid="decision-working">{lv.autoStatus === 'loading' ? 'Checking the attendance days first (leave that comes off automatically). This can take a few seconds. Nothing is saved until it finishes.' : 'Saving…'}</Banner> : null}
          </div>
        </Dialog>
      ) : null}
    </div>
  )
}
