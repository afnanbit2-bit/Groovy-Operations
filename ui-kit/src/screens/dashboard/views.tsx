import { ArrowRight, Search } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { courierView, deptRows, hhmm, myDay, tileState } from '@/logic/dashboard.js'
import { AdSpend, AttendanceArea, Creators, CutVsPlan, Defects, Dispatch, FactoryNow, Flow, HoldsByReason, LateByDue, LateTrend, OrdersBlock, Pending, PoStages, QcRate } from './charts'
import { extWhy } from './chart-consts'
import { HrBlock, LeaveToday, NoticesBlock, Requests, RequestsBlock } from './hr'
import { Block, Dot, Empty, Meter, NotAvailable, Pill, Roll, Tile, grid12, useDash } from './parts'
import type { DashModel, Ext, Person, Tone } from './types'

const people = (m: DashModel): Person[] => (m.attendance && !m.attendance.unavailable && m.attendance.people) || []
type V = { model: DashModel }
const ext = (m: DashModel): Ext | undefined => m.ext
const Col = ({ span, children, stretch }: { span: string; children: React.ReactNode; stretch?: boolean }) => <div className={`flex min-w-0 flex-col gap-4 ${span}`} data-stretch={stretch ? '' : undefined}>{children}</div>
const stretchGrid = 'grid min-w-0 gap-4 @3xl:grid-cols-12 @3xl:items-stretch'

function TeamRoll({ model, title, className }: V & { title: string; className?: string }) {
  const p = people(model)
  const dept = model.scope.department || 'Your'
  if (model.attendance?.unavailable) return <Pending title="Team roll" why="Today's punches could not be read just now." className={className} prov="RTDB today, your branch only" />
  return <Block id="team-roll" title="Team roll" desc={`${dept} branch, ${p.length} ${p.length === 1 ? 'person' : 'people'}`} prov="RTDB today, your branch only" className={className}><Roll people={p} title={title} /></Block>
}

function PayrollBlock({ model, who, className }: V & { who: 'owner' | 'ops'; className?: string }) {
  if (!model.payroll) return null
  const t = tileState(model.payroll)
  return <Block id="payroll" title="Payroll countdown" desc={who === 'ops' ? 'January cycle, you prepare and clear it' : 'January cycle'} prov="payroll totals, only for people who already have this access" className={className}>{t.state === 'ok' ? <Empty text="Payroll totals are not drawn in this phase." /> : <NotAvailable why={t.state === 'unavailable' && model.payroll.why ? t.why : 'Payroll amounts are not read yet.'} />}</Block>
}

/** The money blocks a role grants on any view (the HR Approver alone, a payroll role on a staff or head scope): drawn under the view, never instead of it. The owner and ops views carry their own. */
export function MoneyExtra({ model }: V) {
  if (!model.loans && !model.payroll) return null
  const e = ext(model)
  return (
    <div className="grid min-w-0 gap-4 @3xl:grid-cols-2" data-testid="money-extra">
      {model.loans ? <RequestsBlock model={model} ext={e} types={['advances', 'loans', 'loanRequests']} title="Loans and advances" desc="Waiting for a decision, the whole company" /> : null}
      <PayrollBlock model={model} who="owner" />
    </div>
  )
}

function CourierBlock({ model, className }: V & { className?: string }) {
  const c = courierView(model.tiles?.courier)
  if (c.state !== 'ok') return <Pending title="Courier" why={c.why} className={className} prov="existing courier reports" />
  return (
    <Block id="courier" title="Courier" desc={c.date ? `Latest report, ${c.date}` : 'Latest report'} prov="existing courier reports" className={className}>
      <div className="grid grid-cols-2 gap-2">
        <Tile label="Dispatched" value={c.dispatched == null ? '—' : c.dispatched} sub="Shipments in the report" />
        <Tile label="Return rate" value={c.returnRatePct == null ? '—' : c.returnRatePct + '%'} sub={c.returnRatePct == null ? 'No returns recorded that day' : 'Of that day'} tone={c.returnRatePct != null && c.returnRatePct > 10 ? 'bad' : 'none'} />
      </div>
      {c.missed ? <div className="mt-3 flex items-center gap-2 text-sm"><Dot tone="wait" />No courier report for {c.missedDate || 'yesterday'} yet.</div> : null}
    </Block>
  )
}

