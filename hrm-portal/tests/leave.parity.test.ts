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
    '\n;({hleavePolicy,hleaveActiveOn,hleaveHolidayFn,hleaveCountDays,hleaveDaysInYear,hleaveUsed,hleaveBalance,hleaveValidate,hleaveBuild,hleaveDecideBuild,hleaveCan,hleaveTypeOk,hleaveTypeLabel,HLEAVE_USERS,HLEAVE_TYPES,HLEAVE_AUTO_ORDER,HLEAVE_SPILL,HLEAVE_APPROVERS_DEFAULT,hleaveApproversOf,hleaveApproverListed,hleaveApprover,hleaveAllocate,hleaveDeriveAuto,hleaveAutoFromDay,hleaveAutoOn,_hleaveFits,hleaveHalfDayCapError})',
  {},
) as Record<string, (...a: unknown[]) => unknown> & { HLEAVE_USERS: string[]; HLEAVE_TYPES: string[]; HLEAVE_AUTO_ORDER: string[]; HLEAVE_SPILL: Record<string, string[]>; HLEAVE_APPROVERS_DEFAULT: string[] }
const j = (x: unknown) => JSON.parse(JSON.stringify(x === undefined ? null : x))

describe('constants equal the original', () => {
  it('approvers and types', () => {
    expect([...L.LEAVE_APPROVERS]).toEqual(O.HLEAVE_USERS)
    expect([...L.LEAVE_TYPES]).toEqual(O.HLEAVE_TYPES)
    expect([...L.AUTO_ORDER]).toEqual(O.HLEAVE_AUTO_ORDER)
    expect(j(L.SPILL)).toEqual(j(O.HLEAVE_SPILL))
    expect([...L.APPROVERS_DEFAULT]).toEqual(O.HLEAVE_APPROVERS_DEFAULT)
  })
  it('there is no unpaid leave: it is not a type in either engine', () => {
    expect(L.LEAVE_TYPES).not.toContain('unpaid')
    expect(O.HLEAVE_TYPES).not.toContain('unpaid')
    expect(L.leaveTypeOk('unpaid')).toBe(false)
    expect(O.hleaveTypeOk('unpaid')).toBe(false)
  })
  it('can / ok / label on every kind of input', () => {
    for (const u of ['afnan', 'ammar', 'mustafa', 'arfat', '', null, undefined, 5, 'AFNAN']) expect(L.leaveCan(u)).toBe(O.hleaveCan(u))
    for (const t of ['annual', 'casual', 'sick', 'unpaid', 'maternity', '', null, undefined]) {
      expect(L.leaveTypeOk(t)).toBe(O.hleaveTypeOk(t))
      expect(L.leaveTypeLabel(t)).toBe(O.hleaveTypeLabel(t))
    }
  })
})

