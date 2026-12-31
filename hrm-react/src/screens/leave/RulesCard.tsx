// The Leave card of Policy Engine (components/LeaveRulesCard.vue): days a year, half-days, what happens on an absence, when leave opens and the leave year, who approves,
// and the Change Log. Everyone who can open Policy sees it; only owners edit. Every change is saved ONE KEY AT A TIME through the policy store's saveCard (same parse, reason,
// change log and notice as every other setting), so each key has its own line in the Change Log.
import { useEffect, useState } from 'react'
import { Minus, Pencil, Plus, X } from 'lucide-react'
import { ANNUAL_AFTER_MAX, APPROVERS_MAX, approversOf, leaveCan, leavePolicy, leaveYearStartOf } from '@hrm/logic/leave'
import { PAID_TYPES, MONTH_NAMES, TYPE_NAME, daysInMonthMax, halfDayRule, yearRule } from '@hrm/logic/leaveBoard'
import { fmtDate } from '@hrm/logic/format'
import { isActiveEmployee } from '@hrm/logic/active'
import { useDefsStore } from '@hrm/stores/policy'
import { useEmployeesStore } from '@hrm/stores/employees'
import { Button } from '@kit/components/ui/button'
import { Card } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Switch } from '@kit/components/ui/switch'
import { cn } from '@kit/lib/utils'
import { Banner } from '~/ui/Banner'
import { Icon } from '~/ui/Icon'
import { NativeSelect } from '~/ui/NativeSelect'
import { useLive } from '~/ui/hooks'
import { toast } from '~/ui/toast'
import { LaPill, TYPE_COLOR } from './parts'

const KEYS = { annual: 'leaveDaysAnnual', casual: 'leaveDaysCasual', sick: 'leaveDaysSick' } as const
const LEAVE_LOG = new Set(['leaveActive', 'leaveFrom', 'leaveYearStart', 'leaveDaysAnnual', 'leaveDaysCasual', 'leaveDaysSick', 'leaveHalfDayValue', 'leaveHalfDayMonthlyCap', 'leaveAutoDeduct', 'leaveAnnualAfterMonths', 'leaveApprovers'])
const LABEL: Record<string, string> = { leaveActive: 'Leave Active', leaveFrom: 'Leave opens on', leaveYearStart: 'Leave year starts on', leaveDaysAnnual: 'Annual days a year', leaveDaysCasual: 'Casual days a year', leaveDaysSick: 'Sick days a year', leaveHalfDayValue: 'A half-day counts as', leaveHalfDayMonthlyCap: 'Most half-days a month', leaveAutoDeduct: 'Auto-deduct absences', leaveAnnualAfterMonths: 'Annual leave starts after (months)', leaveApprovers: 'Who approves leave' }
interface Draft { on: boolean; from: string; annual: number; casual: number; sick: number; month: number; day: number; hv: string; cap: number; auto: boolean; after: number; appr: string[] }
const logWhen = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

function Step({ label, value, onLess, onMore, lessOff, moreOff, lessLabel, moreLabel, tid, suffix }: { label: string; value: number; onLess: () => void; onMore: () => void; lessOff: boolean; moreOff: boolean; lessLabel: string; moreLabel: string; tid?: string; suffix?: string }) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-1.5">
      <Button size="icon-sm" variant="outline" type="button" aria-label={lessLabel} disabled={lessOff} onClick={onLess}><Minus /></Button>
      <output data-testid={tid} className="min-w-8 text-center text-sm font-semibold tabular-nums">{value}</output>
      <Button size="icon-sm" variant="outline" type="button" aria-label={moreLabel} disabled={moreOff} onClick={onMore}><Plus /></Button>
      {suffix ? <span className="text-xs text-muted-foreground">{suffix}</span> : null}
    </div>
  )
}
const Row = ({ title, sub, children, tid, dim }: { title: string; sub: string; children: React.ReactNode; tid?: string; dim?: boolean }) => (
  <div data-testid={tid} className={cn('flex flex-wrap items-center justify-between gap-3 border-t py-2.5 first:border-t-0', dim && 'opacity-60')}><div className="flex min-w-48 flex-1 flex-col text-sm"><b>{title}</b><span className="text-xs text-muted-foreground">{sub}</span></div>{children}</div>
)
const Sec = ({ title, hint, tid, children }: { title: string; hint: string; tid: string; children: React.ReactNode }) => (
  <Card className="gap-2 p-4" data-testid={tid}><h3 className="m-0 text-base font-semibold">{title}</h3><p className="m-0 text-sm text-muted-foreground">{hint}</p>{children}</Card>
)

