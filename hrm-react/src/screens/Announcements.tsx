// Announcements (views/Announcements.vue), ported 1:1. Everyone reads the feed; owners and Mustafa post, edit, pin, expire and repost; owners and managers see how many have read.
// A worker writes exactly one thing here: their own "Got it" marker. Needs the `announcements` flag and the rules; until then it says so and reads and writes nothing.
import { useEffect, useState } from 'react'
import { BODY_MAX, TITLE_MAX, audienceKind, audienceOptions, audienceSize, isExpired, whenText as occ, type Announcement } from '@hrm/logic/announcements'
import { addDays } from '@hrm/logic/leave'
import { whenText, stamp } from '@hrm/logic/dates'
import { useAnnouncementsStore } from '@hrm/stores/announcements'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Textarea } from '@kit/components/ui/textarea'
import { cn } from '@kit/lib/utils'
import { Banner } from '~/ui/Banner'
import { Dialog } from '~/ui/Dialog'
import { Empty, NeedsRules } from '~/ui/Empty'
import { Field } from '~/ui/Field'
import { Loading } from '~/ui/Loading'
import { NativeSelect } from '~/ui/NativeSelect'
import { Pill } from '~/ui/Pill'
import { Segmented } from '~/ui/Segmented'
import { useFeature, useLive } from '~/ui/hooks'
import { PAvatar } from '~/ui/people'
import { toast } from '~/ui/toast'

interface Form { id?: string; title: string; body: string; audience: string; expiresOn: string; pinned: boolean; important: boolean }