function QcTile({ model, ext: e, className }: V & { ext?: Ext; className?: string }) {
  if (e?.qcRate) return <QcRate ext={e} className={className} />
  const t = tileState(model.tiles?.qc)
  return <Pending title="QC pass rate" why={extWhy(e, 'qcRate') || (t.state === 'unavailable' ? t.why : undefined)} className={className} prov="existing QC reports" />
}

/* ---------------- OWNER ---------------- */
export function OwnerView({ model }: V) {
  const e = ext(model)
  return (
    <>
      <div className={stretchGrid}>
        <Col span="@3xl:col-span-7"><RequestsBlock model={model} ext={e} title="Needs your decision" desc="Approve or decline. Newest first inside each type." className="flex-1" /></Col>
        <Col span="@3xl:col-span-5"><PayrollBlock model={model} who="owner" /><FactoryNow model={model} /><AttendanceArea ext={e} className="flex-1" /></Col>
      </div>
      <div className={stretchGrid}><PoStages model={model} className="@3xl:col-span-6" /><OrdersBlock model={model} ext={e} className="@3xl:col-span-6" /></div>
      <div className={grid12}><QcTile model={model} ext={e} className="@3xl:col-span-6" /><CourierBlock model={model} className="@3xl:col-span-6" /></div>
      <HrBlock model={model} ext={e} parts={['late', 'leave', 'hiring', 'notices']} />
    </>
  )
}

/* ---------------- OPERATIONS MANAGER ---------------- */
function DeptStrip({ model }: V) {
  const a = model.attendance
  if (!a || a.unavailable) return <NotAvailable why="Today's punches could not be read just now." />
  const rows = deptRows(people(model))
  if (!rows.length) return <Empty text="Nobody to show." />
  return (
    <div className="grid grid-cols-2 gap-2 @xl:grid-cols-5" data-testid="dept-strip">
      {rows.map((d: ReturnType<typeof deptRows>[number]) => {
        const full = d.present >= d.total
        return (
          <div key={d.name} className="min-w-0 rounded-xl bg-card p-3 ring-1 ring-foreground/10" data-dept={d.name}>
            <div className="flex items-center justify-between gap-1"><span className="line-clamp-2 text-sm font-medium leading-tight">{d.name}</span><Dot tone={d.late ? 'bad' : full ? 'ok' : 'wait'} /></div>
            <div className="mt-1.5 text-xl font-semibold tabular-nums leading-none">{d.present}<span className="text-sm font-normal text-muted-foreground"> / {d.total}</span></div>
            <Meter value={d.present} max={d.total} tone={full ? 'ok' : 'none'} className="mt-2" label={`${d.name}: ${d.present} of ${d.total} in`} />
            <div className="mt-1.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">{d.late == null ? <span>Late: not available yet</span> : <span className={d.late ? 'text-destructive-soft-foreground' : ''}>{d.late} late</span>}</div>
          </div>
        )
      })}
    </div>
  )
}
export function OpsView({ model }: V) {
  const e = ext(model)
  const a = model.attendance
  const rows = deptRows(people(model))
  const present = rows.reduce((n: number, r: { present: number }) => n + r.present, 0), total = rows.reduce((n: number, r: { total: number }) => n + r.total, 0)
  return (
    <>
      <Block id="floor" title="Today across the floor" desc={a && !a.unavailable ? `${present} of ${total} in. Each card is in against expected.` : undefined} prov="via dash-summary, all branches (RTDB today + HRM)"><DeptStrip model={model} /></Block>
      <div className={stretchGrid}>
        <Col span="@3xl:col-span-7">
          <RequestsBlock model={model} ext={e} types={['leave', 'attendance', 'shift', 'advances', 'loans', 'loanRequests']} title="Approvals you own" desc="Loans and advances can be approved or edited by you" />
          <Block id="hiring" title="Open hiring" desc="All departments" prov="via dash-summary, all branches (RTDB today + HRM)" className="flex-1"><Requests model={model} ext={e} types={['hiring']} /></Block>
        </Col>
        <Col span="@3xl:col-span-5"><LateTrend ext={e} today={typeof a?.late === 'number' ? a.late : undefined} /><PayrollBlock model={model} who="ops" className="flex-1" /></Col>
      </div>
      <div className={grid12}><OrdersBlock model={model} ext={e} className="@3xl:col-span-5" /><QcTile model={model} ext={e} className="@3xl:col-span-7" /></div>
      <div className={grid12}>
        <PoStages model={model} className="@3xl:col-span-6" /><CourierBlock model={model} className="@3xl:col-span-6" />
      </div>
      <div className={grid12}>
        <Block className="@3xl:col-span-6" title="On leave today" desc="All departments" prov="via dash-summary, all branches (RTDB today + HRM)"><LeaveToday ext={e} /></Block>
        <NoticesBlock model={model} className="@3xl:col-span-6" />
      </div>
    </>
  )
}

