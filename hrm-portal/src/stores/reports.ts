// Reports store (owner / manager). Reads: the employee list and the attendance feed through the attendance store (the same read-only paths as the
// Attendance screen), approved leave, overtime approvals. It WRITES NOTHING to Firestore. Favourites, recently opened reports and saved views are
// per-browser preferences kept in localStorage (key per username): they are not company data, so no collection and no rule is needed.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { storedRow } from '@/data/registry'
import { useSession } from '@/auth/session'
import { useAttendanceStore } from './attendance'
import * as S from '@/logic/shifts'
import * as R from '@/logic/reports'
import { addDays, autoFromDay, autoOn, leavePolicy, type AdjustmentLike, type Absence, type LeaveRow } from '@/logic/leave'
import { mergeDepts } from '@/logic/departments'
import { useDepartmentsStore } from './departments'

interface Prefs { fav: Record<string, 1>; rec: string[]; last: Record<string, number>; vw: Record<string, Array<{ label: string; f: Partial<R.Filters> }>> }
const EMPTY = (): Prefs => ({ fav: {}, rec: [], last: {}, vw: {} })
export interface Run { def: R.ReportDef; range: R.RangeSpec; cur: R.Row[]; prev: R.Row[] | null; env: R.Env; filters: R.Filters; warnings: string[] }

