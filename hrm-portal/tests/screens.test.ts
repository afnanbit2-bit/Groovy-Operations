import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import GradeBadge from '@/components/GradeBadge.vue'
import GradeSprite from '@/components/GradeSprite.vue'
import { installGradeTip } from '@/components/gradeTip'
import { boot, flushPromises } from './helpers'
import { FakeAdapter } from '@/data/fakeAdapter'
import { devFixtureAdapter } from '@/data/devFixtures'
import { FakeSignupApi } from '@/api/fakeSignup'

vi.mock('@/auth/password', async (orig) => {
  const real = await orig<typeof import('@/auth/password')>()
  return { ...real, changePassword: vi.fn(async () => '') }
})
import { changePassword } from '@/auth/password'

const text = (w: { text(): string }) => w.text().replace(/\s+/g, ' ')
const facts = (w: { findAll(s: string): Array<{ findAll(s: string): Array<{ text(): string }> }> }) => Object.fromEntries(w.findAll('.fr').map((r) => [r.findAll('span')[0].text(), r.findAll('span')[1].text()]))

describe('GradeBadge (locked Option A shield)', () => {
  it('renders each grade with its class, art symbol and an accessible label', () => {
    for (let n = 1; n <= 5; n++) {
      const w = mount(GradeBadge, { props: { grade: 'P' + n, size: 44 } })
      const el = w.get('.gb')
      expect(el.classes()).toContain('gb' + n)
      expect(el.attributes('style')).toContain('--s: 44px')
      expect(el.attributes('aria-label')).toContain('Grade P' + n)
      expect(w.html()).toContain(n === 5 ? '#lqArt' : '#gb' + n)
    }
  })
  it('P4 has the animated ring; P5 has both halos and the sweep; others have neither', () => {
    expect(mount(GradeBadge, { props: { grade: 4 } }).find('.ring').exists()).toBe(true)
    const p5 = mount(GradeBadge, { props: { grade: 5 } })
    expect(p5.find('.h1').exists() && p5.find('.h2').exists() && p5.find('.lqsw').exists()).toBe(true)
    for (const n of [1, 2, 3]) {
      const w = mount(GradeBadge, { props: { grade: n } })
      expect(w.find('.ring').exists() || w.find('.h1').exists()).toBe(false)
    }
  })
  it('no grade, no badge', () => {
    for (const g of [null, '', 'P9', undefined]) expect(mount(GradeBadge, { props: { grade: g } }).find('.gb').exists()).toBe(false)
  })
  it('the sprite carries every symbol the badges reference', () => {
    const html = mount(GradeSprite).html()
    for (const id of ['gb1', 'gb2', 'gb3', 'gb4', 'lqArt', 'lqClipR', 'lqSw']) expect(html).toContain(`id="${id}"`)
  })
})

describe('grade tooltip: focal places only', () => {
  let off: () => void
  beforeEach(() => {
    document.body.innerHTML = '<div id="h"></div>'
    off = installGradeTip()
  })
  afterEach(() => off())
  const hover = (el: Element) => el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
  function badge(props: Record<string, unknown>) {
    const w = mount(GradeBadge, { props: { grade: 3, ...props }, attachTo: document.getElementById('h')! })
    return w.get('.gb').element
  }
  it('a focal badge of yourself says "You are a P3 level GRVYIAN."', () => {
    hover(badge({ focal: true, self: true }))
    const tip = document.getElementById('gbtip')!
    expect(tip.className).toBe('on')
    expect(tip.querySelector('b')!.textContent).toBe('You are a P3 level GRVYIAN.')
  })
  it('a focal badge of someone else says "A P3 level GRVYIAN."', () => {
    hover(badge({ focal: true, self: false }))
    expect(document.querySelector('#gbtip b')!.textContent).toBe('A P3 level GRVYIAN.')
  })
  it('a non-focal badge (list row, org node) shows nothing', () => {
    hover(badge({ focal: false }))
    expect(document.getElementById('gbtip')!.className).toBe('')
  })
})

