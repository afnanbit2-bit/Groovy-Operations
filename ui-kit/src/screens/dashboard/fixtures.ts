// DEV ONLY. Made-up people, numbers and requests for looking at the Dashboard screen without any live data.
// Imported only by ui-kit/dev/preview.tsx (the preview harness), never by src/entry.tsx, so it is not part of the /kit/ build
// (tests/kit-dashboard.test.js and the browser run check the built files for these names).
// The shapes follow the dash-summary response; `ext` holds the planned extra tiles (see types.ts), which the real function does not send yet.
import type { Count, DashModel, Ext, Person, Tone } from './types'

export const NOW = '2026-12-26T10:20:00.000Z'   // 15:20 in Karachi, a Saturday
type Row = [name: string, designation: string, state: Person['state'], first: string, last: string, late?: boolean]
const ROSTERS: Record<string, Row[]> = {
  Cutting: [['Hamid Demo', 'Team lead', 'in', '08:30', '08:30'], ['Rizwan Demo', 'Master cutter', 'in', '08:44', '08:44'], ['Talal Demo', 'Cutter', 'in', '09:17', '09:17', true], ['Nabeel Demo', 'Loader', 'in', '08:55', '08:55'], ['Owais Demo', 'Loader', 'notIn', '', '']],
  Stitching: [['Faizan Demo', 'Stitching lead', 'in', '08:40', '08:40'], ['Adeel Demo', 'Stitcher', 'in', '09:12', '09:12', true], ['Moiz Demo', 'Stitcher', 'in', '08:52', '08:52'], ['Sohail Demo', 'Stitcher', 'notIn', '', '']],
  Printing: [['Shan Demo', 'Print operator', 'in', '08:50', '08:50'], ['Zeeshan Demo', 'Print operator', 'in', '08:57', '08:57']],
  QC: [['Anila Demo', 'QC head', 'in', '08:41', '08:41'], ['Bushra Demo', 'QC operator', 'in', '08:52', '08:52'], ['Fatima Demo', 'Final packing', 'in', '08:55', '08:55'], ['Gulnaz Demo', 'Final packing', 'in', '08:58', '08:58'], ['Hania Demo', 'QC operator', 'in', '09:24', '09:24', true], ['Irum Demo', 'QC operator', 'notIn', '', ''], ['Javeria Demo', 'QC operator', 'in', '08:49', '08:49']],
  Fulfilment: [['Kabir Demo', 'Team lead', 'in', '08:35', '08:35'], ['Luqman Demo', 'Fulfilment ops', 'in', '08:50', '08:50'], ['Mubeen Demo', 'Fulfilment ops', 'in', '08:47', '08:47'], ['Nadir Demo', 'Fulfilment ops', 'out', '08:59', '14:30']],
  Support: [['Omaima Demo', 'Team lead', 'in', '09:00', '09:00'], ['Palwasha Demo', 'CSR', 'in', '09:03', '09:03'], ['Qurat Demo', 'CSR', 'notIn', '', '']],
  Store: [['Rehman Demo', 'Store manager', 'in', '08:40', '08:40'], ['Sarmad Demo', 'Outdoor rider', 'in', '09:31', '09:31', true], ['Tehmina Demo', 'Rider', 'in', '08:58', '08:58']],
  'Sales, Marketing and Product': [['Uzma Demo', 'Marketing Ops', 'in', '09:10', '09:10'], ['Vaneeza Demo', 'Designer', 'in', '09:05', '09:05']],
  Facilities: [['Wasim Demo', 'Facilities', 'in', '08:20', '08:20'], ['Yawar Demo', 'Facilities', 'in', '08:25', '08:25'], ['Zahid Demo', 'Facilities', 'in', '08:31', '08:31'], ['Ayaz Demo', 'Facilities', 'in', '08:33', '08:33']],
  Management: [['Demo Owner One', 'Co-founder', 'in', '09:00', '09:00'], ['Demo Owner Two', 'Co-founder', 'in', '09:20', '09:20'], ['Demo Ops Manager', 'Operations Manager', 'in', '08:45', '08:45'], ['Demo Accountant', 'Accounts', 'notIn', '', '']],
}
const mk = (depts: string[]): Person[] => depts.flatMap((d) => ROSTERS[d].map((r, i) => ({ id: d.slice(0, 3).toUpperCase() + i, name: r[0], department: d, designation: r[1], state: r[2], firstIn: r[3], lastPunch: r[4], late: !!r[5] })))
const ALL = Object.keys(ROSTERS)
const att = (p: Person[]) => ({ day: '2026-12-26', total: p.length, in: p.filter((x) => x.state === 'in').length, out: p.filter((x) => x.state === 'out').length, notIn: p.filter((x) => x.state === 'notIn').length, late: p.filter((x) => x.late).length, people: p })
const c = (n: number): Count => ({ count: n })

