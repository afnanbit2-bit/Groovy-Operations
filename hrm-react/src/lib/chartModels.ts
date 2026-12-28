// The data behind each Reports chart, worked out exactly as views/Reports.vue's `chart`, `top5`, `mix` and head* computeds do, from the portal's logic/reports.ts.
// Pure functions (no React), so a test can check them against the logic modules. The drawing is in ui/charts.tsx.
import * as R from '@hrm/logic/reports'
import * as CH from '@hrm/logic/charts'
import type { Run } from '@hrm/stores/reports'

export const GRADE_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)']
export const SERIES_COLORS = GRADE_COLORS
export const PREV_COLOR = 'var(--muted-foreground)'

export interface Series { name: string; color: string; vals: Array<number | null>; dash?: boolean }
export interface CatChart { mode: 'bar'; title: string; fmt: CH.FmtKey; cats: string[]; series: Series[]; stacked: boolean; legend: Array<{ name: string; color: string; dash?: boolean }> }
export interface LineChartModel { mode: 'line'; title: string; fmt: CH.FmtKey; labels: string[]; full: string[]; pfull: string[]; series: Series[]; legend: Array<{ name: string; color: string; dash?: boolean }> }
export type MainChart = CatChart | LineChartModel

/** The big chart of a report (null for Headcount, Leave, or when nothing matches). */
export function mainChart(d: R.ReportDef | null, r: Run | null, filters: R.Filters): MainChart | null {
  if (!d || !r || d.id === 'head' || d.id === 'leave' || !r.cur.length) return null
  const rl = d.kind === 'snap' ? 'Now' : filters.range === 'custom' ? r.range.text : R.RANGE_LABEL[filters.range]
  if (filters.chart === 'line' && d.kind === 'period') {
    const skip = R.noPunchDaysOf(r.env, r.range.cur)
    const bk = R.buckets(r.range.cur, skip)
    const val = (b: { d1: string; d2: string }) => d.cm.f(R.rowsFor(d, r.env, { start: b.d1, end: b.d2 }, filters))
    const pb = r.range.prev ? R.buckets(r.range.prev, R.noPunchDaysOf(r.env, r.range.prev)) : []
    const series: Series[] = [{ name: rl, color: SERIES_COLORS[0], vals: bk.map(val) }, ...(pb.length ? [{ name: 'Previous period', color: PREV_COLOR, dash: true, vals: bk.map((_, i) => (pb[i] ? val(pb[i]) : null)) }] : [])]
    return { mode: 'line', title: d.cm.name + ' over time', fmt: d.cm.fmt, labels: bk.map((b) => b.label), full: bk.map((b) => b.full), pfull: bk.map((_, i) => (pb[i] ? pb[i].full : '')), series, legend: series.map((s) => ({ name: s.name, color: s.color, dash: s.dash })) }
  }
  const byGrade = filters.group === 'grade'
  const cats = byGrade ? [1, 2, 3, 4, 5].filter((g) => r.cur.some((x) => x.grade === g)).map((g) => ({ label: 'P' + g, t: (x: R.Row) => x.grade === g })) : R.deptList(r.cur).map((n) => ({ label: n, t: (x: R.Row) => x.dept === n }))
  const stacked = !!d.cs
  const series: Series[] = stacked
    ? d.cs!.map((s, i) => ({ name: s.name, color: SERIES_COLORS[i], vals: cats.map((c) => s.f(r.cur.filter(c.t))) }))
    : [{ name: rl, color: SERIES_COLORS[0], vals: cats.map((c) => d.cm.f(r.cur.filter(c.t))) }, ...(r.prev ? [{ name: d.kind === 'snap' ? 'A year ago' : 'Previous period', color: PREV_COLOR, vals: cats.map((c) => d.cm.f((r.prev as R.Row[]).filter(c.t))) }] : [])]
  return { mode: 'bar', title: d.cm.name + ' by ' + (byGrade ? 'grade' : 'department'), fmt: d.cm.fmt, cats: cats.map((c) => c.label), series, stacked, legend: series.map((s) => ({ name: s.name, color: s.color })) }
}

export interface SortKey { k: string; dir: 1 | -1 }
/** "Top 5 by <column>" (or Lowest 5 when sorted ascending); null when the sort column is not a number. */
export function top5Model(d: R.ReportDef | null, cur: R.Row[], sort: SortKey) {
  if (!d || d.id === 'head' || d.id === 'leave' || !cur.length) return null
  const col = d.cols.find((c) => c.k === sort.k)
  if (!col || col.t === 'person' || col.t === 'text' || col.t === 'pill' || col.t === 'grade') return null
  const data = cur.slice().sort(R.cmpFor(col, sort.dir)).slice(0, 5)
  return { low: sort.dir > 0, label: col.label.toLowerCase(), fmt: col.t as CH.FmtKey, colLabel: col.label, items: data.map((x) => ({ label: x.name, v: +x[col.k] || 0 })) }
}

/** People in this report, by grade (the donut under the big chart). */
export function mixModel(d: R.ReportDef | null, cur: R.Row[]) {
  if (!d || d.id === 'head' || d.id === 'leave' || !cur.length) return null
  return { total: cur.length, unit: cur.length === 1 ? 'row' : 'rows', items: [1, 2, 3, 4, 5].map((g) => ({ label: 'P' + g, v: cur.filter((x) => x.grade === g).length, color: GRADE_COLORS[g - 1] })) }
}

export function headStatsOf(m: R.HeadModel, prev: R.Row[]) {
  const prevAvg = prev.length ? Math.round(prev.reduce((a, r) => a + r.basic, 0) / prev.length) : 0
  return [
    { l: 'Total headcount', v: m.total, pv: prev.length, fmt: 'int' as const, good: 'none' as const },
    { l: 'Departments', v: m.depts.length, pv: R.deptList(prev).length, fmt: 'int' as const, good: 'none' as const },
    { l: 'Average basic', v: m.avg, pv: prevAvg, fmt: 'pkr' as const, good: 'none' as const },
    { l: 'People in P' + (m.top || 1) + ', the top grade here', v: m.gtot[(m.top || 1) - 1], pv: prev.filter((r) => r.grade === m.top).length, fmt: 'int' as const, good: 'none' as const },
  ]
}
/** Stacked bars: departments by grade, biggest first. */
export function headStackModel(m: R.HeadModel) {
  return m.depts.map((d) => ({ label: d, vals: m.grid[d], tot: m.dtot[d], avg: Math.round(m.dsum[d] / m.dcount[d]) })).sort((a, b) => b.tot - a.tot || (a.label < b.label ? -1 : 1))
}
export const headColsModel = (m: R.HeadModel) => m.depts.map((d) => ({ label: d, v: Math.round(m.dsum[d] / m.dcount[d]), n: m.dcount[d] }))
export const headDonutModel = (m: R.HeadModel) => ({ total: m.total, unit: 'people', items: [1, 2, 3, 4, 5].map((g) => ({ label: 'P' + g, v: m.gtot[g - 1], color: GRADE_COLORS[g - 1] })) })
/** Heat map cells with the shade step 12..46 % that charts.ts hdHeat uses. */
export function heatModel(m: R.HeadModel) {
  let mx = 1
  m.depts.forEach((d) => m.grid[d].forEach((v) => (mx = Math.max(mx, v))))
  return { mx, rows: m.depts.map((d) => ({ dept: d, cells: m.grid[d].map((v) => ({ v, shade: v ? Math.round(12 + (v / mx) * 34) : 0 })), sum: m.grid[d].reduce((a, b) => a + b, 0) })), gtot: m.gtot, total: m.total }
}
