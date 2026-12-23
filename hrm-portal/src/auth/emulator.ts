// BUILD-TIME-ONLY local emulator switch for the simulation rig (tools/sim). It is OFF unless the bundle is built with
// VITE_USE_EMULATOR=1 (the rig's run-rig.sh does that; a normal `npm run build` leaves the variable undefined, so `EMULATOR_ON`
// is the literal `false` and every `if (EMULATOR_ON)` branch is dropped from the bundle). It also refuses to run on any host
// that is not localhost. Nothing here reads a URL parameter or localStorage: a shared link can never turn it on.
// Project `demo-grvy-sim` + a fake key: nothing in this config can reach groovy-gatepass.
import { connectAuthEmulator, type Auth } from 'firebase/auth'
import { connectFirestoreEmulator, type Firestore } from 'firebase/firestore'
import { connectDatabaseEmulator, type Database } from 'firebase/database'

export const EMULATOR_ON: boolean = import.meta.env.VITE_USE_EMULATOR === '1'

const EMU_PROJECT = 'demo-grvy-sim'
export const EMULATOR_CONFIG = {
  apiKey: 'demo-emulator-key',
  authDomain: 'localhost',
  projectId: EMU_PROJECT,
  appId: '1:0:web:demo',
  databaseURL: `http://127.0.0.1:9000?ns=${EMU_PROJECT}`,
} as const

// Ports match firebase.json (auth 9099, firestore 8080, database 9000).
function localOnly(): void {
  const h = typeof location !== 'undefined' ? location.hostname : ''
  if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(h)) throw new Error('The emulator build runs on localhost only.')
}
export function emulatorAuth(a: Auth): void {
  localOnly()
  connectAuthEmulator(a, 'http://127.0.0.1:9099', { disableWarnings: true })
}
export function emulatorFirestore(f: Firestore): void {
  localOnly()
  connectFirestoreEmulator(f, '127.0.0.1', 8080)
}
export function emulatorDatabase(d: Database): void {
  localOnly()
  connectDatabaseEmulator(d, '127.0.0.1', 9000)
}
