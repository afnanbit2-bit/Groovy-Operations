import { useLayoutEffect, useRef, useState } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { Check, CloudOff, LoaderCircle, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useReducedMotion } from '@/lib/use-reduced-motion'
import type { SaveState } from '@/lib/use-save'
import { cn } from '@/lib/utils'

const TEXT = { saving: 'Saving', saved: 'Saved', failed: 'Retry', queued: 'Queued, not saved yet' }
const ICON = { idle: null, saving: LoaderCircle, saved: Check, failed: RotateCcw, queued: CloudOff }

/** `error` is shown under the button; pass '' when the screen already shows the reason itself.
 *  One save button for the whole app. `state` comes from useSave (or from a screen that already knows it): give it "saved" only when the server has confirmed. */
export function SaveButton({ state, children, error, text = TEXT, onClick, className, disabled, ...props }: Omit<ComponentProps<typeof Button>, 'children' | 'onClick'> & {
  state: SaveState; children: ReactNode; error?: string; text?: typeof TEXT; onClick: () => void
}) {
  const reduced = useReducedMotion()
  const box = useRef<HTMLSpanElement>(null)
  const [width, setWidth] = useState<number>()
  const waiting = state === 'saving' || state === 'queued'
  const Icon = ICON[state]
  const label = state === 'idle' ? children : text[state]
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const read = () => setWidth(el.offsetWidth)
    read()
    if (typeof ResizeObserver === 'undefined') return
    const o = new ResizeObserver(read)
    o.observe(el)
    return () => o.disconnect()
  }, [])
  return (
    <span data-slot="save" data-state={state} className="inline-flex max-w-full flex-col items-start gap-1">
      <Button type="button" {...props} disabled={disabled && state !== 'saved'} aria-disabled={waiting || undefined} aria-busy={waiting || undefined} onClick={() => { if (!waiting && state !== 'saved') onClick() }}
        className={cn('h-[40px] px-4 pointer-coarse:h-[48px]', waiting && 'cursor-progress', className)}>
        <span className="flex overflow-x-clip" style={{ width, transition: reduced ? 'none' : 'width 260ms cubic-bezier(.22,1,.36,1)' }}>
          <span ref={box} className="inline-flex shrink-0">
            <span key={state} data-slot="save-label" className={cn('inline-flex items-center gap-1.5 animate-in fade-in-0 duration-[180ms]', !reduced && 'slide-in-from-bottom-1')}>
              {Icon ? <Icon aria-hidden className={state === 'saving' && !reduced ? 'animate-spin' : ''} /> : null}{label}
            </span>
          </span>
        </span>
      </Button>
      <span aria-live="polite" className={state === 'failed' && error !== '' ? 'text-sm font-medium [overflow-wrap:anywhere] text-destructive-soft-foreground' : 'sr-only'}>{state === 'failed' ? error || 'It was not saved.' : state === 'idle' ? '' : text[state]}</span>
    </span>
  )
}
