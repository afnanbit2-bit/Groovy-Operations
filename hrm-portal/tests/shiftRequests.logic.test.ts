// Shift requests, the pure half: validation (the mock's texts), the stored shape, the decision patch, the words, the notice.
import { describe, it, expect } from 'vitest'
import * as R from '@/logic/shiftRequests'
import * as S from '@/logic/shifts'

const PEOPLE = [{ _id: 'e1', name: 'Employee A', department: 'Stitching' }, { _id: 'e2', name: 'Employee B', department: '' }]
const base = { empId: 'e1', shift: 'office', from: '2026-12-21', to: '2026-12-23', why: 'Covering the delivery desk.' }
const build = (o: Partial<typeof base> = {}) => R.buildRequest({ ...base, ...o }, PEOPLE, 'mustafa', 'Mustafa', 1000)

describe('buildRequest: the validation texts', () => {
  it('builds a waiting request with the person, the department, the key and the two days', () => {
    const b = build()
    expect('data' in b && b.data).toMatchObject({ employeeId: 'e1', employeeName: 'Employee A', department: 'Stitching', shift: 'office', fromDate: '2026-12-21', toDate: '2026-12-23', status: 'waiting', requestedBy: 'mustafa', createdAt: 1000, decidedAt: 0, decidedBy: '', decisionNote: '' })
  })
  it('a person is required', () => expect(build({ empId: '' })).toEqual({ error: 'Pick a person.' }))
  it('a shift from the list is required (Cleaning is not offered)', () => {
    expect(build({ shift: '' })).toEqual({ error: 'Pick a shift.' })
    expect(build({ shift: 'cleaning' })).toEqual({ error: 'Pick a shift.' })
    expect(build({ shift: 'nope' })).toEqual({ error: 'Pick a shift.' })
    expect(R.REQUEST_SHIFTS).toEqual(['cutting', 'stitching', 'quality_check', 'fulfilment', 'store_room', 'office'])
  })
  const DAYS = 'Pick a From day, and a To day that is the same or later.'
  it.each([['', '2026-12-21'], ['2026-12-21', ''], ['2026-12-22', '2026-12-21'], ['2026-02-30', '2026-03-01'], ['x', 'y']])('days %s to %s are refused with the mock text', (from, to) => {
    expect(build({ from, to })).toEqual({ error: DAYS })
  })
  it('one day (same From and To) is fine', () => expect('data' in build({ to: '2026-12-21' })).toBe(true))
  it('Why is 5 to 300 characters after trimming, and says how many there are', () => {
    expect(build({ why: '  abcd  ' })).toEqual({ error: 'The reason must be 5 to 300 characters (now 4).' })
    expect(build({ why: '' })).toEqual({ error: 'The reason must be 5 to 300 characters (now 0).' })
    expect('data' in build({ why: 'abcde' })).toBe(true)
    expect('data' in build({ why: 'x'.repeat(300) })).toBe(true)
    expect(build({ why: 'x'.repeat(301) })).toEqual({ error: 'The reason must be 5 to 300 characters (now 301).' })
  })
  it('the texts use no em dash and no 24-hour times', () => {
    for (const t of [R.BANNER, R.VIEW_ONLY_TEXT]) expect(t).not.toMatch(/\u2014|\u2013/)
    expect(R.BANNER).toBe('Approving a request changes this person\u2019s shift for those dates only. Late, early leave and overtime then use the new shift.')
  })
})

