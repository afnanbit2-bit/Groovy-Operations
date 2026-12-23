// Firebase bootstrap for the portal. Modular SDK 10.12.2, the SAME version and the SAME project config as the
// main app's index.html (copied from its live, non-emulator branch). Same origin => same Auth storage => the
// person is already signed in when they arrive from the main app (same tab; see README, "Sign-in sharing").
//
// Phase 0 initialises Auth ONLY. No Firestore, no RTDB, no reads of employees or payslips. When Firestore is
// added (Phase 1) it must use initializeFirestore with persistentLocalCache + persistentMultipleTabManager,
// exactly as index.html does, or the two apps can fight over one IndexedDB.
import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app'
import { getAuth, type Auth } from 'firebase/auth'
import { EMULATOR_ON, EMULATOR_CONFIG, emulatorAuth } from './emulator'

export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyAcIrudpSPLbZMmoWMyTM1l8Z7GnxwelFw',
  authDomain: 'groovy-gatepass.firebaseapp.com',
  projectId: 'groovy-gatepass',
  storageBucket: 'groovy-gatepass.appspot.com',
  messagingSenderId: '986200726255',
  appId: '1:986200726255:web:3a263cea3e7456d73c591a',
  databaseURL: 'https://groovy-gatepass-default-rtdb.firebaseio.com',
} as const

export function getFirebaseApp(): FirebaseApp {
  return getApps().length ? getApp() : initializeApp(EMULATOR_ON ? { ...EMULATOR_CONFIG } : { ...FIREBASE_CONFIG })
}

// getAuth() restores whichever persistence already holds the user (indexedDB, localStorage or sessionStorage),
// so it honours the main app's "Remember me" choice. We never call setPersistence here.
let emuAuth = false
export function getPortalAuth(): Auth {
  const auth = getAuth(getFirebaseApp())
  if (EMULATOR_ON && !emuAuth) {
    emuAuth = true
    emulatorAuth(auth)
  }
  return auth
}
