// Shift Timings (views/ShiftTimings.vue), ported 1:1. Department defaults (seven templates), who has none, who has a personal shift, and the rules in plain words.
// Reads hrm_policies/main always. SAVE writes it exactly as the main app does (stores/shifts.ts save) and only runs with VITE_SHIFT_SETTINGS_WRITE; owners only. Managers read.
import { useEffect, useState } from 'react'
import * as S from '@hrm/logic/shifts'
import * as D from '@hrm/logic/departments'
import { fmtDate } from '@hrm/logic/format'
import { isActiveEmployee } from '@hrm/logic/active'
import { whyOff } from '@hrm/data/offReasons'
import { useShiftsStore } from '@hrm/stores/shifts'
import { useDepartmentsStore } from '@hrm/stores/departments'
import { useAttendanceStore } from '@hrm/stores/attendance'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Textarea } from '@kit/components/ui/textarea'
import { Banner } from '~/ui/Banner'
import { Dialog } from '~/ui/Dialog'
import { Empty, NeedsRules } from '~/ui/Empty'
import { Field } from '~/ui/Field'
import { Loading } from '~/ui/Loading'
import { useLive } from '~/ui/hooks'
import { toast } from '~/ui/toast'

const DAYS: Array<[number, string]> = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']]
interface Form { start: string; end: string; lunchStart: string; lunchMinutes: number | string; chai1: string; chai2: string; chaiMin: number | string; graceLate: number | string; graceEarly: number | string; days: number[]; chaiTouched: boolean }
const num = (v: number | string) => (v === '' || v === null ? NaN : Number(v))

function formsOf(policy: ReturnType<typeof useShiftsStore>['policy']): Record<string, Form> {
  const out: Record<string, Form> = {}
  for (const k of S.TEMPLATE_ORDER) {
    const t = policy.templates[k]
    out[k] = { start: t.start, end: t.end, lunchStart: t.lunchStart, lunchMinutes: t.lunchMinutes, chai1: t.chai[0]?.at ?? '', chai2: t.chai[1]?.at ?? '', chaiMin: t.chai[0]?.minutes ?? 20, graceLate: t.graceLate, graceEarly: t.graceEarly, days: [...t.workDays], chaiTouched: false }
  }
  return out
}

