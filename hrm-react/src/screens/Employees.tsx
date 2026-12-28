// Employees (views/Employees.vue): the list with a Login column, the detail drawer (Overview, Pay, Increments, Notes), and the Add/Edit form with the owner-only
// "Allow fingerprint sign-in" switch (user_accounts.fingerprintAllowed, default off). Owners and managers only. Saves run through the same store action as the Vue view.
// Not built, on purpose (DECISIONS.md P6-4): delete, duplicate cleanup, rebuilding the staff directory, adding an increment. Archived people and duplicate usernames are SHOWN, never changed.
import { useEffect, useState } from 'react'
import { PAY_CYCLES, useEmployeesStore, type Emp, type FormInput } from '@hrm/stores/employees'
import { useDepartmentsStore } from '@hrm/stores/departments'
import { mergeDepts } from '@hrm/logic/departments'
import { fmtDate, fmtTime12 } from '@hrm/logic/format'
import { pkr } from '@hrm/logic/payslip'
import { isActiveEmployee } from '@hrm/logic/active'
import { whyOff } from '@hrm/data/offReasons'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@kit/components/ui/table'

import { useVue } from '~/bridge'
import { session } from '~/shell/session'
import { Banner } from '~/ui/Banner'
import { Dialog } from '~/ui/Dialog'
import { Empty, NeedsRules } from '~/ui/Empty'
import { Field } from '~/ui/Field'
import { Loading } from '~/ui/Loading'
import { NativeSelect } from '~/ui/NativeSelect'
import { PageActions } from '~/ui/PageActions'
import { Pill } from '~/ui/Pill'
import { Segmented } from '~/ui/Segmented'
import { toast } from '~/ui/toast'
import { useAll } from '~/ui/live'
import { GradeBadge, PAvatar } from '~/ui/people'

type Tab = 'overview' | 'pay' | 'inc' | 'notes'
const maskCnic = (c?: string) => String(c || '').replace(/^(\d{5})-(\d{7})-(\d)$/, '$1-*******-$3') || 'Not set'
const shiftTxt = (e: Emp) => (e.shiftStart && e.shiftEnd ? fmtTime12(e.shiftStart) + ' to ' + fmtTime12(e.shiftEnd) : 'Not set')
const loginTone = (v: string) => (v === 'Active' ? 'green' : v === 'Disabled' ? 'red' : v === 'None' ? 'gray' : 'amber')

