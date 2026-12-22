// Follow-ups to the Attendance name link: a name opens the month ON SCREEN (this / last / Custom for older), Reports reads from+to, saved views keep the person id,
// and Escape in the type-ahead inside the mobile Filters drawer never closes the drawer. Karachi dates throughout; no clock arithmetic on local time.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { boot } from './helpers'
import { devFixtureAdapter } from '@/data/devFixtures'
import { useReportsStore } from '@/stores/reports'
import { monthRangeLink, personReportLocation, rangeLinkFromQuery, resolvePid, applyView, viewOn, DEFAULT_FILTERS, type Person, type Filters } from '@/logic/reports'

const settle = async () => { for (let i = 0; i < 6; i++) await flushPromises(); await new Promise((r) => setTimeout(r, 250)); for (let i = 0; i < 4; i++) await flushPromises() }
const q = (s: string) => document.querySelector<HTMLElement>(s)
const qa = (s: string) => [...document.querySelectorAll<HTMLElement>(s)]
const P = (id: string, name: string): Person => ({ id, name, dept: 'Cutting', grade: 2, basic: 0, joined: '', tracked: true, emp: {} })
const F = (o: Partial<Filters> = {}): Filters => ({ ...DEFAULT_FILTERS, ...o })

describe('monthRangeLink: the Reports range of a calendar month (Karachi today)', () => {
  const cases: Array<[string, string, string, string | undefined, string | undefined, string]> = [
    // today, month, range, from, to, why
    ['2026-12-22', '2026-12', 'this', undefined, undefined, 'the current month'],
    ['2026-12-22', '2026-11', 'last', undefined, undefined, 'the month before'],
    ['2026-12-22', '2026-10', 'custom', '2026-10-01', '2026-10-31', 'two months back: Custom, 31-day month'],
    ['2026-12-22', '2026-09', 'custom', '2026-09-01', '2026-09-30', 'three months back: 30-day month'],
    ['2026-12-01', '2026-12', 'this', undefined, undefined, '1 Dec is still this month'],
    ['2026-12-01', '2026-11', 'last', undefined, undefined, 'the day after 30 Nov: November is last month'],
    ['2026-12-01', '2026-10', 'custom', '2026-10-01', '2026-10-31', '1 Dec: October is older'],
    ['2026-10-31', '2026-10', 'this', undefined, undefined, '31 Oct is still this month'],
    ['2026-10-31', '2026-09', 'last', undefined, undefined, '31 Oct: September is last month'],
    ['2026-10-31', '2026-08', 'custom', '2026-08-01', '2026-08-31', '31 Oct: August is older'],
    ['2027-01-01', '2026-12', 'last', undefined, undefined, 'a new year: December is last month'],
    ['2027-01-01', '2026-11', 'custom', '2026-11-01', '2026-11-30', 'a new year: November is older'],
    ['2027-03-05', '2027-02', 'last', undefined, undefined, 'February is last month in March'],
    ['2027-04-05', '2027-02', 'custom', '2027-02-01', '2027-02-28', 'February, not a leap year'],
    ['2028-05-05', '2028-02', 'custom', '2028-02-01', '2028-02-29', 'February, leap year'],
  ]
  for (const [today, ym, range, from, to, why] of cases)
    it(`${today} + ${ym} -> ${range}${from ? ' ' + from + '..' + to : ''} (${why})`, () => {
      const l = monthRangeLink(ym, today)
      expect(l.range).toBe(range)
      expect(l.from).toBe(from)
      expect(l.to).toBe(to)
    })
  it('a bad month falls back to This month', () => {
    for (const bad of ['', '2026-13', '2026-00', 'abc', '2026-1', '2026-12-01']) expect(monthRangeLink(bad, '2026-12-22')).toEqual({ range: 'this' })
  })
})

