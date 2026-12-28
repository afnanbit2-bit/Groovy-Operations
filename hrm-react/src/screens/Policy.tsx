// Policy Engine (views/Policy.vue): the typed policy cards (one per setting, the main app's POLICY_DEFS), then the pay rules, then the recent changes, then Logins (owners).
// Owners (Afnan, Ammar) change a setting; a manager reads. Each save is ONE key (a single-key patch), needs a reason, writes the change log and tells everyone.
// The grade bands and the loan table, loan rules and deduction order have their own editors. The staff discount stays read only (DECISIONS.md P6-6). Writes run only with VITE_POLICY_WRITE.
// Divergence from Vue: the "Recent Policy Changes" table prints readable summaries (lib/policyLog.ts) where Vue prints raw JSON for the loan table, the grade bands and the holiday list.
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { POLICY_DEFS, policyParse } from '@hrm/logic/policy'
import { useDefsStore, type PolicyDef } from '@hrm/stores/policy'
import { whyOff } from '@hrm/data/offReasons'
import { fmtDate, fmtTime12, karachiWhen } from '@hrm/logic/format'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@kit/components/ui/table'
import { logChange } from '~/lib/policyLog'
import { useVue } from '~/bridge'
import { session } from '~/shell/session'
import { Banner } from '~/ui/Banner'
import { Dialog } from '~/ui/Dialog'
import { NeedsRules } from '~/ui/Empty'
import { Field } from '~/ui/Field'
import { Loading } from '~/ui/Loading'
import { NativeSelect } from '~/ui/NativeSelect'
import { Pill } from '~/ui/Pill'
import { toast } from '~/ui/toast'
import { useAll } from '~/ui/live'
import { GradeBandsEditor } from './policy/GradeBandsEditor'
import { LoanTableEditor } from './policy/LoanTableEditor'
import { LoginsSection } from './policy/LoginsSection'
import { LeaveRulesCard } from './leave/RulesCard'

const LEAVE_KEYS = ['leaveActive', 'leaveFrom', 'leaveYearStart', 'leaveDaysAnnual', 'leaveDaysCasual', 'leaveDaysSick', 'leaveHalfDayValue', 'leaveHalfDayMonthlyCap', 'leaveAutoDeduct', 'leaveAnnualAfterMonths', 'leaveApprovers']
const GROUPS: Array<[string, string[]]> = [
  ['Attendance and shifts', ['workingDaysPerMonth', 'defaultShiftStart', 'defaultShiftEnd', 'lateGraceMinutes', 'lateCutoffActive', 'lateCountBeforeAbsent', 'shiftTemplatesActive', 'shiftTemplatesFrom', 'earlyLeaveCountBeforeAbsent', 'missingOutCountBeforeAbsent', 'earlyLeaveDeductFrom', 'earlyLeaveMaxMinutes', 'absentDeductionFormula', 'managerialExemptFromDeductions', 'attendanceCountsFrom']],
  ['Overtime', ['overtimeActive', 'overtimeFrom', 'otThresholdMinutes', 'otCountFrom', 'otRoundMinutes', 'otDailyCapMinutes', 'otOffDayCapMinutes', 'otMultiplier', 'otMinGrade', 'lunchMinutes']],
  ['Leave', LEAVE_KEYS],
  ['Exit', ['exitActive', 'exitNoticeDays']],
  ['Payslip deductions', ['deductionCapOn', 'deductionCapPct']],
  ['Pay days', ['payrollStartDate', 'payDayMonthly', 'payDayFortnightlyFirst', 'payDayFortnightlySecond', 'payDayWeeklyWeekday', 'autoIncrementActive']],
]
const byKey = (k: string) => POLICY_DEFS.find((d: PolicyDef) => d.key === k) as PolicyDef
/** The original labels use a long dash; the portal copy does not. */
const clean = (s: string) => String(s || '').replace(/\s—\s/g, ': ').replace(/—/g, '-').replace(/–/g, '-')

