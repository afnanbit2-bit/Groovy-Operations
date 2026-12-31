// My Profile (views/MyProfile.vue): hero + tabs. Overview, Requests and Security are built here; Attendance, Leave and Payslips point to their own screens. Reads only the person's own documents.
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useDirectoryStore } from '@hrm/stores/directory'
import { useMeStore } from '@hrm/stores/me'
import { fmtDate, fmtTime12 } from '@hrm/logic/format'
import { Button, buttonVariants } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@kit/components/ui/table'
import { useVue } from '~/bridge'
import { session } from '~/shell/session'
import { Banner } from '~/ui/Banner'
import { Empty } from '~/ui/Empty'
import { Segmented } from '~/ui/Segmented'
import { useAll } from '~/ui/live'
import { EditProfileDrawer } from './profile/EditProfileDrawer'
import { ProfileHero } from './profile/ProfileHero'
import { SecurityTab } from './profile/SecurityTab'

const TABS = ['Overview', 'Attendance', 'Leave', 'Payslips', 'Requests', 'Security'] as const
type Tab = (typeof TABS)[number]
const dash = (v: unknown) => (v ? String(v) : 'Not set')

export function MyProfile() {
  const me = useAll(useMeStore)
  const dir = useAll(useDirectoryStore)
  const role0 = useVue(session.role), isQa = useVue(session.isQa), sName = useVue(session.name), sTitle = useVue(session.title)
  const [tab, setTab] = useState<Tab>('Overview')
  const [editing, setEditing] = useState(false)
  const [saveErr, setSaveErr] = useState('')
  useEffect(() => { void me.load(); void dir.load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const leavePath = role0 === 'worker' ? '/leave-self' : '/leave'
  const TARGET: Record<string, { to: string; what: string }> = { Attendance: { to: '/attendance', what: 'your punches, lates and corrections' }, Leave: { to: leavePath, what: 'your leave balance and requests' }, Payslips: { to: '/payslips', what: 'your payslips' } }
  const target = TARGET[tab]
  const emp = me.employee, prof = me.profile
  const name = prof?.display_name || emp?.employee_name || sName
  const title = prof?.job_title || emp?.designation || sTitle
  const dept = prof?.department || emp?.department || ''
  const role = [title, dept].filter(Boolean).join(' · ')
  const status = emp ? (String(emp.status || '').toLowerCase() === 'inactive' ? 'Inactive' : 'Active') : ''
  const r = emp?.reports_to || prof?.reports_to
  const reportsTo = r ? dir.people.find((p) => p.id === r || p.empId === r || p.username.toLowerCase() === r.toLowerCase())?.name || 'Not set' : 'Not set'
  const shift = emp?.shift_start && emp?.shift_end ? `${fmtTime12(emp.shift_start)} to ${fmtTime12(emp.shift_end)}` : 'Not set'
  const facts: Array<[string, string]> = [['Employee ID', dash(emp?.name)], ['Joined', emp?.date_of_joining ? fmtDate(emp.date_of_joining) : 'Not set'], ['Reports to', reportsTo], ['Shift', shift], ['Machine ID', dash(emp?.attendance_device_id)], ['Grade', me.grade ? 'P' + me.grade : 'Not set']]
  const initial = { about: prof?.about || '', photoUrl: prof?.photo_url || '', banner: prof?.banner || null, askMe: prof?.ask_me || [] }

  async function onSave(v: Parameters<typeof me.saveProfile>[0]) {
    setSaveErr('')
    try { await me.saveProfile(v); setEditing(false) } catch (e) { setSaveErr('Could not save your profile: ' + ((e as Error).message || 'try again')) }
  }
  const stat = (label: string, link: React.ReactNode) => <Card><CardContent className="flex flex-col gap-1"><small className="text-xs text-muted-foreground">{label}</small><div className="text-xl font-semibold text-muted-foreground">Not tracked here</div>{link}</CardContent></Card>
  const linkCls = 'text-sm underline underline-offset-2'
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-3" data-testid="my-profile">
      {me.status === 'error' ? <Banner tone="red"><span>{me.error}</span><Button size="sm" variant="outline" className="ml-auto" data-testid="profile-retry" onClick={() => void me.load()}>Try again</Button></Banner> : null}
      <ProfileHero name={name} role={role} grade={me.grade} status={status} about={prof?.about || ''} emptyBio="Add a short line about yourself. Choose Edit profile." askMe={prof?.ask_me || []} banner={prof?.banner || null} photo={prof?.photo_url || ''} facts={facts} self
        acts={!isQa ? <Button variant="outline" data-testid="edit-profile" onClick={() => setEditing(true)}>Edit profile</Button> : null} />
      {saveErr ? <p role="alert" className="m-0 text-sm text-destructive">{saveErr}</p> : null}
      <Segmented tabs label="Profile" value={tab} onChange={setTab} attr="data-tab" options={TABS.map((t) => ({ value: t, label: t }))} />
      {tab === 'Overview' ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-testid="tab-overview">
          {stat('Present this month', <Link className={linkCls} to="/attendance">See Attendance</Link>)}
          {stat('Leave balance', <Link className={linkCls} to={leavePath}>See Leave</Link>)}
          {stat('Open requests', <button type="button" className={linkCls + ' w-fit cursor-pointer'} onClick={() => setTab('Requests')}>See Requests</button>)}
        </div>
      ) : tab === 'Requests' ? (
        <div data-testid="tab-requests" className="flex flex-col gap-2">
          <span className="text-sm text-muted-foreground">Everything you asked HR or Accounts for.</span>
          <Card className="gap-0 overflow-hidden py-0"><Table className="min-w-[560px]"><TableHeader><TableRow><TableHead>Request</TableHead><TableHead>What you asked for</TableHead><TableHead>Sent to</TableHead><TableHead>Date</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody><TableRow><TableCell colSpan={5}><Empty title="No requests yet">Sending a request to HR or Accounts from here is not available yet. Until it is, ask HR directly.</Empty></TableCell></TableRow></TableBody></Table></Card>
        </div>
      ) : tab === 'Security' ? <SecurityTab /> : (
        <Card data-testid="tab-later"><CardHeader><CardTitle>{tab}</CardTitle></CardHeader><CardContent className="flex flex-col items-start gap-2 text-sm"><p className="m-0">See {target?.what} on its own screen.</p>{target ? <Link className={buttonVariants({ variant: 'outline' })} to={target.to} data-testid="tab-later-link">Open {tab}</Link> : null}</CardContent></Card>
      )}
      {editing ? <EditProfileDrawer initial={initial} name={name} onClose={() => setEditing(false)} onSave={onSave} /> : null}
    </div>
  )
}
