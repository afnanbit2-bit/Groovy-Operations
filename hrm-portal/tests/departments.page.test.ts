// Departments page: the store (what is written, who may) and the screen mounted whole in the dev simulation.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { __setSessionForTest } from '@/auth/session'
import { __setAdapterForTest } from '@/data/provider'
import { devFixtureAdapter } from '@/data/devFixtures'
import { FakeAdapter } from '@/data/fakeAdapter'
import { useDepartmentsStore } from '@/stores/departments'
import { findItem } from '@/nav'
import { boot, flushPromises } from './helpers'

const q = (s: string) => document.querySelector<HTMLElement>(s)
const qa = (s: string) => [...document.querySelectorAll<HTMLElement>(s)]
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
async function click(sel: string | HTMLElement) {
  const el = typeof sel === 'string' ? q(sel) : sel
  if (!el) throw new Error('no element ' + sel)
  el.click()
  await settle(3)
}
const W = (f: FakeAdapter) => f.calls.filter((c) => c.op === 'set' || c.op === 'add' || c.op === 'update')
const stored = async (f: FakeAdapter) => (await f.get('settings', 'hrm_departments')) as Record<string, unknown> | null
const seed = (f: FakeAdapter, d: Record<string, unknown>) => f.set('settings', 'hrm_departments', d, { merge: false })
const row = (n: string) => document.querySelector<HTMLElement>(`[data-dept="${n}"]`)!

let errors: string[] = []
beforeEach(() => {
  errors = []
  vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a.map(String).join(' ')))
  vi.spyOn(console, 'warn').mockImplementation((...a) => void errors.push('warn: ' + a.map(String).join(' ')))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  __setAdapterForTest(null)
})

describe('nav', () => {
  it('Departments sits under People, for owners and managers, not workers', () => {
    expect(findItem('departments')).toMatchObject({ ws: 'people', title: 'Departments' })
    expect(findItem('departments')!.worker).toBeFalsy()
  })
})

describe('store', () => {
  function sign(role: 'owner' | 'manager', username: string, dev = false) {
    setActivePinia(createPinia())
    __setSessionForTest({ status: 'signedIn', uid: 'u-' + username, username, email: username + '@groovy.op', name: username, title: '', role, rawRole: role, empId: null, source: dev ? 'dev' : 'claims', dev })
  }
  let f: FakeAdapter
  beforeEach(() => {
    f = devFixtureAdapter({})
    __setAdapterForTest(f)
  })
  const live = () => vi.stubEnv('VITE_RECRUITMENT_WRITE', 'live')
  const none: never[] = []

  it('switch off: nothing is written; manager: owners only', async () => {
    vi.stubEnv('VITE_RECRUITMENT_WRITE', 'off')
    sign('owner', 'afnan')
    const st = useDepartmentsStore()
    const r = await st.create('Embroidery', 'office', undefined, [])
    expect(r.ok).toBe(false)
    expect(W(f)).toHaveLength(0)
    live()
    sign('manager', 'mustafa')
    const m = await useDepartmentsStore().create('Embroidery', 'office', undefined, [])
    expect(m).toEqual({ ok: false, message: 'Only owners can change departments.' })
    expect(W(f)).toHaveLength(0)
  })

  it('create writes names, shifts and custom additively and keeps what was stored', async () => {
    live()
    await seed(f, { names: ['Alpha'], shifts: { Alpha: 'office' }, custom: {}, updatedBy: 'x', updatedAt: 1 })
    sign('owner', 'afnan')
    const st = useDepartmentsStore()
    const r = await st.create('Embroidery', 'custom', { start: '10:00', end: '18:00', lunchMinutes: '45' }, ['Alpha'])
    expect(r.ok).toBe(true)
    expect(await stored(f)).toMatchObject({ names: ['Alpha', 'Embroidery'], shifts: { Alpha: 'office', Embroidery: 'custom' }, custom: { Embroidery: { start: '10:00', end: '18:00', lunchMinutes: 45 } }, updatedBy: 'afnan' })
  })

  it('duplicate (any case) and bad custom times are refused with nothing written', async () => {
    live()
    sign('owner', 'afnan')
    const st = useDepartmentsStore()
    const before = W(f).length
    expect(await st.create('stitching', '', undefined, ['Stitching'])).toEqual({ ok: false, message: 'A department called Stitching already exists' })
    expect((await st.create('Embroidery', 'custom', { start: '18:00', end: '10:00', lunchMinutes: 30 }, [])).ok).toBe(false)
    expect(W(f).length).toBe(before)
  })

  it('setShift on a built-in department stores a shift; clearing removes it', async () => {
    live()
    sign('owner', 'afnan')
    const st = useDepartmentsStore()
    expect((await st.setShift('Cutting', 'office')).ok).toBe(true)
    expect((await stored(f))!.shifts).toEqual({ Cutting: 'office' })
    expect((await st.setShift('Cutting', '')).ok).toBe(true)
    expect((await stored(f))!.shifts).toBeUndefined() // no shifts left: the document is names-only again
  })

  it('rename and remove are blocked while the department has people, and for built-in ones', async () => {
    live()
    await seed(f, { names: ['Alpha', 'Beta'], shifts: { Beta: 'office' }, custom: {}, updatedBy: 'x', updatedAt: 1 })
    sign('owner', 'afnan')
    const st = useDepartmentsStore()
    const ppl = [{ department: 'Alpha' }, { department: 'alpha' }, { department: 'Alpha', status: 'inactive' }]
    expect(await st.rename('Alpha', 'Gamma', ppl, ['Alpha', 'Beta'])).toEqual({ ok: false, message: 'Has 2 people' })
    expect(await st.remove('Alpha', ppl)).toEqual({ ok: false, message: 'Has 2 people' })
    expect((await st.remove('Cutting', none)).ok).toBe(false)
    expect((await st.rename('Cutting', 'Cut', none, ['Cutting'])).ok).toBe(false)
    expect((await stored(f))!.names).toEqual(['Alpha', 'Beta'])
    // empty ones work, and the shift moves with a rename
    expect((await st.rename('Beta', 'Delta', ppl, ['Alpha', 'Beta'])).ok).toBe(true)
    expect(await stored(f)).toMatchObject({ names: ['Alpha', 'Delta'], shifts: { Delta: 'office' } })
    expect((await stored(f))!.shifts).not.toHaveProperty('Beta')
    expect((await st.rename('Delta', 'alpha', ppl, ['Alpha', 'Delta'])).message).toBe('A department called Alpha already exists')
    expect((await st.remove('Delta', ppl)).ok).toBe(true)
    expect(await stored(f)).toMatchObject({ names: ['Alpha'] })
    expect((await stored(f))!.shifts).toBeUndefined()
  })
})

