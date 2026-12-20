import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { devFixtureAdapter } from '@/data/devFixtures'
import { useEmployeesStore, type Emp, type FormInput } from '@/stores/employees'
import { employeeUsernameError, employeeSalaryError } from '@/logic/employeeIdentity'
import { boot, flushPromises } from './helpers'

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())
const formOf = (e: Emp, over: Partial<FormInput> = {}): FormInput => ({
  name: e.name || '', username: e.username || '', designation: e.designation || '', department: e.department || '', salary: String(e.basicSalary ?? ''), joinDate: e.joinDate || '2024-02-01',
  k40UserId: String(e.k40UserId ?? ''), shiftStart: '09:00', shiftEnd: '18:00', phone: '', cnic: '', bankAccount: '',
  status: e.status || 'active', address: '', notes: '', payCycle: 'monthly', payType: 'fixed', onPayroll: true, cutMasterAlias: '', dateOfBirth: '', ...over,
})
const blank = (over: Partial<FormInput>): FormInput => formOf({ _id: '' }, { name: 'Test Person', username: 'test.person', designation: 'Tailor', department: 'Stitching', salary: '40000', k40UserId: '9999', ...over })

describe('pure checks', () => {
  it('username format, unique, locked', () => {
    expect(employeeUsernameError('Ab', '', [])).toMatch(/3 to 30/)
    expect(employeeUsernameError('has space', '', [])).toMatch(/lowercase/)
    expect(employeeUsernameError('a'.repeat(31), '', [])).toMatch(/3 to 30/)
    expect(employeeUsernameError('ok.name_1', '', [{ username: 'OK.NAME_1' }])).toMatch(/already used/)
    expect(employeeUsernameError('ok.name_1', '', [])).toBe('')
    expect(employeeUsernameError('new', 'old', [])).toMatch(/cannot be changed/)
    expect(employeeUsernameError('Old', 'Old', [])).toBe('') // an unchanged legacy name is never judged by the new format
  })
  it('salary', () => {
    expect(employeeSalaryError('', undefined, true)).not.toBe('')
    expect(employeeSalaryError(' ', 30000, false)).not.toBe('')
    expect(employeeSalaryError('', 0, false)).toBe('')
    expect(employeeSalaryError('0', 0, true)).toBe('')
  })
})

describe('Employee save', () => {
  async function setup() {
    await boot({ role: 'owner', path: '/home', adapter: devFixtureAdapter({ p6: true }) })
    for (let i = 0; i < 6; i++) await flushPromises()
    const es = useEmployeesStore()
    await es.load()
    return es
  }
  it('refuses a bad or duplicate new username and a blank salary; refuses renaming an existing login; saves a good one', async () => {
    const es = await setup()
    const first = es.rows[0] as Emp
    expect((await es.save('', blank({ username: 'Bad Name' }))).message).toMatch(/3 to 30/)
    expect((await es.save('', blank({ username: String(first.username).toUpperCase() }))).message).toMatch(/already used|3 to 30/)
    expect((await es.save('', blank({ salary: '' }))).message).toMatch(/salary/i)
    expect((await es.save(first._id, formOf(first, { username: 'someone.else' }))).message).toMatch(/cannot be changed/)
    let r = await es.save('', blank({}))
    if (r.needsConfirm) r = await es.save('', blank({}))
    expect(r.ok).toBe(true)
  })
})
