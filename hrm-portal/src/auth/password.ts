// Change password, moved here from the main app header into My Profile > Security. Same method as js/auth.js:522-524
// (submitChangePassword): re-authenticate with the CURRENT password, then updatePassword. Same error wording. The Firebase calls are
// injected so tests run without Firebase.
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword, type User } from 'firebase/auth'
import { getPortalAuth } from './firebase'
import { checkNewPassword } from '@/logic/password'
import { READ_ONLY_TEXT } from '@/data/readOnly'

export interface PasswordDeps {
  getUser: () => User | null
  reauth: (user: User, email: string, current: string) => Promise<void>
  update: (user: User, next: string) => Promise<void>
}

export const realPasswordDeps: PasswordDeps = {
  getUser: () => getPortalAuth().currentUser,
  reauth: async (user, email, current) => {
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(email, current))
  },
  update: (user, next) => updatePassword(user, next),
}

export interface ChangeInput {
  current: string
  next: string
  confirm: string
  email: string | null
  username: string | null
  name: string
  /** The read-only QA account never changes a password (checked first, before any Firebase call). */
  readOnly?: boolean
}

/** Returns an error message to show, or '' on success. Order of checks is the main app's. */
export async function changePassword(i: ChangeInput, deps: PasswordDeps = realPasswordDeps): Promise<string> {
  if (i.readOnly) return READ_ONLY_TEXT
  if (!i.current || !i.next || !i.confirm) return 'Fill in all three fields.'
  const pe = checkNewPassword(i.next, { username: i.username || '', name: i.name })
  if (pe) return pe
  if (i.next !== i.confirm) return 'New password and confirmation do not match.'
  if (i.next === i.current) return 'New password must be different from your current one.'
  const user = deps.getUser()
  if (!user || !i.email) return 'You are not signed in with a password account here.'
  try {
    await deps.reauth(user, i.email, i.current)
    await deps.update(user, i.next)
    return ''
  } catch (e) {
    const code = (e as { code?: string })?.code
    if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') return 'Current password is incorrect.'
    if (code === 'auth/weak-password') return 'Firebase rejected that password as too weak. Try a longer one.'
    if (code === 'auth/requires-recent-login') return 'For security, please sign out, sign back in, then try again.'
    return 'Error: ' + ((e as Error)?.message || 'could not change the password')
  }
}
