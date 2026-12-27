import type { ReactNode } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Label, Line, LineChart, Pie, PieChart, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { factoryStack, deptRows, holdsView, stageRows, stageTotal, tileState } from '@/logic/dashboard.js'
import { Block, CH, NotAvailable, Pill, Empty, axis } from './parts'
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

const stackCfg = { ontime: { label: 'On time', color: 'var(--chart-1)' }, late: { label: 'Late', color: 'var(--destructive)' }, notyet: { label: 'Not in yet', color: 'var(--warning)' } } satisfies ChartConfig
export function FactoryNow({ model, className }: { model: DashModel } & Cls) {
  const a = model.attendance
  if (!a || a.unavailable || !a.people) return <Pending title="Factory now" why="Today's punches could not be read just now." className={className} prov="RTDB today, all branches" />
  const rows = deptRows(a.people)
  const present = rows.reduce((n, r) => n + r.present, 0), total = rows.reduce((n, r) => n + r.total, 0)
  const h = Math.max(160, rows.length * 44 + 70)
  return (
    <Block id="factory-now" title="Factory now" desc={`${present} of ${total} in, by department`} prov="RTDB today, all branches" className={className}>
      <ChartContainer config={stackCfg} className={CH} style={{ height: h }}>
        <BarChart data={factoryStack(rows)} layout="vertical" margin={{ left: 0, right: 8 }}>
          <CartesianGrid horizontal={false} /><XAxis type="number" hide /><YAxis type="category" dataKey="name" width={112} {...axis} />
          <ChartTooltip cursor={false} content={<ChartTooltipContent />} /><ChartLegend content={<ChartLegendContent />} />
          <Bar dataKey="ontime" stackId="a" fill="var(--color-ontime)" /><Bar dataKey="late" stackId="a" fill="var(--color-late)" /><Bar dataKey="notyet" stackId="a" fill="var(--color-notyet)" radius={[0, 3, 3, 0]} />
        </BarChart>
      </ChartContainer>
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
      <ChartContainer config={{ n: { label: 'POs', color: 'var(--brand)' } }} className={CH} style={{ height: 250 }}>
        <BarChart data={rows} layout="vertical" margin={{ right: 24 }}><CartesianGrid horizontal={false} /><XAxis type="number" hide /><YAxis type="category" dataKey="s" width={128} {...axis} />
          <ChartTooltip cursor={false} content={<ChartTooltipContent />} /><Bar dataKey="n" fill="var(--color-n)" radius={4} label={{ position: 'right', fontSize: 11, fill: 'var(--muted-foreground)' }} />
        </BarChart>
      </ChartContainer>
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
        {late.state === 'ok' || ext?.ordersDue?.length ? <ChartContainer config={{ n: { label: 'Orders' } }} className={CH} style={{ height: 180 }}>
          <BarChart data={ext?.ordersDue || []}><CartesianGrid vertical={false} /><XAxis dataKey="d" {...axis} interval={0} tick={{ fontSize: 11 }} /><ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel />} />
            <Bar dataKey="n" radius={4}>{(ext?.ordersDue || []).map((x) => <Cell key={x.d} fill={x.late ? 'var(--destructive)' : 'var(--warning)'} />)}</Bar></BarChart>
        </ChartContainer> : <div><div className="mb-1.5 text-xs font-medium">Late orders</div><NotAvailable why={late.why} /></div>}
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

const attCfg = { in: { label: 'In', color: 'var(--brand)' }, exp: { label: 'Expected', color: 'var(--muted-foreground)' } } satisfies ChartConfig
export function AttendanceArea({ ext, className }: { ext?: Ext } & Cls) {
  const d = ext?.attendance14
  return (
    <Gate data={d} title="Attendance, last 14 working days" desc="People in against people expected" prov="RTDB attendance/{day}, all branches" className={className}>
      <ChartContainer config={attCfg} className={CH} style={{ height: 220 }}>
        <AreaChart data={d}><CartesianGrid vertical={false} /><XAxis dataKey="d" {...axis} interval="preserveStartEnd" minTickGap={24} /><YAxis hide domain={['dataMin - 4', 'dataMax + 4']} />
          <ChartTooltip content={<ChartTooltipContent indicator="dot" />} /><ChartLegend content={<ChartLegendContent />} />
          <Area dataKey="exp" type="monotone" fill="var(--color-exp)" fillOpacity={0.1} stroke="var(--color-exp)" strokeDasharray="4 4" />
          <Area dataKey="in" type="monotone" fill="var(--color-in)" fillOpacity={0.3} stroke="var(--color-in)" />
        </AreaChart>
      </ChartContainer>
    </Gate>
  )
}

export function LateTrend({ ext, today, className }: { ext?: Ext; today?: number } & Cls) {
  const d = ext?.late14
  return (
    <Gate data={d} title="Late arrivals, last 14 days" desc={today == null ? 'Hover a day for the department split.' : `${today} late today. Hover a day for the department split.`} prov="function-computed from first punch against shift" className={className}>
      <ChartContainer config={{ total: { label: 'Late', color: 'var(--destructive)' } }} className={CH} style={{ height: 190 }}>
        <LineChart data={d} margin={{ left: 4, right: 8, top: 8 }}><CartesianGrid vertical={false} /><XAxis dataKey="d" {...axis} interval="preserveStartEnd" minTickGap={24} /><YAxis width={24} {...axis} allowDecimals={false} domain={[0, 'dataMax + 2']} />
          <ChartTooltip content={({ active, payload }) => {
            if (!active || !payload?.length) return null
            const p = payload[0].payload as NonNullable<Ext['late14']>[number]
            const rows = Object.entries(p.split || {}).filter(([, n]) => n)
            return <div className="grid min-w-36 gap-1 rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-xl"><div className="font-medium">{p.d}, {p.total} late</div>{rows.map(([l, n]) => <div key={l} className="flex justify-between gap-4 text-muted-foreground"><span>{l}</span><b className="font-medium tabular-nums text-foreground">{n}</b></div>)}</div>
          }} />
          <Line dataKey="total" type="monotone" stroke="var(--color-total)" strokeWidth={2} dot={{ r: 2.5, fill: 'var(--color-total)' }} activeDot={{ r: 4 }} /></LineChart>
      </ChartContainer>
    </Gate>
  )
}

export function QcRate({ ext, className, withStats }: { ext?: Ext; withStats?: boolean } & Cls) {
  const q = ext?.qcRate
  return (
    <Gate data={q?.points} title={withStats ? 'Pass rate' : 'QC pass rate'} desc={q ? `Last 14 working days, target ${q.target}%` : undefined} prov="existing QC reports" className={className}>
      {q ? <>
        {withStats ? <div className="mb-3 flex gap-6 text-sm"><div><div className="text-xl font-semibold tabular-nums leading-none">{q.today}%</div><div className="text-xs text-muted-foreground">Today</div></div><div><div className="text-xl font-semibold tabular-nums leading-none">{q.waiting}</div><div className="text-xs text-muted-foreground">Lots waiting</div></div></div> : null}
        <ChartContainer config={{ rate: { label: 'Pass rate %', color: 'var(--brand)' } }} className={CH} style={{ height: withStats ? 210 : 200 }}>
          <LineChart data={q.points}><CartesianGrid vertical={false} /><XAxis dataKey="d" {...axis} interval="preserveStartEnd" minTickGap={24} /><YAxis hide domain={['dataMin - 1', 'dataMax + 1']} /><ChartTooltip content={<ChartTooltipContent />} />
            <ReferenceLine y={q.target} stroke="var(--muted-foreground)" strokeDasharray="4 4"><Label value="Target" position="insideTopRight" fontSize={11} fill="var(--muted-foreground)" /></ReferenceLine>
            <Line dataKey="rate" type="monotone" stroke="var(--color-rate)" strokeWidth={2} dot={false} /></LineChart>
        </ChartContainer>
      </> : null}
    </Gate>
  )
}

export function Defects({ ext, className }: { ext?: Ext } & Cls) {
  const d = ext?.defects
  return (
    <Gate data={d} title="Defects by type" desc={d ? `This week, ${d.reduce((a, x) => a + x.n, 0)} found` : undefined} prov="existing QC reports" className={className}>
      <ChartContainer config={{ n: { label: 'Defects', color: 'var(--chart-3)' } }} className={CH} style={{ height: 230 }}>
        <BarChart data={d} layout="vertical" margin={{ right: 24 }}><CartesianGrid horizontal={false} /><XAxis type="number" hide /><YAxis type="category" dataKey="t" width={82} {...axis} /><ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel />} /><Bar dataKey="n" fill="var(--color-n)" radius={4} label={{ position: 'right', fontSize: 11, fill: 'var(--muted-foreground)' }} /></BarChart>
      </ChartContainer>
    </Gate>
  )
}