describe('personReportLocation with a period', () => {
  it('Custom carries from and to; the named ranges do not', () => {
    expect(personReportLocation('EMP-1', { range: 'custom', from: '2026-10-01', to: '2026-10-31' })).toEqual({ path: '/reports', query: { r: 'att', range: 'custom', pid: 'EMP-1', from: '2026-10-01', to: '2026-10-31' } })
    expect(personReportLocation('EMP-1', monthRangeLink('2026-11', '2026-12-22')).query).toEqual({ r: 'att', range: 'last', pid: 'EMP-1' })
    expect(personReportLocation('EMP-1').query).toEqual({ r: 'att', range: 'this', pid: 'EMP-1' })
    expect(personReportLocation('EMP-1', 'last').query.range).toBe('last')
  })
})

describe('rangeLinkFromQuery: from and to are read and validated', () => {
  it('a valid Custom period is kept', () => {
    expect(rangeLinkFromQuery({ range: 'custom', from: '2026-10-01', to: '2026-10-31' })).toEqual({ range: 'custom', from: '2026-10-01', to: '2026-10-31' })
    expect(rangeLinkFromQuery({ range: 'custom', from: ' 2026-10-05 ', to: '2026-10-05' })).toEqual({ range: 'custom', from: '2026-10-05', to: '2026-10-05' })
  })
  it('an invalid Custom period is ignored: back to This month', () => {
    const bad: Array<Record<string, unknown>> = [
      { range: 'custom' }, { range: 'custom', from: '2026-10-01' }, { range: 'custom', to: '2026-10-31' },
      { range: 'custom', from: '2026-02-30', to: '2026-03-05' }, { range: 'custom', from: 'x', to: 'y' }, { range: 'custom', from: '2026-1-1', to: '2026-1-9' },
      { range: 'custom', from: '2026-10-31', to: '2026-10-01' }, { range: 'custom', from: '2026-01-01', to: '2026-12-31' },
      { range: 'custom', from: ['2026-10-01'], to: '2026-10-31' }, { range: 'custom', from: 5, to: 6 },
    ]
    for (const b of bad) expect(rangeLinkFromQuery(b)).toEqual({ range: 'this' })
  })
  it('from and to are ignored unless the range is custom; an unknown range is the default', () => {
    expect(rangeLinkFromQuery({ range: 'last', from: '2026-10-01', to: '2026-10-31' })).toEqual({ range: 'last' })
    expect(rangeLinkFromQuery({ range: 'nonsense', from: '2026-10-01', to: '2026-10-31' })).toEqual({ range: 'this' })
    expect(rangeLinkFromQuery({})).toEqual({ range: 'this' })
  })
  it('the 100 day limit is inclusive', () => {
    expect(rangeLinkFromQuery({ range: 'custom', from: '2026-01-01', to: '2026-04-10' }).range).toBe('custom')
    expect(rangeLinkFromQuery({ range: 'custom', from: '2026-01-01', to: '2026-04-11' }).range).toBe('this')
  })
})

describe('saved views keep the person id', () => {
  const people = [P('E1', 'Ali Raza'), P('E2', 'Ali Khan')]
  it('resolvePid: a known id fills the current name; an unknown id is dropped and the text stays', () => {
    const a = F({ pid: 'E2', q: 'old name' })
    expect(resolvePid(a, people)).toBe(true)
    expect(a).toMatchObject({ pid: 'E2', q: 'Ali Khan' })
    const b = F({ pid: 'GONE', q: 'Ali Khan' })
    expect(resolvePid(b, people)).toBe(true)
    expect(b).toMatchObject({ pid: '', q: 'Ali Khan' })
    const c = F({ q: 'Ali' })
    expect(resolvePid(c, people)).toBe(false)
    expect(c).toMatchObject({ pid: '', q: 'Ali' })
  })
  it('an old view with only q applies as a text search (no pid)', () => {
    const f = F()
    applyView(f, { f: { q: 'Ali', range: 'last' } })
    expect(f).toMatchObject({ q: 'Ali', pid: '', range: 'last' })
  })
  it('a view with a pid applies the pid; a non-string pid from storage is dropped', () => {
    const f = F()
    applyView(f, { f: { q: 'Ali Khan', pid: 'E2' } })
    expect(f.pid).toBe('E2')
    applyView(f, { f: { q: 'x', pid: 7 as unknown as string } })
    expect(f.pid).toBe('')
  })
  it('viewOn: a person view stays lit if the person was renamed; an old q view needs the same q', () => {
    const v = { label: 'Ali', f: { q: 'Ali Khan', pid: 'E2' } }
    expect(viewOn(F({ q: 'Ali Khan Jr', pid: 'E2' }), v)).toBe(true)
    expect(viewOn(F({ q: 'Ali Khan', pid: 'E1' }), v)).toBe(false)
    expect(viewOn(F({ q: 'Ali', pid: '' }), { label: 'old', f: { q: 'Ali' } })).toBe(true)
    expect(viewOn(F({ q: 'Ali', pid: 'E1' }), { label: 'old', f: { q: 'Ali' } })).toBe(false)
  })
})

