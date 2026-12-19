// The short reason shown as a native `title` tooltip (it also serves long-press on touch) on a button that cannot act: a write switch is off,
// the screen is owner only, or the role may not act. Only the wording lives here; each screen decides when it applies and no permission logic is in this file.
export const SWITCHED_OFF = 'Switched off'
export const OWNER_ONLY = 'Owner only'
export const NOT_ALLOWED = 'Not allowed for your role'

/** The tooltip for one button, or undefined when it can act. `ownerOnly` and `role` (permission) win over `off` (the build switch). */
export function whyOff(c: { off?: boolean; ownerOnly?: boolean; role?: boolean }): string | undefined {
  if (c.ownerOnly) return OWNER_ONLY
  if (c.role) return NOT_ALLOWED
  if (c.off) return SWITCHED_OFF
  return undefined
}
