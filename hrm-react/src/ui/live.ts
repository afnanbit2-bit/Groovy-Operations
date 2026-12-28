// useAll: subscribe a screen to a whole store (every ref deeply), for stores whose views read many computeds. Same bridge, no copy of logic.
import { useLive } from './hooks'

export function useAll<S extends { $state: unknown }>(hook: () => S): S {
  return useLive(hook, (s) => s.$state)
}
