import * as React from 'react'
import { Component, type ComponentType, type ReactNode } from 'react'
import * as ReactDOM from 'react-dom'
import * as jsxRuntime from 'react/jsx-runtime'
import { createRoot, type Root } from 'react-dom/client'
import './index.css'
import KitCheck from '@/screens/KitCheck'
import Profile from '@/screens/Profile'
import Activity from '@/screens/Activity'
import Users from '@/screens/Users'
import Monitor from '@/screens/Monitor'
import OrderLookup from '@/screens/OrderLookup'
import StoreRoom from '@/screens/StoreRoom'
import FabricInventory from '@/screens/FabricInventory'
import Dashboard from '@/screens/Dashboard'
import ProdOps from '@/screens/ProdOps'
import BugTracker from '@/screens/BugTracker'
import CourierReports from '@/screens/CourierReports'
import Postex from '@/screens/Postex'
import { warmVm } from '@/screens/prodops-warm'
import { KitContainer } from '@/lib/container'

// The kit's whole public surface, exposed as the global GRVYKit (a classic script, like the rest of the app).
// js/kit-mount.js is the only caller. One React root per host element; nothing is shared between screens.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const SCREENS: Record<string, ComponentType<any>> = { KitCheck, Profile, Activity, Users, Monitor, OrderLookup, StoreRoom, FabricInventory, ProdOps, BugTracker, CourierReports, Postex, Dashboard }
const roots = new WeakMap<Element, Root>()

// A screen that throws must not leave a blank hole in an old page: the host (js/kit-mount.js) gets the error and draws the old screen.
class Guard extends Component<{ onError?: (e: unknown) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(e: unknown) { this.props.onError?.(e) }
  render() { return this.state.failed ? null : this.props.children }
}

export const version = __KIT_VERSION__
// The React this script holds, for the second script (kitcharts-*.js, vite.charts.config.ts): it must use THIS React, not its own copy, or hooks and context break.
export const __shared = { react: React, 'react-dom': ReactDOM, 'react/jsx-runtime': jsxRuntime }
export const screens = Object.keys(SCREENS)

export function mount(host: HTMLElement, screen: string, props?: Record<string, unknown>, onError?: (e: unknown) => void) {
  const Screen = SCREENS[screen]
  if (!Screen) throw new Error('GRVYKit: unknown screen ' + screen)
  host.classList.add('grvy-kit')
  host.style.position = 'relative'   // popups (select, menu) are drawn inside the host, see lib/container.tsx
  if (!host.getAttribute('data-pal')) host.setAttribute('data-pal', 'studio')
  if (!host.getAttribute('data-theme')) host.setAttribute('data-theme', 'light')
  let root = roots.get(host)
  if (!root) { root = createRoot(host); roots.set(host, root) }
  root.render(<KitContainer.Provider value={host}><Guard onError={onError}><Screen {...(props || {})} /></Guard></KitContainer.Provider>)
}

// Idle-time dry run (called by js/kit-mount.js a few seconds after sign-in, for listed people only): draws a made-up screen into an element that is never
// attached to the page and removes it again, so the browser has already compiled the components the real screen uses. Shows nothing, sends nothing.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const WARM: Record<string, () => Record<string, any>> = { ProdOps: () => ({ vm: warmVm, actions: new Proxy({}, { get: () => () => false }) }) }
export function warm() {
  for (const name of Object.keys(WARM)) {
    const Screen = SCREENS[name]
    const host = document.createElement('div')
    const root = createRoot(host)
    root.render(<KitContainer.Provider value={host}><Guard><Screen {...WARM[name]()} /></Guard></KitContainer.Provider>)
    setTimeout(() => root.unmount(), 500)
  }
}

export function unmount(host: HTMLElement) {
  const root = roots.get(host)
  if (root) { root.unmount(); roots.delete(host) }
  host.classList.remove('grvy-kit')
  host.style.position = ''
  host.removeAttribute('data-pal')
  host.removeAttribute('data-theme')
}
