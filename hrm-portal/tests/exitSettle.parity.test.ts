// The ported final-settlement logic (src/logic/exits.ts, exitSettle.ts) against the ORIGINAL js/hrm-exit.js in a fresh vm context: hexitSettle, hexitCountPayDays, hexitYearsOfService,
// hexitSettlementLines, hexitSlipConflicts, hexitDefaultPayFrom, hexitPayrollBlock, hexitPrepareBuild, hexitApproveBuild. Randomised (fixed seed) plus hand-picked edge cases. Invented numbers only.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'
import * as X from '@/logic/exits'
import { exitHolidays, exitWorkingDays } from '@/logic/exitSettle'

const root = resolve(__dirname, '../..')
function load(file: string): Record<string, any> {
  const module = { exports: {} as Record<string, any> }
  runInNewContext(readFileSync(resolve(root, file), 'utf8'), { module, console, Date, Math, JSON, Object, Array, String, Number, isNaN, parseInt, parseFloat, RegExp, Set, Map, setTimeout, clearTimeout })
  return module.exports
}
const O = load('js/hrm-exit.js')
// JSON round trip (NaN and undefined normalise the same way on both sides); a thrown error compares as {threw:true}
const j = (x: unknown) => JSON.parse(JSON.stringify(x === undefined ? null : x))
const run = (f: () => unknown) => { try { return j(f()) } catch { return { threw: true } } }
const same = (a: () => unknown, b: () => unknown) => expect(run(a)).toEqual(run(b))

// small seeded generator (mulberry32) so a failure reproduces
function rng(seed: number) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const R = rng(20261218)
const pick = <T,>(a: T[]): T => a[Math.floor(R() * a.length)]
const int = (a: number, b: number) => a + Math.floor(R() * (b - a + 1))
const pad = (n: number) => String(n).padStart(2, '0')
const day = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
const randDay = () => { const y = int(2023, 2027), m = int(1, 12); return day(y, m, int(1, [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1])) }
const addDays = (s: string, n: number) => new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) + n * 86400000).toISOString().slice(0, 10)

const BASICS: any[] = [0, -5000, NaN, 'x', null, undefined, '45000', 18000, 25000.5, 33333, 61250, 99999.99, 150000, 1]
const WDS: any[] = [undefined, null, 0, -3, 'x', 26, 30, 31, 22.7, '28']
const NUMS: any[] = [undefined, null, '', 0, 0.5, 1, 1.25, 2.5, 3, 7, 40, -1, 'x', '1.5', NaN]
const MONEY: any[] = [undefined, null, '', 0, -100, 'x', 1, 999, 5000.4, 5000.5, 20000, 87654, 1e7, NaN]
const NOTES: any[] = [undefined, '', 'abc', '   ok   ', 'a proper reason', 12345]
const GRATS: any[] = [[], undefined, null, [{ minYears: 1, daysPerYear: 15 }], [{ minYears: 3, daysPerYear: 20 }, { minYears: 1, daysPerYear: 10 }, { minYears: 8, daysPerYear: 30 }],
  [{ minYears: 0, daysPerYear: 7.5 }], [{ minYears: 2, daysPerYear: 'x' }], [{ minYears: 2 }], [null], [{ minYears: '1', daysPerYear: '15' }], [{ minYears: -1, daysPerYear: 5 }], 'junk', [{ minYears: 5, daysPerYear: 0 }]]
const HOLS: any[] = [undefined, null, [], 'x', [1, null, 'bad'], ['2026-12-25'], ['2026-12-05', '2026-12-10', '2026-12-14'], ['2026-11-05', '2026-12-01', '2026-02-14', '2024-02-29'], ['2026-12-06', '2026-12-13']]

