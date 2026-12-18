// Phase 3 data layer: the attendance source is read-only, the new write gates, and the new ScopedStore doors.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { RtdbAttendanceSource, FakeAttendanceSource } from '@/data/attendanceSource'
import { gateAdapter, GATED, FeatureOffError } from '@/data/gate'
import { FakeAdapter } from '@/data/fakeAdapter'
import { ScopedStore, ScopeError } from '@/data/scope'
import { devAttendanceSource } from '@/data/devAttendance'
import type { FeatureKey } from '@/config/flags'

const WRITE_NAMES = ['set', 'push', 'update', 'remove', 'transaction', 'runTransaction', 'setWithPriority', 'onDisconnect', 'write', 'delete', 'add']
const protoKeys = (o: object) => Object.getOwnPropertyNames(Object.getPrototypeOf(o))

describe('the attendance source is read-only', () => {
  it('exposes only getDay, getPerson, getLive, getMeta (real and fake)', () => {
    const real = protoKeys(new RtdbAttendanceSource()).filter((k) => k !== 'constructor')
    expect(real.sort()).toEqual(['getDay', 'getLive', 'getMeta', 'getPerson', 'read'].sort())
    const fake = protoKeys(new FakeAttendanceSource()).filter((k) => k !== 'constructor')
    expect(fake.sort()).toEqual(['getDay', 'getLive', 'getMeta', 'getPerson'].sort())
    for (const o of [new RtdbAttendanceSource(), new FakeAttendanceSource(), devAttendanceSource()]) for (const w of WRITE_NAMES) expect((o as unknown as Record<string, unknown>)[w]).toBeUndefined()
  })
  it('the module imports only ref and get from firebase/database, never a write function', () => {
    const src = readFileSync(resolve(__dirname, '../src/data/attendanceSource.ts'), 'utf8')
    const imp = [...src.matchAll(/import\s*\{([^}]*)\}\s*from\s*'firebase\/database'/g)].map((m) => m[1].split(',').map((x) => x.trim().replace(/^type\s+/, '')).filter(Boolean))
    expect(imp.flat().sort()).toEqual(['Database', 'get', 'getDatabase', 'ref'].sort())
    const code = src.slice(0, src.indexOf('export class FakeAttendanceSource')).split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')
    expect(code).not.toMatch(/\b(set|push|update|remove|runTransaction|onDisconnect)\s*\(/)
  })
  it('validates its arguments before building a path', async () => {
    const s = new RtdbAttendanceSource()
    const bad = async (f: () => unknown) => { try { await f(); return false } catch { return true } }
    expect(await bad(() => s.getDay('2026-12-1'))).toBe(true)
    expect(await bad(() => s.getDay('../x'))).toBe(true)
    expect(await bad(() => s.getPerson('2026-12-01', '../../etc'))).toBe(true)
  })
  it('a fake read is recorded; getDay and getPerson differ in what they ask for; an outage is an error, not "nobody"', async () => {
    const f = new FakeAttendanceSource({ '2026-12-01': { '5': { a: { time: '09:00', type: 'in' } }, '6': { b: { time: '09:10', type: 'in' } } } })
    expect(Object.keys((await f.getDay('2026-12-01'))!)).toEqual(['5', '6'])
    expect(Object.keys((await f.getPerson('2026-12-01', '5'))!)).toEqual(['a'])
    expect(await f.getDay('2026-12-02')).toBeNull()
    f.failDays.add('2026-12-03')
    await expect(f.getDay('2026-12-03')).rejects.toThrow()
    expect(f.calls.map((c) => c.op)).toEqual(['day', 'person', 'day', 'day'])
  })
})

