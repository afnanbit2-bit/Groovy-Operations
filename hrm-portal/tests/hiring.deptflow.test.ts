// "+ Create new department" on the hiring request form goes to the Departments page (Create dialog ready) and comes back with the half-filled form kept
// and the new department selected. No inline box any more.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { devFixtureAdapter } from '@/data/devFixtures'
import { useJobDraftStore, JOB_DRAFT_KEY } from '@/stores/jobDraft'
import { safeReturn } from '@/logic/departments'
import * as R from '@/logic/recruitment'
import { boot, flushPromises } from './helpers'

const q = (s: string) => document.querySelector<HTMLElement>(s)
async function settle(n = 6) {
  for (let i = 0; i < n; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
async function type(sel: string, v: string) {
  const el = q(sel) as HTMLInputElement
  if (!el) throw new Error('no element ' + sel)
  el.value = v
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
  await settle(2)
}
async function click(sel: string) {
  const el = q(sel)
  if (!el) throw new Error('no element ' + sel)
  el.click()
  await settle(3)
}
let errors: string[] = []
beforeEach(() => {
  errors = []
  sessionStorage.clear()
  vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a.map(String).join(' ')))
  vi.spyOn(console, 'warn').mockImplementation((...a) => void errors.push('warn: ' + a.map(String).join(' ')))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})
const adapter = () => devFixtureAdapter({})

describe('safeReturn', () => {
  it('keeps an in-app path and refuses anything else', () => {
    expect(safeReturn('/openings')).toBe('/openings')
    expect(safeReturn('//evil.example')).toBe('')
    expect(safeReturn('https://evil.example/x')).toBe('')
    expect(safeReturn('openings')).toBe('')
    expect(safeReturn(undefined)).toBe('')
    expect(safeReturn(['/openings'])).toBe('')
    expect(safeReturn('/open\nings')).toBe('')
  })
})

describe('job draft store', () => {
  it('saves to sessionStorage, peeks without clearing, take clears it', () => {
    setActivePinia(createPinia())
    const s = useJobDraftStore()
    expect(s.peek()).toBeNull()
    const form = { ...R.newForm(), title: 'Packer' }
    s.save({ form, editId: 'e1' })
    expect(JSON.parse(sessionStorage.getItem(JOB_DRAFT_KEY)!)).toMatchObject({ editId: 'e1', form: { title: 'Packer' } })
    setActivePinia(createPinia()) // a reload: a new store reads the same storage
    const again = useJobDraftStore()
    expect(again.peek()).toMatchObject({ editId: 'e1' })
    expect(again.peek()).not.toBeNull()
    expect(again.take()).toMatchObject({ form: { title: 'Packer' } })
    expect(sessionStorage.getItem(JOB_DRAFT_KEY)).toBeNull()
    expect(again.take()).toBeNull()
  })
  it('a damaged value reads as no draft and is removed', () => {
    sessionStorage.setItem(JOB_DRAFT_KEY, '{nope')
    setActivePinia(createPinia())
    expect(useJobDraftStore().peek()).toBeNull()
    expect(sessionStorage.getItem(JOB_DRAFT_KEY)).toBeNull()
  })
})

