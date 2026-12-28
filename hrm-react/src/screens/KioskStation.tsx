// The kiosk station (views/KioskStation.vue): the touch screen a worker uses at the gate, on a supervisor's signed-in session. The worker types their 4 digit machine ID, confirms their
// name, and either checks a leave balance (read only) or logs one request. Same flag and rules as Kiosk Requests: the request is written to kiosk_requests with via = 'kiosk'.
// A worker who walks away must not leave their name, balance or half-typed request on the screen: 25 seconds without a touch goes back to the home step.
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { KIOSK_DENY, KIOSK_IDLE_MS, KIOSK_LEAVE_TYPES, kioskAllowed, kioskRef, kioskSlipMonths, lookupByMachineId, mid4, stationDetails } from '@hrm/logic/kiosk'
import { dayText, todayKarachi } from '@hrm/logic/leave'
import { useKioskStore, type Worker } from '@hrm/stores/kiosk'
import { useLeaveStore } from '@hrm/stores/leave'
import { useMeStore } from '@hrm/stores/me'
import { findItem, itemAllowed } from '@hrm/nav'
import { Button } from '@kit/components/ui/button'
import { Input } from '@kit/components/ui/input'
import { cn } from '@kit/lib/utils'
import { useVue } from '~/bridge'
import { session } from '~/shell/session'
import { NeedsRules } from '~/ui/Empty'
import { Loading } from '~/ui/Loading'
import { NativeSelect } from '~/ui/NativeSelect'
import { useFeature } from '~/ui/hooks'
import { useAll } from '~/ui/live'
import { PAvatar } from '~/ui/people'

type Act = 'bal' | 'leave' | 'adv' | 'fix' | 'slip'
type Step = 'home' | 'id' | 'who' | 'detail' | 'done'
const ACTS: Array<{ k: Act; label: string }> = [{ k: 'bal', label: 'Check my leave balance' }, { k: 'leave', label: 'Ask for leave' }, { k: 'adv', label: 'Ask for an advance' }, { k: 'fix', label: 'Fix my attendance' }, { k: 'slip', label: 'Salary slip copy' }]
interface S { step: Step; act: Act | ''; id: string; who: Worker | null; v: Record<string, string>; ref: string; bad: string; err: string }
const INIT: S = { step: 'home', act: '', id: '', who: null, v: {}, ref: '', bad: '', err: '' }
const big = 'min-h-14 rounded-xl px-5 text-lg font-semibold'

