// New hiring request (components/HiringRequestForm.vue): one compact page for owners and managers. Saving sends it for approval: it opens when both owners say yes. "+ Create new department" keeps the answers (sessionStorage via the job-draft store)
// and opens Departments with its Create dialog ready, then comes back here with the new department selected.
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Lock, X } from 'lucide-react'
import { useRecruitmentStore } from '@hrm/stores/recruitment'
import { useDepartmentsStore } from '@hrm/stores/departments'
import { useJobDraftStore } from '@hrm/stores/jobDraft'
import * as R from '@hrm/logic/recruitment'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Textarea } from '@kit/components/ui/textarea'
import { Field } from '~/ui/Field'
import { NativeSelect } from '~/ui/NativeSelect'
import { Pill } from '~/ui/Pill'
import { toast } from '~/ui/toast'
import { useAll } from '~/ui/live'
import { useStore } from '~/bridge'

const NEW_DEPT = '__new__'
export function HiringRequestForm({ initial, editId, onExit, onSaved }: { initial: R.JobForm; editId: string; onExit: () => void; onSaved: (id: string) => void }) {
  const rs = useAll(useRecruitmentStore)
  const ds = useAll(useDepartmentsStore)
  const draft = useStore(useJobDraftStore)
  const navigate = useNavigate()
  const [d, setD] = useState<R.JobForm>(() => JSON.parse(JSON.stringify(initial)))
  const [err, setErr] = useState<R.Errors>({})
  const [busy, setBusy] = useState(false)
  const [skillIn, setSkillIn] = useState('')
  const set = (p: Partial<R.JobForm>, ...clear: string[]) => { setD((x) => ({ ...x, ...p })); if (clear.length) setErr((e) => { const n = { ...e }; clear.forEach((k) => delete n[k]); return n }) }
  const editing = editId ? rs.openingOf(editId) : undefined
  /** A draft left over from before approval existed saves open, as it always did; every other save goes to the owners. */
  const legacyDraft = !!editing && R.isLegacy(editing)
  const deptOptions = d.dept && !rs.departments.includes(d.dept) ? [...rs.departments, d.dept] : rs.departments
  const salLine = R.num(d.salMin) && R.num(d.salMax) ? R.salaryText(d.salMin, d.salMax) : ''
  const bad = (k: string) => (err[k] ? true : undefined)

  function onDept(e: React.ChangeEvent<HTMLSelectElement>) {
    const v = e.target.value
    if (v === NEW_DEPT) {
      draft.save({ form: JSON.parse(JSON.stringify(d)) as R.JobForm, editId })
      navigate({ pathname: '/departments', search: '?create=1&return=%2Fopenings' })
      return
    }
    set({ dept: v }, 'dept')
  }
  const skillsWith = (cur: string[]): string[] => {
    const v = skillIn.trim().slice(0, R.LIMITS.skill)
    return v && !cur.includes(v) && cur.length < R.LIMITS.tags ? [...cur, v] : cur
  }
  function addSkill() { setD((x) => ({ ...x, skills: skillsWith(x.skills) })); setSkillIn('') }
  function onSkillKey(e: React.KeyboardEvent) {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addSkill() }
    else if (e.key === 'Backspace' && !skillIn && d.skills.length) setD((x) => ({ ...x, skills: x.skills.slice(0, -1) }))
  }
  async function save() {
    const form = { ...d, skills: skillsWith(d.skills) }
    setD(form); setSkillIn('')
    const e = R.validateAll(form)
    if (Object.keys(e).length) { setErr(e); toast('Fix the highlighted fields.'); return }
    setBusy(true)
    const r = await rs.saveRequest(form, editId)
    setBusy(false)
    toast(r.message)
    if (r.ok && r.id) onSaved(r.id)
    else if (!r.ok) setErr({ _form: r.message })
  }
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-3" data-testid="hr-form">
      <div><Button variant="ghost" size="sm" data-testid="hr-exit" onClick={onExit}>Back to hiring requests</Button></div>
      <form noValidate onSubmit={(e) => { e.preventDefault(); void save() }}>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between"><CardTitle>{legacyDraft ? 'Edit draft' : editId ? 'Edit request' : 'New hiring request'}</CardTitle><Pill tone="gray">Internal only</Pill></CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field id="hr-title" label="Role title*" className="sm:col-span-2" error={err.title}><Input id="hr-title" maxLength={120} aria-invalid={bad('title')} placeholder="For example, Machine Operator, Stitching" value={d.title} onChange={(e) => set({ title: e.target.value }, 'title')} /></Field>
              <Field id="hr-dept" label="Department*" error={err.dept}>
                <NativeSelect id="hr-dept" className="h-9" aria-invalid={bad('dept')} value={d.dept} onChange={onDept}><option value="">Select department</option>{deptOptions.map((x) => <option key={x} value={x}>{x}</option>)}{ds.canAdd ? <option value={NEW_DEPT} data-testid="hr-dept-new">+ Create new department</option> : null}</NativeSelect>
              </Field>
              <Field id="hr-vac" label="Openings*" error={err.vac}><Input id="hr-vac" type="number" min={1} max={999} inputMode="numeric" aria-invalid={bad('vac')} value={d.vac} onChange={(e) => set({ vac: e.target.value }, 'vac')} /></Field>
              {ds.canAdd ? <div role="note" className="rounded-lg border bg-muted px-3 py-2 text-sm sm:col-span-2"><b className="block">Create new department opens the Departments page</b>The Create department dialog is ready there. After creating, you come back here with your answers kept and the new department selected.</div> : null}
              <Field id="hr-grade" label="Grade / level" error={err.grade} hint="Grade 1 is the most junior."><NativeSelect id="hr-grade" className="h-9" value={d.grade} onChange={(e) => set({ grade: e.target.value })}>{R.GRADES.map((g) => <option key={g} value={g}>{g}</option>)}</NativeSelect></Field>
              <Field id="hr-exp-min" label="Experience" error={err.expMax} hint="Minimum and maximum, in years.">
                <div className="flex items-center gap-2"><Input id="hr-exp-min" type="number" min={0} inputMode="numeric" aria-label="Minimum years" value={d.expMin} onChange={(e) => set({ expMin: e.target.value }, 'expMax')} /><span className="text-sm">to</span><Input id="hr-exp-max" type="number" min={0} inputMode="numeric" aria-label="Maximum years" aria-invalid={bad('expMax')} value={d.expMax} onChange={(e) => set({ expMax: e.target.value }, 'expMax')} /></div>
              </Field>
              <Field id="hr-skill" label="Skills wanted" className="sm:col-span-2" error={err.skills} hint="One list, used in the ad text.">
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-input px-2 py-1.5">
                  {d.skills.map((t, i) => <span key={t} className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">{t}<button type="button" aria-label={'Remove ' + t} className="inline-flex size-4 items-center justify-center" onClick={() => setD((x) => ({ ...x, skills: x.skills.filter((_, j) => j !== i) }))}><X className="size-3" /></button></span>)}
                  <input id="hr-skill" className="min-w-32 flex-1 bg-transparent py-1 text-sm outline-none" placeholder="Type a skill and press Enter" autoComplete="off" maxLength={40} enterKeyHint="done" value={skillIn} onChange={(e) => setSkillIn(e.target.value)} onKeyDown={onSkillKey} onBlur={addSkill} />
                </div>
              </Field>
              <div className="flex flex-col gap-1 sm:col-span-2">
                <label htmlFor="hr-sal-min" className="flex items-center gap-2 text-sm font-medium">Salary range, monthly (optional) <span className="inline-flex items-center gap-0.5 text-xs font-normal text-warning-soft-foreground"><Lock className="size-3" aria-hidden />Internal only</span></label>
                <div className="flex items-center gap-2">
                  <span className="text-sm">PKR</span><Input id="hr-sal-min" type="number" min={0} inputMode="numeric" placeholder="Minimum" aria-label="Minimum monthly salary in PKR" aria-invalid={bad('salMin')} value={d.salMin} onChange={(e) => set({ salMin: e.target.value }, 'salMin', 'salMax')} />
                  <span className="text-sm">to</span><span className="text-sm">PKR</span><Input id="hr-sal-max" type="number" min={0} inputMode="numeric" placeholder="Maximum" aria-label="Maximum monthly salary in PKR" aria-invalid={bad('salMax')} value={d.salMax} onChange={(e) => set({ salMax: e.target.value }, 'salMin', 'salMax')} />
                </div>
                <div>{err.salMin ? <span role="alert" className="text-xs text-destructive">{err.salMin}</span> : null} {err.salMax ? <span role="alert" className="text-xs text-destructive">{err.salMax}</span> : null}</div>
                <span className="text-xs text-muted-foreground">Not shown to candidates. {salLine ? salLine + '.' : 'Optional. Leave it blank if the range is not decided; it can be left out of the ad.'}</span>
              </div>
              <Field id="hr-needed" label="Needed by" error={err.needed} hint="Optional."><Input id="hr-needed" type="date" aria-invalid={bad('needed')} value={d.needed} onChange={(e) => set({ needed: e.target.value }, 'needed')} /></Field>
              <div className="hidden sm:block" />
              <Field id="hr-notes" label="Notes" className="sm:col-span-2" error={err.notes} hint="Internal. Never put in the ad text."><Textarea id="hr-notes" rows={3} maxLength={1000} placeholder="Anything the team should know, for example, replacing someone, or needs to start on a night shift." value={d.notes} onChange={(e) => set({ notes: e.target.value }, 'notes')} /></Field>
            </div>
            {err._form ? <div role="alert" data-testid="hr-error" className="mt-3 text-sm text-destructive">{err._form}</div> : null}
          </CardContent>
        </Card>
      </form>
      {!legacyDraft ? <p className="m-0 text-xs text-muted-foreground" data-testid="hr-approval-hint">{editId ? 'Changing the role, department, openings, grade, salary or needed-by date asks both owners again.' : 'It opens only after both owners say yes. If you are an owner, your own yes is recorded when you send it.'}</p> : null}
      <div className="flex items-center gap-2"><Button variant="outline" data-testid="hr-cancel" onClick={onExit}>Cancel</Button><span className="flex-1" /><Button data-testid="hr-save" disabled={busy} onClick={() => void save()}>{legacyDraft ? 'Save hiring request' : editId ? 'Save changes' : 'Send for approval'}</Button></div>
    </div>
  )
}
