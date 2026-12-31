// What js/roles-page.js hands to every tab of the Roles page. The screens draw it and call the actions; no rule and no role name lives here.
export type Option = { value: string; label: string; sub?: string }
export type Answer = { ok: boolean; error: string }
export type Vm<Body> = { tab: string; tabs: { id: string; label: string }[]; state: 'loading' | 'ready' | 'error' | 'off' | 'offline'; error: string; look: boolean; busy: string; loading: boolean; who: string; body?: Body }
export type FrameActions = { tab: (id: string) => void; retry: () => void }
export const warn = 'border-transparent bg-warning-soft text-warning-soft-foreground *:data-[slot=alert-description]:text-warning-soft-foreground'
