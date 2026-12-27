import { createContext, useContext } from 'react'

// Base UI popups (select, dropdown menu) portal to <body> by default, which is outside .grvy-kit, so they would lose every kit style.
// entry.tsx provides the host element here and the two popup components (select.tsx, dropdown-menu.tsx) portal into it instead.
export const KitContainer = createContext<HTMLElement | null>(null)
// null (no provider, e.g. the kit used outside mount()) must become undefined: Base UI treats container={null} as "render nowhere", so a popup never opens;
// undefined means its default, <body>.
export const useKitContainer = (): HTMLElement | undefined => useContext(KitContainer) ?? undefined

// The old app has a fixed top bar (about 52px) that a popup cannot see; keep popups clear of it and of the screen edges.
export const KIT_COLLISION = { top: 64, bottom: 8, left: 8, right: 8 }
