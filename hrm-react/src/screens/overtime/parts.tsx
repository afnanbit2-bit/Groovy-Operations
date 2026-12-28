// The overtime time ruler (components/OtRuler.vue) and one overtime day (components/OtDayRow.vue), ported 1:1.
// Ruler: starts at the shift end; the first threshold minutes are hatched (unpaid); the computed minutes are tinted; the approved ones are filled; a tick marks the punch-out.
// On a waiting day it is a slider: click or drag, or Left / Right (a step each), Home / End. The maths (snap to the step, never above what the day computed) is logic/overtime.ts.
import { useRef } from 'react'
import * as O from '@hrm/logic/overtime'
import * as S from '@hrm/logic/shifts'
import { fmtTime12 } from '@hrm/logic/format'
import { whyOff } from '@hrm/data/offReasons'
import { Button } from '@kit/components/ui/button'
import { cn } from '@kit/lib/utils'

export function OtRuler({ item, geo, minutes, editable, label, onMinutes }: { item: O.DayItem; geo: O.RulerGeo; minutes: number; editable: boolean; label: string; onMinutes: (v: number) => void }) {
  const el = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const fromPointer = (ev: React.PointerEvent) => {
    const r = el.current!.getBoundingClientRect()
    onMinutes(O.snapMinutes((ev.clientX - r.left) / (r.width || 1), geo, item.computed))
  }
  const onKey = (ev: React.KeyboardEvent) => {
    if (!editable) return
    const k = ev.key
    let v: number | null = null
    if (k === 'ArrowRight' || k === 'ArrowUp') v = O.nudgeMinutes(minutes, 1, geo, item.computed)
    else if (k === 'ArrowLeft' || k === 'ArrowDown') v = O.nudgeMinutes(minutes, -1, geo, item.computed)
    else if (k === 'Home') v = 0
    else if (k === 'End') v = item.computed
    if (v === null) return
    ev.preventDefault()
    onMinutes(v)
  }
  const pctOf = (m: number) => (m / geo.span) * 100 + '%'
  const decided = item.state === 'approved'
  return (
    <div
      ref={el}
      data-testid="ot-ruler"
      className={cn('relative h-9 min-w-0 select-none touch-none rounded-md py-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50', editable ? 'cursor-pointer' : 'cursor-default')}
      role={editable ? 'slider' : 'img'}
      tabIndex={editable ? 0 : undefined}
      aria-label={editable ? 'Approved minutes for ' + label : label + ': ' + S.otHM(decided ? item.minutes : item.computed) + (decided ? ' approved' : '')}
      aria-valuemin={editable ? 0 : undefined}
      aria-valuemax={editable ? item.computed : undefined}
      aria-valuenow={editable ? minutes : undefined}
      aria-valuetext={editable ? S.otHM(minutes) + ' of ' + S.otHM(item.computed) : undefined}
      onPointerDown={(ev) => { if (!editable) return; dragging.current = true; el.current?.setPointerCapture?.(ev.pointerId); fromPointer(ev) }}
      onPointerMove={(ev) => { if (dragging.current) fromPointer(ev) }}
      onPointerUp={(ev) => { dragging.current = false; el.current?.releasePointerCapture?.(ev.pointerId) }}
      onPointerCancel={(ev) => { dragging.current = false; el.current?.releasePointerCapture?.(ev.pointerId) }}
      onKeyDown={onKey}
    >
      <div className="relative h-full overflow-hidden rounded bg-muted">
        {geo.hatch ? <div className="absolute inset-y-0 left-0" style={{ width: pctOf(geo.hatch), background: 'repeating-linear-gradient(135deg, var(--border) 0 4px, transparent 4px 8px)' }} /> : null}
        <div className="absolute inset-y-0 bg-warning-soft" style={{ left: pctOf(geo.hatch), width: pctOf(item.computed) }} />
        {item.state !== 'rejected' ? <div className={cn('absolute inset-y-0', decided ? 'bg-success' : 'bg-warning')} data-ap={item.state} style={{ left: pctOf(geo.hatch), width: pctOf(editable ? minutes : item.minutes) }} /> : null}
      </div>
      <div className="absolute inset-y-1 w-0.5 bg-foreground" style={{ left: 'calc(' + geo.outPct + '% - 1px)' }} title={'Punched out ' + fmtTime12(item.x.last)} />
    </div>
  )
}

