// Manual attendance correction: a TypeScript port of js/hrm-corrections.js (the document, the merge over the K40 punches, the payslip guard).
// A correction is an OVERLAY: one document `attendance_corrections/{employeeId}_{YYYY-MM-DD}` per person per day, merged over the RTDB punches by
// the ONE pure function `merge`. The K40 punches themselves are never altered. Parity: tests/corrections.parity.test.ts loads the ORIGINAL file.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { rolHas } from '@/auth/rolesTable'
import type { PunchMap, PunchRec } from '@/data/attendanceSource'
import { memoBy } from './dayMemo'
type Rec = Record<string, any>

export const USERS = ['afnan', 'ammar', 'mustafa'] as const // HCORR_USERS = firestore.rules isHrmExcuser()
export const TYPES = ['add_punch', 'fix_time', 'day_present', 'day_unpaid'] as const
export type CorrType = (typeof TYPES)[number]
export const TYPE_LABELS: Record<CorrType, string> = { add_punch: 'Add a missing punch', fix_time: 'Fix a wrong time', day_present: 'Whole day present (machine down)', day_unpaid: 'Unpaid day' }
export const DAY_STATUS_OF: Record<CorrType, 'none' | 'present' | 'unpaid'> = { add_punch: 'none', fix_time: 'none', day_present: 'present', day_unpaid: 'unpaid' }
export const REASON_MIN = 10
export const REASON_MAX = 300
export const OPS_MAX = 2
export const EDITS_MAX = 19

export interface CorrOp {
  action: 'add' | 'replace'
  from: string
  time: string
  punchType: 'in' | 'out'
}
export interface Correction {
  _id?: string
  employeeId: string
  employeeName: string
  date: string
  type: CorrType
  ops: CorrOp[]
  dayStatus: 'none' | 'present' | 'unpaid'
  reason: string
  status: 'active' | 'void'
  by: string
  byName: string
  at: number
  edits: Rec[]
}

export const can = (u: unknown, codes: readonly string[] = []) => (USERS as readonly string[]).indexOf(String(u == null ? '' : u)) >= 0 || rolHas(codes, 'own', 'opm', 'hra') // hcorrCan; `codes` = the actor's roles
export const corrId = (empId: string, date: string) => String(empId) + '_' + String(date) // hcorrId
const isDayStr = memoBy((s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)))
  return d.getUTCFullYear() === +s.slice(0, 4) && d.getUTCMonth() === +s.slice(5, 7) - 1 && d.getUTCDate() === +s.slice(8, 10)
})
function isDay(s: unknown): s is string {
  return typeof s === 'string' && isDayStr(s)
}
const timeOk = (t: unknown): t is string => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)
const minOf = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5)
function clockOf(p: Rec | null | undefined): string {
  const t = p && typeof p.time === 'string' ? p.time.trim() : ''
  const m = /^([01]\d|2[0-3]):([0-5]\d)/.exec(t)
  return m ? m[1] + ':' + m[2] : ''
}
const typeOf = (p: Rec | null | undefined) => (String((p && p.type) || 'in').toLowerCase() === 'out' ? 'out' : 'in')

