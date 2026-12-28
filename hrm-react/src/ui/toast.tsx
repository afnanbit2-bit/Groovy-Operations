// One toast at a time (composables.ts useToast / toastText). Module-level so a screen calls toast('text') and the shell's <Toaster/> shows it for 2.2 s.
import { useSyncExternalStore } from 'react'

let text = ''
let timer: ReturnType<typeof setTimeout> | undefined
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

export function toast(msg: string) {
  text = msg
  emit()
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => { text = ''; emit() }, 2200)
}
export const toastText = () => text

export function Toaster() {
  const t = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => text, () => text)
  return <div aria-live="polite" role="status" data-testid="toast" className={t ? 'fixed bottom-4 left-1/2 z-[60] max-w-[min(32rem,92vw)] -translate-x-1/2 rounded-lg bg-foreground px-3 py-2 text-sm text-background shadow-lg' : 'sr-only'}>{t}</div>
}
