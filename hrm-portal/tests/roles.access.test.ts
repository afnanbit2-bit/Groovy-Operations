// Roles, not names, step 3: every login check in the portal is "the old list OR a role". Each one is asked with every code of the table, one at a time, on a made-up login,
// so a code that opens too much fails as well as one that opens too little. The codes are the ones of the same check in firestore.rules (docs/claude/roles.md).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { __setSessionForTest, resolveIdentity, useSession } from '@/auth/session'
import { ROL_TABLE } from '@/auth/rolesTable'
import { __setAdapterForTest } from '@/data/provider'
import { devFixtureAdapter } from '@/data/devFixtures'
import { OM, OWNERS, useActor } from '@/stores/p6'
import { useAdvancesStore } from '@/stores/advances'
import { useAnnouncementsStore } from '@/stores/announcements'
import { useAttendanceStore } from '@/stores/attendance'
import { useBirthdaysStore } from '@/stores/birthdays'
import { useEmployeesStore } from '@/stores/employees'
import { useExitsStore } from '@/stores/exits'
import { useHolidaysStore } from '@/stores/holidays'
import { useLeaveStore } from '@/stores/leave'
import { useLoansStore } from '@/stores/loans'
import { useOvertimeStore } from '@/stores/overtime'
import { usePayrollStore } from '@/stores/payroll'
import { usePieceRatesStore } from '@/stores/pieceRates'
import { useDefsStore } from '@/stores/policy'
import { useRequestsStore } from '@/stores/requests'
import { useShiftRequestsStore } from '@/stores/shiftRequests'
import { useShiftsStore } from '@/stores/shifts'
import { canCheckPayslips } from '@/stores/payrollWriter'
import * as A from '@/logic/advances'
import * as C from '@/logic/corrections'
import * as L from '@/logic/leave'
import * as R from '@/logic/shiftRequests'
import * as X from '@/logic/exits'

const CODES = ROL_TABLE.map((x) => x.code)
const OWN = ['own'], OPS = ['own', 'opm'], HR = ['own', 'opm', 'hra'], PAY = ['own', 'opm', 'ppr', 'pcl']
/** what it is, the roles that open it, who of the old lists it already opened for, the question */
const CHECKS: Array<[string, string[], readonly string[], () => boolean]> = [
  ['owner', OWN, OWNERS, () => useActor().isOwner.value],
  ['owner or operations manager', OPS, OM, () => useActor().isOm.value],
  ['answer an attendance request (screen)', HR, OM, () => useActor().isHr.value],
  ['approve an advance', OPS, OM, () => useAdvancesStore().canApprove],
  ['clear an advance', OWN, OWNERS, () => useAdvancesStore().canClear],
  ['post an announcement', OPS, OM, () => useAnnouncementsStore().canPost],
  ['correct attendance', HR, OM, () => useAttendanceStore().canCorrect],
  ['excuse a day', HR, OM, () => useAttendanceStore().canExcuse],
  ['write a birthday', OWN, OWNERS, () => useBirthdaysStore().canWrite],
  ['change an employee as an owner', OWN, OWNERS, () => useEmployeesStore().isOwner],
  ['see a login', OPS, OM, () => useEmployeesStore().canSeeLogin],
  ['manage an exit', HR, OM, () => useExitsStore().canManage],
  ['holidays', OWN, OWNERS, () => useHolidaysStore().isOwner],
  ['decide leave (default approvers list)', OWN, OM, () => useLeaveStore().canDecide],
  ['may save a leave decision but is not on the approvers list', ['opm', 'hra'], [], () => useLeaveStore().notListed],
  ['request a loan', OPS, OM, () => useLoansStore().canRequest],
  ['loans as an owner', OWN, OWNERS, () => useLoansStore().isOwner],
  ['decide a loan', OPS, OM, () => useLoansStore().canDecide],
  ['approve overtime', HR, OM, () => useOvertimeStore().canApprove],
  ['see payroll', [...PAY, 'pck'], OM, () => usePayrollStore().canView],
  ['prepare or pay a payslip', PAY, OM, () => usePayrollStore().canManage],
  ['save or recalculate a payslip', OWN, OWNERS, () => usePayrollStore().canProcess],
  ['check a payslip', OWN, OWNERS, () => usePayrollStore().canCheck],
  ['see the rate card', PAY, OM, () => usePieceRatesStore().canView],
  ['change the rate card', OWN, OWNERS, () => usePieceRatesStore().isOwner],
  ['change the policy', OWN, OWNERS, () => useDefsStore().isOwner],
  ['answer a shift request', HR, OM, () => useShiftRequestsStore().canAnswer],
  ['shift timings', OWN, OWNERS, () => useShiftsStore().isOwner],
]
/** A real session (not simulated) of a login whose token carries `r`. */
function as(username: string, r: string[], role: 'owner' | 'manager' | 'worker' = 'manager', claims: Record<string, unknown> = {}) {
  setActivePinia(createPinia())
  __setAdapterForTest(devFixtureAdapter({ hierarchy: true }))
  __setSessionForTest({ status: 'signedIn', uid: 'U-' + username, email: username + '@groovy.op', ...resolveIdentity(username + '@groovy.op', { role, r, ...claims }) })
}
beforeEach(() => { vi.stubGlobal('fetch', async () => { throw new Error('no network in this test') }) })
afterEach(() => { vi.unstubAllGlobals(); __setAdapterForTest(null as never) })

