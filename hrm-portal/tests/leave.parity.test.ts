import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'
import * as L from '@/logic/leave'

// The ORIGINALS, loaded from the main app's own source (js/hrm-shifts.js for the holiday guard, js/hrm-leave.js for the rest), in one
// context so hleaveHolidayFn sees hshiftPolicy exactly as it does in the browser's shared scope.
const root = resolve(__dirname, '../..')
const src = readFileSync(resolve(root, 'js/hrm-shifts.js'), 'utf8') + '\n' + readFileSync(resolve(root, 'js/hrm-leave.js'), 'utf8')
const O = runInNewContext(
  src +
    '\n;({hleavePolicy,hleaveActiveOn,hleaveHolidayFn,hleaveCountDays,hleaveDaysInYear,hleaveUsed,hleaveBalance,hleaveValidate,hleaveBuild,hleaveDecideBuild,hleaveCan,hleaveIsPaid,hleaveTypeLabel,HLEAVE_USERS,HLEAVE_TYPES})',
  {},
) as Record<string, (...a: unknown[]) => unknown> & { HLEAVE_USERS: string[]; HLEAVE_TYPES: string[] }
const j = (x: unknown) => JSON.parse(JSON.stringify(x === undefined ? null : x))

describe('constants equal the original', () => {
  it('approvers and types', () => {
    expect([...L.LEAVE_APPROVERS]).toEqual(O.HLEAVE_USERS)
    expect([...L.LEAVE_TYPES]).toEqual(O.HLEAVE_TYPES)
  })
  it('can / paid / label on every kind of input', () => {
    for (const u of ['afnan', 'ammar', 'mustafa', 'arfat', '', null, undefined, 5, 'AFNAN']) expect(L.leaveCan(u)).toBe(O.hleaveCan(u))
    for (const t of ['annual', 'casual', 'sick', 'unpaid', 'maternity', '', null, undefined]) {
      expect(L.leaveIsPaid(t)).toBe(O.hleaveIsPaid(t))
      expect(L.leaveTypeLabel(t)).toBe(O.hleaveTypeLabel(t))
    }
  })
})

describe('policy: parity with hleavePolicy / hleaveActiveOn', () => {
  const pols: unknown[] = [
    null, undefined, 'x', [], {}, { leaveActive: true }, { leaveActive: 'true' }, { leaveActive: true, leaveFrom: '2026-12-20' }, { leaveActive: true, leaveFrom: '2026-02-30' },
    { leaveActive: true, leaveDaysAnnual: 14, leaveDaysCasual: 10, leaveDaysSick: 8 }, { leaveActive: true, leaveDaysAnnual: '14', leaveDaysCasual: 0, leaveDaysSick: '' },
    { leaveActive: true, leaveDaysAnnual: 14.5, leaveDaysCasual: -1, leaveDaysSick: 400 }, { leaveDaysAnnual: 'abc', leaveDaysCasual: null, leaveDaysSick: undefined }, { leaveDaysAnnual: 366 },
  ]
  for (const p of pols)
    it('policy ' + JSON.stringify(p), () => {
      const mine = L.leavePolicy(p)
      expect(j(mine)).toEqual(j(O.hleavePolicy(p)))
      for (const d of ['2026-12-19', '2026-12-20', '2026-12-21', '', 'x', '2026-13-01']) expect(L.leaveActiveOn(mine, d)).toBe(O.hleaveActiveOn(O.hleavePolicy(p), d))
    })
  it('null policy is never active', () => {
    expect(L.leaveActiveOn(null, '2026-12-17')).toBe(O.hleaveActiveOn(null, '2026-12-17'))
  })
})

