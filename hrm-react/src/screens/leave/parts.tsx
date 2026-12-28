// The small pieces the Leave screens share (components/LeaveAv, LeaveCells, LeaveCard, LeaveWords, LeaveForm), ported 1:1.
// Type colours are the kit's chart tokens (Annual chart-1, Casual chart-2, Sick chart-3); no hue is tied to a status.
import { useMemo, useState, type ReactNode } from 'react'
import { LEAVE_TYPES, LEAVE_TYPE_INFO, addDays, todayKarachi, validateLeave, type BalanceLine, type LeaveInput, type LeavePolicy, type LeaveRow, type LeaveType } from '@hrm/logic/leave'
import { PAID_TYPES, TYPE_NAME, nf } from '@hrm/logic/leaveBoard'
import { ruleWords, type Lang } from '@hrm/logic/leaveWords'
import { whenText } from '@hrm/logic/dates'
import { staffLabel } from '@hrm/logic/staffLabel'
import { useLeaveStore, type Done } from '@hrm/stores/leave'
import { Button } from '@kit/components/ui/button'
import { Card } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Textarea } from '@kit/components/ui/textarea'
import { ToggleButton } from '@kit/components/ui/toggle-button'
import { cn } from '@kit/lib/utils'
import { useVue } from '~/bridge'
import { session } from '~/shell/session'
import { Field } from '~/ui/Field'
import { Icon } from '~/ui/Icon'
import { useLive } from '~/ui/hooks'
import { toast } from '~/ui/toast'

export const TYPE_COLOR: Record<LeaveType, string> = { annual: 'var(--chart-1)', casual: 'var(--chart-2)', sick: 'var(--chart-3)' }
const hatch = (c: string) => `repeating-linear-gradient(135deg, ${c} 0 2px, transparent 2px 4px)`

/** Pill tones of the leave screens: pending is the one amber outline, approved an outline, the rest plain grey. */
export const LA_PILL: Record<string, string> = {
  a: 'border border-warning/60 bg-warning-soft text-warning-soft-foreground',
  o: 'border border-foreground/40 bg-transparent text-foreground',
  n: 'bg-muted text-muted-foreground',
  r: 'bg-destructive-soft text-destructive-soft-foreground',
  auto: 'border border-dashed border-foreground/40 bg-transparent text-foreground',
}
export function LaPill({ tone = 'n', className, children, ...rest }: { tone?: string; className?: string; children: ReactNode } & React.HTMLAttributes<HTMLSpanElement>) {
  return <span {...rest} className={cn('inline-flex min-h-5 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', LA_PILL[tone] ?? LA_PILL.n, className)}>{children}</span>
}

/** Initials on a neutral grey (the leave screens use no hue). */
export function LeaveAv({ name, size = 36 }: { name: string; size?: number }) {
  const SHADES = ['#4a4a4a', '#5c5c5c', '#6e6e6e', '#3a3a3a', '#555555', '#676767']
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const p = (name || '?').trim().split(/\s+/)
  const initials = ((p[0] || '?')[0] + (p[1] ? p[1][0] : '')).toUpperCase()
  return <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white" style={{ width: size, height: size, fontSize: Math.round(size * 0.38), background: SHADES[h % SHADES.length] }}>{initials}</span>
}

/** One square per half-day of a type: requested = solid, taken automatically = hatch in the same shade, pending = amber hatch, the rest empty. */
export function LeaveCells({ line, type, size = 'md' }: { line: BalanceLine; type: LeaveType; size?: 'sm' | 'md' | 'lg' }) {
  const total = Math.min(40, Math.max(0, Math.round((line.allowance ?? 0) * 2)))
  const used = Math.round(line.used * 2), auto = Math.round((line.auto || 0) * 2), pend = Math.round(line.pending * 2)
  if (!total) return <span className="text-xs text-muted-foreground">Not set</span>
  const c = TYPE_COLOR[type]
  const label = `${TYPE_NAME[type]}: ${nf(line.used)} requested, ${nf(line.auto || 0)} taken automatically, ${nf(line.pending)} pending, ${nf(Math.max(0, line.remaining ?? 0))} left of ${nf(line.allowance ?? 0)} days`
  const px = size === 'sm' ? 'size-2.5' : size === 'lg' ? 'size-4' : 'size-3'
  return (
    <span role="img" aria-label={label} className="inline-flex flex-wrap gap-0.5" data-cells={type}>
      {Array.from({ length: total }, (_, i) => {
        const n = i + 1
        const st = n <= used ? 'u' : n <= used + auto ? 'a' : n <= used + auto + pend ? 'p' : ''
        const style = st === 'u' ? { background: c, borderColor: c } : st === 'a' ? { background: hatch(c), borderColor: c } : st === 'p' ? { background: hatch('var(--warning)'), borderColor: 'var(--warning)' } : undefined
        return <i key={n} data-sq={st || 'free'} className={cn('rounded-[3px] border bg-muted', px)} style={style} />
      })}
    </span>
  )
}

