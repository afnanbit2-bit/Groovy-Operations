// The ported exit decisions (src/logic/exits.ts) against the ORIGINAL js/hrm-exit.js, loaded in a fresh vm context: policy, validation, the
// builders for start / edit / move / tick / close, the checklist rule and the gratuity table parser. Same inputs, same answers.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'
import * as X from '@/logic/exits'

const root = resolve(__dirname, '../..')
function load(file: string): Record<string, any> {
  const module = { exports: {} as Record<string, any> }
  runInNewContext(readFileSync(resolve(root, file), 'utf8'), { module, console, Date, Math, JSON, Object, Array, String, Number, isNaN, parseInt, parseFloat, RegExp, Set, Map, setTimeout, clearTimeout })
  return module.exports
}
const O = load('js/hrm-exit.js')
const j = (x: unknown) => JSON.parse(JSON.stringify(x === undefined ? null : x))

const POLS: any[] = [undefined, null, {}, { exitActive: true }, { exitActive: 'true' }, { exitActive: true, exitNoticeDays: 30 }, { exitActive: true, exitNoticeDays: -1, leaveEncashOnExit: true },
  { exitActive: true, exitNoticeDays: 400, gratuityRule: { enabled: true, rows: [{ minYears: 1, daysPerYear: 15 }] } }, { exitActive: false, gratuityRule: 'x' }]
const EMPS: any[] = [null, {}, { _id: 'e1', name: 'Sana', status: 'active', joinDate: '2024-01-01' }, { _id: 'e2', name: 'Bilal', status: 'inactive' }, { id: 'e3', name: 'Zed', status: 'active', loanBalance: 5000, advanceBalance: 2000 },
  { _id: 'e4', name: 'Z', status: 'active', loanBalance: 0, advanceBalance: 0 }]
const INPUTS: any[] = [undefined, {}, { type: 'resignation', lastWorkingDay: '2026-12-31', reason: 'Moving city', noticeGivenDate: '2026-12-01' },
  { type: 'termination', lastWorkingDay: '2026-12-10', reason: 'abc' }, { type: 'bad', lastWorkingDay: '2026-12-31', reason: 'Long enough reason' },
  { type: 'other', lastWorkingDay: '2027-02-30', reason: 'Long enough reason' }, { type: 'end_of_contract', lastWorkingDay: '2026-12-20', reason: 'Contract ends', noticeGivenDate: '2026-12-25', noticeNote: 'x' },
  { type: 'resignation', lastWorkingDay: '2030-01-01', reason: 'r'.repeat(301) }]
const TODAYS = ['2026-12-17', '2026-12-25', '2024-02-29', undefined]
const EXISTING: any[] = [null, { status: 'void' }, { status: 'draft' }, { status: 'closed' }]

