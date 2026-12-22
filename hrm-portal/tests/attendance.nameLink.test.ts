// Attendance: a person's name opens their Reports attendance report for this month (staff only); the link carries the EMPLOYEE ID (pid), Reports reads it.
import { describe, it, expect } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { boot } from './helpers'
import { personReportLocation, searchFromQuery, pidFromQuery, DEFAULT_FILTERS } from '@/logic/reports'

const settle = async () => { for (let i = 0; i < 6; i++) await flushPromises(); await new Promise((r) => setTimeout(r, 200)); for (let i = 0; i < 4; i++) await flushPromises() }
const q = (s: string) => document.querySelector<HTMLElement>(s)

describe('person report link: logic', () => {
  it('builds /reports?r=att&range=this&pid=<employee id>', () => {
    expect(personReportLocation('EMP-0042')).toEqual({ path: '/reports', query: { r: 'att', range: 'this', pid: 'EMP-0042' } })
    expect(personReportLocation('EMP-0042', 'last').query.range).toBe('last')
  })
  it('pidFromQuery reads a string and ignores anything else', () => {
    expect(pidFromQuery(' EMP-0042 ')).toBe('EMP-0042')
    for (const bad of [undefined, null, ['a'], 5, {}]) expect(pidFromQuery(bad)).toBe('')
    expect(DEFAULT_FILTERS.pid).toBe('')
  })
  it('searchFromQuery reads a string and ignores anything else', () => {
    expect(searchFromQuery('Ab ')).toBe('Ab')
    for (const bad of [undefined, null, ['a'], 5, {}]) expect(searchFromQuery(bad)).toBe('')
    expect(DEFAULT_FILTERS.q).toBe('')
  })
})

describe('Attendance name links', () => {
  it('worker gets no link', async () => {
    await boot({ role: 'worker', path: '/attendance' })
    await settle()
    expect(document.body.textContent).toContain('Attendance')
    expect(document.querySelectorAll('[data-testid=person-link]')).toHaveLength(0)
  })
  for (const role of ['owner', 'manager'] as const) {
    it(`${role} gets links in Cards and List that open Reports with q and This month`, async () => {
      const { router } = await boot({ role, path: '/attendance' })
      await settle()
      const links = [...document.querySelectorAll<HTMLElement>('[data-testid=person-link]')]
      expect(links.length).toBeGreaterThan(0)
      const name = links[0].textContent!.trim()
      links[0].click()
      await settle()
      expect(router.currentRoute.value.path).toBe('/reports')
      const qy = router.currentRoute.value.query
      expect(qy).toMatchObject({ r: 'att', range: 'this' })
      expect(String(qy.pid)).toMatch(/^EMP-/)
      expect(qy.q).toBeUndefined()
      expect(q('[data-rpre=this]')!.className).toContain('on')
      expect((q('[data-rf=q]') as HTMLInputElement).value).toBe(name)
    })
  }
  it('list view links too', async () => {
    await boot({ role: 'owner', path: '/attendance' })
    await settle()
    q('[data-view=list]')!.click()
    await settle()
    expect(document.querySelectorAll('[data-testid=day-list] [data-testid=person-link]').length).toBeGreaterThan(0)
  })
})

describe('Reports reads q and pid', () => {
  it('pid fills the field with that person\'s name, keeps This month and shows exactly that row', async () => {
    await boot({ role: 'owner', path: '/reports?r=att&range=this&pid=EMP-0042' })
    await settle()
    expect((q('[data-rf=q]') as HTMLInputElement).value).toBe('Sara Ahmed')
    expect(q('[data-rpre=this]')!.className).toContain('on')
    expect(document.querySelectorAll('[data-testid=report-table] tbody tr').length).toBe(1)
    expect(document.querySelector('[data-testid=report-table] tbody')!.textContent).toContain('Sara Ahmed')
  })
  it('an unknown pid is ignored: field empty, full report', async () => {
    await boot({ role: 'owner', path: '/reports?r=att&range=this&pid=NOPE-1' })
    await settle()
    expect((q('[data-rf=q]') as HTMLInputElement).value).toBe('')
    expect(document.querySelectorAll('[data-testid=report-table] tbody tr').length).toBeGreaterThan(3)
  })
  it('opens with Search person filled and This month selected', async () => {
    await boot({ role: 'owner', path: '/reports?r=att&range=this&q=Ghulam%20Mustafa%20Khan' })
    await settle()
    expect((q('[data-rf=q]') as HTMLInputElement).value).toBe('Ghulam Mustafa Khan')
    expect(q('[data-rpre=this]')!.className).toContain('on')
  })
  it('a hub-style link without q leaves Search person empty', async () => {
    await boot({ role: 'owner', path: '/reports?r=att' })
    await settle()
    expect((q('[data-rf=q]') as HTMLInputElement).value).toBe('')
  })
  it('a query change while Reports is mounted updates the filters', async () => {
    const { router } = await boot({ role: 'owner', path: '/reports?r=att&range=this&q=Ghulam' })
    await settle()
    await router.push({ path: '/reports', query: { r: 'att', range: 'last', q: 'Ab' } })
    await settle()
    expect((q('[data-rf=q]') as HTMLInputElement).value).toBe('Ab')
    expect(q('[data-rpre=last]')!.className).toContain('on')
  })
})
