// Phase 2 logic: request state machines (attendance, advance, kiosk), announcement audience and read tracking, notification addressing.
// Plus a cross-check that the proposed rules files list exactly the keys the builders write, so the two cannot drift apart.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildAttRequest, decideAttRequest, buildAdvanceRequest, attFixText, attNoteText, attOutTime, type AttRequest } from '@/logic/requests'
import { buildKioskRequest, moveKiosk, kioskAllowed, findByMachineId, stationDetails, KIOSK_NEXT, KIOSK_STATUSES, type KioskRequest } from '@/logic/kiosk'
import * as N from '@/logic/announcements'
import { upcoming as upcomingBirthdays } from '@/logic/birthdays'
import * as NT from '@/logic/notifications'
import { slipView, sortSlips } from '@/logic/payslip'

const me = { id: 'EMP-1', name: 'Sara Ahmed', username: 'sara' }
const att = (o = {}) => buildAttRequest(me, { day: '2026-12-15', reason: 'Forgot to punch', fix: 'OUT', time: '18:05', note: 'Left on time, forgot to punch out.', ...o }, '2026-12-17', 1000)

describe('attendance request state machine', () => {
  it('a valid request starts waiting and records who sent it', () => {
    const r = att()
    expect('data' in r && r.data.status).toBe('waiting')
    expect('data' in r && r.data.employeeUsername).toBe('sara')
  })
  it.each([
    ['a future day', { day: '2026-12-20' }], ['a short note', { note: 'short' }], ['an unknown reason', { reason: 'Bored' }], ['no time for IN/OUT', { time: '' }],
  ])('refuses %s', (_n, patch) => expect('error' in att(patch)).toBe(true))
  it('whole day needs both an In and an Out time', () => {
    expect('error' in att({ fix: 'Whole day', time: '' , outTime: '18:00' })).toBe(true)
    expect('error' in att({ fix: 'Whole day', time: '09:00', outTime: '' })).toBe(true)
    expect('error' in att({ fix: 'Whole day', time: '09:00', outTime: '09:00' })).toBe(true)
    const r = att({ fix: 'Whole day', time: '09:00', outTime: '18:00' })
    expect('data' in r && r.data.time === '09:00' && r.data.outTime === '18:00' && r.data.note === 'Left on time, forgot to punch out.').toBe(true)
  })
  it('the note rule is judged on the worker\'s own text, not on text the portal adds', () => {
    expect('error' in att({ fix: 'Whole day', time: '09:00', outTime: '18:00', note: 'too short' })).toBe(true)
    expect('data' in att({ fix: 'Whole day', time: '09:00', outTime: '18:00', note: 'x'.repeat(300) })).toBe(true)
  })
  it('outTime is in the create payload for Whole day only', () => {
    const w = att({ fix: 'Whole day', time: '09:00', outTime: '18:00' })
    const i = att({ fix: 'IN', time: '09:00', outTime: '18:00' })
    const o = att({ fix: 'OUT', time: '18:05' })
    expect('data' in w && 'outTime' in w.data).toBe(true)
    expect('data' in i && 'outTime' in i.data).toBe(false)
    expect('data' in o && 'outTime' in o.data).toBe(false)
  })
  it('waiting -> approved | rejected, then final; nobody decides their own', () => {
    const r = att()
    if ('error' in r) throw new Error(r.error)
    const req: AttRequest = { ...r.data, _id: 'x' }
    const ok = decideAttRequest(req, 'approve', 'mustafa', 'Mustafa', 2000)
    expect('data' in ok && ok.data.status).toBe('approved')
    if ('error' in ok) throw new Error(ok.error)
    expect('error' in decideAttRequest({ ...ok.data, _id: 'x' }, 'reject', 'afnan', 'Afnan', 3000)).toBe(true)
    expect('error' in decideAttRequest(req, 'approve', 'sara', 'Sara', 2000)).toBe(true)
  })
  it('describes the fix in words', () => expect(attFixText({ fix: 'OUT', time: '18:05', note: '' })).toContain('6:05'))
  it('a Whole day shows In and Out, and an older request with the Out time in its note still reads well', () => {
    expect(attFixText({ fix: 'Whole day', time: '09:00', outTime: '18:00', note: 'Gate machine down.' })).toBe('Whole day present (In 9:00 am, Out 6:00 pm)')
    const old = { fix: 'Whole day' as const, time: '09:00', note: 'In 09:00, Out 17:30. Gate machine down.' }
    expect(attFixText(old)).toBe('Whole day present (In 9:00 am, Out 5:30 pm)')
    expect(attNoteText(old)).toBe('Gate machine down.')
    expect(attOutTime(old)).toBe('17:30')
    expect(attNoteText({ fix: 'Whole day', outTime: '18:00', note: 'In 09:00, Out 17:30. typed by the worker' })).toBe('In 09:00, Out 17:30. typed by the worker')
    expect(attFixText({ fix: 'Whole day', time: '', note: 'Gate machine down.' })).toBe('Whole day present')
  })
})

