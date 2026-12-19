// attendanceWarning: only when attendance is EXPECTED to count and nothing was found. Silent when it is deliberately off for the period (7 Dec decision: November closes without attendance).
import { describe, it, expect } from 'vitest'
import { attendanceWarning } from '@/logic/payroll'

const zero = { payType: 'fixed', presentDays: 0, lateDays: 0, lateAbsentEquivalent: 0, effectiveAbsentDays: 0 }
describe('attendanceWarning', () => {
  it('is silent when attendance is not counted for the period (treatment ignored), even with no K40 id', () => {
    expect(attendanceWarning({ ...zero, attendance: { treatment: 'ignored' } })).toBe('')
    expect(attendanceWarning({ ...zero, attendance: { treatment: 'ignored', tracked: false } })).toBe('')
  })
  it('warns when attendance should count but the person has no fingerprint id, days were unread, or nothing was found', () => {
    expect(attendanceWarning({ ...zero, attendance: { treatment: 'counted', tracked: false } })).toMatch(/no fingerprint/)
    expect(attendanceWarning({ ...zero, attendance: { treatment: 'counted', failedDays: ['2026-12-01', '2026-12-02'] } })).toMatch(/2 days could not be read/)
    expect(attendanceWarning({ ...zero, attendance: { treatment: 'counted' } })).toMatch(/Check the fingerprint ID/)
  })
  it('is silent for counted days, and for piece slips', () => {
    expect(attendanceWarning({ ...zero, presentDays: 20, attendance: { treatment: 'counted' } })).toBe('')
    expect(attendanceWarning({ ...zero, payType: 'piece' })).toBe('')
    expect(attendanceWarning(null)).toBe('')
  })
})
