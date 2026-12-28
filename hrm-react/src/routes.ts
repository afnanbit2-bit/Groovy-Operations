// One route per hrm-portal view. Paths are the portal's own (hrm-portal/src/router.ts), so a link means the same in both apps.
// `view` is the .vue file the route replaces; tests/routes.test.ts fails when a file appears in hrm-portal/src/views without an entry here.
import { NAV_ITEMS, findItem } from '@hrm/nav'

export interface AppRoute {
  path: string
  view: string
  /** The sidebar entry that owns this route (title, highlight, role filter). */
  navId?: string
  title: string
}

// Views reached through the sidebar: the path is '/' + nav id, the view file is named here.
const NAV_VIEWS: Record<string, string> = {
  home: 'Home', reports: 'Reports', employees: 'Employees', departments: 'Departments', 'my-team': 'MyTeam', 'my-profile': 'MyProfile',
  'signup-requests': 'SignupRequests', 'kiosk-requests': 'KioskRequests', announcements: 'Announcements', openings: 'Openings',
  candidates: 'Candidates', interviews: 'Interviews', onboarding: 'Onboarding', attendance: 'Attendance', checkins: 'Checkins',
  'att-requests': 'AttRequests', 'shift-requests': 'ShiftRequests', 'shift-timings': 'ShiftTimings', holidays: 'Holidays', overtime: 'Overtime',
  leave: 'Leave', 'leave-self': 'LeaveSelf', exits: 'Exits', payroll: 'Payroll', payslips: 'Payslips', advances: 'Advances', loans: 'Loans',
  'piece-rates': 'PieceRates', policy: 'Policy', 'policy-log': 'PolicyLog', notifications: 'Notifications',
}

// Views reached by link only (not in the sidebar).
const LINK_ROUTES: AppRoute[] = [
  { path: '/public-profile/:pid', view: 'PublicProfile', navId: 'my-team', title: 'Public profile' },
  { path: '/signup-request/:rid', view: 'SignupRequestGuarded', navId: 'signup-requests', title: 'Sign-up Request' },
  { path: '/kiosk-station', view: 'KioskStation', navId: 'kiosk-requests', title: 'Kiosk' },
  // New owner screen with no Vue view. NOT WIRED: see NOT_WIRED below.
  { path: '/org-setup', view: 'OrgSetup', navId: 'my-team', title: 'Set up the org chart' },
]

export const HOME_PATH = '/home'
export const IMPLEMENTED = new Set<string>(['Holidays', 'Departments', 'Checkins', 'Home', 'Attendance', 'Reports', 'Leave', 'LeaveSelf', 'AttRequests', 'ShiftRequests', 'Announcements', 'Overtime', 'Notifications', 'KioskRequests', 'ShiftTimings', 'Advances', 'Loans', 'PieceRates', 'Payroll', 'Payslips', 'Policy', 'PolicyLog', 'Openings', 'Candidates', 'Interviews', 'Onboarding', 'Employees', 'Exits', 'MyProfile', 'MyTeam', 'PublicProfile', 'SignupRequests', 'SignupRequestGuarded', 'KioskStation', 'OrgSetup'])

/** Screens built against a local port because the store they need is not on this branch. Saving does not write the company tree. */
export const NOT_WIRED = new Set<string>(['OrgSetup'])

export const ROUTES: AppRoute[] = [
  ...NAV_ITEMS.map((i) => ({ path: '/' + i.id, view: NAV_VIEWS[i.id] ?? '', navId: i.id, title: i.title })),
  ...LINK_ROUTES,
]

// Not routes in the portal either: Stub is its "Page not found" (NotFound here); WorkerAttendance is drawn inside Attendance for a worker; SignupRequest is drawn inside SignupRequestGuarded.
const NOT_ROUTES = ['Stub', 'WorkerAttendance', 'SignupRequest']

/** Every .vue view that is accounted for. */
export const COVERED_VIEWS = new Set<string>([...ROUTES.map((r) => r.view), ...NOT_ROUTES])

export function routeTitle(navId: string | undefined, fallback: string): string {
  return (navId && findItem(navId)?.title) || fallback
}
