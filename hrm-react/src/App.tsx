import { useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { itemAllowed, findItem } from '@hrm/nav'
import { useThemeStore } from '@hrm/stores/theme'
import { KitContainer } from '@kit/lib/container'
import { Skeleton } from '@kit/components/ui/skeleton'
import { useStoreState, useVue } from '~/bridge'
import { HOME_PATH, IMPLEMENTED, ROUTES, routeTitle } from '~/routes'
import { Shell } from '~/shell/Shell'
import { session } from '~/shell/session'
import { Placeholder } from '~/screens/Placeholder'
import { Holidays } from '~/screens/Holidays'
import { Departments } from '~/screens/Departments'
import { Checkins } from '~/screens/Checkins'
import { Home } from '~/screens/Home'
import { Attendance } from '~/screens/Attendance'
import { Reports } from '~/screens/Reports'
import { Leave } from '~/screens/Leave'
import { LeaveSelf } from '~/screens/LeaveSelf'
import { AttRequests } from '~/screens/AttRequests'
import { ShiftRequests } from '~/screens/ShiftRequests'
import { Announcements } from '~/screens/Announcements'
import { Overtime } from '~/screens/Overtime'
import { Notifications } from '~/screens/Notifications'
import { KioskRequests } from '~/screens/KioskRequests'
import { ShiftTimings } from '~/screens/ShiftTimings'
import { Policy } from '~/screens/Policy'
import { Advances } from '~/screens/Advances'
import { Loans } from '~/screens/Loans'
import { PieceRates } from '~/screens/PieceRates'
import { Payroll } from '~/screens/Payroll'
import { Payslips } from '~/screens/Payslips'
import { PolicyLog } from '~/screens/PolicyLog'
import { Openings } from '~/screens/Openings'
import { Candidates } from '~/screens/Candidates'
import { Interviews } from '~/screens/Interviews'
import { Onboarding } from '~/screens/Onboarding'
import { Employees } from '~/screens/Employees'
import { Exits } from '~/screens/Exits'
import { MyProfile } from '~/screens/MyProfile'
import { MyTeam } from '~/screens/MyTeam'
import { PublicProfile } from '~/screens/PublicProfile'
import { SignupRequests } from '~/screens/SignupRequests'
import { SignupRequestGuarded } from '~/screens/SignupRequest'
import { KioskStation } from '~/screens/KioskStation'
import { OrgSetup } from '~/screens/OrgSetup'

const IMPLEMENTATIONS: Record<string, () => React.JSX.Element> = { Holidays, Departments, Checkins, Home, Attendance, Reports, Leave, LeaveSelf, AttRequests, ShiftRequests, Announcements, Overtime, Notifications, KioskRequests, ShiftTimings, Policy, Advances, Loans, PieceRates, Payroll, Payslips, PolicyLog, Openings, Candidates, Interviews, Onboarding, Employees, Exits, MyProfile, MyTeam, PublicProfile, SignupRequests, SignupRequestGuarded, KioskStation, OrgSetup: () => <OrgSetup /> }

/** Same rule as the portal's router guard: a typed address for a screen the role may not see goes home. */
function Guarded({ navId, children }: { navId?: string; children: React.ReactNode }) {
  const role = useVue(session.role)
  const isDev = useVue(session.isDev)
  const item = navId ? findItem(navId) : undefined
  if (item && !itemAllowed(item, role, item.managerMinGrade ? 99 : null)) return <Navigate to={HOME_PATH} replace />
  void isDev
  return <>{children}</>
}

export function App() {
  const status = useVue(session.status)
  const theme = useStoreState(useThemeStore, (s) => s.theme)
  // the portal host is the kit scope itself (it carries the Studio tokens); #root is outside it, so a dialog drawn there had no colours
  const [host, setHost] = useState<HTMLElement | null>(null)
  return (
    <div className="grvy-kit min-h-dvh" data-pal="studio" data-theme={theme} ref={(el) => { if (el) { el.style.position = 'relative'; setHost((h) => h ?? el) } }}>
      <KitContainer.Provider value={host}>
        {status !== 'signedIn' ? (
          <div className="p-6" role="status" aria-label="Signing in"><Skeleton className="h-8 w-64" /></div>
        ) : (
          <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
            <Routes>
              <Route element={<Shell />}>
                <Route index element={<Navigate to={HOME_PATH} replace />} />
                {ROUTES.map((r) => {
                  const Impl = IMPLEMENTATIONS[r.view]
                  return (
                    <Route
                      key={r.path}
                      path={r.path}
                      element={<Guarded navId={r.navId}>{Impl ? <Impl /> : <Placeholder title={routeTitle(r.navId, r.title)} view={r.view} />}</Guarded>}
                    />
                  )
                })}
                <Route path="*" element={<Placeholder title="Page not found" view="Stub" />} />
              </Route>
            </Routes>
          </BrowserRouter>
        )}
      </KitContainer.Provider>
    </div>
  )
}
