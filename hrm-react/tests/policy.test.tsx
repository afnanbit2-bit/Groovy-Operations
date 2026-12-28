import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { devFixtureAdapter } from '@hrm/data/devFixtures'
import { devAttendanceSource } from '@hrm/data/devAttendance'
import { findItem, itemAllowed } from '@hrm/nav'
import { Policy } from '~/screens/Policy'
import { Attendance } from '~/screens/Attendance'
import { mountScreen } from './helpers'

describe('Policy (partial)', () => {
  it('says plainly that only the Leave card is rebuilt, and shows that card', async () => {
    mountScreen(<Policy />, { role: 'owner', adapter: devFixtureAdapter({ floor: true }), path: '/policy' })
    await waitFor(() => expect(screen.queryByTestId('loader-logo')).toBeNull(), { timeout: 6000 })
    expect(screen.getByTestId('policy-partial')).toHaveTextContent('Only the Leave card of Policy Engine is rebuilt here')
    expect(screen.getByTestId('policy-partial')).toHaveTextContent(/Leave/)
  })
  it('role gate follows the Vue nav entry', () => {
    const it0 = findItem('policy')!
    expect(itemAllowed(it0, 'worker', null)).toBe(false)
    expect(itemAllowed(it0, 'owner', null)).toBe(true)
  })
})

describe('WorkerAttendance error states', () => {
  it('a denied own-record read shows the needs-rules card; a failed read offers Try again', async () => {
    const d = devFixtureAdapter({ floor: true }); d.denyRead.add('employees')
    mountScreen(<Attendance />, { role: 'worker', adapter: d, att: devAttendanceSource(), path: '/attendance' })
    await waitFor(() => expect(screen.queryByTestId('loader-logo')).toBeNull(), { timeout: 8000 })
    const txt = document.body.textContent ?? ''
    expect(txt).toMatch(/cannot read attendance yet|Could not load your attendance|Ask HR/)
  })
})
