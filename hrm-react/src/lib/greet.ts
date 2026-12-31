import { looksLikeLogin } from '@hrm/logic/personName'

/** The first name to greet: the employee record's name, else the session name; a login-shaped name ("imran.t") is never used, the greeting says "there". */
export function greetName(ownName: string, sessionName: string): string {
  const shown = (ownName || sessionName || '').trim()
  return (looksLikeLogin(shown) ? '' : shown.split(' ')[0]) || 'there'
}