function randInput() {
  const lwd = R() < 0.06 ? pick<any>(['2026-02-30', '', undefined, 'x', 20261231]) : randDay()
  const real = typeof lwd === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(lwd) && lwd.slice(0, 4) >= '2023'
  const payFrom = !real || R() < 0.05 ? pick<any>([undefined, '', '2026-13-01', randDay()]) : addDays(lwd, -pick([0, 1, 2, 5, 14, 30, 31, 45, 89, 200, -1, -2, -5]))
  const join = R() < 0.1 ? pick<any>([undefined, '', 'bad', '2030-01-01']) : randDay()
  return { basic: pick(BASICS), workingDays: pick(WDS), payFrom, lastWorkingDay: lwd, unpaidDays: pick(NUMS), unpaidNote: pick(NOTES), advanceBalance: pick(MONEY), loanBalance: pick(MONEY),
    otherDeduction: pick(MONEY), otherNote: pick(NOTES), joinDate: join, holidays: pick(HOLS), gratuity: pick(GRATS) }
}
// a cleaner input so most random draws reach the money lines instead of stopping at the first error
function cleanInput() {
  const lwd = randDay()
  const payFrom = addDays(lwd, -int(0, 70))
  return { basic: pick([18000, 25000.5, 33333, 61250, 99999.99, 150000]), workingDays: pick([26, 30, 31, undefined]), payFrom, lastWorkingDay: lwd, unpaidDays: pick([undefined, '', 0, 0.5, 1, 2.5]),
    unpaidNote: pick(['a proper reason', 'abc']), advanceBalance: pick(MONEY), loanBalance: pick(MONEY), otherDeduction: pick([undefined, 0, 500, 5000.5, 1e6]), otherNote: pick(['a proper reason', '']),
    joinDate: pick([addDays(lwd, -int(0, 4000)), '2020-02-29', '']), holidays: pick(HOLS), gratuity: pick(GRATS) }
}