describe('policy: parity with hleavePolicy / hleaveActiveOn', () => {
  const pols: unknown[] = [
    null, undefined, 'x', [], {}, { leaveActive: true }, { leaveActive: 'true' }, { leaveActive: true, leaveFrom: '2026-12-20' }, { leaveActive: true, leaveFrom: '2026-02-30' },
    { leaveActive: true, leaveDaysAnnual: 14, leaveDaysCasual: 10, leaveDaysSick: 8 }, { leaveActive: true, leaveDaysAnnual: '14', leaveDaysCasual: 0, leaveDaysSick: '' },
    { leaveActive: true, leaveDaysAnnual: 7, leaveDaysCasual: 5, leaveDaysSick: 7, leaveHalfDayValue: 1, leaveHalfDayMonthlyCap: 2, leaveAutoDeduct: false, leaveApprovers: 'owners,mustafa,sara' },
    { leaveActive: true, leaveHalfDayValue: '1', leaveHalfDayMonthlyCap: '3', leaveAutoDeduct: 'false', leaveApprovers: ['afnan', ' Mustafa ', 'afnan', ''] },
    { leaveActive: true, leaveHalfDayValue: 0.75, leaveHalfDayMonthlyCap: 40, leaveAutoDeduct: 'maybe', leaveApprovers: 5 }, { leaveHalfDayMonthlyCap: -1, leaveApprovers: '' }, { leaveHalfDayMonthlyCap: 0 },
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
    row({ _id: 'd', status: 'rejected' }), row({ _id: 'e', status: 'cancelled', type: 'unpaid' }) /* an old document: it counts for nothing */, row({ _id: 'f', employeeId: 'EMP-2', status: 'approved' }),
    row({ _id: 'g', status: 'approved', type: 'unpaid', dates: ['2026-05-05'], from: '2026-05-05', to: '2026-05-05' }), { _id: 'h' }, null,
  ]
  it('daysInYear / used / balance on a mixed list', () => {
    for (const r of rows) for (const y of [2026, 2027, '2026', 2025]) expect(L.daysInYear(r as never, y)).toBe(O.hleaveDaysInYear(r, y))
    for (const t of ['annual', 'casual', 'sick']) for (const y of [2026, 2027]) for (const st of [['approved'], ['pending'], ['approved', 'pending'], []]) expect(L.used(rows as never, 'EMP-1', t, y, st)).toBe(O.hleaveUsed(rows, 'EMP-1', t, y, st))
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


// ---- leave rules v2: approvers, half-day cap, and what an absence with no request comes off ------------------------------------------------------------------------
describe('approvers list: parity', () => {
  const vals: unknown[] = [undefined, null, '', 'owners', 'owners,mustafa', ' Owners , MUSTAFA ,sara', ['afnan', 'afnan', 'x'], 5, {}, 'a,'.repeat(30), 'x'.repeat(70) + ',y']
  for (const v of vals)
    it('approversOf ' + JSON.stringify(v)?.slice(0, 50), () => {
      expect(L.approversOf(v)).toEqual(O.hleaveApproversOf(v))
      for (const pv of [v, undefined]) {
        const mp = L.leavePolicy({ leaveApprovers: pv }), op = O.hleavePolicy({ leaveApprovers: pv })
        for (const u of ['afnan', 'ammar', 'mustafa', 'sara', 'arfat', 'AFNAN', '', null, undefined, 5]) {
          expect(L.approverListed(mp, u)).toBe(O.hleaveApproverListed(op, u))
          expect(L.leaveApprover(mp, u)).toBe(O.hleaveApprover(op, u))
        }
      }
    })
  it('owners cover afnan and ammar; the rules still decide who can save (a listed outsider is not an approver)', () => {
    const p = L.leavePolicy({ leaveApprovers: 'owners,sara' })
    expect(L.leaveApprover(p, 'afnan')).toBe(true)
    expect(L.leaveApprover(p, 'mustafa')).toBe(false) // not listed
    expect(L.leaveApprover(p, 'sara')).toBe(false) // listed, but the rules refuse her save
  })
})

function rng(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
describe('allocate / deriveAuto / balance / fits: parity on random years', () => {
  const POLS = [
    { leaveActive: true, leaveFrom: '2027-01-01', leaveDaysAnnual: 7, leaveDaysCasual: 5, leaveDaysSick: 7 },
    { leaveActive: true, leaveFrom: '2027-01-01', leaveDaysAnnual: 2, leaveDaysCasual: 1, leaveDaysSick: 1, leaveHalfDayValue: 1 },
    { leaveActive: true, leaveFrom: '2027-01-01', leaveDaysAnnual: 0, leaveDaysCasual: 2, leaveDaysSick: 3, leaveYearStart: '04-01' },
    { leaveActive: true, leaveFrom: '2027-01-01', leaveDaysAnnual: 3, leaveDaysCasual: 3, leaveDaysSick: 3, leaveAutoDeduct: false },
  ]
  for (const [pi, polIn] of POLS.entries())
    for (let seed = 1; seed <= 25; seed++)
      it(`policy ${pi} seed ${seed}`, () => {
        const r = rng(seed * 31 + pi)
        const pol = L.leavePolicy(polIn), opol = O.hleavePolicy(polIn)
        const types = ['annual', 'casual', 'sick']
        const days = Array.from({ length: 150 }, (_, i) => L.addDays('2027-01-04', i * 2)).filter((d) => L.dow(d) !== 0)
        const rows: any[] = []
        for (let i = 0; i < 1 + Math.floor(r() * 6); i++) {
          const at = Math.floor(r() * 100), n = 1 + Math.floor(r() * 3), half = r() < 0.25
          const ds = half ? [days[at]] : days.slice(at, at + n)
          rows.push(row({ _id: 'q' + i, type: types[Math.floor(r() * 3)], status: ['approved', 'approved', 'pending', 'rejected', 'cancelled'][Math.floor(r() * 5)], halfDay: half, dates: ds, from: ds[0], to: ds[ds.length - 1], days: half ? 0.5 : ds.length, createdAt: i }))
        }
        const absences = days.filter(() => r() < 0.22).map((d) => ({ d, n: r() < 0.15 ? 0.5 : 1 }))
        const adjustments = absences.filter(() => r() < 0.15).map((a) => ({ employeeId: 'EMP-1', date: a.d, type: 'annual', days: a.n, reason: 'approved on the paper register', by: 'mustafa', createdAt: 9 }))
        for (const y of ['2026', '2027']) {
          expect(j(L.allocate(pol, rows, 'EMP-1', y, absences, adjustments))).toEqual(j(O.hleaveAllocate(opol, rows, 'EMP-1', y, absences, adjustments)))
          expect(j(L.balance(pol, rows, 'EMP-1', y, { absences, adjustments }))).toEqual(j(O.hleaveBalance(opol, rows, 'EMP-1', y, { absences, adjustments })))
        }
        expect(j(L.deriveAuto(pol, rows, 'EMP-1', absences, adjustments))).toEqual(j(O.hleaveDeriveAuto(opol, rows, 'EMP-1', absences, adjustments)))
        const cand = row({ _id: 'new', type: types[Math.floor(r() * 3)], halfDay: r() < 0.3, dates: days.slice(10, 12), from: days[10], to: days[11], days: 2 })
        for (const st of [['approved'], ['approved', 'pending']]) {
          expect(L.fits(pol, rows, cand as never, st, null, { absences, adjustments })).toBe(O._hleaveFits(opol, rows, cand, st, null, { absences, adjustments }))
          expect(L.fits(pol, rows, cand as never, st, null)).toBe(O._hleaveFits(opol, rows, cand, st, null))
        }
        expect(L.autoFromDay(pol, '2027-06-15')).toBe(O.hleaveAutoFromDay(opol, '2027-06-15'))
        for (const d of ['2026-12-31', '2027-01-01', '2027-06-15']) expect(L.autoOn(pol, d)).toBe(O.hleaveAutoOn(opol, d))
      })
  it('the owner\'s worked examples', () => {
    const pol = L.leavePolicy({ leaveActive: true, leaveFrom: '2027-01-01', leaveDaysAnnual: 1, leaveDaysCasual: 1, leaveDaysSick: 7 })
    const ev = L.deriveAuto(pol, [], 'EMP-1', [{ d: '2027-03-01', n: 1 }, { d: '2027-03-02', n: 1 }, { d: '2027-03-03', n: 1 }], [])
    expect(ev.map((e) => [e.taken.map((t) => t.type + t.days).join(''), e.cut])).toEqual([['annual1', 0], ['casual1', 0], ['', 1]])
    // sick leave is never taken automatically; a reversed day takes nothing and the next day uses the allowance
    const rv = L.deriveAuto(pol, [], 'EMP-1', [{ d: '2027-03-01', n: 1 }, { d: '2027-03-02', n: 1 }], [{ employeeId: 'EMP-1', date: '2027-03-01', type: 'annual', days: 1, reason: 'paper register', by: 'mustafa' }])
    expect(rv[0].reversed).toBe(true)
    expect(rv[1].taken.map((t) => t.type)).toEqual(['annual'])
    // a half-day absence takes 0.5
    expect(L.deriveAuto(pol, [], 'EMP-1', [{ d: '2027-03-01', n: 0.5 }], [])[0].taken).toEqual([{ type: 'annual', days: 0.5 }])
  })
})

describe('half-days a month: parity with hleaveHalfDayCapError', () => {
  const mk = (d: string, st = 'approved', half = true) => row({ _id: 'h' + d + st, status: st, halfDay: half, dates: [d], from: d, to: d, days: half ? 0.5 : 1 })
  for (const cap of [0, 1, 2, 31])
    for (const [ri, reqs] of [[0, []], [1, [mk('2027-03-02')]], [2, [mk('2027-03-02'), mk('2027-03-09', 'pending')]], [3, [mk('2027-03-02', 'rejected'), mk('2027-03-03', 'approved', false), mk('2027-04-05')]]] as const)
      for (const day of ['2027-03-15', '2027-04-15', '2027-03-31', 'bad'])
        it(`cap ${cap} requests ${ri} day ${day}`, () => {
          const mp = L.leavePolicy({ ...POLICY, leaveHalfDayMonthlyCap: cap }), op = O.hleavePolicy({ ...POLICY, leaveHalfDayMonthlyCap: cap })
          expect(L.halfDayCapError(mp, reqs as never, 'EMP-1', day, 'Sara')).toBe(O.hleaveHalfDayCapError(op, reqs, 'EMP-1', day, 'Sara'))
        })
  it('a second half-day in a month is refused in the request, by the same words in both engines', () => {
    const mp = L.leavePolicy({ ...POLICY, leaveHalfDayMonthlyCap: 1 })
    const reqs = [mk('2027-03-02')]
    const inp = { type: 'annual', from: '2027-03-15', to: '2027-03-15', halfDay: true, reason: 'Appointment at the clinic' }
    const v = L.validateLeave(inp, { policy: mp, requests: reqs as never, emp, today: '2027-03-10' })
    expect(v.ok).toBe(false)
    expect(v.errors.join(' ')).toMatch(/Only 1 half-day a month/)
    const ov = O.hleaveValidate(inp, { policy: O.hleavePolicy({ ...POLICY, leaveHalfDayMonthlyCap: 1 }), requests: reqs, emp, today: '2027-03-10' }) as { errors: string[] }
    expect(v.errors).toEqual(ov.errors)
    expect(L.validateLeave({ ...inp, to: '2027-04-15', from: '2027-04-15' }, { policy: mp, requests: reqs as never, emp, today: '2027-03-10' }).ok).toBe(true)
  })
})
