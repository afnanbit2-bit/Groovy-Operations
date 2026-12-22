// "Annual leave starts after 12 months of continuous service" (policy key leaveAnnualAfterMonths): the logic, and its parity with the main app's js/hrm-leave.js.
//  - not eligible on a day: no Annual on that day; an absence comes off Casual, and when Casual is 0 it stays an absence (cut)
//  - an Annual request is refused with the start date; Casual and Sick are not affected; judged on the leave date, not the request date
//  - a blank or invalid join date is eligible; the end of the month clamps; 0 months = from day one; an absent key = 12
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'
import * as L from '@/logic/leave'
import { boardRow } from '@/logic/leaveBoard'
import { ruleWords } from '@/logic/leaveWords'

const root = resolve(__dirname, '../..')
const O = runInNewContext(
  readFileSync(resolve(root, 'js/hrm-shifts.js'), 'utf8') + '\n' + readFileSync(resolve(root, 'js/hrm-leave.js'), 'utf8') + '\n;({hleavePolicy,hleaveAddMonths,hleaveAnnualStart,hleaveAnnualOpenOn,hleaveAllocate,hleaveDeriveAuto,hleaveValidate,hleaveDecideBuild,hleaveBalance})',
  {},
) as Record<string, (...a: unknown[]) => unknown>
const j = (x: unknown) => JSON.parse(JSON.stringify(x === undefined ? null : x))

const BASE = { leaveActive: true, leaveFrom: '2027-01-01', leaveDaysAnnual: 7, leaveDaysCasual: 5, leaveDaysSick: 7 }
const pol = (o: Record<string, unknown> = {}) => L.leavePolicy({ ...BASE, ...o })

describe('the policy key', () => {
  it('missing, blank or bad = 12; 0 to 36 whole months are read as written; a bad one is named', () => {
    expect(L.leavePolicy(BASE).annualAfter).toBe(12)
    for (const v of [undefined, null, '']) expect(L.leavePolicy({ ...BASE, leaveAnnualAfterMonths: v }).annualAfter).toBe(12)
    for (const v of [0, 1, 6, 12, 36, '24']) expect(L.leavePolicy({ ...BASE, leaveAnnualAfterMonths: v }).annualAfter).toBe(Number(v))
    for (const v of [-1, 37, 1.5, 'abc', NaN]) {
      const p = L.leavePolicy({ ...BASE, leaveAnnualAfterMonths: v })
      expect(p.annualAfter).toBe(12)
      expect(p.invalid).toContain('leaveAnnualAfterMonths')
    }
  })
  it('the main app reads it the same way', () => {
    for (const v of [undefined, null, '', 0, 1, 12, 36, '24', -1, 37, 1.5, 'abc']) expect(j(L.leavePolicy({ ...BASE, leaveAnnualAfterMonths: v }))).toEqual(j(O.hleavePolicy({ ...BASE, leaveAnnualAfterMonths: v })))
  })
})

describe('the start date: join date + N calendar months, end of month clamped', () => {
  const cases: Array<[string, number, string]> = [
    ['2026-03-03', 12, '2027-03-03'], ['2026-01-31', 1, '2026-02-28'], ['2024-01-31', 1, '2024-02-29'], ['2026-08-31', 6, '2027-02-28'], ['2025-02-28', 12, '2026-02-28'],
    ['2024-02-29', 12, '2025-02-28'], ['2026-11-30', 3, '2027-02-28'], ['2026-12-15', 1, '2027-01-15'], ['2026-12-31', 24, '2028-12-31'], ['2026-10-31', 4, '2027-02-28'],
  ]
  for (const [join, n, want] of cases)
    it(`${join} + ${n} months = ${want}`, () => {
      expect(L.addMonths(join, n)).toBe(want)
      expect(O.hleaveAddMonths(join, n)).toBe(want)
      expect(L.annualStart(pol({ leaveAnnualAfterMonths: n }), join)).toBe(want)
    })
  it('no wait: 0 months, leave off, or a blank / invalid join date', () => {
    expect(L.annualStart(pol({ leaveAnnualAfterMonths: 0 }), '2026-12-01')).toBe('')
    expect(L.annualStart(pol({ leaveActive: false }), '2026-12-01')).toBe('')
    for (const bad of ['', undefined, null, 'soon', '2026-02-30', '2026-13-01', 5]) {
      expect(L.annualStart(pol(), bad)).toBe('')
      expect(O.hleaveAnnualStart(pol(), bad)).toBe('')
      expect(L.annualOpenOn(pol(), bad, '2027-01-02')).toBe(true)
    }
  })
  it('eligible from the start date itself, not the day before', () => {
    expect(L.annualOpenOn(pol(), '2026-03-03', '2027-03-02')).toBe(false)
    expect(L.annualOpenOn(pol(), '2026-03-03', '2027-03-03')).toBe(true)
  })
})

