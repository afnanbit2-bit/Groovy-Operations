// Every rebuilt people screen, mounted for every role against the dev fake adapter. Checks: no crash, something readable, no console errors, and that a worker never sees pay.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { devFixtureAdapter } from '@hrm/data/devFixtures'
import { Openings } from '~/screens/Openings'
import { Candidates } from '~/screens/Candidates'
import { Interviews } from '~/screens/Interviews'
import { Onboarding } from '~/screens/Onboarding'
import { Employees } from '~/screens/Employees'
import { Exits } from '~/screens/Exits'
import { MyProfile } from '~/screens/MyProfile'
import { MyTeam } from '~/screens/MyTeam'
import { SignupRequests } from '~/screens/SignupRequests'
import { Policy } from '~/screens/Policy'
import { PolicyLog } from '~/screens/PolicyLog'
import { KioskStation } from '~/screens/KioskStation'
import { OrgSetup } from '~/screens/OrgSetup'
import { mountScreen, type Role } from './helpers'

const SCREENS: Array<[string, () => React.JSX.Element, string]> = [
  ['Openings', () => <Openings />, '/openings'], ['Candidates', () => <Candidates />, '/candidates'], ['Interviews', () => <Interviews />, '/interviews'],
  ['Onboarding', () => <Onboarding />, '/onboarding'], ['Employees', () => <Employees />, '/employees'], ['Exits', () => <Exits />, '/exits'],
  ['MyProfile', () => <MyProfile />, '/my-profile'], ['MyTeam', () => <MyTeam />, '/my-team'], ['SignupRequests', () => <SignupRequests />, '/signup-requests'],
  ['Policy', () => <Policy />, '/policy'], ['PolicyLog', () => <PolicyLog />, '/policy-log'], ['KioskStation', () => <KioskStation />, '/kiosk-station'], ['OrgSetup', () => <OrgSetup />, '/org-setup'],
]
const ROLES: Role[] = ['owner', 'manager', 'worker', 'qa']
afterEach(() => vi.restoreAllMocks())

describe.each(SCREENS)('%s', (name, ui, path) => {
  it.each(ROLES)('mounts for %s without errors', async (role) => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    mountScreen(ui(), { role, adapter: devFixtureAdapter({ floor: true }), path })
    await waitFor(() => expect(screen.queryByTestId('loader-logo')).toBeNull(), { timeout: 8000 })
    await new Promise((r) => setTimeout(r, 60))
    expect((document.body.textContent ?? '').trim().length).toBeGreaterThan(20)
    expect(document.body.textContent).not.toMatch(/—|Something went wrong|undefined|\[object Object\]/)
    expect(err.mock.calls.map((c) => String(c[0]).slice(0, 200))).toEqual([])
  })
})

describe('worker sees no pay or limits', () => {
  it.each(['MyProfile', 'MyTeam', 'Employees'])('%s', async (name) => {
    const s = SCREENS.find((x) => x[0] === name)!
    mountScreen(s[1](), { role: 'worker', adapter: devFixtureAdapter({ floor: true }), path: s[2] })
    await new Promise((r) => setTimeout(r, 400))
    expect(document.body.textContent).not.toMatch(/Rs\.? ?\d|PKR|loan limit|grade limit/i)
  })
})
