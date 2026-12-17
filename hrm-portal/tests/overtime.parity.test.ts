import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'
import * as O from '@/logic/overtime'
import * as S from '@/logic/shifts'

// js/hrm-overtime.js (hovtStatusText, hovtRows, hovtRowState) against the port, with the original hrm-shifts.js in the same context.
const root = resolve(__dirname, '../..')
const sandbox: Record<string, any> = { module: { exports: {} }, console, Date, Math, JSON, Object, Array, String, Number, RegExp, Set, Map, isNaN } // eslint-disable-line @typescript-eslint/no-explicit-any
runInNewContext(readFileSync(resolve(root, 'js/hrm-shifts.js'), 'utf8') + '\n' + readFileSync(resolve(root, 'js/hrm-overtime.js'), 'utf8'), sandbox)
const H = { ...sandbox.module.exports, hshiftPolicy: sandbox.hshiftPolicy }
const j = (x: unknown) => JSON.parse(JSON.stringify(x === undefined ? null : x))

describe('overtime list parity', () => {
  const pols = [{}, { overtimeActive: true }, { overtimeActive: true, overtimeFrom: '2026-12-01' }, { overtimeActive: true, overtimeFrom: '2026-12-01', shiftTemplatesActive: true }]
  it('status text', () => pols.forEach((p) => expect(O.statusText(S.shiftPolicy(p))).toBe(H.hovtStatusText(H.hshiftPolicy(p)))))
  const emps = [{ _id: 'a', name: 'B Name' }, { _id: 'b', name: 'A Name' }, { _id: 'c', name: 'C' }]
  const byEmp = {
    a: { otDays: [{ d: '2026-12-02', m: 60, k: 'weekday', last: '18:30' }, { d: '2026-12-05', m: 45, k: 'sunday', last: '19:00' }] },
    b: { otDays: [{ d: '2026-12-05', m: 30, k: 'weekday', last: '18:00' }] },
    c: {},
  }
  const aps = { 'a|2026-12-02': { status: 'approved', approvedMinutes: 90, byName: 'Mustafa' }, 'b|2026-12-05': { status: 'rejected', by: 'afnan' }, 'a|2026-12-05': { status: 'approved', approvedMinutes: 15, by: 'ammar' } }
  it('rows (order) and row state', () => {
    for (const ap of [null, aps]) {
      const mine = O.rows(byEmp as any, emps, ap as any)
      const orig = H.hovtRows({ byEmp }, emps, ap)
      expect(j(mine)).toEqual(j(orig))
      expect(mine.map((r) => O.rowState(r))).toEqual(orig.map((r: unknown) => H.hovtRowState(r)))
    }
  })
  it('kind labels', () => expect(O.KIND_TEXT).toEqual({ weekday: '', sunday: 'Sunday work', holiday: 'Holiday work' }))
})
