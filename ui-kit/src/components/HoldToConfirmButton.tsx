import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useReducedMotion } from '@/lib/use-reduced-motion'
import { distance } from '@/lib/files'
import { cn } from '@/lib/utils'

const HOLD_MS = 1000, BACK_MS = 180, SLIP_PX = 8, ARMED_MS = 4000, DOUBLE_MS = 300
const TEXT = { hint: 'Hold for one second', twice: "Can't hold? Press twice", again: 'Press again to confirm', done: 'Confirmed' }

/** For an action that cannot be undone. Put it inside an AlertDialog; `subject` is the PO number or the amount and stands beside the button.
 *  Something that can be put back gets a plain button instead. onConfirm runs once, after a full hold or the second press of "Press twice". */
export function HoldToConfirmButton({ children, subject, onConfirm, disabled, text = TEXT, className }: {
  children: ReactNode; subject?: ReactNode; onConfirm: () => void; disabled?: boolean; text?: typeof TEXT; className?: string
}) {
  const [state, setState] = useState<'idle' | 'holding' | 'done'>('idle')
  const [armed, setArmed] = useState(false)
  const reduced = useReducedMotion()
  const hint = useId()
  const btn = useRef<HTMLButtonElement>(null)
  const hold = useRef<ReturnType<typeof setTimeout>>(undefined)
  const arm = useRef<ReturnType<typeof setTimeout>>(undefined)
  const armedAt = useRef(0)
  const pressed = useRef(false)   // the click that follows a real press is not a click of its own
  const finished = useRef(false)

  const cancel = useCallback(() => { clearTimeout(hold.current); if (!finished.current) setState('idle') }, [])
  const finish = () => {
    if (finished.current || disabled) return
    finished.current = true
    clearTimeout(hold.current); clearTimeout(arm.current)
    setArmed(false); setState('done')
    onConfirm()
  }
  const start = () => {
    if (disabled || finished.current) return
    clearTimeout(hold.current)
    setState('holding')
    hold.current = setTimeout(finish, HOLD_MS)
  }
  const twice = () => {
    if (disabled || finished.current) return
    if (armed) { if (Date.now() - armedAt.current >= DOUBLE_MS) finish(); return }   // a nervous double click is one press
    armedAt.current = Date.now()
    setArmed(true)
    clearTimeout(arm.current)
    arm.current = setTimeout(() => setArmed(false), ARMED_MS)
  }
  useEffect(() => { if (disabled) { cancel(); clearTimeout(arm.current); setArmed(false) } }, [disabled, cancel])
  useEffect(() => {
    addEventListener('blur', cancel)
    return () => { removeEventListener('blur', cancel); clearTimeout(hold.current); clearTimeout(arm.current) }
  }, [cancel])

  const key = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    if (!e.repeat) start()
  }
  const down = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || !e.isPrimary) return
    pressed.current = true
    e.currentTarget.setPointerCapture(e.pointerId)   // so a move off the button is still heard
    start()
  }
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    if (state === 'holding' && distance(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect()) > SLIP_PX) cancel()
  }
  const full = state !== 'idle'
  const face = state === 'done' ? <><Check aria-hidden />{text.done}</> : children
  const FACE = 'absolute inset-0 flex items-center justify-center gap-1.5 px-4'
  return (
    <div data-slot="hold-to-confirm" data-state={state} className={cn('flex flex-col gap-1', className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {subject ? <span data-slot="hold-subject" className="min-w-0 text-base font-semibold [overflow-wrap:anywhere]">{subject}</span> : null}
        <button ref={btn} type="button" disabled={disabled || state === 'done'} aria-busy={state === 'holding'} aria-describedby={hint}
          onPointerDown={down} onPointerMove={move} onPointerUp={() => { cancel(); setTimeout(() => { pressed.current = false }, 60) }} onPointerCancel={cancel} onLostPointerCapture={cancel} onBlur={cancel}
          onKeyDown={key} onKeyUp={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cancel() } }}
          onClick={() => { if (!pressed.current) twice() }}   // a screen reader sends a click alone: that is the first of two presses
          onContextMenu={e => e.preventDefault()}
          className="relative min-h-[40px] flex-1 touch-none overflow-hidden rounded-lg border border-destructive bg-card px-4 text-sm font-semibold text-destructive-soft-foreground outline-none select-none [-webkit-touch-callout:none] focus-visible:ring-3 focus-visible:ring-ring disabled:cursor-not-allowed data-[off=true]:opacity-50 pointer-coarse:min-h-[48px] [&_svg]:size-4"
          data-off={!!disabled && state !== 'done'}>
          <span className="invisible flex items-center justify-center gap-1.5">{children}</span>
          <span aria-hidden={full} className={FACE}>{face}</span>
          <span aria-hidden data-slot="hold-fill" className={cn(FACE, 'bg-destructive text-destructive-foreground [--off:inset(0_100%_0_0)] rtl:[--off:inset(0_0_0_100%)]')}
            style={{ clipPath: full ? 'inset(0 0 0 0)' : 'var(--off)', transition: reduced ? 'none' : state === 'holding' ? `clip-path ${HOLD_MS}ms linear` : state === 'done' ? 'none' : `clip-path ${BACK_MS}ms ease-out` }}>{face}</span>
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 text-sm text-muted-foreground">
        <span id={hint}>{text.hint}</span>
        <Button type="button" variant="link" data-slot="hold-twice" data-armed={armed} disabled={disabled || state === 'done'} className={cn('h-10 px-0', armed && 'font-semibold text-destructive-soft-foreground underline')}
          onKeyDown={e => { if (e.repeat) e.preventDefault() }} onClick={twice}>{armed ? text.again : text.twice}</Button>
      </div>
      <span aria-live="polite" className="sr-only">{state === 'done' ? text.done : armed ? text.again : ''}</span>
    </div>
  )
}
