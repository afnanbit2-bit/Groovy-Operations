import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'
import { gradeFor, DEFAULT_PAYGRADES, gradeNumber, gradeHeading, GRADE_TIPS } from '@/logic/grade'

// The ORIGINAL, loaded from the main app's own source: js/payroll-core.js (pcoreGradeFor) and js/hrm.js (the default bands).
const root = resolve(__dirname, '../..')
const core = readFileSync(resolve(root, 'js/payroll-core.js'), 'utf8')
const original = runInNewContext(core + '\n;pcoreGradeFor', {}) as (a: unknown, p: unknown) => string
const hrm = readFileSync(resolve(root, 'js/hrm.js'), 'utf8')
const defaults = runInNewContext(hrm.slice(hrm.indexOf('const HRM_DEFAULT_POLICIES'), hrm.indexOf('async function seedHRMPoliciesIfEmpty')) + '\n;HRM_DEFAULT_POLICIES.paygrades', {}) as typeof DEFAULT_PAYGRADES

describe('grade from salary band: parity with js/payroll-core.js pcoreGradeFor', () => {
  it('default bands equal js/hrm.js HRM_DEFAULT_POLICIES.paygrades', () => {
    expect(DEFAULT_PAYGRADES).toEqual(JSON.parse(JSON.stringify(defaults)))
  })
  const amounts: unknown[] = [0, -5, 1, 34999.4, 34999.5, 35000, 35000.4, 35000.5, 35001, 49999, 50000, 50001, 69999.6, 70000, 70001, 99999, 100000, 100001, 500000, 999999, 1000000, '45000', ' 62000 ', 'abc', '', null, undefined, NaN, Infinity, true, [], {}]
  const tables: unknown[] = [
    DEFAULT_PAYGRADES,
    null,
    undefined,
    'x',
    {},
    { A: { salaryMin: 100, salaryMax: 200 }, B: { salaryMin: 0, salaryMax: 99 } }, // out of order keys
    { P1: { salaryMin: 0, salaryMax: 10 }, P2: { salaryMin: 20, salaryMax: 30 } }, // a gap between bands
    { P1: { salaryMin: 'x', salaryMax: 10 }, P2: null, P3: 5, P4: { salaryMin: 1, salaryMax: 9 } }, // junk entries
  ]
  for (const t of tables)
    it(`same answer on every amount for ${JSON.stringify(t)?.slice(0, 40)}`, () => {
      for (const a of amounts) expect(gradeFor(a, t as never), `amount ${String(a)}`).toBe(original(a, t))
    })
  it('sweeps every rupee around each band edge identically', () => {
    for (let a = 0; a <= 120000; a += 1) if (gradeFor(a, DEFAULT_PAYGRADES) !== original(a, DEFAULT_PAYGRADES)) throw new Error('differs at ' + a)
  })
})

describe('grade helpers', () => {
  it('gradeNumber reads P1..P5 and refuses everything else (no silent fallback to P1)', () => {
    expect([gradeNumber('P1'), gradeNumber('p3'), gradeNumber(5), gradeNumber('4')]).toEqual([1, 3, 5, 4])
    for (const bad of ['', null, undefined, 'P0', 'P6', 'x', 0, 9]) expect(gradeNumber(bad)).toBeNull()
  })
  it('tooltip heading: "You are a P{n}" for yourself, "A P{n}" for others; strengths are the mock copy', () => {
    expect(gradeHeading(3, true)).toBe('You are a P3 level GRVYIAN.')
    expect(gradeHeading(3, false)).toBe('A P3 level GRVYIAN.')
    expect(GRADE_TIPS[5][1]).toBe('P5 is our highest level, held by people who shape how the work gets done.')
  })
})