describe('what an absence with no request comes off', () => {
  const abs = (d: string, n = 1) => ({ d, n })
  const taken = (ev: L.AutoEvent) => ev.taken.map((t) => t.type + ':' + t.days).join(',') + (ev.cut ? ' cut ' + ev.cut : '')
  it('under 12 months: Casual, never Annual; the Annual line is untouched', () => {
    const a = L.allocate(pol(), [], 'p1', '2027', [abs('2027-02-02'), abs('2027-02-03')], [], '2026-06-15')
    expect(a.events.map(taken)).toEqual(['casual:1', 'casual:1'])
    expect(a.lines.annual.auto).toBe(0)
    expect(a.lines.casual.auto).toBe(2)
  })
  it('under 12 months with Casual 0: the day stays an absence (cut) and pay is docked', () => {
    const a = L.allocate(pol({ leaveDaysCasual: 2 }), [], 'p1', '2027', [abs('2027-02-02'), abs('2027-02-03'), abs('2027-02-04')], [], '2026-06-15')
    expect(a.events.map(taken)).toEqual(['casual:1', 'casual:1', ' cut 1'])
    expect(a.lines.annual.remaining).toBe(7)
  })
  it('Casual not set at all: every absence is cut', () => {
    const a = L.allocate(pol({ leaveDaysCasual: 0 }), [], 'p1', '2027', [abs('2027-02-02')], [], '2026-06-15')
    expect(a.events.map(taken)).toEqual([' cut 1'])
  })
  it('12+ months: Annual first, then Casual, exactly as before', () => {
    const days = Array.from({ length: 9 }, (_, i) => abs('2027-02-' + String(i + 1).padStart(2, '0')))
    const withJoin = L.allocate(pol(), [], 'p1', '2027', days, [], '2025-01-01')
    const without = L.allocate(pol(), [], 'p1', '2027', days, [])
    expect(j(withJoin)).toEqual(j(without))
    expect(withJoin.events.map(taken).slice(0, 7)).toEqual(Array(7).fill('annual:1'))
    expect(withJoin.events.map(taken).slice(7)).toEqual(['casual:1', 'casual:1'])
  })
  it('blank or invalid join date: eligible, same as no join at all', () => {
    for (const join of ['', 'junk', '2026-02-30']) expect(j(L.allocate(pol(), [], 'p1', '2027', [abs('2027-02-02')], [], join))).toEqual(j(L.allocate(pol(), [], 'p1', '2027', [abs('2027-02-02')], [])))
  })
  it('the day it opens in the middle of the year: before it Casual, on and after it Annual', () => {
    const a = L.allocate(pol(), [], 'p1', '2027', [abs('2027-03-02'), abs('2027-03-03'), abs('2027-03-04')], [], '2026-03-03')
    expect(a.events.map(taken)).toEqual(['casual:1', 'annual:1', 'annual:1'])
  })
  it('a half-day absence takes 0.5 from Casual for someone under 12 months', () => {
    const a = L.allocate(pol(), [], 'p1', '2027', [abs('2027-02-02', 0.5)], [], '2026-06-15')
    expect(a.events.map(taken)).toEqual(['casual:0.5'])
  })
  it('a reversal puts a day back on the type it came off (Casual here), and with no type stored it goes back on Casual', () => {
    const adj = [{ employeeId: 'p1', date: '2027-02-02', type: 'casual', reason: 'approved', by: 'mustafa' }]
    const a = L.allocate(pol(), [], 'p1', '2027', [abs('2027-02-02'), abs('2027-02-03')], adj, '2026-06-15')
    expect(a.events[0]).toMatchObject({ reversed: true, backOn: 'casual' })
    expect(a.lines.casual.auto).toBe(1)
    const noType = [{ employeeId: 'p1', date: '2027-02-02', reason: 'approved', by: 'mustafa' }]
    expect(L.allocate(pol(), [], 'p1', '2027', [abs('2027-02-02')], noType, '2026-06-15').events[0].backOn).toBe('casual')
  })
  it('the rule off (0 months) or leave off: nobody is held back', () => {
    expect(L.allocate(pol({ leaveAnnualAfterMonths: 0 }), [], 'p1', '2027', [abs('2027-02-02')], [], '2026-12-01').events.map(taken)).toEqual(['annual:1'])
  })
  it('parity: the main app gives the same events, lines and short for random people, absences and requests', () => {
    let seed = 7
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n)
    for (let i = 0; i < 300; i++) {
      const p = { ...BASE, leaveDaysAnnual: rnd(9), leaveDaysCasual: rnd(9), leaveDaysSick: 7, leaveAnnualAfterMonths: [undefined, 0, 1, 3, 6, 12, 24][rnd(7)], leaveAutoDeduct: rnd(5) !== 0 }
      const join = ['', '2024-01-01', '2026-06-30', '2026-11-30', '2026-12-31', '2027-02-10', 'x'][rnd(7)]
      const absences = Array.from({ length: rnd(14) }, () => ({ d: '2027-' + String(1 + rnd(12)).padStart(2, '0') + '-' + String(1 + rnd(28)).padStart(2, '0'), n: rnd(4) === 0 ? 0.5 : 1 }))
      const requests = rnd(2) ? [{ _id: 'r1', employeeId: 'p1', type: 'casual', status: 'approved', halfDay: false, dates: ['2027-05-04', '2027-05-05'], from: '2027-05-04', to: '2027-05-05', createdAt: 1 }] : []
      const adj = rnd(3) === 0 && absences.length ? [{ employeeId: 'p1', date: absences[0].d, type: 'casual', by: 'x' }] : []
      const a = L.allocate(L.leavePolicy(p), requests as never, 'p1', '2027', absences, adj, join)
      const b = O.hleaveAllocate(O.hleavePolicy(p), requests, 'p1', '2027', absences, adj, join)
      expect(j(a)).toEqual(j(b))
      expect(j(L.deriveAuto(L.leavePolicy(p), requests as never, 'p1', absences, adj, join))).toEqual(j(O.hleaveDeriveAuto(O.hleavePolicy(p), requests, 'p1', absences, adj, join)))
    }
  })
})

