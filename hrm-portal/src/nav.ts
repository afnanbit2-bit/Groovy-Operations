// Navigation registry for the shell, taken from the approved mock (portal-mock/kit.js: WS, the screen table and
// WORKER_OK). Every entry has a screen (Phases 1 to 7); a typed address with none shows "Page not found".
// Hidden mock screens (Roster, Shift Assignments, cancelled; public-profile and the like, reached by link) are
// not in the sidebar and are not listed.
import type { PortalRole } from '@/auth/roles'
import { featureOn, type FeatureKey } from '@/config/flags'
import { useSession } from '@/auth/session'

export interface Workspace {
  id: string
  label: string
  icon: string
  hidden?: boolean
}
export interface NavItem {
  id: string
  ws: string
  group: string
  title: string
  label?: string
  icon: string
  /** Workers see only items with this set (the mock's WORKER_OK whitelist). */
  worker?: boolean
  /** Label shown to workers instead of `label`. */
  workerLabel?: string
  /** Managers see this entry from this grade up. Grade is not in the Phase 0 session, so it stays hidden for managers until it is. */
  managerMinGrade?: number
  /** Owner only: hidden from managers and workers (sidebar and route). The server function behind it is owner-only too. */
  ownerOnly?: boolean
  /** Hidden (sidebar and route) while this switch is off (config/flags.ts). */
  flag?: FeatureKey
}

export const WORKSPACES: Workspace[] = [
  { id: 'people', label: 'People', icon: 'users' },
  { id: 'time', label: 'Time', icon: 'clock' },
  { id: 'leave', label: 'Leave', icon: 'calx' },
  { id: 'money', label: 'Money', icon: 'wallet' },
  { id: 'policy', label: 'Policy', icon: 'sliders' },
  { id: 'inbox', label: 'Notifications', icon: 'bell', hidden: true },
]

export const NAV_ITEMS: NavItem[] = [
  { id: 'home', ws: 'people', group: 'Overview', title: 'Home', icon: 'home', worker: true },
  { id: 'reports', ws: 'people', group: 'Overview', title: 'Reports', icon: 'bars' },
  { id: 'employees', ws: 'people', group: 'Employees', title: 'Employees', icon: 'users' },
  { id: 'departments', ws: 'people', group: 'Employees', title: 'Departments', icon: 'brief' },
  { id: 'my-team', ws: 'people', group: 'Employees', title: 'My Team', icon: 'users', worker: true },
  { id: 'my-profile', ws: 'people', group: 'Employees', title: 'My Profile', icon: 'user', worker: true },
  { id: 'signup-requests', ws: 'people', group: 'Employees', title: 'Sign-up Request', label: 'Sign-up Requests', icon: 'inbox', ownerOnly: true },
  { id: 'kiosk-requests', ws: 'people', group: 'Employees', title: 'Kiosk Requests', icon: 'inbox', managerMinGrade: 4 },
  { id: 'announcements', ws: 'people', group: 'Employees', title: 'Announcements', icon: 'bell', worker: true },
  { id: 'openings', ws: 'people', group: 'Recruitment', title: 'Hiring requests', icon: 'brief' },
  { id: 'candidates', ws: 'people', group: 'Recruitment', title: 'Candidates', label: 'Candidate book', icon: 'user' },
  { id: 'interviews', ws: 'people', group: 'Recruitment', title: 'Interviews', icon: 'chat' },
  { id: 'onboarding', ws: 'people', group: 'Recruitment', title: 'Onboarding checklists', label: 'Onboarding', icon: 'clip' },
  { id: 'attendance', ws: 'time', group: 'Attendance', title: 'Attendance', icon: 'uchk', worker: true },
  { id: 'checkins', ws: 'time', group: 'Attendance', title: 'Employee Checkin', icon: 'pin' },
  { id: 'att-requests', ws: 'time', group: 'Attendance', title: 'Attendance Requests', icon: 'mail', worker: true },
  { id: 'shift-requests', ws: 'time', group: 'Shifts', title: 'Shift Requests', icon: 'swap' },
  { id: 'shift-timings', ws: 'time', group: 'Shifts', title: 'Shift Timings', icon: 'sliders' },
  { id: 'holidays', ws: 'time', group: 'Days and hours', title: 'Holidays', icon: 'sun', worker: true },
  { id: 'overtime', ws: 'time', group: 'Days and hours', title: 'Overtime', icon: 'timer' },
  { id: 'leave', ws: 'leave', group: 'Leave', title: 'Leave', icon: 'calx' },
  { id: 'leave-self', ws: 'leave', group: 'Leave', title: 'Leave requests by workers', label: 'Worker leave requests', icon: 'inbox', worker: true, workerLabel: 'Leave' },
  { id: 'exits', ws: 'leave', group: 'Exits', title: 'Exits', icon: 'door' },
  { id: 'payroll', ws: 'money', group: 'Payroll', title: 'Payroll', icon: 'wallet' },
  { id: 'payslips', ws: 'money', group: 'Payroll', title: 'Payslip History', icon: 'file', worker: true },
  { id: 'advances', ws: 'money', group: 'Advances and loans', title: 'Advances', icon: 'coins', worker: true },
  { id: 'loans', ws: 'money', group: 'Advances and loans', title: 'Loans', icon: 'coins', worker: true, workerLabel: 'My loan' },
  { id: 'piece-rates', ws: 'money', group: 'Rates', title: 'Piece Rates', icon: 'list', flag: 'pieceRates' },
  { id: 'policy', ws: 'policy', group: 'Policy', title: 'Policy Engine', icon: 'sliders' },
  { id: 'policy-log', ws: 'policy', group: 'Policy', title: 'Change Log', icon: 'list' },
  { id: 'notifications', ws: 'inbox', group: 'Inbox', title: 'Notifications', icon: 'bell', worker: true },
]

