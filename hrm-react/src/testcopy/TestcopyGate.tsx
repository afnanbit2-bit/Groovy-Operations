// DEV ONLY (compiled in only when the dev server runs with HRM_REACT_TESTCOPY=1, see tools/testcopy-plugin.ts): a real sign-in against the Firebase Auth EMULATOR of the local test copy,
// then the normal app over the emulators with the repo's real rules. Username becomes <username>@groovy.op, the repo's own login convention. Never rendered in a build, never on a non-localhost host.
import { useState, type ReactNode } from 'react'
import { signInWithEmailAndPassword } from 'firebase/auth'
import { getPortalAuth } from '@hrm/auth/firebase'
import { useVue } from '~/bridge'
import { session } from '~/shell/session'

export function TestcopyGate({ children }: { children: ReactNode }) {
  const status = useVue(session.status)
  const [u, setU] = useState(''), [p, setP] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  if (status === 'signedIn') return <>{children}</>
  if (status === 'loading') return <div className="p-6 text-sm" data-testid="tc-loading">Checking the emulator session</div>
  async function go(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('')
    try { await signInWithEmailAndPassword(getPortalAuth(), u.trim().toLowerCase() + '@groovy.op', p) } catch (x) { setErr((x as Error).message || 'Sign-in failed') } finally { setBusy(false) }
  }
  return (
    <form onSubmit={go} className="mx-auto mt-16 flex max-w-xs flex-col gap-3 p-4 text-sm" data-testid="tc-login">
      <div className="rounded-md border border-warning bg-warning-soft p-2 text-warning-soft-foreground">TEST COPY: emulators only (demo-groovy-ops). Not the live HR system.</div>
      <label className="flex flex-col gap-1">Username<input id="tc-u" className="h-9 rounded-md border bg-background px-2" autoComplete="off" value={u} onChange={(e) => setU(e.target.value)} /></label>
      <label className="flex flex-col gap-1">Password<input id="tc-p" type="password" className="h-9 rounded-md border bg-background px-2" autoComplete="off" value={p} onChange={(e) => setP(e.target.value)} /></label>
      {err ? <p role="alert" className="m-0 text-destructive">{err}</p> : null}
      <button type="submit" disabled={busy || !u || !p} className="h-9 rounded-md bg-primary px-3 text-primary-foreground disabled:opacity-50">Sign in</button>
    </form>
  )
}