describe('advance request', () => {
  it('is always pending, amount 0, carries the requester login, never approved, and has exactly the 9 keys the rules accept', () => {
    const r = buildAdvanceRequest(me, { reason: 'Medical bill', wish: '5,000', amount: 9, plan: 2 } as never, 1)
    if ('error' in r) throw new Error(r.error)
    expect(r.data).toEqual({ employeeId: me.id, employeeName: me.name, reason: 'Medical bill', wishAmount: 5000, amount: 0, monthDeductionPlan: 1, requestedBy: 'sara', requestedAt: 1, status: 'pending' })
  })
  it('the wish is optional: empty means 0, and a bad wish or a short reason is refused with the field named', () => {
    const none = buildAdvanceRequest(me, { reason: 'Medical bill', wish: '' }, 1)
    expect('error' in none ? -1 : none.data.wishAmount).toBe(0)
    for (const wish of ['5k', '10.5', '-5', 'lots', '1000001']) expect(buildAdvanceRequest(me, { reason: 'Medical bill', wish }, 1)).toMatchObject({ field: 'wish' })
    for (const reason of ['', '  ', 'abc', 'x'.repeat(301)]) expect(buildAdvanceRequest(me, { reason, wish: '' }, 1)).toMatchObject({ field: 'reason' })
  })
})

const W = { id: 'EMP-9', name: 'Danish Raza', machineId: '17', department: 'Cutting' }
const kin = (o = {}) => ({ worker: W, type: 'Leave', values: { From: '2026-12-20', To: '2026-12-21', 'Leave type': 'Casual', Reason: 'Family function' }, confirmedInPerson: true, via: 'supervisor' as const, ...o })
describe('kiosk requests', () => {
  it('who may see them: owner, manager from P4, nobody else', () => {
    expect(kioskAllowed('owner', null)).toBe(true)
    expect(kioskAllowed('manager', 4)).toBe(true)
    expect(kioskAllowed('manager', 3)).toBe(false)
    expect(kioskAllowed('manager', null)).toBe(false)
    expect(kioskAllowed('worker', 5)).toBe(false)
  })
  it('builds an Open request routed to HR (Accounts for an advance), machine id padded', () => {
    const r = buildKioskRequest(kin(), 'afnan', 'Afnan', 5)
    if ('error' in r) throw new Error(r.error)
    expect(r.data.status).toBe('Open')
    expect(r.data.sentTo).toBe('HR')
    expect(r.data.machineId).toBe('0017')
    const a = buildKioskRequest(kin({ type: 'Advance', values: { 'Amount (PKR)': '8000', Reason: 'Medical' } }), 'afnan', 'Afnan', 5)
    expect('data' in a && a.data.sentTo).toBe('Accounts')
  })
  it.each([['no worker', { worker: null }], ['an unknown type', { type: 'Gift' }], ['a missing detail', { values: { From: '2026-12-20' } }], ['last day before first', { values: { From: '2026-12-22', To: '2026-12-21', 'Leave type': 'Casual', Reason: 'x' } }], ['no in-person confirmation', { confirmedInPerson: false }]])('refuses %s', (_n, patch) => expect('error' in buildKioskRequest(kin(patch), 'afnan', 'Afnan', 5)).toBe(true))
  it('the status machine follows KIOSK_NEXT and appends one history line per move', () => {
    const r = buildKioskRequest(kin(), 'afnan', 'Afnan', 5)
    if ('error' in r) throw new Error(r.error)
    let cur: KioskRequest = { ...r.data, _id: 'k1' }
    for (const from of KIOSK_STATUSES) {
      for (const to of KIOSK_STATUSES) {
        const m = moveKiosk({ ...cur, status: from }, to, 'afnan', 'Afnan', 9)
        expect('data' in m).toBe(KIOSK_NEXT[from].includes(to))
      }
    }
    const m = moveKiosk(cur, 'Done', 'afnan', 'Afnan', 9)
    if ('error' in m) throw new Error(m.error)
    expect(m.data.rev).toBe(2)
    expect(m.data.history).toHaveLength(2)
    expect(m.data.doneAt).toBe(9)
    cur = { ...m.data, _id: 'k1' }
    const re = moveKiosk(cur, 'Open', 'afnan', 'Afnan', 10)
    expect('data' in re && re.data.doneAt).toBe(0)
  })
  it('the station finds a worker by 4-digit machine id only', () => {
    const list = [{ machineId: '17' }, { machineId: '0132' }]
    expect(findByMachineId(list, '0017')).toBe(list[0])
    expect(findByMachineId(list, '17')).toBeNull()
    expect(findByMachineId(list, '9999')).toBeNull()
    expect(stationDetails('adv', { amt: 'PKR 8,000' }).sentTo).toBe('Accounts')
  })
})