export function ShiftTimings() {
  const sh = useLive(useShiftsStore, (s) => [s.status, s.policy, s.countFrom, s.noShift, s.overrides, s.isOwner, s.writeOn])
  const att = useLive(useAttendanceStore, (s) => [s.people, s.rawPolicy, s.baseStatus])
  const ds = useLive(useDepartmentsStore, (s) => [s.config])
  const [forms, setForms] = useState<Record<string, Form>>({})
  const [reason, setReason] = useState('')
  const [askFor, setAskFor] = useState<S.TemplateKey | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [filled, setFilled] = useState(false)

  useEffect(() => { void Promise.all([sh.load(), ds.load(true)]).then(() => { setForms(formsOf(sh.policy)); setFilled(true) }) }, [sh, ds])
  // a policy change elsewhere (a save, Departments) refills the forms, like the Vue watch on att.rawPolicy
  useEffect(() => { if (filled) setForms(formsOf(sh.policy)) }, [att.rawPolicy, filled, sh])

  function build(): Record<string, S.TemplateInput> {
    const out: Record<string, S.TemplateInput> = {}
    for (const k of S.TEMPLATE_ORDER) {
      const f = forms[k], orig = sh.policy.templates[k]
      const chai: S.Chai[] = []
      ;[f.chai1, f.chai2].forEach((at, i) => {
        if (!at && !orig.chai[i]) return
        chai.push({ at, minutes: f.chaiTouched || !orig.chai[i] ? num(f.chaiMin) : orig.chai[i].minutes })
      })
      out[k] = { start: f.start, end: f.end, lunchStart: f.lunchStart, lunchMinutes: num(f.lunchMinutes), chai, workDays: [...f.days].sort(), graceLate: num(f.graceLate), graceEarly: num(f.graceEarly) }
    }
    return out
  }
  const preview = (k: S.TemplateKey) => {
    const f = forms[k]
    if (!f || !S.timeOk(f.start) || !S.timeOk(f.end)) return 'Fill in the start and end.'
    const early = S.minOf(f.end) - (num(f.graceEarly) || 0)
    const hm = (m: number) => S.time12(String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'))
    return `Currently ${S.time12(f.start)} to ${S.time12(f.end)}. Late after ${hm((S.minOf(f.start) + (num(f.graceLate) || 0)) % 1440)}.` + (num(f.graceEarly) ? ` Early leave counts before ${hm(early)}.` : ` Leaving before ${S.time12(f.end)} counts as an early leave.`)
  }
  const groups = D.shiftGroups(ds.config)
  const deptsOf = (k: S.TemplateKey) => groups.byTemplate[k]
  const countOf = (k: S.TemplateKey) => att.people.filter((p) => isActiveEmployee(p) && S.matchDept(p.department, sh.policy)?.template === k).length
  const setF = (k: string, p: Partial<Form>) => setForms((all) => ({ ...all, [k]: { ...all[k], ...p } }))
  const toggleDay = (k: string, d: number) => setF(k, { days: forms[k].days.includes(d) ? forms[k].days.filter((x) => x !== d) : [...forms[k].days, d] })

  function ask(k: S.TemplateKey) {
    setErr('')
    const p = sh.plan(build())
    if (!p.ok) return toast(p.errors[0])
    if (!p.changed.length) return toast('No change.')
    setReason(''); setAskFor(k)
  }
  async function confirm() {
    setBusy(true)
    const r = await sh.save(build(), reason)
    setBusy(false)
    if (r.ok) { setAskFor(null); toast(r.message); setForms(formsOf(sh.policy)) } else setErr(r.message)
  }
  const plan = askFor ? sh.plan(build()) : null
  const changedNames = plan && plan.ok ? plan.changed.map((k) => S.TEMPLATE_LABELS[k]).join(', ') : ''
  const pol = sh.policy
  const o = pol.ot
  const rules = [
    'Work week is Monday to Saturday by default. Sunday and public holidays are off, and nobody is marked absent or late on them.',
    `Late grace is ${pol.graceLate} minutes after the shift start unless a department says otherwise. ${pol.lateCountBeforeAbsent} lates count as 1 absent.`,
    `An early leave is an exit before the shift end, less the early-leave grace. The exit is the last punch typed Out (an In after it means no exit). When the machine sent only In punches, the last punch counts as the exit only from the middle of the shift on; an earlier last punch is a lunch or chai punch and the day is a missing punch-out, not an early leave. One early leave counts at most ${pol.earlyLeaveMaxMinutes} minutes; a longer day is still one early leave and is marked needs review. ${pol.earlyLeaveCountBeforeAbsent} early leaves count as 1 absent, and so do ${pol.missingOutCountBeforeAbsent} missing punch-outs.` + (pol.earlyLeaveDeductFrom ? ` These are deducted for days from ${fmtDate(pol.earlyLeaveDeductFrom)}.` : ' They are not deducted yet: no deduction start date is set.'),
    'Lunch time is taken off the day when the hourly rate is worked out. Chai breaks are paid and not tracked.',
    `Overtime counts only when the last punch-out is more than ${o.thresholdMinutes} minutes after the shift end. It is counted ${o.countFrom === 'afterThreshold' ? 'after those minutes' : 'from the shift end'}, rounded down to ${o.roundMinutes} minutes, and every day waits for Mustafa, Ammar or Afnan to approve it. It does not apply to piece-rate staff, to people with no grade, or to grade ${o.minGrade} and above.`,
    'A personal shift on the employee record beats the department shift, which beats the default (' + S.time12(pol.rawDefaultStart) + ' to ' + S.time12(pol.rawDefaultEnd) + ').',
  ]
  const dis = !sh.isOwner

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-3" data-testid="shift-timings">
      {sh.status === 'loading' || sh.status === 'idle' ? <Loading label="Loading shift timings" />
        : att.baseStatus === 'denied' ? <NeedsRules title="This login cannot read the shift settings" text="The rules let owners and managers read hrm_policies." />
        : sh.status === 'error' ? <Banner tone="red">Could not load the shift timings. Check your connection and try again.</Banner>
        : (
          <>
            {!pol.active ? <Banner tone="amber" data-testid="tpl-off">Shift templates are OFF. Everyone follows the old fixed times, so the timings below are shown but not used until the switch is on in GRVY Ops, Policy Engine.</Banner> : null}
            {!sh.countFrom.matches ? <Banner tone="amber" data-testid="ot-countfrom">{sh.countFrom.text}</Banner> : null}
            {pol.invalid.length ? <Banner tone="amber">{pol.invalid.length} saved setting(s) could not be read and use the decided default: {pol.invalid.slice(0, 3).join(', ')}.</Banner> : null}

            <div className="grid gap-3 lg:grid-cols-2">
              {S.TEMPLATE_ORDER.map((k) => (
                <Card key={k} data-tpl={k} className="gap-3 p-0">
                  <CardHeader className="pb-0 pt-4"><CardTitle>{S.TEMPLATE_LABELS[k]} (<span data-testid={'tpl-depts-' + k}>{deptsOf(k).length ? deptsOf(k).join(', ') : 'no departments'}</span>)</CardTitle></CardHeader>
                  {forms[k] ? (
                    <CardContent className="flex flex-col gap-3">
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <Field id={k + '-s'} label="Start"><Input id={k + '-s'} type="time" disabled={dis} value={forms[k].start} onChange={(e) => setF(k, { start: e.target.value })} /></Field>
                        <Field id={k + '-e'} label="End"><Input id={k + '-e'} type="time" disabled={dis} value={forms[k].end} onChange={(e) => setF(k, { end: e.target.value })} /></Field>
                        <Field id={k + '-l'} label="Lunch at"><Input id={k + '-l'} type="time" disabled={dis} value={forms[k].lunchStart} onChange={(e) => setF(k, { lunchStart: e.target.value })} /></Field>
                        <Field id={k + '-lm'} label="Lunch minutes"><Input id={k + '-lm'} type="number" min={0} max={240} disabled={dis} value={forms[k].lunchMinutes} onChange={(e) => setF(k, { lunchMinutes: e.target.value })} /></Field>
                        <Field id={k + '-c1'} label="Chai 1 at"><Input id={k + '-c1'} type="time" disabled={dis} value={forms[k].chai1} onChange={(e) => setF(k, { chai1: e.target.value })} /></Field>
                        <Field id={k + '-c2'} label="Chai 2 at"><Input id={k + '-c2'} type="time" disabled={dis} value={forms[k].chai2} onChange={(e) => setF(k, { chai2: e.target.value })} /></Field>
                        <Field id={k + '-cm'} label="Chai minutes (each)" hint="Paid, not tracked"><Input id={k + '-cm'} type="number" min={0} max={120} disabled={dis} value={forms[k].chaiMin} onChange={(e) => setF(k, { chaiMin: e.target.value, chaiTouched: true })} /></Field>
                        <Field id={k + '-g'} label="Late grace (minutes)"><Input id={k + '-g'} type="number" min={0} max={240} disabled={dis} value={forms[k].graceLate} onChange={(e) => setF(k, { graceLate: e.target.value })} /></Field>
                        <Field id={k + '-ge'} label="Early-leave grace (minutes)" hint="0 = no grace"><Input id={k + '-ge'} type="number" min={0} max={240} disabled={dis} value={forms[k].graceEarly} onChange={(e) => setF(k, { graceEarly: e.target.value })} /></Field>
                      </div>
                      <div><span className="text-xs text-muted-foreground">Work days</span>
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">{DAYS.map((d) => <label key={d[0]} className="flex min-h-8 items-center gap-1.5 text-sm"><input type="checkbox" checked={forms[k].days.includes(d[0])} disabled={dis} onChange={() => toggleDay(k, d[0])} /> {d[1]}</label>)}</div>
                      </div>
                      <div data-prev className="rounded-lg border bg-muted/50 px-3 py-2 text-sm">{preview(k)}</div>
                      <div className="flex flex-wrap items-center gap-3"><Button disabled={dis} title={whyOff({ ownerOnly: dis, off: !sh.writeOn })} data-save={k} onClick={() => ask(k)}>Save</Button><span className="text-xs text-muted-foreground">{countOf(k)} {countOf(k) === 1 ? 'person uses' : 'people use'} this shift</span></div>
                    </CardContent>
                  ) : null}
                </Card>
              ))}
            </div>

            <Card data-testid="tpl-custom"><CardHeader><CardTitle>Custom ({groups.custom.length})</CardTitle></CardHeader><CardContent className="flex flex-col gap-2">
              {groups.custom.map((c) => <div key={c.name} data-custom-dept={c.name} className="flex flex-col text-sm"><b>{c.name}</b><small className="text-xs text-muted-foreground">{S.time12(c.start)} to {S.time12(c.end)}, {c.lunchMinutes} minutes lunch</small></div>)}
              {!groups.custom.length ? <div className="text-sm text-muted-foreground">No department has its own custom times. Set one on the Departments page.</div> : null}
            </CardContent></Card>
            <Card data-testid="tpl-default"><CardHeader><CardTitle>Uses default ({groups.useDefault.length})</CardTitle></CardHeader><CardContent className="flex flex-col gap-2">
              {groups.useDefault.map((n) => <div key={n} data-default-dept={n} className="flex flex-col text-sm"><b>{n}</b><small className="text-xs text-muted-foreground">No shift set: {S.time12(pol.rawDefaultStart)} to {S.time12(pol.rawDefaultEnd)} (Policy default)</small></div>)}
              {!groups.useDefault.length ? <div className="text-sm text-muted-foreground">Every department has a shift.</div> : null}
            </CardContent></Card>
            <Card><CardHeader><CardTitle>No shift assigned ({sh.noShift.length})</CardTitle></CardHeader><CardContent className="flex flex-col gap-2" data-testid="no-shift">
              {sh.noShift.map((p) => <div key={p.id} className="flex flex-col text-sm"><b>{p.name}</b><small className="text-xs text-muted-foreground">{p.department || 'No department'}: {p.reason}</small></div>)}
              {!sh.noShift.length ? <Empty title="Everyone has a department shift" /> : null}
              <p className="m-0 text-xs text-muted-foreground">People without a department that matches a shift follow the default shift until one is set on their employee record in GRVY Ops.</p>
            </CardContent></Card>
            <Card><CardHeader><CardTitle>Personal shifts ({sh.overrides.length})</CardTitle></CardHeader><CardContent className="flex flex-col gap-2" data-testid="overrides">
              {sh.overrides.map((p) => <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-sm"><div className="flex flex-col"><b>{p.name}</b><small className="text-xs text-muted-foreground">{p.department}</small></div><span>{S.time12(p.start)} to {S.time12(p.end)}</span></div>)}
              {!sh.overrides.length ? <Empty title="No personal shifts" /> : null}
              <p className="m-0 text-xs text-muted-foreground">A personal shift is set on the employee record and beats the department shift. Shown here to read, set in GRVY Ops.</p>
            </CardContent></Card>
            <Card><CardHeader><CardTitle>Rules in force</CardTitle></CardHeader><CardContent><ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 text-sm" data-testid="rules">{rules.map((r) => <li key={r}>{r}</li>)}</ul></CardContent></Card>
          </>
        )}

      {askFor ? (
        <Dialog title={`Change shift timings for ${changedNames}?`} onClose={() => setAskFor(null)}
          footer={<><Button variant="outline" onClick={() => setAskFor(null)}>Back</Button><Button disabled={busy} data-testid="save-ok" title={whyOff({ off: !sh.writeOn })} onClick={() => void confirm()}>Save shift timings</Button></>}>
          <p className="m-0 mb-2.5 text-sm">This will notify all employees. Write why.</p>
          <Field id="st-reason" label="Reason"><Textarea id="st-reason" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          {err ? <div role="alert" data-testid="save-error" className="mt-2 text-sm text-destructive">{err}</div> : null}
        </Dialog>
      ) : null}
    </div>
  )
}
