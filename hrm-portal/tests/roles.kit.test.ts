// The roles parts of the sign-up approval and of closing an exit (flags 'Roles:signup' and 'Roles:leaver'): off = the older screen, request and
// close; on = the ticked roles go with the approval, and a close asks once, afterwards, and never waits. The kit itself is a fake here.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { FakeSignupApi } from '@/api/fakeSignup'
import { HttpSignupApi, type ApproveInput } from '@/api/signup'
import { devFixtureAdapter } from '@/data/devFixtures'
import { useExitsStore } from '@/stores/exits'
import { boot } from './helpers'

const on = new Set<string>()
const area = { target: vi.fn(), ready: vi.fn(), done: vi.fn(), again: vi.fn(), stop: vi.fn() }
let opts: { onChange(l: Array<{ id: string; label: string }>): void; approve(): void }
const afterClose = vi.fn<(id: string) => Promise<string | null>>()
vi.mock('@/lib/kit', async () => {
  const { ref } = await import('vue')
  return {
    useKitPart: (k: string) => ref(on.has(k)),
    kit: () => ({ rjlSignupArea: (_h: unknown, o: typeof opts) => ((opts = o), area) }),
    rolesAfterClose: (id: string) => (on.has('Roles:leaver') ? afterClose(id) : Promise.resolve(null)),
  }
})
beforeEach(() => {
  on.clear()
  vi.clearAllMocks()
})
afterEach(() => vi.restoreAllMocks())

async function open() {
  const api = new FakeSignupApi()
  const sent: ApproveInput[] = []
  const real = api.approve.bind(api)
  api.approve = (i: ApproveInput) => (sent.push(i), real(i))
  const req = (await api.list()).find((r) => r.id === 'SR-004')!
  const { wrapper } = await boot({ role: 'owner', path: '/signup-request/' + req.id, signup: { mode: 'fake', api } })
  await flushPromises()
  return { wrapper, sent, req }
}
async function approve(wrapper: Awaited<ReturnType<typeof open>>['wrapper']) {
  await wrapper.find('[data-testid="approve"]').trigger('click')
  await flushPromises()
  const un = document.getElementById('se-un') as HTMLInputElement
  un.value = 'worker.e2'
  un.dispatchEvent(new Event('input'))
  await new Promise((r) => setTimeout(r, 260))
  await flushPromises()
  const said = document.body.querySelector('[data-testid="approve-roles"]')?.textContent?.trim() ?? null
  const go = document.body.querySelector<HTMLButtonElement>('[data-testid="approve-confirm"]')!
  go.click()
  await flushPromises()
  return said
}

describe('sign-up approval', () => {
  it('flag off: no area, no word about roles, and the request has exactly the older fields', async () => {
    const { wrapper, sent } = await open()
    expect(wrapper.find('[data-testid="roles-host"]').exists()).toBe(false)
    expect(await approve(wrapper)).toBeNull()
    expect(sent).toHaveLength(1)
    expect(Object.keys(sent[0]).sort()).toEqual(['employeeId', 'id', 'role', 'username'])
  })
  it('flag on, none ticked: said in the question, and the request is still the older one', async () => {
    on.add('Roles:signup')
    const { wrapper, sent } = await open()
    expect(wrapper.find('[data-testid="roles-host"]').exists()).toBe(true)
    expect(await approve(wrapper)).toMatch(/No roles ticked: a plain account/)
    expect('roles' in sent[0]).toBe(false)
  })
  it('flag on, two ticked: the one question names them, the request carries their ids, the area is told it is done', async () => {
    on.add('Roles:signup')
    const { wrapper, sent } = await open()
    opts.onChange([{ id: 'packing', label: 'Packing Team' }, { id: 'bundling_worker', label: 'Bundling Worker' }])
    await flushPromises()
    expect(await approve(wrapper)).toMatch(/Roles: Packing Team, Bundling Worker\. They start at the first sign-in\./)
    expect(sent[0].roles).toEqual(['packing', 'bundling_worker'])
    expect(area.done).toHaveBeenCalledWith(sent[0].username)
  })
  it('the client posts roles as it got them, and leaves the key out when there are none', async () => {
    const bodies: Array<Record<string, unknown>> = []
    const api = new HttpSignupApi(async () => 'T', (async (_u: string, i: RequestInit) => (bodies.push(JSON.parse(String(i.body))), new Response(JSON.stringify({ request: { id: 'a' }, code: 'HR-2222-22' }), { status: 200 }))) as never)
    const base = { id: 'a', employeeId: 'e', role: 'worker' as const, username: 'abc' }
    await api.approve(base).catch(() => null)
    await api.approve({ ...base, roles: ['packing'] }).catch(() => null)
    expect('roles' in bodies[0]).toBe(false)
    expect(bodies[1]).toEqual({ ...bodies[0], roles: ['packing'] })
  })
})

describe('closing an exit', () => {
  async function settled() {
    const f = devFixtureAdapter({ p6: true })
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useExitsStore()
    await s.load()
    const input = { type: 'resignation', noticeGivenDate: '2026-11-10', lastWorkingDay: '2026-12-01', reason: 'Moving to another city', noticeNote: 'Agreed with the owner' }
    expect(await s.start('EMP-0043', input)).toMatchObject({ ok: true })
    const d = f.peek('employee_exits', 'EMP-0043') as Record<string, any>
    Object.assign(d, { status: 'settled', settlement: { state: 'approved', net: 0 }, checklist: d.checklist.map((c: object) => ({ ...c, done: true, by: 'x', byName: 'x', at: 1, note: 'Settled' })) })
    await f.set('employee_exits', 'EMP-0043', d, { merge: false })
    await s.load()
    await flushPromises()
    return { s, f }
  }
  it('flag off: closed as before and nothing is asked', async () => {
    const { s, f } = await settled()
    const r = await s.close('EMP-0043', '')
    expect(r).toMatchObject({ ok: true, message: 'Exit closed. The person is now inactive.' })
    expect(await r.roles).toBeNull()
    expect(afterClose).not.toHaveBeenCalled()
    expect((f.peek('employee_exits', 'EMP-0043') as Record<string, any>).status).toBe('closed')
  })
  it('flag on: asked once after the save, and a server that never answers holds nothing up', async () => {
    on.add('Roles:leaver')
    const { s, f } = await settled()
    let was = ''
    afterClose.mockImplementation((id) => ((was = id + ' ' + (f.peek('employee_exits', id) as Record<string, any>).status), new Promise(() => {})))
    const r = await s.close('EMP-0043', '')
    expect(r.ok).toBe(true)
    expect(was).toBe('EMP-0043 closed')
    expect(afterClose).toHaveBeenCalledTimes(1)
    expect((await s.close('EMP-0043', '')).ok).toBe(false) // closed already: refused, and not asked again
    expect(afterClose).toHaveBeenCalledTimes(1)
  })
})
