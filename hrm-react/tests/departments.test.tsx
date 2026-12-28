import { describe, expect, it, vi, afterEach } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { devFixtureAdapter } from '@hrm/data/devFixtures'
import * as D from '@hrm/logic/departments'
import { useDepartmentsStore } from '@hrm/stores/departments'
import { useEmployeesStore } from '@hrm/stores/employees'
import { Departments } from '~/screens/Departments'
import { mountScreen } from './helpers'

afterEach(() => vi.restoreAllMocks())
const open = async (role: Parameters<typeof mountScreen>[1]['role'], path = '/departments', adapter = devFixtureAdapter({})) => {
  const r = mountScreen(<Departments />, { role, adapter, path })
  await waitFor(() => expect(screen.queryByTestId('loader-logo')).toBeNull())
  return r
}
const row = (name: string) => document.querySelector(`[data-dept="${name}"]`) as HTMLElement

describe('Departments: roles', () => {
  it('owner sees the table with Create, Rename, Remove and an enabled shift select', async () => {
    await open('owner')
    expect(screen.getByTestId('dept-create')).toBeInTheDocument()
    expect(document.querySelectorAll('[data-dept]').length).toBeGreaterThanOrEqual(8)
    const sel = screen.getAllByLabelText('Default shift')[0] as HTMLSelectElement
    expect(sel).not.toBeDisabled()
    expect(document.querySelectorAll('[data-rename]').length).toBeGreaterThan(0)
  })
  it.each(['manager', 'qa'] as const)('%s reads: no Create, no Rename/Remove, selects disabled', async (role) => {
    await open(role)
    expect(screen.queryByTestId('dept-create')).toBeNull()
    expect(document.querySelectorAll('[data-rename]').length).toBe(0)
    for (const s of screen.getAllByLabelText('Default shift')) expect(s).toBeDisabled()
    if (role === 'manager') expect(screen.getByText(/Only owners can create, rename or remove departments/)).toBeInTheDocument()
  })
  it('people counts equal the logic module over the loaded employees (parity)', async () => {
    await open('owner')
    const emp = useEmployeesStore()
    const expected = D.rowsFor(useDepartmentsStore().config, emp.rows)
    for (const r of expected) expect(within(row(r.name)).getByText(String(r.people), { selector: '[data-people]' })).toBeInTheDocument()
  })
})

describe('Departments: states', () => {
  it('loading first', () => {
    mountScreen(<Departments />, { role: 'owner', path: '/departments' })
    expect(screen.getByTestId('loader-logo')).toHaveTextContent('Loading departments')
  })
  it('denied and error', async () => {
    const a = devFixtureAdapter({})
    a.denyRead.add('employees')
    await open('manager', '/departments', a)
    expect(screen.getByTestId('needs-rules')).toBeInTheDocument()
    const b = devFixtureAdapter({})
    b.query = async () => { throw new Error('offline') }
    await open('owner', '/departments', b)
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load the people')
  })
  it('manager arriving from the job form is told only owners can create, and Back returns with resume=1', async () => {
    await open('manager', '/departments?create=1&return=/openings')
    expect(screen.getByTestId('dept-owners-only')).toHaveTextContent('Only owners can create departments')
    fireEvent.click(screen.getAllByTestId('dept-back')[0])
    expect(screen.getByTestId('where')).toHaveTextContent('/openings?resume=1')
  })
})