export const spanText = (r: { from: string; to: string }) => (r.to !== r.from ? `${whenText(r.from)} to ${whenText(r.to)}` : whenText(r.from))

const CARD_PILL: Record<string, string> = { pending: 'a', approved: 'o', rejected: 'n', cancelled: 'n' }
/** One leave request as a card: who, type, dates, days, reason, status, history. Actions come as children. A worker never sees which staff member sent or decided: it says HR. */
export function LeaveCard({ row, showWho, children }: { row: LeaveRow; showWho?: boolean; children?: ReactNode }) {
  const lv = useLive(useLeaveStore, (s) => [s.rows, s.people])
  const role = useVue(session.role)
  const staff = role !== 'worker'
  const label = row.status[0].toUpperCase() + row.status.slice(1)
  const hist = [`Sent ${whenText(todayKarachi(row.createdAt))} by ${row.onBehalf ? staffLabel(row.requestedByName || row.requestedBy, staff) : row.requestedByName || row.requestedBy || 'someone not recorded'}${row.onBehalf ? ' for them' : ''}`]
  for (const e of row.edits || []) hist.push(`${e.status[0].toUpperCase() + e.status.slice(1)} by ${staffLabel(e.decidedByName || e.decidedBy, staff)}${e.note ? ': ' + e.note : ''}`)
  const typeName = LEAVE_TYPE_INFO[row.type]?.label || row.type
  return (
    <Card className="gap-1.5 p-3.5" data-leave={row._id} data-testid="leave-card" role="article">
      <div className="flex flex-wrap items-center justify-between gap-2"><b>{showWho ? lv.nameOf(row) : typeName}</b><LaPill tone={CARD_PILL[row.status]} data-status={row.status}>{label}</LaPill></div>
      <div className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">{showWho ? <span><b className="text-foreground">{typeName}</b></span> : null}<span>{spanText(row)}</span><span>{row.halfDay ? 'Half day' : row.days + ' day' + (row.days === 1 ? '' : 's')}</span></div>
      <p className="m-0 text-sm">{row.reason}</p>
      <div className="text-xs text-muted-foreground">{hist.join('. ')}</div>
      {children}
    </Card>
  )
}

/** How leave works, in plain words, English and Urdu (the Urdu is an unreviewed draft). Built from the live settings, never typed numbers. */
export function LeaveWords({ pol, today, join }: { pol: LeavePolicy; today: string; join?: string }) {
  const [lang, setLang] = useState<Lang>('en')
  const L = useMemo(() => ruleWords(pol, lang, today, join || ''), [pol, lang, today, join])
  const ur = lang === 'ur'
  return (
    <Card className="gap-3 p-4" data-testid="how-leave-works">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 lang={lang} dir={ur ? 'rtl' : 'ltr'} className="m-0 text-base font-semibold">{L.title}</h3>
        <div role="group" aria-label="Language" className="flex gap-1">
          <ToggleButton size="sm" pressed={!ur} lang="en" data-testid="lang-en" onClick={() => setLang('en')}>English</ToggleButton>
          <ToggleButton size="sm" pressed={ur} lang="ur" data-testid="lang-ur" onClick={() => setLang('ur')}>اردو</ToggleButton>
        </div>
      </div>
      <div lang={lang} dir={ur ? 'rtl' : 'ltr'} className="flex flex-col gap-3">
        <p className="m-0 text-sm text-muted-foreground">{L.intro}</p>
        <p className="m-0 text-sm font-semibold" data-testid="words-year">{L.year}</p>
        <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{L.days}</div>
        {L.annualLine ? <div role="status" data-testid="annual-starts" className="flex items-center gap-2 rounded-lg border bg-muted/50 p-2.5 text-sm"><Icon name="cal" size={16} /><b>{L.annualLine}</b></div> : null}
        <div className="grid gap-2.5 sm:grid-cols-3">
          {PAID_TYPES.filter((x) => x !== 'annual' || !L.annualLine).map((t) => (
            <div key={t} className="flex flex-col gap-1 rounded-lg border p-3" style={{ borderTopColor: TYPE_COLOR[t], borderTopWidth: 3 }}>
              <div className="flex items-center gap-1.5 text-sm font-medium"><span className="size-2.5 rounded-sm" style={{ background: TYPE_COLOR[t] }} /> {L.tn[t]}</div>
              <div className="text-2xl font-semibold tabular-nums">{pol.allowance[t] ?? 0}<small className="ml-1 text-xs font-normal text-muted-foreground">{L.perYear}</small></div>
              <div className="text-xs text-muted-foreground">{L.tx[t]}</div>
            </div>
          ))}
        </div>
        <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{L.rulesH}</div>
        <div className="flex flex-col gap-2.5">
          {L.rows.map((r) => (
            <div key={r.h} className="flex gap-2.5"><span className="mt-0.5 shrink-0 text-muted-foreground"><Icon name={r.ico} size={17} /></span><div className="flex flex-col text-sm"><b>{r.h}</b>{r.p.map((p, i) => <span key={i} className="text-muted-foreground">{p}</span>)}</div></div>
          ))}
        </div>
      </div>
    </Card>
  )
}

