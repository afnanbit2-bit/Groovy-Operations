import { describe, it, expect } from 'vitest'
import { FakeAdapter } from '@/data/fakeAdapter'
import { ScopedStore, ScopeError } from '@/data/scope'
import { REGISTRY, doctypeDef, fromStored, toStored } from '@/data/registry'
import type { Actor } from '@/data/types'

const seed = () => ({
  employees: {
    'EMP-1': { name: 'Sara Ahmed', username: 'sara', designation: 'Merch', department: 'M', paygrade: 'P3', joinDate: '2022-03-14', cnic: '3520112345671', basicSalary: 62000 },
    'EMP-2': { name: 'Bilal Khan', username: 'bilal', paygrade: 'P4', basicSalary: 85000 },
  },
  payslips: { s1: { employeeId: 'EMP-1', net: 1 }, s2: { employeeId: 'EMP-2', net: 2 } },
  user_profiles: { u1: { uid: 'u1', username: 'sara', displayName: 'Sara', about: 'hi' }, u2: { uid: 'u2', username: 'bilal', displayName: 'Bilal' } },
})
const worker = (over: Partial<Actor> = {}): Actor => ({ role: 'worker', uid: 'u1', username: 'sara', empId: 'EMP-1', ...over })
const mk = (a: Actor, f = new FakeAdapter(seed())) => ({ f, s: new ScopedStore(f, a) })

describe('registry maps Frappe-style doctypes to our collections and fields', () => {
  it('known doctypes point at the real collections', () => {
    expect(Object.fromEntries(Object.values(REGISTRY).map((d) => [d.doctype, d.collection]))).toEqual({
      Employee: 'employees', 'User Profile': 'user_profiles', 'User Account': 'user_accounts', 'Salary Slip': 'payslips', 'Leave Application': 'leave_requests',
      'Advance Request': 'advance_requests', 'Attendance Request': 'attendance_requests', 'Kiosk Request': 'kiosk_requests', 'Shift Request': 'shift_requests', Announcement: 'announcements',
      'Announcement Read': 'announcement_reads', Notification: 'hrm_notifications', 'Staff Directory': 'staff_directory', Policy: 'hrm_policies', 'Public Holidays': 'hrm_public', 'Public Org': 'hrm_public', 'Public Birthdays': 'hrm_public', 'Public Shifts': 'hrm_public',
      'Employee Staff': 'employees', 'Attendance Correction': 'attendance_corrections', 'Attendance Excuse': 'attendance_excuses', 'Leave Adjustment': 'leave_adjustments', 'Overtime Approval': 'overtime_approvals', 'Policy Change Log': 'policy_change_log',
      'Job Opening': 'job_openings', 'Job Applicant': 'job_applicants', Interview: 'interviews', 'Onboarding Task': 'onboarding_tasks', 'Department List': 'settings',
      'Employee Record': 'employees', 'Increment Log': 'increment_logs', Loan: 'loans', 'Loan Limit': 'loan_limits', 'Loan Request': 'loan_requests', 'Employee Exit': 'employee_exits', 'Pay Rate': 'pay_rates', Activity: 'activity',
      'Payslip Record': 'payslips', 'Payroll Run': 'payroll_runs', 'Employee Purchase': 'employee_purchases', 'Piece Paid': 'piece_paid', 'Gate Pass': 'gatepasses', 'Purchase Order': 'pos', 'Discount Ladder': 'hrm_discounts', 'Policy Public': 'hrm_policy_public',
    })
  })
  it('translates stored fields to portal names and drops what is not registered (no CNIC, no salary)', () => {
    const e = fromStored<Record<string, unknown>>('Employee', { id: 'EMP-1', ...seed().employees['EMP-1'] })
    expect(e).toEqual({ name: 'EMP-1', employee_name: 'Sara Ahmed', user_id: 'sara', designation: 'Merch', department: 'M', grade: 'P3', date_of_joining: '2022-03-14' })
    expect(JSON.stringify(e)).not.toMatch(/3520112345671|62000/)
  })
  it('toStored refuses an unregistered field and unknown doctypes throw', () => {
    expect(toStored('User Profile', { about: 'x', photo_url: 'y' })).toEqual({ about: 'x', photoUrl: 'y' })
    expect(() => toStored('User Profile', { cnic: '1' })).toThrow(/not registered/)
    expect(() => doctypeDef('Nope')).toThrow(/Unknown doctype/)
  })
})

