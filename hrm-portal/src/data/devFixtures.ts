// FAKE data for the localhost-only dev simulation (?devrole=...) and for Playwright. Invented people, no real names, nothing here
// is ever shipped as data: the module is only used when `session.dev` is true, which `devSimulationAllowed` limits to localhost.
// `?devhier=none` removes every reportsTo so the "Hierarchy not set up yet" state can be shown.
import { FakeAdapter } from './fakeAdapter'

interface P {
  id: string
  user: string
  name: string
  title: string
  dept: string
  grade: string
  boss: string
  about?: string
  ask?: string[]
  banner?: { a: string; b: string }
  mobile?: string
}
const PEOPLE: P[] = [
  { id: 'EMP-0038', user: 'dev-owner', name: 'Imran Sheikh', title: 'Director, Operations', dept: 'Management', grade: 'P5', boss: '', about: 'Runs day to day operations across every floor and keeps the plan moving.', ask: ['Operations', 'Planning'], banner: { a: '#0ea5e9', b: '#6366f1' } },
  { id: 'EMP-0040', user: 'dev-manager', name: 'Bilal Khan', title: 'Head of Merchandising', dept: 'Merchandising', grade: 'P4', boss: 'EMP-0038', about: 'Leads the merchandising team and owns the buyer calendar. Likes clear dates and short updates.', ask: ['Buyer calendar', 'Costing'], banner: { a: '#f97316', b: '#ec4899' } },
  { id: 'EMP-0042', user: 'dev-worker', name: 'Sara Ahmed', title: 'Senior Merchandiser', dept: 'Merchandising', grade: 'P3', boss: 'EMP-0040', about: 'Plans and tracks sample and bulk orders for the knitwear line. Works with the cutting and stitching floors on dates and quantities.', ask: ['Sample orders', 'Cutting dates', 'Fabric swatches'] },
  { id: 'EMP-0043', user: 'hira.s', name: 'Hira Siddiqui', title: 'Senior Merchandiser', dept: 'Merchandising', grade: 'P3', boss: 'EMP-0040', about: 'Looks after the winter knitwear orders from first sample to the last carton.', ask: ['Winter range', 'Sampling'], banner: { a: '#8b5cf6', b: '#ec4899' } },
  { id: 'EMP-0044', user: 'omar.f', name: 'Omar Farooq', title: 'Merchandiser', dept: 'Merchandising', grade: 'P2', boss: 'EMP-0040', about: 'Follows up trims and accessories so nothing waits at the stitching line.', ask: ['Trims', 'Accessories'], banner: { a: '#10b981', b: '#0ea5e9' } },
  { id: 'EMP-0045', user: 'maryam.q', name: 'Maryam Qureshi', title: 'Merchandiser', dept: 'Merchandising', grade: 'P2', boss: 'EMP-0042', about: 'Keeps sample approvals and buyer comments in one tidy place.', ask: ['Sample approvals'], banner: { a: '#e11d48', b: '#7c3aed' } },
  { id: 'EMP-0046', user: 'danish.r', name: 'Danish Raza', title: 'Assistant Merchandiser', dept: 'Merchandising', grade: 'P1', boss: 'EMP-0042', about: 'New to the team and learning order tracking. Ask me where a sample is right now.', ask: ['Sample tracking'], banner: { a: '#22c55e', b: '#a3e635' } },
]

export function devFixtureAdapter(opts: { hierarchy?: boolean } = {}): FakeAdapter {
  const hier = opts.hierarchy !== false
  const employees: Record<string, Record<string, unknown>> = {}
  const profiles: Record<string, Record<string, unknown>> = {}
  for (const p of PEOPLE) {
    employees[p.id] = {
      name: p.name, username: p.user, designation: p.title, department: p.dept, joinDate: '2022-03-14', k40UserId: '17',
      shiftStart: '09:00', shiftEnd: '18:00', paygrade: p.grade, status: 'active', ...(hier && p.boss ? { reportsTo: p.boss } : {}),
    }
    // `empId` and `reportsTo` on a profile are ADDITIVE fields that do not exist in live data yet; the fixture shows the state once
    // the hierarchy builder (Ammar, later) has written them.
    const uid = p.user.startsWith('dev-') ? p.user : `dev-${p.id}`
    profiles[uid] = { uid, username: p.user, displayName: p.name, jobTitle: p.title, department: p.dept, about: p.about || '', askMe: p.ask || [], ...(p.banner ? { banner: p.banner } : {}), ...(hier ? { empId: p.id, ...(p.boss ? { reportsTo: p.boss } : {}) } : {}) }
  }
  return new FakeAdapter({ employees, user_profiles: profiles })
}
