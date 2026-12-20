// Recruitment logic: pure functions, no Firestore, no clock. The hiring request (form, stored document, channels, ad text) comes first.
import { describe, it, expect } from 'vitest'
import * as R from '@/logic/recruitment'

const ctx: R.Ctx = { now: Date.parse('2026-12-18T10:00:00+05:00'), today: '2026-12-18', by: 'afnan', byName: 'Afnan' }
const good = (over: Partial<R.JobForm> = {}): R.JobForm => ({ ...R.newForm(), title: 'Packer', dept: 'Fulfilment', vac: '3', salMin: '28000', salMax: '32000', ...over })
const chIn = (over: Partial<R.ChannelInput> = {}): R.ChannelInput => ({ ...R.newChannelInput('2026-12-18'), channel: 'LinkedIn', postedOn: '2026-12-17', link: 'https://linkedin.com/jobs/view/1', responses: '14', ...over })
/** A document in the shape the OLD Post a job wizard wrote. */
const legacy = (over: Partial<R.OpeningDoc> = {}): R.OpeningDoc => {
  const d = {
    ...R.buildOpening(good(), 'Open', ctx, 'OP-001'), desig: 'Machine Operator', reportsTo: 'Bilal Khan', shift: 'Stitching, 9:00 am to 7:00 pm', issueDate: '2026-12-01', closeDate: '2026-12-30', urgent: true,
    description: 'We are growing the stitching floor.', responsibilities: ['Stitch'], mustSkills: ['Overlock'], niceSkills: ['Flatlock'], physical: 'Can sit for a full shift.', languages: ['Urdu'], machines: ['Overlock'],
    sources: ['Walk-in'], rounds: ['HR screen'], reviewer: 'Bilal Khan', autoReject: true, questions: [{ t: 'Can you join in 15 days?', type: 'yn', must: true }],
  } as R.OpeningDoc
  delete d.grade
  delete d.notes
  delete d.neededBy
  return Object.assign(d, over)
}

describe('hiring request validation', () => {
  it('title, department, openings', () => {
    expect(R.validateAll(R.newForm())).toEqual({ title: 'Role title is required.', dept: 'Pick a department.' })
    expect(R.validateAll(good({ vac: '0' })).vac).toBe('Enter at least 1 opening.')
    expect(R.validateAll(good({ vac: '1000' })).vac).toBe('Enter 999 openings or fewer.')
    expect(R.validateAll(good({ title: 'x'.repeat(121) })).title).toMatch(/under 120/)
    expect(R.validateAll(good())).toEqual({})
  })
  it('grade is Grade 1 to Grade 5, or none', () => {
    expect(R.GRADES).toEqual(['Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5'])
    expect(R.validateAll(good({ grade: 'Grade 6' })).grade).toBe('Pick Grade 1 to Grade 5.')
    expect(R.validateAll(good({ grade: '' }))).toEqual({})
    expect(R.newForm().grade).toBe('Grade 3')
  })
  it('experience range', () => {
    expect(R.validateAll(good({ expMin: '3', expMax: '1' })).expMax).toBe('Maximum years must be at least the minimum.')
    expect(R.validateAll(good({ expMin: '2', expMax: '5' }))).toEqual({})
  })
  it('salary is optional, but a half-filled or backwards range is not', () => {
    expect(R.validateAll(good({ salMin: '', salMax: '' }))).toEqual({})
    expect(R.validateAll(good({ salMin: '30000', salMax: '' })).salMax).toMatch(/maximum too/)
    expect(R.validateAll(good({ salMin: '', salMax: '30000' })).salMin).toMatch(/minimum too/)
    expect(R.validateAll(good({ salMin: '50000', salMax: '40000' })).salMax).toBe('Maximum must be at least the minimum.')
    expect(R.validateAll(good({ salMin: '40,000', salMax: '55,000' }))).toEqual({})
    expect(R.validateAll(good({ salMin: '', salMax: '' }))).toEqual({})
  })
  it('needed by is optional but must be a real date; notes are capped', () => {
    expect(R.validateAll(good({ needed: '2027-01-05' }))).toEqual({})
    expect(R.validateAll(good({ needed: '2027-02-31' })).needed).toBe('Pick a real date.')
    expect(R.validateAll(good({ needed: '5 Jan' })).needed).toBe('Pick a real date.')
    expect(R.validateAll(good({ notes: 'x'.repeat(1001) })).notes).toMatch(/under 1000/)
  })
  it('the form has no wizard fields left', () => {
    expect(Object.keys(R.newForm()).sort()).toEqual(['dept', 'expMax', 'expMin', 'grade', 'needed', 'notes', 'salMax', 'salMin', 'skills', 'title', 'vac'])
  })
})