describe('exit settlement parity (js/hrm-exit.js vs the portal port)', () => {
  it('hexitCountPayDays and hexitYearsOfService', () => {
    let n = 0
    for (let i = 0; i < 1500; i++) {
      const a = R() < 0.05 ? pick<any>(['', 'x', undefined, '2026-02-30']) : randDay()
      const b = R() < 0.05 ? pick<any>(['', undefined]) : typeof a === 'string' && a.length === 10 && a[5] !== '1' + 'x' ? addDays(a, int(-3, 800)) : randDay()
      const wd = pick(WDS)
      const hl = pick(HOLS)
      same(() => X.hexitCountPayDays(a, b, wd, hl), () => O.hexitCountPayDays(a, b, wd, hl))
      same(() => X.hexitYearsOfService(a, b), () => O.hexitYearsOfService(a, b))
      n++
    }
    // edge months: leap day, 28/29/30/31 day months, whole months, a single day, month-end to month-start
    for (const [a, b] of [['2024-02-01', '2024-02-29'], ['2025-02-01', '2025-02-28'], ['2026-01-31', '2026-02-01'], ['2026-01-01', '2026-01-31'], ['2026-04-01', '2026-04-30'], ['2026-12-31', '2026-12-31'], ['2026-01-15', '2027-03-10'], ['2026-05-02', '2026-05-01']])
      for (const wd of [26, 30, 31, undefined, 0]) { for (const hl of [undefined, ['2026-01-05', '2026-12-25']]) { same(() => X.hexitCountPayDays(a, b, wd, hl), () => O.hexitCountPayDays(a, b, wd, hl)); n++ } }
    // OWNER RULE 20 Dec 2026: working days only (Monday-Saturday, no public holidays). These two assertions CHANGED from 30 and 28 calendar days: Jan 2026 has 4 Sundays, Feb 2026 has 4.
    expect(X.hexitCountPayDays('2026-01-01', '2026-01-31', 30)).toBe(27)
    expect(X.hexitCountPayDays('2026-02-01', '2026-02-28', 30)).toBe(24)
    // a week ending on its last working day (Mon 7 Dec to Sat 12 Dec) pays 6 days, not 7; a Sunday alone pays 0; Mon-Sun still 6
    expect(X.hexitCountPayDays('2026-12-07', '2026-12-12', 26)).toBe(6)
    expect(X.hexitCountPayDays('2026-12-07', '2026-12-13', 26)).toBe(6)
    expect(O.hexitCountPayDays('2026-12-07', '2026-12-13', 26)).toBe(6)
    expect(X.hexitCountPayDays('2026-12-13', '2026-12-13', 26)).toBe(0)
    // a public holiday is excluded (a holiday on a Sunday changes nothing); the cap applies to the number of paid days
    expect(X.hexitCountPayDays('2026-12-07', '2026-12-12', 26, ['2026-12-10'])).toBe(5)
    expect(O.hexitCountPayDays('2026-12-07', '2026-12-12', 26, ['2026-12-10'])).toBe(5)
    expect(X.hexitCountPayDays('2026-12-07', '2026-12-13', 26, ['2026-12-13'])).toBe(6)
    expect(X.hexitCountPayDays('2026-12-01', '2026-12-31', 26)).toBe(26)
    expect(X.hexitCountPayDays('2026-12-01', '2026-12-31', 20)).toBe(20)
    // Dec 2026 has 27 working days; the cap (30 here) is not reached, so the Friday holiday takes one off. With the cap at 26 the holiday leaves 26 (the cap applies to paid days)
    expect(X.hexitCountPayDays('2026-12-01', '2026-12-31', 30)).toBe(27)
    expect(X.hexitCountPayDays('2026-12-01', '2026-12-31', 30, ['2026-12-25'])).toBe(26)
    expect(O.hexitCountPayDays('2026-12-01', '2026-12-31', 30, ['2026-12-25'])).toBe(26)
    expect(X.hexitCountPayDays('2026-12-01', '2026-12-31', 26, ['2026-12-25'])).toBe(26)
    // a non-Sunday span that crosses no Sunday or holiday is unchanged: Mon 14 to Fri 18 Dec is 5 days
    expect(X.hexitCountPayDays('2026-12-14', '2026-12-18', 26)).toBe(5)
    expect(O.hexitCountPayDays('2026-12-14', '2026-12-18', 26)).toBe(5)
    expect(X.hexitYearsOfService('2020-06-15', '2026-06-14')).toBe(5)
    expect(X.hexitYearsOfService('2020-06-15', '2026-06-15')).toBe(6)
    expect(n).toBeGreaterThan(1500)
  })

  it('hexitSettle: 6000 randomised and cleaned inputs give the same figures, errors and warnings; the figures print the same lines', () => {
    let n = 0, okCount = 0, errCount = 0, floor0 = 0, outstanding = 0, withHol = 0, withGrat = 0
    for (let i = 0; i < 6000; i++) {
      const inp = i % 3 === 0 ? randInput() : cleanInput()
      const a = run(() => X.hexitSettle(inp)), b = run(() => O.hexitSettle(inp))
      expect(a).toEqual(b)
      n++
      if (a.threw) continue
      if (a.ok) {
        okCount++
        if (a.figures.net === 0) floor0++
        if (a.figures.advance.outstanding > 0 || a.figures.loan.outstanding > 0) outstanding++
        if (a.figures.leave !== undefined) throw new Error('settlement figures carry a leave encashment block')
        if (inp.holidays && inp.holidays.length) withHol++
        if (a.figures.gratuity.amount > 0) withGrat++
        expect(a.figures.net).toBeGreaterThanOrEqual(0)
        expect(a.figures.gross - a.figures.deductions).toBe(a.figures.net)
        expect(run(() => X.hexitSettlementLines(a.figures))).toEqual(run(() => O.hexitSettlementLines(a.figures)))
      } else errCount++
    }
    expect(n).toBe(6000)
    // the random draws must actually have reached every branch the task names
    expect(okCount).toBeGreaterThan(500)
    expect(errCount).toBeGreaterThan(500)
    expect(floor0).toBeGreaterThan(20)
    expect(outstanding).toBeGreaterThan(50)
    expect(withHol).toBeGreaterThan(20)
    expect(withGrat).toBeGreaterThan(20)
  })

  it('hexitSettle hand-picked edge cases', () => {
    const base = { basic: 30000, workingDays: 30, payFrom: '2026-12-01', lastWorkingDay: '2026-12-15', joinDate: '2020-01-01', gratuity: [] as any[] }
    const cases: any[] = [
      base, { ...base, payFrom: '2026-12-16' }, { ...base, payFrom: '2026-12-17' },                                       // nothing pending / first unpaid day too late
      { ...base, payFrom: '2026-12-01', lastWorkingDay: '2026-12-31' },                                                    // whole month is exactly the basic
      { ...base, payFrom: '2026-02-10', lastWorkingDay: '2026-02-28' },                                                    // part February
      { ...base, payFrom: '2024-02-10', lastWorkingDay: '2024-02-29' },                                                    // leap February
      { ...base, payFrom: '2026-11-20', lastWorkingDay: '2026-12-10' },                                                    // spans two months
      { ...base, unpaidDays: 0.5, unpaidNote: 'half day unpaid' }, { ...base, unpaidDays: 1.25, unpaidNote: 'a proper reason' }, { ...base, unpaidDays: 3, unpaidNote: 'abc' },
      { ...base, unpaidDays: 99, unpaidNote: 'a proper reason' }, { ...base, unpaidDays: -1 },
      { ...base, advanceBalance: 100000 }, { ...base, loanBalance: 100000 }, { ...base, advanceBalance: 10000, loanBalance: 10000 }, { ...base, advanceBalance: 14000, loanBalance: 3000, otherDeduction: 9000, otherNote: 'damaged kit' },
      { ...base, advanceBalance: 1e9, loanBalance: 1e9, otherDeduction: 50, otherNote: 'a proper reason' },
      { ...base, otherDeduction: 100, otherNote: 'x' }, { ...base, otherDeduction: -1 }, { ...base, otherDeduction: 99999, otherNote: 'a proper reason' },
      { ...base, holidays: ['2026-12-05', '2026-12-10'] }, { ...base, holidays: ['2026-12-06'] }, { ...base, holidays: ['2026-12-01', '2026-12-31', '2026-11-30'], lastWorkingDay: '2026-12-31' }, { ...base, leave: { on: true, available: 10.5 } },
      { ...base, gratuity: [{ minYears: 1, daysPerYear: 15 }, { minYears: 5, daysPerYear: 20 }] }, { ...base, gratuity: [{ minYears: 9, daysPerYear: 30 }] }, { ...base, gratuity: [{ minYears: 1, daysPerYear: 15 }], joinDate: '' },
      { ...base, gratuity: [{ minYears: 1, daysPerYear: 15 }], joinDate: '2026-12-01' }, { ...base, gratuity: [{ minYears: 1, daysPerYear: 15 }], joinDate: '2025-12-15' }, { ...base, gratuity: [{ minYears: 1, daysPerYear: 15 }], joinDate: '2025-12-16' },
      { ...base, gratuity: [{ minYears: 'a' }] }, { ...base, gratuity: [null] }, { ...base, gratuity: 'bad' },
      { ...base, basic: 0 }, { ...base, basic: -1 }, { ...base, basic: 'x' }, { ...base, basic: 0.4 }, { ...base, workingDays: 0 }, { ...base, workingDays: 31 }, { ...base, workingDays: 26 },
      undefined, null, 'x', 5, {},
    ]
    for (const c of cases) same(() => X.hexitSettle(c), () => O.hexitSettle(c))
    // net floor at 0 and the outstanding amounts (checked against fixed figures, not only against the original)
    const f = X.hexitSettle({ ...base, advanceBalance: 100000, loanBalance: 5000 }).figures
    // CHANGED (working-day rule): 1-15 Dec 2026 has 2 Sundays (6, 13), so 13 paid days = 13000 (was 15 calendar days = 15000)
    expect(f.gross).toBe(13000)
    expect(f.net).toBe(0)
    expect(f.advance.recovered).toBe(13000)
    expect(f.advance.outstanding).toBe(87000)
    expect(f.loan.recovered).toBe(0)
    expect(f.loan.outstanding).toBe(5000)
  })

  it('slip conflicts, default pay-from day and the payroll block', () => {
    const STAT = ['paid', 'approved', 'draft', 'void', 'cancelled', undefined, 'weird']
    for (let i = 0; i < 1200; i++) {
      const slips: any[] = Array.from({ length: int(0, 5) }, () => {
        const s = randDay(), e = addDays(s, int(-2, 40))
        return R() < 0.1 ? pick<any>([null, {}, { periodStart: 'x', periodEnd: s }, 'junk']) : { _id: R() < 0.8 ? 's' + int(1, 99) : undefined, id: 'i' + int(1, 9), status: pick(STAT), periodStart: s, periodEnd: e }
      })
      const pf = randDay(), lwd = R() < 0.9 ? addDays(pf, int(-3, 60)) : pick<any>(['', undefined, 'bad'])
      same(() => X.hexitSlipConflicts(slips, pf, lwd), () => O.hexitSlipConflicts(slips, pf, lwd))
      same(() => X.hexitDefaultPayFrom(slips, '', lwd), () => O.hexitDefaultPayFrom(slips, '', lwd))
    }
    same(() => X.hexitSlipConflicts(undefined, '2026-12-01', '2026-12-15'), () => O.hexitSlipConflicts(undefined, '2026-12-01', '2026-12-15'))
    const pol: any[] = [null, { active: false }, { active: true }]
    const rows: any[] = [null, 'x', { status: 'void' }, { status: 'weird', lastWorkingDay: '2026-12-15' }, { status: 'draft', employeeName: 'Sana', lastWorkingDay: '2026-12-15' },
      { status: 'clearance', lastWorkingDay: '2026-12-15', settlement: { state: 'prepared', figures: { payFrom: '2026-12-01' } } },
      { status: 'settled', lastWorkingDay: '2026-12-15', settlement: { state: 'approved', figures: { payFrom: '2026-12-01' } } },
      { status: 'clearance', lastWorkingDay: '2026-12-15', settlement: { state: 'prepared' } }, { status: 'closed', lastWorkingDay: '', settlement: {} }]
    const periods: any[] = [null, {}, { periodStart: '2026-11-01', periodEnd: '2026-11-30' }, { periodStart: '2026-12-01', periodEnd: '2026-12-31' }, { periodStart: '2026-12-16', periodEnd: '2026-12-31' }, { periodStart: '2026-12-15', periodEnd: '2026-12-15' }, { periodStart: '2027-01-01', periodEnd: '2027-01-31' }]
    for (const p of pol) for (const r of rows) for (const pe of periods) same(() => X.hexitPayrollBlock(r, pe, p), () => O.hexitPayrollBlock(r, pe, p))
  })

  const emp = (o: any = {}) => ({ _id: 'e1', name: 'Sana', status: 'active', basicSalary: 40000, advanceBalance: 12000, loanBalance: 6000, joinDate: '2021-03-10', ...o })
  const clearance = (extra: any = {}) => ({ _id: 'e1', employeeId: 'e1', employeeName: 'Sana', type: 'resignation', status: 'clearance', lastWorkingDay: '2026-12-15', rev: 3, audit: [{ action: 'created', at: 1 }], settlement: {}, ...extra })
  it('hexitPrepareBuild and hexitApproveBuild: same documents, errors, history rows (every status, policy, actor, payslip conflict)', () => {
    const pols = [{ exitActive: true }, { exitActive: true, gratuityRule: [{ minYears: 1, daysPerYear: 15 }, { minYears: 5, daysPerYear: 25 }] }, {}]
    const prevs: any[] = [null, 'x', clearance(), clearance({ status: 'notice' }), clearance({ status: 'settled' }), clearance({ status: 'void' }), clearance({ status: 'weird' }),
      clearance({ settlement: { state: 'approved', net: 5, preparedBy: 'ammar' } }), clearance({ audit: Array.from({ length: 80 }, (_, i) => ({ action: 'x' + i, at: i })) }),
      clearance({ settlement: { state: 'prepared', net: 0, preparedBy: 'afnan' } }), clearance({ settlement: { state: 'prepared', net: 9000, preparedBy: 'afnan' } }), clearance({ settlement: { state: 'prepared', net: 9000, preparedBy: 'ammar' } })]
    const slipSets: any[] = [[], undefined, [{ _id: 's1', status: 'paid', periodStart: '2026-11-01', periodEnd: '2026-11-30' }], [{ _id: 's2', status: 'approved', periodStart: '2026-12-01', periodEnd: '2026-12-31' }], [{ _id: 's3', status: 'void', periodStart: '2026-12-01', periodEnd: '2026-12-31' }]]
    const inputs: any[] = [undefined, {}, { payFrom: '2026-12-01' }, { payFrom: '2026-12-01', unpaidDays: 2, unpaidNote: 'absent without leave' }, { payFrom: '2026-12-01', unpaidDays: 2 }, { payFrom: '2026-12-01', otherDeduction: 1500, otherNote: 'lost laptop charger' },
      { payFrom: '2026-12-01', otherDeduction: 1e7, otherNote: 'a proper reason' }, { payFrom: '2026-12-16' }, { payFrom: '2026-12-01', encashDays: 99 }]
    const emps: any[] = [undefined, null, emp(), emp({ basicSalary: 0 }), emp({ advanceBalance: 0, loanBalance: 0 }), emp({ advanceBalance: 500000 }), emp({ joinDate: '' })]
    let n = 0, made = 0
    for (const pj of pols) for (const prev of prevs) for (const e of emps) for (const slips of slipSets) for (const input of inputs) for (const holidays of [undefined, [], ['2026-12-05', '2026-12-10']]) {
      for (const by of ['afnan', 'arfat']) {
        const ctxA = { policy: X.hexitPolicy(pj), emp: e, workingDays: 30, holidays, slips }, ctxB = { policy: O.hexitPolicy(pj), emp: e, workingDays: 30, holidays, slips }
        const a = run(() => X.hexitPrepareBuild(prev, input, by, 'Name', 1766000000000, ctxA)), b = run(() => O.hexitPrepareBuild(prev, input, by, 'Name', 1766000000000, ctxB))
        expect(a).toEqual(b)
        if (a.data) made++
        n++
      }
    }
    for (const pj of pols) for (const prev of prevs) for (const by of ['afnan', 'ammar', 'mustafa', 'arfat']) for (const note of [undefined, '', 'checked with accountant', 'n'.repeat(301)]) {
      const ctxA = { policy: X.hexitPolicy(pj) }, ctxB = { policy: O.hexitPolicy(pj) }
      expect(run(() => X.hexitApproveBuild(prev, note, by, 'Name', 1766000005000, ctxA))).toEqual(run(() => O.hexitApproveBuild(prev, note, by, 'Name', 1766000005000, ctxB)))
      n++
    }
    expect(n).toBeGreaterThan(5000)
    expect(made).toBeGreaterThan(200)
  })

  it('what is saved on the document is the exact shape firestore.rules hexitSettlePrepOk / hexitSettleApproveOk accept', () => {
    const ctx = { policy: X.hexitPolicy({ exitActive: true }), emp: emp({ advanceBalance: 2000, loanBalance: 0 }), workingDays: 30, holidays: [] as string[], slips: [] as any[] }
    const p: any = X.hexitPrepareBuild(clearance(), { payFrom: '2026-12-01' }, 'afnan', 'Afnan', 1766000000000, ctx)
    expect(p.error).toBeUndefined()
    const KEYS = ['state', 'net', 'figures', 'warnings', 'input', 'policy', 'preparedBy', 'preparedByName', 'preparedAt', 'approvedBy', 'approvedByName', 'approvedAt']
    expect(Object.keys(p.data.settlement).sort()).toEqual([...KEYS].sort())
    expect(p.data.settlement).toMatchObject({ state: 'prepared', approvedBy: '', approvedByName: '', approvedAt: 0 })
    expect(Number.isInteger(p.data.settlement.net) && p.data.settlement.net >= 0).toBe(true)
    expect(p.data.rev).toBe(4)
    expect(p.data.audit).toHaveLength(2)
    expect(p.data.audit[1]).toMatchObject({ action: 'settlement:prepare', by: 'afnan' })
    // the second person approves: only these four fields change
    const a: any = X.hexitApproveBuild(p.data, 'ok', 'ammar', 'Ammar', 1766000009000, { policy: ctx.policy })
    expect(a.error).toBeUndefined()
    const diff = KEYS.filter((k) => JSON.stringify(a.data.settlement[k]) !== JSON.stringify(p.data.settlement[k])).sort()
    expect(diff).toEqual(['approvedAt', 'approvedBy', 'approvedByName', 'state'])
    // the preparer cannot approve a settlement that pays something
    expect((X.hexitApproveBuild(p.data, '', 'afnan', 'Afnan', 1, { policy: ctx.policy }) as any).error).toMatch(/second person/)
  })

  it('holidays and working days (the two inputs read from other modules)', () => {
    expect(exitHolidays({ shiftTemplatesActive: true, holidays: [{ date: '2026-12-25', name: 'Quaid Day' }, { date: '2026-12-10', name: 'Rights Day' }] })).toEqual(['2026-12-10', '2026-12-25'])
    expect(exitHolidays({})).toEqual([])
    expect(exitHolidays(undefined)).toEqual([])
    expect(exitWorkingDays({})).toBe(26)
    expect(exitWorkingDays({ workingDaysPerMonth: 26 })).toBe(26)
    expect(exitWorkingDays({ workingDaysPerMonth: -1 })).toBe(26)
  })

  it('NO leave encashment: a stored leaveEncashOnExit=true is ignored; no encashment in the figures, lines, snapshot or policy read (both engines)', () => {
    const stored = { exitActive: true, leaveEncashOnExit: true, gratuityRule: [] }
    for (const E of [X, O]) {
      const pol = E.hexitPolicy(stored)
      expect(pol.leaveEncash).toBeUndefined()
      expect(JSON.stringify(pol)).not.toMatch(/ncash/)
      const ctx = { policy: pol, emp: emp({ advanceBalance: 0, loanBalance: 0 }), workingDays: 26, holidays: [], slips: [], leaveAvailable: 12 }
      const p: any = E.hexitPrepareBuild(clearance(), { payFrom: '2026-12-01', encashDays: 5 }, 'afnan', 'Afnan', 1766000000000, ctx)
      expect(p.error).toBeUndefined()
      expect(p.data.settlement.figures.leave).toBeUndefined()
      expect(p.data.settlement.input.encashDays).toBeUndefined()
      expect(p.data.settlement.policy.leaveEncash).toBeUndefined()
      const lines = E.hexitSettlementLines(p.data.settlement.figures)
      expect(lines.some((l: any) => /leave|encash/i.test(l.label))).toBe(false)
      // pay = pending salary only (13 working days of 1-15 Dec 2026 at 40000/26), whatever the flag or the leave days offered
      expect(p.data.settlement.figures.gross).toBe(p.data.settlement.figures.pendingSalary)
    }
    expect(X.HEXIT_POLICY_KEYS).not.toContain('leaveEncashOnExit')
    expect(O.HEXIT_POLICY_KEYS).not.toContain('leaveEncashOnExit')
  })

  it('exit pay counts working days end to end: Sundays and listed holidays are never paid', () => {
    const base = { basic: 26000, workingDays: 26, joinDate: '2020-01-01', gratuity: [] as any[] }
    for (const E of [X, O]) {
      const wk = E.hexitSettle({ ...base, payFrom: '2026-12-07', lastWorkingDay: '2026-12-13' }).figures
      expect(wk.payableDays).toBe(6); expect(wk.pendingSalary).toBe(6000)
      const hol = E.hexitSettle({ ...base, payFrom: '2026-12-07', lastWorkingDay: '2026-12-12', holidays: ['2026-12-10'] }).figures
      expect(hol.payableDays).toBe(5); expect(hol.pendingSalary).toBe(5000)
    }
  })
})
