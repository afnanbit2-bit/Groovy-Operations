import { useState, type CSSProperties } from 'react'
import { AlertTriangle, Check, Fingerprint, Plus } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { ABOUT_MAX, NAME_MAX, aboutCount, hexOrEmpty, hexTyped, initialOf, nameHint, sublineOf, teamActions } from '@/logic/profile.js'

// The Profile screen: a VIEW. js/profile.js builds `vm` (what to show) and owns `actions` (every one of them is the function the
// old page's buttons call: profileStartEdit, profileField, profilePickPhoto, profileSave...). Nothing is written from this file.
type Person = { username: string; name: string; sub: string; photo: string; color: string; isMe: boolean; known: boolean; canEdit: boolean; canPw: boolean }
type Draft = { uid: string; username: string; fallbackName: string; displayName: string; jobTitle: string; department: string; about: string; photo: string; nameColor: string; uploading: boolean; def: { email: string; role: string }; admin: boolean; adminName: string }
export type ProfileVm = {
  loadError: string | null
  me: { name: string; jobTitle: string; department: string; about: string; photo: string; color: string; username: string; title: string }
  draft: Draft | null
  saving: boolean
  theme: 'light' | 'dark' | 'system'
  finger: { supported: boolean; on: boolean; signIn: boolean; kept: boolean; err: string; text: string }
  team: Person[]
  isAdmin: boolean
  departments: string[]
  colours: string[]
}
type Actions = Record<'startEdit' | 'cancel' | 'save' | 'retry' | 'changePassword' | 'logout' | 'lockOn' | 'lockOff', () => void> & {
  sync: () => Promise<void> | void
  field: (k: string, v: string) => void
  colour: (v: string) => void
  pickPhoto: (input: HTMLInputElement) => void
  setTheme: (v: string) => void
  editUser: (u: string) => void
  resetPassword: (u: string) => void
  ink: Ink
}

const NONE = '__none__'

function Face({ name, photo, color, size = 'lg' }: { name: string; photo: string; color?: string; size?: 'default' | 'lg' }) {
  return (
    <Avatar size={size} className={size === 'lg' ? 'size-20' : undefined}>
      {photo ? <AvatarImage src={photo} alt="" referrerPolicy="no-referrer" /> : null}
      <AvatarFallback style={color ? { background: color, color: '#fff' } : undefined} className={size === 'lg' ? 'text-2xl' : undefined}>
        {initialOf(name)}
      </AvatarFallback>
    </Avatar>
  )
}

// The chosen name colour, lifted per theme by js/profile.js (_profLift, the same maths as the old page) so a dark red stays readable on dark.
type Ink = (hex: string) => { l: string; d: string } | null
function NameText({ name, color, ink }: { name: string; color: string; ink: Ink }) {
  const v = color ? ink(color) : null
  return <span className={v ? 'text-(--ink) dark:text-(--ink-d)' : undefined} style={v ? ({ '--ink': v.l, '--ink-d': v.d } as CSSProperties) : undefined}>{name}</span>
}