describe('Reports: from and to in the link, and a saved person view', () => {
  it('range=custom with from and to opens that period', async () => {
    await boot({ role: 'owner', path: '/reports?r=att&range=custom&from=2026-10-01&to=2026-10-31' })
    await settle()
    expect(q('[data-rpre=custom]')!.className).toContain('on')
    expect((q('[data-rf=from]') as HTMLInputElement).value).toBe('2026-10-01')
    expect((q('[data-rf=to]') as HTMLInputElement).value).toBe('2026-10-31')
  })
  it('range=custom with a bad date opens This month', async () => {
    await boot({ role: 'owner', path: '/reports?r=att&range=custom&from=2026-02-30&to=2026-03-05' })
    await settle()
    expect(q('[data-rpre=this]')!.className).toContain('on')
  })
  it('changing from and to while Reports is open updates the period', async () => {
    const { router } = await boot({ role: 'owner', path: '/reports?r=att&range=this' })
    await settle()
    await router.push({ path: '/reports', query: { r: 'att', range: 'custom', from: '2026-10-01', to: '2026-10-31' } })
    await settle()
    expect(q('[data-rpre=custom]')!.className).toContain('on')
    expect((q('[data-rf=from]') as HTMLInputElement).value).toBe('2026-10-01')
  })
  it('Save view stores the pid; the chip restores the person, name in the field, one row', async () => {
    const { router } = await boot({ role: 'owner', path: '/reports?r=att&range=this&pid=EMP-0042' })
    await settle()
    q('#sc-save')!.click()
    await settle()
    const inp = q('#sc-vn') as HTMLInputElement
    inp.value = 'Sara only'
    inp.dispatchEvent(new Event('input', { bubbles: true }))
    q('#sc-vgo')!.click()
    await settle()
    const saved = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('hrm-portal.reports.v1.'))!)!)
    expect(saved.vw.att[0].f).toMatchObject({ pid: 'EMP-0042', q: 'Sara Ahmed' })
    // another person, then back through the chip
    await router.push('/reports?r=att&range=last')
    await settle()
    expect((q('[data-rf=q]') as HTMLInputElement).value).toBe('')
    const chip = qa('.chp').find((c) => c.textContent === 'Sara only')!
    chip.click()
    await settle()
    expect((q('[data-rf=q]') as HTMLInputElement).value).toBe('Sara Ahmed')
    expect(qa('[data-testid=report-table] tbody tr')).toHaveLength(1)
    expect(chip.className).toContain('on')
  })
  it('a saved view whose person is gone drops the id safely (the name stays as a text search); an old q-only view still works', async () => {
    await boot({ role: 'owner', path: '/reports?r=att&range=this' })
    await settle()
    const st = useReportsStore()
    st.prefs.vw.att = [{ label: 'Gone', f: { q: 'Nobody Here', pid: 'EMP-GONE', range: 'this' } }, { label: 'Old q', f: { q: 'Sara' } }]
    await settle()
    qa('.chp').find((c) => c.textContent === 'Gone')!.click()
    await settle()
    expect((q('[data-rf=q]') as HTMLInputElement).value).toBe('Nobody Here')
    expect(qa('[data-testid=report-table] tbody tr')).toHaveLength(0)
    qa('.chp').find((c) => c.textContent === 'Old q')!.click()
    await settle()
    expect((q('[data-rf=q]') as HTMLInputElement).value).toBe('Sara')
    expect(qa('[data-testid=report-table] tbody tr').length).toBeGreaterThanOrEqual(1)
  })
})