describe('text helpers', () => {
  it('salary and experience lines', () => {
    expect(R.salaryText(40000, 55000)).toBe('PKR 40,000 to PKR 55,000 a month')
    expect(R.salaryShort('28000', '32000')).toBe('PKR 28,000 to PKR 32,000')
    expect(R.salaryText('', '')).toBe('Not set')
    expect(R.expText(0, 0)).toBe('No experience needed')
    expect(R.expText(1, 1)).toBe('1 year')
    expect(R.expText(1, 4)).toBe('1 to 4 years')
  })
  it('no em dash in the lists, the status words or the channel lists', () => {
    const text = JSON.stringify([R.STAGES, R.DEFAULT_TEMPLATE, R.DEPT_SHIFT, R.GRADES, R.CHANNEL_KINDS, R.CHANNEL_STATUSES, R.OPENING_STATUSES])
    expect(text).not.toMatch(/\u2014|\u2013/)
  })
  it('times are 12-hour words and a day name', () => {
    expect(R.whenOf({ date: '2026-12-18', time: '15:00' }, '2026-12-18')).toBe('Today, 3:00 pm')
    expect(R.whenOf({ date: '2026-12-21', time: '09:30' }, '2026-12-18')).toBe('21 Dec 2026, 9:30 am')
    expect(R.whenOf({ date: '2026-12-21', time: '00:05' }, '2026-12-18')).toBe('21 Dec 2026, 12:05 am')
    expect(R.mondayOf('2026-12-18')).toBe('2026-12-14')
    expect(R.mondayOf('2026-12-20')).toBe('2026-12-14')
    expect(R.addDays('2026-12-31', 1)).toBe('2027-01-01')
  })
  it('nextRef continues the numbering', () => {
    expect(R.nextRef('OP', [])).toBe('OP-001')
    expect(R.nextRef('OP', ['OP-001', 'OP-007', 'junk'])).toBe('OP-008')
    expect(R.nextRef('CA', ['CA-099'])).toBe('CA-100')
  })
})

