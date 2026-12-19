// src/logic/employees.ts and src/logic/policy.ts against the ORIGINAL pure functions in js/hrm.js. hrm.js is one big browser script with no module.exports, so the test
// cuts the named top-level functions and constants out of the file text, runs them in a vm with the globals they read, and compares answers over many inputs.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext, createContext } from 'node:vm'
import { resolve } from 'node:path'
import * as E from '@/logic/employees'
import * as PO from '@/logic/policy'
import * as PP from '@/logic/ppol'

const root = resolve(__dirname, '../..')
const src = readFileSync(resolve(root, 'js/hrm.js'), 'utf8').split('\n')
function grab(name: string): string {
  const i = src.findIndex((l) => new RegExp('^(async )?function ' + name + '\\b').test(l) || new RegExp('^const ' + name + '\\b').test(l))
  if (i < 0) throw new Error('not found ' + name)
  if (/^const /.test(src[i])) { let j = i; while (!src[j].trimEnd().endsWith(';')) j++; return src.slice(i, j + 1).join('\n') }
  if (src[i].trimEnd().endsWith('}') && (src[i].match(/{/g) || []).length === (src[i].match(/}/g) || []).length) return src[i]
  let j = i; while (src[j] !== '}') j++
  return src.slice(i, j + 1).join('\n')
}
const NAMES = ['_PAY_DAY_RE', '_payDayNum', '_hrmDigits', '_hrmEmployeeFormError', '_hrmMaskLast4', '_provisionalJoinDateValue', '_isProvisionalJoinDate', '_hrmGradeTarget', '_hrmGradeChangeText', '_hrmFindDuplicateEmployees', 'POLICY_DEFS', '_policyParse']
const ps = readFileSync(resolve(root, 'js/payroll-policy.js'), 'utf8')
const ctx: any = { module: { exports: {} }, console, Date, Math, JSON, Object, Array, String, Number, isNaN, parseInt, parseFloat, RegExp, Set, Map, Promise, window: {}, Infinity }
createContext(ctx)
runInNewContext(ps, ctx)
runInNewContext(NAMES.map(grab).join('\n') + '\nthis.__o={_payDayNum,_hrmEmployeeFormError,_hrmMaskLast4,_provisionalJoinDateValue,_isProvisionalJoinDate,_hrmGradeTarget,_hrmGradeChangeText,_hrmFindDuplicateEmployees,POLICY_DEFS,_policyParse,_hrmDigits}', ctx)
const O = ctx.__o
const j = (x: unknown) => JSON.parse(JSON.stringify(x === undefined ? null : x, (_k, v) => (typeof v === 'number' && !isFinite(v) ? '__nan' : v)))
const TODAY = '2026-12-17'
ctx._payTodayPkt = () => TODAY

const OTHERS: any[] = [{ _id: 'x1', name: 'Other', cnic: '35202-1234567-1', k40UserId: '7' }, { _id: 'x2', name: '', cnic: '', k40UserId: 12 }]
const BASES: any[] = [null, { basicSalary: 30000, joinDate: '1999-01-01', cnic: '123', k40UserId: '3' }, { basicSalary: 40000, joinDate: '2024-01-01', cnic: '35202-1234567-9', k40UserId: '9' }]
const DATAS: any[] = [{}, { joinDate: '2026-12-18' }, { joinDate: '2026-12-19' }, { joinDate: '1999-12-31' }, { joinDate: 'x' }, { joinDate: '2026-02-30' }, { joinDate: '2024-06-01' },
  { cnic: '12345' }, { cnic: '3520212345671' }, { cnic: '35202-1234567-1' }, { cnic: '3520212345671' , basicSalary: 1 }, { k40UserId: '7' }, { k40UserId: '8' }, { k40UserId: '12' }, { basicSalary: 5 }]
const RAWS: any[] = [undefined, '', '35000', '-5', '12.5', '1e3', 'abc', ' 20 ', '1.', 12]