function ViewCard({ vm, a }: { vm: ProfileVm; a: Actions }) {
  const { me } = vm
  return (
    <Card data-testid="profile-view">
      <CardContent className="space-y-4">
        <div className="flex items-center gap-4">
          <button type="button" aria-label="Edit your profile" onClick={a.startEdit} className="rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            <Face name={me.name} photo={me.photo} color={me.color} />
          </button>
          <div className="min-w-0">
            <h2 className="truncate text-xl font-semibold" data-testid="profile-name"><NameText name={me.name} color={me.color} ink={a.ink} /></h2>
            <p className="text-sm text-muted-foreground" data-testid="profile-sub">{sublineOf(me)}</p>
            <p className="text-xs text-muted-foreground">@{me.username}{me.title ? ' · ' + me.title : ''}</p>
          </div>
        </div>
        {me.about ? <p className="text-sm" data-testid="profile-about">{me.about}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={a.startEdit}>Edit profile</Button>
          <Button variant="secondary" onClick={a.changePassword}>Change password</Button>
          <Button variant="ghost" onClick={a.logout}>Sign out</Button>
        </div>
      </CardContent>
    </Card>
  )
}

function EditCard({ vm, a }: { vm: ProfileVm; a: Actions }) {
  const d = vm.draft as Draft
  // Text fields live here so typing never re-renders the page (the old page's rule); every change is also handed to profileField.
  const [f, setF] = useState({ displayName: d.displayName, jobTitle: d.jobTitle, department: d.department, about: d.about, nameColor: d.nameColor })
  const set = (k: keyof typeof f, v: string) => { setF(s => ({ ...s, [k]: v })); a.field(k, v) }
  const col = hexOrEmpty(f.nameColor)
  const setColour = (v: string) => { setF(s => ({ ...s, nameColor: v })); a.colour(v) }
  const about = aboutCount(f.about)
  return (
    <Card data-testid="profile-edit" className={d.admin ? 'ring-2 ring-warning' : undefined}>
      <CardHeader><CardTitle>Edit your profile</CardTitle></CardHeader>
      <CardContent className="space-y-5">
        {d.admin ? (
          <Alert><AlertTriangle /><AlertTitle>Editing {d.fallbackName}’s profile</AlertTitle>
            <AlertDescription>You are signed in as {d.adminName}. They will see these changes everywhere their name appears.</AlertDescription></Alert>
        ) : null}
        <div className="flex flex-col gap-4 sm:flex-row">
          <label className="flex w-fit cursor-pointer flex-col items-center gap-1 self-start text-xs text-muted-foreground" title="Choose a photo">
            <span className="relative">
              <Face name={f.displayName || d.fallbackName} photo={d.photo} color={col} />
              {!d.photo ? <Plus aria-hidden className="absolute inset-0 m-auto size-6 text-muted-foreground" /> : null}
            </span>
            <input data-kit-photo-input type="file" accept="image/*" className="sr-only" aria-label="Choose a photo" onChange={e => a.pickPhoto(e.currentTarget)} />
            <span data-testid="photo-state">{d.uploading ? 'Uploading…' : 'Change'}</span>
          </label>
          <div className="min-w-0 flex-1 space-y-1.5">
            <Label htmlFor="kit-prof-name">Name people see</Label>
            <Input id="kit-prof-name" maxLength={NAME_MAX} value={f.displayName} placeholder={d.fallbackName} onChange={e => set('displayName', e.target.value)} />
            <p className="text-sm text-muted-foreground">{nameHint(d.fallbackName)}</p>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="kit-prof-job">Job title</Label>
            <Input id="kit-prof-job" maxLength={NAME_MAX} value={f.jobTitle} placeholder="e.g. Production Supervisor" onChange={e => set('jobTitle', e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Department</Label>
            <Select value={f.department || NONE} onValueChange={v => set('department', !v || v === NONE ? '' : String(v))} items={vm.departments.map(x => ({ value: x || NONE, label: x || '—' }))}>
              <SelectTrigger className="w-full" aria-label="Department"><SelectValue /></SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                {vm.departments.map(x => <SelectItem key={x || NONE} value={x || NONE}>{x || '—'}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-2">
          <Label>Name colour</Label>
          <p className="text-sm text-muted-foreground">Used wherever this person’s name appears. Optional.</p>
          <div className="flex flex-wrap items-center gap-2">
            {vm.colours.map(c => (
              <button key={c} type="button" title={c} aria-label={'Name colour ' + c} aria-pressed={col === c.toUpperCase()} onClick={() => setColour(c)}
                style={{ background: c }} className={'size-7 rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ' + (col === c.toUpperCase() ? 'ring-2 ring-foreground ring-offset-2 ring-offset-background' : '')} />
            ))}
            <Button type="button" size="sm" variant={col ? 'outline' : 'secondary'} onClick={() => setColour('')}>No colour</Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Input aria-label="Name colour hex" className="w-32" maxLength={7} placeholder="#RRGGBB" value={f.nameColor} onChange={e => { const v = e.target.value; setF(s => ({ ...s, nameColor: v })); a.colour(hexTyped(v, f.nameColor)) }} />
            <span className="text-sm font-medium"><NameText name={f.displayName || d.fallbackName} color={col} ink={a.ink} /></span>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="kit-prof-about">About</Label>
          <Textarea id="kit-prof-about" rows={3} maxLength={ABOUT_MAX} value={f.about} placeholder="What you work on. One or two lines." onChange={e => set('about', e.target.value)} />
          <p className="text-sm text-muted-foreground" data-testid="about-count">{about.label}</p>
        </div>
        <dl className="grid gap-3 rounded-lg border border-border p-3 text-sm sm:grid-cols-3">
          <div><dt className="text-xs text-muted-foreground">Login ID</dt><dd>@{d.username}</dd></div>
          <div className="min-w-0"><dt className="text-xs text-muted-foreground">Sign-in email</dt><dd className="truncate">{d.def.email}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Role</dt><dd>{d.def.role}</dd></div>
          <p className="text-xs text-muted-foreground sm:col-span-3">The login ID and sign-in email cannot be changed here. That is a code change and a Firebase change, so ask for it.</p>
        </dl>
        <Alert variant="destructive"><AlertTriangle /><AlertTitle>Everyone signed in can see this page</AlertTitle>
          <AlertDescription>Do not put a CNIC, home address, bank details or a personal emergency number here. Those belong in the HRM employee record, which only owners and HR can open.</AlertDescription></Alert>
        <div className="flex flex-wrap gap-2">
          <Button onClick={a.save} disabled={vm.saving || d.uploading} data-testid="profile-save">{vm.saving ? 'Saving…' : 'Save'}</Button>
          <Button variant="secondary" onClick={a.cancel} disabled={vm.saving}>Cancel</Button>
          {vm.isAdmin && d.admin ? <Button variant="outline" onClick={() => a.resetPassword(d.username)}>Set their password</Button> : null}
        </div>
      </CardContent>
    </Card>
  )
}

function Appearance({ vm, a }: { vm: ProfileVm; a: Actions }) {
  const opts: [ProfileVm['theme'], string][] = [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']]
  return (
    <Card>
      <CardHeader><CardTitle>Appearance</CardTitle><CardDescription>Applies to the whole app on this device only.</CardDescription></CardHeader>
      <CardContent className="grid grid-cols-3 gap-2 sm:flex">
        {opts.map(([v, label]) => (
          <Button key={v} variant={vm.theme === v ? 'secondary' : 'outline'} aria-pressed={vm.theme === v} data-selected={vm.theme === v ? 'true' : undefined} data-testid={'theme-' + v} onClick={() => a.setTheme(v)} className={vm.theme === v ? 'border-foreground ring-1 ring-foreground' : ''}>{vm.theme === v ? <Check aria-hidden="true" data-testid="theme-tick" /> : null}{label}</Button>
        ))}
      </CardContent>
    </Card>
  )
}

function Finger({ vm, a }: { vm: ProfileVm; a: Actions }) {
  const f = vm.finger
  return (
    <Card>
      <CardHeader>
        <CardTitle>Fingerprint</CardTitle>
        <CardDescription>{f.text}</CardDescription>
        <Fingerprint aria-hidden className="col-start-2 row-span-2 row-start-1 size-6 self-start justify-self-end text-muted-foreground" />
      </CardHeader>
      <CardContent className="space-y-3">
        {f.err && !f.signIn ? <p className="text-sm text-destructive-soft-foreground">Last try failed: {f.err}</p> : null}
        {f.on && !f.kept ? <p className="text-sm text-warning-soft-foreground">You signed in without Remember me, so you will be signed out when the app closes and the lock will not come up.</p> : null}
        {f.supported || f.on ? (
          <div className="flex items-center gap-3">
            <Switch id="kit-lock" checked={f.on} onCheckedChange={c => (c ? a.lockOn() : a.lockOff())} />
            <Label htmlFor="kit-lock">{f.on ? 'Turn off' : 'Turn on'}</Label>
            {f.on && !f.signIn && f.supported ? <Button size="sm" variant="outline" onClick={a.lockOn}>Set up fingerprint sign-in</Button> : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

function Team({ vm, a }: { vm: ProfileVm; a: Actions }) {
  const [syncing, setSyncing] = useState(false)
  if (!vm.team.length) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>Team</CardTitle>
        <CardDescription>
          {vm.team.length} accounts.{vm.isAdmin ? ' You can edit anyone showing an Edit button. Sync accounts creates the missing profile rows.' : ''}
        </CardDescription>
        {vm.isAdmin ? <div className="col-start-2 row-span-2 row-start-1 self-start justify-self-end"><Button size="sm" variant="secondary" disabled={syncing} onClick={() => { setSyncing(true); Promise.resolve(a.sync()).finally(() => setSyncing(false)) }}>{syncing ? 'Syncing…' : 'Sync accounts'}</Button></div> : null}
      </CardHeader>
      <CardContent className="space-y-2">
        {vm.team.map(r => {
          const act = teamActions(r)
          return (
            <div key={r.username} data-testid="team-row" className={'flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 ' + (r.isMe ? 'bg-muted/60' : '')}>
              <div className="flex min-w-0 items-center gap-3">
                <Face name={r.name} photo={r.photo} color={r.color} size="default" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-medium"><span className="truncate"><NameText name={r.name} color={r.color} ink={a.ink} /></span>{r.isMe ? <Badge variant="secondary">You</Badge> : null}</div>
                  <div className="truncate text-xs text-muted-foreground">@{r.username}{r.sub ? ' · ' + r.sub : ''}</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {act.noProfile ? <Badge variant="outline" title="Their account exists, but no profile row does yet. One is created the first time they sign in.">No profile yet</Badge> : null}
                {act.edit ? <Button size="sm" variant="secondary" onClick={() => (r.isMe ? a.startEdit() : a.editUser(r.username))}>Edit</Button> : null}
                {act.password ? <Button size="sm" variant="ghost" onClick={() => a.resetPassword(r.username)}>Password</Button> : null}
              </div>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}

export default function Profile({ vm, actions }: { vm: ProfileVm; actions: Actions }) {
  return (
    <div data-testid="kit-profile" className="mx-auto flex max-w-3xl flex-col gap-4 p-1 pb-32 text-foreground sm:pb-24">
      {vm.loadError ? (
        <Alert variant="destructive"><AlertTriangle /><AlertTitle>Could not load profiles</AlertTitle>
          <AlertDescription><p>{vm.loadError}</p><Button className="mt-2" size="sm" variant="outline" onClick={actions.retry}>Retry</Button></AlertDescription></Alert>
      ) : null}
      {vm.draft ? <EditCard key={vm.draft.uid} vm={vm} a={actions} /> : <ViewCard vm={vm} a={actions} />}
      <Appearance vm={vm} a={actions} />
      <Finger vm={vm} a={actions} />
      <Team vm={vm} a={actions} />
    </div>
  )
}