export interface CorrInput {
  type?: unknown
  ops?: unknown
  reason?: unknown
}
/** hcorrValidate: strict where the read is forgiving. */
export function validate(input: CorrInput | null): { ok: true; errors: []; value: { type: CorrType; dayStatus: 'none' | 'present' | 'unpaid'; ops: CorrOp[]; reason: string } } | { ok: false; errors: string[] } {
  const errors: string[] = []
  const o: Rec = input && typeof input === 'object' ? (input as Rec) : {}
  const type = o.type
  if ((TYPES as readonly unknown[]).indexOf(type) < 0) errors.push('Pick what to correct.')
  const reason = typeof o.reason === 'string' ? o.reason.replace(/\s+/g, ' ').trim() : ''
  if (reason.length < REASON_MIN) errors.push('Write the reason (at least ' + REASON_MIN + ' characters): it is kept as the record of why the day was changed.')
  else if (reason.length > REASON_MAX) errors.push('The reason can be at most ' + REASON_MAX + ' characters.')
  const raw: Rec[] = Array.isArray(o.ops) ? o.ops : []
  const ops: CorrOp[] = []
  if (type && (TYPES as readonly unknown[]).indexOf(type) >= 0) {
    const want = type === 'fix_time' ? 'replace' : 'add'
    const range = type === 'day_unpaid' ? [0, 0] : type === 'day_present' ? [0, OPS_MAX] : [1, OPS_MAX]
    if (raw.length > range[1]) errors.push(type === 'day_unpaid' ? 'An unpaid day takes no punch times.' : 'At most ' + OPS_MAX + ' punches can be given.')
    else if (raw.length < range[0]) errors.push(type === 'fix_time' ? 'Pick the punch to fix and give its right time.' : 'Give the time of the missing punch.')
    raw.slice(0, OPS_MAX).forEach((x, i) => {
      const who = 'Punch ' + (i + 1) + ': '
      if (!x || typeof x !== 'object') {
        errors.push(who + 'not valid.')
        return
      }
      const time = typeof x.time === 'string' ? x.time.trim() : ''
      const pt = x.punchType
      if (pt !== 'in' && pt !== 'out') {
        errors.push(who + 'choose IN or OUT.')
        return
      }
      if (!timeOk(time)) {
        errors.push(who + 'give the time as HH:MM (24-hour).')
        return
      }
      let from = ''
      if (want === 'replace') {
        from = typeof x.from === 'string' ? x.from.trim() : ''
        if (!timeOk(from)) {
          errors.push(who + 'pick which punch is wrong.')
          return
        }
        if (from === time) {
          errors.push(who + 'the right time is the same as the recorded one.')
          return
        }
      }
      ops.push({ action: want, from, time, punchType: pt })
    })
    if (ops.length === 2 && !errors.length) {
      if (ops[0].punchType === ops[1].punchType) errors.push('Give one IN and one OUT, not two of the same kind.')
      else if (type !== 'fix_time') {
        const i = ops[0].punchType === 'in' ? ops[0] : ops[1],
          u = ops[0].punchType === 'in' ? ops[1] : ops[0]
        if (minOf(u.time) <= minOf(i.time)) errors.push('The OUT time must be after the IN time.')
      }
    }
  }
  if (errors.length) return { ok: false, errors }
  return { ok: true, errors: [], value: { type: type as CorrType, dayStatus: DAY_STATUS_OF[type as CorrType], ops, reason } }
}
const editOf = (d: Rec) => ({ type: d.type, ops: d.ops, dayStatus: d.dayStatus, reason: d.reason, status: d.status, by: d.by, byName: String(d.byName || '').slice(0, 60), at: d.at })

/** hcorrBuild: the document for creating or changing a correction. */
export function build(emp: unknown, date: string, input: CorrInput | null, by: string, byName: string, at: number, prev?: Rec | null, opts: { today?: string; codes?: readonly string[] } = {}): { id: string; data: Omit<Correction, '_id'>; mode: 'create' | 'update' } | { error: string; errors?: string[] } {
  const e: Rec = (emp as Rec) || {}
  const eid = e._id || e.id
  if (!eid) return { error: 'Pick a person.' }
  if (!String(e.k40UserId == null ? '' : e.k40UserId).trim()) return { error: (e.name || 'This person') + ' is not tracked by the clock (no K40 id), so there is no attendance to correct.' }
  if (!isDay(date)) return { error: 'That is not a day.' }
  if (opts.today && date > opts.today) return { error: 'That day has not happened yet.' }
  if (!can(by, opts.codes)) return { error: 'Only Afnan, Ammar and Mustafa can correct attendance.' }
  const v = validate(input)
  if (!v.ok) return { error: v.errors[0], errors: v.errors }
  const data: Omit<Correction, '_id'> = { employeeId: eid, employeeName: String(e.name || '').slice(0, 80), date, type: v.value.type, ops: v.value.ops, dayStatus: v.value.dayStatus, reason: v.value.reason, status: 'active', by: String(by || ''), byName: String(byName || '').slice(0, 60), at: Number(at) || 0, edits: [] }
  if (prev) {
    const old = Array.isArray(prev.edits) ? prev.edits : []
    if (old.length >= EDITS_MAX) return { error: 'This day has been changed too many times. Ask an owner.' }
    if (prev.employeeId !== eid || prev.date !== date) return { error: 'That correction belongs to another person or day.' }
    data.edits = old.concat([editOf(prev)])
  }
  return { id: corrId(eid, date), data, mode: prev ? 'update' : 'create' }
}

