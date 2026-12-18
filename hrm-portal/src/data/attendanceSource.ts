// The portal's window on the K40 attendance feed in the Realtime Database. STRICTLY READ-ONLY.
//
// What it reads (the layout the sync writes, attendance-sync/sync.js and netlify/functions/iclock.js):
//   attendance/{YYYY-MM-DD}/{k40 id}/{pushId} = { userId, name, date, time:'HH:MM', type:'in'|'out', timestamp, synced }
//   attendance/live/{k40 id}                  = { userId, name, status, lastSeen, updatedAt }   (today's last punch per person)
//   attendance/_meta                          = { lastSyncAt, lastSyncOk, lastError, recordsPushed, cursor, host }  (the sync heartbeat)
// The rules (database.rules.json) are `.read: auth != null`, `.write: false` for the whole `attendance` tree: the app can never write it, and
// neither can this file. The interface below has NO write method on purpose, and a test asserts it (tests/attendance.source.test.ts).
//
// Data is shown AS STORED. Known open bug, not fixed here (the K40 sync is never touched by portal work): attendance-sync/sync.js lines 107-108
// derive the day with `dt.toISOString().split('T')[0]` (the UTC day) while the time comes from `toTimeString()` (the sync PC's local time), so a
// punch made between midnight and 5 am Karachi time is filed under the PREVIOUS date. The portal does not move it. See DECISIONS.md P3-3.
import { getApps, getApp, initializeApp } from 'firebase/app'
import { getDatabase, ref, get, type Database } from 'firebase/database'
import { FIREBASE_CONFIG } from '@/auth/firebase'

export interface PunchRec {
  userId?: string
  name?: string
  date?: string
  time?: string
  type?: string
  timestamp?: string
  synced?: boolean
  source?: string
  // set by the corrections overlay (logic/corrections.ts), never stored in RTDB
  corrected?: boolean
  corrId?: string
  was?: string
}
export type PunchMap = Record<string, PunchRec>
/** attendance/{date}: k40 id -> pushId -> punch. */
export type DayData = Record<string, PunchMap>
export interface LiveRec {
  userId?: string
  name?: string
  status?: string
  lastSeen?: string
  updatedAt?: string
}
export interface SyncMeta {
  lastSyncAt?: string
  lastSyncOk?: boolean
  lastError?: string
  recordsPushed?: number
  cursor?: string
  host?: string
  sn?: string
}

/** Read-only. No set / push / update / remove / transaction exists on this interface, and the real adapter imports none of them. */
export interface AttendanceSource {
  readonly kind: 'rtdb' | 'fake'
  /** attendance/{date}: every tracked person's punches that day, or null when nobody punched. Owner/manager screens only. */
  getDay(date: string): Promise<DayData | null>
  /** attendance/{date}/{k40}: ONE person's punches that day (the only read a worker screen makes). */
  getPerson(date: string, k40: string): Promise<PunchMap | null>
  /** attendance/live: today's last punch per person. */
  getLive(): Promise<Record<string, LiveRec> | null>
  /** attendance/_meta: the sync heartbeat. */
  getMeta(): Promise<SyncMeta | null>
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const K40_RE = /^[A-Za-z0-9_-]{1,32}$/
function okDay(date: string) {
  if (!DAY_RE.test(date)) throw new Error('Not a day: ' + date)
}

let db: Database | null = null
function getDb(): Database {
  if (db) return db
  const app = getApps().length ? getApp() : initializeApp({ ...FIREBASE_CONFIG })
  return (db = getDatabase(app))
}

export class RtdbAttendanceSource implements AttendanceSource {
  readonly kind = 'rtdb' as const
  private async read<T>(path: string): Promise<T | null> {
    const snap = await get(ref(getDb(), path))
    return snap.exists() ? (snap.val() as T) : null
  }
  getDay(date: string) {
    okDay(date)
    return this.read<DayData>(`attendance/${date}`)
  }
  getPerson(date: string, k40: string) {
    okDay(date)
    if (!K40_RE.test(k40)) throw new Error('Not a device id')
    return this.read<PunchMap>(`attendance/${date}/${k40}`)
  }
  getLive() {
    return this.read<Record<string, LiveRec>>('attendance/live')
  }
  getMeta() {
    return this.read<SyncMeta>('attendance/_meta')
  }
}

/** In-memory source for Vitest and the localhost dev simulation. Records every read so tests can assert what was asked. */
export class FakeAttendanceSource implements AttendanceSource {
  readonly kind = 'fake' as const
  readonly calls: Array<{ op: 'day' | 'person' | 'live' | 'meta'; date?: string; k40?: string }> = []
  /** Days whose read fails, like an RTDB outage (a failed day must not look like a day nobody punched). */
  failDays = new Set<string>()
  constructor(
    private days: Record<string, DayData> = {},
    private live: Record<string, LiveRec> | null = null,
    private meta: SyncMeta | null = null,
  ) {}
  async getDay(date: string) {
    okDay(date)
    this.calls.push({ op: 'day', date })
    if (this.failDays.has(date)) throw new Error('RTDB unavailable')
    return this.days[date] ?? null
  }
  async getPerson(date: string, k40: string) {
    okDay(date)
    this.calls.push({ op: 'person', date, k40 })
    if (this.failDays.has(date)) throw new Error('RTDB unavailable')
    return this.days[date]?.[k40] ?? null
  }
  async getLive() {
    this.calls.push({ op: 'live' })
    return this.live
  }
  async getMeta() {
    this.calls.push({ op: 'meta' })
    return this.meta
  }
}
