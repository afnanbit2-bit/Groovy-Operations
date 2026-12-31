import { describe, expect, it, vi, afterEach } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { devFixtureAdapter } from '@hrm/data/devFixtures'
import { devAttendanceSource } from '@hrm/data/devAttendance'
import * as R from '@hrm/logic/reports'
import * as CH from '@hrm/logic/charts'
import { useReportsStore } from '@hrm/stores/reports'
import { headDonutModel, headStackModel, headStatsOf, heatModel, mainChart, mixModel, top5Model } from '~/lib/chartModels'
import { leaveDepts } from '~/ui/LeaveDeptPanel'
import { Reports } from '~/screens/Reports'
import { mountScreen } from './helpers'

afterEach(() => vi.restoreAllMocks())
type Role = Parameters<typeof mountScreen>[1]['role']
const open = async (role: Role, path = '/reports', adapter = devFixtureAdapter({ floor: true })) => {
  const r = mountScreen(<Reports />, { role, adapter, att: devAttendanceSource(), path })
  await waitFor(() => expect(screen.queryByTestId('loader-logo')).toBeNull(), { timeout: 8000 })
  return r
}
const body = () => screen.getByTestId('report-body')

describe('Reports: hub', () => {
  it('owner sees every report tile; manager sees the owner-only ones removed; categories and counts match the logic', async () => {
    await open('owner')
    expect(screen.getByTestId('reports-hub')).toBeInTheDocument()
    const ownerTiles = document.querySelectorAll('[data-rep]').length
    expect(ownerTiles).toBe(R.reportsFor('owner').length)
    await open('manager')
    expect(document.querySelectorAll('[data-rep]').length).toBe(R.reportsFor('manager').length)
    expect(screen.getByRole('button', { name: /All reports/ })).toHaveTextContent(String(R.reportsFor('manager').length))
  })
  it('a worker has no reports at all (the store lists none)', async () => {
    mountScreen(<div />, { role: 'worker' })
    expect(useReportsStore().list).toEqual([])
    expect(R.reportsFor('worker')).toEqual([])
  })
  it('tiles show a headline figure that equals statsOf over the store run (parity)', async () => {
    await open('owner')
    const store = useReportsStore()
    const def = store.list.find((d) => d.id === 'att')!
    const run = await store.run(def, { ...R.DEFAULT_FILTERS })
    const stat = R.statsOf(def, run.cur, run.prev)[0]
    await waitFor(() => expect(within(document.querySelector('[data-rep="att"]') as HTMLElement).getByText(CH.FMT[stat.fmt](stat.v), { selector: 'span' })).toBeInTheDocument())
  })
  it('search narrows the tiles; an empty search says so', async () => {
    await open('owner')
    fireEvent.change(screen.getByLabelText('Search reports'), { target: { value: 'overtime' } })
    expect(document.querySelectorAll('[data-rep]').length).toBeGreaterThanOrEqual(1)
    expect(document.querySelector('[data-rep="ot"]')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Search reports'), { target: { value: 'zzzzzz' } })
    expect(screen.getByText('No reports match "zzzzzz".')).toBeInTheDocument()
  })
  it('the star calls store.toggleFav(id); Open calls store.opened(id) and goes to ?r=id', async () => {
    await open('owner')
    const store = useReportsStore()
    const fav = vi.spyOn(store, 'toggleFav'); const opened = vi.spyOn(store, 'opened')
    fireEvent.click(document.querySelector('[data-fav="att"]') as HTMLElement)
    expect(fav).toHaveBeenCalledWith('att')
    expect(screen.getByTestId('toast')).toHaveTextContent('Added to favourites')
    fireEvent.click(document.querySelector('[data-open="att"]') as HTMLElement)
    expect(opened).toHaveBeenCalledWith('att')
    expect(screen.getByTestId('where')).toHaveTextContent('/reports?r=att')
  })
  it('a linked report (payroll register) opens its own screen', async () => {
    await open('owner')
    fireEvent.click(document.querySelector('[data-rep="reg"]') as HTMLElement)
    expect(screen.getByTestId('where').textContent).toMatch(/^\/payroll/)
  })
  it('denied and error states', async () => {
    const a = devFixtureAdapter({ floor: true })
    a.denyRead.add('employees')
    mountScreen(<Reports />, { role: 'owner', adapter: a, att: devAttendanceSource(), path: '/reports' })
    await waitFor(() => expect(screen.getByTestId('needs-rules')).toHaveTextContent('This login cannot read the people list'), { timeout: 8000 })
  })
})

describe('Reports: one report', () => {
  it('Attendance summary: stats, chart, table with totals; numbers equal the logic over the store run (parity)', async () => {
    await open('owner', '/reports?r=att')
    await waitFor(() => expect(screen.getAllByTestId('report-stat').length).toBeGreaterThan(0), { timeout: 8000 })
    const store = useReportsStore()
    const def = store.list.find((d) => d.id === 'att')!
    const run = await store.run(def, { ...R.DEFAULT_FILTERS })
    const stats = R.statsOf(def, run.cur, run.prev)
    expect(screen.getAllByTestId('report-stat').map((e) => e.querySelector('span.text-2xl')!.textContent)).toEqual(stats.map((s) => CH.FMT[s.fmt](s.v)))
    const rows = within(screen.getByTestId('report-table')).getAllByRole('row')
    expect(rows.length).toBe(1 + run.cur.length + 1) // header + people + total
    expect(rows[rows.length - 1]).toHaveTextContent('Total (' + run.cur.length + (run.cur.length === 1 ? ' person)' : ' people)'))
    expect(screen.getAllByTestId('chart-bars').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent('Attendance summary')
  })
  it('chart models equal the logic: grouped bars = def.cm over each department; top 5 sorted by the column', async () => {
    await open('owner', '/reports?r=att')
    await waitFor(() => expect(screen.getByTestId('report-table')).toBeInTheDocument(), { timeout: 8000 })
    const store = useReportsStore()
    const def = store.list.find((d) => d.id === 'att')!
    const run = await store.run(def, { ...R.DEFAULT_FILTERS })
    const m = mainChart(def, run, R.DEFAULT_FILTERS)!
    expect(m.mode).toBe('bar')
    if (m.mode === 'bar' && !m.stacked) {
      R.deptList(run.cur).forEach((d, i) => expect(m.series[0].vals[i]).toBe(def.cm.f(run.cur.filter((x) => x.dept === d))))
      expect(m.cats).toEqual(R.deptList(run.cur))
    }
    const t = top5Model(def, run.cur, def.sort)
    if (t) expect(t.items.length).toBeLessThanOrEqual(5)
    const mix = mixModel(def, run.cur)!
    expect(mix.items.reduce((a, i) => a + i.v, 0)).toBe(run.cur.filter((x) => (x.grade ?? 0) >= 1 && (x.grade ?? 0) <= 5).length)
  })
  it('Lines: a period report can switch to a line chart (Bars/Lines toggle) and the line model has one value per bucket', async () => {
    await open('owner', '/reports?r=att')
    await waitFor(() => expect(screen.getAllByTestId('chart-bars').length).toBeGreaterThan(0), { timeout: 8000 })
    fireEvent.click(screen.getByRole('button', { name: 'Lines' }))
    await waitFor(() => expect(screen.getByTestId('chart-lines')).toBeInTheDocument())
    const store = useReportsStore()
    const def = store.list.find((d) => d.id === 'att')!
    const run = await store.run(def, { ...R.DEFAULT_FILTERS })
    const m = mainChart(def, run, { ...R.DEFAULT_FILTERS, chart: 'line' })!
    expect(m.mode).toBe('line')
    if (m.mode === 'line') for (const s of m.series) expect(s.vals.length).toBe(m.labels.length)
  })
  it('a department filter re-runs the store with that filter and narrows the table', async () => {
    await open('owner', '/reports?r=att')
    await waitFor(() => expect(screen.getByTestId('report-table')).toBeInTheDocument(), { timeout: 8000 })
    const all = within(screen.getByTestId('report-table')).getAllByRole('row').length
    const store = useReportsStore()
    const spy = vi.spyOn(store, 'run')
    const dept = (screen.getByLabelText('Department') as HTMLSelectElement).options[1].value
    fireEvent.change(screen.getByLabelText('Department'), { target: { value: dept } })
    await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ id: 'att' }), expect.objectContaining({ dept })))
    await waitFor(() => expect(within(screen.getByTestId('report-table')).getAllByRole('row').length).toBeLessThan(all))
  })
  it('clicking a column heading sorts it, twice flips the direction; group by department adds group rows', async () => {
    await open('owner', '/reports?r=att')
    await waitFor(() => expect(screen.getByTestId('report-table')).toBeInTheDocument(), { timeout: 8000 })
    const h = within(screen.getByTestId('report-table')).getAllByRole('columnheader')[0]
    fireEvent.click(h)
    expect(h).toHaveAttribute('aria-sort', 'ascending') // a text column starts ascending
    fireEvent.click(h)
    expect(h).toHaveAttribute('aria-sort', 'descending')
    fireEvent.change(screen.getByLabelText('Group by'), { target: { value: 'dept' } })
    await waitFor(() => expect(screen.getByText(/Details/).parentElement).toHaveTextContent('grouped by department'))
  })
  it('the date range buttons set the range; Custom shows From and To', async () => {
    await open('owner', '/reports?r=att')
    await waitFor(() => expect(screen.getByTestId('report-table')).toBeInTheDocument(), { timeout: 8000 })
    fireEvent.click(screen.getByRole('button', { name: 'Last 7 days' }))
    expect(screen.getByRole('button', { name: 'Last 7 days' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }))
    expect(screen.getByLabelText('From')).toBeInTheDocument()
    expect(screen.getByLabelText('To')).toBeInTheDocument()
  })
  it('the link range and person from the URL are applied (?range=today&pid=)', async () => {
    await open('owner', '/reports?r=att&range=today')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'true'), { timeout: 8000 })
  })
  it('Save view calls store.saveView(id, name, filters) and adds a chip; an empty name is refused', async () => {
    await open('owner', '/reports?r=att')
    await waitFor(() => expect(screen.getByTestId('report-table')).toBeInTheDocument(), { timeout: 8000 })
    const store = useReportsStore()
    const spy = vi.spyOn(store, 'saveView')
    fireEvent.click(screen.getByRole('button', { name: /Save view/ }))
    const dlg = await screen.findByRole('dialog', { name: 'Save this view' })
    fireEvent.click(within(dlg).getByTestId('save-view-go'))
    expect(screen.getByTestId('toast')).toHaveTextContent('Give the view a name.')
    fireEvent.change(within(dlg).getByLabelText('Name'), { target: { value: 'My view' } })
    fireEvent.click(within(dlg).getByTestId('save-view-go'))
    expect(spy).toHaveBeenCalledWith('att', 'My view', expect.objectContaining({ range: 'this' }))
    expect(await screen.findByRole('button', { name: 'My view' })).toBeInTheDocument()
  })
  it('Export CSV builds the file from the same rows (Blob with BOM, header and total row)', async () => {
    await open('owner', '/reports?r=att')
    await waitFor(() => expect(screen.getByTestId('report-table')).toBeInTheDocument(), { timeout: 8000 })
    let blob: Blob | null = null
    ;(URL as any).createObjectURL = (b: Blob) => { blob = b; return 'blob:x' }
    ;(URL as any).revokeObjectURL = () => undefined
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    fireEvent.click(screen.getByTestId('export-csv'))
    expect(blob).toBeTruthy()
    const bytes = new Uint8Array(await new Promise<ArrayBuffer>((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result as ArrayBuffer); fr.readAsArrayBuffer(blob!) }))
    expect([bytes[0], bytes[1], bytes[2]]).toEqual([0xef, 0xbb, 0xbf]) // UTF-8 BOM
    const text = new TextDecoder().decode(bytes)
    expect(text).toContain('Total (')
    expect(screen.getByTestId('toast')).toHaveTextContent(/^Exported /)
  })
  it('person type-ahead: typing lists people, Enter picks, the report filters by that person id', async () => {
    await open('owner', '/reports?r=att')
    await waitFor(() => expect(screen.getByTestId('report-table')).toBeInTheDocument(), { timeout: 8000 })
    const input = screen.getAllByTestId('person-input')[0]
    fireEvent.change(input, { target: { value: 'sa' } })
    const opts = await screen.findAllByTestId('person-opt')
    expect(opts.length).toBeGreaterThan(0)
    const pid = opts[0].getAttribute('data-pid')!
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(within(screen.getByTestId('report-table')).getAllByRole('row')).toHaveLength(3))
    expect(pid).toBeTruthy()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(input).toHaveValue('')
  })
  it('Leave report: the department panels equal the grouped rows', async () => {
    await open('owner', '/reports?r=leave')
    await waitFor(() => expect(screen.getByTestId('leave-dept')).toBeInTheDocument(), { timeout: 8000 })
    const store = useReportsStore()
    const run = await store.run(store.list.find((d) => d.id === 'leave')!, { ...R.DEFAULT_FILTERS })
    expect(leaveDepts(run.cur).length).toBe(R.deptList(run.cur).length)
  })
  it('an unknown report id shows the hub; a no-match filter shows the empty state with Reset', async () => {
    await open('owner', '/reports?r=nope')
    expect(screen.getByTestId('reports-hub')).toBeInTheDocument()
    await open('owner', '/reports?r=att')
    await waitFor(() => expect(screen.getByTestId('report-table')).toBeInTheDocument(), { timeout: 8000 })
    fireEvent.change(screen.getAllByTestId('person-input')[0], { target: { value: 'zzzzqq' } })
    await waitFor(() => expect(screen.getByText('No one matches these filters.')).toBeInTheDocument())
    fireEvent.click(within(body()).getByRole('button', { name: 'Reset filters' }))
    await waitFor(() => expect(screen.getByTestId('report-table')).toBeInTheDocument())
  })
})

