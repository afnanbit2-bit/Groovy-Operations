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

describe('what the portal writes is read back the same by the main app', () => {
  const d0 = H.startDraft(2026, [], H.suggestFor(2026, [
    { date: '2026-03-23 00:00:00', name: 'Pakistan Day', type: 'public', rule: '03-23' },
    { date: '2026-03-20 00:00:00', name: 'End of Ramadan (Eid al-Fitr)', type: 'public', rule: '1 Shawwal P3D' },
    { date: '2026-08-14 00:00:00', name: 'Independence Day', type: 'public', rule: '08-14' },
  ], '2026-01-01'))
  const eid = d0.rows.find((r) => r.moon)!
  const draft = { ...d0, rows: d0.rows.map((r) => (r.id === eid.id ? H.shiftRow(r, 1) : r)) } // HR moved Eid to 21 Mar
  const plan = H.planSave([], draft)
  it('plan is ok and is exactly the validated list', () => {
    expect(plan.ok).toBe(true)
    if (!plan.ok) return
    expect(plan.newList).toEqual([{ date: '2026-03-21', name: 'Eid al-Fitr' }, { date: '2026-03-23', name: 'Pakistan Day' }, { date: '2026-08-14', name: 'Independence Day' }])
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
