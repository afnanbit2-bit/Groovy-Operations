// FAKE attendance feed for the localhost-only dev simulation and Playwright: invented punches for the invented people in devFixtures.ts.
// Deterministic (a hash of the day and the device id), relative to the real Karachi date so the screens always look current. Never shipped as data.
import { FakeAttendanceSource, type DayData, type LiveRec, type PunchMap } from './attendanceSource'
import { FLOOR, FLOOR_TWINS, devTwins } from './devFixtures'

const ONE = 86400000
const karachi = (offset = 0) => new Date(Date.now() + 5 * 3600000 + offset * ONE).toISOString().slice(0, 10)
function h(s: string): number {
  let x = 2166136261
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619)
  return (x >>> 0) / 4294967296
}
const hhmm = (min: number) => String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0')

/** The device ids of the dev people: the floor people (101..115), the seven Phase 1 people (30..36) and Sara (17). */
const K40S = () => ['17', '30', '31', '32', '33', '34', '35', '36', ...FLOOR.map((f) => f.k40), ...(devTwins() ? FLOOR_TWINS.map((f) => f.k40) : [])]

/** `?devatt=problems|hr|clean|empty` (localhost simulation only; `hr` = the problems month plus HR's excuses and corrections for Sara, see devFixtures.ts devAttHr): the worker Sara (device 17) gets a hand-made month instead of the random one: one late day, one early leave, one In with no Out, one day with no punch at all (problems), a month with none of those (clean), or no punches at all (empty). */
function devAttMode(): string {
  try {
    const v = new URLSearchParams(location.search).get('devatt') || ''
    return ['problems', 'hr', 'clean', 'empty'].includes(v) ? v : ''
  } catch {
    return ''
  }
}
function saraDay(date: string, back: number, mode: string): PunchMap | null {
  if (mode === 'empty') return null
  const mk = (a: Array<[number, string]>): PunchMap => Object.fromEntries(a.map(([min, type], i) => ['-s' + i, { userId: '17', name: 'User 17', date, time: hhmm(min), type, timestamp: date + 'T' + hhmm(min) + ':00', synced: true }]))
  const norm = mk([[9 * 60 + 2, 'in'], [18 * 60 + 4, 'out']])
  if (mode === 'clean') return back === 0 ? mk([[9 * 60 + 1, 'in']]) : norm
  if (back === 0) return mk([[9 * 60 + 1, 'in']]) // today, still at work
  if (back === 3) return mk([[9 * 60 + 44, 'in'], [18 * 60 + 3, 'out']]) // late by 14 min (grace 30)
  if (back === 5) return mk([[9 * 60 + 3, 'in']]) // In with no Out
  if (back === 6) return null // nothing punched at all
  if (back === 8) return mk([[9 * 60, 'in'], [17 * 60 + 10, 'out']]) // left 50 min early
  return norm
}

export function devAttendanceSource(): FakeAttendanceSource {
  const days: Record<string, DayData> = {}
  const live: Record<string, LiveRec> = {}
  const nowMin = Math.floor(((Date.now() + 5 * 3600000) % ONE) / 60000)
  const today = karachi(0)
  const k40s = K40S()
  for (let back = devTwins() ? 130 : 70; back >= 0; back--) { // twins: four months of feed, for the older-month links
    const date = karachi(-back)
    const dow = new Date(date + 'T00:00:00Z').getUTCDay()
    if (dow === 0) continue // Sunday: nobody punches
    const day: DayData = {}
    for (const k of k40s) {
      const r = h(date + k)
      if (r < 0.08) continue // absent
      const lateBy = r > 0.82 ? 35 + Math.floor(h(date + k + 'l') * 50) : Math.floor(h(date + k + 'e') * 24) - 12
      const inMin = 9 * 60 + lateBy
      const kind = h(date + k + 'o')
      const punches: PunchMap = {}
      const mk = (min: number, type: string, i: number) => {
        punches['-p' + i] = { userId: k, name: 'User ' + k, date, time: hhmm(min), type, timestamp: date + 'T' + hhmm(min) + ':00', synced: true }
      }
      if (date === today) {
        if (inMin > nowMin) continue // not in yet
        mk(inMin, 'in', 0)
        if (nowMin > 17 * 60 + 30 && kind > 0.5) mk(17 * 60 + 2, 'out', 1)
      } else {
        mk(inMin, 'in', 0)
        if (kind < 0.12) {
          /* missing punch-out: the day ends with no out punch */
        } else if (kind < 0.22) mk(15 * 60 + 40 + Math.floor(h(date + k + 'x') * 20), 'out', 1) // early leave
        else if (kind > 0.8) mk(17 * 60 + 40 + Math.floor(h(date + k + 'y') * 150), 'out', 1) // overtime
        else mk(17 * 60 + Math.floor(h(date + k + 'z') * 15), 'out', 1)
      }
      day[k] = punches
    }
    if (devAttMode()) {
      const sp = saraDay(date, back, devAttMode())
      if (sp) day['17'] = sp
      else delete day['17']
    }
    if (Object.keys(day).length) days[date] = day
  }
  const t = days[today]
  if (t)
    for (const [k, m] of Object.entries(t)) {
      const last = Object.values(m).sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp))).pop()!
      live[k] = { userId: k, name: 'User ' + k, status: last.type === 'out' ? 'out' : 'in', lastSeen: last.time, updatedAt: new Date().toISOString() }
    }
  return new FakeAttendanceSource(days, live, { lastSyncAt: new Date(Date.now() - 2 * 60000).toISOString(), lastSyncOk: true, recordsPushed: 12, host: 'dev-fake', sn: 'FAKE' })
}