const cutCfg = { plan: { label: 'Plan', color: 'var(--muted-foreground)' }, cut: { label: 'Cut', color: 'var(--brand)' } } satisfies ChartConfig
export function CutVsPlan({ ext, className }: { ext?: Ext } & Cls) {
  const c = ext?.cutting
  return (
    <Gate data={c?.week} title="Pieces cut against plan" desc="This week" prov="existing cutting lot data" className={className}>
      {c ? <>
        <div className="mb-2 text-sm"><span className="text-xl font-semibold tabular-nums">{c.today.cut}</span><span className="text-muted-foreground"> of {c.today.plan} today</span></div>
        <ChartContainer config={cutCfg} className={CH} style={{ height: 210 }}>
          <BarChart data={c.week}><CartesianGrid vertical={false} /><XAxis dataKey="d" {...axis} /><ChartTooltip cursor={false} content={<ChartTooltipContent />} /><ChartLegend content={<ChartLegendContent />} />
            <Bar dataKey="plan" fill="var(--color-plan)" fillOpacity={0.4} radius={3} /><Bar dataKey="cut" fill="var(--color-cut)" radius={3} /></BarChart>
        </ChartContainer>
      </> : null}
    </Gate>
  )
}

const courierCfg = { sent: { label: 'Picked up or later', color: 'var(--chart-3)' }, wait: { label: 'Not booked', color: 'var(--warning)' }, late: { label: 'Past due', color: 'var(--destructive)' } } satisfies ChartConfig
export function Dispatch({ ext, className }: { ext?: Ext } & Cls) {
  const d = ext?.dispatch
  return (
    <Gate data={d?.byCourier} title="Dispatch queue by courier" desc={d ? `Today, ${d.orders} orders` : undefined} prov="existing gate pass and order data" className={className}>
      <ChartContainer config={courierCfg} className={CH} style={{ height: 240 }}>
        <BarChart data={d?.byCourier}><CartesianGrid vertical={false} /><XAxis dataKey="c" {...axis} /><ChartTooltip cursor={false} content={<ChartTooltipContent />} /><ChartLegend content={<ChartLegendContent />} />
          <Bar dataKey="sent" stackId="a" fill="var(--color-sent)" /><Bar dataKey="wait" stackId="a" fill="var(--color-wait)" /><Bar dataKey="late" stackId="a" fill="var(--color-late)" radius={[3, 3, 0, 0]} /></BarChart>
      </ChartContainer>
    </Gate>
  )
}

