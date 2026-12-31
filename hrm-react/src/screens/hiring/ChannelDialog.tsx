// Add channel / Edit channel (components/ChannelDialog.vue). Saves through the store, which re-reads the request and refuses a stale screen.
import { useState } from 'react'
import { useRecruitmentStore } from '@hrm/stores/recruitment'
import * as R from '@hrm/logic/recruitment'
import { Button } from '@kit/components/ui/button'
import { Input } from '@kit/components/ui/input'
import { Textarea } from '@kit/components/ui/textarea'
import { Dialog } from '~/ui/Dialog'
import { Field } from '~/ui/Field'
import { NativeSelect } from '~/ui/NativeSelect'
import { toast } from '~/ui/toast'
import { useStore } from '~/bridge'

export function ChannelDialog({ id, index, seenRev, onClose }: { id: string; index: number | null; seenRev: number; onClose: () => void }) {
  const rs = useStore(useRecruitmentStore)
  const [cur] = useState(() => (index === null ? null : R.channelsOf(rs.openingOf(id)!)[index] ?? null))
  const [f, setF] = useState<R.ChannelInput>(() => (cur ? R.channelInputOf(cur) : R.newChannelInput(rs.today)))
  const [err, setErr] = useState<R.Errors>({})
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<R.ChannelInput>, ...clear: string[]) => { setF((x) => ({ ...x, ...p })); if (clear.length) setErr((e) => { const n = { ...e }; clear.forEach((k) => delete n[k]); return n }) }

  async function save() {
    const e = R.validateChannel(f)
    if (Object.keys(e).length) { setErr(e); return }
    setBusy(true)
    const r = cur && index !== null ? await rs.editChannel(id, index, f, seenRev) : await rs.addChannel(id, f, seenRev)
    setBusy(false)
    toast(r.message)
    // after a conflict the request has been reloaded behind this dialog: close it so the owner looks at what is there now and does it again on purpose
    if (r.ok || r.conflict) onClose()
    else setErr({ _form: r.message })
  }
  const bad = (k: string) => (err[k] ? true : undefined)
  return (
    <Dialog title={cur ? 'Edit channel' : 'Add channel'} onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button data-testid="ch-save" disabled={busy} onClick={() => void save()}>{cur ? 'Save channel' : 'Add channel'}</Button></>}>
      <form noValidate data-testid="channel-form" className="grid grid-cols-2 gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <Field id="ch-kind" label="Channel*" className="col-span-2"><NativeSelect id="ch-kind" className="h-9" data-testid="ch-kind" value={f.channel} onChange={(e) => set({ channel: e.target.value }, 'channel')}>{R.CHANNEL_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}</NativeSelect></Field>
        {f.channel === 'Other' ? <Field id="ch-name" label="Name of the place*" className="col-span-2" error={err.name}><Input id="ch-name" data-testid="ch-name" maxLength={60} aria-invalid={bad('name')} placeholder="For example, WhatsApp broadcast, college notice board" value={f.name} onChange={(e) => set({ name: e.target.value }, 'name')} /></Field> : null}
        <Field id="ch-date" label="Posted on" error={err.postedOn}><Input id="ch-date" data-testid="ch-date" type="date" aria-invalid={bad('postedOn')} value={f.postedOn} onChange={(e) => set({ postedOn: e.target.value }, 'postedOn')} /></Field>
        <Field id="ch-resp" label="Responses so far" error={err.responses}><Input id="ch-resp" data-testid="ch-resp" type="number" min={0} step={1} inputMode="numeric" aria-invalid={bad('responses')} value={f.responses} onChange={(e) => set({ responses: e.target.value }, 'responses')} /></Field>
        <Field id="ch-status" label="Status" className="col-span-2"><NativeSelect id="ch-status" className="h-9" data-testid="ch-status" value={f.status} onChange={(e) => set({ status: e.target.value }, 'postedOn')}>{R.CHANNEL_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</NativeSelect></Field>
        <Field id="ch-link" label="Link" className="col-span-2" error={err.link} hint="Optional. Leave blank for a notice or a message with no web address."><Input id="ch-link" data-testid="ch-link" type="url" inputMode="url" aria-invalid={bad('link')} placeholder="Paste the address of the post" value={f.link} onChange={(e) => set({ link: e.target.value }, 'link')} /></Field>
        <Field id="ch-note" label="Note" className="col-span-2" error={err.note}><Textarea id="ch-note" data-testid="ch-note" rows={2} maxLength={200} placeholder="Optional" value={f.note} onChange={(e) => set({ note: e.target.value }, 'note')} /></Field>
        {err._form ? <div role="alert" data-testid="ch-error" className="col-span-2 text-sm text-destructive">{err._form}</div> : null}
        <button type="submit" hidden />
      </form>
    </Dialog>
  )
}