/** The leave form shared by "Ask for leave" (a worker, for themselves) and "New request" (an approver, for a person). The preview and the errors are validateLeave's, so what the person sees is what the save checks. */
export function LeaveForm({ empId, empName, submit, tip, testid }: { empId: string; empName: string; submit: (i: LeaveInput) => Promise<Done>; tip?: string; testid?: string }) {
  const lv = useLive(useLeaveStore, (s) => [s.rows, s.policy, s.joins, s.adjustments, s.absences, s.autoStatus, s.today, s.state])
  const role = useVue(session.role)
  const noPast = role === 'worker'
  const [type, setType] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [half, setHalf] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [touched, setTouched] = useState(false)

  const input: LeaveInput = { type, from, to: half ? from : to || from, halfDay: half, reason }
  const check = validateLeave(input, { emp: { _id: empId, name: empName }, policy: lv.policy, holidayOf: lv.holidayOf, today: lv.today, requests: lv.rows.filter((r) => r.employeeId === empId), join: lv.joinOf(empId), noPast, afterAbsences: noPast, ...(lv.autoFor(empId) || {}) })
  const v = check.value
  const preview = (() => {
    if (!from || !v.days) return ''
    const skipped = v.skipped.length ? ` ${v.skipped.length} day${v.skipped.length === 1 ? '' : 's'} skipped (${[...new Set(v.skipped.map((s) => s.why))].join(', ')}).` : ''
    return `${v.days} day${v.days === 1 ? '' : 's'} of ${LEAVE_TYPE_INFO[type as keyof typeof LEAVE_TYPE_INFO]?.label.toLowerCase() || 'leave'}.${skipped}`
  })()
  // Annual is not offered to a person whose Annual leave has not started
  const types = LEAVE_TYPES.filter((t) => t !== 'annual' || !lv.annualHeld(empId))
  const max = addDays(lv.today, 366)

  async function send(e: React.FormEvent) {
    e.preventDefault()
    setTouched(true)
    setMsg('')
    if (!check.ok) return
    setBusy(true)
    const r = await submit(input)
    setBusy(false)
    if (r.ok) { toast(r.message); setType(''); setFrom(''); setTo(''); setHalf(false); setReason(''); setTouched(false) } else setMsg(r.message)
  }
  return (
    <form className="flex flex-col gap-3" data-testid={testid || 'leave-form'} onSubmit={(e) => void send(e)}>
      <Field id="lf-type" label="Type of leave">
        <div role="group" aria-labelledby="lf-type" className="flex flex-wrap gap-1.5">
          {types.map((t) => <ToggleButton key={t} size="sm" pressed={type === t} data-type={t} onClick={() => setType(t)}>{LEAVE_TYPE_INFO[t].label}</ToggleButton>)}
        </div>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="lf-from" label={half ? 'Day' : 'From'}><Input id="lf-from" type="date" value={from} min={lv.policy.from || undefined} max={max} onChange={(e) => setFrom(e.target.value)} /></Field>
        {!half ? <Field id="lf-to" label="To"><Input id="lf-to" type="date" value={to} min={from || undefined} max={max} onChange={(e) => setTo(e.target.value)} /></Field> : null}
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={half} onChange={(e) => setHalf(e.target.checked)} /> Half day (one day only)</label>
      <Field id="lf-reason" label="Reason"><Textarea id="lf-reason" rows={3} maxLength={300} placeholder="At least 5 characters" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      {preview ? <div data-testid="leave-preview" className="rounded-lg border bg-muted/50 px-3 py-2 text-sm">{preview}</div> : null}
      {touched && check.errors.length ? <div role="alert" data-testid="leave-errors" className="flex flex-col gap-0.5 rounded-lg border border-destructive/30 bg-destructive-soft px-3 py-2 text-sm text-destructive-soft-foreground">{check.errors.map((e) => <div key={e}>{e}</div>)}</div> : null}
      {msg ? <div role="alert" data-testid="leave-msg" className="rounded-lg border border-destructive/30 bg-destructive-soft px-3 py-2 text-sm text-destructive-soft-foreground">{msg}</div> : null}
      <div><Button type="submit" disabled={busy} title={tip} data-testid="leave-send">{busy ? 'Sending' : 'Send request'}</Button></div>
    </form>
  )
}
export { PAID_TYPES }