describe('buildOpening and the status moves', () => {
  it('a new request carries the stored shape: grade (integer), notes and neededBy in their own fields, physical/description/closeDate empty, no old-wizard keys, no channels', () => {
    const o = R.buildOpening(good({ grade: 'Grade 4', notes: 'Replacing two people.', needed: '2027-01-05', skills: ['Overlock', ' Flatlock ', ''] }), 'Open', ctx, 'OP-001')
    expect(o).toMatchObject({ ref: 'OP-001', title: 'Packer', dept: 'Fulfilment', vacancies: 3, salaryMin: 28000, salaryMax: 32000, status: 'Open', posted: '2026-12-18', createdBy: 'afnan', rev: 1, workplaceType: 'On site', physical: '', description: '', closeDate: '', grade: 4, notes: 'Replacing two people.', neededBy: '2027-01-05', mustSkills: ['Overlock', 'Flatlock'], niceSkills: [] })
    for (const k of ['sources', 'rounds', 'questions', 'autoReject', 'reviewer', 'channels']) expect(Object.keys(o), k).not.toContain(k)
    expect((R as Record<string, unknown>).GRADE_CARRIER).toBeUndefined()
  })
  it('a draft is not posted; saving a draft again keeps its ref, creator and date', () => {
    const d = R.buildOpening(good(), 'Draft', ctx, 'OP-002')
    expect(d.posted).toBe('')
    const again = R.buildOpening(good({ title: 'Packer, night' }), 'Open', { ...ctx, now: ctx.now + 1000, by: 'ammar', byName: 'Ammar' }, 'OP-999', d)
    expect(again).toMatchObject({ ref: 'OP-002', createdBy: 'afnan', createdAt: d.createdAt, rev: 2, status: 'Open', posted: '2026-12-18', title: 'Packer, night' })
  })
  it('grade 1..5 round-trips as an integer; notes and needed by in their own fields', () => {
    for (const g of R.GRADES) {
      const o = R.buildOpening(good({ grade: g, notes: ' n ', needed: '2027-01-05' }), 'Open', ctx, 'OP-001')
      expect(o.grade).toBe(R.GRADES.indexOf(g) + 1)
      expect(Number.isInteger(o.grade)).toBe(true)
      expect(R.gradeOf(o)).toBe(g)
      expect(o).toMatchObject({ notes: 'n', neededBy: '2027-01-05', physical: '', description: '', closeDate: '' })
    }
    expect(R.gradeNum('nonsense')).toBe(3)
    const blank = R.buildOpening(good({ needed: '', notes: '' }), 'Open', ctx, 'OP-001')
    expect(blank).toMatchObject({ notes: '', neededBy: '' })
  })
  it('the form round-trips through the stored document', () => {
    const f = good({ grade: 'Grade 2', skills: ['Overlock'], needed: '2027-01-05', notes: 'Night shift', expMin: '1', expMax: '3' })
    expect(R.formFromOpening(R.buildOpening(f, 'Draft', ctx, 'OP-001'))).toEqual(f)
  })
  it('status moves are exactly the ones the live rules accept, including Filled', () => {
    expect(R.OPENING_STATUSES).toEqual(['Open', 'Filled', 'On hold', 'Closed', 'Draft'])
    expect(R.STATUS_MOVES).toEqual({ Draft: ['Open'], Open: ['Filled', 'On hold', 'Closed'], 'On hold': ['Open', 'Filled', 'Closed'], Closed: ['Open', 'Filled'], Filled: ['Open'] })
    const open = R.buildOpening(good(), 'Open', ctx, 'OP-001')
    expect(R.moveOpening(open, 'Filled', ctx)).toMatchObject({ ok: true, data: { status: 'Filled', rev: 2 } })
    expect(R.moveOpening({ ...open, status: 'Filled' }, 'Open', ctx)).toMatchObject({ ok: true, data: { status: 'Open' } })
    expect(R.moveOpening({ ...open, status: 'Filled' }, 'Closed', ctx)).toMatchObject({ ok: false })
    expect(R.moveOpening({ ...open, status: 'Filled' }, 'On hold', ctx)).toMatchObject({ ok: false })
    expect(R.moveOpening({ ...open, status: 'Closed' }, 'Filled', ctx)).toMatchObject({ ok: true })
    expect(R.moveOpening(open, 'On hold', ctx)).toMatchObject({ ok: true, data: { status: 'On hold', rev: 2 } })
    expect(R.moveOpening(open, 'Draft', ctx)).toMatchObject({ ok: false })
    expect(R.moveOpening({ ...open, status: 'On hold' }, 'Closed', ctx)).toMatchObject({ ok: true })
  })
  it('a draft that is incomplete cannot be marked open; a blank salary does not stop it', () => {
    const noSal = R.buildOpening(good({ salMin: '', salMax: '' }), 'Draft', ctx, 'OP-001')
    expect(R.moveOpening(noSal, 'Open', ctx)).toMatchObject({ ok: true, data: { status: 'Open', salaryMin: 0 } })
    const bad = R.buildOpening(good({ title: '' }), 'Draft', ctx, 'OP-001')
    expect((R.moveOpening(bad, 'Open', ctx) as { message: string }).message).toMatch(/Edit draft/)
    expect(R.moveOpening(R.buildOpening(good(), 'Draft', ctx, 'OP-002'), 'Open', ctx)).toMatchObject({ ok: true, data: { status: 'Open', posted: '2026-12-18' } })
  })
})