describe('requesting Annual leave', () => {
  const emp = { _id: 'p1', name: 'Hina Raza' }
  const input = (o: Record<string, unknown> = {}) => ({ type: 'annual', from: '2027-02-09', to: '2027-02-09', halfDay: false, reason: 'Family visit', ...o })
  const ctx = (join: string, o: Record<string, unknown> = {}) => ({ emp, policy: pol(), today: '2027-02-01', requests: [], join, ...o })
  it('refused for a day before the start date, in plain words with the date', () => {
    const v = L.validateLeave(input(), ctx('2026-06-15'))
    expect(v.ok).toBe(false)
    expect(v.errors).toEqual(['Annual leave starts on 15 Jun 2027, after 12 months of service. Pick Casual or Sick leave, or a day from that date.'])
  })
  it('the same refusal in the main app', () => {
    const e = O.hleaveValidate(input(), { emp: { _id: 'p1', name: 'Hina Raza' }, policy: O.hleavePolicy(BASE), today: '2027-02-01', requests: [], join: '2026-06-15' }) as { ok: boolean; errors: string[] }
    expect(e.errors).toEqual(L.validateLeave(input(), ctx('2026-06-15')).errors)
  })
  it('Casual and Sick are fine from day one', () => {
    for (const type of ['casual', 'sick']) expect(L.validateLeave(input({ type }), ctx('2026-06-15')).ok).toBe(true)
  })
  it('judged on the leave date: a request made today for a day on or after the start date is valid; a request made later for an earlier day is not', () => {
    expect(L.validateLeave(input({ from: '2027-06-15', to: '2027-06-15' }), ctx('2026-06-15', { today: '2027-02-01' })).ok).toBe(true)
    expect(L.validateLeave(input({ from: '2027-06-14', to: '2027-06-14' }), ctx('2026-06-15', { today: '2027-06-20' })).ok).toBe(false)
    // a range that starts before the start date is refused as a whole
    expect(L.validateLeave(input({ from: '2027-06-14', to: '2027-06-16' }), ctx('2026-06-15')).ok).toBe(false)
  })
  it('12+ months, a blank join date and 0 months are all unaffected', () => {
    expect(L.validateLeave(input(), ctx('2025-01-01')).ok).toBe(true)
    expect(L.validateLeave(input(), ctx('')).ok).toBe(true)
    expect(L.validateLeave(input(), { ...ctx('2026-12-01'), policy: pol({ leaveAnnualAfterMonths: 0 }) }).ok).toBe(true)
  })
  it('an approver cannot approve a pending Annual request dated before the start date either', () => {
    const prev = { _id: 'r1', employeeId: 'p1', employeeUsername: 'hina', type: 'annual', status: 'pending', from: '2027-02-09', to: '2027-02-09', dates: ['2027-02-09'], halfDay: false, days: 1, rev: 1, edits: [] }
    const r = L.decideLeave(prev as never, 'approve', '', 'mustafa', 'Mustafa', 1, { emp, policy: pol(), requests: [prev as never], join: '2026-06-15' })
    expect('error' in r && r.error).toMatch(/^Annual leave starts on 15 Jun 2027/)
    expect('data' in L.decideLeave(prev as never, 'approve', '', 'mustafa', 'Mustafa', 1, { emp, policy: pol(), requests: [prev as never], join: '2025-01-01' })).toBe(true)
  })
})

