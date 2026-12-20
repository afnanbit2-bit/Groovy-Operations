import { createRouter, createWebHistory, type RouterHistory } from 'vue-router'
import Home from '@/views/Home.vue'
import Stub from '@/views/Stub.vue'
import MyProfile from '@/views/MyProfile.vue'
import MyTeam from '@/views/MyTeam.vue'
import PublicProfile from '@/views/PublicProfile.vue'
import SignupRequests from '@/views/SignupRequests.vue'
import SignupRequest from '@/views/SignupRequestGuarded.vue'
import Leave from '@/views/Leave.vue'
import LeaveSelf from '@/views/LeaveSelf.vue'
import AttRequests from '@/views/AttRequests.vue'
import ShiftRequests from '@/views/ShiftRequests.vue'
import Payslips from '@/views/Payslips.vue'
import Advances from '@/views/Advances.vue'
import KioskRequests from '@/views/KioskRequests.vue'
import KioskStation from '@/views/KioskStation.vue'
import Announcements from '@/views/Announcements.vue'
import Notifications from '@/views/Notifications.vue'
import Attendance from '@/views/Attendance.vue'
import Checkins from '@/views/Checkins.vue'
import ShiftTimings from '@/views/ShiftTimings.vue'
import Departments from '@/views/Departments.vue'
import Reports from '@/views/Reports.vue'
import Overtime from '@/views/Overtime.vue'
import Holidays from '@/views/Holidays.vue'
import Openings from '@/views/Openings.vue'
import Candidates from '@/views/Candidates.vue'
import Interviews from '@/views/Interviews.vue'
import Onboarding from '@/views/Onboarding.vue'
import Employees from '@/views/Employees.vue'
import Loans from '@/views/Loans.vue'
import Payroll from '@/views/Payroll.vue'
import Exits from '@/views/Exits.vue'
import PieceRates from '@/views/PieceRates.vue'
import Policy from '@/views/Policy.vue'
import PolicyLog from '@/views/PolicyLog.vue'
import { findItem, itemAllowed, HOME_ID } from '@/nav'
import { watch } from 'vue'
import { useSession } from '@/auth/session'
import { trySwap, onRouted } from '@/versionWatch'

/** Where a full navigation to a router location goes: the Vite base plus the path, e.g. /hrm/leave?x=1. */
export function fullLoadUrl(fullPath: string, base: string): string {
  return base.replace(/\/$/, '') + (fullPath.startsWith('/') ? fullPath : '/' + fullPath)
}

