// The Employee save with a date of birth, the hrm_public/birthdays copy it keeps (never the year), the owner backfill, and who may write. Fake people, fake adapter.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { FakeAdapter } from '@/data/fakeAdapter'
import { DeniedError } from '@/data/types'
import { useEmployeesStore, type Emp, type FormInput } from '@/stores/employees'
import { useBirthdaysStore } from '@/stores/birthdays'
import { boot, flushPromises } from './helpers'

const W = (f: FakeAdapter) => f.calls.filter((c) => c.op === 'set' || c.op === 'add' || c.op === 'update')
const PUB = (f: FakeAdapter) => W(f).filter((c) => c.collection === 'hrm_public' && c.id === 'birthdays')
async function settle() {
  for (let i = 0; i < 6; i++) await flushPromises()
  await new Promise((r) => setTimeout(r, 30))
  await flushPromises()
}
const formOf = (e: Emp, over: Partial<FormInput> = {}): FormInput => ({
  name: e.name || '', username: e.username || '', designation: e.designation || '', department: e.department || '', salary: String(e.basicSalary ?? ''), joinDate: e.joinDate || '2024-02-01',
  k40UserId: String(e.k40UserId ?? ''), shiftStart: e.shiftStart || '09:00', shiftEnd: e.shiftEnd || '18:00', phone: e.phone || '', cnic: e.cnic || '', bankAccount: e.bankAccount || '',
  status: e.status || 'active', address: e.address || '', notes: e.notes || '', payCycle: e.payCycle || 'monthly', payType: e.payType || 'fixed', onPayroll: e.onPayroll !== false, cutMasterAlias: e.cutMasterAlias || '',
  dateOfBirth: e.dateOfBirth || '', ...over,
})
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())
const DOB = '1991-07-14'
/** the dev fixtures' grade is behind the salary bands, so the first save asks to confirm the grade move: press it, as the screen does */
const save = async (es: ReturnType<typeof useEmployeesStore>, id: string, f: FormInput) => {
  const r = await es.save(id, f)
  return r.needsConfirm ? es.save(id, f) : r
}

describe('saving a date of birth', () => {
  it('an owner: the record gets dateOfBirth and the copy is written with day and month only, no year anywhere', async () => {
    const f = devFixtureAdapter({ p6: true })
    await boot({ role: 'owner', path: '/home', adapter: f })
    await settle()
    const es = useEmployeesStore()
    await es.load()
    const e = es.byId('EMP-0043')!
    const r = await save(es, e._id, formOf(e, { dateOfBirth: DOB }))
    expect(r.ok).toBe(true)
    expect(f.peek('employees', 'EMP-0043')!.dateOfBirth).toBe(DOB)
    const w = PUB(f)
    expect(w).toHaveLength(1)
    const doc = w[0].data as { items: Array<Record<string, unknown>>; updatedAt: number; updatedBy: string }
    expect(Object.keys(doc).sort()).toEqual(['items', 'updatedAt', 'updatedBy'])
    expect(doc.items).toEqual([{ name: e.name, day: 14, month: 7, department: e.department || '' }])
    // Only the items are checked for the year: updatedAt is a millisecond timestamp whose digits can contain '1991' by chance (it did, on 28 Dec 2026).
    const json = JSON.stringify((f.peek('hrm_public', 'birthdays') as { items: unknown }).items)
    expect(json).not.toContain('1991')
    expect(json).not.toContain(DOB)
  })
  it('a save that changes none of name, date of birth, department or status leaves the copy alone', async () => {
    const f = devFixtureAdapter({ p6: true })
    await boot({ role: 'owner', path: '/home', adapter: f })
    await settle()
    const es = useEmployeesStore()
    await es.load()
    const e = es.byId('EMP-0043')!
    expect((await save(es, e._id, formOf(e, { phone: '0300-0000000' }))).ok).toBe(true)
    expect(PUB(f)).toEqual([])
    expect('dateOfBirth' in (W(f).find((c) => c.collection === 'employees')!.data as object)).toBe(false) // an unchanged date never travels
  })
  it('deactivating someone takes them out of the copy', async () => {
    const f = devFixtureAdapter({ p6: true })
    await boot({ role: 'owner', path: '/home', adapter: f })
    await settle()
    const es = useEmployeesStore()
    await es.load()
    const e = es.byId('EMP-0043')!
    await save(es, e._id, formOf(e, { dateOfBirth: DOB }))
    expect((f.peek('hrm_public', 'birthdays')!.items as unknown[]).length).toBe(1)
    const e2 = es.byId('EMP-0043')!
    await save(es, e2._id, formOf(e2, { status: 'inactive' }))
    expect(f.peek('hrm_public', 'birthdays')!.items).toEqual([])
  })
  it('a manager can set the date on the record but never writes the copy', async () => {
    const f = devFixtureAdapter({ p6: true })
    await boot({ role: 'manager', path: '/home', adapter: f })
    await settle()
    const es = useEmployeesStore()
    await es.load()
    const e = es.byId('EMP-0043')!
    expect((await save(es, e._id, formOf(e, { dateOfBirth: DOB }))).ok).toBe(true)
    expect(f.peek('employees', 'EMP-0043')!.dateOfBirth).toBe(DOB)
    expect(PUB(f)).toEqual([])
  })
  it('refuses a date that is not real, in the future, or makes the person younger than 14, and writes nothing', async () => {
    const f = devFixtureAdapter({ p6: true })
    await boot({ role: 'owner', path: '/home', adapter: f })
    await settle()
    const es = useEmployeesStore()
    await es.load()
    const e = es.byId('EMP-0043')!
    const before = W(f).length
    for (const bad of ['1991-02-30', '2999-01-01', '2020-01-01', '1800-01-01']) {
      const r = await save(es, e._id, formOf(e, { dateOfBirth: bad }))
      expect(r.ok).toBe(false)
      expect(r.message).toMatch(/Date of birth/)
    }
    expect(W(f).length).toBe(before)
  })
  it('clearing the date is allowed and removes the person from the copy', async () => {
    const f = devFixtureAdapter({ p6: true })
    await boot({ role: 'owner', path: '/home', adapter: f })
    await settle()
    const es = useEmployeesStore()
    await es.load()
    const e = es.byId('EMP-0043')!
    await save(es, e._id, formOf(e, { dateOfBirth: DOB }))
    expect((await save(es, e._id, formOf(es.byId(e._id)!, { dateOfBirth: '' }))).ok).toBe(true)
    expect(f.peek('employees', 'EMP-0043')!.dateOfBirth).toBe('')
    expect(f.peek('hrm_public', 'birthdays')!.items).toEqual([])
  })
  it('the rules refuse the date: the rest of the save still lands and the message says so plainly', async () => {
    const f = devFixtureAdapter({ p6: true })
    await boot({ role: 'owner', path: '/home', adapter: f })
    await settle()
    const orig = f.update.bind(f)
    f.update = async (c: string, id: string, data: Record<string, unknown>) => {
      if (c === 'employees' && 'dateOfBirth' in data) throw new DeniedError()
      return orig(c, id, data)
    }
    const es = useEmployeesStore()
    await es.load()
    const e = es.byId('EMP-0043')!
    const r = await save(es, e._id, formOf(e, { dateOfBirth: DOB, phone: '0300-1112223' }))
    expect(r.ok).toBe(true)
    expect(r.message).toMatch(/date of birth was not saved/i)
    expect(r.message).toMatch(/Everything else was saved/)
    const stored = f.peek('employees', 'EMP-0043')!
    expect(stored.phone).toBe('0300-1112223')
    expect(stored.dateOfBirth).toBeUndefined()
    expect(es.byId('EMP-0043')!.dateOfBirth).toBeUndefined()
  })
  it('the copy cannot be written (rules): the employee save still succeeds and says the list was not updated', async () => {
    const f = devFixtureAdapter({ p6: true })
    await boot({ role: 'owner', path: '/home', adapter: f })
    await settle()
    f.denyWrite.add('hrm_public')
    const es = useEmployeesStore()
    await es.load()
    const e = es.byId('EMP-0043')!
    const r = await save(es, e._id, formOf(e, { dateOfBirth: DOB }))
    expect(r.ok).toBe(true)
    expect(r.message).toMatch(/birthday list workers see could not be updated/)
    expect(f.peek('employees', 'EMP-0043')!.dateOfBirth).toBe(DOB)
  })
})