const A = (o: Partial<N.Announcement> = {}): N.Announcement => ({ _id: 'a1', title: 't', body: 'b', audience: 'Everyone', pinned: false, important: false, postedBy: 'afnan', postedByName: 'Afnan', createdAt: 1, expiresOn: '2026-12-31', expired: false, rev: 1, ...o })
const who = { department: 'Cutting', grade: 3 }
describe('announcements: audience, expiry, read tracking', () => {
  it('audience: everyone, own department, own grade band', () => {
    expect(N.inAudience('Everyone', who)).toBe(true)
    expect(N.inAudience('Cutting', who)).toBe(true)
    expect(N.inAudience('Stitching', who)).toBe(false)
    expect(N.inAudience('Grade P3', who)).toBe(true)
    expect(N.inAudience('Grades P4 and P5', who)).toBe(false)
  })
  it('a worker sees only their audience, posters see all; expired ones are separate; pinned first', () => {
    const list = [A({ _id: 'a1' }), A({ _id: 'a2', audience: 'Stitching' }), A({ _id: 'a3', pinned: true, createdAt: 0 }), A({ _id: 'a4', expired: true })]
    const w = N.visible(list, { poster: false, who, today: '2026-12-17', expired: false }).map((n) => n._id)
    expect(w).toEqual(['a3', 'a1'])
    expect(N.visible(list, { poster: true, who, today: '2026-12-17', expired: false }).map((n) => n._id)).toEqual(['a3', 'a1', 'a2'])
    expect(N.visible(list, { poster: true, who, today: '2026-12-17', expired: true }).map((n) => n._id)).toEqual(['a4'])
    expect(N.isExpired(A({ expiresOn: '2026-12-16' }), '2026-12-17')).toBe(true)
  })
  it('important banner shows until the person has read it, only for their audience, never when expired', () => {
    const list = [A({ _id: 'i1', important: true }), A({ _id: 'i2', important: true, audience: 'Stitching' }), A({ _id: 'i3', important: true, expired: true }), A({ _id: 'n1' })]
    expect(N.unreadImportant(list, new Set(), who, '2026-12-17').map((n) => n._id)).toEqual(['i1'])
    expect(N.unreadImportant(list, N.readSet([{ announcementId: 'i1' }]), who, '2026-12-17')).toEqual([])
  })
  it('a read marker has a deterministic id, and a poster count counts each person once', () => {
    expect(N.readId('a1', 'sara')).toBe('a1_sara')
    const reads = [N.buildRead('a1', 'sara', 1), N.buildRead('a1', 'sara', 2), N.buildRead('a1', 'bilal', 3), N.buildRead('a2', 'sara', 4)]
    expect(N.seenCount(reads, 'a1')).toBe(2)
    expect(N.audienceSize('Cutting', [{ department: 'Cutting', grade: 1, active: true }, { department: 'Cutting', grade: 1, active: false }, { department: 'Other', grade: 1, active: true }])).toBe(1)
  })
  it('validation: title, message, audience, expiry', () => {
    const ok = N.validatePost({ title: 'Hi', body: 'There', audience: 'Everyone', expiresOn: '2026-12-20' }, '2026-12-17', [])
    expect(ok.ok).toBe(true)
    for (const bad of [{ title: ' ' }, { body: '' }, { audience: 'Nobody' }, { expiresOn: '2026-12-01' }, { title: 'x'.repeat(121) }]) {
      expect(N.validatePost({ title: 'Hi', body: 'There', audience: 'Everyone', expiresOn: '2026-12-20', ...bad }, '2026-12-17', []).ok).toBe(false)
    }
  })
  it('anniversaries come from joining dates, soonest first; birthdays are empty without a stored date', () => {
    const out = N.anniversaries([{ name: 'A', department: 'X', joinDate: '2020-12-20' }, { name: 'B', department: 'X', joinDate: '2022-12-18' }, { name: 'C', department: 'X', joinDate: '2026-12-18' }, { name: 'D', department: 'X', joinDate: '2021-12-01', active: false }], '2026-12-17')
    expect(out.map((o) => o.name)).toEqual(['B', 'A'])
    expect(out[0].years).toBe(4)
    expect(upcomingBirthdays([], '2026-12-17')).toEqual([])
  })
})

