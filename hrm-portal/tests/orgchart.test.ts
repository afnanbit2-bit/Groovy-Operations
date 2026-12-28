import { describe, it, expect } from 'vitest'
import { buildOrg, NODE_H, NODE_W } from '@/logic/orgchart'
import { buildDirectory } from '@/logic/directory'
import type { EmployeeRecord, ProfileRecord, PublicPerson } from '@/data/types'

const P = (id: string, reportsTo = '', extra: Partial<PublicPerson> = {}): PublicPerson => ({ id, empId: '', username: id, name: id, title: '', department: '', grade: null, about: '', photoUrl: '', banner: null, askMe: [], reportsTo, ...extra })

describe('org chart tree', () => {
  it('no reportsTo anywhere: no hierarchy is invented', () => {
    const o = buildOrg([P('a'), P('b'), P('c')])
    expect(o.hasHierarchy).toBe(false)
    expect(o.nodes).toEqual([])
  })
  it('builds one tree: parents above children, links match, siblings do not overlap', () => {
    const o = buildOrg([P('ceo'), P('m1', 'ceo'), P('m2', 'ceo'), P('w1', 'm1'), P('w2', 'm1'), P('w3', 'm2')])
    expect(o.hasHierarchy).toBe(true)
    expect(o.nodes).toHaveLength(6)
    const at = Object.fromEntries(o.nodes.map((n) => [n.person.id, n]))
    expect(at.ceo.depth).toBe(0)
    expect(at.ceo.y).toBe(0)
    expect(at.m1.y).toBeGreaterThan(at.ceo.y + NODE_H)
    expect(at.w1.y).toBeGreaterThan(at.m1.y + NODE_H)
    expect(o.links).toHaveLength(5)
    const sameRow = o.nodes.filter((n) => n.depth === 2).sort((a, b) => a.x - b.x)
    for (let i = 1; i < sameRow.length; i++) expect(sameRow[i].x - sameRow[i - 1].x).toBeGreaterThanOrEqual(NODE_W)
    expect(Math.min(...o.nodes.map((n) => n.x))).toBe(0)
    expect(o.width).toBeGreaterThanOrEqual(NODE_W)
  })
  it('matches reportsTo by employee id, uid or username', () => {
    const o = buildOrg([P('uid-boss', '', { empId: 'EMP-1', username: 'boss' }), P('u2', 'EMP-1'), P('u3', 'BOSS'), P('u4', 'uid-boss')])
    expect(o.links).toHaveLength(3)
    expect(o.nodes.filter((n) => n.depth === 1)).toHaveLength(3)
  })
  it('several top people share one chart (a hidden joining root, rows start at 0)', () => {
    const o = buildOrg([P('a'), P('a1', 'a'), P('b'), P('b1', 'b')])
    expect(o.nodes.map((n) => n.depth).sort()).toEqual([0, 0, 1, 1])
    expect(Math.min(...o.nodes.map((n) => n.y))).toBe(0)
  })
  it('a missing parent, a self-parent and a loop are dropped and reported, not guessed', () => {
    const o = buildOrg([P('a', 'b'), P('b', 'a'), P('c', 'nobody'), P('d', 'd'), P('e'), P('f', 'e')])
    expect(o.hasHierarchy).toBe(true)
    expect(o.skipped.sort()).toEqual(['a', 'c', 'd'].sort())
    const ids = o.nodes.map((n) => n.person.id).sort()
    expect(ids).toContain('e')
    expect(ids).toContain('f')
    expect(ids).not.toContain('c')
    expect(ids).not.toContain('d')
  })
  it('only loops and missing parents: still no hierarchy', () => {
    expect(buildOrg([P('a', 'a'), P('b', 'zzz')]).hasHierarchy).toBe(false)
  })
})

const prof = (uid: string, username: string, extra: Partial<ProfileRecord> = {}): ProfileRecord => ({ uid, username, display_name: username.toUpperCase(), job_title: '', department: '', about: '', photo_url: '', name_color: '', banner: null, ask_me: [], reports_to: '', emp_id: '', ...extra })
const emp = (name: string, user_id: string, extra: Partial<EmployeeRecord> = {}): EmployeeRecord => ({ name, employee_name: user_id, user_id, designation: 'D', department: 'X', date_of_joining: '', attendance_device_id: '', shift_start: '', shift_end: '', grade: 'P2', status: 'active', reports_to: '', ...extra })

describe('public directory', () => {
  it('without employees (a worker): public fields only, no grade, nothing from employees', () => {
    const d = buildDirectory([prof('u1', 'sara', { job_title: 'T', about: 'A', ask_me: ['x', 'x', 'y'] })], null)
    expect(d[0]).toMatchObject({ id: 'u1', name: 'SARA', title: 'T', about: 'A', grade: null, askMe: ['x', 'y'] })
    expect(Object.keys(d[0]).sort()).toEqual(['about', 'askMe', 'banner', 'department', 'empId', 'grade', 'id', 'name', 'photoUrl', 'reportsTo', 'title', 'username'])
  })
  it('with employees (owner/manager): joins by username for the stored grade and reportsTo; lists employees without a profile; skips inactive', () => {
    const d = buildDirectory([prof('u1', 'sara')], [emp('EMP-1', 'sara', { grade: 'P3', reports_to: 'EMP-9' }), emp('EMP-2', 'noprofile'), emp('EMP-3', 'gone', { status: 'inactive' })])
    expect(d.find((p) => p.id === 'u1')).toMatchObject({ empId: 'EMP-1', grade: 3, reportsTo: 'EMP-9' })
    expect(d.map((p) => p.id).sort()).toEqual(['EMP-2', 'u1'])
  })
  it('an unreadable grade stays null, never a guessed P1', () => {
    const d = buildDirectory([prof('u1', 'sara')], [emp('EMP-1', 'sara', { grade: '' })])
    expect(d[0].grade).toBeNull()
  })
})

describe('resolveParents: deterministic rules', () => {
  const loop = [P('c', 'a'), P('a', 'b'), P('b', 'c'), P('z', 'b')]
  it('drops the lowest-id loop member link in either list order', async () => {
    const { resolveParents } = await import('@/logic/orgchart')
    for (const list of [loop, [...loop].reverse()]) {
      const r = resolveParents(list)
      expect(r.looped).toEqual(['a'])
      expect(r.parentOf.has('a')).toBe(false)
      expect(r.parentOf.get('z')).toBe('b')
    }
  })
  it('caps depth at 8 and reports the rest', async () => {
    const { resolveParents } = await import('@/logic/orgchart')
    const r = resolveParents(Array.from({ length: 10 }, (_, i) => P(`n${i + 1}`, i ? `n${i}` : '')))
    expect(r.tooDeep).toEqual(['n9', 'n10'])
    expect(buildOrg(Array.from({ length: 10 }, (_, i) => P(`n${i + 1}`, i ? `n${i}` : ''))).nodes).toHaveLength(8)
  })
  it('an id beats a username that equals it', async () => {
    const { resolveParents } = await import('@/logic/orgchart')
    const r = resolveParents([P('x', '', { username: 'zed' }), P('zed'), P('k', 'zed')])
    expect(r.resolve('zed')).toBe('zed')
  })
})