export function Policy() {
  const ps = useAll(useDefsStore)
  const role = useVue(session.role)
  const showLogins = role === 'owner'
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [asking, setAsking] = useState('')
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => { void ps.load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const used = new Set(GROUPS.flatMap((g) => g[1]))
  const rest = POLICY_DEFS.filter((d: PolicyDef) => !used.has(d.key)).map((d: PolicyDef) => d.key)
  const groups = [...GROUPS, ...(rest.length ? ([['Other', rest]] as Array<[string, string[]]>) : [])].map(([title, keys]) => ({ title, defs: keys.map(byKey).filter(Boolean) }))
  const saved = (d: PolicyDef) => { const v = ps.valueOf(d.key); return d.type === 'toggle' ? String(v === true) : String(v ?? '') }
  const val = (d: PolicyDef) => (drafts[d.key] !== undefined ? drafts[d.key] : saved(d))
  const changed = (d: PolicyDef) => val(d) !== saved(d)
  /** A typed number that the save check would refuse (same policyParse as the save), shown under the box while it is typed. */
  const fieldErr = (d: PolicyDef) => { if (d.type !== 'number' || !changed(d)) return ''; const r = policyParse(d, val(d)); return r.ok ? '' : r.error || 'Not a valid value.' }
  const shown = (d: PolicyDef) => { const v = saved(d); if (d.type === 'toggle') return v === 'true' ? 'On' : 'Off'; if (d.type === 'time') return v ? fmtTime12(v) : 'Not set'; if (d.type === 'date') return v ? fmtDate(v) : 'Not set'; return v === '' ? 'Not set' : v }
  /** A number that only matters while another switch is ON (the deduction cap percent follows its on/off switch): disabled while that switch reads Off, saved or typed. */
  const gated = (d: PolicyDef) => { const w = (d as { disabledWhen?: string }).disabledWhen; return !!w && val(byKey(w)) !== 'true' }
  const set = (d: PolicyDef, v: string) => setDrafts((x) => ({ ...x, [d.key]: v }))
  const ask = (d: PolicyDef) => { setAsking(d.key); setReason(''); setErr('') }
  async function go() {
    const d = byKey(asking)
    const r = await ps.saveCard(d.key, val(d), reason)
    if (r.ok) { const { [d.key]: _gone, ...others } = drafts; void _gone; setDrafts(others); setAsking(''); toast(r.message) } else setErr(r.message)
  }

  if (!ps.isStaff) return <div className="mx-auto max-w-4xl" data-testid="policy-denied"><NeedsRules title="Owners and managers only." text="Policy is for owners and managers. Ask one of them if you need something here." /></div>
  const Sec = ({ children, id }: { children: React.ReactNode; id?: string }) => <h3 id={id} className="m-0 mt-3 scroll-mt-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{children}</h3>
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-3" data-testid="policy">
      <span className="text-sm text-muted-foreground">Configurable HR rules. Changes are logged and everyone is told.{showLogins ? <> <a href="#logins" className="underline underline-offset-2" data-testid="jump-logins" onClick={(e) => { e.preventDefault(); document.getElementById('logins')?.scrollIntoView?.({ block: 'start' }) }}>Jump to Logins</a></> : null}</span>
      {ps.status === 'idle' || ps.status === 'loading' ? <Loading label="Loading policy" />
        : ps.status === 'denied' ? <NeedsRules title="This login cannot read the policy" text="The rules let owners and managers read it. Nothing was loaded." />
        : ps.status === 'error' ? <Banner tone="red">Could not load the policy. Check your connection and try again.</Banner>
        : (
          <>
            {groups.map((g) => g.title === 'Leave' ? <div key={g.title} className="mt-2"><LeaveRulesCard /></div> : (
              <div key={g.title} className="flex flex-col gap-3">
                <Sec>{g.title}</Sec>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {g.defs.map((d) => (
                    <Card key={d.key} data-pcard={d.key}>
                      <CardHeader className="flex flex-row items-start justify-between gap-2"><CardTitle>{clean(d.label)}</CardTitle><Pill tone="gray" className="shrink-0">{shown(d)}</Pill></CardHeader>
                      <CardContent className="flex flex-col gap-2">
                        <p className="m-0 text-xs text-muted-foreground">{clean(d.desc)}</p>
                        {ps.isOwner ? (
                          d.type === 'toggle' ? <NativeSelect id={'p-' + d.key} className="h-9" aria-label={clean(d.label)} value={val(d)} onChange={(e) => set(d, e.target.value)}><option value="true">On</option><option value="false">Off</option></NativeSelect>
                            : d.type === 'select' ? <NativeSelect id={'p-' + d.key} className="h-9" aria-label={clean(d.label)} value={val(d)} onChange={(e) => set(d, e.target.value)}>{d.options?.map((o) => <option key={o} value={o}>{o}</option>)}</NativeSelect>
                            : <Input id={'p-' + d.key} aria-label={clean(d.label)} type={d.type === 'time' ? 'time' : d.type === 'date' ? 'date' : 'text'} inputMode={d.type === 'number' ? 'decimal' : undefined} disabled={gated(d)} value={val(d)} aria-invalid={fieldErr(d) ? true : undefined} aria-describedby={fieldErr(d) ? 'perr-' + d.key : undefined} onChange={(e) => set(d, e.target.value)} />
                        ) : null}
                        {ps.isOwner && fieldErr(d) ? <div id={'perr-' + d.key} role="alert" data-err={d.key} className="text-sm text-destructive">{fieldErr(d)}</div> : null}
                        {ps.isOwner && changed(d) ? <div className="flex gap-2"><Button size="sm" data-save={d.key} title={whyOff({ off: !ps.writeOn })} disabled={!!fieldErr(d)} onClick={() => ask(d)}>Save</Button><Button size="sm" variant="outline" onClick={() => set(d, saved(d))}>Undo</Button></div> : null}
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </div>
            ))}

            <Sec>Pay rules</Sec>
            <GradeBandsEditor />
            <LoanTableEditor />
            <Card data-testid="discount"><CardHeader><CardTitle>Staff discount</CardTitle></CardHeader><CardContent>
              {Object.entries(ps.norm.discountLadder as Record<string, number>).map(([g, v]) => <div key={g} className="flex justify-between gap-3 py-1 text-sm"><span className="text-muted-foreground">{g}</span><b>{v}%</b></div>)}
            </CardContent></Card>

            <Sec>Recent Policy Changes</Sec>
            <Card><CardContent>
              <div className="overflow-x-auto"><Table className="min-w-[520px]" data-testid="log-table"><TableHeader><TableRow><TableHead>When</TableHead><TableHead>Policy</TableHead><TableHead>Change</TableHead><TableHead>By</TableHead></TableRow></TableHeader><TableBody>
                {ps.log.slice(0, 5).map((l) => <TableRow key={l._id}><TableCell>{karachiWhen(l.changedAt)}</TableCell><TableCell>{l.policyKey}</TableCell><TableCell className="max-w-[28rem] whitespace-normal break-words">{logChange(l)}</TableCell><TableCell>{l.changedBy}</TableCell></TableRow>)}
                {!ps.log.length ? <TableRow><TableCell colSpan={4} className="text-muted-foreground">No changes yet.</TableCell></TableRow> : null}
              </TableBody></Table></div>
              <p className="mb-0 mt-2 text-sm"><Link className="underline underline-offset-2" to="/policy-log">See the full change log</Link></p>
            </CardContent></Card>

            {showLogins ? <><Sec id="logins">Logins</Sec><LoginsSection /></> : null}
          </>
        )}
      {asking ? (
        <Dialog title={'Save ' + clean(byKey(asking).label)} onClose={() => setAsking('')} footer={<><Button variant="outline" data-close onClick={() => setAsking('')}>Cancel</Button><Button data-testid="policy-go" disabled={ps.busy} title={whyOff({ off: !ps.writeOn })} onClick={() => void go()}>Save and log</Button></>}>
          <p className="mb-2 mt-0 text-sm text-muted-foreground">{shown(byKey(asking))} to {val(byKey(asking))}. This is logged and everyone is told.</p>
          <Field id="pol-why" label="Reason for the change*"><Input id="pol-why" maxLength={300} data-testid="policy-reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          {err ? <div role="alert" data-testid="dlg-error" className="mt-2 text-sm text-destructive">{err}</div> : null}
        </Dialog>
      ) : null}
    </div>
  )
}
