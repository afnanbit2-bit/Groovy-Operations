// Departments page, logic side: the stored department shift map in front of the old hard-coded table, and the new name / shift / people rules.
import { describe, it, expect } from 'vitest'
import * as S from '@/logic/shifts'
import * as D from '@/logic/departments'

// FROZEN copy of the table that was hard-coded in logic/shifts.ts before the Departments page. Do not edit: it is the golden reference.
const OLD: Array<[string, S.TemplateKey]> = [
  ['Cutting', 'cutting'], ['Stitching', 'stitching'], ['Quality Check', 'quality_check'], ['Fulfilment', 'fulfilment'],
  ['Store Room', 'store_room'], ['Cleaning', 'cleaning'], ['Customer Support', 'office'], ['E-Commerce', 'office'],
]
const POL = { shiftTemplatesActive: true }
const DAY = '2026-12-16' // a Wednesday
const emp = (department: string, extra: Record<string, unknown> = {}) => ({ _id: 'E1', name: 'Test', department, ...extra })
const withDepts = (d: unknown) => ({ ...POL, deptShifts: d })

describe('golden: the 8 existing departments resolve exactly as before', () => {
  for (const [label, tpl] of OLD) {
    it(`${label} -> ${tpl} (no stored map, empty stored map, names-only stored doc, other-case text)`, () => {
      const want = S.resolveShift(emp(label), DAY, POL)
      const t = S.DEFAULT_TEMPLATES[tpl]
      expect(want).toMatchObject({ start: t.start, end: t.end, graceLate: t.graceLate, source: 'department', template: tpl })
      expect(S.resolveShift(emp(label), DAY, withDepts({}))).toEqual(want)
      expect(S.resolveShift(emp(label), DAY, withDepts({ names: [label, 'Embroidery'], shifts: {}, custom: {} }))).toEqual(want)
      expect(S.resolveShift(emp('  ' + label.toUpperCase().replace(/ /g, '   ') + ' '), DAY, withDepts({ names: [label] }))).toEqual(want)
      expect(S.matchDept(label)).toEqual(S.DEPARTMENTS.find((d) => d.label === label))
      expect(S.matchDept(label, S.shiftPolicy(withDepts({})))?.template).toBe(tpl)
    })
  }
  it('an employee own shift still beats the department, and unknown departments still fall to the default', () => {
    expect(S.resolveShift(emp('Cutting', { shiftStart: '08:00', shiftEnd: '16:00' }), DAY, withDepts({ shifts: { Cutting: 'office' } }))).toMatchObject({ start: '08:00', end: '16:00', source: 'employee' })
    expect(S.resolveShift(emp('Embroidery'), DAY, POL)).toMatchObject({ source: 'default', template: null })
    expect(S.unassigned([emp('Embroidery'), emp('Cutting')]).map((x) => x.department)).toEqual(['Embroidery'])
  })
})

describe('stored map comes first, the old table is the fallback', () => {
  it('a stored template wins over the old table for the same department', () => {
    const r = S.resolveShift(emp('Cutting'), DAY, withDepts({ shifts: { Cutting: 'office' } }))
    expect(r).toMatchObject({ start: '09:00', end: '17:00', source: 'department', template: 'office' })
  })
  it('a department only the stored map knows gets its stored template', () => {
    expect(S.resolveShift(emp('Embroidery'), DAY, withDepts({ names: ['Embroidery'], shifts: { Embroidery: 'fulfilment' } }))).toMatchObject({ start: '10:00', end: '19:00', source: 'department', template: 'fulfilment' })
  })
  it('a custom shift uses its own start, end and lunch; template is null; work days and grace are the company ones', () => {
    const pol = withDepts({ shifts: { Embroidery: 'custom' }, custom: { Embroidery: { start: '10:00', end: '18:00', lunchMinutes: 45 } } })
    const sh = S.resolveShift(emp('Embroidery'), DAY, pol)
    expect(sh).toMatchObject({ start: '10:00', end: '18:00', source: 'department', template: null, lunchMinutes: 45, workDay: true })
    expect(S.resolveShift(emp('Embroidery'), '2026-12-20', pol).workDay).toBe(false) // Sunday
    expect(S.paidMinutes(sh, S.shiftPolicy(pol))).toBe(8 * 60 - 45)
    expect(S.unassigned([emp('Embroidery')], S.shiftPolicy(pol))).toEqual([])
  })
  it('a broken stored entry is ignored (falls back to the old table or the default)', () => {
    expect(S.resolveShift(emp('Cutting'), DAY, withDepts({ shifts: { Cutting: 'nonsense' } }))).toMatchObject({ template: 'cutting' })
    expect(S.resolveShift(emp('Embroidery'), DAY, withDepts({ shifts: { Embroidery: 'custom' }, custom: { Embroidery: { start: '25:00', end: '18:00', lunchMinutes: 45 } } }))).toMatchObject({ source: 'default' })
  })
  it('stored names match without regard to letter case or spacing', () => {
    expect(S.resolveShift(emp('embroidery  unit'), DAY, withDepts({ shifts: { 'Embroidery Unit': 'office' } }))).toMatchObject({ template: 'office' })
  })
  it('templates OFF: nothing changes, the old fixed times apply', () => {
    expect(S.resolveShift(emp('Embroidery'), DAY, { deptShifts: { shifts: { Embroidery: 'office' } } })).toMatchObject({ source: 'default', template: null })
  })
})

