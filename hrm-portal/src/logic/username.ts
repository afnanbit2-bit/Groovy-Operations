// Username rules for an approved sign-up. Source: auth-plan.md section 19 (server-enforced: 3 to 20 characters, lowercase letters,
// digits, dot, underscore; unique ignoring case against existing accounts and employees.username; immutable after approval) and the
// approved mock's messages (portal-mock/screens-e.js unCheck / UN_MSG). This is the CLIENT hint only: the server repeats every
// check and is the authority.
export const USERNAME_MIN = 3
export const USERNAME_MAX = 20
export const USERNAME_MSG = {
  len: 'Use 3 to 20 characters',
  chars: 'Lowercase letters, digits, dot and underscore only',
  taken: 'That username is taken',
} as const

export interface UsernameCheck {
  ok: boolean
  msg: string
}

/** Order of checks matches the mock: empty (no message), length, taken (case-insensitive), then characters. */
export function checkUsername(value: string, taken: Iterable<string> = []): UsernameCheck {
  const v = value
  if (!v) return { ok: false, msg: '' }
  if (v.length < USERNAME_MIN || v.length > USERNAME_MAX) return { ok: false, msg: USERNAME_MSG.len }
  const low = v.toLowerCase()
  for (const t of taken) if (String(t).toLowerCase() === low) return { ok: false, msg: USERNAME_MSG.taken }
  if (!/^[a-z0-9._]+$/.test(v)) return { ok: false, msg: USERNAME_MSG.chars }
  return { ok: true, msg: '' }
}