describe('Hiring request to Departments and back', () => {
  async function startForm() {
    const b = await boot({ role: 'owner', path: '/openings', adapter: adapter() })
    await settle()
    await click('[data-testid="new-opening"]')
    await type('#hr-title', 'Embroidery Operator')
    await type('#hr-dept', 'Stitching')
    return b
  }
  it('Create new department leaves for Departments with the dialog open and no inline box', async () => {
    const { router } = await startForm()
    await type('#hr-dept', '__new__')
    expect(q('[data-testid="pj-dept-box"]')).toBeNull()
    expect(router.currentRoute.value.path).toBe('/departments')
    expect(router.currentRoute.value.query).toMatchObject({ create: '1', return: '/openings' })
    await settle()
    expect(q('[data-testid="departments"]')).toBeTruthy()
    expect(q('[data-testid="dialog"]')).toBeTruthy()
    expect(q('#dc-name')).toBeTruthy()
    expect(JSON.parse(sessionStorage.getItem(JOB_DRAFT_KEY)!).form).toMatchObject({ title: 'Embroidery Operator', dept: 'Stitching' })
    expect(errors).toEqual([])
  })
  it('creating returns to the job form: new department selected, answers kept, draft cleared, query stripped', async () => {
    const { router } = await startForm()
    await type('#hr-dept', '__new__')
    await settle()
    await type('#dc-name', 'Embroidery')
    await click('[data-testid="dc-save"]')
    await settle()
    expect(router.currentRoute.value.path).toBe('/openings')
    expect(router.currentRoute.value.query).toEqual({})
    expect(q('[data-testid="hr-form"]')).toBeTruthy()
    expect((q('#hr-title') as HTMLInputElement).value).toBe('Embroidery Operator')
    expect((q('#hr-dept') as HTMLSelectElement).value).toBe('Embroidery')
    expect([...(q('#hr-dept') as HTMLSelectElement).options].map((o) => o.textContent)).toContain('Embroidery')
    expect(sessionStorage.getItem(JOB_DRAFT_KEY)).toBeNull()
    expect(errors).toEqual([])
  })
  it('a refused create (duplicate) stays on Departments and keeps the draft', async () => {
    const { router } = await startForm()
    await type('#hr-dept', '__new__')
    await settle()
    await type('#dc-name', 'stitching')
    await click('[data-testid="dc-save"]')
    expect(q('[data-testid="dc-err"]')!.textContent).toBe('A department called Stitching already exists')
    expect(router.currentRoute.value.path).toBe('/departments')
    expect(sessionStorage.getItem(JOB_DRAFT_KEY)).not.toBeNull()
  })
  it('Back to the job form (no create) restores the form with the old department', async () => {
    const { router } = await startForm()
    await type('#hr-dept', '__new__')
    await settle()
    await click('[data-testid="dept-back"]')
    await settle()
    expect(router.currentRoute.value.path).toBe('/openings')
    expect((q('#hr-title') as HTMLInputElement).value).toBe('Embroidery Operator')
    expect((q('#hr-dept') as HTMLSelectElement).value).toBe('Stitching')
    expect(sessionStorage.getItem(JOB_DRAFT_KEY)).toBeNull()
  })
  it('keeps every answer the owner had typed, not just the title', async () => {
    await boot({ role: 'owner', path: '/openings', adapter: adapter() })
    await settle()
    await click('[data-testid="new-opening"]')
    await type('#hr-title', 'Packer')
    await type('#hr-dept', 'Stitching')
    await type('#hr-vac', '2')
    await type('#hr-grade', 'Grade 5')
    await type('#hr-sal-min', '30000')
    await type('#hr-sal-max', '40000')
    await type('#hr-notes', 'Night shift')
    await type('#hr-dept', '__new__')
    await settle()
    await type('#dc-name', 'Embroidery')
    await click('[data-testid="dc-save"]')
    await settle()
    expect((q('#hr-dept') as HTMLSelectElement).value).toBe('Embroidery')
    expect((q('#hr-vac') as HTMLInputElement).value).toBe('2')
    expect((q('#hr-grade') as HTMLSelectElement).value).toBe('Grade 5')
    expect((q('#hr-sal-min') as HTMLInputElement).value).toBe('30000')
    expect((q('#hr-sal-max') as HTMLInputElement).value).toBe('40000')
    expect((q('#hr-notes') as HTMLTextAreaElement).value).toBe('Night shift')
  })
  it('a draft kept by the old wizard form returns as the new form without stray keys', async () => {
    sessionStorage.setItem(JOB_DRAFT_KEY, JSON.stringify({ form: { title: 'Old wizard', dept: 'Cutting', vac: '3', must: ['Overlock'], qs: [{ t: 'x' }], sources: ['Walk-in'] }, editId: '', step: 3 }))
    setActivePinia(createPinia())
    const d = useJobDraftStore().take()!
    expect(d.form).toEqual({ ...R.newForm(), title: 'Old wizard', dept: 'Cutting', vac: '3' })
    expect(Object.keys(d)).toEqual(['form', 'editId'])
  })
  it('reload on Departments: the dialog still opens and the flow still returns', async () => {
    const f = adapter()
    // first load: leave the form
    await boot({ role: 'owner', path: '/openings', adapter: f })
    await settle()
    await click('[data-testid="new-opening"]')
    await type('#hr-title', 'Reload Test')
    await type('#hr-dept', '__new__')
    await settle()
    // reload: a fresh boot straight onto the URL, storage kept
    const { router } = await boot({ role: 'owner', path: '/departments?create=1&return=/openings', adapter: f })
    await settle()
    expect(q('[data-testid="dialog"]')).toBeTruthy()
    await type('#dc-name', 'Embroidery')
    await click('[data-testid="dc-save"]')
    await settle()
    expect(router.currentRoute.value.path).toBe('/openings')
    expect((q('#hr-title') as HTMLInputElement).value).toBe('Reload Test')
    expect((q('#hr-dept') as HTMLSelectElement).value).toBe('Embroidery')
  })
  it('no draft on a typed /openings?dept=x: the list shows, nothing breaks', async () => {
    await boot({ role: 'owner', path: '/openings?dept=Embroidery', adapter: adapter() })
    await settle()
    expect(q('[data-testid="openings"]')).toBeTruthy()
    expect(q('[data-testid="hr-form"]')).toBeNull()
  })
  it('a stale draft is dropped when Openings opens without the return query', async () => {
    setActivePinia(createPinia())
    useJobDraftStore().save({ form: { ...R.newForm(), title: 'Old' }, editId: '' })
    await boot({ role: 'owner', path: '/openings', adapter: adapter() })
    await settle()
    expect(q('[data-testid="hr-form"]')).toBeNull()
    expect(sessionStorage.getItem(JOB_DRAFT_KEY)).toBeNull()
  })
})

