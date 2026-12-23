// A worker opens their Attendance: for each past working day with an In punch and no punch-out, put ONE notice in their bell.
// Everything is best effort and silent: any read or write error just means nothing is written this time. Nothing here ever blocks the screen.
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { useSession } from '@/auth/session'
import { useAttendanceStore } from '@/stores/attendance'
import { useNotificationsStore } from '@/stores/notifications'
import type { WorkerMonth } from '@/logic/workerAttendance'
import { isDenied } from '@/data/types'
import { daysToWarn, missedOutId, missedOutNotice } from '@/logic/missedOut'

/** When the server refuses these notices (the rules for them are not published), stop asking for a day, so an Attendance open makes no more refused calls. */
const DENIED_KEY = 'hrm-missedout-denied:'
const DENIED_MS = 24 * 60 * 60 * 1000
const deniedRecently = (u: string): boolean => {
  try {
    const t = Number(localStorage.getItem(DENIED_KEY + u))
    return t > 0 && Date.now() - t < DENIED_MS
  } catch {
    return false
  }
}
const rememberDenied = (u: string) => {
  try {
    localStorage.setItem(DENIED_KEY + u, String(Date.now()))
  } catch {
    /* storage blocked: the once-per-session guard below still applies */
  }
}

export const useMissedOutStore = defineStore('missedOut', () => {
  const store = useStore()
  const session = useSession()
  const att = useAttendanceStore()
  const bell = useNotificationsStore()
  let ranFor = ''
  /** `m` is the month the screen has just loaded (no extra reads). Returns how many new notices were written (0 on any error, for a non-worker, or when every day was told already). */
  async function check(m: WorkerMonth | null): Promise<number> {
    const u = session.username.value || ''
    if (session.role.value !== 'worker' || !u) return 0
    if (deniedRecently(u)) return 0
    const key = u + ' ' + new Date().toDateString()
    if (ranFor === key) return 0
    ranFor = key
    try {
      const days = daysToWarn(m)
      const me = att.people[0]
      if (!m || !me || !days.length) return 0
      let n = 0
      for (const day of days) {
        try {
          if (await store.value.createOwnNoticeOnce(missedOutId(me._id as string, day), missedOutNotice(m, day, u, Date.now()))) n++
        } catch (e) {
          if (isDenied(e)) {
            // the server does not allow this notice for a worker: ask no more today, say nothing
            rememberDenied(u)
            break
          }
          /* this day is skipped; the next open tries again */
        }
      }
      if (n) await bell.load(true)
      return n
    } catch {
      ranFor = ''
      return 0
    }
  }
  return { check }
})