describe('My Profile', () => {
  it('shows the hero from the person\'s own records, with the stored grade and a focal badge', async () => {
    const { wrapper } = await boot({ role: 'worker', path: '/my-profile' })
    expect(wrapper.get('[data-testid=page-title]').text()).toBe('My Profile')
    expect(wrapper.get('[data-testid=hero-name]').text()).toBe('Sara Ahmed')
    expect(text(wrapper.get('[data-testid=hero]'))).toContain('Senior Merchandiser · Merchandising')
    expect(facts(wrapper)).toEqual({ 'Employee ID': 'EMP-0042', Joined: '14 Mar 2022', 'Reports to': 'Bilal Khan', Shift: '9:00 am to 6:00 pm', 'Machine ID': '17', Grade: 'P3' })
    expect(wrapper.get('[data-testid=hero] .gb').classes()).toContain('gb3')
    expect(wrapper.get('[data-testid=hero] .gb').attributes('data-focal')).toBe('1')
    expect(wrapper.findAll('.askc').map((e) => e.text())).toEqual(['Sample orders', 'Cutting dates', 'Fabric swatches'])
  })
  it('a worker session reads only own documents: employees by id, profile by uid, the profile directory; never the employee list', async () => {
    const f = devFixtureAdapter()
    await boot({ role: 'worker', path: '/my-profile', adapter: f })
    for (const c of f.calls) {
      if (c.op === 'query' && c.collection === 'employees') expect(c.where).toEqual([{ field: 'username', op: '==', value: 'dev-worker' }])
      expect(c.op === 'set').toBe(false)
    }
    expect(f.calls.some((c) => c.op === 'query' && c.collection === 'employees' && !c.where?.length)).toBe(false)
  })
  it('tabs: Overview, Attendance, Leave, Payslips, Requests, Security; the three with their own screen link to it', async () => {
    const { wrapper } = await boot({ role: 'worker', path: '/my-profile' })
    expect(wrapper.findAll('[role=tab]').map((t) => t.text())).toEqual(['Overview', 'Attendance', 'Leave', 'Payslips', 'Requests', 'Security'])
    expect(wrapper.find('[data-testid=tab-overview]').exists()).toBe(true)
    const expectLink = async (tab: string, to: string) => {
      await wrapper.get(`[data-tab="${tab}"]`).trigger('click')
      expect(text(wrapper.get('[data-testid=tab-later]'))).not.toMatch(/Phase \d/)
      expect(wrapper.get('[data-testid=tab-later-link]').attributes('href')).toMatch(new RegExp(to + '$'))
    }
    await expectLink('Attendance', '/attendance')
    await expectLink('Leave', '/leave-self')
    await expectLink('Payslips', '/payslips')
    await wrapper.get('[data-tab=Requests]').trigger('click')
    expect(text(wrapper.get('[data-testid=tab-requests]'))).toContain('No requests yet')
  })
  it('Edit profile saves banner, photo, about and ask-me ONLY to user_profiles/{uid}, merged and sanitised', async () => {
    const f = devFixtureAdapter()
    const { wrapper } = await boot({ role: 'worker', path: '/my-profile', adapter: f })
    await wrapper.get('[data-testid=edit-profile]').trigger('click')
    const drawer = document.querySelector('[data-testid=edit-drawer]')!
    expect(drawer).toBeTruthy()
    const about = document.getElementById('ed-about') as HTMLTextAreaElement
    about.value = '  Hello   team  '
    about.dispatchEvent(new Event('input'))
    ;(document.querySelectorAll('.sw8')[1] as HTMLButtonElement).click()
    const tag = document.getElementById('ed-tag') as HTMLInputElement
    tag.value = 'Zippers'
    tag.dispatchEvent(new Event('input'))
    tag.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    await flushPromises()
    ;(document.querySelector('[data-testid=save-profile]') as HTMLButtonElement).click()
    await flushPromises()
    const sets = f.calls.filter((c) => c.op === 'set')
    expect(sets).toHaveLength(1)
    expect(sets[0].collection).toBe('user_profiles')
    expect(sets[0].id).toBe('dev-worker')
    expect(sets[0].data).toMatchObject({ about: 'Hello team', banner: { a: '#0ea5e9', b: '#6366f1' }, askMe: ['Sample orders', 'Cutting dates', 'Fabric swatches', 'Zippers'], photoUrl: '', uid: 'dev-worker' })
    expect(Object.keys(sets[0].data!)).not.toContain('displayName')
    expect(document.querySelector('[data-testid=edit-drawer]')).toBeNull()
    expect(wrapper.get('[data-testid=hero-about]').text()).toBe('Hello team')
  })
  it('Security: change password calls the Firebase reauth+update path with the typed values; a failure message is shown', async () => {
    const { wrapper } = await boot({ role: 'worker', path: '/my-profile' })
    await wrapper.get('[data-tab=Security]').trigger('click')
    await wrapper.get('#p0').setValue('old-password-123')
    await wrapper.get('#p1').setValue('river-lantern-45-mango')
    await wrapper.get('#p2').setValue('river-lantern-45-mango')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(changePassword).toHaveBeenCalledWith(expect.objectContaining({ current: 'old-password-123', next: 'river-lantern-45-mango', confirm: 'river-lantern-45-mango', username: 'dev-worker' }))
    expect(wrapper.find('[data-testid=pw-ok]').exists()).toBe(true)
    vi.mocked(changePassword).mockResolvedValueOnce('Current password is incorrect.')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[data-testid=pw-error]').text()).toBe('Current password is incorrect.')
  })
  it('Sign-in devices: unknown when user_accounts is not readable; add-device is a disabled, labelled state', async () => {
    const { wrapper } = await boot({ role: 'worker', path: '/my-profile' })
    await wrapper.get('[data-tab=Security]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid=fp-unknown]').exists()).toBe(true)
    expect((wrapper.get('[data-testid=add-device]').element as HTMLButtonElement).disabled).toBe(true)
    expect(text(wrapper.get('[data-testid=devices-card]'))).toContain('arrives with sign-up')
  })
  it('Sign-in devices: reads user_accounts.fingerprintAllowed when the doc exists', async () => {
    for (const [flag, id] of [[false, 'fp-off'], [true, 'add-device']] as const) {
      const f = devFixtureAdapter()
      await f.set('user_accounts', 'dev-worker', { fingerprintAllowed: flag }, { merge: false })
      f.calls.length = 0
      const { wrapper } = await boot({ role: 'worker', path: '/my-profile', adapter: f })
      await wrapper.get('[data-tab=Security]').trigger('click')
      await flushPromises()
      expect(wrapper.find(`[data-testid=${id}]`).exists()).toBe(true)
      expect(f.calls.some((c) => c.op === 'set' && c.collection === 'user_accounts')).toBe(false)
    }
  })
})