const ANN = [
  { id: 'a1', title: 'Year-end timings', body: 'Shifts end at 17:00 on 31 Dec. Back to normal on 2 Jan.', important: true, createdAt: Date.parse(NOW) - 3 * 3600e3 },
  { id: 'a2', title: 'January payroll', body: 'Attendance locks on 30 Dec at 18:00. Please clear any waiting punches.', createdAt: Date.parse(NOW) - 28 * 3600e3 },
  { id: 'a3', title: 'Kiosk maintenance', body: 'Main gate kiosk is offline 14:00 to 14:30 on Monday.', createdAt: Date.parse(NOW) - 50 * 3600e3 },
]
const OPENINGS = [{ id: 'j1', title: 'QC operator', dept: 'QC', vacancies: 1 }, { id: 'j2', title: 'Stitching helper', dept: 'Stitching', vacancies: 2 }, { id: 'j3', title: 'Rider', dept: 'Store', vacancies: 1 }]

const d14 = (() => { const out: string[] = []; const d = new Date(Date.UTC(2026, 11, 26)); while (out.length < 14) { if (d.getUTCDay() !== 0) out.unshift(`${d.getUTCDate()} Dec`); d.setUTCDate(d.getUTCDate() - 1) } return out })()
const IN14 = [34, 35, 33, 36, 34, 35, 32, 36, 35, 34, 33, 35, 34, 33]
const LATE14 = [5, 6, 3, 5, 7, 4, 3, 6, 5, 8, 4, 5, 6, 4]
const RATE = [95.1, 95.8, 96.2, 95.4, 94.9, 95.7, 96.1, 96.4, 95.9, 96.8, 96.2, 95.6, 96.0, 96.4]
const T = (a: Tone) => a

const REQ_ITEMS: NonNullable<Ext['requestItems']> = [
  { id: 'r1', type: 'leave', who: 'Talal Demo', dept: 'Cutting', text: 'Two days, 29 and 30 Dec', when: '2h ago' },
  { id: 'r2', type: 'leave', who: 'Hania Demo', dept: 'QC', text: 'One day, 28 Dec', when: '3h ago' },
  { id: 'r3', type: 'attendance', who: 'Bushra Demo', dept: 'QC', text: 'Missed punch out on 24 Dec, left 18:05', when: '1h ago' },
  { id: 'r4', type: 'attendance', who: 'Luqman Demo', dept: 'Fulfilment', text: 'Kiosk was busy, in at 08:50 on 25 Dec', when: 'Yesterday' },
  { id: 'r5', type: 'shift', who: 'Javeria Demo', dept: 'QC', text: 'Swap to the early shift for January', when: '4h ago' },
  { id: 'r6', type: 'shift', who: 'Tehmina Demo', dept: 'Store', text: 'Late shift on delivery days', when: 'Yesterday' },
  { id: 'r7', type: 'advance', who: 'Adeel Demo', dept: 'Stitching', text: 'Advance request, repay over two months', when: 'Yesterday' },
  { id: 'r9', type: 'loan', who: 'Rahim Demo', dept: 'Stitching', text: 'Loan of PKR 60,000, 6 months', when: 'Yesterday', approve: { loanId: 'demo-loan-1', amount: 60000, version: 'pending|60000|6|10000|60000|0|1' } },
  { id: 'r10', type: 'loanRequest', who: 'Nida Demo', dept: 'Cutting', text: 'Loan request of PKR 25,000, 3 months', when: '2 days ago' },
  { id: 'r8', type: 'hiring', who: 'Anila Demo', dept: 'QC', text: 'One QC operator for the January rush', when: '2 days ago' },
]

