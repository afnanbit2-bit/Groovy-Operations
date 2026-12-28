import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createPinia, setActivePinia } from 'pinia'
import { devSimulationAllowed, initSession } from '@hrm/auth/session'
import './index.css'
import { App } from '~/App'
import { NotWired } from '~/screens/NotWired'

// SAFETY. This app only ever runs on the portal's DEV SIMULATION session: fixtures, made-up people, the in-memory fake adapter.
// The real Firebase session (initSession's other branch) is never started from here, so no Firebase Auth/Firestore/RTDB call can be made.
// devSimulationAllowed() is the portal's own gate (Vite dev server, or the hostnames localhost / 127.0.0.1 / [::1]); on any other host the
// app shows a notice and starts nothing. Production sign-in is a later step (see README, "Not done").
const DEV_ROLE_KEY = 'hrm-portal-devrole'
const DEV_HOLIDAYS_KEY = 'hrm-portal-devholidays'

function boot() {
  const el = document.getElementById('root')!
  if (!devSimulationAllowed()) {
    createRoot(el).render(<NotWired />)
    return
  }
  try {
    // Default to the owner view; ?devrole=owner|manager|worker|qa still wins (the portal reads it in initSession).
    if (!sessionStorage.getItem(DEV_ROLE_KEY)) sessionStorage.setItem(DEV_ROLE_KEY, 'owner')
    // The portal's fixtures include a made-up holiday list behind this switch; the demo screen shows it.
    if (!sessionStorage.getItem(DEV_HOLIDAYS_KEY)) sessionStorage.setItem(DEV_HOLIDAYS_KEY, '1')
  } catch { /* storage blocked: the portal then has no simulated session and the shell shows "Signing in" forever */ }
  setActivePinia(createPinia())
  initSession()
  createRoot(el).render(<StrictMode><App /></StrictMode>)
}
boot()