export function Announcements() {
  const a = useLive(useAnnouncementsStore, (s) => [s.list, s.reads, s.status, s.today, s.staff, s.roster, s.birthdays, s.anniversaries, s.departments, s.poster, s.canPost])
  const on = useFeature('announcements')
  const [tab, setTab] = useState<'active' | 'expired'>('active')
  const [form, setForm] = useState<Form | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (on) void a.load() }, [a, on])

  const list = tab === 'expired' ? a.expired : a.active
  const pct = (n: Announcement) => { const total = audienceSize(n.audience, a.staff); return total ? Math.min(100, Math.round((a.seen(n._id) / total) * 100)) : 0 }
  const openNew = () => { setForm({ title: '', body: '', audience: 'Everyone', expiresOn: addDays(a.today, 14), pinned: false, important: false }); setErr('') }
  const openEdit = (n: Announcement) => { setForm({ id: n._id, title: n.title, body: n.body, audience: n.audience, expiresOn: n.expiresOn, pinned: n.pinned, important: n.important }); setErr('') }
  async function save() {
    if (!form) return
    setBusy(true)
    const r = await a.post(form, form.id)
    setBusy(false)
    if (r.ok) { setForm(null); toast(r.message) } else setErr(r.message)
  }
  async function act(id: string | undefined, how: 'pin' | 'expire' | 'repost') { if (id) toast((await a.change(id, how)).message) }
  async function gotIt(id: string | undefined) { if (id) toast((await a.markRead(id)).message) }
  const setF = (p: Partial<Form>) => setForm((f) => (f ? { ...f, ...p } : f))

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-3" data-testid="announcements">
      {!on ? <NeedsRules title="Announcements are not switched on yet" text="Announcements are stored in new collections (announcements and announcement_reads) whose rules still have to be published. Until then nothing is read or posted." flag="VITE_ANNOUNCEMENTS" />
        : a.status === 'loading' || a.status === 'idle' ? <Loading label="Loading announcements" />
        : a.status === 'denied' ? <NeedsRules title="Announcements are not switched on on the server yet" text="The server refused the read: the announcements rules are not published (or this login is not allowed). Nothing was loaded or saved." flag="VITE_ANNOUNCEMENTS" />
        : a.status === 'error' ? <Banner tone="red">Could not load announcements. Check your connection and try again.</Banner>
        : (
          <>
            {a.canPost ? <div><Button data-testid="ann-new" onClick={openNew}>New announcement</Button></div> : null}
            {a.poster ? <Segmented tabs label="Announcement views" attr="data-tab" value={tab} onChange={setTab} options={[{ value: 'active', label: <>Active <i className="ml-1 not-italic opacity-70">{a.active.length}</i></> }, { value: 'expired', label: <>Expired <i className="ml-1 not-italic opacity-70">{a.expired.length}</i></> }]} /> : null}
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
              <Card>
                <CardHeader><CardTitle>{tab === 'expired' ? 'Expired notices' : 'Notices'}</CardTitle></CardHeader>
                <CardContent>
                  {list.length ? (
                    <div className="flex flex-col gap-3" data-testid="ann-feed">
                      {list.map((n) => {
                        const exp = isExpired(n, a.today)
                        return (
                          <article key={n._id} data-nid={n._id} className={cn('flex flex-col gap-1.5 rounded-lg border p-3', n.important && !exp && 'border-destructive/50 bg-destructive-soft/40', n.pinned && !n.important && !exp && 'border-ring', exp && 'opacity-70')}>
                            <div className="flex flex-wrap items-center gap-1.5"><b>{n.title}</b>
                              {n.pinned ? <Pill tone="violet">Pinned</Pill> : null}{n.important ? <Pill tone="red">Important</Pill> : null}
                              <Pill tone="blue">{audienceKind(n.audience, a.departments)}</Pill>{exp ? <Pill tone="gray">Expired</Pill> : null}
                            </div>
                            <p className="m-0 whitespace-pre-wrap text-sm">{n.body}</p>
                            <div className="text-xs text-muted-foreground">{n.postedByName ? 'Posted by ' + n.postedByName + (n.createdAt ? ', ' + stamp(n.createdAt) : '') : 'Posted' + (n.createdAt ? ' ' + stamp(n.createdAt) : '')}.{n.expiresOn ? ` ${exp ? 'Expired' : 'Expires'} ${whenText(n.expiresOn)}.` : ''}</div>
                            {!a.poster ? (
                              <div className="flex flex-wrap items-center gap-2">
                                {a.hasRead(n._id) ? <Pill tone="green" data-testid="read-yes">You have read this</Pill>
                                  : <><Pill tone="amber">Not read yet</Pill><Button size="sm" variant="outline" data-testid="got-it" onClick={() => void gotIt(n._id)}>Got it</Button></>}
                              </div>
                            ) : (
                              <div className="flex items-center gap-2 text-xs text-muted-foreground"><div className="h-1.5 w-32 overflow-hidden rounded bg-muted" aria-hidden="true"><i className="block h-full bg-primary" style={{ width: pct(n) + '%' }} /></div><span>{a.seen(n._id)} of {audienceSize(n.audience, a.staff)} seen</span></div>
                            )}
                            {a.canPost ? (
                              <div className="flex flex-wrap gap-1.5">
                                {exp ? <Button size="sm" variant="outline" data-act="repost" onClick={() => void act(n._id, 'repost')}>Repost for 14 days</Button> : (
                                  <>
                                    <Button size="sm" variant="outline" data-act="edit" onClick={() => openEdit(n)}>Edit</Button>
                                    <Button size="sm" variant="outline" data-act="pin" onClick={() => void act(n._id, 'pin')}>{n.pinned ? 'Unpin' : 'Pin'}</Button>
                                    <Button size="sm" variant="outline" data-act="expire" onClick={() => void act(n._id, 'expire')}>Expire now</Button>
                                  </>
                                )}
                              </div>
                            ) : null}
                          </article>
                        )
                      })}
                    </div>
                  ) : <Empty title={tab === 'expired' ? 'Nothing has expired' : 'No notices right now'}>{a.canPost ? 'Use New announcement to post one.' : a.poster ? 'Nothing is posted right now.' : 'New notices from the office will show here.'}</Empty>}
                </CardContent>
              </Card>
              <div className="flex flex-col gap-4">
                <Card>
                  <CardHeader><CardTitle className="flex items-center justify-between">Birthdays <Pill tone="gray">Auto</Pill></CardTitle></CardHeader>
                  <CardContent className="flex flex-col gap-2">
                    {a.birthdays.map((b) => <div key={b.name} className="flex items-center gap-2.5"><PAvatar name={b.name} size={32} /><div className="flex min-w-0 flex-1 flex-col"><b className="truncate text-sm">{b.name}</b><small className="text-xs text-muted-foreground">{b.department}</small></div><Pill tone={occ(b.iso, a.today) === 'Today' ? 'green' : 'gray'}>{occ(b.iso, a.today)}</Pill></div>)}
                    {!a.birthdays.length ? <div className="text-sm text-muted-foreground" data-testid="no-birthdays">No birthdays to show yet. Add a date of birth on the Employees screen.</div> : null}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader><CardTitle className="flex items-center justify-between">Work anniversaries <Pill tone="gray">Auto</Pill></CardTitle></CardHeader>
                  <CardContent className="flex flex-col gap-2">
                    {a.anniversaries.map((b) => <div key={b.name} className="flex items-center gap-2.5"><PAvatar name={b.name} size={32} /><div className="flex min-w-0 flex-1 flex-col"><b className="truncate text-sm">{b.name}</b><small className="text-xs text-muted-foreground">{b.department}, {b.years} {b.years === 1 ? 'year' : 'years'} with us</small></div><Pill tone={occ(b.iso, a.today) === 'Today' ? 'green' : 'gray'}>{occ(b.iso, a.today)}</Pill></div>)}
                    {!a.anniversaries.length ? <div className="text-sm text-muted-foreground">{a.poster ? 'No anniversaries to show.' : 'Anniversaries are shown to owners and managers.'}</div> : null}
                  </CardContent>
                </Card>
              </div>
            </div>
          </>
        )}

      {form ? (
        <Dialog title={form.id ? 'Edit announcement' : 'New announcement'} onClose={() => setForm(null)}
          footer={<><Button variant="outline" onClick={() => setForm(null)}>Cancel</Button><Button disabled={busy} data-testid="ann-save" onClick={() => void save()}>{form.id ? 'Save' : 'Post'}</Button></>}>
          <div className="flex flex-col gap-3" data-testid="ann-form">
            <Field id="an-t" label="Title"><Input id="an-t" type="text" maxLength={TITLE_MAX} value={form.title} onChange={(e) => setF({ title: e.target.value })} /></Field>
            <Field id="an-b" label="Message"><Textarea id="an-b" rows={4} maxLength={BODY_MAX} value={form.body} onChange={(e) => setF({ body: e.target.value })} /></Field>
            <Field id="an-a" label="Who is it for"><NativeSelect id="an-a" className="h-9" value={form.audience} onChange={(e) => setF({ audience: e.target.value })}>{audienceOptions(a.departments).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</NativeSelect></Field>
            <Field id="an-e" label="Expires on"><Input id="an-e" type="date" min={a.today} value={form.expiresOn} onChange={(e) => setF({ expiresOn: e.target.value })} /></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.pinned} onChange={(e) => setF({ pinned: e.target.checked })} /> Pin to the top of Home</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.important} onChange={(e) => setF({ important: e.target.checked })} /> Important (shows as a banner until each person taps Got it)</label>
            {err ? <div role="alert" data-testid="ann-error" className="text-sm text-destructive">{err}</div> : null}
          </div>
        </Dialog>
      ) : null}
    </div>
  )
}
