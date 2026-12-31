// Attendance: the daily and monthly views, the check-ins list and the correction / excuse writes. Reads: the K40 feed through the READ-ONLY
// attendance source (data/attendanceSource.ts), everything else through ScopedStore. The portal NEVER writes attendance: a correction is an
// overlay document `attendance_corrections/{emp}_{date}` exactly as the main app writes it (logic/corrections.ts), behind VITE_CORRECTIONS_WRITE.
// A worker reads ONLY their own punches (attendance/{date}/{k40}); every broad read (a whole day, a date range) is staff-only (ScopedStore.listRange).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { computed, ref, toRaw } from 'vue'
import { defineStore } from 'pinia'
import { useAttendanceSource, useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import { storedRow } from '@/data/registry'
import { useSession } from '@/auth/session'
import { featureOn } from '@/config/flags'
import type { DayData, LiveRec, PunchRec, SyncMeta } from '@/data/attendanceSource'
import * as A from '@/logic/attendance'
import * as C from '@/logic/corrections'
import * as S from '@/logic/shifts'
import { addDays, autoFromDay, autoOn, dow, isDay, leaveActiveOn, leavePolicy, slipGuard, todayKarachi } from '@/logic/leave'
import type { Done } from './leave'
import { isActiveEmployee } from '@/logic/active'
import { countsOn } from '@/logic/policyStart'
import { DEPT_DOC_ID } from '@/logic/departments'
import { ensureServerClock, serverNow } from '@/lib/serverClock'
import { SHIFT_MIRROR_DOC, shiftMirrorRead } from '@/logic/shiftMirror'
import { LEAVE_MIRROR_DOC, leaveMirrorRead } from '@/logic/leaveMirror'
import { workerMonth, WINDOW_DAYS, type WorkerMonth } from '@/logic/workerAttendance'
import { correctionsFromRequests } from '@/logic/workerAttendance'
import type { AttRequest } from '@/logic/requests'
import { useShiftMirror } from './shiftMirror'
type Rec = Record<string, any>

const fail = (message: string, extra: Partial<Done> = {}): Done => ({ ok: false, message, ...extra })

export interface DayBundle {
  date: string
  rows: A.DailyRow[]
  totals: ReturnType<typeof A.dailyTotals>
  punchLog: Array<PunchRec & { empName: string; k40: string; key: string }>
  /** the day could not be read from the feed: never shown as "nobody punched" */
  unread: boolean
  correctionsUnread: boolean
  /** the approved leave could not be read: an absent day may really be an approved leave day, so nothing here is judged on leave */
  leaveUnread: boolean
  /** the approved shift requests could not be read: late/early are judged on the usual shift only */
  shiftRequestsUnread: boolean
}
export interface MonthBundle {
  monthKey: string
  range: A.RangeResult
  rows: A.MonthRow[]
  /** missing punch-outs and early leaves not yet excused, from the original tallies */
  outList: Array<{ empId: string; name: string; date: string; kind: 'early' | 'missingOut'; excused: boolean; reason: string }>
  today: string
}

export const useAttendanceStore = defineStore('attendance', () => {
  const store = useStore()
  const session = useSession()
  const shiftMirror = useShiftMirror()
  const people = ref<Rec[]>([])
  const rawPolicy = ref<Rec>({})
  const baseStatus = ref<'idle' | 'loading' | 'ready' | 'error' | 'denied'>('idle')
  const baseError = ref('')
  const today = ref(todayKarachi())
  const meta = ref<SyncMeta | null>(null)
  const metaStatus = ref<'idle' | 'ready' | 'unreadable'>('idle')
  const live = ref<Record<string, LiveRec>>({})
  const cache = new Map<string, DayData | null>()

  const isStaff = computed(() => session.role.value !== 'worker')
  const actingAs = computed(() => (session.isDev.value || session.isQa.value ? (session.role.value === 'owner' ? 'afnan' : 'mustafa') : session.username.value || ''))
  const canCorrect = computed(() => isStaff.value && !session.isQa.value && C.can(actingAs.value, session.codes.value))
  const canExcuse = computed(() => isStaff.value && !session.isQa.value && (S.EXCUSE_USERS.includes(actingAs.value as any) || session.has('own', 'opm', 'hra')))
  const correctionsWriteOn = computed(() => featureOn('correctionsWrite', { dev: session.isDev.value, readOnly: session.isQa.value }))
  const policy = computed(() => S.shiftPolicy(rawPolicy.value))

  async function loadBase(force = false) {
    if (!force && baseStatus.value === 'ready') return
    baseStatus.value = 'loading'
    baseError.value = ''
    today.value = todayKarachi()
    const s = store.value
    if (!isStaff.value) {
      // A worker cannot read hrm_policies or the employee list (rules: isOM). Only their own record, for the device id.
      try {
        const me = await s.getOwn<Rec>('Employee Staff')
        people.value = me ? [storedRow('Employee Staff', me)] : []
        baseStatus.value = 'ready'
      } catch (e) {
        baseStatus.value = isDenied(e) ? 'denied' : 'error'
      }
      return
    }
    try {
      // a read that FAILS is an error (never an empty policy, which would judge every day against nothing); a document that is simply not there is a legitimate empty policy
      const p = await s.get<Rec>('Policy', 'main')
      const flat: Rec = {}
      if (p) for (const [k, v] of Object.entries(p)) if (k !== 'name') flat[k] = v
      // the Departments page's stored shifts ride along with the policy, so every shift resolution (late, early, overtime, requests) sees them. Absent = built-in table only; unreadable = the whole load fails (a department shift would be silently ignored).
      const dd = await s.get<Rec>('Department List', DEPT_DOC_ID)
      if (dd) flat.deptShifts = storedRow<Rec>('Department List', dd)
      rawPolicy.value = flat
      void shiftMirror.backfill(flat) // an owner or manager opening the staff Attendance: make or refresh the copy a worker's own Attendance reads (hrm_public/shifts)
      const list = await s.list<Rec>('Employee Staff')
      people.value = list.map((r) => storedRow('Employee Staff', r))
      baseStatus.value = 'ready'
    } catch (e) {
      baseStatus.value = isDenied(e) ? 'denied' : 'error'
      baseError.value = isDenied(e) ? 'The rules do not let this account read the employee list.' : 'Could not load the people. Check your connection and try again.'
    }
  }

  async function loadMeta() {
    try {
      meta.value = await useAttendanceSource().getMeta()
      metaStatus.value = 'ready'
    } catch {
      meta.value = null
      metaStatus.value = 'unreadable'
    }
  }
  async function loadLive() {
    try {
      live.value = (await useAttendanceSource().getLive()) || {}
    } catch {
      live.value = {}
    }
  }

  // ---- reads for a range (staff) ----
  async function readCorrections(start: string, end: string): Promise<{ map: Record<string, Rec>; unread: boolean }> {
    try {
      const rows = await store.value.listRange<Rec>('Attendance Correction', 'date', start, end)
      return { map: C.map(rows.map((r) => ({ ...storedRow('Attendance Correction', r) }))), unread: false }
    } catch {
      return { map: {}, unread: true }
    }
  }
  async function readExcuses(start: string, end: string): Promise<{ map: Record<string, Rec>; unread: boolean }> {
    try {
      const rows = await store.value.listRange<Rec>('Attendance Excuse', 'date', start, end)
      return { map: S.excuseMap(rows.map((r) => storedRow('Attendance Excuse', r))), unread: false }
    } catch {
      return { map: {}, unread: true }
    }
  }
  /** The APPROVED shift requests that touch [start, end]. A server refusal means the rules are not published yet, so none can exist (no failure); any other failure is unread. */
  async function readShiftRequests(start: string, end: string): Promise<{ rows: S.ShiftRequest[]; unread: boolean }> {
    try {
      const list = await store.value.list<Rec>('Shift Request', { status: 'approved' }, { fresh: true })
      const rows = list.map((r) => storedRow<S.ShiftRequest>('Shift Request', r)).filter((r) => S.requestTouches(r, start, end))
      return { rows, unread: false }
    } catch (e) {
      return { rows: [], unread: !isDenied(e) }
    }
  }
  async function readLeave(start: string, end: string) {
    if (!S.shiftPolicy(rawPolicy.value) || !rawPolicy.value.leaveActive) return { map: {}, unread: false }
    try {
      const rows = await store.value.listRange<Rec>('Leave Application', 'from_date', addDays(start, -92), end)
      return { map: A.leaveMap(rows.map((r) => storedRow('Leave Application', r)), start, end), unread: false }
    } catch {
      return { map: {}, unread: true }
    }
  }
  /** Leave rules v2: while auto-deduction is in force, the first day to read (the start of the leave year that holds `start`, or leaveFrom) and every leave request and reversal. `from` = start and no `auto` when it is off. */
  async function readAuto(start: string, end: string): Promise<{ from: string; auto?: A.RangeInput['auto']; unread: boolean }> {
    const lpol = leavePolicy(rawPolicy.value)
    const last = end > today.value ? today.value : end
    if (!autoOn(lpol, last)) return { from: start, unread: false }
    const from = autoFromDay(lpol, start)
    try {
      const [rows, adj] = await Promise.all([store.value.list<Rec>('Leave Application', undefined, { fresh: true }), store.value.list<Rec>('Leave Adjustment', undefined, { fresh: true })])
      return { from: from < start ? from : start, auto: { rows: rows.map((r) => storedRow('Leave Application', r)), adjustments: adj.map((r) => storedRow('Leave Adjustment', r)), from }, unread: false }
    } catch {
      return { from: from < start ? from : start, unread: true }
    }
  }
  // one read per day at a time: two loads that overlap (Reports' range and its leave-year absences) share the read instead of each making it
  const dayInflight = new Map<string, Promise<DayData | null>>()
  async function readDay(date: string, fresh = false): Promise<DayData | null> {
    if (!fresh && date !== today.value && cache.has(date)) return cache.get(date) ?? null
    const shared = fresh ? undefined : dayInflight.get(date)
    if (shared) return shared
    const p = (async () => {
      const d = await useAttendanceSource().getDay(date)
      if (date < today.value) cache.set(date, d)
      return d
    })()
    if (fresh) return p
    dayInflight.set(date, p)
    try {
      return await p
    } finally {
      dayInflight.delete(date)
    }
  }

  // ---- the daily view ----
  async function loadDay(date: string): Promise<DayBundle> {
    today.value = todayKarachi() // a page left open across midnight must not judge by yesterday
    await loadBase()
    const [corr, exc, lv, srq] = await Promise.all([readCorrections(date, date), readExcuses(date, date), readLeave(date, date), readShiftRequests(date, date)])
    let day: DayData | null = null
    let unread = false
    try {
      day = await readDay(date, true)
    } catch {
      unread = true
    }
    if (date === today.value) await loadLive()
    const rows = A.dailyRows({ employees: people.value.filter(isActiveEmployee), policies: rawPolicy.value, date, day, live: live.value, corrMap: corr.map, leave: lv.map, excuses: exc.map, shiftRequests: srq.unread ? [] : srq.rows, today: today.value })
    const punchLog: DayBundle['punchLog'] = []
    if (day)
      for (const [k, m] of Object.entries(day)) {
        const e = people.value.find((p) => String(p.k40UserId == null ? '' : p.k40UserId).trim() === String(k))
        for (const [key, p] of Object.entries(m || {})) punchLog.push({ ...(p as PunchRec), key, empName: e ? e.name : 'User' + k, k40: k })
      }
    punchLog.sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')))
    return { date, rows, totals: A.dailyTotals(rows), punchLog, unread, correctionsUnread: corr.unread, leaveUnread: lv.unread, shiftRequestsUnread: srq.unread }
  }

  // ---- the monthly view ----
  /** Everything computeRange needs for [start, end] except the days to tally, so Reports can re-tally any sub-range from one load. Staff only. */
  async function loadSpanInput(start: string, end: string): Promise<Omit<A.RangeInput, 'startDay' | 'endDay'>> {
    today.value = todayKarachi()
    await loadBase()
    const au = await readAuto(start, end)
    const days = A.rangeDays(au.from, end, today.value)
    const failed: string[] = []
    const data: Record<string, DayData | null> = {}
    // the day reads and the four range reads do not depend on each other: one round of waiting, not two
    const [, [corr, exc, lv, srq]] = await Promise.all([
      Promise.all(
        days.map(async (d) => {
          try {
            data[d] = await readDay(d)
          } catch {
            failed.push(d)
            data[d] = null
          }
        }),
      ),
      Promise.all([readCorrections(au.from, end), readExcuses(start, end), readLeave(au.from, end), readShiftRequests(start, end)]),
    ])
    // plain objects, not the store's reactive proxies: computeRange reads every person's fields once per day, and each read through a proxy is a tracked lookup
    return { employees: toRaw(people.value), policies: toRaw(rawPolicy.value), data, failed, today: today.value, corrMap: corr.map, corrUnread: corr.unread, leave: lv.map, leaveUnread: lv.unread || au.unread, excuses: exc.map, excusesUnread: exc.unread, shiftRequests: srq.rows, shiftRequestsUnread: srq.unread, ...(au.auto ? { auto: au.auto } : {}) }
  }
  /**
   * `leaveYear: false` skips the days BEFORE the month that leave auto-deduction walks (and the leave lists it needs): they only decide which absences came off leave, and no figure
   * of a caller that reads overtime days, not absences, depends on them. The month's own days and every in-month figure are the same either way.
   */
  async function loadMonth(monthKey: string, opts: { leaveYear?: boolean } = {}): Promise<MonthBundle> {
    today.value = todayKarachi()
    await loadBase()
    const r = A.monthRange(monthKey, today.value)
    const au = opts.leaveYear === false ? { from: r.start, unread: false as boolean, auto: undefined } : await readAuto(r.start, r.end)
    const days = A.rangeDays(au.from, r.end, today.value)
    const failed: string[] = []
    const data: Record<string, DayData | null> = {}
    // the day reads and the four range reads do not depend on each other: one round of waiting, not two
    const [, [corr, exc, lv, srq]] = await Promise.all([
      Promise.all(
        days.map(async (d) => {
          try {
            data[d] = await readDay(d)
          } catch {
            failed.push(d)
            data[d] = null
          }
        }),
      ),
      Promise.all([readCorrections(au.from, r.end), readExcuses(r.start, r.end), readLeave(au.from, r.end), readShiftRequests(r.start, r.end)]),
    ])
    const range = A.computeRange({
      employees: toRaw(people.value), policies: toRaw(rawPolicy.value), data, failed, startDay: r.start, endDay: r.end, today: today.value,
      corrMap: corr.map, corrUnread: corr.unread, leave: lv.map, leaveUnread: lv.unread || au.unread, excuses: exc.map, excusesUnread: exc.unread, shiftRequests: srq.rows, shiftRequestsUnread: srq.unread, ...(au.auto ? { auto: au.auto } : {}),
    })
    const rows = A.monthRows(people.value, range.byEmp, rawPolicy.value, monthKey)
    // the list of days that can be excused: every missing punch-out / early leave, from the same day facts the tally used
    const outList: MonthBundle['outList'] = []
    const pol = S.shiftPolicy(rawPolicy.value)
    if (S.activeOn(pol, r.end))
      for (const d of range.days) {
        if (!countsOn(rawPolicy.value, d, 'early')) continue
        const day = (await Promise.resolve(data[d])) || null
        if (!day) continue
        const cd = Object.keys(corr.map).length ? C.applyDay(day as any, d, corr.map, people.value) : { data: day as any, flags: {} as Rec }
        const pbu = A.punchesByUser(cd.data)
        for (const e of people.value) {
          const k40 = String(e.k40UserId == null ? '' : e.k40UserId).trim()
          if (!k40 || !isActiveEmployee(e) || !pbu[k40]) continue
          const fl = (cd.flags as Rec)[k40]
          if (fl && (fl.unpaid || fl.noJudge)) continue
          // a day on approved leave is never judged (the tally skips it the same way), so it cannot be listed to excuse
          if (!lv.unread && leaveActiveOn(leavePolicy(rawPolicy.value), d) && lv.map[e._id]?.[d]) continue
          const ex = S.excusedOf(exc.map, e._id, d)
          const f = S.dayFacts(e, d, pbu[k40].punches, pol, ex, d < today.value, srq.unread ? [] : srq.rows)
          if (f.missingOut || f.missingOutExcused) outList.push({ empId: e._id, name: e.name, date: d, kind: 'missingOut', excused: f.missingOutExcused, reason: exc.map[S.excuseId(e._id, d, 'missingOut')]?.reason || '' })
          if (f.early || f.earlyExcused) outList.push({ empId: e._id, name: e.name, date: d, kind: 'early', excused: f.earlyExcused, reason: exc.map[S.excuseId(e._id, d, 'early')]?.reason || '' })
        }
      }
    return { monthKey, range, rows, outList, today: today.value }
  }

  /**
   * Every person's absences with no request from `start` to `end` (days before today), for the leave balances. Staff only. `unread` = some day, correction or leave read failed,
   * so the figures cannot be trusted (the caller says so and does not show a made-up number).
   */
  async function loadAbsences(start: string, end: string): Promise<{ byEmp: Record<string, A.Absence[]>; unread: boolean }> {
    const span = await loadSpanInput(start, end)
    const r = A.computeRange({ ...span, auto: undefined, startDay: start, endDay: end, collectAbsences: true })
    const byEmp: Record<string, A.Absence[]> = {}
    for (const e of people.value) byEmp[e._id] = r.byEmp[e._id]?.absentDays || []
    return { byEmp, unread: r.failedDays.length > 0 || !!r.leaveUnread || !!r.correctionsUnread }
  }
  /**
   * A worker's OWN absences (a worker can read only their own punches, so this is worked out from them): a working day (not a Sunday, not on the holiday list the owner's copy carries)
   * with no punch and no approved leave, from `start` to `end`. Corrections an approver made by hand are not readable by a worker, so on such a day this can differ from payroll:
   * the approvers' screens and the payslip are the record. Returns null when the person has no clock number (nothing is counted for them).
   */
  async function loadOwnAbsences(start: string, end: string, holidays: string[], approved: Record<string, { half: boolean }>): Promise<{ list: A.Absence[]; unread: boolean } | null> {
    await loadBase()
    const me = people.value[0]
    const k40 = me ? String(me.k40UserId == null ? '' : me.k40UserId).trim() : ''
    if (!k40) return null
    const join = me && typeof me.joinDate === 'string' && isDay(me.joinDate) ? me.joinDate : ''
    const hol = new Set(holidays)
    const days = A.rangeDays(start, end, today.value).filter((d) => dow(d) !== 0 && !hol.has(d) && (!join || d >= join))
    const list: A.Absence[] = []
    let unread = false
    for (let i = 0; i < days.length; i += 12) {
      await Promise.all(
        days.slice(i, i + 12).map(async (d) => {
          try {
            const m = await useAttendanceSource().getPerson(d, k40)
            if (m && Object.keys(m).length) return
            const lv = approved[d]
            if (!lv) list.push({ d, n: 1 })
            else if (lv.half) list.push({ d, n: 0.5 })
          } catch {
            unread = true
          }
        }),
      )
    }
    return { list: list.sort((a, b) => a.d.localeCompare(b.d)), unread }
  }

  // ---- a worker's own days (the only reads a worker makes: attendance/{date}/{their own device id}) ----
  async function loadOwn(count = 10): Promise<Array<{ date: string; punches: PunchRec[]; first: string; last: string; hours: string }>> {
    today.value = todayKarachi()
    await loadBase()
    const me = people.value[0]
    const k40 = me ? String(me.k40UserId == null ? '' : me.k40UserId).trim() : ''
    if (!k40) return []
    const dates = Array.from({ length: count }, (_, i) => addDays(today.value, -i))
    const out: Array<{ date: string; punches: PunchRec[]; first: string; last: string; hours: string }> = []
    for (let i = 0; i < dates.length; i += 8) {
      // eight days at a time: a month of one-by-one reads is slow on a phone
      const part = await Promise.all(
        dates.slice(i, i + 8).map(async (date) => {
          let m = null
          try {
            m = await useAttendanceSource().getPerson(date, k40)
          } catch {
            m = null
          }
          const punches = (Object.values(m || {}) as PunchRec[]).sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''))
          const first = punches[0]?.time || ''
          const last = punches.length > 1 ? punches[punches.length - 1].time || '' : ''
          return { date, punches, first, last, hours: first && last ? S.otHM(S.minutesBetween(first, last)) : '' }
        }),
      )
      out.push(...part)
    }
    return out
  }

  /**
   * A worker's own month, judged by the staff engine (logic/workerAttendance.ts). Reads ONLY what this login may read: their own employee record, their own punches, hrm_public/shifts and
   * hrm_public/holidays, the leave copy hrm_policy_public/leave, settings/hrm_departments, and their own approved shift requests, approved leave and attendance requests.
   * Also their own HR excuses (attendance_excuses) and HR's corrections (attendance_corrections), both pinned to their own id (needs the own-read rule, rules/worker_excuses.rules.txt: until it is published
   * the read is refused and the screen falls back to the corrections an approved request of theirs made, and no excuses).
   * NOT readable by a worker, so not applied: a department-wide shift request (shift_requests with scope department). A missing or unreadable hrm_public/shifts means the shift cannot be resolved: every day then shows its hours only (WorkerMonth.judged false).
   */
  async function loadOwnMonth(): Promise<WorkerMonth | null> {
    today.value = todayKarachi()
    await loadBase()
    const me = people.value[0]
    if (!me || !String(me.k40UserId == null ? '' : me.k40UserId).trim()) return null
    const s = store.value
    const [shifts, hol, lm, dd, days] = await Promise.all([
      s.get<Rec>('Public Shifts', SHIFT_MIRROR_DOC).catch(() => null),
      s.get<Rec>('Public Holidays', 'holidays').catch(() => null),
      s.get<Rec>('Policy Public', LEAVE_MIRROR_DOC).catch(() => null),
      s.get<Rec>('Department List', DEPT_DOC_ID).catch(() => null),
      loadOwn(31),
    ])
    const mirror = shiftMirrorRead(shifts)
    let policy: Rec | null = null
    if (mirror) {
      policy = { ...mirror, holidays: hol && Array.isArray(hol.holidays) ? hol.holidays : [], ...(leaveMirrorRead(lm) || {}), ...(dd ? { deptShifts: storedRow<Rec>('Department List', dd) } : {}) }
    }
    const [srq, reqs] = await Promise.all([
      s.list<Rec>('Shift Request', { status: 'approved' }, { fresh: true }).then((l) => l.map((r) => storedRow<S.ShiftRequest>('Shift Request', r))).catch(() => [] as S.ShiftRequest[]),
      s.list<Rec>('Attendance Request').then((l) => l.map((r) => storedRow<AttRequest>('Attendance Request', r))).catch(() => [] as AttRequest[]),
    ])
    // HR's own corrections and excuses of THIS person (never anyone else's: the query is pinned to their id and the rules read-own). Unreadable (rules not published yet) = the screen behaves as it did before:
    // only the corrections an approved request of theirs made, and no excuses.
    const first = addDays(today.value, 1 - WINDOW_DAYS)
    const inWindow = (r: Rec) => typeof r.date === 'string' && r.date >= first && r.date <= today.value
    const [corr, exc] = await Promise.all([
      s.list<Rec>('Attendance Correction', { employeeId: me._id }, { fresh: true }).then((l) => C.map(l.map((r) => storedRow<Rec>('Attendance Correction', r)).filter(inWindow))).catch(() => null),
      s.list<Rec>('Attendance Excuse', { employeeId: me._id }, { fresh: true }).then((l) => S.excuseMap(l.map((r) => storedRow<Rec>('Attendance Excuse', r)).filter(inWindow))).catch(() => null),
    ])
    let leave: ReturnType<typeof A.leaveMap> = {}
    if (policy && policy.leaveActive) {
      try {
        const rows = await s.list<Rec>('Leave Application')
        leave = A.leaveMap(rows.map((r) => storedRow('Leave Application', r)), undefined, today.value)
      } catch {
        policy = null // approved leave could not be read: a day off could look like a missed day, so nothing is judged
      }
    }
    const punches: Record<string, PunchRec[]> = {}
    days.forEach((d) => (punches[d.date] = d.punches))
    return workerMonth({ me, policy, punches, shiftRequests: srq, leave, corrMap: corr || correctionsFromRequests(me, reqs), excuses: exc || {}, today: today.value })
  }

  /** A worker's OWN punches on one day (the only read a worker screen makes). */
  async function ownDay(date: string): Promise<Array<PunchRec & { key: string }>> {
    today.value = todayKarachi()
    await loadBase()
    const me = people.value[0]
    const k40 = me ? String(me.k40UserId == null ? '' : me.k40UserId).trim() : ''
    if (!k40) return []
    const m = await useAttendanceSource().getPerson(date, k40)
    return Object.entries(m || {}).map(([key, p]) => ({ ...(p as PunchRec), key })).sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''))
  }

  // ---- writes: corrections and excuses (flag VITE_CORRECTIONS_WRITE, default ON, =off turns it off) ----
  const busy = new Set<string>()
  const refused = (e: unknown) => (isDenied(e) ? fail('Could not save. You do not have permission for this change. Tell HR.') : fail('Not saved: ' + ((e as Error).message || 'try again')))
  async function slips(empId: string) {
    const rows = await store.value.list<Record<string, unknown>>('Salary Slip', { employee: empId }, { fresh: true })
    return rows.map((s) => ({ employeeId: s.employee as string, status: s.status as string, periodStart: s.start_date as string, periodEnd: s.end_date as string, month: s.month as string }))
  }
  /** hcorrSave. Fresh read of the correction, the same builders, one whole-document write. `mode: 'void'` voids the correction. */
  async function saveCorrection(empId: string, date: string, input: C.CorrInput | null, opts: { mode?: 'void'; voidReason?: string; confirmApproved?: boolean; expectedEdits?: number | null } = {}): Promise<Done & { code?: string }> {
    if (!canCorrect.value) return fail('Only HR can correct attendance.', { code: 'forbidden' } as any)
    if (!correctionsWriteOn.value) return fail('Saving a correction here needs the switch turned on first (VITE_CORRECTIONS_WRITE). Nothing was changed. Make the correction in GRVY Ops for now.', { code: 'flag-off' } as any)
    const emp = people.value.find((e) => e._id === empId)
    if (!emp) return fail('Pick a person.')
    const id = C.corrId(empId, date)
    await ensureServerClock()
    const voiding = opts.mode === 'void'
    if (!voiding) {
      const pre = C.build(emp, date, input, actingAs.value, session.name.value, serverNow(), null, { today: today.value, codes: session.codes.value })
      if ('error' in pre) return fail(pre.error)
    } else if ((opts.voidReason || '').replace(/\s+/g, ' ').trim().length < C.REASON_MIN) return fail('Write why it is voided (at least ' + C.REASON_MIN + ' characters).')
    if (busy.has(id)) return fail('This day is already being saved.')
    busy.add(id)
    try {
      let sl
      try {
        sl = await slips(empId)
      } catch {
        return fail("Could not read this person's payslips, so it cannot be checked that this day is not already paid. Nothing was changed. Try again when the connection is back.")
      }
      const g = C.slipState(empId, date, sl)
      if (g.state === 'paid') return fail(C.slipText(g) + ' Nothing was changed.')
      if (g.state === 'approved' && !opts.confirmApproved) return fail(C.slipText(g), { needsConfirm: true })
      const sn = await store.value.get<Rec>('Attendance Correction', id)
      const prev = sn ? (storedRow('Attendance Correction', sn) as Rec) : null
      if (prev) delete prev._id
      if (opts.expectedEdits !== undefined && opts.expectedEdits !== null) {
        const have = prev ? (Array.isArray(prev.edits) ? prev.edits.length : 0) : -1
        if (have !== opts.expectedEdits) return fail('This day was changed by someone else while you were editing it. Reopen it and try again.')
      }
      const now = serverNow()
      const b = voiding ? C.voidBuild(prev, opts.voidReason, actingAs.value, session.name.value, now, session.codes.value) : C.build(emp, date, input, actingAs.value, session.name.value, now, prev, { today: today.value, codes: session.codes.value })
      if ('error' in b) return fail(b.error)
      await store.value.setStaff('Attendance Correction', id, b.data as Rec)
      cache.delete(date)
      return { ok: true, message: voiding ? 'Correction voided.' : 'mode' in b && b.mode === 'create' ? 'Day corrected.' : 'Correction changed.' }
    } catch (e) {
      return refused(e)
    } finally {
      busy.delete(id)
    }
  }
  /** The correction on a day (fresh), for the "Correct a day" dialog. */
  async function correctionOf(empId: string, date: string): Promise<Rec | null> {
    try {
      const sn = await store.value.get<Rec>('Attendance Correction', C.corrId(empId, date))
      return sn ? (storedRow('Attendance Correction', sn) as Rec) : null
    } catch {
      return null
    }
  }
  /** hshiftExcuseBuild + a create-only write (rules: attendance_excuses create only; "Undo" is a second excuse document is not possible, so it is not offered here). */
  async function excuse(empId: string, date: string, kind: 'early' | 'missingOut', reasonKey: string): Promise<Done> {
    if (!canExcuse.value) return fail('Only HR can excuse a day.')
    if (!correctionsWriteOn.value) return fail('Excusing a day here needs the switch turned on first (VITE_CORRECTIONS_WRITE). Nothing was changed.')
    const emp = people.value.find((e) => e._id === empId)
    await ensureServerClock()
    const b = S.excuseBuild(emp, date, kind, reasonKey, actingAs.value, session.name.value, serverNow())
    if ('error' in b) return fail(b.error)
    if (busy.has(b.id)) return fail('This day is already being excused.')
    busy.add(b.id)
    try {
      await store.value.setStaff('Attendance Excuse', b.id, b.data)
      return { ok: true, message: 'Excused.' }
    } catch (e) {
      return refused(e)
    } finally {
      busy.delete(b.id)
    }
  }
  /** The payslip check shared with the request screen (a paid payslip blocks, an approved one needs a confirm). */
  async function slipCheck(empId: string, dates: string[]) {
    return slipGuard(empId, dates, await slips(empId))
  }

  return { people, rawPolicy, policy, baseStatus, baseError, today, meta, metaStatus, live, isStaff, actingAs, canCorrect, canExcuse, correctionsWriteOn, loadBase, loadMeta, loadAbsences, loadOwnAbsences, loadLive, loadDay, loadMonth, loadSpanInput, loadOwn, loadOwnMonth, ownDay, saveCorrection, correctionOf, excuse, slipCheck, cache }
})
