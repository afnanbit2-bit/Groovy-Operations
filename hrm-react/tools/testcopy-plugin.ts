// DEV-ONLY switch: run hrm-react against the local test copy's Firebase EMULATORS (tools/testcopy on branch claude/project-thread-u3oyus: Auth 9099, Firestore 8080, RTDB 9000, project demo-groovy-ops)
// with a real sign-in. Nothing in hrm-portal/ changes: this Vite plugin rewrites the portal's three Firebase entry points IN MEMORY while the dev server serves them, the same three text patches the test copy
// applies to its portal build. Three independent locks keep it off live:
//   1. it exists only when `vite` (serve) runs with HRM_REACT_TESTCOPY=1; `vite build` with that variable set THROWS, and a build without it contains none of this code (`__TESTCOPY__` is false);
//   2. every rewritten file starts with a hostname check that throws unless the page is on localhost / 127.0.0.1 / [::1];
//   3. the config it writes names the demo project and 127.0.0.1 emulators only, so even a bypass of (2) has no live project to reach.
import type { Plugin } from 'vite'

const PROJECT = 'demo-groovy-ops', HOST = '127.0.0.1', PORTS = { auth: 9099, firestore: 8080, database: 9000 }
const GUARD = "if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) throw new Error('hrm-react test-copy emulator mode runs on localhost only')\n"

function edit(file: string, code: string, edits: Array<[string | RegExp, string]>): string {
  let s = code
  for (const [from, to] of edits) {
    if (!(from instanceof RegExp ? from.test(s) : s.includes(from))) throw new Error(`testcopy plugin: anchor not found in ${file}: ${String(from).slice(0, 70)} (the portal moved; update tools/testcopy-plugin.ts)`)
    s = s.replace(from, to)
  }
  return GUARD + s
}

/** Dev-server proxy to the test copy's local functions (127.0.0.1:8888 only): sign-up admin etc. Only added with the switch on. */
export const TESTCOPY_PROXY = { '/.netlify/functions': { target: `http://${HOST}:8888`, changeOrigin: false } }

export function testcopyEmulators(command: 'serve' | 'build'): { plugin: Plugin | null; on: boolean } {
  const want = process.env.HRM_REACT_TESTCOPY === '1'
  if (want && command !== 'serve') throw new Error('HRM_REACT_TESTCOPY=1 is for the dev server only: it must never be part of a build')
  if (!want) return { plugin: null, on: false }
  const plugin: Plugin = {
    name: 'hrm-react-testcopy-emulators',
    enforce: 'pre',
    apply: 'serve',
    transform(code, id) {
      const f = id.split('?')[0].replace(/\\/g, '/')
      if (f.endsWith('hrm-portal/src/auth/firebase.ts')) return edit('auth/firebase.ts', code, [
        ["import { getAuth, type Auth } from 'firebase/auth'", "import { getAuth, connectAuthEmulator, type Auth } from 'firebase/auth'"],
        [/apiKey: '[^']+'/, "apiKey: 'demo-emulator-key'"],
        [/authDomain: '[^']+'/, "authDomain: 'localhost'"],
        [/projectId: '[^']+'/, `projectId: '${PROJECT}'`],
        [/databaseURL: '[^']+'/, `databaseURL: 'http://${HOST}:${PORTS.database}?ns=${PROJECT}'`],
        ['  return getAuth(getFirebaseApp())', `  const a = getAuth(getFirebaseApp())\n  if (!(a as any).__tc) { connectAuthEmulator(a, 'http://${HOST}:${PORTS.auth}', { disableWarnings: true }); (a as any).__tc = 1 }\n  return a`],
      ])
      if (f.endsWith('hrm-portal/src/data/firestoreAdapter.ts')) return edit('data/firestoreAdapter.ts', code, [
        ['import { initializeFirestore,', 'import { connectFirestoreEmulator, initializeFirestore,'],
        [/db = initializeFirestore\(app, \{ localCache: persistentLocalCache\(\{ tabManager: persistentMultipleTabManager\(\) \}\) \}\)/, `db = initializeFirestore(app, {}); connectFirestoreEmulator(db, '${HOST}', ${PORTS.firestore})`],
        [/hrmDb = initializeFirestore\(app, \{ localCache: persistentLocalCache\(\{ tabManager: persistentMultipleTabManager\(\) \}\) \}, HRM_DB_ID\)/, `hrmDb = initializeFirestore(app, {}, HRM_DB_ID); connectFirestoreEmulator(hrmDb, '${HOST}', ${PORTS.firestore})`],
      ])
      if (f.endsWith('hrm-portal/src/data/attendanceSource.ts')) return edit('data/attendanceSource.ts', code, [
        ["import { getDatabase, ref, get,", "import { getDatabase, connectDatabaseEmulator, ref, get,"],
        ['  return (db = getDatabase(app))', `  db = getDatabase(app)\n  connectDatabaseEmulator(db, '${HOST}', ${PORTS.database})\n  return db`],
      ])
      return null
    },
  }
  return { plugin, on: true }
}