describe('legacy documents (old wizard shape) still read', () => {
  it('a document with no grade, notes or neededBy reads empty (nothing is taken from physical, description or closeDate)', () => {
    const o = legacy()
    expect(R.gradeOf(o)).toBe('')
    expect(R.skillsOf(o)).toEqual(['Overlock', 'Flatlock'])
    expect(R.notesOf(o)).toBe('')
    expect(R.neededOf(o)).toBe('')
    expect(R.channelsOf(o)).toEqual([])
    expect(R.postedChips(o)).toEqual([])
    expect(R.totalResponses(o)).toBe(0)
  })
  it('a status move keeps every old key as it was', () => {
    const o = legacy()
    const m = R.moveOpening(o, 'Filled', ctx)
    expect(m.ok).toBe(true)
    if (m.ok) expect(m.data).toMatchObject({ sources: ['Walk-in'], rounds: ['HR screen'], reviewer: 'Bilal Khan', autoReject: true, urgent: true, issueDate: '2026-12-01', questions: [{ t: 'Can you join in 15 days?', type: 'yn', must: true }] })
  })
  it('an old draft loads into the new form', () => {
    const f = R.formFromOpening(legacy({ status: 'Draft' }))
    expect(f).toMatchObject({ title: 'Packer', dept: 'Fulfilment', grade: 'Grade 3', skills: ['Overlock', 'Flatlock'], needed: '', notes: '' })
  })
  it('a grade-looking physical text is NOT read as a grade; only the integer 1..5 in `grade` counts', () => {
    expect(R.gradeOf(legacy({ physical: 'Grade 5' }))).toBe('')
    expect(R.gradeOf(legacy({ grade: 5 }))).toBe('Grade 5')
    for (const g of [0, 6, 2.5, '3' as unknown as number, null as unknown as number]) expect(R.gradeOf(legacy({ grade: g })), String(g)).toBe('')
  })
  it('saving an old draft again keeps its description, physical and closeDate text and adds the new fields', () => {
    const o = legacy({ status: 'Draft', posted: '' })
    const n = R.buildOpening({ ...R.formFromOpening(o), grade: 'Grade 2', notes: 'N', needed: '2027-02-01' }, 'Draft', ctx, 'OP-009', o)
    expect(n).toMatchObject({ description: 'We are growing the stitching floor.', physical: 'Can sit for a full shift.', closeDate: '2026-12-30', grade: 2, notes: 'N', neededBy: '2027-02-01' })
  })
})

describe('channels', () => {
  const base = () => R.buildOpening(good(), 'Open', ctx, 'OP-001')
  it('validation: kind, Other needs a name, date, http(s) link, responses 0 or more, lengths', () => {
    expect(R.validateChannel(chIn())).toEqual({})
    expect(R.validateChannel(chIn({ channel: 'Twitter' })).channel).toBeTruthy()
    expect(R.validateChannel(chIn({ channel: 'Other', name: ' ' })).name).toMatch(/Name the place/)
    expect(R.validateChannel(chIn({ channel: 'Other', name: 'x'.repeat(61) })).name).toMatch(/under 60/)
    expect(R.validateChannel(chIn({ channel: 'Other', name: 'WhatsApp broadcast', link: '' }))).toEqual({})
    expect(R.validateChannel(chIn({ postedOn: '' })).postedOn).toBeTruthy()
    expect(R.validateChannel(chIn({ postedOn: '2026-13-01' })).postedOn).toBeTruthy()
    expect(R.validateChannel(chIn({ status: 'Not posted yet', postedOn: '' }))).toEqual({})
    expect(R.validateChannel(chIn({ link: 'linkedin.com/jobs/1' })).link).toBe('The link must start with http:// or https://.')
    expect(R.validateChannel(chIn({ link: 'ftp://x.y' })).link).toBeTruthy()
    expect(R.validateChannel(chIn({ link: 'https://a.pk/' + 'x'.repeat(300) })).link).toMatch(/under 300/)
    expect(R.validateChannel(chIn({ link: '' }))).toEqual({})
    expect(R.validateChannel(chIn({ responses: '-1' })).responses).toBeTruthy()
    expect(R.validateChannel(chIn({ responses: '2.5' })).responses).toBeTruthy()
    expect(R.validateChannel(chIn({ responses: '' })).responses).toBeTruthy()
    expect(R.validateChannel(chIn({ responses: '0' }))).toEqual({})
    expect(R.validateChannel(chIn({ note: 'x'.repeat(201) })).note).toMatch(/under 200/)
    expect(R.validateChannel(chIn({ status: 'Maybe' })).status).toBeTruthy()
  })
  it('buildChannel stores all eight keys, the name only for Other, and a day for a row not posted yet', () => {
    expect(R.buildChannel(chIn(), 'Afnan', '2026-12-18')).toEqual({ channel: 'LinkedIn', name: '', postedOn: '2026-12-17', link: 'https://linkedin.com/jobs/view/1', responses: 14, postedBy: 'Afnan', status: 'Live', note: '' })
    expect(R.buildChannel(chIn({ channel: 'Other', name: ' WhatsApp broadcast ' }), 'Afnan', '2026-12-18').name).toBe('WhatsApp broadcast')
    expect(R.buildChannel(chIn({ name: 'ignored' }), 'Afnan', '2026-12-18').name).toBe('')
    const np = R.buildChannel(chIn({ status: 'Not posted yet', postedOn: '', responses: '0', link: '' }), 'Afnan', '2026-12-18')
    expect(np).toMatchObject({ postedOn: '2026-12-18', postedBy: '', status: 'Not posted yet' })
  })
  it('add, edit and remove each write the whole document with rev + 1 and keep everything else', () => {
    const o = base()
    const a = R.addChannel(o, chIn(), ctx)
    expect(a.ok).toBe(true)
    if (!a.ok) return
    expect(a.data).toMatchObject({ rev: 2, updatedAt: ctx.now, title: 'Packer', status: 'Open' })
    expect(a.data.channels).toHaveLength(1)
    const b = R.addChannel(a.data, chIn({ channel: 'Rozee', responses: '9' }), ctx)
    expect(b.ok && b.data.channels!.map((c) => c.channel)).toEqual(['LinkedIn', 'Rozee'])
    expect(b.ok && b.data.rev).toBe(3)
    if (!b.ok) return
    const e = R.editChannel(b.data, 0, chIn({ responses: '20', status: 'Closed' }), ctx)
    expect(e.ok && e.data.channels![0]).toMatchObject({ responses: 20, status: 'Closed', postedBy: 'Afnan' })
    expect(e.ok && e.data.channels![1].channel).toBe('Rozee')
    const rm = R.removeChannel(b.data, 0, ctx)
    expect(rm.ok && rm.data.channels!.map((c) => c.channel)).toEqual(['Rozee'])
    expect(R.removeChannel(b.data, 5, ctx)).toMatchObject({ ok: false })
    expect(R.editChannel(b.data, 5, chIn(), ctx)).toMatchObject({ ok: false })
    expect(R.addChannel(base(), chIn({ link: 'nope' }), ctx)).toMatchObject({ ok: false })
  })
  it('an 11th channel is refused, and a draft cannot be posted anywhere', () => {
    let o = base()
    for (let i = 0; i < 10; i++) {
      const r = R.addChannel(o, chIn({ channel: 'Facebook group' }), ctx)
      expect(r.ok).toBe(true)
      if (r.ok) o = r.data
    }
    expect(R.channelsOf(o)).toHaveLength(10)
    const r11 = R.addChannel(o, chIn(), ctx)
    expect(r11).toMatchObject({ ok: false })
    expect((r11 as { message: string }).message).toMatch(/up to 10 channels/)
    expect(R.addChannel({ ...base(), status: 'Draft' }, chIn(), ctx)).toMatchObject({ ok: false })
  })
  it('chips skip rows not posted yet; totals add every row; in-use counts the posted ones', () => {
    let o = base()
    for (const i of [chIn({ responses: '14' }), chIn({ channel: 'Rozee', responses: '9' }), chIn({ channel: 'HR group', status: 'Not posted yet', responses: '0', postedOn: '' }), chIn({ channel: 'Other', name: 'WhatsApp', status: 'Closed', responses: '3' })]) {
      const r = R.addChannel(o, i, ctx)
      if (r.ok) o = r.data
    }
    expect(R.postedChips(o).map((c) => c.channel)).toEqual(['LinkedIn', 'Rozee', 'Other'])
    expect(R.totalResponses(o)).toBe(26)
    expect(R.channelsInUse(o)).toBe(3)
    expect(R.channelLabel(R.channelsOf(o)[3])).toBe('WhatsApp')
    expect(R.channelLabel(R.channelsOf(o)[0])).toBe('LinkedIn')
  })
})

