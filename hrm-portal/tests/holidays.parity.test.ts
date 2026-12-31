// The holiday logic against the ORIGINAL main-app source (js/hrm-shifts.js, js/hrm-leave.js): same validator, same summary, and the written list read back by the
// ORIGINAL reader (hshiftPolicy / hshiftHolidayOf / hleaveCountDays) and by the portal's leave and attendance ports.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'
import * as H from '@/logic/holidays'
import * as S from '@/logic/shifts'
import * as L from '@/logic/leave'

const root = resolve(__dirname, '../..')
function load(files: string[]): Record<string, any> {
  const module = { exports: {} as Record<string, any> }
  const src = files.map((f) => readFileSync(resolve(root, f), 'utf8')).join('\n')
  runInNewContext(src, { module, console, Date, Math, JSON, Object, Array, String, Number, isNaN, parseInt, parseFloat, RegExp, Set, Map })
  return module.exports
}
// each file ends with module.exports = {...}: load the shifts file alone, then both together (the leave file calls the shift reader), and merge
const O = { ...load(['js/hrm-leave.js']), ...load(['js/hrm-shifts.js', 'js/hrm-leave.js']), ...load(['js/hrm-shifts.js']) }
const j = (x: unknown) => JSON.parse(JSON.stringify(x === undefined ? null : x))

const many = Array.from({ length: 61 }, (_, i) => ({ date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), name: 'Day ' + i }))
const INPUTS: unknown[] = [
  null, undefined, 'x', {}, [], [null], [[]], [{}], [{ date: '2026-08-14' }], [{ name: 'x' }],
  [{ date: '2026-08-14', name: 'Independence Day' }],
  [{ date: '2026-12-25', name: 'Quaid-e-Azam Day' }, { date: '2026-03-23', name: '  Pakistan   Day ' }],
  [{ date: '2026-08-14', name: 'A' }, { date: '2026-08-14', name: 'B' }],
  [{ date: '2026-02-30', name: 'Bad day' }, { date: 'bad', name: 'x' }, { date: ' 2026-05-01 ', name: 'Labour Day' }],
  [{ date: '2026-05-01', name: 'x'.repeat(60) }], [{ date: '2026-05-01', name: 'x'.repeat(61) }],
  many.slice(0, 60), many,
  // the moon mark (30 Dec 2026)
  [{ date: '2027-03-10', name: 'Eid', status: 'expected' }, { date: '2027-03-11', name: 'Eid', status: 'confirmed' }, { date: '2027-03-12', name: 'Eid', status: 'odd' }],
  [{ date: '2027-08-14', name: 'Fixed' }, { date: '2027-08-14', name: 'Moon', status: 'expected' }], [{ date: '2027-08-14', name: 'Moon', status: 'expected' }, { date: '2027-08-14', name: 'moon' }],
]

describe('validateHolidays / holidaySummary / dayWords match the originals', () => {
  it.each(INPUTS.map((x, i) => [i, x]))('validate input %i', (_i, x) => {
    expect(j(H.validateHolidays(x))).toEqual(j(O.hshiftValidateHolidays(x)))
  })
  it('summary on a broad table', () => {
    const a = [{ date: '2026-03-23', name: 'Pakistan Day' }, { date: '2026-08-14', name: 'Independence Day' }]
    const b = [{ date: '2026-03-23', name: 'Pakistan Day (renamed)' }, { date: '2026-05-01', name: 'Labour Day' }, { date: '2026-06-01', name: 'A' }, { date: '2026-06-02', name: 'B' }, { date: '2026-06-03', name: 'C' }]
    for (const [x, y] of [[a, b], [b, a], [a, a], [[], a], [a, []], [null, null], [undefined, b]] as any[]) expect(H.holidaySummary(x, y)).toBe(O.hshiftHolidaySummary(x, y))
  })
  it('dayWords', () => {
    for (const d of ['2026-08-14', '2026-02-30', 'x', '', null, undefined, 5]) expect(H.dayWords(d)).toBe(O.hshiftDayWords(d))
  })
})

