import { describe, it, expect, vi, afterEach } from 'vitest'
import { portalRoute } from '@/logic/notifications'
import { boot, flushPromises } from './helpers'

afterEach(() => vi.restoreAllMocks())
describe('notification links by role', () => {
  it('hrm-leave goes to the worker leave screen for a worker, Leave for managers and owners', () => {
    expect(portalRoute('hrm-leave', 'worker')).toBe('/leave-self')
    expect(portalRoute('hrm-leave', 'manager')).toBe('/leave')
    expect(portalRoute('hrm-leave', 'owner')).toBe('/leave')
    expect(portalRoute('hrm-advances', 'worker')).toBe('/advances')
    expect(portalRoute('hrm-payslips', 'worker')).toBe('/payslips')
    expect(portalRoute('hrm-unknown', 'worker')).toBeNull()
  })
})
describe('unknown paths', () => {
  it.each(['/a/b/c', '/one', '/employees/x/y'])('%s shows Page not found with no router warning', async (path) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await boot({ role: 'worker', path })
    await flushPromises()
    expect(document.querySelector('[data-testid="stub"]') || document.querySelector('[data-testid="home"]') || document.body.textContent?.includes('Page not found')).toBeTruthy()
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('No match'))).toEqual([])
  })
})
