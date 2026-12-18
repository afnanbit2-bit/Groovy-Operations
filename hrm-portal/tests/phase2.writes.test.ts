// Phase 2 write paths: the data layer refuses what a worker must never write (role, salary, link, another person's records, a
// pre-approved status), the feature gate refuses a collection whose rules are not published, and a worker's one allowed write per
// collection is exactly that one. Everything runs against FakeAdapter: nothing here can touch production data.
import { describe, it, expect } from 'vitest'
import { FakeAdapter } from '@/data/fakeAdapter'
import { ScopedStore, ScopeError } from '@/data/scope'
import { gateAdapter, FeatureOffError } from '@/data/gate'
import { isDenied, type Actor } from '@/data/types'
import { buildSelf, leavePolicy } from '@/logic/leave'
import { buildAdvanceRequest, buildAttRequest } from '@/logic/requests'
import { buildRead, readId } from '@/logic/announcements'

const seed = () => ({
  employees: { 'EMP-1': { name: 'Sara Ahmed', username: 'sara', paygrade: 'P3', basicSalary: 62000, role: 'worker' }, 'EMP-2': { name: 'Bilal Khan', username: 'bilal', paygrade: 'P4' } },
  leave_requests: {}, attendance_requests: {}, advance_requests: {}, kiosk_requests: {}, announcements: {}, announcement_reads: {}, hrm_notifications: { n1: { forUser: 'sara', readBy: [], title: 't' } },
})
const worker: Actor = { role: 'worker', uid: 'u1', username: 'sara', empId: 'EMP-1' }
const owner: Actor = { role: 'owner', uid: 'u9', username: 'afnan', empId: null }
const mk = (a: Actor) => {
  const f = new FakeAdapter(seed())
  return { f, s: new ScopedStore(f, a) }
}
const writes = (f: FakeAdapter) => f.calls.filter((c) => c.op === 'set' || c.op === 'add' || c.op === 'update')
const POL = leavePolicy({ leaveActive: true, leaveFrom: '2026-01-01', leaveDaysAnnual: 14, leaveDaysCasual: 8, leaveDaysSick: 8 })
const mine = { _id: 'EMP-1', name: 'Sara Ahmed', username: 'sara' }
const goodLeave = () => {
  const b = buildSelf(mine, { type: 'casual', from: '2026-12-21', to: '2026-12-22', reason: 'Family function' }, 'Sara Ahmed', Date.now(), { policy: POL, holidayOf: () => '', today: '2026-12-17', requests: [] })
  if ('error' in b) throw new Error(b.error)
  return b.data as unknown as Record<string, unknown>
}