describe('hrm.js pure functions parity', () => {
  it('form error', () => {
    let n = 0
    for (const d of DATAS) for (const b of BASES) for (const r of RAWS) {
      expect(E.hrmEmployeeFormError(d, r, b, OTHERS, TODAY)).toBe(O._hrmEmployeeFormError(d, r, b, OTHERS))
      n++
    }
    expect(n).toBeGreaterThan(300)
    for (const v of [null, undefined, '', '1234', '****', 'AB-12 3456789', 5]) { expect(E.hrmMaskLast4(v)).toBe(O._hrmMaskLast4(v)); expect(E.hrmDigits(v)).toBe(O._hrmDigits(v)) }
    for (const k of ['2026-12-17', '2026-02-30', '2024-02-29', 'x', null, 5, '2026-1-1']) expect(j(E.payDayNum(k))).toEqual(j(O._payDayNum(k)))
  })
  it('provisional join date, duplicates', () => {
    const all: any[] = ([1, 2, 3, 4, 5] as any[]).map((i: number): any => ({ _id: 'p' + i, joinDate: '2026-01-01', username: i < 3 ? 'Dup' : 'u' + i })).concat([{ _id: 'q', joinDate: '2026-05-05', username: 'dup' }, { _id: 'r', username: ' ', status: 'inactive' }, { _id: 's', username: 'DUP', status: 'inactive' }])
    ctx.allEmployees = all
    expect(E.provisionalJoinDateValue(all)).toBe(O._provisionalJoinDateValue())
    for (const e of [{}, { joinDate: '2026-01-01' }, { joinDate: '2026-05-05' }]) {
      expect(E.isProvisionalJoinDate(e, undefined, all)).toBe(O._isProvisionalJoinDate(e))
      expect(E.isProvisionalJoinDate(e, '2026-05-05', all)).toBe(O._isProvisionalJoinDate(e, '2026-05-05'))
    }
    expect(j(E.hrmFindDuplicateEmployees(all))).toEqual(j(O._hrmFindDuplicateEmployees()))
    expect(E.hrmFindDuplicateEmployees(all).length).toBe(1)
  })
  it('grade target and notice', () => {
    const pols: any[] = [null, {}, { paygrades: { P1: { salaryMax: 30000 }, P2: { salaryMax: 60000 }, P3: { salaryMax: 90000 }, P4: { salaryMax: 120000 }, P5: { salaryMax: 999999 } } }]
    for (const pol of pols) {
      ctx.hrmPolicies = pol
      for (const base of [null, { paygrade: 'P1', basicSalary: 20000 }, { paygrade: 'P1' }, { paygrade: '' }])
        for (const over of [undefined, { basicSalary: 40000, payType: 'fixed', status: 'active' }, { basicSalary: 40000, status: 'inactive' }, { basicSalary: 20000 }, { payType: 'piece', basicSalary: 0 }]) {
          const a = E.hrmGradeTarget(base, over, pol), b = O._hrmGradeTarget(base, over)
          expect(j(a)).toEqual(j(b))
          for (const why of [undefined, ' Press.']) expect(E.hrmGradeChangeText(a, why)).toBe(O._hrmGradeChangeText(b, why))
        }
    }
  })
  it('policy defs and parse', () => {
    // the portal adds earlyLeaveMaxMinutes (the early-leave cap) and a planned-start sentence on earlyLeaveDeductFrom; the main app has neither
    const own = (ds: any[]) => ds.filter((d) => d.key !== 'earlyLeaveMaxMinutes').map((d) => (d.key === 'earlyLeaveDeductFrom' ? { ...d, desc: d.desc.replace('. Planned start: 5 Jan 2027', '') } : d))
    expect(j(own(PO.POLICY_DEFS))).toEqual(j(O.POLICY_DEFS))
    expect(PO.POLICY_DEFS.find((d: any) => d.key === 'earlyLeaveMaxMinutes')).toMatchObject({ min: 30, max: 600, def: 120, type: 'number' })
    expect(PO.POLICY_DEFS.length).toBeGreaterThan(30)
    const raws = ['', ' ', '5', '5.5', '-1', '0', '31', '500', 'true', 'false', 'x', '2026-12-17', '2026-13-40', '1.05', '1.055', 'shiftEnd', '09:00']
    for (const d of PO.POLICY_DEFS.filter((x: any) => x.key !== 'earlyLeaveMaxMinutes')) for (const r of raws) expect(j(PO.policyParse(d, r))).toEqual(j(O._policyParse(O.POLICY_DEFS.find((x: any) => x.key === d.key), r)))
  })
  it('keeps ppol available', () => { expect(typeof PP.ppolPolicy).toBe('function') })
})