describe('scope: a worker session never constructs a collection-wide query', () => {
  it('Employee: a worker list is forced to their own username (one record), never the collection', async () => {
    const { s } = mk(worker())
    const plan = await s.planList('Employee')
    expect(plan.where).toEqual([{ field: 'username', op: '==', value: 'sara' }])
    expect(plan.opts.broad).toBeUndefined()
    expect(plan.opts.limit).toBe(1)
  })
  it('Employee: filtering for someone else is refused', async () => {
    const { s } = mk(worker())
    await expect(s.planList('Employee', { user_id: 'bilal' })).rejects.toBeInstanceOf(ScopeError)
  })
  it('Salary Slip: forced to employeeId == own empId; another empId is refused; no empId known is refused', async () => {
    const { s } = mk(worker())
    expect((await s.planList('Salary Slip')).where).toEqual([{ field: 'employeeId', op: '==', value: 'EMP-1' }])
    await expect(s.planList('Salary Slip', { employee: 'EMP-2' })).rejects.toBeInstanceOf(ScopeError)
    const noEmp = mk(worker({ empId: null, username: null }))
    await expect(noEmp.s.planList('Salary Slip')).rejects.toBeInstanceOf(ScopeError)
  })
  it('Salary Slip list returns only the worker\'s own slips from the fake store', async () => {
    const { s, f } = mk(worker())
    const rows = await s.list<{ name: string }>('Salary Slip')
    expect(rows.map((r) => r.name)).toEqual(['s1'])
    expect(f.calls.every((c) => c.op !== 'query' || (c.where?.length ?? 0) > 0)).toBe(true)
  })
  it('empId is resolved from employees.username when no claim exists, by a filtered query only', async () => {
    const { s, f } = mk(worker({ empId: null }))
    const plan = await s.planList('Salary Slip')
    expect(plan.where).toEqual([{ field: 'employeeId', op: '==', value: 'EMP-1' }])
    const q = f.calls.filter((c) => c.op === 'query')
    expect(q).toHaveLength(1)
    expect(q[0].where).toEqual([{ field: 'username', op: '==', value: 'sara' }])
  })
  it('a worker may read the user_profiles directory (scope all), flagged broad', async () => {
    const { s } = mk(worker())
    const plan = await s.planList('User Profile')
    expect(plan.opts.broad).toBe(true)
    expect((await s.list('User Profile')).length).toBe(2)
  })
  it('get(): a worker reads their own Employee doc, never another', async () => {
    const { s } = mk(worker())
    expect((await s.get<{ employee_name: string }>('Employee', 'EMP-1'))?.employee_name).toBe('Sara Ahmed')
    await expect(s.get('Employee', 'EMP-2')).rejects.toBeInstanceOf(ScopeError)
    await expect(s.get('Salary Slip', 's2')).rejects.toBeInstanceOf(ScopeError) // ownership of a slip cannot be proven by id
  })
  it('getOwn(Employee) is a single get by empId', async () => {
    const { s, f } = mk(worker())
    expect((await s.getOwn<{ grade: string }>('Employee'))?.grade).toBe('P3')
    expect(f.calls).toEqual([{ op: 'get', collection: 'employees', id: 'EMP-1' }])
  })
  it('team scope needs an explicit short list', async () => {
    REGISTRY.__team = { doctype: '__team', collection: 'x', scope: 'team', fields: { employee: 'employeeId' }, own: { kind: 'field', field: 'employeeId' } }
    try {
      const { s } = mk(worker())
      await expect(s.planList('__team')).rejects.toBeInstanceOf(ScopeError)
      expect((await s.planList('__team', {}, { teamIds: ['a', 'b'] })).where).toEqual([{ field: 'employeeId', op: 'in', value: ['a', 'b'] }])
      await expect(s.planList('__team', {}, { teamIds: Array.from({ length: 11 }, (_, i) => 'e' + i) })).rejects.toBeInstanceOf(ScopeError)
    } finally {
      delete REGISTRY.__team
    }
  })
  it('the adapter itself refuses a collection-wide query that is not flagged broad', async () => {
    const f = new FakeAdapter(seed())
    await expect(f.query('employees', [])).rejects.toThrow(/collection-wide/)
  })
  it('owner and manager sessions may list a collection', async () => {
    for (const role of ['owner', 'manager'] as const) {
      const { s } = mk({ role, uid: 'o', username: 'o', empId: null })
      const plan = await s.planList('Employee')
      expect(plan.opts.broad).toBe(true)
      expect((await s.list('Employee')).length).toBe(2)
    }
  })
})

describe('writes: only the own user_profiles doc, only registered writable fields, merged', () => {
  it('saveOwn writes user_profiles/{uid} with merge and the identity fields', async () => {
    const { s, f } = mk(worker())
    await s.saveOwn('User Profile', { about: 'Hello', ask_me: ['A'], banner: { a: '#111111', b: '#222222' }, photo_url: '' })
    const sets = f.calls.filter((c) => c.op === 'set')
    expect(sets).toHaveLength(1)
    expect(sets[0].collection).toBe('user_profiles')
    expect(sets[0].id).toBe('u1')
    expect(Object.keys(sets[0].data!).sort()).toEqual(['about', 'askMe', 'banner', 'photoUrl', 'uid', 'updatedAt', 'username'])
    expect(f.peek('user_profiles', 'u1')).toMatchObject({ displayName: 'Sara', about: 'Hello', uid: 'u1' }) // merged: displayName kept
  })
  it('refuses fields outside the list (name, title, department, reportsTo) and other doctypes', async () => {
    const { s, f } = mk(worker())
    for (const k of ['display_name', 'job_title', 'department', 'reports_to', 'emp_id', 'uid']) await expect(s.saveOwn('User Profile', { [k]: 'x' })).rejects.toBeInstanceOf(ScopeError)
    await expect(s.saveOwn('Employee', { grade: 'P5' })).rejects.toBeInstanceOf(ScopeError)
    await expect(s.saveOwn('Salary Slip', { employee: 'x' })).rejects.toBeInstanceOf(ScopeError)
    expect(f.calls.filter((c) => c.op === 'set')).toHaveLength(0)
  })
  it('refuses to write with no identity', async () => {
    const { s } = mk(worker({ uid: null }))
    await expect(s.saveOwn('User Profile', { about: 'x' })).rejects.toBeInstanceOf(ScopeError)
  })
})
