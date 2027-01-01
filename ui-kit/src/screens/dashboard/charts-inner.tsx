import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Label, Line, LineChart, Pie, PieChart, ReferenceLine, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { CH, axis } from './chart-consts'
import type { Ext } from './types'

// The recharts part of every chart on the Dashboard. This file is the ONLY place that imports recharts, and it is built into its own script
// (kitcharts-*.js, vite.charts.config.ts) that the kit fetches the first time a chart is really drawn (chart-slot.tsx). A card with no data
// (the "Not available yet" state) never loads it. Every component here only draws the rows it is given; the cards, titles and empty states stay in charts.tsx.
type Row = Record<string, unknown>
type Late14 = NonNullable<Ext['late14']>[number]

const stackCfg = { ontime: { label: 'On time', color: 'var(--chart-1)' }, late: { label: 'Late', color: 'var(--destructive)' }, notyet: { label: 'Not in yet', color: 'var(--warning)' } } satisfies ChartConfig
function FactoryNow({ data, height }: { data: Row[]; height: number }) {
  return (
    <ChartContainer config={stackCfg} className={CH} style={{ height }}>
      <BarChart data={data} layout="vertical" margin={{ left: 0, right: 8 }}>
        <CartesianGrid horizontal={false} /><XAxis type="number" hide /><YAxis type="category" dataKey="name" width={112} {...axis} />
        <ChartTooltip cursor={false} content={<ChartTooltipContent />} /><ChartLegend content={<ChartLegendContent />} />
        <Bar dataKey="ontime" stackId="a" fill="var(--color-ontime)" /><Bar dataKey="late" stackId="a" fill="var(--color-late)" /><Bar dataKey="notyet" stackId="a" fill="var(--color-notyet)" radius={[0, 3, 3, 0]} />
      </BarChart>
    </ChartContainer>
  )
}

function PoStages({ rows }: { rows: Row[] }) {
  return (
    <ChartContainer config={{ n: { label: 'POs', color: 'var(--brand)' } }} className={CH} style={{ height: 250 }}>
      <BarChart data={rows} layout="vertical" margin={{ right: 24 }}><CartesianGrid horizontal={false} /><XAxis type="number" hide /><YAxis type="category" dataKey="s" width={128} {...axis} />
        <ChartTooltip cursor={false} content={<ChartTooltipContent />} /><Bar dataKey="n" fill="var(--color-n)" radius={4} label={{ position: 'right', fontSize: 11, fill: 'var(--muted-foreground)' }} />
      </BarChart>
    </ChartContainer>
  )
}

function OrdersDue({ data }: { data: NonNullable<Ext['ordersDue']> }) {
  return (
    <ChartContainer config={{ n: { label: 'Orders' } }} className={CH} style={{ height: 180 }}>
      <BarChart data={data}><CartesianGrid vertical={false} /><XAxis dataKey="d" {...axis} interval={0} tick={{ fontSize: 11 }} /><ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel />} />
        <Bar dataKey="n" radius={4}>{data.map((x) => <Cell key={x.d} fill={x.late ? 'var(--destructive)' : 'var(--warning)'} />)}</Bar></BarChart>
    </ChartContainer>
  )
}

const attCfg = { in: { label: 'In', color: 'var(--brand)' }, exp: { label: 'Expected', color: 'var(--muted-foreground)' } } satisfies ChartConfig
function AttendanceArea({ d }: { d: Row[] }) {
  return (
    <ChartContainer config={attCfg} className={CH} style={{ height: 220 }}>
      <AreaChart data={d}><CartesianGrid vertical={false} /><XAxis dataKey="d" {...axis} interval="preserveStartEnd" minTickGap={24} /><YAxis hide domain={['dataMin - 4', 'dataMax + 4']} />
        <ChartTooltip content={<ChartTooltipContent indicator="dot" />} /><ChartLegend content={<ChartLegendContent />} />
        <Area dataKey="exp" type="monotone" fill="var(--color-exp)" fillOpacity={0.1} stroke="var(--color-exp)" strokeDasharray="4 4" />
        <Area dataKey="in" type="monotone" fill="var(--color-in)" fillOpacity={0.3} stroke="var(--color-in)" />
      </AreaChart>
    </ChartContainer>
  )
}

