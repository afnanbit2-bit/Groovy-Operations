// Both-owner approval of a hiring request: the pure logic (src/logic/recruitment.ts) and the rule mirror (src/data/openingRules.ts) that the dev simulation and the tests run every write through.
import { describe, it, expect } from 'vitest'
import * as R from '@/logic/recruitment'
import { openingRuleCheck, type RuleActor } from '@/data/openingRules'
import { USER_DEFS } from '@/auth/userDefs'

const T0 = Date.parse('2026-12-27T10:00:00+05:00')
const ctx = (by: string, byName: string, n = 0): R.Ctx => ({ now: T0 + n * 60000, today: '2026-12-27', by, byName })
const SANA = ctx('mustafa', 'Sana')
const form = (o: Partial<R.JobForm> = {}): R.JobForm => ({ ...R.newForm(), title: 'Stitching Helper', dept: 'Stitching', vac: '2', grade: 'Grade 2', salMin: '30000', salMax: '38000', skills: ['Machine stitching'], notes: 'Replacing two leavers.', ...o })
const owner = (login: string): RuleActor => ({ login, role: 'owner', slot: login })
const manager = (login: string): RuleActor => ({ login, role: 'manager' })
const ok = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  expect(r.ok, JSON.stringify(r)).toBe(true)
  return r as Extract<T, { ok: true }>
}
const filed = (slot = '') => R.fileRequest(form(), SANA, 'OP-010', slot)

describe('the owners come from the user definitions', () => {
  it('the two approving owners are exactly the owner logins of userDefs, with their real display names', () => {
    expect(R.APPR_LOGINS.slice().sort()).toEqual(USER_DEFS.filter((u) => u.role === 'owner').map((u) => u.u).sort())
    expect(R.APPR_LOGINS).toHaveLength(2)
    for (const l of R.APPR_LOGINS) expect(R.ownerNameOf(l)).toBe(USER_DEFS.find((u) => u.u === l)!.name)
    expect(R.ownerNameOf('nobody')).toBe('nobody')
  })
  it('whose answer a signed-in person gives: an owner their own, the simulated owner the first one, nobody else', () => {
    for (const l of R.APPR_LOGINS) expect(R.approverSlot(l, false, true)).toBe(l)
    expect(R.approverSlot('dev-owner', true, true)).toBe(R.APPR_LOGINS[0])
    expect(R.approverSlot('dev-owner', false, true)).toBe('')
    expect(R.approverSlot('mustafa', false, false)).toBe('')
    expect(R.approverSlot('dev-manager', true, false)).toBe('')
    expect(R.approverSlot('claude', false, true)).toBe('')
  })
})

describe('filing a request', () => {
  it('a manager files a Draft that waits for approval, with no answers', () => {
    const d = filed()
    expect(d).toMatchObject({ status: 'Draft', apprState: 'pending', appr: {}, rev: 1, createdBy: 'mustafa', createdByName: 'Sana', posted: '2026-12-27' })
    expect(d.channels).toBeUndefined()
    expect(R.yesCount(d)).toBe(0)
    expect(d.apprHist!.map((h) => h.t)).toEqual(['Sana sent it for approval.'])
  })
  it('an owner who files has said yes by filing: their own slot, and only theirs', () => {
    const [a, b] = R.APPR_LOGINS
    const d = R.fileRequest(form(), ctx(a, R.ownerNameOf(a)), 'OP-010', a)
    expect(Object.keys(d.appr!)).toEqual([a])
    expect(d.appr![a]).toMatchObject({ v: 'yes' })
    expect(d.appr![b]).toBeUndefined()
    expect(R.yesCount(d)).toBe(1)
    expect(d.apprHist!.map((h) => h.t)).toEqual([`${R.ownerNameOf(a)} sent it for approval.`, `${R.ownerNameOf(a)} said yes.`])
  })
  it('it is not an open vacancy and carries no channels, whoever filed it', () => {
    for (const d of [filed(), filed(R.APPR_LOGINS[0])]) {
      expect(R.isOpenVacancy(d)).toBe(false)
      expect(R.isApproved(d)).toBe(false)
      expect(R.isPending(d)).toBe(true)
    }
  })
})