export function LeaveRulesCard() {
  const ps = useLive(useDefsStore, (s) => [s.doc, s.log, s.status, s.mirrorNotice, s.mirrorStale, s.writeOn, s.isOwner])
  const emps = useLive(useEmployeesStore, (s) => [s.rows, s.status])
  const [editing, setEditing] = useState(false)
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [pick, setPick] = useState(false)
  const [pq, setPq] = useState('')
  const [mirrorBusy, setMirrorBusy] = useState(false)
  const [draft, setDraft] = useState<Draft>({ on: false, from: '', annual: 0, casual: 0, sick: 0, month: 1, day: 1, hv: '0.5', cap: 1, auto: true, after: 12, appr: [] })
  useEffect(() => { void emps.load() }, [emps])

  const pol = leavePolicy(ps.doc)
  const stored = {
    on: ps.valueOf('leaveActive') === true,
    from: String(ps.valueOf('leaveFrom') ?? ''),
    annual: Number(ps.valueOf(KEYS.annual)) || 0, casual: Number(ps.valueOf(KEYS.casual)) || 0, sick: Number(ps.valueOf(KEYS.sick)) || 0,
    ys: leaveYearStartOf(ps.valueOf('leaveYearStart')),
    hv: pol.halfDayValue === 1 ? '1' : '0.5', cap: pol.halfDayMonthlyCap, auto: pol.autoDeduct, after: pol.annualAfter, appr: pol.approvers.slice(),
  }
  const shown = editing ? draft : { on: stored.on, from: stored.from, annual: stored.annual, casual: stored.casual, sick: stored.sick, hv: stored.hv, cap: stored.cap, auto: stored.auto, after: stored.after, appr: stored.appr }
  const ysDraft = String(draft.month).padStart(2, '0') + '-' + String(draft.day).padStart(2, '0')
  // the rule lines follow what is being edited, so the owner sees the effect before saving
  const viewPol = leavePolicy({ ...ps.doc, leaveActive: shown.on, leaveFrom: shown.from, leaveDaysAnnual: shown.annual, leaveDaysCasual: shown.casual, leaveDaysSick: shown.sick, leaveHalfDayValue: shown.hv, leaveHalfDayMonthlyCap: shown.cap, leaveYearStart: editing ? ysDraft : stored.ys })
  const yr = yearRule(viewPol)
  const yearNow = yr.title.replace('The leave year starts on ', '').replace('The leave year is the calendar year', '1 Jan')
  const canEdit = ps.isOwner
  const dayOptions = Array.from({ length: daysInMonthMax(draft.month) }, (_, i) => i + 1)

  const people = emps.rows.filter((e) => isActiveEmployee(e) && e.username).map((e) => ({ u: String(e.username).toLowerCase(), n: e.name || String(e.username), d: e.department || '' }))
  const nameOf = (a: string) => (a === 'owners' ? 'Owners' : people.find((x) => x.u === a)?.n || a)
  const pickList = (() => {
    const q = pq.trim().toLowerCase()
    return [{ u: 'owners', n: 'Owners', d: 'Afnan and Ammar' }, ...people].filter((x) => draft.appr.indexOf(x.u) < 0 && (x.n + ' ' + x.u).toLowerCase().indexOf(q) >= 0).slice(0, 30)
  })()
  const canSave = (u: string) => u === 'owners' || leaveCan(u)
  const lastOne = draft.appr.length <= 1
  const unsaveable = shown.appr.filter((a) => !canSave(a))
  const addApprover = (u: string) => { if (draft.appr.length >= APPROVERS_MAX || draft.appr.indexOf(u) >= 0) return; setDraft({ ...draft, appr: [...draft.appr, u] }); setPick(false); setPq('') }
  const removeApprover = (u: string) => { if (!lastOne) setDraft({ ...draft, appr: draft.appr.filter((x) => x !== u) }) }

  const changes = (() => {
    const out: Array<[string, string]> = []
    const d = draft, s = stored
    if (d.on !== s.on) out.push(['leaveActive', String(d.on)])
    if (d.from !== s.from) out.push(['leaveFrom', d.from])
    if (ysDraft !== s.ys) out.push(['leaveYearStart', ysDraft])
    for (const t of PAID_TYPES) if (d[t] !== s[t]) out.push([KEYS[t], String(d[t])])
    if (d.hv !== s.hv) out.push(['leaveHalfDayValue', d.hv])
    if (d.cap !== s.cap) out.push(['leaveHalfDayMonthlyCap', String(d.cap)])
    if (d.auto !== s.auto) out.push(['leaveAutoDeduct', String(d.auto)])
    if (d.after !== s.after) out.push(['leaveAnnualAfterMonths', String(d.after)])
    if (d.appr.join(',') !== s.appr.join(',')) out.push(['leaveApprovers', d.appr.join(',')])
    return out
  })()
  const logRows = ps.log.filter((l) => LEAVE_LOG.has(l.policyKey)).slice(0, 12)
  const fmtVal = (k: string, v: unknown) => (k === 'leaveApprovers' ? approversOf(v).map(nameOf).join(', ') : k === 'leaveAutoDeduct' || k === 'leaveActive' ? (v === true || v === 'true' ? 'on' : 'off') : k === 'leaveHalfDayValue' ? (String(v) === '1' ? '1 full day' : '0.5 day') : k === 'leaveFrom' && v ? fmtDate(String(v)) : String(v === '' || v == null ? 'not set' : v))

  function start() {
    const [m, d] = stored.ys.split('-').map(Number)
    setDraft({ on: stored.on, from: stored.from, annual: stored.annual, casual: stored.casual, sick: stored.sick, month: m, day: d, hv: stored.hv, cap: stored.cap, auto: stored.auto, after: stored.after, appr: stored.appr.slice() })
    setReason(''); setErr(''); setPick(false); setEditing(true)
  }
  const cancel = () => { setEditing(false); setPick(false); setErr('') }
  const stepT = (t: 'annual' | 'casual' | 'sick', by: number) => setDraft((d) => ({ ...d, [t]: Math.max(0, Math.min(366, d[t] + by)) }))
  async function syncMirror() {
    setMirrorBusy(true)
    const r = await ps.syncLeaveMirror()
    setMirrorBusy(false)
    toast(r.message)
  }
  async function save() {
    if (busy) return
    if (!changes.length) { setEditing(false); return toast('No change.') }
    if (!reason.trim()) return setErr('A reason is needed. It goes in the Change Log. Nothing was saved.')
    setBusy(true); setErr('')
    let done = 0
    for (const [k, v] of changes) {
      const r = await ps.saveCard(k, v, reason)
      if (!r.ok) { setErr((done ? done + ' of ' + changes.length + ' changes were saved. ' : '') + r.message); setBusy(false); return }
      done++
    }
    setBusy(false); setEditing(false)
    toast(changes.length === 1 ? 'Leave rules saved.' : changes.length + ' leave rules saved.')
  }

  return (
    <div className="flex flex-col gap-3" data-testid="leave-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Policy Engine</div><h2 className="m-0 text-lg font-semibold">Leave</h2><p className="m-0 max-w-prose text-sm text-muted-foreground">Every leave rule in one place. Everyone who can open Policy sees it. Only owners change it, with a reason, and each change goes in the Change Log.</p></div>
        {canEdit && !editing ? <Button data-testid="leave-edit" disabled={!ps.writeOn} title={ps.writeOn ? '' : 'Saving from here is switched off'} onClick={start}><Pencil />Edit leave rules</Button> : null}
      </div>

      {ps.mirrorNotice || (ps.mirrorStale && canEdit) ? (
        <Banner tone="gray" data-testid="mirror-notice"><Icon name="info" size={16} /><span className="min-w-52 flex-1">{ps.mirrorNotice || 'Workers cannot see the current leave rules yet. Update the copy they read so My leave and Home show them.'}</span>{canEdit ? <Button size="sm" variant="outline" data-testid="mirror-sync" disabled={!ps.writeOn || mirrorBusy} onClick={() => void syncMirror()}>Update worker copy</Button> : null}</Banner>
      ) : null}
      {!canEdit ? <Banner tone="gray"><Icon name="lock" size={16} /><span>Read only for you. Owners change these rules.</span></Banner> : null}

      <Sec tid="rules-days" title="Days a year" hint="Paid days each person gets. Pending requests count against the balance.">
        <div className="grid gap-2.5 sm:grid-cols-3">
          {PAID_TYPES.map((t) => (
            <div key={t} data-tile={t} className="flex flex-col gap-1.5 rounded-lg border p-3" style={{ borderTopColor: TYPE_COLOR[t], borderTopWidth: 3 }}>
              <div className="flex items-center gap-1.5 text-sm font-medium"><span className="size-2.5 rounded-sm" style={{ background: TYPE_COLOR[t] }} /> {TYPE_NAME[t]} leave</div>
              <div className="text-2xl font-semibold tabular-nums">{shown[t]}<small className="ml-1 text-xs font-normal text-muted-foreground">days a year</small></div>
              {shown[t] > 0 ? <span className="flex flex-wrap gap-0.5" aria-hidden="true">{Array.from({ length: Math.min(shown[t] * 2, 40) }, (_, n) => <i key={n} className="size-2 rounded-[2px]" style={{ background: TYPE_COLOR[t] }} />)}</span>
                : <Banner tone="amber"><Icon name="alert" size={16} /><span>0 means not set. This type cannot be requested.</span></Banner>}
              {editing ? <Step label={TYPE_NAME[t] + ' days'} value={draft[t]} onLess={() => stepT(t, -1)} onMore={() => stepT(t, 1)} lessOff={draft[t] <= 0} moreOff={draft[t] >= 366} lessLabel="One day less" moreLabel="One day more" /> : null}
            </div>
          ))}
        </div>
        <Row tid="annual-after" title="Annual leave starts after" sub="Months of continuous service. 0 means from day one. Casual and Sick start on day one.">
          {editing ? <Step label="Annual leave starts after" tid="annual-after-val" suffix="months" value={draft.after} onLess={() => setDraft({ ...draft, after: Math.max(0, draft.after - 1) })} onMore={() => setDraft({ ...draft, after: Math.min(ANNUAL_AFTER_MAX, draft.after + 1) })} lessOff={draft.after <= 0} moreOff={draft.after >= ANNUAL_AFTER_MAX} lessLabel="One month less" moreLabel="One month more" />
            : <b data-testid="annual-after-shown" className="tabular-nums">{stored.after} {stored.after === 1 ? 'month' : 'months'}</b>}
        </Row>
      </Sec>

      <Sec tid="rules-half" title="Half-days" hint={'A half-day takes part of a day from the type the person picks. ' + halfDayRule(viewPol)}>
        <Row title="A half-day counts as" sub="Taken from the yearly days of that type.">
          {editing ? <NativeSelect aria-label="A half-day counts as" data-testid="half-value" value={draft.hv} onChange={(e) => setDraft({ ...draft, hv: e.target.value })}><option value="0.5">0.5 day</option><option value="1">1 full day</option></NativeSelect> : <b className="tabular-nums">{stored.hv === '1' ? '1 full day' : '0.5 day'}</b>}
        </Row>
        <Row title="Most half-days a month" sub="For each person. A second one in the same month is refused.">
          {editing ? <Step label="Most half-days a month" tid="half-cap" suffix="a month" value={draft.cap} onLess={() => setDraft({ ...draft, cap: Math.max(0, draft.cap - 1) })} onMore={() => setDraft({ ...draft, cap: Math.min(31, draft.cap + 1) })} lessOff={draft.cap <= 0} moreOff={draft.cap >= 31} lessLabel="One less" moreLabel="One more" /> : <b data-testid="half-cap-shown" className="tabular-nums">{stored.cap} a month</b>}
        </Row>
      </Sec>

      <Sec tid="rules-absent" title="When someone is absent" hint="A full day with no punch and no request. Late and short days are never taken from leave.">
        <Row title="Auto-deduct absences from leave" sub="With no request, 1 day comes off Annual, then Casual.">
          {editing ? <Switch aria-label="Auto-deduct absences from leave" data-testid="auto-on" checked={draft.auto} onCheckedChange={(v) => setDraft({ ...draft, auto: v })} /> : <LaPill tone={stored.auto ? 'o' : 'n'}>{stored.auto ? 'On' : 'Off'}</LaPill>}
        </Row>
        <Row tid="auto-order" dim={!shown.auto} title="Order days are taken" sub="Fixed. It follows the order below.">
          <ol className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
            <li><i className="mr-1.5 not-italic font-semibold">1</i><b>Annual</b> <span className="text-xs text-muted-foreground">Taken first, 1 day, once Annual has started</span></li>
            <li><i className="mr-1.5 not-italic font-semibold">2</i><b>Casual</b> <span className="text-xs text-muted-foreground">Taken when Annual is used up, 1 day</span></li>
            <li><i className="mr-1.5 not-italic font-semibold">3</i><b>Absence</b> <span className="text-xs text-muted-foreground">Both used up: the day is an absence and pay is cut</span></li>
          </ol>
        </Row>
        <Banner tone="gray"><Icon name="info" size={16} /><span>Sick leave is only by request. It is never taken automatically.</span></Banner>
      </Sec>

      <Sec tid="rules-year" title="Leave year and opening" hint="Leave is built now but not served to anyone before the opening date.">
        <Row title="Leave opens on" sub="Workers see their days left from this date.">
          {editing ? <Input type="date" className="w-44" aria-label="Leave opens on" data-testid="leave-from" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /> : <b className="tabular-nums">{stored.from ? fmtDate(stored.from) : 'Not set'}</b>}
        </Row>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t py-2.5">
          <div className="flex min-w-48 flex-1 flex-col text-sm"><b>Leave year starts on</b><span className="text-xs text-muted-foreground" data-testid="year-rule">Balances start fresh on this day each year. Now: {yearNow}.</span></div>
          {editing ? (
            <div className="flex gap-2" role="group" aria-label="Leave year start">
              <NativeSelect aria-label="Month" data-testid="ys-month" value={draft.month} onChange={(e) => { const m = +e.target.value; setDraft({ ...draft, month: m, day: Math.min(draft.day, daysInMonthMax(m)) }) }}>{MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</NativeSelect>
              <NativeSelect aria-label="Day" data-testid="ys-day" value={draft.day} onChange={(e) => setDraft({ ...draft, day: +e.target.value })}>{dayOptions.map((d) => <option key={d} value={d}>{d}</option>)}</NativeSelect>
            </div>
          ) : <b data-testid="ys-shown">{yearNow}</b>}
        </div>
        <Row title="Leave Active" sub="When off, attendance and payroll behave exactly as before. Nothing already approved is deleted.">
          {editing ? <Switch aria-label="Leave Active" data-testid="leave-on" checked={draft.on} onCheckedChange={(v) => setDraft({ ...draft, on: v })} /> : <LaPill tone={stored.on ? 'o' : 'n'}>{stored.on ? 'On' : 'Off'}</LaPill>}
        </Row>
      </Sec>

      <Sec tid="rules-approvers" title="Who approves leave" hint={editing ? 'Anyone listed sees the approvals. Only Ammar, Afnan and Mustafa can save a decision or reverse an auto-deducted absence. At least one person is needed.' : 'Anyone listed sees the approvals. Only Ammar, Afnan and Mustafa can save a decision or reverse an auto-deducted absence.'}>
        <div className="flex flex-wrap items-center gap-1.5">
          {shown.appr.map((a) => (
            <span key={a} data-approver={a} className="inline-flex items-center gap-1 rounded-full border bg-muted px-2.5 py-1 text-sm">{nameOf(a)}{editing ? <button type="button" aria-label={'Remove ' + nameOf(a)} disabled={lastOne} className="inline-flex size-5 items-center justify-center rounded-full hover:bg-background disabled:opacity-40" onClick={() => removeApprover(a)}><X className="size-3" /></button> : null}</span>
          ))}
          {editing ? <Button size="sm" variant="outline" data-testid="appr-add" disabled={draft.appr.length >= APPROVERS_MAX} onClick={() => setPick(!pick)}><Plus />Add person</Button> : null}
        </div>
        {editing && lastOne ? <p className="m-0 text-xs text-muted-foreground">This is the last approver, so it cannot be removed. Add someone else first.</p> : null}
        {editing && pick ? (
          <div className="flex flex-col gap-1 rounded-lg border p-2" data-testid="appr-pick">
            <Input type="search" placeholder="Search people" aria-label="Search people" value={pq} onChange={(e) => setPq(e.target.value)} />
            {pickList.map((x) => (
              <button key={x.u} type="button" data-pick={x.u} className="flex min-h-10 items-center justify-between gap-2 rounded-md px-2 text-left text-sm hover:bg-muted" onClick={() => addApprover(x.u)}><span>{x.n}</span><small className="text-xs text-muted-foreground">{x.u === 'owners' ? x.d : canSave(x.u) ? x.d : (x.d ? x.d + ' · ' : '') + 'Needs a rules change to save'}</small><Plus className="size-3.5" /></button>
            ))}
            {!pickList.length ? <div className="px-1 py-2 text-xs text-muted-foreground">{pq.trim() ? 'Nobody matches "' + pq.trim() + '".' : 'Everyone is already an approver.'}</div> : null}
          </div>
        ) : null}
        {unsaveable.length ? <Banner tone="amber" data-testid="appr-rules-note"><Icon name="alert" size={16} /><span>{unsaveable.map(nameOf).join(', ')} can see the approval queue, but the database rules still only let Afnan, Ammar and Mustafa save a decision. This list is enforced on the screens, not in the rules.</span></Banner> : null}
      </Sec>

      {editing ? (
        <Card className="gap-2 p-4" data-testid="rules-save">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex min-w-60 flex-1 flex-col gap-1 text-sm">
              <b><label htmlFor="la-why">Reason for the change*</label></b>
              <span className="text-xs text-muted-foreground">Saved in the Change Log. {changes.length ? changes.length + ' change' + (changes.length === 1 ? '' : 's') + ' not saved yet.' : 'No changes yet.'}</span>
              <Input id="la-why" maxLength={300} placeholder="For example: Ammar set the days to 7, 5 and 7" data-testid="leave-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
              {err ? <div role="alert" data-testid="leave-err" className="text-xs text-destructive">{err}</div> : null}
            </div>
            <div className="flex gap-2"><Button variant="outline" onClick={cancel}>Cancel</Button><Button data-testid="leave-save" disabled={busy} onClick={() => void save()}>Save changes</Button></div>
          </div>
        </Card>
      ) : null}

      <Sec tid="rules-log" title="Change Log" hint="Latest first. Includes absences reversed by an approver.">
        {!logRows.length ? <div className="flex flex-col items-center gap-1 py-4 text-center text-sm"><b>No leave rule has been changed yet</b><span className="text-muted-foreground">Changes show here with who made them and why.</span></div> : null}
        {logRows.map((l) => <div key={l._id} className="flex flex-col border-t py-2 text-sm first:border-t-0"><b>{LABEL[l.policyKey] || l.policyKey}</b><span>{fmtVal(l.policyKey, l.oldValue)} to {fmtVal(l.policyKey, l.newValue)}</span><small className="text-xs text-muted-foreground">{l.changedBy} · {logWhen(l.changedAt)}{l.reason ? ' · ' + l.reason : ''}</small></div>)}
      </Sec>
    </div>
  )
}