function LateTrend({ d }: { d: Late14[] }) {
  return (
    <ChartContainer config={{ total: { label: 'Late', color: 'var(--destructive)' } }} className={CH} style={{ height: 190 }}>
      <LineChart data={d} margin={{ left: 4, right: 8, top: 8 }}><CartesianGrid vertical={false} /><XAxis dataKey="d" {...axis} interval="preserveStartEnd" minTickGap={24} /><YAxis width={24} {...axis} allowDecimals={false} domain={[0, 'dataMax + 2']} />
        <ChartTooltip content={({ active, payload }) => {
          if (!active || !payload?.length) return null
          const p = payload[0].payload as Late14
          const rows = Object.entries(p.split || {}).filter(([, n]) => n)
          return <div className="grid min-w-36 gap-1 rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-xl"><div className="font-medium">{p.d}, {p.total} late</div>{rows.map(([l, n]) => <div key={l} className="flex justify-between gap-4 text-muted-foreground"><span>{l}</span><b className="font-medium tabular-nums text-foreground">{n}</b></div>)}</div>
        }} />
        <Line dataKey="total" type="monotone" stroke="var(--color-total)" strokeWidth={2} dot={{ r: 2.5, fill: 'var(--color-total)' }} activeDot={{ r: 4 }} /></LineChart>
    </ChartContainer>
  )
}

function QcRate({ q, height }: { q: NonNullable<Ext['qcRate']>; height: number }) {
  return (
    <ChartContainer config={{ rate: { label: 'Pass rate %', color: 'var(--brand)' } }} className={CH} style={{ height }}>
      <LineChart data={q.points}><CartesianGrid vertical={false} /><XAxis dataKey="d" {...axis} interval="preserveStartEnd" minTickGap={24} /><YAxis hide domain={['dataMin - 1', 'dataMax + 1']} /><ChartTooltip content={<ChartTooltipContent />} />
        <ReferenceLine y={q.target} stroke="var(--muted-foreground)" strokeDasharray="4 4"><Label value="Target" position="insideTopRight" fontSize={11} fill="var(--muted-foreground)" /></ReferenceLine>
        <Line dataKey="rate" type="monotone" stroke="var(--color-rate)" strokeWidth={2} dot={false} /></LineChart>
    </ChartContainer>
  )
}

function Defects({ d }: { d: Row[] }) {
  return (
    <ChartContainer config={{ n: { label: 'Defects', color: 'var(--chart-3)' } }} className={CH} style={{ height: 230 }}>
      <BarChart data={d} layout="vertical" margin={{ right: 24 }}><CartesianGrid horizontal={false} /><XAxis type="number" hide /><YAxis type="category" dataKey="t" width={82} {...axis} /><ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel />} /><Bar dataKey="n" fill="var(--color-n)" radius={4} label={{ position: 'right', fontSize: 11, fill: 'var(--muted-foreground)' }} /></BarChart>
    </ChartContainer>
  )
}

const cutCfg = { plan: { label: 'Plan', color: 'var(--muted-foreground)' }, cut: { label: 'Cut', color: 'var(--brand)' } } satisfies ChartConfig
function CutVsPlan({ week }: { week: Row[] }) {
  return (
    <ChartContainer config={cutCfg} className={CH} style={{ height: 210 }}>
      <BarChart data={week}><CartesianGrid vertical={false} /><XAxis dataKey="d" {...axis} /><ChartTooltip cursor={false} content={<ChartTooltipContent />} /><ChartLegend content={<ChartLegendContent />} />
        <Bar dataKey="plan" fill="var(--color-plan)" fillOpacity={0.4} radius={3} /><Bar dataKey="cut" fill="var(--color-cut)" radius={3} /></BarChart>
    </ChartContainer>
  )
}

const courierCfg = { sent: { label: 'Picked up or later', color: 'var(--chart-3)' }, wait: { label: 'Not booked', color: 'var(--warning)' }, late: { label: 'Past due', color: 'var(--destructive)' } } satisfies ChartConfig
function Dispatch({ d }: { d: Row[] }) {
  return (
    <ChartContainer config={courierCfg} className={CH} style={{ height: 240 }}>
      <BarChart data={d}><CartesianGrid vertical={false} /><XAxis dataKey="c" {...axis} /><ChartTooltip cursor={false} content={<ChartTooltipContent />} /><ChartLegend content={<ChartLegendContent />} />
        <Bar dataKey="sent" stackId="a" fill="var(--color-sent)" /><Bar dataKey="wait" stackId="a" fill="var(--color-wait)" /><Bar dataKey="late" stackId="a" fill="var(--color-late)" radius={[3, 3, 0, 0]} /></BarChart>
    </ChartContainer>
  )
}