export const useReportsStore = defineStore('reports', () => {
  const att = useAttendanceStore()
  const deptStore = useDepartmentsStore()
  const store = useStore()
  const session = useSession()
  const status = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const prefs = ref<Prefs>(EMPTY())
  const key = () => 'hrm-portal.reports.v1.' + (session.username.value || session.role.value)
  function loadPrefs() {
    try {
      const raw = JSON.parse(localStorage.getItem(key()) || 'null')
      if (raw && typeof raw === 'object') prefs.value = { ...EMPTY(), ...raw }
    } catch {
      prefs.value = EMPTY()
    }
  }
  function savePrefs() {
    try {
      localStorage.setItem(key(), JSON.stringify(prefs.value))
    } catch {
      /* storage blocked: the choice lasts for this page only */
    }
  }
  const role = computed(() => session.role.value)
  const list = computed(() => R.reportsFor(role.value))
  const people = computed(() => R.peopleOf(att.people))
  const departments = computed(() => mergeDepts(R.deptList(people.value.map((p) => ({ dept: p.dept }) as R.Row)), deptStore.extras))

  let initing: Promise<void> | null = null
  /** One init at a time: a second caller (run() while the screen's own init is loading) waits for it instead of going on with empty data. */
  function init(): Promise<void> {
    if (status.value === 'ready') return Promise.resolve()
    if (initing) return initing
    const p = (async () => {
      status.value = 'loading'
      loadPrefs()
      void deptStore.load()
      await att.loadBase()
      status.value = att.baseStatus === 'denied' ? 'denied' : att.baseStatus === 'ready' ? 'ready' : 'error'
    })()
    initing = p
    void p.then(
      () => { if (initing === p) initing = null },
      () => { if (initing === p) initing = null },
    )
    return p
  }

  // ---- favourites, recent, saved views ----
  function toggleFav(id: string): boolean {
    if (prefs.value.fav[id]) delete prefs.value.fav[id]
    else prefs.value.fav[id] = 1
    savePrefs()
    return !!prefs.value.fav[id]
  }
  function opened(id: string) {
    prefs.value.rec = [id, ...prefs.value.rec.filter((x) => x !== id)].slice(0, 8)
    prefs.value.last[id] = Date.now()
    savePrefs()
  }
  function saveView(id: string, label: string, f: R.Filters) {
    const fx: Partial<R.Filters> = { range: f.range, dept: f.dept, grade: f.grade, q: f.q, group: f.group, from: f.from, to: f.to }
    if (f.pid) fx.pid = f.pid // a picked person is saved by employee id (q keeps their name for old readers)
    if (f.sort) fx.sort = { k: f.sort.k, dir: f.sort.dir }
    ;(prefs.value.vw[id] = prefs.value.vw[id] || []).push({ label, f: fx })
    savePrefs()
  }
  const viewsOf = (def: R.ReportDef) => [...def.views, ...(prefs.value.vw[def.id] || [])]

  // ---- the data ----
  // the Leave report's balances need every leave request (staff may read them all); only while leave is on
  const readLeaveEnv = async (): Promise<R.Env['leave']> => {
    const lp = leavePolicy(att.rawPolicy)
    if (!lp.active) return undefined
    let leave: R.Env['leave']
    try {
      const adjustmentsP = autoOn(lp, att.today) ? store.value.list<any>('Leave Adjustment') : null
      adjustmentsP?.catch(() => undefined) // a failure is handled below, where it is awaited
      leave = { rows: (await store.value.list<any>('Leave Application')).map((r) => storedRow<LeaveRow>('Leave Application', r)), unread: false }
      // what an absence with no request came off (leave rules v2): the same function payroll uses; unread = the balances are shown without it and the note says so
      if (adjustmentsP) {
        try {
          const from = autoFromDay(lp, att.today)
          const end = addDays(att.today, -1)
          const [adj, got] = await Promise.all([adjustmentsP, end < from ? { byEmp: {} as Record<string, Absence[]>, unread: false } : att.loadAbsences(from, end)])
          leave.auto = { absences: got.byEmp, adjustments: adj.map((r) => storedRow<AdjustmentLike>('Leave Adjustment', r)) }
          if (got.unread) leave.autoUnread = true
        } catch {
          leave.autoUnread = true
        }
      }
    } catch {
      leave = { rows: [], unread: true }
    }
    return leave
  }
  let loaded: { lo: string; hi: string; env: R.Env; leaveRead: boolean } | null = null
  /**
   * The loaded feed for [lo, hi]. `wantLeave`: only the Leave report reads env.leave (every request, and the whole leave year's absences), so the other reports no longer wait for
   * it; the Leave report adds it to the loaded env when it is first asked for.
   */
  async function envFor(lo: string, hi: string, wantLeave = false): Promise<R.Env> {
    if (loaded && loaded.lo <= lo && loaded.hi >= hi) {
      if (wantLeave && !loaded.leaveRead) {
        const cur = loaded
        const leave = await readLeaveEnv()
        if (loaded === cur) {
          cur.env = { ...cur.env, leave }
          cur.leaveRead = true
        }
        return { ...cur.env, leave }
      }
      return loaded.env
    }
    const a = loaded ? (loaded.lo < lo ? loaded.lo : lo) : lo
    const b = loaded ? (loaded.hi > hi ? loaded.hi : hi) : hi
    // the attendance span, the approvals and the leave data are independent reads: started together (each keeps its own failure handling), then joined
    const readApprovals = async () => {
      try {
        const rows = await store.value.listRange<any>('Overtime Approval', 'date', a, b)
        return { approvals: S.otApprovalMap(rows.map((r) => storedRow<any>('Overtime Approval', r))), unread: false }
      } catch {
        return { approvals: {} as Record<string, any>, unread: true }
      }
    }
    const [input, ap, leave] = await Promise.all([att.loadSpanInput(a, b), readApprovals(), wantLeave ? readLeaveEnv() : Promise.resolve(undefined)])
    const approvals = ap.approvals
    const unread = ap.unread
    const env: R.Env = { people: people.value, policies: att.rawPolicy, input, approvals, approvalsUnread: unread, today: att.today, leave }
    loaded = { lo: a, hi: b, env, leaveRead: wantLeave }
    return env
  }
  /** Drop what was loaded (a reload, or a changed account). */
  function reset() {
    loaded = null
    initing = null
    status.value = 'idle'
  }
  /** Throw away what was loaded and read the people, the policy and the figures again, keeping the screen as it is. A failed read throws (the screen keeps its old figures and says so). */
  async function refresh() {
    await init()
    if (status.value !== 'ready') return
    const was = loaded
    loaded = null
    await att.loadBase(true)
    if (att.baseStatus !== 'ready') {
      loaded = was
      throw new Error('reports refresh failed')
    }
  }
  function snapEnv(): R.Env {
    return { people: people.value, policies: att.rawPolicy, input: { employees: att.people, policies: att.rawPolicy, data: {}, today: att.today }, approvals: {}, approvalsUnread: false, today: att.today }
  }
  /** One report for the filters: the current and the earlier period, filtered. */
  async function run(def: R.ReportDef, filters: R.Filters): Promise<Run> {
    await init()
    const today = att.today
    if (def.kind === 'link') return { def, range: R.rangeFor('this', today), cur: [], prev: null, env: snapEnv(), filters, warnings: [] }
    if (def.kind === 'snap') {
      const env = snapEnv()
      const prevDay = R.snapPrevDay(today)
      const range: R.RangeSpec = { cur: { start: '', end: today }, prev: { start: '', end: prevDay }, text: 'As at ' + R.fmtDay(today), vs: 'vs a year ago', sub: 'As at ' + R.fmtDay(today) + ', compared with a year ago (' + R.fmtDay(prevDay) + ')' }
      return { def, range, cur: R.rowsFor(def, env, range.cur, filters), prev: R.rowsFor(def, env, range.prev!, filters), env, filters, warnings: [] }
    }
    const range = R.rangeFor(filters.range, today, { from: filters.from, to: filters.to })
    if (range.error) return { def, range, cur: [], prev: null, env: snapEnv(), filters, warnings: [] }
    const env = await envFor(range.prev ? range.prev.start : range.cur.start, range.cur.end, def.id === 'leave')
    return { def, range, cur: R.rowsFor(def, env, range.cur, filters), prev: range.prev ? R.rowsFor(def, env, range.prev, filters) : null, env, filters, warnings: R.factsText(R.spanFacts(env, range.cur)).concat(range.prev ? R.factsText(R.spanFacts(env, range.prev)).filter((t) => t.startsWith('Nobody')).map((t) => 'Earlier period: ' + t) : []) }
  }
  /** rpHomePick: three reports for the Home card, favourites (most recently opened first), then recently opened, then the catalogue order. */
  function homePick(): R.ReportDef[] {
    const seen = new Set<string>(),
      out: R.ReportDef[] = []
    const add = (id: string) => {
      const d = list.value.find((x) => x.id === id)
      if (d && !seen.has(id)) {
        seen.add(id)
        out.push(d)
      }
    }
    prefs.value.rec.filter((id) => prefs.value.fav[id]).forEach(add)
    list.value.filter((d) => prefs.value.fav[d.id]).forEach((d) => add(d.id))
    prefs.value.rec.forEach(add)
    list.value.forEach((d) => add(d.id))
    return out.slice(0, 3)
  }
  /** The default view of every report this role can open, for the hub tiles. */
  async function tiles(): Promise<Record<string, Run>> {
    const out: Record<string, Run> = {}
    for (const def of list.value) out[def.id] = await run(def, { ...R.DEFAULT_FILTERS })
    return out
  }
  return { status, prefs, role, list, people, departments, init, refresh, reset, toggleFav, opened, saveView, viewsOf, run, tiles, homePick, att }
})