export function OtDayRow({ item, geo, minutes, selected, canApprove, writeOff, mult, dayLabel, onMinutes, onSelect, onApprove, onReject, onHist }: {
  item: O.DayItem; geo: O.RulerGeo; minutes: number; selected: boolean; canApprove: boolean; writeOff?: boolean; mult: number; dayLabel: string
  onMinutes: (v: number) => void; onSelect: (v: boolean) => void; onApprove: () => void; onReject: () => void; onHist?: () => void
}) {
  const waiting = item.state === 'pending'
  const editable = waiting && canApprove && !item.locked
  const act = canApprove ? O.historyAct(item) : null
  const kind = O.KIND_TEXT[item.x.k]
  return (
    <div data-day={item.key} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 border-t px-3 py-2.5 text-sm first:border-t-0 md:grid-cols-[auto_9rem_minmax(8rem,1fr)_9rem_auto]">
      <input type="checkbox" className="size-4" aria-label={'Select ' + dayLabel} checked={selected} disabled={!editable} onChange={(e) => onSelect(e.target.checked)} />
      <div className="flex min-w-0 flex-col"><b>{dayLabel}</b><small className="text-xs text-muted-foreground">out {fmtTime12(item.x.last)}{kind ? ' · ' + kind : ''}</small></div>
      <div className="col-span-2 md:col-span-1"><OtRuler item={item} geo={geo} minutes={minutes} editable={editable} label={dayLabel} onMinutes={onMinutes} /></div>
      <div className="flex flex-col">
        {waiting ? (
          <>
            <b>{S.otHM(minutes)} <span className="font-normal text-muted-foreground">of {S.otHM(item.computed)}</span></b>
            <small className="flex items-center gap-2 text-xs text-muted-foreground">
              <span data-testid="ot-day-pkr">{O.rs(O.dayPkr(item, minutes, mult))}</span>
              {editable ? (
                <span className="flex gap-1">
                  <Button size="icon-sm" variant="outline" aria-label="15 minutes less" disabled={minutes <= 0} onClick={() => onMinutes(O.nudgeMinutes(minutes, -1, geo, item.computed))}>&minus;</Button>
                  <Button size="icon-sm" variant="outline" aria-label="15 minutes more" disabled={minutes >= item.computed} onClick={() => onMinutes(O.nudgeMinutes(minutes, 1, geo, item.computed))}>+</Button>
                </span>
              ) : null}
            </small>
          </>
        ) : (
          <>
            <OtState state={item.state}>{item.state === 'approved' ? 'Approved ' + S.otHM(item.minutes) : 'Rejected'}</OtState>
            <small className="text-xs text-muted-foreground">{item.state === 'approved' ? O.rs(O.dayPkr(item, item.minutes, mult)) : 'Not paid'}{item.ap ? ' · by ' + (item.ap.byName || item.ap.by) : ''}</small>
          </>
        )}
      </div>
      <div className="col-span-2 flex flex-wrap items-center gap-1.5 md:col-span-1 md:justify-end">
        {item.locked ? <span data-testid="ot-locked" className="text-xs text-muted-foreground">Locked, pay run closed</span>
          : waiting && canApprove ? (
            <>
              <Button size="sm" data-ap={item.key} disabled={minutes <= 0} title={whyOff({ off: writeOff })} onClick={onApprove}>Approve</Button>
              <Button size="sm" variant="outline" data-rj={item.key} title={whyOff({ off: writeOff })} onClick={onReject}>Reject</Button>
            </>
          ) : act ? <Button size="sm" variant="outline" data-undo={item.key} title={whyOff({ off: writeOff })} onClick={onHist}>{act.label}</Button> : null}
      </div>
    </div>
  )
}

export function OtState({ state, children }: { state: string; children: React.ReactNode }) {
  return <span data-st={state} className={cn('inline-flex w-fit items-center rounded-full px-2 py-0.5 text-xs font-medium', state === 'approved' ? 'bg-success-soft text-success-soft-foreground' : state === 'rejected' ? 'bg-muted text-muted-foreground' : 'bg-warning-soft text-warning-soft-foreground')}>{children}</span>
}
