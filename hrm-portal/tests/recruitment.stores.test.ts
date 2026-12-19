// Recruitment store over the fake adapter: what is written (and what is not) with the flag off and on, who may write, the worker refusal, the gate and the exact document shapes.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { __setSessionForTest } from '@/auth/session'
import { __setAdapterForTest } from '@/data/provider'
import { devFixtureAdapter } from '@/data/devFixtures'
import { gateAdapter, FeatureOffError, GATED } from '@/data/gate'
import { FakeAdapter } from '@/data/fakeAdapter'
import { featureOn } from '@/config/flags'
import { useRecruitmentStore } from '@/stores/recruitment'
import * as R from '@/logic/recruitment'

const W = (f: FakeAdapter) => f.calls.filter((c) => c.op === 'set' || c.op === 'add' || c.op === 'update')
function sign(role: 'owner' | 'manager' | 'worker', username: string, dev = false) {
  setActivePinia(createPinia())
  __setSessionForTest({ status: 'signedIn', uid: 'u-' + username, username, email: username + '@groovy.op', name: 'Real ' + username, title: '', role, rawRole: role, empId: null, source: dev ? 'dev' : 'claims', dev })
}
let f: FakeAdapter
beforeEach(() => {
  vi.unstubAllEnvs()
  f = devFixtureAdapter({})
  __setAdapterForTest(f)
})
afterEach(() => {
  __setAdapterForTest(null)
  vi.unstubAllEnvs()
})
const live = () => vi.stubEnv('VITE_RECRUITMENT_WRITE', 'live')
const form = (o: Partial<R.JobForm> = {}): R.JobForm => ({ ...R.newForm(), title: 'Store Keeper', dept: 'Store Room', vac: '1', salMin: '35000', salMax: '42000', ...o })

describe('reads', () => {
  it('an owner loads all four collections and the employee list for the pickers', async () => {
    sign('owner', 'afnan', true)
    const st = useRecruitmentStore()
    await st.load()
    expect(st.status).toBe('ready')
    expect([st.openings.length, st.cands.length, st.ivs.length, st.lists.length]).toEqual([5, 8, 7, 4])
    expect(st.openings[0]._id).toBeTruthy()
    expect(st.seniors).toEqual(['Bilal Khan', 'Hira Siddiqui', 'Imran Sheikh', 'Sara Ahmed'])
    expect(st.departments).toContain('Stitching')
    expect(st.template).toBeNull()
    expect(st.templateItems).toEqual(R.DEFAULT_TEMPLATE)
    expect(W(f)).toEqual([])
  })
  it('the fixtures are built by the same logic a save uses: a stored opening passes the publish check', async () => {
    sign('owner', 'afnan', true)
    const st = useRecruitmentStore()
    await st.load()
    for (const o of st.openings.filter((x) => x.status !== 'Draft')) expect(R.openingComplete(o).first).toBe(0)
  })
  it('a manager reads too', async () => {
    sign('manager', 'mustafa', true)
    const st = useRecruitmentStore()
    await st.load()
    expect(st.status).toBe('ready')
    expect(st.isOwner).toBe(false)
  })
  it('a WORKER is refused: nothing is read, nothing is written, and a direct scoped read throws', async () => {
    sign('worker', 'sara', true)
    const st = useRecruitmentStore()
    await st.load()
    expect(st.status).toBe('idle')
    expect(f.calls.filter((c) => ['job_openings', 'job_applicants', 'interviews', 'onboarding_tasks'].includes(c.collection))).toEqual([])
    const r = await st.addCandidate({ name: 'X', opening: 'op1', phone: '', source: 'Walk-in', expected: '', cnicLast6: '' })
    expect(r).toMatchObject({ ok: false, message: 'Owners and managers only.' })
    const { useStore } = await import('@/data/provider')
    await expect(useStore().value.list('Job Applicant')).rejects.toThrow(/has no owner link/)
    await expect(useStore().value.setStaff('Job Opening', 'op1', {})).rejects.toThrow(/workers cannot write/)
    expect(W(f)).toEqual([])
  })
  it('rules not published: a denied read shows the denied state', async () => {
    f.denyRead.add('job_openings')
    sign('owner', 'afnan', true)
    const st = useRecruitmentStore()
    await st.load()
    expect(st.status).toBe('denied')
  })
})

