import type { ReactNode } from 'react'
import { factoryStack, deptRows, holdsView, stageRows, stageTotal, tileState } from '@/logic/dashboard.js'
import { Block, NotAvailable, Pill, Empty } from './parts'
import { ChartSlot } from './chart-slot'
import { extWhy } from './chart-consts'
import type { DashModel, Ext } from './types'

// Every chart here draws what the model holds and nothing else. A value the response does not have (or marks unavailable) is the
// honest "Not available yet" card, never a made-up series.
type Cls = { className?: string }

/** A card whose data is missing: same title and place, the empty state inside. */
export function Pending({ title, desc, why, className, prov }: { title: string; desc?: string; why?: string; prov?: string } & Cls) {
  return <Block title={title} desc={desc} prov={prov} className={className}><NotAvailable why={why || 'There is no data source for this yet.'} /></Block>
}

/** Draws `children` (a chart) when `data` is a non-empty array, else the Not available card. */
function Gate({ data, title, desc, prov, className, children, why }: { data: unknown; title: string; desc?: string | ((d: never) => string); prov?: string; className?: string; children: ReactNode; why?: string }) {
  if (!data || (Array.isArray(data) && !data.length)) return <Pending title={title} why={why} className={className} prov={prov} />
  return <Block title={title} desc={typeof desc === 'string' ? desc : undefined} prov={prov} className={className}>{children}</Block>
}

export function FactoryNow({ model, className }: { model: DashModel } & Cls) {
  const a = model.attendance
  if (!a || a.unavailable || !a.people) return <Pending title="Factory now" why="Today's punches could not be read just now." className={className} prov="RTDB today, all branches" />
  const rows = deptRows(a.people)
  const present = rows.reduce((n, r) => n + r.present, 0), total = rows.reduce((n, r) => n + r.total, 0)
  const h = Math.max(160, rows.length * 44 + 70)
  return (
    <Block id="factory-now" title="Factory now" desc={`${present} of ${total} in, by department`} prov="RTDB today, all branches" className={className}>
      <ChartSlot name="FactoryNow" height={h} props={{ data: factoryStack(rows), height: h }} />
    </Block>
  )
}

export function PoStages({ model, className }: { model: DashModel } & Cls) {
  const t = tileState(model.tiles?.poStages)
  if (t.state !== 'ok') return <Pending title="POs by stage" why={t.state === 'unavailable' ? t.why : undefined} className={className} prov="existing PO data" />
  const rows = stageRows(model.tiles?.poStages)
  if (!rows.length) return <Pending title="POs by stage" className={className} prov="existing PO data" />
  return (
    <Block id="po-stages" title="POs by stage" desc={`${stageTotal(rows)} open, where they sit now`} prov="existing PO data" className={className}>
      <ChartSlot name="PoStages" height={250} props={{ rows }} />
    </Block>
  )
}

/** Orders: holds from the response; late orders by due date only when the response has them (today it says why not). */
export function OrdersBlock({ model, ext, className }: { model: DashModel; ext?: Ext } & Cls) {
  const holds = holdsView(model.tiles?.orderHolds)
  const late = tileState(model.tiles?.ordersLate)
  return (
    <Block id="orders" title="Orders late and on hold" desc={holds.state === 'ok' ? `${holds.count} on hold` : undefined} prov="existing order data" className={className}>
      <div className="flex flex-col gap-4">
        {late.state === 'ok' || ext?.ordersDue?.length ? <ChartSlot name="OrdersDue" height={180} props={{ data: ext?.ordersDue || [] }} /> : <div><div className="mb-1.5 text-xs font-medium">Late orders</div><NotAvailable why={late.why} /></div>}
        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs font-medium"><span>On hold</span>{holds.state === 'ok' ? <Pill tone={holds.count ? 'wait' : 'none'}>{holds.count} now</Pill> : null}</div>
          {holds.state !== 'ok' ? <NotAvailable why={holds.why} /> : !holds.latest.length ? <Empty text="Nothing is on hold." /> : (
            <ul className="flex flex-col divide-y" data-testid="holds-latest">{holds.latest.map((h: { order: string; reason: string; expectedDate: string }) => <li key={h.order} className="flex flex-wrap items-center justify-between gap-x-2 py-2 text-sm first:pt-0 last:pb-0"><span className="font-medium">{h.order}</span><span className="text-xs text-muted-foreground">{h.reason || 'No reason given'}{h.expectedDate ? `, expected ${h.expectedDate}` : ''}</span></li>)}</ul>
          )}
        </div>
      </div>
    </Block>
  )
}

export function AttendanceArea({ ext, className }: { ext?: Ext } & Cls) {
  const d = ext?.attendance14
  return (
    <Gate data={d} title="Attendance, last 14 working days" desc="People in against people expected" prov="RTDB attendance/{day}, all branches" className={className} why={extWhy(ext, 'attendance14')}>
      <ChartSlot name="AttendanceArea" height={220} props={{ d }} />
    </Gate>
  )
}

