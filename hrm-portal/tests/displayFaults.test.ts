// Display faults from the role pass (05): no "undefined" text, reversed payslip period.
import { describe, it, expect } from 'vitest'
import { planText } from '@/logic/requests'
import { slipPeriod } from '@/logic/payslip'

describe('planText', () => {
  it('a missing or odd number of months never prints "undefined"', () => {
    for (const bad of [undefined, null, NaN, 0, -1]) expect(planText(bad as number)).toBe('not set')
    expect(planText(1)).toBe('Full deduction next month')
    expect(planText(3)).toBe('Split over 3 months')
  })
})
describe('slipPeriod', () => {
  it('shows a start that is after the end the right way round', () => {
    expect(slipPeriod({ name: 'x', start_date: '2026-12-16', end_date: '2026-12-15' } as never)).toBe('2026-12-15 to 2026-12-16')
    expect(slipPeriod({ name: 'x', start_date: '2026-12-01', end_date: '2026-12-15' } as never)).toBe('2026-12-01 to 2026-12-15')
  })
})