describe('My Team and public profile', () => {
  it('draws the org chart from reportsTo and a click on a card opens that public profile', async () => {
    const { wrapper, router } = await boot({ role: 'worker', path: '/my-team' })
    expect(wrapper.find('[data-testid=orgchart]').exists()).toBe(true)
    const nodes = wrapper.findAll('.onode')
    expect(nodes.length).toBe(7)
    expect(wrapper.findAll('.orgc svg.lines path').length).toBe(6)
    expect(wrapper.findAll('.onode.me')).toHaveLength(1)
    await wrapper.get('.onode[data-p="dev-dev-manager"], .onode[data-p="dev-manager"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/public-profile/dev-manager')
    expect(wrapper.get('[data-testid=hero-name]').text()).toBe('Bilal Khan')
  })
  it('no hierarchy data: "Hierarchy not set up yet", and nothing is invented', async () => {
    for (const role of ['worker', 'owner'] as const) {
      const { wrapper } = await boot({ role, path: '/my-team', hierarchy: false })
      expect(wrapper.get('[data-testid=no-hierarchy]').text()).toContain('Hierarchy not set up yet')
      expect(wrapper.find('.onode').exists()).toBe(false)
    }
  })
  it('public profile shows only public fields: name, title, department, about, ask-me, reports-to, grade (never pay, CNIC, phone, join date)', async () => {
    const { wrapper } = await boot({ role: 'manager', path: '/public-profile/dev-EMP-0043' })
    const t = text(wrapper.get('[data-testid=hero]'))
    expect(t).toContain('Hira Siddiqui')
    expect(t).toContain('Senior Merchandiser')
    expect(facts(wrapper)).toEqual({ Department: 'Merchandising', 'Reports to': 'Bilal Khan', Grade: 'P3' })
    expect(t).toContain('Winter range')
    expect(t).not.toMatch(/Joined|2022|basic|salary|CNIC|phone|Shift|Machine|EMP-/i)
    expect(wrapper.get('[data-testid=hero] .gb').attributes('data-self')).toBe('0')
  })
  it('a worker sees others without a grade badge (employees are not readable by a worker), and with an own-grade badge on their own profile', async () => {
    const other = await boot({ role: 'worker', path: '/public-profile/dev-EMP-0043' })
    expect(other.wrapper.find('[data-testid=hero] .gb').exists()).toBe(false)
    const own = await boot({ role: 'worker', path: '/public-profile/dev-worker' })
    expect(own.wrapper.get('[data-testid=hero] .gb').attributes('data-self')).toBe('1')
  })
  it('an unknown person gives the mock\'s "Profile not found"', async () => {
    const { wrapper } = await boot({ role: 'worker', path: '/public-profile/nobody' })
    expect(wrapper.get('[data-testid=profile-missing]').text()).toContain('Profile not found')
  })
  it('the profile chip shows the grade badge (focal, self)', async () => {
    const { wrapper } = await boot({ role: 'worker', path: '/home' })
    const b = wrapper.get('[data-testid=chip] .gb')
    expect(b.attributes('data-focal')).toBe('1')
    expect(b.attributes('data-self')).toBe('1')
  })
})