export function KioskStation() {
  const k = useAll(useKioskStore)
  const lv = useAll(useLeaveStore)
  const me = useAll(useMeStore)
  const role = useVue(session.role)
  const on = useFeature('kiosk')
  const navigate = useNavigate()
  const allowed = kioskAllowed(role, me.grade)
  const it = findItem('kiosk-requests')
  // The station is a shared touch screen: the way back to the list of everyone's requests shows only to a role that may open Kiosk Requests (the same gate as the nav and router).
  const canOpenRequests = !!it && itemAllowed(it, role, me.grade)
  const [s, setS] = useState<S>(INIT)
  const [busy, setBusy] = useState(false)
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null)
  const step = useRef<Step>('home'); step.current = s.step
  const reset = () => setS(INIT)
  const patch = (p: Partial<S>) => setS((x) => ({ ...x, ...p }))
  const label = ACTS.find((a) => a.k === s.act)?.label || ''
  const bal = s.who ? lv.balanceFor(s.who.id) : null

  useEffect(() => { void (async () => { await me.load(); if (on && kioskAllowed(role, me.grade)) { await k.loadWorkers(); void lv.load(true) } })() }, [on, role]) // eslint-disable-line react-hooks/exhaustive-deps
  const touched = () => {
    if (idle.current) clearTimeout(idle.current)
    idle.current = step.current === 'home' ? null : setTimeout(() => { reset(); idle.current = null }, KIOSK_IDLE_MS)
  }
  useEffect(() => { touched() }, [s.step]) // eslint-disable-line react-hooks/exhaustive-deps; a step change (also the first touch on the home step) starts the clock
  useEffect(() => () => { if (idle.current) clearTimeout(idle.current) }, [])

  function key(c: string) { setS((x) => ({ ...x, bad: '', id: c === 'clr' ? '' : c === 'del' ? x.id.slice(0, -1) : x.id.length < 4 ? x.id + c : x.id })) }
  function nextId() {
    const r = lookupByMachineId(k.workers, s.id)
    if (!r) return patch({ bad: 'This ID is not on the list. Check the number or ask your supervisor.' })
    if ('error' in r) return patch({ bad: r.error })
    patch({ who: r.worker, step: 'who' })
  }
  const yes = () => patch({ step: s.act === 'bal' ? 'done' : 'detail' })
  async function finish() {
    patch({ err: '' })
    const d = stationDetails(s.act as Exclude<Act, 'bal'>, s.v)
    setBusy(true)
    const r = await k.create({ worker: s.who, type: d.type, sentTo: d.sentTo, values: d.values, confirmedInPerson: true, via: 'kiosk' })
    setBusy(false)
    if (r.ok && r.id) patch({ ref: kioskRef(r.id), step: 'done' }); else patch({ err: r.message })
  }
  const setV = (n: string, v: string) => setS((x) => ({ ...x, v: { ...x.v, [n]: v } }))

  if (me.status === 'idle' || me.status === 'loading') return <div className="mx-auto max-w-3xl"><Loading label="Loading" /></div>
  if (!allowed) return <div className="mx-auto max-w-3xl"><NeedsRules title="Not for your role" text={KIOSK_DENY} /></div>
  if (!on) return <div className="mx-auto max-w-3xl"><NeedsRules title="Kiosk requests are not switched on yet" text="The station saves into kiosk_requests, whose rules still have to be published." flag="VITE_KIOSK_REQUESTS" /></div>
  const Lab = ({ id, children }: { id: string; children: React.ReactNode }) => <label htmlFor={id} className="mt-2 block text-base font-medium">{children}</label>
  const Card = ({ children }: { children: React.ReactNode }) => <div className="flex flex-col gap-2 rounded-2xl border bg-card p-4 sm:p-6">{children}</div>
  const Err = ({ t, id }: { t: string; id: string }) => <div role="alert" data-testid={id} className="min-h-5 text-base text-destructive">{t}</div>
  return (
    <div className="mx-auto w-full max-w-3xl" data-testid="kiosk-station" onPointerDown={touched} onKeyDown={touched} onInput={touched}>
      <div className="flex flex-col gap-4">
        {s.step === 'home' ? (
          <>
            <div><h2 className="m-0 text-2xl font-bold">What do you need today?</h2><p className="m-0 text-base text-muted-foreground">Touch one button.</p></div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{ACTS.map((a) => <Button key={a.k} variant="outline" className="min-h-20 whitespace-normal rounded-2xl text-lg font-semibold" data-act={a.k} onClick={() => patch({ act: a.k, step: 'id' })}>{a.label}</Button>)}</div>
            {canOpenRequests ? <div><Button variant="outline" className={big} data-testid="station-back" onClick={() => navigate('/kiosk-requests')}>Back to Kiosk Requests</Button></div> : null}
          </>
        ) : s.step === 'id' ? (
          <>
            <div><h2 className="m-0 text-2xl font-bold">{label}</h2><p className="m-0 text-base text-muted-foreground">Type your 4 digit machine ID.</p></div>
            <Card>
              <Lab id="kr-sid">Machine ID</Lab>
              <Input id="kr-sid" className="h-16 text-center font-mono text-4xl tracking-[0.3em]" inputMode="numeric" autoComplete="off" maxLength={4} value={s.id} placeholder="0000" readOnly />
              <div className="grid grid-cols-3 gap-2">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <Button key={d} variant="outline" className="h-16 text-2xl" onClick={() => key(d)}>{d}</Button>)}
                <Button variant="secondary" className="h-16 text-lg" onClick={() => key('clr')}>Clear</Button><Button variant="outline" className="h-16 text-2xl" onClick={() => key('0')}>0</Button><Button variant="secondary" className="h-16 text-lg" onClick={() => key('del')}>Back</Button>
              </div>
              <Err t={s.bad} id="station-bad" />
              <div><Button className={big} disabled={s.id.length !== 4} data-testid="station-next" onClick={nextId}>Next</Button></div>
            </Card>
          </>
        ) : s.step === 'who' && s.who ? (
          <>
            <h2 className="m-0 text-2xl font-bold">Is this you?</h2>
            <Card>
              <div className="flex items-center gap-4"><PAvatar name={s.who.name} size={64} /><div><div className="text-2xl font-bold">{s.who.name}</div><div className="text-lg text-muted-foreground">{s.who.department}, ID {mid4(s.who.machineId)}</div></div></div>
              <div className="flex flex-wrap gap-3"><Button className={big} data-testid="station-yes" onClick={yes}>Yes, this is me</Button><Button variant="outline" className={big} onClick={() => patch({ step: 'id', id: '' })}>No, go back</Button></div>
            </Card>
          </>
        ) : s.step === 'detail' && s.who ? (
          <>
            <div><h2 className="m-0 text-2xl font-bold">{label}</h2><p className="m-0 text-base text-muted-foreground">{s.who.name}, ID {mid4(s.who.machineId)}</p></div>
            <Card>
              {s.act === 'leave' ? (
                <>
                  <Lab id="sk-from">First day</Lab><Input id="sk-from" className="h-12 text-lg" type="date" value={s.v.from || ''} onChange={(e) => setV('from', e.target.value)} />
                  <Lab id="sk-to">Last day</Lab><Input id="sk-to" className="h-12 text-lg" type="date" value={s.v.to || ''} onChange={(e) => setV('to', e.target.value)} />
                  <Lab id="sk-lt">Kind of leave</Lab><NativeSelect id="sk-lt" className="h-12 text-lg" data-testid="station-ltype" value={s.v.ltype || ''} onChange={(e) => setV('ltype', e.target.value)}><option value="">Pick one</option>{KIOSK_LEAVE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</NativeSelect>
                  <Lab id="sk-why">Why</Lab><Input id="sk-why" className="h-12 text-lg" type="text" maxLength={300} value={s.v.why || ''} onChange={(e) => setV('why', e.target.value)} />
                </>
              ) : s.act === 'adv' ? <><Lab id="sk-amt">How much (PKR)</Lab><Input id="sk-amt" className="h-12 text-lg" inputMode="numeric" value={s.v.amt || ''} onChange={(e) => setV('amt', e.target.value)} /></>
                : s.act === 'fix' ? (
                  <>
                    <Lab id="sk-day">Which day</Lab><Input id="sk-day" className="h-12 text-lg" type="date" value={s.v.day || ''} onChange={(e) => setV('day', e.target.value)} />
                    <Lab id="sk-what">What went wrong</Lab><Input id="sk-what" className="h-12 text-lg" type="text" maxLength={300} value={s.v.what || ''} onChange={(e) => setV('what', e.target.value)} />
                  </>
                ) : <><Lab id="sk-mon">Which month</Lab><NativeSelect id="sk-mon" className="h-12 text-lg" value={s.v.mon || ''} onChange={(e) => setV('mon', e.target.value)}><option value="">Pick one</option>{kioskSlipMonths(todayKarachi()).map((m) => <option key={m}>{m}</option>)}</NativeSelect></>}
              <Err t={s.err} id="station-err" />
              <div><Button className={big} disabled={busy} data-testid="station-send" onClick={() => void finish()}>Send</Button></div>
            </Card>
          </>
        ) : s.step === 'done' && s.who ? (
          s.act === 'bal' ? (
            <>
              <div><h2 className="m-0 text-2xl font-bold">Your leave balance</h2><p className="m-0 text-base text-muted-foreground">{s.who.name}, ID {mid4(s.who.machineId)}.</p></div>
              <Card>
                {lv.state === 'on' && bal ? (
                  <div className="grid grid-cols-3 gap-3 text-center">
                    {lv.annualHeld(s.who.id) ? <div className="flex flex-col"><b className="text-4xl">-</b><span>Annual from {dayText(lv.annualFrom(s.who.id))}</span></div> : <div className="flex flex-col"><b className="text-4xl">{bal.annual.remaining ?? '-'}</b><span>Annual days</span></div>}
                    <div className="flex flex-col"><b className="text-4xl">{bal.casual.remaining ?? '-'}</b><span>Casual days</span></div>
                    <div className="flex flex-col"><b className="text-4xl">{bal.sick.remaining ?? '-'}</b><span>Sick days</span></div>
                  </div>
                ) : <p className="m-0 text-base text-muted-foreground">Leave is not switched on yet, so there is no balance to show.</p>}
                <div><Button className={big} onClick={reset}>Done</Button></div>
              </Card>
            </>
          ) : (
            <div className="flex flex-col items-center gap-3 rounded-2xl border bg-card p-6 text-center">
              <h2 className="m-0 text-2xl font-bold">Request sent</h2>
              <div className="rounded-lg bg-success-soft px-4 py-2 font-mono text-3xl font-bold text-success-soft-foreground" data-testid="station-ref">{s.ref}</div>
              <p className="m-0 text-base">Your supervisor will confirm this.</p>
              <p className="m-0 text-sm text-muted-foreground">Ask your supervisor about it. The screen will not tell you when it is done.</p>
              <Button className={cn(big, 'w-full')} onClick={reset}>Done</Button>
            </div>
          )
        ) : null}
        {s.step !== 'home' && s.step !== 'done' ? <div><Button variant="outline" className={big} onClick={reset}>Start over</Button></div> : null}
      </div>
    </div>
  )
}
