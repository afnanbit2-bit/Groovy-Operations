// The shadcn chart wrapper (ChartContainer, ChartTooltip, ChartLegend) over recharts, in the kit's tokens. Series colours come from a `config`, set once as CSS variables.
import * as React from 'react'
import * as Recharts from 'recharts'
import { cn } from '@kit/lib/utils'

export type ChartConfig = Record<string, { label?: React.ReactNode; color?: string }>
const ChartContext = React.createContext<{ config: ChartConfig } | null>(null)
export function useChart() {
  const c = React.useContext(ChartContext)
  if (!c) throw new Error('useChart must be used within a <ChartContainer />')
  return c
}

export function ChartContainer({ id, className, children, config, height = 260, ...props }: Omit<React.ComponentProps<'div'>, 'children'> & { config: ChartConfig; height?: number; children: React.ReactElement }) {
  const uid = React.useId()
  const chartId = `chart-${id || uid.replace(/:/g, '')}`
  const style = Object.fromEntries(Object.entries(config).filter(([, v]) => v.color).map(([k, v]) => [`--color-${k}`, v.color])) as React.CSSProperties
  return (
    <ChartContext.Provider value={{ config }}>
      <div data-slot="chart" data-chart={chartId} style={{ ...style, height }} className={cn("flex w-full justify-center text-xs [&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-grid_line[stroke='#ccc']]:stroke-border/50 [&_.recharts-curve.recharts-tooltip-cursor]:stroke-border [&_.recharts-dot[stroke='#fff']]:stroke-transparent [&_.recharts-layer]:outline-hidden [&_.recharts-sector]:outline-hidden [&_.recharts-surface]:outline-hidden", className)} {...props}>
        <Recharts.ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 520, height }}>{children}</Recharts.ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  )
}

export const ChartTooltip = Recharts.Tooltip
export const ChartLegend = Recharts.Legend

interface TipPayload { name?: string | number; dataKey?: string | number; value?: number | string; color?: string; payload?: Record<string, unknown> }
export function ChartTooltipContent({ active, payload, label, formatter, labelFormatter, className }: { active?: boolean; payload?: TipPayload[]; label?: React.ReactNode; formatter?: (v: number, name: string, p: TipPayload) => React.ReactNode; labelFormatter?: (l: React.ReactNode, p: TipPayload[]) => React.ReactNode; className?: string }) {
  const { config } = useChart()
  if (!active || !payload?.length) return null
  return (
    <div role="tooltip" className={cn('grid min-w-32 gap-1 rounded-lg border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-xl', className)}>
      <div className="font-medium">{labelFormatter ? labelFormatter(label, payload) : label}</div>
      {payload.filter((p) => p.value != null).map((p, i) => {
        const key = String(p.dataKey ?? p.name ?? i)
        const name = String(config[key]?.label ?? p.name ?? key)
        return <div key={key + i} className="flex items-center gap-2"><i className="size-2 shrink-0 rounded-[2px]" style={{ background: p.color }} /><span className="text-muted-foreground">{name}</span><b className="ml-auto font-mono font-medium tabular-nums">{formatter ? formatter(Number(p.value), name, p) : String(p.value)}</b></div>
      })}
    </div>
  )
}

/** A static legend row (the Vue view draws its own `.sc-lg`): swatch + label, dashed for the comparison line. */
export function LegendRow({ items, className }: { items: Array<{ name: string; color: string; dash?: boolean }>; className?: string }) {
  return <ul className={cn('m-0 mb-2 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs text-muted-foreground', className)} aria-label="Legend">{items.map((it) => <li key={it.name} className="flex items-center gap-1.5"><i className="inline-block h-2 w-4 rounded-sm" style={{ background: it.dash ? 'transparent' : it.color, borderTop: it.dash ? `2px dashed ${it.color}` : undefined }} />{it.name}</li>)}</ul>
}
