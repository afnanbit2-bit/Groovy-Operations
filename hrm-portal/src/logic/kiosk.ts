// Kiosk requests (mock: portal-mock/screens-f.js). A supervisor logs a request for a worker who has no phone and no GRVY Ops login, or
// the worker taps it in at the kiosk and the supervisor confirms. NEW collection `kiosk_requests` (owner and managers P4+ only);
// document shape and rules: rules/kiosk_requests.rules.txt (PROPOSED, not published).
import { isDay, clean, LEAVE_TYPES } from './leave'
import * as S from './shifts'

export const KIOSK_TYPES = ['Leave', 'Advance', 'Attendance correction', 'Shift change', 'Document (salary slip copy)', 'Other'] as const
export type KioskType = (typeof KIOSK_TYPES)[number]
export const KIOSK_STATUSES = ['Open', 'In progress', 'Done'] as const
export type KioskStatus = (typeof KIOSK_STATUSES)[number]
export const KIOSK_SENT_TO = ['HR', 'Accounts'] as const
export const KIOSK_VIA = ['supervisor', 'kiosk'] as const
/** The shifts a kiosk "Shift change" can ask for: the shift templates the policy holds right now ("Stitching, 9:00 am to 6:00 pm"), never a fixed list. Cleaning is not offered (as for shift requests). */
export function kioskShiftOptions(templates: Record<string, { start: string; end: string }> = S.shiftPolicy({}).templates): string[] {
  return S.TEMPLATE_ORDER.filter((k) => k !== 'cleaning' && templates[k]).map((k) => `${S.TEMPLATE_LABELS[k]}, ${S.time12(templates[k].start)} to ${S.time12(templates[k].end)}`)
}
/** The leave types the kiosk offers: the leave module's own list, capitalised as the supervisor form shows them. */
export const KIOSK_LEAVE_TYPES: string[] = LEAVE_TYPES.map((t) => t.charAt(0).toUpperCase() + t.slice(1))
export const KIOSK_DENY = 'Kiosk requests are for the owners and for managers at grade P4 and above.'
export const DETAIL_MAX = 300
/** How long the station waits without a touch before it goes back to the home step. */
export const KIOSK_IDLE_MS = 25000

export interface KioskDetail {
  label: string
  value: string
}
export interface KioskHistory {
  at: number
  by: string
  byName: string
  action: string
}
export interface KioskRequest {
  _id?: string
  employeeId: string
  employeeName: string
  machineId: string
  department: string
  type: KioskType
  details: KioskDetail[]
  loggedBy: string
  loggedByName: string
  via: 'supervisor' | 'kiosk'
  sentTo: 'HR' | 'Accounts'
  status: KioskStatus
  createdAt: number
  seenAt: number
  doneAt: number
  rev: number
  history: KioskHistory[]
}

/** Who may see the screen. Display only; the rules are the fence (grade P4+ for a manager is checked there by the empId claim). */
export function kioskAllowed(role: string, grade: number | null): boolean {
  return role === 'owner' || (role === 'manager' && grade != null && grade >= 4)
}
export const defaultTo = (type: string): 'HR' | 'Accounts' => (type === 'Advance' ? 'Accounts' : 'HR')
/** The 4-digit machine ID shown on the kiosk (zero padded, last four digits). */
export const mid4 = (k40: string) => ('0000' + String(k40 || '')).slice(-4)
export const KIOSK_AMBIGUOUS = 'This ID matches more than one person, so the kiosk cannot tell who you are. Ask your supervisor to log the request for you.'
/** The short reference the kiosk shows after sending. */
export const kioskRef = (id: string) => 'KR-' + id.replace(/[^A-Za-z0-9]/g, '').slice(-5).toUpperCase()

/** The labelled fields each request type needs (mock dynFields). */
export type KioskField = { label: string; kind: 'date' | 'time' | 'text' | 'number' | 'select'; options?: string[] }
export const detailFields = (shifts: string[] = kioskShiftOptions()): Record<KioskType, KioskField[]> => ({
  Leave: [{ label: 'From', kind: 'date' }, { label: 'To', kind: 'date' }, { label: 'Leave type', kind: 'select', options: KIOSK_LEAVE_TYPES }, { label: 'Reason', kind: 'text' }],
  Advance: [{ label: 'Amount (PKR)', kind: 'number' }, { label: 'Reason', kind: 'text' }],
  'Attendance correction': [{ label: 'Date', kind: 'date' }, { label: 'Punch time', kind: 'time' }, { label: 'Reason', kind: 'text' }],
  'Shift change': [{ label: 'From date', kind: 'date' }, { label: 'New shift', kind: 'select', options: shifts }, { label: 'Reason', kind: 'text' }],
  'Document (salary slip copy)': [{ label: 'Month', kind: 'text' }, { label: 'Copies', kind: 'select', options: ['1', '2', '3'] }],
  Other: [{ label: 'Details', kind: 'text' }],
})