export function LateByDue({ ext, className }: { ext?: Ext } & Cls) {
  const d = ext?.lateByDue
  return (
    <Gate data={d} title="Late orders by due date" desc={d ? `${d.reduce((a, x) => a + x.n, 0)} open, oldest on the left` : undefined} prov="existing order data" className={className}>
      <ChartContainer config={{ n: { label: 'Orders' } }} className={CH} style={{ height: 220 }}>
        <BarChart data={d}><CartesianGrid vertical={false} /><XAxis dataKey="d" {...axis} interval={0} tick={{ fontSize: 11 }} /><ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel />} />
          <Bar dataKey="n" radius={4}>{(d || []).map((x) => <Cell key={x.d} fill={x.late ? 'var(--destructive)' : 'var(--warning)'} />)}</Bar></BarChart>
      </ChartContainer>
    </Gate>
  )
}

const HOLD_FILL = ['var(--brand)', 'var(--chart-3)', 'var(--muted-foreground)', 'var(--foreground)']
export function HoldsByReason({ ext, className }: { ext?: Ext } & Cls) {
  const d = ext?.holdsByReason
  const total = (d || []).reduce((a, x) => a + x.n, 0)
  const cfg: ChartConfig = { n: { label: 'Holds' }, ...Object.fromEntries((d || []).map((x, i) => [x.r, { label: x.r, color: HOLD_FILL[i % HOLD_FILL.length] }])) }
  return (
    <Gate data={d} title="Holds by reason" desc={d ? `${total} on hold now` : undefined} prov="existing order hold data" className={className}>
      <ChartContainer config={cfg} className={CH} style={{ height: 220 }}>
        <PieChart><ChartTooltip content={<ChartTooltipContent hideLabel nameKey="r" />} />
          <Pie data={d} dataKey="n" nameKey="r" innerRadius={52} outerRadius={80} strokeWidth={2} paddingAngle={2}>
            {(d || []).map((h, i) => <Cell key={h.r} fill={HOLD_FILL[i % HOLD_FILL.length]} />)}
            <Label content={({ viewBox }) => viewBox && 'cx' in viewBox ? <text x={viewBox.cx} y={viewBox.cy} textAnchor="middle" dominantBaseline="middle"><tspan x={viewBox.cx} y={viewBox.cy} className="fill-foreground text-2xl font-semibold">{total}</tspan><tspan x={viewBox.cx} y={(viewBox.cy ?? 0) + 18} className="fill-muted-foreground text-xs">holds</tspan></text> : null} />
          </Pie><ChartLegend content={<ChartLegendContent nameKey="r" />} /></PieChart>
      </ChartContainer>
    </Gate>
  )
}

