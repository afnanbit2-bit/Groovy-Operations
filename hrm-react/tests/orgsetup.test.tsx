// "Set up the org chart" wired to the portal's own stores (stores/org.ts, stores/employees.ts) and logic/hierarchy.ts. Writes go only to the dev fake adapter.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { devFixtureAdapter } from '@hrm/data/devFixtures'
import { useEmployeesStore } from '@hrm/stores/employees'
import { useOrgStore } from '@hrm/stores/org'
import { buildHierarchy } from '@hrm/logic/hierarchy'
import { OrgSetup } from '~/screens/OrgSetup'
import { applyStep, problems, steps, type Person } from '~/screens/orgsetup/model'
import { mountScreen } from './helpers'

afterEach(() => vi.restoreAllMocks())
const open = async (role: 'owner' | 'manager' = 'owner') => {
  mountScreen(<OrgSetup />, { role, adapter: devFixtureAdapter({ floor: true }), path: '/org-setup' })
  await screen.findByTestId('leads-table', {}, { timeout: 8000 })
}
const sel = (label: string) => screen.getByLabelText(label) as HTMLSelectElement
const P = (id: string, department = 'A', reportsTo = ''): Person => ({ id, name: id.toUpperCase(), title: '', department, username: id, reportsTo })

describe('org setup: gating', () => {
  it('is owner only (a manager gets the denied card and no store is read)', async () => {
    mountScreen(<OrgSetup />, { role: 'manager', adapter: devFixtureAdapter({ floor: true }), path: '/org-setup' })
    expect(await screen.findByTestId('orgsetup-denied')).toBeTruthy()
    expect(screen.queryByTestId('leads-table')).toBeNull()
    expect(useOrgStore().status).toBe('idle')
  })
  it('no longer says it is not wired', async () => {
    await open()
    expect(screen.queryByTestId('not-wired')).toBeNull()
  })
})

describe('org setup: problem flags come from logic/hierarchy.ts', () => {
  const codes = (people: Person[], d: Partial<{ leads: Record<string, string>; rt: Record<string, string> }>) => problems(people, { leads: d.leads ?? {}, seats: [], rt: d.rt ?? {} })
  it('matches buildHierarchy issue for issue', () => {
    const people = [P('a'), P('b'), P('c', 'B')]
    const rt = { a: 'b', b: 'a', c: 'zz' }, leads = { A: 'c', B: 'nobody' }
    const mine = codes(people, { rt, leads }).map((i) => i.code).sort()
    const real = buildHierarchy(people.map((p) => ({ id: p.id, name: p.name, username: p.username, designation: '', department: p.department, reportsTo: rt[p.id as keyof typeof rt] || '', status: 'active' })), leads, []).issues.map((i) => i.code).sort()
    expect(mine).toEqual(real)
    expect(mine).toEqual(expect.arrayContaining(['cycle', 'dangling-reports-to', 'lead-outside-department', 'lead-unknown-person']))
  })
  it('loop and too-deep block saving; dangling and lead flags only warn', () => {
    const chain = Array.from({ length: 10 }, (_, i) => P('p' + i)), rt: Record<string, string> = {}
    for (let i = 1; i < 10; i++) rt['p' + i] = 'p' + (i - 1)
    expect(codes(chain, { rt }).filter((i) => i.blocks).map((i) => i.code)).toContain('too-deep')
    expect(codes([P('a'), P('b')], { rt: { a: 'b', b: 'a' } }).some((i) => i.blocks && i.code === 'cycle')).toBe(true)
    const soft = codes([P('a', 'B'), P('b')], { rt: { b: 'zz' }, leads: { A: 'a' } })
    expect(soft.map((i) => i.code).sort()).toEqual(['dangling-reports-to', 'lead-outside-department'])
    expect(soft.some((i) => i.blocks)).toBe(false)
    expect(codes([P('a'), P('b')], { rt: { b: 'a' }, leads: { A: 'a' } })).toEqual([])
  })
  it('steps lists only changed items, reporting lines first, and applyStep folds them into the baseline', () => {
    const base = { leads: { A: 'a' }, seats: [{ id: 's1', title: 'T', department: 'A', reportsTo: 'a', office: '1', state: 'vacant' as const }], rt: { a: '', b: 'a' } }
    const d = { leads: { B: 'b' }, seats: [{ ...base.seats[0], title: 'T2' }, { id: 's2', title: 'U', department: 'A', reportsTo: '', office: '2', state: 'partner' as const }], rt: { a: 'b', b: 'a' } }
    const st = steps(base, d, ['a', 'b'])
    expect(st.map((s) => s.kind)).toEqual(['reportsTo', 'lead', 'lead', 'seat', 'seat'])
    expect(st[1]).toEqual({ kind: 'lead', dept: 'A', id: null })
    expect(steps(base, base, ['a', 'b'])).toEqual([])
    expect(st.reduce(applyStep, base)).toEqual(d)
    expect(steps(base, { ...base, seats: [] }, ['a', 'b'])).toEqual([{ kind: 'removeSeat', id: 's1' }])
  })
})