describe('what the screens show', () => {
  const people = (join: string) => ({ id: 'p1', name: 'Hina Raza', dept: 'Stitching', role: 'Operator', join })
  it('Balances: not eligible today = no Annual line and "Annual from <date>"; 12+ months = no change', () => {
    const held = boardRow(people('2026-06-15'), [], pol(), '2027', undefined, '2027-02-20')
    expect(held.annualFrom).toBe('2027-06-15')
    expect(held.zero).not.toContain('annual')
    const open = boardRow(people('2025-01-01'), [], pol(), '2027', undefined, '2027-02-20')
    expect(open.annualFrom).toBe('')
    expect(j(open.bal)).toEqual(j(boardRow({ ...people(''), join: undefined }, [], pol(), '2027').bal))
    expect(boardRow(people(''), [], pol(), '2027', undefined, '2027-02-20').annualFrom).toBe('')
  })
  it('"How leave works": English and Urdu say it, with the start date; a person who has passed it is told Annual is open', () => {
    const en = ruleWords(pol(), 'en', '2027-02-20', '2026-06-15')
    expect(en.annualLine).toBe('Annual leave starts on 15 Jun 2027, after 12 months of service.')
    expect(en.rows[0].h).toBe('When Annual leave starts')
    expect(en.rows[0].p[0]).toBe('Annual leave starts after 12 months of continuous service. Yours starts on 15 Jun 2027.')
    expect(en.rows[0].p[1]).toContain('Casual and Sick leave are available from your first day.')
    const ur = ruleWords(pol(), 'ur', '2027-02-20', '2026-06-15')
    expect(ur.annualLine).toContain('15 جون 2027')
    expect(ur.rows[0].h).toBe('سالانہ چھٹی کب شروع ہوتی ہے')
    const passed = ruleWords(pol(), 'en', '2027-02-20', '2025-01-01')
    expect(passed.annualLine).toBe('')
    expect(passed.rows[0].p[0]).toContain('You have passed this, so Annual leave is open to you.')
    // the rule off: no such row at all
    expect(ruleWords(pol({ leaveAnnualAfterMonths: 0 }), 'en', '2027-02-20', '2026-06-15').rows[0].h).toBe('Half-days')
    // the absence rule names only Casual while Annual has not started
    expect(en.rows.find((r) => r.h === 'If you are absent and sent no request')!.p[0]).toBe('You do not need to do anything. 1 day comes off Casual. When Casual is finished, the day is an absence and the pay for that day is cut.')
  })
})