/* ---------------- QC HEAD ---------------- */
export function QcView({ model }: V) {
  const e = ext(model)
  const lots = e?.qcLots
  const { onAction } = useDash()
  return (
    <>
      <div className={grid12}>
        <QcRate ext={e} withStats className="@3xl:col-span-7" /><Defects ext={e} className="@3xl:col-span-5" />
      </div>
      <div className={grid12}>
        {lots ? (
          <Block className="@3xl:col-span-7" title="Lots waiting for a decision" desc="Pass, send back for rework, or hold" prov="existing QC lot data">
            {!lots.length ? <Empty text="All lots have a decision." /> : <ul className="flex flex-col divide-y">{lots.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1 basis-40"><div className="text-sm font-medium">{l.id}<span className="ms-2 text-xs font-normal text-muted-foreground">{l.qty} pieces</span></div><div className="truncate text-sm text-muted-foreground">{l.style}</div><div className="text-xs text-muted-foreground">Waiting {l.wait.toLowerCase()}</div></div>
                <div className="flex gap-2">{['Pass', 'Rework', 'Hold'].map((x, i) => <Button key={x} size="sm" variant={i ? 'outline' : 'default'} onClick={() => onAction({ kind: 'review', what: 'qc-lot:' + l.id + ':' + x.toLowerCase() })}>{x}</Button>)}</div>
              </li>))}</ul>}
          </Block>
        ) : <Pending title="Lots waiting for a decision" desc="Pass, send back for rework, or hold" why={extWhy(e, 'qcLots')} className="@3xl:col-span-7" prov="existing QC lot data" />}
        <TeamRoll model={model} title="QC team" className="@3xl:col-span-5" />
      </div>
      <HrBlock model={model} ext={e} title="Your branch, HR activity" />
    </>
  )
}

/* ---------------- CUTTING LEAD ---------------- */
export function CuttingView({ model }: V) {
  const e = ext(model)
  const lots = e?.cutting?.lots
  return (
    <>
      <div className={grid12}>
        <CutVsPlan ext={e} className="@3xl:col-span-8" />
        {lots ? (
          <Block className="@3xl:col-span-4" title="Lots on the table" desc="Cut so far against plan" prov="existing cutting lot data">
            <ul className="flex flex-col gap-4">{lots.map((l) => {
              const tone: Tone = l.state === 'Done' ? 'ok' : l.state === 'Waiting on fabric' ? 'wait' : 'none'
              return <li key={l.id}><div className="flex items-center justify-between gap-2 text-sm"><span className="truncate font-medium">{l.id}<span className="ms-2 text-xs font-normal text-muted-foreground">{l.style}</span></span><span className="shrink-0 text-xs tabular-nums text-muted-foreground">{l.done}/{l.plan}</span></div><Meter value={l.done} max={l.plan} tone={tone} className="mt-1.5" label={`${l.id}: ${l.done} of ${l.plan}`} /><div className="mt-1 text-xs text-muted-foreground">{l.state}</div></li>
            })}</ul>
          </Block>
        ) : <Pending title="Lots on the table" desc="Cut so far against plan" why={extWhy(e, 'cutting')} className="@3xl:col-span-4" prov="existing cutting lot data" />}
      </div>
      <div className={grid12}><TeamRoll model={model} title="Cutting team" className="@3xl:col-span-5" /><div className="min-w-0 @3xl:col-span-7"><HrBlock model={model} ext={e} parts={['waiting', 'leave', 'notices']} title="Requests to forward" /></div></div>
    </>
  )
}

