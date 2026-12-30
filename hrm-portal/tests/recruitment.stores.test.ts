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
import { openingRuleCheck } from '@/data/openingRules'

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
const form = (o: Partial<R.JobForm> = {}): R.JobForm => ({ ...R.newForm(), title: 'Store Keeper', dept: 'Store Room', vac: '1', grade: 'Grade 2', salMin: '35000', salMax: '42000', skills: ['Stock counts'], ...o })

// A draft with no approval step can only be left over from before (the form now sends every new request for approval), so the tests put one in the store the way the old form did.
async function seedDraft(o: Partial<R.JobForm> = { salMin: '', salMax: '' }): Promise<string> {
  const doc = R.buildOpening(form(o), 'Draft', { now: Date.parse('2026-12-18T10:00:00+05:00'), today: '2026-12-18', by: 'afnan', byName: 'Afnan' }, 'OP-008')
  // the rules no longer let anyone create a Draft that is outside the approval step, so it is put in the way a pre-approval document was: straight into the store
  const rule = f.writeRules.get('job_openings')
  f.writeRules.delete('job_openings')
  await f.set('job_openings', 'dr1', doc as unknown as Record<string, unknown>, { merge: false })
  f.writeRules.set('job_openings', rule!)
  f.calls.length = 0
  return 'dr1'
}

