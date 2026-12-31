// The two department panels of the Leave report (components/LeaveDeptPanel.vue): days taken by department stacked by type, and half-day usage by department. Works on the report's own rows.
import { PAID_TYPES, TYPE_NAME, nf } from '@hrm/logic/leaveBoard'
import { Card } from '@kit/components/ui/card'

const TYPE_VAR = { annual: 'var(--chart-1)', casual: 'var(--chart-2)', sick: 'var(--chart-3)' } as const
type D = { d: string; n: number; annual: number; casual: number; sick: number; auto: number; halves: number; paid: number }
export function leaveDepts(rows: Array<Record<string, any>>): D[] { // eslint-disable-line @typescript-eslint/no-explicit-any
  const by = new Map<string, D>()
  for (const r of rows) {
    const o = by.get(r.dept) || { d: r.dept as string, n: 0, annual: 0, casual: 0, sick: 0, auto: 0, halves: 0, paid: 0 }
    o.n++; o.annual += +r.ann || 0; o.casual += +r.cas || 0; o.sick += +r.sick || 0; o.auto += +r.au || 0; o.halves += +r.hd || 0
    by.set(r.dept, o)
  }
  return [...by.values()].map((o) => ({ ...o, paid: o.annual + o.casual + o.sick })).sort((a, b) => a.d.localeCompare(b.d))
}
export function LeaveDeptPanel({ rows }: { rows: Array<Record<string, any>> }) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const depts = leaveDepts(rows)
  const maxT = Math.max(0.0001, ...depts.map((d) => d.paid)), maxH = Math.max(1, ...depts.map((d) => d.halves))
  const empty = depts.every((d) => !d.paid)
  const share = (d: D) => (d.paid ? Math.round(((d.halves * 0.5) / d.paid) * 100) : 0)
  const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`
  return (
    <div className="grid gap-3 md:grid-cols-2" data-testid="leave-dept">
      <Card className="gap-2 p-3.5">
        <h3 className="m-0 text-sm font-semibold">Days taken by department</h3><p className="m-0 text-xs text-muted-foreground">Leave in the range, including days taken automatically.</p>
        {empty ? <div className="py-6 text-center text-sm"><b>No leave taken in this range</b><div className="text-muted-foreground">Pick a longer range to see more.</div></div> : (
          <>
            <div className="flex flex-wrap gap-3 text-xs">{PAID_TYPES.map((t) => <span key={t} className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm" style={{ background: TYPE_VAR[t] }} />{TYPE_NAME[t]}</span>)}</div>
            <div className="flex flex-col gap-2">{depts.map((d) => (
              <div key={d.d} className="grid grid-cols-[minmax(0,8rem)_1fr_auto] items-center gap-2 text-sm">
                <div className="min-w-0"><b className="block truncate">{d.d}</b><small className="text-xs text-muted-foreground">{people(d.n)}</small></div>
                <div className="flex h-4 overflow-hidden rounded bg-muted" style={{ width: Math.max((d.paid / maxT) * 100, d.paid ? 4 : 0) + '%' }}>{PAID_TYPES.map((t) => d[t] ? <i key={t} title={`${d.d}, ${TYPE_NAME[t]}: ${nf(d[t])} days`} style={{ background: TYPE_VAR[t], flex: d[t] }} /> : null)}</div>
                <div className="text-right text-xs tabular-nums">{nf(d.paid)} d{d.auto ? <small className="block text-muted-foreground">{nf(d.auto)} automatic</small> : null}</div>
              </div>))}</div>
          </>
        )}
      </Card>
      <Card className="gap-2 p-3.5">
        <h3 className="m-0 text-sm font-semibold">Half-day usage by department</h3><p className="m-0 text-xs text-muted-foreground">Number of half-days, and their share of days taken.</p>
        {empty ? <div className="py-6 text-center text-sm"><b>No half-days in this range</b><div className="text-muted-foreground">Nothing to compare yet.</div></div> : (
          <div className="flex flex-col gap-2">{depts.map((d) => (
            <div key={d.d} className="grid grid-cols-[minmax(0,8rem)_1fr_auto] items-center gap-2 text-sm">
              <div className="min-w-0"><b className="block truncate">{d.d}</b><small className="text-xs text-muted-foreground">{people(d.n)}</small></div>
              <div className="h-4 rounded bg-muted"><i title={`${d.d}: ${d.halves} half-days`} className="block h-full rounded bg-primary" style={{ width: (d.halves / maxH) * 100 + '%' }} /></div>
              <div className="text-right text-xs tabular-nums">{d.halves}<small className="block text-muted-foreground">{share(d)}% of days</small></div>
            </div>))}</div>
        )}
      </Card>
    </div>
  )
}
