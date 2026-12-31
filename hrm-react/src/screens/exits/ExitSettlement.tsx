// The exit Settlement panel (components/ExitSettlement.vue). Every figure comes from the store's preview (hexitSettle through hexitPrepareBuild): nothing is worked out here.
// Save draft = store.prepare, Approve = store.approve (a second person when the net is above 0), Print statement = the A4 page in logic/exitStatementHtml.ts.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore as useDataStore } from '@hrm/data/provider'
import { useExitsStore, type ExitRow } from '@hrm/stores/exits'
import { useActor } from '@hrm/stores/p6'
import * as X from '@hrm/logic/exits'
import { pkr } from '@hrm/logic/payslip'
import { fmtDate } from '@hrm/logic/format'
import { buildExitStatementHtml } from '@hrm/logic/exitStatementHtml'
import { printHtmlInFrame } from '@hrm/components/printPayslip'
import { whyOff } from '@hrm/data/offReasons'
import { Button } from '@kit/components/ui/button'
import { Input } from '@kit/components/ui/input'
import { Banner } from '~/ui/Banner'
import { Field } from '~/ui/Field'
import { Pill } from '~/ui/Pill'
import { toast } from '~/ui/toast'
import { useAll } from '~/ui/live'
import { useVue } from '~/bridge'

type Any = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
const d = (v?: string) => (v ? fmtDate(v) : '-')