describe('a worker cannot write what must stay out of reach', () => {
  it('creates their own leave request (the one allowed shape) and nothing else changes', async () => {
    const { f, s } = mk(worker)
    const id = await s.createDoc('Leave Application', goodLeave())
    expect(id).toBeTruthy()
    expect(writes(f).map((c) => c.collection)).toEqual(['leave_requests'])
  })
  it.each([
    ['another person\'s employee id', { employeeId: 'EMP-2' }],
    ['another person\'s login name', { employeeUsername: 'bilal' }],
    ['a request made in somebody else\'s name', { requestedBy: 'bilal' }],
    ['a pre-approved status', { status: 'approved' }],
    ['an on-behalf flag', { onBehalf: true }],
    ['a revision other than 1', { rev: 5 }],
    ['a role field', { role: 'owner' }],
    ['a salary field', { basicSalary: 999999 }],
    ['a link field', { empId: 'EMP-2' }],
  ])('refuses %s and writes nothing', async (_n, patch) => {
    const { f, s } = mk(worker)
    await expect(s.createDoc('Leave Application', { ...goodLeave(), ...patch })).rejects.toBeInstanceOf(ScopeError)
    expect(writes(f)).toEqual([])
  })
  it('refuses an attendance request or an advance for somebody else, or approved', async () => {
    const { f, s } = mk(worker)
    const me = { id: 'EMP-1', name: 'Sara Ahmed', username: 'sara' }
    const att = buildAttRequest(me, { day: '2026-12-15', reason: 'Machine fault', fix: 'IN', time: '09:00', note: 'The gate machine was down.' }, '2026-12-17', 1)
    const adv = buildAdvanceRequest(me, { amount: 5000, reason: 'Medical', plan: 1 }, 1)
    if ('error' in att || 'error' in adv) throw new Error('builder')
    await expect(s.createDoc('Attendance Request', { ...att.data, employeeId: 'EMP-2' })).rejects.toBeInstanceOf(ScopeError)
    await expect(s.createDoc('Attendance Request', { ...att.data, status: 'approved' })).rejects.toBeInstanceOf(ScopeError)
    await expect(s.createDoc('Advance Request', { ...adv.data, employeeId: 'EMP-2' })).rejects.toBeInstanceOf(ScopeError)
    await expect(s.createDoc('Advance Request', { ...adv.data, status: 'approved' })).rejects.toBeInstanceOf(ScopeError)
    expect(writes(f)).toEqual([])
  })
  it('a worker cannot create a kiosk request, an announcement, or decide / edit anything', async () => {
    const { f, s } = mk(worker)
    await expect(s.createDoc('Kiosk Request', { employeeId: 'EMP-1' })).rejects.toBeInstanceOf(ScopeError)
    await expect(s.createDoc('Announcement', { title: 'x' })).rejects.toBeInstanceOf(ScopeError)
    await expect(s.setStaff('Leave Application', 'l1', {})).rejects.toBeInstanceOf(ScopeError)
    await expect(s.setStaff('Announcement', 'a1', {})).rejects.toBeInstanceOf(ScopeError)
    await expect(s.setStaff('Kiosk Request', 'k1', {})).rejects.toBeInstanceOf(ScopeError)
    expect(writes(f)).toEqual([])
  })
  it('the portal never writes employees, payslips, accounts or profile roles through these paths', async () => {
    const { f, s } = mk(owner)
    for (const d of ['Employee', 'Salary Slip', 'User Account', 'User Profile']) {
      await expect(s.createDoc(d, { x: 1 })).rejects.toBeInstanceOf(ScopeError)
      await expect(s.setStaff(d, 'x', {})).rejects.toBeInstanceOf(ScopeError)
    }
    expect(writes(f)).toEqual([])
  })
  it('the bell can only add the reader to readBy: any other field is refused', async () => {
    const { f, s } = mk(worker)
    await s.updateSelf('Notification', 'n1', { readBy: ['sara'] })
    await expect(s.updateSelf('Notification', 'n1', { forUser: 'bilal' })).rejects.toBeInstanceOf(ScopeError)
    await expect(s.updateSelf('Notification', 'n1', { readBy: ['sara'], title: 'x' })).rejects.toBeInstanceOf(ScopeError)
    expect(writes(f)).toHaveLength(1)
  })
  it('Got it: a worker writes only their own marker, with their own id', async () => {
    const { f, s } = mk(worker)
    await s.setOwnById('Announcement Read', readId('a1', 'sara'), buildRead('a1', 'sara', 5) as never)
    await expect(s.setOwnById('Announcement Read', readId('a1', 'bilal'), buildRead('a1', 'bilal', 5) as never)).rejects.toBeInstanceOf(ScopeError)
    await expect(s.setOwnById('Announcement Read', readId('a1', 'sara'), { ...buildRead('a1', 'sara', 5), extra: 1 } as never)).rejects.toBeInstanceOf(ScopeError)
    expect(writes(f)).toHaveLength(1)
    expect(writes(f)[0].id).toBe('a1_sara')
  })
  it('an owner may create and decide, through the same whitelist (no stray keys)', async () => {
    const { s } = mk(owner)
    await expect(s.createDoc('Leave Application', { ...goodLeave(), basicSalary: 1 })).rejects.toBeInstanceOf(ScopeError)
    await expect(s.createDoc('Leave Application', goodLeave())).resolves.toBeTruthy()
  })
})

describe('the feature gate', () => {
  const real = () => new FakeAdapter(seed())
  const off = () => false
  it('refuses every operation on kiosk, announcements and reads while their flag is off', async () => {
    const g = gateAdapter(real(), () => 'owner', off)
    for (const c of ['kiosk_requests', 'announcements', 'announcement_reads']) {
      await expect(g.query(c, [], {})).rejects.toBeInstanceOf(FeatureOffError)
      await expect(g.get(c, 'x')).rejects.toBeInstanceOf(FeatureOffError)
      await expect(g.add(c, {})).rejects.toBeInstanceOf(FeatureOffError)
    }
  })
  it('a refusal is a denial the screens already know how to show', async () => {
    const g = gateAdapter(real(), () => 'worker', off)
    const e = await g.add('leave_requests', {}).catch((x) => x)
    expect(isDenied(e)).toBe(true)
  })
  it('self-service: a worker cannot write leave, attendance or advances while it is off; an owner can still write leave; a worker can still read leave', async () => {
    const f = real()
    const w = gateAdapter(f, () => 'worker', off)
    await expect(w.add('leave_requests', {})).rejects.toBeInstanceOf(FeatureOffError)
    await expect(w.query('attendance_requests', [], {})).rejects.toBeInstanceOf(FeatureOffError)
    await expect(w.query('advance_requests', [], {})).rejects.toBeInstanceOf(FeatureOffError)
    await expect(w.query('leave_requests', [], { broad: true })).resolves.toBeDefined()
    const o = gateAdapter(real(), () => 'owner', off)
    await expect(o.add('leave_requests', {})).resolves.toBeTruthy()
    await expect(o.query('advance_requests', [], { broad: true })).resolves.toBeDefined()
  })
  it('collections that already have rules are never gated', async () => {
    const g = gateAdapter(real(), () => 'worker', off)
    await expect(g.query('employees', [], { broad: true })).resolves.toBeDefined()
    await expect(g.get('hrm_notifications', 'n1')).resolves.toBeTruthy()
  })
  it('turned on, the gate lets the call through', async () => {
    const g = gateAdapter(real(), () => 'owner', () => true)
    await expect(g.add('kiosk_requests', {})).resolves.toBeTruthy()
  })
})