describe('the owners answer', () => {
  const [a, b] = R.APPR_LOGINS
  it('both yes opens the request in the same write; the order does not matter', () => {
    for (const [first, second] of [[a, b], [b, a]]) {
      const one = ok(R.answerRequest(filed(), first, 'yes', '', ctx(first, first, 1))).data
      expect(one).toMatchObject({ apprState: 'pending', status: 'Draft', rev: 2 })
      expect(R.isOpenVacancy(one)).toBe(false)
      const two = ok(R.answerRequest(one, second, 'yes', '', ctx(second, second, 2))).data
      expect(two).toMatchObject({ apprState: 'approved', status: 'Open', rev: 3, posted: '2026-12-27' })
      expect(R.isOpenVacancy(two)).toBe(true)
      expect(R.yesCount(two)).toBe(2)
      expect(two.apprHist!.at(-1)!.t).toMatch(/said yes\. The request is open\.$/)
    }
  })
  it('an owner who filed already has a yes: the other owner\'s yes is the only one missing', () => {
    const open = ok(R.answerRequest(filed(a), b, 'yes', '', ctx(b, b, 1))).data
    expect(open).toMatchObject({ apprState: 'approved', status: 'Open' })
  })
  it('one no closes it for good: the reason is required (1 to 200 characters), the other owner\'s yes stays on record, it stays a Draft', () => {
    const start = ok(R.answerRequest(filed(), a, 'yes', '', ctx(a, a, 1))).data
    expect(R.answerRequest(start, b, 'no', '   ', ctx(b, b, 2))).toMatchObject({ ok: false, message: 'Write the reason for declining.' })
    expect(R.answerRequest(start, b, 'no', 'x'.repeat(201), ctx(b, b, 2))).toMatchObject({ ok: false, message: 'Keep the reason under 200 characters.' })
    const dec = ok(R.answerRequest(start, b, 'no', ' Headcount is full until March. ', ctx(b, b, 2))).data
    expect(dec).toMatchObject({ apprState: 'declined', status: 'Draft' })
    expect(dec.appr![a]).toMatchObject({ v: 'yes' })
    expect(dec.appr![b]).toMatchObject({ v: 'no', reason: 'Headcount is full until March.' })
    expect(R.declineReason(dec)).toBe('Headcount is full until March.')
    expect(R.isOpenVacancy(dec)).toBe(false)
    expect(ok(R.answerRequest(filed(), b, 'no', 'x'.repeat(200), ctx(b, b, 2))).data.apprState).toBe('declined')
  })
  it('a declined or approved request takes no more answers, and moves, channels and edits are refused too', () => {
    const dec = ok(R.answerRequest(filed(a), b, 'no', 'Not now', ctx(b, b, 1))).data
    const open = ok(R.answerRequest(filed(a), b, 'yes', '', ctx(b, b, 1))).data
    expect(R.answerRequest(dec, a, 'yes', '', ctx(a, a, 2))).toMatchObject({ ok: false })
    expect(R.answerRequest(dec, b, 'yes', '', ctx(b, b, 2))).toMatchObject({ ok: false })
    expect(R.answerRequest(open, a, 'no', 'Changed my mind', ctx(a, a, 2))).toMatchObject({ ok: false, message: 'This request is already approved.' })
    expect(R.moveOpening(dec, 'Open', ctx(a, a))).toMatchObject({ ok: false })
    expect(R.moveOpening(filed(a), 'Open', ctx(a, a))).toMatchObject({ ok: false, message: 'This request is waiting for both owners to say yes.' })
    expect(R.addChannel(dec, R.newChannelInput('2026-12-27'), ctx(a, a))).toMatchObject({ ok: false, message: 'Posting channels unlock when both owners have said yes.' })
    expect(R.addChannel(filed(), R.newChannelInput('2026-12-27'), ctx(a, a))).toMatchObject({ ok: false, message: 'Posting channels unlock when both owners have said yes.' })
    expect(R.editRequest(dec, form({ vac: '9' }), ctx(a, a))).toMatchObject({ ok: false })
    expect(R.withdrawRequest(dec, SANA)).toMatchObject({ ok: false })
  })
  it('an owner may change their own answer until the other has answered (a yes to a no); the same answer twice is refused', () => {
    const yes = ok(R.answerRequest(filed(), a, 'yes', '', ctx(a, a, 1))).data
    expect(R.answerRequest(yes, a, 'yes', '', ctx(a, a, 2))).toMatchObject({ ok: false, message: 'You have already said yes.' })
    const flip = ok(R.answerRequest(yes, a, 'no', 'Changed my mind', ctx(a, a, 2))).data
    expect(flip).toMatchObject({ apprState: 'declined' })
    expect(flip.appr![a]).toMatchObject({ v: 'no' })
    // once the other owner has answered the request is no longer pending: nothing is left to change
    const done = ok(R.answerRequest(yes, b, 'yes', '', ctx(b, b, 2))).data
    expect(R.answerRequest(done, a, 'no', 'Too late', ctx(a, a, 3)).ok).toBe(false)
  })
  it('only the two owners answer: any other login is refused', () => {
    for (const who of ['mustafa', 'arfat', 'dev-owner', 'claude', '']) expect(R.answerRequest(filed(), who, 'yes', '', ctx(who, who))).toMatchObject({ ok: false, message: 'Only the two owners can say yes or no to a hiring request.' })
  })
  it('the answers on file decide the state', () => {
    const y = { v: 'yes', at: 'x' } as const
    const n = { v: 'no', at: 'x', reason: 'r' } as const
    expect(R.stateOfAppr({})).toBe('pending')
    expect(R.stateOfAppr({ [a]: y })).toBe('pending')
    expect(R.stateOfAppr({ [a]: y, [b]: y })).toBe('approved')
    expect(R.stateOfAppr({ [a]: y, [b]: n })).toBe('declined')
    expect(R.stateOfAppr({ [b]: n })).toBe('declined')
  })
})

