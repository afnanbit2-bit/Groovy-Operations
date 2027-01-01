// Simple piece pay, review fixes, the portal side. (1) The final settlement of a piecesimple person (src/logic/exits.ts) equals the ORIGINAL js/hrm-exit.js on the same inputs and does not
// use the basic salary. (2) The portal's printed payslip lists EVERY typed line with its full name. (3) The attendance month table says "paid by piece" instead of an estimate.
// (4) The price of a line reads back with up to 4 decimals. Dummy numbers only.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'
import * as X from '@/logic/exits'
import { buildPayslipDoc } from '@/logic/payslipDoc'
import { simplePriceText, type SlipRecord } from '@/logic/payslip'
import { monthRows } from '@/logic/attendance'

const root = resolve(__dirname, '../..')
function load(file: string): Record<string, any> {
  const module = { exports: {} as Record<string, any> }
  runInNewContext(readFileSync(resolve(root, file), 'utf8'), { module, console, Date, Math, JSON, Object, Array, String, Number, isNaN, parseInt, parseFloat, RegExp, Set, Map, setTimeout, clearTimeout }, { filename: file })
  return module.exports
}
const O = load('js/hrm-exit.js')
const j = (x: unknown) => JSON.parse(JSON.stringify(x === undefined ? null : x))

describe('final settlement of a piecesimple person', () => {
  const S = (o: Record<string, unknown> = {}) => ({ basic: 0, workingDays: 26, payFrom: '2026-12-01', lastWorkingDay: '2026-12-16', joinDate: '2024-03-01', pieceSimple: true, ...o })
  it('the typed piece pay is the pending pay; the old basic is not used', () => {
    const r = X.hexitSettle(S({ basic: 30000, piecePay: '4500', pieceNote: 'Hoodie 300 x 15' }))
    expect(r.ok).toBe(true)
    expect(r.figures.pendingSalary).toBe(4500)
    expect((r.figures as Record<string, unknown>).pieceSimple).toEqual({ pay: 4500, note: 'Hoodie 300 x 15' })
    expect(r.figures.basic).toBe(0)
    expect(X.hexitSettle(S({ piecePay: '0' })).ok).toBe(true)          // basic 0 can close
    expect(X.hexitSettle(S({})).ok).toBe(false)                         // nothing typed: refused
  })
  it('equals the original js/hrm-exit.js on many inputs (pieceSimple or not)', () => {
    const pays: any[] = [undefined, '', '0', '4500', 4500, '-5', '1.5', 'abc', '1e3', '10000000', '10000001']
    const notes: any[] = [undefined, '', 'ab', 'Hoodie 300 x 15']
    const basics: any[] = [0, 30000, undefined]
    const from: any[] = ['2026-12-01', '2026-12-20', '']
    for (const ps of [true, false, undefined]) for (const piecePay of pays) for (const pieceNote of notes) for (const basic of basics) for (const payFrom of from) for (const unpaidDays of [undefined, '0', '1'] as any[]) {
      const inp = { basic, workingDays: 26, payFrom, lastWorkingDay: '2026-12-16', joinDate: '2024-03-01', pieceSimple: ps, piecePay, pieceNote, unpaidDays, advanceBalance: 1000, loanBalance: 5000, gratuity: [{ minYears: 1, daysPerYear: 10 }] }
      expect(j(X.hexitSettle(inp))).toEqual(j(O.hexitSettle(inp)))
    }
  })
  it('a settlement that is not piece pay is exactly what it was (no pieceSimple key)', () => {
    const r = X.hexitSettle({ basic: 30000, workingDays: 30, payFrom: '2026-12-01', lastWorkingDay: '2026-12-16', joinDate: '2024-03-01' })
    expect('pieceSimple' in r.figures).toBe(false)
    expect(r.figures.pendingSalary).toBe(14000)
    expect(X.hexitSettle({ basic: 0, workingDays: 30, payFrom: '2026-12-01', lastWorkingDay: '2026-12-16' }).errors[0]).toMatch(/no basic salary/)
  })
  it('the printed statement says "Piece pay" with what it covers', () => {
    const f = X.hexitSettle(S({ piecePay: '4500', pieceNote: 'Hoodie 300 x 15' })).figures
    expect(j(X.hexitSettlementLines(f))).toEqual(j(O.hexitSettlementLines(f)))
    expect(X.hexitSettlementLines(f)[0]).toMatchObject({ label: 'Piece pay', detail: 'Pieces cut up to 2026-12-16: Hoodie 300 x 15', amount: 4500 })
  })
  it('hexitPrepareBuild keeps the typed fields for a piecesimple person and refuses when none are typed', () => {
    const exit = { _id: 'e1', employeeId: 'e1', employeeName: 'Employee A', status: 'clearance', type: 'resignation', lastWorkingDay: '2026-12-16', rev: 1, audit: [], checklist: {} }
    const ctx = { policy: X.hexitPolicy({ exitActive: true, exitNoticeDays: 0 }), today: '2026-12-17', workingDays: 26, holidays: [], slips: [], emp: { _id: 'e1', name: 'Employee A', payType: 'piecesimple', basicSalary: 0, advanceBalance: 0, loanBalance: 0 } }
    const a: any = X.hexitPrepareBuild(exit as any, { payFrom: '2026-12-01', piecePay: '4500', pieceNote: 'Hoodie 300 x 15' } as any, 'afnan', 'Owner One', 1, ctx as any)
    const b: any = O.hexitPrepareBuild(exit, { payFrom: '2026-12-01', piecePay: '4500', pieceNote: 'Hoodie 300 x 15' }, 'afnan', 'Owner One', 1, ctx)
    expect(a.error).toBeUndefined()
    expect(a.settlement.net).toBe(4500)
    expect(a.settlement.input).toMatchObject({ piecePay: 4500, pieceNote: 'Hoodie 300 x 15' })
    expect(j(a.settlement)).toEqual(j(b.settlement))
    expect((X.hexitPrepareBuild(exit as any, { payFrom: '2026-12-01' } as any, 'afnan', 'Owner One', 1, ctx as any) as any).error).toBeTruthy()
  })
})