describe('reads', () => {
  it('an owner loads all four collections and the employee list for the pickers', async () => {
    sign('owner', 'afnan', true)
    const st = useRecruitmentStore()
    await st.load()
    expect(st.status).toBe('ready')
    expect([st.openings.length, st.cands.length, st.ivs.length, st.lists.length]).toEqual([9, 8, 7, 4])
    expect(st.openings[0]._id).toBeTruthy()
    expect(st.seniors).toEqual(['Bilal Khan', 'Hira Siddiqui', 'Imran Sheikh', 'Sara Ahmed'])
    expect(st.departments).toContain('Stitching')
    expect(st.template).toBeNull()
    expect(st.templateItems).toEqual(R.DEFAULT_TEMPLATE)
    expect(W(f)).toEqual([])
  })
  it('every fixture request passes the live job_openings rules (channels included), and old-wizard ones are in the list too', async () => {
    sign('owner', 'afnan', true)
    const st = useRecruitmentStore()
    await st.load()
    for (const o of st.openings) {
      const { _id, ...doc } = o
      // a declined request is closed for good, so its rule answer is the refusal; every other one (old, open, pending) is accepted
      expect(openingRuleCheck({ ...doc, rev: doc.rev - 1 }, doc as Record<string, unknown>), _id).toBe(R.isDeclined(doc) ? 'a declined request is closed' : '')
    }
    expect(st.openings.filter((o) => o.sources !== undefined).map((o) => o.ref).sort()).toEqual(['OP-001', 'OP-005'])
    expect(st.openings.map((o) => o.status).sort()).toEqual(['Closed', 'Draft', 'Draft', 'Filled', 'On hold', 'Open', 'Open', 'Open', 'Open'])
    // the two requests that went through approval are Drafts (one waiting 1 of 2, one declined); the old ones have no approval step
    expect(R.postedChips(st.openings.find((o) => o.ref === 'OP-004')!).map((c) => c.channel)).toEqual(['LinkedIn', 'Rozee', 'Facebook group', 'Other'])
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
      await st.saveRequest(form()),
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
  it('owner files a hiring request: one document, a Draft waiting for approval with the owner\'s own yes, next reference, no channels, no old-wizard keys', async () => {
    live()
    sign('owner', 'afnan')
    const st = useRecruitmentStore()
    await st.load()
    const r = await st.saveRequest(form({ notes: 'Replacing Ali.', needed: '2027-01-05' }))
    expect(r).toMatchObject({ ok: true, status: 'Draft' })
    const w = W(f)
    expect(w).toHaveLength(1)
    expect(w[0].collection).toBe('job_openings')
    expect(w[0].data).toMatchObject({ ref: 'OP-010', title: 'Store Keeper', dept: 'Store Room', status: 'Draft', posted: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), apprState: 'pending', salaryMin: 35000, salaryMax: 42000, vacancies: 1, rev: 1, createdBy: 'afnan', physical: '', description: '', closeDate: '', grade: 2, notes: 'Replacing Ali.', neededBy: '2027-01-05', mustSkills: ['Stock counts'] })
    expect((w[0].data!.appr as R.Appr).afnan).toMatchObject({ v: 'yes' })
    expect(Object.keys(w[0].data!.appr as object)).toEqual(['afnan'])
    for (const k of ['_id', 'channels', 'sources', 'rounds', 'questions', 'autoReject', 'reviewer']) expect(Object.keys(w[0].data!), k).not.toContain(k)
    expect(st.openings[0]._id).toBe(r.id)
    expect(st.openings[0]).toMatchObject({ status: 'Draft', apprState: 'pending' })
  })
  it('an invalid form writes nothing; a blank salary is sent for approval and the rules accept it', async () => {
    live()
    sign('owner', 'afnan')
    const st = useRecruitmentStore()
    await st.load()
    expect(await st.saveRequest(form({ title: ' ' }))).toMatchObject({ ok: false, message: 'Fix the highlighted fields.' })
    expect(await st.saveRequest(form({ salMax: '' }))).toMatchObject({ ok: false })
    expect(W(f)).toEqual([])
    const d = await st.saveRequest(form({ salMin: '', salMax: '' }))
    expect(d).toMatchObject({ ok: true, status: 'Draft', message: 'Sent for approval. Your yes is recorded; the other owner decides next.' })
    expect(W(f)[0].data).toMatchObject({ status: 'Draft', salaryMin: 0, salaryMax: 0 })
    expect(openingRuleCheck(null, W(f)[0].data as Record<string, unknown>, { login: 'afnan', role: 'owner', slot: 'afnan' })).toBe('')
    expect(await st.saveRequest(form({ salMin: '50000', salMax: '40000' }))).toMatchObject({ ok: false, message: 'Fix the highlighted fields.' })
  })
  it('a draft left over from before approval is saved, edited and opened as the SAME document (rev counts up, ref kept)', async () => {
    live()
    sign('owner', 'afnan')
    const did = await seedDraft()
    const st = useRecruitmentStore()
    await st.load()
    const d = { id: did }
    const e = await st.saveRequest(form(), d.id)
    expect(e).toMatchObject({ ok: true, status: 'Open' })
    const w = W(f)
    expect(w).toHaveLength(1)
    expect(w[0]).toMatchObject({ op: 'set', collection: 'job_openings', id: d.id })
    expect(w[0].data).toMatchObject({ ref: 'OP-008', status: 'Open', rev: 2, salaryMin: 35000 })
    // an open request cannot be re-edited as a draft
    expect((await st.saveRequest(form({ title: 'Changed' }), d.id)).message).toMatch(/Only a request that is waiting for approval/)
    expect(st.openings.filter((o) => o._id === d.id)).toHaveLength(1)
  })
  it('only OWNERS change a request that is open: a manager is refused (but may file one, see the approval tests), a manager can still do candidates', async () => {
    live()
    sign('manager', 'mustafa')
    const st = useRecruitmentStore()
    await st.load()
    expect(await st.moveOpening(st.openings[0]._id!, 'On hold')).toMatchObject({ ok: false, message: 'Only owners can change a hiring request.' })
    const op = st.openings.find((o) => o.status === 'Open' && R.channelsOf(o).length)!
    expect(await st.addChannel(op._id!, R.newChannelInput('2026-12-20'), op.rev)).toMatchObject({ ok: false, message: 'Only owners can change where a request is posted.' })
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
  const inner = () => new FakeAdapter({})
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

describe('where it is posted: channels (the live rules are enforced by the simulation)', () => {
  const ch = (o: Partial<R.ChannelInput> = {}): R.ChannelInput => ({ ...R.newChannelInput('2026-12-20'), postedOn: '2026-12-19', link: 'https://www.linkedin.com/jobs/view/5', responses: '4', ...o })
  async function setup() {
    live()
    sign('owner', 'afnan')
    const st = useRecruitmentStore()
    await st.load()
    return st
  }
  const rawOpening = (id: string) => f.peek('job_openings', id) as Record<string, unknown>
  /** A new request that has both yeses (afnan files, ammar approves), so it is Open: returns afnan's store again with it loaded. */
  async function openRequest(st: ReturnType<typeof useRecruitmentStore>, o: Partial<R.JobForm> = {}) {
    const r = await st.saveRequest(form(o))
    sign('owner', 'ammar')
    const other = useRecruitmentStore()
    await other.load()
    expect((await other.approve(r.id!, other.openingOf(r.id!)!.rev)).ok).toBe(true)
    sign('owner', 'afnan')
    const back = useRecruitmentStore()
    await back.load()
    return { st: back, id: r.id! }
  }

  it('a request is created with no channels, then (once both owners said yes) channels are added by updates (create with channels is refused by the rules)', async () => {
    const st0 = await setup()
    const r0 = await st0.saveRequest(form())
    expect(R.channelsOf(st0.openingOf(r0.id!)!)).toEqual([])
    expect(rawOpening(r0.id!).channels).toBeUndefined()
    // while it waits for the second yes, channels are locked
    expect(await st0.addChannel(r0.id!, ch(), st0.openingOf(r0.id!)!.rev)).toMatchObject({ ok: false, message: 'Posting channels unlock when both owners have said yes.' })
    const { st, id } = await openRequest(st0)
    const r = { id }
    const o = st.openingOf(r.id!)!
    expect(await st.addChannel(r.id!, ch(), o.rev)).toMatchObject({ ok: true, message: 'Channel added.' })
    expect(rawOpening(r.id!)).toMatchObject({ rev: 3, channels: [{ channel: 'LinkedIn', responses: 4, postedBy: 'Real afnan', status: 'Live', name: '' }] })
    // the rules themselves refuse channels on a create
    await expect(f.add('job_openings', { ...(rawOpening(r.id!)), rev: 1, status: 'Draft', apprState: 'pending', appr: {} })).rejects.toThrow(/channels must be empty/)
  })
  it('add, edit and remove write the whole document with rev + 1 and the screen state matches what was written', async () => {
    const { st, id } = await openRequest(await setup())
    await st.addChannel(id, ch(), st.openingOf(id)!.rev)
    await st.addChannel(id, ch({ channel: 'Other', name: 'WhatsApp broadcast', link: '', responses: '3', status: 'Closed' }), st.openingOf(id)!.rev)
    expect(st.openingOf(id)!.channels!.map((c) => c.channel)).toEqual(['LinkedIn', 'Other'])
    expect(st.openingOf(id)!.rev).toBe(4)
    expect(await st.editChannel(id, 0, ch({ responses: '11' }), st.openingOf(id)!.rev)).toMatchObject({ ok: true, message: 'Channel saved.' })
    expect(R.totalResponses(st.openingOf(id)!)).toBe(14)
    expect(await st.removeChannel(id, 1, st.openingOf(id)!.rev)).toMatchObject({ ok: true, message: 'Channel removed.' })
    expect(st.openingOf(id)).toMatchObject({ rev: 6, channels: [{ channel: 'LinkedIn', responses: 11 }] })
    expect(rawOpening(id)).toMatchObject({ rev: 6, channels: [{ channel: 'LinkedIn', responses: 11 }] })
    const writes = W(f).filter((w) => w.id === id)
    expect(writes.map((w) => (w.data as { rev: number }).rev)).toEqual([1, 2, 3, 4, 5, 6])
  })
  it('a legacy request keeps every old key when a channel is added', async () => {
    const st = await setup()
    const old = st.openings.find((o) => o.ref === 'OP-001')!
    expect(await st.addChannel(old._id!, ch(), old.rev)).toMatchObject({ ok: true })
    expect(rawOpening(old._id!)).toMatchObject({ sources: old.sources, rounds: old.rounds, reviewer: 'Bilal Khan', autoReject: true, urgent: true, rev: old.rev + 1, channels: [{ channel: 'LinkedIn' }] })
  })
  it('a rev conflict: someone else saved first, so nothing is written, the screen reloads and the message says why', async () => {
    const st = await setup()
    const o = st.openings.find((x) => x.ref === 'OP-002')!
    const seen = o.rev
    // another browser adds a channel meanwhile
    const raw = rawOpening(o._id!)
    await f.set('job_openings', o._id!, { ...raw, rev: seen + 1, updatedAt: Date.now(), channels: [...(raw.channels as unknown[]), { channel: 'HR group', name: '', postedOn: '2026-12-20', link: '', responses: 0, postedBy: 'Mustafa', status: 'Live', note: '' }] }, { merge: false })
    const before = W(f).length
    const r = await st.addChannel(o._id!, ch(), seen)
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/Someone else changed this request.*reloaded/)
    expect(W(f)).toHaveLength(before)
    expect(st.openingOf(o._id!)!.rev).toBe(seen + 1)
    expect(st.openingOf(o._id!)!.channels!.map((c) => c.channel)).toContain('HR group')
    // trying again with what is on screen now works
    expect((await st.addChannel(o._id!, ch(), st.openingOf(o._id!)!.rev)).ok).toBe(true)
  })
  it('a write that loses the race at the rules is reported as a conflict too, and reloaded', async () => {
    const st = await setup()
    const o = st.openings.find((x) => x.ref === 'OP-002')!
    const orig = f.set.bind(f)
    f.set = async (c, id, data, opts) => {
      // between the screen's re-read and its write, another save lands
      f.set = orig
      const raw = rawOpening(id)
      await orig(c, id, { ...raw, rev: (raw.rev as number) + 1, updatedAt: Date.now() }, { merge: false })
      return orig(c, id, data, opts)
    }
    const r = await st.removeChannel(o._id!, 0, o.rev)
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/Someone else changed this request at the same moment.*reloaded/)
    expect(st.openingOf(o._id!)!.rev).toBe(o.rev + 1)
  })
  it('the 11th channel is refused with nothing written; a draft cannot be posted anywhere', async () => {
    const { st, id } = await openRequest(await setup())
    const r = { id }
    for (let i = 0; i < 10; i++) expect((await st.addChannel(r.id!, ch({ channel: 'Facebook group' }), st.openingOf(r.id!)!.rev)).ok).toBe(true)
    const n = W(f).length
    const r11 = await st.addChannel(r.id!, ch(), st.openingOf(r.id!)!.rev)
    expect(r11).toMatchObject({ ok: false })
    expect(r11.message).toMatch(/up to 10 channels/)
    expect(W(f)).toHaveLength(n)
    const did = await seedDraft()
    await st.load(true)
    expect((await st.addChannel(did, ch(), st.openingOf(did)!.rev)).message).toMatch(/draft cannot be posted/)
  })
  it('an invalid channel writes nothing', async () => {
    const st = await setup()
    const o = st.openings.find((x) => x.ref === 'OP-002')!
    const n = W(f).length
    expect((await st.addChannel(o._id!, ch({ link: 'linkedin.com/x' }), o.rev)).ok).toBe(false)
    expect((await st.addChannel(o._id!, ch({ responses: '-3' }), o.rev)).ok).toBe(false)
    expect((await st.addChannel(o._id!, ch({ channel: 'Other', name: '' }), o.rev)).ok).toBe(false)
    expect(W(f)).toHaveLength(n)
  })
  it('status moves, including Filled and reopen, are accepted by the rules and keep the channels', async () => {
    const st = await setup()
    const o = st.openings.find((x) => x.ref === 'OP-002')!
    const mo = (await st.moveOpening(o._id!, 'Filled')) as { ok: boolean; settled?: Promise<unknown> }
    expect(mo.ok).toBe(true)
    expect(st.openingOf(o._id!)!.status).toBe('Filled')
    await mo.settled
    expect(rawOpening(o._id!)).toMatchObject({ status: 'Filled', rev: o.rev + 1 })
    expect((rawOpening(o._id!).channels as unknown[]).length).toBe(2)
    const back = (await st.moveOpening(o._id!, 'Open')) as { settled?: Promise<unknown> }
    await back.settled
    expect(rawOpening(o._id!)).toMatchObject({ status: 'Open', rev: o.rev + 2 })
    expect((await st.moveOpening(o._id!, 'Draft' as R.OpeningStatus)).ok).toBe(false)
  })
  it('a change is refused while the status move is still saving (no false conflict)', async () => {
    const st = await setup()
    const o = st.openings.find((x) => x.ref === 'OP-002')!
    const mo = (await st.moveOpening(o._id!, 'On hold')) as { settled?: Promise<unknown> }
    const r = await st.addChannel(o._id!, ch(), st.openingOf(o._id!)!.rev)
    expect(r).toMatchObject({ ok: false, message: 'Still saving the last change. Try again in a moment.' })
    await mo.settled
  })
  it('Filled and Closed requests are not offered to Candidates: only Open ones can take an applicant', async () => {
    const st = await setup()
    const open = st.openings.filter(R.isOpenVacancy).map((o) => o.ref).sort()
    expect(open).toEqual(['OP-001', 'OP-002', 'OP-004', 'OP-007'])
    // a request waiting for approval, or declined, is a Draft and takes no applicant either
    for (const ref of ['OP-008', 'OP-009']) expect((await st.addCandidate({ name: 'Zainab Iqbal', opening: st.openings.find((o) => o.ref === ref)!._id!, phone: '', source: 'Walk-in', expected: '', cnicLast6: '' })).message).toMatch(/open hiring requests/)
    const filled = st.openings.find((o) => o.status === 'Filled')!
    expect((await st.addCandidate({ name: 'Zainab Iqbal', opening: filled._id!, phone: '', source: 'Walk-in', expected: '', cnicLast6: '' })).message).toMatch(/open hiring requests/)
  })
})
