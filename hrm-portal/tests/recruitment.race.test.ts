// Writes built on a stale page: they re-read the stored document first and refuse (or build from the fresh copy) instead of overwriting.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { __setSessionForTest } from '@/auth/session'
import { __setAdapterForTest } from '@/data/provider'
import { devFixtureAdapter } from '@/data/devFixtures'
import { FakeAdapter } from '@/data/fakeAdapter'
import { useRecruitmentStore } from '@/stores/recruitment'
import { useAnnouncementsStore } from '@/stores/announcements'

const W = (f: FakeAdapter) => f.calls.filter((c) => c.op === 'set' || c.op === 'add' || c.op === 'update')
function sign(username: string) {
  setActivePinia(createPinia())
  __setSessionForTest({ status: 'signedIn', uid: 'u-' + username, username, email: username + '@groovy.op', name: 'Real ' + username, title: '', role: 'owner', rawRole: 'owner', empId: null, source: 'claims', dev: false })
}
let f: FakeAdapter
beforeEach(() => {
  vi.stubEnv('VITE_RECRUITMENT_WRITE', 'live')
  f = devFixtureAdapter({})
  __setAdapterForTest(f)
  sign('afnan')
})
afterEach(() => {
  __setAdapterForTest(null)
  vi.unstubAllEnvs()
})

describe('recruitment stale-page writes', () => {
  it('startOnboarding does not overwrite a checklist someone else started after this page loaded', async () => {
    const st = useRecruitmentStore()
    await st.load()
    await f.set('onboarding_tasks', 'EMP-0042', { kind: 'hire', employee: 'EMP-0042', employeeName: 'Sara Ahmed', designation: '', joined: '', items: [{ label: 'A', owner: 'HR', done: true }], startedBy: 'other', startedAt: 1, updatedBy: 'other', updatedAt: 1, rev: 3 }, { merge: false })
    const before = W(f).length
    const r = await st.startOnboarding('EMP-0042')
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/already has a checklist/)
    expect(W(f).length).toBe(before)
    expect(f.peek('onboarding_tasks', 'EMP-0042')).toMatchObject({ rev: 3, startedBy: 'other' })
  })
  it('toggle refuses when the checklist changed between the read and the write', async () => {
    const st = useRecruitmentStore()
    await st.load()
    expect((await st.startOnboarding('EMP-0042')).ok).toBe(true)
    const orig = f.get.bind(f)
    let n = 0
    f.get = async (c: string, id: string) => {
      const d = await orig(c, id)
      if (c === 'onboarding_tasks' && id === 'EMP-0042' && ++n === 1) await f.set('onboarding_tasks', id, { ...(f.peek(c, id) as Record<string, unknown>), rev: 2 }, { merge: false }) // someone else saves right after our first read
      return d
    }
    const before = W(f).length
    const r = await st.toggle('EMP-0042', 0, true)
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/changed by someone else/)
    expect(W(f).length).toBe(before + 1) // only the other person's write
  })
  it('a new candidate ref comes from the stored collection, not only the page list', async () => {
    const st = useRecruitmentStore()
    await st.load()
    const open = st.openings.find((o) => o.status === 'Open')!._id!
    await f.set('job_applicants', 'zz', { ref: 'CA-777', fullName: 'Someone Else', opening: open, stage: 'Applied', rev: 1 }, { merge: false })
    const r = await st.addCandidate({ name: 'New Person', opening: open, phone: '', source: 'Walk-in', expected: '', cnicLast6: '' })
    expect(r.ok).toBe(true)
    expect(st.cands.find((c) => c._id === r.id)!.ref).toBe('CA-778')
  })
  it('a ref is refused (nothing written) when the collection cannot be read', async () => {
    const st = useRecruitmentStore()
    await st.load()
    const open = st.openings.find((o) => o.status === 'Open')!._id!
    f.denyRead.add('job_applicants')
    const before = W(f).length
    expect((await st.addCandidate({ name: 'New Person', opening: open, phone: '', source: 'Walk-in', expected: '', cnicLast6: '' })).ok).toBe(false)
    expect(W(f).length).toBe(before)
  })
})

describe('announcement edit', () => {
  it('is built from the stored notice, so a pin made by someone else meanwhile is kept', async () => {
    const st = useAnnouncementsStore()
    await st.load()
    const cur = f.peek('announcements', 'an3') as Record<string, unknown>
    await f.set('announcements', 'an3', { ...cur, pinned: true, rev: (Number(cur.rev) || 1) + 1 }, { merge: false })
    const r = await st.post({ title: 'Weekly review moved', body: 'Now Thursday.', audience: 'Everyone', expiresOn: '2099-01-01', pinned: false, important: false }, 'an3')
    expect(r.message).toBe('Announcement updated.')
    expect(f.peek('announcements', 'an3')).toMatchObject({ title: 'Weekly review moved', rev: (Number(cur.rev) || 1) + 2 })
  })
})