const EXT_WIDE: Ext = {
  attendance14: d14.map((d, i) => ({ d, in: IN14[i], exp: 38 })),
  late14: d14.map((d, i) => ({ d, total: LATE14[i], split: { Cutting: 1, Stitching: 1, QC: 1, Store: 1, 'Other departments': Math.max(0, LATE14[i] - 4) } })),
  ordersDue: [{ d: 'Past due', n: 12, late: true }, { d: 'Today', n: 8 }, { d: 'Tomorrow', n: 9 }, { d: 'Mon', n: 6 }, { d: 'Tue', n: 4 }, { d: 'Wed', n: 3 }],
  qcRate: { target: 96, today: 96.4, waiting: 5, points: d14.map((d, i) => ({ d, rate: RATE[i] })) },
  onLeave: [{ name: 'Owais Demo', dept: 'Cutting', back: 'Back 29 Dec' }, { name: 'Irum Demo', dept: 'QC', back: 'Back 28 Dec' }, { name: 'Qurat Demo', dept: 'Support', back: 'Back 27 Dec' }],
  requestItems: REQ_ITEMS,
}

const wide = (template: 'owner' | 'ops', me: DashModel['me'], tier: string): DashModel => {
  const people = mk(template === 'ops' ? ALL.filter((d) => d !== 'Management') : ALL)
  return {
    scope: { kind: template === 'owner' ? 'all' : 'ops', template, department: me!.department, tier }, generatedAt: NOW, me,
    attendance: att(people), requests: { attendance: c(3), shift: c(2), leave: c(4) }, announcements: ANN,
    hiring: { open: OPENINGS.length, openings: OPENINGS },
    tiles: {
      orderHolds: { count: 7, latest: [{ order: '#100794', reason: 'Waiting stock', expectedDate: '2026-12-29' }, { order: '#100801', reason: 'Address or confirmation', expectedDate: '' }, { order: '#100815', reason: 'In production', expectedDate: '2026-12-30' }] },
      ordersLate: { unavailable: true, why: 'Needs the 45-day order and parcel window (about 16,800 reads); no cheap source yet' },
      poStages: { cutting: 8, embellishments: 7, embellishmentQc: 4, bundling: 5, stitching: 9, washing: 3, finalQc: 5 },
      qc: { unavailable: true, why: 'The app has no pass rate; the QC Live POs model scans pos, po_qc_recon and po_qc_lots' },
      courier: { date: '2026-12-25', dispatched: 187, returnRatePct: 6.4, missed: true, missedDate: '2026-12-26' },
    },
    loans: { advances: c(1), loans: c(1), loanRequests: c(1) },
    payroll: { unavailable: true },
    ext: template === 'owner' ? EXT_WIDE : { ...EXT_WIDE, requestItems: REQ_ITEMS.filter((r) => r.type !== 'hiring') },
  }
}

const team = (template: 'head' | 'lead', dept: string, me: DashModel['me'], ext: Ext): DashModel => ({
  scope: { kind: 'dept', template, department: dept, tier: template }, generatedAt: NOW, me,
  attendance: att(mk([dept])), requests: { attendance: c(1), shift: c(1), leave: c(2) }, announcements: ANN.slice(0, 2),
  ext: { onLeave: EXT_WIDE.onLeave!.filter((x) => x.dept === dept.split(',')[0] || x.dept === dept), requestItems: REQ_ITEMS.filter((r) => r.dept === dept.split(',')[0] && r.type !== 'hiring'), ...ext },
})

