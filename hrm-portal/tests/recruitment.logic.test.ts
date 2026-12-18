// Recruitment logic (Phase 5): pure functions, no Firestore, no clock.
import { describe, it, expect } from 'vitest'
import * as R from '@/logic/recruitment'

const ctx: R.Ctx = { now: Date.parse('2026-12-18T10:00:00+05:00'), today: '2026-12-18', by: 'afnan', byName: 'Afnan' }
const good = (over: Partial<R.JobForm> = {}): R.JobForm => ({ ...R.newForm(), title: 'Packer', dept: 'Fulfilment', vac: '3', salMin: '28000', salMax: '32000', ...over })

describe('Post a job validation (the mock rules)', () => {
  it('step 1: title, department, vacancies, dates', () => {
    expect(R.validateStep(1, R.newForm())).toEqual({ title: 'Job title is required.', dept: 'Pick a department.' })
    expect(R.validateStep(1, good({ vac: '0' })).vac).toBe('Enter at least 1 vacancy.')
    expect(R.validateStep(1, good({ vac: '1000' })).vac).toBe('Enter 999 vacancies or fewer.')
    expect(R.validateStep(1, good({ issue: '2027-01-10', close: '2027-01-02' })).close).toBe('Closing date must be on or after the issue date.')
    expect(R.validateStep(1, good({ issue: '2027-01-10', close: '2027-01-10' }))).toEqual({})
  })
  it('step 2: experience range and empty questions', () => {
    expect(R.validateStep(2, good({ expMin: '3', expMax: '1' })).expMax).toBe('Maximum years must be at least the minimum.')
    expect(R.validateStep(2, good({ qs: [{ t: ' ', type: 'yn', must: false }] })).q0).toBe('Write the question or remove it.')
    expect(R.validateStep(2, good())).toEqual({})
  })
  it('step 3: a salary RANGE, both ends required, max not below min (no grade band anywhere)', () => {
    expect(R.validateStep(3, good({ salMin: '', salMax: '' }))).toEqual({ salMin: 'Enter the minimum monthly salary.', salMax: 'Enter the maximum monthly salary.' })
    expect(R.validateStep(3, good({ salMin: '50000', salMax: '40000' })).salMax).toBe('Maximum must be at least the minimum.')
    expect(R.validateStep(3, good({ salMin: '40,000', salMax: '55,000' }))).toEqual({})
    expect(JSON.stringify(R.newForm())).not.toMatch(/grade/i)
  })
  it('validateAll reports the first step with a problem', () => {
    expect(R.validateAll(good()).first).toBe(0)
    expect(R.validateAll(good({ title: '', salMax: '' })).first).toBe(1)
    expect(R.validateAll(good({ salMax: '' })).first).toBe(3)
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
    expect(R.probationText(1)).toBe('1 month')
    expect(R.probationText(3)).toBe('3 months')
    expect(R.probationText(0)).toBe('None')
  })
  it('shift falls back to the department default', () => {
    expect(R.shiftOf({ shift: '', dept: 'Stitching' })).toBe('Stitching, 9:00 am to 7:00 pm')
    expect(R.shiftOf({ shift: 'Morning, 7:00 am to 4:00 pm', dept: 'Stitching' })).toBe('Morning, 7:00 am to 4:00 pm')
    expect(R.shiftOf({ shift: '', dept: '' })).toBe('Not set')
  })
  it('richBlocks: bold and bullets as data, markup typed by a person stays text', () => {
    const b = R.richBlocks('Run **overlock** machines\n- Piece rate\n- Clean station\n\n<script>alert(1)</script>')
    expect(b).toEqual([
      { kind: 'p', parts: [{ t: 'Run ', b: false }, { t: 'overlock', b: true }, { t: ' machines', b: false }] },
      { kind: 'ul', items: [[{ t: 'Piece rate', b: false }], [{ t: 'Clean station', b: false }]] },
      { kind: 'p', parts: [{ t: '<script>alert(1)</script>', b: false }] },
    ])
  })
  it('no em dash and no machine-sounding copy in the lists', () => {
    const text = JSON.stringify([R.STAGES, R.PJ_STEPS, R.DEFAULT_TEMPLATE, R.DEPT_SHIFT, R.SHIFT_LIST, R.PJ_BEN, R.PJ_ROUNDS])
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
  it('a published opening carries the stored shape and today as posted; a draft is not posted', () => {
    const o = R.buildOpening(good(), 'Open', ctx, 'OP-001')
    expect(o).toMatchObject({ ref: 'OP-001', title: 'Packer', dept: 'Fulfilment', vacancies: 3, salaryMin: 28000, salaryMax: 32000, status: 'Open', posted: '2026-12-18', createdBy: 'afnan', rev: 1, workplaceType: 'On site' })
    expect(Object.keys(o)).not.toContain('grade')
    const d = R.buildOpening(good(), 'Draft', ctx, 'OP-002')
    expect(d.posted).toBe('')
    expect(R.buildOpening(good({ desig: '' }), 'Open', ctx, 'OP-003').desig).toBe('Packer')
  })
  it('saving an existing draft keeps its ref, creator and date and counts the revision', () => {
    const first = R.buildOpening(good(), 'Draft', ctx, 'OP-002')
    const again = R.buildOpening(good({ title: 'Packer, night' }), 'Open', { ...ctx, now: ctx.now + 1000, by: 'ammar', byName: 'Ammar' }, 'OP-999', first)
    expect(again).toMatchObject({ ref: 'OP-002', createdBy: 'afnan', createdAt: first.createdAt, rev: 2, status: 'Open', posted: '2026-12-18', title: 'Packer, night' })
  })
  it('the form round-trips through the stored document', () => {
    const f = good({ resp: ['Pack', 'Label', ''], must: ['Overlock'], qs: [{ t: 'Can you join in 15 days?', type: 'yn', must: true }], probation: '6', ot: true })
    const back = R.formFromOpening(R.buildOpening(f, 'Draft', ctx, 'OP-001'))
    expect(back).toMatchObject({ title: 'Packer', dept: 'Fulfilment', vac: '3', salMin: '28000', salMax: '32000', must: ['Overlock'], probation: '6', ot: true })
    expect(back.resp).toEqual(['Pack', 'Label'])
    expect(back.qs).toEqual([{ t: 'Can you join in 15 days?', type: 'yn', must: true }])
  })
  it('status moves: only the ones the mock offers', () => {
    const open = R.buildOpening(good(), 'Open', ctx, 'OP-001')
    expect(R.moveOpening(open, 'On hold', ctx)).toMatchObject({ ok: true, data: { status: 'On hold', rev: 2 } })
    expect(R.moveOpening({ ...open, status: 'Closed' }, 'Open', ctx)).toMatchObject({ ok: true })
    expect(R.moveOpening(open, 'Draft', ctx)).toMatchObject({ ok: false })
    expect(R.moveOpening({ ...open, status: 'Closed' }, 'On hold', ctx)).toMatchObject({ ok: false })
  })
  it('a draft that is not complete cannot be published from the drawer', () => {
    const draft = R.buildOpening(good({ salMax: '' }), 'Draft', ctx, 'OP-001')
    const r = R.moveOpening(draft, 'Open', ctx)
    expect(r.ok).toBe(false)
    expect((r as { message: string }).message).toMatch(/Edit draft/)
    const ok = R.moveOpening(R.buildOpening(good(), 'Draft', ctx, 'OP-002'), 'Open', ctx)
    expect(ok).toMatchObject({ ok: true, data: { status: 'Open', posted: '2026-12-18' } })
  })
})

describe('candidates', () => {
  const input = (o: Partial<R.CandidateInput> = {}): R.CandidateInput => ({ name: 'Hassan Raza', opening: 'op1', phone: '0312-4455012', source: 'Walk-in', expected: '38000', cnicLast6: '482913', ...o })
  it('validation: name, an open opening, phone digits, ONLY the last six CNIC digits', () => {
    const open = ['op1']
    expect(R.validateCandidate(input(), open)).toBe('')
    expect(R.validateCandidate(input({ name: ' ' }), open)).toMatch(/name is required/)
    expect(R.validateCandidate(input({ opening: 'op9' }), open)).toMatch(/open openings/)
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