let afterEachRestore: (() => void) | null = null
afterEach(() => { afterEachRestore?.(); afterEachRestore = null; vi.useRealTimers() })

describe('Escape in the type-ahead inside the Filters drawer', () => {
  it('first Escape closes the list, second clears the text, the drawer stays open; Escape elsewhere in the drawer closes it', async () => {
    const mm = window.matchMedia
    window.matchMedia = ((m: string) => ({ matches: true, media: m, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => true })) as unknown as typeof window.matchMedia
    afterEachRestore = () => { window.matchMedia = mm }
    await boot({ role: 'owner', path: '/reports?r=att&range=this' })
    await settle()
    q('#sc-fopen')!.click()
    await settle()
    const dlg = () => q('[data-testid=dialog]')
    expect(dlg()).toBeTruthy()
    const input = dlg()!.querySelector<HTMLInputElement>('[data-testid=person-input]')!
    input.focus()
    input.value = 'S'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    expect(input.getAttribute('aria-expanded')).toBe('true')
    const esc = async (el: HTMLElement) => { el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await settle() }
    await esc(input)
    expect(dlg()).toBeTruthy()
    expect(input.getAttribute('aria-expanded')).toBe('false')
    expect(input.value).toBe('S')
    await esc(input)
    expect(dlg()).toBeTruthy()
    expect(input.value).toBe('')
    await esc(input) // nothing left to clear: still open
    expect(dlg()).toBeTruthy()
    await esc(dlg()!.querySelector<HTMLElement>('select')!)
    expect(dlg()).toBeNull()
  })
})

