// A request document stores the sender's name as the page knew it when it was sent. For a worker without a special entry that was the
// login name ("saad.rana"), not the person's name. These pure helpers say which stored names are really login names, so a staff screen
// can look up the real one. Display only: nothing here rewrites a stored document.

/** True for a name that is written the way a login is: lowercase letters and digits joined by dots, dashes or underscores, no spaces. */
export function looksLikeLogin(name: unknown): boolean {
  const n = typeof name === 'string' ? name.trim() : ''
  return n !== '' && /^[a-z0-9]+([._-][a-z0-9]+)*$/.test(n)
}

/** The name to show on a staff screen: the employee record's name when it is known, else the stored one. */
export function shownName(stored: unknown, real: unknown): string {
  const r = typeof real === 'string' ? real.trim() : ''
  if (r) return r
  return typeof stored === 'string' ? stored : ''
}

/** The ids of rows whose stored name is a login name and whose real name is not known yet (what a staff screen has to look up). */
export function idsToResolve(rows: ReadonlyArray<{ employeeId?: string; employeeName?: string }>, known: Record<string, string>): string[] {
  const out = new Set<string>()
  for (const r of rows) if (r.employeeId && !(r.employeeId in known) && looksLikeLogin(r.employeeName)) out.add(r.employeeId)
  return [...out]
}
