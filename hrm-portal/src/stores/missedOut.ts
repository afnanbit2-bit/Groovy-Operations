// A worker opens their Attendance: for each past working day with an In punch and no punch-out, put ONE notice in their bell.
// Everything is best effort and silent: any read or write error just means nothing is written this time. Nothing here ever blocks the screen.
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { useSession } from '@/auth/session'
import { useAttendanceStore } from '@/stores/attendance'
import { useNotificationsStore } from '@/stores/notifications'
import type { WorkerMonth } from '@/logic/workerAttendance'
import { daysToWarn, missedOutId, missedOutNotice } from '@/logic/missedOut'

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
        } catch {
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
