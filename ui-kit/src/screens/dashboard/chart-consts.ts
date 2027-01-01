import type { Ext } from './types'

// Two plain constants the chart code shares with the cards around it. Kept out of parts.tsx so the lazy chart bundle does not pull the cards in.
export const axis = { tickLine: false, axisLine: false, tickMargin: 8 } as const
export const CH = 'aspect-auto w-full'

/** Why a card has no data, when the response says so (ext.unavailable[key]); undefined when it does not. */
export const extWhy = (ext: Ext | undefined, key: string): string | undefined => ext?.unavailable?.[key]