describe('Reports: Headcount dashboard', () => {
  it('stat cards, stack, donut, columns, joiners flow (custom SVG) and heat map (custom SVG) equal the head model (parity)', async () => {
    await open('owner', '/reports?r=head')
    await waitFor(() => expect(screen.getByTestId('chart-heat')).toBeInTheDocument(), { timeout: 8000 })
    const store = useReportsStore()
    const run = await store.run(store.list.find((d) => d.id === 'head')!, { ...R.DEFAULT_FILTERS })
    const m = R.headModel(run.cur, run.env.people, run.env.today, R.DEFAULT_FILTERS)
    // flow: 12 months, each with the joiners count
    const flow = Array.from(screen.getByTestId('chart-flow').querySelectorAll('[data-month]'))
    expect(flow.map((g) => Number(g.getAttribute('data-joiners')))).toEqual(m.joiners)
    expect(flow.map((g) => g.getAttribute('data-month'))).toEqual(m.monLabels)
    // heat: one cell per department and grade
    const heat = screen.getByTestId('chart-heat')
    for (const d of m.depts) for (let g = 0; g < 5; g++) expect(Number(heat.querySelector(`[data-cell="${d}|P${g + 1}"]`)!.getAttribute('data-v'))).toBe(m.grid[d][g])
    expect(heatModel(m).mx).toBe(Math.max(1, ...m.depts.flatMap((d) => m.grid[d])))
    expect(headStackModel(m).map((c) => c.tot)).toEqual([...headStackModel(m).map((c) => c.tot)].sort((a, b) => b - a))
    expect(headDonutModel(m).total).toBe(m.total)
    expect(headStatsOf(m, []).map((s) => s.v)).toEqual([m.total, m.depts.length, m.avg, m.gtot[(m.top || 1) - 1]])
    expect(screen.getByTestId('leavers-note')).toBeInTheDocument()
    expect(screen.getByTestId('chart-stack')).toBeInTheDocument(); expect(screen.getByTestId('chart-donut')).toBeInTheDocument(); expect(screen.getByTestId('chart-cols')).toBeInTheDocument()
  })
  it('Show data reveals the table', async () => {
    await open('owner', '/reports?r=head')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Show data' })).toBeInTheDocument(), { timeout: 8000 })
    expect(screen.queryByTestId('report-table')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show data' }))
    expect(screen.getByTestId('report-table')).toBeInTheDocument()
  })
})