describe('the codes of a session', () => {
  it('come from the token, in table order; unknown codes and labels are dropped', () => {
    expect(resolveIdentity('testa@groovy.op', { role: 'manager', r: ['qcc', 'own', 'zzz', 'bnd', 'fac', 'qcc'] }).r).toEqual(['own', 'qcc'])
  })
  it('are [] when there are none, they are damaged, or the claims could not be read', () => {
    for (const c of [{}, { r: 'own' }, { r: { own: true } }, { r: [1, null] }, null, undefined]) expect(resolveIdentity('testa@groovy.op', c as never).r).toEqual([])
  })
  it('are [] for the test login whatever its token says, and [] in a simulated session', () => {
    expect(resolveIdentity('testa@groovy.op', { role: 'qa', r: ['own'] }).r).toEqual([])
    __setSessionForTest({ dev: true, role: 'owner', rawRole: 'owner' })
    expect(useSession().codes.value).toEqual([])
  })
  it('do not change the base role: the portal opens for a role holder as it did before', () => {
    for (const c of [{ role: 'worker' }, { role: 'manager' }, {}]) expect(resolveIdentity('testa@groovy.op', { ...c, r: ['own'] })).toEqual({ ...resolveIdentity('testa@groovy.op', c), r: ['own'] })
  })
  it('an acting session has the codes of the login it acts as', () => {
    as('testb', ['str'], 'worker', { actAs: 'U-x', actAsExp: Date.now() + 60000, actId: 'L' })
    expect(useSession().codes.value).toEqual(['str'])
  })
})

describe('each check: the old list, or exactly these roles', () => {
  it.each(CHECKS)('%s', (_name, codes, old, ask) => {
    const opened = CODES.filter((c) => (as('testa', [c]), ask()))
    expect(opened.sort()).toEqual([...codes].sort())
    as('testa', [])
    expect(ask()).toBe(false)
    as('testa', ['bnd', 'fac'])
    expect(ask()).toBe(false)
    for (const u of OM) {
      as(u, [])
      expect([u, ask()]).toEqual([u, old.includes(u)])
    }
  })
  it('a login whose base role is worker gets none of the staff screens by role', () => {
    for (const [name, , , ask] of CHECKS) {
      if (name === 'check a payslip') continue // answers who, not where: the button is on the payroll screen, which is refused
      as('testa', ['own', 'opm', 'hra', 'ppr'], 'worker')
      expect([name, ask()]).toEqual([name, false])
    }
  })
  it('the write behind an attendance request asks too', async () => {
    const answer = async (r: string[]) => (as('testa', r), (await useRequestsStore().decideAtt('no-such-request', 'reject', 'Test reason')).message)
    for (const c of CODES) expect([c, (await answer([c])) === 'Only HR decides requests.']).toEqual([c, !HR.includes(c)])
  })
})

