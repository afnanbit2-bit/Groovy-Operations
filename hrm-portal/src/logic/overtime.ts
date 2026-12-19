// The overtime approval list: a port of js/hrm-overtime.js (hovtStatusText, hovtRows, hovtRowState). Parity: tests/overtime.parity.test.ts.
// What counts as overtime (30 min, from the shift end, 15 min rounding, never for piece pay or P4 and above) is logic/shifts.ts computeOt.
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as S from './shifts'
type Rec = Record<string, any>

export const KIND_TEXT: Record<string, string> = { weekday: '', sunday: 'Sunday work', holiday: 'Holiday work' }

/** hovtStatusText: what the screen says about overtime being on or off. */
export function statusText(pol: S.NormPolicy): string {
  const o = pol.ot
  if (!o.active) return 'Overtime is OFF. Nobody earns it and payslips are exactly as before.'
  if (!o.from) return 'Overtime is switched on but has no start date, so none is paid. Set "Overtime Starts On".'
  if (!pol.active) return 'Overtime is switched on, but department shift templates are off, so none is paid. Switch "Shift Templates Active" on.'
  return 'Overtime is ON for days from ' + o.from + '. No overtime is paid until it is approved: every day with overtime waits for approval.'
}
/** DECIDED (Ammar, 18 Dec 2026): overtime counts from minute 31 after the shift end; the first 30 minutes are unpaid. In the engine that is otCountFrom = 'afterThreshold'.
 *  The ported engine's own default (no stored value) is 'shiftEnd' and stays so, byte for byte with js/hrm-shifts.js: the decided value is a POLICY value an owner stores
 *  (hrm_policies/main.otCountFrom). Until it is stored this screen says so instead of hiding the difference. Nothing here changes how a minute is counted. */
export const OT_COUNT_FROM_DECIDED = 'afterThreshold' as const
export interface CountFromNote {
  matches: boolean
  /** what the engine uses now */
  effective: string
  /** 'not set' when the policy document has no usable value (the engine default applies) */
  stored: string
  text: string
}
export function countFromNote(pol: S.NormPolicy, raw: Rec | null | undefined): CountFromNote {
  const eff = pol.ot.countFrom
  const rv = raw ? raw.otCountFrom : undefined
  const stored = rv === undefined || rv === null || rv === '' ? 'not set' : String(rv)
  const t = pol.ot.thresholdMinutes
  if (eff === OT_COUNT_FROM_DECIDED)
    return { matches: true, effective: eff, stored, text: `Overtime is counted from minute ${t + 1} after the shift end (the first ${t} minutes are not paid), as Ammar decided on 18 Dec 2026. A 7:45 pm exit on a 7:00 pm shift counts 15 minutes.` }
  const why = stored === 'not set' ? `"Count Overtime From" is not set, so the built-in default "shiftEnd" applies` : `"Count Overtime From" is stored as "${stored}"`
  return {
    matches: false, effective: eff, stored,
    text: `Decided rule (Ammar, 18 Dec 2026): overtime counts from minute ${t + 1} after the shift end, and the first ${t} minutes are not paid. This payroll counts it from the shift end instead: ${why}, so once the threshold is passed the first ${t} minutes are counted too (a 7:45 pm exit on a 7:00 pm shift counts 45 minutes, not 15). An owner switches it in Policy Engine, Overtime, by setting "Count Overtime From" to "Only after the threshold". Until then the approver can lower the approved minutes.`,
  }
}
export interface OtRow {
  e: Rec
  x: S.OtTallyDay
  ap: Rec | null
}
/** hovtRows: one row per overtime day of each person, newest day first. */
export function rows(byEmp: Record<string, { otDays?: S.OtTallyDay[] }>, employees: Rec[], approvals: Record<string, Rec> | null): OtRow[] {
  const out: OtRow[] = []
  ;(employees || []).forEach((e) => {
    const t = byEmp && byEmp[e._id]
    if (!t || !Array.isArray(t.otDays)) return
    t.otDays.forEach((x) => out.push({ e, x, ap: (approvals && approvals[e._id + '|' + x.d]) || null }))
  })
  out.sort((a, b) => b.x.d.localeCompare(a.x.d) || String(a.e.name).localeCompare(String(b.e.name)))
  return out
}
/** hovtRowState */
export function rowState(r: OtRow): { key: 'rejected' | 'approved' | 'pending'; text: string } {
  const x = r.x,
    ap = r.ap
  if (ap && ap.status === 'rejected') return { key: 'rejected', text: 'Rejected by ' + (ap.byName || ap.by || '?') }
  if (ap && ap.status === 'approved') return { key: 'approved', text: 'Approved ' + S.otHM(Math.min(ap.approvedMinutes, x.m)) + ' by ' + (ap.byName || ap.by || '?') }
  return { key: 'pending', text: 'Waits for approval' }
}
