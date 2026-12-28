// hrm_public/org writer over the in-memory adapter. Made-up people only (hierarchySeed).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { __setSessionForTest } from '@/auth/session'
import { __setAdapterForTest } from '@/data/provider'
import { FakeAdapter } from '@/data/fakeAdapter'
import { useOrgStore } from '@/stores/org'
import { useEmployeesStore } from '@/stores/employees'
import { orgDocOf, orgKey, planOrgWrite, toHierRows, withSeat } from '@/logic/orgSync'
import { SEED_EMPLOYEES, SEED_LEADS, SEED_SEATS } from './hierarchySeed'
import type { Seat } from '@/logic/hierarchy'

function sign(role: 'owner' | 'manager' | 'worker', username: string) {
  setActivePinia(createPinia())
  __setSessionForTest({ status: 'signedIn', uid: 'u-' + username, username, email: username + '@groovy.op', name: 'Real ' + username, title: '', role, rawRole: role, empId: null, source: 'claims', dev: false })
}
const empDocs = () => Object.fromEntries(SEED_EMPLOYEES.map((e) => [e.id, { ...e }]))
const sets = (f: FakeAdapter) => f.calls.filter((c) => c.op === 'set' && c.collection === 'hrm_public' && c.id === 'org')
const orgNow = (f: FakeAdapter) => f.peek('hrm_public', 'org') as Record<string, any>
let f: FakeAdapter
const make = (org?: Record<string, unknown>, extraEmp: Record<string, Record<string, unknown>> = {}) => {
  f = new FakeAdapter({ employees: { ...empDocs(), ...extraEmp }, ...(org ? { hrm_public: { org } } : {}) })
  __setAdapterForTest(f)
}
beforeEach(() => vi.unstubAllEnvs())
afterEach(() => {
  __setAdapterForTest(null)
  vi.unstubAllEnvs()
})