/* ---------------- FULFILMENT LEAD ---------------- */
export function FulfilView({ model }: V) {
  const e = ext(model)
  const perf = e?.courierPerf
  const lateOrders = e?.lateOrders
  return (
    <>
      <div className={grid12}>
        <Dispatch ext={e} className="@3xl:col-span-7" />
        {perf ? (
          <Block className="@3xl:col-span-5" title="Courier performance" desc="Last 30 days, delivered and returned" prov="existing courier reports">
            <ul className="flex flex-col gap-4">{perf.map((p) => <li key={p.c}><div className="flex items-center justify-between text-sm"><span className="font-medium">{p.c}</span><span className="text-xs tabular-nums text-muted-foreground">{p.del}% delivered, {p.ret}% returned</span></div><Meter value={p.del} tone={p.ret > 10 ? 'bad' : 'ok'} className="mt-1.5" label={`${p.c}: ${p.del}% delivered`} /></li>)}</ul>
          </Block>
        ) : <Pending title="Courier performance" desc="Last 30 days, delivered and returned" why={extWhy(e, 'courierPerf')} className="@3xl:col-span-5" prov="existing courier reports" />}
      </div>
      <div className={grid12}>
        {lateOrders ? (
          <Block className="@3xl:col-span-8" title="Late orders" desc="Needs your look, oldest first" prov="existing order data">
            <ul className="flex flex-col divide-y">{lateOrders.map((r) => (
              <li key={r.o} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2.5 text-sm first:pt-0 last:pb-0">
                <div className="min-w-0"><div className="font-medium">{r.o}</div><div className="text-xs text-muted-foreground">{r.c}, {r.st}</div></div>
                <div className="flex flex-wrap items-center gap-2"><span className="whitespace-nowrap text-xs text-muted-foreground">Due {r.due}</span><Pill tone={r.tone} className="h-auto min-h-5 whitespace-normal py-0.5 text-start">{r.why}</Pill></div>
              </li>))}</ul>
          </Block>
        ) : <Pending title="Late orders" desc="Needs your look, oldest first" why={extWhy(e, 'lateOrders')} className="@3xl:col-span-8" prov="existing order data" />}
        <TeamRoll model={model} title="Fulfilment team" className="@3xl:col-span-4" />
      </div>
      <HrBlock model={model} ext={e} parts={['waiting', 'leave', 'notices']} title="Requests to forward" />
    </>
  )
}

/* ---------------- SUPPORT LEAD ---------------- */
export function SupportView({ model }: V) {
  const e = ext(model)
  const { onAction } = useDash()
  return (
    <>
      <Block id="lookup" title="Order lookup" desc="Look up any order by its number" prov="existing order data, open to everyone signed in">
        <Button onClick={() => onAction({ kind: 'open', page: 'order-lookup' })}><Search aria-hidden />Open Order Lookup<ArrowRight aria-hidden /></Button>
      </Block>
      <div className={grid12}><LateByDue ext={e} className="@3xl:col-span-7" /><HoldsByReason ext={e} className="@3xl:col-span-5" /></div>
      <div className={grid12}><TeamRoll model={model} title="Support team" className="@3xl:col-span-5" /><div className="min-w-0 @3xl:col-span-7"><HrBlock model={model} ext={e} parts={['waiting', 'leave', 'notices']} title="Requests to forward" /></div></div>
    </>
  )
}