// ---------------- Attendance: the link follows the month on screen ----------------
describe('Attendance name links follow the month being viewed', { timeout: 60000 }, () => {
  // Karachi is UTC+5: 2026-11-30T19:30Z is 00:30 on 1 Dec 2026 in Karachi (UTC is still 30 Nov)
  const at = async (iso: string, path = '/attendance') => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(iso))
    sessionStorage.setItem('hrm-portal-devfloor', 'twins')
    return boot({ role: 'owner', path, adapter: devFixtureAdapter({ hierarchy: true, floor: true }) })
  }
  afterEach(() => sessionStorage.removeItem('hrm-portal-devfloor'))
  const back = async (n: number) => { for (let i = 0; i < n; i++) { q('[data-testid=prev]')!.click(); await flushPromises() } await settle() }
  const clickFirst = async (sel: string) => { const el = qa(sel)[0]; expect(el, sel).toBeTruthy(); el.click(); await settle() }
  const query = (router: { currentRoute: { value: { query: Record<string, unknown> } } }) => router.currentRoute.value.query

  it('today (1 Dec, Karachi, still 30 Nov in UTC): This month', async () => {
    const { router } = await at('2026-11-30T19:30:00Z')
    await settle()
    expect(q('[data-testid=day-label]')!.textContent).toContain('1 Dec')
    await clickFirst('[data-testid=person-link]')
    expect(query(router)).toMatchObject({ r: 'att', range: 'this' })
    expect(query(router).from).toBeUndefined()
  })
  it('the day before (30 Nov): Last month, in Cards', async () => {
    const { router } = await at('2026-11-30T19:30:00Z')
    await settle()
    await back(1)
    expect(q('[data-testid=day-label]')!.textContent).toContain('30 Nov')
    await clickFirst('[data-testid=person-link]')
    expect(query(router)).toMatchObject({ r: 'att', range: 'last' })
    expect(String(query(router).pid)).toMatch(/^EMP-/)
  })
  it('30 days back (1 Nov, the earliest day the screen offers): still Last month, in List', async () => {
    const { router } = await at('2026-11-30T19:30:00Z')
    await settle()
    await back(30)
    expect(q('[data-testid=day-label]')!.textContent).toContain('1 Nov')
    q('[data-view=list]')!.click()
    await settle()
    await clickFirst('[data-testid=day-list] [data-testid=person-link]')
    expect(query(router)).toMatchObject({ range: 'last' })
  })
  it('31 Oct is today: This month; 30 Sep (last month) from the list is Last month; New Year: 31 Dec is Last month on 1 Jan', async () => {
    const a = await at('2026-10-31T10:00:00Z')
    await settle()
    await clickFirst('[data-testid=person-link]')
    expect(query(a.router)).toMatchObject({ range: 'this' })
    const b = await at('2026-12-31T20:00:00Z') // 1 Jan 2027, 01:00 Karachi
    await settle()
    expect(q('[data-testid=day-label]')!.textContent).toContain('1 Jan')
    await back(1)
    await clickFirst('[data-testid=person-link]')
    expect(query(b.router)).toMatchObject({ range: 'last' })
  })
  it('the late list and the no-out list follow the day too', async () => {
    const { router } = await at('2026-11-30T19:30:00Z')
    await settle()
    // find a day in November that has both a late arrival and a missing punch-out link
    let found = false
    for (let i = 0; i < 20 && !found; i++) {
      await back(1)
      found = qa('[data-testid=late-card] [data-testid=person-link]').length > 0 && qa('[data-testid=noout-card] [data-testid=person-link]').length > 0
    }
    expect(found).toBe(true)
    await clickFirst('[data-testid=late-card] [data-testid=person-link]')
    expect(query(router)).toMatchObject({ range: 'last' })
    await router.push('/attendance')
    await settle()
    await back(1)
    for (let i = 0; i < 20 && !qa('[data-testid=noout-card] [data-testid=person-link]').length; i++) await back(1)
    await clickFirst('[data-testid=noout-card] [data-testid=person-link]')
    expect(query(router)).toMatchObject({ range: 'last' })
  })
  it('Monthly, this month: This month; last month: Last month; an older month: Custom with its first and last day (names AND offences)', async () => {
    const { router } = await at('2026-12-05T07:00:00Z')
    await settle()
    q('[data-tab=monthly]')!.click()
    await settle()
    await clickFirst('[data-testid=month-table] [data-testid=person-link]')
    expect(query(router)).toMatchObject({ range: 'this' })
    expect(query(router).from).toBeUndefined()
    const pick = async (ym: string) => {
      await router.push('/attendance')
      await settle()
      q('[data-tab=monthly]')!.click()
      await settle()
      const sel = q('[data-testid=month-select]') as HTMLSelectElement
      sel.value = ym
      sel.dispatchEvent(new Event('change', { bubbles: true }))
      await settle()
    }
    await pick('2026-11')
    await clickFirst('[data-testid=month-table] [data-testid=person-link]')
    expect(query(router)).toMatchObject({ range: 'last' })
    expect(query(router).from).toBeUndefined()
    // last month's offences list is linked too (the twins fixture counts from the 1st of the month before last)
    await pick('2026-11')
    expect(qa('[data-testid=out-card] [data-testid=person-link]').length).toBeGreaterThan(0)
    await clickFirst('[data-testid=out-card] [data-testid=person-link]')
    expect(query(router)).toMatchObject({ range: 'last' })
    await pick('2026-10')
    await clickFirst('[data-testid=month-table] [data-testid=person-link]')
    expect(query(router)).toMatchObject({ r: 'att', range: 'custom', from: '2026-10-01', to: '2026-10-31' })
    expect(q('[data-rpre=custom]')!.className).toContain('on')
    expect(qa('[data-testid=report-table] tbody tr')).toHaveLength(1)
    await pick('2026-02')
    await clickFirst('[data-testid=month-table] [data-testid=person-link]')
    expect(query(router)).toMatchObject({ range: 'custom', from: '2026-02-01', to: '2026-02-28' })
  })
})
