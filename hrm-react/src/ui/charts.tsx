// The Reports charts. Lines, bars (grouped / stacked), the stacked department bars, the columns and the donuts use the shadcn chart (recharts); the joiners flow and the
// department-by-grade heat map are custom SVG. Figures and ticks come from the portal's logic/charts.ts (FMT, rpTicks, rpN), so the numbers read the same as in the Vue view.
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Line, LineChart, Pie, PieChart, ReferenceLine, XAxis, YAxis } from 'recharts'
import { FMT, rpN, rpTicks, type FmtKey } from '@hrm/logic/charts'
import { pkr } from '@hrm/logic/payslip'
import type { HeadModel } from '@hrm/logic/reports'
import { cn } from '@kit/lib/utils'
import { GRADE_COLORS, type CatChart, type LineChartModel } from '~/lib/chartModels'
import { ChartContainer, ChartTooltip, ChartTooltipContent, LegendRow, type ChartConfig } from './chart'

const r1 = (v: number) => Math.round(v * 10) / 10
function tickText(fmt: FmtKey, mx: number): (v: number) => string {
  if (fmt === 'pct') return (v) => v + '%'
  if (fmt === 'pkr') return (v) => (v >= 1e6 ? r1(v / 1e6) + 'M' : v >= 1000 ? Math.round(v / 1000) + 'k' : String(v))
  if (fmt === 'h') return (v) => v + ' h'
  if (fmt === 'min') return mx >= 180 ? (v) => r1(v / 60) + ' h' : (v) => v + ' min'
  return (v) => rpN(v)
}
const maxOf = (vals: Array<number | null | undefined>) => Math.max(0, ...vals.map((v) => v ?? 0))
const cfgOf = (items: Array<{ name: string; color: string }>): ChartConfig => Object.fromEntries(items.map((s, i) => ['s' + i, { label: s.name, color: s.color }]))

