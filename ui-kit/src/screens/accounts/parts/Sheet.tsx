import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'

// A window over the page: a panel from the right on a computer, from the bottom on a phone. Drawn inside the kit host (never on document.body),
// so the scoped Studio tokens apply. Escape and the back area close it. The kit has no dialog part yet; this stands in until the shell adds one.
export function Sheet({ title, onClose, children, footer, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    ref.current?.focus()
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-[600] flex items-end justify-center md:items-stretch md:justify-end" role="presentation">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} aria-hidden />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        className={`bg-background text-foreground relative flex max-h-[92vh] w-full flex-col rounded-t-xl shadow-xl outline-none md:max-h-none md:rounded-none ${wide ? 'md:w-[640px]' : 'md:w-[480px]'}`}
      >
        <div className="border-border flex items-center justify-between border-b px-4 py-3">
          <h2 className="text-base font-semibold">{title}</h2>
          <Button variant="ghost" size="icon" className="size-11 md:size-8" onClick={onClose} aria-label="Close"><X /></Button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-4">{children}</div>
        {footer ? <div className="border-border flex flex-wrap justify-end gap-2 border-t px-4 py-3 pb-6">{footer}</div> : null}
      </div>
    </div>
  )
}