describe('flag OFF (a real build): every write is refused and nothing leaves the browser', () => {
  it('no write method writes; reads still work', async () => {
    vi.stubEnv('VITE_RECRUITMENT_WRITE', 'off') // switches are ON by default; simulate the build setting it to off
    sign('owner', 'afnan') // a real session: no dev, no env
    const st = useRecruitmentStore()
    expect(st.writeOn).toBe(false)
    await st.load()
    expect(st.status).toBe('ready')
    const results = [
      await st.saveOpening(form(), 'Open'),
      await st.saveOpening(form(), 'Draft'),
      await st.moveOpening(st.openings[0]._id!, 'On hold'),
      await st.addCandidate({ name: 'New Person', opening: st.openings.find((o) => o.status === 'Open')!._id!, phone: '', source: 'Walk-in', expected: '', cnicLast6: '' }),
      await st.moveStage(st.cands[0]._id!, 'Offer'),
      await st.addNote(st.cands[0]._id!, 'hello'),
      await st.schedule({ applicant: st.cands[0]._id!, round: 'Round 1', mode: 'Phone', interviewer: 'Hira Siddiqui', date: st.today, time: '10:00' }),
      await st.submitFeedback(st.ivs[0]._id!, 4, 'Hire', 'ok'),
      await st.startOnboarding('EMP-0042'),
      await st.toggle('EMP-0046', 0, false),
      await st.addStep('A new step'),
    ]
    for (const r of results) {
      expect(r.ok).toBe(false)
      expect(r.message).toContain('VITE_RECRUITMENT_WRITE')
    }
    expect(W(f)).toEqual([])
  })
  it('the switch is read from the build env only', () => {
    expect(featureOn('recruitmentWrite', { dev: false, env: {} })).toBe(true)
    expect(featureOn('recruitmentWrite', { dev: false, env: { VITE_RECRUITMENT_WRITE: 'on' } })).toBe(true)
    expect(featureOn('recruitmentWrite', { dev: false, env: { VITE_RECRUITMENT_WRITE: 'off' } })).toBe(false)
    expect(featureOn('recruitmentWrite', { dev: false, env: { VITE_RECRUITMENT_WRITE: 'live' } })).toBe(true)
    expect(featureOn('recruitmentWrite', { dev: true, env: {} })).toBe(true)
  })
})

