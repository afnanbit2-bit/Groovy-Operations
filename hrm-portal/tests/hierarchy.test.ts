import { describe, it, expect } from 'vitest'
import { buildHierarchy, buildOrgCopy, deriveScope, descendantsOf, type HierEmployee, type Seat } from '@/logic/hierarchy'
import { configOf, buildDeptDoc } from '@/logic/departments'
import { SEED_EMPLOYEES, SEED_LEADS, SEED_SEATS } from './hierarchySeed'

const codes = (h: ReturnType<typeof buildHierarchy>) => h.issues.map((i) => i.code)

describe('buildHierarchy: the decided structure', () => {
  const h = buildHierarchy(SEED_EMPLOYEES, SEED_LEADS, SEED_SEATS)
  it('has no problems in the clean seed', () => expect(h.issues).toEqual([]))
  it('owners are top nodes, the manager sits under one', () => {
    expect(h.roots).toContain('own-a')
    expect(h.roots).toContain('own-b')
    expect(h.byId.get('mgr')!.parentId).toBe('own-a')
  })
  it('departments with a lead mark them; customer support has none, three equals under the manager', () => {
    expect(h.byId.get('cut-lead')!.lead).toBe(true)
    expect(h.byId.get('cut-2')!.lead).toBe(false)
    const sup = ['sup-1', 'sup-2', 'sup-3'].map((i) => h.byId.get(i)!)
    expect(sup.every((n) => !n.lead && n.parentId === 'mgr')).toBe(true)
  })
  it('seats: vacant in office 3, one undecided, four partners', () => {
    const seats = h.nodes.filter((n) => n.kind === 'seat')
    expect(seats.filter((s) => s.state === 'vacant').map((s) => s.office)).toEqual(['3', '3'])
    expect(seats.filter((s) => s.state === 'undecided')).toHaveLength(1)
    expect(seats.filter((s) => s.state === 'partner')).toHaveLength(4)
    expect(h.byId.get('mgr')!.children).toContain('seat-acct')
  })
  it('offices 1, 2 and 3 all appear', () => expect(new Set(h.nodes.map((n) => n.office).filter(Boolean))).toEqual(new Set(['1', '2', '3'])))
})

describe('old documents and bad data', () => {
  it('an employee with none of the new fields is a top node with no office and nothing breaks', () => {
    const h = buildHierarchy([{ id: 'x', name: 'Person Old' }, { id: 'y', name: 'Person Y', reportsTo: 'x' }])
    expect(h.byId.get('x')).toMatchObject({ parentId: null, office: '', lead: false, title: '', department: '' })
    expect(h.byId.get('y')!.parentId).toBe('x')
    expect(h.issues).toEqual([])
  })
  it('no leads, no seats, no employees', () => {
    expect(buildHierarchy([]).nodes).toEqual([])
    expect(buildHierarchy([{ id: 'a' }], undefined, undefined).roots).toEqual(['a'])
  })
  it('a cycle does not hang, is flagged, and the scope still answers', () => {
    const people: HierEmployee[] = [{ id: 'a', reportsTo: 'c' }, { id: 'b', reportsTo: 'a' }, { id: 'c', reportsTo: 'b' }]
    const h = buildHierarchy(people)
    expect(codes(h)).toContain('cycle')
    expect(h.nodes).toHaveLength(3)
    expect(deriveScope({ role: 'worker', key: 'b' }, people).ids.size).toBeGreaterThan(0)
    expect(descendantsOf('a', new Map([['a', 'b'], ['b', 'a']]))).toEqual(['b'])
  })
  it('a self link and a dangling reportsTo are flagged, not guessed', () => {
    const h = buildHierarchy([{ id: 'a', reportsTo: 'a' }, { id: 'b', reportsTo: 'ghost' }])
    expect(codes(h)).toEqual(['dangling-reports-to', 'dangling-reports-to'])
    expect(h.roots).toEqual(['a', 'b'])
  })
  it('reportsTo may be a username and an inactive person is left out', () => {
    const h = buildHierarchy([{ id: 'a', username: 'Boss' }, { id: 'b', reportsTo: 'boss' }, { id: 'c', status: 'inactive' }])
    expect(h.byId.get('b')!.parentId).toBe('a')
    expect(h.byId.has('c')).toBe(false)
  })
  it('a lead outside the department is allowed but flagged; an unknown lead is flagged', () => {
    const h = buildHierarchy(SEED_EMPLOYEES, { ...SEED_LEADS, Packing: 'cut-2', Dyeing: 'nobody' }, [])
    expect(codes(h)).toEqual(expect.arrayContaining(['lead-outside-department', 'lead-unknown-person']))
    expect(h.byId.get('cut-2')!.lead).toBe(false)
  })
  it('a partner with a login is flagged; bad office and bad seat state are flagged', () => {
    const emp: HierEmployee[] = [{ id: 'partner-print', username: 'printer', office: '9' }]
    const seats: Seat[] = [
      { id: 'partner-print', title: 'P', department: 'Partners', reportsTo: '', office: '', state: 'partner' },
      { id: 's2', title: 'S', department: 'D', reportsTo: '', office: '', state: 'maybe' as never },
    ]
    expect(codes(buildHierarchy(emp, {}, seats))).toEqual(expect.arrayContaining(['partner-has-login', 'bad-office', 'bad-seat-state']))
  })
  it('a vacant seat is filled by changing data only', () => {
    const before = buildHierarchy(SEED_EMPLOYEES, SEED_LEADS, SEED_SEATS)
    expect(before.byId.get('seat-acct')!.kind).toBe('seat')
    const employees = [...SEED_EMPLOYEES, { id: 'acct-1', name: 'Person A1', designation: 'Accountant', department: 'Finance', reportsTo: 'mgr', office: '3' }]
    const after = buildHierarchy(employees, SEED_LEADS, SEED_SEATS.filter((s) => s.id !== 'seat-acct'))
    expect(after.issues).toEqual([])
    expect(after.byId.has('seat-acct')).toBe(false)
    expect(after.byId.get('acct-1')).toMatchObject({ kind: 'person', title: 'Accountant', office: '3', parentId: 'mgr' })
    // forgetting to remove the seat is flagged and the person wins
    const both = buildHierarchy(employees, SEED_LEADS, [{ ...SEED_SEATS[0], id: 'acct-1' }])
    expect(codes(both)).toContain('seat-filled')
    expect(both.byId.get('acct-1')!.kind).toBe('person')
  })
})

