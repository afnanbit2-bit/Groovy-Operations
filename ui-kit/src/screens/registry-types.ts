import type { ComponentType } from 'react'

// What every screens/<group>/register.ts default-exports. Group threads own their own register.ts; nothing else lists screens.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type KitScreens = Record<string, ComponentType<any>>
// Optional idle-time dry runs (see warm() in entry.tsx): screen name -> made-up props. Most groups have none.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type KitWarm = Record<string, () => Record<string, any>>
export type KitGroup = { screens: KitScreens; warm?: KitWarm }