/** hcorrVoidBuild */
export function voidBuild(prev: Rec | null, reason: unknown, by: string, byName: string, at: number, codes: readonly string[] = []): { id: string; data: Rec; mode: 'update' } | { error: string } {
  if (!prev || !prev.employeeId || !isDay(prev.date)) return { error: 'There is nothing to void.' }
  if (!can(by, codes)) return { error: 'Only Afnan, Ammar and Mustafa can void a correction.' }
  if (prev.status === 'void') return { error: 'That correction is already void.' }
  const r = typeof reason === 'string' ? reason.replace(/\s+/g, ' ').trim() : ''
  if (r.length < REASON_MIN) return { error: 'Write why it is voided (at least ' + REASON_MIN + ' characters).' }
  if (r.length > REASON_MAX) return { error: 'The reason can be at most ' + REASON_MAX + ' characters.' }
  const old = Array.isArray(prev.edits) ? prev.edits : []
  if (old.length >= EDITS_MAX) return { error: 'This day has been changed too many times. Ask an owner.' }
  const data: Rec = { ...prev, status: 'void', reason: r, by: String(by || ''), byName: String(byName || '').slice(0, 60), at: Number(at) || 0, edits: old.concat([editOf(prev)]) }
  delete data._id
  return { id: corrId(prev.employeeId, prev.date), data, mode: 'update' }
}

export interface DayFlags {
  present: boolean
  unpaid: boolean
  noJudge: boolean
  type: string
  corrId: string
}
export interface MergeResult {
  punches: PunchMap | PunchRec[] | undefined | null
  flags: DayFlags | null
  corrected: boolean
  added: Array<{ i: number; time: string; type: string }>
  hidden: Array<{ i: number; time: string; type: string }>
  skipped: Array<{ i: number; why: string }>
}
/** hcorrMerge: one person's day. With no ACTIVE correction the answer's `punches` is the INPUT ITSELF (nothing copied). */
export function merge(emp: unknown, date: string, punches: PunchMap | PunchRec[] | undefined | null, corr: Rec | null | undefined): MergeResult {
  const res: MergeResult = { punches, flags: null, corrected: false, added: [], hidden: [], skipped: [] }
  if (!corr || typeof corr !== 'object' || corr.status !== 'active') return res
  const e: Rec = (emp as Rec) || {}
  const id = e._id || e.id
  if (!id || corr.employeeId !== id || corr.date !== date || (TYPES as readonly unknown[]).indexOf(corr.type) < 0) return res
  const isArr = Array.isArray(punches)
  const live: Array<{ k: string | number; p: PunchRec; hide: boolean }> = []
  if (isArr) (punches as PunchRec[]).forEach((p, i) => live.push({ k: i, p, hide: false }))
  else if (punches && typeof punches === 'object') Object.keys(punches).forEach((k) => live.push({ k, p: (punches as PunchMap)[k], hide: false }))
  const ops: Rec[] = Array.isArray(corr.ops) ? corr.ops : []
  const cid = corrId(id, date)
  const added: PunchRec[] = []
  ops.slice(0, OPS_MAX).forEach((op, i) => {
    if (!op || typeof op !== 'object' || !timeOk(op.time)) {
      res.skipped.push({ i, why: 'bad-time' })
      return
    }
    const pt = op.punchType === 'out' ? 'out' : 'in'
    let was = ''
    if (op.action === 'replace') {
      const hit = live.find((x) => !x.hide && clockOf(x.p) === op.from)
      if (hit) {
        hit.hide = true
        was = op.from
        res.hidden.push({ i, time: op.from, type: typeOf(hit.p) })
      }
    }
    if (live.some((x) => !x.hide && clockOf(x.p) === op.time && typeOf(x.p) === pt) || added.some((a) => a.time === op.time && a.type === pt)) {
      res.skipped.push({ i, why: 'duplicate' })
      return
    }
    const p: PunchRec = { time: op.time, type: pt, date, timestamp: date + ' ' + op.time + ':00', synced: false, corrected: true, corrId: cid }
    if (was) p.was = was
    added.push(p)
    res.added.push({ i, time: op.time, type: pt })
  })
  const changed = added.length > 0 || live.some((x) => x.hide)
  if (changed) {
    const kept = live.filter((x) => !x.hide)
    if (isArr) res.punches = kept.map((x) => x.p).concat(added)
    else {
      const m: PunchMap = {}
      kept.forEach((x) => {
        m[x.k as string] = x.p
      })
      added.forEach((p, i) => {
        m['corr_' + cid + '_' + i] = p
      })
      res.punches = m
    }
    res.corrected = true
  }
  const ds = corr.dayStatus === 'present' || corr.dayStatus === 'unpaid' ? corr.dayStatus : 'none'
  if (ds !== 'none') {
    res.flags = { present: ds === 'present', unpaid: ds === 'unpaid', noJudge: ds === 'present' && ops.length === 0, type: corr.type, corrId: cid }
    res.corrected = true
  }
  return res
}

