// Both-owner approval through the store over the dev simulation (which enforces the job_openings rules): who may file, answer, withdraw, and what counts as an open vacancy.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { __setSessionForTest } from '@/auth/session'
import { __setAdapterForTest } from '@/data/provider'
import { devFixtureAdapter } from '@/data/devFixtures'
import type { FakeAdapter } from '@/data/fakeAdapter'
import { useRecruitmentStore } from '@/stores/recruitment'
import * as R from '@/logic/recruitment'

function sign(role: 'owner' | 'manager' | 'worker', username: string, dev = false) {
  setActivePinia(createPinia())
  __setSessionForTest({ status: 'signedIn', uid: 'u-' + username, username, email: username + '@groovy.op', name: username[0].toUpperCase() + username.slice(1), title: '', role, rawRole: role, empId: null, source: dev ? 'dev' : 'claims', dev })
}
let f: FakeAdapter
beforeEach(() => {
  vi.stubEnv('VITE_RECRUITMENT_WRITE', 'live')
  f = devFixtureAdapter({})
  __setAdapterForTest(f)
})
afterEach(() => {
  __setAdapterForTest(null)
  vi.unstubAllEnvs()
})
const form = (o: Partial<R.JobForm> = {}): R.JobForm => ({ ...R.newForm(), title: 'Store Keeper', dept: 'Store Room', vac: '1', grade: 'Grade 2', salMin: '35000', salMax: '42000', skills: ['Stock counts'], ...o })
async function as(role: 'owner' | 'manager' | 'worker', user: string) {
  sign(role, user)
  const st = useRecruitmentStore()
  await st.load()
  return st
}
const raw = (id: string) => f.peek('job_openings', id) as Record<string, unknown>

describe('filing', () => {
  it('a manager files a request that waits for both owners, with no answer of their own', async () => {
    const st = await as('manager', 'mustafa')
    const r = await st.saveRequest(form())
    expect(r).toMatchObject({ ok: true, status: 'Draft' })
    expect(raw(r.id!)).toMatchObject({ status: 'Draft', apprState: 'pending', appr: {}, createdBy: 'mustafa' })
    expect(R.isOpenVacancy(st.openingOf(r.id!)!)).toBe(false)
  })
  it('an owner who files has said yes by filing', async () => {
    const st = await as('owner', 'ammar')
    const r = await st.saveRequest(form())
    expect(Object.keys(raw(r.id!).appr as object)).toEqual(['ammar'])
    expect(r.message).toMatch(/Your yes is recorded/)
  })
  it('a worker cannot file', async () => {
    const st = await as('worker', 'emp-a')
    const r = await st.saveRequest(form())
    expect(r.ok).toBe(false)
    expect(f.peek('job_openings', 'OP-010')).toBeUndefined()
  })
})

describe('answering', () => {
  async function filedBy(role: 'owner' | 'manager', user: string) {
    const r = await (await as(role, user)).saveRequest(form())
    return r.id!
  }
  it('a manager cannot approve, decline or withdraw somebody else\'s request', async () => {
    const id = await filedBy('owner', 'ammar')
    const st = await as('manager', 'arfat')
    const rev = st.openingOf(id)!.rev
    for (const r of [await st.approve(id, rev), await st.decline(id, rev, 'No'), await st.withdraw(id, rev)]) expect(r.ok).toBe(false)
    expect(raw(id)).toMatchObject({ apprState: 'pending', rev })
  })
  it('the other owner\'s yes opens it; afterwards it is an open vacancy for Candidates', async () => {
    const id = await filedBy('owner', 'ammar')
    const st = await as('owner', 'afnan')
    expect((await st.approve(id, st.openingOf(id)!.rev)).ok).toBe(true)
    expect(raw(id)).toMatchObject({ apprState: 'approved', status: 'Open' })
    expect(R.isOpenVacancy(st.openingOf(id)!)).toBe(true)
  })
  it('a no needs a reason, declines for good, and keeps the other owner\'s yes', async () => {
    const id = await filedBy('owner', 'ammar')
    const st = await as('owner', 'afnan')
    const rev = st.openingOf(id)!.rev
    expect((await st.decline(id, rev, '  ')).ok).toBe(false)
    expect((await st.decline(id, rev, 'Headcount is full.')).ok).toBe(true)
    const d = raw(id) as { apprState: string; appr: Record<string, { v: string }>; status: string }
    expect([d.apprState, d.status, d.appr.ammar.v, d.appr.afnan.v]).toEqual(['declined', 'Draft', 'yes', 'no'])
    sign('owner', 'ammar')
    const again = useRecruitmentStore()
    await again.load()
    expect((await again.approve(id, again.openingOf(id)!.rev)).ok).toBe(false)
    expect(R.isOpenVacancy(again.openingOf(id)!)).toBe(false)
  })
  it('only the requester withdraws; the request is then declined as withdrawn', async () => {
    const id = await filedBy('manager', 'mustafa')
    const other = await as('owner', 'afnan')
    expect((await other.withdraw(id, other.openingOf(id)!.rev)).ok).toBe(false)
    const me = await as('manager', 'mustafa')
    expect((await me.withdraw(id, me.openingOf(id)!.rev)).ok).toBe(true)
    expect(R.declineReason(me.openingOf(id)!)).toBe('Withdrawn by requester')
  })
  it('a stale revision is refused and nothing is written', async () => {
    const id = await filedBy('owner', 'ammar')
    const st = await as('owner', 'afnan')
    const r = await st.approve(id, 99)
    expect(r.ok).toBe(false)
    expect(raw(id)).toMatchObject({ apprState: 'pending' })
  })
  it('an editor change to the openings clears the yes on file; a note change does not', async () => {
    const id = await filedBy('owner', 'ammar')
    const st = await as('manager', 'mustafa')
    expect((await st.saveRequest(form({ notes: 'Only a note.' }), id)).ok).toBe(false) // not the requester, not an owner
    const ow = await as('owner', 'ammar')
    expect((await ow.saveRequest(form({ notes: 'Only a note.' }), id)).ok).toBe(true)
    expect(Object.keys(raw(id).appr as object)).toEqual(['ammar'])
    expect((await ow.saveRequest(form({ notes: 'Only a note.', vac: '3' }), id)).ok).toBe(true)
    expect(raw(id).appr).toEqual({})
  })
})

describe('old requests', () => {
  it('stay as they were: no approval fields, still open, owners-only moves', async () => {
    const st = await as('owner', 'afnan')
    const legacy = st.openings.find((o) => o.ref === 'OP-001')!
    expect(R.isLegacy(legacy)).toBe(true)
    expect(R.isOpenVacancy(legacy)).toBe(true)
    expect((await st.approve(legacy._id!, legacy.rev)).ok).toBe(false)
    expect(raw(legacy._id!).apprState).toBeUndefined()
  })
  it('the waiting and declined fixtures are not open vacancies', async () => {
    const st = await as('owner', 'afnan')
    for (const ref of ['OP-008', 'OP-009']) expect(R.isOpenVacancy(st.openings.find((o) => o.ref === ref)!)).toBe(false)
  })
})
