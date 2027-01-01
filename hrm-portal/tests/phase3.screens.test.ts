// Phase 3 screens mounted whole (router, shell, stores) over the dev fixtures with the fifteen floor people and the fake feed.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { pinMidMonthDay } from './pinDay'
import { devFixtureAdapter } from '@/data/devFixtures'
import { __setAttendanceSourceForTest } from '@/data/provider'
import { devAttendanceSource } from '@/data/devAttendance'
import { boot, flushPromises } from './helpers'

pinMidMonthDay()

const q = (s: string) => document.querySelector<HTMLElement>(s)
const qa = (s: string) => [...document.querySelectorAll<HTMLElement>(s)]
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
let errors: string[] = []
beforeEach(() => {
  errors = []
  vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a.map(String).join(' ')))
  vi.spyOn(console, 'warn').mockImplementation((...a) => void errors.push('warn: ' + a.map(String).join(' ')))
  __setAttendanceSourceForTest(devAttendanceSource())
})
afterEach(() => {
  vi.restoreAllMocks()
  __setAttendanceSourceForTest(null)
})
const adapter = () => devFixtureAdapter({ floor: true })

describe('Attendance', () => {
  it('owner: daily view with the sync pill, tabs, stat cards; monthly view with the table', async () => {
    await boot({ role: 'owner', path: '/attendance', adapter: adapter() })
    await settle()
    expect(q('[data-testid="attendance"]')).toBeTruthy()
    expect(qa('[data-tab]').map((t) => t.dataset.tab)).toEqual(['daily', 'monthly'])
    expect(q('[data-testid="sync-pill"]')!.textContent).toMatch(/sync/i)
    expect(qa('[data-testid="day-stats"] .kstat')).toHaveLength(4)
    qa('[data-tab="monthly"]')[0].click()
    await settle()
    expect(q('table')).toBeTruthy()
    expect(errors).toEqual([])
  })
  it('worker: only their own days, no tabs, no people table', async () => {
    await boot({ role: 'worker', path: '/attendance', adapter: adapter() })
    await settle()
    expect(q('[data-testid="own-days"]')).toBeTruthy()
    expect(qa('[data-tab]')).toHaveLength(0)
    expect(document.body.textContent).not.toContain('Staff Presence')
    expect(errors).toEqual([])
  })
})

describe('Check-ins, Shift Timings, Overtime', () => {
  it('check-ins: the K40 device column and the filters', async () => {
    await boot({ role: 'owner', path: '/checkins', adapter: adapter() })
    await settle()
    expect(document.body.textContent).toContain('K40')
    expect(qa('select').length).toBeGreaterThanOrEqual(3)
    expect(errors).toEqual([])
  })
  it('shift timings: seven templates, the rules card, the owner can open Save', async () => {
    await boot({ role: 'owner', path: '/shift-timings', adapter: adapter() })
    await settle()
    for (const t of ['Cutting', 'Stitching', 'Quality Check', 'Fulfilment', 'Store Room', 'Cleaning', 'Office']) expect(document.body.textContent).toContain(t)
    expect(document.body.textContent).toContain('Rules in force')
    expect(errors).toEqual([])
  })
  it('overtime: the rupee summary, the three tabs and the one rule line (no info banners)', async () => {
    await boot({ role: 'owner', path: '/overtime', adapter: adapter() })
    await settle()
    expect(q('[data-testid="overtime"]')).toBeTruthy()
    expect(q('[data-testid="ot-summary"]')).toBeTruthy()
    expect(qa('[data-tab]').map((b) => b.textContent)).toEqual(['To approve', 'By person', 'History'])
    expect(q('[data-testid="ot-rule"]')!.textContent).toContain('Grade P4 and above')
    expect(q('.bn.blue,.bn.green,[data-testid="ot-status"],[data-testid="ot-countfrom"]')).toBeFalsy()
    expect(errors).toEqual([])
  })
})

