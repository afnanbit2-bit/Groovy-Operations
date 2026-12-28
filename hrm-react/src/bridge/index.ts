// The bridge: React components read hrm-portal's Pinia stores / Vue refs reactively, and call store actions directly.
//
//   const role = useVue(session.role)                          // a ref or computed
//   const list = useStoreState(useHolidaysStore, (s) => s.list) // a Pinia store field, getter or computed
//   const hol = useStore(useHolidaysStore)                      // the store itself (for actions: hol.load())
//
// How: useSyncExternalStore + @vue/reactivity `watch` (synchronous callback). The external snapshot is a version number that the watcher
// bumps, so a deep change inside an array or object (which keeps its identity) still re-renders. The value you get back is read live
// from the source during render. The watcher is stopped when the component unmounts (or the source changes), so nothing leaks.
import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react'
import { watch, type WatchSource } from '@vue/reactivity'

export interface UseVueOptions {
  /** Also re-render on a nested change of an object/array held in the source. Default false: a replaced value or a changed computed result. */
  deep?: boolean
}

function read<T>(source: WatchSource<T>): T {
  return typeof source === 'function' ? (source as () => T)() : (source as { value: T }).value
}

/**
 * Subscribe a component to a Vue ref, computed or getter. `source` must be stable between renders (a ref/computed, a module-level function, or
 * one made with useMemo): a new function on every render resubscribes every render (correct, but wasteful). For a store field use useStoreState.
 */
export function useVue<T>(source: WatchSource<T>, opts: UseVueOptions = {}): T {
  const version = useRef(0)
  const deep = !!opts.deep
  const subscribe = useCallback(
    (onChange: () => void) => {
      const stop = watch(
        source,
        () => {
          version.current++
          onChange()
        },
        { deep } // @vue/reactivity's watch has no scheduler by default: the callback runs synchronously inside the mutation,
      )
      return () => stop()
    },
    [source, deep],
  )
  useSyncExternalStore(subscribe, () => version.current, () => version.current)
  return read(source)
}

/** The store instance for a `defineStore` hook (needs an active Pinia: main.tsx calls setActivePinia). Same instance on every render. */
export function useStore<S>(useStoreHook: () => S): S {
  return useMemo(() => useStoreHook(), [useStoreHook])
}

/**
 * Read one thing from a Pinia store reactively. `select` may be an inline arrow: the latest one is always used and does not cause a resubscribe.
 * Whatever reactive state it touches (store fields, computeds, other stores) is tracked.
 */
export function useStoreState<S, T>(useStoreHook: () => S, select: (store: S) => T, opts: UseVueOptions = {}): T {
  const store = useStore(useStoreHook)
  const latest = useRef(select)
  latest.current = select
  const getter = useMemo(() => () => latest.current(store), [store])
  return useVue(getter, opts)
}