describe('Sign-up Requests', () => {
  const fake = (role: 'owner' | 'manager' | 'worker') => ({ mode: 'fake' as const, api: new FakeSignupApi(role) })
  it('flag OFF (the default): an honest "backend not deployed" state, no list, no buttons', async () => {
    const { wrapper } = await boot({ role: 'owner', path: '/signup-requests', signup: { mode: 'off', api: null } })
    expect(wrapper.get('[data-testid=backend-off]').text()).toContain('Sign-up backend not deployed')
    expect(wrapper.find('[data-testid=add-request]').exists()).toBe(false)
    expect(wrapper.find('tr[data-row]').exists()).toBe(false)
  })
  it('a worker typing the URL is sent home by the nav filter (and the screen itself refuses)', async () => {
    const { router } = await boot({ role: 'worker', path: '/signup-requests', signup: fake('worker') })
    expect(router.currentRoute.value.path).toBe('/home')
  })
  it('lists requests with status chips, flags and filters', async () => {
    const { wrapper } = await boot({ role: 'owner', path: '/signup-requests', signup: fake('owner') })
    expect(wrapper.findAll('tr[data-row]').length).toBe(8)
    expect(text(wrapper.get('[data-testid=signup-requests]'))).toContain('5 sign-up requests waiting for the owner')
    await wrapper.get('[data-chip=Rejected]').trigger('click')
    expect(wrapper.findAll('tr[data-row]').length).toBe(1)
    await wrapper.get('[data-chip=All]').trigger('click')
    await wrapper.get('[data-testid=f-name]').setValue('worker e')
    expect(wrapper.findAll('tr[data-row]').length).toBe(1)
  })
  it('owner: Approve dialog validates the username, then approves through the API and shows the code once with the number on file', async () => {
    const { wrapper, router } = await boot({ role: 'owner', path: '/signup-requests', signup: fake('owner') })
    await wrapper.get('tr[data-row=SR-004]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/signup-request/SR-004')
    expect(text(wrapper.get('[data-testid=matched]'))).toContain('EMP-0235')
    await wrapper.get('[data-testid=approve]').trigger('click')
    await flushPromises()
    const approveBtn = () => document.querySelector('[data-testid=approve-confirm]') as HTMLButtonElement
    const un = document.getElementById('se-un') as HTMLInputElement
    expect(approveBtn().disabled).toBe(true)
    const type = async (v: string) => {
      un.value = v
      un.dispatchEvent(new Event('input'))
      await new Promise((r) => setTimeout(r, 260))
      await flushPromises()
    }
    await type('ab')
    expect(document.querySelector('[data-testid=username-error]')!.textContent).toBe('Use 3 to 20 characters')
    await type('Worker.E')
    expect(document.querySelector('[data-testid=username-error]')!.textContent).toBe('Lowercase letters, digits, dot and underscore only')
    await type('ammar')
    expect(document.querySelector('[data-testid=username-error]')!.textContent).toBe('That username is taken')
    expect(approveBtn().disabled).toBe(true)
    await type('worker.e')
    expect(document.querySelector('[data-testid=username-ok]')!.textContent).toBe('Username is available.')
    expect(approveBtn().disabled).toBe(false)
    approveBtn().click()
    await flushPromises()
    const code = document.querySelector('[data-testid=code-value]')!.textContent!
    expect(code).toMatch(/^HR-[2-9]{4}-[2-9A-HJKMNP-Z]{2}$/)
    expect(document.querySelector('[data-testid=code-user]')!.textContent).toBe('worker.e')
    expect(document.querySelector('[data-testid=number-on-file]')!.textContent).toBe('0304 5000004')
    expect(document.body.textContent).toContain('Valid 48 hours')
    ;(document.querySelector('[data-testid=code-dialog]')!.closest('[role=dialog]')!.querySelector('[data-close]') as HTMLButtonElement).click()
    await flushPromises()
    expect(document.querySelector('[data-testid=code-dialog]')).toBeNull()
    expect(text(wrapper.get('[data-testid=signup-request]'))).toContain('Approved')
    expect(document.body.textContent).not.toContain(code) // never shown again
  })
  it('manager: can open the request but Approve and Reject are disabled; the buttons are display only', async () => {
    const { wrapper } = await boot({ role: 'manager', path: '/signup-request/SR-004', signup: fake('manager') })
    expect((wrapper.get('[data-testid=approve]').element as HTMLButtonElement).disabled).toBe(true)
    expect((wrapper.get('[data-testid=reject]').element as HTMLButtonElement).disabled).toBe(true)
    expect(wrapper.get('[data-testid=hint]').text()).toBe('Only the owner approves sign-ups.')
  })
  it('ambiguous match: Approve stays disabled until a record is picked, and an existing login blocks it', async () => {
    const { wrapper } = await boot({ role: 'owner', path: '/signup-request/SR-001', signup: fake('owner') })
    expect(text(wrapper.get('[data-testid=signup-request]'))).toContain('Ambiguous match: 2 active employee records fit')
    expect((wrapper.get('[data-testid=approve]').element as HTMLButtonElement).disabled).toBe(true)
    await wrapper.get('input[data-pick="1"]').setValue(true)
    expect((wrapper.get('[data-testid=approve]').element as HTMLButtonElement).disabled).toBe(false)
    const login = await boot({ role: 'owner', path: '/signup-request/SR-002', signup: fake('owner') })
    expect((login.wrapper.get('[data-testid=approve]').element as HTMLButtonElement).disabled).toBe(true)
    expect(login.wrapper.get('[data-testid=hint]').text()).toBe('This employee already has an account.')
  })
  it('reject needs a reason; regenerate on a locked request shows a new code', async () => {
    const { wrapper } = await boot({ role: 'owner', path: '/signup-request/SR-004', signup: fake('owner') })
    await wrapper.get('[data-testid=reject]').trigger('click')
    ;(document.querySelector('[data-testid=reject-confirm]') as HTMLButtonElement).click()
    await flushPromises()
    expect(document.body.textContent).toContain('Write a reason first.')
    const ta = document.getElementById('se-rr') as HTMLTextAreaElement
    ta.value = 'Not a current employee.'
    ta.dispatchEvent(new Event('input'))
    ;(document.querySelector('[data-testid=reject-confirm]') as HTMLButtonElement).click()
    await flushPromises()
    expect(text(wrapper.get('[data-testid=signup-request]'))).toContain('Rejected on')
    const locked = await boot({ role: 'owner', path: '/signup-request/SR-014', signup: fake('owner') })
    expect(text(locked.wrapper.get('[data-testid=signup-request]'))).toContain('Wrong tries: 5 of 5, locked')
    await locked.wrapper.get('[data-testid=regenerate]').trigger('click')
    ;(document.querySelector('[data-testid=regen-confirm]') as HTMLButtonElement).click()
    await flushPromises()
    expect(document.querySelector('[data-testid=code-value]')!.textContent).toMatch(/^HR-/)
  })
})
