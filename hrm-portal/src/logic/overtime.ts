// The overtime approval list: a port of js/hrm-overtime.js (hovtStatusText, hovtRows, hovtRowState). Parity: tests/overtime.parity.test.ts.
// What counts as overtime (30 min, from the shift end, 15 min rounding, never for piece pay or P3 and above) is logic/shifts.ts computeOt.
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
