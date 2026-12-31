import { useSyncExternalStore } from 'react'

const media = (q: string) => (typeof matchMedia === 'function' ? matchMedia(q) : null)
function useMedia(q: string) {
  return useSyncExternalStore(
    cb => { const m = media(q); m?.addEventListener('change', cb); return () => m?.removeEventListener('change', cb) },
    () => !!media(q)?.matches,
    () => false,
  )
}
export const useReducedMotion = () => useMedia('(prefers-reduced-motion: reduce)')
/** A finger is the main pointer: phones and tablets. A laptop with a touch screen still counts as a desk. */
export const useCoarsePointer = () => useMedia('(pointer: coarse)')