describe('syncOrgCopy (store sync): nodes follow the people', () => {
  it('first sync writes the nodes and keeps the stored leads and seats whole', async () => {
    make({ leads: SEED_LEADS, seats: SEED_SEATS })
    sign('owner', 'afnan')
    const r = await useOrgStore().sync()
    expect(r).toMatchObject({ ok: true, wrote: true })
    const d = orgNow(f)
    expect(d.leads).toEqual(SEED_LEADS)
    expect(d.seats).toHaveLength(SEED_SEATS.length)
    expect(d.nodes.find((n: any) => n.id === 'cut-lead').lead).toBe(true)
    expect(d.updatedBy).toBe('Real afnan')
  })
  it('a no-op change writes nothing (same people, same source)', async () => {
    make({ leads: SEED_LEADS, seats: SEED_SEATS })
    sign('manager', 'mustafa')
    const st = useOrgStore()
    await st.sync()
    expect(sets(f)).toHaveLength(1)
    expect((await st.sync()).wrote).toBe(false)
    expect((await st.setLead('Cutting', 'cut-lead')).wrote).toBe(false)
    expect((await st.upsertSeat(SEED_SEATS[0])).wrote).toBe(false)
    expect(sets(f)).toHaveLength(1)
  })
  it('changing a lead updates the lead flags and the leads map; seats survive', async () => {
    make({ leads: SEED_LEADS, seats: SEED_SEATS })
    sign('owner', 'afnan')
    const st = useOrgStore()
    await st.sync()
    const r = await st.setLead('Cutting', 'cut-2')
    expect(r).toMatchObject({ ok: true, wrote: true })
    const d = orgNow(f)
    expect(d.leads).toEqual({ Cutting: 'cut-2', Stitching: 'stitch-lead' })
    expect(d.nodes.find((n: any) => n.id === 'cut-2').lead).toBe(true)
    expect(d.nodes.find((n: any) => n.id === 'cut-lead').lead).toBe(false)
    expect(d.seats).toHaveLength(SEED_SEATS.length)
    expect((await st.setLead('Stitching', null)).wrote).toBe(true)
    expect(orgNow(f).leads).toEqual({ Cutting: 'cut-2' })
    expect(orgNow(f).nodes.find((n: any) => n.id === 'stitch-lead').lead).toBe(false)
  })
  it('a lead must be an active person', async () => {
    make({ leads: {}, seats: [] }, { gone: { id: 'gone', name: 'Person G', department: 'Cutting', status: 'inactive' } })
    sign('owner', 'afnan')
    const st = useOrgStore()
    expect((await st.setLead('Cutting', 'gone')).ok).toBe(false)
    expect((await st.setLead('Cutting', 'nobody')).ok).toBe(false)
    expect((await st.setLead('  ', 'cut-lead')).ok).toBe(false)
    expect(sets(f)).toHaveLength(0)
  })
  it('adding a seat, filling it (person added, seat removed) each update the document', async () => {
    make({ leads: SEED_LEADS, seats: [] })
    sign('owner', 'afnan')
    const st = useOrgStore()
    await st.sync()
    const seat: Seat = { id: 'seat-new', title: 'Packer', department: 'Packing', reportsTo: 'mgr', office: '3', state: 'vacant' }
    expect((await st.upsertSeat(seat)).wrote).toBe(true)
    expect(orgNow(f).seats).toEqual([seat])
    expect(orgNow(f).leads).toEqual(SEED_LEADS)
    // fill it: the person is hired under the seat's parent and the seat is removed
    await f.set('employees', 'new-1', { id: 'new-1', name: 'Person N1', designation: 'Packer', department: 'Packing', reportsTo: 'mgr', office: '3', status: 'active', basicSalary: 1 }, { merge: false })
    expect((await st.removeSeat('seat-new')).wrote).toBe(true)
    const d = orgNow(f)
    expect(d.seats).toEqual([])
    expect(d.nodes.find((n: any) => n.id === 'new-1')).toMatchObject({ reportsTo: 'mgr', title: 'Packer', office: '3' })
    expect((await st.removeSeat('seat-new')).wrote).toBe(false)
  })
  it('seat checks: id, title, state, office, parent, and an id that is a person', () => {
    const emps = toHierRows(SEED_EMPLOYEES)
    const live = { leads: {}, seats: [] as Seat[] }
    const ok: Seat = { id: 's1', title: 'T', department: '', reportsTo: 'mgr', office: '', state: 'partner' }
    expect('next' in withSeat(live, ok, emps)).toBe(true)
    for (const bad of [{ ...ok, id: ' ' }, { ...ok, title: '' }, { ...ok, state: 'x' as never }, { ...ok, office: '9' }, { ...ok, reportsTo: 'nobody' }, { ...ok, id: 'cut-2' }]) expect('error' in withSeat(live, bad, emps)).toBe(true)
  })
  it('changing a reporting line (setReportsTo) updates the nodes; same parent is a no-op; loops and strangers are refused', async () => {
    make({ leads: SEED_LEADS, seats: SEED_SEATS })
    sign('owner', 'afnan')
    const em = useEmployeesStore()
    await em.load()
    await useOrgStore().sync()
    const n0 = sets(f).length
    expect((await em.setReportsTo('cut-3', 'stitch-lead')).ok).toBe(true)
    expect(orgNow(f).nodes.find((n: any) => n.id === 'cut-3').reportsTo).toBe('stitch-lead')
    expect((f.peek('employees', 'cut-3') as any).reportsTo).toBe('stitch-lead')
    expect(sets(f)).toHaveLength(n0 + 1)
    expect((await em.setReportsTo('cut-3', 'stitch-lead')).message).toBe('Nothing to change.')
    expect(sets(f)).toHaveLength(n0 + 1)
    expect((await em.setReportsTo('mgr', 'cut-2')).ok).toBe(false) // cut-2 is below mgr
    expect((await em.setReportsTo('cut-3', 'cut-3')).ok).toBe(false)
    expect((await em.setReportsTo('cut-3', 'nobody')).ok).toBe(false)
    expect((await em.setReportsTo('cut-3', null)).ok).toBe(true)
    expect(orgNow(f).nodes.find((n: any) => n.id === 'cut-3').reportsTo).toBe('')
    expect((f.peek('employees', 'cut-3') as any).reportsTo).toBe('')
  })
  it('an employee save that moves department or active status brings the nodes up to date; a save that changes none of them does not write', async () => {
    make({ leads: SEED_LEADS, seats: [] })
    sign('owner', 'afnan')
    const em = useEmployeesStore()
    await em.load()
    await useOrgStore().sync()
    const n0 = sets(f).length
    const base = em.byId('cut-2')!
    const form = (over: Record<string, unknown>) => ({ name: base.name!, username: base.username!, designation: base.designation!, department: base.department!, salary: String(base.basicSalary), joinDate: '', k40UserId: '', shiftStart: '', shiftEnd: '', phone: '', cnic: '', bankAccount: '', status: 'active', address: '', notes: '', payCycle: 'monthly', payType: 'fixed', onPayroll: true, cutMasterAlias: '', ...over })
    const press = async (over: Record<string, unknown>) => {
      let r = await em.save('cut-2', form(over) as never)
      if (r.needsConfirm) r = await em.save('cut-2', form(over) as never) // the grade notice: press "Confirm and save"
      if (!r.ok) throw new Error(r.message) // a form rule other than ours would hide the test
    }
    await press({ department: 'Stitching' })
    expect(orgNow(f).nodes.find((n: any) => n.id === 'cut-2').department).toBe('Stitching')
    expect(sets(f)).toHaveLength(n0 + 1)
    await press({ department: 'Stitching', status: 'inactive' })
    expect(orgNow(f).nodes.some((n: any) => n.id === 'cut-2')).toBe(false)
    const n1 = sets(f).length
    await press({ department: 'Stitching', status: 'inactive', notes: 'a note' })
    expect(sets(f)).toHaveLength(n1)
  })
})

