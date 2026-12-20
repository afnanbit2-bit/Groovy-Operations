// Shift Timings (the per-template cards of the Policy area): every department, built-in or stored, listed under the template it really uses.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as D from '@/logic/departments'
import { devFixtureAdapter } from '@/data/devFixtures'
import { __setAdapterForTest } from '@/data/provider'
import { boot, flushPromises } from './helpers'

const cfg = (c: Partial<D.DeptConfig>): D.DeptConfig => ({ names: [], shifts: {}, custom: {}, ...c })

describe('logic: shiftGroups', () => {
  it('no stored doc: the built-in departments under their templates, Uses default empty', () => {
    const g = D.shiftGroups(cfg({}))
    expect(g.byTemplate.cutting).toEqual(['Cutting'])
    expect(g.byTemplate.office).toEqual(['Customer Support', 'E-Commerce'])
    expect(g.custom).toEqual([])
    expect(g.useDefault).toEqual([])
  })
  it('a stored department with a template joins that template next to the built-in ones', () => {
    const g = D.shiftGroups(cfg({ names: ['Embroidery'], shifts: { Embroidery: 'office' } }))
    expect(g.byTemplate.office).toEqual(['Customer Support', 'E-Commerce', 'Embroidery'])
  })
  it('a stored shift on a built-in department moves it out of its built-in template', () => {
    const g = D.shiftGroups(cfg({ shifts: { Cutting: 'office' } }))
    expect(g.byTemplate.cutting).toEqual([])
    expect(g.byTemplate.office).toContain('Cutting')
  })
  it('custom departments sit in the Custom group with their times, not under any template', () => {
    const g = D.shiftGroups(cfg({ names: ['Embroidery'], shifts: { Embroidery: 'custom' }, custom: { Embroidery: { start: '10:00', end: '18:00', lunchMinutes: 45 } } }))
    expect(g.custom).toEqual([{ name: 'Embroidery', start: '10:00', end: '18:00', lunchMinutes: 45 }])
    for (const k of Object.keys(g.byTemplate)) expect((g.byTemplate as Record<string, string[]>)[k]).not.toContain('Embroidery')
    expect(g.useDefault).toEqual([])
  })
  it('a stored department with no shift is under Uses default', () => {
    const g = D.shiftGroups(cfg({ names: ['Embroidery'] }))
    expect(g.useDefault).toEqual(['Embroidery'])
  })
  it('a broken custom entry (bad times) falls to Uses default, never throws', () => {
    const c = D.configOf({ names: ['X'], shifts: { X: 'custom' }, custom: { X: { start: '25:00', end: '18:00', lunchMinutes: 5 } } })
    expect(D.shiftGroups(c).useDefault).toEqual(['X'])
  })
})

describe('screen: Shift Timings follows the Departments page live', () => {
  const q = (s: string) => document.querySelector<HTMLElement>(s)
  async function settle() {
    for (let i = 0; i < 6; i++) await flushPromises()
    await new Promise((r) => setTimeout(r, 30))
    await flushPromises()
  }
  beforeEach(() => vi.stubEnv('VITE_RECRUITMENT_WRITE', 'live'))
  afterEach(() => { vi.unstubAllEnvs(); __setAdapterForTest(null) })

  it('shows stored departments in the right group, and a new one appears without a reload', async () => {
    const f = devFixtureAdapter({})
    await f.set('settings', 'hrm_departments', { names: ['Embroidery', 'Pressing', 'Packing'], shifts: { Embroidery: 'office', Pressing: 'custom' }, custom: { Pressing: { start: '07:00', end: '15:00', lunchMinutes: 30 } }, updatedBy: 'x', updatedAt: 1 }, { merge: false })
    const { router } = await boot({ role: 'owner', path: '/shift-timings', adapter: f })
    await settle()
    expect(q('[data-tpl="office"] .kch')!.textContent).toContain('Embroidery')
    expect(q('[data-testid="tpl-custom"]')!.textContent).toContain('Pressing')
    expect(q('[data-testid="tpl-custom"]')!.textContent).toContain('7:00 am to 3:00 pm')
    expect(q('[data-testid="tpl-default"]')!.textContent).toContain('Packing')
    // live: create one on the Departments page, come back in-app (no reload)
    await router.push('/departments')
    await settle()
    ;(q('[data-testid="dept-create"]') as HTMLElement).click()
    await settle()
    const set = async (sel: string, v: string) => { const el = q(sel) as HTMLInputElement; el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); await settle() }
    await set('#dc-name', 'Dyeing')
    await set('#dc-shift', 'stitching')
    ;(q('[data-testid="dc-save"]') as HTMLElement).click()
    await settle()
    await router.push('/shift-timings')
    await settle()
    expect(q('[data-tpl="stitching"] .kch')!.textContent).toContain('Dyeing')
  })
})
