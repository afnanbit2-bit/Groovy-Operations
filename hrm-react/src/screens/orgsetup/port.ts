// NOT WIRED. The "Set up the org chart" screen is built against this small typed port, because the hierarchy store (setLead / upsertSeat / removeSeat / setReportsTo on hrm_public/org)
// lives on another branch (claude/project-thread-psrj35: hrm-portal/src/stores/org.ts, logic/hierarchy.ts) and is not on this one (checked with git show; not merged). When it lands here,
// `useOrgStore()` is passed in as the port (its three actions already have these names and shapes; setReportsTo is the employee write) and `wired` becomes true.
// Until then `localPort` accepts every call, changes nothing anywhere, and the screen says so on every save.
export type SeatState = 'vacant' | 'undecided' | 'partner'
export interface Seat { id: string; title: string; dept: string; reportsTo: string; office: string; state: SeatState }
export type Leads = Record<string, string>
export interface PortResult { ok: boolean; message: string }
export interface OrgSetupPort {
  /** true only when the calls below write the real company tree. */
  readonly wired: boolean
  setLead(department: string, employeeId: string | null): Promise<PortResult>
  upsertSeat(seat: Seat): Promise<PortResult>
  removeSeat(id: string): Promise<PortResult>
  setReportsTo(employeeId: string, reportsTo: string): Promise<PortResult>
}
const NOT_WIRED: PortResult = { ok: true, message: 'Not wired: nothing was written.' }
export const localPort: OrgSetupPort = {
  wired: false,
  setLead: async () => NOT_WIRED,
  upsertSeat: async () => NOT_WIRED,
  removeSeat: async () => NOT_WIRED,
  setReportsTo: async () => NOT_WIRED,
}
