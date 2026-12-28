// Loan table and rules editor (components/LoanTableEditor.vue): per grade limits, the loan rules and the deduction order. One reason covers the save; only what changed is written
// (a loan table, loan rules and deduction order each get their own change log row). Owner only, and only with the policy switch on. Staff only: a worker never reaches Policy.
import { useEffect, useState } from 'react'
import { useDefsStore } from '@hrm/stores/policy'
import { ppolValidate } from '@hrm/logic/ppol'
import { PPE_GRADES } from '@hrm/logic/ppolEdit'
import { LOAN_KEYS, ORDER_LABEL, histWhen, histWhat, draftNum } from '@hrm/logic/policyEditView'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@kit/components/ui/table'
import { Textarea } from '@kit/components/ui/textarea'
import { Field } from '~/ui/Field'
import { toast } from '~/ui/toast'
import { useAll } from '~/ui/live'

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any
const FIELDS = [['maxMultiple', 'Max multiple of salary'], ['maxMonths', 'Max months'], ['maxInstallmentPct', 'Max installment % of salary'], ['minServiceMonths', 'Min service months']] as const
interface Draft { rows: Record<string, Record<string, string>>; one: boolean; cool: string; int: string; order: string[] }

export function LoanTableEditor() {
  const ps = useAll(useDefsStore)
  const editable = ps.isOwner && ps.writeOn
  const tableNow = ps.norm.loanTable as Record<string, Record<string, number>>
  const rulesNow = ps.norm.loanRules as { oneActive: boolean; coolOffDays: number; interestPct: number }
  const orderNow = ps.norm.deductionOrder as string[]
  const fresh = (): Draft => {
    const rows: Draft['rows'] = {}
    for (const g of PPE_GRADES) rows[g] = Object.fromEntries(FIELDS.map(([k]) => [k, String(tableNow[g][k])]))
    return { rows, one: rulesNow.oneActive, cool: String(rulesNow.coolOffDays), int: String(rulesNow.interestPct), order: [...orderNow] }
  }
  const [draft, setDraft] = useState<Draft>(fresh)
  useEffect(() => { setDraft(fresh()) }, [ps.doc]) // eslint-disable-line react-hooks/exhaustive-deps
  const [reason, setReason] = useState('')
  const [msg, setMsg] = useState('')
  const [kind, setKind] = useState<'' | 'err' | 'ok'>('')
  const [busy, setBusy] = useState(false)

  const tableValue = () => Object.fromEntries(PPE_GRADES.map((g) => [g, Object.fromEntries(FIELDS.map(([k]) => [k, draftNum(draft.rows[g][k])]))]))
  const rulesValue = () => ({ oneActive: draft.one, coolOffDays: draftNum(draft.cool), interestPct: draftNum(draft.int) })
  const rowErr: Record<string, string> = {}
  { const t = tableValue(); for (const g of PPE_GRADES) { const r: Any = ppolValidate('loanTable', { ...tableNow, [g]: t[g] }); if (!r.ok) rowErr[g] = r.error } }
  const rulesErr = (() => { const r: Any = ppolValidate('loanRules', rulesValue()); return r.ok ? '' : String(r.error) })()
  const invalid = Object.keys(rowErr).length > 0 || !!rulesErr
  const tableDirty = JSON.stringify((ppolValidate('loanTable', tableValue()) as Any).value ?? null) !== JSON.stringify(tableNow)
  const rulesDirty = JSON.stringify((ppolValidate('loanRules', rulesValue()) as Any).value ?? null) !== JSON.stringify(rulesNow)
  const orderDirty = JSON.stringify(draft.order) !== JSON.stringify(orderNow)
  const dirty = tableDirty || rulesDirty || orderDirty
  const touch = () => { setMsg(''); setKind('') }
  const setCell = (g: string, k: string, v: string) => { setDraft({ ...draft, rows: { ...draft.rows, [g]: { ...draft.rows[g], [k]: v } } }); touch() }
  function move(i: number, d: -1 | 1) {
    const o = [...draft.order]; const j = i + d
    if (j < 0 || j >= o.length) return
    ;[o[i], o[j]] = [o[j], o[i]]
    setDraft({ ...draft, order: o }); touch()
  }
  async function save() {
    touch()
    const fail = (t: string) => { setMsg(t); setKind('err') }
    if (invalid) return fail(Object.values(rowErr)[0] || rulesErr)
    if (!dirty) return fail('No change.')
    if (!reason.trim()) return fail('Add a reason first.')
    const entries: Array<{ key: string; value: unknown; expectOld: string }> = []
    if (tableDirty) entries.push({ key: 'loanTable', value: tableValue(), expectOld: JSON.stringify(tableNow) })
    if (rulesDirty) entries.push({ key: 'loanRules', value: rulesValue(), expectOld: JSON.stringify(rulesNow) })
    if (orderDirty) entries.push({ key: 'deductionOrder', value: draft.order, expectOld: JSON.stringify(orderNow) })
    setBusy(true)
    const r = await ps.saveEngine(entries, reason)
    setBusy(false)
    if (!r.ok) return fail(r.message)
    toast(r.message); setMsg(r.message); setKind('ok'); setReason('')
  }
  const hist = ps.log.filter((l) => (LOAN_KEYS as readonly string[]).includes(l.policyKey)).slice(0, 8)
  return (
    <Card data-testid="loan-limits">
      <CardHeader><CardTitle>Loan table and rules</CardTitle></CardHeader>
      <CardContent>
        <p className="mb-2 mt-0 text-xs text-muted-foreground">What each grade may borrow, and how loans behave.</p>
        <h4 className="mb-1.5 mt-2 text-sm font-semibold">Limits per grade</h4>
        <div className="overflow-x-auto"><Table className="min-w-[560px]" data-testid="loan-table">
          <TableHeader><TableRow><TableHead>Grade</TableHead>{FIELDS.map((f) => <TableHead key={f[0]} className="text-right">{f[1]}</TableHead>)}</TableRow></TableHeader>
          <TableBody>
            {PPE_GRADES.map((g) => (
              <TableRow key={g} data-loan-row={g}>
                <TableCell><b>{g}</b></TableCell>
                {FIELDS.map((f) => (
                  <TableCell key={f[0]} className="text-right">
                    {editable ? <Input className="ml-auto w-20 text-right" inputMode="decimal" aria-label={g + ' ' + f[1]} aria-invalid={rowErr[g] ? true : undefined} data-lt={g + ':' + f[0]} value={draft.rows[g][f[0]]} onChange={(e) => setCell(g, f[0], e.target.value)} />
                      : <span>{f[0] === 'maxMultiple' ? tableNow[g][f[0]] + ' x' : f[0] === 'maxInstallmentPct' ? tableNow[g][f[0]] + '%' : tableNow[g][f[0]]}</span>}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table></div>
        {editable && Object.keys(rowErr).length ? <div role="alert" data-testid="loan-row-errors" className="mt-1 text-sm text-destructive">{Object.entries(rowErr).map(([g, e]) => <div key={g}>{e}</div>)}</div> : null}
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          <Card data-testid="loan-rules"><CardHeader><CardTitle>Loan rules</CardTitle></CardHeader><CardContent>
            {editable ? (
              <div className="flex flex-col gap-2.5">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" data-rule="one" checked={draft.one} onChange={(e) => { setDraft({ ...draft, one: e.target.checked }); touch() }} /> One active loan at a time</label>
                <Field id="lt-cool" label="Cool-off days after a loan is cleared"><Input id="lt-cool" inputMode="numeric" data-rule="cool" value={draft.cool} onChange={(e) => { setDraft({ ...draft, cool: e.target.value }); touch() }} /></Field>
                <Field id="lt-int" label="Interest percent (0 means none)"><Input id="lt-int" inputMode="decimal" data-rule="int" value={draft.int} onChange={(e) => { setDraft({ ...draft, int: e.target.value }); touch() }} /></Field>
                {rulesErr ? <div role="alert" data-testid="loan-rules-error" className="text-sm text-destructive">{rulesErr}</div> : null}
              </div>
            ) : <p className="m-0 text-sm" data-testid="loan-rules-ro">One active loan at a time: {rulesNow.oneActive ? 'Yes' : 'No'}. Cool-off {rulesNow.coolOffDays} days. Interest {rulesNow.interestPct}%.</p>}
          </CardContent></Card>
          <Card data-testid="order"><CardHeader><CardTitle>Deduction order</CardTitle></CardHeader><CardContent>
            <ol className="m-0 pl-5 text-sm">
              {(editable ? draft.order : orderNow).map((k, i) => (
                <li key={k} data-order={k} className="mb-1.5">{ORDER_LABEL[k] || k}
                  {editable ? <span className="ml-2 inline-flex gap-1"><Button size="sm" variant="outline" data-up={k} disabled={i === 0} onClick={() => move(i, -1)}>Up</Button><Button size="sm" variant="outline" data-down={k} disabled={i === draft.order.length - 1} onClick={() => move(i, 1)}>Down</Button></span> : null}</li>
              ))}
            </ol>
            <p className="mb-0 mt-2 text-xs text-muted-foreground">Taken from pay in this order. If pay runs out, the rest waits for next cycle.</p>
          </CardContent></Card>
        </div>
        {editable ? (
          <>
            <div className="mt-3"><Field id="lt-reason" label="Reason (required, saved in the change history)*"><Textarea id="lt-reason" rows={2} maxLength={300} placeholder="Why are the limits or rules changing?" data-testid="loans-reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field></div>
            <div className="mt-2 flex flex-wrap items-center gap-2.5"><Button data-testid="loans-save" disabled={busy || invalid} onClick={() => void save()}>Save</Button>{msg ? <span className={kind === 'err' ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'} role={kind === 'err' ? 'alert' : 'status'} data-testid="loans-msg">{msg}</span> : null}</div>
          </>
        ) : null}
        <h4 className="mb-1.5 mt-4 text-sm font-semibold">Change history</h4>
        {hist.length ? <ul className="m-0 pl-5 text-sm" data-testid="loans-history">{hist.map((h) => <li key={h._id}><b>{histWhat(h)}</b><br /><small className="text-muted-foreground">{h.changedBy}, {histWhen(h.changedAt)}. Reason: {h.reason}</small></li>)}</ul> : <p className="m-0 text-xs text-muted-foreground" data-testid="loans-history-empty">No changes yet.</p>}
      </CardContent>
    </Card>
  )
}
