// Grade bands editor (components/GradeBandsEditor.vue). P1 to P5 from basic salary: "up to" for P1 to P4 (each next "from" is that plus 1), annual increment percent and Active.
// Preview first (who would change grade), then Apply with a reason. A preview that no longer matches the bands is refused. Owner only, and only with the switches on.
import { useEffect, useState } from 'react'
import { whyOff } from '@hrm/data/offReasons'
import { useDefsStore } from '@hrm/stores/policy'
import { useEmployeesStore } from '@hrm/stores/employees'
import { PPE_GRADES, ppeBandExtras, ppeBandsFromInputs, ppeEffPaygrades, type PpePreview } from '@hrm/logic/ppolEdit'
import { BAND_KEYS, histWhen, histWhat, draftNum } from '@hrm/logic/policyEditView'
import { fmtTime12 } from '@hrm/logic/format'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@kit/components/ui/table'
import { Textarea } from '@kit/components/ui/textarea'
import { Banner } from '~/ui/Banner'
import { Field } from '~/ui/Field'
import { Pill } from '~/ui/Pill'
import { toast } from '~/ui/toast'
import { useAll } from '~/ui/live'

const pk = (n: number) => 'Rs ' + Math.round(n).toLocaleString('en-US')
const num = (n: number) => Math.round(n).toLocaleString('en-US')
interface Draft { max: Record<string, string>; inc: Record<string, string>; on: Record<string, boolean> }