function LateByDue({ d }: { d: NonNullable<Ext['lateByDue']> }) {
  return (
    <ChartContainer config={{ n: { label: 'Orders' } }} className={CH} style={{ height: 220 }}>
      <BarChart data={d}><CartesianGrid vertical={false} /><XAxis dataKey="d" {...axis} interval={0} tick={{ fontSize: 11 }} /><ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel />} />
        <Bar dataKey="n" radius={4}>{d.map((x) => <Cell key={x.d} fill={x.late ? 'var(--destructive)' : 'var(--warning)'} />)}</Bar></BarChart>
    </ChartContainer>
  )
}

const HOLD_FILL = ['var(--brand)', 'var(--chart-3)', 'var(--muted-foreground)', 'var(--foreground)']
function HoldsByReason({ d, total }: { d: NonNullable<Ext['holdsByReason']>; total: number }) {
  const cfg: ChartConfig = { n: { label: 'Holds' }, ...Object.fromEntries(d.map((x, i) => [x.r, { label: x.r, color: HOLD_FILL[i % HOLD_FILL.length] }])) }
  return (
    <ChartContainer config={cfg} className={CH} style={{ height: 220 }}>
      <PieChart><ChartTooltip content={<ChartTooltipContent hideLabel nameKey="r" />} />
        <Pie data={d} dataKey="n" nameKey="r" innerRadius={52} outerRadius={80} strokeWidth={2} paddingAngle={2}>
          {d.map((h, i) => <Cell key={h.r} fill={HOLD_FILL[i % HOLD_FILL.length]} />)}
          <Label content={({ viewBox }) => viewBox && 'cx' in viewBox ? <text x={viewBox.cx} y={viewBox.cy} textAnchor="middle" dominantBaseline="middle"><tspan x={viewBox.cx} y={viewBox.cy} className="fill-foreground text-2xl font-semibold">{total}</tspan><tspan x={viewBox.cx} y={(viewBox.cy ?? 0) + 18} className="fill-muted-foreground text-xs">holds</tspan></text> : null} />
        </Pie><ChartLegend content={<ChartLegendContent nameKey="r" />} /></PieChart>
    </ChartContainer>
  )
}

const flowCfg = { inn: { label: 'Deliveries in', color: 'var(--brand)' }, out: { label: 'Sent out', color: 'var(--chart-3)' } } satisfies ChartConfig
function Flow({ d }: { d: Row[] }) {
  return (
    <ChartContainer config={flowCfg} className={CH} style={{ height: 220 }}>
      <BarChart data={d}><CartesianGrid vertical={false} /><XAxis dataKey="d" {...axis} /><ChartTooltip cursor={false} content={<ChartTooltipContent />} /><ChartLegend content={<ChartLegendContent />} /><Bar dataKey="inn" fill="var(--color-inn)" radius={3} /><Bar dataKey="out" fill="var(--color-out)" radius={3} /></BarChart>
    </ChartContainer>
  )
}

const spendCfg = { rev: { label: 'Revenue', color: 'var(--brand)' }, spend: { label: 'Ad spend', color: 'var(--muted-foreground)' } } satisfies ChartConfig
function AdSpend({ d }: { d: Row[] }) {
  return (
    <ChartContainer config={spendCfg} className={CH} style={{ height: 240 }}>
      <AreaChart data={d}><CartesianGrid vertical={false} /><XAxis dataKey="w" {...axis} interval="preserveStartEnd" minTickGap={20} /><ChartTooltip content={<ChartTooltipContent indicator="dot" />} /><ChartLegend content={<ChartLegendContent />} />
        <Area dataKey="spend" type="monotone" fill="var(--color-spend)" fillOpacity={0.15} stroke="var(--color-spend)" /><Area dataKey="rev" type="monotone" fill="var(--color-rev)" fillOpacity={0.3} stroke="var(--color-rev)" /></AreaChart>
    </ChartContainer>
  )
}

function Creators({ d }: { d: Row[] }) {
  return (
    <ChartContainer config={{ n: { label: 'Creators', color: 'var(--brand)' } }} className={CH} style={{ height: 210 }}>
      <BarChart data={d} layout="vertical" margin={{ right: 24 }}><CartesianGrid horizontal={false} /><XAxis type="number" hide /><YAxis type="category" dataKey="s" width={84} {...axis} /><ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel />} /><Bar dataKey="n" fill="var(--color-n)" radius={4} label={{ position: 'right', fontSize: 11, fill: 'var(--muted-foreground)' }} /></BarChart>
    </ChartContainer>
  )
}

export const inner = { FactoryNow, PoStages, OrdersDue, AttendanceArea, LateTrend, QcRate, Defects, CutVsPlan, Dispatch, LateByDue, HoldsByReason, Flow, AdSpend, Creators }
export type InnerName = keyof typeof inner