describe('the portal print lists every simple piece line', () => {
  const rec = (o: Partial<SlipRecord> = {}): SlipRecord => ({ name: 's1', employee: 'e1', employee_name: 'Employee A', status: 'approved', pay_type: 'piecesimple', basic_salary: 0, gross_pay: 0, total_deduction: 0, net_pay: 0, ...o } as SlipRecord)
  const lines = Array.from({ length: 12 }, (_, i) => ({ variant: i === 2 ? 'ہوڈی سیاہ' : i === 5 ? 'Embroidered Winter Hood Sweatshirt Blk' : `Variant name ${i}`, qty: i + 1, pricePaisa: 1000, amount: (i + 1) * 10 }))
  const gross = lines.reduce((a, l) => a + l.amount, 0)
  it('one row per line, full name, pieces x price; the rows add up to the gross', () => {
    const d = buildPayslipDoc({ slip: rec({ gross_pay: gross, net_pay: gross, piece_simple_gross: gross, piece_simple_lines: lines }), employee: { id: 'e1', name: 'Employee A' } })
    const rows = d.earnings.rows.filter((r) => r.amount > 0)
    expect(rows).toHaveLength(12)
    expect(rows[5].label.en).toBe('Embroidered Winter Hood Sweatshirt Blk · 6 × 10.00')
    expect(rows[2].label.en).toContain('ہوڈی سیاہ')                    // the browser print draws Urdu: the name is kept whole
    expect(rows.reduce((a, r) => a + r.amount, 0)).toBe(gross)
    expect(d.earnings.gross).toBe(gross)
  })
  it('a slip stored without lines keeps its single total row', () => {
    const d = buildPayslipDoc({ slip: rec({ gross_pay: 2000, net_pay: 2000, piece_simple_gross: 2000 }), employee: { id: 'e1', name: 'Employee A' } })
    expect(d.earnings.rows.filter((r) => r.amount > 0).map((r) => r.amount)).toEqual([2000])
  })
  it('a 4-decimal price reads as such and the reason for PKR 0 is printed', () => {
    const d = buildPayslipDoc({ slip: rec({ piece_simple_lines: [{ variant: 'Hoodie', qty: 1200, pricePaisa: 833, price4: 83333, amount: 10000 }], piece_simple_gross: 10000, gross_pay: 10000 }), employee: { id: 'e1', name: 'Employee A' } })
    expect(d.earnings.rows.find((r) => r.amount === 10000)!.label.en).toBe('Hoodie · 1,200 × 8.3333')
    const z = buildPayslipDoc({ slip: rec({ piece_simple_lines: [{ variant: 'Hoodie', qty: 0, pricePaisa: 500, amount: 0 }], zero_pay_reason: 'Machine down all month' }), employee: { id: 'e1', name: 'Employee A' } })
    expect(z.earnings.rows.some((r) => r.note === 'Machine down all month')).toBe(true)
  })
  it('simplePriceText', () => {
    expect([simplePriceText({ pricePaisa: 1234 }), simplePriceText({ price4: 83333, pricePaisa: 833 }), simplePriceText({ price4: 83330, pricePaisa: 833 }), simplePriceText(null), simplePriceText({})]).toEqual(['12.34', '8.3333', '8.333', '', ''])
  })
})

describe('the attendance month table: no estimate for a piece person', () => {
  it('netEst is null for piecesimple and the number it always was for everyone else', () => {
    const emps = [{ _id: 'a', name: 'A', status: 'active', k40UserId: '1', basicSalary: 30000, payType: 'piecesimple' }, { _id: 'b', name: 'B', status: 'active', k40UserId: '2', basicSalary: 26000, payType: 'fixed' }]
    const rows = monthRows(emps as any, { a: { present: 5, late: 0, absent: 0 }, b: { present: 5, late: 0, absent: 0 } } as any, {}, '2026-11')
    expect(rows.find((r) => r.e._id === 'a')!.netEst).toBeNull()
    expect(rows.find((r) => r.e._id === 'b')!.netEst).toBe(26000)
  })
})
