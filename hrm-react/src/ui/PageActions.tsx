// The portal's PageActions: header buttons are drawn into the shell's #page-actions slot on desktop, inline on a phone (where the slot is hidden).
import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export function PageActions({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HTMLElement | null>(null)
  useEffect(() => { setTarget(document.getElementById('page-actions')) }, [])
  const phone = typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(max-width: 760px)').matches
  return target && !phone ? createPortal(children, target) : <div className="flex flex-wrap items-center gap-2">{children}</div>
}
