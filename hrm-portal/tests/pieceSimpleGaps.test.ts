// G3: the period sheet (register) and its CSV show 'Piece' for a simple piece payslip (payType 'piecesimple') as they do for the old piece type, not a basic of 0.
// Dummy numbers only (the repository is public).
import { describe, it, expect } from 'vitest'
import { registerRows, registerCsv } from '@/logic/payroll'

const slip = (o: Record<string, unknown>) => ({ _id: 's1', employeeId: 'e1', employeeName: 'Employee A', department: 'Cutting', paygrade: 'P1', basicSalary: 0, grossSalary: 2000, netPayable: 2000, status: 'approved', ...o })

describe('G3: register shows Piece for both piece pay types', () => {
  it('rows: piece is true for piece and piecesimple, false for fixed', () => {
    const rows = registerRows([slip({ _id: 'a', employeeName: 'A', payType: 'piece' }), slip({ _id: 'b', employeeName: 'B', payType: 'piecesimple' }), slip({ _id: 'c', employeeName: 'C', payType: 'fixed', basicSalary: 26000 }), slip({ _id: 'd', employeeName: 'D' })])
    expect(rows.map((r) => r.piece)).toEqual([true, true, false, false])
  })
  it('CSV: the Basic cell reads Piece for a piecesimple slip and the basic for a fixed one', () => {
    const csv = registerCsv(registerRows([slip({ employeeName: 'B', payType: 'piecesimple' }), slip({ _id: 's2', employeeName: 'C', payType: 'fixed', basicSalary: 26000 })]))
    const lines = csv.split('\r\n')
    expect(lines[1].split(',')[4]).toBe('Piece')
    expect(lines[2].split(',')[4]).toBe('26000')
  })
})