describe('ad text', () => {
  const o = () => R.buildOpening(good({ title: 'Machine Operator, Stitching', dept: 'Stitching', vac: '4', grade: 'Grade 3', expMin: '2', expMax: '5', skills: ['Overlock', 'Flatlock', 'Single needle'], salMin: '38000', salMax: '48000', needed: '2027-01-05', notes: 'SECRET internal note' }), 'Open', ctx, 'OP-001')
  it('matches the approved mock, salary off', () => {
    expect(R.adText(o(), false)).toBe('Hiring: Machine Operator, Stitching\nDepartment: Stitching\nOpenings: 4\nLevel: Grade 3\nExperience: 2 to 5 years\nSkills: Overlock, Flatlock, Single needle\nNeeded by: 5 Jan 2027')
  })
  it('adds the salary line only when asked, and never the notes', () => {
    expect(R.adText(o(), true)).toContain('Salary: PKR 38,000 to 48,000 a month')
    expect(R.adText(o(), true).indexOf('Salary')).toBeLessThan(R.adText(o(), true).indexOf('Needed by'))
    expect(R.adText(o(), false)).not.toContain('Salary')
    expect(R.adText(o(), true)).not.toContain('SECRET')
    expect(R.adText(o(), true)).not.toMatch(/\u2014|\u2013/)
  })
  it('leaves out lines with nothing to say, and reads an old document', () => {
    const t = R.adText(legacy(), false)
    expect(t).not.toContain('Level:')
    expect(t).toContain('Skills: Overlock, Flatlock')
    expect(t).not.toContain('Needed by')
    expect(t).not.toContain('growing the stitching floor')
    expect(R.adText(R.buildOpening(good({ skills: [], needed: '' }), 'Open', ctx, 'OP-001'), false)).not.toMatch(/Skills|Needed by/)
  })
})