describe('Departments?create=1 for people who cannot create', () => {
  it('manager sees the notice and a Back button, and no dialog', async () => {
    const { router } = await boot({ role: 'manager', path: '/departments?create=1&return=/openings', adapter: adapter() })
    await settle()
    expect(q('[data-testid="dept-owners-only"]')!.textContent).toBe('Only owners can create departments')
    expect(q('[data-testid="dialog"]')).toBeNull()
    expect(q('[data-testid="dept-create"]')).toBeNull()
    await click('[data-testid="dept-back"]')
    await settle()
    expect(router.currentRoute.value.path).toBe('/openings')
  })
  it('manager without ?create sees no notice', async () => {
    await boot({ role: 'manager', path: '/departments', adapter: adapter() })
    await settle()
    expect(q('[data-testid="dept-owners-only"]')).toBeNull()
    expect(q('[data-testid="dept-back"]')).toBeNull()
  })
  it('read-only QA login (writes refused): no dialog opens', async () => {
    await boot({ role: 'qa', path: '/departments?create=1&return=/openings', adapter: adapter() })
    await settle()
    expect(q('[data-testid="dialog"]')).toBeNull()
  })
  it('a hostile return value is ignored: no Back button', async () => {
    await boot({ role: 'manager', path: '/departments?create=1&return=//evil.example', adapter: adapter() })
    await settle()
    expect(q('[data-testid="dept-owners-only"]')).toBeTruthy()
    expect(q('[data-testid="dept-back"]')).toBeNull()
  })
  it('plain Departments (no query): create works as before, no navigation away', async () => {
    const { router } = await boot({ role: 'owner', path: '/departments', adapter: adapter() })
    await settle()
    await click('[data-testid="dept-create"]')
    await type('#dc-name', 'Embroidery')
    await click('[data-testid="dc-save"]')
    expect(router.currentRoute.value.path).toBe('/departments')
  })
})
