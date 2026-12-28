// My Profile > Security (components/SecurityTab.vue): change password (same reauthenticate + updatePassword in a real session) and the read-only "Sign-in devices" card.
// In the simulated dev session there is no password account, so the password deps are given no user: the call can only answer "not signed in", it can never reach Firebase.
import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { changePassword, realPasswordDeps, type PasswordDeps } from '@hrm/auth/password'
import { useStore as useDataStore } from '@hrm/data/provider'
import type { AccountRecord } from '@hrm/data/types'
import { READ_ONLY_TEXT } from '@hrm/data/readOnly'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { useVue } from '~/bridge'
import { session } from '~/shell/session'
import { Field } from '~/ui/Field'
import { Loading } from '~/ui/Loading'
import { Pill } from '~/ui/Pill'

const NO_USER: PasswordDeps = { ...realPasswordDeps, getUser: () => null }
type Fp = 'loading' | 'allowed' | 'off' | 'unknown'

export function SecurityTab({ deps }: { deps?: PasswordDeps }) {
  const isQa = useVue(session.isQa)
  const isDev = useVue(session.isDev)
  const email = useVue(session.email), username = useVue(session.username), name = useVue(session.name)
  const [f, setF] = useState({ current: '', next: '', confirm: '' })
  const [err, setErr] = useState('')
  const [ok, setOk] = useState(false)
  const [busy, setBusy] = useState(false)
  const [fp, setFp] = useState<Fp>('loading')
  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const acct = await useDataStore().value.getOwn<AccountRecord>('User Account')
        if (live) setFp(acct && typeof acct.fingerprint_allowed === 'boolean' ? (acct.fingerprint_allowed ? 'allowed' : 'off') : 'unknown')
      } catch { if (live) setFp('unknown') }
    })()
    return () => { live = false }
  }, [])
  async function submit() {
    setErr(''); setOk(false); setBusy(true)
    const msg = await changePassword({ ...f, email, username, name, readOnly: isQa }, deps ?? (isDev ? NO_USER : realPasswordDeps))
    setBusy(false)
    if (msg) { setErr(msg); return }
    setOk(true); setF({ current: '', next: '', confirm: '' })
  }
  return (
    <div className="flex flex-col gap-3" data-testid="tab-security">
      {isQa ? <Card data-testid="pw-readonly"><CardHeader><CardTitle>Change password</CardTitle></CardHeader><CardContent><p className="m-0 text-sm text-muted-foreground">{READ_ONLY_TEXT}</p></CardContent></Card> : (
        <Card><CardHeader><CardTitle>Change password</CardTitle></CardHeader><CardContent>
          <form autoComplete="off" className="flex max-w-md flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void submit() }}>
            <Field id="p0" label="Current password"><Input id="p0" type="password" autoComplete="current-password" placeholder="Current password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Field>
            <Field id="p1" label="New password"><Input id="p1" type="password" autoComplete="new-password" placeholder="New password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></Field>
            <Field id="p2" label="Confirm new password"><Input id="p2" type="password" autoComplete="new-password" placeholder="Confirm new password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} /></Field>
            <p className="m-0 text-xs text-muted-foreground">At least 12 characters, with 3 of: capital letter, small letter, number, symbol. Pasting is fine.</p>
            {err ? <p role="alert" data-testid="pw-error" className="m-0 text-sm text-destructive">{err}</p> : null}
            {ok ? <p role="status" data-testid="pw-ok" className="m-0 text-sm text-success-soft-foreground">Password changed. Use your new password next time you sign in.</p> : null}
            <div><Button type="submit" disabled={busy} data-testid="pw-submit">{busy ? 'Changing' : 'Update password'}</Button></div>
          </form>
        </CardContent></Card>
      )}
      <Card data-testid="devices-card">
        <CardHeader className="flex flex-row items-center justify-between"><CardTitle>Sign-in devices</CardTitle>{fp === 'off' ? <Pill tone="amber">Switched off by HR</Pill> : fp === 'allowed' ? <Pill tone="green">Allowed by HR</Pill> : null}</CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {fp === 'loading' ? <Loading label="Checking your fingerprint sign-in setting" lines={1} />
            : fp === 'off' ? <p className="m-0 text-muted-foreground" data-testid="fp-off">Fingerprint sign-in is off for your account. Ask HR.</p>
            : fp === 'unknown' ? <p className="m-0 text-muted-foreground" data-testid="fp-unknown">HR switches fingerprint sign-in on for each person. This page cannot show your setting yet.</p>
            : <p className="m-0 text-muted-foreground">Use your fingerprint or screen lock instead of typing your password. Only on your own phone or laptop. Up to 3 devices.</p>}
          {fp === 'allowed' || fp === 'unknown' ? <div className="flex flex-wrap items-center gap-2"><Button disabled data-testid="add-device"><Plus />Add this device</Button><span className="text-xs text-muted-foreground">Adding a device arrives with sign-up. Your registered devices will be listed here then.</span></div> : null}
        </CardContent>
      </Card>
    </div>
  )
}