describe('the requester withdraws', () => {
  it('a pending request is closed as declined, the answers stay, and the reason shown is the withdrawal', () => {
    const [a] = R.APPR_LOGINS
    const w = ok(R.withdrawRequest(filed(a), SANA)).data
    expect(w).toMatchObject({ apprState: 'declined', status: 'Draft', rev: 2 })
    expect(w.appr).toEqual(filed(a).appr)
    expect(R.declineReason(w)).toBe('Withdrawn by requester')
    expect(w.apprHist!.at(-1)!.t).toBe('Sana withdrew the request.')
    expect(R.apprPill(w)).toEqual({ t: 'Declined', c: 'red' })
  })
})

describe('editing a request that is waiting', () => {
  const [a] = R.APPR_LOGINS
  const waiting = () => ok(R.answerRequest(filed(), a, 'yes', '', ctx(a, a, 1))).data
  it('changing the openings clears both yeses and writes the history line', () => {
    const e = ok(R.editRequest(waiting(), form({ vac: '3' }), ctx('mustafa', 'Sana', 5))).data
    expect(e).toMatchObject({ apprState: 'pending', status: 'Draft', appr: {}, vacancies: 3, rev: 3, ref: 'OP-010', createdBy: 'mustafa' })
    expect(e.apprHist!.at(-1)!.t).toBe('Sana changed Openings from 2 to 3. Both yeses cleared.')
  })
  it('each of role, department, openings, grade, salary and needed-by clears the yeses', () => {
    const cases: Array<[Partial<R.JobForm>, RegExp]> = [
      [{ title: 'Stitching Lead' }, /Role from Stitching Helper to Stitching Lead/],
      [{ dept: 'Cutting' }, /Department from Stitching to Cutting/],
      [{ vac: '5' }, /Openings from 2 to 5/],
      [{ grade: 'Grade 4' }, /Grade from Grade 2 to Grade 4/],
      [{ salMin: '31000' }, /Salary range from PKR 30,000 to PKR 38,000 to PKR 31,000 to PKR 38,000/],
      [{ salMax: '39000' }, /Salary range/],
      [{ needed: '2027-01-15' }, /Needed by from none to 15 Jan 2027/],
    ]
    for (const [patch, re] of cases) {
      const e = ok(R.editRequest(waiting(), form(patch), ctx('mustafa', 'Sana', 5))).data
      expect(e.appr, JSON.stringify(patch)).toEqual({})
      expect(e.apprHist!.at(-1)!.t, JSON.stringify(patch)).toMatch(re)
    }
  })
  it('an owner who edits is not given their yes back: both are asked again', () => {
    const e = ok(R.editRequest(filed(a), form({ vac: '4' }), ctx(a, R.ownerNameOf(a), 3))).data
    expect(e.appr).toEqual({})
    expect(R.yesCount(e)).toBe(0)
    expect(R.apprPill(e)).toEqual({ t: '0 of 2', c: 'amber' })
  })
  it('changing only the notes, the skills or the experience keeps the yeses and adds no history line', () => {
    const w = waiting()
    for (const patch of [{ notes: 'Different note.' }, { skills: ['Machine stitching', 'Overlock'] }, { expMin: '1', expMax: '3' }]) {
      const e = ok(R.editRequest(w, form(patch), ctx('mustafa', 'Sana', 5))).data
      expect(e.appr, JSON.stringify(patch)).toEqual(w.appr)
      expect(e.apprHist).toEqual(w.apprHist)
      expect(e.apprState).toBe('pending')
    }
  })
  it('nothing changed is refused; several changes make one line; the history keeps the last 20 lines', () => {
    expect(R.editRequest(waiting(), form(), ctx('mustafa', 'Sana', 5))).toMatchObject({ ok: false, message: 'Nothing was changed.' })
    const e = ok(R.editRequest(waiting(), form({ vac: '3', dept: 'Cutting' }), ctx('mustafa', 'Sana', 5))).data
    expect(e.apprHist!.at(-1)!.t).toBe('Sana changed Department from Stitching to Cutting, Openings from 2 to 3. Both yeses cleared.')
    let d = waiting()
    for (let i = 0; i < 30; i++) d = ok(R.editRequest(d, form({ vac: String(3 + (i % 2)) }), ctx('mustafa', 'Sana', 10 + i))).data
    expect(d.apprHist).toHaveLength(R.LIMITS.hist)
  })
  it('a request with no yes yet says nothing about clearing them', () => {
    const e = ok(R.editRequest(filed(), form({ vac: '3' }), SANA)).data
    expect(e.apprHist!.at(-1)!.t).toBe('Sana changed Openings from 2 to 3.')
  })
})