// the days that have a key in a corrections map ('<empId>|<date>'), kept per map object and rebuilt when its number of keys changes (a map is built fresh on every load)
const corrDayIdx = new WeakMap<object, { n: number; days: Set<string> }>()
function daysWithCorrection(corrMap: Record<string, Rec>): Set<string> {
  const keys = Object.keys(corrMap)
  const hit = corrDayIdx.get(corrMap)
  if (hit && hit.n === keys.length) return hit.days
  const days = new Set<string>()
  for (const k of keys) days.add(k.slice(k.lastIndexOf('|') + 1))
  corrDayIdx.set(corrMap, { n: keys.length, days })
  return days
}
/** hcorrApplyDay: the whole day for every reader. `corrMap` = map(rows), `emps` = the employees. Returns {data, flags}; data is `dayData` ITSELF when nothing changed. */
export function applyDay(dayData: Rec | null, date: string, corrMap: Record<string, Rec> | null, emps: Rec[] | null): { data: Rec | null; flags: Record<string, DayFlags> } {
  const out: { data: Rec | null; flags: Record<string, DayFlags> } = { data: dayData, flags: {} }
  if (!corrMap || !emps) return out
  // a day nobody has a correction for is the common case, and the walk below builds a key for every person: skip it when no key of the map ends in this day
  if (typeof date === 'string' && date.indexOf('|') < 0 && !daysWithCorrection(corrMap).has(date)) return out
  for (const e of emps) {
    if (!e) continue
    const c = corrMap[(e._id || e.id) + '|' + date]
    if (!c || c.status !== 'active') continue
    const k40 = String(e.k40UserId == null ? '' : e.k40UserId).trim()
    if (!k40) continue
    const raw = dayData && dayData[k40]
    const m = merge(e, date, raw, c)
    if (m.punches !== raw) {
      if (out.data === dayData) out.data = Object.assign({}, dayData || {})
      out.data![k40] = m.punches
    }
    if (m.flags) out.flags[k40] = m.flags
  }
  return out
}
/** hcorrMap: rows -> {'<empId>|<date>': row} */
export function map(rows: Rec[]): Record<string, Rec> {
  const m: Record<string, Rec> = {}
  ;(rows || []).forEach((r) => {
    if (r && r.employeeId && isDay(r.date) && (TYPES as readonly unknown[]).indexOf(r.type) >= 0) m[r.employeeId + '|' + r.date] = r
  })
  return m
}

// ---- the payslip guard (hcorrSlipState / hcorrSlipText) ----
function slipSpan(sl: Rec | null): { start: string; end: string } | null {
  if (!sl) return null
  if (isDay(sl.periodStart) && isDay(sl.periodEnd) && sl.periodEnd >= sl.periodStart) return { start: sl.periodStart, end: sl.periodEnd }
  if (/^\d{4}-\d{2}$/.test(String(sl.month || ''))) {
    const y = +sl.month.slice(0, 4),
      m = +sl.month.slice(5, 7)
    return { start: sl.month + '-01', end: sl.month + '-' + String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0') }
  }
  return null
}
export interface SlipState {
  state: 'none' | 'paid' | 'approved'
  slip: Rec | null
  span: { start: string; end: string } | null
}
/** hcorrSlipState: 'paid' blocks a correction, 'approved' needs an explicit confirm, a draft does not count. */
export function slipState(empId: string, date: string, slips: Rec[]): SlipState {
  const out: SlipState = { state: 'none', slip: null, span: null }
  ;(Array.isArray(slips) ? slips : []).forEach((sl) => {
    if (!sl || sl.employeeId !== empId) return
    const sp = slipSpan(sl)
    if (!sp || date < sp.start || date > sp.end) return
    if (sl.status === 'paid') {
      out.state = 'paid'
      out.slip = sl
      out.span = sp
    } else if (sl.status === 'approved' && out.state !== 'paid') {
      out.state = 'approved'
      out.slip = sl
      out.span = sp
    }
  })
  return out
}
/** hcorrSlipText */
export function slipText(g: SlipState): string {
  if (!g || g.state === 'none') return ''
  const w = g.span ? g.span.start + ' to ' + g.span.end : ''
  return g.state === 'paid' ? 'This day is inside a PAID payslip (' + w + '). A paid payslip is final, so the day cannot be corrected.' : 'This day is inside an APPROVED payslip (' + w + ') that is not paid yet. A correction does not change that payslip: it keeps its old figures until it is recalculated and approved again.'
}
