// The ported payroll modules are mechanical copies of the main app's plain JS (`// @ts-nocheck`), so their inferred types are meaningless. The typed Phase 7 code reaches them
// through these `any` handles: the figures are judged by the parity tests, not by the type checker.
import * as P from './payPeriods'
import * as C from './payrollCore'
import * as I from './payIndividual'
import * as PM from './purchasesCore'
export const pp: any = P
export const pc: any = C
export const pi: any = I
export const pm: any = PM
