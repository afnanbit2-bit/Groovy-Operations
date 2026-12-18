// Grades P1 to P5.
//
// SOURCE OF TRUTH: the stored field `employees.paygrade` ('P1'..'P5', '' when none), written by js/hrm.js (hrmSaveEmployee,
// js/hrm.js:944 and the `data.paygrade = g.to` branch above it). The portal NEVER derives a grade from a salary for display and never
// reads another person's salary: it shows the stored value. `gradeFor` below is a faithful port of the salary-band lookup the main
// app uses to SET that field, kept (and parity-tested against the original) so later phases that need the lookup do not re-derive it.
//
// Original: js/payroll-core.js:129 `pcoreGradeFor(amount, paygrades)`. Bands: js/hrm.js:15-21 (HRM_DEFAULT_POLICIES.paygrades),
// the live copy is hrm_policies/main.paygrades (owner/manager read only).

export interface PayBand {
  label?: string
  salaryMin: number
  salaryMax: number
  incrementPercent?: number
  active?: boolean
}
export type PayGrades = Record<string, PayBand | unknown>

/** js/hrm.js:15-21, HRM_DEFAULT_POLICIES.paygrades (the shipped defaults). */
export const DEFAULT_PAYGRADES: Record<string, PayBand> = {
  P1: { label: 'P1', salaryMin: 0, salaryMax: 35000, incrementPercent: 8, active: false },
  P2: { label: 'P2', salaryMin: 35001, salaryMax: 50000, incrementPercent: 10, active: false },
  P3: { label: 'P3', salaryMin: 50001, salaryMax: 70000, incrementPercent: 12, active: false },
  P4: { label: 'P4', salaryMin: 70001, salaryMax: 100000, incrementPercent: 15, active: false },
  P5: { label: 'P5', salaryMin: 100001, salaryMax: 999999, incrementPercent: 20, active: false },
}

/**
 * The grade key whose salaryMin..salaryMax band holds the amount (rounded to a whole rupee first); '' for 0, a negative, a non-number,
 * no paygrades, or an amount between bands. Bands are tried lowest salaryMin first; a band's own `active` flag is ignored.
 * Port of js/payroll-core.js:129 pcoreGradeFor (tests/grade.parity.test.ts runs both on the same inputs).
 */
export function gradeFor(amount: unknown, paygrades: PayGrades | null | undefined): string {
  const a = Math.round(Number(amount))
  if (!isFinite(a) || a <= 0 || !paygrades || typeof paygrades !== 'object') return ''
  const bands = paygrades as Record<string, PayBand>
  const keys = Object.keys(bands).filter((k) => {
    const g = bands[k]
    return g && typeof g === 'object' && isFinite(Number(g.salaryMin)) && isFinite(Number(g.salaryMax))
  })
  keys.sort((x, y) => Number(bands[x].salaryMin) - Number(bands[y].salaryMin))
  for (let i = 0; i < keys.length; i++) {
    const g = bands[keys[i]]
    if (a >= Number(g.salaryMin) && a <= Number(g.salaryMax)) return keys[i]
  }
  return ''
}

export type GradeNumber = 1 | 2 | 3 | 4 | 5

/** 'P3' / 3 / '3' to 3; anything that is not 1..5 (including '' and null) to null. NOT the mock's gbNum, which falls back to 1: a
 *  person with no stored grade shows no badge rather than a wrong one. */
export function gradeNumber(g: unknown): GradeNumber | null {
  const n = parseInt(String(g ?? '').replace(/[^0-9]/g, ''), 10)
  return n >= 1 && n <= 5 ? (n as GradeNumber) : null
}

/** Tooltip copy, verbatim from the approved mock (portal-mock/kit.js GB_TIPS): [heading for the focal person, one-line strength]. */
export const GRADE_TIPS: Record<GradeNumber, [string, string]> = {
  1: ['You are a P1 level GRVYIAN.', 'P1 is where every career here starts, and it is built on showing up and doing the work right.'],
  2: ['You are a P2 level GRVYIAN.', 'P2 means you have earned trust to handle steady work on your own.'],
  3: ['You are a P3 level GRVYIAN.', 'P3 marks a skilled hand that colleagues rely on for quality, without being chased.'],
  4: ['You are a P4 level GRVYIAN.', 'P4 is a senior role: you set the example and lift the standard of the whole team.'],
  5: ['You are a P5 level GRVYIAN.', 'P5 is our highest level, held by people who shape how the work gets done.'],
}

/** Heading for a grade tooltip: "You are a P{n} level GRVYIAN." for yourself, "A P{n} level GRVYIAN." for someone else (mock rule). */
export function gradeHeading(n: GradeNumber, self: boolean): string {
  const t = GRADE_TIPS[n][0]
  return self ? t : t.replace('You are a', 'A')
}