describe('candidates', () => {
  const input = (o: Partial<R.CandidateInput> = {}): R.CandidateInput => ({ name: 'Hassan Raza', opening: 'op1', phone: '0312-4455012', source: 'Walk-in', expected: '38000', cnicLast6: '482913', ...o })
  it('validation: name, an open opening, phone digits, ONLY the last six CNIC digits', () => {
    const open = ['op1']
    expect(R.validateCandidate(input(), open)).toBe('')
    expect(R.validateCandidate(input({ name: ' ' }), open)).toMatch(/name is required/)
    expect(R.validateCandidate(input({ opening: 'op9' }), open)).toMatch(/open hiring requests/)
    expect(R.validateCandidate(input({ phone: 'abc' }), open)).toMatch(/phone/)
    expect(R.validateCandidate(input({ cnicLast6: '3520112345671' }), open)).toMatch(/last 6 digits/)
    expect(R.validateCandidate(input({ cnicLast6: '12345' }), open)).toMatch(/last 6 digits/)
    expect(R.validateCandidate(input({ cnicLast6: '' , phone: '', expected: '' }), open)).toBe('')
    expect(R.validateCandidate(input({ source: 'Telepathy' }), open)).toMatch(/came from/)
  })
  it('a new candidate starts Applied with one note, rev 1 and no full CNIC', () => {
    const c = R.buildCandidate(input(), ctx, 'CA-001')
    expect(c).toMatchObject({ ref: 'CA-001', fullName: 'Hassan Raza', stage: 'Applied', cnicLast6: '482913', expectedSalary: 38000, applied: '2026-12-18', rev: 1 })
    expect(c.notes).toEqual([{ at: ctx.now, by: 'afnan', text: 'Added to the candidate book.' }])
    expect(Object.keys(c)).not.toContain('cnic')
  })
  it('moving a stage keeps a trail in the notes and counts the revision', () => {
    const c = R.buildCandidate(input(), ctx, 'CA-001')
    const m = R.moveStage(c, 'Screening', { ...ctx, now: ctx.now + 5 })
    expect(m).toMatchObject({ ok: true, data: { stage: 'Screening', rev: 2, stageAt: ctx.now + 5 } })
    expect((m as { data: R.CandidateDoc }).data.notes.at(-1)!.text).toBe('Moved from Applied to Screening.')
    expect(R.moveStage(c, 'Applied', ctx)).toMatchObject({ ok: false })
    expect(R.moveStage(c, 'Maybe', ctx)).toMatchObject({ ok: false })
  })
  it('notes: trimmed, required, bounded, appended never replaced', () => {
    const c = R.buildCandidate(input(), ctx, 'CA-001')
    expect(R.addNote(c, '   ', ctx)).toMatchObject({ ok: false, message: 'Write a note first.' })
    expect(R.addNote(c, 'x'.repeat(501), ctx)).toMatchObject({ ok: false })
    const n = R.addNote(c, '  Called, will come Monday  ', ctx) as { ok: true; data: R.CandidateDoc }
    expect(n.data.notes).toHaveLength(2)
    expect(n.data.notes[0]).toEqual(c.notes[0])
    expect(n.data.notes[1].text).toBe('Called, will come Monday')
  })
  it('search by name or phone, filters by opening, stage and source', () => {
    const a = R.buildCandidate(input(), ctx, 'CA-001')
    const b = { ...R.buildCandidate(input({ name: 'Fatima Noor', phone: '0333-7712980', opening: 'op2', source: 'Referral' }), ctx, 'CA-002'), stage: 'Interview' as const }
    const all = [a, b]
    expect(R.filterCandidates(all, { q: 'fati', op: '', stage: '', src: '' })).toEqual([b])
    expect(R.filterCandidates(all, { q: '03337712', op: '', stage: '', src: '' })).toEqual([b])
    expect(R.filterCandidates(all, { q: '0333 771', op: '', stage: '', src: '' })).toEqual([b])
    expect(R.filterCandidates(all, { q: '', op: 'op1', stage: '', src: '' })).toEqual([a])
    expect(R.filterCandidates(all, { q: '', op: '', stage: 'Interview', src: 'Referral' })).toEqual([b])
    expect(R.filterCandidates(all, { q: 'nobody', op: '', stage: '', src: '' })).toEqual([])
  })
  it('WhatsApp number from a Pakistan mobile', () => {
    expect(R.whatsapp('0312-4455012')).toBe('wa.me/923124455012')
    expect(R.whatsapp('+92 312 4455012')).toBe('wa.me/923124455012')
    expect(R.whatsapp('12345')).toBe('')
  })
  it('hired this month counts only hires made this month (Karachi)', () => {
    const base = R.buildCandidate(input(), ctx, 'CA-001')
    const hire = (at: string) => ({ ...base, stage: 'Hired' as const, stageAt: Date.parse(at) })
    const list = [hire('2026-12-01T00:30:00+05:00'), hire('2026-11-30T23:30:00+05:00'), { ...base, stage: 'Offer' as const, stageAt: ctx.now }]
    expect(R.hiredThisMonth(list, '2026-12-18')).toBe(1)
  })
})