describe('old documents (no apprState) are approved and left alone', () => {
  const legacy = R.buildOpening(form(), 'Open', ctx('afnan', 'Afnan'), 'OP-001')
  it('they count as approved and open, show no approval pill and are not rewritten by the logic', () => {
    expect(legacy.apprState).toBeUndefined()
    expect(R.isLegacy(legacy)).toBe(true)
    expect(R.isApproved(legacy)).toBe(true)
    expect(R.isOpenVacancy(legacy)).toBe(true)
    expect(R.apprPill(legacy)).toBeNull()
    expect(R.listPill(legacy)).toEqual({ t: 'Open', c: 'green' })
    expect(R.headPill(legacy)).toEqual({ t: 'Open', c: 'green' })
    expect(R.yesCount(legacy)).toBe(0)
    const m = ok(R.moveOpening(legacy, 'On hold', ctx('afnan', 'Afnan', 1))).data
    expect(Object.keys(m).sort()).toEqual(Object.keys(legacy).sort())
    expect('apprState' in m || 'appr' in m || 'apprHist' in m).toBe(false)
    expect(ok(R.addChannel(legacy, R.newChannelInput('2026-12-27'), ctx('afnan', 'Afnan', 2))).data.channels).toHaveLength(1)
    expect(R.answerRequest(legacy, R.APPR_LOGINS[0], 'yes', '', ctx('afnan', 'Afnan'))).toMatchObject({ ok: false, message: 'This request does not need approval.' })
  })
  it('a request that is Open but pending or declined (it cannot happen, but) is never counted as a vacancy', () => {
    expect(R.isOpenVacancy({ status: 'Open', apprState: 'pending' })).toBe(false)
    expect(R.isOpenVacancy({ status: 'Open', apprState: 'declined' })).toBe(false)
    expect(R.isOpenVacancy({ status: 'Draft', apprState: 'approved' })).toBe(false)
    expect(R.isOpenVacancy({ status: 'Open', apprState: 'approved' })).toBe(true)
    expect(R.isOpenVacancy({ status: 'Open' })).toBe(true)
  })
})