export function Employees() {
  const es = useAll(useEmployeesStore)
  const deptStore = useAll(useDepartmentsStore)
  const isQa = useVue(session.isQa)
  const [q, setQ] = useState('')
  const [dept, setDept] = useState('')
  const [grade, setGrade] = useState('')
  const [stat, setStat] = useState('active')
  const [openId, setOpenId] = useState('')
  const [tab, setTab] = useState<Tab>('overview')
  const [form, setForm] = useState<null | { id: string; f: FormInput }>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmGrade, setConfirmGrade] = useState(false)
  useEffect(() => { void es.load(); void deptStore.load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const depts = mergeDepts(es.rows.map((e) => e.department || ''), deptStore.extras)
  const t = q.trim().toLowerCase()
  const rows = es.rows
    .filter((e) => (stat === 'all' ? true : stat === 'inactive' ? !isActiveEmployee(e) : isActiveEmployee(e)))
    .filter((e) => !dept || e.department === dept)
    .filter((e) => !grade || e.paygrade === grade)
    .filter((e) => !t || [e.name, e.username, e.designation, e.department, e.k40UserId].join(' ').toLowerCase().includes(t))
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
  const sel = openId ? es.byId(openId) : null
  const dups = es.duplicates as Array<{ username: string; list: Emp[] }>
  const dupText = dups.map((g) => g.list.map((e) => e.name).join(' and ') + ' share the username "' + g.username + '"').join('; ')

  function openEmp(e: Emp) { setOpenId(e._id); setTab('overview') }
  function pickTab(x: Tab) { setTab(x); if (x === 'inc' && sel) void es.loadIncrements(sel._id) }
  const blank = (): FormInput => ({ name: '', username: '', designation: '', department: '', salary: '', joinDate: es.today, k40UserId: '', shiftStart: '09:00', shiftEnd: '18:00', phone: '', cnic: '', bankAccount: '', status: 'active', address: '', notes: '', payCycle: 'monthly', payType: 'fixed', onPayroll: true, cutMasterAlias: '', dateOfBirth: '' })
  function openForm(e?: Emp) {
    setErr(''); setConfirmGrade(false); es.gradeAck = ''
    setForm(e ? { id: e._id, f: { name: e.name || '', username: e.username || '', designation: e.designation || '', department: e.department || '', salary: String(e.basicSalary ?? ''), joinDate: e.joinDate || '', k40UserId: String(e.k40UserId ?? ''), shiftStart: e.shiftStart || '', shiftEnd: e.shiftEnd || '', phone: e.phone || '', cnic: e.cnic || '', bankAccount: e.bankAccount || '', status: e.status || 'active', address: e.address || '', notes: e.notes || '', payCycle: e.payCycle || 'monthly', payType: e.payType || 'fixed', onPayroll: e.onPayroll !== false, cutMasterAlias: e.cutMasterAlias || '', dateOfBirth: e.dateOfBirth || '' } } : { id: '', f: blank() })
  }
  const fe = form && form.id ? es.byId(form.id) : null
  const gradeNote = (() => {
    if (!form || !form.id || !fe) return ''
    const g = es.gradeTarget(fe, { basicSalary: Number(form.f.salary || 0), payType: form.f.payType === 'piece' ? 'piece' : 'fixed', status: form.f.status })
    return g && g.change ? (g.from ? `Grade will change ${g.from} to ${g.to}` : `Grade will be set to ${g.to}`) + '. This changes the loan limit and the staff discount.' : ''
  })()
  const fpNow = fe ? !!es.accountOf(fe)?.fingerprintAllowed : false
  const setF = (p: Partial<FormInput>) => setForm((x) => (x ? { ...x, f: { ...x.f, ...p } } : x))
  async function save() {
    if (!form) return
    setErr(''); setBusy(true)
    const r = await es.save(form.id, form.f)
    setBusy(false)
    if (r.needsConfirm) { setConfirmGrade(true); setErr(r.message); return }
    if (r.ok) { toast(r.message); setForm(null) } else setErr(r.message)
  }
  async function toggleFp(want: boolean) {
    if (!fe) return
    const r = await es.setFingerprint(fe, want)
    if (!r.ok) setErr(r.message); else toast(r.message)
  }

  if (!es.canEdit) return <div className="mx-auto max-w-5xl" data-testid="emp-denied"><NeedsRules title="Owners and managers only." text="This screen is for owners and managers. Ask one of them if you need something changed on your record." /></div>
  const KV = ({ k, v, testid }: { k: string; v: React.ReactNode; testid?: string }) => <div className="flex justify-between gap-3 py-0.5 text-sm"><span className="text-muted-foreground">{k}</span><span className="text-right" data-testid={testid}>{v}</span></div>
  const Sec = ({ children }: { children: React.ReactNode }) => <div className="mt-3 border-b pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground first:mt-0">{children}</div>
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-3" data-testid="employees">
      <PageActions>{es.status === 'ready' && !isQa ? <Button size="sm" data-testid="add-employee" title={whyOff({ off: !es.writeOn })} onClick={() => openForm()}>Add Employee</Button> : null}</PageActions>
      {es.status === 'idle' || es.status === 'loading' ? <Loading label="Loading employees" />
        : es.status === 'denied' ? <NeedsRules title="This login cannot read the employee list" text="The rules let owners and managers read employee records. Ask an owner to check your access." />
        : es.status === 'error' ? <Banner tone="red">Could not load the employees. Check your connection and try again.</Banner>
        : (
          <>
            {dups.length ? <Banner tone="amber" data-testid="dup-banner">{dups.length} username{dups.length === 1 ? ' is' : 's are'} on more than one active record: {dupText}. Shown here only. Cleaning them up stays in GRVY Ops, Employees.</Banner> : null}
            <div className="flex flex-wrap items-center gap-2">
              <Input type="search" className="max-w-64" placeholder="Search name, username, K40 ID" aria-label="Search employees" data-testid="emp-q" value={q} onChange={(e) => setQ(e.target.value)} />
              <NativeSelect aria-label="Department" value={dept} onChange={(e) => setDept(e.target.value)}><option value="">All departments</option>{depts.map((d) => <option key={d} value={d}>{d}</option>)}</NativeSelect>
              <NativeSelect aria-label="Grade" value={grade} onChange={(e) => setGrade(e.target.value)}><option value="">All grades</option>{['P1', 'P2', 'P3', 'P4', 'P5'].map((g) => <option key={g} value={g}>{g}</option>)}</NativeSelect>
              <NativeSelect aria-label="Status" data-testid="emp-status" value={stat} onChange={(e) => setStat(e.target.value)}><option value="active">Active</option><option value="inactive">Archived</option><option value="all">Everyone</option></NativeSelect>
              <span className="text-sm text-muted-foreground" data-testid="emp-count">{rows.length} {rows.length === 1 ? 'person' : 'people'}</span>
            </div>
            {rows.length ? (
              <Card className="gap-0 overflow-hidden py-0">
                <Table className="min-w-[920px]" data-testid="emp-table">
                  <TableHeader><TableRow><TableHead>Employee</TableHead><TableHead>Grade</TableHead><TableHead>Department</TableHead><TableHead>Designation</TableHead><TableHead className="text-right">Basic (PKR)</TableHead><TableHead>Joined</TableHead><TableHead>K40 ID</TableHead><TableHead>Shift</TableHead>{es.canSeeLogin ? <TableHead>Login</TableHead> : null}</TableRow></TableHeader>
                  <TableBody>
                    {rows.map((e) => (
                      <TableRow key={e._id} data-emp={e._id} tabIndex={0} className="cursor-pointer" onClick={() => openEmp(e)} onKeyDown={(ev) => { if (ev.key === 'Enter') openEmp(e) }}>
                        <TableCell><span className="flex items-center gap-2"><PAvatar name={e.name || '?'} size={28} /><span className="flex flex-col"><b>{e.name}</b>{!isActiveEmployee(e) ? <small><Pill tone="gray">Archived</Pill></small> : null}</span></span></TableCell>
                        <TableCell><GradeBadge grade={e.paygrade} size={22} /></TableCell>
                        <TableCell>{e.department}</TableCell><TableCell>{e.designation}</TableCell>
                        <TableCell className="text-right">{Number(e.basicSalary || 0).toLocaleString('en-PK')}</TableCell>
                        <TableCell>{!e.joinDate || es.isProvisional(e) ? <Pill tone="amber" data-testid="join-notset">Not set</Pill> : fmtDate(e.joinDate)}</TableCell>
                        <TableCell>{!String(e.k40UserId || '').trim() ? <Pill tone="gray">Not tracked</Pill> : e.k40UserId}</TableCell>
                        <TableCell>{shiftTxt(e)}</TableCell>
                        {es.canSeeLogin ? <TableCell><Pill tone={loginTone(es.loginOf(e))} data-login>{es.loginOf(e)}</Pill></TableCell> : null}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            ) : <Card><CardContent><Empty title="No one matches">Change the filters, or pick Everyone in the status filter.</Empty></CardContent></Card>}
          </>
        )}

      {sel ? (
        <Dialog title={sel.name || 'Employee'} drawer onClose={() => setOpenId('')}>
          <div className="flex items-center gap-3" data-testid="emp-drawer">
            <PAvatar name={sel.name || '?'} size={48} />
            <div className="flex min-w-0 flex-1 flex-col"><span className="flex flex-wrap items-center gap-2"><b>{sel.name}</b><GradeBadge grade={sel.paygrade} size={26} /><Pill tone={!isActiveEmployee(sel) ? 'gray' : 'green'}>{!isActiveEmployee(sel) ? 'Archived' : 'Active'}</Pill></span><span className="text-sm text-muted-foreground">{sel.designation}, {sel.department}</span></div>
            <Button size="sm" variant="outline" data-testid="edit-employee" title={whyOff({ off: !es.writeOn })} onClick={() => openForm(sel)}>Edit</Button>
          </div>
          <Segmented tabs label="Employee" value={tab} onChange={pickTab} attr="data-tab" className="mt-3" options={[{ value: 'overview', label: 'Overview' }, { value: 'pay', label: 'Pay' }, { value: 'inc', label: <>Increments{es.increments[sel._id] ? <i className="not-italic opacity-70">{es.increments[sel._id].length}</i> : null}</> }, { value: 'notes', label: 'Notes' }]} />
          <div className="pt-3">
            {tab === 'overview' ? (
              <>
                <Sec>Personal</Sec>
                <KV k="Username" v={sel.username} /><KV k="Status" v={sel.status || 'active'} /><KV k="Phone" v={sel.phone || 'Not set'} /><KV k="CNIC" v={maskCnic(sel.cnic)} /><KV k="Address" v={sel.address || 'Not set'} /><KV k="Bank account" v={sel.bankAccount || 'Not set'} /><KV k="K40 ID" v={sel.k40UserId || 'Not tracked'} />
                {es.canSeeLogin ? <KV k="Fingerprint sign-in" testid="fp-view" v={es.accountsState !== 'ready' ? 'Not known' : es.accountOf(sel) ? (es.accountOf(sel)?.fingerprintAllowed ? 'On' : 'Off') : 'No login'} /> : null}
                <KV k="Join date" v={!sel.joinDate || es.isProvisional(sel) ? 'Not set' : fmtDate(sel.joinDate)} /><KV k="Shift" v={shiftTxt(sel)} />
              </>
            ) : tab === 'pay' ? (
              <>
                <Sec>Salary</Sec>
                <KV k="Basic salary (monthly)" v={pkr(Number(sel.basicSalary || 0))} /><KV k="Grade" v={<GradeBadge grade={sel.paygrade} size={22} />} /><KV k="Pay type" v={sel.payType === 'piece' ? 'Piece rate' : 'Fixed salary'} /><KV k="Pay cycle" v={PAY_CYCLES[sel.payCycle || 'monthly'] || 'Monthly'} /><KV k="On payroll" v={sel.onPayroll === false ? 'No' : 'Yes'} />
                <Sec>Balances</Sec>
                <KV k="Advance balance" v={pkr(Number(sel.advanceBalance || 0))} /><KV k="Loan balance" v={pkr(Number(sel.loanBalance || 0))} /><KV k="Loan monthly deduction" v={pkr(Number(sel.loanMonthlyDeduction || 0))} />
                {sel.payType === 'piece' ? <><Sec>Piece work</Sec><KV k="Reference income" v={pkr(Number(sel.referenceIncome || 0))} /><KV k="Cutting master" v={sel.cutMasterAlias || 'None'} /></> : null}
              </>
            ) : tab === 'inc' ? (
              <>
                {!(es.increments[sel._id] || []).length ? <Empty title="No increments yet">Pay changes for this person will be listed here. Adding one stays in GRVY Ops for now.</Empty> : null}
                {(es.increments[sel._id] || []).map((i) => (
                  <Card key={i._id} className="mb-2" data-inc><CardContent className="text-sm">
                    <div className="flex flex-wrap items-center gap-2"><b>{fmtDate(i.effectiveFrom)}</b><Pill tone="blue">{i.type}</Pill>{i.wasOverridden ? <Pill tone="amber">overridden</Pill> : null}</div>
                    <p className="my-1">{pkr(i.oldSalary)} to {pkr(i.newSalary)}, +{pkr(i.incrementAmount)}, +{Number(i.incrementPercent || 0).toFixed(1)}%</p>
                    <p className="m-0 text-muted-foreground">Approved by {i.approvedBy}. {i.reason}</p>
                  </CardContent></Card>
                ))}
              </>
            ) : (
              <>
                <Sec>Notes</Sec>
                {sel.notes ? <p className="m-0 whitespace-pre-wrap text-sm" data-testid="emp-notes">{sel.notes}</p> : <Empty title="No notes">Notes are kept in the Notes field of the Edit form.</Empty>}
                {!sel.joinDate || es.isProvisional(sel) ? <Banner tone="amber" className="mt-2">Joining date was never entered. Please set it.</Banner> : null}
              </>
            )}
          </div>
        </Dialog>
      ) : null}

      {form ? (
        <Dialog title={form.id ? 'Edit ' + (fe?.name || '') : 'Add Employee'} onClose={() => setForm(null)}
          footer={<><Button variant="outline" data-close onClick={() => setForm(null)}>Cancel</Button><Button disabled={busy} data-testid="emp-save" title={whyOff({ off: !es.writeOn })} onClick={() => void save()}>{busy ? 'Saving…' : confirmGrade ? 'Confirm and save' : form.id ? 'Save changes' : 'Save employee'}</Button></>}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-testid="emp-form">
            <Field id="ef-name" label="Full name*"><Input id="ef-name" value={form.f.name} onChange={(e) => setF({ name: e.target.value })} /></Field>
            <Field id="ef-un" label="Username*" hint={form.id && form.f.username ? 'Used to sign in, cannot be changed' : 'Used to sign in. 3 to 30 characters: lowercase letters, digits, dot, underscore'}><Input id="ef-un" placeholder="first.last" disabled={!!(form.id && form.f.username)} value={form.f.username} onChange={(e) => setF({ username: e.target.value })} /></Field>
            <Field id="ef-ds" label="Designation"><Input id="ef-ds" value={form.f.designation} onChange={(e) => setF({ designation: e.target.value })} /></Field>
            <Field id="ef-dp" label="Department"><Input id="ef-dp" list="ef-depts" value={form.f.department} onChange={(e) => setF({ department: e.target.value })} /><datalist id="ef-depts">{depts.map((d) => <option key={d} value={d} />)}</datalist></Field>
            <Field id="ef-bs" label="Basic salary (monthly)" hint="In PKR"><Input id="ef-bs" inputMode="numeric" value={form.f.salary} onChange={(e) => setF({ salary: e.target.value })} /></Field>
            <Field id="ef-jd" label="Join date"><Input id="ef-jd" type="date" value={form.f.joinDate} onChange={(e) => setF({ joinDate: e.target.value })} /></Field>
            {gradeNote ? <Banner tone="amber" className="sm:col-span-2" data-testid="grade-note">{gradeNote}</Banner> : null}
            <Field id="ef-dob" label="Date of birth" hint="Optional. Only owners and managers see it. Workers see just the day and month of a birthday."><Input id="ef-dob" type="date" data-testid="ef-dob" value={form.f.dateOfBirth || ''} onChange={(e) => setF({ dateOfBirth: e.target.value })} /></Field>
            <Field id="ef-k4" label="K40 user ID" hint="Machine ID on the attendance device"><Input id="ef-k4" placeholder="Leave empty if not tracked" value={form.f.k40UserId} onChange={(e) => setF({ k40UserId: e.target.value })} /></Field>
            <Field id="ef-ph" label="Phone"><Input id="ef-ph" placeholder="0300-1234567" value={form.f.phone} onChange={(e) => setF({ phone: e.target.value })} /></Field>
            <Field id="ef-ss" label="Shift start"><Input id="ef-ss" type="time" value={form.f.shiftStart} onChange={(e) => setF({ shiftStart: e.target.value })} /></Field>
            <Field id="ef-se" label="Shift end"><Input id="ef-se" type="time" value={form.f.shiftEnd} onChange={(e) => setF({ shiftEnd: e.target.value })} /></Field>
            <Field id="ef-cn" label="CNIC"><Input id="ef-cn" placeholder="12345-1234567-1" value={form.f.cnic} onChange={(e) => setF({ cnic: e.target.value })} /></Field>
            <Field id="ef-bk" label="Bank account"><Input id="ef-bk" placeholder="Bank and account number" value={form.f.bankAccount} onChange={(e) => setF({ bankAccount: e.target.value })} /></Field>
            <Field id="ef-st" label="Status"><NativeSelect id="ef-st" className="h-9" value={form.f.status} onChange={(e) => setF({ status: e.target.value })}><option value="active">Active</option><option value="inactive">Inactive</option></NativeSelect></Field>
            <Field id="ef-ad" label="Address"><Input id="ef-ad" value={form.f.address} onChange={(e) => setF({ address: e.target.value })} /></Field>
            <div className="border-b pb-1 text-xs font-semibold uppercase text-muted-foreground sm:col-span-2">Balances</div>
            <Field id="ef-adv" label="Advance balance" hint="Set by the Advances page"><Input id="ef-adv" disabled value={pkr(Number(fe?.advanceBalance || 0))} readOnly /></Field>
            <Field id="ef-lb" label="Loan balance" hint="Set by the Loans page"><Input id="ef-lb" disabled value={pkr(Number(fe?.loanBalance || 0))} readOnly /></Field>
            <div className="border-b pb-1 text-xs font-semibold uppercase text-muted-foreground sm:col-span-2">Pay structure</div>
            <Field id="ef-pt" label="Pay type"><NativeSelect id="ef-pt" className="h-9" value={form.f.payType} onChange={(e) => setF({ payType: e.target.value })}><option value="fixed">Fixed salary</option><option value="piece">Piece rate</option></NativeSelect></Field>
            <Field id="ef-pc" label="Pay cycle"><NativeSelect id="ef-pc" className="h-9" value={form.f.payCycle} onChange={(e) => setF({ payCycle: e.target.value })}>{Object.entries(PAY_CYCLES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect></Field>
            <Field id="ef-gr" label="Grade" hint="Set automatically from salary bands"><Input id="ef-gr" disabled readOnly value={fe?.paygrade || 'Set from the salary bands'} /></Field>
            <Field id="ef-op" label="On payroll"><label className="flex min-h-9 items-center gap-2 text-sm"><input id="ef-op" type="checkbox" checked={form.f.onPayroll} onChange={(e) => setF({ onPayroll: e.target.checked })} /> Pay this person through payroll</label></Field>
            {es.isOwner ? <Field id="ef-cm" label="Cutting master name" hint="Piece workers only. Owners only."><Input id="ef-cm" value={form.f.cutMasterAlias} onChange={(e) => setF({ cutMasterAlias: e.target.value })} /></Field> : null}
            {es.isOwner ? <div className="border-b pb-1 text-xs font-semibold uppercase text-muted-foreground sm:col-span-2">Sign-in</div> : null}
            {es.isOwner ? (
              <div className="sm:col-span-2" data-testid="fp-box">
                <label className="flex items-center gap-2 text-sm"><input id="ef-fp" type="checkbox" checked={fpNow} disabled={!form.id || !es.isOwner || !es.writeOn || !fe || !es.accountOf(fe)} data-testid="fp-toggle" title={whyOff({ ownerOnly: !es.isOwner, off: !es.writeOn })} onChange={(e) => void toggleFp(e.target.checked)} /> Allow fingerprint sign-in</label>
                <div className="mt-1 text-xs text-muted-foreground">Only on this person's own phone or laptop. Not on shared PCs.</div>
                {!form.id ? <div className="mt-1 text-xs text-muted-foreground">Off for a new employee. It can be switched on after the record is saved and the person has a login.</div>
                  : fe && es.accountsState === 'ready' && !es.accountOf(fe) ? <div className="mt-1 text-xs text-muted-foreground">This person has no login yet, so there is nothing to switch.</div> : null}
                <div className="mt-1 text-xs text-muted-foreground">Stored as user_accounts.fingerprintAllowed</div>
              </div>
            ) : null}
            {err ? <div role="alert" data-testid="emp-error" className="text-sm text-destructive sm:col-span-2">{err}</div> : null}
            {busy ? <Banner tone="gray" className="sm:col-span-2" data-testid="emp-saving">Saving. Please wait, this can take a few seconds.</Banner> : null}
          </div>
        </Dialog>
      ) : null}
    </div>
  )
}
