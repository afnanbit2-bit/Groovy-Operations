// A report tile (components/ReportTile.vue): the hub grid and the Home card. One headline figure with its change, and little bars by department.
// A linked report (Payroll register, Advances and loans) is a screen of its own: the tile says where it opens instead of showing a figure.
import { Star } from 'lucide-react'
import { FMT } from '@hrm/logic/charts'
import * as R from '@hrm/logic/reports'
import { stamp } from '@hrm/logic/dates'
import type { Run } from '@hrm/stores/reports'
import { cn } from '@kit/lib/utils'
import { DeltaLine } from './people'
import { Icon } from './Icon'
import { Button } from '@kit/components/ui/button'

/** rpMiniBars (charts.ts miniBars) as React: the little bars on a tile. */
export function MiniBars({ values }: { values: number[] }) {
  const mx = Math.max(1, ...values), n = Math.max(1, values.length), W = 120, H = 34, bw = W / n
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true" className="h-9 w-full" data-testid="mini-bars">
      {values.map((x, i) => { const h = Math.max(2, (x / mx) * (H - 4)); return <rect key={i} x={i * bw + 1.5} y={H - h} width={Math.max(1, bw - 3)} height={h} rx={1.5} fill="var(--chart-1)" opacity={0.75} /> })}
    </svg>
  )
}

export function ReportTile({ def, run, fav, last, home, onOpen, onFav }: { def: R.ReportDef; run?: Run; fav?: boolean; last?: number; home?: boolean; onOpen: () => void; onFav?: () => void }) {
  const stat = run && def.kind !== 'link' ? R.statsOf(def, run.cur, run.prev)[0] : null
  const depts = run && def.kind !== 'link' ? R.deptList(run.cur) : []
  const bars = run ? depts.map((d) => def.cm.f(run.cur.filter((x) => x.dept === d))) : []
  const lastText = last ? (home ? 'Last run ' : 'Opened ') + stamp(last) : home ? 'Never run' : 'Never opened'
  return (
    <article tabIndex={0} role="button" aria-label={'Open ' + def.title} data-rep={def.id} className="flex cursor-pointer flex-col gap-2 rounded-xl border bg-card p-3 text-card-foreground outline-none hover:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
      onClick={onOpen} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen() } }}>
      <div className="flex items-center gap-2"><span className="flex size-8 items-center justify-center rounded-lg bg-muted"><Icon name={def.icon} size={18} /></span><b className="min-w-0 flex-1 text-sm">{def.title}</b>
        {!home ? <button type="button" data-fav={def.id} aria-pressed={!!fav} aria-label={(fav ? 'Remove ' : 'Add ') + def.title + (fav ? ' from favourites' : ' to favourites')} className={cn('inline-flex size-8 items-center justify-center rounded-md hover:bg-muted', fav ? 'text-warning' : 'text-muted-foreground')} onClick={(e) => { e.stopPropagation(); onFav?.() }}><Star className="size-4" fill={fav ? 'currentColor' : 'none'} /></button> : null}
      </div>
      <p className="m-0 text-xs text-muted-foreground">{def.desc}</p>
      <div className="min-h-16 rounded-lg bg-muted/50 p-2">
        {def.kind === 'link' ? <div className="flex flex-col"><span className="text-xs text-muted-foreground">{def.linkNote ? def.linkNote[0] : 'Opens in Payroll'}</span><span className="text-sm font-medium">{def.linkNote ? def.linkNote[1] : 'Period sheet'}</span></div>
          : stat ? (
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-baseline gap-x-2"><span className="text-xs text-muted-foreground">{stat.l}</span><span className="text-lg font-semibold">{FMT[stat.fmt](stat.v)}</span>{!home ? <DeltaLine stat={stat} vs={run?.range.vs} /> : null}</div>
              <div><MiniBars values={bars} /><small className="text-xs text-muted-foreground">By department</small></div>
            </div>
          ) : <span className="text-xs text-muted-foreground">Loading</span>}
      </div>
      <div className="flex items-center gap-2"><span className="flex-1 text-xs text-muted-foreground">{lastText}</span>{!home ? <Button size="sm" variant="outline" data-open={def.id} onClick={(e) => { e.stopPropagation(); onOpen() }}>Open</Button> : null}</div>
    </article>
  )
}
