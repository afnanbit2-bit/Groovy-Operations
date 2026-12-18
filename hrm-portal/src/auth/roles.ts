// Portal roles. The portal only needs three to decide what NAVIGATION to show (the mock's owner / manager /
// worker). The raw role comes from the ID token claim (auth plan A1) or, until that exists, from the USER_DEFS
// table copied from js/auth.js. Anything unknown is a worker: least privilege for the UI.
// This is display logic only. Firestore rules are the real fence, as in the main app.
export type PortalRole = 'owner' | 'manager' | 'worker'

export const PORTAL_ROLES: PortalRole[] = ['owner', 'manager', 'worker']

export function portalRoleFor(raw: string | null | undefined): PortalRole {
  const r = String(raw || '').toLowerCase()
  if (r === 'owner') return 'owner'
  // 'qa' is the test harness account. The main app styles it as an owner (every page visible, every write
  // refused by the rules), and the portal does the same for navigation.
  if (r === 'qa') return 'owner'
  if (r === 'manager') return 'manager'
  return 'worker'
}
