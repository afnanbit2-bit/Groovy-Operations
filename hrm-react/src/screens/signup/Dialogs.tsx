// Approve, Code, Reject / Regenerate / Add Sign-up Request dialogs (components/ApproveDialog.vue, CodeDialog.vue, ConfirmReasonDialogs.vue).
import { useEffect, useRef, useState } from 'react'
import { checkUsername } from '@hrm/logic/username'
import { numbersDiffer, waLink, waText } from '@hrm/logic/whatsapp'
import { CODE_VALID_HOURS, type AddRequestInput } from '@hrm/api/signup'
import { APPROVE_ROLES, DEFAULT_APPROVE_ROLE, type ApproveRole } from './roles'
import { Button } from '@kit/components/ui/button'
import { Input } from '@kit/components/ui/input'
import { Textarea } from '@kit/components/ui/textarea'
import { Banner } from '~/ui/Banner'
import { Dialog } from '~/ui/Dialog'
import { Field } from '~/ui/Field'
import { NativeSelect } from '~/ui/NativeSelect'
import { Pill } from '~/ui/Pill'

type Avail = 'idle' | 'checking' | 'yes' | 'no' | 'err'
export function ApproveDialog({ name, requestId, availability, busy, error, onClose, onApprove }: { name: string; requestId: string; availability: (u: string, id: string) => Promise<boolean>; busy?: boolean; error?: string; onClose: () => void; onApprove: (v: { role: ApproveRole; username: string }) => void }) {
  const [role, setRole] = useState<ApproveRole>(DEFAULT_APPROVE_ROLE)
  const [username, setUsername] = useState('')
  const [avail, setAvail] = useState<Avail>('idle')
  const seq = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const local = checkUsername(username.trim())
  const msg = local.msg || (avail === 'no' ? 'That username is taken' : avail === 'err' ? 'Could not check the username. Try again.' : '')
  // A failed check must not block: the server re-validates on approve. Only a known "taken" or a check in flight blocks.
  const good = local.ok && avail !== 'no' && avail !== 'checking'
  function onName(v: string) {
    setUsername(v); setAvail('idle')
    if (timer.current) clearTimeout(timer.current)
    const t = v.trim()
    if (!checkUsername(t).ok) return
    setAvail('checking')
    const mine = ++seq.current
    timer.current = setTimeout(async () => {
      try { const ok = await availability(t, requestId); if (mine === seq.current) setAvail(ok ? 'yes' : 'no') } catch { if (mine === seq.current) setAvail('err') }
    }, 200)
  }
  const go = () => { if (good && !busy) onApprove({ role, username: username.trim() }) }
  return (
    <Dialog title={`Approve ${name}`} onClose={onClose} footer={<><Button variant="outline" data-close onClick={onClose}>Cancel</Button><Button disabled={!good || busy} data-testid="approve-confirm" onClick={go}>Approve</Button></>}>
      <div className="flex flex-col gap-3">
        <Field id="se-arole" label="Role" hint="Worker unless this person needs a narrower login."><NativeSelect id="se-arole" className="h-9" value={role} onChange={(e) => setRole(e.target.value as ApproveRole)}>{APPROVE_ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</NativeSelect></Field>
        <Field id="se-un" label="Username"><Input id="se-un" type="text" placeholder="for example worker.a" autoComplete="off" autoCapitalize="none" spellCheck={false} aria-invalid={msg ? true : false} aria-describedby="se-uerr se-uok" value={username} onChange={(e) => onName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); go() } }} /></Field>
        <div className="flex flex-col gap-1 text-sm">
          <div id="se-uerr" role="alert" aria-live="polite" data-testid="username-error" className="min-h-4 text-destructive">{msg}</div>
          <div id="se-uok" aria-live="polite" data-testid="username-ok" className="min-h-4 text-success-soft-foreground">{avail === 'yes' && local.ok ? 'Username is available.' : avail === 'checking' ? 'Checking.' : ''}</div>
          <p className="m-0 text-xs text-muted-foreground">Cannot be changed after approval.</p>
          <p className="m-0 text-xs text-muted-foreground">3 to 20 characters. Lowercase letters, digits, dot and underscore only. On activation the worker sees the username read-only, then chooses a password.</p>
          {error ? <p role="alert" data-testid="approve-error" className="m-0 text-destructive">{error}</p> : null}
        </div>
      </div>
    </Dialog>
  )
}