const flowCfg = { inn: { label: 'Deliveries in', color: 'var(--brand)' }, out: { label: 'Sent out', color: 'var(--chart-3)' } } satisfies ChartConfig
export function Flow({ ext, className }: { ext?: Ext } & Cls) {
  const d = ext?.flow
  return (
    <Gate data={d} title="Deliveries in and out" desc="This week, parcels" prov="existing gate pass and store room data" className={className}>
      <ChartContainer config={flowCfg} className={CH} style={{ height: 220 }}>
        <BarChart data={d}><CartesianGrid vertical={false} /><XAxis dataKey="d" {...axis} /><ChartTooltip cursor={false} content={<ChartTooltipContent />} /><ChartLegend content={<ChartLegendContent />} /><Bar dataKey="inn" fill="var(--color-inn)" radius={3} /><Bar dataKey="out" fill="var(--color-out)" radius={3} /></BarChart>
      </ChartContainer>
    </Gate>
  )
}

const spendCfg = { rev: { label: 'Revenue', color: 'var(--brand)' }, spend: { label: 'Ad spend', color: 'var(--muted-foreground)' } } satisfies ChartConfig
export function AdSpend({ ext, className }: { ext?: Ext } & Cls) {
  const d = ext?.ads
  return (
    <Gate data={d} title="Ad spend against revenue" desc="Weekly, Rs thousands" prov="existing campaign sheets" className={className}>
      <ChartContainer config={spendCfg} className={CH} style={{ height: 240 }}>
        <AreaChart data={d}><CartesianGrid vertical={false} /><XAxis dataKey="w" {...axis} interval="preserveStartEnd" minTickGap={20} /><ChartTooltip content={<ChartTooltipContent indicator="dot" />} /><ChartLegend content={<ChartLegendContent />} />
          <Area dataKey="spend" type="monotone" fill="var(--color-spend)" fillOpacity={0.15} stroke="var(--color-spend)" /><Area dataKey="rev" type="monotone" fill="var(--color-rev)" fillOpacity={0.3} stroke="var(--color-rev)" /></AreaChart>
      </ChartContainer>
    </Gate>
  )
}

export function Creators({ ext, className }: { ext?: Ext } & Cls) {
  const d = ext?.creators
  return (
    <Gate data={d} title="Creators pipeline" desc="From first message to paid" prov="existing creator data" className={className}>
      <ChartContainer config={{ n: { label: 'Creators', color: 'var(--brand)' } }} className={CH} style={{ height: 210 }}>
        <BarChart data={d} layout="vertical" margin={{ right: 24 }}><CartesianGrid horizontal={false} /><XAxis type="number" hide /><YAxis type="category" dataKey="s" width={84} {...axis} /><ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel />} /><Bar dataKey="n" fill="var(--color-n)" radius={4} label={{ position: 'right', fontSize: 11, fill: 'var(--muted-foreground)' }} /></BarChart>
      </ChartContainer>
    </Gate>
  )
}
