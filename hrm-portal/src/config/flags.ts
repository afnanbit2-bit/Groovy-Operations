// Feature flags. Defaults are the SAFE state: nothing that needs a server that is not deployed is switched on.
//
// signupBackend: the Sign-up Requests screens (HR side of self sign-up) call server endpoints owned by the sign-up/auth thread
// (`signup_requests` is written only by a server function). None exist in this branch (verified: no signup file under
// netlify/functions/, no signup_requests match in firestore.rules). So the flag is OFF and the screens show an honest
// "backend not deployed" state. Switch on, once the endpoints are live, by building with VITE_SIGNUP_BACKEND=live.
//
// On localhost only, `?devsignup=fake` runs the screens against the in-memory fake API (tests and screenshots).
export type SignupMode = 'off' | 'live' | 'fake'

export function signupMode(opts: { devAllowed: boolean; search?: string; stored?: string | null; env?: string }): SignupMode {
  if (opts.devAllowed) {
    const q = new URLSearchParams(opts.search || '').get('devsignup')
    if (q === 'fake' || opts.stored === 'fake') return 'fake'
  }
  return (opts.env ?? import.meta.env.VITE_SIGNUP_BACKEND) === 'live' ? 'live' : 'off'
}

export const DEV_SIGNUP_KEY = 'hrm-portal-devsignup'