describe('exits parity', () => {
  it('tables and labels', () => {
    for (const k of ['HEXIT_USERS', 'HEXIT_TYPES', 'HEXIT_TYPE_LABEL', 'HEXIT_STATUSES', 'HEXIT_NEXT', 'HEXIT_CHECK', 'HEXIT_POLICY_KEYS', 'HEXIT_AUDIT_MAX', 'HEXIT_NOTE_MIN', 'HEXIT_REASON_MIN']) expect(j((X as any)[k])).toEqual(j(O[k]))
    for (const u of ['afnan', 'ammar', 'mustafa', 'arfat', '', null, undefined, 'AFNAN']) expect(X.hexitCan(u as any)).toBe(O.hexitCan(u))
    for (const s of [...O.HEXIT_STATUSES, 'x', undefined, null]) { expect(X.hexitStatusLabel(s as any)).toBe(O.hexitStatusLabel(s)) }
    for (const t of [...O.HEXIT_TYPES, 'x', undefined]) expect(X.hexitTypeLabel(t as any)).toBe(O.hexitTypeLabel(t))
  })
  it('policy and gratuity', () => {
    for (const p of POLS) expect(j(X.hexitPolicy(p))).toEqual(j(O.hexitPolicy(p)))
    for (const v of [undefined, null, 'x', {}, { enabled: true, rows: [{ minYears: 1, daysPerYear: 15 }] }, { enabled: true, rows: [{ minYears: 5, daysPerYear: 20 }, { minYears: 1, daysPerYear: 10 }] }, { rows: 'x' }]) expect(j(X.hexitGratuityRule(v))).toEqual(j(O.hexitGratuityRule(v)))
    for (const t of ['', '1,15\n5,20', '1,15\n1,20', 'x', '1,15\n\n5', '-1,5', '3,0.5', '1;15', '2,30\n1,10']) expect(j(X.hexitGratuityParse(t))).toEqual(j(O.hexitGratuityParse(t)))
    const rows = [{ minYears: 1, daysPerYear: 15 }, { minYears: 5, daysPerYear: 20 }]
    expect(X.hexitGratuityText(rows as any)).toBe(O.hexitGratuityText(rows))
    expect(X.hexitGratuityText(undefined as any)).toBe(O.hexitGratuityText(undefined))
  })
  it('validate and build', () => {
    let n = 0
    for (const pol of POLS) for (const emp of EMPS) for (const input of INPUTS) for (const today of TODAYS) for (const existing of EXISTING) {
      const ctxA = { policy: X.hexitPolicy(pol), today, existing, emp }
      const ctxB = { policy: O.hexitPolicy(pol), today, existing, emp }
      expect(j(X.hexitValidate(input, ctxA))).toEqual(j(O.hexitValidate(input, ctxB)))
      expect(j(X.hexitBuild(emp, input, 'afnan', 'Afnan', 1766000000000, ctxA))).toEqual(j(O.hexitBuild(emp, input, 'afnan', 'Afnan', 1766000000000, ctxB)))
      n++
    }
    expect(n).toBeGreaterThan(1000)
  })
  const mk = (status: string, extra: any = {}) => {
    const emp = { _id: 'e1', name: 'Sana', status: 'active' }
    const b = O.hexitBuild(emp, { type: 'resignation', lastWorkingDay: '2026-12-31', reason: 'Moving city', noticeGivenDate: '2026-12-01' }, 'afnan', 'Afnan', 1766000000000, { policy: O.hexitPolicy({ exitActive: true }), today: '2026-12-17', existing: null })
    return Object.assign({ _id: 'e1' }, b.data, { status }, extra)
  }
  it('edit / move / tick builders', () => {
    const pol = [O.hexitPolicy({ exitActive: true }), O.hexitPolicy({}), O.hexitPolicy({ exitActive: true, exitNoticeDays: 30 })]
    const prevs: any[] = [null, mk('draft'), mk('notice'), mk('clearance'), mk('settled', { settlement: { state: 'approved', figures: { loan: { outstanding: 0 }, advance: { outstanding: 0 } } } }), mk('closed'), mk('void', { voidReason: 'mistake' }),
      mk('settled', { settlement: { state: 'prepared' } })]
    const emps: any[] = [undefined, { _id: 'e1', name: 'Sana', status: 'active', loanBalance: 3000, advanceBalance: 0 }, { _id: 'e1', name: 'Sana', status: 'inactive' }, { _id: 'e1', name: 'Sana', status: 'active' }]
    let n = 0
    for (const p of pol) for (const prev of prevs) for (const emp of emps) for (const today of ['2026-12-17', '2027-01-05']) {
      const ctx = { policy: p, today, emp }
      for (const by of ['afnan', 'arfat']) {
        for (const input of INPUTS.slice(0, 4)) {
          expect(j(X.hexitEditBuild(prev, input, by, 'N', 1766000001000, ctx))).toEqual(j(O.hexitEditBuild(prev, input, by, 'N', 1766000001000, ctx)))
        }
        for (const to of [...O.HEXIT_STATUSES, 'x']) for (const note of ['', 'short', 'A proper note here', 'n'.repeat(301)]) {
          expect(j(X.hexitStatusBuild(prev, to, note, by, 'N', 1766000002000, ctx))).toEqual(j(O.hexitStatusBuild(prev, to, note, by, 'N', 1766000002000, ctx)))
        }
        for (const key of [...O.HEXIT_CHECK.map((c: any) => c.key), 'zzz']) for (const done of [true, false]) for (const note of ['', 'recovered from final settlement']) {
          expect(j(X.hexitTickBuild(prev, key, done, note, by, 'N', 1766000003000, ctx))).toEqual(j(O.hexitTickBuild(prev, key, done, note, by, 'N', 1766000003000, ctx)))
        }
        for (const note of ['', 'balance written off by owner']) expect(j(X.hexitCloseBuild(prev, note, by, 'N', 1766000004000, ctx))).toEqual(j(O.hexitCloseBuild(prev, note, by, 'N', 1766000004000, ctx)))
      }
      expect(X.hexitChecklistDone(prev)).toBe(O.hexitChecklistDone(prev))
      n++
    }
    expect(n).toBeGreaterThan(100)
  })
  it('checklist helpers and audit cap', () => {
    expect(j(X.hexitChecklistNew())).toEqual(j(O.hexitChecklistNew()))
    const full = mk('draft', { audit: Array.from({ length: 80 }, (_, i) => ({ action: 'x' + i, at: i })) })
    const ctx = { policy: O.hexitPolicy({ exitActive: true }), today: '2026-12-17' }
    expect(j(X.hexitStatusBuild(full, 'notice', '', 'afnan', 'A', 1, ctx))).toEqual(j(O.hexitStatusBuild(full, 'notice', '', 'afnan', 'A', 1, ctx)))
  })
})