describe('interviews', () => {
  const cand = R.buildCandidate({ name: 'Fatima Noor', opening: 'op1', phone: '', source: 'Referral', expected: '', cnicLast6: '' }, ctx, 'CA-001')
  const s = (o: Partial<R.ScheduleInput> = {}): R.ScheduleInput => ({ applicant: 'c1', round: 'Round 1', mode: 'In person', interviewer: 'Hira Siddiqui', date: '2026-12-19', time: '11:00', ...o })
  it('schedule validation', () => {
    expect(R.validateSchedule(s(), cand, '2026-12-18')).toBe('')
    expect(R.validateSchedule(s(), undefined, '2026-12-18')).toBe('Pick a candidate.')
    expect(R.validateSchedule(s(), { ...cand, stage: 'Hired' }, '2026-12-18')).toMatch(/already hired/)
    expect(R.validateSchedule(s(), { ...cand, stage: 'Rejected' }, '2026-12-18')).toMatch(/already rejected/)
    expect(R.validateSchedule(s({ date: '2026-12-17' }), cand, '2026-12-18')).toBe('Pick today or a later day.')
    expect(R.validateSchedule(s({ date: '2026-12-18' }), cand, '2026-12-18')).toBe('')
    expect(R.validateSchedule(s({ date: '' }), cand, '2026-12-18')).toBe('Pick the date.')
    expect(R.validateSchedule(s({ time: '25:00' }), cand, '2026-12-18')).toBe('Pick the time.')
    expect(R.validateSchedule(s({ interviewer: ' ' }), cand, '2026-12-18')).toMatch(/who will interview/)
    expect(R.validateSchedule(s({ round: 'Round 9' }), cand, '2026-12-18')).toMatch(/round/)
    expect(R.validateSchedule(s({ mode: 'Video' }), cand, '2026-12-18')).toMatch(/phone/)
  })
  it('a booked interview is Scheduled with no result yet; feedback needs a rating and a recommendation', () => {
    const iv = R.buildInterview(s(), cand, ctx, 'IV-001')
    expect(iv).toMatchObject({ ref: 'IV-001', status: 'Scheduled', rating: 0, recommendation: '', feedback: '', doneAt: 0, rev: 1, opening: 'op1', applicant: 'c1' })
    expect(R.buildFeedback(iv, 0, 'Hire', 'ok', ctx)).toMatchObject({ ok: false })
    expect(R.buildFeedback(iv, 4, '' as 'Hire', 'ok', ctx)).toMatchObject({ ok: false })
    expect(R.buildFeedback(iv, 6, 'Hire', 'ok', ctx)).toMatchObject({ ok: false })
    const done = R.buildFeedback(iv, 4, 'Hire', '  Calm and quick  ', { ...ctx, now: ctx.now + 9 }) as { ok: true; data: R.InterviewDoc }
    expect(done.data).toMatchObject({ status: 'Done', rating: 4, recommendation: 'Hire', feedback: 'Calm and quick', doneAt: ctx.now + 9, rev: 2 })
    expect((R.buildFeedback(iv, 3, 'No hire', '', ctx) as { data: R.InterviewDoc }).data.feedback).toBe('No comment.')
    // updating the feedback later keeps the first finish time
    const upd = R.buildFeedback(done.data, 5, 'Hire', 'Even better', { ...ctx, now: ctx.now + 99 }) as { data: R.InterviewDoc }
    expect(upd.data).toMatchObject({ doneAt: ctx.now + 9, rev: 3, rating: 5 })
    expect(R.feedbackNote(iv, 4, 'No hire')).toBe('Interview feedback from Hira Siddiqui: 4 of 5, no hire.')
  })
  it('interviewers are people of grade P3 and above, by name', () => {
    expect(R.interviewerNames([{ name: 'B', grade: 'P4' }, { name: 'A', grade: 'P3' }, { name: 'C', grade: 'P2' }, { name: 'D', grade: '' }, { name: 'E', grade: 'P5', status: 'inactive' }, { name: 'A', grade: 'P3' }])).toEqual(['A', 'B'])
  })
  it('upcoming interviews sort by date then time', () => {
    const mk = (date: string, time: string) => R.buildInterview(s({ date, time }), cand, ctx, 'IV-x')
    const list = [mk('2026-12-20', '09:00'), mk('2026-12-19', '15:00'), mk('2026-12-19', '09:00')].sort(R.byWhen)
    expect(list.map((i) => i.date + ' ' + i.time)).toEqual(['2026-12-19 09:00', '2026-12-19 15:00', '2026-12-20 09:00'])
  })
})

