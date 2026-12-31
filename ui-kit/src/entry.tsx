import * as React from 'react'
import { Component, type ReactNode } from 'react'
import * as ReactDOM from 'react-dom'
import * as jsxRuntime from 'react/jsx-runtime'
import { createRoot, type Root } from 'react-dom/client'
import './index.css'
import type { KitGroup, KitScreens, KitWarm } from '@/screens/registry-types'
import { KitContainer } from '@/lib/container'

// The kit's whole public surface, exposed as the global GRVYKit (a classic script, like the rest of the app).
// js/kit-mount.js is the only caller. One React root per host element; nothing is shared between screens.
// The registry is built from screens/<group>/register.ts, one file per group (see ui-kit/SCREENS.md). Adding a screen never edits this file:
// the glob below finds every register.ts at build time. Eager on purpose: the kit is one classic script (IIFE), so a lazy import would only be
// wrapped in a promise inside the same file, and mount() stays synchronous. A name registered twice fails the first load, loudly.
const GROUPS = import.meta.glob<KitGroup>('./screens/*/register.ts', { eager: true, import: 'default' })
const SCREENS: KitScreens = {}
const WARM: KitWarm = {}
for (const path of Object.keys(GROUPS).sort()) {
  const g = GROUPS[path]
  for (const name of Object.keys(g.screens)) {
    if (SCREENS[name]) throw new Error('GRVYKit: screen "' + name + '" is registered twice (second one in ' + path + ')')
    SCREENS[name] = g.screens[name]
  }
  Object.assign(WARM, g.warm || {})
}
const roots = new WeakMap<Element, Root>()

// A screen that throws must not leave a blank hole in an old page: the host (js/kit-mount.js) gets the error and draws the old screen.
class Guard extends Component<{ onError?: (e: unknown) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(e: unknown) { this.props.onError?.(e) }
  render() { return this.state.failed ? null : this.props.children }
}

export const version = __KIT_VERSION__
export const screens = Object.keys(SCREENS)
// The React this script holds, for the second script (kitcharts-*.js, vite.charts.config.ts): it must use THIS React, not its own copy, or hooks and context break.
export const __shared = { react: React, 'react-dom': ReactDOM, 'react/jsx-runtime': jsxRuntime }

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
