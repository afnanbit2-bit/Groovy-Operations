import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'
import * as L from '@/logic/leave'
import { POLICY_DEFS, policyParse } from '@/logic/policy'

// The leave year start (hrm_policies/main.leaveYearStart, "MM-DD"): the portal's functions against the ORIGINALS in js/hrm-leave.js.
const root = resolve(__dirname, '../..')
const O = runInNewContext(
  readFileSync(resolve(root, 'js/hrm-leave.js'), 'utf8') +
    '\n;({hleavePolicy,hleaveYearStartOf,hleaveYearFrom,hleaveYearRange,hleaveYearOf,hleaveDaysInYear,hleaveBalance,hleaveValidate})',
  {},
) as Record<string, (...a: unknown[]) => unknown>
const j = (x: unknown) => JSON.parse(JSON.stringify(x))

const STARTS: unknown[] = [undefined, null, '', '01-01', '04-01', '07-01', '12-31', '02-29', '02-28', '13-01', '00-10', '04-31', '4-1', 'abc', 7]
const DAYS = ['2024-02-28', '2024-02-29', '2024-03-01', '2025-02-27', '2025-02-28', '2025-03-01', '2026-03-31', '2026-04-01', '2026-12-31', '2027-01-01', '2028-02-28', '2028-02-29', '2029-02-27', '2029-02-28', 'x', '']

describe('leave year window', () => {
  it('default is the calendar year', () => {
    expect(L.leaveYearStartOf(undefined)).toBe('01-01')
    expect(L.leavePolicy({}).yearStart).toBe('01-01')
    expect(L.leaveYearRange(2026)).toEqual({ from: '2026-01-01', to: '2026-12-31' })
    expect(L.leaveYearOf('2026-07-04')).toBe('2026')
  })
  it('a non-January start', () => {
    expect(L.leaveYearRange(2026, '04-01')).toEqual({ from: '2026-04-01', to: '2027-03-31' })
    expect(L.leaveYearOf('2027-03-31', '04-01')).toBe('2026')
    expect(L.leaveYearOf('2026-03-31', '04-01')).toBe('2025')
    expect(L.leaveYearWords(2026, '04-01')).toBe('1 Apr 2026 to 31 Mar 2027')
    expect(L.leaveYearWords(2026)).toBe('2026')
  })
  it('29 Feb falls on 28 Feb in a year that is not a leap year, and windows never overlap or leave a gap', () => {
    expect(L.leaveYearFrom(2027, '02-29')).toBe('2027-02-28')
    expect(L.leaveYearFrom(2028, '02-29')).toBe('2028-02-29')
    expect(L.leaveYearRange(2027, '02-29')).toEqual({ from: '2027-02-28', to: '2028-02-28' })
    expect(L.leaveYearRange(2028, '02-29')).toEqual({ from: '2028-02-29', to: '2029-02-27' })
    for (let y = 2024; y < 2032; y++) expect(L.addDays(L.leaveYearRange(y, '02-29').to, 1)).toBe(L.leaveYearRange(y + 1, '02-29').from)
  })
  for (const ys of STARTS)
    it('parity with the original for start ' + JSON.stringify(ys), () => {
      expect(L.leaveYearStartOf(ys)).toBe(O.hleaveYearStartOf(ys))
      for (const y of [2024, 2025, 2027, 2028]) {
        expect(L.leaveYearFrom(y, ys)).toBe(O.hleaveYearFrom(y, ys))
        expect(L.leaveYearRange(y, ys)).toEqual(j(O.hleaveYearRange(y, ys)))
      }
      for (const d of DAYS) expect(L.leaveYearOf(d, ys)).toBe(O.hleaveYearOf(d, ys))
      expect(j(L.leavePolicy({ leaveActive: true, leaveDaysAnnual: 7, leaveYearStart: ys }))).toEqual(j(O.hleavePolicy({ leaveActive: true, leaveDaysAnnual: 7, leaveYearStart: ys })))
    })
})

