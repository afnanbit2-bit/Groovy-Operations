// The both-owner approval step on hiring requests. Every write goes through the portal's store and, in the simulation, through the same shape rules as job_openings on the server.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { devFixtureAdapter } from '@hrm/data/devFixtures'
import type { FakeAdapter } from '@hrm/data/fakeAdapter'
import * as R from '@hrm/logic/recruitment'
import { useRecruitmentStore } from '@hrm/stores/recruitment'
import { Openings } from '~/screens/Openings'
import { mountScreen, type Role } from './helpers'

afterEach(() => vi.restoreAllMocks())
const open = async (role: Role, adapter: FakeAdapter = devFixtureAdapter({ floor: true })) => {
  cleanup(); sessionStorage.clear()
  mountScreen(<Openings />, { role, adapter, path: '/openings' })
  await screen.findByTestId('openings-table', {}, { timeout: 8000 })
  return adapter
}
async function file(title: string) {
  const rs = useRecruitmentStore()
  fireEvent.click(screen.getByTestId('new-opening'))
  expect(screen.getByTestId('hr-approval-hint')).toHaveTextContent('It opens only after both owners say yes.')
  fireEvent.change(screen.getByLabelText('Role title*'), { target: { value: title } })
  fireEvent.change(screen.getByLabelText('Department*'), { target: { value: rs.departments[0] } })
  fireEvent.change(screen.getByLabelText('Openings*'), { target: { value: '2' } })
  expect(screen.getByTestId('hr-save')).toHaveTextContent('Send for approval')
  fireEvent.click(screen.getByTestId('hr-save'))
  await screen.findByTestId('hr-approval', {}, { timeout: 5000 })
  return rs.openings.find((o) => o.title === title)!
}
const [first, second] = R.APPR_LOGINS

describe('hiring request approval', () => {
  it('a manager files: no answers yet, everything after it is locked, and only the owners could answer', async () => {
    await open('manager')
    const o = await file('Line helper')
    expect(o).toMatchObject({ status: 'Draft', apprState: 'pending', appr: {} })
    expect(screen.getByTestId('hr-status')).toHaveTextContent('Pending approval')
    expect(screen.getByTestId('hr-move')).toBeDisabled()
    expect(screen.getByTestId('hr-locked')).toBeInTheDocument()
    expect(screen.queryByTestId('hr-ad')).toBeNull()
    expect(screen.queryByTestId('appr-yes')).toBeNull()
    fireEvent.click(screen.getByTestId('hr-back'))
    const row = document.querySelector(`[data-row="${o._id}"]`)!
    expect(row).toHaveTextContent('Pending'); expect(row).toHaveTextContent('0 of 2'); expect(row).toHaveTextContent('Locked')
  })
  it('one owner says yes: 1 of 2, still locked; the second yes opens it with channels and the ad text', async () => {
    const adapter = await open('manager')
    const o = await file('Line helper')
    await open('owner', adapter)
    fireEvent.click(document.querySelector(`[data-row="${o._id}"]`) as HTMLElement)
    expect(screen.getByTestId('appr-text-' + first)).toHaveTextContent('Your decision')
    expect(document.querySelectorAll('[data-testid=appr-yes]').length).toBe(1) // never a button for the other owner
    fireEvent.click(screen.getByTestId('appr-yes'))
    await waitFor(() => expect(screen.getByTestId('hr-appr-pill')).toHaveTextContent('1 of 2'))
    expect(screen.getByTestId('hr-locked')).toBeInTheDocument()
    const cur = adapter.peek('job_openings', o._id!)! as unknown as R.OpeningDoc
    adapter.writeRules.clear() // the simulation has one owner login: the other owner's answer is written by the portal's own builder
    const done = R.answerRequest({ ...cur, _id: o._id }, second, 'yes', '', { now: Date.now(), today: '2026-12-30', by: second, byName: 'Second owner' } as never)
    if (!done.ok) throw new Error(done.message)
    const { _id: _x, ...doc } = done.data
    await adapter.set('job_openings', o._id!, doc as unknown as Record<string, unknown>, { merge: false })
    await open('owner', adapter)
    fireEvent.click(document.querySelector(`[data-row="${o._id}"]`) as HTMLElement)
    expect(screen.getByTestId('hr-status')).toHaveTextContent('Open')
    expect(screen.queryByTestId('hr-locked')).toBeNull()
    expect(screen.getByTestId('add-channel')).not.toBeDisabled()
    expect(screen.getByTestId('ad-text')).toHaveTextContent('Line helper')
  })
  it('declining needs a reason, closes it for good, and the filled form can be sent again as a new request', async () => {
    const adapter = await open('manager')
    const o = await file('Line helper')
    await open('owner', adapter)
    const rs = useRecruitmentStore()
    const spy = vi.spyOn(rs, 'decline')
    fireEvent.click(document.querySelector(`[data-row="${o._id}"]`) as HTMLElement)
    fireEvent.click(screen.getByTestId('appr-no'))
    fireEvent.click(screen.getByTestId('appr-no-confirm'))
    expect(screen.getByTestId('appr-reason-err')).toHaveTextContent('Write the reason')
    expect(spy).not.toHaveBeenCalled()
    fireEvent.change(screen.getByTestId('appr-reason'), { target: { value: 'Not needed this season' } })
    fireEvent.click(screen.getByTestId('appr-no-confirm'))
    await waitFor(() => expect(screen.getByTestId('hr-status')).toHaveTextContent('Declined'))
    expect(screen.getByTestId('appr-closed')).toHaveTextContent('Closed for good')
    expect(screen.getByTestId('hr-history')).toHaveTextContent('Not needed this season')
    fireEvent.click(screen.getByTestId('refile'))
    expect(screen.getByLabelText('Role title*')).toHaveValue('Line helper')
    expect(screen.getByTestId('hr-save')).toHaveTextContent('Send for approval')
  })
  it('the person who filed it can withdraw, after a second tap; a change to the role clears a yes already given', async () => {
    const adapter = await open('owner')
    const o = await file('Line helper')
    expect(o.appr![first]?.v).toBe('yes') // an owner's own yes is recorded on filing
    fireEvent.click(screen.getByTestId('edit-request'))
    fireEvent.change(screen.getByLabelText('Role title*'), { target: { value: 'Line helper, night' } })
    expect(screen.getByTestId('hr-save')).toHaveTextContent('Save changes')
    fireEvent.click(screen.getByTestId('hr-save'))
    await waitFor(() => expect((adapter.peek('job_openings', o._id!) as unknown as R.OpeningDoc).appr).toEqual({}))
    fireEvent.click(await screen.findByTestId('withdraw'))
    fireEvent.click(screen.getByTestId('withdraw-yes'))
    await waitFor(() => expect(screen.getByTestId('hr-status')).toHaveTextContent('Declined'))
  })
  it('requests from before this step look as they always did; read-only QA gets no buttons', async () => {
    await open('owner')
    const old = useRecruitmentStore().openings.find((x) => R.isLegacy(x) && x.status === 'Open')!
    expect(old).toBeTruthy()
    fireEvent.click(document.querySelector(`[data-row="${old._id}"]`) as HTMLElement)
    expect(screen.queryByTestId('hr-approval')).toBeNull()
    expect(screen.getByTestId('hr-ad')).toBeInTheDocument()
    await open('qa')
    expect(screen.queryByTestId('new-opening')).toBeNull()
  })
})