describe('expected holidays: both apps say the same', () => {
  const x = (date: string, name: string, status?: string) => (status ? { date, name, status } : { date, name })
  const A = [x('2027-03-10', 'Eid', 'expected'), x('2027-03-11', 'Eid', 'expected'), x('2027-03-23', 'Fixed'), x('2027-08-14', 'Fixed 2')]
  const LISTS: any[] = [[], A, A.map((h) => ({ ...h, status: h.status && 'confirmed' })), [x('2027-03-11', 'Eid', 'expected'), x('2027-03-12', 'Eid', 'expected'), ...A.slice(2)], A.slice(2), A.slice(0, 1),
    [x('2027-08-14', 'Fixed 2'), x('2027-08-14', 'Moon', 'expected')], [x('2027-03-10', 'Eid'), x('2027-03-11', 'Eid')]]
  it('grouping, the notice, the reminder, the payroll hold and the day label', () => {
    for (const a of LISTS) {
      const la = H.storedList({ holidays: a })
      expect(la).toEqual(j(O.hshiftPolicy({ holidays: a }).holidays))
      expect(H.holidayGroups(la)).toEqual(j(O.hshiftHolidayGroups(la)))
      for (const b of LISTS) expect(H.holidayNotice(la, H.storedList({ holidays: b }))).toBe(O.hshiftHolidayNotice(la, H.storedList({ holidays: b })))
      for (const d of ['2027-03-04', '2027-03-05', '2027-03-15', '2027-08-09']) expect(H.holidaysDue(a, d)).toEqual(j(O.hshiftHolidaysDue(a, d)))
      for (const [s, e] of [['2027-03-01', '2027-03-31'], ['2027-02-01', '2027-02-28'], ['2027-03-11', '2027-03-20'], ['2027-08-01', '2027-08-31']]) expect(H.payHoldText(a, s, e)).toBe(O.hshiftPayHoldText(a, s, e))
      const pol = { shiftTemplatesActive: true, shiftTemplatesFrom: '', holidays: a }
      for (const d of ['2027-03-09', '2027-03-10', '2027-03-12', '2027-08-14']) {
        expect(S.holidayOf(S.shiftPolicy(pol), d)).toBe(O.hshiftHolidayOf(O.hshiftPolicy(pol), d))
        expect(L.holidayFn(pol)(d)).toBe(O.hleaveHolidayFn(pol)(d))
      }
      expect(L.holidayDates(pol)).toEqual(j(O.hleaveHolidayDates(pol)))
    }
  })
})

describe('what the portal writes is read back the same by the main app', () => {
  const d0 = H.startDraft(2026, [], H.suggestFor(2026, [
    { date: '2026-03-23 00:00:00', name: 'Pakistan Day', type: 'public', rule: '03-23' },
    { date: '2026-03-20 00:00:00', name: 'End of Ramadan (Eid al-Fitr)', type: 'public', rule: '1 Shawwal P3D' },
    { date: '2026-08-14 00:00:00', name: 'Independence Day', type: 'public', rule: '08-14' },
  ], '2026-01-01'))
  const eid = d0.rows.find((r) => r.moon)!
  const draft = { ...d0, rows: d0.rows.map((r) => (r.id === eid.id ? H.setRowExpected(r, false) : r)) } // Eid is suggested for 21 Mar (a day after the package) and confirmed
  const plan = H.planSave([], draft)
  it('plan is ok and is exactly the validated list', () => {
    expect(plan.ok).toBe(true)
    if (!plan.ok) return
    expect(plan.newList).toEqual([{ date: '2026-03-21', name: 'Eid al-Fitr', status: 'confirmed' }, { date: '2026-03-23', name: 'Pakistan Day' }, { date: '2026-08-14', name: 'Independence Day' }])
    expect(j(O.hshiftValidateHolidays(plan.newList)).value).toEqual(plan.newList)
  })
  it('the original reader, the leave day count and the portal ports agree', () => {
    if (!plan.ok) throw new Error('plan')
    const policies = { shiftTemplatesActive: true, shiftTemplatesFrom: '', holidays: plan.newList }
    const origPol = O.hshiftPolicy(policies)
    expect(j(origPol.holidays)).toEqual(plan.newList)
    expect(H.storedList(policies)).toEqual(plan.newList)
    // attendance side: hshiftHolidayOf (original) against the portal's holidayOf, every day of March and August
    const pol = S.shiftPolicy(policies)
    for (const day of ['2026-03-20', '2026-03-21', '2026-03-22', '2026-03-23', '2026-08-13', '2026-08-14', '2026-08-15']) expect(S.holidayOf(pol, day)).toBe(O.hshiftHolidayOf(origPol, day))
    expect(S.holidayOf(pol, '2026-03-21')).toBe('Eid al-Fitr')
    // leave side: the ORIGINAL hleaveCountDays with the ORIGINAL hleaveHolidayFn against the port
    const origHol = O.hleaveHolidayFn(policies)
    const portHol = L.holidayFn(policies)
    const a = O.hleaveCountDays('2026-03-19', '2026-03-25', false, origHol)
    const b = L.countDays('2026-03-19', '2026-03-25', false, portHol)
    expect(j(b)).toEqual(j(a))
    // 19 Thu, 20 Fri, (21 Sat = Eid), 22 Sun, (23 Mon = Pakistan Day), 24 Tue, 25 Wed -> 19, 20, 24, 25
    expect(a.dates).toEqual(['2026-03-19', '2026-03-20', '2026-03-24', '2026-03-25'])
  })
})