/* ---------------- STORE ---------------- */
export function StoreView({ model }: V) {
  const e = ext(model)
  const stock = e?.stock
  const out = (stock || []).filter((s) => s.tone === 'bad').length
  return (
    <>
      {stock ? (
        <Block id="stock" title="Stock alerts" desc="Out in red, running low in yellow" prov="Trade Unleashed stock and existing store room counts" action={out ? <Pill tone="bad">{out} out</Pill> : undefined}>
          <div className="grid gap-x-8 gap-y-4 @xl:grid-cols-2">{stock.map((s) => <div key={s.n} className="min-w-0"><div className="flex items-center justify-between gap-2 text-sm"><span className="flex min-w-0 items-center gap-2"><Dot tone={s.tone} /><span className="truncate font-medium">{s.n}</span></span><span className="shrink-0 text-xs tabular-nums text-muted-foreground">{s.left} {s.u}</span></div><Meter value={s.left} max={s.of} tone={s.tone} className="mt-1.5" label={`${s.n}: ${s.left} ${s.u}`} /></div>)}</div>
        </Block>
      ) : <Pending title="Stock alerts" desc="Out in red, running low in yellow" why={extWhy(e, 'stock')} prov="Trade Unleashed stock and existing store room counts" />}
      <div className={grid12}>
        <Flow ext={e} className="@3xl:col-span-7" />
        <Col span="@3xl:col-span-5">
          {e?.bstock ? <Block title="B-stock" desc="Seconds on the shelf" prov="existing B-stock data, open to everyone signed in"><div className="flex items-end gap-6"><div><div className="text-3xl font-semibold tabular-nums leading-none">{e.bstock.pieces}</div><div className="mt-1 text-xs text-muted-foreground">pieces, {e.bstock.styles} styles</div></div><div><div className="text-3xl font-semibold tabular-nums leading-none">{e.bstock.relist}</div><div className="mt-1 text-xs text-muted-foreground">to relist this week</div></div></div></Block> : <Pending title="B-stock" desc="Seconds on the shelf" prov="existing B-stock data, open to everyone signed in" />}
          <TeamRoll model={model} title="Store team" />
        </Col>
      </div>
      <HrBlock model={model} ext={e} parts={['waiting', 'late', 'leave', 'notices']} title="Your branch, HR activity" />
    </>
  )
}