describe('pure logic takes the codes from its caller', () => {
  const emp = { _id: 'e1', name: 'Test A', username: 'testx', k40UserId: '5', status: 'active' }
  it('who may: exactly these roles, and nobody without', () => {
    const only = (f: (u: string, codes?: readonly string[]) => boolean) => (expect(f('testa')).toBe(false), CODES.filter((c) => f('testa', [c])).sort())
    expect(only(C.can)).toEqual([...HR].sort())
    expect(only(X.hexitCan)).toEqual([...HR].sort())
    expect(only(L.leaveCan)).toEqual([...HR].sort())
    expect(only(R.canAnswer)).toEqual([...HR].sort())
    expect(only(A.canApproveAdvance)).toEqual([...OPS].sort())
    expect(only(A.canAutoApprove)).toEqual(OWN)
    expect(only(canCheckPayslips)).toEqual(OWN)
  })
  it('the builds refuse without a role and pass that check with one', () => {
    const who = /^Only Afnan/
    const err = (r: unknown) => String((r as { error?: string }).error || '')
    const today = '2026-12-10'
    const builds: Array<(codes?: string[]) => unknown> = [
      (codes) => C.build(emp, '2026-12-09', null, 'testa', 'Test A', 1, null, { today, codes }),
      (codes) => C.voidBuild({ employeeId: 'e1', date: '2026-12-09', status: 'active' }, 'x', 'testa', 'Test A', 1, codes),
      (codes) => L.buildLeave(emp as never, {} as never, 'testa', 'Test A', 1, { today, codes }),
      (codes) => L.decideLeave({ status: 'pending' } as never, 'reject', '', 'testa', 'Test A', 1, { codes }),
      (codes) => R.decide({ status: 'approved' } as never, 'approve', 'testa', 'Test A', 1, '', codes),
      (codes) => X.hexitBuild(emp, {}, 'testa', 'Test A', 1, { today, policy: X.hexitPolicy({}), existing: null, codes }),
      (codes) => X.hexitStatusBuild({ employeeId: 'e1', status: 'draft' }, 'zzz', '', 'testa', 'Test A', 1, { today, policy: X.hexitPolicy({}), codes }),
    ]
    for (const b of builds) {
      expect(err(b())).toMatch(who)
      expect(err(b(['bnd', 'fac', 'str']))).toMatch(who)
      expect(err(b(['hra']))).not.toMatch(who)
      expect(err(b(['hra']))).not.toBe('')
    }
  })
  it("the leave approvers list: 'owners' covers an Owner by role, a login on the list still needs the right", () => {
    const pol = (approvers: string[]) => ({ approvers }) as never
    expect(L.leaveApprover(pol(['owners']), 'testa', ['own'])).toBe(true)
    expect(L.leaveApprover(pol(['owners']), 'testa', ['hra'])).toBe(false)
    expect(L.leaveApprover(pol(['owners', 'testa']), 'testa', ['hra'])).toBe(true)
    expect(L.leaveApprover(pol(['owners', 'testa']), 'testa')).toBe(false)
  })
  it('an advance an Owner by role enters is approved at once; an Operations Manager\'s waits', () => {
    const make = (codes?: string[]) => A.buildRequest({ _id: 'e1', name: 'Test A' }, { employeeId: 'e1', amount: 100, reason: 'Test', plan: 1 } as never, { u: 'testa', name: 'Test', codes }, 1, 'a1')
    expect([make(['own']), make(['opm']), make()].map((r) => r.ok && r.autoApprove)).toEqual([true, false, false])
  })
})