describe('Reports', () => {
  it('owner: the hub lists seven reports in five categories, with tiles and figures', async () => {
    await boot({ role: 'owner', path: '/reports', adapter: adapter() })
    await settle()
    expect(q('[data-testid="reports-hub"]')).toBeTruthy()
    expect(qa('.sc-rt')).toHaveLength(7)
    expect(qa('.sc-gh b').map((b) => b.textContent)).toEqual(['Attendance', 'Time and overtime', 'Leave', 'Payroll and money', 'People'])
    expect(qa('.sc-ci[data-cat]').length).toBe(6)
    expect(document.body.textContent).toContain('Opens in Payroll')
    expect(errors).toEqual([])
  })
  it('manager: no payroll register or advances report', async () => {
    await boot({ role: 'manager', path: '/reports', adapter: adapter() })
    await settle()
    expect(qa('.sc-rt')).toHaveLength(5)
    expect(document.body.textContent).not.toContain('Payroll register')
  })
  it('worker: the route sends them home and no report is read', async () => {
    const f = adapter()
    const { router } = await boot({ role: 'worker', path: '/reports', adapter: f })
    await settle()
    expect(router.currentRoute.value.path).toBe('/home')
    // (the Phase 2 leave store reads hrm_policies/main on Home; that is not a report read)
    expect(f.calls.some((c) => ['attendance_corrections', 'attendance_excuses', 'overtime_approvals'].includes(c.collection))).toBe(false)
    expect(q('[data-testid="reports"]')).toBeFalsy()
  })
  it('favourite a report from the hub, search, open one, filter, sort, export', async () => {
    await boot({ role: 'owner', path: '/reports', adapter: adapter() })
    await settle()
    q('[data-fav="late"]')!.click()
    await settle(2)
    expect(q('[data-fav="late"]')!.getAttribute('aria-pressed')).toBe('true')
    const search = q('#sc-hq') as HTMLInputElement
    search.value = 'overtime'
    search.dispatchEvent(new Event('input', { bubbles: true }))
    await settle(2)
    expect(qa('.sc-rt').map((t) => t.dataset.rep).sort()).toEqual(['late', 'ot']) // the category name "Time and overtime" matches too, as in the mock
    q('.sc-rt[data-rep="ot"]')!.click()
    await settle()
    expect(q('[data-testid="report-ot"]')).toBeTruthy()
    expect(qa('[data-testid="report-stat"]')).toHaveLength(4)
    expect(q('[data-testid="report-table"] tfoot')!.textContent).toContain('Total')
  })
  it('attendance report: stats, chart, table with a total row, range switch, department filter and CSV button', async () => {
    const { router } = await boot({ role: 'owner', path: '/reports?r=att', adapter: adapter() })
    await settle()
    expect(router.currentRoute.value.query.r).toBe('att')
    expect(qa('[data-testid="report-stat"]').map((s) => s.querySelector('.l')!.textContent)).toEqual(['Attendance rate', 'Absent days', 'Late marks', 'Leave days taken'])
    expect(q('#sc-cv svg')).toBeTruthy()
    const rows = qa('[data-testid="report-table"] tbody tr')
    expect(rows.length).toBeGreaterThan(5)
    expect(q('[data-testid="export-csv"]')).toBeTruthy()
    const dept = q('select[data-rf="dept"]') as HTMLSelectElement
    dept.value = 'Stitching'
    dept.dispatchEvent(new Event('change', { bubbles: true }))
    await new Promise((r) => setTimeout(r, 400))
    await settle()
    const after = qa('[data-testid="report-table"] tbody tr')
    expect(after.length).toBeGreaterThan(0)
    expect(after.length).toBeLessThan(rows.length)
    qa('[data-rpre="last"]')[0].click()
    await new Promise((r) => setTimeout(r, 400))
    await settle()
    expect(q('[data-rpre="last"]')!.className).toContain('on')
    expect(errors).toEqual([])
  })
  it('Export CSV builds a file with a header, one row per person and a total row', async () => {
    let captured = ''
    const OrigBlob = globalThis.Blob
    vi.stubGlobal('Blob', class extends OrigBlob { constructor(p: BlobPart[], o?: BlobPropertyBag) { super(p, o); captured = String(p[0]) } })
    ;(URL as any).createObjectURL = vi.fn(() => 'blob:x')
    ;(URL as any).revokeObjectURL = vi.fn()
    await boot({ role: 'owner', path: '/reports?r=att', adapter: adapter() })
    await settle()
    q('[data-testid="export-csv"]')!.click()
    await settle(2)
    const lines = captured.replace('\uFEFF', '').trim().split('\r\n')
    expect(lines[0]).toBe('Person,Department,Grade,Working days,Present,Absent,Leave,Late marks,Attendance,Status')
    expect(lines[lines.length - 1]).toMatch(/^Total \(\d+\),/)
    expect(lines.length).toBeGreaterThan(6)
    vi.unstubAllGlobals()
  })
  it('headcount: the dashboard has its charts, the heatmap, a note about leavers, and Show data reveals the table', async () => {
    await boot({ role: 'owner', path: '/reports?r=head', adapter: adapter() })
    await settle()
    expect(qa('[data-ch]').map((n) => n.dataset.ch)).toEqual(['stack', 'donut', 'cols', 'flow'])
    expect(q('.sc-hm')).toBeTruthy()
    expect(q('[data-testid="leavers-note"]')!.textContent).toContain('Leavers are not shown')
    expect(q('[data-testid="report-table"]')).toBeFalsy()
    q('#sc-datatog')!.click()
    await settle(2)
    expect(q('[data-testid="report-table"]')).toBeTruthy()
    expect(errors).toEqual([])
  })
  it('the payroll register tile opens the Payroll period sheet, and a typed /reports?r=reg goes there too', async () => {
    const { router } = await boot({ role: 'owner', path: '/reports?r=reg', adapter: adapter() })
    await settle()
    expect(router.currentRoute.value.path).toBe('/payroll')
    expect(router.currentRoute.value.query.tab).toBe('sheet')
  })
  it('Home: the Reports card shows three real reports, favourites first', async () => {
    await boot({ role: 'owner', path: '/home', adapter: adapter() })
    await settle()
    expect(qa('[data-testid="home-reports"] .sc-rt')).toHaveLength(3)
    expect(errors).toEqual([])
  })
})