describe('the write gates', () => {
  const mk = (on: FeatureKey[]) => {
    const inner = new FakeAdapter({ hrm_policies: { main: { x: 1 } }, overtime_approvals: {}, attendance_corrections: {}, attendance_excuses: {}, policy_change_log: {}, hrm_notifications: { n: {} } })
    return { inner, g: gateAdapter(inner, () => 'owner', (k) => on.includes(k)) }
  }
  it('reads are always allowed, writes are refused with the flag off', async () => {
    const { g } = mk([])
    for (const c of ['hrm_policies', 'overtime_approvals', 'attendance_corrections', 'attendance_excuses', 'policy_change_log']) {
      await expect(g.query(c, [{ field: 'x', op: '==', value: 1 }])).resolves.toBeDefined()
      await expect(g.set(c, 'x', {}, { merge: false })).rejects.toBeInstanceOf(FeatureOffError)
      await expect(g.add(c, {})).rejects.toBeInstanceOf(FeatureOffError)
      await expect(g.update(c, 'x', {})).rejects.toBeInstanceOf(FeatureOffError)
    }
    await expect(g.get('hrm_policies', 'main')).resolves.toBeTruthy()
  })
  it('each collection answers to its own flag', async () => {
    expect(GATED.hrm_policies.feature).toBe('shiftSettingsWrite')
    expect(GATED.policy_change_log.feature).toBe('shiftSettingsWrite')
    expect(GATED.overtime_approvals.feature).toBe('overtimeWrite')
    expect(GATED.attendance_corrections.feature).toBe('correctionsWrite')
    expect(GATED.attendance_excuses.feature).toBe('correctionsWrite')
    const { g, inner } = mk(['overtimeWrite'])
    await g.set('overtime_approvals', 'a', { v: 1 }, { merge: false })
    await expect(g.set('attendance_corrections', 'a', {}, { merge: false })).rejects.toBeInstanceOf(FeatureOffError)
    expect(inner.calls.filter((c) => c.op === 'set').map((c) => c.collection)).toEqual(['overtime_approvals'])
  })
  it('the notification bell is NOT gated (readBy updates keep working)', async () => {
    expect(GATED.hrm_notifications).toBeUndefined()
    const { g } = mk([])
    await expect(g.update('hrm_notifications', 'n', { readBy: ['x'] })).resolves.toBeUndefined()
  })
})

describe('ScopedStore: the Phase 3 doors', () => {
  const owner = { role: 'owner' as const, uid: 'u', username: 'afnan', empId: null, email: 'a@x' }
  const worker = { role: 'worker' as const, uid: 'w', username: 'sara', empId: 'EMP-1', email: 's@x' }
  it('listRange is staff only, and is a bounded range read on the stored field', async () => {
    const f = new FakeAdapter({ attendance_corrections: { a: { date: '2026-12-01' }, b: { date: '2026-12-09' }, c: { date: '2027-01-01' } } })
    const rows = await new ScopedStore(f, owner).listRange<any>('Attendance Correction', 'date', '2026-12-01', '2026-12-31')
    expect(rows.map((r) => r.date).sort()).toEqual(['2026-12-01', '2026-12-09'])
    await expect(new ScopedStore(f, worker).listRange('Attendance Correction', 'date', '2026-12-01', '2026-12-31')).rejects.toBeInstanceOf(ScopeError)
  })
  it('updateStaff patches only whitelisted keys; addStaff only on appendable doctypes; a worker cannot do either', async () => {
    const f = new FakeAdapter({ hrm_policies: { main: { a: 1 } } })
    const s = new ScopedStore(f, owner)
    await s.updateStaff('Policy', 'main', { shiftTemplates: {}, lastUpdatedBy: 'x', lastUpdatedAt: 1 })
    await expect(s.updateStaff('Policy', 'main', { paygrades: {} })).rejects.toBeInstanceOf(ScopeError) // Phase 6 opens the POLICY_DEFS cards (single keys); grade bands, loan table, order and ladder stay in the main app
    await expect(s.updateStaff('Employee', 'e', { x: 1 })).rejects.toBeInstanceOf(ScopeError)
    const id = await s.addStaff('Policy Change Log', (i) => ({ id: i }))
    expect(id).toHaveLength(20)
    await expect(s.addStaff('Employee Staff', () => ({}))).rejects.toBeInstanceOf(ScopeError)
    const w = new ScopedStore(f, worker)
    await expect(w.updateStaff('Policy', 'main', { shiftTemplates: {} })).rejects.toBeInstanceOf(ScopeError)
    await expect(w.addStaff('Policy Change Log', () => ({}))).rejects.toBeInstanceOf(ScopeError)
  })
})
