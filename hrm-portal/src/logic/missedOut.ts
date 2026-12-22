// The bell's "you did not punch out" warning for a worker. One notice per missed day, ever: the document id is fixed
// ({employee id}_missedout_{YYYY-MM-DD}), so the same day can never be told twice, even after the worker dismisses it.
// Which days count comes from the staff engine through logic/workerAttendance.ts (missingOutDays): a day off, a holiday, leave,
// an HR-excused day and an HR-corrected day are never in that list, and today is not over yet so it is never in it either.
import { dayShort, dowShort, type WorkerMonth } from './workerAttendance'

export const MISSED_OUT_TYPE = 'missed_punch_out'

export const missedOutId = (empId: string, day: string): string => `${empId}_missedout_${day}`

/** The days to warn about, oldest first (so the bell shows the newest day on top). */
export function daysToWarn(m: WorkerMonth | null): string[] {
  if (!m || !m.judged) return []
  return m.missingOutDays.slice().sort()
}

/** The stored notice for one day. Plain words, no names: it says HR, never a person. */
export function missedOutNotice(m: WorkerMonth, day: string, username: string, now: number): Record<string, unknown> {
  const d = m.days.find((x) => x.date === day)
  const at = /^In (.+?), Out --$/.exec(d?.line || '')
  const when = `${dowShort(day)} ${dayShort(day)}`
  const inPart = at && at[1] ? ` You punched in at ${at[1].replace(/\s+/g, ' ')}.` : ''
  return {
    type: MISSED_OUT_TYPE,
    title: 'You did not punch out',
    message: `You did not punch out on ${when}.${inPart} Ask HR to fix it from Attendance Requests.`,
    forUser: username,
    forRole: '',
    relatedTo: day,
    createdAt: now,
    readBy: [],
    priority: 'normal',
    actionRequired: false,
    actionUrl: '',
  }
}