const nt = (o: Partial<NT.Notice>): NT.Notice => ({ _id: 'n', type: 't', title: 't', message: 'm', forUser: '', forRole: '', relatedTo: '', createdAt: 1, readBy: [], priority: 'normal', actionRequired: false, actionUrl: '', ...o })
describe('notifications: only what is addressed to me', () => {
  const rows = [nt({ _id: '1', forUser: 'sara' }), nt({ _id: '2', forUser: 'bilal' }), nt({ _id: '3', forRole: 'all' }), nt({ _id: '4', forRole: 'owner_manager' }), nt({ _id: '5', forUser: 'sara', readBy: ['sara'] }), nt({ _id: '6', forRole: 'worker' })]
  it('a worker gets own + all + worker; never other people\'s or owner_manager; read ones drop out of unread', () => {
    expect(NT.mine(rows, 'sara', 'worker').map((n) => n._id).sort()).toEqual(['1', '3', '6'])
  })
  it('an owner or manager also gets owner_manager', () => {
    expect(NT.mine(rows, 'afnan', 'owner').map((n) => n._id).sort()).toEqual(['3', '4'])
  })
  it('dismissing adds only my name once', () => {
    expect(NT.withReader(['a'], 'sara')).toEqual(['a', 'sara'])
    expect(NT.withReader(['sara'], 'sara')).toEqual(['sara'])
  })
  it('merge de-duplicates by id; only built pages link into the portal', () => {
    expect(NT.merge([nt({ _id: '1' })], [nt({ _id: '1' }), nt({ _id: '2' })])).toHaveLength(2)
    expect(NT.portalRoute('hrm-leave')).toBe('/leave')
    expect(NT.portalRoute('hrm-unknown')).toBeNull()
  })
})

describe('payslip view', () => {
  it('sorts newest first and shows the stored net and deductions', () => {
    const rows = sortSlips([{ name: 'a', employee: 'e', end_date: '2026-10-28' }, { name: 'b', employee: 'e', end_date: '2026-11-28' }])
    expect(rows.map((r) => r.name)).toEqual(['b', 'a'])
    const v = slipView({ name: 'a', employee: 'e', basic_salary: 50000, gross_pay: 50000, absent_deduction: 3000, absent_days: 1, total_deduction: 3000, net_pay: 47000 })
    expect(v.net).toBe(47000)
    expect(v.lines.some((l) => l.neg && l.amount === 3000)).toBe(true)
  })
})

describe('proposed rules list exactly the keys the builders write', () => {
  const file = (n: string) => readFileSync(resolve(__dirname, '../rules', n), 'utf8')
  const keys = (txt: string, fn: string) => {
    const m = new RegExp(`function ${fn}\\(d\\) \\{[\\s\\S]*?hasOnly\\(\\[([^\\]]*)\\]`).exec(txt)
    return m![1].split(',').map((s) => s.trim().replace(/'/g, '')).sort()
  }
  it('kiosk_requests', () => {
    const r = buildKioskRequest(kin(), 'afnan', 'Afnan', 5)
    if ('error' in r) throw new Error(r.error)
    expect(keys(file('kiosk_requests.rules.txt'), 'krCreateOk')).toEqual(Object.keys(r.data).sort())
  })
  it('announcements', () => {
    const v = N.validatePost({ title: 'Hi', body: 'There', audience: 'Everyone', expiresOn: '2026-12-20' }, '2026-12-17', [])
    if (!v.ok) throw new Error(v.error)
    expect(keys(file('announcements.rules.txt'), 'anCreateOk')).toEqual(Object.keys(N.buildPost(v, 'afnan', 'Afnan', 5)).sort())
  })
  it('announcement_reads', () => {
    const m = /match \/announcement_reads\/[\s\S]*?hasOnly\(\[([^\]]*)\]/.exec(file('announcements.rules.txt'))!
    expect(m[1].split(',').map((s) => s.trim().replace(/'/g, '')).sort()).toEqual(Object.keys(N.buildRead('a', 'u', 1)).sort())
  })
})
