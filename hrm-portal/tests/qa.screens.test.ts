// The QA test account on every screen: all of them open and show data, a plain read-only notice is on top, no write control is offered, and nothing is
// written or sent while looking. Simulated session (?devrole=qa) over the in-memory fixtures.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { boot, flushPromises, __unmountPrevious } from './helpers'
import { NAV_ITEMS } from '@/nav'
import { devFixtureAdapter } from '@/data/devFixtures'
import { READ_ONLY_TEXT } from '@/data/readOnly'
import type { FakeAdapter } from '@/data/fakeAdapter'

const WRITE_WORDS = /^(save|approve|reject|post|add|new|send|submit|start|mark|pay|close|schedule|update password|edit profile|got it|void|pause|resume|remove|confirm|create|publish|repost|pin|unpin|delete|decide|record|enter|apply|unapprove|clear|request|generate|invite|regenerate|upload|move|tick|finish|hire|offer|cancel request|expire)\b/i
/** Not writes: a link that only opens the announcements page, and the Reports favourites (a local preference in this browser, no stored data). */
const NOT_WRITES = /^post an announcement$|to favourites$/i
const ROUTES = ['/home', ...NAV_ITEMS.filter((n) => n.id !== 'home').map((n) => '/' + n.id), '/kiosk-station']

describe('QA on every screen', () => {
  afterEach(() => {
    __unmountPrevious()
    vi.restoreAllMocks()
  })
  it.each(ROUTES)('%s opens, says read only, offers no write control, writes nothing', async (path) => {
    const adapter = devFixtureAdapter({ hierarchy: true, floor: true, holidays: true, p6: true }) as FakeAdapter
    const errors: unknown[] = []
    vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a))
    const fetchSpy = vi.fn(async (..._a: unknown[]) => new Response('{}'))
    vi.stubGlobal('fetch', fetchSpy)
    const { wrapper, router } = await boot({ role: 'qa', path, adapter })
    await flushPromises()
    await new Promise((r) => setTimeout(r, 25))
    await flushPromises()
    expect(router.currentRoute.value.path, 'QA is not bounced to another page').toBe(path)
    expect(wrapper.find('[data-testid="qa-readonly"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="qa-readonly"]').text()).toBe(READ_ONLY_TEXT)
    const offered = wrapper
      .findAll('button, a.btn, input[type="submit"]')
      .filter((b) => b.attributes('disabled') === undefined && !(b.element as HTMLElement).closest('.sbf, [role="menu"], aside'))
      .map((b) => (b.text() || b.attributes('aria-label') || '').trim())
      .filter((t) => WRITE_WORDS.test(t) && !NOT_WRITES.test(t))
    expect(offered, 'write-looking controls on ' + path).toEqual([])
    expect(adapter.calls.filter((c) => ['set', 'add', 'update', 'transact'].includes(c.op))).toEqual([])
    expect(fetchSpy.mock.calls.filter((c: unknown[]) => c[1] && (c[1] as RequestInit).method && (c[1] as RequestInit).method !== 'GET')).toEqual([])
    expect(errors, 'console errors').toEqual([])
    vi.unstubAllGlobals()
  }, 20000)
})