export function CodeDialog({ name, username, code, numberOnFile, typedMobile, onClose }: { name: string; username: string; code: string; numberOnFile: string; typedMobile: string; onClose: () => void }) {
  const text = waText(name, username, code)
  const link = waLink(numberOnFile, text)
  const differs = numbersDiffer(typedMobile, numberOnFile)
  async function copy() { try { await navigator.clipboard?.writeText(text) } catch { /* clipboard blocked: the text is visible on screen */ } }
  const openWa = () => { if (link) window.open(link, '_blank', 'noopener,noreferrer') }
  return (
    <Dialog title={`Give this code to ${name}`} onClose={onClose} footer={<><Button variant="outline" data-testid="code-copy" onClick={() => void copy()}>Copy</Button><Button disabled={!link} data-testid="code-wa" onClick={openWa}>Open WhatsApp</Button></>}>
      <div className="flex flex-col items-center gap-3 text-center" data-testid="code-dialog">
        <div className="text-sm">Username: <span className="font-mono font-semibold" data-testid="code-user">{username}</span></div>
        <div className="rounded-lg border bg-muted px-4 py-3 font-mono text-2xl font-bold tracking-widest" aria-label="Activation code" data-testid="code-value">{code}</div>
        <Pill tone="green">Valid {CODE_VALID_HOURS} hours</Pill>
        <p className="m-0 max-w-sm text-sm">Hand over the username and the code in person, or send it to the number on file below. {name} sees the username read-only on the activation screen, then chooses a password.</p>
        {differs ? <Banner tone="amber">The mobile typed in the form differs from the number on file. The code is only sent to the number on file.</Banner> : null}
        <div className="flex flex-col text-sm"><span className="text-muted-foreground">Number on file (from the employee record)</span><b className="font-mono" data-testid="number-on-file">{numberOnFile || 'None'}</b></div>
        {!numberOnFile ? <p className="m-0 text-xs text-warning-soft-foreground" data-testid="no-number">No number on file. Hand the code over in person.</p> : null}
        {numberOnFile ? <div className="w-full whitespace-pre-wrap rounded-lg border bg-muted/40 p-3 text-left text-sm"><small className="mb-1 block text-xs text-muted-foreground">WhatsApp message preview (to the number on file)</small>{text}</div> : null}
        <p className="m-0 text-xs text-muted-foreground">Works only for this request's account. Locks after 5 wrong tries. Regenerate to issue a new one.</p>
        <p className="m-0 text-xs text-muted-foreground">Only a hash of the code is stored, so it cannot be shown again. Use Regenerate if it is lost. The username does not change.</p>
      </div>
    </Dialog>
  )
}

type Kind = 'reject' | 'regenerate' | 'add'
export function ConfirmReasonDialogs(p: { kind: Kind; name?: string; username?: string; busy?: boolean; error?: string; onClose: () => void; onReject?: (reason: string) => void; onRegenerate?: () => void; onAdd?: (v: AddRequestInput) => void }) {
  const [reason, setReason] = useState('')
  const [local, setLocal] = useState('')
  const [a, setA] = useState<AddRequestInput>({ name: '', machineId: '', cnicLast6: '', mobile: '' })
  function reject() { if (!reason.trim()) { setLocal('Write a reason first.'); return } p.onReject?.(reason.trim()) }
  function add() {
    const n = a.name.trim()
    if (!n) return setLocal('Enter the full name.')
    if (!/^\d{4}$/.test(a.machineId.trim())) return setLocal('Machine ID is 4 digits.')
    if (!/^\d{6}$/.test(a.cnicLast6.trim())) return setLocal('CNIC last 6 digits must be exactly 6 digits.')
    if (!a.mobile.trim()) return setLocal('Enter a mobile number.')
    setLocal('')
    p.onAdd?.({ name: n, machineId: a.machineId.trim(), cnicLast6: a.cnicLast6.trim(), mobile: a.mobile.trim() })
  }
  const cancel = <Button variant="outline" data-close onClick={p.onClose}>Cancel</Button>
  if (p.kind === 'reject') return (
    <Dialog title={`Reject ${p.name}?`} onClose={p.onClose} footer={<>{cancel}<Button variant="destructive" disabled={p.busy} data-testid="reject-confirm" onClick={reject}>Reject request</Button></>}>
      <Field id="se-rr" label="Reason" hint="The worker only sees a generic reply, not this reason."><Textarea id="se-rr" rows={3} placeholder="For example, not a current employee" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <div role="alert" className="mt-2 min-h-4 text-sm text-destructive">{local || p.error}</div>
    </Dialog>
  )
  if (p.kind === 'regenerate') return (
    <Dialog title={`Regenerate code for ${p.name}?`} onClose={p.onClose} footer={<>{cancel}<Button variant="destructive" disabled={p.busy} data-testid="regen-confirm" onClick={() => p.onRegenerate?.()}>Regenerate</Button></>}>
      <p className="m-0 text-sm">A new code is made for {p.name}. The username {p.username} stays the same. The old code stops working at once. The new code is valid 48 hours, works once and locks after 5 wrong tries.</p>
      <div role="alert" className="mt-2 min-h-4 text-sm text-destructive">{p.error}</div>
    </Dialog>
  )
  return (
    <Dialog title="Add Sign-up Request" onClose={p.onClose} footer={<>{cancel}<Button disabled={p.busy} data-testid="add-confirm" onClick={add}>Add request</Button></>}>
      <div className="flex flex-col gap-3">
        <Field id="se-an" label="Full name"><Input id="se-an" type="text" placeholder="As the worker gave it" value={a.name} onChange={(e) => setA({ ...a, name: e.target.value })} /></Field>
        <Field id="se-am" label="Machine ID"><Input id="se-am" type="text" placeholder="4 digits, for example 0412" value={a.machineId} onChange={(e) => setA({ ...a, machineId: e.target.value })} /></Field>
        <Field id="se-ac" label="CNIC last 6 digits"><Input id="se-ac" type="text" placeholder="6 digits" value={a.cnicLast6} onChange={(e) => setA({ ...a, cnicLast6: e.target.value })} /></Field>
        <Field id="se-ap" label="Mobile"><Input id="se-ap" type="text" placeholder="03xx xxxxxxx" value={a.mobile} onChange={(e) => setA({ ...a, mobile: e.target.value })} /></Field>
      </div>
      <div role="alert" data-testid="add-error" className="mt-2 min-h-4 text-sm text-destructive">{local || p.error}</div>
      <p className="m-0 text-xs text-muted-foreground">The system looks for an active employee record that fits. You decide the rest on the request.</p>
    </Dialog>
  )
}
