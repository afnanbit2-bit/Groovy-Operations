// The portal's server-synced clock (src/lib/serverClock.ts, mirror of js/hrm.js hrmServerNow / hrmSyncServerClock / hrmEnsureServerClock) and one
// rule-checked store write (shift_requests create) built from it. Nothing here touches Firebase or the network.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { serverNow, syncServerClock, ensureServerClock, resetServerClock, clockOffsetFromResponse, CLOCK_URL } from '@/lib/serverClock'
import { boot, flushPromises } from './helpers'

const HOUR = 3600000
const replyWith = (offsetMs: number) => vi.fn(async () => ({ headers: { get: (k: string) => (k.toLowerCase() === 'date' ? new Date(Date.now() + offsetMs).toUTCString() : null) } }))

beforeEach(() => resetServerClock())
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  resetServerClock()
})

describe('serverNow / syncServerClock / ensureServerClock', () => {
  it('is Date.now() until a sync succeeds', () => {
    const t = Date.now()
    expect(Math.abs(serverNow() - t)).toBeLessThan(50)
  })
  it('is always a whole number, even when the measured offset carries half a millisecond (rules need an int stamp)', async () => {
    const vi_now = vi.spyOn(Date, 'now')
    vi_now.mockReturnValueOnce(1000).mockReturnValueOnce(1001) // odd round trip: offset gets a .5
    vi.stubGlobal('fetch', vi.fn(async () => ({ headers: { get: () => new Date(5000000).toUTCString() } })))
    await syncServerClock()
    vi_now.mockReturnValue(2000)
    expect(Number.isInteger(serverNow())).toBe(true)
    vi_now.mockRestore()
  })
  it('takes the offset from the Date header (1 s resolution) of a no-store GET of /version.json', async () => {
    const f = replyWith(2 * HOUR)
    vi.stubGlobal('fetch', f)
    await syncServerClock()
    expect(f).toHaveBeenCalledWith(CLOCK_URL, expect.objectContaining({ method: 'GET', cache: 'no-store' }))
    expect(CLOCK_URL).toBe('/version.json')
    expect(Math.abs(serverNow() - (Date.now() + 2 * HOUR))).toBeLessThan(3000)
  })
  it('a failure (fetch throws, no Date header, bad Date) leaves the offset at 0', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    await syncServerClock()
    vi.stubGlobal('fetch', vi.fn(async () => ({ headers: { get: () => null } })))
    await syncServerClock()
    vi.stubGlobal('fetch', vi.fn(async () => ({ headers: { get: () => 'not a date' } })))
    await syncServerClock()
    expect(Math.abs(serverNow() - Date.now())).toBeLessThan(50)
  })
  it('a failure after a good sync keeps the last offset', async () => {
    vi.stubGlobal('fetch', replyWith(HOUR))
    await syncServerClock()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    await syncServerClock()
    expect(Math.abs(serverNow() - (Date.now() + HOUR))).toBeLessThan(3000)
  })
  it('ensureServerClock syncs once when never synced, then not again inside 10 minutes', async () => {
    const f = replyWith(HOUR)
    vi.stubGlobal('fetch', f)
    await ensureServerClock()
    await ensureServerClock()
    await ensureServerClock()
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('ensureServerClock syncs again once the last sync is older than 10 minutes', async () => {
    const f = replyWith(HOUR)
    vi.stubGlobal('fetch', f)
    await ensureServerClock()
    const real = Date.now
    vi.spyOn(Date, 'now').mockImplementation(() => real() + 11 * 60000)
    await ensureServerClock()
    expect(f).toHaveBeenCalledTimes(2)
  })
  it('concurrent syncs share one request', async () => {
    const f = replyWith(HOUR)
    vi.stubGlobal('fetch', f)
    await Promise.all([syncServerClock(), syncServerClock(), ensureServerClock()])
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('clockOffsetFromResponse: server time + half the round trip - receive time; unusable input is null', () => {
    const date = new Date(1_700_000_000_000).toUTCString()
    expect(clockOffsetFromResponse(date, 1_699_999_990_000, 1_699_999_990_200)).toEqual({ offset: 1_700_000_000_000 + 100 - 1_699_999_990_200, rtt: 200 })
    expect(clockOffsetFromResponse('', 1, 2)).toBeNull()
    expect(clockOffsetFromResponse(date, 5, 2)).toBeNull()
  })
})

describe('a rule-checked store write uses the server clock', () => {
  const WRITES = ['set', 'add']
  async function settle(n = 6) {
    for (let i = 0; i < n; i++) await flushPromises()
    await new Promise((r) => setTimeout(r, 40))
    await flushPromises()
  }
  const make = async (offsetMs: number | null) => {
    if (offsetMs === null) vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    else vi.stubGlobal('fetch', replyWith(offsetMs))
    const a = devFixtureAdapter()
    await boot({ role: 'owner', path: '/shift-requests', adapter: a })
    await settle()
    const { useShiftRequestsStore } = await import('@/stores/shiftRequests')
    return { a, s: useShiftRequestsStore() }
  }
  const input = { empId: 'EMP-0046', shift: 'stitching', from: '2026-12-21', to: '2026-12-22', why: 'Needed on the stitching floor.' }
  it('createdAt follows a PC clock that is 2 hours slow', async () => {
    resetServerClock()
    const { a, s } = await make(2 * HOUR)
    const before = Date.now()
    expect((await s.create(input)).ok).toBe(true)
    const adds = a.calls.filter((c) => c.collection === 'shift_requests' && WRITES.includes(c.op))
    expect(adds).toHaveLength(1)
    const at = (adds[0].data as { createdAt: number }).createdAt
    expect(at - before).toBeGreaterThan(2 * HOUR - 5000)
    expect(at - before).toBeLessThan(2 * HOUR + 5000)
  })
  it('createdAt is the plain PC time when the sync fails', async () => {
    resetServerClock()
    const { a, s } = await make(null)
    const before = Date.now()
    expect((await s.create(input)).ok).toBe(true)
    const adds = a.calls.filter((c) => c.collection === 'shift_requests' && WRITES.includes(c.op))
    const at = (adds[0].data as { createdAt: number }).createdAt
    expect(at - before).toBeGreaterThanOrEqual(0)
    expect(at - before).toBeLessThan(5000)
  })
})