describe('org setup: Save calls the store actions with the right arguments', () => {
  it('reports-to, lead, new seat and remove seat reach setReportsTo / setLead / upsertSeat / removeSeat and the stored document', async () => {
    await open()
    const emp = useEmployeesStore(), org = useOrgStore()
    const rtSpy = vi.spyOn(emp, 'setReportsTo'), leadSpy = vi.spyOn(org, 'setLead'), seatSpy = vi.spyOn(org, 'upsertSeat'), rmSpy = vi.spyOn(org, 'removeSeat')
    const people = emp.rows.filter((r) => r.status !== 'inactive')
    // a reporting line: pick the first person without one and set their boss to somebody else
    const who = people.find((p) => !p.reportsTo && p._id !== people[0]._id) ?? people[1]
    const boss = people.find((p) => p._id !== who._id && p._id !== people.find((q) => q.reportsTo === who._id)?._id)!
    await userEvent.selectOptions(sel('Reports to, ' + who.name), boss._id)
    // a lead
    const dept = who.department!
    await userEvent.selectOptions(sel('Lead of ' + dept), boss._id)
    // a seat
    await userEvent.click(screen.getByTestId('seat-add'))
    await userEvent.type(screen.getByLabelText('Seat title'), 'Store keeper')
    await userEvent.selectOptions(screen.getByLabelText('Kind'), 'vacant')
    await userEvent.selectOptions(screen.getByLabelText('Department'), dept)
    await userEvent.selectOptions(screen.getByLabelText('Reports to'), boss._id)
    await userEvent.selectOptions(screen.getByLabelText('Office'), '2')
    await userEvent.click(screen.getByTestId('seat-ok'))
    expect(screen.queryByTestId('osu-save-error')).toBeNull()
    await userEvent.click(screen.getByTestId('osu-save'))
    await userEvent.click(screen.getByTestId('confirm-ok'))
    await waitFor(() => expect(seatSpy).toHaveBeenCalled(), { timeout: 8000 })
    expect(rtSpy).toHaveBeenCalledWith(who._id, boss._id)
    expect(leadSpy).toHaveBeenCalledWith(dept, boss._id)
    const seat = seatSpy.mock.calls[0][0]
    expect(seat).toMatchObject({ title: 'Store keeper', state: 'vacant', department: dept, reportsTo: boss._id, office: '2' })
    expect(seat.id).toMatch(/^s\d+$/)
    expect(rtSpy).toHaveBeenCalledTimes(1); expect(leadSpy).toHaveBeenCalledTimes(1); expect(seatSpy).toHaveBeenCalledTimes(1); expect(rmSpy).not.toHaveBeenCalled()
    await waitFor(() => expect((screen.getByTestId('osu-save') as HTMLButtonElement).disabled).toBe(true), { timeout: 8000 })
    // what is stored: the document the workers read
    await org.load(true)
    expect(org.doc.leads[dept]).toBe(boss._id)
    expect(org.doc.seats.map((s) => s.title)).toContain('Store keeper')
    const node = org.doc.nodes.find((n) => n.id === who._id)!
    expect(node.reportsTo).toBe(boss._id)
    expect(Object.keys(node).sort()).toEqual(['department', 'id', 'lead', 'name', 'office', 'reportsTo', 'title']) // whitelist: no pay, grade, phone
    // now remove that seat
    await userEvent.click(within(screen.getByTestId('seats-table')).getByRole('button', { name: /Remove seat Store keeper/ }))
    await userEvent.click(screen.getByTestId('confirm-ok'))
    await userEvent.click(screen.getByTestId('osu-save'))
    await userEvent.click(screen.getByTestId('confirm-ok'))
    await waitFor(() => expect(rmSpy).toHaveBeenCalledWith(seat.id), { timeout: 8000 })
    await waitFor(async () => { await org.load(true); expect(org.doc.seats.length).toBe(0) })
  })
  it('a loop is flagged and blocks Save: no store action runs', async () => {
    await open()
    const emp = useEmployeesStore(), org = useOrgStore()
    const rtSpy = vi.spyOn(emp, 'setReportsTo'), leadSpy = vi.spyOn(org, 'setLead')
    const a = emp.rows[0], b = emp.rows[1]
    await userEvent.selectOptions(sel('Reports to, ' + a.name), b._id)
    await userEvent.selectOptions(sel('Reports to, ' + b.name), a._id)
    expect(within(screen.getByTestId('issues')).getAllByText('Loop').length).toBeGreaterThan(0)
    await userEvent.click(screen.getByTestId('osu-save'))
    await userEvent.click(screen.getByTestId('confirm-ok'))
    expect(await screen.findByTestId('osu-save-error')).toHaveTextContent(/Fix the loop/)
    expect(rtSpy).not.toHaveBeenCalled(); expect(leadSpy).not.toHaveBeenCalled()
  })
  it('a store refusal is shown honestly and the change stays unsaved', async () => {
    await open()
    const emp = useEmployeesStore()
    vi.spyOn(emp, 'setReportsTo').mockResolvedValue({ ok: false, message: 'Not saved: you do not have permission for this change. Tell HR.' })
    const who = emp.rows[2], boss = emp.rows[3]
    await userEvent.selectOptions(sel('Reports to, ' + who.name), boss._id)
    await userEvent.click(screen.getByTestId('osu-save'))
    await userEvent.click(screen.getByTestId('confirm-ok'))
    expect(await screen.findByTestId('osu-save-error')).toHaveTextContent(/not saved: Not saved: you do not have permission/i)
    expect((screen.getByTestId('osu-save') as HTMLButtonElement).disabled).toBe(false)
  })
  it('discard puts the stored lines back', async () => {
    await open()
    const emp = useEmployeesStore()
    const who = emp.rows[2], boss = emp.rows[3]
    const before = sel('Reports to, ' + who.name).value
    await userEvent.selectOptions(sel('Reports to, ' + who.name), boss._id)
    await userEvent.click(screen.getByTestId('osu-discard'))
    await userEvent.click(screen.getByTestId('confirm-ok'))
    expect(sel('Reports to, ' + who.name).value).toBe(before)
  })
})