describe('screen', () => {
  const adapter = () => devFixtureAdapter({})
  it('default shift select carries the full selected text as title (narrow screens truncate it)', async () => {
    const f = adapter()
    await boot({ role: 'owner', path: '/departments', adapter: f })
    await settle()
    const sel = row('Cutting').querySelector('[data-shift]') as HTMLSelectElement
    expect(sel.title).toBe(sel.selectedOptions[0].textContent)
    expect(sel.title.length).toBeGreaterThan(5)
  })

  it('owner: table, built-in shifts, people counts, locked Remove with tooltip', async () => {
    const f = adapter()
    await boot({ role: 'owner', path: '/departments', adapter: f })
    await settle()
    expect(q('[data-testid="departments"]')).toBeTruthy()
    expect(qa('[data-testid="dept-head"] span').map((s) => s.textContent).slice(0, 3)).toEqual(['Department', 'Default shift', 'People'])
    expect(qa('[data-dept]').map((r) => r.dataset.dept)).toEqual(expect.arrayContaining(['Cutting', 'Stitching', 'Management', 'Merchandising']))
    expect((row('Cutting').querySelector('[data-shift]') as HTMLSelectElement).value).toBe('cutting')
    const opt = [...(row('Cutting').querySelector('[data-shift]') as HTMLSelectElement).options].map((o) => o.textContent)
    expect(opt).toContain('Office: 9:00 am to 5:00 pm')
    expect(opt.at(-1)).toBe('Custom')
    const mgmt = row('Management')
    const n = Number(mgmt.querySelector('[data-people]')!.textContent)
    expect(n).toBeGreaterThan(0)
    const rm = mgmt.querySelector<HTMLButtonElement>('[data-remove]')!
    expect(rm.disabled).toBe(true)
    expect(rm.title).toBe(`Has ${n} ${n === 1 ? 'person' : 'people'}`)
    expect(row('Cutting').textContent).not.toMatch(/[\u2013\u2014]/)
    expect(errors).toEqual([])
  })

  it('owner: a department with no shift says so; picking one saves it', async () => {
    const f = adapter()
    await boot({ role: 'owner', path: '/departments', adapter: f })
    await settle()
    expect(row('Management').textContent).toContain('No shift set, uses default')
    await type('[data-dept="Management"] [data-shift]', 'office')
    expect(await stored(f)).toMatchObject({ shifts: { Management: 'office' } })
    expect(row('Management').textContent).not.toContain('No shift set')
  })

  it('owner: Create department dialog, duplicate error, custom times, saved row appears', async () => {
    const f = adapter()
    await boot({ role: 'owner', path: '/departments', adapter: f })
    await settle()
    await click('[data-testid="dept-create"]')
    expect(q('[data-testid="dialog"]')).toBeTruthy()
    await click('[data-testid="dc-save"]')
    expect(q('[data-testid="dc-err"]')!.textContent).toBe('Enter a department name.')
    await type('#dc-name', ' stitching ')
    await click('[data-testid="dc-save"]')
    expect(q('[data-testid="dc-err"]')!.textContent).toBe('A department called Stitching already exists')
    await type('#dc-name', 'Embroidery')
    await type('#dc-shift', 'custom')
    expect(q('#dc-start')).toBeTruthy()
    await type('#dc-start', '10:00')
    await type('#dc-end', '18:00')
    await type('#dc-lunch', '45')
    await click('[data-testid="dc-save"]')
    expect(q('[data-testid="dialog"]')).toBeNull()
    expect(await stored(f)).toMatchObject({ names: ['Embroidery'], shifts: { Embroidery: 'custom' }, custom: { Embroidery: { start: '10:00', end: '18:00', lunchMinutes: 45 } } })
    expect(row('Embroidery').textContent).toContain('10:00 am to 6:00 pm')
    expect(errors).toEqual([])
  })

  it('owner: rename an empty stored department; rename is blocked when it has people', async () => {
    const f = adapter()
    await seed(f, { names: ['Embroidery'], shifts: { Embroidery: 'office' }, custom: {}, updatedBy: 'x', updatedAt: 1 })
    await boot({ role: 'owner', path: '/departments', adapter: f })
    await settle()
    expect(row('Management').querySelector<HTMLButtonElement>('[data-rename]')!.disabled).toBe(true)
    expect(row('Management').querySelector<HTMLButtonElement>('[data-rename]')!.title).toMatch(/^Has \d+ (person|people)$/)
    await click(row('Embroidery').querySelector<HTMLElement>('[data-rename]')!)
    await type('#dr-name', 'Embroidery Unit')
    await click('[data-testid="dr-save"]')
    expect(await stored(f)).toMatchObject({ names: ['Embroidery Unit'], shifts: { 'Embroidery Unit': 'office' } })
    await click(row('Embroidery Unit').querySelector<HTMLElement>('[data-remove]')!)
    expect(q('[data-testid="dr-confirm"]')).toBeTruthy()
    await click('[data-testid="dr-confirm"]')
    expect((await stored(f))!.names).toEqual([])
    expect(errors).toEqual([])
  })

  it('manager: reads only, no Create button, shift pickers disabled', async () => {
    const f = adapter()
    await boot({ role: 'manager', path: '/departments', adapter: f })
    await settle()
    expect(q('[data-testid="departments"]')).toBeTruthy()
    expect(q('[data-testid="dept-create"]')).toBeNull()
    expect(document.body.textContent).toContain('Only owners can create, rename or remove departments')
    expect((row('Cutting').querySelector('[data-shift]') as HTMLSelectElement).disabled).toBe(true)
    expect(row('Cutting').querySelector('[data-remove]')).toBeNull()
    expect(W(f)).toHaveLength(0)
  })

  it('worker is sent home', async () => {
    await boot({ role: 'worker', path: '/departments', adapter: adapter() })
    await settle()
    expect(q('[data-testid="departments"]')).toBeNull()
  })
})

