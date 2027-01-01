import { useCallback, useEffect, useRef, useState } from 'react'

export type SaveState = 'idle' | 'saving' | 'saved' | 'failed' | 'queued'

/** Runs a save and says honestly where it is. `save` must return a promise that settles only when the SERVER has answered (a Firestore write does that).
 *  Saved = that promise resolved, and nothing else. While it waits and the device is offline it is Queued. */
export function useSave(save: () => Promise<unknown>, savedMs = 2000) {
  const [state, setState] = useState<SaveState>('idle')
  const [error, setError] = useState('')
  const running = useRef(false)
  const alive = useRef(true)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => {
    alive.current = true
    const net = () => { if (running.current) setState(navigator.onLine === false ? 'queued' : 'saving') }
    addEventListener('online', net); addEventListener('offline', net)
    return () => { alive.current = false; clearTimeout(timer.current); removeEventListener('online', net); removeEventListener('offline', net) }
  }, [])
  const run = useCallback(async () => {
    if (running.current) return
    running.current = true
    clearTimeout(timer.current)
    setError('')
    setState(navigator.onLine === false ? 'queued' : 'saving')
    try {
      await save()
      running.current = false
      if (!alive.current) return
      setState('saved')
      timer.current = setTimeout(() => setState('idle'), savedMs)
    } catch (e) {
      running.current = false
      if (!alive.current) return
      setError(e instanceof Error && e.message ? e.message : String(e || ''))
      setState('failed')
    }
  }, [save, savedMs])
  return { state, error, run }
}
