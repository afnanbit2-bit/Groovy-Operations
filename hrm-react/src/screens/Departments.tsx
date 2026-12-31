// Departments (views/Departments.vue), ported 1:1: one table (department, default shift, people), Create / custom times / Rename / Remove dialogs,
// the hiring-form hand-off (?create=1&return=/openings). Reads and writes go through stores/departments.ts; the counts and the lock reasons come from logic/departments.ts.
import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { ArrowLeft, Plus } from 'lucide-react'
import * as D from '@hrm/logic/departments'
import * as SR from '@hrm/logic/shiftRequests'
import { TEMPLATE_ORDER } from '@hrm/logic/shifts'
import { whyOff } from '@hrm/data/offReasons'
import { useDepartmentsStore } from '@hrm/stores/departments'
import { useEmployeesStore } from '@hrm/stores/employees'
import { useShiftRequestsStore } from '@hrm/stores/shiftRequests'
import { useAttendanceStore } from '@hrm/stores/attendance'
import { Button } from '@kit/components/ui/button'
import { Card } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { useStore, useStoreState, useVue } from '~/bridge'
import { session } from '~/shell/session'
import { Banner } from '~/ui/Banner'
import { Dialog } from '~/ui/Dialog'
import { NeedsRules } from '~/ui/Empty'
import { Field } from '~/ui/Field'
import { Loading } from '~/ui/Loading'
import { NativeSelect } from '~/ui/NativeSelect'
import { PageActions } from '~/ui/PageActions'
import { Pill } from '~/ui/Pill'
import { toast } from '~/ui/toast'

const SHIFT_OPTIONS = TEMPLATE_ORDER.map((k) => ({ value: k as D.ShiftChoice, text: D.shiftText(k, undefined) }))
const peopleText = (n: number) => `Has ${n} ${n === 1 ? 'person' : 'people'}`

function CustomTimes({ idp, v, set }: { idp: string; v: { start: string; end: string; lunch: string }; set: (p: Partial<{ start: string; end: string; lunch: string }>) => void }) {
  return (
    <div className="grid gap-2.5 sm:grid-cols-3">
      <Field id={idp + '-start'} label="Start"><Input id={idp + '-start'} type="time" value={v.start} onChange={(e) => set({ start: e.target.value })} /></Field>
      <Field id={idp + '-end'} label="End"><Input id={idp + '-end'} type="time" value={v.end} onChange={(e) => set({ end: e.target.value })} /></Field>
      <Field id={idp + '-lunch'} label="Lunch (minutes)"><Input id={idp + '-lunch'} type="number" min={0} max={240} value={v.lunch} onChange={(e) => set({ lunch: e.target.value })} /></Field>
    </div>
  )
}