describe('store: a failed read never wipes the stored document', () => {
  it('create, setShift, rename and remove refuse when the live read fails', async () => {
    vi.stubEnv('VITE_RECRUITMENT_WRITE', 'live')
    const f = devFixtureAdapter({})
    __setAdapterForTest(f)
    await seed(f, { names: ['Alpha', 'Beta'], shifts: { Alpha: 'office' }, custom: {}, updatedBy: 'x', updatedAt: 1 })
    setActivePinia(createPinia())
    __setSessionForTest({ status: 'signedIn', uid: 'u-o', username: 'afnan', email: 'a@groovy.op', name: 'a', title: '', role: 'owner', rawRole: 'owner', empId: null, source: 'claims', dev: false })
    const st = useDepartmentsStore()
    const get = vi.spyOn(f, 'get').mockRejectedValue(new Error('network down'))
    const before = W(f).length
    for (const r of [await st.create('Gamma', '', undefined, ['Alpha', 'Beta']), await st.setShift('Alpha', 'office'), await st.rename('Beta', 'Delta', [], ['Alpha', 'Beta']), await st.remove('Beta', [])]) {
      expect(r.ok).toBe(false)
      expect((r as { message: string }).message).toMatch(/nothing was changed/)
    }
    expect(W(f).length).toBe(before)
    get.mockRestore()
    expect(await stored(f)).toMatchObject({ names: ['Alpha', 'Beta'], shifts: { Alpha: 'office' } })
  })
})