/* ---------------- SALES AND MARKETING ---------------- */
export function SalesView({ model }: V) {
  const e = ext(model)
  const pr = e?.paidPr
  const p = people(model)
  return (
    <>
      <div className={grid12}>
        <AdSpend ext={e} className="@3xl:col-span-8" />
        {pr ? <Block className="@3xl:col-span-4" title="Paid PR" desc={`${pr.length} in motion`} prov="existing marketing data"><ul className="flex flex-col divide-y">{pr.map((x) => <li key={x.h} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm first:pt-0 last:pb-0"><span className="font-medium">{x.h}</span><Pill tone={x.tone}>{x.st}</Pill></li>)}</ul></Block> : <Pending title="Paid PR" className="@3xl:col-span-4" prov="existing marketing data" />}
      </div>
      <div className={grid12}>
        <Creators ext={e} className="@3xl:col-span-7" />
        {p.length ? <TeamRoll model={model} title="Sales, Marketing and Product team" className="@3xl:col-span-5" /> : <Pending title="Team roll" why="Your team is not part of a self-only view." className="@3xl:col-span-5" prov="RTDB today, this team only" />}
      </div>
      <HrBlock model={model} ext={e} parts={['leave', 'notices']} title="Your team, HR activity" />
    </>
  )
}

/* ---------------- shared self blocks ---------------- */
function DayBar({ shift }: { shift: NonNullable<Ext['shift']> }) {
  const a = 7 * 60, b = 20 * 60, pos = (m: number) => `${((m - a) / (b - a)) * 100}%`
  const toM = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
  const s0 = toM(shift.start), s1 = toM(shift.end)
  const segs: { from: number; to: number }[] = []
  shift.punches.forEach((p, i) => { if (p.k === 'in') segs.push({ from: p.m, to: shift.punches[i + 1]?.m ?? shift.nowM }) })
  return (
    <div>
      <div className="relative h-10 rounded-md bg-muted/60" role="img" aria-label={`Shift ${shift.start} to ${shift.end}. Punches ${shift.punches.map((p) => `${p.k} ${p.t}`).join(', ')}`}>
        <div className="absolute inset-y-0 rounded-md border border-dashed border-foreground/25" style={{ left: pos(s0), width: `${((s1 - s0) / (b - a)) * 100}%` }} />
        {segs.map((s, i) => <div key={i} className="absolute inset-y-2 rounded bg-success" style={{ left: pos(s.from), width: `calc(${pos(s.to)} - ${pos(s.from)})` }} />)}
        <div className="absolute inset-y-0 w-px bg-foreground" style={{ left: pos(shift.nowM) }} />
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-muted-foreground"><span>07:00</span><span>{shift.start} shift starts</span><span>{shift.end} ends</span><span className="max-sm:hidden">20:00</span></div>
    </div>
  )
}
function MyPunches({ model, title = 'My punches today' }: V & { title?: string }) {
  const d = myDay(model)
  const shift = ext(model)?.shift
  return (
    <Block id="my-punches" title={title} desc={shift ? `Shift ${shift.start} to ${shift.end}` : undefined} prov="RTDB today, own punches only" action={d.state === 'unavailable' ? undefined : <Pill tone={d.tone as Tone}>{d.headline}</Pill>}>
      {d.state === 'unavailable' ? <NotAvailable why={d.sub} /> : <>
        {shift ? <DayBar shift={shift} /> : null}
        <ul className="mt-4 grid grid-cols-2 gap-2 text-sm">
          <li className="rounded-lg border p-2"><div className="text-xs text-muted-foreground">First in</div><div className="font-semibold tabular-nums">{hhmm(model.attendance?.mine?.firstIn) || '—'}</div></li>
          <li className="rounded-lg border p-2"><div className="text-xs text-muted-foreground">Last punch</div><div className="font-semibold tabular-nums">{hhmm(model.attendance?.mine?.lastPunch) || '—'}</div></li>
        </ul>
        <div className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"><Dot tone={d.tone as Tone} />{d.sub}</div>
      </>}
    </Block>
  )
}
function LeaveBalance({ model, compact }: V & { compact?: boolean }) {
  const rows = ext(model)?.leave
  if (!rows) return <Pending title="My leave balance" desc="Days left this year" prov="own record only" />
  return <Block id="leave-balance" title="My leave balance" desc="Days left this year" prov="own record only"><ul className="flex flex-col gap-3">{(compact ? rows.slice(0, 1) : rows).map((r) => <li key={r.l}><div className="flex items-baseline justify-between text-sm"><span>{r.l}</span><span className="tabular-nums"><b className="text-base">{r.left}</b><span className="text-muted-foreground"> of {r.of}</span></span></div><Meter value={r.left} max={r.of} className="mt-1" label={`${r.l}: ${r.left} of ${r.of}`} /></li>)}</ul></Block>
}
function Stepper({ steps }: { steps: NonNullable<Ext['myRequests']>[number]['steps'] }) {
  return (
    <ol className="flex flex-col gap-0">{steps.map((s, i) => (
      <li key={s.l} className="relative flex gap-3 pb-3 last:pb-0">
        {i < steps.length - 1 ? <span aria-hidden className={`absolute start-[9px] top-5 h-[calc(100%-12px)] w-px ${s.s === 'done' ? 'bg-success' : 'bg-border'}`} /> : null}
        <span aria-hidden className={`z-10 mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border text-[10px] ${s.s === 'done' ? 'border-success bg-success text-success-foreground' : s.s === 'now' ? 'border-warning bg-warning-soft' : 'bg-card'}`}>{s.s === 'done' ? '✓' : s.s === 'now' ? <span className="size-1.5 rounded-full bg-warning" /> : null}</span>
        <div className="min-w-0 text-sm"><span className={s.s === 'todo' ? 'text-muted-foreground' : s.s === 'now' ? 'font-medium' : ''}>{s.l}</span>{s.who ? <span className="ms-2 text-xs text-muted-foreground">{s.who}</span> : null}</div>
      </li>
    ))}</ol>
  )
}
function MyRequests({ model, title = 'My requests' }: V & { title?: string }) {
  const mine = ext(model)?.myRequests
  if (mine) return (
    <Block id="my-requests" title={title} desc="Where each one is now" prov="own requests only">
      <div className="flex flex-col gap-5">{mine.map((r) => <div key={r.title}><div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm font-medium">{r.title}<Pill tone={r.state === 'approved' ? 'ok' : r.state === 'declined' ? 'bad' : 'wait'}>{r.state === 'approved' ? 'Approved' : r.state === 'declined' ? 'Declined' : 'Waiting'}</Pill></div><Stepper steps={r.steps} /></div>)}</div>
    </Block>
  )
  return (
    <Block id="my-requests" title={title} desc="Waiting on a decision" prov="own requests only"><Requests model={model} types={['leave', 'attendance', 'shift']} /></Block>
  )
}
function MyWork({ model }: V) {
  const w = ext(model)?.work
  if (!w) return <Pending title="My work today" desc="Lots assigned to you" prov="existing lot assignments, own only" />
  return <Block id="my-work" title="My work today" desc="Lots assigned to you" prov="existing lot assignments, own only"><ul className="flex flex-col gap-4">{w.map((x) => <li key={x.l}><div className="flex items-center justify-between gap-2 text-sm"><span className="font-medium">{x.l}</span><span className="text-xs tabular-nums text-muted-foreground">{x.done} of {x.of} checked</span></div><Meter value={x.done} max={x.of} tone={x.done === x.of ? 'ok' : 'none'} className="mt-1.5" label={`${x.l}: ${x.done} of ${x.of}`} /></li>)}</ul></Block>
}

/* ---------------- DESIGNER ---------------- */
const COLS = ['To do', 'Doing', 'In review', 'Approved']
export function DesignView({ model }: V) {
  const e = ext(model)
  const { onAction } = useDash()
  return (
    <>
      {e?.cards ? (
        <div className="grid min-w-0 gap-3 @xl:grid-cols-2 @4xl:grid-cols-4" data-testid="board">
          {COLS.map((c, ci) => (
            <div key={c} className="min-w-0 rounded-xl bg-muted/50 p-2.5 ring-1 ring-foreground/5">
              <div className="mb-2 flex items-center justify-between px-1 text-sm font-medium">{c}<Badge variant="secondary">{e.cards!.filter((x) => x.col === ci).length}</Badge></div>
              <ul className="flex flex-col gap-2">{e.cards!.filter((x) => x.col === ci).map((x) => (
                <li key={x.id} className="rounded-lg bg-card p-3 text-sm ring-1 ring-foreground/10"><div className="font-medium">{x.t}</div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><Pill tone={x.tone}>{x.due}</Pill>{ci < 3 ? <Button size="xs" variant="ghost" onClick={() => onAction({ kind: 'move', id: x.id })}>Move on<ArrowRight aria-hidden /></Button> : null}</div></li>
              ))}</ul>
            </div>
          ))}
        </div>
      ) : <Pending title="My cards" desc="To do, doing, in review, approved" prov="existing design cards" />}
      <div className={grid12}>
        {e?.dueWeek ? <Block className="@3xl:col-span-7" title="Due dates this week" desc="Cards by day" prov="existing design cards"><div className="grid grid-cols-2 gap-2 @xl:grid-cols-4">{e.dueWeek.map((d) => <div key={d.d} className="min-w-0 rounded-lg border p-2"><div className="text-xs text-muted-foreground">{d.d}</div><div className="mt-1 text-2xl font-semibold tabular-nums">{d.n}</div><div className="truncate text-[11px] text-muted-foreground">{d.note}</div></div>)}</div></Block> : <Pending title="Due dates this week" className="@3xl:col-span-7" prov="existing design cards" />}
        <div className="min-w-0 @3xl:col-span-5"><MyDay model={model} /></div>
      </div>
    </>
  )
}
function MyDay({ model }: V) {
  const d = myDay(model)
  const lv = ext(model)?.leave?.[0]
  return (
    <Block id="my-day" title="My day" desc={`${model.me?.name || 'You'}, own record only`} prov="own record only">
      <div className="grid grid-cols-3 gap-2">
        <Tile label="Today" value={d.state === 'unavailable' ? '—' : d.state === 'notIn' ? 'Not in' : hhmm(model.attendance?.mine?.firstIn) || '—'} sub={d.state === 'unavailable' ? 'Not available yet' : d.state === 'notIn' ? 'No punch yet' : 'First in'} tone={d.tone as Tone} />
        <Tile label="Last punch" value={hhmm(model.attendance?.mine?.lastPunch) || '—'} />
        <Tile label="Leave" value={lv ? lv.left : '—'} sub={lv ? 'annual days' : 'Not available yet'} />
      </div>
    </Block>
  )
}

/* ---------------- STAFF: MY DAY ---------------- */
export function StaffView({ model }: V) {
  return (
    <div className={grid12}>
      <Col span="@3xl:col-span-7"><MyPunches model={model} /><MyWork model={model} /></Col>
      <Col span="@3xl:col-span-5"><LeaveBalance model={model} /><MyRequests model={model} /><NoticesBlock model={model} /></Col>
    </div>
  )
}

/* ---------------- HELPER ---------------- */
export function HelperView({ model }: V) {
  const { onAction } = useDash()
  const d = myDay(model)
  const tasks = ext(model)?.tasks
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-2xl flex-col gap-4">
      <div className="rounded-xl bg-card p-5 ring-1 ring-foreground/10" data-testid="helper-hero">
        <div className="flex flex-wrap items-center justify-between gap-2"><Pill tone={d.tone as Tone}>{d.state === 'in' ? 'You are in' : d.state === 'out' ? 'You are out' : d.state === 'notIn' ? 'Not in yet' : 'Not available yet'}</Pill><span className="text-xs text-muted-foreground">Own record only</span></div>
        <div className="mt-3 text-3xl font-semibold tabular-nums">{d.headline}</div>
        <div className="mt-1 text-muted-foreground">{ext(model)?.shift ? `Your shift is ${ext(model)!.shift!.start} to ${ext(model)!.shift!.end}. ` : ''}{d.sub}</div>
        {ext(model)?.shift ? <div className="mt-4"><DayBar shift={ext(model)!.shift!} /></div> : null}
      </div>
      {tasks ? (
        <Block id="tasks" title="My tasks today" desc="Tap to tick off" prov="existing lot assignments, own only">
          <ul className="flex flex-col gap-2">{tasks.map((t) => <li key={t.k}><label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border p-3 text-base"><input type="checkbox" className="size-5 accent-[var(--brand)]" checked={t.done} onChange={(ev) => onAction({ kind: 'tick', id: t.k, done: ev.target.checked })} /><span className={t.done ? 'text-muted-foreground line-through' : ''}>{t.l}</span></label></li>)}</ul>
        </Block>
      ) : <Pending title="My tasks today" desc="Tap to tick off" prov="existing lot assignments, own only" />}
      <div className="grid min-w-0 items-start gap-4 @xl:grid-cols-2"><LeaveBalance model={model} compact /><MyRequests model={model} title="My request" /></div>
      <NoticesBlock model={model} />
    </div>
  )
}

/* ---------------- any other head or lead ---------------- */
export function TeamView({ model }: V) {
  const e = ext(model)
  return (
    <>
      <div className={grid12}><TeamRoll model={model} title="Team" className="@3xl:col-span-5" /><div className="min-w-0 @3xl:col-span-7"><HrBlock model={model} ext={e} parts={['waiting', 'late', 'leave', 'notices']} title="Your branch, HR activity" /></div></div>
    </>
  )
}
