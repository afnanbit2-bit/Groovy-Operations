import { describe, it, expect } from 'vitest'
import { resolveIdentity, devSimulationAllowed } from '@/auth/session'
import { portalRoleFor } from '@/auth/roles'
import { itemAllowed, itemLabel, findItem, visibleWorkspaces, groupsFor } from '@/nav'

describe('role resolution', () => {
  it('reads role and empId from token claims first', () => {
    const r = resolveIdentity('afnan@groovy.op', { role: 'manager', empId: 'EMP-0042' })
    expect(r.role).toBe('manager')
    expect(r.empId).toBe('EMP-0042')
    expect(r.source).toBe('claims')
  })
  it('falls back to the USER_DEFS lookup by email (case-insensitive) when there are no claims', () => {
    const r = resolveIdentity('Afnan@Groovy.OP', {})
    expect(r.role).toBe('owner')
    expect(r.username).toBe('afnan')
    expect(r.source).toBe('userdefs')
    expect(r.empId).toBeNull()
  })
  it('an unknown account is a worker (least privilege for the UI)', () => {
    const r = resolveIdentity('nobody@example.com', null)
    expect(r.role).toBe('worker')
    expect(r.source).toBe('none')
  })
  it('maps the raw roles to the three portal roles; qa is owner-styled', () => {
    expect(portalRoleFor('owner')).toBe('owner')
    expect(portalRoleFor('manager')).toBe('manager')
    expect(portalRoleFor('qa')).toBe('owner')
    for (const raw of ['store', 'worker', 'viewer', 'packing', 'fulfillment', 'csr_lead', 'designer', 'creator_content_ops_lead', '', undefined, null]) {
      expect(portalRoleFor(raw as string)).toBe('worker')
    }
    expect(resolveIdentity('claude@groovy.op', {}).isQa).toBe(true)
  })
  it('the localhost simulation is refused on a real host', () => {
    expect(devSimulationAllowed({ hostname: 'groovyoperations.netlify.app' }, false)).toBe(false)
    expect(devSimulationAllowed({ hostname: 'localhost' }, false)).toBe(true)
    expect(devSimulationAllowed({ hostname: '127.0.0.1' }, false)).toBe(true)
  })
})

describe('nav registry', () => {
  it('worker whitelist matches the mock (no Shift Requests: shift changes go through the Kiosk) and relabels leave-self', () => {
    const w = visibleWorkspaces('worker').flatMap((ws) => groupsFor(ws.id, 'worker').flatMap((g) => g.items.map((i) => i.id)))
    expect(w.sort()).toEqual(['advances', 'announcements', 'att-requests', 'attendance', 'holidays', 'home', 'leave-self', 'loans', 'my-profile', 'my-team', 'payslips'].sort())
    expect(itemLabel(findItem('leave-self')!, 'worker')).toBe('Leave')
    expect(itemLabel(findItem('leave-self')!, 'owner')).toBe('Worker leave requests')
    expect(itemLabel(findItem('loans')!, 'worker')).toBe('My loan')
  })
  it('manager sees kiosk requests only from grade 4', () => {
    const k = findItem('kiosk-requests')!
    expect(itemAllowed(k, 'manager', null)).toBe(false)
    expect(itemAllowed(k, 'manager', 3)).toBe(false)
    expect(itemAllowed(k, 'manager', 4)).toBe(true)
    expect(itemAllowed(k, 'owner')).toBe(true)
  })
  it('hidden workspaces are not offered (Notifications is reached by the bell)', () => {
    expect(visibleWorkspaces('owner').map((w) => w.id)).not.toContain('inbox')
  })
})