describe('the owner backfill', () => {
  const seed = (f: FakeAdapter) => f.set('employees', 'EMP-0043', { ...f.peek('employees', 'EMP-0043')!, dateOfBirth: DOB }, { merge: false })
  it('opening Home as an owner writes the copy when it is missing', async () => {
    const f = devFixtureAdapter({ p6: true })
    await seed(f)
    f.calls.length = 0
    await boot({ role: 'owner', path: '/home', adapter: f })
    await settle()
    expect(PUB(f)).toHaveLength(1)
    expect(JSON.stringify(f.peek('hrm_public', 'birthdays'))).not.toContain('1991')
    expect((f.peek('hrm_public', 'birthdays')!.items as unknown[]).length).toBe(1)
  })
  it('does not write again when the stored copy already matches, and rewrites when it differs', async () => {
    const f = devFixtureAdapter({ p6: true })
    await seed(f)
    await boot({ role: 'owner', path: '/home', adapter: f })
    await settle()
    expect(PUB(f)).toHaveLength(1)
    await useBirthdaysStore().backfill()
    expect(PUB(f)).toHaveLength(1) // same list: no second write
    await f.set('hrm_public', 'birthdays', { items: [], updatedAt: 1, updatedBy: 'x' }, { merge: false })
    f.calls.length = 0
    await useBirthdaysStore().backfill()
    expect(PUB(f)).toHaveLength(1)
  })
  it('a manager and a worker never write the copy', async () => {
    for (const role of ['manager', 'worker'] as const) {
      const f = devFixtureAdapter({ p6: true })
      await seed(f)
      f.calls.length = 0
      await boot({ role, path: '/home', adapter: f })
      await settle()
      expect(PUB(f)).toEqual([])
      expect(await useBirthdaysStore().write([])).toBe(false)
    }
  })
  it('a refused write on the copy is silent (the rules are not published yet)', async () => {
    const f = devFixtureAdapter({ p6: true })
    await seed(f)
    f.denyWrite.add('hrm_public')
    await boot({ role: 'owner', path: '/home', adapter: f })
    await settle()
    expect(document.querySelector('[data-testid=home]')).not.toBeNull()
  })
})
