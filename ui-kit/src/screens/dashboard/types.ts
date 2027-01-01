// The model of the Dashboard screen: the response of netlify/functions/dash-summary.js (docs/claude/dashboard-scope.md).
// Every block is optional, because the function builds each template from its own allow-list. `ext` holds the extra cards: the function fills the
// ones the app already calculates (attendance14, late14, stock, requestItems) and lists the rest under ext.unavailable with a reason; a key that is
// missing draws "Not available yet". The dev fixtures fill all of them.

export type Count = { count?: number; truncated?: boolean; unavailable?: boolean }
export type Unavail = { unavailable?: boolean; why?: string }
export type Person = { id: string; name: string; department: string; designation: string; state: 'in' | 'out' | 'notIn'; firstIn?: string; lastPunch?: string; late?: boolean }
export type Announcement = { id: string; title: string; body: string; important?: boolean; pinned?: boolean; createdAt?: number; expiresOn?: string }
export type Tone = 'ok' | 'bad' | 'wait' | 'none'

export type Ext = {
  attendance14?: { d: string; in: number; exp: number }[]
  late14?: { d: string; total: number; split?: Record<string, number> }[]
  ordersDue?: { d: string; n: number; late?: boolean }[]
  qcRate?: { target: number; today: number; waiting: number; points: { d: string; rate: number }[] }
  defects?: { t: string; n: number }[]
  qcLots?: { id: string; style: string; qty: number; wait: string }[]
  cutting?: { today: { cut: number; plan: number }; week: { d: string; plan: number; cut: number }[]; lots: { id: string; style: string; done: number; plan: number; state: string }[] }
  dispatch?: { orders: number; byCourier: { c: string; sent: number; wait: number; late: number }[] }
  courierPerf?: { c: string; del: number; ret: number }[]
  lateOrders?: { o: string; c: string; due: string; st: string; why: string; tone: Tone }[]
  lateByDue?: { d: string; n: number; late?: boolean }[]
  holdsByReason?: { r: string; n: number }[]
  stock?: { n: string; left: number; of: number; u: string; tone: Tone }[]
  flow?: { d: string; inn: number; out: number }[]
  bstock?: { pieces: number; styles: number; relist: number }
  ads?: { w: string; spend: number; rev: number }[]
  paidPr?: { h: string; st: string; tone: Tone }[]
  creators?: { s: string; n: number }[]
  cards?: { id: string; t: string; due: string; tone: Tone; col: number }[]
  dueWeek?: { d: string; n: number; note: string }[]
  work?: { l: string; done: number; of: number }[]
  leave?: { l: string; left: number; of: number }[]
  tasks?: { k: string; l: string; done: boolean }[]
  onLeave?: { name: string; dept: string; back: string }[]
  requestItems?: { id: string; type: 'leave' | 'attendance' | 'shift' | 'advance' | 'loan' | 'loanRequest' | 'hiring'; who: string; dept: string; text: string; when: string; approver?: string; approve?: { loanId: string; amount: number; version: string } }[]
  /** Cards the response says it cannot fill, by ext key, with the reason (docs/claude/dashboard-scope.md): they draw "Not available yet" and the reason. */
  unavailable?: Record<string, string>
  myRequests?: { title: string; state: 'waiting' | 'approved' | 'declined'; steps: { l: string; s: 'done' | 'now' | 'todo'; who?: string }[] }[]
  shift?: { start: string; end: string; punches: { t: string; k: 'in' | 'out'; m: number }[]; nowM: number }
}

export type DashModel = {
  scope: { kind: string; template: string; department?: string; tier?: string; lookOnly?: boolean }
  generatedAt: string
  me?: { id: string; name: string; department: string; designation: string }
  attendance?: Unavail & { day?: string; total?: number; in?: number; out?: number; notIn?: number; late?: number; lateUnavailable?: boolean; people?: Person[]; mine?: { state: string; firstIn?: string; lastPunch?: string } }
  requests?: Unavail & { attendance?: Count; shift?: Count; leave?: Count }
  announcements?: Announcement[]
  hiring?: Unavail & { open?: number; openings?: { id: string; title: string; dept: string; vacancies: number }[] }
  tiles?: {
    orderHolds?: Unavail & { count?: number; latest?: { order: string; reason: string; expectedDate: string }[] }
    ordersLate?: Unavail
    poStages?: Unavail & Partial<Record<'cutting' | 'embellishments' | 'embellishmentQc' | 'bundling' | 'stitching' | 'washing' | 'finalQc', number>>
    qc?: Unavail
    courier?: Unavail & { date?: string; dispatched?: number; returnRatePct?: number; missedDate?: string; missed?: boolean }
  }
  loans?: Unavail & { advances?: Count; loans?: Count; loanRequests?: Count }
  payroll?: Unavail
  ext?: Ext
}

// What a button asks the legacy page to do. This phase wires none of it: the page that mounts the screen decides what each one means.
export type DashAction =
  | { kind: 'review'; what: string }
  | { kind: 'approve' | 'decline'; id: string; type: string }
  | { kind: 'open'; page: string }
  | { kind: 'tick'; id: string; done: boolean }
  | { kind: 'move'; id: string }
