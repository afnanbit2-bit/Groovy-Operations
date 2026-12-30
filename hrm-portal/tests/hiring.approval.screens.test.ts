// The Approval card, mounted whole: what each person sees and can do on a request that waits, is approved or is declined.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { boot, flushPromises } from './helpers'

const q = (s: string) => document.querySelector<HTMLElement>(s)
const qa = (s: string) => [...document.querySelectorAll<HTMLElement>(s)]
const txt = (s: string) => (q(s)?.textContent ?? '').replace(/\s+/g, ' ').trim()
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
async function click(sel: string) {
  const el = q(sel)
  if (!el) throw new Error('no element ' + sel)
  el.click()
  await settle(3)
}
async function type(sel: string, v: string) {
  const el = q(sel) as HTMLInputElement
  el.value = v
  el.dispatchEvent(new Event('input', { bubbles: true }))
  await settle(2)
}
beforeEach(() => {
  sessionStorage.clear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})
// OP-008 waits (filed by Mustafa, ammar said yes); OP-009 is declined by afnan with a reason
const WAIT = '/openings?id=op8'
const DECL = '/openings?id=op9'

describe('a request waiting for the second owner', () => {
  it('the owner who has not answered sees Approve and Decline; the header says Pending approval; channels are locked and the status cannot be moved', async () => {
    await boot({ role: 'owner', path: WAIT, adapter: devFixtureAdapter() })
    await settle()
    expect(txt('[data-testid="hr-status"]')).toBe('Pending approval')
    expect(q('[data-testid="appr-yes"]')).toBeTruthy()
    expect(q('[data-testid="appr-no"]')).toBeTruthy()
    expect(txt('[data-testid="appr-state-ammar"]')).toMatch(/yes/i)
    expect(txt('[data-testid="hr-locked"]')).toBe('Posting channels unlock when both owners have said yes.')
    expect(q('[data-testid="hr-ad"]')).toBeNull()
    expect((q('[data-testid="hr-move"]') as HTMLSelectElement).disabled).toBe(true)
    expect(q('[data-testid="hr-history"]')).toBeTruthy()
  })
  it('Approve opens it in one step and unlocks the channels', async () => {
    await boot({ role: 'owner', path: WAIT, adapter: devFixtureAdapter() })
    await settle()
    await click('[data-testid="appr-yes"]')
    expect(txt('[data-testid="hr-status"]')).toBe('Open')
    expect(q('[data-testid="hr-locked"]')).toBeNull()
    expect(q('[data-testid="hr-ad"]')).toBeTruthy()
  })
  it('Decline asks for a reason first, then closes it with the reason shown and a way to file again', async () => {
    await boot({ role: 'owner', path: WAIT, adapter: devFixtureAdapter() })
    await settle()
    await click('[data-testid="appr-no"]')
    await click('[data-testid="appr-no-confirm"]')
    expect(q('[data-testid="appr-reason-err"]')).toBeTruthy()
    expect(txt('[data-testid="hr-status"]')).toBe('Pending approval')
    await type('[data-testid="appr-reason"]', 'Headcount is full.')
    await click('[data-testid="appr-no-confirm"]')
    expect(txt('[data-testid="hr-status"]')).toBe('Declined')
    expect(txt('[data-testid="hr-approval"]')).toContain('Headcount is full.')
    expect(q('[data-testid="appr-closed"]')).toBeTruthy()
    expect(q('[data-testid="appr-yes"]')).toBeNull()
  })
  it('a manager sees the request and where it stands but cannot approve or decline', async () => {
    await boot({ role: 'manager', user: 'arfat', path: WAIT, adapter: devFixtureAdapter() })
    await settle()
    expect(txt('[data-testid="hr-status"]')).toBe('Pending approval')
    expect(q('[data-testid="appr-yes"]')).toBeNull()
    expect(q('[data-testid="appr-no"]')).toBeNull()
  })
})

describe('a declined request', () => {
  it('shows who said no and why, takes no more answers, and offers a new request prefilled from it', async () => {
    await boot({ role: 'owner', path: DECL, adapter: devFixtureAdapter() })
    await settle()
    expect(txt('[data-testid="hr-status"]')).toBe('Declined')
    expect(txt('[data-testid="hr-approval"]')).toContain('Headcount is full until March.')
    expect(q('[data-testid="appr-yes"]')).toBeNull()
    expect(q('[data-testid="hr-locked"]')).toBeTruthy()
    await click('[data-testid="refile"]')
    expect(q('[data-testid="hr-form"]')).toBeTruthy()
    expect(txt('[data-testid="hr-form"]')).toContain('New hiring request')
    expect((q('#hr-title') as HTMLInputElement).value).toBe('Packing Assistant')
    expect(txt('[data-testid="hr-approval-hint"]')).toMatch(/both owners/)
  })
})

describe('an old request', () => {
  it('has no Approval card and behaves as before', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'owner', path: '/openings?id=op1', adapter: f })
    await settle()
    expect(q('[data-testid="hr-approval"]')).toBeNull()
    expect(q('[data-testid="hr-locked"]')).toBeNull()
    expect(q('[data-testid="hr-ad"]')).toBeTruthy()
  })
})
