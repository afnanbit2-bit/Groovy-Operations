import { useEffect, useState } from 'react'
import { featureOn, type FeatureKey } from '@hrm/config/flags'
import { useStore, useStoreState, useVue } from '~/bridge'
import { session } from '~/shell/session'

export const PHONE_QUERY = '(max-width: 760px)'
/** True under 760px wide (the portal's phone breakpoint). Without matchMedia (tests) it is false. */
export function useIsPhone(): boolean {
  const get = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(PHONE_QUERY).matches
  const [phone, setPhone] = useState(get)
  useEffect(() => {
    if (!window.matchMedia) return
    const mq = window.matchMedia(PHONE_QUERY)
    const on = (e: MediaQueryListEvent) => setPhone(e.matches)
    setPhone(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return phone
}

/** composables.ts useFeature: a Phase 2 switch (always on in the simulation, env-driven in a real build). */
export function useFeature(key: FeatureKey): boolean {
  const dev = useVue(session.isDev)
  const qa = useVue(session.isQa)
  return featureOn(key, { dev, readOnly: qa })
}

/**
 * The store, with the screen subscribed to whatever `pick` reads (deeply). Store functions called during render (balanceFor, nameOf, autoEvents ...) read reactive
 * state; React only re-renders when something it subscribed to changes, so `pick` lists what those functions depend on.
 */
export function useLive<S>(hook: () => S, pick: (s: S) => unknown): S {
  useStoreState(hook, pick, { deep: true })
  return useStore(hook)
}