const self = (template: 'staff' | 'helper', me: DashModel['me'], ext: Ext, mine = { state: 'in', firstIn: '08:52', lastPunch: '13:41' }): DashModel => ({
  scope: { kind: 'self', template, department: me!.department, tier: template }, generatedAt: NOW, me,
  attendance: { day: '2026-12-26', mine }, requests: { attendance: c(0), shift: c(0), leave: c(1) }, announcements: ANN, ext,
})
const SHIFT = { start: '09:00', end: '18:00', punches: [{ t: '08:52', k: 'in' as const, m: 532 }, { t: '13:02', k: 'out' as const, m: 782 }, { t: '13:41', k: 'in' as const, m: 821 }], nowM: 920 }
const LEAVE = [{ l: 'Annual', left: 7, of: 10 }, { l: 'Casual', left: 5, of: 8 }, { l: 'Sick', left: 5, of: 6 }]

export const FIXTURES: Record<string, { label: string; model: DashModel }> = {
  owner: { label: 'Owner', model: wide('owner', { id: 'OWN1', name: 'Demo Owner One', department: 'Management', designation: 'Co-founder' }, 'cofounder') },
  ops: { label: 'Operations Manager', model: wide('ops', { id: 'OPS1', name: 'Demo Ops Manager', department: 'Management', designation: 'Operations Manager' }, 'om') },
  qc: { label: 'QC head', model: team('head', 'QC', { id: 'QC0', name: 'Anila Demo', department: 'QC', designation: 'QC head' }, {
    qcRate: EXT_WIDE.qcRate,
    defects: [{ t: 'Stitch skip', n: 18 }, { t: 'Print shift', n: 14 }, { t: 'Loose thread', n: 11 }, { t: 'Size off', n: 7 }, { t: 'Stain', n: 5 }, { t: 'Other', n: 3 }],
    qcLots: [{ id: 'L-2451-A', style: 'Boxy tee, black', qty: 120, wait: '2 days' }, { id: 'L-2449-C', style: 'Hoodie, sand', qty: 64, wait: '1 day' }, { id: 'L-2446-B', style: 'Cargo, olive', qty: 90, wait: '1 day' }, { id: 'L-2452-A', style: 'Boxy tee, white', qty: 140, wait: 'Today' }, { id: 'L-2453-D', style: 'Zip hoodie, grey', qty: 48, wait: 'Today' }],
  }) },
  cutting: { label: 'Team Lead, Cutting', model: team('lead', 'Cutting', { id: 'CUT0', name: 'Hamid Demo', department: 'Cutting', designation: 'Team Lead, Cutting' }, {
    cutting: { today: { cut: 412, plan: 400 }, week: [{ d: 'Mon', plan: 520, cut: 498 }, { d: 'Tue', plan: 520, cut: 536 }, { d: 'Wed', plan: 480, cut: 455 }, { d: 'Thu', plan: 560, cut: 571 }, { d: 'Fri', plan: 560, cut: 520 }, { d: 'Sat', plan: 400, cut: 412 }],
      lots: [{ id: 'L-2451-A', style: 'Boxy tee, black', done: 210, plan: 280, state: 'Cutting' }, { id: 'L-2449-C', style: 'Hoodie, sand', done: 64, plan: 64, state: 'Done' }, { id: 'L-2453-D', style: 'Zip hoodie, grey', done: 0, plan: 120, state: 'Fabric spread' }, { id: 'L-2455-A', style: 'Cargo, olive', done: 0, plan: 90, state: 'Waiting on fabric' }] },
  }) },
  fulfil: { label: 'Team Lead, Fulfilment', model: team('lead', 'Fulfilment', { id: 'FUL0', name: 'Kabir Demo', department: 'Fulfilment', designation: 'Team Lead, Fulfilment' }, {
    dispatch: { orders: 243, byCourier: [{ c: 'CourierA', sent: 96, wait: 22, late: 6 }, { c: 'CourierB', sent: 41, wait: 9, late: 4 }, { c: 'CourierC', sent: 18, wait: 5, late: 1 }, { c: 'CourierD', sent: 32, wait: 7, late: 2 }] },
    courierPerf: [{ c: 'CourierA', del: 91, ret: 6 }, { c: 'CourierB', del: 93, ret: 4 }, { c: 'CourierC', del: 86, ret: 11 }, { c: 'CourierD', del: 88, ret: 7 }],
    lateOrders: [{ o: '#100794', c: 'CourierA', due: '24 Dec', st: 'Not booked', why: 'Waiting stock', tone: T('wait') }, { o: '#100801', c: 'CourierB', due: '24 Dec', st: 'In transit', why: 'No reason given', tone: T('bad') }, { o: '#100815', c: 'CourierA', due: '25 Dec', st: 'Booked', why: 'In production', tone: T('wait') }, { o: '#100823', c: 'CourierD', due: '26 Dec', st: 'Picked up', why: 'No reason given', tone: T('bad') }],
  }) },
  support: { label: 'Team Lead, Support', model: team('lead', 'Support', { id: 'SUP0', name: 'Omaima Demo', department: 'Support', designation: 'Team Lead, Support' }, {
    lateByDue: [{ d: 'Past due', n: 12, late: true }, { d: 'Today', n: 9 }, { d: 'Tomorrow', n: 7 }, { d: 'Mon', n: 5 }, { d: 'Tue', n: 3 }],
    holdsByReason: [{ r: 'Waiting stock', n: 5 }, { r: 'In production', n: 4 }, { r: 'Address or confirmation', n: 4 }, { r: 'Other', n: 2 }],
  }) },
  store: { label: 'Store Manager', model: team('head', 'Store', { id: 'STO0', name: 'Rehman Demo', department: 'Store', designation: 'Store Manager' }, {
    stock: [{ n: 'Black jersey 220gsm', left: 0, of: 40, u: 'rolls', tone: 'bad' }, { n: 'Sand fleece', left: 3, of: 30, u: 'rolls', tone: 'wait' }, { n: 'Hoodie drawcords', left: 120, of: 800, u: 'pieces', tone: 'wait' }, { n: 'Poly mailers, large', left: 0, of: 2000, u: 'pieces', tone: 'bad' }, { n: 'Neck labels, woven', left: 260, of: 1500, u: 'pieces', tone: 'wait' }, { n: 'Zip, 20 inch', left: 410, of: 600, u: 'pieces', tone: 'ok' }],
    flow: [{ d: 'Mon', inn: 4, out: 9 }, { d: 'Tue', inn: 2, out: 11 }, { d: 'Wed', inn: 6, out: 8 }, { d: 'Thu', inn: 3, out: 12 }, { d: 'Fri', inn: 5, out: 10 }, { d: 'Sat', inn: 1, out: 7 }],
    bstock: { pieces: 38, styles: 6, relist: 5 },
  }) },
  sales: { label: 'Marketing Ops', model: team('lead', 'Sales, Marketing and Product', { id: 'SAL0', name: 'Uzma Demo', department: 'Sales, Marketing and Product', designation: 'Marketing Ops' }, {
    ads: [{ w: 'Nov 3', spend: 210, rev: 640 }, { w: 'Nov 10', spend: 240, rev: 720 }, { w: 'Nov 17', spend: 260, rev: 690 }, { w: 'Nov 24', spend: 380, rev: 1210 }, { w: 'Dec 1', spend: 300, rev: 880 }, { w: 'Dec 8', spend: 280, rev: 840 }, { w: 'Dec 15', spend: 330, rev: 1010 }, { w: 'Dec 22', spend: 310, rev: 950 }],
    paidPr: [{ h: '@creator.one', st: 'Waiting for approval', tone: 'wait' }, { h: '@creator.two', st: 'Posted, live', tone: 'ok' }, { h: '@creator.three', st: 'Brief sent', tone: 'none' }, { h: '@creator.four', st: 'Needs your look', tone: 'bad' }],
    creators: [{ s: 'Outreach', n: 42 }, { s: 'Replied', n: 24 }, { s: 'Product sent', n: 15 }, { s: 'Posted', n: 9 }, { s: 'Paid', n: 6 }],
  }) },
  design: { label: 'Designer', model: self('staff', { id: 'DES0', name: 'Vaneeza Demo', department: 'Sales, Marketing and Product', designation: 'Designer' }, {
    cards: [{ id: 'c1', t: 'January lookbook cover', due: 'Due 29 Dec', tone: 'wait', col: 0 }, { id: 'c2', t: 'Hoodie size chart', due: 'Due 28 Dec', tone: 'wait', col: 0 }, { id: 'c3', t: 'New year story set', due: 'Date passed, 25 Dec', tone: 'bad', col: 1 }, { id: 'c4', t: 'Cargo product shots, retouch', due: 'Due 30 Dec', tone: 'wait', col: 1 }, { id: 'c5', t: 'Paid PR brief', due: 'Due 27 Dec', tone: 'wait', col: 2 }, { id: 'c6', t: 'Boxy tee label art', due: 'Approved 24 Dec', tone: 'ok', col: 3 }, { id: 'c7', t: 'Packaging insert', due: 'Approved 22 Dec', tone: 'ok', col: 3 }],
    dueWeek: [{ d: 'Fri 27', n: 2, note: 'Brief, size chart' }, { d: 'Sat 28', n: 0, note: 'Nothing' }, { d: 'Sun 29', n: 1, note: 'Lookbook' }, { d: 'Mon 30', n: 1, note: 'Retouch' }],
    leave: LEAVE,
  }) },
  staff: { label: 'Staff, QC operator', model: self('staff', { id: 'STF0', name: 'Bushra Demo', department: 'QC', designation: 'QC operator' }, {
    shift: SHIFT, leave: LEAVE,
    work: [{ l: 'L-2451-A, boxy tee', done: 90, of: 120 }, { l: 'L-2449-C, hoodie', done: 64, of: 64 }, { l: 'L-2452-A, boxy tee', done: 0, of: 140 }],
    myRequests: [{ title: 'Leave, 29 and 30 Dec', state: 'waiting', steps: [{ l: 'Sent', s: 'done', who: '24 Dec' }, { l: 'With your head', s: 'done', who: 'Seen 25 Dec' }, { l: 'With the operations manager', s: 'now', who: 'Today' }, { l: 'Decision', s: 'todo' }] },
      { title: 'Attendance fix, 22 Dec', state: 'approved', steps: [{ l: 'Sent', s: 'done' }, { l: 'With your head', s: 'done' }, { l: 'Decision', s: 'done', who: 'Approved 23 Dec' }] }],
  }) },
  helper: { label: 'Helper, Loader', model: self('helper', { id: 'HLP0', name: 'Nabeel Demo', department: 'Cutting', designation: 'Loader' }, {
    shift: { ...SHIFT, punches: [{ t: '08:55', k: 'in', m: 535 }], nowM: 920 }, leave: LEAVE,
    tasks: [{ k: 't1', l: 'Load fabric rolls to the cutting table', done: true }, { k: 't2', l: 'Move finished lots to QC', done: false }, { k: 't3', l: 'Clear the loading bay before 17:00', done: false }],
    myRequests: [{ title: 'Leave, 30 Dec', state: 'waiting', steps: [{ l: 'Sent', s: 'done' }, { l: 'With your lead', s: 'done' }, { l: 'With the operations manager', s: 'now' }, { l: 'Decision', s: 'todo' }] }],
  }, { state: 'in', firstIn: '08:55', lastPunch: '08:55' }) },
}
export const FIXTURE_KEYS = Object.keys(FIXTURES)