export function LateTrend({ ext, today, className }: { ext?: Ext; today?: number } & Cls) {
  const d = ext?.late14
  return (
    <Gate data={d} title="Late arrivals, last 14 working days" desc={today == null ? 'Hover a day for the department split.' : `${today} late today. Hover a day for the department split.`} prov="function-computed from first punch against shift" className={className} why={extWhy(ext, 'late14')}>
      <ChartSlot name="LateTrend" height={190} props={{ d }} />
    </Gate>
  )
}

export function QcRate({ ext, className, withStats }: { ext?: Ext; withStats?: boolean } & Cls) {
  const q = ext?.qcRate
  return (
    <Gate data={q?.points} title={withStats ? 'Pass rate' : 'QC pass rate'} desc={q ? `Last 14 working days, target ${q.target}%` : undefined} prov="existing QC reports" className={className} why={extWhy(ext, 'qcRate')}>
      {q ? <>
        {withStats ? <div className="mb-3 flex gap-6 text-sm"><div><div className="text-xl font-semibold tabular-nums leading-none">{q.today}%</div><div className="text-xs text-muted-foreground">Today</div></div><div><div className="text-xl font-semibold tabular-nums leading-none">{q.waiting}</div><div className="text-xs text-muted-foreground">Lots waiting</div></div></div> : null}
        <ChartSlot name="QcRate" height={withStats ? 210 : 200} props={{ q, height: withStats ? 210 : 200 }} />
      </> : null}
    </Gate>
  )
}

export function Defects({ ext, className }: { ext?: Ext } & Cls) {
  const d = ext?.defects
  return (
    <Gate data={d} title="Defects by type" desc={d ? `This week, ${d.reduce((a, x) => a + x.n, 0)} found` : undefined} prov="existing QC reports" className={className} why={extWhy(ext, 'defects')}>
      <ChartSlot name="Defects" height={230} props={{ d }} />
    </Gate>
  )
}

export function CutVsPlan({ ext, className }: { ext?: Ext } & Cls) {
  const c = ext?.cutting
  return (
    <Gate data={c?.week} title="Pieces cut against plan" desc="This week" prov="existing cutting lot data" className={className} why={extWhy(ext, 'cutting')}>
      {c ? <>
        <div className="mb-2 text-sm"><span className="text-xl font-semibold tabular-nums">{c.today.cut}</span><span className="text-muted-foreground"> of {c.today.plan} today</span></div>
        <ChartSlot name="CutVsPlan" height={210} props={{ week: c.week }} />
      </> : null}
    </Gate>
  )
}

export function Dispatch({ ext, className }: { ext?: Ext } & Cls) {
  const d = ext?.dispatch
  return (
    <Gate data={d?.byCourier} title="Dispatch queue by courier" desc={d ? `Today, ${d.orders} orders` : undefined} prov="existing gate pass and order data" className={className} why={extWhy(ext, 'dispatch')}>
      <ChartSlot name="Dispatch" height={240} props={{ d: d?.byCourier }} />
    </Gate>
  )
}

export function LateByDue({ ext, className }: { ext?: Ext } & Cls) {
  const d = ext?.lateByDue
  return (
    <Gate data={d} title="Late orders by due date" desc={d ? `${d.reduce((a, x) => a + x.n, 0)} open, oldest on the left` : undefined} prov="existing order data" className={className} why={extWhy(ext, 'lateByDue')}>
      <ChartSlot name="LateByDue" height={220} props={{ d }} />
    </Gate>
  )
}

export function HoldsByReason({ ext, className }: { ext?: Ext } & Cls) {
  const d = ext?.holdsByReason
  const total = (d || []).reduce((a, x) => a + x.n, 0)
  return (
    <Gate data={d} title="Holds by reason" desc={d ? `${total} on hold now` : undefined} prov="existing order hold data" className={className} why={extWhy(ext, 'holdsByReason')}>
      <ChartSlot name="HoldsByReason" height={220} props={{ d, total }} />
    </Gate>
  )
}

export function Flow({ ext, className }: { ext?: Ext } & Cls) {
  const d = ext?.flow
  return (
    <Gate data={d} title="Deliveries in and out" desc="This week, parcels" prov="existing gate pass and store room data" className={className} why={extWhy(ext, 'flow')}>
      <ChartSlot name="Flow" height={220} props={{ d }} />
    </Gate>
  )
}

export function AdSpend({ ext, className }: { ext?: Ext } & Cls) {
  const d = ext?.ads
  return (
    <Gate data={d} title="Ad spend against revenue" desc="Weekly, Rs thousands" prov="existing campaign sheets" className={className} why={extWhy(ext, 'ads')}>
      <ChartSlot name="AdSpend" height={240} props={{ d }} />
    </Gate>
  )
}

export function Creators({ ext, className }: { ext?: Ext } & Cls) {
  const d = ext?.creators
  return (
    <Gate data={d} title="Creators pipeline" desc="From first message to paid" prov="existing creator data" className={className} why={extWhy(ext, 'creators')}>
      <ChartSlot name="Creators" height={210} props={{ d }} />
    </Gate>
  )
}