// History mode under /hrm/ (Vite base). Netlify serves /hrm/index.html for any /hrm/* path
// (netlify.toml redirect, above the main app's catch-all), so deep links and refreshes work.
export function makeRouter(history: RouterHistory = createWebHistory(import.meta.env.BASE_URL)) {
  const router = createRouter({
    history,
    routes: [
      { path: '/', redirect: '/home' },
      { path: '/home', name: 'home', component: Home },
      // Phase 1 screens. `navId` ties a route to its sidebar entry (title, highlight and the role filter below).
      { path: '/my-profile', name: 'my-profile', component: MyProfile, meta: { navId: 'my-profile' } },
      { path: '/my-team', name: 'my-team', component: MyTeam, meta: { navId: 'my-team', fullBleed: true } },
      { path: '/public-profile/:pid', name: 'public-profile', component: PublicProfile, meta: { navId: 'my-team', title: 'Public profile' } },
      { path: '/signup-requests', name: 'signup-requests', component: SignupRequests, meta: { navId: 'signup-requests' } },
      { path: '/signup-request/:rid', name: 'signup-request', component: SignupRequest, meta: { navId: 'signup-requests', title: 'Sign-up Request' } },
      // Phase 2 screens.
      { path: '/leave', name: 'leave', component: Leave, meta: { navId: 'leave' } },
      { path: '/leave-self', name: 'leave-self', component: LeaveSelf, meta: { navId: 'leave-self' } },
      { path: '/att-requests', name: 'att-requests', component: AttRequests, meta: { navId: 'att-requests' } },
      { path: '/shift-requests', name: 'shift-requests', component: ShiftRequests, meta: { navId: 'shift-requests' } },
      { path: '/payslips', name: 'payslips', component: Payslips, meta: { navId: 'payslips' } },
      { path: '/advances', name: 'advances', component: Advances, meta: { navId: 'advances' } },
      { path: '/kiosk-requests', name: 'kiosk-requests', component: KioskRequests, meta: { navId: 'kiosk-requests' } },
      { path: '/kiosk-station', name: 'kiosk-station', component: KioskStation, meta: { navId: 'kiosk-requests', title: 'Kiosk' } },
      { path: '/announcements', name: 'announcements', component: Announcements, meta: { navId: 'announcements' } },
      { path: '/notifications', name: 'notifications', component: Notifications, meta: { navId: 'notifications' } },
      // Phase 3 screens. (Roster and Shift Assignments were cancelled: they have no route, so they fall to the stub.)
      { path: '/attendance', name: 'attendance', component: Attendance, meta: { navId: 'attendance' } },
      { path: '/checkins', name: 'checkins', component: Checkins, meta: { navId: 'checkins' } },
      { path: '/shift-timings', name: 'shift-timings', component: ShiftTimings, meta: { navId: 'shift-timings' } },
      { path: '/holidays', name: 'holidays', component: Holidays, meta: { navId: 'holidays' } },
      { path: '/overtime', name: 'overtime', component: Overtime, meta: { navId: 'overtime' } },
      { path: '/reports', name: 'reports', component: Reports, meta: { navId: 'reports' } },
      // Phase 5: Recruitment. Owners and managers only (no `worker` flag on these nav items, so the role filter below sends a worker home).
      { path: '/openings', name: 'openings', component: Openings, meta: { navId: 'openings' } },
      { path: '/candidates', name: 'candidates', component: Candidates, meta: { navId: 'candidates' } },
      { path: '/interviews', name: 'interviews', component: Interviews, meta: { navId: 'interviews' } },
      { path: '/onboarding', name: 'onboarding', component: Onboarding, meta: { navId: 'onboarding' } },
      // Phase 6: people records and money. Owners and managers only (a worker keeps Advances and My loan: their own records).
      { path: '/employees', name: 'employees', component: Employees, meta: { navId: 'employees' } },
      { path: '/departments', name: 'departments', component: Departments, meta: { navId: 'departments' } },
      { path: '/exits', name: 'exits', component: Exits, meta: { navId: 'exits' } },
      { path: '/loans', name: 'loans', component: Loans, meta: { navId: 'loans' } },
      { path: '/piece-rates', name: 'piece-rates', component: PieceRates, meta: { navId: 'piece-rates' } },
      { path: '/policy', name: 'policy', component: Policy, meta: { navId: 'policy' } },
      { path: '/policy-log', name: 'policy-log', component: PolicyLog, meta: { navId: 'policy-log' } },
      // Phase 7: payroll. Owners and Mustafa only: the screen itself refuses Arfat and the nav hides it from workers.
      { path: '/payroll', name: 'payroll', component: Payroll, meta: { navId: 'payroll' } },
      // Anything else (Roster and Shift Assignments were cancelled) is "Page not found".
      { path: '/:id', name: 'screen', component: Stub },
      // A longer unknown path (/a/b/c) says the same, instead of Vue Router's "no match" warning and a blank page.
      { path: '/:pathMatch(.*)*', name: 'not-found', component: Stub },
    ],
  })
  // Role filter for deep links. The nav already hides what a role may not see; this stops a typed URL
  // opening a screen the nav hides. Display logic only, the rules remain the real fence.
  router.beforeEach(async (to, from) => {
    // A newer build is live (src/versionWatch.ts): this navigation is the safe moment, load the target page for real.
    // `from.name` is unset only for the very first navigation, which is already a fresh load.
    if (from.name && trySwap(true, fullLoadUrl(to.fullPath, import.meta.env.BASE_URL))) return false
    const navId = (to.meta.navId as string | undefined) ?? (to.name === 'screen' ? String(to.params.id) : undefined)
    if (!navId) return true
    const item = findItem(navId)
    if (!item) return true // unknown id: the Stub says "not found"
    const { role, status } = useSession()
    // A reload or typed URL navigates before Firebase has resolved the session; the role is still the 'worker' default then,
    // which would bounce every non-worker page to Home. Wait for the session to settle (signed out: let it through, the
    // sign-in gate in App.vue takes over).
    if (status.value === 'loading') await new Promise<void>((resolve) => { const stop = watch(status, (s) => { if (s !== 'loading') { stop(); resolve() } }) })
    if (status.value !== 'signedIn') return true
    // A manager's grade is not known until their employee record has loaded, so a grade-gated screen (Kiosk Requests) opens and says
    // "not for you" itself; the sidebar hides it until the grade is known.
    if (!itemAllowed(item, role.value, item.managerMinGrade ? 99 : null)) return { path: '/' + HOME_ID, replace: true }
    return true
  })
  router.afterEach(() => onRouted())
  return router
}
