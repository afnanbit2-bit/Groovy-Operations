// Schedule interview (components/ScheduleDialog.vue). One dialog for the Candidates and Interviews screens (neither is rebuilt yet, so nothing mounts it today; it is tested on its own).
// Booking moves an Applied or Screening candidate on to Interview through the recruitment store's `schedule`.
import { useState } from 'react'
import * as R from '@hrm/logic/recruitment'
import { useRecruitmentStore } from '@hrm/stores/recruitment'
import { Button } from '@kit/components/ui/button'
import { Input } from '@kit/components/ui/input'
import { Dialog } from '~/ui/Dialog'
import { Empty } from '~/ui/Empty'
import { Field } from '~/ui/Field'
import { NativeSelect } from '~/ui/NativeSelect'
import { useLive } from '~/ui/hooks'
import { toast } from '~/ui/toast'

export function ScheduleDialog({ candId, onClose, onDone }: { candId?: string; onClose: () => void; onDone?: () => void }) {
  const rs = useLive(useRecruitmentStore, (s) => [s.cands, s.seniors, s.today, s.openings])
  const active = rs.cands.filter(R.isActive)
  const opTitle = (id: string) => rs.openingOf(id)?.desig || rs.openingOf(id)?.title || 'Opening'
  const [cand, setCand] = useState(candId && active.some((c) => c._id === candId) ? candId : active[0]?._id || '')
  const [round, setRound] = useState<string>(R.ROUNDS[0])
  const [mode, setMode] = useState<string>(R.MODES[0])
  const [who, setWho] = useState(rs.seniors[0] || '')
  const [date, setDate] = useState(R.addDays(rs.today, 1))
  const [time, setTime] = useState('11:00')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    const r = await rs.schedule({ applicant: cand, round, mode, interviewer: who, date, time })
    setBusy(false)
    if (r.ok) { toast(r.message); onDone?.() } else setErr(r.message)
  }
  return (
    <Dialog title="Schedule interview" onClose={onClose} footer={<><Button variant="outline" onClick={onClose}>Cancel</Button>{active.length ? <Button disabled={busy} data-testid="schedule-save" onClick={() => void save()}>Book interview</Button> : null}</>}>
      {!active.length ? <Empty title="No active candidates to interview.">Add a candidate in the Candidate book first.</Empty> : (
        <div className="grid gap-3 sm:grid-cols-2" data-testid="schedule-form">
          <Field id="sa-sc" label="Candidate" className="sm:col-span-2"><NativeSelect id="sa-sc" className="h-9" value={cand} onChange={(e) => setCand(e.target.value)}>{active.map((c) => <option key={c._id} value={c._id}>{c.fullName} ({opTitle(c.opening)})</option>)}</NativeSelect></Field>
          <Field id="sa-sr" label="Round"><NativeSelect id="sa-sr" className="h-9" value={round} onChange={(e) => setRound(e.target.value)}>{R.ROUNDS.map((x) => <option key={x}>{x}</option>)}</NativeSelect></Field>
          <Field id="sa-sm" label="Mode"><NativeSelect id="sa-sm" className="h-9" value={mode} onChange={(e) => setMode(e.target.value)}>{R.MODES.map((x) => <option key={x}>{x}</option>)}</NativeSelect></Field>
          <Field id="sa-sw" label="Interviewer" className="sm:col-span-2">
            {rs.seniors.length ? <NativeSelect id="sa-sw" className="h-9" value={who} onChange={(e) => setWho(e.target.value)}>{rs.seniors.map((x) => <option key={x}>{x}</option>)}</NativeSelect>
              : <Input id="sa-sw" type="text" maxLength={80} value={who} onChange={(e) => setWho(e.target.value)} />}
          </Field>
          <Field id="sa-sd" label="Date"><Input id="sa-sd" type="date" min={rs.today} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field id="sa-stm" label="Time"><Input id="sa-stm" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        </div>
      )}
      {err ? <div role="alert" data-testid="schedule-error" className="mt-2 text-sm text-destructive">{err}</div> : null}
    </Dialog>
  )
}
