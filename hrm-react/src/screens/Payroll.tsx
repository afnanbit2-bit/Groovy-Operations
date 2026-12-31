// Payroll (views/Payroll.vue): the "paid through" strip, then Due, All staff, Runs, History and the Period sheet (the payroll register). Owners and the payroll approver only. Every figure is a stored payslip
// figure; what is due comes from the portal's engine (logic/payroll.ts over payrollCore.ts). Approve, Unapprove, Mark paid and Pay selected are the portal's stores/payroll.ts writers; saving and recalculating
// a draft is the bar in money/DraftBar.tsx (owners only). Nothing here calculates pay. On a phone the lists become stacked cards; the register scrolls sideways, as in Vue.
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useFeature as usePortalFeature, useIsPhone, useLive } from '~/ui/hooks'
import { whenText } from '@hrm/logic/dates'
import { CYCLES, CYCLE_LABEL, RUN_CHIP, STATE_CHIP, registerCsv, registerRows, registerTotals, slipState } from '@hrm/logic/payroll'
import { pkr } from '@hrm/logic/payslip'
import { usePayrollStore } from '@hrm/stores/payroll'
import { payNoCheckReason, payUnchecked } from '@hrm/stores/payrollWriter'
import { Button } from '@kit/components/ui/button'
import { Card } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Textarea } from '@kit/components/ui/textarea'
import { Banner } from '~/ui/Banner'
import { Dialog } from '~/ui/Dialog'
import { Empty, NeedsRules } from '~/ui/Empty'
import { Field } from '~/ui/Field'
import { Loading } from '~/ui/Loading'
import { NativeSelect } from '~/ui/NativeSelect'
import { PageActions } from '~/ui/PageActions'
import { Pill } from '~/ui/Pill'
import { PAvatar } from '~/ui/people'
import { toast } from '~/ui/toast'
import { PayslipDialog } from './money/PayslipDialog'
import { CheckTag, Stat, TabStrip, studioTone } from './money/parts'

type Tab = 'due' | 'staff' | 'runs' | 'history' | 'sheet'
const TABS: Array<[Tab, string]> = [['due', 'Due'], ['staff', 'All staff'], ['runs', 'Runs'], ['history', 'History'], ['sheet', 'Period sheet']]
const chipOf = (st: string) => (st === 'none' ? STATE_CHIP.none : STATE_CHIP[st as keyof typeof STATE_CHIP])
const right = 'text-right'
type Results = { results: Array<{ id: string; r: { ok: boolean; message: string; code?: string } }> }
/** Paid with a typed reason instead of the second check. */
const noCheck = (s: Record<string, any>) => s.paidWithoutCheck === true && s.status === 'paid'
const noCheckWhy = (s: Record<string, any>) => `${s.paidWithoutCheckReason}, by ${s.paidWithoutCheckByName || s.paidWithoutCheckBy}${s.paidWithoutCheckAt ? `, ${whenText(new Date(Number(s.paidWithoutCheckAt)).toISOString().slice(0, 10))}` : ''}`