describe('deriveScope', () => {
  it('owners see all', () => {
    const s = deriveScope({ role: 'owner', key: 'own-a' }, SEED_EMPLOYEES)
    expect(s.kind).toBe('all')
    expect(s.ids.size).toBe(SEED_EMPLOYEES.length)
  })
  it('the manager sees their branch (themself and everyone below, several levels)', () => {
    const s = deriveScope({ role: 'manager', key: 'mgr' }, SEED_EMPLOYEES)
    expect(s.kind).toBe('branch')
    expect(s.ids.has('cut-3')).toBe(true)
    expect(s.ids.has('mgr')).toBe(true)
    expect(s.ids.has('own-a')).toBe(false)
    expect(s.ids.has('old-1')).toBe(false)
  })
  it('a lead sees their team; a person with nobody below sees themself; unknown viewer sees only the key', () => {
    expect([...deriveScope({ role: 'worker', key: 'cut-lead' }, SEED_EMPLOYEES).ids].sort()).toEqual(['cut-2', 'cut-3', 'cut-lead'])
    expect(deriveScope({ role: 'worker', key: 'sup-1' }, SEED_EMPLOYEES)).toMatchObject({ kind: 'self' })
    expect([...deriveScope({ role: 'worker', key: 'zzz' }, SEED_EMPLOYEES).ids]).toEqual(['zzz'])
  })
  it('works with no hierarchy data at all (old documents): everyone is self', () => {
    expect(deriveScope({ role: 'manager', key: 'a' }, [{ id: 'a' }, { id: 'b' }]).kind).toBe('self')
  })
})

describe('buildOrgCopy: the worker copy', () => {
  const copy = buildOrgCopy(SEED_EMPLOYEES, SEED_LEADS, SEED_SEATS, 'owner', 1)
  it('holds only the whitelisted keys and none of the pay or personal values', () => {
    for (const n of copy.nodes) expect(Object.keys(n).sort()).toEqual(['department', 'id', 'lead', 'name', 'office', 'reportsTo', 'title'])
    const text = JSON.stringify(copy)
    for (const bad of ['99999', 'P3', '00000-0000000-0', '0000-0000000', 'XX00', 'basicSalary', 'paygrade', 'cnic', 'phone', 'bankAccount', 'username', 'status']) expect(text).not.toContain(bad)
  })
  it('carries the tree, the leads and the seats list', () => {
    expect(copy.nodes.find((n) => n.id === 'cut-2')).toMatchObject({ reportsTo: 'cut-lead', lead: false })
    expect(copy.nodes.find((n) => n.id === 'cut-lead')!.lead).toBe(true)
    expect(copy.leads).toEqual(SEED_LEADS)
    expect(copy.seats).toHaveLength(7)
    expect(copy.nodes.some((n) => n.id.startsWith('seat') || n.id.startsWith('partner'))).toBe(false)
  })
  it('is small: well under 10 KB for the whole seed', () => expect(JSON.stringify(copy).length).toBeLessThan(10_000))
})

describe('settings/hrm_departments: leads and seats ride along', () => {
  it('an old document reads as before; leads and seats survive a rebuild', () => {
    expect(configOf({ names: ['A'] })).toEqual({ names: ['A'], shifts: {}, custom: {} })
    const cfg = configOf({ names: ['A'], leads: SEED_LEADS, seats: SEED_SEATS })
    expect(cfg.leads).toEqual(SEED_LEADS)
    const doc = buildDeptDoc(cfg.names, 'o', 1, undefined, { leads: cfg.leads, seats: cfg.seats })
    expect(doc.leads).toEqual(SEED_LEADS)
    expect(doc.seats).toHaveLength(7)
    expect(buildDeptDoc(['A'], 'o', 1)).toEqual({ names: ['A'], updatedBy: 'o', updatedAt: 1 })
  })
})