describe('what is stored is safe for workers', () => {
  it('has only the allowed top keys, only whitelisted node keys and none of the private values', async () => {
    make({ leads: SEED_LEADS, seats: SEED_SEATS })
    sign('owner', 'afnan')
    await useOrgStore().sync()
    const d = orgNow(f)
    expect(Object.keys(d).sort()).toEqual(['leads', 'nodes', 'seats', 'updatedAt', 'updatedBy'])
    for (const n of d.nodes) expect(Object.keys(n).sort()).toEqual(['department', 'id', 'lead', 'name', 'office', 'reportsTo', 'title'])
    const text = JSON.stringify(d)
    for (const bad of ['99999', 'P3', '00000-0000000-0', '0000-0000000', 'XX00', 'basicSalary', 'paygrade', 'cnic', 'username']) expect(text).not.toContain(bad)
  })
  it('a worker session never writes (skipped, no write call) but can read the copy', async () => {
    make({ leads: SEED_LEADS, seats: SEED_SEATS, nodes: [{ id: 'cut-lead', name: 'Person C1', title: 'Cutting lead', department: 'Cutting', reportsTo: 'mgr', office: '2', lead: true }] })
    sign('worker', 'person-w')
    const st = useOrgStore()
    for (const r of [await st.sync(), await st.setLead('Cutting', 'cut-2'), await st.upsertSeat(SEED_SEATS[0]), await st.removeSeat('x')]) expect(r).toMatchObject({ ok: false, wrote: false, skipped: true })
    expect(f.calls.filter((c) => c.op !== 'get')).toEqual([])
    await st.load()
    expect(st.status).toBe('ready')
    expect(st.doc.nodes).toHaveLength(1)
    expect(st.doc.leads).toEqual(SEED_LEADS)
  })
  it('the read-only QA login never writes either', async () => {
    make({ leads: {}, seats: [] })
    setActivePinia(createPinia())
    __setSessionForTest({ status: 'signedIn', uid: 'u-qa', username: 'claude', email: 'claude@groovy.op', name: 'QA', title: '', role: 'owner', rawRole: 'qa', empId: null, isQa: true, source: 'claims', dev: false } as never)
    expect((await useOrgStore().sync()).wrote).toBe(false)
    expect(sets(f)).toHaveLength(0)
  })
})

describe('safety: nothing is wiped', () => {
  it('a failed write leaves the old document intact', async () => {
    const before = { leads: SEED_LEADS, seats: SEED_SEATS, nodes: [], updatedAt: 1, updatedBy: 'x' }
    make(before)
    sign('owner', 'afnan')
    f.denyWrite.add('hrm_public')
    const r = await useOrgStore().setLead('Cutting', 'cut-2')
    expect(r).toMatchObject({ ok: false, wrote: false })
    expect(orgNow(f)).toMatchObject(before)
  })
  it('a failed read writes nothing (an unreadable document is never treated as empty)', async () => {
    make({ leads: SEED_LEADS, seats: SEED_SEATS })
    sign('owner', 'afnan')
    f.denyRead.add('hrm_public')
    const r = await useOrgStore().sync()
    expect(r).toMatchObject({ ok: false, wrote: false })
    expect(sets(f)).toHaveLength(0)
  })
  it('two quick edits in one session both land (one write at a time)', async () => {
    make({ leads: {}, seats: [] })
    sign('owner', 'afnan')
    const st = useOrgStore()
    await Promise.all([st.setLead('Cutting', 'cut-lead'), st.upsertSeat({ id: 's9', title: 'T', department: 'Cutting', reportsTo: 'mgr', office: '2', state: 'vacant' })])
    expect(orgNow(f).leads).toEqual({ Cutting: 'cut-lead' })
    expect(orgNow(f).seats).toHaveLength(1)
  })
  it('old data: no org document, or one with only some parts, and people with none of the new fields', async () => {
    make()
    sign('owner', 'afnan')
    const st = useOrgStore()
    await st.load()
    expect(st.status).toBe('ready')
    expect(st.doc).toEqual({ leads: {}, seats: [], nodes: [] })
    expect((await st.sync()).wrote).toBe(true)
    expect(orgNow(f).nodes.find((n: any) => n.id === 'old-1')).toEqual({ id: 'old-1', name: 'Person Old', title: 'Helper', department: 'Packing', reportsTo: '', office: '', lead: false })
    expect(orgDocOf({ nodes: 'x', leads: [], seats: [{ nope: 1 }] })).toEqual({ leads: {}, seats: [], nodes: [] })
    expect(orgDocOf(null)).toEqual({ leads: {}, seats: [], nodes: [] })
  })
  it('planOrgWrite ignores node order: the same people in another order write nothing', () => {
    const emps = toHierRows(SEED_EMPLOYEES)
    const doc = planOrgWrite(emps, orgDocOf(null), { leads: SEED_LEADS, seats: SEED_SEATS }, 'o', 1)!
    expect(planOrgWrite([...emps].reverse(), doc, { leads: SEED_LEADS, seats: SEED_SEATS }, 'o', 2)).toBeNull()
    expect(orgKey(doc)).toBe(orgKey({ ...doc, nodes: [...doc.nodes].reverse() }))
  })
})
