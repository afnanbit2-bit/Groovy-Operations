// "Edit profile" drawer (components/EditProfileDrawer.vue): banner colours (8 presets + 2 custom colour pickers), photo, about me (240), ask me about (up to 5 chips).
// Saves only those four fields. The photo goes through an injectable uploader (the default is the portal's own Cloudinary upload, used only when a file is chosen).
import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { ABOUT_MAX, ASK_LEN, ASK_MAX, BANNER_PRESETS, bannerCss, presetBanner, sanitizeBanner, type Banner } from '@hrm/logic/profile'
import type { ProfileEdit } from '@hrm/stores/me'
import { uploadPhoto, type PhotoUploader } from '@hrm/api/cloudinary'
import { Button } from '@kit/components/ui/button'
import { Input } from '@kit/components/ui/input'
import { Textarea } from '@kit/components/ui/textarea'
import { cn } from '@kit/lib/utils'
import { Dialog } from '~/ui/Dialog'
import { PAvatar } from '~/ui/people'

export function EditProfileDrawer({ initial, name, uploader, onClose, onSave }: { initial: ProfileEdit; name: string; uploader?: PhotoUploader; onClose: () => void; onSave: (v: ProfileEdit) => void | Promise<void> }) {
  const [about, setAbout] = useState(initial.about)
  const [photoUrl, setPhotoUrl] = useState(initial.photoUrl)
  const [banner, setBanner] = useState<Banner | null>(initial.banner ? { ...initial.banner } : null)
  const [askMe, setAskMe] = useState<string[]>([...initial.askMe])
  const [tag, setTag] = useState('')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const [uploading, setUploading] = useState(false)
  const [ca, setCa] = useState(initial.banner?.a || '#6366f1')
  const [cb, setCb] = useState(initial.banner?.b || '#ec4899')
  const file = useRef<HTMLInputElement>(null)
  const cover = bannerCss(banner)
  const full = askMe.length >= ASK_MAX
  const blob = useRef('')
  useEffect(() => () => { if (blob.current) URL.revokeObjectURL(blob.current) }, [])

  function pickPreset(i: number) { const b = presetBanner(i); setBanner(b); setCa(b.a); setCb(b.b) }
  const custom = (a: string, b: string) => setBanner(sanitizeBanner({ a, b }))
  const isOn = (i: number) => banner?.a === BANNER_PRESETS[i][1] && banner?.b === BANNER_PRESETS[i][2]
  function addTag() {
    const v = tag.trim().slice(0, ASK_LEN)
    if (!v || full) return
    if (!askMe.some((t) => t.toLowerCase() === v.toLowerCase())) setAskMe([...askMe, v])
    setTag('')
  }
  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (!f) return
    setErr(''); setUploading(true)
    try { setPhotoUrl(await (uploader || uploadPhoto)(f)) } catch (x) { setErr('Photo upload failed: ' + ((x as Error).message || 'try again')) } finally { setUploading(false); e.target.value = '' }
  }
  async function save() {
    setSaving(true); setErr('')
    try { await onSave({ about, photoUrl, banner, askMe }) } finally { setSaving(false) }
  }
  const H = ({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) => <h4 className="m-0 mb-1.5 text-sm font-semibold"><label htmlFor={htmlFor}>{children}</label></h4>
  return (
    <Dialog title="Edit profile" drawer onClose={onClose} footer={<><Button variant="outline" data-close onClick={onClose}>Cancel</Button><Button disabled={saving || uploading} data-testid="save-profile" onClick={() => void save()}>Save profile</Button></>}>
      <div className="flex flex-col gap-4" data-testid="edit-drawer">
        <div className="relative">
          <div className="h-20 rounded-lg bg-gradient-to-r from-muted to-accent" style={cover ? { background: cover } : undefined} />
          <span className="absolute -bottom-6 left-3 rounded-full border-4 border-card bg-card"><PAvatar name={name} size={56} photo={photoUrl} /></span>
        </div>
        <div className="mt-5">
          <h4 className="m-0 mb-1.5 text-sm font-semibold">Banner colours</h4>
          <div role="group" aria-label="Banner gradient" className="flex flex-wrap gap-2">
            {BANNER_PRESETS.map((g, i) => <button key={g[0]} type="button" aria-label={g[0] + ' banner'} aria-pressed={isOn(i)} className={cn('size-8 rounded-full border-2', isOn(i) ? 'border-foreground' : 'border-transparent')} style={{ background: `linear-gradient(135deg,${g[1]},${g[2]})` }} onClick={() => pickPreset(i)} />)}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
            <label htmlFor="ed-ca" className="flex items-center gap-2">Custom colour 1<input id="ed-ca" type="color" value={ca} onChange={(e) => { setCa(e.target.value); custom(e.target.value, cb) }} /></label>
            <label htmlFor="ed-cb" className="flex items-center gap-2">Custom colour 2<input id="ed-cb" type="color" value={cb} onChange={(e) => { setCb(e.target.value); custom(ca, e.target.value) }} /></label>
            <Button size="sm" variant="ghost" onClick={() => setBanner(null)}>Use default</Button>
          </div>
        </div>
        <div>
          <h4 className="m-0 mb-1.5 text-sm font-semibold">Profile photo</h4>
          <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={uploading} data-testid="upload-photo" onClick={() => file.current?.click()}>{uploading ? 'Uploading' : 'Upload photo'}</Button><Button variant="ghost" onClick={() => setPhotoUrl('')}>Remove photo</Button><input ref={file} type="file" accept="image/*" hidden onChange={(e) => void onFile(e)} /></div>
          <span className="text-xs text-muted-foreground">Without a photo, your initials are shown.</span>
        </div>
        <div>
          <H htmlFor="ed-about">About me</H>
          <Textarea id="ed-about" rows={4} maxLength={ABOUT_MAX} placeholder="A few lines about you and your work" value={about} onChange={(e) => setAbout(e.target.value)} />
          <div className="text-right text-xs text-muted-foreground">{about.length} of {ABOUT_MAX}</div>
        </div>
        <div>
          <H htmlFor="ed-tag">Ask me about (optional, up to {ASK_MAX})</H>
          <div className="flex gap-2"><Input id="ed-tag" type="text" maxLength={ASK_LEN} disabled={full} placeholder={full ? `You can add up to ${ASK_MAX}` : 'For example: Fabric swatches'} value={tag} onChange={(e) => setTag(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag() } }} /><Button variant="outline" disabled={full} onClick={addTag}>Add</Button></div>
          <div className="mt-2 flex flex-wrap gap-1.5">{askMe.map((t, i) => <span key={t} className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">{t}<button type="button" aria-label={'Remove ' + t} className="inline-flex size-4 items-center justify-center" onClick={() => setAskMe(askMe.filter((_, j) => j !== i))}><X className="size-3" /></button></span>)}</div>
        </div>
        {err ? <p role="alert" className="m-0 text-sm text-destructive">{err}</p> : null}
      </div>
    </Dialog>
  )
}