export const HOME_ID = 'home'

export function findItem(id: string): NavItem | undefined {
  return NAV_ITEMS.find((i) => i.id === id)
}

export function itemAllowed(item: NavItem, role: PortalRole, grade: number | null = null): boolean {
  if (item.flag && !featureOn(item.flag, { dev: useSession().isDev.value })) return false
  if (item.ownerOnly && role !== 'owner') return false
  if (role === 'worker') return !!item.worker
  if (role === 'manager' && item.managerMinGrade && (grade == null || grade < item.managerMinGrade)) return false
  return true
}

export function itemLabel(item: NavItem, role: PortalRole): string {
  if (role === 'worker' && item.workerLabel) return item.workerLabel
  return item.label || item.title
}

export function itemsFor(ws: string, role: PortalRole, grade: number | null = null): NavItem[] {
  return NAV_ITEMS.filter((i) => i.ws === ws && itemAllowed(i, role, grade))
}

export function visibleWorkspaces(role: PortalRole, grade: number | null = null): Workspace[] {
  return WORKSPACES.filter((w) => !w.hidden && itemsFor(w.id, role, grade).length > 0)
}

export interface NavGroup {
  label: string
  items: NavItem[]
}
export function groupsFor(ws: string, role: PortalRole, grade: number | null = null): NavGroup[] {
  const out: NavGroup[] = []
  for (const it of itemsFor(ws, role, grade)) {
    let g = out.find((x) => x.label === it.group)
    if (!g) out.push((g = { label: it.group, items: [] }))
    g.items.push(it)
  }
  return out
}

export function firstItem(ws: string, role: PortalRole, grade: number | null = null): NavItem | undefined {
  return itemsFor(ws, role, grade)[0]
}

export const ICONS: Record<string, string> = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  calx: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18M10 14l4 4M14 14l-4 4"/>',
  uchk: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0"/><path d="m16 11 2 2 4-4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/>',
  bars: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M1.5 21a7.5 7.5 0 0 1 15 0"/><path d="M16 4.2a4 4 0 0 1 0 7.6M18.5 14.2A7.5 7.5 0 0 1 22.5 21"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  wallet: '<path d="M3 7a2 2 0 0 1 2-2h13v4"/><path d="M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2z"/><circle cx="16.5" cy="14.5" r="1"/>',
  brief: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18"/>',
  cd: '<path d="m6 9 6 6 6-6"/>',
  filter: '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
  cal: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18"/>',
  back: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
  clip: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9zM9 14l2 2 4-4"/>',
  door: '<path d="M5 21V4a1 1 0 0 1 1-1h8v18M3 21h18M14 5l5 1v15"/><circle cx="11" cy="12" r=".6"/>',
  coins: '<circle cx="9" cy="9" r="6"/><path d="M15.2 9.4A6 6 0 1 1 9.4 15.2"/>',
  swap: '<path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>',
  pin: '<path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  file: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  inbox: '<path d="M3 13h5l1 3h6l1-3h5M3 13l3-8h12l3 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  loan: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  cake: '<path d="M4 20h16v-7H4zM4 16c3 2 5-2 8 0s5 2 8 0M12 13V9M12 6.5v.5"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  minus: '<path d="M5 12h14"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v5M12 18h.01"/>',
  half: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>',
  dl: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  dot: '<circle cx="12" cy="12" r="2"/>',
}