describe('the pills', () => {
  const [a, b] = R.APPR_LOGINS
  it('list, second pill and header, for pending, declined and approved', () => {
    const p = filed(a)
    expect([R.listPill(p), R.apprPill(p), R.headPill(p)]).toEqual([{ t: 'Pending', c: 'gray' }, { t: '1 of 2', c: 'amber' }, { t: 'Pending approval', c: 'gray' }])
    const d = ok(R.answerRequest(p, b, 'no', 'No', ctx(b, b, 1))).data
    expect([R.listPill(d), R.apprPill(d), R.headPill(d)]).toEqual([{ t: 'Not open', c: 'gray' }, { t: 'Declined', c: 'red' }, { t: 'Declined', c: 'red' }])
    const o = ok(R.answerRequest(p, b, 'yes', '', ctx(b, b, 1))).data
    expect([R.listPill(o), R.apprPill(o), R.headPill(o)]).toEqual([{ t: 'Open', c: 'green' }, null, { t: 'Open', c: 'green' }])
  })
  it('the time text is Karachi time', () => {
    expect(R.stampText(Date.parse('2026-12-27T15:10:00+05:00'))).toBe('27 Dec 2026, 3:10 pm')
    expect(R.stampText(Date.parse('2026-12-27T15:10:00+05:00'), false)).toBe('27 Dec, 3:10 pm')
    expect(R.stampText(Date.parse('2026-12-27T00:05:00+05:00'), false)).toBe('27 Dec, 12:05 am')
  })
})