export interface KioskInput {
  worker: { id: string; name: string; machineId: string; department: string } | null
  type: string
  sentTo?: string
  values: Record<string, string>
  confirmedInPerson: boolean
  via: 'supervisor' | 'kiosk'
}
export function buildKioskRequest(input: KioskInput, by: string, byName: string, at: number, shifts?: string[]): { data: Omit<KioskRequest, '_id'> } | { error: string } {
  if (!input.worker) return { error: 'Pick the worker.' }
  if ((KIOSK_TYPES as readonly string[]).indexOf(input.type) < 0) return { error: 'Pick the request type.' }
  const type = input.type as KioskType
  const details: KioskDetail[] = []
  for (const f of detailFields(shifts)[type]) {
    const v = clean(input.values[f.label])
    if (!v) return { error: 'Fill in every detail for this request type.' }
    if (v.length > DETAIL_MAX) return { error: `${f.label} can be at most ${DETAIL_MAX} characters.` }
    if (f.kind === 'date' && !isDay(v)) return { error: `${f.label} must be a real date.` }
    if (f.kind === 'time' && !(input.via === 'kiosk' && v === 'Not given') && !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v)) return { error: `${f.label} must be a time.` }
    if (f.kind === 'number' && !(Number(v) > 0 && Math.floor(Number(v)) === Number(v))) return { error: `${f.label} must be a whole number above zero.` }
    if (f.kind === 'select' && !f.options!.includes(v)) return { error: `Pick ${f.label}.` }
    details.push({ label: f.label.replace(' (PKR)', ''), value: f.kind === 'number' ? 'PKR ' + Number(v).toLocaleString('en-PK') : v })
  }
  const lv = details.find((d) => d.label === 'From'), lt = details.find((d) => d.label === 'To')
  if (lv && lt && lt.value < lv.value) return { error: 'The last day cannot be before the first day.' }
  if (input.via === 'supervisor' && !input.confirmedInPerson) return { error: 'Tick the box once the worker has confirmed in person.' }
  const sentTo = input.sentTo && (KIOSK_SENT_TO as readonly string[]).includes(input.sentTo) ? (input.sentTo as 'HR' | 'Accounts') : defaultTo(type)
  return {
    data: {
      employeeId: input.worker.id, employeeName: input.worker.name.slice(0, 80), machineId: mid4(input.worker.machineId), department: input.worker.department.slice(0, 60), type, details,
      loggedBy: by, loggedByName: byName.slice(0, 60), via: input.via, sentTo, status: 'Open', createdAt: at, seenAt: 0, doneAt: 0, rev: 1,
      history: [{ at, by, byName: byName.slice(0, 60), action: input.via === 'kiosk' ? 'Logged at the kiosk' : 'Logged by supervisor' }],
    },
  }
}

/** Open -> In progress | Done; In progress -> Done | Open; Done -> Open (reopen). */
export const KIOSK_NEXT: Record<KioskStatus, KioskStatus[]> = { Open: ['In progress', 'Done'], 'In progress': ['Done', 'Open'], Done: ['Open'] }

export function moveKiosk(prev: KioskRequest, to: string, by: string, byName: string, at: number): { data: Omit<KioskRequest, '_id'> } | { error: string } {
  if ((KIOSK_STATUSES as readonly string[]).indexOf(to) < 0) return { error: 'Unknown status.' }
  const t = to as KioskStatus
  if (!KIOSK_NEXT[prev.status]?.includes(t)) return { error: `A request that is ${prev.status} cannot move to ${t}.` }
  const data = { ...prev, status: t, rev: prev.rev + 1 }
  if (t === 'Open') {
    data.seenAt = 0
    data.doneAt = 0
  }
  if (t === 'In progress') {
    data.seenAt = prev.seenAt || at
    data.doneAt = 0
  }
  if (t === 'Done') {
    data.seenAt = prev.seenAt || at
    data.doneAt = at
  }
  data.history = prev.history.concat([{ at, by, byName: byName.slice(0, 60), action: t === 'Open' && prev.status === 'Done' ? 'Reopened' : `Moved to ${t}` }])
  delete (data as { _id?: string })._id
  return { data }
}

/** The kiosk station: the worker types their 4-digit ID; the match is against workers who have NO login (no username). */
export function lookupByMachineId<T extends { machineId: string }>(people: T[], id: string): { worker: T } | { error: string } | null {
  const v = clean(id)
  if (!/^\d{4}$/.test(v)) return null
  const hits = people.filter((p) => mid4(p.machineId) === v)
  if (!hits.length) return null
  // machine ids longer than 4 digits share their last four: two people behind one ID is refused, never settled by taking the first
  return hits.length > 1 ? { error: KIOSK_AMBIGUOUS } : { worker: hits[0] }
}
/** The one person behind a 4-digit ID, or null when there is none or more than one. */
export function findByMachineId<T extends { machineId: string }>(people: T[], id: string): T | null {
  const r = lookupByMachineId(people, id)
  return r && 'worker' in r ? r.worker : null
}

/** Station finish: the request the kiosk logs. */
export function stationDetails(act: 'leave' | 'adv' | 'fix' | 'slip', v: Record<string, string>): { type: KioskType; values: Record<string, string>; sentTo: 'HR' | 'Accounts' } {
  if (act === 'leave') return { type: 'Leave', values: { From: v.from, To: v.to, 'Leave type': v.ltype || '', Reason: v.why }, sentTo: 'HR' }
  if (act === 'adv') return { type: 'Advance', values: { 'Amount (PKR)': String(v.amt || '').replace(/\D/g, ''), Reason: 'Asked at the kiosk' }, sentTo: 'Accounts' }
  if (act === 'fix') return { type: 'Attendance correction', values: { Date: v.day, 'Punch time': 'Not given', Reason: v.what }, sentTo: 'HR' }
  return { type: 'Document (salary slip copy)', values: { Month: v.mon, Copies: '1' }, sentTo: 'HR' }
}

const SLIP_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** The months a worker can ask a salary-slip copy for at the station: the three whole months before the one `today` (YYYY-MM-DD, Karachi) falls in, newest first, e.g. "Nov 2026". */
export function kioskSlipMonths(today: string, n = 3): string[] {
  let y = Number(today.slice(0, 4))
  let m = Number(today.slice(5, 7)) - 1
  const out: string[] = []
  for (let i = 0; i < n; i++) {
    m -= 1
    if (m < 0) { m = 11; y -= 1 }
    out.push(SLIP_MONTHS[m] + ' ' + y)
  }
  return out
}