describe('decide: only a waiting request, only an approver, never another field', () => {
  const w = { status: 'waiting' as const }
  it('approve and reject patch exactly the five decision keys', () => {
    const a = R.decide(w, 'approve', 'mustafa', 'Mustafa', 5000, '  fine ')
    expect(a).toEqual({ patch: { status: 'approved', decidedBy: 'mustafa', decidedByName: 'Mustafa', decidedAt: 5000, decisionNote: 'fine' } })
    const r = R.decide(w, 'reject', 'afnan', 'Afnan', 6000, '')
    expect('patch' in r && r.patch.status).toBe('rejected')
    expect(Object.keys('patch' in a ? a.patch : {}).sort()).toEqual(['decidedAt', 'decidedBy', 'decidedByName', 'decisionNote', 'status'])
  })
  it('an answered, a cancelled or a missing request cannot be answered again', () => {
    for (const status of ['approved', 'rejected', 'cancelled'] as const) expect(R.decide({ status }, 'approve', 'afnan', 'A', 1, '')).toEqual({ error: 'That request was already answered. Refresh the page.' })
    expect(R.decide(null, 'approve', 'afnan', 'A', 1, '')).toEqual({ error: 'That request could not be found. Refresh the page.' })
  })
  it('Arfat and anyone else cannot answer', () => {
    for (const u of ['arfat', 'dev-worker', '']) expect(R.decide(w, 'approve', u, 'X', 1, '')).toEqual({ error: 'Only Afnan, Ammar and Mustafa can answer shift requests.' })
    expect(R.canAnswer('ammar') && R.canAnswer('afnan') && R.canAnswer('mustafa') && !R.canAnswer('arfat')).toBe(true)
  })
  it('the note is at most 200 characters', () => expect(R.decide(w, 'approve', 'afnan', 'A', 1, 'x'.repeat(201))).toEqual({ error: 'The note can be at most 200 characters (now 201).' }))
})

describe('the words', () => {
  const pol = { shiftTemplatesActive: true }
  const r: R.ShiftReq = { employeeId: 'e1', employeeName: 'Employee A', department: 'Stitching', shift: 'office', fromDate: '2026-12-21', toDate: '2026-12-23', reason: 'why', status: 'approved', requestedBy: 'mustafa', requestedByName: 'Mustafa', createdAt: 1, decidedBy: 'afnan', decidedByName: 'Afnan', decidedAt: Date.UTC(2026, 11, 18, 11, 30), decisionNote: 'ok' }
  it('a shift is shown with 12-hour times', () => {
    expect(R.shiftLabel(pol, 'office')).toMatch(/^Office: \d{1,2}:\d\d (am|pm) to \d{1,2}:\d\d (am|pm)$/)
    expect(R.shiftLabel(pol, 'office')).not.toMatch(/\b1[3-9]:|\b2\d:/)
  })
  it('the pill and the history say who answered and when', () => {
    expect(R.pillText({ ...r, status: 'waiting' })).toBe('Waiting')
    expect(R.pillText(r)).toBe('Approved by Afnan')
    expect(R.history(r)).toBe('Approved by Afnan, 18 Dec 2026, 4:30 pm. Note: ok')
    expect(R.history({ ...r, status: 'rejected', decisionNote: '' })).toBe('Rejected by Afnan, 18 Dec 2026, 4:30 pm.')
    expect(R.history({ ...r, status: 'waiting' })).toBe('')
  })
  it('the notice to the person', () => {
    const a = R.noticeFor(r, 'approved', pol)
    expect(a.type).toBe('shift_request_approved')
    expect(a.message).toContain('Office shift')
    expect(a.message).toContain('21 Dec 2026 to 23 Dec 2026')
    const j = R.noticeFor({ ...r, status: 'rejected', decisionNote: 'Busy week' }, 'rejected', pol)
    expect(j.message).toContain('not approved')
    expect(j.message).toContain('Busy week')
    expect(`${a.message}${j.message}${a.title}${j.title}`).not.toMatch(/\u2014/)
  })
  it('the current shift is the department template, or the company default', () => {
    expect(R.currentShiftLabel(pol, { department: 'Stitching' }, '2026-12-21')).toMatch(/^Stitching: /)
    expect(R.currentShiftLabel(pol, { department: '' }, '2026-12-21')).toMatch(/^Company default: /)
  })
  it('overlapNote speaks only when approved requests of one person share a day', () => {
    const a = { ...r, _id: 'a', decidedAt: 1 }
    const b = { ...r, _id: 'b', decidedAt: 2 }
    expect(R.overlapNote([a, b], 'b')).toContain('same days')
    expect(R.overlapNote([a, { ...b, fromDate: '2027-01-01', toDate: '2027-01-02' }], 'b')).toBe('')
    expect(R.overlapNote([a, { ...b, employeeId: 'e2' }], 'b')).toBe('')
  })
  it('the engine and the screen agree on which shifts exist', () => {
    for (const k of R.REQUEST_SHIFTS) expect(S.TEMPLATE_ORDER).toContain(k)
  })
})