export function ExitSettlement({ row }: { row: ExitRow }) {
  const xs = useAll(useExitsStore)
  const dataStore = useMemo(() => useDataStore(), [])
  const who = useMemo(() => useActor(), [])
  const whoU = useVue(who.u), whoName = useVue(who.name), readOnly = useVue(who.readOnly)
  const st = row.settlement
  const saved = st && st.figures && typeof (st.figures as Any).pendingSalary === 'number' ? (st as Any) : null
  const approved = saved?.state === 'approved'
  const editable = row.status === 'clearance' && !approved && xs.pol.active
  const can = editable && xs.writeOn && !readOnly && xs.canManage
  const offTip = editable ? whyOff({ role: !xs.canManage || readOnly, off: !xs.writeOn }) : undefined

  const [payFrom, setPayFrom] = useState('')
  const [other, setOther] = useState('')
  const [otherNote, setOtherNote] = useState('')
  const [err, setErr] = useState('')
  const [pv, setPv] = useState<{ ok: boolean; message: string; settlement?: Any } | null>(null)
  const [slips, setSlips] = useState<Any[]>([])
  const seq = useRef(0)
  const input = () => ({ payFrom, otherDeduction: other, otherNote })
  async function refresh(inp: Record<string, unknown>) {
    const n = ++seq.current
    const r = await xs.preview(row._id, inp)
    if (n === seq.current) setPv(r as typeof pv)
  }
  useEffect(() => {
    let live = true
    void (async () => {
      const i = saved?.input
      let pf = ''
      if (i) { pf = i.payFrom || ''; setOther(i.otherDeduction ? String(i.otherDeduction) : ''); setOtherNote(i.otherNote || '') } else pf = await xs.suggestPayFrom(row._id)
      if (!live) return
      setPayFrom(pf)
      try { setSlips(await dataStore.value.listRaw<Any>('Payslip Record', { employeeId: row.employeeId }, { fresh: true })) } catch { setSlips([]) }
    })()
    return () => { live = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void refresh({ payFrom, otherDeduction: other, otherNote }) }, [payFrom, other, otherNote]) // eslint-disable-line react-hooks/exhaustive-deps

  const conflicts = payFrom ? X.hexitSlipConflicts(slips, payFrom, row.lastWorkingDay) : []
  /** the figures on screen: the live preview while it is valid, else what was saved */
  const f: Any | null = pv?.ok && pv.settlement ? pv.settlement.figures : saved ? saved.figures : null
  const bad = pv && !pv.ok && !conflicts.length ? pv.message : ''
  const needReason = Number(other) > 0 && otherNote.trim().length < X.HEXIT_REASON_MIN
  const dirty = (() => {
    const i = saved?.input
    if (!i) return true
    return i.payFrom !== payFrom || Number(i.otherDeduction || 0) !== Math.round(Number(other) || 0) || (i.otherNote || '') !== otherNote.trim()
  })()
  const valid = !!pv?.ok && !conflicts.length && !needReason
  const net = Number(f?.net || 0)
  const second = saved?.state === 'prepared' && net > 0 && String(saved.preparedBy) === whoU
  const canApprove = can && saved?.state === 'prepared' && !dirty && valid && !second
  const outstanding = Number(f?.advance?.outstanding || 0) + Number(f?.loan?.outstanding || 0)
  const label = approved ? 'approved' : saved?.state === 'prepared' ? 'draft saved' : 'not started'
  const hint = approved ? 'Approved and locked. Print the statement for the employee to sign.'
    : needReason ? 'Approve is off: add a reason for the other deduction.'
    : conflicts.length ? 'Save and Approve are off until the payslip overlap is dealt with.'
    : second ? 'A second person must approve this settlement: you prepared it. Ask another approver.'
    : saved?.state === 'prepared' && dirty ? 'Approve is off: save the draft again first.'
    : !saved ? 'Approve is off: save the draft first.' : ''

  async function save() { setErr(''); const r = await xs.prepare(row._id, input(), row.rev); if (r.ok) toast(r.message); else setErr(r.message) }
  async function approve() { setErr(''); const r = await xs.approve(row._id, '', row.rev); if (r.ok) toast(r.message); else setErr(r.message) }
  async function print() {
    if (!f) return
    const html = buildExitStatementHtml({ employeeName: row.employeeName, employeeId: row.employeeId, typeLabel: X.hexitTypeLabel(row.type), lastWorkingDay: row.lastWorkingDay, figures: f,
      state: dirty || !saved ? 'draft' : String(saved.state), preparedByName: saved?.preparedByName || whoName, approvedByName: saved?.approvedByName || '', issuedDate: xs.today })
    try { await printHtmlInFrame(html, 'Final settlement ' + row.employeeName) } catch { setErr('The print window could not be opened.') }
  }
  const Line = ({ children, testid, bold }: { children: React.ReactNode; testid?: string; bold?: boolean }) => <div className={'flex justify-between gap-3 border-b py-1.5 text-sm ' + (bold ? 'font-semibold' : '')} data-testid={testid}>{children}</div>
  const Sub = ({ children }: { children: React.ReactNode }) => <small className="block text-xs font-normal text-muted-foreground">{children}</small>
  return (
    <section className="flex flex-col gap-1 rounded-lg border bg-muted/30 p-3" data-testid="settle-panel">
      <div className="flex items-center justify-between"><b>Settlement</b><Pill tone="amber" data-testid="settle-state">Settlement {label}</Pill></div>
      {conflicts.length ? <Banner tone="red" data-testid="settle-conflict"><span><b>A payslip overlaps the last pay period.</b> The {conflicts[0].status} payslip covers {d(conflicts[0].start)} to {d(conflicts[0].end)}, and this settlement pays from {d(payFrom)} to {d(row.lastWorkingDay)}. Those days would be paid twice. Start the settlement the day after the payslip, or deal with the payslip first.</span></Banner> : null}
      <Field id={'sp-' + row._id} label="First day not yet paid" className="max-w-xs"><Input id={'sp-' + row._id} type="date" disabled={!editable} data-testid="settle-payfrom" value={payFrom} onChange={(e) => setPayFrom(e.target.value)} /></Field>
      {bad ? <Banner tone="amber" data-testid="settle-error">{bad}</Banner> : null}
      {f ? (
        <>
          <Line testid="settle-pending"><span>Pending salary<Sub>Days counted {d(f.payFrom)} to {d(f.payTo)}: <b data-testid="settle-days">{f.payableDays}</b> days at {pkr(f.dailyRate)} a day</Sub></span><span>{pkr(f.pendingSalary)}</span></Line>
          <Line testid="settle-gratuity"><span>Gratuity<Sub>{f.gratuity?.amount > 0 ? `${f.gratuity.years} completed years, row for ${f.gratuity.minYears} years in the gratuity table: ${f.gratuity.daysPerYear} days of pay per year` : f.gratuity?.note}</Sub></span><span>{pkr(f.gratuity?.amount || 0)}</span></Line>
          <Line bold><b>Total due to employee</b><b data-testid="settle-gross">{pkr(f.gross)}</b></Line>
          <p className="mb-0 mt-2 text-sm"><b>Deductions, taken in this order</b></p>
          <Line testid="settle-adv"><span>1. Advance owed<Sub>Balance {pkr(f.advance.balance)}, taken from the record</Sub></span><span>{pkr(f.advance.recovered)}</span></Line>
          <Line testid="settle-loan"><span>2. Loan balance<Sub>Balance {pkr(f.loan.balance)}, taken from the record</Sub></span><span>{pkr(f.loan.recovered)}</span></Line>
        </>
      ) : null}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field id={'so-' + row._id} label="3. Other deduction"><Input id={'so-' + row._id} type="number" min={0} disabled={!editable} data-testid="settle-other" value={other} onChange={(e) => setOther(e.target.value)} /></Field>
        <Field id={'sr-' + row._id} label={needReason ? 'Reason for other deduction (required)' : 'Reason for other deduction'}><Input id={'sr-' + row._id} maxLength={300} placeholder="Required when other is not zero" disabled={!editable} data-testid="settle-reason" value={otherNote} onChange={(e) => setOtherNote(e.target.value)} /></Field>
      </div>
      {f ? (
        <>
          <Line><span>Total deductions</span><span data-testid="settle-ded">{pkr(f.deductions)}</span></Line>
          <Line testid="settle-out"><span>Outstanding, not recoverable<Sub>What is still owed after everything due is used up. Written off, not carried.</Sub></span><span>{pkr(outstanding)}</span></Line>
          <Line bold><b>Net payable</b><b data-testid="settle-net">{pkr(f.net)}</b></Line>
        </>
      ) : null}
      {err ? <div role="alert" data-testid="settle-err" className="text-sm text-destructive">{err}</div> : null}
      {hint ? <p className="m-0 mt-1 text-xs text-muted-foreground" data-testid="settle-msg">{hint}</p> : null}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" data-testid="settle-save" disabled={xs.busy || !can || !valid} title={offTip} onClick={() => void save()}>Save draft</Button>
        <Button size="sm" data-testid="settle-approve" disabled={xs.busy || !canApprove} title={offTip} onClick={() => void approve()}>Approve</Button>
        <Button size="sm" variant="outline" data-testid="settle-print" disabled={!f} onClick={() => void print()}>Print statement</Button>
      </div>
    </section>
  )
}