/** Bars by department or grade: grouped (this period and the one before) or stacked (a report with parts). */
export function CategoryBars({ model, label }: { model: CatChart; label: string }) {
  const data = model.cats.map((c, i) => Object.fromEntries([['cat', c], ...model.series.map((s, k) => ['s' + k, s.vals[i] ?? 0])]))
  const mx = model.stacked ? maxOf(model.cats.map((_, i) => model.series.reduce((a, s) => a + (s.vals[i] ?? 0), 0))) : maxOf(model.series.flatMap((s) => s.vals))
  const ticks = rpTicks(model.fmt, mx, 4)
  const tt = tickText(model.fmt, mx)
  return (
    <div role="img" aria-label={label} data-testid="chart-bars">
      <ChartContainer config={cfgOf(model.series)} height={Math.max(220, 120 + model.cats.length * 14)}>
        <BarChart data={data} margin={{ left: 4, right: 8, top: 8 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="cat" tickLine={false} axisLine={false} interval={0} angle={model.cats.length > 5 ? -35 : 0} textAnchor={model.cats.length > 5 ? 'end' : 'middle'} height={model.cats.length > 5 ? 70 : 30} />
          <YAxis width={48} tickLine={false} axisLine={false} ticks={ticks} domain={[0, ticks[ticks.length - 1] || 1]} tickFormatter={tt} />
          <ChartTooltip cursor={{ fill: 'var(--muted)', opacity: 0.5 }} content={<ChartTooltipContent formatter={(v) => FMT[model.fmt](v)} />} />
          {model.series.map((s, k) => <Bar key={k} dataKey={'s' + k} name={s.name} fill={s.color} stackId={model.stacked ? 'a' : undefined} radius={model.stacked ? 0 : [3, 3, 0, 0]} maxBarSize={44} isAnimationActive={false} />)}
        </BarChart>
      </ChartContainer>
    </div>
  )
}

/** Lines over time: this period and the one before (dashed). */
export function SeriesLines({ model, label }: { model: LineChartModel; label: string }) {
  const data = model.labels.map((l, i) => Object.fromEntries([['label', l], ['full', model.full[i]], ['pfull', model.pfull[i]], ...model.series.map((s, k) => ['s' + k, s.vals[i]])]))
  const mx = maxOf(model.series.flatMap((s) => s.vals))
  const ticks = rpTicks(model.fmt, mx, 4)
  return (
    <div role="img" aria-label={label} data-testid="chart-lines">
      <ChartContainer config={cfgOf(model.series)} height={260}>
        <LineChart data={data} margin={{ left: 4, right: 12, top: 8 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={12} />
          <YAxis width={48} tickLine={false} axisLine={false} ticks={ticks} domain={[0, ticks[ticks.length - 1] || 1]} tickFormatter={tickText(model.fmt, mx)} />
          <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, p) => String((p[0]?.payload as { full?: string })?.full ?? '')} formatter={(v) => FMT[model.fmt](v)} />} />
          {model.series.map((s, k) => <Line key={k} type="monotone" dataKey={'s' + k} name={s.name} stroke={s.color} strokeWidth={2} strokeDasharray={s.dash ? '5 4' : undefined} dot={{ r: 2.5 }} connectNulls={false} isAnimationActive={false} />)}
        </LineChart>
      </ChartContainer>
    </div>
  )
}

/** A donut with a centre total and a legend of counts and shares. */
export function Donut({ items, total, unit, label }: { items: Array<{ label: string; v: number; color: string }>; total: number; unit: string; label: string }) {
  const live = items.filter((i) => i.v > 0)
  return (
    <div role="img" aria-label={label} data-testid="chart-donut" className="flex flex-wrap items-center gap-4">
      <div className="relative size-[200px] shrink-0">
        <ChartContainer config={cfgOf(items.map((i) => ({ name: i.label, color: i.color })))} height={200} className="aspect-square">
          <PieChart>
            <ChartTooltip content={<ChartTooltipContent formatter={(v) => `${v} (${total ? Math.round((v / total) * 100) : 0}%)`} />} />
            <Pie data={live} dataKey="v" nameKey="label" innerRadius={56} outerRadius={84} paddingAngle={live.length > 1 ? 1.5 : 0} strokeWidth={0} isAnimationActive={false}>{live.map((i) => <Cell key={i.label} fill={i.color} />)}</Pie>
          </PieChart>
        </ChartContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><b className="text-3xl">{total}</b><span className="text-xs text-muted-foreground">{unit}</span></div>
      </div>
      <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">{items.map((i) => <li key={i.label} className={cn('flex items-center gap-2', !i.v && 'opacity-50')}><i className="size-2.5 rounded-sm" style={{ background: i.color }} /><span>{i.label}</span><b>{i.v}</b><small className="text-muted-foreground">{total ? Math.round((i.v / total) * 100) : 0}%</small></li>)}</ul>
    </div>
  )
}

/** Departments by grade, as horizontal stacked bars (biggest department first). */
export function StackBars({ cats, label }: { cats: Array<{ label: string; vals: number[]; tot: number; avg: number }>; label: string }) {
  const data = cats.map((c) => ({ cat: c.label, tot: c.tot, avg: c.avg, ...Object.fromEntries(c.vals.map((v, g) => ['g' + g, v])) }))
  const mx = maxOf(cats.map((c) => c.tot))
  const ticks = rpTicks('int', mx, 4)
  const config: ChartConfig = Object.fromEntries([1, 2, 3, 4, 5].map((g) => ['g' + (g - 1), { label: 'P' + g, color: GRADE_COLORS[g - 1] }]))
  return (
    <div role="img" aria-label={label} data-testid="chart-stack">
      <ChartContainer config={config} height={Math.max(160, 40 + cats.length * 36)}>
        <BarChart data={data} layout="vertical" margin={{ left: 4, right: 28, top: 4 }}>
          <CartesianGrid horizontal={false} />
          <XAxis type="number" ticks={ticks} domain={[0, ticks[ticks.length - 1] || 1]} tickLine={false} axisLine={false} />
          <YAxis type="category" dataKey="cat" width={110} tickLine={false} axisLine={false} />
          <ChartTooltip cursor={{ fill: 'var(--muted)', opacity: 0.5 }} content={<ChartTooltipContent formatter={(v, n) => `${v} ${v === 1 ? 'person' : 'people'}` + (n ? '' : '')} />} />
          {[0, 1, 2, 3, 4].map((g) => <Bar key={g} dataKey={'g' + g} name={'P' + (g + 1)} stackId="a" fill={GRADE_COLORS[g]} isAnimationActive={false} maxBarSize={24}>{g === 4 ? <LabelList dataKey="tot" position="right" className="fill-foreground" /> : null}</Bar>)}
        </BarChart>
      </ChartContainer>
    </div>
  )
}

/** Average basic by department, with the company average as a dashed line. */
export function Cols({ items, avg, label }: { items: Array<{ label: string; v: number; n: number }>; avg: number; label: string }) {
  const mx = Math.max(avg, ...items.map((i) => i.v))
  const ticks = rpTicks('pkr', mx, 4)
  return (
    <div role="img" aria-label={label} data-testid="chart-cols">
      <ChartContainer config={{ v: { label: 'Average basic', color: 'var(--chart-1)' } }} height={240}>
        <BarChart data={items} margin={{ left: 4, right: 8, top: 16 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} interval={0} angle={-35} textAnchor="end" height={78} />
          <YAxis width={48} tickLine={false} axisLine={false} ticks={ticks} domain={[0, ticks[ticks.length - 1] || 1]} tickFormatter={tickText('pkr', mx)} />
          <ChartTooltip cursor={{ fill: 'var(--muted)', opacity: 0.5 }} content={<ChartTooltipContent formatter={(v, _n, p) => `${pkr(v)}, ${(p.payload as { n?: number })?.n} ${(p.payload as { n?: number })?.n === 1 ? 'person' : 'people'}`} />} />
          <Bar dataKey="v" name="Average basic" fill="var(--chart-1)" radius={[3, 3, 0, 0]} maxBarSize={38} isAnimationActive={false} />
          {avg ? <ReferenceLine y={avg} stroke="var(--warning)" strokeDasharray="5 4" strokeWidth={1.5} /> : null}
        </BarChart>
      </ChartContainer>
    </div>
  )
}

// ---------- custom SVG ----------
const intTicks = (mx: number, n: number) => { const t = rpTicks('int', mx, n); return t.map((x) => Math.round(x)).filter((x, i, a) => a.indexOf(x) === i) }

/** Joiners by month for the last 12 months (custom SVG). Leavers are not drawn: the employee record has no leaving date, so zeros would read as "no one left". */
export function FlowChart({ joiners, labels, width = 560 }: { joiners: number[]; labels: string[]; width?: number }) {
  const phone = width < 480, padL = phone ? 26 : 32, padR = 6, padT = 18, padB = 26, H = phone ? 200 : 220
  const pw = width - padL - padR, ph = H - padT - padB, slot = pw / 12, bw = Math.min(15, slot * 0.5)
  const ticks = intTicks(Math.max(1, ...joiners), 4), ax = ticks[ticks.length - 1] || 1
  const Y = (v: number) => padT + (1 - v / ax) * ph
  return (
    <svg viewBox={`0 0 ${width} ${H}`} className="h-auto w-full" role="img" aria-label="Column chart of joiners by month" data-testid="chart-flow">
      {ticks.map((t) => <g key={t}><line x1={padL} x2={width - padR} y1={Y(t)} y2={Y(t)} stroke="var(--border)" strokeOpacity={0.6} /><text x={padL - 6} y={Y(t) + 4} textAnchor="end" className="fill-muted-foreground" fontSize={11}>{t}</text></g>)}
      {joiners.map((j, i) => {
        const cx = padL + slot * i + slot / 2
        return (
          <g key={i} data-month={labels[i]} data-joiners={j}>
            <title>{labels[i]}: {j} {j === 1 ? 'joiner' : 'joiners'}</title>
            {j ? <><rect x={cx - bw / 2} y={Y(j)} width={bw} height={Y(0) - Y(j)} rx={2} fill="var(--success)" /><text x={cx} y={Y(j) - 5} textAnchor="middle" fontSize={10} className="fill-foreground font-semibold">{j}</text></> : null}
            <text x={cx} y={H - 8} textAnchor="middle" fontSize={phone ? 9.5 : 11} className="fill-muted-foreground">{labels[i]}</text>
          </g>
        )
      })}
      <line x1={padL} x2={width - padR} y1={Y(0)} y2={Y(0)} stroke="var(--border)" />
    </svg>
  )
}

/** Department by grade heat map (custom SVG): darker means more people. */
export function HeatMap({ model }: { model: { mx: number; rows: Array<{ dept: string; cells: Array<{ v: number; shade: number }>; sum: number }>; gtot: number[]; total: number } }) {
  const labW = 138, cw = 52, rh = 30, top = 30, W = labW + cw * 6
  const H = top + rh * (model.rows.length + 1) + 4
  const heads = ['P1', 'P2', 'P3', 'P4', 'P5', 'All']
  return (
    <div className="overflow-x-auto"><svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label="Heat map of people by department and grade" data-testid="chart-heat" className="max-w-none">
      {heads.map((h, i) => <text key={h} x={labW + cw * i + cw / 2} y={20} textAnchor="middle" fontSize={12} className="fill-muted-foreground font-medium">{h}</text>)}
      {model.rows.map((r, ri) => {
        const y = top + ri * rh
        return (
          <g key={r.dept} data-dept={r.dept}>
            <text x={labW - 8} y={y + rh / 2 + 4} textAnchor="end" fontSize={12} className="fill-foreground">{r.dept.length > 20 ? r.dept.slice(0, 19) + '...' : r.dept}</text>
            {r.cells.map((c, g) => (
              <g key={g} data-cell={`${r.dept}|P${g + 1}`} data-v={c.v}>
                <title>{r.dept}: P{g + 1}: {c.v} {c.v === 1 ? 'person' : 'people'}</title>
                <rect x={labW + cw * g + 1} y={y + 1} width={cw - 2} height={rh - 2} rx={5} fill={c.v ? `color-mix(in srgb, var(--chart-1) ${c.shade}%, transparent)` : 'var(--muted)'} opacity={c.v ? 1 : 0.5} />
                <text x={labW + cw * g + cw / 2} y={y + rh / 2 + 4} textAnchor="middle" fontSize={12} className="fill-foreground">{c.v || '-'}</text>
              </g>
            ))}
            <text x={labW + cw * 5 + cw / 2} y={y + rh / 2 + 4} textAnchor="middle" fontSize={12} className="fill-foreground font-semibold">{r.sum}</text>
          </g>
        )
      })}
      <g>
        <text x={labW - 8} y={top + rh * model.rows.length + rh / 2 + 4} textAnchor="end" fontSize={12} className="fill-foreground font-semibold">All departments</text>
        {[...model.gtot, model.total].map((v, g) => <text key={g} x={labW + cw * g + cw / 2} y={top + rh * model.rows.length + rh / 2 + 4} textAnchor="middle" fontSize={12} className="fill-foreground font-semibold">{v}</text>)}
      </g>
    </svg></div>
  )
}
export type { HeadModel }