describe('flag ON: the writes', () => {
  it('owner posts and publishes an opening: one document, the stored shape, next reference', async () => {
    live()
    sign('owner', 'afnan')
    const st = useRecruitmentStore()
    await st.load()
    const r = await st.saveOpening(form({ benefits: ['Lunch'] }), 'Open')
    expect(r.ok).toBe(true)
    const w = W(f)
    expect(w).toHaveLength(1)
    expect(w[0].collection).toBe('job_openings')
    expect(w[0].data).toMatchObject({ ref: 'OP-006', title: 'Store Keeper', dept: 'Store Room', status: 'Open', salaryMin: 35000, salaryMax: 42000, vacancies: 1, rev: 1, createdBy: 'afnan', benefits: ['Lunch'] })
    expect(Object.keys(w[0].data!)).not.toContain('_id')
    expect(st.openings[0]._id).toBe(r.id)
  })
  it('publishing an incomplete form or a draft with no title writes nothing', async () => {
    live()
    sign('owner', 'afnan')
    const st = useRecruitmentStore()
    await st.load()
    expect((await st.saveOpening(form({ salMax: '' }), 'Open')).ok).toBe(false)
    expect((await st.saveOpening(form({ title: ' ' }), 'Draft')).message).toBe('Add a job title before saving a draft.')
    expect(W(f)).toEqual([])
  })
  it('a draft is saved, edited and published as the SAME document (rev counts up, ref kept)', async () => {
    live()
    sign('owner', 'afnan')
    const st = useRecruitmentStore()
    await st.load()
    const d = await st.saveOpening(form({ salMin: '', salMax: '' }), 'Draft')
    expect(d.ok).toBe(true)
    expect(W(f)[0].data).toMatchObject({ status: 'Draft', posted: '', ref: 'OP-006' })
    // the drawer cannot publish it as it stands
    expect((await st.moveOpening(d.id!, 'Open')).message).toMatch(/Edit draft/)
    const e = await st.saveOpening(form(), 'Open', d.id)
    expect(e.ok).toBe(true)
    const w = W(f)
    expect(w).toHaveLength(2)
    expect(w[1]).toMatchObject({ op: 'set', collection: 'job_openings', id: d.id })
    expect(w[1].data).toMatchObject({ ref: 'OP-006', status: 'Open', rev: 2, salaryMin: 35000 })
    // a published opening cannot be re-edited as a draft
    expect((await st.saveOpening(form({ title: 'Changed' }), 'Open', d.id)).message).toMatch(/Only a draft/)
    expect(st.openings.filter((o) => o._id === d.id)).toHaveLength(1)
  })
  it('only OWNERS post or change openings: a manager is refused, a manager can still do candidates', async () => {
    live()
    sign('manager', 'mustafa')
    const st = useRecruitmentStore()
    await st.load()
    expect(await st.saveOpening(form(), 'Open')).toMatchObject({ ok: false, message: 'Only owners can post openings.' })
    expect(await st.moveOpening(st.openings[0]._id!, 'On hold')).toMatchObject({ ok: false, message: 'Only owners can change an opening.' })
    expect(await st.addStep('Tea with the team')).toMatchObject({ ok: false })
    expect(W(f)).toEqual([])
    const open = st.openings.find((o) => o.status === 'Open')!
    expect((await st.addCandidate({ name: 'Zainab Iqbal', opening: open._id!, phone: '0301-1112223', source: 'Referral', expected: '30000', cnicLast6: '123456' })).ok).toBe(true)
    expect(W(f)).toHaveLength(1)
  })
  it('status moves write the whole document with rev + 1', async () => {
    live()
    sign('owner', 'afnan')
    const st = useRecruitmentStore()
    await st.load()
    const o = st.openings.find((x) => x.status === 'Open')!
    const mo = await st.moveOpening(o._id!, 'On hold')
    expect(mo.ok).toBe(true)
    expect(st.openingOf(o._id!)!.status).toBe('On hold') // flipped before the write lands
    await (mo as { settled?: Promise<unknown> }).settled
    expect(W(f)[0].data).toMatchObject({ status: 'On hold', rev: o.rev + 1, ref: o.ref })
    expect(st.openingOf(o._id!)!.status).toBe('On hold')
    expect((await st.moveOpening(o._id!, 'Draft' as R.OpeningStatus)).ok).toBe(false)
  })
  it('add candidate: validated, Applied, one note; the full CNIC is refused', async () => {
    live()
    sign('manager', 'arfat')
    const st = useRecruitmentStore()
    await st.load()
    const open = st.openings.find((o) => o.status === 'Open')!._id!
    const bad = await st.addCandidate({ name: 'Zainab', opening: open, phone: '', source: 'Walk-in', expected: '', cnicLast6: '3520112345671' })
    expect(bad.ok).toBe(false)
    expect(W(f)).toEqual([])
    const onHold = st.openings.find((o) => o.status === 'On hold')!._id!
    expect((await st.addCandidate({ name: 'Zainab', opening: onHold, phone: '', source: 'Walk-in', expected: '', cnicLast6: '' })).ok).toBe(false)
    const r = await st.addCandidate({ name: ' Zainab Iqbal ', opening: open, phone: '0301-1112223', source: 'Walk-in', expected: '31000', cnicLast6: '123456' })
    expect(r.ok).toBe(true)
    const d = W(f)[0].data!
    expect(d).toMatchObject({ ref: 'CA-009', fullName: 'Zainab Iqbal', stage: 'Applied', cnicLast6: '123456', rev: 1 })
    expect(d.notes).toHaveLength(1)
    expect(JSON.stringify(d)).not.toMatch(/3520112345671/)
  })
  it('stage move re-reads the document in the background write and appends to the trail', async () => {
    live()
    sign('manager', 'mustafa')
    const st = useRecruitmentStore()
    await st.load()
    const c = st.cands.find((x) => x.fullName === 'Hassan Raza')!
    // someone else added a note after this screen loaded: it must survive
    await f.set('job_applicants', c._id!, { ...(f.peek('job_applicants', c._id!) as object), notes: [...c.notes, { at: 1, by: 'ammar', text: 'Called him.' }], rev: c.rev + 1 }, { merge: false })
    f.calls.length = 0
    const mv = await st.moveStage(c._id!, 'Offer')
    expect(mv.ok).toBe(true)
    await (mv as { settled?: Promise<unknown> }).settled
    const w = W(f)[0]
    expect(w.data).toMatchObject({ stage: 'Offer', rev: c.rev + 2 })
    const notes = w.data!.notes as R.Note[]
    expect(notes.map((n) => n.text)).toContain('Called him.')
    expect(notes.at(-1)!.text).toBe('Moved from Screening to Offer.')
    expect((await st.moveStage(c._id!, 'Offer')).ok).toBe(false)
    expect((await st.addNote(c._id!, ' Will join on the 3rd ')).ok).toBe(true)
    expect(((W(f)[1].data!.notes as R.Note[]).at(-1) as R.Note).text).toBe('Will join on the 3rd')
    expect((await st.addNote(c._id!, '  ')).ok).toBe(false)
  })
  it('booking an interview writes it and moves an Applied or Screening candidate to Interview', async () => {
    live()
    sign('owner', 'afnan')
    const st = useRecruitmentStore()
    await st.load()
    const c = st.cands.find((x) => x.stage === 'Applied')!
    const r = await st.schedule({ applicant: c._id!, round: 'Round 1', mode: 'Phone', interviewer: 'Hira Siddiqui', date: st.today, time: '15:00' })
    expect(r.ok).toBe(true)
    const w = W(f)
    expect(w.map((x) => [x.op, x.collection])).toEqual([['set', 'interviews'], ['set', 'job_applicants']])
    expect(w[0].data).toMatchObject({ ref: 'IV-008', status: 'Scheduled', applicant: c._id, opening: c.opening, time: '15:00', rating: 0 })
    expect(w[1].data).toMatchObject({ stage: 'Interview' })
    // an Offer-stage candidate stays at Offer
    const offer = st.cands.find((x) => x.stage === 'Offer')!
    f.calls.length = 0
    expect((await st.schedule({ applicant: offer._id!, round: 'Final', mode: 'In person', interviewer: 'Imran Sheikh', date: st.today, time: '10:00' })).ok).toBe(true)
    expect(W(f).map((x) => x.collection)).toEqual(['interviews'])
    // not for a hired candidate, nor a past day
    const hired = st.cands.find((x) => x.stage === 'Hired')!
    expect((await st.schedule({ applicant: hired._id!, round: 'Round 1', mode: 'Phone', interviewer: 'Hira Siddiqui', date: st.today, time: '10:00' })).ok).toBe(false)
    expect((await st.schedule({ applicant: c._id!, round: 'Round 1', mode: 'Phone', interviewer: 'Hira Siddiqui', date: '2020-01-01', time: '10:00' })).message).toBe('Pick today or a later day.')
  })
  it('feedback: the interview is marked Done and the candidate gets a note; a rating is required', async () => {
    live()
    sign('manager', 'mustafa')
    const st = useRecruitmentStore()
    await st.load()
    const iv = st.ivs.find((x) => x.status === 'Scheduled')!
    expect((await st.submitFeedback(iv._id!, 0, 'Hire', 'x')).ok).toBe(false)
    expect(W(f)).toEqual([])
    const r = await st.submitFeedback(iv._id!, 4, 'Hire', 'Strong hands.')
    expect(r).toMatchObject({ ok: true, message: 'Feedback saved.' })
    const w = W(f)
    expect(w.map((x) => x.collection)).toEqual(['interviews', 'job_applicants'])
    expect(w[0].data).toMatchObject({ status: 'Done', rating: 4, recommendation: 'Hire', feedback: 'Strong hands.', rev: iv.rev + 1 })
    expect(((w[1].data!.notes as R.Note[]).at(-1) as R.Note).text).toBe(`Interview feedback from ${iv.interviewer}: 4 of 5, hire.`)
  })
  it('onboarding: start from the template (one per person), tick, untick; owners edit the template', async () => {
    live()
    sign('owner', 'afnan')
    const st = useRecruitmentStore()
    await st.load()
    expect(st.peopleWithoutList.map((p) => p.id)).toContain('EMP-0042')
    expect((await st.startOnboarding('EMP-0042')).ok).toBe(true)
    let w = W(f)
    expect(w).toHaveLength(1)
    expect(w[0]).toMatchObject({ op: 'set', collection: 'onboarding_tasks', id: 'EMP-0042' })
    expect(w[0].data).toMatchObject({ kind: 'hire', employee: 'EMP-0042', employeeName: 'Sara Ahmed', rev: 1 })
    expect((w[0].data!.items as R.ChecklistItem[]).map((i) => i.label)).toEqual(R.DEFAULT_TEMPLATE.map((t) => t.label))
    expect((await st.startOnboarding('EMP-0042')).message).toMatch(/already has a checklist/)
    expect((await st.toggle('EMP-0042', 8, true)).ok).toBe(true)
    w = W(f)
    expect((w[1].data!.items as R.ChecklistItem[])[8]).toMatchObject({ label: 'Sign-up approved', done: true, doneBy: 'afnan' })
    expect(w[1].data!.rev).toBe(2)
    expect((await st.toggle('EMP-0042', 8, false)).ok).toBe(true)
    // the template
    expect((await st.addStep('Tea with the team')).ok).toBe(true)
    expect(f.peek('onboarding_tasks', 'template')).toMatchObject({ kind: 'template', rev: 1 })
    expect((f.peek('onboarding_tasks', 'template')!.items as R.TemplateItem[])).toHaveLength(14)
    expect(st.templateItems).toHaveLength(14)
    expect((await st.removeStep(13)).ok).toBe(true)
    expect(f.peek('onboarding_tasks', 'template')).toMatchObject({ rev: 2 })
    expect((await st.addStep('Uniform given')).ok).toBe(false)
    // a checklist already started keeps its own steps
    expect((f.peek('onboarding_tasks', 'EMP-0042')!.items as unknown[]).length).toBe(13)
  })
  it('a refusal by the rules is reported plainly and the screen state is unchanged', async () => {
    live()
    sign('owner', 'afnan')
    const st = useRecruitmentStore()
    await st.load()
    f.denyWrite.add('job_applicants')
    const before = st.cands.length
    const r = await st.addCandidate({ name: 'Zainab Iqbal', opening: st.openings.find((o) => o.status === 'Open')!._id!, phone: '', source: 'Walk-in', expected: '', cnicLast6: '' })
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/rules are not published/)
    expect(st.cands).toHaveLength(before)
  })
})

