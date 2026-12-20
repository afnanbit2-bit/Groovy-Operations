// Extra checks of the employee form that the main app's form check (logic/employees.ts, a parity port) does not make:
// the login name (format, unique, locked once set) and a required salary. Existing records are never touched by these; they only judge a save.
export const EMP_USERNAME_RE = /^[a-z0-9._]{3,30}$/

/** '' when fine. `others` = every other employee (their usernames, any case). `baseUsername` = the stored one for an existing employee, '' for a new one. */
export function employeeUsernameError(username: string, baseUsername: string, others: ReadonlyArray<{ username?: unknown }>): string {
  const u = String(username || '').trim()
  const b = String(baseUsername || '').trim()
  if (b) return u === b ? '' : 'The username cannot be changed once it is set, because the login uses it. Nothing was changed.'
  if (!EMP_USERNAME_RE.test(u)) return 'Username must be 3 to 30 characters: lowercase letters, digits, dot or underscore.'
  if (others.some((o) => String(o.username || '').trim().toLowerCase() === u)) return 'That username is already used by another employee.'
  return ''
}

/** A blank salary is refused for a new employee and for one that has a salary today (it would otherwise save 0 and re-grade). */
export function employeeSalaryError(rawSalary: unknown, baseSalary: unknown, isNew: boolean): string {
  if (String(rawSalary ?? '').trim() !== '') return ''
  if (isNew || Number(baseSalary) > 0) return 'Enter the basic salary. A blank salary is not saved as 0.'
  return ''
}