describe('onboarding checklist', () => {
  it('the template is the mock\'s 13 steps and ends with the five sign-up onboarding tasks', () => {
    expect(R.DEFAULT_TEMPLATE).toHaveLength(13)
    expect(R.SIGNUP_TASKS).toEqual(['Sign-up approved', 'Activation code handed over', 'Account activated', 'Profile photo added', 'Policies read'])
    expect(R.DEFAULT_TEMPLATE.slice(-5).map((t) => t.owner)).toEqual(['Owner', 'HR', 'Worker', 'Worker', 'Worker'])
  })
  it('a checklist copies the template, starts undone and ticks one step at a time', () => {
    const c = R.buildChecklist({ id: 'EMP-1', name: 'Danish Raza', designation: 'Packer', joined: '2026-12-21' }, R.DEFAULT_TEMPLATE, ctx)
    expect(R.progressOf(c)).toEqual({ done: 0, total: 13, pct: 0 })
    const t = R.toggleItem(c, 0, true, { ...ctx, now: ctx.now + 1, by: 'mustafa' }) as { ok: true; data: R.ChecklistDoc }
    expect(t.data.items[0]).toMatchObject({ done: true, doneBy: 'mustafa', doneAt: ctx.now + 1 })
    expect(t.data.items[1].done).toBe(false)
    expect(t.data.rev).toBe(2)
    expect(R.progressOf(t.data)).toEqual({ done: 1, total: 13, pct: 8 })
    const un = R.toggleItem(t.data, 0, false, ctx) as { data: R.ChecklistDoc }
    expect(un.data.items[0]).toMatchObject({ done: false, doneBy: '', doneAt: 0 })
    expect(R.toggleItem(c, 0, false, ctx)).toMatchObject({ ok: true, data: c }) // nothing to change
    expect(R.toggleItem(c, 99, true, ctx)).toMatchObject({ ok: false })
    // the template is not changed by a checklist
    expect(R.DEFAULT_TEMPLATE[0]).toEqual({ label: 'ID card issued', owner: 'HR' })
  })
  it('template edits: a step needs text, is capped, is not repeated', () => {
    expect(R.validateTemplateItem(' ', R.DEFAULT_TEMPLATE)).toBe('Type the step first.')
    expect(R.validateTemplateItem('uniform given', R.DEFAULT_TEMPLATE)).toBe('That step is already on the list.')
    expect(R.validateTemplateItem('Tea with the team', R.DEFAULT_TEMPLATE)).toBe('')
    expect(R.validateTemplateItem('x'.repeat(81), R.DEFAULT_TEMPLATE)).toMatch(/under 80/)
    expect(R.validateTemplateItem('One more', Array.from({ length: 40 }, (_, i) => ({ label: 'S' + i, owner: 'HR' })))).toMatch(/up to 40/)
    const t1 = R.buildTemplate(R.DEFAULT_TEMPLATE, ctx)
    expect(t1).toMatchObject({ kind: 'template', rev: 1, updatedBy: 'afnan' })
    expect(R.buildTemplate(R.DEFAULT_TEMPLATE, ctx, t1).rev).toBe(2)
  })
})