describe('the gate and the registry', () => {
  const inner = () => devFixtureAdapter({})
  it('the four collections are gated by the one switch: reads allowed, writes refused while it is off', async () => {
    for (const c of ['job_openings', 'job_applicants', 'interviews', 'onboarding_tasks']) {
      expect(GATED[c]).toEqual({ feature: 'recruitmentWrite', scope: 'write' })
      const off = gateAdapter(inner(), () => 'owner', () => false)
      await expect(off.query(c, [], { broad: true })).resolves.toBeDefined()
      await expect(off.set(c, 'x', {}, { merge: false })).rejects.toBeInstanceOf(FeatureOffError)
      await expect(off.add(c, {})).rejects.toBeInstanceOf(FeatureOffError)
      await expect(off.update(c, 'x', {})).rejects.toBeInstanceOf(FeatureOffError)
      const on = gateAdapter(inner(), () => 'owner', (k) => k === 'recruitmentWrite')
      await expect(on.set(c, 'x', { a: 1 }, { merge: false })).resolves.toBeUndefined()
    }
  })
  it('another write switch does not open recruitment', async () => {
    const g = gateAdapter(inner(), () => 'owner', (k) => k === 'holidaysWrite' || k === 'correctionsWrite')
    await expect(g.set('job_openings', 'x', {}, { merge: false })).rejects.toBeInstanceOf(FeatureOffError)
  })
})

describe('worker scope on the four doctypes', () => {
  it('every recruitment doctype is staff-only: a worker has no owner link, so no query can even be planned', async () => {
    const { ScopedStore } = await import('@/data/scope')
    const { doctypeDef } = await import('@/data/registry')
    const s = new ScopedStore(new FakeAdapter({}), { role: 'worker', uid: 'u', username: 'sara', empId: 'EMP-0042' })
    for (const d of ['Job Opening', 'Job Applicant', 'Interview', 'Onboarding Task']) {
      expect(doctypeDef(d).scope).toBe('own')
      expect(doctypeDef(d).own).toBeNull()
      await expect(s.planList(d)).rejects.toThrow(/has no owner link/)
      await expect(s.get(d, 'x')).rejects.toThrow(/may only read their own/)
      await expect(s.addStaff(d, () => ({}))).rejects.toThrow()
    }
  })
  it('stored candidate field is fullName (name is the document id in the portal view)', async () => {
    const { fromStored } = await import('@/data/registry')
    expect(fromStored('Job Applicant', { id: 'abc', fullName: 'Hassan Raza', phone: '1' })).toMatchObject({ name: 'abc', fullName: 'Hassan Raza' })
  })
})