describe('Departments: writes use the store actions with the Vue arguments', () => {
  it('Create: validates, calls ds.create(name, shift, custom, known) and goes back with ?dept=', async () => {
    await open('owner', '/departments?create=1&return=/openings')
    const ds = useDepartmentsStore()
    const spy = vi.spyOn(ds, 'create')
    const dlg = await screen.findByRole('dialog', { name: 'Create department' }) // the hiring form hand-off opens it on its own
    fireEvent.click(within(dlg).getByTestId('dc-save'))
    await waitFor(() => expect(within(dlg).getByTestId('dc-err')).toBeInTheDocument()) // empty name refused by the store
    fireEvent.change(within(dlg).getByLabelText('Name*'), { target: { value: 'Embroidery' } })
    fireEvent.change(within(dlg).getByLabelText('Default shift'), { target: { value: 'custom' } })
    fireEvent.change(within(dlg).getByLabelText('Start'), { target: { value: '08:00' } })
    fireEvent.click(within(dlg).getByTestId('dc-save'))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/openings?dept=Embroidery'))
    expect(spy).toHaveBeenLastCalledWith('Embroidery', 'custom', { start: '08:00', end: '17:00', lunchMinutes: '60' }, expect.any(Array))
  })
  it('Create then the row exists, and a duplicate name is refused', async () => {
    const { adapter } = await open('owner')
    fireEvent.click(screen.getByTestId('dept-create'))
    const dlg = await screen.findByRole('dialog')
    fireEvent.change(within(dlg).getByLabelText('Name*'), { target: { value: 'Embroidery' } })
    fireEvent.click(within(dlg).getByTestId('dc-save'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(row('Embroidery')).toBeTruthy())
    expect(adapter.calls.some((c) => c.collection === 'hrm_policies' || c.collection === 'hrm_public' || c.op !== 'get' && c.op !== 'query')).toBe(true)
    fireEvent.click(screen.getByTestId('dept-create'))
    const d2 = await screen.findByRole('dialog')
    fireEvent.change(within(d2).getByLabelText('Name*'), { target: { value: 'embroidery' } })
    fireEvent.click(within(d2).getByTestId('dc-save'))
    await waitFor(() => expect(within(d2).getByTestId('dc-err')).toBeInTheDocument())
  })
  it('default shift select calls ds.setShift(name, value); Custom opens the times dialog first', async () => {
    await open('owner')
    const ds = useDepartmentsStore()
    const spy = vi.spyOn(ds, 'setShift')
    const first = document.querySelector('[data-dept]') as HTMLElement
    const name = first.getAttribute('data-dept')!
    const sel = within(first).getByLabelText('Default shift') as HTMLSelectElement
    const choice = Array.from(sel.options).map((o) => o.value).find((v) => v && v !== 'custom' && v !== sel.value)!
    fireEvent.change(sel, { target: { value: choice } })
    await waitFor(() => expect(spy).toHaveBeenCalledWith(name, choice))
    fireEvent.change(within(row(name)).getByLabelText('Default shift'), { target: { value: 'custom' } })
    const dlg = await screen.findByRole('dialog', { name: `Custom shift: ${name}` })
    fireEvent.change(within(dlg).getByLabelText('End'), { target: { value: '18:30' } })
    fireEvent.click(within(dlg).getByTestId('cu-save'))
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith(name, 'custom', { start: '09:00', end: '18:30', lunchMinutes: '60' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
  it('Rename and Remove are locked while a department has people or is built in; a new empty one can be renamed then removed', async () => {
    await open('owner')
    fireEvent.click(screen.getByTestId('dept-create'))
    const dlg = await screen.findByRole('dialog')
    fireEvent.change(within(dlg).getByLabelText('Name*'), { target: { value: 'Temp Dept' } })
    fireEvent.click(within(dlg).getByTestId('dc-save'))
    await waitFor(() => expect(row('Temp Dept')).toBeTruthy())
    const busyRow = Array.from(document.querySelectorAll('[data-dept]')).find((r) => Number(r.querySelector('[data-people]')!.textContent) > 0) as HTMLElement
    expect(within(busyRow).getByRole('button', { name: 'Rename' })).toBeDisabled()
    expect(within(busyRow).getByRole('button', { name: 'Remove' })).toBeDisabled()
    const ds = useDepartmentsStore()
    const rn = vi.spyOn(ds, 'rename'); const rmv = vi.spyOn(ds, 'remove')
    fireEvent.click(within(row('Temp Dept')).getByRole('button', { name: 'Rename' }))
    const d2 = await screen.findByRole('dialog', { name: 'Rename Temp Dept' })
    fireEvent.change(within(d2).getByLabelText('New name*'), { target: { value: 'Temp Two' } })
    fireEvent.click(within(d2).getByTestId('dr-save'))
    await waitFor(() => expect(row('Temp Two')).toBeTruthy())
    expect(rn).toHaveBeenCalledWith('Temp Dept', 'Temp Two', expect.any(Array), expect.any(Array))
    fireEvent.click(within(row('Temp Two')).getByRole('button', { name: 'Remove' }))
    const d3 = await screen.findByRole('dialog', { name: 'Remove Temp Two' })
    fireEvent.click(within(d3).getByTestId('dr-confirm'))
    await waitFor(() => expect(row('Temp Two')).toBeFalsy())
    expect(rmv).toHaveBeenCalledWith('Temp Two', expect.any(Array))
  })
  it('the read-only QA account cannot write: store refuses', async () => {
    await open('qa')
    const r = await useDepartmentsStore().create('Nope', '', undefined, [])
    expect(r.ok).toBe(false)
  })
})