export function GradeBandsEditor() {
  const ps = useAll(useDefsStore)
  const emps = useAll(useEmployeesStore)
  const saved = ps.norm.bands as Array<{ grade: string; min: number; max: number }>
  const savedPg = ppeEffPaygrades(ps.doc)
  const editable = ps.isOwner && ps.writeOn
  const fresh = (): Draft => { const d: Draft = { max: {}, inc: {}, on: {} }; for (const g of PPE_GRADES) { d.max[g] = String(savedPg[g].salaryMax); d.inc[g] = String(savedPg[g].incrementPercent); d.on[g] = savedPg[g].active === true } return d }
  const [draft, setDraft] = useState<Draft>(fresh)
  useEffect(() => { setDraft(fresh()) }, [ps.doc]) // eslint-disable-line react-hooks/exhaustive-deps
  const [preview, setPreview] = useState<PpePreview | null>(null)
  const [madeAt, setMadeAt] = useState('')
  const [stale, setStale] = useState(false)
  const [reason, setReason] = useState('')
  const [msg, setMsg] = useState('')
  const [kind, setKind] = useState<'' | 'err' | 'ok'>('')
  const [busy, setBusy] = useState(false)

  const check = (() => {
    const raw: Record<string, { incrementPercent: unknown; active: unknown }> = {}
    const maxes: Record<string, unknown> = {}
    for (const g of PPE_GRADES) { raw[g] = { incrementPercent: draft.inc[g], active: draft.on[g] }; if (g !== 'P5') maxes[g] = draftNum(draft.max[g]) }
    const ex = ppeBandExtras(raw)
    if (!ex.ok) return { error: ex.error, changed: false }
    const b = ppeBandsFromInputs(ps.doc, { maxes, extra: ex.extra })
    if (!b.ok) return b.code === 'nochange' ? { error: '', changed: false } : { error: b.error, changed: false }
    return { error: '', changed: true }
  })()
  const froms = (() => {
    const out: Record<string, string> = { P1: '0' }
    for (const g of PPE_GRADES.slice(0, 4)) {
      const n = draftNum(draft.max[g]); const prev = Number.isFinite(n) && n >= 1 ? n : NaN
      out[PPE_GRADES[PPE_GRADES.indexOf(g) + 1]] = Number.isFinite(prev) ? num(prev + 1) : '-'
    }
    out.P1 = '0'
    return out
  })()
  const changedGrade = (g: string) => { const pg = savedPg[g]; return (String(pg.salaryMax) !== draft.max[g].trim() && g !== 'P5') || String(pg.incrementPercent) !== draft.inc[g].trim() || (pg.active === true) !== draft.on[g] }
  function touch() { setMsg(''); setKind(''); if (preview) setStale(true) }
  const setMax = (g: string, v: string) => { setDraft({ ...draft, max: { ...draft.max, [g]: v } }); touch() }
  const setInc = (g: string, v: string) => { setDraft({ ...draft, inc: { ...draft.inc, [g]: v } }); touch() }
  const setOn = (g: string, v: boolean) => { setDraft({ ...draft, on: { ...draft.on, [g]: v } }); touch() }
  const bad = (t: string) => { setMsg(t); setKind('err') }

  async function doPreview() {
    setMsg(''); setKind('')
    if (check.error) return bad(check.error)
    setBusy(true)
    const maxes: Record<string, unknown> = {}, extras: Record<string, { incrementPercent: unknown; active: unknown }> = {}
    for (const g of PPE_GRADES) { if (g !== 'P5') maxes[g] = draftNum(draft.max[g]); extras[g] = { incrementPercent: draft.inc[g], active: draft.on[g] } }
    const r = (await ps.bandsPreview(maxes, extras)) as { ok: boolean; message: string; code?: string; preview?: PpePreview }
    setBusy(false)
    if (!r.ok || !r.preview) { setPreview(null); return bad(r.code === 'nochange' ? 'No change. The bands are the same as the saved ones.' : r.message) }
    const d = new Date()
    setMadeAt(fmtTime12(String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')))
    setPreview(r.preview); setStale(false)
  }
  async function apply() {
    setMsg(''); setKind('')
    if (!preview) return bad('Preview first. Apply needs a preview.')
    if (stale) return bad('Refused: the preview is out of date. Preview again.')
    if (!reason.trim()) return bad('Add a reason first.')
    setBusy(true)
    const r = await ps.regradeApply({ plan: preview.plan, polNew: preview.polNew, reason, trigger: preview.trigger })
    setBusy(false)
    if (!r.ok) { if (r.code === 'stale') setStale(true); return bad(r.code === 'stale' ? 'Refused: the preview is out of date. Preview again.' : r.message) }
    toast(r.message); setMsg(r.message); setKind('ok'); setPreview(null); setStale(false); setReason('')
  }
  const rows = preview?.plan.rows ?? []
  const total = rows.length + (preview?.plan.unchanged ?? 0)
  const deptOf = (id: string) => String(emps.rows.find((e) => e && e._id === id)?.department ?? '')
  const hist = ps.log.filter((l) => (BAND_KEYS as readonly string[]).includes(l.policyKey)).slice(0, 8)
  return (
    <Card data-testid="bands">
      <CardHeader><CardTitle>Grade bands</CardTitle></CardHeader>
      <CardContent>
        <p className="mb-2 mt-0 text-xs text-muted-foreground">Grade P1 to P5 comes from basic salary. Preview first, then apply.</p>
        <div className="overflow-x-auto"><Table className="min-w-[520px]">
          <TableHeader><TableRow><TableHead>Grade</TableHead><TableHead className="text-right">Salary min</TableHead><TableHead className="text-right">Salary max</TableHead><TableHead className="text-right">Increment %</TableHead><TableHead>Active</TableHead></TableRow></TableHeader>
          <TableBody>
            {saved.map((b) => (
              <TableRow key={b.grade} data-grade={b.grade}>
                <TableCell><b>{b.grade}</b> {editable && changedGrade(b.grade) ? <Pill tone="amber">changed</Pill> : null}</TableCell>
                {editable ? (
                  <>
                    <TableCell className="text-right" data-from={b.grade}>{froms[b.grade]}</TableCell>
                    <TableCell className="text-right">{b.grade !== 'P5' ? <Input className="ml-auto w-28 text-right" inputMode="numeric" aria-label={b.grade + ' salary max'} data-max={b.grade} value={draft.max[b.grade]} onChange={(e) => setMax(b.grade, e.target.value)} /> : <span className="text-muted-foreground">No limit</span>}</TableCell>
                    <TableCell className="text-right"><Input className="ml-auto w-20 text-right" inputMode="decimal" aria-label={b.grade + ' increment percent'} data-inc={b.grade} value={draft.inc[b.grade]} onChange={(e) => setInc(b.grade, e.target.value)} /></TableCell>
                    <TableCell><input type="checkbox" aria-label={b.grade + ' active'} data-on={b.grade} checked={draft.on[b.grade]} onChange={(e) => setOn(b.grade, e.target.checked)} /></TableCell>
                  </>
                ) : (
                  <>
                    <TableCell className="text-right">{num(b.min)}</TableCell><TableCell className="text-right">{Number.isFinite(b.max) ? num(b.max) : 'No limit'}</TableCell>
                    <TableCell className="text-right">{savedPg[b.grade].incrementPercent}%</TableCell><TableCell>{savedPg[b.grade].active ? 'Yes' : 'No'}</TableCell>
                  </>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table></div>
        {editable ? (
          <>
            <p className="mb-0 mt-2 text-xs text-muted-foreground">Changing a max moves the next grade's min to max plus 1.</p>
            {check.error ? <div role="alert" data-testid="bands-invalid" className="mt-1 text-sm text-destructive">{check.error}</div> : null}
            <div className="mt-2"><Button variant="outline" data-testid="bands-preview" disabled={busy || !!check.error} onClick={() => void doPreview()}>Preview changes</Button></div>
            {preview ? (
              <Card className="mt-3" data-testid="bands-preview-card">
                <CardHeader className="flex flex-row items-center justify-between"><CardTitle>Preview</CardTitle><span className="text-xs text-muted-foreground">made {madeAt}</span></CardHeader>
                <CardContent>
                  {stale ? <Banner tone="amber" data-testid="bands-stale" role="alert"><span><b>This preview is out of date.</b> The bands or an employee's pay changed after it was made. Apply is refused until you preview again.</span></Banner> : null}
                  <div className="mb-2 flex flex-wrap gap-2"><Pill tone="blue" data-testid="bands-count">{rows.length} of {total} employees would change grade</Pill><Pill tone="gray">{preview.plan.unchanged} stay the same</Pill></div>
                  {rows.length ? <div className="overflow-x-auto"><Table className="min-w-[460px]" data-testid="bands-movers"><TableHeader><TableRow><TableHead>Employee</TableHead><TableHead>Department</TableHead><TableHead className="text-right">Basic</TableHead><TableHead>Grade</TableHead></TableRow></TableHeader><TableBody>
                    {rows.slice(0, 6).map((r) => <TableRow key={r.employeeId}><TableCell>{r.name} <span className="text-xs text-muted-foreground">{r.employeeId}</span></TableCell><TableCell>{deptOf(r.employeeId)}</TableCell><TableCell className="text-right">{pk(r.amount)}</TableCell><TableCell>{r.from || 'none'} to <b>{r.to}</b></TableCell></TableRow>)}
                  </TableBody></Table></div> : <p className="m-0 text-xs text-muted-foreground">Nobody changes grade with these bands.</p>}
                  {rows.length > 6 ? <p className="mb-0 mt-1.5 text-xs text-muted-foreground">and {rows.length - 6} more</p> : null}
                </CardContent>
              </Card>
            ) : null}
            <div className="mt-3"><Field id="gb-reason" label="Reason (required, saved in the change history)*"><Textarea id="gb-reason" rows={2} maxLength={300} placeholder="Why are the bands changing?" data-testid="bands-reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field></div>
            <div className="mt-2 flex flex-wrap items-center gap-2.5"><Button data-testid="bands-apply" disabled={busy || !ps.regradeOn} title={whyOff({ off: !ps.regradeOn })} onClick={() => void apply()}>Apply</Button>{msg ? <span className={kind === 'err' ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'} role={kind === 'err' ? 'alert' : 'status'} data-testid="bands-msg">{msg}</span> : null}</div>
          </>
        ) : null}
        <h4 className="mb-1.5 mt-4 text-sm font-semibold">Change history</h4>
        {hist.length ? <ul className="m-0 pl-5 text-sm" data-testid="bands-history">{hist.map((h) => <li key={h._id}><b>{histWhat(h)}</b><br /><small className="text-muted-foreground">{h.changedBy}, {histWhen(h.changedAt)}. Reason: {h.reason}</small></li>)}</ul> : <p className="m-0 text-xs text-muted-foreground" data-testid="bands-history-empty">No changes yet.</p>}
      </CardContent>
    </Card>
  )
}