describe('department document helpers', () => {
  it('reads an old document (names only) and a new one', () => {
    expect(D.configOf({ names: ['A', 'b'] })).toEqual({ names: ['A', 'b'], shifts: {}, custom: {} })
    expect(D.configOf(null)).toEqual({ names: [], shifts: {}, custom: {} })
    const c = D.configOf({ names: ['E'], shifts: { E: 'custom', F: 'office', G: 'bogus' }, custom: { E: { start: '10:00', end: '18:00', lunchMinutes: 30 }, F: { start: 'x' } } })
    expect(c.shifts).toEqual({ E: 'custom', F: 'office' })
    expect(c.custom).toEqual({ E: { start: '10:00', end: '18:00', lunchMinutes: 30 } })
  })
  it('buildDeptDoc keeps the old shape when no shifts are given, and adds them additively when given', () => {
    expect(Object.keys(D.buildDeptDoc(['B', 'A'], 'afnan', 5))).toEqual(['names', 'updatedBy', 'updatedAt'])
    const d = D.buildDeptDoc(['B', 'A'], 'afnan', 5, { shifts: { A: 'office' }, custom: {} })
    expect(d).toEqual({ names: ['A', 'B'], shifts: { A: 'office' }, custom: {}, updatedBy: 'afnan', updatedAt: 5 })
  })
  it('checkDeptName: same rules as before, new duplicate wording', () => {
    expect(D.checkDeptName('', ['A'])).toEqual({ ok: false, error: 'Enter a department name.' })
    expect(D.checkDeptName('x'.repeat(41), [])).toMatchObject({ ok: false })
    expect(D.checkDeptName('  stitching ', ['Stitching'])).toEqual({ ok: false, error: 'A department called Stitching already exists' })
    expect(D.checkDeptName('  Embroidery  Unit', ['Stitching'])).toEqual({ ok: true, name: 'Embroidery Unit' })
  })
  it('checkCustom validates start, end, lunch', () => {
    expect(D.checkCustom({ start: '10:00', end: '18:00', lunchMinutes: 60 })).toEqual({ ok: true, custom: { start: '10:00', end: '18:00', lunchMinutes: 60 } })
    expect(D.checkCustom({ start: '', end: '18:00', lunchMinutes: 60 }).ok).toBe(false)
    expect(D.checkCustom({ start: '18:00', end: '10:00', lunchMinutes: 60 }).ok).toBe(false)
    expect(D.checkCustom({ start: '10:00', end: '18:00', lunchMinutes: 600 }).ok).toBe(false)
    expect(D.checkCustom({ start: '10:00', end: '18:00', lunchMinutes: '45' })).toMatchObject({ ok: true, custom: { lunchMinutes: 45 } })
  })
  it('peopleIn counts active people by department name, any case', () => {
    const e = [{ department: 'Cutting' }, { department: ' cutting ' }, { department: 'Cutting', status: 'inactive' }, { department: 'Stitching' }, {}]
    expect(D.peopleIn('Cutting', e)).toBe(2)
    expect(D.peopleIn('Nope', e)).toBe(0)
  })
  it('shiftText: plain copy, 12-hour times, no dashes', () => {
    expect(D.shiftText(undefined, undefined)).toBe('No shift set, uses default')
    expect(D.shiftText('office', undefined)).toBe('Office: 9:00 am to 5:00 pm')
    expect(D.shiftText('custom', { start: '10:00', end: '18:00', lunchMinutes: 45 })).toBe('Custom: 10:00 am to 6:00 pm, 45 minutes lunch')
  })
  it('rowsFor lists built in, stored and people-only departments, A to Z, with the effective shift', () => {
    const rows = D.rowsFor({ names: ['Embroidery'], shifts: { Embroidery: 'office', Cutting: 'custom' }, custom: { Cutting: { start: '08:00', end: '16:00', lunchMinutes: 30 } } }, [{ department: 'Marketing' }, { department: 'cutting' }])
    expect(rows.map((r) => r.name)).toEqual(['Cleaning', 'Customer Support', 'Cutting', 'E-Commerce', 'Embroidery', 'Fulfilment', 'Marketing', 'Quality Check', 'Stitching', 'Store Room'])
    const by = Object.fromEntries(rows.map((r) => [r.name, r]))
    expect(by.Cutting).toMatchObject({ shift: 'custom', people: 1, builtIn: true, stored: false })
    expect(by.Stitching).toMatchObject({ shift: 'stitching', fromDefault: true })
    expect(by.Embroidery).toMatchObject({ shift: 'office', builtIn: false, stored: true, people: 0 })
    expect(by.Marketing).toMatchObject({ shift: '', stored: false, builtIn: false, people: 1 })
  })
})