describe('holiday guard: parity with hleaveHolidayFn', () => {
  const holidays = [{ date: '2026-12-25', name: 'Quaid-e-Azam Day' }, { date: '2026-12-26', name: '  Boxing   day ' }, { date: '2026-12-25', name: 'dup' }, { date: 'bad', name: 'x' }, { date: '2026-12-27', name: '' }, { date: '2026-12-28', name: 'x'.repeat(61) }, null, 5]
  const cases: unknown[] = [
    null, {}, { holidays },
    { holidays, shiftTemplatesActive: true }, { holidays, shiftTemplatesActive: true, shiftTemplatesFrom: '2026-12-26' }, { holidays, shiftTemplatesActive: true, shiftTemplatesFrom: 'nope' },
    { holidays: 'x', shiftTemplatesActive: true }, { holidays: [], shiftTemplatesActive: true }, { holidays, shiftTemplatesActive: 'true' },
  ]
  for (const c of cases)
    it('holidays ' + JSON.stringify(c)?.slice(0, 70), () => {
      const mine = L.holidayFn(c)
      const orig = O.hleaveHolidayFn(c) as (d: string) => string
      for (const d of ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', 'bad', '']) expect(mine(d)).toBe(orig(d))
    })
  it('a holiday of 60 rows: the 61st is dropped, as in the original', () => {
    const rows = Array.from({ length: 62 }, (_, i) => ({ date: L.addDays('2027-01-01', i), name: 'H' + i }))
    const c = { holidays: rows, shiftTemplatesActive: true }
    const mine = L.holidayFn(c)
    const orig = O.hleaveHolidayFn(c) as (d: string) => string
    for (const r of rows) expect(mine(r.date)).toBe(orig(r.date))
  })
})

describe('counting: parity with hleaveCountDays', () => {
  const hol = (d: string) => (d === '2026-12-25' ? 'Quaid-e-Azam Day' : '')
  const froms = ['2026-12-13', '2026-12-14', '2026-12-19', '2026-12-20', '2026-12-24', '2026-12-31', '2027-01-01', '2026-02-28', 'bad', '', null, undefined, '2026-02-30']
  const tos = ['2026-12-13', '2026-12-14', '2026-12-16', '2026-12-20', '2026-12-26', '2027-01-03', '2027-03-15', '2026-12-01', 'x', null]
  for (const f of froms)
    for (const t of tos)
      for (const half of [false, true])
        for (const h of [undefined, hol])
          it(`${f}..${t} half=${half} holidays=${!!h}`, () => {
            expect(j(L.countDays(f, t, half, h))).toEqual(j(O.hleaveCountDays(f, t, half, h)))
          })
  it('the 60 day limit', () => {
    expect(j(L.countDays('2026-01-01', '2026-03-01', false))).toEqual(j(O.hleaveCountDays('2026-01-01', '2026-03-01', false)))
    expect(j(L.countDays('2026-01-01', '2026-03-02', false))).toEqual(j(O.hleaveCountDays('2026-01-01', '2026-03-02', false)))
  })
})

const emp = { _id: 'EMP-1', name: 'Sara Ahmed', username: 'sara' }
const POLICY = { leaveActive: true, leaveDaysAnnual: 14, leaveDaysCasual: 10, leaveDaysSick: 8 }
const row = (o: Record<string, unknown>) => ({
  _id: 'r' + Math.random().toString(36).slice(2, 8), employeeId: 'EMP-1', employeeName: 'Sara Ahmed', employeeUsername: 'sara', type: 'annual', from: '2026-12-14', to: '2026-12-16', halfDay: false, days: 3,
  dates: ['2026-12-14', '2026-12-15', '2026-12-16'], reason: 'Family wedding', status: 'pending', requestedBy: 'afnan', requestedByName: 'Afnan', onBehalf: true, createdAt: 1, decidedBy: '', decidedByName: '', decidedAt: 0, note: '', rev: 1, edits: [], ...o,
})

describe('balances: parity with hleaveDaysInYear / hleaveUsed / hleaveBalance', () => {
  const rows = [
    row({ _id: 'a', status: 'approved' }),
    row({ _id: 'b', status: 'pending', type: 'casual', dates: ['2026-12-30', '2027-01-02'], from: '2026-12-30', to: '2027-01-02' }),
    row({ _id: 'c', status: 'approved', type: 'sick', halfDay: true, dates: ['2026-11-10'], from: '2026-11-10', to: '2026-11-10', days: 0.5 }),
    row({ _id: 'd', status: 'rejected' }), row({ _id: 'e', status: 'cancelled', type: 'unpaid' }), row({ _id: 'f', employeeId: 'EMP-2', status: 'approved' }),
    row({ _id: 'g', status: 'approved', type: 'unpaid', dates: ['2026-05-05'], from: '2026-05-05', to: '2026-05-05' }), { _id: 'h' }, null,
  ]
  it('daysInYear / used / balance on a mixed list', () => {
    for (const r of rows) for (const y of [2026, 2027, '2026', 2025]) expect(L.daysInYear(r as never, y)).toBe(O.hleaveDaysInYear(r, y))
    for (const t of ['annual', 'casual', 'sick', 'unpaid']) for (const y of [2026, 2027]) for (const st of [['approved'], ['pending'], ['approved', 'pending'], []]) expect(L.used(rows as never, 'EMP-1', t, y, st)).toBe(O.hleaveUsed(rows, 'EMP-1', t, y, st))
    for (const p of [POLICY, {}, null]) for (const y of [2026, 2027]) expect(j(L.balance(L.leavePolicy(p), rows as never, 'EMP-1', y))).toEqual(j(O.hleaveBalance(O.hleavePolicy(p), rows, 'EMP-1', y)))
    expect(j(L.balance(null, rows as never, 'EMP-1', 2026))).toEqual(j(O.hleaveBalance(null, rows, 'EMP-1', 2026)))
  })
})

describe('validate and build: parity with hleaveValidate / hleaveBuild', () => {
  const pol = L.leavePolicy(POLICY)
  const opol = O.hleavePolicy(POLICY)
  const hol = (d: string) => (d === '2026-12-25' ? 'Quaid-e-Azam Day' : '')
  const inputs: Array<Record<string, unknown>> = [
    { type: 'annual', from: '2026-12-14', to: '2026-12-16', reason: 'Family wedding out of town' },
    { type: 'annual', from: '2026-12-14', to: '2026-12-14', halfDay: true, reason: 'Appointment today' },
    { type: 'casual', from: '2026-12-24', to: '2026-12-28', reason: 'Visit to the village' },
    { type: 'unpaid', from: '2026-12-14', to: '2026-12-15', reason: 'Personal matter' },
    { type: 'sick', from: '2026-12-14', to: '2026-12-30', reason: 'Fever and rest advised' },
    { type: 'maternity', from: '2026-12-14', to: '2026-12-15', reason: 'xxxxxx' },
    { type: 'annual', from: '2026-12-14', to: '2026-12-15', reason: 'abc' },
    { type: 'annual', from: '2026-12-14', to: '2026-12-15', reason: 'x'.repeat(301) },
    { type: 'annual', from: '2026-12-19', to: '2026-12-20', reason: 'Only a weekend' },
    { type: 'annual', from: '2026-12-16', to: '2026-12-14', reason: 'Backwards range' },
    { type: 'annual', from: '2028-12-14', to: '2028-12-15', reason: 'Too far ahead' },
    { type: 'annual', from: '2026-12-14', to: '2026-12-15', halfDay: true, reason: 'Half over two days' },
    { type: 'annual', from: '2026-12-14', to: '2026-12-15', reason: '    ' },
  ]
  const existing = [row({ _id: 'x1', status: 'approved', type: 'annual', from: '2026-12-01', to: '2026-12-10', dates: Array.from({ length: 12 }, (_, i) => L.addDays('2026-11-01', i)) }), row({ _id: 'x2', status: 'pending', from: '2026-12-28', to: '2026-12-28', dates: ['2026-12-28'] })]
  for (const [pi, p, op] of [[0, pol, opol], [1, L.leavePolicy({ leaveActive: false }), O.hleavePolicy({ leaveActive: false })], [2, L.leavePolicy({ ...POLICY, leaveFrom: '2026-12-15' }), O.hleavePolicy({ ...POLICY, leaveFrom: '2026-12-15' })]] as const)
    for (const [ri, reqs] of [[0, []], [1, existing]] as const)
      inputs.forEach((inp, i) =>
        it(`policy ${pi}, requests ${ri}, input ${i}`, () => {
          const ctx = { policy: p, holidayOf: hol, today: '2026-12-10', requests: reqs as never }
          const octx = { policy: op, holidayOf: hol, today: '2026-12-10', requests: reqs }
          expect(j(L.validateLeave(inp, { ...ctx, emp }))).toEqual(j(O.hleaveValidate(inp, { ...octx, emp })))
          for (const by of ['afnan', 'mustafa', 'arfat', 'sara']) {
            const mine = L.buildLeave(emp, inp, by, 'Name', 1700000000000, ctx)
            const orig = O.hleaveBuild(emp, inp, by, 'Name', 1700000000000, octx)
            expect(j(mine)).toEqual(j(orig))
          }
        }),
      )
  it('no person at all', () => {
    expect(j(L.validateLeave(inputs[0], { policy: pol, today: '2026-12-10' }))).toEqual(j(O.hleaveValidate(inputs[0], { policy: opol, today: '2026-12-10' })))
  })
})

describe('decide: parity with hleaveDecideBuild', () => {
  const pol = L.leavePolicy(POLICY)
  const opol = O.hleavePolicy(POLICY)
  const base = row({ _id: 'p1' })
  const prevs: unknown[] = [
    base, row({ _id: 'p2', status: 'approved' }), row({ _id: 'p3', status: 'rejected' }), row({ _id: 'p4', status: 'cancelled' }), row({ _id: 'p5', employeeUsername: 'afnan' }),
    row({ _id: 'p6', edits: [1, 2, 3, 4, 5].map((n) => ({ status: 'pending', decidedBy: '', decidedByName: '', decidedAt: 0, note: '', rev: n })) }), row({ _id: 'p7', type: 'unpaid' }),
    row({ _id: 'p8', type: 'sick', dates: Array.from({ length: 9 }, (_, i) => L.addDays('2026-06-01', i)) }), null, {}, { status: 'weird' },
  ]
  const others = [[], [row({ _id: 'o1', status: 'approved', dates: ['2026-12-15'] })], [row({ _id: 'o2', status: 'approved', type: 'annual', dates: Array.from({ length: 13 }, (_, i) => L.addDays('2026-01-01', i)) })]]
  for (const [pi, prev] of prevs.entries())
    for (const action of ['approve', 'reject', 'cancel', 'pause'])
      for (const note of ['', 'short', 'A proper reason for it', 'x'.repeat(301)])
        for (const by of ['afnan', 'mustafa', 'arfat'])
          for (const [oi, oth] of others.entries())
            it(`prev ${pi} ${action} note=${note.length} by ${by} others ${oi}`, () => {
              const reqs = [prev, ...oth]
              const e = { username: 'sara' }
              const a = L.decideLeave(prev as never, action, note, by, 'Name', 1700000000000, { emp: e, policy: pol, requests: reqs as never })
              const b = O.hleaveDecideBuild(prev, action, note, by, 'Name', 1700000000000, { emp: e, policy: opol, requests: reqs })
              expect(j(a)).toEqual(j(b))
            })
  it('policy switched off blocks an approval', () => {
    const off = L.leavePolicy({ leaveActive: false })
    const a = L.decideLeave(base as never, 'approve', '', 'afnan', 'A', 1, { policy: off, requests: [base] as never })
    const b = O.hleaveDecideBuild(base, 'approve', '', 'afnan', 'A', 1, { policy: O.hleavePolicy({ leaveActive: false }), requests: [base] })
    expect(j(a)).toEqual(j(b))
    expect('error' in a && a.error).toMatch(/switched off/)
  })
})

describe('the worker\'s own request (buildSelf, new in the portal)', () => {
  const pol = L.leavePolicy(POLICY)
  const ctx = { policy: pol, holidayOf: () => '', today: '2026-12-10', requests: [] as never }
  const inp = { type: 'annual', from: '2026-12-14', to: '2026-12-16', reason: 'Family wedding out of town' }
  it('is the same document as an approver entering their own: requestedBy is the worker, onBehalf false', () => {
    const mine = L.buildSelf(emp, inp, 'Sara Ahmed', 1700000000000, ctx)
    expect('data' in mine && mine.data.onBehalf).toBe(false)
    expect('data' in mine && mine.data.requestedBy).toBe('sara')
    expect('data' in mine && mine.data.status).toBe('pending')
  })
  it('runs every validation the approvers\' form runs (reason, balance, overlap, switch)', () => {
    expect('error' in L.buildSelf(emp, { ...inp, reason: 'abc' }, 'S', 1, ctx)).toBe(true)
    expect('error' in L.buildSelf(emp, inp, 'S', 1, { ...ctx, policy: L.leavePolicy({}) })).toBe(true)
    expect('error' in L.buildSelf(emp, { ...inp, type: 'annual', to: '2026-12-30' }, 'S', 1, { ...ctx, policy: L.leavePolicy({ leaveActive: true, leaveDaysAnnual: 2 }) })).toBe(true)
  })
})

describe('payslip guard (js/hrm-corrections.js hcorrSlipState)', () => {
  const slips = [{ employeeId: 'EMP-1', status: 'paid', periodStart: '2026-11-01', periodEnd: '2026-11-30' }, { employeeId: 'EMP-1', status: 'approved', month: '2026-12' }, { employeeId: 'EMP-1', status: 'draft', periodStart: '2027-01-01', periodEnd: '2027-01-31' }]
  it('paid blocks, approved asks to confirm, draft and other people do not count', () => {
    expect(L.slipGuard('EMP-1', ['2026-11-15'], slips).block).toMatch(/PAID payslip/)
    expect(L.slipGuard('EMP-1', ['2026-12-15'], slips).needsConfirm).toBe(true)
    expect(L.slipGuard('EMP-1', ['2027-01-15'], slips)).toEqual({ block: '', needsConfirm: false, text: '' })
    expect(L.slipGuard('EMP-2', ['2026-11-15'], slips)).toEqual({ block: '', needsConfirm: false, text: '' })
    expect(L.slipGuard('EMP-1', ['2026-12-15', '2026-11-15'], slips).block).toMatch(/PAID/)
  })
})