export function Payroll() {
  const ps = useLive(usePayrollStore, (s) => [s.status, s.slips, s.busy, s.today, s.writeOn, s.canView, s.legacyRunsFailed, s.due, s.runs, s.strip, s.staff, s.canCheck])
  const [qs, setQs] = useSearchParams()
  const phone = useIsPhone()
  const pieceOn = usePortalFeature('pieceRates')
  const [tab, setTab] = useState<Tab>(TABS.some((t) => t[0] === qs.get('tab')) ? (qs.get('tab') as Tab) : 'due')
  const [openId, setOpenId] = useState('')
  const [openNew, setOpenNew] = useState<{ empId: string; periodStart: string } | null>(null)
  const [selected, setSelected] = useState<Record<string, boolean>>({})
  const [bulk, setBulk] = useState(false)
  const [bulkForm, setBulkForm] = useState({ paidOn: ps.today, by: '' })
  const [bulkMsg, setBulkMsg] = useState<{ ok: boolean; text: string } | null>(null)
  /** The confirm step of a bulk pay that holds unchecked slips: one shared reason for all of them. */
  const [bulkAsk, setBulkAsk] = useState(false)
  const [bulkWhy, setBulkWhy] = useState('')
  const [hf, setHf] = useState({ person: '', cycle: '', status: '', nocheck: false })
  const [limit, setLimit] = useState(20)
  const [sheetCycle, setSheetCycle] = useState('')
  const [sheetRun, setSheetRun] = useState(qs.get('run') || '')
  useEffect(() => { void ps.load() }, [ps])
  const changeTab = (t: Tab) => { setTab(t); const n = new URLSearchParams(qs); n.set('tab', t); setQs(n, { replace: true }) }

  const dueSel = ps.due.filter((r) => r.slip && selected[r.slip._id])
  const history = useMemo(() => ps.slips.filter((s) => (!hf.person || String(s.employeeName || '').toLowerCase().includes(hf.person.toLowerCase())) && (!hf.cycle || s.cycle === hf.cycle) && (!hf.status || slipState(s) === hf.status) && (!hf.nocheck || noCheck(s)))
    .sort((a, b) => (String(a.periodEnd) < String(b.periodEnd) ? 1 : String(a.periodEnd) > String(b.periodEnd) ? -1 : String(a.employeeName).localeCompare(String(b.employeeName)))), [ps.slips, hf])
  const bulkAppr = dueSel.filter((r) => r.state === 'approved')
  const bulkUn = bulkAppr.filter((r) => payUnchecked(r.slip)).length
  /** Approved ticked rows that still need the second check. */
  const checkSel = bulkAppr.filter((r) => !r.slip!.checkedBy)
  const noCheckCount = ps.slips.filter(noCheck).length
  const cycleRuns = ps.runs.filter((r) => r.cycle === sheetCycle)
  const run = cycleRuns.find((r) => r.key === sheetRun) || cycleRuns[0] || null
  const regRows = run ? registerRows(ps.slipsOfRun(run.key)) : []
  const tot = registerTotals(regRows)
  useEffect(() => { if (ps.status === 'ready' && !sheetCycle) setSheetCycle(ps.runs.find((r) => r.key === sheetRun)?.cycle || ps.runs[0]?.cycle || CYCLES[0]) }, [ps.status, ps.runs, sheetCycle, sheetRun])
  const stripPct = ps.strip.m ? Math.round((ps.strip.n / ps.strip.m) * 100) : 0

  function openRun(key: string) { const r = ps.runs.find((x) => x.key === key); if (!r) return; setSheetCycle(r.cycle); setSheetRun(key); changeTab('sheet') }
  function openDue(r: (typeof ps.due)[number]) { if (r.slip) setOpenId(r.slip._id); else setOpenNew({ empId: r.empId, periodStart: r.periodStart }) }
  function selectApproved() { const m: Record<string, boolean> = {}; for (const r of ps.due) if (r.slip && r.state === 'approved') m[r.slip._id] = true; setSelected(m) }
  /** After a bulk run: untick the rows that went through; skipped rows stay ticked so the person sees what is left. */
  const untickDone = (results: Results['results']) => setSelected((old) => { const m = { ...old }; for (const x of results) if (x.r.ok) delete m[x.id]; return m })
  const nameOf = (id: string) => ps.byId(id)?.employeeName || id
  async function checkBulk() {
    const { results } = (await ps.checkSelected(checkSel.map((r) => r.slip!._id))) as unknown as Results
    const bad = results.filter((x) => !x.r.ok)
    toast(`${results.length - bad.length} checked.${bad.length ? ` ${bad.length} skipped: ${bad.map((b) => `${nameOf(b.id)} (${b.r.message})`).join('; ')}` : ''}`)
    untickDone(results)
  }
  /** `reason` = pay the unchecked ones too and flag them; `onlyChecked` = leave the unchecked ones out (they stay ticked). */
  async function payBulk(reason = '', onlyChecked = false) {
    setBulkAsk(false)
    const ids = bulkAppr.filter((r) => !onlyChecked || !payUnchecked(r.slip)).map((r) => r.slip!._id)
    const res = (await ps.paySelected(ids, { paidOn: bulkForm.paidOn, handedOverBy: bulkForm.by, ...(reason ? { paidWithoutCheckReason: reason } : {}) })) as unknown as Results
    const okN = res.results.filter((x) => x.r.ok).length
    const bad = res.results.filter((x) => !x.r.ok)
    const skipped = bad.filter((b) => b.r.code === 'not-checked').length
    if (skipped) toast(`${skipped} skipped: not checked yet`)
    const left = onlyChecked ? bulkUn : 0
    setBulkMsg({ ok: !bad.length, text: `${okN} paid.${left ? ` ${left} not checked, left ticked.` : ''}${bad.length ? ' ' + bad.map((b) => `${nameOf(b.id)}: ${b.r.message}`).join(' ') : ''}` })
    if (!bad.length && !left) { setBulk(false); toast(`${okN} payslip${okN === 1 ? '' : 's'} marked paid`) }
    untickDone(res.results)
  }
  function exportCsv() {
    const blob = new Blob([registerCsv(regRows)], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `payroll-register-${run?.cycle}-${run?.periodStart}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  if (!ps.canView) return <div className="mx-auto max-w-4xl" data-testid="payroll-denied"><NeedsRules title="Payroll is restricted." text="Payroll is for owners and the payroll approver. Ask an owner if you need access." /></div>
  const Who = ({ name, dept }: { name: string; dept: string }) => <span className="flex items-center gap-2"><PAvatar name={name} size={26} /><span className="flex min-w-0 flex-col"><b className="truncate">{name}</b><small className="text-muted-foreground">{dept}</small></span></span>
  const th = 'p-2 text-left text-xs font-medium text-muted-foreground'
  const tw = 'overflow-x-auto rounded-xl border'
  const tr = 'border-t'
  const td = 'p-2'

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4" data-testid="payroll">
      {ps.status === 'loading' || ps.status === 'idle' ? <Loading label="Loading payroll" /> : ps.status === 'denied' ? (
        <NeedsRules title="This login cannot read payroll" text="The rules let owners and the payroll approver read payslips. Ask an owner to check your access." />
      ) : ps.status === 'error' ? <Banner tone="red"><span>Could not load payroll. Check your connection and try again.</span></Banner> : (
        <>
          <PageActions>{tab === 'sheet' ? <Button variant="outline" data-testid="export-csv" disabled={!regRows.length} onClick={exportCsv}>Export CSV</Button> : null}</PageActions>
          <Card className="gap-2 px-4 py-3" data-testid="strip">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1"><b>{ps.strip.n} of {ps.strip.m} paid through {ps.strip.refDay ? whenText(ps.strip.refDay) : '-'}</b><small className="text-muted-foreground">Judged at {whenText(ps.today)}</small></div>
            <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={stripPct} aria-valuemin={0} aria-valuemax={100}><i className="block h-full bg-success" style={{ width: stripPct + '%' }} /></div>
          </Card>
          <TabStrip label="Payroll" value={tab} onChange={changeTab} tabs={TABS.map(([id, label]) => ({ id, label: id === 'due' ? `${label} (${ps.due.length})` : label }))} />

          {tab === 'due' ? (
            <>
              <div className="flex flex-wrap items-center gap-2"><b>{ps.due.length} {ps.due.length === 1 ? 'person has' : 'people have'} pay due.</b><span className="flex-1" />
                {ps.writeOn ? <><Button size="sm" variant="outline" data-testid="select-approved" onClick={selectApproved}>Select approved</Button>{ps.canCheck ? <Button size="sm" variant="outline" data-testid="check-selected" disabled={!checkSel.length || ps.busy} onClick={() => void checkBulk()}>Check selected ({checkSel.length})</Button> : null}<Button size="sm" data-testid="pay-selected" disabled={!dueSel.length} onClick={() => { setBulkMsg(null); setBulkAsk(false); setBulkForm({ paidOn: ps.today, by: '' }); setBulk(true) }}>Pay selected ({dueSel.length})</Button></> : null}</div>
              {!ps.due.length ? <Card><Empty title="Nobody has pay due.">Every payslip up to today is paid.</Empty></Card> : phone ? (
                <div className="flex flex-col gap-2">
                  {ps.due.map((r) => (
                    <Card key={r.empId + r.periodStart} data-due={r.empId} className="gap-2 p-3">
                      <div className="flex items-center gap-2">{ps.writeOn && r.slip ? <input type="checkbox" className="size-5" aria-label={`Select ${r.name}`} checked={!!selected[r.slip._id]} onChange={(e) => setSelected({ ...selected, [r.slip!._id]: e.target.checked })} /> : null}<Who name={r.name} dept={r.department} /><span className="flex-1" /><Pill tone={studioTone(chipOf(r.state).theme)}>{chipOf(r.state).label}</Pill></div>
                      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">{CYCLE_LABEL(r.cycle)}, {r.label} {r.slip && r.state === 'approved' ? <CheckTag ok={!!r.slip.checkedBy} tid="ck-tag">{r.slip.checkedBy ? `Checked by ${r.slip.checkedByName || r.slip.checkedBy}` : 'Waiting for check'}</CheckTag> : null}</div>
                      <div className="flex items-center justify-between gap-2 text-sm"><span>{r.payDay ? whenText(r.payDay) : '-'}{r.days > 0 ? <span className="ml-1.5 text-destructive">overdue {r.days} {r.days === 1 ? 'day' : 'days'}</span> : null}</span><Button size="sm" variant="outline" data-act="open" onClick={() => openDue(r)}>Open</Button></div>
                    </Card>
                  ))}
                </div>
              ) : (
                <div className={tw}><table className="w-full min-w-[760px] text-sm">
                  <thead><tr>{ps.writeOn ? <th scope="col" className="w-10" /> : null}<th scope="col" className={th}>Person</th><th scope="col" className={th}>Cycle</th><th scope="col" className={th}>Period</th><th scope="col" className={th}>Pay day</th><th scope="col" className={th}>Payslip</th><th scope="col" /></tr></thead>
                  <tbody>
                    {ps.due.map((r) => (
                      <tr key={r.empId + r.periodStart} data-due={r.empId} className={tr}>
                        {ps.writeOn ? <td className={td}>{r.slip ? <input type="checkbox" className="size-4" aria-label={`Select ${r.name}`} checked={!!selected[r.slip._id]} onChange={(e) => setSelected({ ...selected, [r.slip!._id]: e.target.checked })} /> : null}</td> : null}
                        <td className={td}><Who name={r.name} dept={r.department} /></td><td className={td}>{CYCLE_LABEL(r.cycle)}</td><td className={td}>{r.label}</td>
                        <td className={td}>{r.payDay ? whenText(r.payDay) : '-'}{r.days > 0 ? <span className="ml-1.5 text-destructive">overdue {r.days} {r.days === 1 ? 'day' : 'days'}</span> : null}</td>
                        <td className={td}><span className="flex flex-wrap items-center gap-1.5"><Pill tone={studioTone(chipOf(r.state).theme)}>{chipOf(r.state).label}</Pill>{r.slip && r.state === 'approved' ? <CheckTag ok={!!r.slip.checkedBy} tid="ck-tag">{r.slip.checkedBy ? `Checked by ${r.slip.checkedByName || r.slip.checkedBy}` : 'Waiting for check'}</CheckTag> : null}</span></td>
                        <td className={td + ' ' + right}><Button size="sm" variant="outline" data-act="open" onClick={() => openDue(r)}>Open</Button></td>
                      </tr>
                    ))}
                  </tbody></table></div>
              )}
            </>
          ) : null}

          {tab === 'staff' ? (
            <>
              <p className="m-0 text-sm text-muted-foreground">Reasons the app can give: not on payroll, basic is 0, piece pay is weekly only, no cutting master name on the profile.</p>
              {phone ? (
                <div className="flex flex-col gap-2">
                  {ps.staff.map((r) => (
                    <Card key={r.empId} data-staff={r.empId} className="gap-1.5 p-3 text-sm">
                      <div className="flex items-center gap-2"><Who name={r.name} dept={r.department} /><span className="flex-1" />{r.reason ? <span className="text-destructive">{r.reason}</span> : <Pill tone="green">Yes</Pill>}</div>
                      <div className="text-muted-foreground">{CYCLE_LABEL(r.cycle)}, {r.payType === 'piece' ? 'Piece rate' : 'Fixed salary'}{r.payType === 'piece' && !pieceOn ? ', piece rate off' : ''}</div>
                      <div>Paid through {r.paidThrough ? whenText(r.paidThrough) : 'Not paid yet'}{r.reason ? '' : `, ${r.gaps} gaps`}</div>
                      {!r.reason ? (r.next ? <span><Pill tone={r.next.overdue ? 'red' : 'amber'}>{r.next.label}{r.next.overdue ? ', overdue' : ''}</Pill></span> : <span><Pill tone="green">Up to date</Pill></span>) : null}
                    </Card>
                  ))}
                </div>
              ) : (
                <div className={tw}><table className="w-full min-w-[760px] text-sm">
                  <thead><tr><th scope="col" className={th}>Person</th><th scope="col" className={th}>Cycle</th><th scope="col" className={th}>Pay type</th><th scope="col" className={th}>Can be paid</th><th scope="col" className={th}>Paid through</th><th scope="col" className={th + ' text-center'}>Gaps</th><th scope="col" className={th}>Next unpaid</th></tr></thead>
                  <tbody>
                    {ps.staff.map((r) => (
                      <tr key={r.empId} data-staff={r.empId} className={tr}>
                        <td className={td}><Who name={r.name} dept={r.department} /></td><td className={td}>{CYCLE_LABEL(r.cycle)}</td>
                        <td className={td}>{r.payType === 'piece' ? 'Piece rate' : 'Fixed salary'}{r.payType === 'piece' && !pieceOn ? <Pill tone="red" className="ml-1.5" data-testid="piece-off" title="The piece rate engine is switched off: no piece pay is calculated and no piece payslip is made.">Piece rate off</Pill> : null}</td>
                        <td className={td}>{r.reason ? <span className="text-destructive">{r.reason}</span> : <Pill tone="green">Yes</Pill>}</td>
                        <td className={td}>{r.paidThrough ? whenText(r.paidThrough) : 'Not paid yet'}</td><td className={td + ' text-center'}>{r.reason ? '-' : r.gaps}</td>
                        <td className={td}>{r.reason ? '-' : r.next ? <Pill tone={r.next.overdue ? 'red' : 'amber'}>{r.next.label}{r.next.overdue ? ', overdue' : ''}</Pill> : <Pill tone="green">Up to date</Pill>}</td>
                      </tr>
                    ))}
                  </tbody></table></div>
              )}
            </>
          ) : null}

          {tab === 'runs' ? (
            <>
              {ps.legacyRunsFailed ? <Banner tone="amber" role="alert" data-testid="legacy-runs-failed"><span>The older payroll runs could not be read, so this list may be missing some runs. Reload to try again.</span></Banner> : null}
              {!ps.runs.length ? <Card><Empty title="No payroll runs yet">Payslips are grouped into a run by pay period.</Empty></Card> : phone ? (
                <div className="flex flex-col gap-2">
                  {ps.runs.map((r) => (
                    <Card key={r.key} data-run={r.key} className="gap-1.5 p-3 text-sm">
                      <div className="flex items-center justify-between gap-2"><b>{r.label}</b><Pill tone={studioTone(RUN_CHIP[r.status].theme)}>{RUN_CHIP[r.status].label}</Pill></div>
                      <div className="text-muted-foreground">{CYCLE_LABEL(r.cycle)}, {r.count} people. {r.paid} paid, {r.approved} approved, {r.draft} draft</div>
                      <div className="grid grid-cols-3 gap-2"><span><small className="block text-muted-foreground">Gross</small>{pkr(r.gross)}</span><span><small className="block text-muted-foreground">Deductions</small>{pkr(r.ded)}</span><span><small className="block text-muted-foreground">Net</small><b>{pkr(r.net)}</b></span></div>
                      <div><Button size="sm" variant="outline" data-act="open-run" onClick={() => openRun(r.key)}>Open</Button></div>
                    </Card>
                  ))}
                </div>
              ) : (
                <div className={tw}><table className="w-full min-w-[760px] text-sm">
                  <thead><tr><th scope="col" className={th}>Period</th><th scope="col" className={th}>Cycle</th><th scope="col" className={th + ' ' + right}>People</th><th scope="col" className={th + ' ' + right}>Gross</th><th scope="col" className={th + ' ' + right}>Deductions</th><th scope="col" className={th + ' ' + right}>Net</th><th scope="col" className={th}>Status</th><th scope="col" /></tr></thead>
                  <tbody>
                    {ps.runs.map((r) => (
                      <tr key={r.key} data-run={r.key} className={tr}>
                        <td className={td}><b>{r.label}</b></td><td className={td}>{CYCLE_LABEL(r.cycle)}</td><td className={td + ' ' + right}>{r.count}</td>
                        <td className={td + ' ' + right}>{pkr(r.gross)}</td><td className={td + ' ' + right}>{pkr(r.ded)}</td><td className={td + ' ' + right}><b>{pkr(r.net)}</b></td>
                        <td className={td}><Pill tone={studioTone(RUN_CHIP[r.status].theme)}>{RUN_CHIP[r.status].label}</Pill> <small className="text-muted-foreground">{r.paid} paid, {r.approved} approved, {r.draft} draft</small></td>
                        <td className={td + ' ' + right}><Button size="sm" variant="outline" data-act="open-run" onClick={() => openRun(r.key)}>Open</Button></td>
                      </tr>
                    ))}
                  </tbody></table></div>
              )}
            </>
          ) : null}

          {tab === 'history' ? (
            <>
              <div className="flex flex-wrap items-end gap-3">
                <Field id="hf-p" label="Person" className="min-w-40"><Input id="hf-p" type="text" placeholder="Name" value={hf.person} onChange={(e) => { setHf({ ...hf, person: e.target.value }); setLimit(20) }} /></Field>
                <Field id="hf-c" label="Cycle" className="min-w-32"><NativeSelect id="hf-c" className="h-9" value={hf.cycle} onChange={(e) => { setHf({ ...hf, cycle: e.target.value }); setLimit(20) }}><option value="">All</option>{CYCLES.map((c) => <option key={c} value={c}>{CYCLE_LABEL(c)}</option>)}</NativeSelect></Field>
                <Field id="hf-s" label="Status" className="min-w-32"><NativeSelect id="hf-s" className="h-9" value={hf.status} onChange={(e) => { setHf({ ...hf, status: e.target.value }); setLimit(20) }}><option value="">All</option><option value="draft">Draft</option><option value="approved">Approved</option><option value="paid">Paid</option><option value="paidout">Paid outside the app</option></NativeSelect></Field>
                <Button variant={hf.nocheck ? 'default' : 'outline'} aria-pressed={hf.nocheck} data-testid="nocheck-filter" onClick={() => { setHf({ ...hf, nocheck: !hf.nocheck }); setLimit(20) }}>Paid without a check ({noCheckCount})</Button>
              </div>
              {!history.length ? <Card><Empty title="No payslips match.">Try clearing a filter.</Empty></Card> : phone ? (
                <div className="flex flex-col gap-2">
                  {history.slice(0, limit).map((s) => (
                    <button key={s._id} type="button" data-slip={s._id} className="flex flex-col gap-1.5 rounded-xl border bg-card p-3 text-left text-sm" onClick={() => setOpenId(s._id)}>
                      <span className="flex items-center justify-between gap-2"><b>{s.employeeName}</b><Pill tone={studioTone(STATE_CHIP[slipState(s)].theme)}>{STATE_CHIP[slipState(s)].label}</Pill></span>
                      <span className="text-muted-foreground">{s.periodLabel}, {CYCLE_LABEL(s.cycle)}{s.paidOn ? `, paid ${whenText(s.paidOn)}` : ''}</span>
                      {noCheck(s) ? <span className="flex flex-wrap items-center gap-1.5"><CheckTag tid="nocheck-row-tag">Paid without check</CheckTag><small className="text-muted-foreground [overflow-wrap:anywhere]" data-testid="nocheck-row-why">{noCheckWhy(s)}</small></span> : null}
                      <span className="grid grid-cols-3 gap-2"><span><small className="block text-muted-foreground">Gross</small>{pkr(s.grossSalary || 0)}</span><span><small className="block text-muted-foreground">Deductions</small>{pkr(s.totalDeductions || 0)}</span><span><small className="block text-muted-foreground">Net</small><b>{pkr(s.netPayable || 0)}</b></span></span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className={tw}><table className="w-full min-w-[800px] text-sm">
                  <thead><tr><th scope="col" className={th}>Person</th><th scope="col" className={th}>Period</th><th scope="col" className={th}>Cycle</th><th scope="col" className={th}>Status</th><th scope="col" className={th}>Paid on</th><th scope="col" className={th}>Marked paid by</th><th scope="col" className={th + ' ' + right}>Gross</th><th scope="col" className={th + ' ' + right}>Deductions</th><th scope="col" className={th + ' ' + right}>Net</th></tr></thead>
                  <tbody>
                    {history.slice(0, limit).map((s) => (
                      <tr key={s._id} tabIndex={0} data-slip={s._id} className={tr + ' cursor-pointer hover:bg-muted/50'} onClick={() => setOpenId(s._id)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setOpenId(s._id) } }}>
                        <td className={td}><b>{s.employeeName}</b>{noCheck(s) ? <span className="mt-1 flex max-w-72 flex-wrap items-center gap-1.5"><CheckTag tid="nocheck-row-tag">Paid without check</CheckTag><small className="text-muted-foreground [overflow-wrap:anywhere]" data-testid="nocheck-row-why">{noCheckWhy(s)}</small></span> : null}</td><td className={td}>{s.periodLabel}</td><td className={td}>{CYCLE_LABEL(s.cycle)}</td>
                        <td className={td}><Pill tone={studioTone(STATE_CHIP[slipState(s)].theme)}>{STATE_CHIP[slipState(s)].label}</Pill></td>
                        <td className={td}>{s.paidOn ? whenText(s.paidOn) : '-'}</td><td className={td}>{s.paidBy || '-'}</td>
                        <td className={td + ' ' + right}>{pkr(s.grossSalary || 0)}</td><td className={td + ' ' + right}>{pkr(s.totalDeductions || 0)}</td><td className={td + ' ' + right}><b>{pkr(s.netPayable || 0)}</b></td>
                      </tr>
                    ))}
                  </tbody></table></div>
              )}
              <div className="flex items-center gap-2"><span className="text-sm text-muted-foreground">Showing {Math.min(limit, history.length)} of {history.length} payslips</span><span className="flex-1" />{history.length > limit ? <Button size="sm" variant="outline" data-testid="show-more" onClick={() => setLimit(limit + 20)}>Show more</Button> : null}</div>
            </>
          ) : null}

          {tab === 'sheet' ? (
            <>
              <div className="flex flex-wrap items-end gap-3">
                <Field id="sh-c" label="Pay cycle" className="min-w-36"><NativeSelect id="sh-c" className="h-9" value={sheetCycle} onChange={(e) => { setSheetCycle(e.target.value); setSheetRun(ps.runs.filter((r) => r.cycle === e.target.value)[0]?.key || '') }}>{CYCLES.map((c) => <option key={c} value={c}>{CYCLE_LABEL(c)}</option>)}</NativeSelect></Field>
                <Field id="sh-p" label="Period" className="min-w-48"><NativeSelect id="sh-p" className="h-9" value={run?.key || ''} onChange={(e) => setSheetRun(e.target.value)}>{cycleRuns.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</NativeSelect></Field>
                {run ? <Pill tone={studioTone(RUN_CHIP[run.status].theme)} className="mb-1.5">{RUN_CHIP[run.status].label}</Pill> : null}
              </div>
              {!run ? <Card><Empty title="No payslips for this cycle yet">Pick another cycle, or create the payslips in GRVY Ops first.</Empty></Card> : (
                <>
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-5" data-testid="sheet-totals">
                    <Stat label="Employees" value={tot.count} sub={`${CYCLE_LABEL(run.cycle)} cycle`} />
                    <Stat label="Gross Salary" value={pkr(tot.gross)} sub="Before deductions" />
                    <Stat label="Total Deductions" value={pkr(tot.ded)} sub="Absent, advance, loan, other" />
                    <Stat label="Net Payable" value={pkr(tot.net)} sub="To be paid out" />
                    <Stat label="Pay day" value={<span className="text-base">{run.payDay ? whenText(run.payDay) : '-'}</span>} sub={`${run.paid} paid of ${run.count}`} />
                  </div>
                  <div className={tw}><table className="w-full min-w-[1000px] text-sm" data-testid="register">
                    <thead><tr><th scope="col" className={th + ' w-11'}>#</th><th scope="col" className={th}>Employee</th><th scope="col" className={th}>Department</th><th scope="col" className={th + ' text-center'}>Grade</th><th scope="col" className={th + ' ' + right}>Basic</th><th scope="col" className={th + ' ' + right}>Days</th><th scope="col" className={th + ' ' + right}>Present</th><th scope="col" className={th + ' ' + right}>Absent</th><th scope="col" className={th + ' ' + right}>Gross</th><th scope="col" className={th + ' ' + right}>Advance</th><th scope="col" className={th + ' ' + right}>Loan</th><th scope="col" className={th + ' ' + right}>Other</th><th scope="col" className={th + ' ' + right}>Net Salary</th><th scope="col" className={th}>Status</th></tr></thead>
                    <tbody>
                      {regRows.map((r) => (
                        <tr key={r.id} tabIndex={0} data-reg={r.id} className={tr + ' cursor-pointer hover:bg-muted/50'} onClick={() => setOpenId(r.id)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setOpenId(r.id) } }}>
                          <td className={td}>{r.n}</td><td className={td}><b>{r.name}</b></td><td className={td}>{r.department}</td><td className={td + ' text-center'}>{r.grade || '-'}</td>
                          <td className={td + ' ' + right}>{r.piece ? 'Piece' : pkr(r.basic)}</td><td className={td + ' ' + right}>{r.days}</td><td className={td + ' ' + right}>{r.present}</td><td className={td + ' ' + right}>{r.absent}</td>
                          <td className={td + ' ' + right}>{pkr(r.gross)}</td><td className={td + ' ' + right}>{r.advance ? pkr(r.advance) : '-'}</td><td className={td + ' ' + right}>{r.loan ? pkr(r.loan) : '-'}</td><td className={td + ' ' + right}>{r.other + r.purchases ? pkr(r.other + r.purchases) : '-'}</td>
                          <td className={td + ' ' + right}><b>{pkr(r.net)}</b></td><td className={td}><Pill tone={studioTone(STATE_CHIP[r.state].theme)}>{STATE_CHIP[r.state].label}</Pill></td>
                        </tr>
                      ))}
                      <tr className="border-t font-semibold"><td /><td className={td}>TOTAL</td><td colSpan={6} /><td className={td + ' ' + right}>{pkr(tot.gross)}</td><td className={td + ' ' + right}>{tot.advance ? pkr(tot.advance) : ''}</td><td className={td + ' ' + right}>{tot.loan ? pkr(tot.loan) : ''}</td><td className={td + ' ' + right}>{tot.other + tot.purchases ? pkr(tot.other + tot.purchases) : ''}</td><td className={td + ' ' + right}>{pkr(tot.net)}</td><td /></tr>
                    </tbody></table></div>
                </>
              )}
            </>
          ) : null}
        </>
      )}

      {openId || openNew ? <PayslipDialog key={openId || openNew?.empId} slipId={openId} empId={openNew?.empId} periodStart={openNew?.periodStart} onClose={() => { setOpenId(''); setOpenNew(null) }} /> : null}
      {bulk ? (
        <Dialog title="Pay selected" onClose={() => setBulk(false)} footer={bulkAsk ? (
          <>
            <Button variant="outline" data-testid="bulk-ask-back" onClick={() => setBulkAsk(false)}>Back</Button>
            {bulkAppr.length > bulkUn ? <Button variant="outline" data-testid="bulk-ask-only" disabled={ps.busy} onClick={() => void payBulk('', true)}>Pay only the checked ones</Button> : null}
            <Button data-testid="bulk-ask-yes" disabled={ps.busy || !payNoCheckReason(bulkWhy)} onClick={() => void payBulk(payNoCheckReason(bulkWhy) || '')}>Pay them anyway</Button>
          </>
        ) : <><Button variant="outline" onClick={() => setBulk(false)}>Cancel</Button><Button data-testid="bulk-go" disabled={ps.busy || !bulkAppr.length} onClick={() => { if (bulkUn) { setBulkWhy(''); setBulkAsk(true) } else void payBulk() }}>Pay now</Button></>}>
          <p className="mb-2.5 text-sm">{bulkAppr.length} approved payslip{bulkAppr.length === 1 ? '' : 's'} will be paid.{dueSel.some((r) => r.state !== 'approved') ? ` ${dueSel.filter((r) => r.state !== 'approved').length} not approved yet and will be skipped.` : ''}</p>
          <div className="grid gap-3 sm:grid-cols-2"><Field id="bp-on" label="Paid on"><Input id="bp-on" type="date" max={ps.today} value={bulkForm.paidOn} onChange={(e) => setBulkForm({ ...bulkForm, paidOn: e.target.value })} /></Field><Field id="bp-by" label="Handed over by"><Input id="bp-by" type="text" maxLength={60} placeholder="Name" value={bulkForm.by} onChange={(e) => setBulkForm({ ...bulkForm, by: e.target.value })} /></Field></div>
          {bulkAsk ? (
            <Banner tone="amber" role="alert" className="mt-3" data-testid="bulk-ask"><div className="flex min-w-0 flex-1 flex-col gap-2 text-foreground"><b data-testid="bulk-ask-text">{bulkUn} of {bulkAppr.length} are not checked. Pay them anyway?</b>
              <Field id="bp-why" label="Reason for paying without a check"><Textarea id="bp-why" rows={2} maxLength={200} placeholder="Why are these paid now?" data-testid="bulk-ask-reason" value={bulkWhy} onChange={(e) => setBulkWhy(e.target.value)} /></Field></div></Banner>
          ) : null}
          {bulkMsg ? <Banner tone={bulkMsg.ok ? 'gray' : 'red'} role="status" className="mt-3" data-testid="bulk-msg"><span>{bulkMsg.text}</span></Banner> : null}
        </Dialog>
      ) : null}
    </div>
  )
}
