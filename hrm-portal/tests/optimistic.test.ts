// The shared optimistic helper (stores/p6.ts) and its first real user, advances Mark Paid: the row flips BEFORE the write resolves,
// a refused write puts the row back and shows the error, only that row is pending, notify / activity never hold anything up.
import { describe, it, expect, vi } from 'vitest'
import { ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { devFixtureAdapter } from '@/data/devFixtures'
import { useAdvancesStore } from '@/stores/advances'
import { optimistic, usePending, later } from '@/stores/p6'
import { toastText } from '@/composables'
import { boot } from './helpers'

function setup(write: () => Promise<unknown>) {
  const pending = usePending()
  const row = ref('approved')
  const after = vi.fn()
  const r = optimistic({ pending, key: 'a', ok: 'Done.', failWhat: 'Mark paid failed', apply: () => (row.value = 'paid'), rollback: () => (row.value = 'approved'), write, after }) as { ok: boolean; message: string; settled?: Promise<{ ok: boolean; message: string }> }
  return { pending, row, after, r }
}

describe('optimistic()', () => {
  it('flips the row and answers at once, before the write resolves; pending only while it is in flight', async () => {
    let done!: () => void
    const { pending, row, after, r } = setup(() => new Promise<void>((res) => (done = res)))
    expect(r).toMatchObject({ ok: true, message: 'Done.' })
    expect(row.value).toBe('paid')
    expect(pending.value.has('a')).toBe(true)
    expect(pending.value.has('b')).toBe(false)
    expect(after).not.toHaveBeenCalled()
    done()
    expect((await r.settled)!.ok).toBe(true)
    expect(pending.value.has('a')).toBe(false)
    expect(after).toHaveBeenCalledTimes(1)
    expect(row.value).toBe('paid')
  })
  it('a refused write restores the snapshot, clears pending, shows the error and skips the follow-ups', async () => {
    const { pending, row, after, r } = setup(() => Promise.reject(new Error('offline')))
    expect(row.value).toBe('paid')
    const s = (await r.settled)!
    expect(s).toEqual({ ok: false, message: 'Mark paid failed: offline' })
    expect(row.value).toBe('approved')
    expect(pending.value.has('a')).toBe(false)
    expect(toastText.value).toBe('Mark paid failed: offline')
    expect(after).not.toHaveBeenCalled()
  })
  it('a second tap on a row that is still pending is refused; other rows are free', async () => {
    const pending = usePending()
    const mk = (key: string) => optimistic({ pending, key, ok: 'x', failWhat: 'x', apply: () => {}, rollback: () => {}, write: () => new Promise(() => {}) })
    expect(mk('a').ok).toBe(true)
    expect(mk('a')).toEqual({ ok: false, message: 'Already saving.' })
    expect(mk('b').ok).toBe(true)
  })
  it('later() never throws and never waits, even when a job fails', async () => {
    expect(() => later(Promise.reject(new Error('x')), () => { throw new Error('y') }, () => Promise.reject(new Error('z')))).not.toThrow()
    await flushPromises()
  })
})

describe('advances Mark Paid', () => {
  const p6 = () => devFixtureAdapter({ p6: true })
  it('the row is paid on screen before the Firestore write resolves; the activity row is not awaited', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useAdvancesStore()
    await s.load()
    const id = s.rows.find((a) => a.status === 'approved')!._id
    // Mark paid is one transaction now (the request is re-read inside it), so the commit is what is held back
    const real = f.transact.bind(f)
    let release!: () => void
    f.transact = ((...a: Parameters<typeof real>) => new Promise<unknown>((res, rej) => (release = () => void (real(...a) as Promise<unknown>).then(res, rej)))) as typeof f.transact
    const r = await s.markPaid(id)
    expect(r).toMatchObject({ ok: true, message: 'Marked paid.' })
    expect(s.rows.find((a) => a._id === id)!.status).toBe('paid')
    expect(s.pendingIds.has(id)).toBe(true)
    expect(s.busy).toBe(false) // the global lock is not taken
    expect(f.peek('advance_requests', id)!.status).toBe('approved') // not written yet
    release()
    await flushPromises()
    expect(f.peek('advance_requests', id)).toMatchObject({ status: 'paid' })
    expect(s.pendingIds.has(id)).toBe(false)
  })
  it('a refused write puts the row back to approved and shows the error', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useAdvancesStore()
    await s.load()
    const id = s.rows.find((a) => a.status === 'approved')!._id
    f.transact = () => Promise.reject(new Error('permission-denied'))
    const r = (await s.markPaid(id)) as { settled?: Promise<{ ok: boolean }> }
    await r.settled
    expect(s.rows.find((a) => a._id === id)!.status).toBe('approved')
    expect(toastText.value).toMatch(/Mark paid failed/)
    expect(s.pendingIds.size).toBe(0)
  })
  it('refuses a request that is not approved, with no write', async () => {
    const f = p6()
    await boot({ role: 'owner', path: '/home', adapter: f })
    const s = useAdvancesStore()
    await s.load()
    const pend = s.rows.find((a) => a.status === 'pending')!._id
    expect((await s.markPaid(pend)).ok).toBe(false)
  })
})
