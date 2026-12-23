// Worker screens never name the staff member behind a message, decision or approval: they say "HR". Staff screens keep the real name.
// Display only; the stored documents still carry the name.
export const HR_LABEL = 'HR'

/** The name to show: the real one to staff, "HR" to a worker (and to anyone when the name is missing). */
export function staffLabel(name: unknown, isStaff: boolean): string {
  const n = typeof name === 'string' ? name.trim() : ''
  return isStaff && n ? n : HR_LABEL
}

/** A refusal written for staff ("Only Afnan, Ammar and Mustafa can ..."), reworded for whoever sees it: "Only HR can ...". Other text passes through. */
export function hrWords(message: string): string {
  return message.replace(/^Only Afnan, Ammar and Mustafa can /, 'Only HR can ')
}
