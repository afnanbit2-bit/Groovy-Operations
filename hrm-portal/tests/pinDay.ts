// These suites build their fixtures from "now" and need a day in the middle of a month: on the 1st or 2nd (Karachi),
// the current month has no finished day yet, so the overtime list and the reports are empty and the tests found nothing.
// Pin only the Date to 18 Dec 2026 (Karachi) for every test in the file; timers still run normally.
import { beforeEach, afterEach, vi } from 'vitest'

export function pinMidMonthDay() {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-18T07:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })
}
