// Picks the sign-up API for the current session from the feature flag (config/flags.ts). 'off' = no API at all, the screens say
// "backend not deployed". The fake is reachable only on localhost with `?devsignup=fake`.
import { getIdToken, devSimulationAllowed, useSession } from '@/auth/session'
import { DEV_SIGNUP_KEY, signupMode, type SignupMode } from '@/config/flags'
import { FakeSignupApi } from './fakeSignup'
import { HttpSignupApi, SignupApiError, type SignupApi } from './signup'
import { READ_ONLY_TEXT } from '@/data/readOnly'

let injected: { mode: SignupMode; api: SignupApi | null } | null = null
/** Test seam. */
export function __setSignupForTest(v: { mode: SignupMode; api: SignupApi | null } | null) {
  injected = v
  fake = null
}

let fake: { role: string; api: FakeSignupApi } | null = null

/** The read-only QA account may list requests and check a username, and nothing else: add, approve, reject and regenerate refuse BEFORE any call. */
export function readOnlySignup(api: SignupApi): SignupApi {
  const refuse = (): never => {
    throw new SignupApiError(READ_ONLY_TEXT, 403, 'forbidden')
  }
  return {
    list: () => api.list(),
    usernameAvailable: (u, id) => api.usernameAvailable(u, id),
    add: async () => refuse(),
    approve: async () => refuse(),
    reject: async () => refuse(),
    regenerate: async () => refuse(),
    logins: () => api.logins(),
  }
}

export function currentSignup(): { mode: SignupMode; api: SignupApi | null } {
  const r = currentSignupRaw()
  return r.api && useSession().isQa.value ? { mode: r.mode, api: readOnlySignup(r.api) } : r
}

function currentSignupRaw(): { mode: SignupMode; api: SignupApi | null } {
  if (injected) return injected
  const s = useSession()
  let stored: string | null = null
  try {
    if (new URLSearchParams(location.search).get('devsignup') === 'fake') sessionStorage.setItem(DEV_SIGNUP_KEY, 'fake')
    stored = sessionStorage.getItem(DEV_SIGNUP_KEY)
  } catch {
    /* storage blocked */
  }
  const mode = signupMode({ devAllowed: devSimulationAllowed() && s.isDev.value, search: location.search, stored })
  if (mode === 'fake') {
    if (!fake || fake.role !== s.role.value) fake = { role: s.role.value, api: new FakeSignupApi(s.role.value) }
    return { mode, api: fake.api }
  }
  if (mode === 'live') return { mode, api: new HttpSignupApi(() => getIdToken()) }
  return { mode: 'off', api: null }
}
