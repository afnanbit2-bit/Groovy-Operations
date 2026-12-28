// Modal or right-hand drawer (Dialog.vue): scrim, header with a close button, body, optional footer. Esc (focus not in a type-ahead) and a click on the scrim close it.
// Focus moves into the dialog and returns to what had it. Portals into the kit host so the Studio tokens apply.
import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { Button } from '@kit/components/ui/button'
import { useKitContainer } from '@kit/lib/container'
import { cn } from '@kit/lib/utils'

export function Dialog({ title, drawer, onClose, footer, children }: { title: string; drawer?: boolean; onClose: () => void; footer?: ReactNode; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  const host = useKitContainer() ?? document.body
  useEffect(() => {
    const prev = document.activeElement
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // A type-ahead (role=combobox) owns Escape; the dialog closes by its own button, or Escape anywhere else in it.
      if ((e.target as HTMLElement | null)?.getAttribute?.('role') === 'combobox') return
      e.stopPropagation()
      close.current()
    }
    document.addEventListener('keydown', onKey, true)
    root.current?.querySelector<HTMLElement>('input:not([disabled]),select:not([disabled]),textarea:not([disabled]),button:not([data-close]):not([disabled])')?.focus()
    return () => {
      document.removeEventListener('keydown', onKey, true)
      if (prev instanceof HTMLElement) prev.focus()
    }
  }, [])
  return createPortal(
    <div className={cn('fixed inset-0 z-50 flex bg-foreground/40', drawer ? 'justify-end' : 'items-center justify-center p-3')} data-testid="dialog-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={root} role="dialog" aria-modal="true" aria-label={title} data-testid="dialog" className={cn('flex max-h-full flex-col overflow-hidden border bg-card text-card-foreground shadow-lg', drawer ? 'h-full w-[min(24rem,100vw)] rounded-none' : 'w-[min(32rem,100%)] rounded-xl')}>
        <div className="flex items-center justify-between gap-2 border-b px-4 py-3"><b className="text-sm">{title}</b><Button variant="ghost" size="icon-sm" data-close aria-label="Close" onClick={onClose}><X /></Button></div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>
        {footer ? <div className="flex flex-wrap justify-end gap-2 border-t px-4 py-3">{footer}</div> : null}
      </div>
    </div>,
    host,
  )
}