describe('balances follow the leave year', () => {
  const row = (o: Record<string, unknown>) => ({ _id: 'r', employeeId: 'e1', type: 'annual', status: 'approved', halfDay: false, dates: [] as string[], ...o })
  const cross = row({ dates: ['2027-03-29', '2027-03-30', '2027-03-31', '2027-04-01', '2027-04-02', '2027-04-03'] })
  const half = row({ halfDay: true, dates: ['2027-03-31'] })
  for (const ys of [undefined, '01-01', '04-01', '02-29']) {
    it('parity: days, balance and fit with start ' + String(ys), () => {
      const raw = { leaveActive: true, leaveDaysAnnual: 7, leaveDaysCasual: 7, leaveDaysSick: 7, leaveYearStart: ys }
      const mine = L.leavePolicy(raw)
      const orig = O.hleavePolicy(raw)
      for (const y of [2026, 2027, '2027', 2028]) {
        for (const r of [cross, half]) expect(L.daysInYear(r as never, y, ys)).toBe(O.hleaveDaysInYear(r, y, ys))
        expect(j(L.balance(mine, [cross, half] as never, 'e1', y))).toEqual(j(O.hleaveBalance(orig, [cross, half], 'e1', y)))
      }
    })
  }
  it('a 04-01 year splits a request over 31 Mar and a half day is 0.5', () => {
    const p = L.leavePolicy({ leaveActive: true, leaveDaysAnnual: 7, leaveYearStart: '04-01' })
    expect(L.balance(p, [cross] as never, 'e1', 2026).annual.used).toBe(3)
    expect(L.balance(p, [cross] as never, 'e1', 2027).annual.used).toBe(3)
    expect(L.balance(p, [half] as never, 'e1', 2026).annual.used).toBe(0.5)
    expect(L.balance(L.leavePolicy({ leaveActive: true, leaveDaysAnnual: 7 }), [cross] as never, 'e1', 2027).annual.used).toBe(6)
  })
  it('fits is judged per leave year', () => {
    const p = L.leavePolicy({ leaveActive: true, leaveDaysAnnual: 7, leaveYearStart: '04-01' })
    const nine = row({ _id: 'x', dates: ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-07'] })
    const ask = { employeeId: 'e1', type: 'annual', halfDay: false, dates: ['2027-03-31', '2027-04-01', '2027-04-02', '2027-04-03'] }
    expect(L.fits(p, [nine] as never, ask as never, ['approved', 'pending'], null)).toBe('')
    expect(L.fits(p, [nine] as never, { ...ask, dates: ['2027-03-26', '2027-03-27', '2027-03-29', '2027-03-30', '2027-03-31'] } as never, ['approved', 'pending'], null)).toMatch(/Annual leave for 2026: 1 day\(s\) left/)
  })
  it('the balance for the leave year of a given day (the settlement no longer pays leave out; this is the same year rule)', () => {
    const rows = [row({ dates: ['2027-03-29', '2027-03-30'] })]
    const rem = (pol: Record<string, unknown>, day: string) => L.balance(L.leavePolicy(pol), rows as never, 'e1', L.leaveYearOf(day, L.leavePolicy(pol).yearStart)).annual.remaining
    expect(rem({ leaveActive: true, leaveDaysAnnual: 14, leaveYearStart: '04-01' }, '2027-03-31')).toBe(12)
    expect(rem({ leaveActive: true, leaveDaysAnnual: 14, leaveYearStart: '04-01' }, '2027-04-02')).toBe(14)
    expect(rem({ leaveActive: true, leaveDaysAnnual: 14 }, '2027-04-02')).toBe(12)
  })
})

describe('the setting', () => {
  const def = POLICY_DEFS.find((d: { key: string }) => d.key === 'leaveYearStart')!
  it('is declared, defaults to 01-01 and is checked as a real MM-DD', () => {
    expect(def.def).toBe('01-01')
    for (const v of ['04-01', '02-29', '12-31']) expect(policyParse(def, v)).toEqual({ ok: true, value: v })
    for (const v of ['13-01', '04-31', '4-1', '', 'x', '2026-04-01']) expect(policyParse(def, v).ok).toBe(false)
  })
  it('the dead halfDayCountsAs setting is gone', () => {
    expect(POLICY_DEFS.some((d: { key: string }) => d.key === 'halfDayCountsAs')).toBe(false)
  })
})