// ---------------------------------------------------------------------------------------------------------------------------
// The rule mirror: the same cases the Firestore emulator test (tests/rules-emulator-hrm-openings.js) proves against the real rules
// ---------------------------------------------------------------------------------------------------------------------------
describe('openingRuleCheck: approval (mirrors firestore.hrm.rules)', () => {
  const [a, b] = R.APPR_LOGINS
  const raw = (d: R.OpeningDoc) => ({ ...d }) as Record<string, unknown>
  const next = (d: R.OpeningDoc, patch: Record<string, unknown> = {}) => ({ ...raw(d), rev: d.rev + 1, updatedAt: d.updatedAt + 1, ...patch })
  const yes = (n = 0) => ({ v: 'yes', at: new Date(T0 + n).toISOString() })
  const no = (reason = 'Not now') => ({ v: 'no', at: new Date(T0).toISOString(), reason })

  it('a manager can file pending; an owner can file with their own yes; nothing else', () => {
    expect(openingRuleCheck(null, raw(filed()), manager('mustafa'))).toBe('')
    expect(openingRuleCheck(null, raw(R.fileRequest(form(), ctx(a, a), 'OP-011', a)), owner(a))).toBe('')
    expect(openingRuleCheck(null, raw(R.fileRequest(form(), ctx(a, a), 'OP-011', '')), owner(a))).toBe('')
    expect(openingRuleCheck(null, { ...raw(filed()), appr: { [a]: yes() } }, manager('mustafa'))).not.toBe('')
    expect(openingRuleCheck(null, { ...raw(filed()), appr: { mustafa: yes() } }, manager('mustafa'))).not.toBe('')
    expect(openingRuleCheck(null, { ...raw(R.fileRequest(form(), ctx(a, a), 'OP-011', a)), appr: { [b]: yes() } }, owner(a))).not.toBe('')
    expect(openingRuleCheck(null, { ...raw(R.fileRequest(form(), ctx(a, a), 'OP-011', a)), appr: { [a]: yes(), [b]: yes() } }, owner(a))).not.toBe('')
    expect(openingRuleCheck(null, { ...raw(filed()), createdBy: 'ammar' }, manager('mustafa'))).toMatch(/createdBy/)
    expect(openingRuleCheck(null, { ...raw(filed()), status: 'Open', posted: '2026-12-27' }, manager('mustafa'))).toMatch(/Draft/)
    expect(openingRuleCheck(null, { ...raw(R.buildOpening(form(), 'Open', ctx(a, a), 'OP-011')) }, owner(a))).toMatch(/Draft/)
    expect(openingRuleCheck(null, raw(filed()), { login: 'emp-a', role: 'worker' })).toBe('owners and managers only')
    expect(openingRuleCheck(null, { ...raw(filed()), channels: [{ channel: 'Rozee' }] }, manager('mustafa'))).toMatch(/channels/)
  })
  it('a manager cannot approve, decline or open; owner A cannot write owner B\'s slot', () => {
    const p = filed()
    for (const m of ['mustafa', 'arfat']) {
      expect(openingRuleCheck(p as never, next(p, { appr: { [a]: yes() } }), manager(m)), m).not.toBe('')
      expect(openingRuleCheck(p as never, next(p, { appr: { [a]: yes(), [b]: yes() }, apprState: 'approved', status: 'Open' }), manager(m))).not.toBe('')
      expect(openingRuleCheck(p as never, next(p, { appr: { [a]: no() }, apprState: 'declined' }), manager(m))).not.toBe('')
    }
    expect(openingRuleCheck(p as never, next(p, { appr: { [b]: yes() } }), owner(a))).not.toBe('')
    expect(openingRuleCheck(p as never, next(p, { appr: { [a]: yes() } }), owner(b))).not.toBe('')
    expect(openingRuleCheck(p as never, next(p, { appr: { [a]: yes() } }), owner(a))).toBe('')
  })
  it('one yes alone cannot open; both yes open in one write; a status or state that disagrees with the answers is refused', () => {
    const p = filed()
    expect(openingRuleCheck(p as never, next(p, { appr: { [a]: yes() }, apprState: 'approved', status: 'Open' }), owner(a))).not.toBe('')
    expect(openingRuleCheck(p as never, next(p, { appr: { [a]: yes() }, status: 'Open' }), owner(a))).not.toBe('')
    const one = ok(R.answerRequest(p, a, 'yes', '', ctx(a, a, 1))).data
    expect(openingRuleCheck(p as never, raw(one), owner(a))).toBe('')
    const two = ok(R.answerRequest(one, b, 'yes', '', ctx(b, b, 2))).data
    expect(two).toMatchObject({ status: 'Open', apprState: 'approved' })
    expect(openingRuleCheck(one as never, raw(two), owner(b))).toBe('')
    expect(openingRuleCheck(one as never, next(one, { appr: two.appr }), owner(b))).not.toBe('')
    expect(openingRuleCheck(one as never, next(one, { appr: two.appr, status: 'Open' }), owner(b))).not.toBe('')
    expect(openingRuleCheck(one as never, next(one, { appr: two.appr, apprState: 'approved' }), owner(b))).not.toBe('')
  })
  it('one no declines, needs a reason, and a declined request is closed to everyone', () => {
    const one = ok(R.answerRequest(filed(), a, 'yes', '', ctx(a, a, 1))).data
    const dec = ok(R.answerRequest(one, b, 'no', 'Headcount is full.', ctx(b, b, 2))).data
    expect(openingRuleCheck(one as never, raw(dec), owner(b))).toBe('')
    expect(openingRuleCheck(one as never, next(one, { appr: { [a]: yes(), [b]: { v: 'no', at: 'x'.repeat(12) } }, apprState: 'declined' }), owner(b))).not.toBe('')
    for (const who of [owner(a), owner(b), manager('mustafa')]) {
      expect(openingRuleCheck(dec as never, next(dec, { notes: 'x' }), who)).toBe('a declined request is closed')
      expect(openingRuleCheck(dec as never, next(dec, { status: 'Open', apprState: 'approved', appr: { [a]: yes(), [b]: yes() } }), who)).not.toBe('')
    }
  })
  it('an edit of a main detail must clear the yeses; a note edit must keep them; only the requester or an owner may edit', () => {
    const one = ok(R.answerRequest(filed(), a, 'yes', '', ctx(a, a, 1))).data
    for (const patch of [{ title: 'Other' }, { dept: 'Cutting' }, { vacancies: 5 }, { grade: 4 }, { salaryMin: 29000 }, { salaryMax: 39000 }, { neededBy: '2027-02-01' }]) {
      expect(openingRuleCheck(one as never, next(one, patch), manager('mustafa')), JSON.stringify(patch)).not.toBe('')
      expect(openingRuleCheck(one as never, next(one, { ...patch, appr: { [a]: yes(), [b]: yes() } }), manager('mustafa')), JSON.stringify(patch)).not.toBe('')
      for (const who of [manager('mustafa'), owner(a), owner(b)]) expect(openingRuleCheck(one as never, next(one, { ...patch, appr: {} }), who), JSON.stringify(patch)).toBe('')
    }
    for (const patch of [{ notes: 'x' }, { mustSkills: ['Overlock'] }, { expMin: 1, expMax: 3 }]) {
      expect(openingRuleCheck(one as never, next(one, patch), manager('mustafa'))).toBe('')
      expect(openingRuleCheck(one as never, next(one, patch), owner(b))).toBe('')
      expect(openingRuleCheck(one as never, next(one, { ...patch, appr: {} }), manager('mustafa'))).not.toBe('')
    }
    expect(openingRuleCheck(one as never, next(one, { notes: 'x' }), manager('arfat'))).not.toBe('')
    expect(openingRuleCheck(one as never, next(one, { notes: 'x', status: 'Open' }), manager('mustafa'))).not.toBe('')
    expect(openingRuleCheck(one as never, next(one, { notes: 'x', channels: [{ channel: 'Rozee' }] }), manager('mustafa'))).not.toBe('')
    expect(openingRuleCheck(one as never, next(one, { notes: 'x', appr: { [a]: yes(), [b]: yes() } }), manager('mustafa'))).not.toBe('')
  })
  it('only the requester withdraws, and only without touching the answers', () => {
    const one = ok(R.answerRequest(filed(), a, 'yes', '', ctx(a, a, 1))).data
    const w = ok(R.withdrawRequest(one, SANA)).data
    expect(openingRuleCheck(one as never, raw(w), manager('mustafa'))).toBe('')
    expect(openingRuleCheck(one as never, raw(w), manager('arfat'))).not.toBe('')
    expect(openingRuleCheck(one as never, { ...raw(w), appr: {} }, manager('mustafa'))).not.toBe('')
  })
  it('old documents behave as before: owners only, the same moves and keys; they cannot join the approval step', () => {
    const old = R.buildOpening(form(), 'Open', ctx(a, a), 'OP-001')
    const m = ok(R.moveOpening(old, 'On hold', ctx(a, a, 1))).data
    expect(openingRuleCheck(old as never, raw(m), owner(a))).toBe('')
    expect(openingRuleCheck(old as never, raw(m), manager('mustafa'))).not.toBe('')
    expect(openingRuleCheck(old as never, next(old, { title: 'Changed' }), owner(a))).not.toBe('')
    expect(openingRuleCheck(old as never, next(old, { apprState: 'approved' }), owner(a))).not.toBe('')
    expect(openingRuleCheck(old as never, next(old, { apprState: 'pending', status: 'Draft' }), owner(a))).not.toBe('')
    const oldDraft = R.buildOpening(form(), 'Draft', ctx(a, a), 'OP-001')
    expect(openingRuleCheck(oldDraft as never, next(oldDraft, { title: 'Edited' }), owner(a))).toBe('')
    expect(openingRuleCheck(oldDraft as never, next(oldDraft, { title: 'Edited' }), manager('mustafa'))).not.toBe('')
  })
  it('an approved request moves like an old one: owners only', () => {
    const open = ok(R.answerRequest(filed(a), b, 'yes', '', ctx(b, b, 1))).data
    const m = ok(R.moveOpening(open, 'On hold', ctx(a, a, 2))).data
    expect(openingRuleCheck(open as never, raw(m), owner(a))).toBe('')
    expect(openingRuleCheck(open as never, raw(m), manager('mustafa'))).not.toBe('')
    expect(openingRuleCheck(open as never, next(open, { appr: {} }), owner(a))).not.toBe('')
    expect(openingRuleCheck(open as never, next(open, { title: 'Changed' }), owner(a))).not.toBe('')
  })
})