export function Departments() {
  const ds = useStore(useDepartmentsStore)
  const emp = useStore(useEmployeesStore)
  const sr = useStore(useShiftRequestsStore)
  const att = useStore(useAttendanceStore)
  const config = useStoreState(useDepartmentsStore, (s) => s.config)
  const canWrite = useStoreState(useDepartmentsStore, (s) => s.canWrite)
  const empStatus = useStoreState(useEmployeesStore, (s) => s.status)
  const empRows = useStoreState(useEmployeesStore, (s) => s.rows)
  const standing = useStoreState(useShiftRequestsStore, (s) => s.standing)
  const rawPolicy = useStoreState(useAttendanceStore, (s) => s.rawPolicy)
  const role = useVue(session.role)
  const isOwner = role === 'owner'
  const navigate = useNavigate()
  const [q] = useSearchParams()
  const ret = D.safeReturn(q.get('return'))
  const wantCreate = q.get('create') === '1'

  const peopleReady = empStatus === 'ready'
  const rows = D.rowsFor(config, peopleReady ? empRows : [])
  const known = rows.map((r) => r.name)

  const [cr, setCr] = useState<{ open: boolean; name: string; shift: D.ShiftChoice | ''; start: string; end: string; lunch: string; err: string; busy: boolean }>({ open: false, name: '', shift: '', start: '09:00', end: '17:00', lunch: '60', err: '', busy: false })
  const [cu, setCu] = useState({ open: false, name: '', start: '09:00', end: '17:00', lunch: '60', err: '', busy: false })
  const [rn, setRn] = useState({ open: false, name: '', to: '', err: '', busy: false })
  const [rm, setRm] = useState({ open: false, name: '', err: '', busy: false })

  useEffect(() => {
    // opened from the hiring request form: decided before the loads, so a reload lands on the dialog too
    if (wantCreate && isOwner && canWrite) openCreate()
    void Promise.all([ds.load(true), emp.load(), sr.loadApproved(), att.loadBase().catch(() => undefined)])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const openCreate = () => setCr({ open: true, name: '', shift: '', start: '09:00', end: '17:00', lunch: '60', err: '', busy: false })
  const standingOf = (name: string): string => { const x = standing[name.trim().replace(/\s+/g, ' ').toLowerCase()]; return x ? SR.standingText(rawPolicy, x) : '' }
  function shiftTitle(r: D.DeptRow): string {
    if (!r.shift) return 'Pick a shift'
    return r.shift === 'custom' && r.custom ? D.shiftText('custom', r.custom) : (SHIFT_OPTIONS.find((o) => o.value === r.shift)?.text ?? String(r.shift))
  }
  function lockWhy(r: D.DeptRow): string {
    if (!peopleReady) return 'Loading people'
    if (r.people > 0) return peopleText(r.people)
    if (r.builtIn) return 'Built in'
    if (!r.stored) return 'Not in the saved list'
    return ''
  }
  async function pick(r: D.DeptRow, v: string) {
    if (v === 'custom') { setCu({ open: true, name: r.name, start: r.custom?.start ?? '09:00', end: r.custom?.end ?? '17:00', lunch: String(r.custom?.lunchMinutes ?? 60), err: '', busy: false }); return }
    const res = await ds.setShift(r.name, v as D.ShiftChoice | '')
    toast(res.message)
  }
  async function saveCustom() {
    setCu((c) => ({ ...c, busy: true }))
    const res = await ds.setShift(cu.name, 'custom', { start: cu.start, end: cu.end, lunchMinutes: cu.lunch })
    if (!res.ok) { setCu((c) => ({ ...c, busy: false, err: res.message })); return }
    setCu((c) => ({ ...c, open: false, busy: false }))
    toast(res.message)
  }
  async function saveCreate() {
    setCr((c) => ({ ...c, busy: true }))
    const res = await ds.create(cr.name, cr.shift, { start: cr.start, end: cr.end, lunchMinutes: cr.lunch }, known)
    if (!res.ok) { setCr((c) => ({ ...c, busy: false, err: res.message })); return }
    setCr((c) => ({ ...c, open: false, busy: false }))
    toast(res.message)
    if (ret) navigate({ pathname: ret, search: '?dept=' + encodeURIComponent(res.name ?? '') })
  }
  async function saveRename() {
    setRn((c) => ({ ...c, busy: true }))
    const res = await ds.rename(rn.name, rn.to, empRows, known)
    if (!res.ok) { setRn((c) => ({ ...c, busy: false, err: res.message })); return }
    setRn((c) => ({ ...c, open: false, busy: false }))
    toast(res.message)
  }
  async function confirmRemove() {
    setRm((c) => ({ ...c, busy: true }))
    const res = await ds.remove(rm.name, empRows)
    if (!res.ok) { setRm((c) => ({ ...c, busy: false, err: res.message })); return }
    setRm((c) => ({ ...c, open: false, busy: false }))
    toast(res.message)
  }
  const goBack = () => navigate({ pathname: ret, search: '?resume=1' })

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4" data-testid="departments">
      {canWrite ? <PageActions><Button size="sm" data-testid="dept-create" onClick={openCreate}><Plus />Create department</Button></PageActions> : null}

      {wantCreate && !isOwner ? (
        <div className="flex flex-wrap items-center justify-between gap-2" role="status" data-testid="dept-owners-only-box">
          <span data-testid="dept-owners-only">Only owners can create departments</span>
          {ret ? <Button size="sm" variant="outline" data-testid="dept-back" onClick={goBack}>Back</Button> : null}
        </div>
      ) : null}
      {!isOwner ? <div className="text-sm text-muted-foreground" role="status">Only owners can create, rename or remove departments. Managers can see this page.</div>
        : ret ? <div><Button size="sm" variant="outline" data-testid="dept-back" onClick={goBack}><ArrowLeft />Back to the job form</Button></div> : null}

      {empStatus === 'loading' || empStatus === 'idle' ? <Loading label="Loading departments" />
        : empStatus === 'denied' ? <NeedsRules title="This login cannot read the employee list" text="People counts come from the employee list, which the rules let owners and managers read." />
        : empStatus === 'error' ? <Banner tone="red">Could not load the people. Check your connection and try again. <Button size="sm" variant="outline" className="ml-auto" data-testid="dept-retry" onClick={() => void emp.load(true)}>Try again</Button></Banner>
        : (
          <>
            <Card className="gap-0 overflow-visible py-0">
              <div data-testid="dept-head" className="hidden h-9 grid-cols-[minmax(0,1fr)_minmax(0,2fr)_70px_minmax(0,1.1fr)] items-center gap-2.5 rounded-t-xl border-b bg-muted px-4 text-xs text-muted-foreground md:grid"><span>Department</span><span>Default shift</span><span className="text-right">People</span><span /></div>
              {rows.map((r) => {
                const lock = lockWhy(r)
                return (
                  <div key={r.name} data-dept={r.name} className="grid grid-cols-[1fr_auto] items-center gap-x-2.5 gap-y-1.5 border-b px-4 py-2.5 text-sm last:border-b-0 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_70px_minmax(0,1.1fr)]">
                    <div className="min-w-0 break-words"><b>{r.name}</b></div>
                    <div className="order-3 col-span-2 flex min-w-0 flex-wrap items-center gap-2 md:order-none md:col-span-1">
                      <span className="text-xs text-muted-foreground md:hidden">Default shift</span>
                      <NativeSelect aria-label="Default shift" data-shift className="max-w-full flex-1 text-ellipsis md:max-w-[300px] md:flex-none" title={whyOff({ ownerOnly: !isOwner, off: !canWrite }) || shiftTitle(r)} value={r.shift} disabled={!canWrite} onChange={(e) => void pick(r, e.target.value)}>
                        {!r.shift ? <option value="">Pick a shift</option> : null}
                        {SHIFT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.text}</option>)}
                        <option value="custom">{r.shift === 'custom' && r.custom ? D.shiftText('custom', r.custom) : 'Custom'}</option>
                      </NativeSelect>
                      {canWrite && r.shift === 'custom' ? <Button size="sm" variant="outline" data-edit-custom onClick={() => setCu({ open: true, name: r.name, start: r.custom?.start ?? '09:00', end: r.custom?.end ?? '17:00', lunch: String(r.custom?.lunchMinutes ?? 60), err: '', busy: false })}>Edit times</Button> : null}
                      {!r.shift ? <Pill tone="amber" data-no-shift>{D.NO_SHIFT}</Pill> : null}
                      {standingOf(r.name) ? <Pill tone="violet" data-standing title="An approved request with no end date. It acts as an open-ended request; the default shift above is not changed.">{standingOf(r.name)}</Pill> : null}
                    </div>
                    <div className="flex items-baseline justify-end gap-1.5 md:order-none"><span className="text-xs text-muted-foreground md:hidden">People</span><span data-people>{r.people}</span></div>
                    {canWrite ? (
                      <div className="order-4 col-span-2 flex flex-wrap items-center gap-1.5 md:order-none md:col-span-1 md:justify-end">
                        <Button size="sm" variant="outline" data-rename disabled={!!lock} title={lock || undefined} onClick={() => setRn({ open: true, name: r.name, to: r.name, err: '', busy: false })}>Rename</Button>
                        <Button size="sm" variant="outline" data-remove disabled={!!lock} title={lock || undefined} onClick={() => setRm({ open: true, name: r.name, err: '', busy: false })}>Remove</Button>
                        {lock ? <span className="text-xs text-muted-foreground md:hidden">{lock}</span> : null}
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </Card>
            <p className="m-0 text-xs text-muted-foreground">The default shift is used for people in the department who have no shift of their own. A department with no shift set follows the default shift from Policy. A department with people cannot be renamed or removed, because their records hold the department name.</p>
          </>
        )}

      {cr.open ? (
        <Dialog title="Create department" onClose={() => setCr((c) => ({ ...c, open: false }))} footer={<><Button variant="outline" onClick={() => setCr((c) => ({ ...c, open: false }))}>Cancel</Button><Button data-testid="dc-save" disabled={cr.busy} onClick={() => void saveCreate()}>Create</Button></>}>
          <div className="flex flex-col gap-3">
            <Field id="dc-name" label="Name*" error={cr.err} errorTestId="dc-err" hint="Up to 40 characters."><Input id="dc-name" maxLength={40} placeholder="For example, Embroidery" aria-invalid={!!cr.err} value={cr.name} onChange={(e) => setCr((c) => ({ ...c, name: e.target.value, err: '' }))} /></Field>
            <Field id="dc-shift" label="Default shift" hint="You can change this later on the Departments page.">
              <NativeSelect id="dc-shift" value={cr.shift} onChange={(e) => setCr((c) => ({ ...c, shift: e.target.value as D.ShiftChoice | '' }))}>
                <option value="">Pick a shift</option>{SHIFT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.text}</option>)}<option value="custom">Custom</option>
              </NativeSelect>
            </Field>
            {cr.shift === 'custom' ? <CustomTimes idp="dc" v={cr} set={(p) => setCr((c) => ({ ...c, ...p }))} /> : null}
          </div>
        </Dialog>
      ) : null}

      {cu.open ? (
        <Dialog title={`Custom shift: ${cu.name}`} onClose={() => setCu((c) => ({ ...c, open: false }))} footer={<><Button variant="outline" onClick={() => setCu((c) => ({ ...c, open: false }))}>Cancel</Button><Button data-testid="cu-save" disabled={cu.busy} onClick={() => void saveCustom()}>Save</Button></>}>
          <CustomTimes idp="cu" v={cu} set={(p) => setCu((c) => ({ ...c, ...p }))} />
          {cu.err ? <span role="alert" data-testid="cu-err" className="mt-2 block text-xs text-destructive">{cu.err}</span> : null}
        </Dialog>
      ) : null}

      {rn.open ? (
        <Dialog title={`Rename ${rn.name}`} onClose={() => setRn((c) => ({ ...c, open: false }))} footer={<><Button variant="outline" onClick={() => setRn((c) => ({ ...c, open: false }))}>Cancel</Button><Button data-testid="dr-save" disabled={rn.busy} onClick={() => void saveRename()}>Rename</Button></>}>
          <Field id="dr-name" label="New name*" error={rn.err} errorTestId="dr-err"><Input id="dr-name" maxLength={40} aria-invalid={!!rn.err} value={rn.to} onChange={(e) => setRn((c) => ({ ...c, to: e.target.value, err: '' }))} /></Field>
        </Dialog>
      ) : null}

      {rm.open ? (
        <Dialog title={`Remove ${rm.name}`} onClose={() => setRm((c) => ({ ...c, open: false }))} footer={<><Button variant="outline" onClick={() => setRm((c) => ({ ...c, open: false }))}>Cancel</Button><Button variant="destructive" data-testid="dr-confirm" disabled={rm.busy} onClick={() => void confirmRemove()}>Remove</Button></>}>
          <p className="m-0 text-sm">Remove {rm.name} from the department list? It has no people. Its default shift is removed with it.</p>
          {rm.err ? <span role="alert" data-testid="rm-err" className="mt-2 block text-xs text-destructive">{rm.err}</span> : null}
        </Dialog>
      ) : null}
    </div>
  )
}
